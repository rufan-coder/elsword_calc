// 문의하기: 글을 보내면 루판의 구글 시트에 한 줄씩 쌓이고 디스코드로 알림이 간다.
// 루판이 시트의 "답장" 칸에 적은 답은 이 화면의 "내 문의"에 보인다.
//
// 받는 쪽은 구글 시트에 붙인 Apps Script 웹 앱이다 (tools/contact-apps-script.gs, README "문의하기 설정").
// 그 웹 앱 주소가 CONTACT_URL 이다. 주소가 비어 있으면 메뉴에서 문의하기를 숨긴다 (그래서 언제 올려도 안전하다).
//
// 보낸 문의의 번호는 이 브라우저에만 저장한다. 번호를 아는 사람만 그 문의와 답장을 볼 수 있고,
// 다른 기기에서는 번호를 넣어 찾는다. 캐릭터 저장과는 상관없이 하나다.
//
//   보내기   POST CONTACT_URL  { body, discord, version, website }  -> { ok, code } | { ok: false, error }
//   답장 보기 GET  CONTACT_URL?codes=A,B                              -> { ok, items: [{ code, at, body, reply, repliedAt }] }
// POST 는 text/plain 으로 보내서 브라우저가 따로 허락을 묻지 않게 한다 (Apps Script 웹 앱이 받는 방식).
//
// 위쪽 순수 함수는 저장소(store: getItem / setItem)를 받아서 Node 에서도 테스트한다.

import { $, esc } from "./dom.js";
import { BUILD } from "../build.js";

/** Apps Script 웹 앱 주소 (https://script.google.com/macros/s/.../exec). 비어 있으면 문의하기를 숨긴다 */
export const CONTACT_URL = "https://script.google.com/macros/s/AKfycbzHVtbU-0Vsher416MAM5YvIfDkuMJbzBSMdzFdiKKh6HlYo8yJ2fOZ59zRQO3vPjQ3/exec";

export const CONTACT_KEY = "elsword-contact-v1";
export const MIN_BODY = 5, MAX_BODY = 1000, MAX_ID = 40;
export const COOLDOWN_SEC = 60;   // 한 브라우저에서 다시 보내기까지
export const MAX_MINE = 20;       // "내 문의"에 남겨 두는 개수
export const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/;

export const contactEnabled = () => !!CONTACT_URL;

/** 사용자가 넣은 문의 번호를 "ABCD-EFGH" 꼴로. 꼴이 맞지 않으면 null */
export function normalizeCode(s) {
  const t = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const code = t.length === 8 ? `${t.slice(0, 4)}-${t.slice(4)}` : "";
  return CODE_RE.test(code) ? code : null;
}

// ----- 저장 -----

/** 저장된 "내 문의": { list: [{ code, at, body, reply, repliedAt, seenAt }], lastSent }. 못 읽으면 빈 것 */
export function readMine(store) {
  try {
    const d = JSON.parse(store.getItem(CONTACT_KEY) || "null");
    if (d && Array.isArray(d.list)) return { list: d.list.filter(x => x && CODE_RE.test(x.code)), lastSent: +d.lastSent || 0 };
  } catch (e) { /* 못 읽으면 빈 것으로 */ }
  return { list: [], lastSent: 0 };
}

export const writeMine = (store, d) => store.setItem(CONTACT_KEY, JSON.stringify(d));

/** 새로 보낸(또는 번호로 찾은) 문의를 맨 위에 넣는다. 같은 번호는 하나만, 최대 MAX_MINE 개 */
export function addMine(d, item) {
  d.list = [{ reply: "", repliedAt: null, seenAt: null, ...item }].concat(d.list.filter(x => x.code !== item.code)).slice(0, MAX_MINE);
  return d;
}

/** 서버에서 받은 문의·답장을 "내 문의"에 반영한다 (모르는 번호는 넣지 않는다) */
export function mergeReplies(d, items) {
  for (const it of items || []) {
    const x = d.list.find(m => m.code === it.code);
    if (!x) continue;
    if (it.body) x.body = it.body;
    if (it.at) x.at = it.at;
    x.reply = it.reply || "";
    x.repliedAt = it.reply ? (it.repliedAt || x.repliedAt || "") : null;
  }
  return d;
}

/** 아직 안 본 답장 (답장이 새로 달렸거나 바뀐 것) */
const isUnseen = x => !!x.reply && x.seenAt !== (x.repliedAt || x.reply);
export const unseenCount = d => d.list.filter(isUnseen).length;
export function markSeen(d) {
  for (const x of d.list) if (x.reply) x.seenAt = x.repliedAt || x.reply;
  return d;
}

/** 다시 보낼 수 있을 때까지 남은 초 (0 이면 지금 보낼 수 있다) */
export const cooldownLeft = (d, now = Date.now()) => Math.max(0, Math.ceil((d.lastSent + COOLDOWN_SEC * 1000 - now) / 1000));

// ----- 서버 -----

async function call(url, opts = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    return await res.json();
  } finally { clearTimeout(t); }
}
const sendInquiry = data => call(CONTACT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) });
const fetchReplies = codes => call(`${CONTACT_URL}?codes=${encodeURIComponent(codes.join(","))}`);

// ----- 화면 -----

let store = null, mine = { list: [], lastSent: 0 }, tickTimer = null, lastFetch = 0;
const save = () => { try { writeMine(store, mine); } catch (e) { /* 저장이 막힌 환경 */ } };
const link = () => document.querySelector('.menu a[data-page="contact"]');

