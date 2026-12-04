// 초목 효율: 초목의 아트마(크뎀 곱연산 30%, 크리 -6%)로 바꿨을 때의 DPS 상승률. 유수(최종 데미지 20%)와 견주는 값이다.
//
// 초목을 끼면 크뎀 가치가 올라서 크리를 더 넣는 게 좋아지므로, 크리 소켓을 맞춘 상태끼리 비교한다.
//   - 보뎀 마법석(사냥석 2.5% 또는 힘트마 3%)과 크리 6% 마법석을 한 칸씩 바꿔 본다 (SLOT_RANGE).
//   - 지금(초목 없음)과 초목 각각 DPS가 가장 높은 칸 수를 찾고, 그 둘을 비교한다.
//     지금 소켓이 초목 없이도 최적이 아니면 그 몫은 효율에 넣지 않는다 (초목 때문에 오르는 몫만).
//   - 초목의 크리 -6%를 메우는 칸도 소켓을 바꾸는 것이라 칸 수에 같이 센다 (그대로 메우기만 하면 1칸).
// 스탯창에는 초목을 끼기 전 크리가 보인다고 본다 (이미 초목이면 화면에서 이 칸을 숨긴다).

import { CHOMOK_CRIT_DAMAGE } from "../data/items.js";
import { STONES, CRIT_MAXI_PER_SLOT } from "../data/stones.js";
import { ATMA } from "../data/accessories.js";
import { resolve, dpsIndex, has, hasCrit } from "./stats.js";
import { shiftWindow } from "./gear.js";

const stonePercent = key => STONES.find(s => s.key === key).percent / 100;
/** 초목의 크리 감소 (-0.06) */
const CHOMOK_CRIT = ATMA.sets["초목의 아트마"].fixed.crit;
/** 바꿔 보는 칸 수 범위: 크리 → 보뎀 마법석 4칸 ~ 보뎀 마법석 → 크리 8칸 */
export const SLOT_RANGE = [-4, 8];

/** from 에서 가까운 칸 수부터 (DPS가 같으면 덜 바꾸는 쪽을 고른다) */
function slotOrder(from) {
  const out = [];
  for (let n = SLOT_RANGE[0]; n <= SLOT_RANGE[1]; n++) out.push(n);
  return out.sort((a, b) => Math.abs(a - from) - Math.abs(b - from) || a - b);
}

/** 보뎀 마법석 n칸을 크리 6%로 바꿨을 때 DPS가 가장 높은 칸 수 { n, d } (n 이 음수면 크리를 보뎀 마법석으로) */
function bestSlots(win, per, critShift, from, dps) {
  let best = null;
  for (const n of slotOrder(from)) {
    const d = dps(shiftWindow(win, { crit: critShift + CRIT_MAXI_PER_SLOT * n, boss: -per * n }).win);
    if (!best || d > best.d * (1 + 1e-12)) best = { n, d };
  }
  return best;
}

/**
 * 반환: { hunt, atma, slots: { hunt, atma } } 또는 null (크리티컬 확률·크리티컬 데미지·보스 데미지가 비어 있으면)
 *   hunt / atma : 사냥석 / 힘트마를 크리와 바꿔 맞춘 DPS 상승률 (0.1987 = +19.87%)
 *   slots       : 초목일 때 지금보다 보뎀 마법석 -> 크리로 바꿀 칸 수 (크리 -6%를 메우는 칸 포함. 음수면 크리 -> 보뎀 마법석)
 */
export function chomokGain(win, job, critResist, setup) {
  if (!hasCrit(win) || !has(win, "boss")) return null;
  // 크뎀 곱연산은 파티 크뎀 버프와 같은 자리(기본 크뎀 곱연산)에 들어간다
  const withCd = { ...setup, cd_base_mults: setup.cd_base_mults.concat([CHOMOK_CRIT_DAMAGE]) };
  const dps = s => w => dpsIndex(resolve(w, job, critResist, s));
  const one = per => {
    const now = bestSlots(win, per, 0, 0, dps(setup));
    const chomok = bestSlots(win, per, CHOMOK_CRIT, 1, dps(withCd));   // 기본: 크리 -6%를 한 칸으로 메우기
    return { gain: chomok.d / now.d - 1, slots: chomok.n };
  };
  const hunt = one(stonePercent("boss2")), atma = one(stonePercent("boss"));
  return { hunt: hunt.gain, atma: atma.gain, slots: { hunt: hunt.slots, atma: atma.slots } };
}
