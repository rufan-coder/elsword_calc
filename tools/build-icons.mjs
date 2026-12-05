// 장비 리포트 스크린샷으로 아이콘 기준표(js/data/icons.js)를 만든다. 개발할 때만 쓰는 도구다.
//
//   node tools/build-icons.mjs <스크린샷 폴더>
//
// 스크린샷 폴더에는 tools/icon-labels.json 의 file 이름대로 리포트 스크린샷(PNG)이 있어야 한다.
// 스크린샷은 리포트의 folder(없으면 캐릭터 이름) 폴더에서 먼저 찾고(<스크린샷 폴더>/엘소드/엘소드_얼상.png), 없으면 스크린샷 폴더 바로 아래에서 찾는다.
// 일반 악세는 캐릭터와 상관없이 아이콘이 같아서 "공용" 폴더에 둔다 (folder: "공용").
// 레어 아바타·무기 아바타·한 벌은 캐릭터마다 아이콘 그림이 달라서 캐릭터별 리포트를 넣는다. 리포트의 character 가 없으면 맨 위 character.
// 폴더에 없는 스크린샷은 지금 js/data/icons.js 의 줄을 그대로 둔다 (새 아이템 스크린샷만 넣고 돌려도 된다).
// 리포트마다 icon(아이콘 크기)·pitch(줄 간격)를 따로 줄 수 있고, 한 장에 여러 부위가 섞였으면 names 에 [묶음, 부위, 이름]을 적는다.
// 캐릭터 창처럼 칸이 흩어진 스크린샷은 names 대신 cells 에 [묶음, 부위, 이름, x, y, 크기]를 적는다 (크기는 js/ocr/equip-window.js 의 칸 크기).
// 스크린샷은 저장소에 올리지 않는다. 저장소에는 아이콘을 줄인 특징값(숫자)만 들어간다.
// 라벨의 이름은 게임 화면에 보이는 그대로 적고, 시트 데이터의 이름으로 잇는 건 이 도구가 한다.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { readPng } from "./png.mjs";
import { iconFeature, encodeFeature, KEEP_BACKGROUND } from "../js/ocr/icons.js";
import { matchItemName, normalizeItemName } from "../js/ocr/item-names.js";
import { ACCESSORIES, NEW_ACCESSORIES, ARMOR_AVATARS, WEAPON_AVATARS, OUTFITS, ATMA } from "../js/data/accessories.js";
import { ICONS } from "../js/data/icons.js";

const folder = process.argv[2];
if (!folder) { console.error("사용법: node tools/build-icons.mjs <스크린샷 폴더>"); process.exit(1); }
const labels = JSON.parse(readFileSync(new URL("./icon-labels.json", import.meta.url), "utf8"));
const ALL_ACC = [...ACCESSORIES, ...NEW_ACCESSORIES];
const ATMA_RE = /^(장엄한|찬란한|정제된) 연화세계 정령왕의 (제삼안|영락|팔찌|목 장식|만다라) - (\S+)의 (아트마|니르바나)$/;

/** 화면 이름 -> [데이터 이름, 아트마 속성] */
function resolveName(group, slot, display) {
  const name = normalizeItemName(display);
  if (group === "avatar" || group === "normal") {
    const a = name.match(ATMA_RE);
    if (a) {
      const [, word, piece, element, kind] = a, grade = ATMA.gradeWords[word];
      const id = piece === "만다라"
        ? `장엄한 연화세계 정령왕의 만다라 - OO의 ${kind}(${grade}, ${kind === "니르바나" ? "100강배" : "강배x"})`
        : `찬란한 연화세계 정령왕의 ${piece} - OO의 아트마`;
      if (!ALL_ACC.some(x => x.name === id)) throw new Error(`아트마 악세를 데이터에서 못 찾음: ${display} -> ${id}`);
      return [id, element];
    }
    const cands = ALL_ACC.filter(x => x.slot === slot && x.layer === group).map(x => x.name);
    const m = matchItemName(name, cands);
    if (!m) throw new Error(`데이터에서 못 찾음: [${group} ${slot}] ${display}`);
    return [m.name];
  }
  if (group === "armor") {
    // "세트 이름 + 부위". 헤어 칸은 헤어·가면·래빗 햇처럼 이름이 여러 가지라, 세트 이름으로 찾고 세트 이름만 쓴다
    const set = Object.keys(ARMOR_AVATARS).filter(s => name.startsWith(s + " ")).sort((a, b) => b.length - a.length)[0];
    if (!set) throw new Error(`레어 아바타 세트를 못 찾음: ${display}`);
    return [set];
  }
  if (group === "wavatar") {
    const set = name.replace(/\s+\S+$/, ""), w = WEAPON_AVATARS.find(x => x.set === set + " 무악");
    if (!w) throw new Error(`무기 아바타를 못 찾음: ${display}`);
    return [w.name];
  }
  if (group === "outfit") {
    const m = matchItemName(name, OUTFITS.map(o => o.name));
    if (!m) throw new Error(`한 벌 아바타를 못 찾음: ${display}`);
    return [m.name];
  }
  throw new Error(`모르는 묶음: ${group}`);
}

