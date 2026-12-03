import { test } from "node:test";
import assert from "node:assert/strict";
import { lineStats, lineKinds, lineLabel, LINE_SLOTS, LINE_VALUES } from "../js/data/atma-lines.js";
import { compareLines, lineValues, tune, windowDelta } from "../js/calc/atma.js";
import { compareGear, gearEffects, emptyGear, hasAtmaLines, shiftWindow } from "../js/calc/gear.js";
import { lockFrom } from "../js/calc/gear-optimize.js";
import { resolve, dpsIndex, statAtkPct } from "../js/calc/stats.js";
import { applyOption } from "../js/calc/compare.js";
import { SWAP_STONES, CRIT_MAXI_PER_SLOT } from "../js/data/stones.js";
import { near, PICARO } from "./helpers.js";

// 트윈즈 피카로(마법). 스탯창 공격력 %는 화면(inputs.js)처럼 공격력·최댓값·무기 공격력에서 구한다
const win = { ...PICARO.win, boss: 1.9, polar: 0.592, add: 0.915, hp100: 0.415, all_skill: 1.275, adapt: 0.59, super_adapt: 0.1, cdr_gang: 0.32, cdr_cho: 0.32 };
win.atk_pct = statAtkPct(win.A, win.A_max, win.W);
const ctx = { win, job: PICARO.job, resist: PICARO.resist, setup: { ...PICARO.setup, debuff: 0.95, town_adapt: 0 } };
const dps = w => dpsIndex(resolve(w, ctx.job, ctx.resist, ctx.setup));
const HUNT = SWAP_STONES.find(s => s.key === "boss2");
const ATMA = n => `찬란한 연화세계 정령왕의 ${n} - OO의 아트마`;

test("추가효과 줄: 부위마다 수치가 다르고, 그 부위에 없는 옵션과 해당 없음은 빠진다", () => {
  assert.equal(LINE_SLOTS.length, 5);
  near(lineStats("face_low", ["boss", "add"]).boss, 0.02, 12);
  near(lineStats("face_low", ["boss", "add"]).add, 0.02, 12);
  near(lineStats("neck", ["crit", "crit"]).crit, 0.04, 12);          // 같은 옵션이 두 줄이면 더한다
  assert.deepEqual(lineStats("top", ["boss", "none", "x"]), {});      // 만다라(니르바나)에는 보뎀 줄이 없다
  assert.deepEqual(lineStats("arm", ["atk"]), { patk_pct: 0.01, matk_pct: 0.01 });
  assert.equal(lineKinds("top")[0], "none");
  assert.equal(lineLabel("face_mid", "hp100"), "HP 100% 이하 적 데미지 1.5%");
  for (const s of LINE_SLOTS) assert.ok(LINE_VALUES[s.key], s.key);
  assert.equal(lineStats("neck", ["boss"]), lineStats("neck", ["boss"]));   // 같은 줄이면 같은 객체 (자동 찾기 캐시)
});

test("추가효과 줄: 물공·마공은 공격 타입에 맞는 쪽만 공격력 %(스텟)로 센다", () => {
  assert.deepEqual(windowDelta(lineStats("top", ["patk", "matk"]), "마법"), { atk_pct: 0.01 });
  assert.deepEqual(windowDelta(lineStats("top", ["patk"]), "마법"), {});
  assert.deepEqual(windowDelta(lineStats("top", ["patk"]), "물리"), { atk_pct: 0.01 });
  assert.deepEqual(windowDelta({ boss: 0.02 }, "물리", -1), { boss: -0.02 });
});

test("줄 비교: 같은 줄이면 변화가 없고, 보뎀 줄 하나는 옵션 비교의 보뎀 2%와 같다", () => {
  const r = compareLines(ctx, "face_low", ["boss", "add", "none"], ["add", "boss", "none"]);
  near(r.raw, 0, 12); near(r.tuned, 0, 12);
  const base = resolve(win, ctx.job, ctx.resist, ctx.setup);
  near(compareLines(ctx, "face_low", [], ["boss"]).raw, dpsIndex(applyOption(base, { boss: 0.02 })) / dpsIndex(base) - 1, 12);
  // 지금 줄을 빼고 바꿀 줄을 넣는다: 보뎀 -> 추피 = (추피 넣기) / (보뎀 넣기) 와 같다 (지금 줄은 스탯창에 들어 있다)
  const a = compareLines(ctx, "neck", ["boss"], ["add"]).raw;
  near(a, dps({ ...win, boss: win.boss - 0.01, add: win.add + 0.01 }) / dps(win) - 1, 12);
});

test("줄 비교: 맞출 것이 없으면(정령석 모름, 소켓 교체 X) 맞추면 = 그대로", () => {
  for (const key of lineKinds("neck")) {
    const r = compareLines(ctx, "neck", ["boss"], [key]);
    near(r.tuned, r.raw, 12);
    assert.equal(r.baseTune, null);
    assert.deepEqual(r.adj, { spirit: 0, crit: 0, maxi: 0 });
  }
});

