// 아트마 악세 추가효과(감정) 줄 비교: 지금 줄을 빼고 바꿀 줄을 넣었을 때 DPS가 얼마나 달라지는지.
//
// 상한이 있는 옵션은 그대로 더하면 넘친 만큼 버려져서, 다른 걸 조금 바꾸면 더 오를 수 있는데도 나쁜 옵션처럼 보인다.
// 그래서 장비를 바꾸지 않고 할 수 있는 조정은 같이 따져 본다.
//   - 양극화(60%): 아티팩트 정령석 (하나에 양극화 2% ↔ 물마공 2%)
//   - 크리·극대: 소켓 (크리·극대 6% ↔ 악세 세팅의 "소켓 교체 기준" 마법석). 크리저항·점감 때문에 넘치거나 모자라는 몫을 맞춘다
// 장비를 바꿔야만 맞출 수 있는 것(적응력 60%)은 알려 주기만 한다 (악세 세팅의 자동 찾기가 장비까지 바꿔 본다).
//
// 계산은 악세 세팅과 같은 방식이다: 스탯창 값에 줄 변화를 반영하고(점감 전 합으로) resolve -> dpsIndex.

import { resolve, dpsIndex, has, POLAR_CAP } from "./stats.js";
import { shiftWindow } from "./gear.js";
import { ADAPT_CAP } from "../data/rules.js";
import { CRIT_MAXI_PER_SLOT } from "../data/stones.js";
import { SPIRIT_STONES } from "../data/accessories.js";
import { lineKinds, lineStats } from "../data/atma-lines.js";

/** 소켓을 맞춰 볼 칸 수 (크리·극대 각각 ±) */
export const SOCKET_RANGE = 3;

const SPIRIT_POLAR = SPIRIT_STONES.polar.polar, SPIRIT_ATK = SPIRIT_STONES.atk.patk_pct;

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

/**
 * 맞추기: 스탯창 w 에서 정령석 양극화 개수와 크리·극대 소켓을 바꿔 보며 DPS가 가장 높은 배치를 찾는다.
 *   opts.spiritPolar : 지금 양극화로 고른 정령석 수 (0~2). 모르면 null (정령석은 그대로)
 *   opts.partner     : 크리·극대 대신 끼우는 마법석 { name, stats: { boss: 0.025 } }. 없으면 소켓은 그대로
 *   opts.counts      : 지금 낀 칸 수 { crit, maxi, partner }. 모르는 칸은 null (그 방향은 SOCKET_RANGE 칸까지)
 * 반환: { v: DPS 지수, win, spirit: 양극화 정령석 증감, crit: 크리 칸 증감, maxi: 극대 칸 증감 } (증감 + = 그 스탯을 늘림)
 */
export function tune(w, dps, opts = {}) {
  const { spiritPolar = null, partner = null, counts = {} } = opts;
  const spirits = spiritPolar == null || !has(w, "polar") || !has(w, "atk_pct") ? [0]
    : Array.from({ length: SPIRIT_STONES.count + 1 }, (_, k) => k - spiritPolar);
  const [pk, pv] = partner ? Object.entries(partner.stats)[0] : [null, 0];
  const socketOk = partner && has(w, pk);
  const range = k => (socketOk && has(w, k) ? SOCKET_RANGE : 0);
  const lo = (k, n) => -Math.min(range(k), n == null ? Infinity : n);   // 지금 낀 칸보다 많이 뺄 수 없다
  const partnerMax = counts.partner == null ? Infinity : counts.partner;
  let best = { v: dps(w), win: w, spirit: 0, crit: 0, maxi: 0 };
  for (const ds of spirits) {
    for (let a = lo("crit", counts.crit); a <= range("crit"); a++) {
      for (let b = lo("maxi", counts.maxi); b <= range("maxi"); b++) {
        if (!ds && !a && !b) continue;
        if (a + b > partnerMax) continue;   // 기준 마법석을 지금 낀 것보다 많이 뺄 수 없다
        const d = {};
        if (ds) { d.polar = SPIRIT_POLAR * ds; d.atk_pct = -SPIRIT_ATK * ds; }
        if (a) d.crit = CRIT_MAXI_PER_SLOT * a;
        if (b) d.maxi = CRIT_MAXI_PER_SLOT * b;
        if (a + b) d[pk] = (d[pk] || 0) - pv * (a + b);
        const win = shiftWindow(w, d).win, v = dps(win);
        if (v > best.v + 1e-12) best = { v, win, spirit: ds, crit: a, maxi: b };
      }
    }
  }
  return best;
}

