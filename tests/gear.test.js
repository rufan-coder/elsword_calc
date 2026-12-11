import { test } from "node:test";
import assert from "node:assert/strict";
import { compareGear, gearEffects, atmaSet, emptyGear, gearScorer, bestAvatarSets } from "../js/calc/gear.js";
import { resolve, dpsIndex, baseAttack, maxiMult, maxiFinal } from "../js/calc/stats.js";
import { applyOption } from "../js/calc/compare.js";
import { near, PICARO } from "./helpers.js";
import { critFromStat, statFromCrit, maxiFromStat, statFromMaxi } from "../js/calc/diminish.js";
import { ARMOR_BASE_ATTACK, ENHANCE_MULT } from "../js/data/equipment.js";

const ctx = { win: { ...PICARO.win, boss: 1.9, adapt: 0.59, super_adapt: 0.1, cdr_gang: 0.32, cdr_cho: 0.32 }, job: PICARO.job, resist: PICARO.resist, setup: { ...PICARO.setup, debuff: 0.95 } };
const gear = (patch = {}) => Object.assign(emptyGear(), patch);
const ATMA = n => `찬란한 연화세계 정령왕의 ${n} - OO의 아트마`;
const MANDALA = g => `장엄한 연화세계 정령왕의 만다라 - OO의 니르바나(${g}, 100강배)`;

test("장비 교체: 같은 장비면 변화가 없다", () => {
  const g = gear({ normal: { bottom: "글로잉 플라워", weapon: "Type-Q 여왕의 훈장" }, avatar: { ring: "팬텀 베일 : 선원의 유품" } });
  near(compareGear(ctx, g, structuredClone(g)).gain, 0, 12);
});

test("장비 교체: 크리 10% 악세를 빼면 옵션 비교의 크리 -10%와 같다", () => {
  const r = compareGear(ctx, gear({ normal: { bottom: "글로잉 플라워" } }), gear({ normal: { bottom: "하르코니움 코어 필드" } }));
  const base = resolve(ctx.win, ctx.job, ctx.resist, ctx.setup);
  near(r.gain, dpsIndex(applyOption(base, { crit_stat: -0.10 })) / dpsIndex(base) - 1, 10);   // 적응력 2%는 두 악세가 같다
  assert.deepEqual(Object.keys(r.ignored), ["aspd"]);                                          // 동작 속도는 계산에서 빠진다
});

test("고정 공격력: 시트처럼 스탯창 공격력에서 되돌린 기본 공격력에 더한다", () => {
  near(baseAttack({ A: 170165, A_max: 233065, W: 56380.4 }), 66316.24225, 1);   // 시트 ver.3.0.22 C409 관측에서 복원한 기본 공격력
  // 악령 감옥(고정 30) -> 마지카 리브리(고정 20, 동속은 계산 안 함): 고정 공격력만 -10
  const before = gear({ avatar: { support: "녹스 웨나토르 : 악령 감옥" } }), after = gear({ avatar: { support: "플로스 마지카 : 마지카 리브리" } });
  const r = compareGear(ctx, before, after);
  const s = resolve(ctx.win, ctx.job, ctx.resist, ctx.setup), M = maxiFinal(s);
  near(r.gain, maxiMult(M, s.A, s.A_max, -10 / baseAttack(ctx.win)) / maxiMult(M, s.A, s.A_max) - 1, 10);
  assert.ok(r.gain < 0 && r.fixedCounted);
  // 방어구: 상의 강화 11 -> 12강이면 부위 기본 공격력(1티어 상의 290) x (2.95 - 2.55) = 116 만큼 고정 공격력이 오른다
  const top = enh => gear({ equip: { top: { type: "엑사스케일", enh, ref: 0, sijum: [] }, set: null } });
  near(gearEffects(top(12), "마법", null, null, null, 1).fixedAtk - gearEffects(top(11), "마법", null, null, null, 1).fixedAtk, 290 * (2.95 - 2.55), 9);
  // 무기 공격력이 없으면 스탯형 공격력을 몰라서 고정 공격력은 세지 않는다
  const noW = compareGear({ ...ctx, win: { ...ctx.win, W: undefined } }, before, after);
  near(noW.gain, 0, 12);
  assert.equal(noW.fixedCounted, false);
});

