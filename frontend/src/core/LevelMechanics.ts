import {
  BARREL_ENTRY_GRACE_TICKS,
  BARREL_LAUNCH_HOLD_TICKS,
  BARREL_RECAPTURE_COOLDOWN_TICKS,
  CEILING_CORNER_NUDGE_PX,
  DEFAULT_BARREL_AUTO_FIRE_TICKS,
  DEFAULT_BARREL_POWER,
  DEFAULT_BARREL_RADIUS,
  DEFAULT_BEAT_PERIOD_TICKS,
  DEFAULT_BOOST_DURATION_TICKS,
  DEFAULT_BOOST_SPEED,
  DEFAULT_CRUMBLE_HOLD_TICKS,
  DEFAULT_CRUMBLE_RESPAWN_TICKS,
  DEFAULT_ENEMY_BOUNCE_VY,
  DEFAULT_ENEMY_HEIGHT,
  DEFAULT_ENEMY_SPEED,
  DEFAULT_ENEMY_WIDTH,
  DEFAULT_LASER_ON_TICKS,
  DEFAULT_LASER_PERIOD_TICKS,
  DEFAULT_LASER_WARN_TICKS,
  DEFAULT_MOVING_PERIOD_TICKS,
  DEFAULT_PARRY_BOUNCE_VY,
  DEFAULT_PARRY_RADIUS,
  DEFAULT_PARRY_RESPAWN_TICKS,
  ENEMY_RESPAWN_TICKS,
  JUMP_VELOCITY,
  PLAYER_SIZE,
  POGO_BOUNCE_VY,
  SPRING_PULSE_TICKS,
  TOOL_CATCH_BAND_BOTTOM_OFFSET,
  TOOL_CATCH_BAND_TOP_OFFSET,
  TOOL_CATCH_BOUNCE_VY,
  TOOL_CATCH_COOLDOWN_TICKS,
  TOOL_SLOW_TIME_FACTOR,
  WALL_JUMP_LOCK_TICKS,
  WALL_JUMP_PUSH_X,
} from '../utils/constants'
import type {
  BarrelCannon,
  BeatPlatform,
  CrumblePlatform,
  EnemySpec,
  GameWindow,
  LaserHazard,
  LevelData,
  LevelRuntime,
  MovingPlatform,
  ParryOrb,
  Platform,
  Point,
  Rect,
  SawHazard,
} from '../utils/types'

export type LaserPhase = 'off' | 'warn' | 'on'

export interface MechanicStepEvents {
  sprung: boolean
  boosted: boolean
  parried: boolean
  barrelEntered: boolean
  barrelFired: boolean
  stomped: boolean
  pogoed: boolean
  crumbled: boolean
  wallJumped: boolean
  toolCaught: boolean
  hurt: boolean
}

export function createMechanicEvents(): MechanicStepEvents {
  return {
    sprung: false,
    boosted: false,
    parried: false,
    barrelEntered: false,
    barrelFired: false,
    stomped: false,
    pogoed: false,
    crumbled: false,
    wallJumped: false,
    toolCaught: false,
    hurt: false,
  }
}

export function getLevelCheckpoints(level: LevelData): Point[] {
  if (level.checkpoints && level.checkpoints.length > 0) return level.checkpoints
  return level.checkpoint ? [level.checkpoint] : []
}

export function isToolCoveringAnyThreat(
  level: LevelData,
  runtime: LevelRuntime,
  tool?: GameWindow,
): boolean {
  if (!level.windowAssist || !tool) return false
  const box: Rect = { x: tool.screenX, y: tool.screenY, w: tool.width, h: tool.height }
  const hTick = runtime.hazardTickCount
  if (level.enemies) {
    for (let i = 0; i < level.enemies.length; i += 1) {
      if ((runtime.enemyCooldowns[i] ?? 0) !== 0) continue
      if (rectsOverlap(box, getEnemyRect(level.enemies[i]!, hTick))) return true
    }
  }
  if (level.hazards) {
    for (const h of level.hazards) {
      if (h.kind === 'laser' && rectsOverlap(box, h)) return true
      if (h.kind === 'saw') {
        const c = getSawCenter(h, hTick)
        if (circleTouchesRect(c, h.radius, box)) return true
      }
    }
  }
  return false
}

