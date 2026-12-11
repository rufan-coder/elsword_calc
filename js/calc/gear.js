// 악세·아바타 교체 계산: 지금 낀 것과 바꿔 볼 것을 비교해 세트 효과까지 합친 DPS 변화를 구한다.
//
// 장착 상태(gear)의 모양
//   {
//     avatar:  { weapon, support, face_top, face_mid, face_low, top, bottom, arm, ear, neck, ring }   아바타 악세 이름 (없으면 null)
//     normal:  { ...같은 부위, ring2 }                                                              일반 악세 이름
//     outfit:  한 벌 아바타 이름,  wavatar: 무기 아바타 이름,  weapon: 무기 종류 (사룡무 등. 레이드 세트 개수에만 쓴다)
//     armor:   { hair, top, bottom, gloves, shoes }                                                레어 아바타 세트 이름
//     atma:    { element: "유수", grades: { face_mid, face_low, arm, neck }, lines: { face_low: ["boss", "add"], ... } }
//              아트마 속성, 부위별 등급, 부위별 추가효과(감정) 줄 (js/data/atma-lines.js 의 옵션 key. 그 칸에 추가효과가 있는 아트마 악세를 꼈을 때만 센다)
//     avatarSets: [세트 이름...] | null   무악 세트를 4개 이상 맞췄을 때 켜 둔 세트 (null 이면 자동)
//     town:    마을 버프 이름 | null      바꿔 볼 마을 버프 (null 이면 스펙 계산에서 고른 버프 그대로)
//     spirit:  0~2 | null                 아티팩트 정령석 중 양극화로 고른 개수 (나머지는 물마). null 이면 입력 안 함
//     equip:   { top, bottom, gloves, shoes, set } | null   방어구. 부위마다 { type: "네블론", enh: 강화, ref: 재련, opts } 또는 null,
//              opts: 네블론 옵션 변환 [{ name: ARMOR_REROLL 이름, step: 1~10 }, ...] (네블론만, 3줄까지)
//              cart: 네블론 카트리지 { name: CARTRIDGES 이름, lv: 1~6 } 또는 null (네블론만)
//              sijum: 추가 효과 (시줌) [{ name: ARMOR_SIJUM 이름, step: 1~ }, ...] (엑사·테네만, 3줄까지. 네블론에는 시줌이 없다)
//              set: 4세트 이름 (js/data/equipment.js 의 ARMOR_SETS). 지금 방어구를 넣은 부위만 계산한다
//   }
//
// 계산 방법
//   스탯창 값에는 지금 낀 것의 효과가 이미 들어 있다. 그래서
//     바꾼 뒤 스탯창 = 지금 스탯창 - 지금 장비의 "보이는 효과" + 바꾼 장비의 "보이는 효과"
//   곱연 크뎀과 최종 데미지는 스탯창에 안 보이므로 양쪽 모두 따로 곱해서 비교한다.
//   글리터의 훈장의 곱연 크뎀은 버프 세팅의 배틀·클래식 카트리지 개수(setup.glitter_battle)를 따른다.
//   단 그쪽 장착에 네블론 방어구가 있으면 그 카트리지로 센다 (곱연 크뎀은 배틀·클래식, 최종 데미지는 하이퍼·서포트 개수).
//   카트리지는 같은 종류면 가장 높은 레벨 하나만 센다. 서플라이·서포트 1·2는 서포터만 효과가 있어서 효과는 빼고 개수에만 넣는다.
//   방어구의 하의·신발 강화(크리·극대 곱연산)는 버프 세팅의 하의·신발 강화 수치를 바뀐 강화 차이만큼 옮겨서 센다.
//   고정 공격력(악세·아바타의 물공·마공, 방어구 재련)은 기본 공격력에 더한다. 기본 공격력은 스탯창 공격력을 (1 + 스탯형)·(1 + 패시브형 26.5%)로
//   나눠 되돌린다 (시트와 같음). 무기 공격력 칸이 비어 있어 스탯형을 모르면 고정 공격력은 계산하지 않는다.
//   네블론 방어구는 부위마다 소켓이 1칸 더 있다. 네블론 부위 수가 바뀌면 늘어난 칸에 크리 6%·극대 6%·ctx.slotStone 중
//   DPS가 가장 높은 것을 끼운다 (줄면 빼서 손해가 가장 적은 것을 뺀다). 고르는 기준은 지금 스탯창에 방어구 변화만 반영한 상태.
//   크리·극대 소켓 기준을 꺼도 센다.

import { ACCESSORIES, NEW_ACCESSORIES, ARMOR_AVATARS, WEAPON_AVATARS, ANY_WEAPON_AVATARS, OUTFITS, WEAPONS, SETS, ATMA, AVATAR_SET_LIMIT, SPIRIT_STONES } from "../data/accessories.js";
import { critFromStat, statFromCrit, maxiFromStat, statFromMaxi } from "./diminish.js";
import { resolve, dpsIndex, has, baseAttack } from "./stats.js";
import { setupWithTown, buffItems } from "./buffs.js";
import { BUFF_ITEMS } from "../data/buffs.js";
import { CRIT_MAXI_PER_SLOT } from "../data/stones.js";
import { lineStats } from "../data/atma-lines.js";
import { ARMOR_TYPES, ARMOR_PART_ENHANCE, ARMOR_SETS, ARMOR_REROLL, ARMOR_SIJUM, CARTRIDGES, ARMOR_BASE_ATTACK, ENHANCE_MULT } from "../data/equipment.js";

const ACC_BY_NAME = new Map([...ACCESSORIES, ...NEW_ACCESSORIES].map(a => [a.name, a]));
const WAVATAR_BY_NAME = new Map([...WEAPON_AVATARS, ...ANY_WEAPON_AVATARS].map(w => [w.name, w]));   // "아무거나"는 세트 없이 능력치만
const OUTFIT_BY_NAME = new Map(OUTFITS.map(o => [o.name, o]));
const WEAPON_BY_NAME = new Map(WEAPONS.map(w => [w.name, w]));

