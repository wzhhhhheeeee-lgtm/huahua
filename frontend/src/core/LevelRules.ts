import { CoordinateMapper } from './CoordinateMapper'
import { collectDynamicPlatforms, rectContains } from './LevelMechanics'
import { getWaterLevel, WATER_PISTON_Y } from '../levels/level2'
import { PLAYER_SIZE } from '../utils/constants'
import type {
  GameWindow,
  LevelData,
  LevelRuntime,
  Platform,
  Player,
  WindZone,
} from '../utils/types'

export function createInitialRuntime(level: LevelData): LevelRuntime {
  const poolBottom = level.pool ? level.pool.y + level.pool.h : 0
  return {
    checkpointReached: false,
    reachedCheckpointMask: 0,
    activeCheckpoint: null,
    respawnInvulnTicks: 0,
    hazardTickCount: 0,
    slowFieldActive: false,
    toolCatchCooldown: 0,
    stitchActive: false,
    stitchSeamX: null,
    waterLevel: poolBottom,
    waterBounds: level.pool ? { x: level.pool.x, y: level.pool.y, w: level.pool.w, h: level.pool.h } : null,
    portalCharging: false,
    portalChargeRatio: 0,
    waterJumpActive: false,
    xrayActive: false,
    xrayRect: null,
    loopActive: false,
    loopFountainActive: false,
    collectedShards: 0,
    tickCount: 0,
    crumbleTimers: level.crumblePlatforms ? level.crumblePlatforms.map(() => 0) : [],
    parryCooldowns: level.parryOrbs ? level.parryOrbs.map(() => 0) : [],
    enemyCooldowns: level.enemies ? level.enemies.map(() => 0) : [],
    springPulseTicks: level.springs ? level.springs.map(() => 0) : [],
    boostTicks: 0,
    boostDirX: 1,
    boostSpeed: 0,
    activeBarrelIndex: null,
    barrelTimer: 0,
    barrelCooldownIndex: null,
    barrelCooldownTicks: 0,
    barrelLaunchTicks: 0,
    barrelVx: 0,
    barrelVy: 0,
    wallSlideDir: 0,
    wallJumpLockTicks: 0,
    wallJumpVx: 0,
    beatGroup: 0,
  }
}

export function refreshLevelRuntime(
  level: LevelData,
  runtime: LevelRuntime,
  windows: readonly GameWindow[],
): void {
  const main = windows.find((item) => item.id === 'main')
  const tool = windows.find((item) => item.id !== 'main')

  updateStitch(level, runtime, main, tool)
  updateWater(level, runtime, main, tool)
  updateXray(level, runtime, main, tool)
  updateLoop(level, runtime, main, tool)
}

export function getActiveLevelPlatforms(
  level: LevelData,
  runtime: LevelRuntime,
): Platform[] {
  const platforms = [...level.platforms]
  if (level.stitch && runtime.stitchActive) {
    platforms.push(level.stitch.platform)
  }
  if (runtime.xrayActive && runtime.xrayRect && level.hiddenPlatforms) {
    for (const hidden of level.hiddenPlatforms) {
      if (rectContains(runtime.xrayRect, hidden)) {
        platforms.push(hidden)
      }
    }
  }
  const dynamic = collectDynamicPlatforms(level, runtime)
  if (dynamic.length > 0) platforms.push(...dynamic)
  return platforms
}

export function getActiveWindZone(level: LevelData, player: Player): WindZone | null {
  const zones = level.wind?.zones ?? []
  for (const zone of zones) {
    if (
      player.x + PLAYER_SIZE > zone.x &&
      player.x < zone.x + zone.w &&
      player.y + PLAYER_SIZE > zone.y &&
      player.y < zone.y + zone.h
    ) {
      return zone
    }
  }
  return null
}

export function isWindBlocked(zone: WindZone, tool: GameWindow): boolean {
  return rectContains({ x: tool.screenX, y: tool.screenY, w: tool.width, h: tool.height }, zone.vent)
}

