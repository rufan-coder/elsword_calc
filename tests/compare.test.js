import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve, dpsIndex } from "../js/calc/stats.js";
import { CLASS } from "../js/data/classes.js";
import { compare } from "../js/calc/compare.js";
import { near, PICARO } from "./helpers.js";

const gains = (base, options) => Object.fromEntries(compare(base, options).map(r => [r.name, r.gain]));

test("스킬 데미지·보뎀 옵션 비교 (초월 100% 캐릭터)", () => {
  const base = { boss: 1.92, gang: 0.991, cho: 1.30, share_gang: 0, share_cho: 100 };
  const g = gains(base, [
    { name: "지트마", kind: "cho", value: 0.05 }, { name: "힘트마", kind: "boss", value: 0.06 },
    { name: "기민석", kind: "both", value: 0.04 }, { name: "사냥석", kind: "boss", value: 0.05 },
  ]);
  near(g["지트마"], 0.02174, 5); near(g["힘트마"], 0.02055, 5); near(g["기민석"], 0.01739, 5); near(g["사냥석"], 0.01712, 5);
});

test("크리·극대 옵션은 버프와 점감을 거친 뒤의 가치로 계산된다", () => {
  const base = resolve(PICARO.win, PICARO.job, PICARO.resist, PICARO.setup);
  const g = gains(base, [
    { name: "크뎀 5%", kind: "crit_dmg", value: 0.05 }, { name: "초스뎀 2.5%", kind: "cho", value: 0.025 }, { name: "보뎀 3%", kind: "boss", value: 0.03 },
    { name: "크리 6%", kind: "crit", value: 0.06 }, { name: "극대 6%", kind: "maxi", value: 0.06 },
  ]);
  near(g["크뎀 5%"], 0.02075, 5); near(g["초스뎀 2.5%"], 0.01035, 5); near(g["보뎀 3%"], 0.01026, 5);
  near(g["크리 6%"], 0.00788, 5); near(g["극대 6%"], 0.00260, 5);
});

test("필요한 입력이 없으면 계산하지 않고 무엇이 비었는지 알려 준다", () => {
  const [r] = compare({ boss: 1.9 }, [{ name: "크리", kind: "crit", value: 0.06 }]);
  assert.equal(r.gain, null);
  assert.match(r.miss, /크리티컬/);
});

test("교체: 사냥석(보뎀 5%) → 힘트마(보뎀 6%)는 보뎀 1%를 더한 것과 같다", () => {
  const base = resolve(PICARO.win, PICARO.job, PICARO.resist, PICARO.setup);
  const [swap, plus] = compare(base, [
    { name: "사냥석 → 힘트마", kind: "boss", value: 0.06, from: { kind: "boss", value: 0.05 } },
    { name: "보뎀 1%", kind: "boss", value: 0.01 },
  ]);
  near(swap.gain, plus.gain, 12);
  assert.ok(swap.gain > 0);
});

test("교체: 같은 것끼리 바꾸면 변화가 없다 (곱연 크뎀·점감이 있는 크리·극대 포함)", () => {
  const base = resolve(PICARO.win, PICARO.job, PICARO.resist, PICARO.setup);
  const kinds = [["boss", 0.06], ["cho", 0.05], ["crit", 0.06], ["maxi", 0.06], ["cd_mult", 0.1], ["crit_dmg", 0.05], ["super_adapt", 0.01]];
  for (const r of compare(base, kinds.map(([kind, value]) => ({ name: kind, kind, value, from: { kind, value } })))) near(r.gain, 0, 10);
});

test("교체: 더 약한 것으로 바꾸면 음수, 빼는 쪽 입력이 비어 있으면 계산하지 않는다", () => {
  const base = resolve(PICARO.win, PICARO.job, PICARO.resist, PICARO.setup);
  const [down] = compare(base, [{ name: "힘트마 → 사냥석", kind: "boss", value: 0.05, from: { kind: "boss", value: 0.06 } }]);
  assert.ok(down.gain < 0);
  const [r] = compare({ boss: 1.9 }, [{ name: "크리 → 보뎀", kind: "boss", value: 0.06, from: { kind: "crit", value: 0.06 } }]);
  assert.equal(r.gain, null);
  assert.match(r.miss, /크리티컬/);
});

test("뮤테이션(초적응력 +4%, 양극화 -10%): 양극화가 천장(60%)을 넘친 만큼은 빠져도 손해가 없다", () => {
  const at = polar => {
    const base = resolve({ ...PICARO.win, polar, adapt: 0.59, super_adapt: 0.10 }, PICARO.job, PICARO.resist, { ...PICARO.setup, debuff: 0.95 });
    const [mut, sa] = compare(base, [
      { name: "뮤테이션(6렙)", kind: "super_adapt", value: 0.04, from: { kind: "polar", value: 0.10 } },
      { name: "초적응력 4%", kind: "super_adapt", value: 0.04 },
    ]);
    return { mut: mut.gain, sa: sa.gain };
  };
  const over = at(0.75);   // 75% -> 65%: 천장 위에서만 빠진다
  near(over.mut, over.sa, 10);
  assert.ok(over.sa > 0);
  const under = at(0.592);   // 59.2% -> 49.2%: 양극화 효과가 줄어든다
  assert.ok(under.mut < under.sa);
});

test("최종 데미지: 다른 최종 데미지와 곱해져서 DPS가 그대로 n% 오르고, 스탯창 값이 없어도 계산된다", () => {
  const base = resolve(PICARO.win, PICARO.job, PICARO.resist, PICARO.setup);
  const [f3, back] = compare(base, [
    { name: "최종 3%", kind: "final", value: 0.03 },
    { name: "최종 3% → 3%", kind: "final", value: 0.03, from: { kind: "final", value: 0.03 } },
  ]);
  near(f3.gain, 0.03, 12);
  near(back.gain, 0, 12);
  near(compare({}, [{ name: "최종", kind: "final", value: 0.05 }])[0].gain, 0.05, 12);
});

test("크뎀 옵션은 크리 시 피해 배율도 같이 받는다 (스탯창 크뎀에 더하고 다시 계산한 것과 같다)", () => {
  const { win, resist, setup } = PICARO;
  for (const [name, job] of Object.entries(CLASS)) {
    const base = resolve(win, job, resist, setup);
    const [r] = compare(base, [{ name, kind: "crit_dmg", value: 0.01 }]);
    near(r.gain, dpsIndex(resolve({ ...win, crit_dmg: win.crit_dmg + 0.01 }, job, resist, setup)) / dpsIndex(base) - 1, 12);
  }
  // 엑시투스(크리 시 피해 22.08%): 크뎀 1%는 실제 크뎀 1.2208%p
  const job = CLASS["엑시투스"], base = resolve(win, job, resist, setup);
  const [r] = compare(base, [{ name: "크뎀", kind: "crit_dmg", value: 0.01 }]);
  near(r.gain, dpsIndex({ ...base, crit_dmg: base.crit_dmg + 0.012208 }) / dpsIndex(base) - 1, 12);
});
