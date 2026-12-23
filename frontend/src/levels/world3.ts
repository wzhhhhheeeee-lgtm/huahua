import {
  LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  LOOP_FOUNTAIN_SPEED,
  LOOP_MIN_HORIZONTAL_OVERLAP,
  LOOP_TRIGGER_PADDING,
  XRAY_MIN_OVERLAP_AREA,
} from '../utils/constants'
import type { LevelData } from '../utils/types'

// Level 11: Pink Parry Orb × X-Ray × Wind Shield
export const level11: LevelData = {
  id: 11,
  name: '粉球连拍',
  theme: 'cuphead',
  windowAssist: true,
  hint: '叠窗可照出隐藏粉球与补给台，后半段需用工具窗挡住横风！失误也可借窗底气垫弹起。',
  worldWidth: 1440,
  worldHeight: 720,
  spawn: { x: 64, y: 400 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 760, height: 540 },
    { id: 'tool', screenX: 780, screenY: 20, width: 520, height: 520 },
  ],
  checkpoint: { x: 720, y: 440 },
  checkpoints: [
    { x: 120, y: 440 },
    { x: 460, y: 410 },
    { x: 720, y: 440 },
    { x: 1090, y: 265 },
  ],
  key: { x: 1090, y: 225 },
  portal: { x: 1320, y: 300 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  wind: {
    zones: [{
      x: 780, y: 180, w: 280, h: 250, dirX: -1, strength: 4.2,
      vent: { x: 1045, y: 270, w: 22, h: 86 },
    }],
  },
  hiddenPlatforms: [
    { x: 250, y: 440, w: 96, h: 18 },
  ],
  platforms: [
    { x: 40, y: 440, w: 160, h: 20 },
    { x: 430, y: 410, w: 60, h: 18 },
    { x: 640, y: 440, w: 160, h: 20 },
    { x: 1020, y: 265, w: 140, h: 20 },
    { x: 1240, y: 340, w: 160, h: 20 },
  ],
  parryOrbs: [
    { x: 270, y: 375, radius: 22, bounceVy: -13.2 },
    { x: 390, y: 340, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 515, y: 365, radius: 22, bounceVy: -13.2 },
    { x: 860, y: 350, radius: 22, bounceVy: -13.8 },
    { x: 965, y: 280, radius: 22, bounceVy: -13.8, hidden: true },
  ],
  shards: [
    { x: 270, y: 305 },
    { x: 390, y: 270 },
    { x: 515, y: 295 },
    { x: 860, y: 275 },
    { x: 965, y: 205 },
    { x: 1320, y: 260 },
  ],
}

// Level 12: Telegraphed Lasers × Stitch Bridge
export const level12: LevelData = {
  id: 12,
  name: '激光剧场',
  theme: 'cuphead',
  windowAssist: true,
  hint: '把工具窗移到激光上就能开启 0.5× 慢速透镜！看好节奏穿过光幕并贴窗铺通绿桥。',
  worldWidth: 1420,
  worldHeight: 720,
  spawn: { x: 60, y: 400 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 640, height: 540 },
    { id: 'tool', screenX: 740, screenY: 20, width: 560, height: 540 },
  ],
  checkpoint: { x: 820, y: 440 },
  checkpoints: [
    { x: 120, y: 440 },
    { x: 340, y: 440 },
    { x: 820, y: 440 },
    { x: 1090, y: 380 },
  ],
  key: { x: 1120, y: 330 },
  portal: { x: 1310, y: 275 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 500,
    gapRight: 730,
    bridgeY: 440,
    maxSeamGap: 32,
    platform: { x: 490, y: 440, w: 250, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 915, y: 390, w: 96, h: 18 },
  ],
  platforms: [
    { x: 40, y: 440, w: 460, h: 20 },
    { x: 730, y: 440, w: 200, h: 20 },
    { x: 990, y: 380, w: 190, h: 20 },
    { x: 1240, y: 315, w: 140, h: 20 },
  ],
  hazards: [
    { kind: 'laser', x: 250, y: 240, w: 22, h: 200, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 0 },
    { kind: 'laser', x: 410, y: 240, w: 22, h: 200, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 95 },
    { kind: 'laser', x: 615, y: 260, w: 22, h: 180, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 45 },
    { kind: 'laser', x: 1050, y: 210, w: 22, h: 170, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 20 },
  ],
  parryOrbs: [
    { x: 950, y: 355, radius: 22, bounceVy: -12.5, hidden: true },
  ],
  springs: [
    { x: 870, y: 424, w: 28, h: 16, vy: -14.2, dir: 'up', hidden: true },
  ],
  shards: [
    { x: 260, y: 360 },
    { x: 420, y: 360 },
    { x: 626, y: 375 },
    { x: 1060, y: 295 },
    { x: 1310, y: 235 },
  ],
}

