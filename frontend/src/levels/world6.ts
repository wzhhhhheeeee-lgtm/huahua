import {
  LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  LOOP_FOUNTAIN_SPEED,
  LOOP_MIN_HORIZONTAL_OVERLAP,
  LOOP_TRIGGER_PADDING,
  XRAY_MIN_OVERLAP_AREA,
} from '../utils/constants'
import type { LevelData } from '../utils/types'

// Level 26: Stomp × Boost × Stitch
export const level26: LevelData = {
  id: 26,
  name: '踩怪疾风',
  theme: 'finale',
  windowAssist: true,
  hint: '踩怪借力、铺桥飞驰、透视摘钥匙！沿途设 4 座重生点，窗底气垫随时保底。',
  worldWidth: 1520,
  worldHeight: 740,
  spawn: { x: 60, y: 420 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 650, height: 560 },
    { id: 'tool', screenX: 760, screenY: 20, width: 600, height: 560 },
  ],
  checkpoint: { x: 820, y: 460 },
  checkpoints: [
    { x: 110, y: 460 },
    { x: 390, y: 460 },
    { x: 820, y: 460 },
    { x: 1160, y: 235 },
  ],
  key: { x: 1160, y: 195 },
  portal: { x: 1400, y: 310 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 480,
    gapRight: 730,
    bridgeY: 460,
    maxSeamGap: 32,
    platform: { x: 470, y: 460, w: 270, h: 20 },
  },
  wind: {
    zones: [{
      x: 420, y: 250, w: 310, h: 220, dirX: -1, strength: 4.2,
      vent: { x: 714, y: 340, w: 22, h: 86 },
    }],
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 960, y: 290, w: 110, h: 18 },
  ],
  platforms: [
    { x: 40, y: 460, w: 440, h: 20 },
    { x: 730, y: 460, w: 190, h: 20 },
    { x: 1090, y: 235, w: 140, h: 20 },
    { x: 1320, y: 350, w: 160, h: 20 },
  ],
  boostPads: [
    { x: 300, y: 448, w: 72, h: 12, dirX: 1, speed: 10, durationTicks: 28 },
  ],
  springs: [
    { x: 874, y: 444, w: 32, h: 16, vy: -16.8, dir: 'up', hidden: true },
  ],
  crumblePlatforms: [
    { x: 1245, y: 295, w: 70, h: 18, holdTicks: 60, respawnTicks: 90 },
  ],
  enemies: [
    { x: 200, y: 440, patrolLeft: 130, patrolRight: 270, speed: 0.9, kind: 'goomba', respawn: true },
    { x: 800, y: 440, patrolLeft: 740, patrolRight: 860, speed: 1.0, kind: 'drone', respawn: true },
  ],
  shards: [
    { x: 200, y: 370 },
    { x: 605, y: 390 },
    { x: 1015, y: 235 },
    { x: 1160, y: 150 },
    { x: 1400, y: 265 },
  ],
}

