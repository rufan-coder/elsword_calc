// "업데이트" 메뉴: 버전별 업데이트 내역 (js/data/updates.js). 최근 몇 개만 펼쳐 두고 나머지는 접어 둔다.

import { $, esc } from "./dom.js";
import { UPDATES } from "../data/updates.js";

const OPEN = 8;   // 처음부터 펼쳐 보이는 버전 수

const entry = u => `<div class="upd"><div class="upd-head"><b>${esc(u.ver)}</b><span>${esc(u.date)}</span></div>` +
  `<ul>${u.items.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div>`;

export function renderUpdates() {
  const rest = UPDATES.slice(OPEN);
  $("update-list").innerHTML = UPDATES.slice(0, OPEN).map(entry).join("") +
    (rest.length ? `<details class="upd-more"><summary>이전 업데이트 ${rest.length}개 더 보기</summary>${rest.map(entry).join("")}</details>` : "");
}
