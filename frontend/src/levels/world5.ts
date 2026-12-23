import { XRAY_MIN_OVERLAP_AREA } from '../utils/constants'
import type { LevelData } from '../utils/types'

// Level 21: Barrel Cannon Canyon × Stitch × X-Ray
export const level21: LevelData = {
  id: 21,
  name: '桶炮峡谷',
  theme: 'dkc',
  windowAssist: true,
  hint: '前段可铺绿桥稳过，后段用两窗重叠照出隐藏木桶炮与安全落点！按 Space 或自动发射。',
  worldWidth: 1500,
  worldHeight: 720,
  spawn: { x: 60, y: 410 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 780, height: 540 },
    { id: 'tool', screenX: 800, screenY: 20, width: 520, height: 540 },
  ],
  checkpoint: { x: 720, y: 420 },
  checkpoints: [
    { x: 120, y: 450 },
    { x: 720, y: 420 },
    { x: 1120, y: 255 },
  ],
  key: { x: 1120, y: 215 },
  portal: { x: 1380, y: 270 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 340,
    gapRight: 640,
    bridgeY: 450,
    maxSeamGap: 32,
    platform: { x: 330, y: 450, w: 320, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 920, y: 320, w: 96, h: 18 },
  ],
  platforms: [
    { x: 40, y: 450, w: 160, h: 20 },
    { x: 640, y: 420, w: 160, h: 20 },
    { x: 1050, y: 255, w: 140, h: 20 },
    { x: 1300, y: 310, w: 150, h: 20 },
  ],
  barrels: [
    { x: 250, y: 410, angleDeg: -38, power: 13.8, autoFireTicks: 52 },
    { x: 470, y: 380, angleDeg: -34, power: 13.5, autoFireTicks: 52 },
    { x: 850, y: 360, angleDeg: -42, power: 14.5, autoFireTicks: 50, hidden: true },
    { x: 1210, y: 250, angleDeg: -15, power: 11.5, autoFireTicks: 50 },
  ],
  shards: [
    { x: 355, y: 335 },
    { x: 560, y: 330 },
    { x: 960, y: 245 },
    { x: 1120, y: 175 },
    { x: 1295, y: 215 },
    { x: 1380, y: 230 },
  ],
}

// Level 22: Barrel Cannons × Wind Shield
export const level22: LevelData = {
  id: 22,
  name: '逆风炮阵',
  theme: 'dkc',
  windowAssist: true,
  hint: '强风已减弱！拖工具窗盖住风扇出风口即可稳射木桶炮，中途设有多处重生点。',
  worldWidth: 1460,
  worldHeight: 720,
  spawn: { x: 60, y: 410 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 720, height: 540 },
    { id: 'tool', screenX: 740, screenY: 60, width: 520, height: 480 },
  ],
  checkpoint: { x: 760, y: 420 },
  checkpoints: [
    { x: 115, y: 450 },
    { x: 760, y: 420 },
    { x: 1090, y: 275 },
  ],
  key: { x: 1090, y: 235 },
  portal: { x: 1330, y: 280 },
  minWindowWidth: 300,
  wind: {
    zones: [{
      x: 240, y: 190, w: 480, h: 270, dirX: -1, strength: 4.8,
      vent: { x: 706, y: 270, w: 22, h: 90 },
    }],
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 520, y: 410, w: 110, h: 18 },
  ],
  platforms: [
    { x: 40, y: 450, w: 150, h: 20 },
    { x: 690, y: 420, w: 160, h: 20 },
    { x: 1020, y: 275, w: 140, h: 20 },
    { x: 1250, y: 320, w: 150, h: 20 },
  ],
  barrels: [
    { x: 240, y: 400, angleDeg: -36, power: 13.8, autoFireTicks: 52 },
    { x: 480, y: 365, angleDeg: -32, power: 13.6, autoFireTicks: 52 },
    { x: 890, y: 360, angleDeg: -45, sweepDeg: 8, sweepPeriodTicks: 180, power: 14.2, autoFireTicks: 0 },
  ],
  hazards: [
    { kind: 'saw', x: 590, y: 250, radius: 20 },
  ],
  springs: [
    { x: 560, y: 394, w: 28, h: 16, vy: -14.2, dir: 'up', hidden: true },
  ],
  shards: [
    { x: 350, y: 320 },
    { x: 590, y: 360 },
    { x: 960, y: 250 },
    { x: 1090, y: 190 },
    { x: 1330, y: 235 },
  ],
}

