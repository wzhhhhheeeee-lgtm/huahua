export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type Platform = Rect

export interface Player extends Point {
  vx: number
  vy: number
  isGrounded: boolean
  hasKey: boolean
  coyoteFrames: number
  jumpBufferFrames: number
  wallCoyoteFrames?: number
  wallCoyoteDir?: -1 | 0 | 1
  jumpCutReady?: boolean
}

export interface GameWindow {
  id: string
  screenX: number
  screenY: number
  width: number
  height: number
}

export interface SnapGuide {
  axis: 'x' | 'y'
  pos: number
  start: number
  end: number
}

export interface StitchConfig {
  gapLeft: number
  gapRight: number
  bridgeY: number
  maxSeamGap: number
  platform: Platform
}

export interface XrayConfig {
  minOverlapArea: number
  minWaterSurfaceY?: number
}

export interface WindZone extends Rect {
  dirX: -1 | 1
  strength: number
  vent: Rect
}

export interface WindConfig {
  zones: WindZone[]
}

export type LevelTheme =
  | 'lighthouse'
  | 'tidal'
  | 'fold'
  | 'mario'
  | 'sonic'
  | 'cuphead'
  | 'hollow'
  | 'celeste'
  | 'dkc'
  | 'meatboy'
  | 'rayman'
  | 'finale'

export interface PoolConfig extends Rect {
  area?: number
  pistonY?: number
  baseFluidWidth?: number
  targetSurfaceY?: number
}

export interface MovingPlatform extends Platform {
  endX: number
  endY: number
  periodTicks?: number
  phase?: number
  style?: 'lift' | 'cloud' | 'saw_cart'
}

export interface CrumblePlatform extends Platform {
  holdTicks?: number
  respawnTicks?: number
}

export interface BeatPlatform extends Platform {
  group: 0 | 1
  periodTicks?: number
}

export interface SpringPad extends Rect {
  vx?: number
  vy: number
  dir?: 'up' | 'left' | 'right' | 'up_right' | 'up_left'
  hidden?: boolean
}

export interface BoostPad extends Rect {
  dirX: -1 | 1
  speed?: number
  durationTicks?: number
  hidden?: boolean
}

export interface ParryOrb {
  x: number
  y: number
  radius?: number
  bounceVy?: number
  respawnTicks?: number
  hidden?: boolean
}

export interface BarrelCannon {
  x: number
  y: number
  radius?: number
  angleDeg: number
  sweepDeg?: number
  sweepPeriodTicks?: number
  power?: number
  autoFireTicks?: number
  hidden?: boolean
}

export interface SpikeHazard extends Rect {
  kind: 'spikes'
  dir?: 'up' | 'down' | 'left' | 'right'
  pogoable?: boolean
}

export interface SawHazard {
  kind: 'saw'
  x: number
  y: number
  radius: number
  endX?: number
  endY?: number
  periodTicks?: number
  phase?: number
  pogoable?: boolean
}

export interface LaserHazard extends Rect {
  kind: 'laser'
  periodTicks?: number
  onTicks?: number
  warnTicks?: number
  phase?: number
}

export type Hazard = SpikeHazard | SawHazard | LaserHazard

export interface EnemySpec {
  x: number
  y: number
  w?: number
  h?: number
  patrolLeft: number
  patrolRight: number
  speed?: number
  kind?: 'goomba' | 'beetle' | 'drone'
  bounceVy?: number
  respawn?: boolean
}

export interface LoopConfig {
  triggerPadding: number
  minHorizontalOverlap: number
  fountainSpeed: number
  fountainColumnHalfWidth: number
  shaftX?: number
}

export interface LevelRuntime {
  checkpointReached: boolean
  reachedCheckpointMask: number
  activeCheckpoint: Point | null
  respawnInvulnTicks: number
  hazardTickCount: number
  slowFieldActive: boolean
  toolCatchCooldown: number
  physicalWaterReferenceWidth?: number
  stitchActive: boolean
  stitchSeamX: number | null
  waterLevel: number
  waterBounds: Rect | null
  portalCharging: boolean
  portalChargeRatio: number
  waterJumpActive: boolean
  xrayActive: boolean
  xrayRect: Rect | null
  loopActive: boolean
  loopFountainActive: boolean
  collectedShards: number
  tickCount: number
  crumbleTimers: number[]
  parryCooldowns: number[]
  enemyCooldowns: number[]
  springPulseTicks: number[]
  boostTicks: number
  boostDirX: -1 | 1
  boostSpeed: number
  activeBarrelIndex: number | null
  barrelTimer: number
  barrelCooldownIndex: number | null
  barrelCooldownTicks: number
  barrelLaunchTicks: number
  barrelVx: number
  barrelVy: number
  wallSlideDir: -1 | 0 | 1
  wallJumpLockTicks: number
  wallJumpVx: number
  beatGroup: 0 | 1
}

