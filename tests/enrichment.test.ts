import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GameState } from '../frontend/src/core/GameState.ts'
import { getActiveWindZone, isWindBlocked } from '../frontend/src/core/LevelRules.ts'
import { getActivePlatforms, stepPhysics } from '../frontend/src/core/Physics.ts'
import { level1 } from '../frontend/src/levels/level1.ts'
import { level2 } from '../frontend/src/levels/level2.ts'
import { level3 } from '../frontend/src/levels/level3.ts'
import { LevelManager } from '../frontend/src/modules/LevelManager.ts'
import { ParticleSystem } from '../frontend/src/renderer/ParticleSystem.ts'
import { PLAYER_SIZE, WIND_MAX_SPEED } from '../frontend/src/utils/constants.ts'
import type { GameWindow } from '../frontend/src/utils/types.ts'

function toolWindowAt(x: number, y: number): GameWindow {
  return { id: 'tool', screenX: x, screenY: y, width: 600, height: 520 }
}

function makeManager(
  state: GameState,
  hooks: { toasts?: string[]; collected?: number[] } = {},
): LevelManager {
  return new LevelManager(state, {
    onLevelChange: () => {},
    onToast: (message) => hooks.toasts?.push(message),
    onShardCollected: (count) => hooks.collected?.push(count),
  })
}

describe('Wind gust and tool-window shielding (Level 1)', () => {
  it('pushes the player left inside the gust and caps the speed', () => {
    const state = new GameState()
    state.loadLevel(level1)
    state.player.x = 500
    state.player.y = 380
    state.player.vx = 0
    assert.ok(getActiveWindZone(state.level, state.player))
    stepPhysics(state)
    assert.ok(state.player.vx < 0)
    assert.ok(state.player.vx >= -WIND_MAX_SPEED)
    assert.ok(state.player.x < 500)
  })

  it('is blocked only when the tool window covers the entire vent', () => {
    const state = new GameState()
    state.loadLevel(level1)
    state.player.x = 500
    state.player.y = 380
    const zone = getActiveWindZone(state.level, state.player)
    assert.ok(zone)
    assert.ok(isWindBlocked(zone, toolWindowAt(620, 20)))
    assert.ok(!isWindBlocked(zone, toolWindowAt(710, 20)))
    assert.ok(!isWindBlocked(zone, toolWindowAt(620, 350)))

    state.replaceWindows([state.windows[0]!, toolWindowAt(620, 20)])
    state.player.vx = 0
    stepPhysics(state)
    assert.equal(state.player.vx, 0)
    assert.equal(state.player.x, 500)
  })

  it('blows the player off the connected bridge even against rightward input', () => {
    const state = new GameState()
    state.upsertWindow(toolWindowAt(620, 350))
    assert.equal(state.levelRuntime.stitchActive, true)
    Object.assign(state.player, { x: 575, y: 400 - PLAYER_SIZE, isGrounded: true })
    let fell = false
    for (let i = 0; i < 120 && !fell; i += 1) {
      state.player.vx = 4
      fell = stepPhysics(state).fellOut
    }
    assert.ok(fell)
  })

  it('leaves players below the gust untouched', () => {
    const state = new GameState()
    state.loadLevel(level1)
    state.player.x = 500
    state.player.y = 520
    state.player.vx = 4
    assert.equal(getActiveWindZone(state.level, state.player), null)
    stepPhysics(state)
    assert.equal(state.player.vx, 4)
  })
})

