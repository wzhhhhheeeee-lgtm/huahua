import { XRAY_MIN_OVERLAP_AREA } from '../utils/constants'
import type { LevelData } from '../utils/types'

// Level 4: Enemy Stomp × Stitch × X-Ray (patrol stomp, moving lift, hidden spring & parry bonus)
export const level4: LevelData = {
  id: 4,
  name: '踩怪弹台',
  theme: 'mario',
  windowAssist: true,
  hint: '踩扁巡逻小怪借力起跳，拖工具窗铺绿桥！重叠两窗还可照出隐藏弹簧与粉色拍击球直通高台。',
  worldWidth: 1420,
  worldHeight: 720,
  spawn: { x: 64, y: 380 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 640, height: 540 },
    { id: 'tool', screenX: 740, screenY: 20, width: 560, height: 540 },
  ],
  checkpoint: { x: 760, y: 440 },
  checkpoints: [
    { x: 120, y: 440 },
    { x: 400, y: 440 },
    { x: 760, y: 440 },
    { x: 1120, y: 280 },
  ],
  key: { x: 1120, y: 245 },
  portal: { x: 1310, y: 210 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 500,
    gapRight: 700,
    bridgeY: 440,
    maxSeamGap: 32,
    platform: { x: 490, y: 440, w: 220, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 545, y: 315, w: 110, h: 18 },
  ],
  platforms: [
    { x: 40, y: 440, w: 200, h: 20 },
    { x: 290, y: 440, w: 210, h: 20 },
    { x: 290, y: 330, w: 120, h: 20 },
    { x: 700, y: 440, w: 170, h: 20 },
    { x: 960, y: 370, w: 110, h: 20 },
    { x: 1060, y: 280, w: 120, h: 20 },
    { x: 1240, y: 250, w: 140, h: 20 },
  ],
  movingPlatforms: [
    { x: 850, y: 410, w: 84, h: 18, endX: 850, endY: 290, periodTicks: 220, style: 'lift' },
  ],
  springs: [
    { x: 202, y: 424, w: 30, h: 16, vy: -15.5, dir: 'up' },
    { x: 455, y: 424, w: 28, h: 16, vy: -14.8, dir: 'up', hidden: true },
    { x: 1185, y: 264, w: 30, h: 16, vy: -13.5, dir: 'up' },
  ],
  parryOrbs: [
    { x: 600, y: 265, radius: 22, bounceVy: -12.8, hidden: true },
  ],
  enemies: [
    { x: 350, y: 420, patrolLeft: 300, patrolRight: 468, speed: 1.0, kind: 'goomba', respawn: true },
    { x: 785, y: 420, patrolLeft: 720, patrolRight: 840, speed: 1.0, kind: 'goomba', respawn: true },
  ],
  shards: [
    { x: 215, y: 270 },
    { x: 350, y: 290 },
    { x: 600, y: 380 },
    { x: 892, y: 250 },
    { x: 1120, y: 210 },
    { x: 1310, y: 170 },
  ],
}

// Level 5: Crumble Cloud Blocks × Wind Shield
export const level5: LevelData = {
  id: 5,
  name: '脆饼云桥',
  theme: 'mario',
  windowAssist: true,
  hint: '云块停留较久后才会坠落，用工具窗盖住风口挡风，同时叠窗照出隐藏加速带与木桶炮轻松飞跃！',
  worldWidth: 1380,
  worldHeight: 720,
  spawn: { x: 60, y: 390 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 700, height: 540 },
    { id: 'tool', screenX: 740, screenY: 160, width: 520, height: 420 },
  ],
  checkpoint: { x: 760, y: 430 },
  checkpoints: [
    { x: 105, y: 430 },
    { x: 368, y: 420 },
    { x: 760, y: 430 },
    { x: 1090, y: 260 },
  ],
  key: { x: 1090, y: 220 },
  portal: { x: 1265, y: 290 },
  minWindowWidth: 300,
  wind: {
    zones: [{
      x: 240, y: 240, w: 500, h: 240, dirX: -1, strength: 4.8,
      vent: { x: 730, y: 310, w: 22, h: 90 },
    }],
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 865, y: 280, w: 96, h: 18 },
  ],
  platforms: [
    { x: 30, y: 430, w: 150, h: 20 },
    { x: 344, y: 420, w: 48, h: 18 },
    { x: 504, y: 415, w: 48, h: 18 },
    { x: 700, y: 430, w: 140, h: 20 },
    { x: 1020, y: 260, w: 140, h: 20 },
    { x: 1200, y: 330, w: 140, h: 20 },
  ],
  crumblePlatforms: [
    { x: 240, y: 420, w: 96, h: 18, holdTicks: 62, respawnTicks: 90 },
    { x: 400, y: 405, w: 96, h: 18, holdTicks: 62, respawnTicks: 90 },
    { x: 560, y: 415, w: 96, h: 18, holdTicks: 62, respawnTicks: 90 },
    { x: 900, y: 380, w: 90, h: 18, holdTicks: 62, respawnTicks: 90 },
  ],
  springs: [
    { x: 802, y: 414, w: 30, h: 16, vy: -16.5, dir: 'up' },
    { x: 960, y: 364, w: 28, h: 16, vy: -15.5, dir: 'up' },
    { x: 136, y: 414, w: 28, h: 16, vy: -14.2, dir: 'up', hidden: true },
  ],
  boostPads: [
    { x: 720, y: 418, w: 68, h: 12, dirX: 1, speed: 9.2, durationTicks: 24, hidden: true },
  ],
  parryOrbs: [
    { x: 448, y: 330, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  enemies: [
    { x: 1070, y: 240, patrolLeft: 1026, patrolRight: 1130, speed: 0.9, kind: 'goomba', respawn: true },
  ],
  shards: [
    { x: 288, y: 360 },
    { x: 448, y: 340 },
    { x: 608, y: 350 },
    { x: 820, y: 240 },
    { x: 1090, y: 175 },
    { x: 1265, y: 245 },
  ],
}
