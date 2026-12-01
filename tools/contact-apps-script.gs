/** @OnlyCurrentDoc */   // 권한을 "이 스프레드시트만"으로 줄인다 (없으면 내 모든 구글 시트를 보고 고칠 권한을 묻는다)
// 엘소드 스펙 계산기 "문의하기"를 받는 쪽. 구글 시트에 붙이는 Apps Script 웹 앱이다 (사이트 쪽은 js/ui/contact.js).
//
// 하는 일
//   - 사이트에서 보낸 문의를 "문의" 시트에 한 줄씩 쌓고, 디스코드 채널로 알림을 보낸다.
//   - 문의에 붙은 사진(3장까지)은 디스코드 알림에만 붙이고, 시트에는 장 수만 적는다 (드라이브에는 저장하지 않는다).
//   - 시트의 "답장" 칸에 적은 답을, 문의 번호를 아는 사람에게만 돌려준다 (사이트의 "내 문의").
//   - 답장 칸을 고치면 "답장 시각"을 저절로 적는다.
//   - 디스코드 알림 메시지에 "답장"으로 쓴 글을 Cloudflare Worker 가 받아 오면 시트의 답장 칸에 넣는다 (아래 5~10).
//
// 설정 (README "문의하기 설정"과 같다)
//   1. 구글 시트를 새로 만들고, 메뉴 [확장 프로그램] → [Apps Script]에서 이 파일 내용을 그대로 붙여 넣고 저장한다.
//   2. 디스코드 알림: 채널 설정 → 연동 → 웹후크 → 새 웹후크 → "웹후크 URL 복사".
//      Apps Script 왼쪽 [프로젝트 설정](톱니바퀴) → 스크립트 속성 → 속성 추가: 이름 DISCORD_WEBHOOK, 값 = 복사한 주소.
//      (웹후크 주소는 여기에만 둔다. 사이트 코드에 넣으면 누구나 볼 수 있다)
//   3. 오른쪽 위 [배포] → [새 배포] → 유형 [웹 앱] → 실행 사용자 "나", 액세스 권한 "모든 사용자" → 배포 → 권한 허용.
//   4. 나온 "웹 앱 URL"(https://script.google.com/macros/s/.../exec)을 js/ui/contact.js 의 CONTACT_URL 에 넣는다.
//   이 파일을 고친 뒤에는 [배포] → [배포 관리] → 수정(연필) → 버전 "새 버전" → 배포 해야 반영된다 (주소는 그대로).
//
// 디스코드에서 답장하기 (선택)
//   디스코드는 Apps Script 에서 오는 봇 요청을 막는다 (403, code 40333. Apps Script 가 붙이는 브라우저 같은 User-Agent 를
//   바꿀 수 없다). 그래서 답장을 읽는 일은 Cloudflare Worker(tools/contact-relay-worker.js)가 하고, 여기서는 받기만 한다.
//   5. https://discord.com/developers/applications → New Application → 왼쪽 [Bot]:
//      Reset Token 으로 토큰 복사, 아래 MESSAGE CONTENT INTENT 켜기, Public Bot 끄기 → 저장.
//   6. 왼쪽 [OAuth2] → URL Generator: scopes "bot", 권한 View Channels · Read Message History · Add Reactions
//      → 아래 만들어진 주소를 열어 서버에 초대. 알림 채널이 비공개면 채널 설정 → 권한에 봇을 추가한다.
//   7. 디스코드 설정 → 고급 → 개발자 모드 켜기 → 알림 채널 우클릭 → 채널 ID 복사.
//   8. 편집기 위 함수 목록에서 makeRelayKey 를 골라 [실행] → 실행 로그에 나온 키를 복사한다 (스크립트 속성 RELAY_KEY 에도 들어간다).
//   9. Cloudflare Worker 를 만든다: tools/contact-relay-worker.js 맨 위 설명대로. 봇 토큰은 Worker 에만 둔다.
//  10. 이 파일을 고쳤으니 새 버전으로 다시 배포한다.

// 도배 막기: 한 사람이 1분에 한 번(사이트 쪽), 전체로는 10분에 20건까지(여기). 너무 심하면 배포를 "보관처리"하면 바로 멈춘다.

const SHEET_NAME = "문의";
const HEAD = ["시각", "문의 번호", "내용", "디코 아이디", "버전", "답장", "답장 시각", "사진"];
const COL = { at: 1, code: 2, body: 3, discord: 4, version: 5, reply: 6, repliedAt: 7, shots: 8 };
const MIN_BODY = 5, MAX_BODY = 1000, MAX_ID = 40;
const LIMIT = 20, WINDOW_SEC = 600;   // 전체 10분에 20건
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // 헷갈리는 0·O·1·I 는 뺐다
const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const MAX_SHOTS = 3, MAX_SHOT_BYTES = 3000000;   // 사진 장 수, 한 장 크기 (사이트는 2MB 아래로 줄여 보낸다)
const SHOT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEAD);
    sh.setFrozenRows(1);
    sh.setColumnWidth(COL.body, 420);
    sh.setColumnWidth(COL.reply, 420);
  }
  if (sh.getRange(1, COL.shots).getValue() === "") sh.getRange(1, COL.shots).setValue(HEAD[COL.shots - 1]);   // 사진 칸이 생기기 전에 만든 시트
  return sh;
}