test("장비 교체: 최종 데미지와 곱연 크뎀은 스탯창과 따로 곱한다", () => {
  const r = compareGear(ctx, gear(), gear({ normal: { ear: "글리터의 훈장" } }));   // 크뎀 3%, 적응력 2%, 곱연 크뎀 1%, 최종 x1.0973
  assert.deepEqual(r.after.finals, [0.0973]);
  assert.deepEqual(r.after.cdMults, [0.01]);
  assert.ok(r.gain > 0.0973);
});

test("세트: 무기 아바타도 무악 세트 개수에 들어가고, 단계 효과가 쌓인다", () => {
  const g = gear({ avatar: { weapon: "베리타스 페르소나 : 교도의 로자리오", ear: "베리타스 페르소나 : 교도의 증표" }, wavatar: "베리타스 페르소나 무기" });
  const fx = gearEffects(g, "마법");
  const s = fx.sets.find(x => x.name === "베리타스 페르소나 무악");
  assert.deepEqual([s.count, s.stages, s.active], [3, [2, 3], true]);
});

test("세트: 무악 세트는 3개까지만 켜지고, 고른 세트를 따른다", () => {
  const two = (a, b) => ({ [a[0]]: a[1], [b[0]]: b[1] });
  const g = gear({ avatar: {
    ...two(["weapon", "베리타스 페르소나 : 교도의 로자리오"], ["ear", "베리타스 페르소나 : 교도의 증표"]),
    ...two(["face_top", "팬텀 베일 : 선장의 트리코른"], ["support", "팬텀 베일 : 뱃사람의 나침반"]),
    ...two(["face_mid", "화랑연가 : 비련의 조협"], ["arm", "화랑연가 : 충의의 완갑"]),
    ...two(["face_low", "그란디플로라 : 요정의 자취"], ["top", "그란디플로라 : 요정의 날개"]),
  } });
  assert.equal(gearEffects(g, "마법").sets.filter(s => s.active).length, 3);
  const chosen = ["그란디플로라 무악", "화랑연가 무악", "팬텀 베일 무악"];
  assert.deepEqual(gearEffects(g, "마법", chosen).sets.filter(s => s.active).map(s => s.name).sort(), chosen.slice().sort());
  // 바꾼 쪽은 고르지 않았으면 DPS가 가장 높은 3개를 고른다 -> 직접 고른 어떤 조합보다 낮지 않다
  const auto = compareGear(ctx, gear(), g).gain;
  assert.ok(auto >= compareGear(ctx, gear(), Object.assign({}, g, { avatarSets: chosen })).gain - 1e-12);
});

test("세트: 무악 세트가 4개면 스크린샷으로 채운 지금 세팅은 DPS가 가장 높은 3개를 켜 둔 것으로 본다", () => {
  const two = (a, b) => ({ [a[0]]: a[1], [b[0]]: b[1] });
  const g = gear({ avatar: {
    ...two(["weapon", "베리타스 페르소나 : 교도의 로자리오"], ["ear", "베리타스 페르소나 : 교도의 증표"]),
    ...two(["face_top", "팬텀 베일 : 선장의 트리코른"], ["support", "팬텀 베일 : 뱃사람의 나침반"]),
    ...two(["face_mid", "화랑연가 : 비련의 조협"], ["arm", "화랑연가 : 충의의 완갑"]),
    ...two(["face_low", "그란디플로라 : 요정의 자취"], ["top", "그란디플로라 : 요정의 날개"]),
  } });
  const best = bestAvatarSets(ctx, g);
  assert.equal(best.length, 3);
  // 4개 중 3개를 고르는 모든 조합 가운데 DPS가 가장 높다 (같은 지금 세팅에서 켠 세트만 바꿔 비교)
  const names = gearEffects(g, "마법").sets.filter(s => s.kind === "avatar").map(s => s.name);
  const value = chosen => compareGear(ctx, g, Object.assign({}, g, { avatarSets: chosen })).gain;
  for (let skip = 0; skip < names.length; skip++) assert.ok(value(best) >= value(names.filter((_, i) => i !== skip)) - 1e-12, names[skip]);
  assert.equal(bestAvatarSets(ctx, gear({ avatar: two(["weapon", "베리타스 페르소나 : 교도의 로자리오"], ["ear", "베리타스 페르소나 : 교도의 증표"]) })), null);   // 3개 이하면 고를 것이 없다
});

