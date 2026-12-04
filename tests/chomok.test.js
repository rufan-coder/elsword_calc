import { test } from "node:test";
import assert from "node:assert/strict";
import { CLASS } from "../js/data/classes.js";
import { buildSetup } from "../js/calc/buffs.js";
import { chomokGain, SLOT_RANGE } from "../js/calc/chomok.js";
import { resolve, dpsIndex } from "../js/calc/stats.js";
import { applyOption } from "../js/calc/compare.js";
import { near, PICARO } from "./helpers.js";

// 화면 기본값(트윈즈 피카로, 온천, 하의·신발 11강, 황색, 원석 쿨감 30%, 네블론)
const { setup } = buildSetup({ town: "온천 버프", pantsEnhance: 11, shoesEnhance: 11, yellow: true, stoneCdr: 0.30, stoneDur: 0 });
const win = { crit: 0.83, crit_dmg: 1.994, maxi: 0.6512, A: 124266, A_max: 169166, W: 44020, boss: 1.90, all_skill: 1.275, cho: 1.301, gang: 1.001, share_cho: 95, share_gang: 5 };

// 옵션 비교(applyOption)로 따로 세어 본 값: 크리 6%와 보뎀 마법석을 n칸 바꿨을 때 (초목이면 크뎀 곱연 30%, 크리 -6%)
function brute(w, job, resist, s, per) {
  const base = resolve(w, job, resist, s), d = delta => dpsIndex(applyOption(base, delta));
  let now = -Infinity, best = { v: -Infinity };
  for (let n = SLOT_RANGE[0]; n <= SLOT_RANGE[1]; n++) {
    now = Math.max(now, d({ crit_stat: 0.06 * n, boss: -per * n }));
    const v = d({ cd_mult: 0.30, crit_stat: -0.06 + 0.06 * n, boss: -per * n });
    if (v > best.v * (1 + 1e-12)) best = { v, n };
  }
  return { gain: best.v / now - 1, n: best.n };
}

test("초목 효율: 사냥석·힘트마와 크리 소켓을 초목·지금 각각 가장 좋게 맞춘 상태끼리 비교한다", () => {
  for (const [name, w] of [["트윈즈 피카로", win], ["엑시투스", win], ["템페스트 버스터", { ...win, crit: 0.70 }], ["도미네이터", { ...win, boss: 2.2 }]]) {
    const job = CLASS[name], g = chomokGain(w, job, 0.30, setup);
    const hunt = brute(w, job, 0.30, setup, 0.025), atma = brute(w, job, 0.30, setup, 0.03);
    near(g.hunt, hunt.gain, 10); near(g.atma, atma.gain, 10);
    assert.deepEqual(g.slots, { hunt: hunt.n, atma: atma.n }, name);
  }
});

test("초목 효율: 트피 크리 83%·크뎀 199.4%·보뎀 198.4% - 사냥석은 크리 4칸(-6% 메우는 칸 포함), 힘트마는 메우는 1칸만", () => {
  const { job, resist, setup: s } = PICARO, w = { ...PICARO.win, crit: 0.83, crit_dmg: 1.994, boss: 1.984 };
  const g = chomokGain(w, job, resist, s);
  assert.deepEqual(g.slots, { hunt: 4, atma: 1 });
  near(g.hunt, 0.19876, 5);
  // 1칸이면 예전 계산 (크리는 그대로 두고 힘트마 한 칸만 빠짐)과 같다
  const withCd = { ...s, cd_base_mults: s.cd_base_mults.concat([0.30]) };
  near(g.atma, dpsIndex(resolve({ ...w, boss: w.boss - 0.03 }, job, resist, withCd)) / dpsIndex(resolve(w, job, resist, s)) - 1, 12);
  near(g.atma, 0.19559, 5);
});

test("초목 효율: 크리티컬이나 보뎀이 비어 있으면 계산하지 않는다", () => {
  assert.equal(chomokGain({ ...win, boss: null }, CLASS["트윈즈 피카로"], 0.30, setup), null);
  assert.equal(chomokGain({ ...win, crit_dmg: null }, CLASS["트윈즈 피카로"], 0.30, setup), null);
});