function updateStitch(
  level: LevelData,
  runtime: LevelRuntime,
  main?: GameWindow,
  tool?: GameWindow,
): void {
  const config = level.stitch
  if (!config || !main || !tool) {
    runtime.stitchActive = false
    runtime.stitchSeamX = null
    return
  }
  const [left, right] = main.screenX <= tool.screenX ? [main, tool] : [tool, main]
  const seamGap = right.screenX - (left.screenX + left.width)
  const seamX = (left.screenX + left.width + right.screenX) / 2
  const coversBridgeY = coversY(left, config.bridgeY) && coversY(right, config.bridgeY)
  const spansGap =
    left.screenX <= config.gapLeft &&
    right.screenX + right.width >= config.gapRight &&
    seamX >= config.gapLeft - 220 &&
    seamX <= config.gapRight + 220
  const active =
    coversBridgeY && spansGap && seamGap <= config.maxSeamGap && seamGap >= -120

  runtime.stitchActive = active
  runtime.stitchSeamX = active ? Math.round(seamX) : null
}

function coversY(windowRect: GameWindow, y: number): boolean {
  return windowRect.screenY <= y - 12 && windowRect.screenY + windowRect.height >= y + 12
}

function updateWater(
  level: LevelData,
  runtime: LevelRuntime,
  main?: GameWindow,
  tool?: GameWindow,
): void {
  const pool = level.pool
  if (!pool || !main) {
    runtime.waterLevel = 0
    runtime.waterBounds = null
    return
  }
  const poolRightLimit = pool.x + pool.w
  let squeezedRight = Math.min(poolRightLimit, main.screenX + main.width - 30)
  if (runtime.physicalWaterReferenceWidth !== undefined) {
    // A short native resize must work even when browser chrome limits the minimum width.
    const narrowedBy = Math.max(0, runtime.physicalWaterReferenceWidth - main.width)
    squeezedRight = Math.min(squeezedRight, poolRightLimit - 3 * narrowedBy)
  }
  const pistonY = pool.pistonY ?? WATER_PISTON_Y
  if (tool && coversY(tool, pistonY) && tool.screenX > pool.x + 100 && tool.screenX < squeezedRight) {
    squeezedRight = tool.screenX
  }
  const poolBottom = pool.y + pool.h
  const fluidWidth = Math.max(100, squeezedRight - pool.x)
  runtime.waterLevel = pool.area !== undefined
    ? Math.max(pool.y, poolBottom - pool.area / Math.max(80, fluidWidth))
    : getWaterLevel(fluidWidth)
  runtime.waterBounds = { x: pool.x, y: pool.y, w: fluidWidth, h: pool.h }
}

function updateXray(
  level: LevelData,
  runtime: LevelRuntime,
  main?: GameWindow,
  tool?: GameWindow,
): void {
  if (!level.xray || !main || !tool || runtime.waterLevel < (level.xray.minWaterSurfaceY ?? 0)) {
    runtime.xrayActive = false
    runtime.xrayRect = null
    return
  }
  const intersection = CoordinateMapper.rectIntersection(main, tool)
  const area = intersection ? intersection.w * intersection.h : 0
  runtime.xrayActive = area >= level.xray.minOverlapArea
  runtime.xrayRect = runtime.xrayActive ? intersection : null
}

function updateLoop(
  level: LevelData,
  runtime: LevelRuntime,
  main?: GameWindow,
  tool?: GameWindow,
): void {
  const config = level.loop
  if (!config || !main || !tool) {
    runtime.loopActive = false
  } else {
    const overlapX =
      Math.min(main.screenX + main.width, tool.screenX + tool.width) -
      Math.max(main.screenX, tool.screenX)
    const gapY = tool.screenY - (main.screenY + main.height)
    const shaftX = config.shaftX ?? level.portal.x
    const coversShaft = shaftX >= Math.max(main.screenX, tool.screenX) + PLAYER_SIZE &&
      shaftX <= Math.min(main.screenX + main.width, tool.screenX + tool.width) - PLAYER_SIZE
    runtime.loopActive =
      coversShaft &&
      gapY >= -80 &&
      gapY <= config.triggerPadding &&
      overlapX >= config.minHorizontalOverlap
  }

  if (!runtime.loopActive) runtime.loopFountainActive = false
}
