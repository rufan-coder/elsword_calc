// 문의하기: 글을 보내면 루판의 구글 시트에 한 줄씩 쌓이고 디스코드로 알림이 간다.
// 루판이 시트의 "답장" 칸에 적은 답은 이 화면의 "내 문의"에 보인다.
//
// 받는 쪽은 구글 시트에 붙인 Apps Script 웹 앱이다 (tools/contact-apps-script.gs, README "문의하기 설정").
// 그 웹 앱 주소가 CONTACT_URL 이다. 주소가 비어 있으면 메뉴에서 문의하기를 숨긴다 (그래서 언제 올려도 안전하다).
//
// 사진은 3장까지 붙인다 (파일 고르기, Ctrl+V 붙여넣기, 끌어다 놓기). 긴 변을 SHOT_SIDE 로 줄인 JPEG 로 보내고,
// 받는 쪽은 디스코드 알림에만 붙인다 (시트에는 장 수만 적는다).
//
// 보낸 문의의 번호는 이 브라우저에만 저장한다. 번호를 아는 사람만 그 문의와 답장을 볼 수 있고,
// 다른 기기에서는 번호를 넣어 찾는다. 캐릭터 저장과는 상관없이 하나다.
//
//   보내기   POST CONTACT_URL  { body, discord, version, website, shots: [{ type, data(base64) }] }  -> { ok, code } | { ok: false, error }
//   답장 보기 GET  CONTACT_URL?codes=A,B  -> { ok, items: [{ code, at, body, reply, repliedAt, shots }] }
// POST 는 text/plain 으로 보내서 브라우저가 따로 허락을 묻지 않게 한다 (Apps Script 웹 앱이 받는 방식).
//
// 위쪽 순수 함수는 저장소(store: getItem / setItem)를 받아서 Node 에서도 테스트한다.

import { $, esc } from "./dom.js";
import { BUILD } from "../build.js";

/** Apps Script 웹 앱 주소 (https://script.google.com/macros/s/.../exec). 비어 있으면 문의하기를 숨긴다 */
export const CONTACT_URL = "https://script.google.com/macros/s/AKfycbzHVtbU-0Vsher416MAM5YvIfDkuMJbzBSMdzFdiKKh6HlYo8yJ2fOZ59zRQO3vPjQ3/exec";

/**
 * Cloudflare Turnstile 사이트 키 (공개해도 되는 값). 비어 있으면 사람 확인 상자를 띄우지 않는다.
 * 받는 쪽은 스크립트 속성 TURNSTILE_SECRET 이 있을 때만 확인한다 (tools/contact-apps-script.gs 맨 위 "도배 막기")
 */
export const TURNSTILE_SITE_KEY = "0x4AAAAAAGcMCfBBuf-NzHRQ";
const TURNSTILE_JS = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";   // 문의하기 화면을 열 때만 내려받는다

export const CONTACT_KEY = "elsword-contact-v1";
export const MIN_BODY = 5, MAX_BODY = 1000, MAX_ID = 40;
export const COOLDOWN_SEC = 60;   // 한 브라우저에서 다시 보내기까지
export const MAX_MINE = 20;       // "내 문의"에 남겨 두는 개수
export const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/;
export const MAX_SHOTS = 3;              // 문의 하나에 붙이는 사진 (받는 쪽 MAX_SHOTS 와 같다)
export const SHOT_SIDE = 1920;           // 사진의 긴 변을 이만큼으로 줄여서 보낸다
export const SHOT_MAX_BYTES = 2000000;   // 줄인 뒤 한 장이 이보다 크면 더 줄인다 (받는 쪽은 MAX_SHOT_BYTES 까지 받는다)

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

/** 긴 변이 max 를 넘으면 비율을 지켜 줄인 크기 */
export function fitSize(w, h, max = SHOT_SIDE) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** 서버에서 받은 문의·답장을 "내 문의"에 반영한다 (모르는 번호는 넣지 않는다) */
export function mergeReplies(d, items) {
  for (const it of items || []) {
    const x = d.list.find(m => m.code === it.code);
    if (!x) continue;
    if (it.body) x.body = it.body;
    if (it.at) x.at = it.at;
    if (it.shots) x.shots = it.shots;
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

async function call(url, opts = {}, ms = 15000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    const text = await res.text();
    // 받는 쪽(Apps Script)이 오류 페이지(HTML)를 돌려주면 JSON 이 아니다. 알아보기 힘든 문구 대신 쉬운 말로 알린다
    try { return JSON.parse(text); } catch (e) { throw new Error("받는 곳이 알아볼 수 없는 답을 보냈어요. 잠시 뒤에 다시 해 주세요"); }
  } finally { clearTimeout(t); }
}
const sendInquiry = data => call(CONTACT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) },
  data.shots && data.shots.length ? 60000 : 15000);   // 사진이 있으면 올리는 데 더 걸린다