/** 계산기가 다루지 않는 효과 (보여 주기만) */
export const IGNORED = { aspd: "동작 속도", extra_dmg: "추가 데미지", pdef_ign: "물리 방어 무시", mdef_ign: "마법 방어 무시", tough: "강인한 스킬 데미지", active: "액티브 스킬 데미지" };

export const STAT_NAMES = {
  crit: "크리티컬", maxi: "극대화", crit_dmg: "크리티컬 데미지", boss: "보스 데미지", polar: "양극화", all_skill: "모든 스킬 데미지",
  cho: "초월한 스킬 데미지", gang: "강렬한 스킬 데미지", hp_over: "HP 50% 초과 적 데미지", hp_under: "HP 50% 이하 적 데미지", hp100: "HP 100% 이하 적 데미지",
  add: "추가 지속 피해", adapt: "적응력", cdr_all: "모든 스킬 재사용 시간 감소", atk_pct: "공격력 % (스텟)",
  cd_mult: "크뎀 곱연산", final: "최종 데미지", super_adapt: "초적응력", ...IGNORED,
};

export const emptyGear = () => ({
  avatar: {}, normal: {}, outfit: null, wavatar: null, weapon: null, armor: {},
  atma: { element: "유수", grades: {}, lines: {} }, avatarSets: null, town: null, spirit: null, equip: null,
});

/** 추가효과(감정)가 붙는 아이템인지: 아트마 악세. 만다라는 니르바나만 (만다라 아트마에는 없다) */
export function hasAtmaLines(name) {
  const a = name && ACC_BY_NAME.get(name);
  return !!(a && a.atma && a.layer === "normal" && (a.slot !== "top" || a.name.includes("니르바나")));
}

// ----- 방어구 (엑사스케일·테네브로스·네블론) -----
export const EQUIP_PARTS = ["top", "bottom", "gloves", "shoes"];
/** 장비 데이터의 효과 묶음 -> 계산용 (강렬·초월 각각, 고정 공격력은 뺀다). 같은 묶음은 같은 객체로 돌려준다 (prepared 캐시) */
const EQUIP_STATS = new Map();
function equipStats(stats) {
  if (!EQUIP_STATS.has(stats)) {
    const out = {};
    for (const [k, v] of Object.entries(stats || {})) {
      if (k === "fixed_atk") continue;
      if (k === "cho_gang") { out.cho = (out.cho || 0) + v; out.gang = (out.gang || 0) + v; }
      else out[k] = (out[k] || 0) + v;
    }
    EQUIP_STATS.set(stats, out);
  }
  return EQUIP_STATS.get(stats);
}
const PART_STATS = new Map();
const partStat = (key, v) => {
  const k = key + v;
  if (!PART_STATS.has(k)) PART_STATS.set(k, key === "cho_gang" ? { cho: v, gang: v } : { [key]: v });
  return PART_STATS.get(k);
};

/**
 * 네블론 카트리지: { has: 네블론 부위가 있는지, best: 종류 -> 가장 높은 레벨, counts: 글리터의 훈장 개수 { hyper, support, battle } (서로 다른 종류, 최대 2) }
 */
export function equipCartridges(equip) {
  const best = new Map(), counts = { hyper: 0, support: 0, battle: 0 };
  let has = false;
  if (equip) for (const part of EQUIP_PARTS) {
    const e = equip[part], t = e && ARMOR_TYPES[e.type];
    if (!t || !t.nebulon) continue;
    has = true;
    if (e.cart && CARTRIDGES[e.cart.name]) best.set(e.cart.name, Math.max(best.get(e.cart.name) || 0, e.cart.lv));
  }
  for (const name of best.keys()) {
    const g = CARTRIDGES[name].group, k = g === "battle-classic" ? "battle" : g;
    counts[k] = Math.min(2, counts[k] + 1);
  }
  return { has, best, counts };
}

/**
 * 방어구 효과를 더한다. 부위마다 강화·재련 효과, 부위 강화 효과(상의 최종뎀, 장갑 모스뎀, 하의·신발은 partMult 로 따로), 4세트 효과.
 * acc 에 equipSet({ name, active }), nebulon(네블론 부위 수), partMult({ crit, maxi }) 를 남기고, 고정 공격력은 fixedAtk 에 더한다:
 *   재련 고정 공격력, 그리고 tier(전직 공격력 티어)를 주면 부위 기본 공격력 x 강화 배율도 (상의 강화를 바꾸면 고정 공격력이 바뀐다)
 */
function addEquip(acc, equip, atkType, cart = equipCartridges(equip), tier = null) {
  acc.equipSet = null; acc.nebulon = 0; acc.fixedAtk = acc.fixedAtk || 0; acc.partMult = {}; acc.cartridges = cart;
  if (!equip) return;
  // 카트리지 (같은 종류는 가장 높은 레벨 하나). 수치를 모르는 것은 효과 없이, 서포터 전용은 효과를 뺀다
  for (const [name, lv] of cart.best) {
    const def = CARTRIDGES[name];
    if (def.unknown) { acc.unknown.push(name); continue; }
    if (def.supporterOnly) continue;
    for (const [k, arr] of Object.entries(def.visible || {})) addStats(acc, partStat(k, arr[lv - 1]), atkType);
    if (def.hidden && def.hidden.final) acc.finals.push(def.hidden.final[lv - 1]);
  }
  const P = ARMOR_PART_ENHANCE;
  for (const part of EQUIP_PARTS) {
    const e = equip[part], t = e && ARMOR_TYPES[e.type];
    if (!t) continue;
    const enh = t.enhance[e.enh] || {}, ref = t.reforge[e.ref] || {};
    addStats(acc, equipStats(enh), atkType);
    addStats(acc, equipStats(ref), atkType);
    acc.fixedAtk += (ref.fixed_atk || 0) + (tier && ARMOR_BASE_ATTACK[tier] ? (ARMOR_BASE_ATTACK[tier][part] || 0) * (ENHANCE_MULT[e.enh] || 1) : 0);
    for (const o of t.nebulon ? [] : e.sijum || []) {   // 추가 효과 (시줌): 엑사·테네만 (네블론은 시줌 대신 옵션 변환). 크리·극대는 점감 전 합연, 모스뎀은 합연
      const def = ARMOR_SIJUM[o.name], v = def && def.steps[o.step - 1];
      if (v) addStats(acc, partStat(def.stat, v), atkType);
    }
    if (t.nebulon) {
      acc.nebulon++;
      for (const o of e.opts || []) {   // 옵션 변환 (합연). "강화 1당" 옵션은 그 부위 강화 수치를 곱한다
        const def = ARMOR_REROLL[o.name], v = def && def.steps[o.step - 1];
        if (def && def.stat && v) addStats(acc, partStat(def.stat, +(v * (def.perEnhance ? e.enh : 1)).toFixed(6)), atkType);
      }
    }
    if (part === "top") acc.finals.push(P.top.final.base + P.top.final.per * e.enh);
    if (part === "gloves") addStats(acc, partStat("all_skill", P.gloves.all_skill.base + P.gloves.all_skill.per * e.enh), atkType);
    if (part === "bottom") acc.partMult.crit = P.bottom.crit_mult.base + P.bottom.crit_mult.per * e.enh;
    if (part === "shoes") acc.partMult.maxi = P.shoes.maxi_mult.base + P.shoes.maxi_mult.per * e.enh;
  }
  const set = equip.set && ARMOR_SETS[equip.set];
  if (set) {
    const active = EQUIP_PARTS.every(p => equip[p] && set.armor.includes(equip[p].type));
    acc.equipSet = { name: equip.set, active };
    if (active) {
      addStats(acc, set.visible, atkType);
      if (set.hidden.final) acc.finals.push(set.hidden.final);
    }
  }
}

