import { test } from "node:test";
import assert from "node:assert/strict";
import { UPDATES } from "../js/data/updates.js";
import { BUILD } from "../js/build.js";
import { readText } from "./helpers.js";

const num = v => v.slice(4).split(".").map(Number);
const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

test("업데이트 메뉴: 맨 위가 지금 배포 버전이다 (버전을 올리면 js/data/updates.js 에도 한 줄 더한다)", () => {
  assert.equal(UPDATES[0].ver, BUILD);
});

test("업데이트 메뉴: 버전·날짜·내용이 바르고, 새 버전부터 순서대로다", () => {
  for (const u of UPDATES) {
    assert.match(u.ver, /^ver\.\d+\.\d+\.\d+$/, u.ver);
    assert.match(u.date, /^\d{4}-\d{2}-\d{2}$/, u.ver);
    assert.equal(new Date(u.date + "T00:00:00Z").toISOString().slice(0, 10), u.date, u.ver);
    assert.ok(Array.isArray(u.items) && u.items.length && u.items.every(t => typeof t === "string" && t.trim()), u.ver);
  }
  for (let i = 1; i < UPDATES.length; i++) {
    assert.ok(newer(UPDATES[i - 1].ver, UPDATES[i].ver), `${UPDATES[i - 1].ver} 다음에 ${UPDATES[i].ver}`);
    assert.ok(UPDATES[i - 1].date >= UPDATES[i].date, `${UPDATES[i - 1].ver} 날짜`);
  }
});

test("업데이트 메뉴: README 의 업데이트와 버전 목록이 같다", () => {
  const readme = readText("README.md").split(/^## 업데이트$/m)[1] || "";
  const inReadme = [...readme.matchAll(/^### (ver\.\d+\.\d+\.\d+)$/gm)].map(m => m[1]);
  assert.deepEqual(UPDATES.map(u => u.ver), inReadme);
});