export function tryToolWindowCatch(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; vy: number; isGrounded: boolean },
  previousBottom: number,
  tool: GameWindow | undefined,
  events: MechanicStepEvents,
): boolean {
  if (!level.windowAssist || !tool || runtime.toolCatchCooldown > 0) return false
  if (player.isGrounded || player.vy <= 2.2) return false
  const centerX = player.x + PLAYER_SIZE / 2
  if (centerX < tool.screenX + 8 || centerX > tool.screenX + tool.width - 8) return false
  const bandTop = tool.screenY + tool.height - TOOL_CATCH_BAND_TOP_OFFSET
  const bandBottom = tool.screenY + tool.height - TOOL_CATCH_BAND_BOTTOM_OFFSET
  const bottom = player.y + PLAYER_SIZE
  if (bottom < bandTop || previousBottom > bandBottom) return false
  player.y = Math.min(player.y, bandTop + 14 - PLAYER_SIZE)
  player.vy = TOOL_CATCH_BOUNCE_VY
  player.isGrounded = false
  runtime.waterJumpActive = false
  runtime.toolCatchCooldown = TOOL_CATCH_COOLDOWN_TICKS
  events.toolCaught = true
  return true
}

export function getMovingPlatformRect(spec: MovingPlatform, tickCount: number): Rect {
  const period = Math.max(2, spec.periodTicks ?? DEFAULT_MOVING_PERIOD_TICKS)
  const phase = spec.phase ?? 0
  const u = (1 - Math.cos(((tickCount + phase) / period) * Math.PI * 2)) * 0.5
  return {
    x: spec.x + (spec.endX - spec.x) * u,
    y: spec.y + (spec.endY - spec.y) * u,
    w: spec.w,
    h: spec.h,
  }
}

export function isCrumbleSolid(spec: CrumblePlatform, timer: number): boolean {
  const hold = spec.holdTicks ?? DEFAULT_CRUMBLE_HOLD_TICKS
  return timer <= hold
}

export function isBeatPlatformActive(spec: BeatPlatform, tickCount: number): boolean {
  const period = Math.max(10, spec.periodTicks ?? DEFAULT_BEAT_PERIOD_TICKS)
  const activeGroup = Math.floor(tickCount / period) % 2
  return spec.group === activeGroup
}

export function getBeatGroup(level: LevelData, tickCount: number): 0 | 1 {
  const period = Math.max(10, level.beatPlatforms?.[0]?.periodTicks ?? DEFAULT_BEAT_PERIOD_TICKS)
  return (Math.floor(tickCount / period) % 2) as 0 | 1
}

export function getBarrelAngleRad(spec: BarrelCannon, tickCount: number): number {
  const sweep = spec.sweepDeg ?? 0
  if (!sweep) return (spec.angleDeg * Math.PI) / 180
  const period = Math.max(20, spec.sweepPeriodTicks ?? 120)
  const deg = spec.angleDeg + Math.sin((tickCount / period) * Math.PI * 2) * sweep
  return (deg * Math.PI) / 180
}

export function getSawCenter(spec: SawHazard, tickCount: number): Point {
  if (spec.endX === undefined && spec.endY === undefined) return { x: spec.x, y: spec.y }
  const endX = spec.endX ?? spec.x
  const endY = spec.endY ?? spec.y
  const period = Math.max(2, spec.periodTicks ?? DEFAULT_MOVING_PERIOD_TICKS)
  const phase = spec.phase ?? 0
  const u = (1 - Math.cos(((tickCount + phase) / period) * Math.PI * 2)) * 0.5
  return {
    x: spec.x + (endX - spec.x) * u,
    y: spec.y + (endY - spec.y) * u,
  }
}

export function getLaserPhase(spec: LaserHazard, tickCount: number): LaserPhase {
  const period = Math.max(20, spec.periodTicks ?? DEFAULT_LASER_PERIOD_TICKS)
  const onTicks = Math.max(1, Math.min(period - 1, spec.onTicks ?? DEFAULT_LASER_ON_TICKS))
  const warnTicks = Math.max(0, Math.min(period - onTicks, spec.warnTicks ?? DEFAULT_LASER_WARN_TICKS))
  const phase = ((tickCount + (spec.phase ?? 0)) % period + period) % period
  if (phase >= period - onTicks) return 'on'
  if (phase >= period - onTicks - warnTicks) return 'warn'
  return 'off'
}