test("옵션 변화량 자유 입력: 바꾼 장착에만 더하고, 크리·극대는 소켓처럼 점감 전, 곱연 크뎀·최종 데미지는 배율로 곱한다", () => {
  const g = gear({ normal: { bottom: "글로잉 플라워" } }), base = resolve(ctx.win, ctx.job, ctx.resist, ctx.setup);
  const gain = extra => compareGear({ ...ctx, extra }, g, structuredClone(g)).gain;
  near(gain({}), 0, 12);
  near(gain({ boss: 0.05 }), dpsIndex(applyOption(base, { boss: 0.05 })) / dpsIndex(base) - 1, 10);
  near(gain({ crit: -0.06 }), dpsIndex(applyOption(base, { crit_stat: -0.06 })) / dpsIndex(base) - 1, 10);   // 크리 마법석 한 칸 빼기
  near(gain({ final: 0.1 }), 0.1, 10);
  near(gain({ cd_mult: 0.05 }), dpsIndex(applyOption(base, { cd_mult: 0.05 })) / dpsIndex(base) - 1, 10);
  // 장비를 바꿨을 때는 그 변화에 더해진다: 크리 10% 악세를 빼고 자유 입력으로 크리 10%를 다시 넣으면 그대로
  near(compareGear({ ...ctx, extra: { crit: 0.10 } }, g, gear({ normal: { bottom: "하르코니움 코어 필드" } })).gain, 0, 10);
  // 고정 공격력·공격력 %는 주 공격 타입(트피는 마법) 것만 센다
  near(gain({ patk: 100 }), 0, 12);
  assert.ok(gain({ matk: 100 }) > 0);
});

test("아트마: 4개 이상이면 위에서 4번째 등급, 레전드리는 유니크로 센다", () => {
  const base = { face_mid: ATMA("제삼안"), face_low: ATMA("영락"), arm: ATMA("팔찌"), neck: ATMA("목 장식") };
  assert.equal(atmaSet(gear({ normal: base })).grade, "유니크");
  assert.equal(atmaSet(gear({ normal: base, atma: { element: "유수", grades: { neck: "엘리트" } } })).grade, "엘리트");
  assert.equal(atmaSet(gear({ normal: { ...base, top: MANDALA("레전드리") }, atma: { element: "유수", grades: { neck: "엘리트" } } })).grade, "유니크");
  assert.equal(atmaSet(gear({ normal: { face_mid: base.face_mid, arm: base.arm, top: MANDALA("레전드리") } })).grade, null);
});

test("아트마: 초목은 곱연 크뎀 30%와 크리 -6%, 유수는 최종 데미지 20%", () => {
  const normal = { face_mid: ATMA("제삼안"), arm: ATMA("팔찌"), neck: ATMA("목 장식"), top: MANDALA("유니크") };
  const cho = gearEffects(gear({ normal, atma: { element: "초목", grades: {} } }), "마법");
  assert.deepEqual([cho.cdMults, cho.visible.crit], [[0.30], -0.06]);
  const yu = gearEffects(gear({ normal, atma: { element: "유수", grades: {} } }), "마법");
  assert.deepEqual(yu.finals, [0.20]);
});

test("장비 교체: 스탯창 칸이 비어 있으면 그 효과는 빼고 알려 준다", () => {
  const win = { ...ctx.win }; delete win.boss;
  const r = compareGear({ ...ctx, win }, gear(), gear({ normal: { weapon: "Type-Q 여왕의 훈장", support: "운명의 예언서" } }));   // 공중요새의 유산 2세트: 크리 5%, 보뎀 7%
  assert.ok(r.blank.includes("boss"));
});

test("장비 교체: 수치를 모르는 악세는 따로 알려 준다", () => {
  assert.deepEqual(gearEffects(gear({ avatar: { support: "엘피어스의 킨더" } }), "마법").unknown, ["엘피어스의 킨더"]);
});

test("세트: 사룡무는 공중요새의 유산 개수에 들어간다", () => {
  const normal = { weapon: "Type-Q 여왕의 훈장", support: "운명의 예언서", bottom: "영혼의 족쇄" };
  const count = g => gearEffects(g, "마법").sets.find(s => s.name === "공중요새의 유산").count;
  assert.equal(count(gear({ normal })), 3);
  assert.equal(count(gear({ normal, weapon: "사룡무" })), 4);
  // 사룡무가 있으면 족쇄를 빼도 3세트가 유지되고, 없으면 3세트 효과(양극화 5%, 추가 피해 5%)가 꺼진다
  const swap = w => compareGear(ctx, gear({ normal, weapon: w }), gear({ normal: { ...normal, bottom: "글로잉 플라워" }, weapon: w }));
  assert.equal(swap("사룡무").delta.polar, undefined);
  near(swap(null).delta.polar, -0.05, 10);
});

