import { XRAY_MIN_OVERLAP_AREA } from '../utils/constants'
import type { LevelData, Rect } from '../utils/types'

export const WATER_PISTON_Y = 500
export const WATER_AREA = 46_000
export const WATER_POOL: Rect = { x: 30, y: 140, w: 380, h: 400 }
export const LEVEL2_BASE_FLUID_WIDTH = 380

export function getWaterLevel(fluidWidth: number): number {
  const safeWidth = Math.max(80, fluidWidth)
  const poolBottom = WATER_POOL.y + WATER_POOL.h
  return Math.max(WATER_POOL.y, poolBottom - WATER_AREA / safeWidth)
}

export const level2: LevelData = {
  id: 2,
  name: '潮汐透镜',
  windowAssist: true,
  hint: '拉窄主窗或压下工具窗挤高水面跃上救生台，放水后叠窗显影隐藏台阶。右侧潮汐回廊藏有透视粉球、慢速激光、蹬墙井与紫刺秘道！',
  worldWidth: 1360,
  worldHeight: 680,
  spawn: { x: 102, y: 340 },
  initialWindows: [
    { id: 'main', screenX: 0, screenY: 10, width: 640, height: 580 },
    { id: 'tool', screenX: 680, screenY: 235, width: 340, height: 390 },
  ],
  checkpoint: { x: 112, y: 195 },
  checkpoints: [
    { x: 112, y: 195 },
    { x: 415, y: 190 },
    { x: 568, y: 137 },
    { x: 960, y: 240 },
  ],
  key: { x: 415, y: 160 },
  portal: { x: 568, y: 104 },
  pool: WATER_POOL,
  xray: { minOverlapArea: XRAY_MIN_OVERLAP_AREA, minWaterSurfaceY: 320 },
  hiddenPlatforms: [
    { x: 222, y: 153, w: 86, h: 20 },
    { x: 60, y: 96, w: 80, h: 20 },
  ],
  shards: [
    { x: 150, y: 210 },
    { x: 340, y: 175 },
    { x: 368, y: 150 },
    { x: 95, y: 45 },
    { x: 135, y: 60 },
    { x: 760, y: 200 },
    { x: 960, y: 185 },
    { x: 1110, y: 135 },
    { x: 1215, y: 155 },
  ],
  minWindowWidth: 200,
  platforms: [
    { x: 50, y: 195, w: 110, h: 20 },
    { x: 378, y: 190, w: 77, h: 20 },
    { x: 507, y: 137, w: 103, h: 20 },
    // Right Tidal Gallery (wall-jump + laser/parry + boost)
    { x: 690, y: 240, w: 130, h: 20 },
    { x: 890, y: 240, w: 140, h: 20 },
    { x: 1140, y: 210, w: 160, h: 20 },
  ],
  movingPlatforms: [
    { x: 822, y: 255, w: 66, h: 16, endX: 822, endY: 165, periodTicks: 200, style: 'lift' },
  ],
  springs: [
    { x: 695, y: 224, w: 28, h: 16, vy: -12.5, dir: 'up', hidden: true },
  ],
  boostPads: [
    { x: 920, y: 228, w: 72, h: 12, dirX: 1, speed: 9.2, durationTicks: 24, hidden: true },
  ],
  parryOrbs: [
    { x: 265, y: 275, radius: 22, bounceVy: -13.2, hidden: true },
    { x: 1085, y: 205, radius: 22, bounceVy: -12.8 },
  ],
  barrels: [
    { x: 1225, y: 155, angleDeg: -158, power: 14.5, autoFireTicks: 50, hidden: true },
  ],
  walls: [
    { x: 1035, y: 115, w: 26, h: 200 },
    { x: 1135, y: 135, w: 26, h: 200 },
  ],
  hazards: [
    { kind: 'laser', x: 755, y: 110, w: 20, h: 130, periodTicks: 210, onTicks: 34, warnTicks: 50, phase: 20 },
    { kind: 'spikes', x: 1168, y: 194, w: 56, h: 16, dir: 'up', pogoable: true },
  ],
  enemies: [
    { x: 935, y: 220, patrolLeft: 900, patrolRight: 1005, speed: 0.9, kind: 'beetle', respawn: true },
  ],
}
