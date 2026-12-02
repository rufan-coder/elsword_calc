// 엘소드 스펙 계산기 "문의하기": 디스코드 알림에 단 답장을 문의 시트로 넘기는 Cloudflare Worker.
//
// 왜 따로 있나: 디스코드는 Apps Script 에서 오는 봇 요청을 막는다 (403, code 40333).
// Apps Script 는 요청에 브라우저 같은 User-Agent 를 붙이고 그걸 바꿀 수 없어서다.
// Worker 는 디스코드가 봇에게 바라는 User-Agent("DiscordBot (...)")로 보낼 수 있다.
//
// 하는 일 (Cron Trigger 로 1분마다)
//   1. 알림 채널의 최근 메시지 50개를 읽는다.
//   2. 알림("새 문의 ABCD-EFGH")에 디스코드 "답장"으로 쓴 글 중 아직 ✅·❌ 가 없는 것을 고른다.
//   3. Apps Script 웹 앱으로 보낸다 (tools/contact-apps-script.gs 의 relay_). 시트에 들어간 답장에는 ✅,
//      넣을 곳이 없는 답장(번호가 시트에 없거나 글 없이 사진만 있다)에는 ❌ 를 단다.
//
// 설정 (README "문의하기 설정"과 같다)
//   1. https://dash.cloudflare.com 가입 → Workers & Pages → 만들기 → Hello World 로 시작 → 이름 정하고 배포.
//   2. [코드 편집] → 내용을 지우고 이 파일을 그대로 붙여 넣기 → 배포.
//   3. [설정] → 변수 및 비밀 → 추가 (아래 넷). 봇 토큰과 키는 "비밀"로 넣는다.
//        DISCORD_BOT_TOKEN   봇 토큰
//        DISCORD_CHANNEL_ID  알림 채널 ID
//        RELAY_KEY           Apps Script 에서 makeRelayKey 를 실행해 나온 키
//        CONTACT_URL         Apps Script 웹 앱 주소 (https://script.google.com/macros/s/.../exec)
//        OWNER_ID            (권장) 답장을 받을 사람의 디스코드 사용자 ID. 넣으면 이 사람의 답장만 사이트로 넘긴다.
//                            비워 두면 채널의 봇이 아닌 누구의 답장이든 넘긴다 (서버에 다른 사람이 있으면 그 사람 답장도 "루판의 답장"이 된다)
//                            디스코드 개발자 모드에서 내 이름 우클릭 → "사용자 ID 복사"
//   4. [설정] → 트리거 → Cron 트리거 추가 → "* * * * *" (1분마다).
//   무료 플랜으로 충분하다 (하루 1,440번 실행, 한 번에 요청 2~3개).

const API = "https://discord.com/api/v10";
const UA = "DiscordBot (https://github.com/rufan-coder/elsword_calc, 1.0)";
const OK = "✅", BAD = "❌";   // ✅ ❌
const TITLE_RE = /^새 문의 ([A-Z2-9]{4}-[A-Z2-9]{4})$/;   // 알림 제목 (contact-apps-script.gs 의 notify_)
const NEEDS = ["DISCORD_BOT_TOKEN", "DISCORD_CHANNEL_ID", "RELAY_KEY", "CONTACT_URL"];

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env).then(
      r => console.log(JSON.stringify(r)),
      e => console.error(String((e && e.stack) || e)),
    ));
  },
  // 주소로 열면 안내만 한다 (아무나 열어도 아무 일도 하지 않게)
  async fetch() {
    return new Response("엘소드 스펙 계산기 문의 답장 중계 Worker예요. 1분마다 스스로 돌아요.\n",
      { headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};

const discord = (env, path, init = {}) => fetch(API + path, {
  ...init,
  headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "User-Agent": UA, ...(init.headers || {}) },
});

/** 디스코드 메시지들(최신 것부터) 중 알림에 단, 아직 ✅·❌ 를 달지 않은 답장. owner 가 있으면 그 사람이 쓴 것만. 오래된 것부터 돌려준다 */
function pick(msgs, owner) {
  const out = [];
  for (const m of Array.isArray(msgs) ? msgs : []) {
    if (!m || m.webhook_id || (m.author && m.author.bot)) continue;   // 알림 자신, 봇
    if (owner && !(m.author && String(m.author.id) === String(owner).trim())) continue;   // 다른 사람의 답장은 넘기지 않는다
    if ((m.reactions || []).some(r => r.me && r.emoji && (r.emoji.name === OK || r.emoji.name === BAD))) continue;
    const ref = m.referenced_message, title = ref && ref.embeds && ref.embeds[0] && ref.embeds[0].title;
    const hit = title && TITLE_RE.exec(String(title));
    if (hit) out.push({ id: String(m.id), code: hit[1], text: String(m.content || "").trim(), at: m.timestamp });
  }
  return out.reverse();
}

async function run(env) {
  const missing = NEEDS.filter(k => !env[k]);
  if (missing.length) return { ok: false, error: "설정이 없어요: " + missing.join(", ") };

  const res = await discord(env, `/channels/${env.DISCORD_CHANNEL_ID}/messages?limit=50`);
  if (!res.ok) return { ok: false, error: `디스코드 메시지를 읽지 못했어요: ${res.status} ${(await res.text()).slice(0, 200)}` };
  const replies = pick(await res.json(), env.OWNER_ID);
  if (!replies.length) return { ok: true, replies: 0 };

  const r = await fetch(env.CONTACT_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ relay: env.RELAY_KEY, replies }),
  });
  let out = null;
  try { out = await r.json(); } catch (e) { /* 아래에서 실패로 */ }
  if (!out || !out.ok) return { ok: false, error: "Apps Script 가 받지 못했어요: " + ((out && out.error) || r.status) };

  for (const id of out.done || []) await react(env, id, OK);
  for (const id of out.bad || []) await react(env, id, BAD);
  return { ok: true, replies: replies.length, done: (out.done || []).length, bad: (out.bad || []).length };
}

/** 반응 달기. 너무 빠르다고(429) 하면 잠깐 기다렸다 다시 */
async function react(env, id, emoji) {
  for (let i = 0; i < 3; i++) {
    const res = await discord(env, `/channels/${env.DISCORD_CHANNEL_ID}/messages/${id}/reactions/${encodeURIComponent(emoji)}/@me`, { method: "PUT" });
    if (res.status !== 429) return res.ok;
    const body = await res.json().catch(() => ({}));
    await new Promise(ok => setTimeout(ok, Math.min(Number(body.retry_after) || 1, 5) * 1000));
  }
  return false;
}
