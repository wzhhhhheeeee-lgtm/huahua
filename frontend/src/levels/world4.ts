import {
  LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  LOOP_FOUNTAIN_SPEED,
  LOOP_MIN_HORIZONTAL_OVERLAP,
  LOOP_TRIGGER_PADDING,
  XRAY_MIN_OVERLAP_AREA,
} from '../utils/constants'
import type { LevelData } from '../utils/types'

// Level 16: Wall-Jump Shaft × X-Ray × Wind Shield
export const level16: LevelData = {
  id: 16,
  name: '蹬墙深井',
  theme: 'hollow',
  windowAssist: true,
  hint: '贴住深色石墙慢滑蹬跳攀升，用工具窗遮挡井口横风并显影隐藏弹簧与跳板！',
  worldWidth: 1320,
  worldHeight: 740,
  spawn: { x: 64, y: 470 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 720, height: 560 },
    { id: 'tool', screenX: 740, screenY: 20, width: 520, height: 560 },
  ],
  checkpoint: { x: 460, y: 200 },
  checkpoints: [
    { x: 120, y: 510 },
    { x: 460, y: 200 },
    { x: 680, y: 220 },
    { x: 865, y: 220 },
  ],
  key: { x: 860, y: 180 },
  portal: { x: 1180, y: 280 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  wind: {
    zones: [{
      x: 560, y: 120, w: 340, h: 180, dirX: -1, strength: 3.8,
      vent: { x: 888, y: 160, w: 22, h: 86 },
    }],
  },
  hiddenPlatforms: [
    { x: 540, y: 260, w: 90, h: 18 },
  ],
  platforms: [
    { x: 40, y: 510, w: 220, h: 20 },
    { x: 382, y: 200, w: 160, h: 20 },
    { x: 620, y: 220, w: 120, h: 20 },
    { x: 800, y: 220, w: 130, h: 20 },
    { x: 1100, y: 320, w: 160, h: 20 },
  ],
  walls: [
    { x: 220, y: 210, w: 32, h: 300 },
    { x: 350, y: 180, w: 32, h: 330 },
    { x: 980, y: 120, w: 32, h: 290 },
    { x: 1090, y: 320, w: 32, h: 220 },
  ],
  hazards: [
    { kind: 'spikes', x: 252, y: 500, w: 98, h: 16, dir: 'up', pogoable: true },
  ],
  parryOrbs: [
    { x: 1040, y: 300, radius: 22, bounceVy: -12.5 },
  ],
  springs: [
    { x: 185, y: 494, w: 28, h: 16, vy: -15.5, dir: 'up', hidden: true },
  ],
  shards: [
    { x: 300, y: 410 },
    { x: 300, y: 300 },
    { x: 300, y: 195 },
    { x: 680, y: 175 },
    { x: 860, y: 135 },
    { x: 1180, y: 235 },
  ],
}

// Level 17: Pogo Spikes × Stitch × X-Ray
export const level17: LevelData = {
  id: 17,
  name: '棘谷弹刃',
  theme: 'hollow',
  windowAssist: true,
  hint: '紫色水晶尖刺均可安全弹跳！贴窗铺通绿桥辅佐中段，叠窗显影隐藏高台与粉球。',
  worldWidth: 1460,
  worldHeight: 720,
  spawn: { x: 60, y: 400 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 760, height: 540 },
    { id: 'tool', screenX: 780, screenY: 20, width: 540, height: 540 },
  ],
  checkpoint: { x: 740, y: 430 },
  checkpoints: [
    { x: 120, y: 440 },
    { x: 496, y: 430 },
    { x: 740, y: 430 },
    { x: 1135, y: 305 },
  ],
  key: { x: 1130, y: 265 },
  portal: { x: 1345, y: 270 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 520,
    gapRight: 660,
    bridgeY: 430,
    maxSeamGap: 32,
    platform: { x: 510, y: 430, w: 160, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 260, y: 330, w: 96, h: 18 },
  ],
  platforms: [
    { x: 40, y: 440, w: 160, h: 20 },
    { x: 472, y: 430, w: 48, h: 18 },
    { x: 660, y: 430, w: 160, h: 20 },
    { x: 1070, y: 305, w: 130, h: 20 },
    { x: 1270, y: 310, w: 150, h: 20 },
  ],
  hazards: [
    { kind: 'spikes', x: 250, y: 440, w: 72, h: 20, dir: 'up', pogoable: true },
    { kind: 'spikes', x: 390, y: 410, w: 72, h: 20, dir: 'up', pogoable: true },
    { kind: 'spikes', x: 530, y: 440, w: 72, h: 20, dir: 'up', pogoable: true },
    { kind: 'spikes', x: 710, y: 414, w: 32, h: 16, dir: 'up', pogoable: true },
    { kind: 'spikes', x: 860, y: 400, w: 76, h: 20, dir: 'up', pogoable: true },
    { kind: 'spikes', x: 965, y: 350, w: 76, h: 20, dir: 'up', pogoable: true },
  ],
  parryOrbs: [
    { x: 1230, y: 280, radius: 22, bounceVy: -12.5, hidden: true },
  ],
  shards: [
    { x: 286, y: 360 },
    { x: 426, y: 330 },
    { x: 566, y: 360 },
    { x: 898, y: 315 },
    { x: 1003, y: 265 },
    { x: 1345, y: 225 },
  ],
}