const json_ = obj => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
/** = + - @ 로 시작하는 글은 시트가 수식으로 읽지 않게 앞에 ' 를 붙인다 */
const cell_ = s => (/^[=+\-@]/.test(s) ? "'" + s : s);
const iso_ = v => (v instanceof Date ? (isNaN(v) ? null : v.toISOString()) : v ? String(v) : null);

function newCode_() {
  let s = "";
  for (let i = 0; i < 8; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s.slice(0, 4) + "-" + s.slice(4);
}

/** 사이트가 보낸 사진들 -> 디스코드에 올릴 파일. 모르는 형식·너무 큰 것·깨진 것은 뺀다 */
function shots_(list) {
  const out = [];
  for (const s of (Array.isArray(list) ? list : []).slice(0, MAX_SHOTS)) {
    const ext = s && SHOT_TYPES[s.type];
    if (!ext || typeof s.data !== "string" || s.data.length > Math.ceil(MAX_SHOT_BYTES / 3) * 4) continue;
    try {
      const bytes = Utilities.base64Decode(s.data);
      if (bytes.length && bytes.length <= MAX_SHOT_BYTES) out.push(Utilities.newBlob(bytes, s.type, `photo${out.length + 1}.${ext}`));
    } catch (err) { /* 깨진 사진 */ }
  }
  return out;
}

/** 문의 받기 */
function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: "형식이 맞지 않아요." }); }
  if (d && d.relay !== undefined) return relay_(d);   // Cloudflare Worker 가 디스코드 답장을 보냈다
  if (d.website) return json_({ ok: true, code: newCode_() });   // 봇이 숨은 칸을 채웠다: 저장하지 않고 성공한 척
  const body = String(d.body || "").trim().slice(0, MAX_BODY);
  const discord = String(d.discord || "").trim().slice(0, MAX_ID);
  const version = String(d.version || "").slice(0, 20);
  if (body.length < MIN_BODY) return json_({ ok: false, error: `문의 내용을 ${MIN_BODY}자 이상 적어 주세요.` });
  const shots = shots_(d.shots);

  const cache = CacheService.getScriptCache(), n = Number(cache.get("count") || 0);
  if (n >= LIMIT) return json_({ ok: false, error: "지금 문의가 많아요. 잠시 뒤에 다시 보내 주세요." });
  cache.put("count", String(n + 1), WINDOW_SEC);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let code;
  try {
    const sh = sheet_(), used = new Set(sh.getRange(1, COL.code, sh.getLastRow(), 1).getValues().map(r => String(r[0])));
    do { code = newCode_(); } while (used.has(code));
    sh.appendRow([new Date(), code, cell_(body), cell_(discord), cell_(version), "", "", shots.length || ""]);
  } finally { lock.releaseLock(); }

  notify_(code, body, discord, version, shots);
  return json_({ ok: true, code });
}

/** 답장 보기: ?codes=ABCD-EFGH,... 그 번호들의 문의와 답장만 돌려준다 */
function doGet(e) {
  const codes = String((e && e.parameter && e.parameter.codes) || "").split(",")
    .map(s => s.trim().toUpperCase()).filter(s => CODE_RE.test(s)).slice(0, 20);
  if (!codes.length) return json_({ ok: true, items: [] });
  const want = new Set(codes), rows = sheet_().getDataRange().getValues().slice(1);
  const items = rows.filter(r => want.has(String(r[COL.code - 1]))).map(r => ({
    code: String(r[COL.code - 1]),
    at: iso_(r[COL.at - 1]),
    body: String(r[COL.body - 1]),
    reply: String(r[COL.reply - 1] || ""),
    repliedAt: iso_(r[COL.repliedAt - 1]),
    shots: Number(r[COL.shots - 1]) || 0,
  }));
  return json_({ ok: true, items });
}

/** 답장 칸을 고치면 답장 시각을 적는다 (시트에서 직접 고칠 때 저절로 돈다) */
function onEdit(e) {
  const r = e && e.range;
  if (!r || r.getSheet().getName() !== SHEET_NAME || r.getColumn() !== COL.reply || r.getRow() < 2) return;
  r.getSheet().getRange(r.getRow(), COL.repliedAt).setValue(r.getValue() ? new Date() : "");
}