test("줄 비교: 양극화가 60%면 그대로는 0이지만, 정령석을 물마로 돌리면 오른다", () => {
  const c = { ...ctx, win: { ...win, polar: 0.60 } };
  const raw = compareLines(c, "face_low", [], ["polar"]);
  near(raw.raw, 0, 12);
  near(raw.tuned, 0, 12);                       // 정령석을 모르면 맞추지 않는다
  const r = compareLines(c, "face_low", [], ["polar"], { spiritPolar: 2 });
  near(r.raw, 0, 12);
  assert.ok(r.tuned > 0.005, String(r.tuned));
  assert.ok(r.adj.spirit < 0);                   // 양극화 -> 물마
  // 이미 정령석이 모두 물마면 더 옮길 수 없다
  const none = compareLines(c, "face_low", [], ["polar"], { spiritPolar: 0 });
  assert.ok(none.tuned < 1e-9 && none.over.polar > 0.019);
});

test("줄 비교: 적응력이 상한이면 적응력 줄은 0이고 넘친 양을 알려 준다 (장비를 바꿔야 해서 맞추지 않는다)", () => {
  const c = { ...ctx, win: { ...win, adapt: 0.60 } };
  const r = compareLines(c, "face_low", [], ["adapt"], { spiritPolar: 1, partner: HUNT });
  near(r.raw, 0, 12); near(r.tuned, 0, 12);
  near(r.over.adapt, 0.02, 12);
  const vals = lineValues(c, "face_low", { spiritPolar: 1, partner: HUNT });
  assert.equal(vals.at(-1).key, "adapt");
  for (let i = 1; i < vals.length; i++) assert.ok(vals[i - 1].tuned >= vals[i].tuned - 1e-12);   // 맞추면 높은 순
});

test("맞추기: 정령석·크리극대 소켓을 바꿔 본 것 중 가장 좋은 것이고, 지금보다 낮아지지 않는다", () => {
  const t = tune(win, dps, { spiritPolar: 1, partner: HUNT });
  let best = dps(win);
  for (const ds of [-1, 0, 1]) for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
    const d = { polar: 0.02 * ds, atk_pct: -0.02 * ds, crit: CRIT_MAXI_PER_SLOT * a, maxi: CRIT_MAXI_PER_SLOT * b, boss: -HUNT.stats.boss * (a + b) };
    best = Math.max(best, dps(shiftWindow(win, d).win));
  }
  near(t.v, best, 12);
  assert.ok(t.v >= dps(win));
  // 지금 낀 칸 수를 알면 그보다 많이 빼지 않는다 (크리·극대·기준 마법석 모두 0칸이면 바꿀 수 없다)
  near(tune(win, dps, { partner: HUNT, counts: { crit: 0, maxi: 0, partner: 0 } }).v, dps(win), 12);
});

test("악세 세팅: 추가효과 줄은 그 칸에 아트마 악세(만다라는 니르바나)를 꼈을 때만 센다", () => {
  assert.ok(hasAtmaLines(ATMA("목 장식")));
  assert.ok(hasAtmaLines("장엄한 연화세계 정령왕의 만다라 - OO의 니르바나(유니크, 100강배)"));
  assert.ok(!hasAtmaLines("장엄한 연화세계 정령왕의 만다라 - OO의 아트마(유니크, 강배x)"));
  assert.ok(!hasAtmaLines("글리터의 훈장") && !hasAtmaLines(null));
  const g = (neck, lines) => Object.assign(emptyGear(), { normal: { neck }, atma: { element: "유수", grades: {}, lines } });
  assert.equal(gearEffects(g(ATMA("목 장식"), { neck: ["boss", "add"] }), "마법").visible.boss, 0.01);
  assert.equal(gearEffects(g("비타 폰타나 : 숨결의 크라바트", { neck: ["boss"] }), "마법").visible.boss, undefined);
  // 지금 줄 -> 바꿀 줄 (소켓 기준 없음) = 스펙 계산 탭의 "그대로"
  const r = compareGear(ctx, g(ATMA("목 장식"), { neck: ["boss"] }), g(ATMA("목 장식"), { neck: ["hp100"] }));
  near(r.gain, compareLines(ctx, "neck", ["boss"], ["hp100"]).raw, 10);
  // 아트마 목 장식을 빼면 줄 몫도 같이 빠진다
  const off = compareGear(ctx, g(ATMA("목 장식"), { neck: ["boss"] }), g(ATMA("목 장식"), {}));
  near(off.gain, compareLines(ctx, "neck", ["boss"], []).raw, 10);
});

test("자동 찾기: 고정한 칸은 바꿔 보기의 줄, 아니면 지금 줄로 시작한다", () => {
  const base = Object.assign(emptyGear(), { normal: { neck: ATMA("목 장식"), arm: ATMA("팔찌") }, atma: { element: "유수", grades: {}, lines: { neck: ["boss"], arm: ["add"] } } });
  const src = Object.assign(emptyGear(), { normal: { neck: ATMA("목 장식"), arm: ATMA("팔찌") }, atma: { element: "유수", grades: {}, lines: { neck: ["hp100"] } } });
  assert.deepEqual(lockFrom(base, src, ["normal.neck"]).atma.lines, { neck: ["hp100"], arm: ["add"] });
  assert.deepEqual(lockFrom(base, src, ["normal.arm"]).atma.lines, { neck: ["boss"] });   // 바꿔 보기의 팔찌에 줄이 없으면 없음
  assert.deepEqual(lockFrom(base, src, []).atma.lines, { neck: ["boss"], arm: ["add"] });
  assert.deepEqual(base.atma.lines, { neck: ["boss"], arm: ["add"] });   // 원래 장착 상태는 그대로
});