export function getEnemyRect(spec: EnemySpec, tickCount: number): Rect {
  const w = spec.w ?? DEFAULT_ENEMY_WIDTH
  const h = spec.h ?? DEFAULT_ENEMY_HEIGHT
  const minX = Math.min(spec.patrolLeft, spec.patrolRight)
  const maxX = Math.max(spec.patrolLeft, spec.patrolRight)
  const span = maxX - minX
  if (span <= 0.5) return { x: spec.x, y: spec.y, w, h }
  const speed = Math.max(0.2, spec.speed ?? DEFAULT_ENEMY_SPEED)
  const halfCycle = span / speed
  const cycle = halfCycle * 2
  const startOffset = Math.max(0, Math.min(span, spec.x - minX)) / speed
  const t = ((tickCount + startOffset) % cycle + cycle) % cycle
  const dist = t <= halfCycle ? t * speed : (cycle - t) * speed
  return { x: minX + dist, y: spec.y, w, h }
}

export function isRectVisibleByXray(box: Rect, runtime: LevelRuntime): boolean {
  if (!runtime.xrayActive || !runtime.xrayRect) return false
  return rectContains(runtime.xrayRect, box)
}

export function isParryOrbVisible(orb: ParryOrb, runtime: LevelRuntime): boolean {
  if (!orb.hidden) return true
  const r = orb.radius ?? DEFAULT_PARRY_RADIUS
  return isRectVisibleByXray({ x: orb.x - r, y: orb.y - r, w: r * 2, h: r * 2 }, runtime)
}

export function isSpringVisible(spring: { x: number; y: number; w: number; h: number; hidden?: boolean }, runtime: LevelRuntime): boolean {
  if (!spring.hidden) return true
  return isRectVisibleByXray(spring, runtime)
}

export function isBoostPadVisible(pad: { x: number; y: number; w: number; h: number; hidden?: boolean }, runtime: LevelRuntime): boolean {
  if (!pad.hidden) return true
  return isRectVisibleByXray(pad, runtime)
}

export function isBarrelVisible(barrel: { x: number; y: number; radius?: number; hidden?: boolean }, runtime: LevelRuntime): boolean {
  if (!barrel.hidden) return true
  const r = barrel.radius ?? DEFAULT_BARREL_RADIUS
  return isRectVisibleByXray({ x: barrel.x - r, y: barrel.y - r, w: r * 2, h: r * 2 }, runtime)
}

export function collectDynamicPlatforms(level: LevelData, runtime: LevelRuntime): Platform[] {
  const platforms: Platform[] = []
  if (level.movingPlatforms) {
    for (const mp of level.movingPlatforms) {
      platforms.push(getMovingPlatformRect(mp, runtime.tickCount))
    }
  }
  if (level.crumblePlatforms) {
    for (let i = 0; i < level.crumblePlatforms.length; i += 1) {
      const cp = level.crumblePlatforms[i]!
      const timer = runtime.crumbleTimers[i] ?? 0
      if (isCrumbleSolid(cp, timer)) platforms.push(cp)
    }
  }
  if (level.beatPlatforms) {
    for (const bp of level.beatPlatforms) {
      if (isBeatPlatformActive(bp, runtime.tickCount)) platforms.push(bp)
    }
  }
  if (level.walls) {
    for (const wall of level.walls) platforms.push(wall)
  }
  return platforms
}

