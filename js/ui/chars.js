// 캐릭터 여러 개 저장: 스펙 계산·악세 세팅 입력을 캐릭터마다 따로 둔다 (이 브라우저에만 저장).
// 화면에서는 오른쪽 위 메뉴 아래에 캐릭터마다 버튼이 있고, 누르면 그 캐릭터로 바뀐다.
//
// 지금 고른 캐릭터의 값은 원래 저장 자리(스펙 계산 키, 악세 세팅 키)에 그대로 두고, 화면은 지금처럼 거기만 읽고 쓴다.
// 다른 캐릭터로 바꿀 때만 지금 값을 목록에 옮겨 두고, 고른 캐릭터의 값을 원래 자리에 넣은 뒤 페이지를 다시 연다.
// 그래서 화면 코드는 캐릭터가 여럿인지 몰라도 된다.
//
// 아래 순수 함수는 저장소(store: getItem / setItem / removeItem)를 받아서 브라우저 없이 Node에서도 테스트한다.

import { $ } from "./dom.js";

export const CHARS_KEY = "elsword-chars-v1";
export const NAME_MAX = 20;

const fresh = () => ({ v: 1, active: 1, next: 2, list: [{ id: 1, name: "", spec: null, gear: null }] });

/** 저장된 캐릭터 목록. 없거나 못 쓰는 값이면 지금 저장값을 첫 캐릭터로 하는 목록 */
export function readChars(store) {
  try {
    const d = JSON.parse(store.getItem(CHARS_KEY) || "null");
    if (d && Array.isArray(d.list) && d.list.length && d.list.some(c => c && c.id === d.active) && d.next > Math.max(...d.list.map(c => c.id))) return d;
  } catch (e) { /* 못 읽으면 처음 상태로 */ }
  return fresh();
}

export const writeChars = (store, d) => store.setItem(CHARS_KEY, JSON.stringify(d));

const find = (d, id) => d.list.find(c => c.id === id);

/** 지금 캐릭터의 저장값을 목록에 옮겨 둔다 */
function stash(store, d, keys) {
  const cur = find(d, d.active);
  cur.spec = store.getItem(keys.spec);
  cur.gear = store.getItem(keys.gear);
}

/** id 캐릭터의 저장값을 원래 자리에 넣고 지금 캐릭터로 한다. 값이 없으면(새 캐릭터) 자리를 비워 처음 상태로 열리게 한다 */
function unstash(store, d, keys, id) {
  const c = find(d, id);
  for (const k of ["spec", "gear"]) {
    if (c[k] == null) store.removeItem(keys[k]);
    else store.setItem(keys[k], c[k]);
    c[k] = null;   // 지금 캐릭터의 값은 원래 자리에만 둔다 (두 곳에 두면 어느 쪽이 최신인지 헷갈린다)
  }
  d.active = id;
}

/** id 캐릭터로 바꾼다. 바뀌었으면 true */
export function switchChar(store, d, keys, id) {
  if (id === d.active || !find(d, id)) return false;
  stash(store, d, keys);
  unstash(store, d, keys, id);
  writeChars(store, d);
  return true;
}

/** 새 캐릭터를 만들고 그 캐릭터로 바꾼다 (처음 열었을 때처럼 예시 값으로 시작). 반환: 새 id */
export function addChar(store, d, keys) {
  const id = d.next++;
  d.list.push({ id, name: "", spec: null, gear: null });
  stash(store, d, keys);
  unstash(store, d, keys, id);
  writeChars(store, d);
  return id;
}

/** 지금 캐릭터를 지우고 목록에서 바로 다음(마지막이었으면 앞) 캐릭터로 바꾼다. 하나뿐이면 지우지 않는다. 지웠으면 true */
export function removeChar(store, d, keys) {
  if (d.list.length < 2) return false;
  const i = d.list.findIndex(c => c.id === d.active);
  d.list.splice(i, 1);
  unstash(store, d, keys, d.list[Math.min(i, d.list.length - 1)].id);
  writeChars(store, d);
  return true;
}

