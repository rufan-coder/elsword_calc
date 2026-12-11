// 시작점. 각 화면 모듈을 묶고, 입력이 바뀔 때마다 전체를 다시 계산해 그린다.
//
//   입력칸 --readInputs()--> 스탯창 값·버프 --resolve()--> 실전 수치 --> 각 탭이 자기 결과를 그림

import { $ } from "./ui/dom.js";
import { DEFAULTS, KEY as SPEC_KEY, loadState, snapshot, save, readSaved, saveTab, readTab, fillClassSkill } from "./ui/state.js";
import { initInputs, readInputs } from "./ui/inputs.js";
import { renderSummary } from "./ui/summary.js";
import { initCompare, renderCompare } from "./ui/compare-view.js";
import { renderCkb } from "./ui/ckb-view.js";
import { initSocket, renderSocket, syncSocketControls } from "./ui/socket-view.js";
import { initAtma, renderAtma } from "./ui/atma-view.js";
import { initScreenshot, clearFilled } from "./ui/screenshot-view.js";
import { initSteps } from "./ui/steps-view.js";
import { initGear, renderGear, syncBuffItems, resyncBuffItems, gearSaveText, fillGearFromSpecShot, KEY as GEAR_KEY } from "./ui/gear-view.js";
import { initChars, renderChars } from "./ui/chars.js";
import { DATA_PATCH } from "./data/patch.js";
import { initContact, showContact, contactEnabled } from "./ui/contact.js";
import { renderUpdates } from "./ui/update-view.js";
import { resolve } from "./calc/stats.js";
import { BUILD } from "./build.js";

const TABS = ["compare", "ckb", "socket", "atma"];
const PAGES = ["spec", "gear", "update", "contact"];   // 위 메뉴: 스펙 계산, 악세 세팅, 업데이트, 문의하기 (문의하기는 주소가 있을 때만)
let tab = "compare", page = "spec";
let defaultSnapshot = "";

function setTab(name) {
  tab = TABS.includes(name) ? name : "compare";
  for (const t of TABS) { $("tab-" + t).setAttribute("aria-selected", t === tab); $("pane-" + t).hidden = t !== tab; }
  saveTab(tab);
}

/** 위 메뉴로 화면을 바꾼다 (주소 끝의 #spec, #gear, #update, #contact) */
function setPage(name) {
  page = PAGES.includes(name) && (name !== "contact" || contactEnabled()) ? name : "spec";
  document.body.dataset.page = page;
  for (const p of PAGES) $("page-" + p).hidden = p !== page;
  for (const a of document.querySelectorAll(".menu a")) a.toggleAttribute("aria-current", a.dataset.page === page);
}

/** 결과 쪽이 화면 높이에 다 들어올 때만 스크롤을 따라오게 한다 */
function fitSticky() {
  for (const col of document.querySelectorAll(".page:not([hidden]) .col.results")) {
    col.classList.remove("stick");
    col.classList.toggle("stick", col.offsetHeight <= window.innerHeight - 24);
  }
}

// 크극 최적화는 한 번에 약 200만 가지를 계산해서(PC에서 약 20ms) 글자를 칠 때마다 하면 휴대폰에서 버벅인다.
// 그래서 글자 입력(input) 중에는 미뤘다가 입력이 0.15초 멈추면 계산한다. 그 밖의 경우(목록 고르기, 탭 바꾸기 등)는 바로 계산한다
let ckbTimer = null;
function renderCkbSoon(ctx, typing) {
  clearTimeout(ckbTimer);
  if (!typing) { renderCkb(ctx); return; }
  ckbTimer = setTimeout(() => { renderCkb(ctx); fitSticky(); }, 150);
}

