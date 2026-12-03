// 악세·아바타 자동 찾기: 지금 세팅을 기준으로 DPS가 가장 높아지는 조합을 찾는다.
//
// 칸마다 고를 수 있는 것을 모두 곱하면 10^20 가지가 넘어서 전부 따져 볼 수는 없다.
// 대신 "어떤 세트를 몇 세트까지 맞출지(세트 계획)"를 기준으로 나눠서 찾는다.
//
//   1) 스탯별 가치 재기: 지금 상태에서 크리 1%, 보뎀 1% … 가 DPS를 몇 % 올리는지 잰다 (점감·상한이 반영된 값)
//   2) 세트 계획 훑기: 아바타 악세 쪽은 무악 세트 최대 3개, 일반 악세 쪽은 레이드 세트와 아트마(속성별)의
//      모든 조합을 만든다 (아바타 쪽 약 1만 7천 가지). 계획마다 세트 아이템을 어느 칸에 끼울지 정하고,
//      남은 칸은 그 칸에서 혼자 가장 좋은 아이템으로 채운다. 이 단계는 1)의 가치로 빠르게 어림한다
//   3) 어림값이 좋은 계획 몇십 개만 실제 계산기로 정확히 계산해서 가장 좋은 것을 고른다
//   4) 아바타 쪽 -> 일반 악세 쪽 -> 한 벌·5셋 순서로 되풀이한다 (한쪽이 바뀌면 스탯 가치가 바뀌므로)
//   5) 마지막으로 칸 하나 바꾸기·세트 채우기를 정확한 계산으로 더 좋아지지 않을 때까지 해 본다 (다듬기)
//   6) 정리: 바꾼 칸을 지금 것으로 되돌려도 점수가 같으면 되돌린다. 한 칸씩, 그다음 두 칸·세 칸 묶음으로
//      (예: 목걸이 양극화 2% -> 물마 2% 와 정령석 물마 2% -> 양극화 2% 를 같이 바꾸면 스탯이 같아서 굳이 바꿀 필요가 없다)
//
// 상한 초과(양극화·적응력·쿨감·실전 크리/극대 100%·점감 포화)는 DPS에 도움이 안 되므로, 넘은 1%p마다 DPS 0.01%만큼
// 손해로 쳐서(OVER_PENALTY) DPS가 거의 같으면 넘치는 것이 적은 조합을 고르게 한다. 보여 주는 DPS 변화에는 이 몫이 없다.
//
// 쿨감은 DPS에 넣지 않는다. 대신 "바꾼 뒤 초월한 스킬 재사용 시간 감소가 목표(cdrTarget) 아래로 내려가지 않게" 지킨다.
//   - 목표보다 모자라면 1%p마다 아주 큰 값을 깎아서, 목표를 먼저 지키고 그 안에서 DPS가 가장 높은 것을 고르게 한다
//     (목표를 못 맞추는 경우에는 가장 가깝게 맞춘다)
//   - 2)의 어림에서 쿨감을 무시하고 뽑은 가장 좋은 계획이 목표를 못 지키면, 쿨감 가치(λ)를 조금·많이로 바꿔 가며
//     계획을 더 뽑아서 쿨감 아이템을 쓰는 계획도 후보에 들어가게 한다
//
// 가정
//   - 고정하지 않은 칸은 게임에 있는 어떤 아이템이든 낄 수 있다고 본다
//   - 고정하지 않은 아트마 악세는 유니크로 본다 (만다라는 등급이 이름에 있어서 그중 가장 좋은 것을 고른다)
//   - 같은 반지 두 개는 끼지 않는다 (게임에서도 안 된다)
//   - 수치를 모르는 아이템과 능력치도 세트도 없는 아이템은 고르지 않는다 (고정한 칸에 있으면 그대로 둔다)
//   - 무기 종류는 바꾸지 않는다
//   - 오래된 세트(OPTIMIZE_SKIP_SETS)는 세트로 맞추려고 하지 않는다. 아이템은 낱개로 고를 수 있고, 우연히 같은 세트가 모이면 그 효과는 계산에 들어간다

import { ACCESSORIES, ACC_SLOTS, WEAPON_AVATARS, OUTFITS, ARMOR_AVATARS, SETS, ATMA, AVATAR_SET_LIMIT, OPTIMIZE_SKIP_SETS, OPTIMIZE_SKIP_ITEMS, anyWeaponAvatar } from "../data/accessories.js";
import { gearScorer, gearEffects, countSets, IGNORED, itemStats, hasAtmaLines } from "./gear.js";
import { lineStats } from "../data/atma-lines.js";
import { TOWN_BUFFS } from "../data/buffs.js";
import { capOver } from "./caps.js";

const ARMOR_PIECES = ["hair", "top", "bottom", "gloves", "shoes"];
const ATMA_GRADED = ATMA.pieces.filter(s => s !== "top");
const BEST_ATMA_GRADE = ATMA.maxGrade;
const ATMA_ELEMENTS = Object.keys(ATMA.sets).map(n => n.replace(/의 아트마$/, ""));
const ATMA_NAMES = new Set(ACCESSORIES.filter(a => a.atma).map(a => a.name));
/** 목표 쿨감에서 1(=100%p) 모자랄 때 깎는 값. 1%p만 모자라도 DPS 1000%를 잃는 셈이라 목표가 언제나 먼저다 */
const CDR_PENALTY = 1000;
/** 다듬기에서 소켓을 더 맞춘 점수로 다시 따져 볼 후보 수 (찾는 동안 점수가 높았던 것부터) */
const RERANK = 30;
/** 어림할 때 쿨감 1(=100%p)의 가치. 0 = 쿨감 무시, 클수록 쿨감 아이템을 먼저 고른다 */
const CDR_LAMBDAS = [0, 0.3, 1, 5];
/** 상한 초과 1(=100%p)마다 깎는 값. 1%p 넘치면 DPS 0.01%를 잃는 것으로 본다 (DPS를 조금 손해 봐도 초과를 줄인다) */
export const OVER_PENALTY = 0.01;
/** 상한을 넘은 양의 합 (capOver 의 모든 항목: 적응력, 강렬·초월 쿨감, 양극화, 실전 크리·극대, 크리·극대 점감 포화) */
export const overTotal = (win, setup, job, resist) => Object.values(capOver(win, setup, job, resist)).reduce((a, x) => a + x, 0);

/** 고정할 수 있는 칸의 이름: "avatar.weapon", "normal.ring2", "outfit", "wavatar", "armor"(5셋), "element"(아트마 속성) */
export const LOCKABLE = [
  ...["avatar", "normal"].flatMap(layer => ACC_SLOTS.map(s => `${layer}.${s.key}`).concat(layer === "normal" ? ["normal.ring2"] : [])),
  "outfit", "wavatar", "armor", "element", "town", "spirit",
];

