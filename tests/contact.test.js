import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTACT_KEY, MAX_MINE, COOLDOWN_SEC, MAX_SHOTS, SHOT_SIDE, SHOT_MAX_BYTES, normalizeCode, readMine, writeMine, addMine, mergeReplies, unseenCount, markSeen, cooldownLeft, fitSize } from "../js/ui/contact.js";
import { readText } from "./helpers.js";

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

test("문의하기: 문의 번호는 대소문자·띄어쓰기·하이픈을 가리지 않고 ABCD-EFGH 꼴로 맞춘다", () => {
  assert.equal(normalizeCode(" k7p2 9qxa "), "K7P2-9QXA");
  assert.equal(normalizeCode("K7P2-9QXA"), "K7P2-9QXA");
  assert.equal(normalizeCode("K7P29QX"), null);       // 7자리
  assert.equal(normalizeCode("K7P2-9QX0"), null);     // 0 은 번호에 안 쓴다
});

test("문의하기: 내 문의는 같은 번호를 하나만, 새것을 맨 위에, 최대 개수까지 남긴다", () => {
  const d = readMine(memStore());
  assert.deepEqual(d, { list: [], lastSent: 0 });
  addMine(d, { code: "AAAA-BBBB", body: "첫 문의" });
  addMine(d, { code: "CCCC-DDDD", body: "둘째" });
  addMine(d, { code: "AAAA-BBBB", body: "첫 문의(다시 찾음)" });
  assert.deepEqual(d.list.map(x => x.code), ["AAAA-BBBB", "CCCC-DDDD"]);
  for (let i = 0; i < MAX_MINE + 5; i++) addMine(d, { code: `EEEE-${String.fromCharCode(65 + (i % 20))}${String.fromCharCode(65 + Math.floor(i / 20))}22`, body: "x" });
  assert.equal(d.list.length, MAX_MINE);
  const s = memStore();
  writeMine(s, d);
  assert.deepEqual(readMine(s), d);
  assert.deepEqual(readMine(memStore({ [CONTACT_KEY]: "{" })), { list: [], lastSent: 0 });   // 망가진 값
});

test("문의하기: 받아 온 답장을 반영하고, 새 답장(바뀐 답장 포함)만 안 본 것으로 센다", () => {
  const d = { list: [], lastSent: 0 };
  addMine(d, { code: "AAAA-BBBB", body: "a" });
  addMine(d, { code: "CCCC-DDDD", body: "c" });
  mergeReplies(d, [{ code: "AAAA-BBBB", body: "a", reply: "고쳤어요", repliedAt: "2026-12-01T01:00:00.000Z" }, { code: "ZZZZ-ZZZZ", reply: "남의 것" }]);
  assert.equal(d.list.find(x => x.code === "AAAA-BBBB").reply, "고쳤어요");
  assert.equal(d.list.length, 2, "모르는 번호는 넣지 않는다");
  assert.equal(unseenCount(d), 1);
  markSeen(d);
  assert.equal(unseenCount(d), 0);
  mergeReplies(d, [{ code: "AAAA-BBBB", reply: "다시 고쳤어요", repliedAt: "2026-12-02T01:00:00.000Z" }]);
  assert.equal(unseenCount(d), 1, "답장이 바뀌면 다시 새 답장");
});

test("문의하기: 한 브라우저에서는 1분에 한 번만 보낸다", () => {
  const now = 1_000_000;
  assert.equal(cooldownLeft({ lastSent: 0 }, now), 0);
  assert.equal(cooldownLeft({ lastSent: now - 1000 }, now), COOLDOWN_SEC - 1);
  assert.equal(cooldownLeft({ lastSent: now - COOLDOWN_SEC * 1000 }, now), 0);
});

test("문의하기: 받는 쪽 스크립트(tools/contact-apps-script.gs)와 번호 꼴·글자 수가 같다", () => {
  const gs = readText("tools/contact-apps-script.gs");
  assert.match(gs, /const CODE_RE = \/\^\[A-Z2-9\]\{4\}-\[A-Z2-9\]\{4\}\$\/;/);
  assert.match(gs, /MIN_BODY = 5, MAX_BODY = 1000, MAX_ID = 40/);
  assert.ok(!/discord\.com\/api\/webhooks/.test(gs), "웹후크 주소는 스크립트 속성에만 둔다");
});

test("문의하기: 답장 중계 Worker(tools/contact-relay-worker.js)는 알림 제목을 gs 와 같은 꼴로 읽고, 키·토큰을 코드에 두지 않는다", () => {
  const gs = readText("tools/contact-apps-script.gs");
  const js = readText("tools/contact-relay-worker.js");
  assert.match(gs, /title: "새 문의 " \+ code/);
  assert.match(js, /const TITLE_RE = \/\^새 문의 \(\[A-Z2-9\]\{4\}-\[A-Z2-9\]\{4\}\)\$\/;/);
  assert.match(js, /"User-Agent": UA/);
  assert.ok(!/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}/.test(js), "웹 앱 주소는 Worker 설정(CONTACT_URL)에 둔다");
});