const fetchReplies = codes => call(`${CONTACT_URL}?codes=${encodeURIComponent(codes.join(","))}`);

// ----- 화면 -----

let store = null, mine = { list: [], lastSent: 0 }, tickTimer = null, lastFetch = 0;
let shots = [];   // 붙인 사진 [{ blob, url }] (보내면 비운다)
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
    return `<li class="contact-item"><div class="meta"><b>${esc(x.code)}</b>${x.at ? ` · ${esc(dateText(x.at))}` : ""}${x.shots ? ` · 사진 ${+x.shots}장` : ""}</div>` +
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

// ----- 사진 -----

function loadImage(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); ok(im); };
    im.onerror = () => { URL.revokeObjectURL(url); no(new Error("사진을 읽지 못했어요")); };
    im.src = url;
  });
}

/** 긴 변을 SHOT_SIDE 로 줄인 JPEG. 그래도 크면 더 줄인다 (투명한 곳은 흰색) */
async function shrink(file) {
  const im = await loadImage(file);
  let side = SHOT_SIDE, q = 0.9, blob = null;
  for (let i = 0; i < 4; i++) {
    const { w, h } = fitSize(im.naturalWidth, im.naturalHeight, side), c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h);
    blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", q));
    if (blob && blob.size <= SHOT_MAX_BYTES) return blob;
    side = Math.round(side * 0.75); q = 0.8;
  }
  throw new Error("사진이 너무 커요");
}

const toBase64 = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] || "");
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});

function renderShots() {
  const ul = $("contact-shots"), full = shots.length >= MAX_SHOTS;
  ul.innerHTML = shots.map((s, i) => `<li><img src="${s.url}" alt="붙인 사진 ${i + 1}"><button type="button" data-i="${i}" aria-label="사진 ${i + 1} 빼기" title="빼기">✕</button></li>`).join("");
  ul.hidden = !shots.length;
  $("contact-shot-file").disabled = full;
  $("contact-shot-pick").classList.toggle("off", full);
  $("contact-shot-count").textContent = `${shots.length} / ${MAX_SHOTS}`;
}

function clearShots() {
  for (const s of shots) URL.revokeObjectURL(s.url);
  shots = [];
  renderShots();
}

/** 파일·붙여넣기·끌어다 놓기로 받은 사진을 붙인다 (MAX_SHOTS 장까지) */
async function addShots(files) {
  const imgs = [...(files || [])].filter(f => f && /^image\//.test(f.type));
  if (!imgs.length) return;
  let over = 0, bad = 0;
  for (const f of imgs) {
    if (shots.length >= MAX_SHOTS) { over++; continue; }
    try {
      const blob = await shrink(f);
      if (shots.length >= MAX_SHOTS) { over++; continue; }   // 줄이는 동안 다른 사진이 먼저 들어왔다
      shots.push({ blob, url: URL.createObjectURL(blob) });
    } catch (err) { bad++; }
  }
  renderShots();
  if (bad) status("읽지 못한 사진이 있어요. 다른 사진으로 해 주세요.", "err");
  else if (over) status(`사진은 ${MAX_SHOTS}장까지 붙일 수 있어요.`, "err");
}

// ----- 사람 확인 (Cloudflare Turnstile) -----
// 대부분은 아무것도 누르지 않아도 몇 초 안에 통과한다. 받은 토큰은 한 번만 쓸 수 있어서 보낼 때마다 새로 받는다
const human = { token: "", widget: null, loading: null };

function loadHuman() {
  if (!TURNSTILE_SITE_KEY) return null;
  if (human.loading) return human.loading;
  human.loading = new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = TURNSTILE_JS; s.async = true;
    s.onload = ok; s.onerror = () => no(new Error("load"));
    document.head.appendChild(s);
  }).then(() => {
    human.widget = window.turnstile.render("#contact-human", {
      sitekey: TURNSTILE_SITE_KEY, action: "contact", language: "ko", theme: "auto",
      callback: t => { human.token = t; },
      "expired-callback": () => { human.token = ""; },
      "error-callback": () => { human.token = ""; },
    });
  }).catch(() => {
    human.loading = null;   // 다음에 다시 해 본다
    status("사람 확인 도구를 불러오지 못했어요. 광고 차단 프로그램을 잠시 끄거나 새로고침해 주세요.", "err");
  });
  return human.loading;
}

