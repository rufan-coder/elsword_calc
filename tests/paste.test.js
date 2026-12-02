import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 사진 붙여넣기(Ctrl+V)는 document 전체에서 받는다. 그래서 화면마다 "자기 화면일 때만" 받아야 한다.
// 예전에는 스펙 계산 쪽이 "악세 세팅이 아니면" 받아서, 문의하기에 사진을 붙이면 스탯 인식도 같이 돌아 입력값이 바뀌었다 (ver.1.3.3).
test("붙여넣기: 화면마다 자기 화면에서만 사진을 받는다 (문의하기에서 스탯 인식이 돌지 않게)", () => {
  const own = { "screenshot-view.js": "spec", "gear-view.js": "gear", "contact.js": "contact" };
  for (const [file, page] of Object.entries(own)) {
    const src = readFileSync(new URL(`../js/ui/${file}`, import.meta.url), "utf8");
    const i = src.indexOf('document.addEventListener("paste"');
    assert.ok(i >= 0, `${file} 에 붙여넣기 받는 곳이 있다`);
    assert.equal(src.indexOf('document.addEventListener("paste"', i + 1), -1, `${file} 에는 붙여넣기 받는 곳이 하나`);
    assert.match(src.slice(i, i + 200), new RegExp(`dataset\\.page !== "${page}"`), `${file} 는 ${page} 화면이 아니면 바로 돌아간다`);
  }
});
