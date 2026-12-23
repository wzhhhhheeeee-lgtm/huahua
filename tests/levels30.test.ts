import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GameState } from '../frontend/src/core/GameState.ts'
import {
  getBarrelAngleRad,
  getEnemyRect,
  getLaserPhase,
  getMovingPlatformRect,
  isBeatPlatformActive,
  isCrumbleSolid,
} from '../frontend/src/core/LevelMechanics.ts'
import { getActivePlatforms, stepPhysics } from '../frontend/src/core/Physics.ts'
import { LEVELS, getLevelById } from '../frontend/src/levels/index.ts'
import { getWorldForLevel, LEVEL_META, WORLDS } from '../frontend/src/levels/meta.ts'
import { LevelManager } from '../frontend/src/modules/LevelManager.ts'
import { getWindowSizeLimits } from '../frontend/src/modules/VirtualWindow.ts'
import { clampWindowToHost } from '../frontend/src/core/WindowSnapping.ts'
import { nudgeWindowByKey } from '../frontend/src/core/VirtualUiHelpers.ts'
import { BLUE_HERO_SPRITE, getHeroSpriteGeometry, getHeroWindowMinSize, PINK_HERO_SPRITE } from '../frontend/src/renderer/PixelSprites.ts'
import { PLAYER_SIZE } from '../frontend/src/utils/constants.ts'
import type { LevelData } from '../frontend/src/utils/types.ts'

function baseLevel(overrides: Partial<LevelData>): LevelData {
  return {
    id: 99,
    name: 'test',
    hint: 'test',
    worldWidth: 1000,
    worldHeight: 700,
    spawn: { x: 80, y: 380 },
    initialWindows: [
      { id: 'main', screenX: 0, screenY: 0, width: 800, height: 600 },
      { id: 'tool', screenX: 820, screenY: 0, width: 400, height: 400 },
    ],
    platforms: [{ x: 40, y: 420, w: 300, h: 20 }],
    portal: { x: 800, y: 380 },
    ...overrides,
  }
}

