import { test } from "node:test";
import assert from "node:assert/strict";
import { ACC_SLOTS, ACC_LAYERS, ACCESSORIES, WEAPON_AVATARS, ARMOR_AVATARS, OUTFITS, SETS, ATMA, OPTIMIZE_SKIP_SETS, UPCOMING, UPCOMING_ADDED, addUpcoming } from "../js/data/accessories.js";

const KEYS = new Set(["crit", "maxi", "crit_dmg", "patk_pct", "matk_pct", "boss", "polar", "all_skill", "cho", "gang", "hp_over", "hp_under", "hp100",
  "add", "adapt", "cdr_all", "cd_mult", "final", "patk", "matk", "aspd", "extra_dmg", "pdef_ign", "mdef_ign", "tough", "active"]);
const find = name => ACCESSORIES.find(a => a.name === name);

test("악세 데이터: 시트에서 옮긴 개수 (거의 안 쓰는 10개는 뺐다)", () => {
  // 곧 나올 아바타(UPCOMING)는 수치를 다 채우면 그만큼 늘어난다
  const avatarIn = UPCOMING.filter(u => UPCOMING_ADDED.includes(`${u.name} 무악`)), armorIn = UPCOMING.filter(u => UPCOMING_ADDED.includes(u.name));
  assert.equal(ACCESSORIES.length, 153 + avatarIn.reduce((n, u) => n + u.avatar.items.length, 0));
  assert.equal(WEAPON_AVATARS.length, 23 + avatarIn.length);
  assert.equal(Object.keys(ARMOR_AVATARS).length, 23 + armorIn.length);
  assert.equal(OUTFITS.length, 8);   // 모험가 성장 부스팅 투명 아바타 (기간제) 포함
});

test("악세 데이터: 모든 부위에 아바타 악세와 일반 악세가 있다", () => {
  for (const s of ACC_SLOTS) for (const layer of Object.keys(ACC_LAYERS))
    assert.ok(ACCESSORIES.some(a => a.slot === s.key && a.layer === layer), `${s.name} ${layer}`);
});

test("악세 데이터: 이름이 겹치지 않고, 능력치 키와 세트 이름이 모두 정의돼 있다", () => {
  assert.equal(new Set(ACCESSORIES.map(a => a.name)).size, ACCESSORIES.length);
  const all = [...ACCESSORIES, ...WEAPON_AVATARS, ...OUTFITS].map(a => a.stats)
    .concat(Object.values(ARMOR_AVATARS).flatMap(p => Object.values(p)))
    .concat(Object.values(SETS).flatMap(s => Object.values(s.stages)));
  for (const st of all) for (const k of Object.keys(st)) assert.ok(KEYS.has(k), k);
  for (const a of ACCESSORIES) if (a.set !== "없음" && !a.atma && a.set !== "연화세계 정령왕") assert.ok(SETS[a.set], a.set);
  for (const a of ACCESSORIES) if (a.layer === "avatar") assert.equal(SETS[a.set].kind, "avatar", a.name);
  for (const w of WEAPON_AVATARS) assert.equal(SETS[w.set].kind, "avatar", w.name);
  for (const n of Object.keys(ARMOR_AVATARS)) assert.equal(SETS[n].kind, "armor", n);
});

test("악세 데이터: 시트 값과 같다", () => {
  assert.deepEqual(find("그란디플로라 : 만개한 브로치").stats, { patk: 30, matk: 30, crit: 0.02, polar: 0.02, adapt: 0.02 });
  assert.deepEqual(find("글리터의 훈장").stats, { crit_dmg: 0.03, adapt: 0.02, cd_mult: 0.01, final: 0.0973 });
  assert.deepEqual(find("팬텀 베일 : 선원의 유품").stats, { patk: 50, matk: 50, hp100: 0.03, cho: 0.03, gang: 0.03, tough: 0.03, active: 0.03 });
  assert.deepEqual(find("아게이트의 파편").stats, { pdef_ign: 0.05, mdef_ign: 0.05, adapt: 0.02 });
  assert.deepEqual(SETS["베리타스 페르소나 무악"].stages, { 2: { polar: 0.03, add: 0.03 }, 3: { hp_over: 0.1, hp_under: 0.1, cho: 0.04, gang: 0.04 } });
  assert.deepEqual(SETS["공중요새의 유산"].stages[2], { crit: 0.05, boss: 0.07 });
  assert.deepEqual(SETS["엘리오스 수호 기사단"].stages, { 3: { all_skill: 0.05, cdr_all: 0.05 }, 4: { aspd: 0.1, adapt: 0.05 } });
  assert.deepEqual(SETS["팬텀 베일"].stages[5], { hp_over: 0.1, hp_under: 0.1 });
});

