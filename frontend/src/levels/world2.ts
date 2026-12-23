import {
  LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  LOOP_FOUNTAIN_SPEED,
  LOOP_MIN_HORIZONTAL_OVERLAP,
  LOOP_TRIGGER_PADDING,
  XRAY_MIN_OVERLAP_AREA,
} from '../utils/constants'
import type { LevelData } from '../utils/types'

// Level 6: Speed Boost × Stitch (Boost pad over stitched gap + upper/lower routes)
export const level6: LevelData = {
  id: 6,
  name: '疾风加速',
  theme: 'sonic',
  windowAssist: true,
  hint: '踩加速带冲过绿桥！叠窗可显影高路隐藏加速带与粉色拍击球，上路弹簧多光尘，下路稳妥过关。',
  worldWidth: 1520,
  worldHeight: 720,
  spawn: { x: 56, y: 420 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 650, height: 540 },
    { id: 'tool', screenX: 760, screenY: 20, width: 600, height: 540 },
  ],
  checkpoint: { x: 900, y: 460 },
  checkpoints: [
    { x: 100, y: 460 },
    { x: 420, y: 460 },
    { x: 900, y: 460 },
    { x: 1160, y: 460 },
  ],
  key: { x: 1180, y: 215 },
  portal: { x: 1410, y: 410 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 500,
    gapRight: 780,
    bridgeY: 460,
    maxSeamGap: 32,
    platform: { x: 490, y: 460, w: 300, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 590, y: 270, w: 120, h: 18 },
  ],
  platforms: [
    { x: 30, y: 460, w: 470, h: 20 },
    { x: 780, y: 460, w: 220, h: 20 },
    { x: 1080, y: 460, w: 180, h: 20 },
    { x: 1320, y: 450, w: 160, h: 20 },
    // Upper speed-boost route
    { x: 360, y: 290, w: 210, h: 18 },
    { x: 740, y: 260, w: 200, h: 18 },
    { x: 1060, y: 255, w: 210, h: 18 },
  ],
  boostPads: [
    { x: 160, y: 448, w: 72, h: 12, dirX: 1, speed: 9.8, durationTicks: 30 },
    { x: 400, y: 278, w: 68, h: 12, dirX: 1, speed: 10.2, durationTicks: 30 },
    { x: 780, y: 248, w: 68, h: 12, dirX: 1, speed: 9.8, durationTicks: 26, hidden: true },
  ],
  parryOrbs: [
    { x: 1015, y: 245, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  springs: [
    { x: 310, y: 444, w: 32, h: 16, vy: -16.8, dir: 'up' },
    { x: 960, y: 444, w: 32, h: 16, vy: -17.5, dir: 'up' },
  ],
  enemies: [
    { x: 1150, y: 440, patrolLeft: 1090, patrolRight: 1230, speed: 1.1, kind: 'drone', respawn: true },
  ],
  shards: [
    { x: 430, y: 245 },
    { x: 520, y: 245 },
    { x: 640, y: 220 },
    { x: 840, y: 215 },
    { x: 1120, y: 210 },
    { x: 1230, y: 210 },
    { x: 640, y: 410 },
  ],
}

// Level 7: Angled Springs × Wind Shield
export const level7: LevelData = {
  id: 7,
  name: '弹簧高架',
  theme: 'sonic',
  windowAssist: true,
  hint: '用工具窗盖住风口避免斜向弹簧吹偏，叠窗还能照出隐藏跳台与加速弹射弹簧！',
  worldWidth: 1420,
  worldHeight: 740,
  spawn: { x: 60, y: 470 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 700, height: 560 },
    { id: 'tool', screenX: 740, screenY: 60, width: 520, height: 480 },
  ],
  checkpoint: { x: 740, y: 390 },
  checkpoints: [
    { x: 110, y: 510 },
    { x: 375, y: 470 },
    { x: 740, y: 390 },
    { x: 1030, y: 210 },
  ],
  key: { x: 1030, y: 170 },
  portal: { x: 1300, y: 230 },
  minWindowWidth: 300,
  wind: {
    zones: [{
      x: 240, y: 170, w: 460, h: 250, dirX: -1, strength: 4.5,
      vent: { x: 690, y: 240, w: 22, h: 90 },
    }],
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 495, y: 310, w: 110, h: 18 },
  ],
  platforms: [
    { x: 40, y: 510, w: 170, h: 20 },
    { x: 320, y: 470, w: 110, h: 20 },
    { x: 660, y: 390, w: 160, h: 20 },
    { x: 960, y: 210, w: 140, h: 20 },
    { x: 1220, y: 270, w: 150, h: 20 },
  ],
  springs: [
    { x: 164, y: 494, w: 32, h: 16, vy: -14.2, vx: 8.8, dir: 'up_right' },
    { x: 386, y: 454, w: 32, h: 16, vy: -15.2, vx: 9.2, dir: 'up_right' },
    { x: 774, y: 374, w: 32, h: 16, vy: -16.8, dir: 'up' },
    { x: 535, y: 294, w: 28, h: 16, vy: -13.8, vx: 8.2, dir: 'up_right', hidden: true },
    { x: 1068, y: 194, w: 30, h: 16, vy: -12, vx: 8.2, dir: 'up_right' },
  ],
  parryOrbs: [
    { x: 900, y: 250, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  enemies: [
    { x: 710, y: 370, patrolLeft: 666, patrolRight: 750, speed: 0.9, kind: 'beetle', respawn: true },
  ],
  shards: [
    { x: 265, y: 365 },
    { x: 520, y: 290 },
    { x: 870, y: 220 },
    { x: 1030, y: 130 },
    { x: 1165, y: 155 },
    { x: 1300, y: 190 },
  ],
}

// Level 8: Branching Routes × X-Ray Hidden Speedway
export const level8: LevelData = {
  id: 8,
  name: '双轨疾驰',
  theme: 'sonic',
  windowAssist: true,
  hint: '叠窗照出高处隐藏加速跑道，下层也可贴窗拼出安全绿桥！双线均有多处重生点。',
  worldWidth: 1460,
  worldHeight: 720,
  spawn: { x: 60, y: 450 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 760, height: 540 },
    { id: 'tool', screenX: 780, screenY: 80, width: 520, height: 420 },
  ],
  checkpoint: { x: 740, y: 490 },
  checkpoints: [
    { x: 110, y: 490 },
    { x: 429, y: 475 },
    { x: 740, y: 490 },
    { x: 1110, y: 230 },
  ],
  key: { x: 1110, y: 190 },
  portal: { x: 1340, y: 340 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  stitch: {
    gapLeft: 458,
    gapRight: 660,
    bridgeY: 490,
    maxSeamGap: 32,
    platform: { x: 448, y: 490, w: 222, h: 20 },
  },
  hiddenPlatforms: [
    { x: 280, y: 250, w: 180, h: 18 },
    { x: 560, y: 240, w: 180, h: 18 },
    { x: 860, y: 230, w: 160, h: 18 },
  ],
  platforms: [
    { x: 40, y: 490, w: 180, h: 20 },
    { x: 400, y: 475, w: 58, h: 18 },
    { x: 660, y: 490, w: 170, h: 20 },
    { x: 1040, y: 230, w: 140, h: 20 },
    { x: 1260, y: 380, w: 160, h: 20 },
  ],
  crumblePlatforms: [
    { x: 290, y: 470, w: 96, h: 18, holdTicks: 60, respawnTicks: 90 },
    { x: 470, y: 470, w: 96, h: 18, holdTicks: 60, respawnTicks: 90 },
    { x: 880, y: 440, w: 96, h: 18, holdTicks: 60, respawnTicks: 90 },
  ],
  boostPads: [
    { x: 310, y: 238, w: 66, h: 12, dirX: 1, speed: 9.8, durationTicks: 26, hidden: true },
    { x: 600, y: 228, w: 66, h: 12, dirX: 1, speed: 9.8, durationTicks: 26, hidden: true },
  ],
  springs: [
    { x: 160, y: 474, w: 32, h: 16, vy: -17.8, dir: 'up' },
    { x: 780, y: 474, w: 32, h: 16, vy: -17.8, dir: 'up' },
    { x: 930, y: 424, w: 30, h: 16, vy: -16.8, dir: 'up' },
  ],
  enemies: [
    { x: 710, y: 470, patrolLeft: 668, patrolRight: 760, speed: 1.0, kind: 'drone', respawn: true },
  ],
  shards: [
    { x: 360, y: 200 },
    { x: 640, y: 190 },
    { x: 940, y: 185 },
    { x: 1110, y: 150 },
    { x: 340, y: 420 },
    { x: 520, y: 420 },
  ],
}

// Level 9: Boost Pad × Water Tank Squeeze
export const level9: LevelData = {
  id: 9,
  name: '潮汐滑道',
  theme: 'tidal',
  windowAssist: true,
  hint: '挤高水面跃上高台，再放水降到蓝线以下，叠窗显影隐藏加速台冲向钥匙！',
  worldWidth: 1280,
  worldHeight: 700,
  spawn: { x: 100, y: 360 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 10, width: 660, height: 580 },
    { id: 'tool', screenX: 700, screenY: 220, width: 420, height: 380 },
  ],
  checkpoint: { x: 140, y: 200 },
  checkpoints: [
    { x: 140, y: 200 },
    { x: 810, y: 250 },
    { x: 950, y: 220 },
  ],
  key: { x: 930, y: 180 },
  portal: { x: 1140, y: 250 },
  minWindowWidth: 200,
  pool: { x: 30, y: 140, w: 380, h: 420, area: 48_000, pistonY: 500, baseFluidWidth: 380 },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA, minWaterSurfaceY: 320 },
  hiddenPlatforms: [
    { x: 290, y: 195, w: 120, h: 18 },
    { x: 520, y: 215, w: 140, h: 18 },
  ],
  platforms: [
    { x: 50, y: 200, w: 150, h: 20 },
    { x: 750, y: 250, w: 120, h: 20 },
    { x: 890, y: 220, w: 120, h: 20 },
    { x: 1070, y: 290, w: 150, h: 20 },
  ],
  boostPads: [
    { x: 540, y: 203, w: 72, h: 12, dirX: 1, speed: 9.8, durationTicks: 24, hidden: true },
  ],
  barrels: [
    { x: 960, y: 170, angleDeg: -12, power: 11.8, autoFireTicks: 50, hidden: true },
  ],
  springs: [
    { x: 826, y: 234, w: 30, h: 16, vy: -12.5, dir: 'up' },
  ],
  shards: [
    { x: 160, y: 125 },
    { x: 350, y: 145 },
    { x: 580, y: 165 },
    { x: 810, y: 180 },
    { x: 930, y: 135 },
    { x: 1140, y: 200 },
  ],
}