test("크리·극대 소켓 기준: 바뀐 만큼(6% 단위 반올림)까지 소켓을 바꿔 보고, DPS가 가장 높은 칸 수로 센다", () => {
  const scorer = gearScorer, compare = compareGear, empty = emptyGear;
  const exact = { win: PICARO.win, job: PICARO.job, resist: PICARO.resist, setup: PICARO.setup };
  const ctx = { ...exact, sockets: { partners: [{ name: "사냥석 보뎀 2.5%", stats: { boss: 0.025 } }] } };
  const val = (c, v) => scorer(c, empty()).valueOf({ visible: v, cdMults: [], finals: [] }, null) - 1;
  // 크리 d% 가 바뀌었을 때 n칸(0..최대)을 바꾼 값 중 가장 높은 것
  const best = (d, max) => Math.max(...Array.from({ length: max + 1 }, (_, n) => val(exact, { crit: d - Math.sign(d) * 0.06 * n, boss: Math.sign(d) * 0.025 * n })));
  assert.ok(val(exact, { crit: 0.02 }) > 0);                       // 그대로 계산하면 크리 2%도 DPS가 오른다
  assert.equal(val(ctx, { crit: 0.02 }), val(exact, { crit: 0.02 }));   // 3% 미만: 소켓은 그대로, 크리 2%를 그대로 센다
  assert.equal(val(ctx, { crit: -0.02 }), val(exact, { crit: -0.02 }));
  for (const [d, max] of [[0.06, 1], [0.10, 2], [-0.10, 2], [0.03, 1], [0.15, 3], [-0.15, 3]]) {   // 0.5칸은 올려서 센다
    near(val(ctx, { crit: d }), best(d, max), 12);
    assert.ok(val(ctx, { crit: d }) >= val(exact, { crit: d }) - 1e-12, `크리 ${d}: 바꾼 쪽이 그대로 둔 것보다 낮지 않다`);
  }
  // 극대가 넘쳐 크리가 귀한 캐릭터: 크리를 빼고 사냥석을 넣으면 손해라서 바꾸지 않는다
  const rich = { ...exact, win: { ...PICARO.win, boss: 3.0 } }, richCtx = { ...rich, sockets: ctx.sockets };
  const rv = (c, v) => scorer(c, empty()).valueOf({ visible: v, cdMults: [], finals: [] }, null) - 1;
  assert.ok(rv(rich, { crit: 0.10 }) > rv(rich, { crit: -0.02, boss: 0.05 }));   // 이 캐릭터는 크리 +10%가 사냥석 2칸보다 좋다
  assert.equal(rv(richCtx, { crit: 0.10 }), rv(rich, { crit: 0.10 }));
  // 결과의 "소켓 교체" 목록은 실제로 바꾼 칸만
  const flower = Object.assign(empty(), { normal: { bottom: "글로잉 플라워" } });
  const r = compare(ctx, empty(), flower);
  assert.ok(r.swaps.every(s => s.k === "crit" && s.dir === -1 && s.name === "사냥석 보뎀 2.5%"));
  assert.ok(Math.abs(r.win.crit - compare(exact, empty(), flower).win.crit) < 1e-12);   // 스탯창 표(소켓 반영 전)에는 오른 크리 그대로
});

test("크리·극대 소켓 기준: 마을 버프로 크리·극대가 바뀌어도 그만큼 소켓을 바꿔 본다", () => {
  const sockets = { partners: [{ name: "사냥석 보뎀 2.5%", stats: { boss: 0.025 } }] };
  const exact = { win: PICARO.win, job: PICARO.job, resist: PICARO.resist, setup: PICARO.setup, town: "온천 버프" }, withSock = { ...exact, sockets };
  const to = town => Object.assign(emptyGear(), { town });
  // 온천(크리·극대 5%) -> 수색대원(0%): 빠진 크리·극대를 사냥석 자리에 한 칸씩 메워 본다
  const off = compareGear(exact, emptyGear(), to("수색대원의 결의")), on = compareGear(withSock, emptyGear(), to("수색대원의 결의"));
  assert.deepEqual(on.swaps.map(s => [s.k, s.dir, s.name]), [["crit", 1, "사냥석 보뎀 2.5%"], ["maxi", 1, "사냥석 보뎀 2.5%"]]);
  assert.ok(on.gain > off.gain + 0.005, `${on.gain} > ${off.gain}`);   // 이 캐릭터는 0.9%p 가까이 차이 난다 (예전에는 같았다)
  // 크리·극대가 같은 버프끼리(온천 -> 엘 하우스)는 소켓을 그대로 둔다
  const eh = compareGear(withSock, emptyGear(), to("엘 하우스(강화)"));
  assert.deepEqual(eh.swaps, []);
  near(eh.gain, compareGear(exact, emptyGear(), to("엘 하우스(강화)")).gain, 12);
  near(compareGear(withSock, emptyGear(), to("온천 버프")).gain, 0, 12);   // 같은 버프면 그대로
});

