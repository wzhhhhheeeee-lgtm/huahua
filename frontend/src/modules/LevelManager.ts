import type { GameState } from '../core/GameState'
import { getLevelCheckpoints } from '../core/LevelMechanics'
import { LEVELS, getLevelById } from '../levels/index'
import { getHeroSpriteGeometry, resolveDefaultSprite } from '../renderer/PixelSprites'
import {
  CHECKPOINT_REMOTE_RANGE_X,
  CHECKPOINT_TOUCH_RADIUS,
  LEVEL_TRANSITION_MS,
  PORTAL_HOLD_FRAMES,
  PLAYER_SIZE,
  SHARD_RADIUS,
} from '../utils/constants'
import type { LevelData, Point, Rect } from '../utils/types'

interface LevelManagerCallbacks {
  onLevelChange: (level: LevelData) => void
  onToast: (message: string) => void
  onKeyCollected?: () => void
  onShardCollected?: (collected: number, total: number) => void
  onPortalComplete?: (levelId: number, collectedShards: number) => void
}

const PORTAL_RADIUS = 24
const KEY_RADIUS = 16

export class LevelManager {
  private readonly state: GameState
  private readonly callbacks: LevelManagerCallbacks
  private portalContactFrames = 0
  private completed = false
  private transitionTimer: number | null = null

  constructor(state: GameState, callbacks: LevelManagerCallbacks) {
    this.state = state
    this.callbacks = callbacks
  }

  loadLevel(levelId: number): void {
    const level = getLevelById(levelId)
    if (!level) return
    this.clearTransition()
    this.portalContactFrames = 0
    this.completed = false
    this.state.loadLevel(level)
    this.callbacks.onLevelChange(level)
    this.callbacks.onToast(`关卡 ${level.id}：${level.name}`)
  }

  reset(reason: 'manual' | 'fall' | 'hazard' | 'enemy' = 'manual'): void {
    this.clearTransition()
    this.portalContactFrames = 0
    this.completed = false
    const resume = reason !== 'manual' && this.state.levelRuntime.checkpointReached
    this.state.reset(resume)
    const msg = reason === 'manual'
      ? '已回到本关起点，窗口位置保持不变'
      : resume
        ? '已回到本关存档点'
        : reason === 'hazard'
          ? '碰到机关了…'
          : reason === 'enemy'
            ? '被敌人撞到了…'
            : '摔下去了…'
    this.callbacks.onToast(msg)
  }

  checkVictory(): void {
    if (this.completed || this.state.gameCompleted) return
    this.checkCheckpoint()
    const { player, customSprite, defaultHero } = this.state
    const { bounds } = getHeroSpriteGeometry(player, customSprite ?? resolveDefaultSprite(defaultHero))
    this.checkShards(bounds)
    this.checkKey(bounds)
    const portalHitbox = { x: player.x, y: player.y, w: PLAYER_SIZE, h: PLAYER_SIZE }
    if (!touchesPoint(portalHitbox, this.state.level.portal, PORTAL_RADIUS)) {
      this.portalContactFrames = 0
      this.state.levelRuntime.portalCharging = false
      this.state.levelRuntime.portalChargeRatio = 0
      return
    }
    const { level } = this.state
    if (level.key && !player.hasKey) return
    if (level.loop && !this.state.levelRuntime.loopFountainActive) return

    this.state.levelRuntime.portalCharging = true
    this.state.player.vx = 0
    this.state.player.vy = 0
    this.portalContactFrames += 1
    const requiredFrames = level.key || level.loop ? 1 : PORTAL_HOLD_FRAMES
    this.state.levelRuntime.portalChargeRatio = Math.min(
      1,
      this.portalContactFrames / requiredFrames,
    )
    if (this.portalContactFrames < requiredFrames) return
    this.completeLevel()
  }

  dispose(): void {
    this.clearTransition()
  }

  isTransitioning(): boolean {
    return this.transitionTimer !== null
  }

  private checkKey(bounds: Rect): void {
    const key = this.state.level.key
    if (!key || this.state.player.hasKey || !touchesPoint(bounds, key, KEY_RADIUS)) return

    this.state.player.hasKey = true
    this.callbacks.onKeyCollected?.()
    this.callbacks.onToast(this.state.level.loop ? '获得钥匙！去星井下方接上星泉' : '获得钥匙！前往传送门')
  }

  private checkShards(bounds: Rect): void {
    const shards = this.state.level.shards
    if (!shards || shards.length === 0) return
    const runtime = this.state.levelRuntime
    const before = runtime.collectedShards
    shards.forEach((shard, index) => {
      const bit = 1 << index
      if (before & bit) return
      if (!touchesPoint(bounds, shard, SHARD_RADIUS)) return
      runtime.collectedShards |= bit
    })
    const after = runtime.collectedShards
    if (after === before) return
    const collected = countBits(after)
    this.callbacks.onShardCollected?.(collected, shards.length)
    this.callbacks.onToast(
      collected >= shards.length
        ? `光尘全收集 ${collected}/${shards.length}！`
        : `光尘 ${collected}/${shards.length}`,
    )
  }