/** 하의·신발 강화가 바뀐 만큼 버프 세팅의 하의 크리·신발 극대 곱연산(crit_mults[0], maxi_mults[0])을 옮긴다 */
function withPartEnhance(st, fx, before) {
  const a = fx.partMult || {}, b = before.partMult || {};
  const dc = a.crit != null && b.crit != null ? a.crit - b.crit : 0;
  const dm = a.maxi != null && b.maxi != null ? a.maxi - b.maxi : 0;
  if (Math.abs(dc) < 1e-12 && Math.abs(dm) < 1e-12) return st;
  return Object.assign({}, st, {
    crit_mults: [(st.crit_mults[0] || 0) + dc, ...st.crit_mults.slice(1)],
    maxi_mults: [(st.maxi_mults[0] || 0) + dm, ...st.maxi_mults.slice(1)],
  });
}

/** 아티팩트 정령석 효과: 양극화로 고른 개수(0~2)마다 하나씩 만들어 둔다 (prepared 가 묶음 단위로 기억하므로) */
const SPIRIT_FX = Array.from({ length: SPIRIT_STONES.count + 1 }, (_, n) => {
  const out = {}, add = (stats, times) => { for (const [k, v] of Object.entries(stats)) out[k] = (out[k] || 0) + v * times; };
  add(SPIRIT_STONES.polar, n); add(SPIRIT_STONES.atk, SPIRIT_STONES.count - n);
  return out;
});

