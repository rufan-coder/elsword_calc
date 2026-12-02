import { test } from "node:test";
import assert from "node:assert/strict";
import { CHARS_KEY, NAME_MAX, readChars, writeChars, switchChar, addChar, removeChar, renameChar, charLabels, syncAction, differsFromMine } from "../js/ui/chars.js";

// localStorage 처럼 쓰는 가짜 저장소
const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), map: m };
};
const KEYS = { spec: "spec-key", gear: "gear-key" };
const spec = cls => JSON.stringify({ cls, crit: 80 });

test("캐릭터 저장: 처음이면 지금 저장값이 그대로 첫 캐릭터가 된다", () => {
  const s = memStore({ "spec-key": spec("트윈즈 피카로"), "gear-key": "{\"v\":2}" });
  const d = readChars(s);
  assert.equal(d.list.length, 1);
  assert.equal(d.active, 1);
  assert.equal(s.getItem("spec-key"), spec("트윈즈 피카로"), "원래 자리의 값은 건드리지 않는다");
});

test("캐릭터 저장: 추가하면 새 캐릭터는 빈 상태(예시 값)로 시작하고, 원래 캐릭터 값은 목록에 남는다", () => {
  const s = memStore({ "spec-key": spec("A"), "gear-key": "gearA" });
  const d = readChars(s);
  const id = addChar(s, d, KEYS);
  assert.equal(d.active, id);
  assert.equal(s.getItem("spec-key"), null);
  assert.equal(s.getItem("gear-key"), null);
  assert.equal(d.list[0].spec, spec("A"));
  assert.equal(d.list[0].gear, "gearA");
  assert.deepEqual(JSON.parse(s.getItem(CHARS_KEY)).list.map(c => c.id), [1, id], "목록도 저장된다");
});

test("캐릭터 저장: 바꿨다가 돌아오면 각자의 스펙 계산·악세 세팅 값이 그대로 돌아온다", () => {
  const s = memStore({ "spec-key": spec("A"), "gear-key": "gearA" });
  const d = readChars(s);
  const b = addChar(s, d, KEYS);
  s.setItem("spec-key", spec("B")); s.setItem("gear-key", "gearB");   // B 화면에서 입력
  assert.equal(switchChar(s, d, KEYS, 1), true);
  assert.equal(s.getItem("spec-key"), spec("A"));
  assert.equal(s.getItem("gear-key"), "gearA");
  assert.equal(switchChar(s, d, KEYS, b), true);
  assert.equal(s.getItem("spec-key"), spec("B"));
  assert.equal(s.getItem("gear-key"), "gearB");
  assert.equal(switchChar(s, d, KEYS, b), false, "지금 캐릭터를 다시 고르면 아무것도 안 한다");
  assert.equal(switchChar(s, d, KEYS, 99), false, "없는 캐릭터는 못 고른다");
});

test("캐릭터 저장: 다시 읽어도 같은 목록이다 (페이지를 다시 연 뒤)", () => {
  const s = memStore({ "spec-key": spec("A") });
  const d = readChars(s);
  addChar(s, d, KEYS);
  assert.deepEqual(readChars(s), d);
});

test("캐릭터 저장: 지우면 다음 캐릭터 값이 원래 자리에 오고, 하나뿐이면 지우지 않는다", () => {
  const s = memStore({ "spec-key": spec("A"), "gear-key": "gearA" });
  const d = readChars(s);
  const b = addChar(s, d, KEYS);
  s.setItem("spec-key", spec("B"));
  switchChar(s, d, KEYS, 1);
  assert.equal(removeChar(s, d, KEYS), true);   // A를 지운다
  assert.deepEqual(d.list.map(c => c.id), [b]);
  assert.equal(d.active, b);
  assert.equal(s.getItem("spec-key"), spec("B"));
  assert.equal(s.getItem("gear-key"), null, "B는 악세 세팅을 저장한 적이 없다");
  assert.equal(removeChar(s, d, KEYS), false);
  assert.equal(d.list.length, 1);
});

test("캐릭터 저장: 마지막 캐릭터를 지우면 앞 캐릭터로 간다", () => {
  const s = memStore({ "spec-key": spec("A") });
  const d = readChars(s);
  addChar(s, d, KEYS);
  s.setItem("spec-key", spec("B"));
  removeChar(s, d, KEYS);
  assert.equal(d.active, 1);
  assert.equal(s.getItem("spec-key"), spec("A"));
});