export function advanceMechanicTimers(
  level: LevelData,
  runtime: LevelRuntime,
  events: MechanicStepEvents,
  tool?: GameWindow,
): void {
  runtime.tickCount += 1
  runtime.slowFieldActive = isToolCoveringAnyThreat(level, runtime, tool)
  runtime.hazardTickCount += runtime.slowFieldActive ? TOOL_SLOW_TIME_FACTOR : 1
  runtime.beatGroup = getBeatGroup(level, runtime.tickCount)
  if (runtime.respawnInvulnTicks > 0) runtime.respawnInvulnTicks -= 1
  if (runtime.toolCatchCooldown > 0) runtime.toolCatchCooldown -= 1

  if (level.crumblePlatforms) {
    ensureLength(runtime.crumbleTimers, level.crumblePlatforms.length, 0)
    for (let i = 0; i < level.crumblePlatforms.length; i += 1) {
      const cp = level.crumblePlatforms[i]!
      const hold = cp.holdTicks ?? DEFAULT_CRUMBLE_HOLD_TICKS
      const respawn = cp.respawnTicks ?? DEFAULT_CRUMBLE_RESPAWN_TICKS
      const cur = runtime.crumbleTimers[i] ?? 0
      if (cur <= 0) continue
      const next = cur + 1
      if (cur <= hold && next > hold) events.crumbled = true
      runtime.crumbleTimers[i] = next > hold + respawn ? 0 : next
    }
  }
  if (level.parryOrbs) {
    ensureLength(runtime.parryCooldowns, level.parryOrbs.length, 0)
    for (let i = 0; i < level.parryOrbs.length; i += 1) {
      const cur = runtime.parryCooldowns[i] ?? 0
      if (cur > 0) runtime.parryCooldowns[i] = cur - 1
    }
  }
  if (level.enemies) {
    ensureLength(runtime.enemyCooldowns, level.enemies.length, 0)
    for (let i = 0; i < level.enemies.length; i += 1) {
      const cur = runtime.enemyCooldowns[i] ?? 0
      if (cur > 0) runtime.enemyCooldowns[i] = cur - 1
    }
  }
  if (level.springs) {
    ensureLength(runtime.springPulseTicks, level.springs.length, 0)
    for (let i = 0; i < level.springs.length; i += 1) {
      const cur = runtime.springPulseTicks[i] ?? 0
      if (cur > 0) runtime.springPulseTicks[i] = cur - 1
    }
  }
  if (runtime.barrelCooldownTicks > 0) {
    runtime.barrelCooldownTicks -= 1
    if (runtime.barrelCooldownTicks === 0) runtime.barrelCooldownIndex = null
  }
  if (runtime.boostTicks > 0) runtime.boostTicks -= 1
  if (runtime.barrelLaunchTicks > 0) runtime.barrelLaunchTicks -= 1
  if (runtime.wallJumpLockTicks > 0) runtime.wallJumpLockTicks -= 1
}

export function carryPlayerOnMovingPlatform(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; isGrounded: boolean },
  prevTickCount: number,
): void {
  if (!player.isGrounded || !level.movingPlatforms) return
  const bottom = player.y + PLAYER_SIZE
  for (const mp of level.movingPlatforms) {
    const prev = getMovingPlatformRect(mp, prevTickCount)
    const overlaps = player.x + PLAYER_SIZE > prev.x && player.x < prev.x + prev.w
    if (!overlaps || Math.abs(bottom - prev.y) > 1.5) continue
    const next = getMovingPlatformRect(mp, runtime.tickCount)
    player.x += next.x - prev.x
    player.y += next.y - prev.y
    return
  }
}

export function triggerCrumbleUnderPlayer(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; isGrounded: boolean },
): void {
  if (!player.isGrounded || !level.crumblePlatforms) return
  ensureLength(runtime.crumbleTimers, level.crumblePlatforms.length, 0)
  const bottom = player.y + PLAYER_SIZE
  for (let i = 0; i < level.crumblePlatforms.length; i += 1) {
    if ((runtime.crumbleTimers[i] ?? 0) > 0) continue
    const cp = level.crumblePlatforms[i]!
    const overlaps = player.x + PLAYER_SIZE > cp.x && player.x < cp.x + cp.w
    if (overlaps && Math.abs(bottom - cp.y) <= 1.5) {
      runtime.crumbleTimers[i] = 1
    }
  }
}

export function handleActiveBarrel(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; vx: number; vy: number; isGrounded: boolean },
  jumpPressed: boolean,
  events: MechanicStepEvents,
): boolean {
  const idx = runtime.activeBarrelIndex
  if (idx === null) return false
  const barrel = level.barrels?.[idx]
  if (!barrel) {
    runtime.activeBarrelIndex = null
    return false
  }
  player.x = barrel.x - PLAYER_SIZE / 2
  player.y = barrel.y - PLAYER_SIZE / 2
  player.vx = 0
  player.vy = 0
  player.isGrounded = false
  runtime.barrelTimer += 1
  const autoFire = barrel.autoFireTicks ?? DEFAULT_BARREL_AUTO_FIRE_TICKS
  const manualFire = jumpPressed && runtime.barrelTimer >= BARREL_ENTRY_GRACE_TICKS
  const shouldFire = manualFire || (autoFire > 0 && runtime.barrelTimer >= autoFire)
  if (!shouldFire) return true

  const rad = getBarrelAngleRad(barrel, runtime.tickCount)
  const power = barrel.power ?? DEFAULT_BARREL_POWER
  const vx = Math.cos(rad) * power
  const vy = Math.sin(rad) * power
  player.vx = vx
  player.vy = vy
  runtime.barrelVx = vx
  runtime.barrelVy = vy
  runtime.barrelLaunchTicks = BARREL_LAUNCH_HOLD_TICKS
  runtime.activeBarrelIndex = null
  runtime.barrelTimer = 0
  runtime.barrelCooldownIndex = idx
  runtime.barrelCooldownTicks = BARREL_RECAPTURE_COOLDOWN_TICKS
  runtime.boostTicks = 0
  runtime.waterJumpActive = false
  events.barrelFired = true
  return true
}