/** 아트마 악세 등급: 만다라는 이름에, 나머지는 따로 고른 값에 있다 */
function atmaGrade(item, slot, gear) {
  const m = item.name.match(/\((레전드리|유니크|엘리트|레어|일반),/);
  return m ? m[1] : (gear.atma.grades[slot] || "유니크");
}

/**
 * 능력치 묶음을 계산에 쓰기 좋은 모양으로 한 번만 바꿔 둔다 (자동 찾기에서 수만 번 부르므로).
 * [종류, 키, 값] 목록. 종류: 0 스탯창에 보이는 효과, 1 곱연 크뎀, 2 최종 데미지, 3 계산하지 않는 효과, 4 고정 공격력 (주 공격 타입 것만)
 */
const PREPARED = { 물리: new WeakMap(), 마법: new WeakMap() };
function prepared(stats, atkType) {
  const cache = PREPARED[atkType] || PREPARED.물리;
  let list = cache.get(stats);
  if (list) return list;
  list = [];
  for (const [k, v] of Object.entries(stats)) {
    if (k === "cd_mult") list.push([1, k, v]);
    else if (k === "final") list.push([2, k, v]);
    else if (k === "patk_pct" || k === "matk_pct") { if ((k === "patk_pct") === (atkType !== "마법")) list.push([0, "atk_pct", v]); }
    else if (k === "patk" || k === "matk") { if ((k === "patk") === (atkType !== "마법")) list.push([4, "fixed_atk", v]); }   // 고정 공격력: 기본 공격력에 더한다
    else if (IGNORED[k]) list.push([3, k, v]);
    else list.push([0, k, v]);
  }
  cache.set(stats, list);
  return list;
}

/**
 * 일반 악세의 능력치. 곱연 크뎀이 카트리지 개수에 따라 바뀌는 것(글리터의 훈장)은 battle 개수의 값으로 바꾼다.
 * glitter({ hyper, support }) 를 주면 글리터의 훈장 최종 데미지도 그 개수로 바꾼다.
 * battle 이 null 이면 데이터 값 그대로 (카트리지 2개 이상과 같음). 같은 묶음을 돌려줘야 prepared()의 캐시가 맞아서 개수별로 한 번만 만든다.
 */
const BY_BATTLE = new Map();
export function itemStats(a, battle, glitter = null) {
  const e = (battle != null || glitter) && a.layer === "normal" && (BUFF_ITEMS[a.slot] || {})[a.name];
  if (!e || !e.cd_mult_by_battle) return a.stats;
  const key = `${a.name}|${battle}|${glitter ? glitter.hyper + "," + glitter.support : ""}`;
  if (!BY_BATTLE.has(key)) {
    const s = Object.assign({}, a.stats);
    if (battle != null) {
      const v = buffItems(a.slot === "face_top" ? a.name : "", a.slot === "ear" ? a.name : "", battle)[0].v;
      delete s.cd_mult;
      if (v) s.cd_mult = v;
    }
    const f = glitter && e.final_by_cartridge;   // 네블론 카트리지를 넣었으면 하이퍼·서포트 개수로 최종 데미지
    if (f) s.final = +(f.base * f.hyper[glitter.hyper] * f.support[glitter.support] - 1).toFixed(6);
    BY_BATTLE.set(key, s);
  }
  return BY_BATTLE.get(key);
}

/** 효과 묶음에 다른 효과를 더한다 (곱연 크뎀·최종 데미지는 따로 모은다) */
function addStats(acc, stats, atkType) {
  if (!stats) return;
  for (const [kind, k, v] of prepared(stats, atkType)) {
    if (kind === 0) acc.visible[k] = (acc.visible[k] || 0) + v;
    else if (kind === 1) acc.cdMults.push(v);
    else if (kind === 2) acc.finals.push(v);
    else if (kind === 4) acc.fixedAtk = (acc.fixedAtk || 0) + v;
    else acc.ignored[k] = (acc.ignored[k] || 0) + v;
  }
}

/** 세트 개수 세기 */
export function countSets(gear) {
  const count = new Map(), bump = name => { if (name && name !== "없음") count.set(name, (count.get(name) || 0) + 1); };
  for (const name of Object.values(gear.avatar)) { const a = ACC_BY_NAME.get(name); if (a) bump(a.set); }
  for (const name of Object.values(gear.normal)) { const a = ACC_BY_NAME.get(name); if (a && !a.atma) bump(a.set); }
  const w = WAVATAR_BY_NAME.get(gear.wavatar); if (w) bump(w.set);
  const weapon = WEAPON_BY_NAME.get(gear.weapon); if (weapon) bump(weapon.set);
  for (const set of Object.values(gear.armor)) if (SETS[set]) bump(set);
  return count;
}

const STAGE_NUMS = Object.fromEntries(Object.entries(SETS).map(([n, s]) => [n, Object.keys(s.stages).map(Number)]));

/** 켜지는 세트 단계들: [{ name, kind, count, stages: [2, 3] }]. ignore 에 있는 세트는 없는 것으로 본다 */
function setStages(count, ignore) {
  const out = [];
  for (const [name, n] of count) {
    const s = SETS[name];
    if (!s || (ignore && ignore.has(name))) continue;
    const stages = STAGE_NUMS[name].filter(k => k <= n);
    if (stages.length) out.push({ name, kind: s.kind, count: n, stages });
  }
  return out;
}

/** 아트마 세트: 부위 4개 이상이면 위 등급부터 세어 4개째가 채워지는 등급 (유니크까지) */
export function atmaSet(gear) {
  const grades = [];
  for (const slot of ATMA.pieces) {
    const item = ACC_BY_NAME.get(gear.normal[slot]);
    if (item && item.atma) grades.push(atmaGrade(item, slot, gear));
  }
  const rank = g => ATMA.grades.indexOf(g);
  grades.sort((a, b) => rank(a) - rank(b));
  if (grades.length < ATMA.need) return { count: grades.length, grade: null, element: gear.atma.element };
  let grade = grades[ATMA.need - 1];
  if (rank(grade) < rank(ATMA.maxGrade)) grade = ATMA.maxGrade;
  return { count: grades.length, grade, element: gear.atma.element };
}

/**
 * 장착 상태의 효과 합계.
 * avatarChoice: 무악 세트가 4개 이상일 때 켤 세트 이름 목록 (없으면 개수가 많은 순)
 * ignore      : 세트 효과를 세지 않을 세트 이름 Set (자동 찾기가 오래된 세트를 맞추지 않게 할 때)
 * battle      : 버프 세팅의 배틀·클래식 카트리지 개수 (글리터의 훈장 곱연 크뎀. null 이면 데이터 값)
 * tier        : 전직 공격력 티어 (방어구 부위 기본 공격력에 쓴다. 없으면 방어구 고정 공격력은 재련 몫만)
 */
export function gearEffects(gear, atkType, avatarChoice, ignore, battle = null, tier = null) {
  const acc = { visible: {}, ignored: {}, cdMults: [], finals: [], unknown: [], fixedAtk: 0 };
  const cart = equipCartridges(gear.equip), b = cart.has ? cart.counts.battle : battle, glitter = cart.has ? cart.counts : null;   // 네블론이 있으면 그 카트리지로
  const items = [];
  for (const layer of ["avatar", "normal"]) for (const name of Object.values(gear[layer])) { const a = ACC_BY_NAME.get(name); if (a) items.push(a); }
  for (const a of items) { addStats(acc, itemStats(a, b, glitter), atkType); if (a.unknown) acc.unknown.push(a.name); }
  const lines = gear.atma.lines;   // 아트마 추가효과 줄 (그 칸에 추가효과가 있는 아트마 악세를 꼈을 때만)
  if (lines) for (const slot in lines) if (hasAtmaLines(gear.normal[slot])) addStats(acc, lineStats(slot, lines[slot]), atkType);
  const w = WAVATAR_BY_NAME.get(gear.wavatar); if (w) addStats(acc, w.stats, atkType);
  const o = OUTFIT_BY_NAME.get(gear.outfit); if (o) addStats(acc, o.stats, atkType);
  for (const [piece, set] of Object.entries(gear.armor)) {
    if (ARMOR_AVATARS[set]) addStats(acc, ARMOR_AVATARS[set][piece], atkType);
    else if (set) acc.unknown.push(`${set} (레어 아바타)`);
  }
  if (gear.spirit != null && SPIRIT_FX[gear.spirit]) addStats(acc, SPIRIT_FX[gear.spirit], atkType);
  addEquip(acc, gear.equip, atkType, cart, tier);

  // 세트 효과. 무악 세트는 AVATAR_SET_LIMIT 개까지만
  const all = setStages(countSets(gear), ignore);
  const avatarSets = all.filter(s => s.kind === "avatar");
  let on = avatarSets;
  if (avatarSets.length > AVATAR_SET_LIMIT) {
    const pick = avatarChoice && avatarChoice.filter(n => avatarSets.some(s => s.name === n)).slice(0, AVATAR_SET_LIMIT);
    on = pick && pick.length
      ? avatarSets.filter(s => pick.includes(s.name))
      : avatarSets.slice().sort((a, b) => b.count - a.count || b.stages.length - a.stages.length).slice(0, AVATAR_SET_LIMIT);
  }
  const sets = all.map(s => Object.assign({}, s, { active: s.kind !== "avatar" || on.includes(s) }));
  for (const s of sets) if (s.active) for (const k of s.stages) addStats(acc, SETS[s.name].stages[k], atkType);

  // 아트마 세트
  const atma = atmaSet(gear), effect = ATMA.sets[`${atma.element}의 아트마`];
  atma.active = !!(atma.grade && effect);
  if (atma.active) {
    if (effect.final) acc.finals.push(effect.final[atma.grade]);
    if (effect.cd_mult) acc.cdMults.push(effect.cd_mult[atma.grade]);
    if (effect.fixed) addStats(acc, effect.fixed, atkType);
  }
  return Object.assign(acc, { sets, atma, avatarSetCount: avatarSets.length });
}

/** 스탯창 값에 보이는 효과 변화량을 반영한다. 칸이 비어 있어 반영 못 한 효과는 blank 에 모은다 (아트마 추가효과 비교도 쓴다) */
export function shiftWindow(win, delta) {
  const out = Object.assign({}, win), blank = [];
  for (const [k, v] of Object.entries(delta)) {
    if (Math.abs(v) < 1e-12) continue;
    if (k === "crit") { if (has(win, "crit")) out.crit = critFromStat(Math.max(0, statFromCrit(win.crit) + v)); else blank.push(k); }
    else if (k === "maxi") { if (has(win, "maxi")) out.maxi = maxiFromStat(Math.max(0, statFromMaxi(win.maxi) + v)); else blank.push(k); }
    else if (k === "cdr_all") {
      if (!has(win, "cdr_gang") && !has(win, "cdr_cho")) blank.push(k);
      for (const c of ["cdr_gang", "cdr_cho"]) if (has(win, c)) out[c] = win[c] + v;
    }
    else if (has(win, k)) out[k] = win[k] + v;
    else blank.push(k);
  }
  return { win: out, blank };
}

const minus = (a, b) => {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = (a[k] || 0) - (b[k] || 0); if (Math.abs(d) > 1e-12) out[k] = d; }
  return out;
};
const prodOf = xs => xs.reduce((a, x) => a * (1 + x), 1);

