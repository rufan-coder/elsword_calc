// 스펙 계산 입력 단계 탭: 1 스크린샷 · 2 스탯창 값 · 3 버프 세팅 중 하나씩 보여 준다 (index.html 의 #steps).
//
// 탭마다 남은 일을 적는다: 스크린샷은 읽은 칸 수, 스탯창 값은 확인할 칸(주황 테두리)과 비어 있는 직접 입력 칸,
// 버프 세팅은 "확인했어요"를 누르거나 값을 바꾸기 전까지 "확인 필요".
// 스크린샷으로 스탯을 채우면(screenshot-view.js 의 "shot:result") 스탯창 값 탭으로 넘어간다.

import { $ } from "./dom.js";

const STEPS = ["shot", "stat", "buff"];
const DIRECT = ["W", "share_cho"];               // 스크린샷에 없어서 직접 넣는 칸
const BUFF_OK_KEY = "elsword-buff-checked";      // 버프 세팅을 확인했는지 (이 브라우저)
let step = "shot", shot = null;                  // shot: 마지막 스크린샷에서 채운 칸 수 (못 읽었으면 0)

const panel = key => $(`step-${key}`);
const buffOk = () => { try { return localStorage.getItem(BUFF_OK_KEY) === "1"; } catch (e) { return false; } };
function setBuffOk() { try { localStorage.setItem(BUFF_OK_KEY, "1"); } catch (e) { /* 저장이 막힌 환경 */ } }

/** 탭 아래 작은 글씨: [글, "ok" | "need" | ""] */
function stepStatus(key) {
  if (key === "shot") return shot == null ? ["자동으로 채워요", ""] : shot > 0 ? [`✓ ${shot}칸 읽음`, "ok"] : ["못 읽었어요", "need"];
  if (key === "stat") {
    const check = panel("stat").querySelectorAll("input.check").length, direct = DIRECT.filter(id => $(id).value === "").length;
    const parts = [check ? `확인 ${check}` : "", direct ? `직접 입력 ${direct}` : ""].filter(Boolean);
    return parts.length ? [parts.join(" · "), "need"] : ["✓ 확인 끝", "ok"];
  }
  return buffOk() ? ["✓ 확인함", "ok"] : ["확인 필요", "need"];
}

function refresh() {
  for (const key of STEPS) {
    const b = $(`steptab-${key}`), small = b.querySelector("small"), [text, cls] = stepStatus(key);
    b.setAttribute("aria-selected", key === step);
    small.textContent = text; small.className = cls;
    panel(key).hidden = key !== step;
  }
}

function setStep(key, scroll = true) {
  step = STEPS.includes(key) ? key : "shot";
  refresh();
  // 탭 줄이 화면 위로 지나가 있으면 새 단계의 처음이 보이게 올린다
  const bar = $("steps");
  if (scroll && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" });
}

/** 저장된 값이 있으면(다시 온 사람) 스탯창 값부터, 처음이면 스크린샷부터 */
export function initSteps(hasSaved) {
  $("steps").addEventListener("click", e => { const b = e.target.closest("button[data-step]"); if (b) setStep(b.dataset.step); });
  for (const b of document.querySelectorAll("#page-spec button[data-next]")) b.addEventListener("click", () => setStep(b.dataset.next));
  $("buff-ok").addEventListener("click", () => {
    setBuffOk(); refresh();
    // 한 줄 화면(휴대폰)에서는 결과가 아래에 있어서 결과로 내려 준다
    if (window.matchMedia("(max-width: 860px)").matches) document.querySelector("#page-spec .col.results").scrollIntoView({ block: "start" });
  });

  // 스크린샷으로 채우면 스탯창 값 확인으로 넘어간다 (못 읽었으면 스크린샷 탭에서 안내를 본다)
  document.addEventListener("shot:result", e => { shot = e.detail.got; setStep(shot > 0 ? "stat" : "shot"); });
  // 칸을 고치면 남은 일을 다시 센다. 버프 칸을 사람이 바꾸면 확인한 것으로 본다
  // (칸을 고치면 주황 테두리를 지우는 쪽이 이 다음에 돌아서, 센 것은 한 박자 뒤에 고친다)
  const onEdit = e => { if (panel("buff").contains(e.target) && e.isTrusted) setBuffOk(); setTimeout(refresh); };
  $("page-spec").addEventListener("input", onEdit);
  $("page-spec").addEventListener("change", onEdit);
  $("reset").addEventListener("click", () => { shot = null; setTimeout(refresh); });

  setStep(hasSaved ? "stat" : "shot", false);
}
