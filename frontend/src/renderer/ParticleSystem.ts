import type { GameState } from '../core/GameState'
import { getActiveLevelPlatforms, getActiveWindZone, isWindBlocked } from '../core/LevelRules'
import { LIGHTHOUSE_LAMP } from '../levels/level1'
import type { Platform } from '../utils/types'
import {
  BUBBLE_INTERVAL_MS,
  FLAME_PARTICLE_INTERVAL_MS,
  FOUNTAIN_PARTICLE_INTERVAL_MS,
  SEAM_SPARK_INTERVAL_MS,
  STITCH_PARTICLE_INTERVAL_MS,
  WIND_STREAK_INTERVAL_MS,
  XRAY_PARTICLE_INTERVAL_MS,
} from '../utils/constants'

export type ParticleType =
  | 'stitch'
  | 'splash'
  | 'xray'
  | 'fountain'
  | 'portal'
  | 'fail'
  | 'key'
  | 'dust'
  | 'shard'
  | 'flame'
  | 'wind'
  | 'seam'
  | 'steam'
  | 'bubble'

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  type: ParticleType
}

const MAX_PARTICLES = 280
export const PULSE_DURATION_MS = 620

export interface EffectPulse {
  x: number
  y: number
  life: number
  diameter: number
  type: ParticleType
}

export class ParticleSystem {
  private particles: Particle[] = []
  private pulses: EffectPulse[] = []
  private revealed = new Set<Platform>()
  private portalComplete = false
  private keyCollected = false
  private bridgeActive = false
  private fountainActive = false
  private lastLevelId = 0
  private lastWaterLevel = 0
  private lastStitchEmit = 0
  private lastXrayEmit = 0
  private lastFountainEmit = 0
  private lastSeamEmit = 0
  private lastBubbleEmit = 0
  private lastWindEmit = 0
  private lastFlameEmit = 0
  private lastUpdate = 0
  private lastShardBits = 0

  update(now: number, state: GameState): void {
    if (state.currentLevelId !== this.lastLevelId) {
      this.clear()
      this.lastLevelId = state.currentLevelId
      this.lastWaterLevel = state.levelRuntime.waterLevel
      this.lastShardBits = state.levelRuntime.collectedShards
    }

    const elapsed = this.lastUpdate ? Math.min(50, now - this.lastUpdate) : 0
    this.lastUpdate = now
    this.emitStitch(now, state)
    this.emitSeam(now, state)
    this.emitXray(now, state)
    this.emitFountain(now, state)
    this.emitBubbles(now, state)
    this.emitWindStreaks(now, state)
    this.emitFlame(now, state)
    this.emitSplash(state)
    this.emitLevelPulses(state)

    for (const particle of this.particles) {
      particle.life -= elapsed
      particle.x += particle.vx * elapsed / (1000 / 60)
      particle.y += particle.vy * elapsed / (1000 / 60)
      if (particle.type === 'splash' || particle.type === 'fail') {
        particle.vy += 0.14 * elapsed / (1000 / 60)
      }
    }
    this.particles = this.particles.filter((particle) => particle.life > 0)
    for (const pulse of this.pulses) pulse.life -= elapsed
    this.pulses = this.pulses.filter(pulse => pulse.life > 0)
  }

  emitBurst(
    x: number,
    y: number,
    type: ParticleType,
    count = 20,
  ): void {
    for (let index = 0; index < count; index += 1) {
      const angle = (Math.PI * 2 * index) / count + Math.random() * 0.3
      const speed = 1.5 + Math.random() * 3.5
      this.add({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 360 + Math.random() * 340,
        type,
      })
    }
  }

  emitWaterImpact(x: number, y: number): void {
    this.emitPulse(x, y, 'splash', 58)
    for (let drop = 0; drop < 12; drop += 1) {
      this.add({
        x, y,
        vx: Math.random() * 6 - 3,
        vy: -1.8 - Math.random() * 4,
        life: 240 + Math.random() * 230,
        type: 'splash',
      })
    }
  }

  emitDust(x: number, y: number, count = 5): void {
    for (let index = 0; index < count; index += 1) {
      this.add({
        x: x + (Math.random() * 14 - 7),
        y: y - Math.random() * 3,
        vx: Math.random() * 1.8 - 0.9,
        vy: -0.4 - Math.random() * 1.1,
        life: 180 + Math.random() * 140,
        type: 'dust',
      })
    }
  }

  getItems(): readonly Particle[] {
    return this.particles
  }

  getPulses(): readonly EffectPulse[] {
    return this.pulses
  }

  emitPulse(x: number, y: number, type: ParticleType, diameter: number): void {
    if (this.pulses.length >= 12) this.pulses.shift()
    this.pulses.push({ x, y, type, diameter, life: PULSE_DURATION_MS })
  }

