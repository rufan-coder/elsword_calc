// 엘소드 스펙 계산기 "문의하기"를 받는 쪽. 구글 시트에 붙이는 Apps Script 웹 앱이다 (사이트 쪽은 js/ui/contact.js).
//
// 하는 일
//   - 사이트에서 보낸 문의를 "문의" 시트에 한 줄씩 쌓고, 디스코드 채널로 알림을 보낸다.
//   - 시트의 "답장" 칸에 적은 답을, 문의 번호를 아는 사람에게만 돌려준다 (사이트의 "내 문의").
//   - 답장 칸을 고치면 "답장 시각"을 저절로 적는다.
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
// 도배 막기: 한 사람이 1분에 한 번(사이트 쪽), 전체로는 10분에 20건까지(여기). 너무 심하면 배포를 "보관처리"하면 바로 멈춘다.

const SHEET_NAME = "문의";
const HEAD = ["시각", "문의 번호", "내용", "디코 아이디", "버전", "답장", "답장 시각"];
const COL = { at: 1, code: 2, body: 3, discord: 4, version: 5, reply: 6, repliedAt: 7 };
const MIN_BODY = 5, MAX_BODY = 1000, MAX_ID = 40;
const LIMIT = 20, WINDOW_SEC = 600;   // 전체 10분에 20건
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // 헷갈리는 0·O·1·I 는 뺐다
const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/;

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
  return sh;
}

const json_ = obj => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
/** = + - @ 로 시작하는 글은 시트가 수식으로 읽지 않게 앞에 ' 를 붙인다 */
const cell_ = s => (/^[=+\-@]/.test(s) ? "'" + s : s);
const iso_ = v => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function newCode_() {
  let s = "";
  for (let i = 0; i < 8; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s.slice(0, 4) + "-" + s.slice(4);
}

/** 문의 받기 */
function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: "형식이 맞지 않아요." }); }
  if (d.website) return json_({ ok: true, code: newCode_() });   // 봇이 숨은 칸을 채웠다: 저장하지 않고 성공한 척
  const body = String(d.body || "").trim().slice(0, MAX_BODY);
  const discord = String(d.discord || "").trim().slice(0, MAX_ID);
  const version = String(d.version || "").slice(0, 20);
  if (body.length < MIN_BODY) return json_({ ok: false, error: `문의 내용을 ${MIN_BODY}자 이상 적어 주세요.` });

  const cache = CacheService.getScriptCache(), n = Number(cache.get("count") || 0);
  if (n >= LIMIT) return json_({ ok: false, error: "지금 문의가 많아요. 잠시 뒤에 다시 보내 주세요." });
  cache.put("count", String(n + 1), WINDOW_SEC);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let code;
  try {
    const sh = sheet_(), used = new Set(sh.getRange(1, COL.code, sh.getLastRow(), 1).getValues().map(r => String(r[0])));
    do { code = newCode_(); } while (used.has(code));
    sh.appendRow([new Date(), code, cell_(body), cell_(discord), cell_(version), "", ""]);
  } finally { lock.releaseLock(); }

  notify_(code, body, discord, version);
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
  }));
  return json_({ ok: true, items });
}

/** 답장 칸을 고치면 답장 시각을 적는다 (시트에서 직접 고칠 때 저절로 돈다) */
function onEdit(e) {
  const r = e && e.range;
  if (!r || r.getSheet().getName() !== SHEET_NAME || r.getColumn() !== COL.reply || r.getRow() < 2) return;
  r.getSheet().getRange(r.getRow(), COL.repliedAt).setValue(r.getValue() ? new Date() : "");
}

/** 디스코드 채널로 알림 (스크립트 속성 DISCORD_WEBHOOK 이 있을 때만) */
function notify_(code, body, discord, version) {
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
      ],
      timestamp: new Date().toISOString(),
    }],
  };
  try {
    UrlFetchApp.fetch(url, { method: "post", contentType: "application/json", payload: JSON.stringify(payload), muteHttpExceptions: true });
  } catch (err) { /* 알림이 실패해도 문의는 시트에 남아 있다 */ }
}