// Level 10: World 2 Finale — Speed Boost × Star Fountain
export const level10: LevelData = {
  id: 10,
  name: '疾驰星门',
  theme: 'sonic',
  windowAssist: true,
  hint: '加速连跳越过无人机，叠窗可照出隐藏弹簧与粉球捷径！拿到钥匙后贴窗至主窗底边接通星泉。',
  worldWidth: 1380,
  worldHeight: 1000,
  spawn: { x: 60, y: 390 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 0, width: 820, height: 480 },
    { id: 'tool', screenX: 840, screenY: 160, width: 340, height: 300 },
  ],
  checkpoint: { x: 620, y: 400 },
  checkpoints: [
    { x: 120, y: 430 },
    { x: 400, y: 420 },
    { x: 620, y: 400 },
  ],
  key: { x: 680, y: 365 },
  portal: { x: 740, y: 108 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 480, y: 315, w: 96, h: 18 },
  ],
  loop: {
    triggerPadding: LOOP_TRIGGER_PADDING,
    minHorizontalOverlap: LOOP_MIN_HORIZONTAL_OVERLAP,
    fountainSpeed: LOOP_FOUNTAIN_SPEED,
    fountainColumnHalfWidth: LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  },
  platforms: [
    { x: 30, y: 430, w: 230, h: 20 },
    { x: 340, y: 420, w: 120, h: 20 },
    { x: 570, y: 400, w: 170, h: 20 },
  ],
  boostPads: [
    { x: 90, y: 418, w: 72, h: 12, dirX: 1, speed: 9.8, durationTicks: 24 },
  ],
  springs: [
    { x: 420, y: 404, w: 30, h: 16, vy: -14, vx: 8, dir: 'up_right' },
    { x: 225, y: 414, w: 28, h: 16, vy: -14.8, dir: 'up', hidden: true },
  ],
  parryOrbs: [
    { x: 515, y: 350, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  enemies: [
    { x: 380, y: 400, patrolLeft: 344, patrolRight: 405, speed: 0.9, kind: 'drone', respawn: true },
  ],
  shards: [
    { x: 295, y: 350 },
    { x: 500, y: 300 },
    { x: 740, y: 315 },
    { x: 740, y: 245 },
    { x: 740, y: 180 },
    { x: 660, y: 150 },
  ],
}
