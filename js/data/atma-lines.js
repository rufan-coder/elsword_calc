// 아트마 악세 추가효과(감정) 줄. 실투력 시트 ver.3.0.19 의 추가효과 옵션표에서 DPS에 들어가는 것만 옮겼다.
//   - 유니크 3줄, 엘리트 2줄. 같은 효과가 여러 줄에 나올 수 있다. 비교는 늘 3줄로 한다 (엘리트는 셋째 줄을 "해당 없음"으로)
//   - 수치는 등급과 상관없이 부위마다 같다
//   - 만다라 아트마(강배x)에는 추가효과가 없다. 만다라는 니르바나에만 있다
//   - DPS와 상관없는 옵션(방어 무시, 데미지 감소, 이동 속도, HP, 방어력, MP, 동작 속도, 경험치·드랍·ED, 속성 저항, 각성 등)은 "해당 없음"으로 고른다

/** 추가효과가 있는 부위 (일반 악세 칸 key). top 은 만다라 니르바나 */
export const LINE_SLOTS = [
  { key: "face_mid", name: "제삼안" },
  { key: "face_low", name: "영락" },
  { key: "arm", name: "팔찌" },
  { key: "neck", name: "목 장식" },
  { key: "top", name: "만다라 (니르바나)" },
];

/** 한 부위의 줄 수 */
export const LINE_COUNT = 3;

/**
 * 옵션 종류. stats: 수치 v(비율)일 때의 능력치 (js/data/accessories.js 와 같은 키. 물공·마공은 공격 타입에 맞는 쪽만 계산된다).
 * 물마공·물공·마공은 % 옵션이다 (고정 공격력이 아님)
 */
export const LINE_KINDS = {
  none: { name: "해당 없음", stats: () => ({}) },
  atk: { name: "물마공", stats: v => ({ patk_pct: v, matk_pct: v }) },
  patk: { name: "물공", stats: v => ({ patk_pct: v }) },
  matk: { name: "마공", stats: v => ({ matk_pct: v }) },
  all_skill: { name: "모든 스킬 데미지", stats: v => ({ all_skill: v }) },
  boss: { name: "보스 데미지", stats: v => ({ boss: v }) },
  crit_dmg: { name: "크리티컬 데미지", stats: v => ({ crit_dmg: v }) },
  polar: { name: "양극화", stats: v => ({ polar: v }) },
  adapt: { name: "적응력", stats: v => ({ adapt: v }) },
  hp100: { name: "HP 100% 이하 적 데미지", stats: v => ({ hp100: v }) },
  add: { name: "추가 피해", stats: v => ({ add: v }) },
  crit: { name: "크리티컬", stats: v => ({ crit: v }) },
  maxi: { name: "극대화", stats: v => ({ maxi: v }) },
};

/** 부위별 옵션 수치 (%). 여기에 없는 옵션은 그 부위에 안 나온다 */
const damage = v => ({ atk: v, all_skill: v, boss: v, crit_dmg: v, polar: v, adapt: v, hp100: v, add: v });
export const LINE_VALUES = {
  face_mid: { ...damage(1.5), crit: 1, maxi: 1 },
  face_low: { ...damage(2), crit: 1, maxi: 1 },
  arm: { ...damage(1), crit: 1.5, maxi: 1.5 },
  neck: { ...damage(1), crit: 2, maxi: 2 },
  top: { crit: 3, maxi: 3, all_skill: 1, patk: 1, matk: 1 },
};

/** 부위 slot 에 고를 수 있는 옵션 key ("해당 없음"이 맨 앞) */
export const lineKinds = slot => ["none", ...Object.keys(LINE_VALUES[slot] || {})];

/** 고르는 칸에 보여 줄 이름: "보스 데미지 2%" */
export const lineLabel = (slot, key) => key === "none" || !LINE_KINDS[key] ? LINE_KINDS.none.name : `${LINE_KINDS[key].name} ${(LINE_VALUES[slot] || {})[key]}%`;

/**
 * 부위 slot 의 줄들(옵션 key 배열)을 더한 능력치 (비율). 그 부위에 없는 옵션("해당 없음" 포함)은 건너뛴다.
 * 같은 줄 조합이면 같은 객체를 돌려준다 (악세 세팅 자동 찾기가 수만 번 부른다). 돌려받은 객체는 바꾸지 말 것
 */
const MEMO = new Map();
export function lineStats(slot, keys) {
  const id = slot + "|" + (keys || []).join(",");
  let out = MEMO.get(id);
  if (out) return out;
  out = {};
  const values = LINE_VALUES[slot] || {};
  for (const k of keys || []) {
    if (!LINE_KINDS[k] || values[k] == null) continue;
    for (const [s, v] of Object.entries(LINE_KINDS[k].stats(values[k] / 100))) out[s] = (out[s] || 0) + v;
  }
  MEMO.set(id, out);
  return out;
}
