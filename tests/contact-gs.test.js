import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { randomUUID } from "node:crypto";
import { readText } from "./helpers.js";

// 받는 쪽 스크립트(tools/contact-apps-script.gs)를 가짜 Apps Script 환경에서 그대로 돌린다.
// 시트·캐시·잠금·외부 요청은 흉내만 내고, 시계(Date.now)는 테스트가 정한다.
function appsScript({ lockFree = true, props: initProps = {}, verify = () => ({ code: 200, success: true }) } = {}) {
  const props = new Map(Object.entries({ DISCORD_WEBHOOK: "https://discord.test/hook", ...initProps })), verified = [];
  let rows = [], sheet = null, clock = Date.UTC(2026, 11, 1, 3, 0, 0);
  const range = (r, c, nr = 1, nc = 1) => ({
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? "")),
    getValue: () => (rows[r - 1] || [])[c - 1] ?? "",
    setValue: v => { while (rows.length < r) rows.push([]); rows[r - 1][c - 1] = v; },
  });
  const sh = { getName: () => "문의", appendRow: r => rows.push(r.slice()), setFrozenRows() {}, setColumnWidth() {}, getLastRow: () => rows.length, getRange: range, getDataRange: () => range(1, 1, rows.length, 8) };
  const cache = new Map(), hooks = [];
  class FakeDate extends Date { static now() { return clock; } }
  const ctx = {
    console: { log() {}, error() {}, warn() {} }, JSON, Math, Date: FakeDate, String, Number, Map, Set, Array, Object, encodeURIComponent, parseInt,
    Utilities: {
      getUuid: () => randomUUID(),
      base64Decode: s => { if (!/^[A-Za-z0-9+/=]*$/.test(s)) throw new Error("bad base64"); return Array.from(Buffer.from(s, "base64"), b => (b > 127 ? b - 256 : b)); },   // 자바처럼 -128~127
      newBlob: (bytes, type, name) => ({ bytes: bytes.length, type, getName: () => name }),
    },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, insertSheet: () => (sheet = sh), getUrl: () => "https://sheet" }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)) }) },
    CacheService: { getScriptCache: () => ({ get: k => { const e = cache.get(k); return e && e.exp > clock ? e.v : null; }, put: (k, v, sec) => cache.set(k, { v, exp: clock + sec * 1000 }) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => lockFree, waitLock() { if (!lockFree) throw new Error("lock"); }, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: s => ({ setMimeType: () => ({ text: s }) }) },
    UrlFetchApp: { fetch: (url, opt) => {
      if (url.includes("turnstile")) { verified.push(opt.payload); const r = verify(opt.payload); return { getResponseCode: () => r.code, getContentText: () => JSON.stringify({ success: r.success }) }; }
      hooks.push(opt); return { getResponseCode: () => 204 };
    } },
  };
  vm.createContext(ctx);
  vm.runInContext(readText("tools/contact-apps-script.gs"), ctx);
  const doPost = vm.runInContext("doPost", ctx);
  return {
    post: body => JSON.parse(doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }).text),
    wait: min => { clock += min * 60000; },
    rows: () => rows, hooks, ctx, props, verified,
  };
}
const ask = (extra = {}) => ({ body: "세트 효과가 이상해요.", discord: "", version: "ver.test", website: "", ...extra });
const b64 = bytes => Buffer.from(bytes).toString("base64");