/** 지금 캐릭터의 이름을 바꾼다. 비우면 전직 이름을 따른다 */
export function renameChar(store, d, name) {
  find(d, d.active).name = String(name == null ? "" : name).trim().slice(0, NAME_MAX);
  writeChars(store, d);
}

/**
 * 목록에 보일 이름. 직접 붙인 이름이 없으면 전직 이름이고, 같은 이름이 여럿이면 두 번째부터 (2), (3)을 붙인다.
 * activeCls: 지금 캐릭터의 전직 (화면 값), fallbackCls: 저장값이 없는 캐릭터의 전직 (예시 값)
 */
export function charLabels(d, activeCls, fallbackCls) {
  const base = d.list.map(c => {
    if (c.name) return c.name;
    if (c.id === d.active) return activeCls || fallbackCls;
    try { return (JSON.parse(c.spec || "null") || {}).cls || fallbackCls; } catch (e) { return fallbackCls; }
  });
  return d.list.map((c, i) => {
    const same = base.filter(b => b === base[i]).length, nth = base.slice(0, i + 1).filter(b => b === base[i]).length;
    return { id: c.id, label: same > 1 && nth > 1 ? `${base[i]} (${nth})` : base[i] };
  });
}

// ----- 화면 -----

let store = null, data = null, keys = null, fallbackCls = "", shown = "", labels = [];

/**
 * 오른쪽 위 캐릭터 버튼 줄을 연다. 저장이 막힌 환경(시크릿 창 일부 등)이면 줄을 숨긴 채로 둔다.
 * specKey, gearKey: 스펙 계산·악세 세팅이 쓰는 저장 키, defaultCls: 예시 값의 전직
 */
export function initChars(specKey, gearKey, defaultCls) {
  try {
    store = window.localStorage;
    data = readChars(store);
    writeChars(store, data);   // 처음이면 지금 값을 첫 캐릭터로 기록
  } catch (e) { store = data = null; return; }
  keys = { spec: specKey, gear: gearKey };
  fallbackCls = defaultCls;
  const reopen = () => location.reload();   // 고른 캐릭터의 저장값으로 처음부터 다시 연다
  $("char-list").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.add != null) { addChar(store, data, keys); reopen(); return; }
    if (switchChar(store, data, keys, +b.dataset.id)) reopen();
  });
  $("char-rename").addEventListener("click", () => {
    const name = prompt(`캐릭터 이름 (최대 ${NAME_MAX}자, 비우면 전직 이름을 써요)`, find(data, data.active).name);
    if (name == null) return;
    renameChar(store, data, name);
    renderChars($("cls").value);
  });
  $("char-del").addEventListener("click", () => {
    const cur = labels.find(c => c.id === data.active);
    if (!confirm(`'${cur ? cur.label : ""}' 캐릭터의 저장값을 지울까요? 되돌릴 수 없어요.`)) return;
    if (removeChar(store, data, keys)) reopen();
  });
  $("chars").hidden = false;
}

/** 캐릭터 버튼을 지금 화면에 맞춘다 (이름을 안 붙인 캐릭터는 전직을 바꾸면 이름도 바뀐다) */
export function renderChars(activeCls) {
  if (!data) return;
  labels = charLabels(data, activeCls, fallbackCls);
  const key = JSON.stringify([labels, data.active]);
  if (key === shown) return;   // 바뀐 게 없으면 버튼을 다시 만들지 않는다
  shown = key;
  const list = $("char-list");
  list.textContent = "";
  for (const c of labels) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = c.id;
    b.textContent = b.title = c.label;
    b.setAttribute("aria-pressed", c.id === data.active);
    list.append(b);
  }
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add";
  add.dataset.add = "";
  add.textContent = "+";
  add.title = "캐릭터 추가 (예시 값으로 시작)";
  add.setAttribute("aria-label", add.title);
  list.append(add);
  $("char-del-wrap").hidden = data.list.length < 2;   // 하나뿐이면 지울 수 없다
}
