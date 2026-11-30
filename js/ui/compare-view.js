// "옵션 비교" 탭: 비교할 옵션 목록과 결과 표.
// 옵션 줄은 하나를 더하는 줄과, 하나가 빠지고 다른 하나가 들어가는 "교체" 줄(사냥석 → 힘트마, 뮤테이션 등)이 있다.

import { $, fmt, esc, josa, signed } from "./dom.js";
import { OPTION_KINDS, compare, cartridgeOptions } from "../calc/compare.js";
import { has, POLAR_CAP } from "../calc/stats.js";

let rowSeq = 0;

const blankOr = v => (v === "" || v == null ? "" : v);

/**
 * 옵션 줄 하나를 추가한다.
 * from: { kind, value } 를 주면 교체 줄 (아래에 "빠지는 것" 칸이 붙는다). value 는 비워 둘 수 있다
 */
export function addOptionRow(name, kind, value, from = null) {
  const i = rowSeq++;
  const row = document.createElement("div");
  row.className = from ? "opt swap" : "opt"; row.dataset.row = "1";
  const kinds = Object.entries(OPTION_KINDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
  row.innerHTML =
    `<input type="text" class="o-name" id="opt-name-${i}" aria-label="옵션 이름" placeholder="${from ? "이름 (예: 사냥석 → 힘트마)" : "이름"}">` +
    `<select class="o-kind" id="opt-kind-${i}" aria-label="${from ? "넣는 것: 오르는 스탯" : "오르는 스탯"}">${kinds}</select>` +
    `<input type="number" class="o-val" id="opt-val-${i}" aria-label="${from ? "넣는 것: 수치(%)" : "수치(%)"}" step="0.1" placeholder="수치 %">` +
    `<button type="button" class="ghost o-del" aria-label="이 옵션 지우기">✕</button>` +
    (from ? `<span class="o-from-label">↳ 빠지는 것</span>` +
      `<select class="o-from-kind" id="opt-from-kind-${i}" aria-label="빠지는 것: 내려가는 스탯">${kinds}</select>` +
      `<input type="number" class="o-from-val" id="opt-from-val-${i}" aria-label="빠지는 것: 수치(%)" step="0.1" placeholder="수치 %">` : "");
  row.querySelector(".o-name").value = name || "";
  row.querySelector(".o-kind").value = kind || "boss";
  row.querySelector(".o-val").value = blankOr(value);
  if (from) {
    row.querySelector(".o-from-kind").value = from.kind || "boss";
    row.querySelector(".o-from-val").value = blankOr(from.value);
  }
  $("opts").appendChild(row);
}

/** 화면의 옵션 줄들을 배열로: 더하는 줄은 [이름, 종류, 수치], 교체 줄은 [이름, 넣는 종류, 수치, 빼는 종류, 빼는 수치] */
export function readOptionRows() {
  return [...document.querySelectorAll("#opts [data-row]")].map(r => {
    const row = [r.querySelector(".o-name").value.trim(), r.querySelector(".o-kind").value, r.querySelector(".o-val").value];
    const fromKind = r.querySelector(".o-from-kind");
    return fromKind ? row.concat(fromKind.value, r.querySelector(".o-from-val").value) : row;
  });
}

export function setOptionRows(rows) {
  document.querySelectorAll("#opts [data-row]").forEach(r => r.remove());
  for (const row of rows) {
    if (row[1] && !OPTION_KINDS[row[1]]) continue;   // 없어진 종류(쿨감 등)로 저장된 줄은 건너뛴다
    // 넷째 칸이 옵션 종류면 교체 줄. 예전에 저장된 가격(숫자)은 종류가 아니라서 버려진다
    addOptionRow(row[0], row[1], row[2], OPTION_KINDS[row[3]] ? { kind: row[3], value: row[4] } : null);
  }
}

/** 옵션 줄 지우기·추가 버튼 연결. 바뀌면 onChange를 부른다 */
export function initCompare(onChange) {
  // 카트리지 추가 버튼 (data-preset 은 아래 추가 버튼과 같은 형식)
  for (const c of cartridgeOptions()) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.preset = [c.name, c.kind, c.value, c.from ? c.from.kind : "", c.from ? c.from.value : ""].join("|");
    b.textContent = c.label;
    $("cart-presets").append(b);
  }
  $("opts").addEventListener("click", e => {
    const del = e.target.closest(".o-del");
    if (del) { del.closest(".opt").remove(); onChange(); }
  });
  // 추가 버튼: data-preset = "이름|종류|수치", 교체는 "이름|넣는 종류|수치|빼는 종류|빼는 수치"
  $("pane-compare").addEventListener("click", e => {
    const b = e.target.closest(".presets button[data-preset]");
    if (!b) return;
    const [name, kind, value, fromKind, fromValue] = b.dataset.preset.split("|");
    addOptionRow(name, kind || "boss", value, fromKind ? { kind: fromKind, value: fromValue } : null);
    onChange();
    if (!name) { const rows = document.querySelectorAll("#opts [data-row]"); rows[rows.length - 1].querySelector(".o-name").focus(); }
  });
}

