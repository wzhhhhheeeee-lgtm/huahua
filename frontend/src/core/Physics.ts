import { LEVEL2_BASE_FLUID_WIDTH, getWaterLevel } from '../levels/level2'
import {
  applyAdvancedVerticalForce,
  refreshAdvancedLevelRules,
} from './AdvancedLevelRules'
import {
  advanceMechanicTimers,
  carryPlayerOnMovingPlatform,
  checkEnemiesAndHazards,
  checkParryOrbs,
  checkSpringsAndBoosts,
  createMechanicEvents,
  detectWallTouch,
  handleActiveBarrel,
  resolveWallCeiling,
  resolveWallHorizontal,
  triggerCrumbleUnderPlayer,
  triggerWallJump,
  tryEnterBarrel,
  tryToolWindowCatch,
} from './LevelMechanics'
import { getActiveLevelPlatforms, getActiveWindZone, isWindBlocked } from './LevelRules'
import type { GameState } from './GameState'
import {
  APEX_GRAVITY_FACTOR,
  APEX_VY_THRESHOLD,
  BUOYANCY_MAX_RISE,
  BUOYANCY_STRENGTH,
  COYOTE_FRAMES,
  FALL_GRAVITY_FACTOR,
  GRAVITY,
  JUMP_BUFFER_FRAMES,
  JUMP_CUT_MIN_VY,
  JUMP_CUT_MULTIPLIER,
  JUMP_VELOCITY,
  MAX_FALL_SPEED,
  PLATFORM_EDGE_FORGIVENESS_PX,
  PLAYER_SIZE,
  WALL_COYOTE_FRAMES,
  WALL_SLIDE_MAX_SPEED,
  WATER_JUMP_GAIN,
  WIND_MAX_SPEED,
} from '../utils/constants'
import type { Platform, Rect } from '../utils/types'