export function tryEnterBarrel(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; vx: number; vy: number; isGrounded: boolean },
  events: MechanicStepEvents,
): boolean {
  if (!level.barrels || runtime.activeBarrelIndex !== null) return false
  const cx = player.x + PLAYER_SIZE / 2
  const cy = player.y + PLAYER_SIZE / 2
  for (let i = 0; i < level.barrels.length; i += 1) {
    if (runtime.barrelCooldownIndex === i && runtime.barrelCooldownTicks > 0) continue
    const barrel = level.barrels[i]!
    if (!isBarrelVisible(barrel, runtime)) continue
    const radius = (barrel.radius ?? DEFAULT_BARREL_RADIUS) + 6
    const dx = cx - barrel.x
    const dy = cy - barrel.y
    if (dx * dx + dy * dy <= radius * radius) {
      runtime.activeBarrelIndex = i
      runtime.barrelTimer = 0
      runtime.barrelLaunchTicks = 0
      runtime.boostTicks = 0
      player.x = barrel.x - PLAYER_SIZE / 2
      player.y = barrel.y - PLAYER_SIZE / 2
      player.vx = 0
      player.vy = 0
      player.isGrounded = false
      events.barrelEntered = true
      return true
    }
  }
  return false
}

export function resolveWallHorizontal(
  walls: readonly Rect[] | undefined,
  player: { x: number; y: number; vx: number },
  prevX: number,
): -1 | 0 | 1 {
  if (!walls || walls.length === 0) return 0
  let contact: -1 | 0 | 1 = 0
  for (const wall of walls) {
    const overlapY = player.y + PLAYER_SIZE > wall.y + 1 && player.y < wall.y + wall.h - 1
    if (!overlapY) continue
    if (player.x + PLAYER_SIZE > wall.x && prevX + PLAYER_SIZE <= wall.x + 1 && player.vx >= 0) {
      player.x = wall.x - PLAYER_SIZE
      player.vx = 0
      contact = 1
    } else if (player.x < wall.x + wall.w && prevX >= wall.x + wall.w - 1 && player.vx <= 0) {
      player.x = wall.x + wall.w
      player.vx = 0
      contact = -1
    }
  }
  return contact
}

export function detectWallTouch(
  walls: readonly Rect[] | undefined,
  player: { x: number; y: number },
): -1 | 0 | 1 {
  if (!walls || walls.length === 0) return 0
  for (const wall of walls) {
    const overlapY = player.y + PLAYER_SIZE > wall.y + 2 && player.y < wall.y + wall.h - 2
    if (!overlapY) continue
    if (Math.abs(player.x + PLAYER_SIZE - wall.x) <= 2) return 1
    if (Math.abs(player.x - (wall.x + wall.w)) <= 2) return -1
  }
  return 0
}

export function resolveWallCeiling(
  walls: readonly Rect[] | undefined,
  player: { x: number; y: number; vy: number },
  previousTop: number,
): void {
  if (!walls || walls.length === 0 || player.vy >= 0) return
  const nextTop = previousTop + player.vy
  for (const wall of walls) {
    const rightOverlap = player.x + PLAYER_SIZE - wall.x
    const leftOverlap = wall.x + wall.w - player.x
    const overlapX = rightOverlap > 1 && leftOverlap > 1
    const wallBottom = wall.y + wall.h
    if (overlapX && previousTop >= wallBottom - 1 && nextTop <= wallBottom) {
      // Head-corner correction: nudge past tiny edge clips instead of bonking the jump dead.
      if (rightOverlap <= CEILING_CORNER_NUDGE_PX) {
        player.x = wall.x - PLAYER_SIZE
        continue
      }
      if (leftOverlap <= CEILING_CORNER_NUDGE_PX) {
        player.x = wall.x + wall.w
        continue
      }
      player.y = wallBottom
      player.vy = 0
      return
    }
  }
}

