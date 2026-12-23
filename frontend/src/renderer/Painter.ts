import { loadChibiImage } from './ChibiImage'
import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { PLAYER_SIZE } from '../utils/constants'
import type { Point } from '../utils/types'
import { BackdropCache } from './BackdropPainter'
import { HudPainter } from './HudPainter'
import {
  drawFountainOverlay,
  drawLighthouseBeam,
  drawSnapGuides,
  drawStitchOverlay,
  drawWaterTank,
  drawXrayOverlay,
} from './LevelEffectPainter'
import { drawLevelGuides } from './LevelGuidePainter'
import {
  drawBarrels,
  drawBeatPlatforms,
  drawBoostPads,
  drawCrumblePlatforms,
  drawEnemies,
  drawHazards,
  drawMovingPlatforms,
  drawParryOrbs,
  drawSprings,
  drawWalls,
  drawWindowAssistOverlays,
} from './MechanicsPainter'
import { renderParticles } from './ParticlePainter'
import type { ParticleSystem } from './ParticleSystem'
import {
  drawSpriteGrid,
  getHeroSpriteGeometry,
  resolveDefaultSprite,
} from './PixelSprites'
import { drawWindZones } from './WindPainter'
import { drawCheckpoint, drawKey, drawPlatforms, drawPortal, drawShards } from './WorldObjectPainter'

export class Painter {
  private readonly hud = new HudPainter()
  private readonly backdrop = new BackdropCache()
  private facing: 1 | -1 = 1
  private lastLevelId = 0
  private squashX = 1
  private squashY = 1

  triggerSquash(kind: 'jump' | 'land'): void {
    if (kind === 'jump') {
      this.squashX = 0.86
      this.squashY = 1.16
    } else {
      this.squashX = 1.18
      this.squashY = 0.84
    }
  }

  drawWorldSlice(
    context: CanvasRenderingContext2D,
    state: GameState,
    mapper: CoordinateMapper,
    selfId: string,
    particles: ParticleSystem,
    reducedMotion: boolean,
    playerPosition: Point,
    dpr: number,
    fullMap = false,
  ): void {
    if (state.currentLevelId !== this.lastLevelId) {
      this.facing = state.playerFacing
      this.lastLevelId = state.currentLevelId
    }
    if (Math.abs(state.player.vx) > 0.1) {
      this.facing = state.player.vx > 0 ? 1 : -1
    } else {
      this.facing = state.playerFacing
    }

    context.save()
    context.beginPath()
    if (fullMap) {
      context.fillStyle = '#090f1d'
      context.fillRect(0, 0, mapper.width, mapper.height)
      const origin = mapper.worldToCanvas({ x: 0, y: 0 })
      context.rect(origin.x, origin.y, state.level.worldWidth * mapper.scale, state.level.worldHeight * mapper.scale)
    } else {
      context.rect(0, 0, mapper.width, mapper.height)
    }
    context.clip()

    this.backdrop.draw(context, state, mapper, dpr)

    const waterBounds = state.levelRuntime.waterBounds ?? state.level.pool
    if (waterBounds) {
      drawWaterTank(context, state.levelRuntime.waterLevel, waterBounds, mapper, reducedMotion)
    }
    drawWindZones(context, state, mapper, reducedMotion)
    if (state.level.stitch) drawStitchOverlay(context, state, mapper)
    drawPlatforms(context, state, mapper)
    drawWalls(context, state, mapper)
    drawMovingPlatforms(context, state, mapper)
    drawCrumblePlatforms(context, state, mapper)
    drawBeatPlatforms(context, state, mapper)
    drawBoostPads(context, state, mapper, reducedMotion)
    drawSprings(context, state, mapper)
    drawHazards(context, state, mapper, reducedMotion)
    drawBarrels(context, state, mapper)
    drawParryOrbs(context, state, mapper, reducedMotion)
    drawEnemies(context, state, mapper)
    if (state.level.xray) drawXrayOverlay(context, state, mapper, reducedMotion)
    if (state.level.loop) drawFountainOverlay(context, state, mapper, reducedMotion)
    drawLighthouseBeam(context, state, mapper)
    drawShards(context, state, mapper)
    drawLevelGuides(context, state, mapper, selfId)

    drawCheckpoint(context, state, mapper)
    drawPortal(context, state, mapper, reducedMotion)
    if (state.level.key && !state.player.hasKey) {
      drawKey(context, state.level.key, mapper)
    }
    if (!reducedMotion) renderParticles(context, particles, mapper)
    if (state.levelRuntime.activeBarrelIndex === null) {
      this.drawPlayer(context, state, mapper, playerPosition, reducedMotion)
    }
    drawWindowAssistOverlays(context, state, mapper, playerPosition)
    drawSnapGuides(context, state.snapGuides, mapper)

    context.restore()
    this.hud.draw(context, state, mapper, selfId)
  }