test("문의하기(받는 쪽): 문의 번호는 정해진 32글자로만, 겹치지 않게 만든다", () => {
  const gs = appsScript(), codes = new Set();
  for (let i = 0; i < 15; i++) {
    const r = gs.post(ask());
    assert.ok(r.ok);
    assert.match(r.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    codes.add(r.code);
  }
  assert.equal(codes.size, 15);
  assert.ok(!/Math\.random\(\)/.test(readText("tools/contact-apps-script.gs")), "번호는 예측할 수 있는 Math.random 으로 만들지 않는다");
});

test("문의하기(받는 쪽): 도배 제한은 10분 칸마다 20건이고, 꾸준히 오는 문의는 막지 않는다", () => {
  const gs = appsScript();
  for (let i = 0; i < 30; i++) { assert.ok(gs.post(ask()).ok, `${i + 1}번째 (9분 간격)`); gs.wait(9); }   // 예전에는 21번째에 막혔다
  const burst = appsScript();
  burst.wait(1);
  for (let i = 0; i < 20; i++) assert.ok(burst.post(ask()).ok);
  assert.equal(burst.post(ask()).ok, false, "같은 10분 칸의 21번째는 막는다");
  burst.wait(10);
  assert.ok(burst.post(ask()).ok, "다음 10분 칸에는 다시 받는다");
});

test("문의하기(받는 쪽): 사진은 파일 앞부분이 정말 그 형식일 때만 디스코드에 올린다", () => {
  const gs = appsScript();
  const jpeg = b64([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]), png = b64([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0]);
  const webp = b64([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0]);
  const fake = b64([...Buffer.from("<html><script>alert(1)</script></html>")]);
  const r = gs.post(ask({ shots: [{ type: "image/jpeg", data: fake }, { type: "image/jpeg", data: jpeg }, { type: "image/png", data: png }] }));
  assert.ok(r.ok);
  assert.equal(gs.rows().at(-1)[7], 2, "사진이 아닌 파일은 빼고 2장만");
  const form = gs.hooks.at(-1).payload;
  assert.deepEqual(Object.keys(form).filter(k => k.startsWith("files")).map(k => form[k].getName()), ["photo1.jpg", "photo2.png"]);
  gs.post(ask({ shots: [{ type: "image/webp", data: webp }, { type: "image/png", data: jpeg }] }));
  assert.equal(gs.rows().at(-1)[7], 1, "WebP 는 받고, JPEG 바이트를 PNG 라고 적은 것은 뺀다");
});

test("문의하기(받는 쪽): 이상한 요청과 바쁠 때도 사이트가 알아볼 수 있는 답(JSON)을 돌려준다", () => {
  const gs = appsScript();
  for (const body of ["null", "123", "\"글\"", "{", ""]) {
    const r = gs.post(body);
    assert.equal(r.ok, false, JSON.stringify(body));
    assert.equal(typeof r.error, "string");
  }
  const busy = appsScript({ lockFree: false });
  const r = busy.post(ask());
  assert.equal(r.ok, false);
  assert.match(r.error, /잠시 뒤/);
  gs.ctx.SpreadsheetApp.getActiveSpreadsheet = () => { throw new Error("시트를 열 수 없음"); };
  const broken = gs.post(ask());
  assert.equal(broken.ok, false, "뜻밖의 오류도 JSON 으로");
});

test("문의하기(받는 쪽): TURNSTILE_SECRET 이 있으면 사람 확인을 통과한 문의만 받고, 못 한 요청은 도배 제한에도 세지 않는다", () => {
  const gs = appsScript({ props: { TURNSTILE_SECRET: "secret-x" }, verify: p => ({ code: 200, success: p.response === "good-token" }) });
  const none = gs.post(ask());
  assert.equal(none.ok, false); assert.equal(none.human, false, "토큰이 없으면 거절");
  for (let i = 0; i < 25; i++) assert.equal(gs.post(ask({ turnstile: "bot-token" })).ok, false);
  assert.deepEqual({ ...gs.verified.at(-1) }, { secret: "secret-x", response: "bot-token" }, "비밀 키와 토큰을 Cloudflare 에 보낸다");
  assert.equal(gs.rows().length, 0, "거절한 문의는 시트에 안 남는다");
  for (let i = 0; i < 20; i++) assert.ok(gs.post(ask({ turnstile: "good-token" })).ok, `봇이 25번 실패한 뒤에도 사람 문의 ${i + 1}번째는 받는다`);
  assert.equal(gs.post(ask({ turnstile: "good-token" })).ok, false, "사람 문의끼리는 10분에 20건 제한 그대로");
});

test("문의하기(받는 쪽): Cloudflare 에 물어보지 못하면 통과시키지 않고, TURNSTILE_SECRET 이 없으면 예전처럼 받는다", () => {
  const down = appsScript({ props: { TURNSTILE_SECRET: "s" }, verify: () => ({ code: 500, success: false }) });
  assert.equal(down.post(ask({ turnstile: "t" })).ok, false);
  const off = appsScript();
  assert.ok(off.post(ask()).ok, "비밀 키를 넣기 전에는 토큰 없이도 받는다");
  assert.equal(off.verified.length, 0, "Cloudflare 에 묻지도 않는다");
});

test("문의하기(받는 쪽): 사진은 하루(한국 시간) 30장까지만 올리고, 넘으면 글만 받는다", () => {
  const gs = appsScript(), jpeg = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 1, 2]).toString("base64");
  const three = { shots: [1, 2, 3].map(() => ({ type: "image/jpeg", data: jpeg })) };
  for (let i = 0; i < 9; i++) { assert.equal(gs.post(ask(three)).dropped, 0); gs.wait(10); }   // 27장
  const r = gs.post(ask(three));
  assert.ok(r.ok); assert.equal(r.dropped, 0);                         // 30장째까지
  gs.wait(10);
  const over = gs.post(ask(three));
  assert.ok(over.ok, "글은 받는다"); assert.equal(over.dropped, 3);
  assert.equal(gs.rows().at(-1)[7], "", "시트의 사진 칸은 비어 있다");
  const fields = JSON.parse(gs.hooks.at(-1).payload).embeds[0].fields;
  assert.match(fields.at(-1).value, /하루 한도를 넘어 3장/, "디스코드 알림에 뺐다고 적는다");
  gs.wait(24 * 60);
  assert.equal(gs.post(ask(three)).dropped, 0, "다음 날에는 다시 올린다");
});
