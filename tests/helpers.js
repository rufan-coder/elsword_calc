// 테스트에서 같이 쓰는 기준 캐릭터와 버프 세팅.
// 기대값은 실투력 계산 시트의 화면 값에서 가져왔다 (README의 "검증" 참고).

import { readFileSync } from "node:fs";
import { CLASS } from "../js/data/classes.js";
import { ENCOURAGE } from "../js/data/buffs.js";

/** 소수 digits자리까지 같은지 */
export function near(actual, expected, digits = 4) {
  const tol = 0.5 * 10 ** -digits;
  if (Math.abs(actual - expected) > tol) throw new Error(`기대 ${expected} (±${tol}), 실제 ${actual}`);
}

// 격려: 비전의 원석 재사용 시간 감소 30% -> 쿨 66초, 지속 36초
export const ENC_UPTIME = (ENCOURAGE.baseDuration * 1.5) / (ENCOURAGE.baseCooldown * (1 - 1 / 3 - 0.30));

/** 시트 ver.2.21.4 Main 탭의 예시 캐릭터 (니샤 라비린스, 네블론 레이드) */
export const NISHA = {
  job: CLASS["니샤 라비린스"],
  resist: 0.30,
  win: { crit: 0.862, crit_dmg: 2.015, maxi: 0.6887, A: 131653, A_max: 179959, W: 48698, boss: 1.991, all_skill: 1.315, cho: 1.296, gang: 0.986 },
  // 온천 버프, 하의·신발 11강, 황색 2세트, 파티 크뎀 10%.
  // 시트 예시에는 화면에서 받지 않는 크뎀 곱연산 항목(각인석 1.275%, 마에스트로 헤일로 2%, 글리터의 훈장 0.5%)도 켜져 있어서
  // 시트 값과 맞추려고 여기서는 직접 넣는다
  setup: { town_crit: 0.05, town_maxi: 0.05, crit_mults: [0.13, 0.08], maxi_mults: [0.13, 0.08], cd_base_mults: [0.10, 0.01275, 0.02, 0.005], guild_boss: 0.025, enc_uptime: ENC_UPTIME },
};

/** 시트 ver.2.21.1 에 직접 입력해 확인한 캐릭터 (트윈즈 피카로, 네블론 레이드) */
export const PICARO = {
  job: CLASS["트윈즈 피카로"],
  resist: 0.30,
  win: { crit: 0.83, crit_dmg: 1.994, maxi: 0.651, A: 124172, A_max: 169072, W: 44020, boss: 1.90, gang: 0.995, cho: 1.295, share_gang: 5, share_cho: 95 },
  setup: { town_crit: 0.05, town_maxi: 0.05, crit_mults: [0.13, 0.08], maxi_mults: [0.13, 0.08], cd_base_mults: [0.10, 0.0106], guild_boss: 0.025, enc_uptime: ENC_UPTIME },
};

/** 저장소의 파일을 글자로 읽는다 (path 는 저장소 맨 위 기준). 윈도우의 git 은 줄바꿈을 CRLF로 꺼내므로 LF로 맞춰서, 줄 단위 검사가 어느 컴퓨터에서나 같게 한다 */
export const readText = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