// Level 23: Beat Blocks × Crumble Platforms × Stitch × X-Ray
export const level23: LevelData = {
  id: 23,
  name: '节拍脆桥',
  theme: 'rayman',
  windowAssist: true,
  hint: '铺通前半段绿桥衔接节拍鼓点！叠窗可显影隐藏加速带与粉色拍击球飞跃终点。',
  worldWidth: 1460,
  worldHeight: 720,
  spawn: { x: 60, y: 410 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 760, height: 540 },
    { id: 'tool', screenX: 780, screenY: 20, width: 520, height: 540 },
  ],
  checkpoint: { x: 740, y: 420 },
  checkpoints: [
    { x: 110, y: 450 },
    { x: 473, y: 420 },
    { x: 740, y: 420 },
    { x: 1120, y: 230 },
  ],
  key: { x: 1120, y: 190 },
  portal: { x: 1340, y: 320 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 180,
    gapRight: 452,
    bridgeY: 450,
    maxSeamGap: 32,
    platform: { x: 170, y: 450, w: 292, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 595, y: 350, w: 92, h: 18 },
  ],
  platforms: [
    { x: 40, y: 450, w: 140, h: 20 },
    { x: 452, y: 420, w: 42, h: 18 },
    { x: 660, y: 420, w: 160, h: 20 },
    { x: 1050, y: 230, w: 140, h: 20 },
    { x: 1260, y: 360, w: 150, h: 20 },
  ],
  beatPlatforms: [
    { x: 215, y: 425, w: 96, h: 18, group: 0, periodTicks: 135 },
    { x: 495, y: 400, w: 96, h: 18, group: 1, periodTicks: 135 },
    { x: 870, y: 375, w: 92, h: 18, group: 0, periodTicks: 135 },
  ],
  crumblePlatforms: [
    { x: 355, y: 415, w: 96, h: 18, holdTicks: 60, respawnTicks: 90 },
    { x: 965, y: 300, w: 72, h: 18, holdTicks: 60, respawnTicks: 90 },
  ],
  springs: [
    { x: 778, y: 404, w: 30, h: 16, vy: -14.8, dir: 'up' },
    { x: 1152, y: 214, w: 30, h: 16, vy: -11, vx: 8.5, dir: 'up_right' },
  ],
  boostPads: [
    { x: 678, y: 408, w: 68, h: 12, dirX: 1, speed: 9.2, durationTicks: 24, hidden: true },
  ],
  parryOrbs: [
    { x: 1215, y: 245, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  shards: [
    { x: 260, y: 365 },
    { x: 400, y: 355 },
    { x: 540, y: 340 },
    { x: 915, y: 315 },
    { x: 1120, y: 145 },
    { x: 1340, y: 275 },
  ],
}

// Level 24: Barrel Cannons × X-Ray Hidden Landing & Parry
export const level24: LevelData = {
  id: 24,
  name: '镜中暗炮',
  theme: 'dkc',
  windowAssist: true,
  hint: '拖工具窗叠出隐藏落点与粉球，失误也可由窗底气垫弹起！',
  worldWidth: 1460,
  worldHeight: 720,
  spawn: { x: 60, y: 400 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 780, height: 540 },
    { id: 'tool', screenX: 340, screenY: 200, width: 260, height: 240 },
  ],
  checkpoint: { x: 740, y: 380 },
  checkpoints: [
    { x: 115, y: 440 },
    { x: 740, y: 380 },
    { x: 1125, y: 280 },
  ],
  key: { x: 1120, y: 240 },
  portal: { x: 1340, y: 270 },
  minWindowWidth: 300,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  wind: {
    zones: [{
      x: 780, y: 180, w: 280, h: 240, dirX: -1, strength: 3.8,
      vent: { x: 1045, y: 265, w: 22, h: 86 },
    }],
  },
  hiddenPlatforms: [
    { x: 440, y: 370, w: 120, h: 18 },
    { x: 960, y: 320, w: 100, h: 18 },
  ],
  platforms: [
    { x: 40, y: 440, w: 150, h: 20 },
    { x: 660, y: 380, w: 160, h: 20 },
    { x: 1060, y: 280, w: 130, h: 20 },
    { x: 1270, y: 310, w: 150, h: 20 },
  ],
  barrels: [
    { x: 240, y: 390, angleDeg: -36, power: 13.6, autoFireTicks: 52 },
    { x: 865, y: 325, angleDeg: -35, power: 12.2, autoFireTicks: 52, hidden: true },
  ],
  parryOrbs: [
    { x: 615, y: 325, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 1230, y: 265, radius: 22, bounceVy: -12.5 },
  ],
  shards: [
    { x: 340, y: 300 },
    { x: 500, y: 320 },
    { x: 615, y: 250 },
    { x: 1010, y: 265 },
    { x: 1120, y: 195 },
  ],
}