const SOCK = { partners: [{ name: "사냥석 보뎀 2.5%", stats: { boss: 0.025 } }] };
// 크리·극대 a·b칸 옮기기 (+면 사냥석을 빼고 그 스탯 6%), 그리고 크리·극대 각각 ±3칸 중 가장 좋은 DPS (계산기 코드와 따로 만든 기대값)
const moved = (w, a, b) => ({ ...w, crit: critFromStat(statFromCrit(w.crit) + 0.06 * a), maxi: maxiFromStat(statFromMaxi(w.maxi) + 0.06 * b), boss: w.boss - 0.025 * (a + b) });
const bestSockets = (w, job, resist, setup) => {
  let v = -Infinity;
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) v = Math.max(v, dpsIndex(resolve(moved(w, a, b), job, resist, setup)));
  return v;
};

test("크리·극대 소켓 더 맞추기: 지금은 소켓 그대로 세고, 소켓만 맞춰도 오르는 만큼은 따로 알려 준다", () => {
  // 보뎀이 아주 높아서 사냥석보다 크리·극대가 귀한 캐릭터 (지금 소켓이 덜 맞음)
  const c = { win: { ...PICARO.win, boss: 3.0 }, job: PICARO.job, resist: PICARO.resist, setup: PICARO.setup, sockets: SOCK };
  const now = dpsIndex(resolve(c.win, c.job, c.resist, c.setup));
  const same = compareGear(c, emptyGear(), emptyGear());
  assert.ok(same.baseTune && same.baseTune.gain > 0 && same.baseTune.swaps.length && same.baseTune.swaps.every(s => s.dir === 1 && s.name === "사냥석 보뎀 2.5%"), JSON.stringify(same.baseTune));
  near(1 + same.baseTune.gain, bestSockets(c.win, c.job, c.resist, c.setup) / now, 9);
  near(same.gain, same.baseTune.gain, 12);   // 장비가 그대로면 DPS 변화 = 소켓만 맞춘 몫 (지금 소켓 그대로 대비)
  // 소켓이 이미 맞는 캐릭터는 알려 줄 게 없고, 장비가 그대로면 ±0%
  const fit = compareGear({ ...c, win: PICARO.win }, emptyGear(), emptyGear());
  assert.equal(fit.baseTune, null);
  near(fit.gain, 0, 12);
  // 소켓 교체 기준이 "교체 X"면 예전처럼 지금 소켓 그대로
  const off = compareGear({ ...c, sockets: null }, emptyGear(), emptyGear());
  assert.equal(off.baseTune, null);
  near(off.gain, 0, 12);
});

test("크리·극대 소켓 더 맞추기: 보뎀만 크게 늘어도 바꾼 뒤는 소켓을 다시 나눈 값으로 센다 (±3칸 중 가장 좋은 것)", () => {
  const c = { win: PICARO.win, job: PICARO.job, resist: PICARO.resist, setup: PICARO.setup, sockets: SOCK };
  const sc = gearScorer(c, emptyGear()), fx = { visible: { boss: 0.6 }, cdMults: [], finals: [] };
  const want = bestSockets({ ...c.win, boss: c.win.boss + 0.6 }, c.job, c.resist, c.setup) / dpsIndex(resolve(c.win, c.job, c.resist, c.setup)) - 1;   // 지금(소켓 그대로) 대비
  near(sc.valueOf(fx, null, "wide") - 1, want, 9);
  // 보뎀이 넘치면 사냥석을 크리·극대로 돌리는 게 이득이라, 예전 방식(크리·극대가 안 바뀌면 소켓 그대로)보다 높다
  assert.ok(sc.valueOf(fx, null, "wide") > sc.valueOf(fx, null) + 1e-4);
  // 한 칸씩 옮겨 보는 빠른 방법도 예전 방식보다 낮지 않다
  assert.ok(sc.valueOf(fx, null, "climb") >= sc.valueOf(fx, null) - 1e-12);
});