test("문의하기: Worker 는 알림에 단 답장 중 ✅·❌ 가 없는 것만 오래된 것부터 보내고, 결과대로 반응을 단다", async () => {
  const { default: worker } = await import("../tools/contact-relay-worker.js");
  const notif = c => ({ webhook_id: "w", author: { bot: true }, embeds: [{ title: "새 문의 " + c }] });
  const msgs = [   // 디스코드는 최신 것부터 준다
    { id: "300", content: "잡담", author: {} },
    { id: "250", content: "둘째 답장", author: {}, referenced_message: notif("AAAA-BBBB") },
    { id: "200", content: "이미 옮김", author: {}, referenced_message: notif("AAAA-BBBB"), reactions: [{ me: true, emoji: { name: "✅" } }] },
    { id: "150", content: "봇", author: { bot: true }, referenced_message: notif("AAAA-BBBB") },
    { id: "120", content: "없는 번호", author: {}, referenced_message: notif("ZZZZ-2222") },
    { id: "100", content: " 첫 답장 ", author: {}, referenced_message: notif("AAAA-BBBB") },
  ];
  const calls = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/reactions/")) return new Response(null, { status: 204 });
    if (String(url).startsWith("https://discord.com/")) return new Response(JSON.stringify(msgs));
    return new Response(JSON.stringify({ ok: true, done: ["100", "250"], bad: ["120"] }));
  };
  try {
    const waits = [];
    const env = { DISCORD_BOT_TOKEN: "T", DISCORD_CHANNEL_ID: "9", RELAY_KEY: "K", CONTACT_URL: "https://example.test/exec" };
    await worker.scheduled({}, env, { waitUntil: p => waits.push(p) });
    await Promise.all(waits);
  } finally { globalThis.fetch = realFetch; }
  assert.match(calls[0].init.headers["User-Agent"], /^DiscordBot \(/);
  const sent = JSON.parse(calls[1].init.body);
  assert.equal(sent.relay, "K");
  assert.deepEqual(sent.replies.map(r => [r.id, r.code, r.text]), [["100", "AAAA-BBBB", "첫 답장"], ["120", "ZZZZ-2222", "없는 번호"], ["250", "AAAA-BBBB", "둘째 답장"]]);
  const reacts = calls.slice(2).map(c => decodeURIComponent(c.url.match(/messages\/(\d+\/reactions\/[^/]+)/)[1]));
  assert.deepEqual(reacts, ["100/reactions/✅", "250/reactions/✅", "120/reactions/❌"]);
});

test("문의하기: 사진은 긴 변을 1920px 로 줄이고 (작은 사진은 그대로), 장 수·크기는 받는 쪽과 맞춘다", () => {
  assert.deepEqual(fitSize(3840, 2160), { w: 1920, h: 1080 });
  assert.deepEqual(fitSize(1000, 5000), { w: 384, h: 1920 });
  assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 });
  assert.equal(SHOT_SIDE, 1920);
  const gs = readText("tools/contact-apps-script.gs");
  const m = gs.match(/const MAX_SHOTS = (\d+), MAX_SHOT_BYTES = (\d+);/);
  assert.ok(m, "받는 쪽에 MAX_SHOTS, MAX_SHOT_BYTES 가 있다");
  assert.equal(+m[1], MAX_SHOTS);
  assert.ok(+m[2] >= SHOT_MAX_BYTES, "사이트가 줄여 보내는 크기를 받는 쪽이 받아 준다");
  assert.match(gs, /"image\/jpeg": "jpg"/, "사이트는 JPEG 로 보낸다");
  const d = { list: [], lastSent: 0 };
  addMine(d, { code: "AAAA-BBBB", body: "a", shots: 2 });
  mergeReplies(d, [{ code: "AAAA-BBBB", reply: "", shots: 2 }]);
  assert.equal(d.list[0].shots, 2);
});

test("문의하기: Worker 에 OWNER_ID 를 넣으면 그 사람이 쓴 답장만 넘긴다 (서버의 다른 사람 답장은 넘기지 않는다)", async () => {
  const { default: worker } = await import("../tools/contact-relay-worker.js");
  const notif = { webhook_id: "w", author: { bot: true }, embeds: [{ title: "새 문의 AAAA-BBBB" }] };
  const msgs = [
    { id: "300", content: "다른 사람 답장", author: { id: "222" }, referenced_message: notif },
    { id: "200", content: "루판 답장", author: { id: "111" }, referenced_message: notif },
  ];
  const run = async owner => {
    const calls = [], realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), init });
      if (String(url).includes("/reactions/")) return new Response(null, { status: 204 });
      if (String(url).startsWith("https://discord.com/")) return new Response(JSON.stringify(msgs));
      return new Response(JSON.stringify({ ok: true, done: [], bad: [] }));
    };
    try {
      const waits = [], env = { DISCORD_BOT_TOKEN: "T", DISCORD_CHANNEL_ID: "9", RELAY_KEY: "K", CONTACT_URL: "https://example.test/exec", OWNER_ID: owner };
      await worker.scheduled({}, env, { waitUntil: p => waits.push(p) });
      await Promise.all(waits);
    } finally { globalThis.fetch = realFetch; }
    return calls[1] ? JSON.parse(calls[1].init.body).replies.map(r => r.id) : [];
  };
  assert.deepEqual(await run(" 111 "), ["200"]);
  assert.deepEqual(await run(undefined), ["200", "300"], "OWNER_ID 가 없으면 예전처럼 봇이 아닌 모든 답장");
});
