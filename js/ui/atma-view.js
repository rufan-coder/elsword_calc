// "아트마 추가효과" 탭: 아트마 악세의 추가효과(감정) 줄을 바꾸면 DPS가 얼마나 달라지는지.
// 정령석·크리극대 소켓처럼 장비를 안 바꾸고 맞출 수 있는 것은 같이 맞춰 본다 (js/calc/atma.js).

import { $, esc, signed } from "./dom.js";
import { LINE_SLOTS, LINE_COUNT, LINE_KINDS, lineKinds, lineLabel } from "../data/atma-lines.js";
import { compareLines, lineValues, SOCKET_RANGE } from "../calc/atma.js";
import { STAT_NAMES } from "../calc/gear.js";
import { tuneInputs } from "./gear-view.js";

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

/** 맞추기 설명: "정령석 양극화 → 물마 1개, 크리 6% → 사냥석 (보뎀 2.5%) 1칸" */
function adjText(adj, partner) {
  const out = [];
  if (adj.spirit > 0) out.push(`정령석 물마 → 양극화 ${adj.spirit}개`);
  if (adj.spirit < 0) out.push(`정령석 양극화 → 물마 ${-adj.spirit}개`);
  for (const [k, name] of [["crit", "크리"], ["maxi", "극대"]]) {
    if (adj[k] > 0) out.push(`${partner.name} → ${name} 6% ${adj[k]}칸`);
    if (adj[k] < 0) out.push(`${name} 6% → ${partner.name} ${-adj[k]}칸`);
  }
  return out.join(", ");
}

const pctOf = v => +(v * 100).toFixed(2) + "%";
const OVER_NAME = { adapt: "적응력", polar: "양극화" };
const overKeys = over => Object.keys(OVER_NAME).filter(k => over[k] > 1e-9);
/** 줄 때문에 새로 상한을 넘은 양: "상한 2% 초과" (그 줄의 스탯이 아니면 스탯 이름도) */
const overSpan = (over, key) => {
  const ks = overKeys(over);
  return ks.length ? ` <span class="over" title="60%를 넘은 만큼은 DPS에 안 들어가요">${ks.map(k => `${k === key ? "" : OVER_NAME[k] + " "}상한 ${pctOf(over[k])} 초과`).join(", ")}</span>` : "";
};
const sameLines = (a, b) => a.filter(k => k !== "none").sort().join() === b.filter(k => k !== "none").sort().join();
const anyAdj = a => !!(a.spirit || a.crit || a.maxi);