export function triggerWallJump(
  runtime: LevelRuntime,
  player: {
    vx: number
    vy: number
    coyoteFrames: number
    jumpBufferFrames: number
    wallCoyoteFrames?: number
    wallCoyoteDir?: -1 | 0 | 1
    jumpCutReady?: boolean
  },
  wallDir: -1 | 1,
  events: MechanicStepEvents,
): void {
  const pushVx = -wallDir * WALL_JUMP_PUSH_X
  player.vy = JUMP_VELOCITY
  player.vx = pushVx
  player.coyoteFrames = 0
  player.jumpBufferFrames = 0
  player.wallCoyoteFrames = 0
  player.wallCoyoteDir = 0
  player.jumpCutReady = true
  runtime.wallJumpVx = pushVx
  runtime.wallJumpLockTicks = WALL_JUMP_LOCK_TICKS
  runtime.boostTicks = 0
  runtime.barrelLaunchTicks = 0
  runtime.wallSlideDir = 0
  events.wallJumped = true
}

export function checkSpringsAndBoosts(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; vx: number; vy: number; isGrounded: boolean },
  events: MechanicStepEvents,
): void {
  const box = { x: player.x, y: player.y, w: PLAYER_SIZE, h: PLAYER_SIZE }
  if (level.springs) {
    ensureLength(runtime.springPulseTicks, level.springs.length, 0)
    for (let i = 0; i < level.springs.length; i += 1) {
      const spring = level.springs[i]!
      if (!isSpringVisible(spring, runtime)) continue
      if (!rectsOverlap(box, spring)) continue
      if ((runtime.springPulseTicks[i] ?? 0) > SPRING_PULSE_TICKS - 4) continue
      const dir = spring.dir ?? 'up'
      player.vy = spring.vy
      player.isGrounded = false
      runtime.waterJumpActive = false
      runtime.barrelLaunchTicks = 0
      if (dir === 'right' || dir === 'up_right') {
        const vx = Math.abs(spring.vx ?? 10.5)
        player.vx = vx
        runtime.boostTicks = 18
        runtime.boostDirX = 1
        runtime.boostSpeed = vx
      } else if (dir === 'left' || dir === 'up_left') {
        const vx = Math.abs(spring.vx ?? 10.5)
        player.vx = -vx
        runtime.boostTicks = 18
        runtime.boostDirX = -1
        runtime.boostSpeed = vx
      }
      runtime.springPulseTicks[i] = SPRING_PULSE_TICKS
      events.sprung = true
      break
    }
  }
  if (level.boostPads) {
    for (const pad of level.boostPads) {
      if (!isBoostPadVisible(pad, runtime)) continue
      if (!rectsOverlap(box, pad)) continue
      const speed = pad.speed ?? DEFAULT_BOOST_SPEED
      const duration = pad.durationTicks ?? DEFAULT_BOOST_DURATION_TICKS
      const alreadySame = runtime.boostTicks > duration - 4 && runtime.boostDirX === pad.dirX
      runtime.boostTicks = duration
      runtime.boostDirX = pad.dirX
      runtime.boostSpeed = speed
      player.vx = pad.dirX * speed
      if (!alreadySame) events.boosted = true
      break
    }
  }
}

export function checkParryOrbs(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; vy: number; isGrounded: boolean; coyoteFrames: number; jumpBufferFrames: number },
  jumpPressed: boolean,
  events: MechanicStepEvents,
): void {
  if (!level.parryOrbs) return
  ensureLength(runtime.parryCooldowns, level.parryOrbs.length, 0)
  const box = { x: player.x - 3, y: player.y - 3, w: PLAYER_SIZE + 6, h: PLAYER_SIZE + 6 }
  for (let i = 0; i < level.parryOrbs.length; i += 1) {
    if ((runtime.parryCooldowns[i] ?? 0) > 0) continue
    const orb = level.parryOrbs[i]!
    if (!isParryOrbVisible(orb, runtime)) continue
    const radius = orb.radius ?? DEFAULT_PARRY_RADIUS
    if (!circleTouchesRect(orb, radius, box)) continue
    if (player.isGrounded && !jumpPressed) continue
    player.vy = orb.bounceVy ?? DEFAULT_PARRY_BOUNCE_VY
    player.isGrounded = false
    player.coyoteFrames = 0
    player.jumpBufferFrames = 0
    runtime.waterJumpActive = false
    runtime.parryCooldowns[i] = orb.respawnTicks ?? DEFAULT_PARRY_RESPAWN_TICKS
    events.parried = true
    return
  }
}