// ----- 방어구 -----
const EQ = (type, enh, ref, set = null) => ({ top: { type, enh, ref }, bottom: { type, enh, ref }, gloves: { type, enh, ref }, shoes: { type, enh, ref }, set });

test("방어구: 엑사스케일 → 네블론 (4부위 12강 21재련) 은 적응력 -4%, 초적응력 +10%, 크뎀 -12%, 공격력% +4%", () => {
  const r = compareGear(ctx, gear({ equip: EQ("엑사스케일", 12, 21, "연산") }), gear({ equip: EQ("네블론", 12, 21, "연산") }));
  const d = Object.fromEntries(Object.entries(r.delta).filter(([, v]) => Math.abs(v) > 1e-12));
  assert.deepEqual(Object.keys(d).sort(), ["adapt", "atk_pct", "crit_dmg", "super_adapt"]);
  near(d.adapt, -0.04, 12); near(d.super_adapt, 0.10, 12); near(d.crit_dmg, -0.12, 12); near(d.atk_pct, 0.04, 12);
  assert.deepEqual(r.hidden.final[0], r.hidden.final[1]);   // 상의 강화(최종뎀)·연산 세트는 그대로
  assert.deepEqual([r.after.nebulon, r.before.nebulon], [4, 0]);
});

test("방어구: 부위 강화 효과 (상의 최종뎀, 장갑 모스뎀) 와 강렬·초월 재련", () => {
  const fx = gearEffects(gear({ equip: { top: { type: "엑사스케일", enh: 12, ref: 21 }, gloves: { type: "엑사스케일", enh: 11, ref: 0 }, set: null } }), "물리");
  assert.deepEqual(fx.finals.map(x => +x.toFixed(6)), [0.14]);
  near(fx.visible.all_skill, 0.55, 12);
  near(fx.visible.cho, 0.10, 12); near(fx.visible.gang, 0.10, 12);
  assert.equal(fx.fixedAtk, 2000);                           // 고정 공격력은 따로 모아 두기만 한다
});

test("방어구: 4세트는 4부위가 모두 그 세트를 쓸 수 있는 방어구일 때만 켜진다", () => {
  const on = gearEffects(gear({ equip: EQ("네블론", 0, 0, "연산") }), "물리");
  assert.deepEqual(on.equipSet, { name: "연산", active: true });
  assert.deepEqual(on.finals.map(x => +x.toFixed(6)), [0.02, 0.2]);   // 상의 0강 2% + 연산 20%
  near(on.visible.adapt, 0.02, 12);
  const mixed = EQ("네블론", 0, 0, "연산"); mixed.gloves = { type: "테네브로스", enh: 0, ref: 0 };
  assert.equal(gearEffects(gear({ equip: mixed }), "물리").equipSet.active, false);
  const three = EQ("네블론", 0, 0, "연산"); three.shoes = null;
  assert.equal(gearEffects(gear({ equip: three }), "물리").equipSet.active, false);
  const tene = gearEffects(gear({ equip: EQ("테네브로스", 0, 0, "테네브로스-(속저 모스뎀)") }), "마법");
  near(tene.visible.atk_pct, 0.05, 12);
});

test("방어구: 하의·신발 강화가 바뀌면 버프 세팅의 하의 크리·신발 극대 곱연산을 그만큼 옮긴다", () => {
  const one = (part, enh) => gear({ equip: { [part]: { type: "네블론", enh, ref: 0 }, set: null } });
  const base = resolve(ctx.win, ctx.job, ctx.resist, ctx.setup);
  const r = compareGear(ctx, one("bottom", 12), one("bottom", 13));   // 12강·13강은 강화 효과(보뎀·초적응)가 같다
  const s2 = { ...ctx.setup, crit_mults: [ctx.setup.crit_mults[0] + 0.01, ...ctx.setup.crit_mults.slice(1)] };
  // 하의 고정 공격력도 부위 기본 공격력 x (13강 배율 - 12강 배율) 만큼 오른다
  const after = resolve(ctx.win, ctx.job, ctx.resist, s2);
  after.fixed_atk_ratio = ARMOR_BASE_ATTACK[ctx.job.tier].bottom * (ENHANCE_MULT[13] - ENHANCE_MULT[12]) / baseAttack(ctx.win);
  near(r.gain, dpsIndex(after) / dpsIndex(base) - 1, 10);
  near(r.setup.crit_mults[0], ctx.setup.crit_mults[0] + 0.01, 12);
  const m = compareGear(ctx, one("shoes", 12), one("shoes", 9));
  near(m.setup.maxi_mults[0], ctx.setup.maxi_mults[0] - 0.03, 12);
  // 지금 방어구를 안 넣은 부위는 옮기지 않는다
  near(compareGear(ctx, gear(), one("bottom", 12)).setup.crit_mults[0], ctx.setup.crit_mults[0], 12);
});