test("아르티피스 프레스토: 2026-12-03 업데이트 수치가 목록에 들어가 있다", () => {
  assert.deepEqual(UPCOMING_ADDED.filter(n => n.startsWith("아르티피스 프레스토")), ["아르티피스 프레스토", "아르티피스 프레스토 무악"]);
  assert.deepEqual(ARMOR_AVATARS["아르티피스 프레스토"].hair, { patk: 50, matk: 50, crit: 0.025, maxi: 0.025 });
  assert.deepEqual(ARMOR_AVATARS["아르티피스 프레스토"].top, { patk: 50, matk: 50, maxi: 0.05 });
  assert.deepEqual(SETS["아르티피스 프레스토"], { kind: "armor", stages: { 2: { crit: 0.06, add: 0.05 }, 4: { polar: 0.05 }, 5: { hp_over: 0.05, hp_under: 0.05, hp100: 0.05 } } });
  assert.deepEqual(WEAPON_AVATARS.find(w => w.name === "아르티피스 프레스토 무기"), { name: "아르티피스 프레스토 무기", set: "아르티피스 프레스토 무악", stats: { patk: 200, matk: 200, hp100: 0.05 } });
  const items = ACCESSORIES.filter(a => a.set === "아르티피스 프레스토 무악").map(a => [a.slot, a.layer, a.name.split(" : ")[1]]);
  assert.deepEqual(items, [["bottom", "avatar", "앤티크 래빗 테일"], ["arm", "avatar", "프롭 나이프"], ["face_low", "avatar", "매지션 타투"], ["neck", "avatar", "기어 크라바트"]]);
  assert.deepEqual(find("아르티피스 프레스토 : 기어 크라바트").stats, { patk: 50, matk: 50, polar: 0.02, hp100: 0.03 });
  assert.deepEqual(SETS["아르티피스 프레스토 무악"].stages, { 2: { polar: 0.05, add: 0.05 }, 3: { hp_over: 0.1, hp_under: 0.1 } });
});

test("아트마: 다섯 부위에 아트마 악세가 있고, 초목은 곱연 크뎀 30% · 크리 -6%", () => {
  for (const slot of ATMA.pieces) assert.ok(ACCESSORIES.some(a => a.atma && a.slot === slot && a.layer === "normal"), slot);
  assert.equal(ATMA.sets["초목의 아트마"].cd_mult.유니크, 0.30);
  assert.equal(ATMA.sets["초목의 아트마"].fixed.crit, -0.06);
});

test("아트마: 세트 효과는 유니크까지이고, 속성마다 유니크~일반 값이 다 있다", () => {
  assert.equal(ATMA.maxGrade, "유니크");
  const graded = ATMA.grades.slice(ATMA.grades.indexOf(ATMA.maxGrade));
  for (const [name, set] of Object.entries(ATMA.sets))
    for (const [k, v] of Object.entries(set)) if (k !== "fixed") assert.deepEqual(Object.keys(v), graded, name);
});

test("레어 아바타: 나무위키와 다른 값은 시트(해외 자료로 확인)를 따른다, 자동 찾기에서 세트로 맞추지 않는 오래된 세트", () => {
  assert.deepEqual(ARMOR_AVATARS["아이테르 노블리타스"].bottom, { patk: 50, matk: 50, crit: 0.04 });
  assert.equal(SETS["아이테르 노블리타스 무악"].stages[3].add, 0.03);
  assert.deepEqual(SETS["창해유주"].stages[4], { patk_pct: 0.04, matk_pct: 0.04, maxi: 0.03 });
  assert.equal(OPTIMIZE_SKIP_SETS.size, 26);   // 레어 아바타 13종 + 같은 이름의 무악 13종
  for (const n of OPTIMIZE_SKIP_SETS) assert.ok(SETS[n], n);
  assert.ok(!OPTIMIZE_SKIP_SETS.has("심연의 존재") && OPTIMIZE_SKIP_SETS.has("엠파이어 레인 무악"));
});

