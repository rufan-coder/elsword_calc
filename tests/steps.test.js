import { test } from "node:test";
import assert from "node:assert/strict";
import { readText } from "./helpers.js";

// 시험판 입력 화면 (?ui=c): 스펙 계산의 입력을 단계 탭으로 나눈다 (js/ui/steps-view.js)
test("시험판 입력 화면: 주소에 ?ui=c 가 있을 때만 켜지고, 결과 쪽 탭(.tabs)과 헷갈리지 않는다", () => {
  const src = readText("js/ui/steps-view.js"), main = readText("js/main.js");
  assert.match(src, /get\("ui"\) === "c"/);
  assert.match(src, /if \(!stepsEnabled\(\)\) return;/);   // 기본 화면은 건드리지 않는다
  // main.js 는 document.querySelector(".tabs") 로 결과 쪽 탭을 잡는다. 단계 탭이 .tabs 이면 그쪽이 먼저 잡힌다
  assert.match(main, /querySelector\("\.tabs"\)/);
  assert.doesNotMatch(src, /className = "tabs"|class="tabs"/);
  assert.match(main, /initSteps\(/);
});

test("시험판 입력 화면: 스크린샷을 읽으면 성공·실패 모두 결과를 알린다 (단계를 넘기려고)", () => {
  const src = readText("js/ui/screenshot-view.js");
  assert.equal((src.match(/announce\(/g) || []).length, 3);   // 못 읽음 + 채움 + 엔진 오류
  assert.match(src, /announce\(got\.length\)/);
  assert.match(readText("js/ui/steps-view.js"), /addEventListener\("shot:result"/);
});