describe('30-level campaign integrity', () => {
  it('registers exactly 30 sequential unique levels with world and card metadata', () => {
    assert.equal(LEVELS.length, 30)
    assert.equal(WORLDS.length, 6)
    for (let id = 1; id <= 30; id += 1) {
      const level = getLevelById(id)
      assert.ok(level, `missing level ${id}`)
      assert.equal(LEVELS[id - 1]?.id, id)
      assert.ok(LEVEL_META[id], `missing LEVEL_META for level ${id}`)
      assert.ok(level.name.length > 0 && level.hint.length > 0)
      assert.equal(getWorldForLevel(id).id, LEVEL_META[id]!.worldId)
    }
  })

  it('keeps spawns, checkpoints, keys, portals, and shards valid and safe across all 30 levels', () => {
    for (const level of LEVELS) {
      const label = `L${level.id} ${level.name}`
      assert.ok(level.spawn.x >= 0 && level.spawn.x + PLAYER_SIZE <= level.worldWidth, `${label} spawn x`)
      assert.ok(level.spawn.y >= 0 && level.spawn.y + PLAYER_SIZE < level.worldHeight, `${label} spawn y`)
      assert.ok(level.portal.x >= 0 && level.portal.x <= level.worldWidth, `${label} portal x`)
      assert.ok(level.portal.y >= 0 && level.portal.y <= level.worldHeight, `${label} portal y`)
      if (level.key) {
        assert.ok(level.key.x >= 0 && level.key.x <= level.worldWidth, `${label} key x`)
        assert.ok(level.key.y >= 0 && level.key.y <= level.worldHeight, `${label} key y`)
      }
      if (level.checkpoint) {
        const cp = level.checkpoint
        const hostPlatform = level.platforms.find((p) =>
          p.y === cp.y && cp.x >= p.x && cp.x <= p.x + p.w,
        )
        assert.ok(hostPlatform, `${label} checkpoint (${cp.x},${cp.y}) must sit on a static platform`)
      }
      if (level.id >= 4) {
        assert.equal(level.windowAssist, true, `${label} should enable windowAssist`)
        assert.ok(level.checkpoints && level.checkpoints.length >= 3, `${label} should have at least 3 spaced checkpoints`)
        for (const cp of level.checkpoints!) {
          const host = level.platforms.find((p) =>
            p.y === cp.y && cp.x >= p.x && cp.x <= p.x + p.w,
          )
          assert.ok(host, `${label} spaced checkpoint (${cp.x},${cp.y}) must sit on a static platform`)
        }
      }
      if (level.shards) {
        assert.ok(level.shards.length <= 16, `${label} shards exceed bitmask budget`)
        for (const shard of level.shards) {
          assert.ok(
            shard.x >= 0 && shard.x <= level.worldWidth && shard.y >= 0 && shard.y <= level.worldHeight,
            `${label} shard out of bounds`,
          )
        }
      }

      // Drop from spawn without touching controls: player must land safely (no instant death).
      const state = new GameState()
      state.loadLevel(level)
      let survivedAndSettled = false
      for (let tick = 0; tick < 120; tick += 1) {
        const ev = stepPhysics(state)
        assert.equal(ev.hurt, false, `${label} instant hazard death at spawn on tick ${tick}`)
        assert.equal(ev.fellOut, false, `${label} fell out from spawn on tick ${tick}`)
        if (state.player.isGrounded || state.levelRuntime.activeBarrelIndex !== null) {
          survivedAndSettled = true
          break
        }
      }
      assert.ok(survivedAndSettled, `${label} did not settle safely on spawn`)
    }
  })

  it('completes the entire campaign when clearing level 30 portal', () => {
    const state = new GameState()
    const cleared: number[] = []
    const manager = new LevelManager(state, {
      onLevelChange: () => {},
      onToast: () => {},
      onPortalComplete: (id) => cleared.push(id),
    })
    manager.loadLevel(30)
    state.player.hasKey = true
    state.player.x = state.level.portal.x
    state.player.y = state.level.portal.y
    state.levelRuntime.loopActive = true
    state.levelRuntime.loopFountainActive = true
    manager.checkVictory()
    assert.equal(state.gameCompleted, true)
    assert.deepEqual(cleared, [30])
  })
})