// ----- 후보 줄이기: 다른 후보보다 모든 면에서 나을 게 없는 아이템은 뺀다 -----

/** 계산에 쓰는 효과만, 물리/마법 공격력 %는 직업에 맞는 쪽만 남긴 능력치 */
function counted(stats, atkType) {
  const out = {};
  for (const [k, v] of Object.entries(stats || {})) {
    if (k === "patk" || k === "matk") { if ((k === "patk") === (atkType !== "마법")) out.fixed_atk = (out.fixed_atk || 0) + v; continue; }   // 고정 공격력
    if (IGNORED[k]) continue;
    if (k === "patk_pct" || k === "matk_pct") { if ((k === "patk_pct") === (atkType !== "마법")) out.atk_pct = (out.atk_pct || 0) + v; continue; }
    out[k] = (out[k] || 0) + v;
  }
  return out;
}

const gradeRank = name => { const m = name.match(/\((레전드리|유니크|엘리트|레어|일반),/); return m ? ATMA.grades.indexOf(m[1]) : ATMA.grades.indexOf(BEST_ATMA_GRADE); };

/** a 가 b 보다 모든 면에서 같거나 나은지. 세트·아트마 여부가 다르면 비교하지 않는다 (세트 효과는 따로 따져야 해서) */
function dominates(a, b) {
  if (a.set !== b.set || a.atma !== b.atma) return false;
  if (a.atma && gradeRank(a.name) > gradeRank(b.name)) return false;
  for (const k of new Set([...Object.keys(a.c), ...Object.keys(b.c)])) if ((a.c[k] || 0) < (b.c[k] || 0) - 1e-12) return false;
  return true;
}

/** 직업에 맞는 이름(물공·마공, 물반·마반)을 앞에 둬서, 효과가 같으면 그쪽이 남게 한다 */
const typeFirst = (atkType, list) => {
  const mine = atkType === "마법" ? /\(마/ : /\(물/, other = atkType === "마법" ? /\(물/ : /\(마/;
  return list.filter(x => mine.test(x.name)).concat(list.filter(x => !mine.test(x.name) && !other.test(x.name)), list.filter(x => other.test(x.name)));
};

const prune = list => list.filter((b, i) => !list.some((a, j) => j !== i && dominates(a, b) && (!dominates(b, a) || j < i)));

// ----- 칸 (변수) -----
// group: "avatar" (아바타 악세 + 무기 아바타) | "normal" (일반 악세) | "wear" (한 벌, 5셋) | "element" (아트마 속성)

/**
 * owned: 지금 끼고 있는 아이템 이름. 추천하지 않는 아이템(OPTIMIZE_SKIP_ITEMS)도 지금 낀 것이면 후보에 남긴다
 * skip : 이번 찾기에서 뺄 아이템 이름 (화면에서 고른 것. 지금 낀 것이면 남긴다)
 */
function variables(atkType, battle, owned = new Set(), skip = new Set()) {
  const vars = [], allowed = name => !(OPTIMIZE_SKIP_ITEMS.has(name) || skip.has(name)) || owned.has(name);
  for (const layer of ["avatar", "normal"]) {
    for (const key of ACC_SLOTS.map(s => s.key).concat(layer === "normal" ? ["ring2"] : [])) {
      const slot = key === "ring2" ? "ring" : key;
      const items = ACCESSORIES.filter(a => a.layer === layer && a.slot === slot && !a.unknown && (Object.keys(a.stats).length || a.atma || a.set !== "없음") && allowed(a.name))
        .map(a => ({ name: a.name, set: a.set, atma: !!a.atma, c: counted(itemStats(a, battle), atkType) }));   // 글리터의 훈장 곱연 크뎀은 카트리지 개수대로
      const cands = prune(typeFirst(atkType, items));
      vars.push({ key: `${layer}.${key}`, group: layer, layer, slot: key, cands, values: cands.map(x => x.name), get: g => g[layer][key] || null, set: (g, v) => { g[layer][key] = v; } });
    }
  }
  const wav = WEAPON_AVATARS.filter(w => allowed(w.name)).map(w => ({ name: w.name, set: w.set, atma: false, c: counted(w.stats, atkType) }));
  vars.push({ key: "wavatar", group: "avatar", cands: wav, values: wav.map(w => w.name), get: g => g.wavatar || null, set: (g, v) => { g.wavatar = v; } });
  const outfits = prune(OUTFITS.filter(o => allowed(o.name)).map(o => ({ name: o.name, set: "없음", atma: false, c: counted(o.stats, atkType) })));
  vars.push({ key: "outfit", group: "wear", cands: outfits, values: outfits.map(o => o.name), get: g => g.outfit || null, set: (g, v) => { g.outfit = v; } });
  vars.push({ key: "armor", group: "wear", values: Object.keys(ARMOR_AVATARS).filter(n => !OPTIMIZE_SKIP_SETS.has(n)), get: g => g.armor.hair || null, set: (g, v) => { for (const p of ARMOR_PIECES) g.armor[p] = v; } });
  vars.push({ key: "element", group: "element", values: ATMA_ELEMENTS, get: g => g.atma.element, set: (g, v) => { g.atma.element = v; } });
  // 아티팩트 정령석: 양극화로 고를 개수 0~2 (나머지는 물마)
  vars.push({ key: "spirit", group: "wear", values: [0, 1, 2], get: g => (g.spirit == null ? null : g.spirit), set: (g, v) => { g.spirit = v; } });
  return vars;
}

// ----- 장착 상태 다루기 -----

const clone = g => ({
  avatar: { ...g.avatar }, normal: { ...g.normal }, outfit: g.outfit || null, wavatar: g.wavatar || null, weapon: g.weapon || null,
  armor: { ...g.armor }, atma: { element: g.atma.element, grades: { ...g.atma.grades }, lines: g.atma.lines || {} }, avatarSets: null, town: g.town || null,   // 추가효과 줄은 바꾸지 않는다 (같은 객체를 같이 쓴다)
  spirit: g.spirit == null ? null : g.spirit, equip: g.equip || null,   // 방어구는 자동 찾기가 바꾸지 않는다 (같은 객체를 같이 쓴다)
});
const validRings = g => !g.normal.ring || g.normal.ring !== g.normal.ring2;

/**
 * 고정한 칸만 src 의 것으로 바꾼 base 의 사본. 자동 찾기를 시작할 장착 상태를 만들 때 쓴다
 * (화면에서 "고정" 칸은 "바꿔 보기"에 고른 것을 그대로 두고 찾는다: base = 지금, src = 바꿔 보기)
 */
export function lockFrom(base, src, locked = []) {
  const n = clone(base);
  for (const key of locked) {
    const [layer, slot] = key.split(".");
    if (slot && (layer === "avatar" || layer === "normal")) {
      n[layer][slot] = src[layer][slot] || null;
      if (layer === "normal" && ATMA_GRADED.includes(slot) && src.atma.grades[slot]) n.atma.grades[slot] = src.atma.grades[slot];
      if (layer === "normal") {   // 추가효과 줄도 그 칸의 아트마 악세를 따라간다
        const lines = { ...n.atma.lines }, from = src.atma.lines || {};
        if (from[slot]) lines[slot] = from[slot]; else delete lines[slot];
        n.atma.lines = lines;
      }
    }
    else if (key === "armor") n.armor = { ...src.armor };
    else if (key === "element") n.atma.element = src.atma.element;
    else if (key === "outfit" || key === "wavatar" || key === "town" || key === "spirit") n[key] = src[key] == null ? null : src[key];
  }
  return n;
}
const setOf = name => { const a = ACCESSORIES.find(x => x.name === name) || WEAPON_AVATARS.find(x => x.name === name); return a && !a.atma && a.set !== "없음" ? a.set : null; };
const SET_OF = new Map([...ACCESSORIES, ...WEAPON_AVATARS].map(a => [a.name, setOf(a.name)]).filter(x => x[1]));

/** 따져 볼 마을 버프: 다른 버프보다 모든 수치가 같거나 낮은 버프는 뺀다 */
const TOWN_KEYS = ["crit", "maxi", "adapt", "boss", "final"];
const townBeats = (a, b) => TOWN_KEYS.every(k => (a[k] || 0) >= (b[k] || 0)) && TOWN_KEYS.some(k => (a[k] || 0) > (b[k] || 0));
export const TOWN_CHOICES = Object.keys(TOWN_BUFFS).filter(n => !Object.keys(TOWN_BUFFS).some(m => townBeats(TOWN_BUFFS[m], TOWN_BUFFS[n])));

/** 같은 시드면 같은 수열 (mulberry32) */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ----- 세트 계획 훑기 -----

/** 배열에서 n개를 고르는 모든 경우 */
function combos(arr, n) {
  const out = [];
  const go = (start, picked) => {
    if (picked.length === n) { out.push(picked.slice()); return; }
    for (let i = start; i <= arr.length - (n - picked.length); i++) { picked.push(arr[i]); go(i + 1, picked); picked.pop(); }
  };
  go(0, []);
  return out;
}

/**
 * 칸 묶음 안에서 가장 좋은 세트 계획들을 어림값 순으로 돌려준다.
 * slots : [{ free: 혼자 가장 좋은 아이템의 어림값 }]
 * groups: [{ id, pieces: [[칸 번호, 아이템 이름, 어림값]...], options: [{ need: 끼워야 할 개수, bonus: 세트 효과 어림값, tag }] }]
 * limit : 동시에 고를 수 있는 세트 수,  keep: 돌려줄 계획 수
 * 반환  : { list: [{ value, picks: [[칸 번호, 아이템 이름]...], tags: [...] }], total: 어림해 본 계획 수 }
 */
function bestPlans(slots, groups, limit, keep) {
  const freeSum = slots.reduce((a, s) => a + s.free, 0);
  // 세트·끼울 개수별로, 칸 고르기를 이득 순으로 정리해 둔다 (이득 = 세트 아이템 값 - 그 칸의 혼자 가장 좋은 값)
  const subsetCache = new Map();
  const subsets = (gi, need) => {
    const key = gi + ":" + need;
    if (!subsetCache.has(key)) {
      const g = groups[gi];
      const list = combos(g.pieces, need).map(ps => {
        let mask = 0, gain = 0;
        for (const [i, , v] of ps) { if (mask & (1 << i)) return null; mask |= 1 << i; gain += v - slots[i].free; }
        return { mask, gain, picks: ps.map(([i, name]) => [i, name]) };
      }).filter(Boolean).sort((a, b) => b.gain - a.gain);
      subsetCache.set(key, list);
    }
    return subsetCache.get(key);
  };

  /**
   * 고른 세트들(+끼울 개수)에 대해 칸이 겹치지 않게 이득이 가장 큰 배치. 반환: { gain, sel: 세트마다 고른 칸 묶음 } 또는 null
   * 수만 번 부르므로 배열을 새로 만들지 않게 짰다.
   */
  const cur = [];
  function assign(chosen) {
    const n = chosen.length, lists = new Array(n);
    for (let i = 0; i < n; i++) { lists[i] = subsets(chosen[i][0], chosen[i][1].need); if (!lists[i].length) return null; }
    // 대부분은 세트마다 가장 좋은 칸 고르기가 서로 안 겹친다. 그러면 그게 답이다
    let used = 0, sum = 0, clash = false;
    for (let i = 0; i < n; i++) { if (used & lists[i][0].mask) { clash = true; break; } used |= lists[i][0].mask; sum += lists[i][0].gain; }
    if (!clash) return { gain: sum, sel: lists.map(l => l[0]) };
    // 겹치면 가지치기 탐색: 이득 순으로 보다가, 남은 세트가 모두 최고로 나와도 지금 최고를 못 넘으면 멈춘다
    const rest = new Array(n).fill(0);
    for (let i = n - 2; i >= 0; i--) rest[i] = rest[i + 1] + lists[i + 1][0].gain;
    let bestGain = -Infinity, bestSel = null;
    const go = (i, used, gain) => {
      if (i === n) { if (gain > bestGain) { bestGain = gain; bestSel = cur.slice(0, n); } return; }
      for (const s of lists[i]) {
        if (gain + s.gain + rest[i] <= bestGain) break;
        if (used & s.mask) continue;
        cur[i] = s; go(i + 1, used | s.mask, gain + s.gain);
      }
    };
    go(0, 0, 0);
    return bestSel && { gain: bestGain, sel: bestSel };
  }

  // 좋은 계획 keep 개만 값 순으로 들고 다닌다 (모두 모아 정렬하지 않는다)
  const top = [{ value: freeSum, sel: [], tags: [] }];
  let total = 1;
  const offer = (value, chosen, sel) => {
    if (top.length >= keep && value <= top[top.length - 1].value) return;
    let i = top.length;
    while (i > 0 && top[i - 1].value < value) i--;
    top.splice(i, 0, { value, sel, tags: chosen.map(([, o]) => o.tag) });
    if (top.length > keep) top.pop();
  };
  const walk = (start, chosen, bonus) => {
    if (chosen.length) {
      total++;
      const a = assign(chosen);
      if (a) offer(freeSum + a.gain + bonus, chosen, a.sel);
    }
    if (chosen.length === limit) return;
    for (let gi = start; gi < groups.length; gi++) {
      for (const opt of groups[gi].options) { chosen.push([gi, opt]); walk(gi + 1, chosen, bonus + opt.bonus); chosen.pop(); }
    }
  };
  walk(0, [], 0);
  return { list: top.map(p => ({ value: p.value, tags: p.tags, picks: p.sel.flatMap(x => x.picks) })), total };
}

/**
 * 자동 찾기.
 * ctx    : { win, job, resist, setup, town } (compareGear 와 같다. town 은 스펙 계산에서 고른 마을 버프 이름)
 * now    : 지금 장착 상태 (gear.js 의 모양)
 * opts   : { locked: 고정할 칸 이름 목록 (LOCKABLE 참고. "town" 이면 마을 버프도 그대로), towns: 따져 볼 마을 버프 (기본 townsToTry),
 *            start: 찾기 시작할 장착 상태 (없으면 now). 고정한 칸은 이 상태의 것을 그대로 둔다 (lockFrom 으로 만든다),
 *            cdrTarget: 지킬 초월 쿨감 (0.32 = 32%, 없으면 null),
 *            skip: 후보에서 뺄 아이템 이름 목록 (화면의 "자동 찾기에 넣기"를 끈 OPTIONAL_ITEMS. 지금 낀 것이면 남긴다),
 *            plans: 정확히 계산해 볼 계획 수, rounds: 마지막에 무작위로 흔들어 볼 횟수, kicks: 한 번에 흔드는 최대 개수, seed }
 * 반환   : { gear, gain, score, over, overNow, cdr, cdrMet, evals, plans, kept, byTown }
 *            gear: 찾은 장착 상태 (gear.town = 바꿀 마을 버프, 지금 그대로면 null), gain: 지금 대비 DPS 변화,
 *            score: gain - 상한 초과 몫 (찾을 때 쓴 점수), over / overNow: 바꾼 뒤 / 지금 상한 초과 합,
 *            cdr: 바꾼 뒤 초월 쿨감, cdrMet: 목표를 지켰는지, evals: 정확히 계산한 조합 수, plans: 어림해 본 세트 계획 수,
 *            kept: 바꿔도 점수가 같아서 지금 것으로 되돌린 칸 수,
 *            byTown: 마을 버프마다 찾은 결과 [{ town: 버프 이름, gear, gain, cdr, cdrMet }] (좋은 순)
 *
 * 마을 버프는 적응력 상한과 얽혀 있어서(예: 수색대원의 결의로 적응력을 채우면 악세 칸을 딜 옵션에 쓸 수 있다) 따로 정하면 좋은 조합을 놓친다.
 * 그래서 버프마다 따로 끝까지 찾아서 비교한다. 다른 버프보다 모든 수치가 같거나 낮은 버프(미사용, 엘 하우스보다 보뎀만 없는 온천)는
 * 나을 수가 없어서 따지지 않는다 (지금 쓰는 버프면 "지금 그대로"로 들어간다).
 */
export function optimizeGear(ctx, now, opts = {}) {
  const current = ctx.town && TOWN_BUFFS[ctx.town] ? ctx.town : null;
  const base = opts.start || now;
  const towns = opts.towns || townsToTry(ctx, opts.locked, base);
  let evals = 0, plans = 0;
  const byTown = sortByTown(towns.map(town => {
    const r = searchOne(ctx, now, Object.assign(clone(base), { town }, opts.equip !== undefined ? { equip: opts.equip } : {}), opts);   // opts.equip: 바꿔 볼 방어구로 찾기
    evals += r.evals; plans += r.plans;
    return Object.assign(r, { town: town || current });
  }));
  const best = byTown[0];
  return { gear: best.gear, gain: best.gain, score: best.score, over: best.over, overNow: best.overNow, cdr: best.cdr, cdrMet: best.cdrMet, kept: best.kept, evals, plans, byTown };
}

/**
 * 따져 볼 마을 버프 목록 (null = 스펙 계산에서 고른 버프 그대로). 화면에서 버프 하나씩 나눠 돌릴 때 쓴다.
 * 마을 버프를 고정했으면 start 의 버프 하나만 (start.town 이 없으면 지금 버프)
 */
export function townsToTry(ctx, locked = [], start = null) {
  const current = ctx.town && TOWN_BUFFS[ctx.town] ? ctx.town : null;
  if (locked.includes("town")) return [start && start.town && start.town !== current ? start.town : null];
  return !current ? [null] : [null].concat(TOWN_CHOICES.filter(n => n !== current));
}

/** 마을 버프별 결과 정렬: 쿨감 목표를 지킨 것 먼저, 그다음 점수(DPS - 상한 초과 몫) 순 (같으면 앞에 있던 것 = 지금 버프가 앞) */
export function sortByTown(list) {
  const sc = x => (x.score == null ? x.gain : x.score);
  return list.slice().sort((a, b) => (b.cdrMet - a.cdrMet) || (sc(b) - sc(a) > 1e-12 ? 1 : sc(a) - sc(b) > 1e-12 ? -1 : 0));
}

/** 마을 버프 하나(start.town)로 찾는다. 기준(지금 대비)은 언제나 now 와 스펙 계산의 마을 버프다 */
function searchOne(ctx, now, start, { locked = [], cdrTarget = null, plans: keep = 30, rounds = 4, kicks = 1, seed = 1, polish = true, skip = [] } = {}) {
  const atkType = ctx.job ? ctx.job.type : "물리";
  // 오래된 세트는 세트 효과를 세지 않고 찾는다 (새로 맞추지 않게). 지금 이미 켜져 있는 세트는 실제로 쓰는 것이라 센다
  const nowSets = new Set(gearEffects(now, atkType, now.avatarSets).sets.map(x => x.name));
  const ignoreSets = new Set([...OPTIMIZE_SKIP_SETS].filter(n => !nowSets.has(n)));
  const scorer = gearScorer(ctx, now, { ignoreSets });
  const realScorer = gearScorer(ctx, now);   // 결과로 보여 줄 실제 DPS 변화 (낱개로 고른 아이템이 우연히 세트가 되면 그 효과도 들어간다)
  let evals = 0, planCount = 0;
  // 쿨감 목표: 스탯창에 초월 쿨감 값이 있어야 바꾼 뒤 값을 알 수 있다
  const useCdr = cdrTarget != null && isFinite(cdrTarget) && typeof ctx.win.cdr_cho === "number";
  // 같은 장착 상태를 여러 번 계산하지 않게 결과를 기억해 둔다
  // 점수 방식 (gear.js 의 evaluate mode). 찾기는 "delta"(바뀐 크리·극대만큼만 소켓 교체)로 해서 예전(1.3.7)과 같은 길로 찾고,
  // 다듬기는 "climb"(그 뒤 크리·극대 소켓을 한 칸씩 더 옮겨 본 점수)로 한다. 결과로 보여 주는 값은 "wide"(±3칸 모두 따지기)
  let phase = "delta";
  const memos = { delta: new Map(), climb: new Map(), wide: new Map() };
  const judgeAt = (g, mode) => {
    const key = JSON.stringify(g), memo = memos[mode];
    let j = memo.get(key);
    if (!j) {
      if (mode === "delta") evals++;
      const r = scorer.evaluate(g, mode), cdr = r.shifted.win.cdr_cho;
      const short = useCdr ? Math.max(0, cdrTarget - cdr) : 0;
      j = { dps: r.value, cdr, short: short > 1e-9 ? short : 0, over: overTotal(r.real, r.setup, ctx.job, ctx.resist) };
      memo.set(key, j);
    }
    return j;
  };
  const judge = g => judgeAt(g, phase);
  const scoreOf = j => j.dps - CDR_PENALTY * j.short - OVER_PENALTY * j.over;
  const value = g => scoreOf(judge(g));
  const lock = new Set(locked);
  // 정령석은 지금 낀 것을 입력했을 때만 바꿔 본다 (모르면 스탯창에서 빼 줄 수가 없다)
  const owned = new Set([...Object.values(now.avatar), ...Object.values(now.normal), now.wavatar, now.outfit].filter(Boolean));
  const all = variables(atkType, ctx.setup.glitter_battle, owned, new Set(skip)), vars = all.filter(v => !lock.has(v.key) && !(v.key === "spirit" && now.spirit == null));
  const byKey = new Map(all.map(v => [v.key, v]));
  const elementVar = vars.find(v => v.key === "element");
  /** 속성 후보. 지금 속성을 맨 앞에 둬서, 효과가 같은 속성(유수·화염)끼리는 괜히 바꾸라고 하지 않게 한다 */
  const elementsFrom = g => [g.atma.element].filter(e => ATMA_ELEMENTS.includes(e)).concat(ATMA_ELEMENTS.filter(e => e !== g.atma.element));

  /** 바꾸기 하나: [[칸, 값], ...]. 고정하지 않은 아트마 칸에 아트마 악세를 넣으면 등급을 유니크로 본다 */
  const apply = (g, changes) => {
    const n = clone(g);
    for (const [v, x] of changes) {
      v.set(n, x);
      if (v.layer === "normal" && ATMA_GRADED.includes(v.slot)) n.atma.grades[v.slot] = BEST_ATMA_GRADE;
    }
    return n;
  };

  // ----- 1) 스탯별 가치: 지금 상태에서 그 스탯이 1%p 늘면 DPS가 몇 % 느는지 (점감·상한 반영) -----
  const KEYS = ["crit", "maxi", "crit_dmg", "atk_pct", "boss", "polar", "all_skill", "cho", "gang", "hp_over", "hp_under", "hp100", "add", "adapt", "cd_mult", "final", "fixed_atk"];
  const keepEach = Math.ceil(keep / CDR_LAMBDAS.length) + 5;   // 쿨감 가치를 바꿔 가며 뽑을 때 하나당 계획 수

  /**
   * 계획 후보 모으기. 먼저 쿨감을 무시하고(λ = 0) 뽑아 보고, 그중 DPS가 가장 높은 것이 쿨감 목표를 지키면
   * 쿨감 조건이 걸리지 않는 경우라 그대로 쓴다. 목표를 못 지키면 쿨감 가치를 높여 가며 계획을 더 뽑는다.
   */
  function gatherPlans(makePlans, first = keep) {
    let cands = makePlans(0, first).filter(validRings);
    if (useCdr && cands.length) {
      const top = cands.map(judge).reduce((a, j) => j.dps > a.dps ? j : a);
      if (top.short > 0) for (const lam of CDR_LAMBDAS.slice(1)) cands = cands.concat(makePlans(lam, keepEach));
    }
    return cands;
  }
  function weights(g) {
    const fx = scorer.evaluate(g).fx, v0 = scorer.valueOf(fx, g), d = 0.01, w = {};
    const overOf = f => { const x = scorer.windowOf(f, g); return overTotal(x.win, x.setup, ctx.job, ctx.resist); }, o0 = overOf(fx);
    for (const k of KEYS) {
      const step = k === "fixed_atk" ? 100 : d;   // 고정 공격력은 1당 가치 (100 올려서 잰다)
      const fx1 = k === "cd_mult" ? { ...fx, cdMults: fx.cdMults.concat([d]) }
        : k === "final" ? { ...fx, finals: fx.finals.concat([d]) }
        : k === "fixed_atk" ? { ...fx, fixedAtk: (fx.fixedAtk || 0) + step }
        : { ...fx, visible: { ...fx.visible, [k]: (fx.visible[k] || 0) + d } };
      // 상한을 넘기는 스탯은 넘치는 만큼 깎는다 (정확한 계산의 value 와 같은 기준)
      w[k] = (scorer.valueOf(fx1, g) / v0 - 1) / step - OVER_PENALTY * (overOf(fx1) - o0) / step;
    }
    return w;
  }
  const lin = (c, w) => { let s = 0; for (const k in c) s += c[k] * (w[k] || 0); return s; };
  const stageValue = (name, k, w) => Object.entries(SETS[name].stages).filter(([n]) => +n <= k).reduce((a, [, st]) => a + lin(counted(st, atkType), w), 0);

  /** 칸 묶음의 "혼자 가장 좋은 아이템" (반지 두 칸은 서로 다른 것) */
  function freeBest(slotVars, w, g) {
    const out = slotVars.map(v => {
      const list = v.cands.filter(c => !c.atma).map(c => [c.name, lin(c.c, w)]).sort((a, b) => b[1] - a[1]);
      return { v, list, free: list.length ? Math.max(0, list[0][1]) : 0, name: list.length && list[0][1] > 0 ? list[0][0] : null };
    });
    const r1 = out.find(s => s.v.key === "normal.ring"), r2 = out.find(s => s.v.key === "normal.ring2");
    const other = r1 ? null : g.normal.ring;   // 반지 1이 고정이면 그 반지와 다른 것
    if (r2) {
      const taken = r1 ? r1.name : other;
      const alt = r2.list.find(([n, val]) => n !== taken && val > 0);
      r2.name = alt ? alt[0] : null; r2.free = alt ? alt[1] : 0;
    }
    return out;
  }

  /** 계획을 실제 장착 상태로 만든다 */
  function realize(g, slotInfo, plan, extra) {
    const n = clone(g), placed = new Map(plan.picks.map(([i, name]) => [i, name]));
    slotInfo.forEach((s, i) => s.v.set(n, placed.has(i) ? placed.get(i) : s.name));
    for (const s of slotInfo) if (s.v.layer === "normal" && ATMA_GRADED.includes(s.v.slot)) n.atma.grades[s.v.slot] = BEST_ATMA_GRADE;
    if (extra) extra(n, plan);
    // 반지 두 칸이 같아지면 반지 2를 다음으로 좋은 것으로
    if (!validRings(n)) { const r2 = slotInfo.find(s => s.v.key === "normal.ring2"); if (r2) r2.v.set(n, (r2.list.find(([x]) => x !== n.normal.ring) || [null])[0]); }
    return n;
  }

  /** 이 묶음에서 고정한 칸(과 무기 종류)이 세트 개수에 더해 주는 몫 */
  function lockedCount(g, layerVars, name) {
    const fixed = clone(g);
    for (const v of layerVars) v.set(fixed, null);
    return countSets(fixed).get(name) || 0;
  }

  // ----- 2)·3) 아바타 쪽: 무악 세트 최대 3개 -----
  function avatarStep(g, cur) {
    const layerVars = vars.filter(v => v.group === "avatar");
    if (!layerVars.length) return { g, v: cur };
    // 5셋(레어 아바타)은 크리·극대 균형으로 무악 계획과 맞물려 있어서, 5셋마다 따로 계획을 뽑는다 (5셋을 고정했으면 지금 것만)
    const armorVar = vars.find(v => v.key === "armor");
    const armors = armorVar ? [armorVar.get(g)].concat(armorVar.values.filter(a => a !== armorVar.get(g))) : [null];
    const per = keep;
    const cands = [];
    for (const a of armors) {
      const ga = armorVar && a !== armorVar.get(g) ? apply(g, [[armorVar, a]]) : g, base = weights(ga);
      cands.push(...gatherPlans((lam, n) => avatarPlans(ga, { ...base, cdr_all: lam }, layerVars, n), per));
    }
    // 다듬을 때 한 벌·5셋도 같이 다시 고른다
    return bestRealized(g, cur, cands, layerVars.concat(vars.filter(v => v.group === "wear")));
  }
  function avatarPlans(g, w, layerVars, n) {
    const slots = freeBest(layerVars, w, g);
    const groups = [];
    for (const [name, s] of Object.entries(SETS)) {
      if (s.kind !== "avatar" || OPTIMIZE_SKIP_SETS.has(name)) continue;
      const pieces = [];
      slots.forEach((sl, i) => {
        const best = sl.v.cands.filter(c => c.set === name).map(c => [c.name, lin(c.c, w)]).sort((a, b) => b[1] - a[1])[0];
        if (best) pieces.push([i, best[0], best[1]]);
      });
      const have = lockedCount(g, layerVars, name);
      const options = Object.keys(s.stages).map(Number).map(k => ({ need: k - have, bonus: stageValue(name, k, w), tag: name }))
        .filter(o => o.need >= 1 && o.need <= pieces.length);
      if (options.length) groups.push({ id: name, pieces, options });
    }
    const { list, total } = bestPlans(slots, groups, AVATAR_SET_LIMIT, n);
    planCount += total;
    return list.map(p => realize(g, slots, p));
  }

  // ----- 2)·3) 일반 악세 쪽: 레이드 세트 + 아트마(속성별) -----
  function normalStep(g, cur) {
    const layerVars = vars.filter(v => v.group === "normal");
    if (!layerVars.length) return { g, v: cur };
    const base = weights(g);
    const cands = gatherPlans((lam, n) => normalPlans(g, { ...base, cdr_all: lam }, layerVars, n));
    return bestRealized(g, cur, cands, layerVars);
  }
  function normalPlans(g, w, layerVars, n) {
    const slots = freeBest(layerVars, w, g);
    const groups = [];
    for (const [name, s] of Object.entries(SETS)) {
      if (s.kind !== "other") continue;
      const pieces = [];
      slots.forEach((sl, i) => {
        const best = sl.v.cands.filter(c => c.set === name).map(c => [c.name, lin(c.c, w)]).sort((a, b) => b[1] - a[1])[0];
        if (best) pieces.push([i, best[0], best[1]]);
      });
      const have = lockedCount(g, layerVars, name);
      const options = Object.keys(s.stages).map(Number).map(k => ({ need: k - have, bonus: stageValue(name, k, w), tag: name }))
        .filter(o => o.need >= 1 && o.need <= pieces.length);
      if (options.length) groups.push({ id: name, pieces, options });
    }
    // 아트마: 4개부터 켜진다. 속성마다 효과가 달라서 속성별로 따로 둔다
    const atmaPieces = [];
    const lines = g.atma.lines || {};
    const lineValue = (slot, name) => lines[slot] && hasAtmaLines(name) ? lin(counted(lineStats(slot, lines[slot]), atkType), w) : 0;   // 그 칸의 추가효과 줄
    slots.forEach((sl, i) => {
      const best = sl.v.cands.filter(c => c.atma).map(c => [c.name, lin(c.c, w) + lineValue(sl.v.slot, c.name)]).sort((a, b) => b[1] - a[1])[0];
      if (best) atmaPieces.push([i, best[0], best[1]]);
    });
    const fixedAtma = ATMA.pieces.filter(s => !slots.some(sl => sl.v.slot === s) && ATMA_NAMES.has(g.normal[s])).length;
    const elements = elementVar ? elementsFrom(g) : [g.atma.element];
    const atmaOptions = [];
    for (const el of elements) {
      const eff = ATMA.sets[`${el}의 아트마`];
      if (!eff) continue;
      const bonus = lin({ final: eff.final ? eff.final[BEST_ATMA_GRADE] : 0, cd_mult: eff.cd_mult ? eff.cd_mult[BEST_ATMA_GRADE] : 0 }, w) + lin(counted(eff.fixed, atkType), w);
      for (const k of [ATMA.need, ATMA.pieces.length]) {
        const need = k - fixedAtma;
        if (need >= 1 && need <= atmaPieces.length) atmaOptions.push({ need, bonus, tag: "atma:" + el });
      }
    }
    if (atmaOptions.length) groups.push({ id: "atma", pieces: atmaPieces, options: atmaOptions });
    const { list, total } = bestPlans(slots, groups, groups.length, n);
    planCount += total;
    const setElement = (n, plan) => { const t = plan.tags.find(x => x.startsWith("atma:")); if (t && elementVar) n.atma.element = t.slice(5); };
    return list.map(p => realize(g, slots, p, setElement));
  }

  // ----- 한 벌·5셋: 하나씩 모두 계산해 본다 -----
  function wearStep(g, cur) {
    for (const v of vars.filter(x => x.group === "wear")) {
      const r = pickBest(g, cur, v.values.filter(x => x !== v.get(g)).map(x => apply(g, [[v, x]])));
      g = r.g; cur = r.v;
    }
    return { g, v: cur };
  }

  /**
   * 계획으로 만든 장착 상태들을 정확히 계산하고, 위쪽 몇 개는 칸을 하나씩 다시 골라(좋아질 때만 바꾼다) 다듬은 뒤 가장 좋은 것.
   * (남은 칸은 어림값으로 채웠기 때문에, 정확히 계산하면 다른 아이템이 더 나을 수 있다)
   */
  function bestRealized(g, cur, candidates, layerVars, top = 5) {
    const seen = new Set();
    const unique = candidates.filter(n => { const k = JSON.stringify(n); if (seen.has(k)) return false; seen.add(k); return validRings(n); });
    const scored = unique.map(n => ({ g: n, v: value(n) })).sort((a, b) => b.v - a.v).slice(0, top);
    let best = { g, v: cur };
    for (let { g: n, v } of scored) {
      for (let pass = 0; pass < 2; pass++) {
        const start = v;
        for (const x of layerVars) {
          const was = x.get(n);
          for (const y of x.values) {
            if (y === was) continue;
            const m = apply(n, [[x, y]]);
            if (!validRings(m)) continue;
            const mv = value(m);
            if (mv > v + 1e-12) { n = m; v = mv; }
          }
        }
        if (v <= start + 1e-12) break;
      }
      if (v > best.v + 1e-12) best = { g: n, v };
    }
    return best;
  }

  function pickBest(g, cur, candidates) {
    let best = { g, v: cur };
    for (const n of candidates) {
      if (!validRings(n)) continue;
      const v = value(n);
      if (v > best.v + 1e-12) best = { g: n, v };
    }
    return best;
  }

  // ----- 5) 다듬기: 정확한 계산으로 언덕 오르기 -----
  const setSlots = new Map();   // 세트 -> [[칸, [아이템...]]]
  for (const v of vars) {
    const bySet = new Map();
    for (const c of v.cands || []) if (SET_OF.has(c.name)) bySet.set(SET_OF.get(c.name), (bySet.get(SET_OF.get(c.name)) || []).concat([c.name]));
    for (const [set, names] of bySet) setSlots.set(set, (setSlots.get(set) || []).concat([[v, names]]));
  }
  const setNames = [...setSlots.keys()].filter(n => SETS[n] && SETS[n].kind !== "armor" && !OPTIMIZE_SKIP_SETS.has(n));
  const atmaVars = vars.filter(v => v.layer === "normal" && ATMA.pieces.includes(v.slot) && v.cands.some(c => c.atma));

  /**
   * 한 바퀴마다 칸 하나 바꾸기를 모두 따져 보고, 세트마다 다음 단계까지 모자란 개수만큼
   * (혼자 바꿨을 때 손해가 가장 적은 칸에) 그 세트를 끼워 보고, 아트마도 같은 방법으로 (속성마다) 끼워 본 뒤
   * 가장 좋아지는 것으로 바꾼다. 더 좋아지는 게 없으면 멈춘다.
   */
  function climb(g, cur) {
    for (;;) {
      let best = null;
      const consider = changes => {
        const n = apply(g, changes);
        if (!validRings(n)) return -Infinity;
        const v = value(n);
        if (v > cur + 1e-12 && (!best || v > best.v)) best = { g: n, v };
        return v;
      };
      const single = new Map();
      for (const v of vars) {
        const was = v.get(g);
        for (const x of v.values) if (x !== was) single.set(v.key + "|" + x, consider([[v, x]]));
      }
      const pickPiece = (v, names) => names.map(x => [v, x, single.get(v.key + "|" + x)]).sort((a, b) => b[2] - a[2])[0];
      const counts = countSets(g);
      for (const name of setNames) {
        const pieces = setSlots.get(name).filter(([v]) => SET_OF.get(v.get(g)) !== name).map(([v, names]) => pickPiece(v, names)).sort((a, b) => b[2] - a[2]);
        const have = counts.get(name) || 0;
        for (const k of Object.keys(SETS[name].stages).map(Number)) {
          const need = k - have;
          if (need >= 2 && need <= pieces.length) consider(pieces.slice(0, need).map(([v, x]) => [v, x]));
        }
      }
      // 세트 아이템 옮기기: 세트 아이템이 낀 칸 A를 그 칸에서 혼자 가장 좋은 다른 아이템으로 바꾸고, 대신 빈 칸 B에 그 세트를 낀다
      // 빼는 칸에 넣을 아이템: 혼자 바꿨을 때 좋은 순으로 3개까지 (세트 단계가 바뀌면 순서가 달라질 수 있어서)
      const othersFor = (v, isPiece) => v.values.filter(x => !isPiece(x)).map(x => [x, single.get(v.key + "|" + x)]).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const relocate = (slotsWith, isPiece, piecesFor) => {
        const holders = slotsWith.filter(v => isPiece(v.get(g)));
        const targets = slotsWith.filter(v => !isPiece(v.get(g)));
        for (const a of holders) {
          for (const out of othersFor(a, isPiece))
            for (const b of targets) { const p = piecesFor(b); if (p) consider([[a, out[0]], [b, p]]); }
        }
      };
      for (const name of setNames) {
        if (!counts.get(name)) continue;
        const slotsWith = setSlots.get(name).map(([v]) => v);
        relocate(slotsWith, x => SET_OF.get(x) === name, b => { const e = setSlots.get(name).find(([v]) => v === b); const p = e && pickPiece(b, e[1]); return p && p[1]; });
      }
      if (atmaVars.length) relocate(atmaVars, x => ATMA_NAMES.has(x), b => (pickPiece(b, b.cands.filter(c => c.atma).map(c => c.name)) || [])[1]);

      if (atmaVars.length) {
        const have = ATMA.pieces.filter(s => ATMA_NAMES.has(g.normal[s])).length;
        const pieces = atmaVars.filter(v => !ATMA_NAMES.has(v.get(g))).map(v => pickPiece(v, v.cands.filter(c => c.atma).map(c => c.name))).sort((a, b) => b[2] - a[2]);
        for (const k of [ATMA.need, ATMA.pieces.length]) {
          const need = k - have;
          if (need < 1 || need > pieces.length) continue;
          const base = pieces.slice(0, need).map(([v, x]) => [v, x]);
          for (const el of elementVar ? elementsFrom(g) : [null]) {
            if (need === 1 && (!el || el === g.atma.element)) continue;   // 칸 하나 바꾸기와 같다
            consider(el ? base.concat([[elementVar, el]]) : base);
          }
        }
      }
      if (!best) return { g, v: cur };
      g = best.g; cur = best.v;
    }
  }

  // ----- 순서대로 -----
  let g = clone(start);
  for (const slot of ATMA_GRADED) if (!lock.has(`normal.${slot}`)) g.atma.grades[slot] = BEST_ATMA_GRADE;
  if (!validRings(g) && byKey.get("normal.ring2") && !lock.has("normal.ring2")) g.normal.ring2 = null;
  let cur = value(g);
  for (let i = 0; i < 4; i++) {
    const before = cur;
    for (const step of [avatarStep, normalStep, wearStep]) ({ g, v: cur } = step(g, cur));
    if (cur <= before + 1e-9) break;
  }
  ({ g, v: cur } = climb(g, cur));

  // 흔들어 보기: 세트(또는 아트마 속성 하나)를 1~kicks개 통째로 끼우고 다시 다듬어 본다. 더 좋으면 옮긴다
  const kickMoves = setNames.map(name => setSlots.get(name).map(([v, names]) => [v, names[0]]));
  if (atmaVars.length) for (const el of elementVar ? elementVar.values : [null]) {
    const m = atmaVars.map(v => [v, v.cands.find(c => c.atma).name]);
    kickMoves.push(el ? m.concat([[elementVar, el]]) : m);
  }
  const rand = rng(seed);
  for (let i = 0; i < rounds && kickMoves.length; i++) {
    let n = g;
    const times = 1 + Math.floor(rand() * kicks);
    for (let k = 0; k < times; k++) n = apply(n, kickMoves[Math.floor(rand() * kickMoves.length)]);
    if (!validRings(n)) continue;
    const r = climb(n, value(n));
    if (r.v > cur + 1e-12) ({ g, v: cur } = r);
  }

  // ----- 6) 정리: 바꿔도 점수가 같은 칸은 시작 상태(지금 것)로 되돌린다 -----
  const SAME_SCORE = 1e-9;   // 스탯이 같으면 점수 차이는 계산 오차뿐이다
  const graded = v => v.layer === "normal" && ATMA_GRADED.includes(v.slot);
  const isChanged = v => v.get(g) !== v.get(start) || (graded(v) && g.atma.grades[v.slot] !== start.atma.grades[v.slot]);
  const revert = list => {
    const n = clone(g);
    for (const v of list) { v.set(n, v.get(start)); if (graded(v)) n.atma.grades[v.slot] = start.atma.grades[v.slot]; }
    return n;
  };
  const combos = (list, k, from = 0, acc = [], out = []) => {
    if (acc.length === k) { out.push(acc.slice()); return out; }
    for (let i = from; i < list.length; i++) { acc.push(list[i]); combos(list, k, i + 1, acc, out); acc.pop(); }
    return out;
  };
  let kept = 0;
  const tidy = () => {
  for (let found = true; found; ) {
    found = false;
    const changed = vars.filter(isChanged);
    for (let size = 1; size <= Math.min(3, changed.length) && !found; size++) {
      let best = null;
      for (const list of combos(changed, size)) {
        const n = revert(list);
        if (!validRings(n)) continue;
        const v = value(n);
        if (v >= cur - SAME_SCORE && (!best || v > best.v)) best = { g: n, v };
      }
      if (best) { g = best.g; cur = Math.max(cur, best.v); kept += size; found = true; }
    }
  }

  // ----- 7) 무기 아바타: 고른 것을 같은 능력치의 "아무거나"(세트 없음)로 바꿔도 점수가 같으면 그렇게 알려 준다 -----
  // (세트 효과에 쓰이지 않으면 100강배 무기는 어느 것이든 같다. 특정 이름을 대면 그 무기여야 하는 것처럼 보인다)
  const any = anyWeaponAvatar(g.wavatar);
  if (any && g.wavatar !== start.wavatar && !locked.includes("wavatar")) {
    const n = clone(g);
    n.wavatar = any;
    const v = value(n);
    if (v >= cur - SAME_SCORE) { g = n; cur = Math.max(cur, v); }
  }
  };
  tidy();

  // ----- 8) 다듬기: 크리·극대 소켓을 더 맞춘 점수로 -----
  // 여기까지는 예전(1.3.7)과 같은 조합에 닿는다. 그 조합과, 찾는 동안 점수가 높았던 후보 RERANK 개를 소켓을 더 맞춘 점수로 다시 매겨
  // 가장 좋은 것에서 다시 찾고(3) 정리한다(6·7). 점수가 오를 때만 바꾸므로 예전 조합보다 낮아지지 않는다
  // (찾는 동안부터 이 점수를 쓰면 찾는 길이 달라져 더 나쁜 조합에서 멈추는 경우가 있었다)
  if (polish) {   // polish: false 는 테스트에서 다듬기 전 결과와 비교할 때만
  phase = "climb";
  const settled = JSON.stringify(g), keptBefore = kept;
  const finalists = [...memos.delta].sort((a, b) => scoreOf(b[1]) - scoreOf(a[1])).slice(0, RERANK).map(([k]) => JSON.parse(k)).filter(validRings);
  cur = value(g);
  for (const n of finalists) { const v = value(n); if (v > cur + 1e-12) { g = n; cur = v; } }
  ({ g, v: cur } = climb(g, cur));
  kept = 0;
  tidy();
  if (kept === 0 && JSON.stringify(g) === settled) kept = keptBefore;   // 다듬기에서 바뀐 게 없으면 앞 정리에서 둔 칸 수 그대로
  }

  const end = judgeAt(g, "wide"), gain = realScorer.evaluate(g, "wide").value - 1;
  return {
    gear: g, gain, cdr: end.cdr, cdrMet: end.short === 0, evals, plans: planCount, kept,
    over: end.over, overNow: overTotal(ctx.win, ctx.setup, ctx.job, ctx.resist), score: gain - OVER_PENALTY * end.over,
  };
}
