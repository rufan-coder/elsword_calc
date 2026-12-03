// 아트마 시줌(추가효과·감정) 줄 비교: 지금 줄을 빼고 바꿀 줄을 넣었을 때 DPS가 얼마나 달라지는지.
//
// 계산은 악세 세팅과 같은 방식이다: 스탯창 값에 줄 변화를 반영하고(크리·극대는 점감 전 합으로) resolve -> dpsIndex.
//   - 양극화·적응력이 상한(60%)을 넘으면, 넘친 만큼을 다른 장비·소켓에서 빼서 보정한다고 보고 계산한다 (fix).
//     줄이 올린 만큼 x 를 상한 바로 아래에서 센다: (60% - x) -> 60% (예: 60%에 1% 줄이면 59% -> 60%). 이 스탯이 가장 적게 오르는 구간이다.
//     보정하지 않은 값(넘친 만큼은 버려짐)은 raw 로 같이 준다.
//   - 줄을 바꿔서 크리·극대가 바뀌면(크리·극대 줄이 있을 때만) 악세 세팅처럼 바뀐 만큼 크리·극대 소켓을
//     "소켓 교체 기준" 마법석과 바꿔 본다 (0칸부터 바뀐 양 / 6% 를 반올림한 칸까지, DPS가 가장 높은 칸 수).

import { resolve, dpsIndex, has, POLAR_CAP } from "./stats.js";
import { shiftWindow, settleSockets } from "./gear.js";
import { ADAPT_CAP } from "../data/rules.js";
import { lineStats } from "../data/atma-lines.js";

/** 아이템 능력치 -> 스탯창 변화. 물공·마공은 공격 타입에 맞는 쪽만 물마공 %(스텟)로 센다. sign = -1 이면 뺀다 */
export function windowDelta(stats, atkType, sign = 1) {
  const d = {}, put = (k, v) => { if (v) d[k] = (d[k] || 0) + sign * v; };
  for (const [k, v] of Object.entries(stats)) {
    if (k === "patk_pct") { if (atkType !== "마법") put("atk_pct", v); }
    else if (k === "matk_pct") { if (atkType === "마법") put("atk_pct", v); }
    else put(k, v);
  }
  return d;
}

const plus = (a, b) => { const out = { ...a }; for (const [k, v] of Object.entries(b)) out[k] = (out[k] || 0) + v; return out; };

/** 스탯창 w 의 상한 초과: { adapt, polar } (넘친 양, 없으면 0). 적응력은 마을 버프 포함 */
export function overOf(w, setup) {
  return {
    adapt: has(w, "adapt") ? Math.max(0, w.adapt + ((setup && setup.town_adapt) || 0) - ADAPT_CAP) : 0,
    polar: has(w, "polar") ? Math.max(0, w.polar - POLAR_CAP) : 0,
  };
}

/**
 * 지금 줄 -> 바꿀 줄 비교.
 *   ctx  : { win, job, resist, setup } (스펙 계산의 스탯창 값과 버프). 스탯창에는 지금 줄이 이미 들어 있다
 *   slot : 부위 key (LINE_SLOTS),  now / next : 줄 옵션 key 배열
 *   opts.partner : 크리·극대 소켓 대신 끼우는 마법석 { name, stats: { boss: 0.025 } } (악세 세팅의 소켓 교체 기준). 없으면 소켓은 그대로
 * 반환:
 *   raw     : 그대로 바꿨을 때 DPS 변화 (상한을 넘은 만큼은 버려진 채로)
 *   after   : 바꾼 뒤 스탯창
 *   sockets : 크리·극대 소켓까지 바꿨을 때 { gain, swaps: [{ k, dir, name }], win } 또는 null (바꿔도 안 오르거나 크리·극대가 그대로면)
 *   delta   : 스탯창 변화 (크리·극대는 점감 전 합의 변화)
 *   blank   : 스탯창 칸이 비어 계산에서 빠진 스탯
 *   over    : 바꾼 뒤 상한 초과 { adapt, polar },  overNow : 지금
 *   grow    : 줄을 바꿔서 상한을 더 넘은 양 { adapt, polar }
 *   fix     : 상한을 넘었을 때 넘친 만큼을 보정했다고 본 값 { gain, keys: ["adapt", ...], from: { adapt: 0.59 }, to: { adapt: 0.60 } } 또는 null
 *             (그 스탯은 스탯창 기준 (상한 - x) -> 상한, x = 줄을 바꿔서 그 스탯이 오른 양. 적응력 상한은 마을 버프를 뺀 스탯창 값)
 */
export function compareLines(ctx, slot, now, next, opts = {}) {
  const { win, job, resist, setup } = ctx, atkType = job ? job.type : "물리";
  const dps = w => dpsIndex(resolve(w, job, resist, setup));
  const delta = plus(windowDelta(lineStats(slot, now), atkType, -1), windowDelta(lineStats(slot, next), atkType));
  for (const k of Object.keys(delta)) if (Math.abs(delta[k]) < 1e-12) delete delta[k];
  const shifted = shiftWindow(win, delta), after = shifted.win, d0 = dps(win), d1 = dps(after);
  let sockets = null;
  const p = opts.partner;
  if (p && (delta.crit || delta.maxi)) {
    const s = settleSockets(after, delta, { add: [p], remove: [p] }, dps);
    if (s.swaps.length) sockets = { gain: dps(s.real) / d0 - 1, swaps: s.swaps, win: s.real };
  }
  const over = overOf(after, setup), overNow = overOf(win, setup);
  const grow = { adapt: Math.max(0, over.adapt - overNow.adapt), polar: Math.max(0, over.polar - overNow.polar) };
  // 넘친 만큼 보정: 줄이 올린 만큼(x)을 상한 바로 아래에서 센다
  let fix = null;
  const keys = ["polar", "adapt"].filter(k => grow[k] > 1e-12 && delta[k] > 0);
  if (keys.length) {
    const capOf = k => k === "polar" ? POLAR_CAP : ADAPT_CAP - ((setup && setup.town_adapt) || 0);   // 스탯창 값 기준 상한
    const base = { ...win }, top = { ...(sockets ? sockets.win : after) }, from = {}, to = {};
    for (const k of keys) { from[k] = base[k] = capOf(k) - delta[k]; to[k] = top[k] = capOf(k); }
    fix = { gain: dps(top) / dps(base) - 1, keys, from, to };
  }
  return { raw: d1 / d0 - 1, after, sockets, delta, blank: shifted.blank, over, overNow, grow, fix };
}