function dateText(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return "";
  const p = n => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function status(text, kind) {
  const s = $("contact-status");
  s.textContent = text; s.className = "contact-status " + kind; s.hidden = false;
}

/** 메뉴의 "문의하기"에 새 답장 점 */
function updateDot() {
  const a = link();
  if (a) a.classList.toggle("new", unseenCount(mine) > 0);
}

function renderList() {
  const ul = $("contact-list");
  if (!mine.list.length) { ul.innerHTML = `<li class="contact-empty">아직 보낸 문의가 없어요.</li>`; return; }
  ul.innerHTML = mine.list.map(x => {
    const reply = x.reply
      ? `<div class="contact-reply${isUnseen(x) ? " new" : ""}"><span class="who">루판의 답장${x.repliedAt ? ` · ${esc(dateText(x.repliedAt))}` : ""}</span><p>${esc(x.reply)}</p></div>`
      : `<div class="contact-wait">답장을 기다리고 있어요.</div>`;
    return `<li class="contact-item"><div class="meta"><b>${esc(x.code)}</b>${x.at ? ` · ${esc(dateText(x.at))}` : ""}</div>` +
      `<p class="q">${esc(x.body || "(내용을 불러오지 못했어요)")}</p>${reply}</li>`;
  }).join("");
}

function tick() {
  const left = cooldownLeft(mine), b = $("contact-send");
  if (left > 0) { b.disabled = true; b.textContent = `${left}초 뒤에 다시 보낼 수 있어요`; if (!tickTimer) tickTimer = setInterval(tick, 1000); }
  else { b.disabled = false; b.textContent = "문의 보내기"; clearInterval(tickTimer); tickTimer = null; }
}

/** 저장된 번호들의 답장을 받아 온다. force 가 아니면 30초에 한 번만 */
async function refresh(force = false) {
  if (!mine.list.length || (!force && Date.now() - lastFetch < 30000)) return;
  lastFetch = Date.now();
  try {
    const r = await fetchReplies(mine.list.map(x => x.code));
    if (r && r.ok) { mergeReplies(mine, r.items); save(); }
  } catch (e) { /* 다음에 다시 */ }
  if (document.body.dataset.page === "contact") { renderList(); markSeen(mine); save(); }
  updateDot();
}

async function onSubmit(e) {
  e.preventDefault();
  if (cooldownLeft(mine) > 0) return;
  const body = $("contact-body").value.trim(), discord = $("contact-discord").value.trim().slice(0, MAX_ID);
  if (body.length < MIN_BODY) { status(`문의 내용을 ${MIN_BODY}자 이상 적어 주세요.`, "err"); $("contact-body").focus(); return; }
  const b = $("contact-send");
  b.disabled = true; b.textContent = "보내는 중…";
  try {
    const r = await sendInquiry({ body: body.slice(0, MAX_BODY), discord, version: BUILD, website: $("contact-website").value });
    if (!r || !r.ok || !CODE_RE.test(r.code)) throw new Error((r && r.error) || "답을 받지 못했어요");
    addMine(mine, { code: r.code, at: new Date().toISOString(), body: body.slice(0, MAX_BODY) });
    mine.lastSent = Date.now();
    save();
    $("contact-body").value = ""; $("contact-body").dispatchEvent(new Event("input"));
    status(`보냈어요! 문의 번호는 ${r.code}예요. 답장은 오른쪽 "내 문의"에서 볼 수 있어요. 다른 기기에서 보려면 번호를 적어 두세요.`, "ok");
    renderList();
  } catch (err) {
    status(err.name === "AbortError" || err instanceof TypeError
      ? "보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 쓴 내용은 그대로 있어요."
      : `보내지 못했어요: ${err.message}`, "err");
  }
  tick();
}

async function onFind(e) {
  e.preventDefault();
  const code = normalizeCode($("contact-code").value);
  if (!code) { status("문의 번호를 확인해 주세요 (예: K7P2-9QXA).", "err"); return; }
  try {
    const r = await fetchReplies([code]);
    const it = r && r.ok && (r.items || []).find(x => x.code === code);
    if (!it) { status(`${code} 문의를 찾지 못했어요.`, "err"); return; }
    addMine(mine, { code, at: it.at, body: it.body });
    mergeReplies(mine, [it]);
    save(); renderList(); markSeen(mine); save(); updateDot();
    $("contact-code").value = "";
    status(`${code} 문의를 "내 문의"에 넣었어요.`, "ok");
  } catch (err) { status("찾지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.", "err"); }
}

/** 문의하기를 연다. 주소가 없으면 메뉴를 숨긴 채로 둔다 */
export function initContact() {
  if (!contactEnabled()) return;
  try { store = window.localStorage; mine = readMine(store); } catch (e) { store = null; }
  if (link()) link().hidden = false;
  $("contact-ver").textContent = BUILD;
  $("contact-body").addEventListener("input", () => {
    const n = $("contact-body").value.length, c = $("contact-count");
    c.textContent = `${n} / ${MAX_BODY}`; c.classList.toggle("over", n >= MAX_BODY);
  });
  $("contact-form").addEventListener("submit", onSubmit);
  $("contact-find").addEventListener("submit", onFind);
  $("contact-refresh").addEventListener("click", () => refresh(true));
  tick();
  renderList();
  updateDot();
  refresh();   // 새 답장이 있으면 메뉴에 점
}

/** 문의하기 화면을 볼 때: 목록을 그리고 답장을 받아 온 뒤 본 것으로 표시 */
export function showContact() {
  if (!contactEnabled()) return;
  renderList();
  markSeen(mine); save(); updateDot();
  refresh();
}