export interface PhysicsEvents {
  jumped: boolean
  coyoteJumped: boolean
  landed: boolean
  fellOut: boolean
  waterSplashed: boolean
  fountainStarted: boolean
  windPushed: boolean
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

export function getActivePlatforms(state: GameState): Platform[] {
  return getActiveLevelPlatforms(state.level, state.levelRuntime)
}

export function stepPhysics(
  state: GameState,
  jumpPressed = false,
  jumpHeld = true,
): PhysicsEvents {
  const mech = createMechanicEvents()
  const events: PhysicsEvents = {
    jumped: false,
    coyoteJumped: false,
    landed: false,
    fellOut: false,
    waterSplashed: false,
    fountainStarted: false,
    windPushed: false,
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
  refreshAdvancedLevelRules(state)
  if (
    state.gameCompleted ||
    state.levelRuntime.portalCharging
  ) {
    return events
  }

  const runtime = state.levelRuntime
  const player = state.player
  const tool = state.windows.find((item) => item.id !== 'main')
  const prevTickCount = runtime.tickCount
  advanceMechanicTimers(state.level, runtime, mech, tool)
  carryPlayerOnMovingPlatform(state.level, runtime, player, prevTickCount)

  if (handleActiveBarrel(state.level, runtime, player, jumpPressed, mech)) {
    player.jumpCutReady = false
    events.barrelFired = mech.barrelFired
    return events
  }

  const wasGrounded = player.isGrounded
  if (jumpPressed) {
    player.jumpBufferFrames = JUMP_BUFFER_FRAMES
  } else if (player.jumpBufferFrames > 0) {
    player.jumpBufferFrames -= 1
  }
  if (wasGrounded) {
    player.coyoteFrames = COYOTE_FRAMES
    player.wallCoyoteFrames = 0
    player.wallCoyoteDir = 0
  } else {
    if (player.coyoteFrames > 0) player.coyoteFrames -= 1
    if ((player.wallCoyoteFrames ?? 0) > 0) {
      player.wallCoyoteFrames = (player.wallCoyoteFrames ?? 0) - 1
      if (player.wallCoyoteFrames <= 0) player.wallCoyoteDir = 0
    }
  }

  const inWaterBefore = isInWater(state)
  const atWaterSurface = isAtWaterSurface(state)
  const canJump =
    player.jumpBufferFrames > 0 &&
    (wasGrounded || player.coyoteFrames > 0 || inWaterBefore || atWaterSurface)

  if (canJump) {
    if (!wasGrounded && !inWaterBefore && !atWaterSurface && player.coyoteFrames > 0) {
      events.coyoteJumped = true
    }
    player.vy = JUMP_VELOCITY
    player.jumpBufferFrames = 0
    player.coyoteFrames = 0
    player.wallCoyoteFrames = 0
    player.wallCoyoteDir = 0
    player.jumpCutReady = true
    runtime.wallSlideDir = 0
    events.jumped = true
  } else if (player.jumpBufferFrames > 0 && !wasGrounded) {
    const touchNow = runtime.wallSlideDir || detectWallTouch(state.level.walls, player)
    const wallDir: -1 | 0 | 1 =
      touchNow || ((player.wallCoyoteFrames ?? 0) > 0 ? (player.wallCoyoteDir ?? 0) : 0)
    if (wallDir !== 0) {
      triggerWallJump(runtime, player, wallDir, mech)
      events.jumped = true
      if (!touchNow) events.coyoteJumped = true
    }
  }

  player.isGrounded = false
  if (runtime.boostTicks > 0) {
    player.vx = runtime.boostDirX * runtime.boostSpeed
  } else if (runtime.barrelLaunchTicks > 0) {
    player.vx = runtime.barrelVx + player.vx * 0.28
  } else if (runtime.wallJumpLockTicks > 0) {
    player.vx = runtime.wallJumpVx
  }
  if (Math.abs(player.vx) > 0.1) {
    state.playerFacing = player.vx > 0 ? 1 : -1
  }
  events.windPushed = applyWindForce(state)
  const prevX = player.x
  player.x += player.vx
  const wallContact = resolveWallHorizontal(state.level.walls, player, prevX)
  if (wallContact !== 0 && runtime.boostTicks > 0 && Math.sign(runtime.boostDirX) === wallContact) {
    runtime.boostTicks = 0
  }
  clampToWorld(state)

  const startsWaterJump =
    events.jumped && (inWaterBefore || atWaterSurface) && Boolean(state.level.pool)
  if (startsWaterJump) {
    const pool = state.level.pool
    const baseWidth = pool?.baseFluidWidth ?? LEVEL2_BASE_FLUID_WIDTH
    const baselineY = pool?.area !== undefined
      ? Math.max(pool.y, pool.y + pool.h - pool.area / Math.max(80, baseWidth))
      : getWaterLevel(baseWidth)
    const rise = Math.max(0, baselineY - runtime.waterLevel)
    player.vy = Math.min(JUMP_VELOCITY, JUMP_VELOCITY - rise * WATER_JUMP_GAIN)
    player.jumpCutReady = false
    runtime.waterJumpActive = true
    events.waterSplashed = true
  }

  const waterJump = runtime.waterJumpActive
  const forceOutcome = applyAdvancedVerticalForce(state)
  events.fountainStarted = forceOutcome.startedNow

  if (forceOutcome.handled) {
    player.jumpCutReady = false
  } else if (inWaterBefore && !waterJump) {
    player.jumpCutReady = false
    player.vy = Math.max(
      BUOYANCY_MAX_RISE,
      player.vy + GRAVITY - BUOYANCY_STRENGTH,
    )
  } else {
    // Variable jump height: releasing jump early trims upward momentum once for crisp short hops.
    if (!jumpHeld && player.jumpCutReady && player.vy < JUMP_CUT_MIN_VY && runtime.barrelLaunchTicks <= 0) {
      player.vy *= JUMP_CUT_MULTIPLIER
      player.jumpCutReady = false
    }
    let gravityStep = GRAVITY
    if (Math.abs(player.vy) < APEX_VY_THRESHOLD && !wasGrounded && !inWaterBefore) {
      gravityStep = GRAVITY * APEX_GRAVITY_FACTOR
    } else if (player.vy > 0) {
      gravityStep = GRAVITY * FALL_GRAVITY_FACTOR
    }
    player.vy = Math.min(player.vy + gravityStep, MAX_FALL_SPEED)
  }
  if (player.vy >= 0) {
    runtime.waterJumpActive = false
    player.jumpCutReady = false
  }

  const touchForSlide = wallContact || detectWallTouch(state.level.walls, player)
  if (touchForSlide !== 0 && !wasGrounded && !inWaterBefore) {
    player.wallCoyoteFrames = WALL_COYOTE_FRAMES
    player.wallCoyoteDir = touchForSlide
  }
  if (touchForSlide !== 0 && player.vy > WALL_SLIDE_MAX_SPEED && !inWaterBefore) {
    player.vy = WALL_SLIDE_MAX_SPEED
    runtime.wallSlideDir = touchForSlide
  } else if (touchForSlide !== 0 && player.vy > 0 && !inWaterBefore) {
    runtime.wallSlideDir = touchForSlide
  } else {
    runtime.wallSlideDir = 0
  }

  const previousTop = player.y
  const previousBottom = player.y + PLAYER_SIZE
  resolveWallCeiling(state.level.walls, player, previousTop)
  resolveVerticalMovement(state, inWaterBefore, waterJump)

  if (player.isGrounded) {
    runtime.loopFountainActive = false
    runtime.wallSlideDir = 0
    runtime.barrelLaunchTicks = 0
    player.jumpCutReady = false
    triggerCrumbleUnderPlayer(state.level, runtime, player)
    if (!wasGrounded) events.landed = true
  }
  checkSpringsAndBoosts(state.level, runtime, player, mech)
  checkParryOrbs(state.level, runtime, player, jumpPressed, mech)
  tryEnterBarrel(state.level, runtime, player, mech)
  if (runtime.activeBarrelIndex === null) {
    tryToolWindowCatch(state.level, runtime, player, previousBottom, tool, mech)
    checkEnemiesAndHazards(state.level, runtime, player, previousBottom, mech)
  }
  if (
    mech.sprung ||
    mech.parried ||
    mech.pogoed ||
    mech.stomped ||
    mech.toolCaught ||
    mech.barrelEntered ||
    mech.barrelFired
  ) {
    player.jumpCutReady = false
  }

  events.sprung = mech.sprung
  events.boosted = mech.boosted
  events.parried = mech.parried
  events.barrelEntered = mech.barrelEntered
  events.barrelFired = mech.barrelFired
  events.stomped = mech.stomped
  events.pogoed = mech.pogoed
  events.crumbled = mech.crumbled
  events.wallJumped = mech.wallJumped
  events.toolCaught = mech.toolCaught
  events.hurt = mech.hurt

  if (!inWaterBefore && isInWater(state)) {
    events.waterSplashed = true
  }
  if (player.y + PLAYER_SIZE >= state.level.worldHeight) {
    events.fellOut = true
  }
  return events
}

function resolveVerticalMovement(
  state: GameState,
  inWater: boolean,
  waterJump: boolean,
): void {
  const player = state.player
  const previousBottom = player.y + PLAYER_SIZE
  const nextBottom = previousBottom + player.vy
  const waterLevel = state.levelRuntime.waterLevel
  const bounds = getWaterBounds(state)

  if (bounds && overlapsWaterHorizontally(state, bounds)) {
    if (inWater && !waterJump && player.vy < 0 && nextBottom <= waterLevel) {
      player.y = waterLevel - PLAYER_SIZE
      player.vy = 0
      player.isGrounded = true
      return
    }
    if (player.vy >= 0 && previousBottom <= waterLevel + 4 && nextBottom >= waterLevel) {
      player.y = waterLevel - PLAYER_SIZE
      player.vy = 0
      player.isGrounded = true
      return
    }
  }

  if (player.vy >= 0) landOnPlatforms(state, previousBottom, nextBottom)
  player.y += player.vy
}

function landOnPlatforms(
  state: GameState,
  previousBottom: number,
  nextBottom: number,
): void {
  const player = state.player
  for (const platform of getActivePlatforms(state)) {
    const overlapsHorizontally =
      player.x + PLAYER_SIZE + PLATFORM_EDGE_FORGIVENESS_PX > platform.x &&
      player.x - PLATFORM_EDGE_FORGIVENESS_PX < platform.x + platform.w
    const crossesPlatformTop =
      previousBottom <= platform.y + 2 &&
      nextBottom >= platform.y

    if (overlapsHorizontally && crossesPlatformTop) {
      player.y = platform.y - PLAYER_SIZE
      player.vy = 0
      player.isGrounded = true
      return
    }
  }
}

function getWaterBounds(state: GameState): Rect | null {
  return state.levelRuntime.waterBounds ?? state.level.pool ?? null
}

function applyWindForce(state: GameState): boolean {
  const zone = getActiveWindZone(state.level, state.player)
  if (!zone) return false
  const tool = state.windows.find((item) => item.id !== 'main')
  if (tool && isWindBlocked(zone, tool)) return false
  const player = state.player
  player.vx += zone.strength * zone.dirX
  player.vx = Math.max(-WIND_MAX_SPEED, Math.min(WIND_MAX_SPEED, player.vx))
  return true
}

function isInWater(state: GameState): boolean {
  const bounds = getWaterBounds(state)
  if (!bounds || !overlapsWaterHorizontally(state, bounds)) return false
  const bottom = state.player.y + PLAYER_SIZE
  return bottom > state.levelRuntime.waterLevel && state.player.y < bounds.y + bounds.h
}

function isAtWaterSurface(state: GameState): boolean {
  const bounds = getWaterBounds(state)
  if (!bounds || !overlapsWaterHorizontally(state, bounds)) return false
  return Math.abs(state.player.y + PLAYER_SIZE - state.levelRuntime.waterLevel) <= 4
}

function overlapsWaterHorizontally(state: GameState, bounds: Rect): boolean {
  const player = state.player
  return player.x + PLAYER_SIZE > bounds.x && player.x < bounds.x + bounds.w
}

function clampToWorld(state: GameState): void {
  const player = state.player
  const maxX = state.level.worldWidth - PLAYER_SIZE
  if (player.x < 0) {
    player.x = 0
    player.vx = 0
  } else if (player.x > maxX) {
    player.x = maxX
    player.vx = 0
  }
  if (player.y < 0) {
    player.y = 0
    player.vy = 0
  }
}