test("방어구: 네블론 옵션 변환은 합연으로 더하고, 강화당 옵션은 그 부위 강화를 곱한다", () => {
  const opts = [{ name: "크리티컬", step: 10 }, { name: "강화 1당 물마공 (%)", step: 10 }, { name: "강인한 스킬 데미지", step: 10 }];
  const fx = (type, o) => gearEffects(gear({ equip: { top: { type, enh: 12, ref: 0, opts: o }, set: null } }), "물리").visible;
  const a = fx("네블론", opts), b = fx("네블론", []);
  near(a.crit - (b.crit || 0), 0.012, 12);                 // 크리 1.2 -> +1.2%
  near(a.atk_pct - (b.atk_pct || 0), 0.024, 12);           // 강화당 0.2% x 12강
  assert.deepEqual(Object.keys(a).sort(), ["atk_pct", "boss", "crit", "super_adapt"]);   // 강인한 스킬 데미지는 계산 안 함
  assert.deepEqual(fx("엑사스케일", opts), fx("엑사스케일", []));   // 옵션 변환은 네블론만
});

test("방어구: 네블론 부위가 늘면 늘어난 소켓에 가장 좋은 마법석을 끼우고, 줄면 손해가 가장 적은 것을 뺀다", () => {
  const stone = { name: "사냥석", stats: { boss: 0.025 } };
  const c = { ...ctx, slotStone: stone };
  const one = type => gear({ equip: { top: { type, enh: 12, ref: 21 }, set: null } });
  const up = compareGear(c, one("엑사스케일"), one("네블론"));
  assert.deepEqual(up.swaps.map(x => [x.k, x.dir]), [["slot", 1]]);
  // 소켓까지 넣은 스탯창은 장비만 바꾼 스탯창에 고른 마법석 한 칸을 더한 것
  const add = { "사냥석": { boss: 0.025 }, "크리 6%": { crit: 0.06 }, "극대 6%": { maxi: 0.06 } }[up.swaps[0].name];
  assert.ok(add);
  if (add.boss) near(up.real.boss - up.win.boss, 0.025, 12);
  // 사냥석까지 후보에 넣으면 크리·극대만 후보일 때보다 낮을 수 없다
  const s = gearScorer(c, one("엑사스케일")), fx = s.evaluate(one("네블론")).fx;
  const plain = gearScorer({ ...ctx }, one("엑사스케일"));   // 후보: 크리·극대만
  assert.ok(s.evaluate(one("네블론")).value >= plain.evaluate(one("네블론")).value - 1e-12);
  assert.equal(fx.nebulon, 1);
  const down = compareGear(c, one("네블론"), one("엑사스케일"));
  assert.deepEqual(down.swaps.map(x => [x.k, x.dir]), [["slot", -1]]);
  assert.deepEqual(compareGear(c, one("네블론"), one("네블론")).swaps, []);
});

test("방어구: 네블론 카트리지는 같은 종류면 가장 높은 레벨 하나만 세고, 보이는 효과와 오버플로우 최종 데미지를 넣는다", () => {
  const neb = cart => ({ type: "네블론", enh: 0, ref: 0, cart });
  const eq = (...carts) => ({ top: neb(carts[0]), bottom: neb(carts[1]), gloves: neb(carts[2]), shoes: neb(carts[3]), set: null });
  const fx = e => gearEffects(gear({ equip: e }), "물리");
  const base = fx(eq(null, null, null, null));
  const a = fx(eq({ name: "배틀 카트리지 Type - 4", lv: 6 }, { name: "배틀 카트리지 Type - 4", lv: 2 }, { name: "배틀 카트리지 Type - 3", lv: 4 }, { name: "하이퍼 카트리지 [오버플로우]", lv: 3 }));
  near(a.visible.crit_dmg - (base.visible.crit_dmg || 0), 0.03, 12);   // 배틀 4 Lv6 하나만 (Lv2는 안 셈)
  near(a.visible.cho - (base.visible.cho || 0), 0.02, 12); near(a.visible.gang - (base.visible.gang || 0), 0.02, 12);
  assert.deepEqual(a.finals.slice().sort(), base.finals.concat([0.015]).sort());   // 오버플로우 Lv3 최종 1.5%
  assert.deepEqual(a.cartridges.counts, { hyper: 1, support: 0, battle: 2 });
  const u = fx(eq({ name: "하이퍼 카트리지 [앰플리파이어]", lv: 6 }, { name: "서포트 카트리지 Type - 1", lv: 6 }, null, null));
  assert.deepEqual(u.unknown, ["하이퍼 카트리지 [앰플리파이어]"]);   // 수치 모름 -> 효과 없이
  assert.deepEqual(u.visible, base.visible); assert.deepEqual(u.finals, base.finals);   // 서포트 1은 서포터 전용
  assert.deepEqual(u.cartridges.counts, { hyper: 1, support: 1, battle: 0 });         // 개수에는 들어간다
});