/** fixedRatio: 지금 장착 대비 고정 공격력 변화 ÷ 기본 공격력 (0 이면 고정 공격력 변화 없음) */
function dps(win, job, resist, setup, fx, fixedRatio = 0) {
  // 버프 세팅의 얼상·귀걸이 크뎀 곱연산(item_cd_mults)은 빼고 장비 쪽 효과(fx.cdMults)로 센다 (같은 아이템을 두 번 세지 않게)
  const s = resolve(win, job, resist, Object.assign({}, setup, { cd_base_mults: setup.cd_base_mults.concat(fx.cdMults), item_cd_mults: [] }));
  if (fixedRatio) s.fixed_atk_ratio = fixedRatio;
  return dpsIndex(s) * prodOf(fx.finals) * (1 + (setup.town_final || 0));   // 마을 버프의 최종 데미지 (있는 버프만)
}

/**
 * 크리·극대 소켓 기준 (ctx.sockets): 장비나 마을 버프로 크리·극대가 바뀌면, 바뀐 만큼 그 스탯의 마법석(6%)을 다른 마법석과 바꿔 본다.
 *   바꿔 볼 칸 수 = 0칸부터 바뀐 양 / 6% 를 반올림한 칸까지 (크리 +10% -> 최대 2칸: 크리 −12%, 사냥석이면 보뎀 +5%).
 *   그중 DPS가 가장 높은 칸 수로 바꾼다. 바꾸는 쪽이 그대로 두는 것보다 낮으면 바꾸지 않는다 (DPS가 같으면 적게 바꾼다).
 *   (지금 소켓이 크극 최적이 아니면, 예를 들어 극대가 넘쳐서 크리가 귀한 캐릭터는 크리를 빼는 게 손해일 수 있다)
 *   늘었으면 그 마법석을 빼고, 줄었으면 더 끼운다. 크리를 먼저 정하고, 그 상태에서 극대를 정한다.
 * sockets.partners: 크리·극대 대신 끼우는 마법석 [{ name, stats: { boss: 0.025 } }, ...]
 * valueOf: 스탯창 -> DPS 지수 (칸 수를 고를 때 쓴다)
 * 반환: { real: 소켓 교체까지 한 스탯창, swaps: [{ k, dir, name }] }
 */
export function settleSockets(exactWin, delta, sockets, valueOf) {   // 아트마 시줌 비교도 쓴다
  let cur = exactWin;
  const swaps = [];
  for (const k of ["crit", "maxi"]) {
    const dk = delta[k] || 0;
    if (Math.abs(dk) < 1e-9 || !has(cur, k)) continue;
    const dir = dk > 0 ? -1 : 1, p = (dir < 0 ? sockets.add : sockets.remove)[0];
    if (!p || !Object.keys(p.stats).every(s => has(cur, s))) continue;
    const max = Math.round(Math.abs(dk) / CRIT_MAXI_PER_SLOT + 1e-9);   // 0.5 칸은 올린다
    if (!max) continue;
    let best = { n: 0, win: cur, v: valueOf(cur) };
    for (let n = 1; n <= max; n++) {
      const d = { [k]: dir * CRIT_MAXI_PER_SLOT * n };
      for (const [s, x] of Object.entries(p.stats)) d[s] = (d[s] || 0) - dir * x * n;
      const win = shiftWindow(cur, d).win, v = valueOf(win);
      if (v > best.v + 1e-12) best = { n, win, v };
    }
    cur = best.win;
    for (let i = 0; i < best.n; i++) swaps.push({ k, dir, name: p.name });
  }
  return { real: cur, swaps };
}

/**
 * 크리·극대 소켓을 더 맞춰 볼 칸 수: 찾는 동안은 한 칸씩 옮겨 보며 스탯마다 이 칸 수까지, 마지막 비교·화면은 각각 ±이 칸 수를 모두 따진다.
 * 크리·극대는 올릴수록 효율이 줄어서, 한 칸씩 옮겨 보기가 모두 따지기와 같은 답을 낸다 (무작위 스탯창 3000가지에서 모두 같았다)
 */