export interface LevelData {
  id: number
  name: string
  hint: string
  theme?: LevelTheme
  worldWidth: number
  worldHeight: number
  spawn: Point
  platforms: Platform[]
  initialWindows: GameWindow[]
  portal: Point
  checkpoint?: Point
  checkpoints?: Point[]
  windowAssist?: boolean
  key?: Point
  pool?: PoolConfig
  stitch?: StitchConfig
  hiddenPlatforms?: Platform[]
  xray?: XrayConfig
  loop?: LoopConfig
  wind?: WindConfig
  shards?: Point[]
  minWindowWidth?: number
  walls?: Rect[]
  movingPlatforms?: MovingPlatform[]
  crumblePlatforms?: CrumblePlatform[]
  beatPlatforms?: BeatPlatform[]
  springs?: SpringPad[]
  boostPads?: BoostPad[]
  parryOrbs?: ParryOrb[]
  barrels?: BarrelCannon[]
  hazards?: Hazard[]
  enemies?: EnemySpec[]
}

export type WindowMode = 'physical' | 'virtual'
export type WindowRole = 'host' | 'viewport'
export type WindowSizePreset = 'level' | 'standard' | 'compact'

export interface WindowSettings {
  autoFitOnOpen: boolean
  sizePreset: WindowSizePreset
}

export interface WindowLayoutTarget {
  preset: WindowSizePreset
  canvasWidth: number
  canvasHeight: number
  innerWidth: number
  innerHeight: number
  outerWidth: number
  outerHeight: number
  left: number
  top: number
  label: string
}

export type VirtualModeReason =
  | 'fullscreen'
  | 'user_request'
  | 'window_closed'
  | 'popup_blocked'

export interface CustomSpriteData {
  imageUrl?: string
  name: string
  width: number
  height: number
  rows: string[]
  palette: Record<string, string>
}

export interface SavedCharacter {
  id: string
  sprite: CustomSpriteData
}

export type BuiltinHeroId = 'blue' | 'pink'

export type DefaultHeroConfig =
  | { kind: 'builtin'; id: BuiltinHeroId }
  | { kind: 'custom'; sprite: CustomSpriteData }

export interface GameSnapshot {
  frameId: number
  timestamp: number
  worldOrigin: Point
  gameCompleted: boolean
  currentLevelId: number
  levelRuntime: LevelRuntime
  player: Player
  windows: GameWindow[]
  customSprite?: CustomSpriteData | null
  defaultHero?: DefaultHeroConfig
  playerFacing?: 1 | -1
  physicalAlign?: Point
}

interface MessageBase {
  senderId: string
  timestamp: number
}

export interface PingMessage extends MessageBase {
  type: 'ping'
  role: 'viewport'
  window: GameWindow
  zoom?: number
  dpr?: number
}

export interface FrameStateMessage extends MessageBase {
  type: 'frameState'
  role: 'host'
  snapshot: GameSnapshot
}

export type MovementKeyCode = 'KeyA' | 'KeyD' | 'ArrowLeft' | 'ArrowRight'

export interface RemoteInputPayload {
  pressedKeys: MovementKeyCode[]
  jump?: boolean
  jumpHeld?: boolean
  reset?: boolean
  alignDelta?: Point
  alignReset?: boolean
}

export interface RemoteInputMessage extends MessageBase {
  type: 'remoteInput'
  role: 'viewport'
  input: RemoteInputPayload
}

export interface WindowClosedMessage extends MessageBase {
  type: 'windowClosed'
  role: 'viewport'
  windowId: string
}

export interface SwitchVirtualModeMessage extends MessageBase {
  type: 'switchVirtualMode'
  reason: VirtualModeReason
}

export type BroadcastMessage =
  | PingMessage
  | FrameStateMessage
  | RemoteInputMessage
  | WindowClosedMessage
  | SwitchVirtualModeMessage