export function checkEnemiesAndHazards(
  level: LevelData,
  runtime: LevelRuntime,
  player: { x: number; y: number; vy: number; isGrounded: boolean },
  previousBottom: number,
  events: MechanicStepEvents,
): void {
  const playerBox = { x: player.x, y: player.y, w: PLAYER_SIZE, h: PLAYER_SIZE }
  const hTick = runtime.hazardTickCount
  const invulnerable = runtime.respawnInvulnTicks > 0

  if (level.enemies) {
    ensureLength(runtime.enemyCooldowns, level.enemies.length, 0)
    for (let i = 0; i < level.enemies.length; i += 1) {
      if ((runtime.enemyCooldowns[i] ?? 0) !== 0) continue
      const spec = level.enemies[i]!
      const rect = getEnemyRect(spec, hTick)
      if (!rectsOverlap(playerBox, rect)) continue
      const stomp = player.vy >= 0 && previousBottom <= rect.y + rect.h * 0.58
      if (stomp) {
        player.y = rect.y - PLAYER_SIZE
        player.vy = spec.bounceVy ?? DEFAULT_ENEMY_BOUNCE_VY
        player.isGrounded = false
        runtime.enemyCooldowns[i] = spec.respawn ? ENEMY_RESPAWN_TICKS : -1
        events.stomped = true
      } else if (!invulnerable) {
        events.hurt = true
        return
      }
    }
  }

  if (!level.hazards) return
  for (const hazard of level.hazards) {
    if (hazard.kind === 'spikes') {
      const insetX = Math.min(3, hazard.w * 0.2)
      const insetY = Math.min(3, hazard.h * 0.2)
      const box = { x: hazard.x + insetX, y: hazard.y + insetY, w: Math.max(2, hazard.w - insetX * 2), h: Math.max(2, hazard.h - insetY * 2) }
      if (!rectsOverlap(playerBox, box)) continue
      if (hazard.pogoable && player.vy >= 0 && previousBottom <= hazard.y + 10) {
        player.y = hazard.y - PLAYER_SIZE
        player.vy = POGO_BOUNCE_VY
        player.isGrounded = false
        events.pogoed = true
        continue
      }
      if (!invulnerable) {
        events.hurt = true
        return
      }
    }
    if (hazard.kind === 'saw') {
      const center = getSawCenter(hazard, hTick)
      const hitRadius = Math.max(4, hazard.radius - 3)
      if (!circleTouchesRect(center, hitRadius, playerBox)) continue
      if (hazard.pogoable && player.vy >= 0 && previousBottom <= center.y - hazard.radius * 0.1) {
        player.y = center.y - hazard.radius - PLAYER_SIZE
        player.vy = POGO_BOUNCE_VY
        player.isGrounded = false
        events.pogoed = true
        continue
      }
      if (!invulnerable) {
        events.hurt = true
        return
      }
    }
    if (hazard.kind === 'laser' && getLaserPhase(hazard, hTick) === 'on' && rectsOverlap(playerBox, hazard)) {
      if (!invulnerable) {
        events.hurt = true
        return
      }
    }
  }
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return outer.x <= inner.x && outer.x + outer.w >= inner.x + inner.w &&
    outer.y <= inner.y && outer.y + outer.h >= inner.y + inner.h
}

function circleTouchesRect(center: Point, radius: number, rect: Rect): boolean {
  const nearestX = Math.max(rect.x, Math.min(center.x, rect.x + rect.w))
  const nearestY = Math.max(rect.y, Math.min(center.y, rect.y + rect.h))
  const dx = center.x - nearestX
  const dy = center.y - nearestY
  return dx * dx + dy * dy <= radius * radius
}

function ensureLength(arr: number[], length: number, fillValue: number): void {
  while (arr.length < length) arr.push(fillValue)
}