// Level 18: Sawblade Corridor × Wind × X-Ray
export const level18: LevelData = {
  id: 18,
  name: '锯轨回廊',
  theme: 'meatboy',
  windowAssist: true,
  hint: '工具窗盖住电锯与风口可同时减速与挡风！叠窗还能照出隐藏弹簧跃上高台。',
  worldWidth: 1460,
  worldHeight: 740,
  spawn: { x: 60, y: 440 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 760, height: 560 },
    { id: 'tool', screenX: 780, screenY: 20, width: 560, height: 560 },
  ],
  checkpoint: { x: 740, y: 460 },
  checkpoints: [
    { x: 120, y: 480 },
    { x: 381, y: 470 },
    { x: 740, y: 460 },
    { x: 1100, y: 230 },
  ],
  key: { x: 1120, y: 190 },
  portal: { x: 1340, y: 260 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  wind: {
    zones: [{
      x: 240, y: 270, w: 400, h: 210, dirX: -1, strength: 4.0,
      vent: { x: 632, y: 330, w: 22, h: 86 },
    }],
  },
  hiddenPlatforms: [
    { x: 790, y: 345, w: 80, h: 18 },
  ],
  platforms: [
    { x: 40, y: 480, w: 160, h: 20 },
    { x: 356, y: 470, w: 50, h: 18 },
    { x: 660, y: 460, w: 160, h: 20 },
    { x: 1020, y: 230, w: 160, h: 20 },
    { x: 1260, y: 300, w: 150, h: 20 },
  ],
  crumblePlatforms: [
    { x: 260, y: 470, w: 96, h: 18, holdTicks: 60, respawnTicks: 90 },
    { x: 410, y: 455, w: 96, h: 18, holdTicks: 60, respawnTicks: 90 },
    { x: 550, y: 470, w: 80, h: 18, holdTicks: 60, respawnTicks: 90 },
  ],
  walls: [
    { x: 860, y: 240, w: 30, h: 240 },
    { x: 988, y: 210, w: 30, h: 270 },
  ],
  hazards: [
    { kind: 'saw', x: 308, y: 360, radius: 22, endX: 590, endY: 360, periodTicks: 240, phase: 0 },
    { kind: 'saw', x: 938, y: 250, radius: 18, endX: 938, endY: 420, periodTicks: 220, phase: 40 },
    { kind: 'saw', x: 1220, y: 260, radius: 20, endX: 1220, endY: 390, periodTicks: 210, phase: 0 },
  ],
  springs: [
    { x: 785, y: 444, w: 28, h: 16, vy: -15.5, dir: 'up', hidden: true },
  ],
  shards: [
    { x: 308, y: 415 },
    { x: 458, y: 400 },
    { x: 938, y: 335 },
    { x: 1120, y: 150 },
    { x: 1340, y: 215 },
  ],
}