export function renderCompare({ cls, dungeon, resist, win, base, shareBlank }) {
  const ok = v => isFinite(v) && v !== 0;
  const options = readOptionRows()
    .map(([name, kind, v, fromKind, fromV]) => {
      const from = OPTION_KINDS[fromKind] ? { kind: fromKind, value: parseFloat(fromV) / 100 } : null;
      const auto = from ? `${OPTION_KINDS[fromKind].label} → ${OPTION_KINDS[kind].label}` : OPTION_KINDS[kind].label;
      return { name: name || auto, kind, value: parseFloat(v) / 100, from };
    })
    .filter(o => ok(o.value) && (!o.from || ok(o.from.value)));   // 교체 줄은 두 수치가 다 있어야 계산한다
  const swaps = options.some(o => o.from);
  let rows = compare(base, options);

  // DPS 변화 순서. 계산하지 못한 옵션은 맨 뒤
  const keyOf = r => r.gain == null ? -Infinity : r.gain;
  rows = rows.slice().sort((a, b) => keyOf(b) - keyOf(a));
  const ranked = rows.filter(r => keyOf(r) > -Infinity);
  const maxAbs = Math.max(0, ...rows.map(r => Math.abs(r.gain || 0)));
  const pctText = v => (v * 100).toFixed(2).replace(/\.?0+$/, "") + "%";
  const hintOf = r => !r.from ? `${OPTION_KINDS[r.kind].label} +${pctText(r.value)}`
    : r.from.kind === r.kind ? `${OPTION_KINDS[r.kind].label} −${pctText(r.from.value)} → +${pctText(r.value)}`   // 같은 스탯끼리는 이름을 한 번만
    : `${OPTION_KINDS[r.from.kind].label} −${pctText(r.from.value)} → ${OPTION_KINDS[r.kind].label} +${pctText(r.value)}`;

  if (!rows.length) { $("verdict").textContent = "비교할 옵션을 추가하세요."; $("result").innerHTML = ""; }
  else {
    if (!ranked.length) $("verdict").textContent = "필요한 스탯창 값이 비어 있어서 계산하지 못했어요.";
    else {
      const top = ranked[0], second = ranked[1];
      let txt = `<b>${esc(top.name)}</b>${josa(top.name, "이", "가")} 가장 많이 올라요 (DPS +${fmt(top.gain)}).`;
      if (top.gain <= 0) txt = `비교한 것 모두 DPS가 오르지 않아요. 가장 덜 내려가는 건 <b>${esc(top.name)}</b>예요 (DPS ${signed(top.gain)}).`;
      else if (second) {
        const diff = top.gain - second.gain;
        txt += diff < 0.0005 ? ` 2위 ${esc(second.name)}${josa(second.name, "과", "와")} ${(diff * 100).toFixed(2)}%p 차이라 사실상 같아요. 구하기 쉬운 쪽을 고르세요.`
          : ` 2위 ${esc(second.name)}보다 ${(diff * 100).toFixed(2)}%p 높아요.`;
      }
      $("verdict").innerHTML = txt.trim();
    }
    $("result").innerHTML = `<thead><tr><th></th><th>옵션</th><th class="num">${swaps ? "DPS 변화" : "DPS 상승"}</th><th class="barcell"></th></tr></thead><tbody>` +
      rows.map((r, i) => {
        const best = ranked.length && r === ranked[0] && r.gain > 0;
        const gain = r.gain == null ? `<span class="warn">${esc(r.miss)} 입력 필요</span>` : signed(r.gain);
        const bar = r.gain == null || maxAbs <= 0 ? "" : `<div class="bar${r.gain < 0 ? " neg" : ""}" style="width:${Math.max(1, Math.abs(r.gain) / maxAbs * 100).toFixed(1)}%"></div>`;
        return `<tr class="${best ? "best" : ""}${r.gain < 0 ? " down" : ""}"><td class="rank">${keyOf(r) > -Infinity ? i + 1 : ""}</td><td class="name">${esc(r.name)} <span class="hint">${hintOf(r)}</span></td><td class="num gain">${gain}</td><td class="barcell">${bar}</td></tr>`;
      }).join("") + "</tbody>";
  }

  // 결과가 어떤 가정에서 나왔는지
  const notes = [`${cls}, ${dungeon} (크리저항 ${Math.round(resist * 100)}%) 기준`];
  if (has(win, "cho") || has(win, "gang")) notes.push(`딜 점유율 초월 ${win.share_cho}% : 강렬 ${win.share_gang}%` + (shareBlank ? " (비워둬서 기본값 초월 85%를 썼어요)" : ""));
  if ((win.polar || 0) > POLAR_CAP) notes.push("양극화는 천장 60%까지만 계산했어요");
  notes.push("옵션을 하나만 추가했을 때의 상승률이에요. 여러 개를 사면 같은 옵션은 뒤로 갈수록 효율이 떨어져요");
  if (swaps) notes.push("교체 줄은 지금 스펙에서 빠지는 것을 빼고 들어가는 것을 넣었을 때의 변화예요 (사냥석 → 힘트마, 뮤테이션 등). 내려가면 −로 보여요");
  $("assume").innerHTML = notes.map(n => `<li>${esc(n)}</li>`).join("");
}
