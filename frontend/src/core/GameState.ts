import { level1 } from '../levels/level1'
import { getLevelById } from '../levels/index'
import { DEFAULT_HERO_CONFIG } from '../renderer/DefaultHeroSprite'
import { RESPAWN_INVULN_TICKS, PLAYER_SIZE } from '../utils/constants'
import {
  addCharacter,
  loadCharacterSettings,
  parseCustomSprite,
  sameCharacter,
  saveCharacterSettings,
} from './CharacterLibrary'
import { createInitialRuntime, refreshLevelRuntime } from './LevelRules'
import type {
  CustomSpriteData,
  DefaultHeroConfig,
  GameSnapshot,
  GameWindow,
  LevelData,
  LevelRuntime,
  Player,
  Point,
  SavedCharacter,
  SnapGuide,
} from '../utils/types'

const CUSTOM_SPRITE_KEY = 'btw.customSprite.v1'
const PHYSICAL_ALIGN_KEY = 'btw.physicalAlign.v1'

function loadStoredSprite(library: SavedCharacter[]): CustomSpriteData | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(CUSTOM_SPRITE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && typeof (parsed as { refId?: unknown }).refId === 'string') {
      const refId = (parsed as { refId: string }).refId
      return cloneSprite(library.find((entry) => entry.id === refId)?.sprite ?? null)
    }
    return parseCustomSprite(parsed)
  } catch {
    return null
  }
}