// Level 27: Parry & Laser × Wall-Jump × X-Ray
export const level27: LevelData = {
  id: 27,
  name: '粉球棘宫',
  theme: 'finale',
  windowAssist: true,
  hint: '拖工具窗既能透视粉球又能减速激光与电锯！分段重生点让你轻松登顶。',
  worldWidth: 1480,
  worldHeight: 740,
  spawn: { x: 60, y: 430 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 780, height: 560 },
    { id: 'tool', screenX: 200, screenY: 200, width: 280, height: 260 },
  ],
  checkpoint: { x: 700, y: 440 },
  checkpoints: [
    { x: 115, y: 470 },
    { x: 700, y: 440 },
    { x: 1080, y: 230 },
  ],
  key: { x: 1080, y: 190 },
  portal: { x: 1350, y: 250 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 190,
    gapRight: 420,
    bridgeY: 470,
    maxSeamGap: 32,
    platform: { x: 180, y: 470, w: 250, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  platforms: [
    { x: 40, y: 470, w: 150, h: 20 },
    { x: 620, y: 440, w: 160, h: 20 },
    { x: 1010, y: 230, w: 140, h: 20 },
    { x: 1270, y: 290, w: 160, h: 20 },
  ],
  walls: [
    { x: 860, y: 220, w: 30, h: 260 },
    { x: 980, y: 200, w: 30, h: 280 },
  ],
  parryOrbs: [
    { x: 270, y: 390, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 540, y: 380, radius: 22, bounceVy: -13.2 },
    { x: 1210, y: 260, radius: 22, bounceVy: -12.8 },
  ],
  barrels: [
    { x: 1120, y: 185, angleDeg: -10, power: 11.8, autoFireTicks: 50, hidden: true },
  ],
  hazards: [
    { kind: 'spikes', x: 375, y: 455, w: 80, h: 20, dir: 'up', pogoable: true },
    { kind: 'laser', x: 480, y: 200, w: 20, h: 200, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 0 },
    { kind: 'saw', x: 935, y: 260, radius: 18, endX: 935, endY: 420, periodTicks: 220, phase: 30 },
  ],
  shards: [
    { x: 270, y: 315 },
    { x: 415, y: 365 },
    { x: 540, y: 305 },
    { x: 1080, y: 145 },
    { x: 1350, y: 205 },
  ],
}

// Level 28: Water Pool × Barrel Cannons × Boost
export const level28: LevelData = {
  id: 28,
  name: '潮汐炮塔',
  theme: 'tidal',
  windowAssist: true,
  hint: '挤水入炮飞向加速带，放水后叠窗照出钥匙跳台；每段都有安全重生点！',
  worldWidth: 1460,
  worldHeight: 720,
  spawn: { x: 100, y: 360 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 10, width: 660, height: 580 },
    { id: 'tool', screenX: 700, screenY: 220, width: 420, height: 380 },
  ],
  checkpoint: { x: 130, y: 210 },
  checkpoints: [
    { x: 130, y: 210 },
    { x: 600, y: 310 },
    { x: 1095, y: 255 },
  ],
  key: { x: 1090, y: 215 },
  portal: { x: 1340, y: 260 },
  minWindowWidth: 200,
  pool: { x: 30, y: 140, w: 380, h: 420, area: 48_000, pistonY: 500, baseFluidWidth: 380 },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA, minWaterSurfaceY: 320 },
  hiddenPlatforms: [
    { x: 860, y: 265, w: 120, h: 18 },
  ],
  platforms: [
    { x: 50, y: 210, w: 145, h: 20 },
    { x: 490, y: 310, w: 230, h: 20 },
    { x: 1030, y: 255, w: 130, h: 20 },
    { x: 1260, y: 300, w: 150, h: 20 },
  ],
  barrels: [
    { x: 250, y: 195, angleDeg: -22, power: 13.5, autoFireTicks: 52 },
    { x: 1135, y: 205, angleDeg: -12, power: 11.4, autoFireTicks: 50, hidden: true },
  ],
  boostPads: [
    { x: 560, y: 298, w: 72, h: 12, dirX: 1, speed: 9.8, durationTicks: 28, hidden: true },
  ],
  hazards: [
    { kind: 'saw', x: 760, y: 220, radius: 18 },
  ],
  shards: [
    { x: 370, y: 175 },
    { x: 640, y: 245 },
    { x: 920, y: 215 },
    { x: 1090, y: 170 },
    { x: 1340, y: 215 },
  ],
}

// Level 29: Multi-Mechanic Symphony × Stitch × Wind × X-Ray
export const level29: LevelData = {
  id: 29,
  name: '四象交响',
  theme: 'finale',
  windowAssist: true,
  hint: '铺好绿桥挡住横风，用工具窗显影隐藏粉球与弹簧并减速电锯与激光，轻松合奏通关！',
  worldWidth: 1540,
  worldHeight: 740,
  spawn: { x: 60, y: 420 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 780, height: 560 },
    { id: 'tool', screenX: 800, screenY: 20, width: 540, height: 560 },
  ],
  checkpoint: { x: 740, y: 440 },
  checkpoints: [
    { x: 110, y: 460 },
    { x: 740, y: 440 },
    { x: 1180, y: 240 },
  ],
  key: { x: 1180, y: 200 },
  portal: { x: 1420, y: 260 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 220,
    gapRight: 490,
    bridgeY: 460,
    maxSeamGap: 32,
    platform: { x: 210, y: 460, w: 288, h: 20 },
  },
  wind: {
    zones: [{
      x: 340, y: 230, w: 320, h: 220, dirX: -1, strength: 4.0,
      vent: { x: 646, y: 315, w: 22, h: 86 },
    }],
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 460, y: 340, w: 100, h: 18 },
  ],
  platforms: [
    { x: 40, y: 460, w: 180, h: 20 },
    { x: 660, y: 440, w: 160, h: 20 },
    { x: 1110, y: 240, w: 140, h: 20 },
    { x: 1340, y: 300, w: 160, h: 20 },
  ],
  movingPlatforms: [
    { x: 310, y: 440, w: 96, h: 18, endX: 430, endY: 390, periodTicks: 220, style: 'lift' },
  ],
  beatPlatforms: [
    { x: 540, y: 420, w: 92, h: 18, group: 0, periodTicks: 135 },
  ],
  walls: [
    { x: 860, y: 210, w: 28, h: 260 },
    { x: 978, y: 190, w: 28, h: 280 },
  ],
  boostPads: [
    { x: 100, y: 448, w: 66, h: 12, dirX: 1, speed: 9.2, durationTicks: 22 },
  ],
  parryOrbs: [
    { x: 1060, y: 280, radius: 22, bounceVy: -12.8, hidden: true },
    { x: 1290, y: 270, radius: 22, bounceVy: -12.5 },
  ],
  springs: [
    { x: 782, y: 424, w: 28, h: 16, vy: -14.8, dir: 'up', hidden: true },
  ],
  hazards: [
    { kind: 'saw', x: 932, y: 240, radius: 18, endX: 932, endY: 420, periodTicks: 220, phase: 0 },
    { kind: 'laser', x: 740, y: 220, w: 20, h: 220, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 50 },
  ],
  enemies: [
    { x: 710, y: 420, patrolLeft: 668, patrolRight: 785, speed: 0.9, kind: 'goomba', respawn: true },
  ],
  shards: [
    { x: 370, y: 345 },
    { x: 585, y: 365 },
    { x: 932, y: 325 },
    { x: 1180, y: 155 },
    { x: 1420, y: 215 },
  ],
}

