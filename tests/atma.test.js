import { test } from "node:test";
import assert from "node:assert/strict";
import { lineStats, lineKinds, lineLabel, LINE_SLOTS, LINE_VALUES } from "../js/data/atma-lines.js";
import { compareLines, windowDelta } from "../js/calc/atma.js";
import { compareGear, gearEffects, emptyGear, hasAtmaLines, shiftWindow, settleSockets } from "../js/calc/gear.js";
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

test("아트마 시줌 줄: 부위마다 수치가 다르고, 그 부위에 없는 옵션과 해당 없음은 빠진다", () => {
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

test("아트마 시줌 줄: 물공·마공은 공격 타입에 맞는 쪽만 공격력 %(스텟)로 센다", () => {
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

test("줄 비교: 크리·극대가 안 바뀌면 소켓은 그대로다 (소켓 교체 기준이 있어도)", () => {
  for (const key of lineKinds("neck").filter(k => k !== "crit" && k !== "maxi")) {
    const r = compareLines(ctx, "neck", ["boss"], [key], { partner: HUNT });
    assert.equal(r.sockets, null, key);
  }
});

test("줄 비교: 크리 줄로 크리가 넘치면 바뀐 만큼 크리 소켓을 기준 마법석과 바꿔 본다 (악세 세팅과 같은 방법)", () => {
  const c = { ...ctx, win: { ...win, crit: 0.99 } };   // 크리가 이미 넘치는 캐릭터
  const r = compareLines(c, "top", ["all_skill"], ["crit"], { partner: HUNT });
  assert.ok(r.sockets, "소켓을 바꾸는 쪽이 낫다");
  assert.ok(r.sockets.gain > r.raw);
  assert.deepEqual(r.sockets.swaps.map(x => [x.k, x.dir]), [["crit", -1]]);   // 크리 3% 늘었으니 크리 6% 1칸 -> 사냥석
  const s = settleSockets(r.after, r.delta, { add: [HUNT], remove: [HUNT] }, dps);
  near(r.sockets.gain, dps(s.real) / dps(c.win) - 1, 12);
  // 소켓 교체 기준이 "교체 X"면 바꾸지 않는다
  assert.equal(compareLines(c, "top", ["all_skill"], ["crit"]).sockets, null);
});

test("줄 비교: 양극화가 상한을 넘으면 보정하지 않은 값(넘친 만큼 버림)과 보정한 값(줄이 올린 만큼을 상한 바로 아래에서 셈)을 같이 준다", () => {
  // 59% + 양극화 2% 줄 = 61%: 보정 X -> 59 -> 60 만큼만, 보정 O -> 58 -> 60
  const c = { ...ctx, win: { ...win, polar: 0.59 } };
  const r = compareLines(c, "face_low", [], ["polar"]);
  near(r.raw, dps({ ...c.win, polar: 0.60 }) / dps(c.win) - 1, 12);
  near(r.over.polar, 0.01, 12); near(r.grow.polar, 0.01, 12);
  assert.deepEqual(r.fix.keys, ["polar"]);
  near(r.fix.from.polar, 0.58, 12); near(r.fix.to.polar, 0.60, 12);
  near(r.fix.gain, dps({ ...c.win, polar: 0.60 }) / dps({ ...c.win, polar: 0.58 }) - 1, 12);
  // 이미 60%에 보뎀 2% -> 양극화 2%: 보정 X 는 보뎀만 잃고, 보정 O 는 58 -> 60 과 보뎀 -2%
  const d = { ...ctx, win: { ...win, polar: 0.60 } };
  const x = compareLines(d, "face_low", ["boss"], ["polar"]);
  assert.ok(x.raw < 0);
  near(x.fix.gain, dps({ ...d.win, polar: 0.60, boss: d.win.boss - 0.02 }) / dps({ ...d.win, polar: 0.58 }) - 1, 12);
  // 상한을 안 넘으면 보정은 없다
  assert.equal(compareLines({ ...ctx, win: { ...win, polar: 0.50 } }, "face_low", [], ["polar"]).fix, null);
});

test("줄 비교: 적응력은 마을 버프까지 더해서 상한을 보고, 보정하면 상한 바로 아래에서 센다 (60%에 1% 줄 -> 59 -> 60)", () => {
  const c = { ...ctx, win: { ...win, adapt: 0.60 } };
  const r = compareLines(c, "neck", ["boss"], ["adapt"]);
  near(r.raw, dps({ ...c.win, boss: c.win.boss - 0.01 }) / dps(c.win) - 1, 12);   // 보정 X: 적응력은 버려지고 보뎀만 잃는다
  near(r.fix.from.adapt, 0.59, 12);
  near(r.fix.gain, dps({ ...c.win, boss: c.win.boss - 0.01 }) / dps({ ...c.win, adapt: 0.59 }) - 1, 12);
  assert.ok(r.fix.gain > 0 && r.raw < 0);   // 마계 디버프가 적응력보다 크면 적응력 1%는 보뎀 1%보다 크다
  // 수색대원(적응력 2%)이면 스탯창 58%가 상한
  const t = { ...ctx, win: { ...win, adapt: 0.59 }, setup: { ...ctx.setup, town_adapt: 0.02 } };   // 59% + 2% = 61%
  const x = compareLines(t, "face_low", [], ["adapt"]);
  near(x.raw, 0, 12);
  near(x.overNow.adapt, 0.01, 12); near(x.over.adapt, 0.03, 12); near(x.grow.adapt, 0.02, 12);
  near(x.fix.from.adapt, 0.56, 12); near(x.fix.to.adapt, 0.58, 12);
});

test("악세 세팅: 아트마 시줌 줄은 그 칸에 아트마 악세(만다라는 니르바나)를 꼈을 때만 센다", () => {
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