// 곧 나올 아바타: 수치가 나오기 전에는 화면·계산에 넣지 않고, 다 채우면 위 목록들에 들어간다
const sample = u => ({
  name: u.name,
  armor: { hair: { patk: 50, matk: 50, crit: 0.04 }, top: { patk: 50, matk: 50, maxi: 0.04 }, bottom: { patk: 50, matk: 50, crit: 0.04 }, gloves: { patk: 50, matk: 50, maxi: 0.04 }, shoes: { patk: 50, matk: 50, crit: 0.04 },
    set: { 2: { crit: 0.05 }, 4: { polar: 0.05 }, 5: { hp100: 0.1 } } },
  avatar: { weapon: { patk: 200, matk: 200, hp100: 0.05 }, items: u.avatar.items.map((it, i) => ({ ...it, name: `${u.name} : 시험 ${i}`, stats: { patk: 30, matk: 30, polar: 0.02 } })),
    set: { 2: { add: 0.05 }, 3: { all_skill: 0.05 } } },
});
const empty = () => ({ ACCESSORIES: [], WEAPON_AVATARS: [], ARMOR_AVATARS: {}, SETS: {} });

test("곧 나올 아바타: 부위가 계산기 칸과 맞고, 덜 채운 세트는 목록에 없다", () => {
  const slots = new Set(ACC_SLOTS.map(s => s.key));
  for (const u of UPCOMING) {
    assert.deepEqual(Object.keys(u.armor), ["hair", "top", "bottom", "gloves", "shoes", "set"], u.name);
    for (const it of u.avatar.items) assert.ok(slots.has(it.slot), it.slot);
    assert.equal(new Set(u.avatar.items.map(it => it.slot)).size, u.avatar.items.length, "같은 부위가 두 번");
    if (!UPCOMING_ADDED.includes(u.name)) assert.ok(!ARMOR_AVATARS[u.name] && !SETS[u.name], u.name);
    if (!UPCOMING_ADDED.includes(`${u.name} 무악`)) {
      assert.ok(!SETS[`${u.name} 무악`] && !WEAPON_AVATARS.some(w => w.name === `${u.name} 무기`), u.name);
      assert.ok(!ACCESSORIES.some(a => a.set === `${u.name} 무악`), u.name);
    }
  }
  const art = UPCOMING.find(u => u.name === "아르티피스 프레스토");
  assert.deepEqual(art.avatar.items.map(it => it.slot), ["bottom", "arm", "face_low", "neck"]);   // 공지: 하의·팔·얼굴(하)·목걸이
});

test("곧 나올 아바타: 다 채우면 레어 아바타·무기 아바타·아바타 악세·세트가 들어가고, 하나라도 비면 그 묶음은 안 들어간다", () => {
  const u = sample(UPCOMING[0]);
  const to = empty();
  assert.deepEqual(addUpcoming([u], to), [u.name, `${u.name} 무악`]);
  assert.deepEqual(to.ARMOR_AVATARS[u.name].shoes, { patk: 50, matk: 50, crit: 0.04 });
  assert.equal(to.SETS[u.name].kind, "armor");
  assert.deepEqual(to.SETS[`${u.name} 무악`], { kind: "avatar", stages: { 2: { add: 0.05 }, 3: { all_skill: 0.05 } } });
  assert.deepEqual(to.WEAPON_AVATARS, [{ name: `${u.name} 무기`, set: `${u.name} 무악`, stats: { patk: 200, matk: 200, hp100: 0.05 } }]);
  assert.deepEqual(to.ACCESSORIES.map(a => [a.slot, a.layer, a.set]), u.avatar.items.map(it => [it.slot, "avatar", `${u.name} 무악`]));

  // 신발 하나, 아이템 이름 하나만 비어도 그 묶음은 안 들어간다
  const part = sample(UPCOMING[0]); part.armor.shoes = null; part.avatar.items[2].name = null;
  const to2 = empty();
  assert.deepEqual(addUpcoming([part], to2), []);
  assert.deepEqual(to2, empty());
  // 레어 아바타만 다 채워도 그것만 들어간다
  const armorOnly = sample(UPCOMING[0]); armorOnly.avatar.set = null;
  assert.deepEqual(addUpcoming([armorOnly], empty()), [u.name]);
});