// Level 30: Grand Finale — Every Mechanic × Every Window Trick!
export const level30: LevelData = {
  id: 30,
  name: '滑滑窗大典',
  theme: 'finale',
  windowAssist: true,
  hint: '终章大典：分段重生点+慢速透镜+窗底气垫全程护航！集齐钥匙接通星泉冲向终极星门！',
  worldWidth: 1600,
  worldHeight: 1040,
  spawn: { x: 60, y: 410 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 0, width: 820, height: 495 },
    { id: 'tool', screenX: 860, screenY: 40, width: 520, height: 455 },
  ],
  checkpoint: { x: 920, y: 420 },
  checkpoints: [
    { x: 115, y: 450 },
    { x: 510, y: 450 },
    { x: 920, y: 420 },
  ],
  key: { x: 1290, y: 215 },
  portal: { x: 740, y: 102 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 210,
    gapRight: 420,
    bridgeY: 450,
    maxSeamGap: 32,
    platform: { x: 200, y: 450, w: 230, h: 20 },
  },
  wind: {
    zones: [{
      x: 200, y: 250, w: 260, h: 210, dirX: -1, strength: 4.8,
      vent: { x: 452, y: 340, w: 20, h: 86 },
    }],
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 1230, y: 255, w: 120, h: 18 },
    { x: 640, y: 74, w: 80, h: 18 },
  ],
  loop: {
    triggerPadding: LOOP_TRIGGER_PADDING,
    minHorizontalOverlap: LOOP_MIN_HORIZONTAL_OVERLAP,
    fountainSpeed: LOOP_FOUNTAIN_SPEED,
    fountainColumnHalfWidth: LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
    shaftX: 740,
  },
  platforms: [
    { x: 40, y: 450, w: 170, h: 20 },
    { x: 420, y: 450, w: 180, h: 20 },
    { x: 840, y: 420, w: 180, h: 20 },
  ],
  boostPads: [
    { x: 90, y: 438, w: 68, h: 12, dirX: 1, speed: 9.5, durationTicks: 26 },
  ],
  movingPlatforms: [
    { x: 1185, y: 300, w: 72, h: 16, endX: 1185, endY: 225, periodTicks: 210, style: 'lift' },
  ],
  springs: [
    { x: 552, y: 434, w: 30, h: 16, vy: -14.5, vx: 8.5, dir: 'up_right' },
    { x: 960, y: 404, w: 28, h: 16, vy: -14.5, dir: 'up', hidden: true },
  ],
  parryOrbs: [
    { x: 710, y: 350, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 1120, y: 280, radius: 22, bounceVy: -13 },
  ],
  barrels: [
    { x: 1020, y: 365, angleDeg: -45, power: 13.8, autoFireTicks: 52, hidden: true },
  ],
  crumblePlatforms: [
    { x: 1150, y: 345, w: 72, h: 18, holdTicks: 60, respawnTicks: 90 },
  ],
  beatPlatforms: [
    { x: 1020, y: 215, w: 92, h: 18, group: 0, periodTicks: 135 },
  ],
  hazards: [
    { kind: 'spikes', x: 645, y: 440, w: 78, h: 18, dir: 'up', pogoable: true },
    { kind: 'saw', x: 890, y: 280, radius: 18, endX: 980, endY: 280, periodTicks: 220, phase: 0 },
    { kind: 'laser', x: 500, y: 220, w: 20, h: 190, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 30 },
  ],
  enemies: [
    { x: 480, y: 430, patrolLeft: 430, patrolRight: 535, speed: 0.9, kind: 'goomba', respawn: true },
  ],
  shards: [
    { x: 315, y: 390 },
    { x: 710, y: 270 },
    { x: 1120, y: 205 },
    { x: 1290, y: 170 },
    { x: 740, y: 260 },
    { x: 740, y: 180 },
    { x: 680, y: 40 },
  ],
}