const SOCKET_CLIMB = 3, SOCKET_WIDE = 3;

/** 크리·극대 마법석 d칸 옮기기: +면 기준 마법석을 빼고 그 스탯 6%를 끼우고, -면 반대. 못 옮기면 null */
function moveSocket(win, k, d, sockets) {
  const p = (d > 0 ? sockets.remove : sockets.add)[0];
  if (!p || !has(win, k) || !Object.keys(p.stats).every(s => has(win, s))) return null;
  const delta = { [k]: d * CRIT_MAXI_PER_SLOT };
  for (const [s, x] of Object.entries(p.stats)) delta[s] = (delta[s] || 0) - d * x;
  return shiftWindow(win, delta).win;
}

/**
 * 한 칸씩 옮겨 보기: 크리·극대를 한 칸씩 옮겨 보고 DPS가 오를 때만 계속 옮긴다 (처음 자리에서 스탯마다 budget 칸까지).
 * 반환: { win, v, n: { crit, maxi } }  (n = 옮긴 칸 수, +면 그 스탯을 더 끼웠다)
 */
function climbSockets(win0, sockets, valueOf, budget, v0 = valueOf(win0)) {
  let cur = { win: win0, v: v0, n: { crit: 0, maxi: 0 } };
  for (;;) {
    let best = null;
    for (const k of ["crit", "maxi"]) for (const d of [1, -1]) {
      if (Math.abs(cur.n[k] + d) > budget) continue;
      const win = moveSocket(cur.win, k, d, sockets);
      if (!win) continue;
      const v = valueOf(win);
      if (v > cur.v + 1e-12 && (!best || v > best.v)) best = { win, v, n: { ...cur.n, [k]: cur.n[k] + d } };
    }
    if (!best) return cur;
    cur = best;
  }
}

/** 넓게 나눠 보기: 크리·극대를 각각 -R..R 칸 모두 따져 가장 좋은 것. 반환은 climbSockets 와 같다 */
function gridSockets(win0, sockets, valueOf, R, v0 = valueOf(win0)) {
  let best = { win: win0, v: v0, n: { crit: 0, maxi: 0 } };
  for (let a = -R; a <= R; a++) {
    const wc = a ? moveSocket(win0, "crit", a, sockets) : win0;
    if (!wc) continue;
    for (let b = -R; b <= R; b++) {
      if (!a && !b) continue;
      const w = b ? moveSocket(wc, "maxi", b, sockets) : wc;
      if (!w) continue;
      const v = valueOf(w);
      if (v > best.v + 1e-12) best = { win: w, v, n: { crit: a, maxi: b } };
    }
  }
  return best;
}

/** settleSockets 의 교체 목록에 더 옮긴 칸 수(n)를 합쳐, 스탯마다 실제로 바꾸는 칸만 남긴다 */
function netSwaps(swaps, n, sockets) {
  const out = [];
  for (const k of ["crit", "maxi"]) {
    const t = swaps.filter(s => s.k === k).reduce((a, s) => a + s.dir, 0) + (n[k] || 0);
    const p = (t > 0 ? sockets.remove : sockets.add)[0];
    for (let i = 0; i < Math.abs(t); i++) out.push({ k, dir: Math.sign(t), name: p.name });
  }
  return out;
}

/**
 * 네블론 소켓: 네블론 부위 수가 dn 만큼 바뀌면 그만큼 소켓 칸을 끼우거나(dn > 0) 뺀다(dn < 0).
 * 한 칸씩, 끼울 때는 DPS가 가장 높아지는 마법석, 뺄 때는 빼도 DPS가 가장 높게 남는 마법석을 고른다. 반환: 고른 마법석 목록
 */
function pickSlots(cur, dn, dpsOf, stones) {
  const dir = dn > 0 ? 1 : -1, picked = [];
  for (let i = 0; i < Math.abs(dn); i++) {
    let best = null;
    for (const p of stones) {
      const w = shiftWindow(cur, slotDelta([p], dir)).win, v = dpsOf(w);
      if (!best || v > best.v) best = { w, v, p };
    }
    cur = best.w; picked.push(best.p);
  }
  return picked;
}
const slotDelta = (stones, dir) => {
  const d = {};
  for (const p of stones) for (const [s, x] of Object.entries(p.stats)) d[s] = (d[s] || 0) + dir * x;
  return d;
};

/** 무악 세트가 4개 이상이면, 켤 수 있는 조합 중 score(세트 이름 목록)가 가장 높은 것. 3개 이하면 null */
function bestAvatarChoice(gear, score, ignore) {
  const names = setStages(countSets(gear), ignore).filter(s => s.kind === "avatar").map(s => s.name);
  if (names.length <= AVATAR_SET_LIMIT) return null;
  let best = null;
  const pick = (start, chosen) => {
    if (chosen.length === AVATAR_SET_LIMIT) {
      const v = score(chosen);
      if (!best || v > best.v) best = { v, chosen: chosen.slice() };
      return;
    }
    for (let i = start; i < names.length; i++) { chosen.push(names[i]); pick(i + 1, chosen); chosen.pop(); }
  };
  pick(0, []);
  return best.chosen;
}

/**
 * 지금 장착(before)을 기준으로 다른 장착을 평가하는 함수들 (교체 비교와 자동 찾기가 같이 쓴다).
 * 반환: {
 *   before,
 *   evaluate(afterGear) -> { fx, shifted, value: 지금 대비 DPS 배율 }
 *   valueOf(fx, g)      -> 효과 묶음 { visible, cdMults, finals } 의 지금 대비 DPS 배율 (자동 찾기가 스탯별 가치를 잴 때 쓴다. g 는 마을 버프용)
 * }
 * 지금 장착은 ctx.setup 의 마을 버프로, 바꾼 장착은 g.town 이 있으면 그 마을 버프로 계산한다.
 * opts.ignoreSets: 세트 효과를 세지 않을 세트 (자동 찾기 전용)
 * ctx.extra: 옵션 변화량 자유 입력 (악세 세팅). 장비 목록에 없는 변화(소켓·추가효과 등)를 바꾼 장착 쪽에 늘 더한다.
 *            능력치 묶음과 같은 모양 { crit, boss, cd_mult, final, patk, matk, ... } (크리·극대는 소켓 수치처럼 점감 전)
 */