  private drawPlayer(
    context: CanvasRenderingContext2D,
    state: GameState,
    mapper: CoordinateMapper,
    position: Point,
    reducedMotion: boolean,
  ): void {
    const custom = state.customSprite ?? resolveDefaultSprite(state.defaultHero)
    const { bounds, scale } = getHeroSpriteGeometry(position, custom)
    if (!mapper.isRectVisible({ x: bounds.x - 4, y: bounds.y - 4, w: bounds.w + 8, h: bounds.h + 8 })) return
    const visualOrigin = mapper.worldToCanvas(bounds)
    const pixelSize = scale * mapper.scale
    const feetCenter = mapper.worldToCanvas({
      x: position.x + PLAYER_SIZE / 2,
      y: position.y + PLAYER_SIZE,
    })

    if (state.player.isGrounded) {
      context.fillStyle = 'rgba(6, 10, 24, 0.48)'
      context.fillRect(
        Math.round(feetCenter.x - 8 * mapper.scale),
        Math.round(feetCenter.y - 1 * mapper.scale),
        Math.max(4, Math.round(16 * mapper.scale)),
        Math.max(2, Math.round(3 * mapper.scale)),
      )
    }

    if (state.levelRuntime.loopFountainActive) {
      const pulse = 0.45 + 0.35 * Math.sin(Date.now() / 80)
      context.strokeStyle = `rgba(125, 211, 252, ${pulse + 0.2})`
      context.lineWidth = Math.max(1.5, 2 * mapper.scale)
      context.strokeRect(
        visualOrigin.x - 2,
        visualOrigin.y - 2,
        bounds.w * mapper.scale + 4,
        bounds.h * mapper.scale + 4,
      )
    }

    const sx = reducedMotion ? 1 : this.squashX
    const sy = reducedMotion ? 1 : this.squashY
    if (!reducedMotion) {
      this.squashX += (1 - this.squashX) * 0.24
      this.squashY += (1 - this.squashY) * 0.24
      if (Math.abs(1 - this.squashX) < 0.008) this.squashX = 1
      if (Math.abs(1 - this.squashY) < 0.008) this.squashY = 1
    } else {
      this.squashX = 1
      this.squashY = 1
    }
    context.save()
    if (sx !== 1 || sy !== 1) {
      context.translate(feetCenter.x, feetCenter.y)
      context.scale(sx, sy)
      context.translate(-feetCenter.x, -feetCenter.y)
    }
    this.drawCustomPlayer(
      context,
      state,
      custom,
      visualOrigin.x,
      visualOrigin.y,
      pixelSize,
      mapper.scale,
      reducedMotion,
    )
    context.restore()
  }

  private drawCustomPlayer(
    context: CanvasRenderingContext2D,
    state: GameState,
    sprite: NonNullable<GameState['customSprite']>,
    originX: number,
    originY: number,
    pixelSize: number,
    canvasScale: number,
    reducedMotion: boolean,
  ): void {
    const now = Date.now()
    let bobY = 0
    if (!reducedMotion && sprite.imageUrl && state.player.isGrounded) {
      const stride = Math.min(1, Math.abs(state.player.vx) / 4)
      bobY = -(1 - Math.cos(now / 33)) * stride * 0.72
    }
    if (sprite.imageUrl) {
      const image = loadChibiImage(sprite.imageUrl)
      if (!image.complete || !image.naturalWidth) return
      const width = sprite.width * pixelSize
      context.save()
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.translate(originX + (this.facing === -1 ? width : 0), originY + bobY * canvasScale)
      context.scale(this.facing, 1)
      context.drawImage(image, 0, 0, width, sprite.height * pixelSize)
      context.restore()
      return
    }
    drawSpriteGrid(
      context,
      sprite.rows,
      sprite.palette,
      originX,
      originY + bobY * canvasScale,
      pixelSize,
      this.facing === -1,
    )
  }
}