/** 디스코드 채널로 알림 (스크립트 속성 DISCORD_WEBHOOK 이 있을 때만). 사진이 있으면 파일로 같이 올린다 */
function notify_(code, body, discord, version, shots) {
  shots = shots || [];
  const url = PropertiesService.getScriptProperties().getProperty("DISCORD_WEBHOOK");
  if (!url) return;
  const payload = {
    username: "문의 알림",
    allowed_mentions: { parse: [] },   // 문의 글에 @everyone 같은 게 있어도 알림이 울리지 않게
    embeds: [{
      title: "새 문의 " + code,
      url: SpreadsheetApp.getActiveSpreadsheet().getUrl(),   // 누르면 시트가 열린다 (답장 칸에 적으면 된다)
      description: body.slice(0, 3900),
      color: 0x8fa2ff,
      fields: [
        { name: "디코 아이디", value: discord || "(안 적음)", inline: true },
        { name: "버전", value: version || "-", inline: true },
      ].concat(shots.length ? [{ name: "사진", value: shots.length + "장", inline: true }] : []),
      timestamp: new Date().toISOString(),
      footer: { text: "이 메시지에 답장으로 쓰면 몇 분 안에 문의한 사람에게 보여요" },
    }],
  };
  try {
    if (shots.length) {   // payload 가 객체면 UrlFetchApp 이 multipart 로 보낸다 (files[0], files[1], ...)
      const form = { payload_json: JSON.stringify(payload) };
      shots.forEach((b, i) => { form[`files[${i}]`] = b; });
      const res = UrlFetchApp.fetch(url, { method: "post", payload: form, muteHttpExceptions: true });
      if (res.getResponseCode() < 300) return;
      payload.embeds[0].fields[payload.embeds[0].fields.length - 1].value = shots.length + "장 (디스코드에 올리지 못했어요)";
    }
    UrlFetchApp.fetch(url, { method: "post", contentType: "application/json", payload: JSON.stringify(payload), muteHttpExceptions: true });
  } catch (err) { /* 알림이 실패해도 문의는 시트에 남아 있다 */ }
}

// ----- 디스코드 답장 받기 (Cloudflare Worker 가 보낸다) -----
// Worker 가 알림 메시지에 디스코드 "답장"으로 쓴 글을 모아서 보낸다:
//   POST { relay: RELAY_KEY, replies: [{ id, code, text, at }] }  -> { ok, done: [id], bad: [id] }
// done 은 시트에 넣었거나 이미 넣은 답장 (Worker 가 ✅ 를 단다), bad 는 넣을 곳이 없는 답장 (번호가 시트에 없거나 글이 없다, ❌).
// 같은 문의에 여러 번 답장하면 이어 붙인다.

const MAX_REPLY = 2000;
const SEEN_KEEP = 200;   // 넣은 디스코드 메시지 ID 를 이만큼 기억한다 (✅ 를 달기 전에 끊겨서 다시 와도 두 번 넣지 않게)

/** 처음 한 번 편집기에서 실행: Worker 와 맞출 키를 만들어 스크립트 속성 RELAY_KEY 에 넣고 실행 로그에 보여 준다 */
function makeRelayKey() {
  const key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  PropertiesService.getScriptProperties().setProperty("RELAY_KEY", key);
  console.log("Cloudflare Worker 의 RELAY_KEY 에 이 값을 넣으세요: " + key);
}

function relay_(d) {
  const props = PropertiesService.getScriptProperties(), key = props.getProperty("RELAY_KEY");
  if (!key || d.relay !== key) return json_({ ok: false, error: "키가 맞지 않아요." });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    let seen;
    try { seen = JSON.parse(props.getProperty("RELAY_SEEN") || "[]"); } catch (err) { seen = []; }
    const sh = sheet_(), rowOf = new Map(sh.getDataRange().getValues().map((r, i) => [String(r[COL.code - 1]), i + 1]));
    const done = [], bad = [];
    for (const r of (Array.isArray(d.replies) ? d.replies : []).slice(0, 50)) {
      const id = String((r && r.id) || "");
      if (!/^\d{5,25}$/.test(id)) continue;
      if (seen.includes(id)) { done.push(id); continue; }
      const code = String(r.code || ""), text = String(r.text || "").trim().slice(0, MAX_REPLY);
      const row = CODE_RE.test(code) && rowOf.get(code);
      if (!row || !text) { bad.push(id); continue; }
      const cell = sh.getRange(row, COL.reply), old = String(cell.getValue() || "").trim();
      cell.setValue(cell_(old ? old + "\n\n" + text : text));
      const when = new Date(r.at);
      sh.getRange(row, COL.repliedAt).setValue(isNaN(when) ? new Date() : when);
      seen.push(id); done.push(id);
    }
    props.setProperty("RELAY_SEEN", JSON.stringify(seen.slice(-SEEN_KEEP)));
    return json_({ ok: true, done, bad });
  } finally { lock.releaseLock(); }
}