describe('Campaign route survives the bonus additions', () => {
  it('still clears the level 1 opening and first jump', () => {
    const state = new GameState()
    state.loadLevel(level1)
    const manager = makeManager(state)
    for (let frame = 0; frame < 240; frame += 1) {
      state.player.vx = Math.max(-4, Math.min(4, 170 - state.player.x))
      stepPhysics(state)
      manager.checkVictory()
      if (state.player.x === 170 && state.player.isGrounded) break
    }
    assert.equal(state.player.x, 170)
    assert.equal(state.player.y + PLAYER_SIZE, 400)
    for (let frame = 0; frame < 240; frame += 1) {
      state.player.vx = Math.max(-4, Math.min(4, 355 - state.player.x))
      stepPhysics(state, frame === 0)
      manager.checkVictory()
      if (state.player.x === 355 && state.player.y === 349 && state.player.isGrounded) break
    }
    assert.equal(state.player.x, 355)
    assert.equal(state.player.y, 349)
    assert.ok(state.player.isGrounded)
  })

  it('reveals exactly one level 2 step on the tested tool position', () => {
    const state = new GameState()
    state.loadLevel(level2)
    const tool = state.windows[1]!
    state.upsertWindow({ ...tool, screenX: 192, screenY: 80 })
    const platforms = getActivePlatforms(state)
    const [first, second] = state.level.hiddenPlatforms!
    const baseSolids = level2.platforms.length + (level2.movingPlatforms?.length ?? 0) + (level2.walls?.length ?? 0)
    assert.equal(platforms.length, baseSolids + 1)
    assert.ok(platforms.includes(first!))
    assert.ok(!platforms.includes(second!))
  })

  it('reveals the level 2 bonus step when the tool window covers it', () => {
    const state = new GameState()
    state.loadLevel(level2)
    const tool = state.windows[1]!
    state.upsertWindow({ ...tool, screenX: 30, screenY: 20 })
    const bonus = state.level.hiddenPlatforms![1]!
    assert.ok(getActivePlatforms(state).includes(bonus))
  })

  it('reveals the level 3 star bridge only near the top', () => {
    const state = new GameState()
    state.loadLevel(level3)
    const tool = state.windows[1]!
    const bridge = state.level.hiddenPlatforms![2]!
    state.upsertWindow({ ...tool, screenX: 128, screenY: 135 })
    assert.ok(!getActivePlatforms(state).includes(bridge))
    state.upsertWindow({ ...tool, screenX: 461, screenY: 173 })
    assert.ok(!getActivePlatforms(state).includes(bridge))
    state.upsertWindow({ ...tool, screenX: 600, screenY: 30 })
    assert.ok(getActivePlatforms(state).includes(bridge))
  })
})

describe('Collectible contact', () => {
  it('picks up first-level collectibles when the sprite touches above the movement hitbox', () => {
    const state = new GameState()
    const manager = makeManager(state)

    // The first shard is above the player's physics box when standing on the ledge.
    state.player.x = 60 - PLAYER_SIZE / 2
    state.player.y = 300 - PLAYER_SIZE
    manager.checkVictory()
    assert.equal(state.levelRuntime.collectedShards, 1)

    const key = state.level.key!
    state.player.x = key.x - 90
    state.player.y = key.y + 30
    manager.checkVictory()
    assert.equal(state.player.hasKey, false)

    state.player.x = key.x - PLAYER_SIZE / 2
    state.player.vy = -5
    manager.checkVictory()
    assert.equal(state.player.hasKey, true)
    assert.equal(state.player.vy, -5)
  })

  it('collects shards on touch and reports through the callback', () => {
    const state = new GameState()
    state.loadLevel(level2)
    const toasts: string[] = []
    const collected: number[] = []
    const manager = makeManager(state, { toasts, collected })
    state.player.x = 150 - PLAYER_SIZE / 2
    state.player.y = 210 - PLAYER_SIZE
    manager.checkVictory()
    assert.equal(state.levelRuntime.collectedShards, 1)
    assert.deepEqual(collected, [1])
    assert.ok(toasts.some((message) => message.includes(`光尘 1/${level2.shards!.length}`)))

    state.player.x = 312 - PLAYER_SIZE / 2
    state.player.y = 175 - PLAYER_SIZE
    manager.checkVictory()
    assert.equal(state.levelRuntime.collectedShards, 3)
    assert.deepEqual(collected, [1, 2])
  })

  it('persists across checkpoint respawn but resets on a full reset', () => {
    const state = new GameState()
    state.loadLevel(level2)
    state.levelRuntime.collectedShards = 1
    state.levelRuntime.checkpointReached = true
    state.reset(true)
    assert.equal(state.levelRuntime.collectedShards, 1)
    state.reset()
    assert.equal(state.levelRuntime.collectedShards, 0)
  })

  it('ships collected shards through game snapshots', () => {
    const host = new GameState()
    host.loadLevel(level1)
    host.levelRuntime.collectedShards = 5
    const viewport = new GameState()
    viewport.applySnapshot(host.createSnapshot(1))
    assert.equal(viewport.levelRuntime.collectedShards, 5)
  })

  it('emits a shard pulse in the particle system', () => {
    const state = new GameState()
    state.loadLevel(level1)
    const particles = new ParticleSystem()
    particles.update(1, state)
    assert.equal(particles.getPulses().length, 0)
    const shard = state.level.shards![0]!
    state.player.x = shard.x - PLAYER_SIZE / 2
    state.player.y = shard.y - PLAYER_SIZE
    makeManager(state).checkVictory()
    particles.update(34, state)
    assert.deepEqual(particles.getPulses().map((pulse) => pulse.type), ['shard'])
  })
})