// Level 13: Hidden Parry Orbs × X-Ray
export const level13: LevelData = {
  id: 13,
  name: '透视彩弹',
  theme: 'cuphead',
  windowAssist: true,
  hint: '粉球在两窗重叠区显影，工具窗还能减慢激光并挡住高空横风！结尾藏有暗炮直飞终点。',
  worldWidth: 1400,
  worldHeight: 720,
  spawn: { x: 60, y: 420 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 780, height: 540 },
    { id: 'tool', screenX: 200, screenY: 180, width: 260, height: 260 },
  ],
  checkpoint: { x: 740, y: 450 },
  checkpoints: [
    { x: 120, y: 460 },
    { x: 470, y: 410 },
    { x: 740, y: 450 },
    { x: 1120, y: 300 },
  ],
  key: { x: 1120, y: 260 },
  portal: { x: 1295, y: 250 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  wind: {
    zones: [{
      x: 780, y: 200, w: 280, h: 230, dirX: -1, strength: 4.0,
      vent: { x: 1045, y: 280, w: 22, h: 86 },
    }],
  },
  hiddenPlatforms: [
    { x: 940, y: 340, w: 100, h: 18 },
  ],
  platforms: [
    { x: 40, y: 460, w: 160, h: 20 },
    { x: 440, y: 410, w: 60, h: 18 },
    { x: 650, y: 450, w: 180, h: 20 },
    { x: 1060, y: 300, w: 120, h: 20 },
    { x: 1230, y: 290, w: 130, h: 20 },
  ],
  parryOrbs: [
    { x: 275, y: 380, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 400, y: 335, radius: 22, bounceVy: -13.2 },
    { x: 530, y: 365, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 875, y: 365, radius: 22, bounceVy: -13.2, hidden: true },
  ],
  barrels: [
    { x: 1140, y: 215, angleDeg: -10, power: 11.2, autoFireTicks: 50, hidden: true },
  ],
  hazards: [
    { kind: 'laser', x: 400, y: 120, w: 20, h: 170, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 0 },
  ],
  shards: [
    { x: 275, y: 305 },
    { x: 400, y: 260 },
    { x: 530, y: 290 },
    { x: 875, y: 285 },
    { x: 1120, y: 210 },
  ],
}

