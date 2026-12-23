import type { SoundEffects } from '../audio/SoundEffects'
import { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { stepPhysics } from '../core/Physics'
import type { KeyboardInput } from '../input/KeyboardInput'
import { FIXED_STEP_MS, WIND_SOUND_INTERVAL_MS } from '../utils/constants'
import type { GameWindow, Player, Point } from '../utils/types'
import { Painter } from './Painter'
import { ParticleSystem } from './ParticleSystem'

interface Canvas2DOptions {
  authority?: boolean
  getWindowId?: () => string
  showFullMap?: () => boolean
  getScale?: () => number | undefined
  isPaused?: () => boolean
  sound?: SoundEffects
  beforeRender?: () => void
  afterTick?: () => void
  onReset?: (reason: 'manual' | 'fall' | 'hazard' | 'enemy') => void
  onFrameSync?: () => void
}

// The virtual tool and main canvas read the same presentation position.
const renderPositions = new WeakMap<GameState, { player: Player; position: Point }>()

export class Canvas2D {
  private readonly context: CanvasRenderingContext2D
  private readonly canvas: HTMLCanvasElement
  private readonly state: GameState
  private readonly input: KeyboardInput | null
  private readonly painter = new Painter()
  private readonly particles = new ParticleSystem()
  private readonly options: Canvas2DOptions
  private readonly sizeObserver: ResizeObserver
  private animationFrame = 0
  private running = false
  private previousTime = 0
  private accumulator = 0
  private fpsStartTime = 0
  private renderedFrames = 0
  private viewportWidth = 0
  private viewportHeight = 0
  private pixelRatio = 0
  private stepOrigin: { player: Player; x: number; y: number } | null = null
  private readonly motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
  private prevStitch = false
  private prevXray = false
  private prevFountain = false
  private lastWindSound = 0

  constructor(
    canvas: HTMLCanvasElement,
    state: GameState,
    input: KeyboardInput | null,
    options: Canvas2DOptions = {},
  ) {
    this.canvas = canvas
    this.state = state
    this.input = input
    this.options = options
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Canvas 2D context is unavailable')
    this.context = context
    this.context.imageSmoothingEnabled = false
    this.viewportWidth = canvas.clientWidth
    this.viewportHeight = canvas.clientHeight
    this.sizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) return
      this.viewportWidth = Math.round(entry.contentRect.width)
      this.viewportHeight = Math.round(entry.contentRect.height)
    })
    this.sizeObserver.observe(canvas)
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.previousTime = performance.now()
    this.fpsStartTime = this.previousTime
    this.options.beforeRender?.()
    this.render(this.previousTime, true)
    this.animationFrame = requestAnimationFrame(this.frame)
  }

  dispose(): void {
    this.running = false
    cancelAnimationFrame(this.animationFrame)
    this.sizeObserver.disconnect()
    if (this.options.authority !== false) renderPositions.delete(this.state)
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return
    const elapsed = Math.min(now - this.previousTime, FIXED_STEP_MS * 5)
    this.previousTime = now
    this.accumulator += elapsed

    const advanced = this.accumulator + 0.001 >= FIXED_STEP_MS
    if (advanced) this.options.beforeRender?.()
    while (this.accumulator + 0.001 >= FIXED_STEP_MS) {
      this.tick()
      this.accumulator -= FIXED_STEP_MS
    }

    if (advanced && this.options.authority !== false) this.options.onFrameSync?.()
    this.render(now, advanced)
    this.updateFps(now)
    this.animationFrame = requestAnimationFrame(this.frame)
  }

  private tick(): void {
    if (this.options.authority === false || !this.input) return
    const player = this.state.player
    this.stepOrigin = { player, x: player.x, y: player.y }
    if (this.options.isPaused?.()) {
      this.input.consumeJump()
      this.input.consumeReset()
      this.options.afterTick?.()
      return
    }
    if (this.input.consumeReset()) {
      if (this.options.onReset) this.options.onReset('manual')
      else this.state.reset()
    }
    this.input.updatePlayer(this.state.player)
    const jumpPressed = this.input.consumeJump()
    const events = stepPhysics(this.state, jumpPressed, this.input.isJumpHeld())

    if (events.jumped) {
      this.painter.triggerSquash('jump')
      this.particles.emitDust(
        this.state.player.x + 8,
        this.state.player.y + 16,
        events.coyoteJumped ? 6 : 4,
      )
      if (events.wallJumped) this.options.sound?.playWallJump()
      else this.options.sound?.playJump()
    }
    if (events.sprung) {
      this.painter.triggerSquash('jump')
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y + 16, 'seam', 8)
      this.options.sound?.playSpring()
    }
    if (events.toolCaught) {
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y + 16, 'stitch', 12)
      this.options.sound?.playSpring()
    }
    if (events.boosted) {
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y + 8, 'wind', 10)
      this.options.sound?.playBoost()
    }
    if (events.parried) {
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y + 8, 'shard', 12)
      this.options.sound?.playParry()
    }
    if (events.pogoed) {
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y + 16, 'xray', 9)
      this.options.sound?.playParry()
    }
    if (events.stomped) {
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y + 16, 'dust', 8)
      this.options.sound?.playStomp()
    }
    if (events.barrelFired) {
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y + 8, 'flame', 14)
      this.options.sound?.playBarrel()
    }
    if (events.crumbled) {
      this.options.sound?.playCrumble()
    }
    if (events.landed) {
      this.painter.triggerSquash('land')
      this.particles.emitDust(this.state.player.x + 8, this.state.player.y + 16, 6)
      this.options.sound?.playLand()
    }
    if (events.waterSplashed) {
      this.options.sound?.playWaterSplash()
      if (!this.motionPreference.matches) {
        this.particles.emitWaterImpact(player.x + 8, this.state.levelRuntime.waterLevel)
      }
    }
    if (events.fountainStarted || (!this.prevFountain && this.state.levelRuntime.loopFountainActive)) {
      this.options.sound?.playFountain()
    }
    if (events.windPushed) {
      const now = Date.now()
      if (now - this.lastWindSound >= WIND_SOUND_INTERVAL_MS) {
        this.lastWindSound = now
        this.options.sound?.playWind()
      }
    }
    if (!this.prevStitch && this.state.levelRuntime.stitchActive) {
      this.options.sound?.playStitch()
    }
    if (!this.prevXray && this.state.levelRuntime.xrayActive) {
      this.options.sound?.playXray()
    }
    this.prevStitch = this.state.levelRuntime.stitchActive
    this.prevXray = this.state.levelRuntime.xrayActive
    this.prevFountain = this.state.levelRuntime.loopFountainActive

    if (events.fellOut || events.hurt) {
      this.particles.emitBurst(this.state.player.x + 8, this.state.player.y, 'fail', 18)
      this.options.sound?.playFail()
      const reason = events.hurt ? 'hazard' : 'fall'
      if (this.options.onReset) this.options.onReset(reason)
      else this.state.reset(true)
    }
    this.options.afterTick?.()
  }

  private getPlayerPosition(): Point {
    const player = this.state.player
    if (this.options.authority === false) {
      const shared = renderPositions.get(this.state)
      return shared?.player === player ? shared.position : player
    }

    const from = this.stepOrigin
    const fraction = Math.min(1, Math.max(0, this.accumulator / FIXED_STEP_MS))
    const position = from?.player === player
      ? { x: from.x + (player.x - from.x) * fraction, y: from.y + (player.y - from.y) * fraction }
      : { x: player.x, y: player.y }
    renderPositions.set(this.state, { player, position })
    return position
  }

  private render(now: number, updateDiagnostics: boolean): void {
    const position = this.getPlayerPosition()
    if (this.viewportWidth < 1 || this.viewportHeight < 1) return
    this.resizeBackingStore()
    const windowId = this.options.getWindowId?.() ?? 'main'
    const windowRect = this.state.windows.find((item) => item.id === windowId)
    if (!windowRect) return

    const scale =
      this.options.getScale?.() ?? (windowRect.width > 0 ? this.viewportWidth / windowRect.width : 1)
    const fullMap = this.options.showFullMap?.() ?? false
    const { worldWidth, worldHeight } = this.state.level
    const mapper = fullMap
      ? CoordinateMapper.fitLevel(worldWidth, worldHeight, this.viewportWidth, this.viewportHeight, scale)
      : new CoordinateMapper(windowRect, this.viewportWidth, this.viewportHeight, scale)
    const reducedMotion = this.motionPreference.matches
    if (!reducedMotion) this.particles.update(now, this.state)
    else if (this.particles.getItems().length || this.particles.getPulses().length) this.particles.clear()
    this.painter.drawWorldSlice(
      this.context,
      this.state,
      mapper,
      windowId,
      this.particles,
      reducedMotion,
      position,
      this.pixelRatio,
      fullMap,
    )
    if (updateDiagnostics) this.updateDiagnostics(windowRect)
    this.renderedFrames += 1
  }

  private updateDiagnostics(windowRect: GameWindow): void {
    const { levelRuntime: runtime, player } = this.state
    const values = {
      levelId: String(this.state.currentLevelId),
      stitchActive: String(runtime.stitchActive),
      waterLevel: runtime.waterLevel.toFixed(4),
      xrayActive: String(runtime.xrayActive),
      loopActive: String(runtime.loopActive),
      loopFountainActive: String(runtime.loopFountainActive),
      gameCompleted: String(this.state.gameCompleted),
      playerX: player.x.toFixed(2),
      playerY: player.y.toFixed(2),
      playerVY: player.vy.toFixed(2),
      grounded: String(player.isGrounded),
      hasKey: String(player.hasKey),
      checkpointReached: String(runtime.checkpointReached),
      collectedShards: String(runtime.collectedShards),
      windowX: String(windowRect.screenX),
      windowWidth: String(windowRect.width),
    }
    const data = this.canvas.dataset
    for (const [key, value] of Object.entries(values)) {
      if (data[key] !== value) data[key] = value
    }
  }

  private updateFps(now: number): void {
    const elapsed = now - this.fpsStartTime
    if (elapsed < 1000) return
    this.canvas.dataset.fps = String(Math.round((this.renderedFrames * 1000) / elapsed))
    this.canvas.dataset.frames = String(this.renderedFrames)
    this.renderedFrames = 0
    this.fpsStartTime = now
  }

  private resizeBackingStore(): void {
    const dpr = window.devicePixelRatio || 1
    const pixelWidth = Math.round(this.viewportWidth * dpr)
    const pixelHeight = Math.round(this.viewportHeight * dpr)

    if (
      this.canvas.width === pixelWidth &&
      this.canvas.height === pixelHeight &&
      this.pixelRatio === dpr
    ) {
      return
    }
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight
    this.pixelRatio = dpr
    this.context.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.context.imageSmoothingEnabled = false
  }
}