  clear(): void {
    this.particles = []
    this.pulses = []
    this.revealed.clear()
    this.portalComplete = false
    this.keyCollected = false
    this.bridgeActive = false
    this.fountainActive = false
    this.lastStitchEmit = 0
    this.lastXrayEmit = 0
    this.lastFountainEmit = 0
    this.lastSeamEmit = 0
    this.lastBubbleEmit = 0
    this.lastWindEmit = 0
    this.lastFlameEmit = 0
    this.lastShardBits = 0
    this.lastUpdate = 0
  }

  private emitLevelPulses(state: GameState): void {
    const { level, levelRuntime, player } = state
    const completed = levelRuntime.portalChargeRatio >= 1
    if (completed && !this.portalComplete) {
      this.emitBurst(level.portal.x, level.portal.y, 'portal', 28)
      this.emitPulse(level.portal.x, level.portal.y, 'portal', 124)
    }
    if (level.key && player.hasKey && !this.keyCollected) {
      this.emitBurst(level.key.x, level.key.y, 'key', 16)
      this.emitPulse(level.key.x, level.key.y, 'key', 70)
    }
    if (level.stitch && levelRuntime.stitchActive && !this.bridgeActive) {
      const bridge = level.stitch.platform
      this.emitPulse(levelRuntime.stitchSeamX ?? bridge.x + bridge.w / 2, bridge.y, 'stitch', 102)
    }
    if (levelRuntime.loopFountainActive && !this.fountainActive) {
      this.emitPulse(player.x + 8, player.y + 8, 'fountain', 96)
    }
    const shardBits = levelRuntime.collectedShards
    if (shardBits !== this.lastShardBits && level.shards) {
      for (let index = 0; index < level.shards.length; index += 1) {
        const bit = 1 << index
        if ((shardBits & bit) && !(this.lastShardBits & bit)) {
          const shard = level.shards[index]!
          this.emitBurst(shard.x, shard.y, 'shard', 12)
          this.emitPulse(shard.x, shard.y, 'shard', 64)
        }
      }
      this.lastShardBits = shardBits
    }
    if (level.hiddenPlatforms) {
      const platforms = getActiveLevelPlatforms(level, levelRuntime)
      for (const platform of level.hiddenPlatforms) {
        if (!platforms.includes(platform)) {
          this.revealed.delete(platform)
        } else if (!this.revealed.has(platform)) {
          this.revealed.add(platform)
          this.emitPulse(platform.x + platform.w / 2, platform.y, 'xray', 78)
        }
      }
    }
    this.portalComplete = completed
    this.keyCollected = player.hasKey
    this.bridgeActive = levelRuntime.stitchActive
    this.fountainActive = levelRuntime.loopFountainActive
  }

  private emitStitch(now: number, state: GameState): void {
    const stitch = state.level.stitch
    if (!stitch || !state.levelRuntime.stitchActive) return
    if (now - this.lastStitchEmit < STITCH_PARTICLE_INTERVAL_MS) return
    this.lastStitchEmit = now
    const seam = state.levelRuntime.stitchSeamX ?? stitch.platform.x + stitch.platform.w / 2
    for (let index = 0; index < 4; index += 1) {
      this.add({
        x: seam + Math.random() * 14 - 7,
        y: stitch.bridgeY - 12 + Math.random() * 34,
        vx: Math.random() * 1.4 - 0.7,
        vy: -1 - Math.random() * 2,
        life: 480 + Math.random() * 380,
        type: 'stitch',
      })
    }
  }

  private emitXray(now: number, state: GameState): void {
    const rect = state.levelRuntime.xrayRect
    if (!rect || now - this.lastXrayEmit < XRAY_PARTICLE_INTERVAL_MS) return
    this.lastXrayEmit = now
    for (let index = 0; index < 3; index += 1) {
      this.add({
        x: rect.x + Math.random() * rect.w,
        y: rect.y + Math.random() * rect.h,
        vx: Math.random() * 1.6 - 0.8,
        vy: 0,
        life: 280 + Math.random() * 280,
        type: 'xray',
      })
    }
  }

  private emitFountain(now: number, state: GameState): void {
    const config = state.level.loop
    const tool = state.windows.find((windowRect) => windowRect.id !== 'main')
    if (!config || !tool || !state.levelRuntime.loopActive) return
    if (now - this.lastFountainEmit < FOUNTAIN_PARTICLE_INTERVAL_MS) return
    this.lastFountainEmit = now
    const shaftX = state.level.portal.x
    const top = state.level.portal.y
    const bottom = tool.screenY + tool.height
    const count = state.levelRuntime.loopFountainActive ? 6 : 4
    for (let index = 0; index < count; index += 1) {
      this.add({
        x: shaftX + (Math.random() * 2 - 1) * config.fountainColumnHalfWidth * 0.8,
        y: top + Math.random() * (bottom - top),
        vx: Math.random() * 1.6 - 0.8,
        vy: -3.6 - Math.random() * 4.4,
        life: 320 + Math.random() * 320,
        type: 'fountain',
      })
    }
  }

