import { test } from "node:test";
import assert from "node:assert/strict";
import { readText } from "./helpers.js";

// 스펙 계산 입력 단계 탭: 1 스크린샷 · 2 스탯창 값 · 3 버프 세팅 (index.html 의 #steps, js/ui/steps-view.js)
test("입력 단계 탭: 탭 세 개와 단계 패널 세 개가 서로 이어져 있고, 결과 쪽 탭(.tabs)과 헷갈리지 않는다", () => {
  const html = readText("index.html"), main = readText("js/main.js");
  for (const key of ["shot", "stat", "buff"]) {
    assert.match(html, new RegExp(`id="steptab-${key}" data-step="${key}" aria-controls="step-${key}"`), key);
    assert.match(html, new RegExp(`id="step-${key}" role="tabpanel" aria-labelledby="steptab-${key}"`), key);
  }
  // main.js 는 document.querySelector(".tabs") 로 결과 쪽 탭을 잡는다. 단계 탭이 .tabs 이면 그쪽이 먼저 잡힌다
  assert.match(main, /querySelector\("\.tabs"\)/);
  assert.match(html, /<div class="steps" id="steps"/);
  assert.doesNotMatch(html.slice(0, html.indexOf('class="col results"')), /class="tabs"/);
  assert.match(main, /initSteps\(/);
  // 스크린샷 칸은 스크린샷 단계에, 스탯 칸은 스탯창 값 단계에, 버프 칸은 버프 세팅 단계에
  const inPanel = (key, id) => { const a = html.indexOf(`id="step-${key}"`), b = html.indexOf("</section>", a); return html.slice(a, b).includes(`id="${id}"`); };
  assert.ok(inPanel("shot", "shot-zone"));
  for (const id of ["crit", "W", "share_cho", "aspd"]) assert.ok(inPanel("stat", id), id);
  for (const id of ["town", "title", "yellow", "pants", "shoes", "acc_face_top", "enc_cdr", "buff-ok"]) assert.ok(inPanel("buff", id), id);
});

test("입력 단계 탭: 스크린샷을 읽으면 성공·실패 모두 결과를 알린다 (단계를 넘기려고)", () => {
  const src = readText("js/ui/screenshot-view.js");
  assert.equal((src.match(/announce\(/g) || []).length, 3);   // 못 읽음 + 채움 + 엔진 오류
  assert.match(src, /announce\(got\.length\)/);
  assert.match(readText("js/ui/steps-view.js"), /addEventListener\("shot:result"/);
});