  private checkCheckpoint(): void {
    const { level, levelRuntime, player } = this.state
    const checkpoints = getLevelCheckpoints(level)
    if (checkpoints.length === 0) return

    if (!level.windowAssist && !level.checkpoints?.length) {
      const checkpoint = checkpoints[0]!
      if (levelRuntime.checkpointReached || !player.isGrounded) return
      if (Math.abs(player.y + PLAYER_SIZE - checkpoint.y) > 1) return
      const platform = level.platforms.find(({ x, y, w }) =>
        y === checkpoint.y && checkpoint.x >= x && checkpoint.x <= x + w,
      )
      if (!platform || player.x >= platform.x + platform.w || player.x + PLAYER_SIZE <= platform.x) return
      levelRuntime.checkpointReached = true
      levelRuntime.reachedCheckpointMask |= 1
      levelRuntime.activeCheckpoint = { ...checkpoint }
      this.callbacks.onToast('存档点已点亮')
      return
    }

    const tool = this.state.windows.find((item) => item.id !== 'main')
    const playerBox = { x: player.x, y: player.y, w: PLAYER_SIZE, h: PLAYER_SIZE }
    let newlyLit = 0
    let remoteLit = false
    for (let i = 0; i < checkpoints.length; i += 1) {
      const bit = 1 << i
      if (levelRuntime.reachedCheckpointMask & bit) continue
      const cp = checkpoints[i]!
      const touched = touchesPoint(playerBox, cp, CHECKPOINT_TOUCH_RADIUS)
      const remoteInTool = Boolean(
        level.windowAssist &&
        tool &&
        cp.x <= player.x + CHECKPOINT_REMOTE_RANGE_X &&
        cp.x >= tool.screenX &&
        cp.x <= tool.screenX + tool.width &&
        cp.y >= tool.screenY &&
        cp.y <= tool.screenY + tool.height,
      )
      if (!touched && !remoteInTool) continue
      levelRuntime.reachedCheckpointMask |= bit
      levelRuntime.checkpointReached = true
      if (!levelRuntime.activeCheckpoint || cp.x >= levelRuntime.activeCheckpoint.x || touched) {
        levelRuntime.activeCheckpoint = { ...cp }
      }
      newlyLit += 1
      if (!touched && remoteInTool) remoteLit = true
    }
    if (newlyLit > 0) {
      const count = countBits(levelRuntime.reachedCheckpointMask)
      this.callbacks.onToast(
        remoteLit
          ? `工具窗已远程点亮重生点 (${count}/${checkpoints.length})`
          : `重生点已点亮 (${count}/${checkpoints.length})`,
      )
    }
  }

  private completeLevel(): void {
    this.completed = true
    const completedId = this.state.currentLevelId
    const nextLevel = LEVELS.find((level) => level.id === completedId + 1)
    const collectedShards = countBits(this.state.levelRuntime.collectedShards)
    this.callbacks.onPortalComplete?.(completedId, collectedShards)
    const totalShards = this.state.level.shards?.length ?? 0
    const shardNote = totalShards > 0
      ? ` · 光尘 ${collectedShards}/${totalShards}`
      : ''
    const message = nextLevel
      ? `关卡 ${completedId} 完成！${shardNote}正在进入关卡 ${nextLevel.id}`
      : `全部 ${LEVELS.length} 关通关！${shardNote}`
    this.callbacks.onToast(message)

    if (!nextLevel) {
      this.state.gameCompleted = true
      return
    }
    this.transitionTimer = window.setTimeout(() => {
      this.transitionTimer = null
      this.loadLevel(nextLevel.id)
    }, LEVEL_TRANSITION_MS)
  }

  private clearTransition(): void {
    if (this.transitionTimer === null) return
    window.clearTimeout(this.transitionTimer)
    this.transitionTimer = null
  }
}

function touchesPoint(bounds: Rect, point: Point, radius: number): boolean {
  const nearestX = Math.max(bounds.x, Math.min(point.x, bounds.x + bounds.w))
  const nearestY = Math.max(bounds.y, Math.min(point.y, bounds.y + bounds.h))
  const dx = point.x - nearestX
  const dy = point.y - nearestY
  return dx * dx + dy * dy <= radius * radius
}

function countBits(value: number): number {
  let bits = value
  let count = 0
  while (bits !== 0) {
    count += 1
    bits &= bits - 1
  }
  return count
}