function saveStoredSprite(sprite: CustomSpriteData | null, library: SavedCharacter[]): boolean {
  try {
    if (typeof localStorage === 'undefined') return true
    if (!sprite) {
      localStorage.removeItem(CUSTOM_SPRITE_KEY)
      return true
    }
    const existing = library.find((entry) => sameCharacter(entry.sprite, sprite))
    const payload = existing ? { refId: existing.id } : sprite
    localStorage.setItem(CUSTOM_SPRITE_KEY, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

function clampAlignOffset(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(-16, Math.min(16, Math.round(value)))
}

export function loadPhysicalAlign(): Point {
  try {
    if (typeof localStorage === 'undefined') return { x: 0, y: 0 }
    const raw = localStorage.getItem(PHYSICAL_ALIGN_KEY)
    if (!raw) return { x: 0, y: 0 }
    const parsed = JSON.parse(raw) as Partial<Point> | null
    return {
      x: clampAlignOffset(parsed?.x),
      y: clampAlignOffset(parsed?.y),
    }
  } catch {
    return { x: 0, y: 0 }
  }
}

export function savePhysicalAlign(offset: Point): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(
      PHYSICAL_ALIGN_KEY,
      JSON.stringify({
        x: clampAlignOffset(offset.x),
        y: clampAlignOffset(offset.y),
      }),
    )
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

function cloneSprite(sprite: CustomSpriteData | null): CustomSpriteData | null {
  if (!sprite) return null
  return {
    ...sprite,
    rows: [...sprite.rows],
    palette: { ...sprite.palette },
  }
}

function cloneDefaultHero(config: DefaultHeroConfig): DefaultHeroConfig {
  return config.kind === 'builtin'
    ? { kind: 'builtin', id: config.id }
    : { kind: 'custom', sprite: cloneSprite(config.sprite)! }
}

function cloneWindow(windowRect: GameWindow): GameWindow {
  return { ...windowRect }
}

function cloneLevel(level: LevelData): LevelData {
  return {
    ...level,
    spawn: { ...level.spawn },
    portal: { ...level.portal },
    checkpoint: level.checkpoint ? { ...level.checkpoint } : undefined,
    checkpoints: level.checkpoints?.map((cp) => ({ ...cp })),
    key: level.key ? { ...level.key } : undefined,
    pool: level.pool ? { ...level.pool } : undefined,
    stitch: level.stitch
      ? { ...level.stitch, platform: { ...level.stitch.platform } }
      : undefined,
    hiddenPlatforms: level.hiddenPlatforms?.map((platform) => ({ ...platform })),
    xray: level.xray ? { ...level.xray } : undefined,
    loop: level.loop ? { ...level.loop } : undefined,
    wind: level.wind
      ? { zones: level.wind.zones.map((zone) => ({ ...zone, vent: { ...zone.vent } })) }
      : undefined,
    shards: level.shards?.map((shard) => ({ ...shard })),
    platforms: level.platforms.map((platform) => ({ ...platform })),
    initialWindows: level.initialWindows.map(cloneWindow),
    walls: level.walls?.map((wall) => ({ ...wall })),
    movingPlatforms: level.movingPlatforms?.map((mp) => ({ ...mp })),
    crumblePlatforms: level.crumblePlatforms?.map((cp) => ({ ...cp })),
    beatPlatforms: level.beatPlatforms?.map((bp) => ({ ...bp })),
    springs: level.springs?.map((sp) => ({ ...sp })),
    boostPads: level.boostPads?.map((bp) => ({ ...bp })),
    parryOrbs: level.parryOrbs?.map((orb) => ({ ...orb })),
    barrels: level.barrels?.map((barrel) => ({ ...barrel })),
    hazards: level.hazards?.map((hazard) => ({ ...hazard })),
    enemies: level.enemies?.map((enemy) => ({ ...enemy })),
  }
}

export class GameState {
  currentLevelId: number
  level: LevelData
  levelRuntime: LevelRuntime
  player: Player
  windows: GameWindow[]
  snapGuides: SnapGuide[]
  worldOrigin: Point
  gameCompleted: boolean
  customSprite: CustomSpriteData | null
  defaultHero: DefaultHeroConfig
  savedCharacters: SavedCharacter[]
  playerFacing: 1 | -1
  physicalAlign: Point

  constructor() {
    this.currentLevelId = level1.id
    this.level = cloneLevel(level1)
    this.levelRuntime = createInitialRuntime(level1)
    this.player = this.createPlayer()
    this.worldOrigin = { x: 0, y: 0 }
    this.gameCompleted = false
    const characterSettings = loadCharacterSettings()
    this.defaultHero = characterSettings.defaultHero
    this.savedCharacters = characterSettings.library
    this.customSprite = loadStoredSprite(this.savedCharacters)
    this.playerFacing = 1
    this.physicalAlign = loadPhysicalAlign()
    this.windows = level1.initialWindows.map(cloneWindow)
    this.snapGuides = []
    refreshLevelRuntime(this.level, this.levelRuntime, this.windows)
  }

  setCustomSprite(sprite: CustomSpriteData | null): boolean {
    this.customSprite = cloneSprite(sprite)
    return saveStoredSprite(this.customSprite, this.savedCharacters)
  }

  setDefaultHero(config: DefaultHeroConfig): boolean {
    const next = cloneDefaultHero(config)
    const library = next.kind === 'custom'
      ? addCharacter(this.savedCharacters, next.sprite)
      : this.savedCharacters
    return this.updateCharacterSettings(library, next)
  }

  saveCharacter(sprite: CustomSpriteData): boolean {
    const library = addCharacter(this.savedCharacters, cloneSprite(sprite)!)
    return library === this.savedCharacters || this.updateCharacterSettings(library, this.defaultHero)
  }

  removeSavedCharacter(id: string): boolean {
    const entry = this.savedCharacters.find(character => character.id === id)
    if (!entry) return false
    const library = this.savedCharacters.filter(character => character.id !== id)
    const current = this.defaultHero
    const next = current.kind === 'custom' && sameCharacter(entry.sprite, current.sprite)
      ? { ...DEFAULT_HERO_CONFIG }
      : current
    if (!this.updateCharacterSettings(library, next)) return false
    if (sameCharacter(entry.sprite, this.customSprite)) this.setCustomSprite(null)
    return true
  }

  private updateCharacterSettings(library: SavedCharacter[], config: DefaultHeroConfig): boolean {
    if (!saveCharacterSettings(library, config)) return false
    this.savedCharacters = library
    this.defaultHero = config
    return true
  }

  setPhysicalAlign(offset: Point): void {
    this.physicalAlign = {
      x: clampAlignOffset(offset.x),
      y: clampAlignOffset(offset.y),
    }
    savePhysicalAlign(this.physicalAlign)
  }

  loadLevel(level: LevelData): void {
    this.currentLevelId = level.id
    this.level = cloneLevel(level)
    this.levelRuntime = createInitialRuntime(level)
    this.player = this.createPlayer()
    this.playerFacing = 1
    this.gameCompleted = false
    this.snapGuides = []
    this.replaceWindows(level.initialWindows)
  }

  reset(fromCheckpoint = false): void {
    const checkpoint = fromCheckpoint && this.levelRuntime.checkpointReached
      ? (this.levelRuntime.activeCheckpoint ?? this.level.checkpoint)
      : undefined
    const hadKey = this.player.hasKey
    const hadShards = this.levelRuntime.collectedShards
    const reachedMask = this.levelRuntime.reachedCheckpointMask
    const waterReferenceWidth = this.levelRuntime.physicalWaterReferenceWidth
    this.player = this.createPlayer()
    this.playerFacing = 1
    this.levelRuntime = createInitialRuntime(this.level)
    this.levelRuntime.physicalWaterReferenceWidth = waterReferenceWidth
    if (checkpoint) {
      this.player.x = checkpoint.x - PLAYER_SIZE / 2
      this.player.y = checkpoint.y - PLAYER_SIZE
      this.player.isGrounded = true
      this.player.hasKey = hadKey
      this.levelRuntime.checkpointReached = true
      this.levelRuntime.reachedCheckpointMask = reachedMask
      this.levelRuntime.activeCheckpoint = { ...checkpoint }
      this.levelRuntime.collectedShards = hadShards
      this.levelRuntime.respawnInvulnTicks = this.level.windowAssist ? RESPAWN_INVULN_TICKS : 0
    }
    this.gameCompleted = false
    refreshLevelRuntime(this.level, this.levelRuntime, this.windows)
  }

  upsertWindow(windowRect: GameWindow): void {
    const index = this.windows.findIndex((item) => item.id === windowRect.id)
    if (index === -1) this.windows.push(cloneWindow(windowRect))
    else this.windows[index] = cloneWindow(windowRect)
    refreshLevelRuntime(this.level, this.levelRuntime, this.windows)
  }

  setWindowGeometryOnly(windowRect: GameWindow): void {
    const index = this.windows.findIndex((item) => item.id === windowRect.id)
    if (index === -1) this.windows.push(cloneWindow(windowRect))
    else this.windows[index] = cloneWindow(windowRect)
  }

  replaceWindows(windows: GameWindow[]): void {
    this.windows = windows.map(cloneWindow)
    refreshLevelRuntime(this.level, this.levelRuntime, this.windows)
  }

  applySnapshot(snapshot: GameSnapshot): void {
    if (this.currentLevelId !== snapshot.currentLevelId) {
      const targetLevel = getLevelById(snapshot.currentLevelId)
      if (targetLevel) {
        this.level = cloneLevel(targetLevel)
      }
      this.currentLevelId = snapshot.currentLevelId
    }
    this.levelRuntime = {
      ...snapshot.levelRuntime,
      waterBounds: snapshot.levelRuntime.waterBounds
        ? { ...snapshot.levelRuntime.waterBounds }
        : null,
      xrayRect: snapshot.levelRuntime.xrayRect
        ? { ...snapshot.levelRuntime.xrayRect }
        : null,
      activeCheckpoint: snapshot.levelRuntime.activeCheckpoint
        ? { ...snapshot.levelRuntime.activeCheckpoint }
        : null,
      crumbleTimers: [...(snapshot.levelRuntime.crumbleTimers ?? [])],
      parryCooldowns: [...(snapshot.levelRuntime.parryCooldowns ?? [])],
      enemyCooldowns: [...(snapshot.levelRuntime.enemyCooldowns ?? [])],
      springPulseTicks: [...(snapshot.levelRuntime.springPulseTicks ?? [])],
    }
    this.player = { ...snapshot.player }
    this.worldOrigin = { ...snapshot.worldOrigin }
    this.gameCompleted = snapshot.gameCompleted
    this.windows = snapshot.windows.map(cloneWindow)
    if (snapshot.customSprite !== undefined) {
      this.customSprite = cloneSprite(snapshot.customSprite)
    }
    if (snapshot.defaultHero !== undefined) {
      this.defaultHero = cloneDefaultHero(snapshot.defaultHero)
    }
    if (snapshot.playerFacing !== undefined) {
      this.playerFacing = snapshot.playerFacing
    }
    if (snapshot.physicalAlign !== undefined) {
      this.physicalAlign = {
        x: clampAlignOffset(snapshot.physicalAlign.x),
        y: clampAlignOffset(snapshot.physicalAlign.y),
      }
    }
  }

  createSnapshot(frameId: number): GameSnapshot {
    return {
      frameId,
      timestamp: performance.now(),
      worldOrigin: { ...this.worldOrigin },
      gameCompleted: this.gameCompleted,
      currentLevelId: this.currentLevelId,
      levelRuntime: {
        ...this.levelRuntime,
        waterBounds: this.levelRuntime.waterBounds
          ? { ...this.levelRuntime.waterBounds }
          : null,
        xrayRect: this.levelRuntime.xrayRect
          ? { ...this.levelRuntime.xrayRect }
          : null,
        activeCheckpoint: this.levelRuntime.activeCheckpoint
          ? { ...this.levelRuntime.activeCheckpoint }
          : null,
        crumbleTimers: [...this.levelRuntime.crumbleTimers],
        parryCooldowns: [...this.levelRuntime.parryCooldowns],
        enemyCooldowns: [...this.levelRuntime.enemyCooldowns],
        springPulseTicks: [...this.levelRuntime.springPulseTicks],
      },
      player: { ...this.player },
      windows: this.windows.map(cloneWindow),
      customSprite: cloneSprite(this.customSprite),
      defaultHero: cloneDefaultHero(this.defaultHero),
      playerFacing: this.playerFacing,
      physicalAlign: { ...this.physicalAlign },
    }
  }

  private createPlayer(): Player {
    return {
      x: this.level.spawn.x,
      y: this.level.spawn.y,
      vx: 0,
      vy: 0,
      isGrounded: false,
      hasKey: false,
      coyoteFrames: 0,
      jumpBufferFrames: 0,
      wallCoyoteFrames: 0,
      wallCoyoteDir: 0,
      jumpCutReady: false,
    }
  }
}