  private emitSplash(state: GameState): void {
    const waterLevel = state.levelRuntime.waterLevel
    const risenUpward = this.lastWaterLevel - waterLevel
    this.lastWaterLevel = waterLevel
    const bounds = state.levelRuntime.waterBounds ?? state.level.pool
    if (!bounds || risenUpward < 0.4) return

    const count = Math.min(18, Math.ceil(risenUpward * 0.4))
    for (let index = 0; index < count; index += 1) {
      this.add({
        x: bounds.x + Math.random() * bounds.w,
        y: waterLevel,
        vx: Math.random() * 2 - 1,
        vy: -1.2 - Math.random() * 2.2,
        life: 320 + Math.random() * 420,
        type: 'splash',
      })
    }
  }

  // Sparks along the window seam while the player lines the bridge up.
  private emitSeam(now: number, state: GameState): void {
    const stitch = state.level.stitch
    const [main, tool] = state.windows
    if (!stitch || state.levelRuntime.stitchActive || !main || !tool) return
    if (now - this.lastSeamEmit < SEAM_SPARK_INTERVAL_MS) return
    const [left, right] = main.screenX <= tool.screenX ? [main, tool] : [tool, main]
    const gap = right.screenX - (left.screenX + left.width)
    if (gap < -120 || gap > 96) return
    const coversBridge =
      left.screenY <= stitch.bridgeY - 12 &&
      left.screenY + left.height >= stitch.bridgeY + 12 &&
      right.screenY <= stitch.bridgeY - 12 &&
      right.screenY + right.height >= stitch.bridgeY + 12
    if (!coversBridge) return
    this.lastSeamEmit = now
    const seamX = (left.screenX + left.width + right.screenX) / 2
    for (let index = 0; index < 3; index += 1) {
      this.add({
        x: seamX + Math.random() * 20 - 10,
        y: stitch.bridgeY - 14 + Math.random() * 28,
        vx: Math.random() * 1.6 - 0.8,
        vy: -0.4 - Math.random() * 1.6,
        life: 260 + Math.random() * 300,
        type: 'seam',
      })
    }
  }

  // Bubbles rise from the tank floor; squeezing the pool makes the water
  // level rise and the bubbling stronger.
  private emitBubbles(now: number, state: GameState): void {
    const bounds = state.levelRuntime.waterBounds ?? state.level.pool
    if (!bounds) return
    const waterLevel = state.levelRuntime.waterLevel
    if (now - this.lastBubbleEmit < BUBBLE_INTERVAL_MS) return
    this.lastBubbleEmit = now
    const squeezed = bounds.y + bounds.h - waterLevel
    const count = squeezed > 150 ? 3 : 1
    for (let index = 0; index < count; index += 1) {
      this.add({
        x: bounds.x + 8 + Math.random() * Math.max(10, bounds.w - 16),
        y: waterLevel + Math.random() * 40,
        vx: Math.random() * 1.2 - 0.6,
        vy: -1 - Math.random() * 1.4,
        life: 420 + Math.random() * 420,
        type: 'bubble',
      })
      this.add({
        x: bounds.x + 8 + Math.random() * Math.max(10, bounds.w - 16),
        y: waterLevel - Math.random() * 10,
        vx: Math.random() * 0.6 - 0.3,
        vy: -0.3 - Math.random() * 0.4,
        life: 700 + Math.random() * 500,
        type: 'steam',
      })
    }
  }

  private emitWindStreaks(now: number, state: GameState): void {
    const zones = state.level.wind?.zones
    if (!zones || zones.length === 0) return
    if (now - this.lastWindEmit < WIND_STREAK_INTERVAL_MS) return
    this.lastWindEmit = now
    const activeZone = getActiveWindZone(state.level, state.player)
    const tool = state.windows.find((item) => item.id !== 'main')
    for (const zone of zones) {
      if (tool && isWindBlocked(zone, tool)) continue
      const count = zone === activeZone ? 4 : 1
      for (let index = 0; index < count; index += 1) {
        this.add({
          x: zone.x + Math.random() * zone.w,
          y: zone.y + 8 + Math.random() * Math.max(10, zone.h - 16),
          vx: zone.dirX * (2.5 + Math.random() * 3),
          vy: Math.random() * 0.8 - 0.4,
          life: 180 + Math.random() * 220,
          type: 'wind',
        })
      }
    }
  }

  private emitFlame(now: number, state: GameState): void {
    if (state.level.id !== 1) return
    if (now - this.lastFlameEmit < FLAME_PARTICLE_INTERVAL_MS) return
    this.lastFlameEmit = now
    this.add({
      x: LIGHTHOUSE_LAMP.x + Math.random() * 10 - 5,
      y: LIGHTHOUSE_LAMP.y + 4 + Math.random() * 6,
      vx: Math.random() * 0.6 - 0.3,
      vy: -0.5 - Math.random() * 0.9,
      life: 320 + Math.random() * 320,
      type: 'flame',
    })
  }

  private add(particle: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
    this.particles.push(particle)
  }
}
