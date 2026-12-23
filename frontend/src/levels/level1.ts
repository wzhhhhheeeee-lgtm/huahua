import { XRAY_MIN_OVERLAP_AREA } from '../utils/constants'
import type { GameWindow, LevelData, Point, Rect } from '../utils/types'

const initialWindows: GameWindow[] = [
  { id: 'main', screenX: 0, screenY: 20, width: 620, height: 520 },
  { id: 'tool', screenX: 720, screenY: 20, width: 600, height: 520 },
]

// Presentation anchor for the lighthouse tower at the far end of the level.
export const LIGHTHOUSE_TOWER: Rect = { x: 1282, y: 96, w: 46, h: 204 }
export const LIGHTHOUSE_BASE: Rect = { x: 1272, y: 300, w: 66, h: 18 }
export const LIGHTHOUSE_LAMP: Point = { x: 1312, y: 106 }

export const level1: LevelData = {
  id: 1,
  name: '断桥灯塔',
  windowAssist: true,
  hint: '把工具窗贴到主窗右边接出绿桥，同时盖住桥右侧的风口。上方疾风天台融合弹簧、云块、粉球与隐藏木桶炮，右侧还有紫刺秘窟等你探索！',
  worldWidth: 1620,
  worldHeight: 720,
  spawn: { x: 80, y: 320 },
  initialWindows,
  checkpoint: { x: 826, y: 400 },
  checkpoints: [
    { x: 105, y: 400 },
    { x: 478, y: 400 },
    { x: 826, y: 400 },
    { x: 1430, y: 260 },
  ],
  key: { x: 1052, y: 238 },
  portal: { x: 1178, y: 217 },
  minWindowWidth: 300,
  stitch: {
    gapLeft: 540,
    gapRight: 760,
    bridgeY: 400,
    maxSeamGap: 32,
    platform: { x: 530, y: 400, w: 240, h: 20 },
  },
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA },
  wind: {
    zones: [{
      x: 378, y: 205, w: 342, h: 310, dirX: -1, strength: 8,
      vent: { x: 700, y: 315, w: 20, h: 92 },
    }],
  },
  shards: [
    { x: 60, y: 260 },
    { x: 240, y: 340 },
    { x: 95, y: 130 },
    { x: 440, y: 180 },
    { x: 450, y: 182 },
    { x: 760, y: 340 },
    { x: 1260, y: 232 },
    { x: 260, y: 112 },
    { x: 575, y: 115 },
    { x: 910, y: 130 },
    { x: 1475, y: 185 },
  ],
  platforms: [
    { x: 40, y: 400, w: 140, h: 20 },
    { x: 235, y: 365, w: 130, h: 20 },
    { x: 425, y: 400, w: 115, h: 20 },
    { x: 760, y: 400, w: 148, h: 20 },
    { x: 883, y: 326, w: 89, h: 20 },
    { x: 1004, y: 268, w: 88, h: 20 },
    { x: 1115, y: 250, w: 144, h: 20 },
    { x: 48, y: 300, w: 72, h: 20 },
    { x: 300, y: 300, w: 64, h: 20 },
    { x: 30, y: 210, w: 80, h: 20 },
    // Upper sky speedway (spring, crumble, and parry bonus route)
    { x: 170, y: 155, w: 170, h: 18 },
    { x: 820, y: 170, w: 150, h: 18 },
    // Right lighthouse secret vault (pogo spikes + barrel cannon)
    { x: 1340, y: 260, w: 180, h: 20 },
  ],
  movingPlatforms: [
    { x: 980, y: 195, w: 76, h: 16, endX: 1080, endY: 160, periodTicks: 210, style: 'lift' },
  ],
  crumblePlatforms: [
    { x: 400, y: 175, w: 96, h: 18, holdTicks: 62, respawnTicks: 90 },
  ],
  springs: [
    { x: 40, y: 194, w: 28, h: 16, vy: -13.5, vx: 6.5, dir: 'up_right' },
    { x: 1510, y: 244, w: 28, h: 16, vy: -13.5, dir: 'up', hidden: true },
  ],
  boostPads: [
    { x: 205, y: 143, w: 68, h: 12, dirX: 1, speed: 9.2, durationTicks: 22 },
  ],
  parryOrbs: [
    { x: 575, y: 155, radius: 22, bounceVy: -12.6 },
    { x: 705, y: 155, radius: 22, bounceVy: -12.6, hidden: true },
  ],
  barrels: [
    { x: 1480, y: 175, angleDeg: -145, power: 13.5, autoFireTicks: 50, hidden: true },
  ],
  hazards: [
    { kind: 'spikes', x: 1370, y: 244, w: 68, h: 16, dir: 'up', pogoable: true },
  ],
  enemies: [
    { x: 265, y: 135, patrolLeft: 185, patrolRight: 315, speed: 0.9, kind: 'goomba', respawn: true },
    { x: 1445, y: 240, patrolLeft: 1438, patrolRight: 1495, speed: 0.8, kind: 'beetle', respawn: true },
  ],
}