// Level 25: Saws × Beat Blocks × Stitch Furnace Dash
export const level25: LevelData = {
  id: 25,
  name: '熔炉奔走',
  theme: 'meatboy',
  windowAssist: true,
  hint: '铺绿桥加速，工具窗覆盖锯刃即可慢动作通过！沿途设有 4 座重生点。',
  worldWidth: 1520,
  worldHeight: 740,
  spawn: { x: 60, y: 420 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 20, width: 640, height: 560 },
    { id: 'tool', screenX: 740, screenY: 20, width: 600, height: 560 },
  ],
  checkpoint: { x: 800, y: 440 },
  checkpoints: [
    { x: 115, y: 460 },
    { x: 380, y: 460 },
    { x: 800, y: 440 },
    { x: 1190, y: 280 },
  ],
  key: { x: 1190, y: 240 },
  portal: { x: 1400, y: 260 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 480,
    gapRight: 710,
    bridgeY: 460,
    maxSeamGap: 32,
    platform: { x: 470, y: 460, w: 250, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  hiddenPlatforms: [
    { x: 1040, y: 345, w: 92, h: 18 },
  ],
  platforms: [
    { x: 40, y: 460, w: 440, h: 20 },
    { x: 710, y: 440, w: 180, h: 20 },
    { x: 1120, y: 280, w: 140, h: 20 },
    { x: 1320, y: 300, w: 160, h: 20 },
  ],
  movingPlatforms: [
    { x: 930, y: 420, w: 92, h: 18, endX: 930, endY: 300, periodTicks: 210, style: 'saw_cart' },
  ],
  beatPlatforms: [
    { x: 1020, y: 310, w: 80, h: 18, group: 0, periodTicks: 135 },
  ],
  boostPads: [
    { x: 180, y: 448, w: 72, h: 12, dirX: 1, speed: 9.8, durationTicks: 28, hidden: true },
  ],
  parryOrbs: [
    { x: 1285, y: 245, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  hazards: [
    { kind: 'saw', x: 350, y: 380, radius: 20, endX: 350, endY: 440, periodTicks: 220, phase: 0 },
    { kind: 'saw', x: 590, y: 360, radius: 20, endX: 590, endY: 430, periodTicks: 230, phase: 60 },
    { kind: 'spikes', x: 1265, y: 335, w: 48, h: 18, dir: 'up', pogoable: true },
  ],
  shards: [
    { x: 350, y: 315 },
    { x: 590, y: 300 },
    { x: 976, y: 255 },
    { x: 1190, y: 195 },
    { x: 1400, y: 215 },
  ],
}
