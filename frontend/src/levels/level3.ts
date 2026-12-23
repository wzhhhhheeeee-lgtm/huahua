import {
  LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  LOOP_FOUNTAIN_SPEED,
  LOOP_MIN_HORIZONTAL_OVERLAP,
  LOOP_TRIGGER_PADDING,
  XRAY_MIN_OVERLAP_AREA,
} from '../utils/constants'
import type { LevelData } from '../utils/types'

export const level3: LevelData = {
  id: 3,
  name: '星井喷泉',
  windowAssist: true,
  hint: '叠窗照出高空台阶拿钥匙，再把工具窗贴到主窗正下方接通星泉！右翼新增鼓点台、脆饼云块、激光、隐藏粉球与木桶炮游乐场。',
  worldWidth: 1420,
  worldHeight: 1040,
  spawn: { x: 70, y: 340 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 0, width: 780, height: 465 },
    { id: 'tool', screenX: 800, screenY: 150, width: 310, height: 290 },
  ],
  checkpoint: { x: 638, y: 361 },
  checkpoints: [
    { x: 96, y: 404 },
    { x: 402, y: 391 },
    { x: 638, y: 361 },
    { x: 910, y: 360 },
  ],
  key: { x: 665, y: 331 },
  portal: { x: 744, y: 106 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 220, y: 363, w: 72, h: 20 },
    { x: 510, y: 332, w: 67, h: 20 },
    { x: 640, y: 66, w: 70, h: 20 },
  ],
  shards: [
    { x: 744, y: 340 },
    { x: 752, y: 400 },
    { x: 736, y: 450 },
    { x: 700, y: 20 },
    { x: 676, y: 40 },
    { x: 820, y: 60 },
    { x: 920, y: 315 },
    { x: 1065, y: 220 },
    { x: 1215, y: 175 },
    { x: 1320, y: 190 },
  ],
  platforms: [
    { x: 38, y: 404, w: 117, h: 20 },
    { x: 367, y: 391, w: 71, h: 20 },
    { x: 630, y: 361, w: 68, h: 20 },
    // Right Starwell Playground (beat blocks + crumble + parry + barrel cannon)
    { x: 840, y: 360, w: 140, h: 20 },
    { x: 1100, y: 360, w: 140, h: 20 },
    { x: 1255, y: 235, w: 130, h: 20 },
  ],
  crumblePlatforms: [
    { x: 995, y: 360, w: 92, h: 18, holdTicks: 62, respawnTicks: 90 },
  ],
  beatPlatforms: [
    { x: 910, y: 265, w: 86, h: 18, group: 0, periodTicks: 135 },
    { x: 1045, y: 230, w: 86, h: 18, group: 1, periodTicks: 135 },
  ],
  springs: [
    { x: 848, y: 344, w: 28, h: 16, vy: -14.2, dir: 'up' },
    { x: 1190, y: 344, w: 28, h: 16, vy: -15.5, dir: 'up' },
  ],
  boostPads: [
    { x: 1110, y: 348, w: 64, h: 12, dirX: 1, speed: 9.2, durationTicks: 22 },
  ],
  parryOrbs: [
    { x: 1195, y: 205, radius: 22, bounceVy: -12.8, hidden: true },
  ],
  barrels: [
    { x: 1320, y: 175, angleDeg: -162, power: 14.8, autoFireTicks: 50, hidden: true },
  ],
  hazards: [
    { kind: 'laser', x: 960, y: 225, w: 18, h: 135, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 40 },
    { kind: 'spikes', x: 1265, y: 219, w: 46, h: 16, dir: 'up', pogoable: true },
  ],
  enemies: [
    { x: 915, y: 340, patrolLeft: 878, patrolRight: 960, speed: 0.9, kind: 'drone', respawn: true },
  ],
  loop: {
    triggerPadding: LOOP_TRIGGER_PADDING,
    minHorizontalOverlap: LOOP_MIN_HORIZONTAL_OVERLAP,
    fountainSpeed: LOOP_FOUNTAIN_SPEED,
    fountainColumnHalfWidth: LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  },
}