export function gearScorer(ctx, beforeGear, { ignoreSets = null } = {}) {
  const { win, job, resist, setup } = ctx, atkType = job ? job.type : "물리";
  const extraFx = ctx.extra && Object.keys(ctx.extra).length ? (() => { const a = { visible: {}, ignored: {}, cdMults: [], finals: [], fixedAtk: 0 }; addStats(a, ctx.extra, atkType); return a; })() : null;
  /** 바꾼 장착의 효과 묶음에 자유 입력을 더한다 (지금 장착에는 더하지 않는다) */
  const plus = fx => !extraFx ? fx : Object.assign({}, fx, {
    visible: Object.fromEntries([...new Set([...Object.keys(fx.visible), ...Object.keys(extraFx.visible)])].map(k => [k, (fx.visible[k] || 0) + (extraFx.visible[k] || 0)])),
    cdMults: fx.cdMults.concat(extraFx.cdMults), finals: fx.finals.concat(extraFx.finals), fixedAtk: (fx.fixedAtk || 0) + extraFx.fixedAtk,
  });
  const setupFor = g => g && g.town && g.town !== ctx.town ? setupWithTown(setup, g.town) : setup;
  const battle = setup.glitter_battle ?? null;
  const tier = job ? job.tier : null;
  const before = gearEffects(beforeGear, atkType, beforeGear.avatarSets, ignoreSets, battle, tier);
  const baseDps = dps(win, job, resist, setup, before);
  // 고정 공격력: 지금 장착 대비 변화를 스탯창에서 되돌린 기본 공격력으로 나눈 값 (무기 공격력이 없으면 세지 않는다)
  const baseAtk = baseAttack(win), fixedOf = fx => baseAtk ? ((fx.fixedAtk || 0) - (before.fixedAtk || 0)) / baseAtk : 0;
  // 크리·극대 소켓 기준: 대신 끼울 마법석은 지금 상태에서 한 칸 끼웠을 때 가장 좋은 것, 뺄 마법석은 한 칸 뺐을 때 손해가 가장 적은 것 하나씩
  // (칸마다 다시 고르면 자동 찾기가 몇 배 느려진다. 순서가 바뀌는 경우는 드물다)
  let sockets = null;
  if (ctx.sockets && ctx.sockets.partners) {
    const ok = ctx.sockets.partners.filter(p => Object.keys(p.stats).every(s => has(win, s)));
    const at = (p, sign) => { const d = {}; for (const [s, x] of Object.entries(p.stats)) d[s] = sign * x; return dps(shiftWindow(win, d).win, job, resist, setup, before); };
    if (ok.length) sockets = {
      add: [ok.reduce((a, p) => at(p, 1) > at(a, 1) ? p : a)],
      remove: [ok.reduce((a, p) => at(p, -1) > at(a, -1) ? p : a)],
    };
  }
  // "지금"은 지금 소켓 그대로 센다 (DPS 변화의 기준). 바꾼 뒤는 소켓을 더 맞춰 보므로, 지금 소켓이 덜 맞으면 그 몫도 DPS 변화에 들어간다.
  // 그래서 장비를 그대로 두고 크리·극대 소켓만 맞춰도 오르는 만큼을 따로 알려 준다 (baseTune)
  let baseTune = null;
  if (sockets) {
    const wd = gridSockets(win, sockets, w => dps(w, job, resist, setup, before), SOCKET_WIDE, baseDps);
    if (wd.v > baseDps * (1 + 1e-12)) baseTune = { gain: wd.v / baseDps - 1, swaps: netSwaps([], wd.n, sockets), win: wd.win };
  }
  // 네블론 소켓에 끼울 후보: 크리 6%, 극대 6%, 소켓 교체 기준 마법석 (스탯창에 그 칸이 있는 것만)
  const slotStones = [{ name: `크리 ${CRIT_MAXI_PER_SLOT * 100}%`, stats: { crit: CRIT_MAXI_PER_SLOT } }, { name: `극대 ${CRIT_MAXI_PER_SLOT * 100}%`, stats: { maxi: CRIT_MAXI_PER_SLOT } }]
    .concat(ctx.slotStone ? [ctx.slotStone] : []).filter(p => Object.keys(p.stats).every(s => has(win, s)));
  // 네블론 소켓에 끼울(뺄) 마법석은 방어구마다 한 번만 고른다: 지금 스탯창에 방어구 변화만 반영한 상태에서
  // (악세 조합마다 다시 고르면 자동 찾기가 몇 배 느려진다)
  const equipOnly = eq => { const a = { visible: {}, cdMults: [], finals: [], ignored: {}, unknown: [] }; addEquip(a, eq, atkType); return a; };
  const slotMemo = new Map(), beforeEquip = equipOnly(beforeGear.equip);
  const slotPlan = (g, dn) => {
    const key = JSON.stringify(g && g.equip || null);
    if (!slotMemo.has(key)) {
      const w0 = shiftWindow(win, minus(equipOnly(g && g.equip).visible, beforeEquip.visible)).win;
      slotMemo.set(key, pickSlots(w0, dn, w => dps(w, job, resist, setup, before), slotStones));
    }
    return slotMemo.get(key);
  };
  /**
   * 효과 묶음 -> 바뀐 스탯창(shifted: 장비만, real: 소켓 교체까지)과 DPS 지수. exact 면 크리·극대 소켓 기준을 쓰지 않는다.
   * mode: "delta" 바뀐 크리·극대만큼만 바꿔 본다 (스탯 가치를 잴 때) | "climb" 그 뒤 한 칸씩 더 옮겨 본다 (자동 찾기) | "wide" 그 뒤 ±3칸씩 모두 따진다 (마지막 비교·화면)
   */
  const settle = (fx0, st0, g, exact, mode = "delta") => {
    const fx = plus(fx0);   // 자유 입력은 여기서 한 번만 더한다 (evaluate 가 돌려주는 fx 에는 없다)
    const st = withPartEnhance(st0, fx, before);   // 방어구 하의·신발 강화가 바뀌었으면 크리·극대 곱연산도
    const delta = minus(fx.visible, before.visible), shifted = shiftWindow(win, delta);
    const dpsOf = w => dps(w, job, resist, st, fx, fixedOf(fx));
    // 네블론 소켓: 늘어난(줄어든) 칸에 끼울(뺄) 마법석은 방어구마다 정해져 있다
    const dn = (fx.nebulon || 0) - (before.nebulon || 0), plan = dn && slotStones.length ? slotPlan(g, dn) : null, ndir = dn > 0 ? 1 : -1;
    const withSlots = w => plan ? shiftWindow(w, slotDelta(plan, ndir)).win : w;
    let real = shifted.win, swaps = [];
    // 크리·극대 소켓 교체는 네블론 칸까지 넣은 DPS로 칸 수를 고른다.
    // 마을 버프를 바꿔 크리·극대(스텟 합연산)가 달라졌으면 그만큼도 칸 수에 넣는다 (예: 온천 → 수색대원이면 크리·극대가 5%씩 빠져서 소켓으로 메워 본다)
    const townDiff = k => (st0[`town_${k}`] || 0) - (setup[`town_${k}`] || 0);
    const sockDelta = { ...delta, crit: (delta.crit || 0) + townDiff("crit"), maxi: (delta.maxi || 0) + townDiff("maxi") };
    if (sockets && !exact) {
      const val = w => dpsOf(withSlots(w));
      ({ real, swaps } = settleSockets(real, sockDelta, sockets, val));
      if (mode !== "delta") {
        const t = mode === "wide" ? gridSockets(real, sockets, val, SOCKET_WIDE) : climbSockets(real, sockets, val, SOCKET_CLIMB);
        real = t.win; swaps = netSwaps(swaps, t.n, sockets);
      }
    }
    if (plan) {
      real = withSlots(real);
      swaps = swaps.concat(plan.map(p => ({ k: "slot", dir: ndir, name: p.name })));
    }
    return { shifted, real, value: dpsOf(real), swaps, setup: st };
  };
  const valueOf = (fx, g, mode = "delta") => settle(fx, setupFor(g), g, false, mode).value / baseDps;
  const afterFor = (g, choice, exact, mode = "delta") => {
    const fx = gearEffects(g, atkType, choice, ignoreSets, battle, tier), r = settle(fx, setupFor(g), g, exact, mode);
    return { fx, shifted: r.shifted, real: r.real, swaps: r.swaps, setup: r.setup, value: r.value / baseDps };
  };
  // 바꾼 쪽은 사용자가 고르지 않았으면 가장 좋은 무악 세트 조합을 고른다 (켤 세트는 소켓 기준 없이 정확한 값으로 고른다)
  // mode: settle 과 같다. "delta"(기본, 자동 찾기의 찾기) | "climb"(자동 찾기의 다듬기) | "wide"(결과·화면)
  const evaluate = (g, mode = "delta") => afterFor(g, g.avatarSets || bestAvatarChoice(g, names => afterFor(g, names, true).value, ignoreSets), false, mode);
  /** 효과 묶음을 반영한 스탯창(소켓 교체까지)과 버프 (자동 찾기가 상한 초과를 잴 때 쓴다) */
  const windowOf = (fx, g) => { const r = settle(fx, setupFor(g), g); return { win: r.real, setup: r.setup }; };
  /** 무악 세트가 AVATAR_SET_LIMIT 개보다 많을 때 DPS가 가장 높은 조합 (아니면 null) */
  const bestSets = g => bestAvatarChoice(g, names => afterFor(g, names, true).value, ignoreSets);
  return { before, evaluate, valueOf, windowOf, plus, bestSets, fixedCounted: !!baseAtk, baseTune };
}