/** 스탯창 w 의 상한 초과: { adapt, polar } (넘친 양, 없으면 0). 적응력은 마을 버프 포함 */
function overOf(w, setup) {
  return {
    adapt: has(w, "adapt") ? Math.max(0, w.adapt + ((setup && setup.town_adapt) || 0) - ADAPT_CAP) : 0,
    polar: has(w, "polar") ? Math.max(0, w.polar - POLAR_CAP) : 0,
  };
}
/** 맞춘 상태 a -> b 로 갈 때 상한 초과가 늘어난 양 (줄 때문에 새로 넘친 만큼) */
function overGrow(a, b, setup) {
  const x = overOf(a, setup), y = overOf(b, setup);
  return { adapt: Math.max(0, y.adapt - x.adapt), polar: Math.max(0, y.polar - x.polar) };
}
/** 맞춘 배치 t 가 base 와 다른 만큼 (줄 때문에 더 맞춘 것) */
const adjFrom = (t, base) => ({ spirit: t.spirit - base.spirit, crit: t.crit - base.crit, maxi: t.maxi - base.maxi });

/**
 * 지금 줄 -> 바꿀 줄 비교.
 *   ctx  : { win, job, resist, setup } (스펙 계산의 스탯창 값과 버프). 스탯창에는 지금 줄이 이미 들어 있다
 *   slot : 부위 key (LINE_SLOTS),  now / next : 줄 옵션 key 배열
 *   opts : tune() 과 같다
 * 반환:
 *   raw      : 그대로 바꿨을 때 DPS 변화 (정령석·소켓 그대로)
 *   tuned    : 양쪽 모두 정령석·소켓을 맞춘 상태끼리의 DPS 변화 (줄 몫만)
 *   adj      : 줄 때문에 더 맞추는 것 = 바꾼 뒤 맞춘 배치 - 지금 줄로 맞춘 배치 { spirit, crit, maxi }
 *   baseTune : 지금 줄 그대로 정령석·소켓만 맞춰도 오르는 만큼 { gain, spirit, crit, maxi } 또는 null (줄과 상관없는 몫)
 *   blank    : 스탯창 칸이 비어 계산에서 빠진 스탯
 *   over     : 줄을 바꿔서 상한(적응력·양극화 60%)을 새로 넘은 양 { adapt, polar } (맞춘 상태끼리)
 */
export function compareLines(ctx, slot, now, next, opts = {}) {
  const { win, job, resist, setup } = ctx, atkType = job ? job.type : "물리";
  const dps = w => dpsIndex(resolve(w, job, resist, setup));
  const delta = plus(windowDelta(lineStats(slot, now), atkType, -1), windowDelta(lineStats(slot, next), atkType));
  const shifted = shiftWindow(win, delta), after = shifted.win;
  const d0 = dps(win), tBase = tune(win, dps, opts), tAfter = tune(after, dps, opts);
  return {
    raw: dps(after) / d0 - 1,
    tuned: tAfter.v / tBase.v - 1,
    adj: adjFrom(tAfter, tBase),
    baseTune: tBase.v > d0 * (1 + 1e-12) ? { gain: tBase.v / d0 - 1, spirit: tBase.spirit, crit: tBase.crit, maxi: tBase.maxi } : null,
    blank: shifted.blank,
    over: overGrow(tBase.win, tAfter.win, setup),
  };
}

/**
 * 옵션별 1줄의 가치: 지금 줄은 그대로 두고 그 부위에 1줄을 더 붙였을 때 (옵션끼리 견주는 용도).
 * 반환: [{ key, raw, tuned, adj, blank, over }] (tuned 높은 순. 값의 뜻은 compareLines 와 같다)
 */
export function lineValues(ctx, slot, opts = {}) {
  const { win, job, resist, setup } = ctx, atkType = job ? job.type : "물리";
  const dps = w => dpsIndex(resolve(w, job, resist, setup));
  const d0 = dps(win), tBase = tune(win, dps, opts);
  return lineKinds(slot).filter(k => k !== "none").map(key => {
    const shifted = shiftWindow(win, windowDelta(lineStats(slot, [key]), atkType)), t = tune(shifted.win, dps, opts);
    return { key, raw: dps(shifted.win) / d0 - 1, tuned: t.v / tBase.v - 1, adj: adjFrom(t, tBase), blank: shifted.blank, over: overGrow(tBase.win, t.win, setup) };
  }).sort((a, b) => b.tuned - a.tuned);
}