const rows = [];
const has = (group, slot, id, f) => rows.some(x => x[0] === group && x[1] === slot && x[2] === id && x[3] === f);
let kept = 0, missing = 0;
const used = new Set();   // 그대로 둔 지금 기준표의 줄 (번호)
for (const r of labels.reports) {
  const path = [join(folder, r.folder || r.character || labels.character, r.file), join(folder, r.file)].find(p => existsSync(p)), img = path ? readPng(path) : null;
  const icon = r.icon || labels.icon, pitch = r.pitch || labels.pitch;
  if (!img) missing++;
  const list = r.cells
    ? r.cells.map(([g, s, n, x, y, size]) => ({ entry: [g, s, n], box: { x, y, w: size, h: size } }))
    : r.names.map((entry, i) => ({ entry, box: { x: r.first[0], y: r.first[1] + pitch * i, w: icon, h: icon } }));
  list.forEach(({ entry, box }) => {
    if (entry == null || (Array.isArray(entry) && entry[2] == null)) return;   // 데이터에 없는(뺀) 아이템의 줄
    const [group, rawSlot, display] = Array.isArray(entry) ? entry : [r.group, r.slot, entry];
    const slot = rawSlot === "ring2" ? "ring" : rawSlot;
    const [id, element] = resolveName(group, slot, display);
    // 속성은 계산기에서 쓰는 것(ATMA.elements)만 적는다. 쓰지 않는 속성의 아이콘은 아트마 악세인지만 알아본다
    const el = element && ATMA.elements.includes(element) ? element : undefined;
    if (!img) {   // 스크린샷이 없으면 지금 기준표에서 이 줄에 맞는 것을 차례대로 하나씩 그대로 둔다
      const k = ICONS.findIndex((old, j) => !used.has(j) && old[0] === group && old[1] === slot && old[2] === id && old[4] === el && !has(group, slot, id, old[3]));
      if (k >= 0) { used.add(k); rows.push(ICONS[k]); kept++; }
      return;
    }
    const f = encodeFeature(iconFeature(img.data, img.width, box, { keepBackground: KEEP_BACKGROUND.has(group) }));
    if (has(group, slot, id, f)) return;   // 같은 그림이 두 번 (반지 두 칸 등)
    rows.push(el ? [group, slot, id, f, el] : [group, slot, id, f]);
  });
}

const characters = [...new Set(labels.reports.map(r => r.character || labels.character))];
const out = `// 자동으로 만든 파일이다 (node tools/build-icons.mjs). 직접 고치지 말고 tools/icon-labels.json 을 고쳐 다시 만든다.
//
// 아이템 아이콘 기준표. 게임의 모험가 장비 리포트(${characters.join(", ")}) 스크린샷에서 아이콘을 잘라 특징값으로 바꾼 것이다 (js/ocr/icons.js).
// 같은 아이템이 캐릭터마다 그림이 다르면 줄이 여러 개다 (가장 닮은 줄로 맞춘다).
// 한 줄: [묶음, 부위, 데이터 이름, 특징값(base64), 아트마 속성]
//   묶음 avatar(아바타 악세) | normal(일반 악세) | armor(레어 아바타, 이름 = 세트) | wavatar(무기 아바타) | outfit(한 벌 아바타)

export const ICON_CHARACTERS = ${JSON.stringify(characters)};
export const ICONS = [
${rows.map(r => "  " + JSON.stringify(r)).join(",\n")},
];
`;
writeFileSync(new URL("../js/data/icons.js", import.meta.url), out);
console.log(`아이콘 ${rows.length}개 -> js/data/icons.js` + (missing ? ` (스크린샷이 없는 리포트 ${missing}개는 지금 줄 ${kept}개를 그대로 둠)` : ""));