// Level 19: Pogo Spikes × Water Squeeze
export const level19: LevelData = {
  id: 19,
  name: '潮汐尖刺',
  theme: 'hollow',
  windowAssist: true,
  hint: '挤高水面登台，放水降到蓝线以下后叠窗照出隐藏跳台；所有尖刺都可从上方弹跳！',
  worldWidth: 1260,
  worldHeight: 700,
  spawn: { x: 80, y: 350 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 10, width: 660, height: 580 },
    { id: 'tool', screenX: 700, screenY: 220, width: 420, height: 380 },
  ],
  checkpoint: { x: 140, y: 195 },
  checkpoints: [
    { x: 140, y: 195 },
    { x: 840, y: 230 },
    { x: 1120, y: 270 },
  ],
  key: { x: 890, y: 180 },
  portal: { x: 1120, y: 230 },
  minWindowWidth: 200,
  pool: { x: 30, y: 140, w: 380, h: 420, area: 48_000, pistonY: 500, baseFluidWidth: 380 },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA, minWaterSurfaceY: 320 },
  hiddenPlatforms: [
    { x: 310, y: 195, w: 120, h: 18 },
    { x: 520, y: 215, w: 120, h: 18 },
  ],
  platforms: [
    { x: 50, y: 195, w: 150, h: 20 },
    { x: 740, y: 230, w: 200, h: 20 },
    { x: 1040, y: 270, w: 160, h: 20 },
  ],
  hazards: [
    { kind: 'spikes', x: 790, y: 214, w: 40, h: 16, dir: 'up', pogoable: true },
    { kind: 'spikes', x: 960, y: 290, w: 60, h: 18, dir: 'up', pogoable: true },
  ],
  parryOrbs: [
    { x: 990, y: 225, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  barrels: [
    { x: 640, y: 185, angleDeg: -10, power: 10.8, autoFireTicks: 50, hidden: true },
  ],
  shards: [
    { x: 370, y: 145 },
    { x: 580, y: 165 },
    { x: 890, y: 135 },
    { x: 990, y: 215 },
    { x: 1120, y: 185 },
  ],
}

// Level 20: World 4 Finale — Spike Gauntlet × Stitch × Star Fountain
export const level20: LevelData = {
  id: 20,
  name: '棘刃之路',
  theme: 'hollow',
  windowAssist: true,
  hint: '铺好绿桥连弹紫刺，工具窗可减速电锯！沿途多处重生点，拿到钥匙后接通星泉过关。',
  worldWidth: 1480,
  worldHeight: 1020,
  spawn: { x: 60, y: 400 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 0, width: 760, height: 490 },
    { id: 'tool', screenX: 800, screenY: 160, width: 420, height: 340 },
  ],
  checkpoint: { x: 610, y: 430 },
  checkpoints: [
    { x: 100, y: 440 },
    { x: 610, y: 430 },
    { x: 715, y: 250 },
  ],
  key: { x: 700, y: 210 },
  portal: { x: 736, y: 106 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 180,
    gapRight: 360,
    bridgeY: 440,
    maxSeamGap: 32,
    platform: { x: 170, y: 440, w: 200, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 420, y: 310, w: 100, h: 18 },
  ],
  loop: {
    triggerPadding: LOOP_TRIGGER_PADDING,
    minHorizontalOverlap: LOOP_MIN_HORIZONTAL_OVERLAP,
    fountainSpeed: LOOP_FOUNTAIN_SPEED,
    fountainColumnHalfWidth: LOOP_FOUNTAIN_COLUMN_HALF_WIDTH,
  },
  platforms: [
    { x: 40, y: 440, w: 140, h: 20 },
    { x: 540, y: 430, w: 160, h: 20 },
    { x: 660, y: 250, w: 110, h: 20 },
  ],
  walls: [
    { x: 560, y: 240, w: 28, h: 170 },
    { x: 682, y: 250, w: 28, h: 170 },
  ],
  hazards: [
    { kind: 'spikes', x: 405, y: 440, w: 84, h: 20, dir: 'up', pogoable: true },
    { kind: 'saw', x: 447, y: 315, radius: 20, endX: 447, endY: 380, periodTicks: 220, phase: 0 },
  ],
  parryOrbs: [
    { x: 632, y: 310, radius: 22, bounceVy: -12.8, hidden: true },
  ],
  shards: [
    { x: 270, y: 390 },
    { x: 447, y: 275 },
    { x: 632, y: 220 },
    { x: 736, y: 175 },
    { x: 736, y: 140 },
  ],
}