/**
 * 무악 세트를 AVATAR_SET_LIMIT 개보다 많이 맞췄을 때 DPS가 가장 높은 세트 조합 (아니면 null).
 * 스크린샷으로 지금 세팅을 채운 뒤, 게임에서 켜 둔 세트를 모르니 가장 좋은 조합을 켜 둔 것으로 본다.
 * 소켓 기준과 자유 입력은 빼고 장착 그대로 비교한다.
 */
export function bestAvatarSets(ctx, gear) {
  const g = Object.assign({}, gear, { avatarSets: null });
  return gearScorer(Object.assign({}, ctx, { sockets: null, extra: null }), g).bestSets(g);
}

/**
 * 지금 장착(before)과 바꾼 장착(after) 비교.
 * ctx: { win, job, resist, setup } (화면의 스탯창 값과 버프 세팅)
 * 반환: { gain, before, after, delta: 보이는 효과 변화, blank: 스탯창이 비어 반영 못 한 효과, win: 바꾼 뒤 스탯창 }
 */
export function compareGear(ctx, beforeGear, afterGear) {
  const { before, evaluate, plus, fixedCounted, baseTune } = gearScorer(ctx, beforeGear);
  const after = evaluate(afterGear, "wide"), fx = plus(after.fx);   // 보여 줄 때는 자유 입력까지 더한 것
  return {
    gain: after.value - 1,
    before, after: fx,
    delta: minus(fx.visible, before.visible),
    hidden: { cd: [before.cdMults, fx.cdMults], final: [before.finals, fx.finals] },
    ignored: minus(fx.ignored, before.ignored),
    blank: after.shifted.blank,
    win: after.shifted.win,   // 바꾼 뒤 스탯창 (장비만. 크리·극대 소켓 기준이면 swaps 의 소켓 교체는 따로)
    swaps: after.swaps,
    real: after.real,         // 소켓 교체까지 한 스탯창 (크리·극대 소켓 기준을 켰을 때)
    setup: after.setup,       // 바꾼 뒤 버프 (마을 버프를 바꿨으면 그 버프)
    fixedCounted,             // 고정 공격력을 계산에 넣었는지 (무기 공격력 칸이 있어야 넣는다)
    baseTune,                 // 지금 장비 그대로 소켓만 맞춰도 오르는 만큼 { gain, swaps } (없으면 null). gain 에는 이 몫도 들어 있다
  };
}
