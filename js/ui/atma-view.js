// "아트마 시줌" 탭: 아트마 악세의 시줌(추가효과·감정) 줄을 바꾸면 DPS가 얼마나 달라지고, 스탯이 어떻게 되는지 (js/calc/atma.js).

import { $, esc, signed, josa, trimPct } from "./dom.js";
import { LINE_SLOTS, LINE_COUNT, LINE_KINDS, lineKinds, lineLabel } from "../data/atma-lines.js";
import { compareLines } from "../calc/atma.js";
import { STAT_NAMES } from "../calc/gear.js";
import { socketPartner } from "./gear-view.js";

const LINES = Array.from({ length: LINE_COUNT }, (_, i) => i + 1);
/** 입력칸 id (state.js 가 저장한다) */
export const ATMA_IDS = ["atma_slot", ...LINES.map(i => "atma_now" + i), ...LINES.map(i => "atma_next" + i)];
const lineSelects = () => LINES.flatMap(i => [$("atma_now" + i), $("atma_next" + i)]);

/** 부위 칸과 줄 칸을 채운다. 저장값을 불러오기 전에 부른다 (줄 칸은 어느 부위의 옵션이든 받을 수 있게 모든 옵션으로 채워 둔다) */
export function initAtma() {
  $("atma_slot").innerHTML = LINE_SLOTS.map(s => `<option value="${s.key}">${esc(s.name)}</option>`).join("");
  const all = Object.keys(LINE_KINDS).map(k => `<option value="${k}">${esc(LINE_KINDS[k].name)}</option>`).join("");
  for (const e of lineSelects()) e.innerHTML = all;
  shownSlot = null;
}

/** 줄 칸을 고른 부위의 옵션(수치 포함)으로 바꾼다. 그 부위에 없는 옵션을 골라 뒀으면 "해당 없음"으로 */
let shownSlot = null;
function syncOptions(slot) {
  if (slot === shownSlot) return;
  const keys = lineKinds(slot), html = keys.map(k => `<option value="${k}">${esc(lineLabel(slot, k))}</option>`).join("");
  for (const e of lineSelects()) { const v = e.value; e.innerHTML = html; e.value = keys.includes(v) ? v : "none"; }
  shownSlot = slot;
}

const SOCKET_STAT = { crit: "크리", maxi: "극대" };
/** 소켓 교체 목록 -> "크리 6% → 사냥석 (보뎀 2.5%) 1칸" */
function swapText(swaps) {
  const by = new Map();
  for (const x of swaps) { const t = x.dir < 0 ? `${SOCKET_STAT[x.k]} 6% → ${x.name}` : `${x.name} → ${SOCKET_STAT[x.k]} 6%`; by.set(t, (by.get(t) || 0) + 1); }
  return [...by].map(([t, n]) => `${t} ${n}칸`).join(", ");
}

/** 바꾼 뒤 스탯 표에 보여 줄 칸 (스펙 계산의 입력칸 순서) */
const SHOWN = ["crit", "crit_dmg", "maxi", "atk_pct", "boss", "all_skill", "cho", "gang", "polar", "add", "hp_over", "hp_under", "hp100", "adapt", "super_adapt"];
const OVER_NAME = { polar: "양극화", adapt: "적응력" };
const pct = x => (x * 100).toFixed(2) + "%";
const pp = d => (d >= 0 ? "+" : "−") + (Math.abs(d) * 100).toFixed(2).replace(/\.?0+$/, "") + "%p";
const sameLines = (a, b) => a.filter(k => k !== "none").sort().join() === b.filter(k => k !== "none").sort().join();