describe('New platformer mechanics', () => {
  it('moves platforms smoothly and carries grounded player along', () => {
    const level = baseLevel({
      platforms: [],
      spawn: { x: 100, y: 384 },
      movingPlatforms: [{ x: 80, y: 400, w: 100, h: 18, endX: 200, endY: 400, periodTicks: 100 }],
    })
    const state = new GameState()
    state.loadLevel(level)
    const startRect = getMovingPlatformRect(level.movingPlatforms![0]!, 0)
    const midRect = getMovingPlatformRect(level.movingPlatforms![0]!, 50)
    assert.equal(startRect.x, 80)
    assert.equal(midRect.x, 200)

    stepPhysics(state)
    assert.equal(state.player.isGrounded, true)
    const startX = state.player.x
    for (let i = 0; i < 40; i += 1) stepPhysics(state)
    assert.ok(state.player.x > startX + 80, 'player should ride moving platform')
  })

  it('shakes, drops, and respawns crumble platforms', () => {
    const level = baseLevel({
      platforms: [],
      spawn: { x: 100, y: 384 },
      crumblePlatforms: [{ x: 80, y: 400, w: 100, h: 18, holdTicks: 10, respawnTicks: 20 }],
    })
    const state = new GameState()
    state.loadLevel(level)
    let crumbled = false
    for (let i = 0; i < 18; i += 1) {
      if (stepPhysics(state).crumbled) crumbled = true
    }
    assert.equal(crumbled, true)
    assert.equal(isCrumbleSolid(level.crumblePlatforms![0]!, state.levelRuntime.crumbleTimers[0]!), false)
    for (let i = 0; i < 25; i += 1) stepPhysics(state)
    assert.equal(isCrumbleSolid(level.crumblePlatforms![0]!, state.levelRuntime.crumbleTimers[0]!), true)
  })

  it('alternates beat platforms by group deterministically', () => {
    const p0 = { x: 0, y: 400, w: 80, h: 18, group: 0 as const, periodTicks: 60 }
    const p1 = { x: 100, y: 400, w: 80, h: 18, group: 1 as const, periodTicks: 60 }
    assert.equal(isBeatPlatformActive(p0, 0), true)
    assert.equal(isBeatPlatformActive(p1, 0), false)
    assert.equal(isBeatPlatformActive(p0, 60), false)
    assert.equal(isBeatPlatformActive(p1, 60), true)
  })

  it('launches player with springs and speed boost pads', () => {
    const level = baseLevel({
      springs: [{ x: 80, y: 404, w: 32, h: 16, vy: -16, dir: 'up' }],
      boostPads: [{ x: 200, y: 408, w: 60, h: 12, dirX: 1, speed: 10, durationTicks: 20 }],
      spawn: { x: 84, y: 404 },
    })
    const state = new GameState()
    state.loadLevel(level)
    const evSpring = stepPhysics(state)
    assert.equal(evSpring.sprung, true)
    assert.ok(state.player.vy <= -15)

    state.reset()
    state.player.x = 210
    state.player.y = 404
    const evBoost = stepPhysics(state)
    assert.equal(evBoost.boosted, true)
    assert.equal(state.player.vx, 10)
    assert.ok(state.levelRuntime.boostTicks > 0)
  })

  it('supports pink parry orbs including xray-hidden orbs', () => {
    const level = baseLevel({
      initialWindows: [
        { id: 'main', screenX: 0, screenY: 0, width: 700, height: 600 },
        { id: 'tool', screenX: 800, screenY: 0, width: 200, height: 200 },
      ],
      xray: { minOverlapArea: 10_000 },
      parryOrbs: [
        { x: 160, y: 360, radius: 18, bounceVy: -13 },
        { x: 300, y: 360, radius: 18, bounceVy: -13, hidden: true },
      ],
    })
    const state = new GameState()
    state.loadLevel(level)
    state.player.x = 152
    state.player.y = 352
    state.player.isGrounded = false
    const ev = stepPhysics(state)
    assert.equal(ev.parried, true)
    assert.ok(state.player.vy <= -12)
    assert.ok(state.levelRuntime.parryCooldowns[0]! > 0)

    // Hidden orb inactive when outside xray overlap
    state.player.x = 292
    state.player.y = 352
    state.player.isGrounded = false
    assert.equal(stepPhysics(state).parried, false)

    // Move tool window over hidden orb -> activates!
    state.upsertWindow({ id: 'tool', screenX: 200, screenY: 200, width: 240, height: 240 })
    state.player.x = 292
    state.player.y = 352
    state.player.isGrounded = false
    assert.equal(stepPhysics(state).parried, true)
  })

  it('captures player inside barrel cannon and fires on Space or autoFire', () => {
    const level = baseLevel({
      barrels: [{ x: 150, y: 380, angleDeg: -45, power: 14, autoFireTicks: 20 }],
    })
    const state = new GameState()
    state.loadLevel(level)
    assert.ok(Math.abs(getBarrelAngleRad(level.barrels![0]!, 0) + Math.PI / 4) < 0.001)
    state.player.x = 142
    state.player.y = 372
    const enter = stepPhysics(state)
    assert.equal(enter.barrelEntered, true)
    assert.equal(state.levelRuntime.activeBarrelIndex, 0)

    let fired = false
    for (let i = 0; i < 25; i += 1) {
      if (stepPhysics(state).barrelFired) {
        fired = true
        break
      }
    }
    assert.equal(fired, true)
    assert.equal(state.levelRuntime.activeBarrelIndex, null)
    assert.ok(state.player.vx > 8 && state.player.vy < -8)
  })

  it('supports wall-slide and wall-jump on solid walls', () => {
    const level = baseLevel({
      walls: [{ x: 140, y: 200, w: 30, h: 240 }],
    })
    const state = new GameState()
    state.loadLevel(level)
    state.player.x = 124
    state.player.y = 260
    state.player.vy = 10
    state.player.vx = 4
    state.player.isGrounded = false
    stepPhysics(state)
    assert.ok(state.player.vy <= 3, 'falling against wall should clamp to wall-slide speed')
    const jump = stepPhysics(state, true)
    assert.equal(jump.wallJumped, true)
    assert.ok(state.player.vx < 0 && state.player.vy < -10)
  })

  it('distinguishes pogo crystal spikes from lethal crimson spikes, saws, and lasers', () => {
    const level = baseLevel({
      hazards: [
        { kind: 'spikes', x: 120, y: 400, w: 60, h: 20, pogoable: true },
        { kind: 'spikes', x: 240, y: 400, w: 60, h: 20, pogoable: false },
        { kind: 'saw', x: 400, y: 380, radius: 20 },
        { kind: 'laser', x: 500, y: 250, w: 20, h: 170, periodTicks: 100, onTicks: 30, warnTicks: 20 },
      ],
    })
    const laser = level.hazards![3]!
    assert.equal(laser.kind, 'laser')
    assert.equal(getLaserPhase(laser, 10), 'off')
    assert.equal(getLaserPhase(laser, 55), 'warn')
    assert.equal(getLaserPhase(laser, 80), 'on')

    const state = new GameState()
    state.loadLevel(level)
    state.player.x = 140
    state.player.y = 382
    state.player.vy = 8
    state.player.isGrounded = false
    assert.equal(stepPhysics(state).pogoed, true)
    assert.ok(state.player.vy < -11)

    state.player.x = 260
    state.player.y = 392
    state.player.vy = 4
    state.player.isGrounded = false
    assert.equal(stepPhysics(state).hurt, true)

    state.player.x = 392
    state.player.y = 372
    state.player.vy = 0
    assert.equal(stepPhysics(state).hurt, true)
  })

  it('lets player stomp patrolling enemies from above and hurts on side contact', () => {
    const level = baseLevel({
      enemies: [{ x: 200, y: 400, patrolLeft: 160, patrolRight: 260, speed: 2, kind: 'goomba' }],
    })
    assert.ok(getEnemyRect(level.enemies![0]!, 20).x > 200)
    const state = new GameState()
    state.loadLevel(level)
    state.player.x = 198
    state.player.y = 384
    state.player.vy = 6
    state.player.isGrounded = false
    const ev = stepPhysics(state)
    assert.equal(ev.stomped, true)
    assert.equal(state.levelRuntime.enemyCooldowns[0], -1)

    state.reset()
    state.player.x = 194
    state.player.y = 404
    state.player.vy = 0
    assert.equal(stepPhysics(state).hurt, true)
  })

  it('syncs new runtime state cleanly across GameSnapshot round-trips', () => {
    const host = new GameState()
    host.loadLevel(getLevelById(30)!)
    host.levelRuntime.tickCount = 42
    host.levelRuntime.crumbleTimers = [5]
    host.levelRuntime.parryCooldowns = [10, 0]
    host.levelRuntime.boostTicks = 12
    host.levelRuntime.activeBarrelIndex = 0
    const viewport = new GameState()
    viewport.applySnapshot(host.createSnapshot(7))
    assert.equal(viewport.currentLevelId, 30)
    assert.equal(viewport.levelRuntime.tickCount, 42)
    assert.deepEqual(viewport.levelRuntime.crumbleTimers, [5])
    assert.deepEqual(viewport.levelRuntime.parryCooldowns, [10, 0])
    assert.equal(viewport.levelRuntime.boostTicks, 12)
    assert.equal(viewport.levelRuntime.activeBarrelIndex, 0)
    assert.ok(getActivePlatforms(viewport).length >= getLevelById(30)!.platforms.length)
  })

  it('supports spaced checkpoints, remote tool lighting, air cushion rescue, slow-mo lens, and respawn shield', () => {
    const level = baseLevel({
      windowAssist: true,
      platforms: [
        { x: 40, y: 420, w: 160, h: 20 },
        { x: 260, y: 420, w: 160, h: 20 },
        { x: 640, y: 420, w: 160, h: 20 },
      ],
      checkpoints: [
        { x: 100, y: 420 },
        { x: 320, y: 420 },
        { x: 720, y: 420 },
      ],
      hazards: [{ kind: 'saw', x: 340, y: 360, radius: 18 }],
    })
    const state = new GameState()
    state.loadLevel(level)
    const manager = new LevelManager(state, { onLevelChange: () => {}, onToast: () => {} })

    // Remote lighting works for nearby checkpoint (320 <= 80 + 340) but NOT far-ahead checkpoint (720)
    state.replaceWindows([
      { id: 'main', screenX: 0, screenY: 0, width: 900, height: 600 },
      { id: 'tool', screenX: 250, screenY: 200, width: 520, height: 300 },
    ])
    manager.checkVictory()
    assert.equal(Boolean(state.levelRuntime.reachedCheckpointMask & 2), true)
    assert.equal(Boolean(state.levelRuntime.reachedCheckpointMask & 4), false)

    // Tool window covering saw triggers 0.5x slow motion
    const beforeH = state.levelRuntime.hazardTickCount
    stepPhysics(state)
    assert.equal(state.levelRuntime.slowFieldActive, true)
    assert.equal(state.levelRuntime.hazardTickCount - beforeH, 0.5)

    // Respawning restores latest active checkpoint and grants invulnerability shield
    state.reset(true)
    assert.equal(state.player.x, 320 - PLAYER_SIZE / 2)
    assert.equal(state.levelRuntime.respawnInvulnTicks, 60)
    state.player.x = 332
    state.player.y = 352
    assert.equal(stepPhysics(state).hurt, false, 'respawn shield blocks immediate hazard hit')

    // Tool-window bottom air cushion catches a falling player and goes on cooldown
    state.replaceWindows([
      { id: 'main', screenX: 0, screenY: 0, width: 900, height: 600 },
      { id: 'tool', screenX: 400, screenY: 200, width: 240, height: 260 },
    ])
    state.levelRuntime.toolCatchCooldown = 0
    state.player.x = 500
    state.player.y = 408
    state.player.vy = 6
    state.player.isGrounded = false
    const catchEv = stepPhysics(state)
    assert.equal(catchEv.toolCaught, true)
    assert.ok(state.player.vy < -11)
    assert.ok(state.levelRuntime.toolCatchCooldown > 0)

    // Snapshot round-trip carries window-assist & checkpoint fields
    const viewport = new GameState()
    viewport.applySnapshot(state.createSnapshot(9))
    assert.equal(viewport.levelRuntime.reachedCheckpointMask, state.levelRuntime.reachedCheckpointMask)
    assert.deepEqual(viewport.levelRuntime.activeCheckpoint, state.levelRuntime.activeCheckpoint)
    assert.equal(viewport.levelRuntime.toolCatchCooldown, state.levelRuntime.toolCatchCooldown)
  })

  it('clamps window resizing between tight hero wrap min and initial window max across all 30 levels', () => {
    const blueMin = getHeroWindowMinSize(BLUE_HERO_SPRITE)
    const blueBounds = getHeroSpriteGeometry({ x: 0, y: 0 }, BLUE_HERO_SPRITE).bounds
    assert.ok(blueMin.width >= blueBounds.w && blueMin.width <= blueBounds.w + 10)
    assert.ok(blueMin.height >= blueBounds.h && blueMin.height <= blueBounds.h + 10)

    const pinkMin = getHeroWindowMinSize(PINK_HERO_SPRITE)
    const pinkBounds = getHeroSpriteGeometry({ x: 0, y: 0 }, PINK_HERO_SPRITE).bounds
    assert.deepEqual(pinkMin, blueMin)
    assert.deepEqual(pinkBounds, blueBounds)

    const pixelMin = getHeroWindowMinSize(null)
    const pixelBounds = getHeroSpriteGeometry({ x: 0, y: 0 }, null).bounds
    assert.ok(pixelMin.width >= pixelBounds.w && pixelMin.width <= pixelBounds.w + 10)
    assert.ok(pixelMin.height >= pixelBounds.h && pixelMin.height <= pixelBounds.h + 10)

    const stage = { id: 'stage', screenX: 0, screenY: 0, width: 1920, height: 1080 }
    for (const level of LEVELS) {
      const state = new GameState()
      state.loadLevel(level)
      for (const initWin of level.initialWindows) {
        const limits = getWindowSizeLimits(state, initWin.id)
        assert.equal(limits.minWidth, blueMin.width, `L${level.id} ${initWin.id} minWidth`)
        assert.equal(limits.minHeight, blueMin.height, `L${level.id} ${initWin.id} minHeight`)
        assert.equal(limits.maxWidth, initWin.width, `L${level.id} ${initWin.id} maxWidth`)
        assert.equal(limits.maxHeight, initWin.height, `L${level.id} ${initWin.id} maxHeight`)

        const tooSmall = clampWindowToHost({ ...initWin, width: 10, height: 10 }, { host: stage, ...limits, scale: 1 })
        assert.equal(tooSmall.width, blueMin.width)
        assert.equal(tooSmall.height, blueMin.height)

        const tooBig = clampWindowToHost({ ...initWin, width: 2000, height: 2000 }, { host: stage, ...limits, scale: 1 })
        assert.equal(tooBig.width, initWin.width)
        assert.equal(tooBig.height, initWin.height)
      }
    }

    const state = new GameState()
    const limits = getWindowSizeLimits(state, 'main')
    const shrunk = nudgeWindowByKey('ArrowLeft', state.windows[0]!, stage, limits.minWidth, 1, limits, true)
    assert.ok(shrunk && shrunk.next.width < state.windows[0]!.width)
    const blockedGrow = nudgeWindowByKey('ArrowRight', state.windows[0]!, stage, limits.minWidth, 1, limits, true)
    assert.ok(blockedGrow && blockedGrow.next.width === limits.maxWidth)
  })

  it('keeps every stitch, wind, pool, xray, and loop window puzzle activatable across all 30 levels', () => {
    for (const level of LEVELS) {
      const label = `L${level.id} ${level.name}`
      const state = new GameState()
      state.loadLevel(level)
      const [main, tool] = state.windows
      assert.ok(main && tool, `${label} must define main and tool windows`)

      if (level.stitch) {
        const { gapLeft, gapRight, bridgeY } = level.stitch
        const seamX = Math.round((gapLeft + gapRight) / 2)
        const leftW = Math.max(300, seamX - Math.min(0, gapLeft))
        const leftX = Math.min(0, gapLeft)
        state.replaceWindows([
          { id: 'main', screenX: leftX, screenY: Math.min(0, bridgeY - 200), width: leftW, height: 520 },
          { id: 'tool', screenX: seamX, screenY: Math.min(0, bridgeY - 200), width: Math.max(300, gapRight - seamX + 60), height: 520 },
        ])
        assert.equal(state.levelRuntime.stitchActive, true, `${label} stitch should activate`)
      }

      if (level.wind) {
        for (const zone of level.wind.zones) {
          assert.ok(zone.vent.w <= tool.width && zone.vent.h <= tool.height, `${label} vent fits in tool window`)
        }
      }

      if (level.pool) {
        const baseY = state.levelRuntime.waterLevel
        state.replaceWindows([{ ...main, width: Math.max(200, level.minWindowWidth ?? 200) }])
        assert.ok(state.levelRuntime.waterLevel < baseY, `${label} squeezing pool must raise water`)
      }

      if (level.xray && state.level.hiddenPlatforms?.length) {
        const target = state.level.hiddenPlatforms[0]!
        state.replaceWindows([
          { id: 'main', screenX: 0, screenY: 0, width: level.worldWidth, height: level.worldHeight },
          { id: 'tool', screenX: target.x - 40, screenY: target.y - 60, width: Math.max(160, target.w + 80), height: Math.max(140, target.h + 120) },
        ])
        assert.equal(state.levelRuntime.xrayActive, true, `${label} xray should activate`)
        assert.ok(getActivePlatforms(state).includes(target), `${label} hidden platform should reveal`)
      }

      if (level.loop) {
        const shaftX = level.loop.shaftX ?? level.portal.x
        state.replaceWindows([
          { id: 'main', screenX: Math.max(0, shaftX - 300), screenY: 0, width: 600, height: 480 },
          { id: 'tool', screenX: Math.max(0, shaftX - 180), screenY: 480, width: 360, height: 300 },
        ])
        assert.equal(state.levelRuntime.loopActive, true, `${label} loop fountain should activate`)
      }
    }
  })

  it('optimizes jump feel: coyote time, wall coyote, jump buffer, variable jump cut, apex/fall gravity, edge forgiveness, and corner nudge', () => {
    // 1) Coyote time (7 frames after walking off ledge still jumps; frame 9 fails).
    const ledge = baseLevel({ platforms: [{ x: 40, y: 420, w: 100, h: 20 }], spawn: { x: 80, y: 404 } })
    const sCoyote = new GameState()
    sCoyote.loadLevel(ledge)
    stepPhysics(sCoyote) // grounded
    sCoyote.player.x = 160 // step off right edge
    for (let i = 0; i < 6; i += 1) stepPhysics(sCoyote)
    const coyoteEv = stepPhysics(sCoyote, true)
    assert.equal(coyoteEv.jumped, true)
    assert.equal(coyoteEv.coyoteJumped, true)
    assert.equal(stepPhysics(sCoyote, true).jumped, false, 'coyote cannot double jump')

    const sExpired = new GameState()
    sExpired.loadLevel(ledge)
    stepPhysics(sExpired)
    sExpired.player.x = 160
    for (let i = 0; i < 9; i += 1) stepPhysics(sExpired)
    assert.equal(stepPhysics(sExpired, true).jumped, false)

    // 2) Wall coyote time: leaving a wall briefly still allows a wall jump.
    const wallLvl = baseLevel({ walls: [{ x: 140, y: 200, w: 30, h: 240 }], spawn: { x: 124, y: 260 } })
    const sWall = new GameState()
    sWall.loadLevel(wallLvl)
    sWall.player.vy = 6
    sWall.player.isGrounded = false
    stepPhysics(sWall) // touches right wall -> refreshes wallCoyoteFrames
    sWall.player.x = 114 // step 10px away from wall
    for (let i = 0; i < 3; i += 1) stepPhysics(sWall)
    const wallCoyoteEv = stepPhysics(sWall, true)
    assert.equal(wallCoyoteEv.wallJumped, true)
    assert.equal(wallCoyoteEv.coyoteJumped, true)

    // 3) Jump buffer (pressed 6 frames before landing auto-jumps on touchdown).
    const sBuf = new GameState()
    sBuf.loadLevel(ledge)
    sBuf.player.y = 382
    sBuf.player.vy = 2
    sBuf.player.isGrounded = false
    stepPhysics(sBuf, true)
    let autoJumped = false
    for (let i = 0; i < 7; i += 1) {
      if (stepPhysics(sBuf).jumped) {
        autoJumped = true
        break
      }
    }
    assert.equal(autoJumped, true)

    // 4) Variable jump height (short tap vs full hold).
    const sFull = new GameState()
    sFull.loadLevel(ledge)
    stepPhysics(sFull)
    let fullPeak = sFull.player.y
    stepPhysics(sFull, true, true)
    for (let i = 0; i < 25; i += 1) {
      stepPhysics(sFull, false, true)
      fullPeak = Math.min(fullPeak, sFull.player.y)
    }

    const sShort = new GameState()
    sShort.loadLevel(ledge)
    stepPhysics(sShort)
    let shortPeak = sShort.player.y
    stepPhysics(sShort, true, true)
    stepPhysics(sShort, false, true)
    for (let i = 0; i < 25; i += 1) {
      stepPhysics(sShort, false, false)
      shortPeak = Math.min(shortPeak, sShort.player.y)
    }
    assert.ok(shortPeak > fullPeak + 35, `short hop (${shortPeak}) should peak lower than full jump (${fullPeak})`)

    // 5) Head-corner correction nudges player past 3px wall clip instead of zeroing vy.
    const ceilLvl = baseLevel({ walls: [{ x: 120, y: 200, w: 80, h: 40 }], spawn: { x: 107, y: 244 } })
    const sCorner = new GameState()
    sCorner.loadLevel(ceilLvl)
    sCorner.player.vy = -8
    sCorner.player.isGrounded = false
    stepPhysics(sCorner)
    assert.equal(sCorner.player.x, 120 - PLAYER_SIZE)
    assert.ok(sCorner.player.vy < 0, 'corner clip should preserve upward velocity')

    // 6) Platform edge forgiveness catches landing 1.5px past edge.
    const sEdge = new GameState()
    sEdge.loadLevel(ledge)
    sEdge.player.x = 141.5
    sEdge.player.y = 402
    sEdge.player.vy = 5
    sEdge.player.isGrounded = false
    stepPhysics(sEdge)
    assert.equal(sEdge.player.isGrounded, true)
  })

  it('requires every level 1-30 to combine window puzzles and supports X-ray hidden springs/boosts/barrels', () => {
    for (const level of LEVELS) {
      const hasCoreWindow = Boolean(level.stitch || level.wind || level.pool || level.xray || level.loop)
      assert.equal(hasCoreWindow, true, `L${level.id} ${level.name} must include a core window puzzle`)
      assert.equal(level.windowAssist, true, `L${level.id} should enable windowAssist`)
      assert.ok(level.checkpoints && level.checkpoints.length >= 3, `L${level.id} needs >= 3 checkpoints`)
    }
    const [l1, l2, l3] = LEVELS
    assert.ok(l1!.springs?.length && l1!.parryOrbs?.length && l1!.barrels?.length && l1!.crumblePlatforms?.length && l1!.movingPlatforms?.length && l1!.enemies?.length)
    assert.ok(l2!.parryOrbs?.length && l2!.walls?.length && l2!.hazards?.length && l2!.barrels?.length && l2!.boostPads?.length)
    assert.ok(l3!.beatPlatforms?.length && l3!.crumblePlatforms?.length && l3!.parryOrbs?.length && l3!.barrels?.length && l3!.hazards?.length)

    const level = baseLevel({
      initialWindows: [
        { id: 'main', screenX: 0, screenY: 0, width: 700, height: 600 },
        { id: 'tool', screenX: 800, screenY: 0, width: 220, height: 220 },
      ],
      xray: { minOverlapArea: 10_000 },
      springs: [{ x: 120, y: 404, w: 30, h: 16, vy: -15, dir: 'up', hidden: true }],
      boostPads: [{ x: 240, y: 408, w: 60, h: 12, dirX: 1, speed: 9.5, durationTicks: 20, hidden: true }],
      barrels: [{ x: 380, y: 380, angleDeg: -35, power: 13, autoFireTicks: 20, hidden: true }],
    })
    const state = new GameState()
    state.loadLevel(level)

    // Hidden spring, boost pad, and barrel remain inert while unrevealed.
    state.player.x = 124; state.player.y = 404
    assert.equal(stepPhysics(state).sprung, false)
    state.player.x = 250; state.player.y = 404
    assert.equal(stepPhysics(state).boosted, false)
    state.player.x = 372; state.player.y = 372
    assert.equal(stepPhysics(state).barrelEntered, false)

    // Overlap tool window across each hidden gimmick to activate it.
    state.upsertWindow({ id: 'tool', screenX: 90, screenY: 280, width: 360, height: 200 })
    state.player.x = 124; state.player.y = 404
    assert.equal(stepPhysics(state).sprung, true)
    state.reset()
    state.player.x = 250; state.player.y = 404
    assert.equal(stepPhysics(state).boosted, true)
    state.reset()
    state.player.x = 372; state.player.y = 372
    assert.equal(stepPhysics(state).barrelEntered, true)
  })
})
