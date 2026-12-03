import { test } from "node:test";
import assert from "node:assert/strict";
import { CLASS, PASSIVE_SOURCES, UPCOMING_CLASSES, readyClasses } from "../js/data/classes.js";

const FIELDS = new Set(["crit", "crit_dmg", "maxi", "boss", "hp", "skill", "etc"]);

test("패시브 출처 메모: 모든 전직이 있고, 이름과 칸이 틀리지 않았다", () => {
  for (const name of Object.keys(CLASS)) assert.ok(PASSIVE_SOURCES[name], `${name} 메모가 없음`);
  for (const [name, memo] of Object.entries(PASSIVE_SOURCES)) {
    assert.ok(CLASS[name], `${name}: 전직 표에 없는 이름`);
    for (const [k, v] of Object.entries(memo)) {
      assert.ok(FIELDS.has(k), `${name}: 모르는 칸 ${k}`);
      assert.equal(typeof v, "string", `${name}.${k}`);
    }
  }
});

test("곧 나올 전직: 표 한 줄과 같은 모양이고, 패시브를 다 채우기 전에는 전직 목록에 없다", () => {
  const row = UPCOMING_CLASSES.map(u => u.row);
  for (const r of row) {
    assert.equal(r.length, 8, r[0]);
    for (const i of [3, 4, 5]) assert.equal(r[i].length, 3, `${r[0]} ${i}번 칸`);
    assert.equal(r[7].length, 2, r[0]);
  }
  for (const u of UPCOMING_CLASSES) {
    for (const [k, v] of Object.entries(u.sources)) { assert.ok(FIELDS.has(k), k); assert.equal(typeof v, "string"); }
    const ready = readyClasses([u]).length === 1;
    assert.equal(!!CLASS[u.row[0]], ready, u.row[0]);
    assert.equal(!!PASSIVE_SOURCES[u.row[0]], ready, u.row[0]);
  }
  const ex = UPCOMING_CLASSES.find(u => u.row[0] === "엑시투스");
  assert.equal(ex.char, "키림"); assert.equal(ex.line, 1);
});

test("엑시투스: 실투력 시트 ver.3.0.25 '직업·패시브' 66행과 같다", () => {
  const ex = CLASS["엑시투스"];
  assert.ok(ex, "패시브를 다 채웠으니 전직 목록에 있다");
  assert.equal(ex.type, "물리"); assert.equal(ex.tier, 1);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
  near(ex.crit_a, 0.15); near(ex.maxi_a, 0.15); near(ex.cd_s, 0.15); near(ex.boss, 0.15);
  near(ex.cd_final, (1 + 0.12) * (1 + 0.15 * 0.6) - 1);   // 사멸 x1.12, 필멸 15% x 점유율 60%
  for (const k of ["crit_s", "crit_m", "maxi_s", "maxi_m", "cd_base", "hp_over", "hp_under", "gang", "cho"]) assert.equal(ex[k], 0, k);
  assert.equal(ex.cdr_cap, null);   // 쿨감 상한 35% (기본)
});

test("곧 나올 전직: 칸이 하나라도 비면 넣지 않는다", () => {
  const filled = { char: "시험", line: 1, row: ["시험 전직", "마법", 1, [0, 0, 15], [20, 0, 0], [0, 0, 15], 10, [1, 1]], sources: {} };
  assert.equal(readyClasses([filled]).length, 1);
  for (const hole of [r => { r[1] = null; }, r => { r[4][1] = null; }, r => { r[6] = null; }, r => { r[7][0] = null; }]) {
    const u = structuredClone(filled); hole(u.row);
    assert.equal(readyClasses([u]).length, 0, JSON.stringify(u.row));
  }
});