export function renderAtma(ctx) {
  if (!LINE_SLOTS.some(s => s.key === $("atma_slot").value)) $("atma_slot").value = LINE_SLOTS[1].key;   // 저장값이 이상하면 영락
  const slot = $("atma_slot").value;
  syncOptions(slot);
  const now = LINES.map(i => $("atma_now" + i).value), next = LINES.map(i => $("atma_next" + i).value);
  const out = $("atma-out");
  const { spiritPolar, partner } = tuneInputs(), opts = { spiritPolar, partner };
  const r = compareLines(ctx, slot, now, next, opts), same = sameLines(now, next);
  const slotName = LINE_SLOTS.find(s => s.key === slot).name;

  // 결과 한 줄: 그대로 바꿨을 때, 정령석·소켓을 맞춘 상태끼리
  let verdict;
  if (same) verdict = `지금 줄과 바꿀 줄이 같아요. "바꿀 줄"을 골라 보거나, 아래 옵션별 1줄 가치를 보세요.`;
  else {
    const word = v => v > 5e-5 ? "올라요" : v < -5e-5 ? "내려가요" : "그대로예요";
    verdict = `그대로 바꾸면 DPS가 <b>${signed(r.raw)}</b> ${word(r.raw)}.`;
    if (r.tuned > r.raw + 5e-6) verdict += ` 정령석·소켓까지 맞추면 <b>${signed(r.tuned)}</b>까지 올라요.`;
    else if (r.tuned < r.raw - 5e-6) verdict += ` 정령석·소켓을 맞춘 상태끼리 비교하면 <b>${signed(r.tuned)}</b>예요.`;
  }
  let html = `<p class="verdict">${verdict}</p>`;
  const notes = [];
  if (!same && anyAdj(r.adj)) notes.push(`줄을 바꾸면서 같이 맞출 것: ${esc(adjText(r.adj, partner))}`);
  if (r.baseTune) notes.push(`줄과 상관없이 지금도 ${esc(adjText(r.baseTune, partner))} 바꾸면 DPS가 ${signed(r.baseTune.gain)} 올라요 (위·아래 "맞추면" 값에는 이 몫을 넣지 않았어요).`);
  if (!same && overKeys(r.over).length) notes.push(`줄을 바꾸면 ${overKeys(r.over).map(k => `${OVER_NAME[k]}이 상한(60%)을 ${pctOf(r.over[k])}`).join(", ")} 넘어요. 넘친 만큼은 DPS에 안 들어가요.` +
    (r.over.adapt > 1e-9 ? ` 적응력은 장비를 바꿔야 맞출 수 있어서, <a href="#gear">악세 세팅</a>의 자동 찾기로 다른 장비까지 바꿔 보세요.` : ""));
  if (r.blank.length) notes.push(`스펙 계산의 ${r.blank.map(k => `"${esc(STAT_NAMES[k] || k)}"`).join(", ")} 칸이 비어 있어 그 옵션은 계산에서 빠졌어요.`);
  if (notes.length) html += `<ul class="hint-list atma-notes">${notes.map(n => `<li>${n}</li>`).join("")}</ul>`;

  // 옵션별 1줄 가치 (맞추면 높은 순)
  const vals = lineValues(ctx, slot, opts), best = vals.length ? vals[0].tuned : 0;
  const withTune = vals.some(v => anyAdj(v.adj) || Math.abs(v.tuned - v.raw) > 5e-6);   // 맞출 게 하나도 없으면 "그대로"만
  const row = x => {
    const how = adjText(x.adj, partner), isBest = Math.abs(x.tuned - best) < 5e-6 && best > 5e-6;
    const name = esc(lineLabel(slot, x.key)) + (x.blank.length ? ` <span class="hint">(스탯창 칸이 비어 계산 안 함)</span>` : "") + overSpan(x.over, x.key);
    const cls = x.tuned > x.raw + 5e-6 ? "up" : x.tuned < x.raw - 5e-6 ? "" : "muted";
    return `<tr class="${isBest ? "best" : ""}"><td class="name">${name}</td><td class="num">${signed(x.raw)}</td>` +
      (withTune ? `<td class="num ${cls}">${signed(x.tuned)}</td><td class="how">${how ? esc(how) : `<span class="muted">-</span>`}</td>` : "") + `</tr>`;
  };
  html += `<div class="sub">옵션별 1줄 가치 · ${esc(slotName)}</div>` +
    `<div class="tbl-wrap"><table class="atma-vals"><thead><tr><th>옵션</th><th class="num">그대로</th>${withTune ? `<th class="num">맞추면</th><th>같이 맞출 것</th>` : ""}</tr></thead><tbody>${vals.map(row).join("")}</tbody></table></div>`;

  // 계산 기준
  const assume = [
    `스탯창 값에는 지금 줄이 이미 들어 있다고 보고, 지금 줄을 빼고 바꿀 줄을 더해서 계산해요.`,
    `옵션별 1줄 가치는 지금 줄은 그대로 두고 이 부위에 그 옵션 1줄을 더했을 때의 DPS 변화예요. "맞추면" 높은 순이에요.`,
    `"맞추면"은 줄을 바꾸기 전과 후 모두 정령석·크리극대 소켓을 가장 좋게 맞춘 상태끼리 비교한 값이에요. 상한(양극화 60%)이나 크리저항·점감 때문에 그대로 넣으면 손해 보는 몫을 다른 데로 옮긴 값이에요.`,
    spiritPolar == null ? `정령석은 <a href="#gear">악세 세팅</a>에서 "지금" 아티팩트 정령석을 골라야 같이 맞춰 봐요 (지금은 그대로 둬요).`
      : `정령석은 악세 세팅의 "지금" 정령석(양극화 ${spiritPolar}개)에서 양극화 ↔ 물마를 바꿔 봐요.`,
    partner ? `크리·극대 소켓은 각각 ${SOCKET_RANGE}칸까지 악세 세팅의 소켓 교체 기준 마법석(지금: ${esc(partner.name)})과 바꿔 봐요.`
      : `악세 세팅의 소켓 교체 기준이 "교체 X"라서 크리·극대 소켓은 그대로 둬요.`,
    `적응력처럼 장비를 바꿔야 맞출 수 있는 상한은 맞추지 않아요. 넘치면 <a href="#gear">악세 세팅</a>의 자동 찾기로 다른 장비까지 바꿔 보세요.`,
  ];
  html += `<ul class="assume">${assume.map(a => `<li>${a}</li>`).join("")}</ul>`;
  out.innerHTML = html;
}