export function renderAtma(ctx) {
  if (!LINE_SLOTS.some(s => s.key === $("atma_slot").value)) $("atma_slot").value = LINE_SLOTS[1].key;   // 저장값이 이상하면 영락
  const slot = $("atma_slot").value;
  syncOptions(slot);
  const now = LINES.map(i => $("atma_now" + i).value), next = LINES.map(i => $("atma_next" + i).value);
  const out = $("atma-out");
  if (sameLines(now, next)) { out.innerHTML = `<p class="hint">"바꿀 줄"을 지금 줄과 다르게 고르면 DPS 변화와 바꾼 뒤 스탯을 보여 줘요.</p>`; return; }

  const partner = socketPartner(), r = compareLines(ctx, slot, now, next, { partner });
  const critMaxi = !!(r.delta.crit || r.delta.maxi), plain = r.sockets ? r.sockets.gain : r.raw;
  const town = (ctx.setup && ctx.setup.town_adapt) || 0, shown = (k, v) => trimPct(k === "adapt" ? v + town : v);   // 적응력은 마을 버프 포함으로 보여 준다

  // 결과 한 줄. 상한을 넘으면 넘친 만큼 보정했을 때가 먼저, 보정하지 않았을 때를 뒤에
  const word = v => v > 5e-5 ? "올라요" : v < -5e-5 ? "내려가요" : "그대로예요";
  let html;
  if (r.fix) {
    const names = r.fix.keys.map(k => OVER_NAME[k]).join("·");
    html = `<p class="verdict">바꾸면 DPS가 <b>${signed(r.fix.gain)}</b> ${word(r.fix.gain)} (넘친 ${names} 보정 기준). 보정하지 않으면 ${signed(plain)}예요.</p>`;
  } else {
    html = `<p class="verdict">바꾸면 DPS가 <b>${signed(r.raw)}</b> ${word(r.raw)}.` +
      (r.sockets ? ` 크리·극대 소켓도 바꾸면 <b>${signed(r.sockets.gain)}</b>까지 올라요.` : "") + `</p>`;
  }

  const notes = [];
  if (r.sockets) notes.push(`소켓 교체: ${esc(swapText(r.sockets.swaps))} (줄을 바꿔서 바뀐 크리·극대만큼 바꿔 봤어요)`);
  // 상한 초과: 넘친 만큼을 다른 데서 빼서 보정한다고 보고, 줄이 올린 만큼을 상한 바로 아래에서 셌다. 그래도 오르면 바꾸는 게 좋다
  if (r.fix) {
    const names = r.fix.keys.map(k => OVER_NAME[k]).join("·");
    notes.push(`바꾸면 ${r.fix.keys.map(k => `${OVER_NAME[k]}${josa(OVER_NAME[k], "이", "가")} 상한(60%)을 ${trimPct(r.over[k])}`).join(", ")} 넘어요. ` +
      `넘친 만큼을 다른 장비·소켓에서 빼서 보정한다고 보고, 줄이 올린 만큼을 상한 바로 아래(${r.fix.keys.map(k => `${OVER_NAME[k]} ${shown(k, r.fix.from[k])} → ${shown(k, r.fix.to[k])}`).join(", ")})에서 셌어요 (가장 적게 오르는 경우).` +
      (r.fix.gain > 5e-5 ? ` <b>${names}${josa(names, "을", "를")} 보정할 수 있으면 좋아요. 바꾸는 게 좋아요.</b> <a href="#gear">악세 세팅</a>에서 확인해 보세요.` : ""));
  }
  if (r.blank.length) notes.push(`스펙 계산의 ${r.blank.map(k => `"${esc(STAT_NAMES[k] || k)}"`).join(", ")} 칸이 비어 있어 그 옵션은 계산에서 빠졌어요.`);
  if (notes.length) html += `<ul class="hint-list atma-notes">${notes.map(n => `<li>${n}</li>`).join("")}</ul>`;

  // 바꾼 뒤 스탯 (바뀌는 칸만)
  const { win } = ctx, after = r.sockets && r.sockets.gain > r.raw ? r.sockets.win : r.after;
  const overSpan = k => OVER_NAME[k] && r.over[k] > 1e-9
    ? `<span class="over" title="60%를 넘은 만큼은 DPS에 안 들어가요${k === "adapt" ? " (마을 버프 포함)" : ""}">상한 ${trimPct(r.over[k])} 초과</span>` : "";
  const rows = SHOWN.filter(k => typeof win[k] === "number" && Math.abs(after[k] - win[k]) > 5e-7).map(k =>
    `<tr class="diff"><td>${esc(STAT_NAMES[k] || k)}</td><td class="num">${pct(win[k])}</td><td class="num">${pct(after[k])}${overSpan(k)}</td><td class="num">${pp(after[k] - win[k])}</td></tr>`);
  if (rows.length) html += `<div class="sub">바꾼 뒤 스탯${after !== r.after ? " (소켓 교체 포함)" : ""}</div>` +
    `<div class="tbl-wrap"><table class="gear-out stats"><thead><tr><th>스탯</th><th class="num">지금</th><th class="num">바꾼 뒤</th><th class="num">변화</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;

  // 계산 기준
  const assume = [
    `스탯창 값에는 지금 줄이 이미 들어 있다고 보고, 지금 줄을 빼고 바꿀 줄을 더해서 계산해요.`,
    `양극화·적응력이 상한(60%)을 넘으면 넘친 만큼을 보정했을 때(줄이 올린 만큼을 상한 바로 아래에서 셈)와 보정하지 않았을 때(넘친 만큼은 버려짐)를 같이 보여 줘요. 적응력 상한은 마을 버프를 포함해서 봐요.`,
    `크리티컬·극대화는 점감이 다시 걸린 값이에요.`,
  ];
  if (critMaxi) assume.push(partner ? `크리·극대가 바뀌면 악세 세팅처럼 바뀐 만큼 소켓을 소켓 교체 기준 마법석(지금: ${esc(partner.name)})과 바꿔 봐요.`
    : `악세 세팅의 소켓 교체 기준이 "교체 X"라서 크리·극대 소켓은 그대로 둬요.`);
  html += `<ul class="assume">${assume.map(a => `<li>${a}</li>`).join("")}</ul>`;
  out.innerHTML = html;
}
