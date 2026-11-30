import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATA_PATCH } from "../js/data/patch.js";

test("데이터 기준: 패치 날짜가 YYYY-MM-DD 형식의 실제 날짜다", () => {
  assert.match(DATA_PATCH, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(DATA_PATCH + "T00:00:00Z").toISOString().slice(0, 10), DATA_PATCH);
});

test("데이터 기준: README의 패치 안내에 날짜 고칠 곳이 적혀 있다", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const guide = readme.split(/^## 밸런스 패치 때 고칠 곳$/m)[1] || "";
  assert.ok(guide.includes("js/data/patch.js"), "README 밸런스 패치 표에 js/data/patch.js 줄이 있어야 한다");
});
