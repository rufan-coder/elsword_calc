// 시험판 입력 화면 (주소 끝에 ?ui=c): 스펙 계산의 입력을 1 스크린샷 · 2 스탯창 값 · 3 버프 세팅 단계 탭으로 나눈다.
// 이 주소로 열었을 때만 화면을 다시 짜고, 계산과 저장은 기본 화면과 같다.
//
// 탭마다 남은 일을 적는다: 스크린샷은 읽은 칸 수, 스탯창 값은 확인할 칸(주황 테두리)과 비어 있는 직접 입력 칸,
// 버프 세팅은 "확인했어요"를 누르거나 값을 바꾸기 전까지 "확인 필요".

import { $ } from "./dom.js";

export const stepsEnabled = () => new URLSearchParams(location.search).get("ui") === "c";

const STEPS = [
  { key: "shot", name: "스크린샷" },
  { key: "stat", name: "스탯창 값" },
  { key: "buff", name: "버프 세팅" },
];
const DIRECT = ["W", "share_cho"];               // 스크린샷에 없어서 직접 넣는 칸
const BUFF_OK_KEY = "elsword-ui-c-buff-ok";      // 버프 세팅을 확인했는지 (이 브라우저)
let step = "shot", shot = null;                  // shot: 마지막 스크린샷에서 채운 칸 수 (못 읽었으면 0)
let panels = {}, bar = null;

const buffOk = () => { try { return localStorage.getItem(BUFF_OK_KEY) === "1"; } catch (e) { return false; } };
function setBuffOk() { try { localStorage.setItem(BUFF_OK_KEY, "1"); } catch (e) { /* 저장이 막힌 환경 */ } }

/** 탭 아래 작은 글씨: [글, 끝났는지] */
function stepStatus(key) {
  if (key === "shot") return shot == null ? ["자동으로 채워요", false] : shot > 0 ? [`✓ ${shot}칸 읽음`, true] : ["못 읽었어요", false];
  if (key === "stat") {
    const check = panels.stat.querySelectorAll("input.check").length, direct = DIRECT.filter(id => $(id).value === "").length;
    const parts = [check ? `확인 ${check}` : "", direct ? `직접 입력 ${direct}` : ""].filter(Boolean);
    return parts.length ? [parts.join(" · "), false] : ["✓ 확인 끝", true];
  }
  return buffOk() ? ["✓ 확인함", true] : ["확인 필요", false];
}

function refresh() {
  for (const b of bar.querySelectorAll("button")) {
    const key = b.dataset.step, [text, done] = stepStatus(key), small = b.querySelector("small");
    b.setAttribute("aria-selected", key === step);
    small.textContent = text; small.className = done ? "ok" : key === "shot" && shot == null ? "" : "need";
  }
  for (const s of STEPS) panels[s.key].hidden = s.key !== step;
}

function setStep(key, scroll = true) {
  step = key; refresh();
  // 탭 줄이 화면 위로 지나가 있으면 새 단계의 처음이 보이게 올린다
  if (scroll && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" });
}

function nextButton(text, onClick) {
  const row = document.createElement("div"), b = document.createElement("button");
  row.className = "step-next"; b.type = "button"; b.className = "primary"; b.textContent = text;
  b.addEventListener("click", onClick);
  row.appendChild(b);
  return row;
}

/** 저장된 값이 있으면(다시 온 사람) 스탯창 값부터, 처음이면 스크린샷부터 */
export function initSteps(hasSaved) {
  if (!stepsEnabled()) return;
  document.body.classList.add("ui-steps");
  const statPanel = $("crit").closest("section.panel"), buffPanel = $("setup-details").closest("section.panel"), charPanel = $("cls").closest("section.panel");

  // 1 스크린샷: 스탯창 값 칸에서 꺼내 따로 둔다
  const shotPanel = document.createElement("section");
  shotPanel.className = "panel";
  shotPanel.innerHTML = "<h2>스크린샷 넣기 <small>캐릭터 창까지 같이 찍으면 악세 세팅도 채워요</small></h2>";
  shotPanel.appendChild($("shot-zone"));
  panels = { shot: shotPanel, stat: statPanel, buff: buffPanel };

  bar = document.createElement("div");
  bar.className = "steps"; bar.setAttribute("role", "tablist"); bar.setAttribute("aria-label", "입력 단계");
  STEPS.forEach((s, i) => {
    const b = document.createElement("button"), id = `step-${s.key}`;
    b.type = "button"; b.setAttribute("role", "tab"); b.dataset.step = s.key; b.id = `steptab-${s.key}`; b.setAttribute("aria-controls", id);
    b.innerHTML = `<span>${i + 1} ${s.name}</span><small></small>`;
    panels[s.key].id = id; panels[s.key].setAttribute("role", "tabpanel"); panels[s.key].setAttribute("aria-labelledby", b.id);
    bar.appendChild(b);
  });
  bar.addEventListener("click", e => { const b = e.target.closest("button[data-step]"); if (b) setStep(b.dataset.step); });
  charPanel.after(bar);
  bar.after(shotPanel);

  $("setup-details").open = true;   // 버프 세팅은 접지 않는다 (탭으로 따로 보여서)
  shotPanel.appendChild(nextButton("스크린샷 없이 직접 입력 →", () => setStep("stat")));
  statPanel.appendChild(nextButton("다음: 버프 세팅 확인 →", () => setStep("buff")));
  buffPanel.appendChild(nextButton("확인했어요", () => {
    setBuffOk(); refresh();
    // 한 줄 화면(휴대폰)에서는 결과가 아래에 있어서 결과로 내려 준다
    if (window.matchMedia("(max-width: 860px)").matches) document.querySelector("#page-spec .col.results").scrollIntoView({ block: "start" });
  }));

  // 스크린샷으로 채우면 스탯창 값 확인으로 넘어간다
  document.addEventListener("shot:result", e => { shot = e.detail.got; setStep(shot > 0 ? "stat" : "shot"); });
  // 칸을 고치면 남은 일을 다시 센다. 버프 칸을 바꾸면 확인한 것으로 본다
  const wrap = document.querySelector("#page-spec");
  // (칸을 고치면 주황 테두리를 지우는 쪽이 이 다음에 돌아서, 센 것은 한 박자 뒤에 고친다)
  const onEdit = e => { if (buffPanel.contains(e.target) && e.isTrusted) setBuffOk(); setTimeout(refresh); };
  wrap.addEventListener("input", onEdit);
  wrap.addEventListener("change", onEdit);
  $("reset").addEventListener("click", () => { shot = null; setTimeout(refresh); });

  setStep(hasSaved ? "stat" : "shot", false);
}