test("방어구: 네블론이 있으면 글리터의 훈장은 그 카트리지 개수로 (곱연 크뎀: 배틀·클래식, 최종 데미지: 하이퍼·서포트)", () => {
  const neb = cart => ({ type: "네블론", enh: 0, ref: 0, cart });
  const g = (...carts) => gear({ normal: { ear: "글리터의 훈장" }, equip: { top: neb(carts[0]), bottom: neb(carts[1]), gloves: neb(carts[2] || null), shoes: neb(carts[3] || null), set: null } });
  const two = gearEffects(g({ name: "배틀 카트리지 Type - 4", lv: 6 }, { name: "클래식 카트리지 Type - 1", lv: 6 }, { name: "하이퍼 카트리지 [엑셀레이션]", lv: 6 }, { name: "하이퍼 카트리지 [뮤테이션]", lv: 6 }), "물리", null, null, 0);
  assert.deepEqual(two.cdMults, [0.01]);                              // 배틀·클래식 2개 (버프 세팅의 0개 대신)
  assert.ok(two.finals.some(f => Math.abs(f - (1.06 * 1.03 * 1.01 - 1)) < 1e-6));   // 하이퍼 2개
  const none = gearEffects(g(null, null), "물리", null, null, 2);
  assert.deepEqual(none.cdMults, []);                                 // 네블론에 카트리지가 없으면 0개
  assert.ok(none.finals.some(f => Math.abs(f - (1.06 * 1.03 - 1)) < 1e-6));
  const exa = gearEffects(gear({ normal: { ear: "글리터의 훈장" } }), "물리", null, null, 2);
  assert.deepEqual([exa.cdMults, exa.finals], [[0.01], [0.0973]]);    // 네블론이 없으면 지금처럼 버프 세팅 개수·아이템 값
});

test("방어구: 시줌(추가 효과)은 엑사·테네에만 붙고 (네블론은 없음), 크리·극대는 점감 전 합연, 모스뎀은 합연으로 더한다", () => {
  const fx = (type, sijum) => gearEffects(gear({ equip: { top: { type, enh: 0, ref: 0, sijum }, set: null } }), "물리").visible;
  const lines = [{ name: "크리티컬", step: 3 }, { name: "극대화", step: 1 }, { name: "모스뎀", step: 1 }];
  for (const type of ["엑사스케일", "테네브로스"]) {
    const a = fx(type, lines), b = fx(type, []);
    near(a.crit - (b.crit || 0), 0.02, 12); near(a.maxi - (b.maxi || 0), 0.01, 12); near(a.all_skill - (b.all_skill || 0), 0.005, 12);
  }
  assert.deepEqual(fx("네블론", lines), fx("네블론", []));   // 네블론에는 시줌이 없어서 넣어도 계산하지 않는다
  // 크리 2% 는 스탯창 크리에 점감 전 값으로 더해진다 (다른 악세의 크리와 같다)
  const r = compareGear(ctx, gear({ equip: { top: { type: "엑사스케일", enh: 0, ref: 0, sijum: [] }, set: null } }), gear({ equip: { top: { type: "엑사스케일", enh: 0, ref: 0, sijum: [{ name: "크리티컬", step: 3 }] }, set: null } }));
  near(r.delta.crit, 0.02, 12);
  assert.ok(r.win.crit > ctx.win.crit && r.win.crit - ctx.win.crit < 0.02);   // 점감이 걸려서 2%p보다 적게 오른다
});
