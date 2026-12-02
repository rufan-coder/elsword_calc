import { test } from "node:test";
import assert from "node:assert/strict";
import { critFinal } from "../js/calc/stats.js";
import { ENCOURAGE } from "../js/data/buffs.js";
import { near } from "./helpers.js";

// 펫의 격려가 켜져 있는 동안만 크리 곱연산이 붙는다. 평균 크리 = 평소 크리 x (1 - 가동률) + 격려 중 크리 x 가동률.
// 평소·격려 중 크리는 각각 0~100% 안에서 센다 (크리 저항이 더 커도 0% 아래로 내려가지 않는다).
const s = (base, adds, uptime) => ({ crit: base, crit_mults: [], crit_adds: [adds], enc_uptime: uptime });

// ver.1.3.4 까지의 식. 평소 크리가 0% 아래(크리 저항이 더 큰 경우)일 때만 틀렸다
function before(base, adds, u) {
  const off = base + adds, bonus = base * ENCOURAGE.critMult;
  const v = off + bonus <= 1 ? Math.max(0, off + bonus * u) : 1 - (1 - Math.min(1, Math.max(0, off))) * (1 - u);
  return Math.min(1, Math.max(0, v));
}

test("격려 평균 크리: 평소 크리가 0% 이상인 모든 경우는 예전 식과 똑같다 (계산이 바뀌지 않는다)", () => {
  let n = 0;
  for (let b = 0; b <= 120; b++) for (let a = -50; a <= 30; a++) for (const u of [0, 0.1, 0.3, 1 / 3, 0.5, 0.75, 1]) {
    const base = b / 100, adds = a / 100;
    if (base + adds < 0) continue;
    near(critFinal(s(base, adds, u)), before(base, adds, u), 12);
    n++;
  }
  assert.ok(n > 50000, `비교한 경우 ${n}가지`);
});

test("격려 평균 크리: 크리 저항이 평소 크리보다 크면 평소에는 0%, 격려 중에만 크리가 터진다", () => {
  // 곱연 후 크리 36.7%, 크리 저항 40%, 가동률 30%: 평소 0%, 격려 중 36.7% x 1.652 - 40% = 20.6%
  const on = 0.367 * (1 + ENCOURAGE.critMult) - 0.4;
  near(critFinal(s(0.367, -0.4, 0.3)), 0.3 * on, 12);
  assert.ok(critFinal(s(0.367, -0.4, 0.3)) > 0.06, "예전 식은 3.9%로 낮게 냈다");
  near(critFinal(s(0.2, -0.4, 0.3)), 0.3 * Math.max(0, 0.2 * (1 + ENCOURAGE.critMult) - 0.4), 12);   // 격려 중에도 저항보다 낮으면 거의 0
  near(critFinal(s(0.1, -0.4, 0.3)), 0, 12);
});