test("캐릭터 저장: 이름이 없으면 전직 이름, 같은 이름은 (2)부터 붙는다", () => {
  const s = memStore({ "spec-key": spec("A") });
  const d = readChars(s);
  addChar(s, d, KEYS);   // 저장값이 없는 새 캐릭터 -> 예시 전직
  addChar(s, d, KEYS);
  // 지금 캐릭터(3)는 화면의 전직, 1은 저장값의 전직, 2는 예시 전직
  assert.deepEqual(charLabels(d, "예시직", "예시직").map(c => c.label), ["A", "예시직", "예시직 (2)"]);
  renameChar(s, d, "  부캐  ");
  assert.deepEqual(charLabels(d, "예시직", "예시직").map(c => c.label), ["A", "예시직", "부캐"]);
  renameChar(s, d, "가".repeat(NAME_MAX + 5));
  assert.equal(d.list[2].name.length, NAME_MAX);
  renameChar(s, d, "");
  assert.equal(charLabels(d, "다른직", "예시직")[2].label, "다른직", "이름을 비우면 다시 전직 이름");
});

test("캐릭터 저장: 망가진 목록은 처음 상태로 읽는다", () => {
  for (const bad of ["{", "null", "{\"list\":[]}", "{\"active\":5,\"next\":6,\"list\":[{\"id\":1}]}", "{\"active\":1,\"next\":1,\"list\":[{\"id\":1}]}"]) {
    const s = memStore({ [CHARS_KEY]: bad });
    const d = readChars(s);
    assert.equal(d.list.length, 1, bad);
    assert.equal(d.active, 1, bad);
  }
  const s = memStore();
  writeChars(s, readChars(s));
  assert.ok(s.getItem(CHARS_KEY));
});

test("캐릭터 저장: 다른 탭에서 캐릭터를 바꾸면 이 탭은 다시 열고, 이름만 바꾸면 목록만 새로 읽는다", () => {
  // 같은 브라우저의 두 탭 = 같은 저장소를 보는 두 목록
  const s = memStore({ "spec-key": spec("A"), "gear-key": "gearA" });
  const tabA = readChars(s); writeChars(s, tabA);
  const tabB = readChars(s);
  renameChar(s, tabB, "본캐");
  assert.equal(syncAction(tabA, s), "relabel", "이름만 바뀌면 화면 값은 그대로 써도 된다");
  addChar(s, tabB, KEYS);
  assert.equal(syncAction(tabA, s), "reload", "B 가 새 캐릭터로 바꾸면 A 화면은 예전 캐릭터 값이라 그대로 입력하면 새 캐릭터 자리에 덮어쓴다");
  const tabC = readChars(s);
  switchChar(s, tabC, KEYS, 1);
  assert.equal(syncAction(readChars(memStore({ [CHARS_KEY]: s.getItem(CHARS_KEY) })), s), "relabel", "같은 상태를 읽은 탭은 그대로");
  removeChar(s, tabC, KEYS);
  assert.equal(syncAction(tabB, s), "reload", "다른 탭에서 지워도 다시 연다");
});

test("캐릭터 저장: 다른 탭이 이 탭과 같은 값을 쓰면 다시 열 까닭이 없다", () => {
  const mine = key => ({ "spec-key": spec("A"), "gear-key": "gearA" })[key];
  const ev = (key, newValue) => ({ key, newValue });
  // 두 탭이 함께 다시 열리면 먼저 열린 탭이 처음 값을 저장하고, 늦게 열린 탭도 같은 값이다 (예전에는 이때도 다시 열어 첫 입력이 없어졌다)
  assert.equal(differsFromMine(ev("spec-key", spec("A")), KEYS, mine), false);
  assert.equal(differsFromMine(ev("gear-key", "gearA"), KEYS, mine), false);
  assert.equal(differsFromMine(ev("spec-key", spec("B")), KEYS, mine), true, "다른 탭이 값을 고쳤다");
  assert.equal(differsFromMine(ev("gear-key", null), KEYS, mine), true, "다른 탭이 지웠다");
  assert.equal(differsFromMine(ev("other-key", "x"), KEYS, mine), false, "다른 키는 상관없다");
  assert.equal(differsFromMine(ev("spec-key", spec("A")), KEYS, () => { throw new Error("x"); }), true, "알 수 없으면 다르다고 본다");
  assert.equal(differsFromMine(ev("spec-key", spec("A")), KEYS, undefined), true);
});