/** 토큰은 한 번만 쓸 수 있어서, 보낸 뒤에는 확인을 새로 받는다 */
function resetHuman() {
  human.token = "";
  try { if (human.widget != null) window.turnstile.reset(human.widget); } catch (e) { /* 위젯이 없다 */ }
}

async function onSubmit(e) {
  e.preventDefault();
  if (cooldownLeft(mine) > 0) return;
  const body = $("contact-body").value.trim(), discord = $("contact-discord").value.trim().slice(0, MAX_ID);
  if (body.length < MIN_BODY) { status(`문의 내용을 ${MIN_BODY}자 이상 적어 주세요.`, "err"); $("contact-body").focus(); return; }
  if (TURNSTILE_SITE_KEY && !human.token) {
    loadHuman();
    status("사람인지 확인하는 중이에요. 아래 확인이 끝나면 다시 눌러 주세요.", "err");
    return;
  }
  const b = $("contact-send");
  b.disabled = true; b.textContent = shots.length ? "사진과 같이 보내는 중…" : "보내는 중…";
  try {
    const n = shots.length, data = await Promise.all(shots.map(s => toBase64(s.blob)));
    const r = await sendInquiry({ body: body.slice(0, MAX_BODY), discord, version: BUILD, website: $("contact-website").value,
      shots: data.map(d => ({ type: "image/jpeg", data: d })), turnstile: human.token });
    if (!r || !r.ok || !CODE_RE.test(r.code)) throw new Error((r && r.error) || "답을 받지 못했어요");
    const dropped = Math.max(0, Math.min(n, +r.dropped || 0));   // 받는 쪽의 사진 하루 한도를 넘어 뺀 장 수
    addMine(mine, { code: r.code, at: new Date().toISOString(), body: body.slice(0, MAX_BODY), shots: n - dropped });
    mine.lastSent = Date.now();
    save();
    $("contact-body").value = ""; $("contact-body").dispatchEvent(new Event("input"));
    clearShots();
    status(`보냈어요! 문의 번호는 ${r.code}예요. 답장은 오른쪽 "내 문의"에서 볼 수 있어요. 다른 기기에서 보려면 번호를 적어 두세요.` +
      (dropped ? ` 오늘은 사진이 많이 와서 사진 ${dropped}장은 빼고 글만 보냈어요. 필요하면 디코로 보내 주세요.` : ""), "ok");
    renderList();
  } catch (err) {
    status(err.name === "AbortError" || err instanceof TypeError
      ? "보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 쓴 내용은 그대로 있어요."
      : `보내지 못했어요: ${err.message}`, "err");
  }
  if (TURNSTILE_SITE_KEY) resetHuman();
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
  $("contact-shot-file").addEventListener("change", e => { addShots(e.target.files); e.target.value = ""; });
  $("contact-shots").addEventListener("click", e => {
    const b = e.target.closest("button[data-i]");
    if (!b) return;
    const [s] = shots.splice(+b.dataset.i, 1);
    if (s) URL.revokeObjectURL(s.url);
    renderShots();
  });
  // Ctrl+V: 문의하기 화면에서 사진을 붙여넣으면 붙인다 (글자도 같이 있으면 글자는 그대로 붙여넣는다)
  document.addEventListener("paste", e => {
    if (document.body.dataset.page !== "contact" || !e.clipboardData) return;
    const files = [...e.clipboardData.files].filter(f => /^image\//.test(f.type));
    if (!files.length) return;
    if (!e.clipboardData.getData("text/plain")) e.preventDefault();
    addShots(files);
  });
  const form = $("contact-form");
  form.addEventListener("dragover", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); form.classList.add("drag"); } });
  form.addEventListener("dragleave", e => { if (!form.contains(e.relatedTarget)) form.classList.remove("drag"); });
  form.addEventListener("drop", e => {
    form.classList.remove("drag");
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    addShots(e.dataTransfer.files);
  });
  renderShots();
  tick();
  renderList();
  updateDot();
  refresh();   // 새 답장이 있으면 메뉴에 점
}

/** 문의하기 화면을 볼 때: 목록을 그리고 답장을 받아 온 뒤 본 것으로 표시 */
export function showContact() {
  if (!contactEnabled()) return;
  loadHuman();   // 문의하기 화면을 처음 볼 때 사람 확인을 준비한다
  renderList();
  markSeen(mine); save(); updateDot();
  refresh();
}