// Level 14: Rhythm Beat Blocks × Parry Orbs × Stitch × X-Ray
export const level14: LevelData = {
  id: 14,
  name: '拍子舞台',
  theme: 'rayman',
  windowAssist: true,
  hint: '铺好绿桥接上鼓点节拍！叠窗可显影隐藏粉球与弹簧，拖工具窗盖住激光还能开启 0.5× 慢速。',
  worldWidth: 1460,
  worldHeight: 720,
  spawn: { x: 60, y: 400 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 760, height: 540 },
    { id: 'tool', screenX: 780, screenY: 20, width: 540, height: 520 },
  ],
  checkpoint: { x: 760, y: 420 },
  checkpoints: [
    { x: 110, y: 440 },
    { x: 495, y: 430 },
    { x: 760, y: 420 },
    { x: 1165, y: 285 },
  ],
  key: { x: 1160, y: 245 },
  portal: { x: 1350, y: 280 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 518,
    gapRight: 680,
    bridgeY: 430,
    maxSeamGap: 32,
    platform: { x: 508, y: 430, w: 182, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 1015, y: 300, w: 92, h: 18 },
  ],
  platforms: [
    { x: 40, y: 440, w: 140, h: 20 },
    { x: 472, y: 430, w: 46, h: 18 },
    { x: 680, y: 420, w: 160, h: 20 },
    { x: 1100, y: 285, w: 130, h: 20 },
    { x: 1280, y: 320, w: 140, h: 20 },
  ],
  beatPlatforms: [
    { x: 220, y: 420, w: 100, h: 18, group: 0, periodTicks: 135 },
    { x: 370, y: 390, w: 100, h: 18, group: 1, periodTicks: 135 },
    { x: 520, y: 420, w: 100, h: 18, group: 0, periodTicks: 135 },
    { x: 870, y: 370, w: 96, h: 18, group: 0, periodTicks: 135 },
    { x: 985, y: 320, w: 96, h: 18, group: 1, periodTicks: 135 },
  ],
  parryOrbs: [
    { x: 340, y: 325, radius: 22, bounceVy: -12.5, hidden: true },
    { x: 965, y: 270, radius: 22, bounceVy: -12.5 },
  ],
  springs: [
    { x: 810, y: 404, w: 28, h: 16, vy: -14.2, dir: 'up', hidden: true },
  ],
  hazards: [
    { kind: 'laser', x: 750, y: 240, w: 20, h: 180, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 45 },
  ],
  shards: [
    { x: 270, y: 365 },
    { x: 420, y: 330 },
    { x: 570, y: 360 },
    { x: 915, y: 315 },
    { x: 1030, y: 260 },
    { x: 1350, y: 240 },
  ],
}

// Level 15: World 3 Finale — Laser & Parry × X-Ray × Star Fountain
export const level15: LevelData = {
  id: 15,
  name: '彩弹狂想',
  theme: 'cuphead',
  windowAssist: true,
  hint: '拖工具窗既能透视粉球又能减速激光与甲虫！拿到钥匙后把工具窗贴到主窗下方升向星门。',
  worldWidth: 1380,
  worldHeight: 1020,
  spawn: { x: 60, y: 390 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 0, width: 820, height: 480 },
    { id: 'tool', screenX: 840, screenY: 160, width: 340, height: 300 },
  ],
  checkpoint: { x: 640, y: 400 },
  checkpoints: [
    { x: 100, y: 430 },
    { x: 405, y: 410 },
    { x: 640, y: 400 },
  ],
  key: { x: 690, y: 365 },
  portal: { x: 736, y: 112 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  stitch: {
    gapLeft: 180,
    gapRight: 340,
    bridgeY: 430,
    maxSeamGap: 32,
    platform: { x: 170, y: 430, w: 180, h: 20 },
  },
  hiddenPlatforms: [
    { x: 485, y: 380, w: 92, h: 18 },
  ],
  loop: {
    triggerPadding: LOOP_TRIGGER_PADDING,
    minHorizontalOverlap: LOOP_MIN_HORIZONTAL_OVERLAP,
    fountainSpeed: LOOP_FOUNTAIN_SPEED,
    fountainColumnHalfWidth: LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  },
  platforms: [
    { x: 30, y: 430, w: 150, h: 20 },
    { x: 340, y: 410, w: 130, h: 20 },
    { x: 590, y: 400, w: 170, h: 20 },
  ],
  parryOrbs: [
    { x: 255, y: 350, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 525, y: 335, radius: 22, bounceVy: -13.2 },
  ],
  barrels: [
    { x: 640, y: 330, angleDeg: -65, power: 13.8, autoFireTicks: 50, hidden: true },
  ],
  hazards: [
    { kind: 'laser', x: 415, y: 240, w: 20, h: 170, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 20 },
    { kind: 'laser', x: 610, y: 155, w: 20, h: 140, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 95 },
  ],
  enemies: [
    { x: 380, y: 390, patrolLeft: 348, patrolRight: 440, speed: 0.9, kind: 'beetle', respawn: true },
  ],
  shards: [
    { x: 255, y: 275 },
    { x: 525, y: 265 },
    { x: 736, y: 315 },
    { x: 736, y: 240 },
    { x: 736, y: 175 },
  ],
}