function render(e) {
  if (page === "contact" || page === "update") return;   // 문의하기·업데이트 화면에서는 계산할 것이 없다 (글을 쓸 때마다 다시 계산하지 않게)
  syncBuffItems();   // 버프 세팅의 얼상·귀걸이 = 악세 세팅 "지금"의 일반 악세
  const input = readInputs();
  const ctx = Object.assign(input, { base: resolve(input.win, input.job, input.resist, input.setup) });

  if (page === "gear") renderGear(ctx);
  else {
    renderSummary(ctx);
    renderCompare(ctx);
    if (tab === "ckb") renderCkbSoon(ctx, !!e && e.type === "input");      // 최적화는 계산이 무거워서 보고 있는 탭만 그린다
    else clearTimeout(ckbTimer);
    if (tab === "socket") renderSocket(ctx);
    if (tab === "atma") renderAtma(ctx);
  }
  fitSticky();
  renderChars($("cls").value);

  const snap = snapshot();
  $("example-note").hidden = JSON.stringify(snap) !== defaultSnapshot;   // 예시 값 그대로일 때만 안내를 보여 준다
  save(snap);
}

// ----- 시작 -----
function start() {
  $("data-patch").textContent = `데이터 기준: ${DATA_PATCH} 패치 · `;
  $("site-ver").textContent = BUILD;   // 제목 옆 버전 (누르면 업데이트 내역)
  renderUpdates();
  initChars(SPEC_KEY, GEAR_KEY, DEFAULTS.cls, key => key === SPEC_KEY ? JSON.stringify(snapshot()) : gearSaveText());   // 캐릭터를 바꿀 때는 저장값을 갈아 끼우고 페이지를 다시 연다. 마지막 인자: 이 탭이 그 키에 저장할 글
  initInputs();
  initAtma();   // 아트마 추가효과 탭의 고르는 칸 (저장값을 넣기 전에 채워 둔다)
  loadState(DEFAULTS);
  defaultSnapshot = JSON.stringify(snapshot());
  const saved = readSaved();
  if (saved) loadState(saved);
  syncSocketControls();

  $("cls").addEventListener("change", () => fillClassSkill(""));   // 전직을 바꾸면 선택 스킬 칸을 그 전직의 기본값으로 먼저 맞춘다 (아래 render보다 먼저 실행됨)
  const wrap = document.querySelector(".wrap");
  wrap.addEventListener("input", render);
  wrap.addEventListener("change", render);
  initCompare(render);
  initSocket();
  initScreenshot(render, fillGearFromSpecShot);   // 스크린샷에 캐릭터 창도 보이면 악세 세팅의 지금 세팅도 같이 채운다
  initGear(render);
  initSteps(!!saved);   // 입력 단계 탭 (스크린샷 · 스탯창 값 · 버프 세팅)
  initContact();
  window.addEventListener("hashchange", () => { setPage(location.hash.slice(1)); if (page === "contact") showContact(); render(); window.scrollTo(0, 0); });
  setPage(location.hash.slice(1));
  if (page === "contact") showContact();
  $("reset").addEventListener("click", () => { loadState(DEFAULTS); resyncBuffItems(); syncSocketControls(); clearFilled(); render(); });
  document.querySelector(".tabs").addEventListener("click", e => {
    const b = e.target.closest('[role="tab"]');
    if (b) { setTab(b.id.slice(4)); render(); }
  });
  window.addEventListener("resize", fitSticky);

  setTab(readTab());
  render();
}

// 화면(index.html)과 스크립트의 배포 버전이 다르면 예전 파일이 섞여 열린 것이다.
// 파일을 새로 받아 다시 열고(index.html 의 __refreshFiles), 이미 한 번 해 봤다면 그냥 시작한다.
const pageBuild = document.querySelector('meta[name="build"]')?.content;
const mixed = !!pageBuild && pageBuild !== BUILD;
if (!(mixed && window.__refreshFiles && window.__refreshFiles())) {
  start();
  window.__appReady = true;   // 여기까지 왔으면 정상으로 열린 것. 이후의 오류로는 다시 열지 않는다
  if (!mixed) { try { sessionStorage.removeItem("elsword-calc-refreshed"); } catch (e) { /* 저장이 막힌 환경 */ } }
}
