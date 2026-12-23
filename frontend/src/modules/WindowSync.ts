import type { GameState } from '../core/GameState'
import {
  PING_INTERVAL_MS,
  PING_PUSH_MIN_MS,
  PING_TIMEOUT_MS,
  SYNC_CHANNEL_NAME,
  SYNC_CLEANUP_MS,
} from '../utils/constants'
import type {
  BroadcastMessage,
  GameSnapshot,
  GameWindow,
  RemoteInputPayload,
  VirtualModeReason,
  WindowRole,
} from '../utils/types'

interface WindowSyncCallbacks {
  onWindowsChange?: (windows: GameWindow[]) => void
  onSnapshot?: (snapshot: GameSnapshot) => void
  onRemoteInput?: (sourceId: string, input: RemoteInputPayload) => void
  onRemoteInputClear?: (sourceId?: string) => void
  onWindowClosed?: (windowId: string) => void
  onSwitchToVirtual?: (reason: VirtualModeReason) => void
}

interface HeartbeatRecord {
  windowRect: GameWindow
  lastSeen: number
}

export class WindowSync {
  private readonly channel: BroadcastChannel
  private readonly callbacks: WindowSyncCallbacks
  private readonly role: WindowRole
  private readonly senderId: string
  private readonly registry = new Map<string, HeartbeatRecord>()
  private readonly remoteInputTimestamps = new Map<string, number>()
  private hostRect: GameWindow | null = null
  private viewportRect: GameWindow | null = null
  private viewportZoom = 1
  private peerZoom: { zoom: number; dpr: number } | null = null
  private pingTimer: number | null = null
  private cleanupTimer: number | null = null
  private lastPingAt = -PING_PUSH_MIN_MS
  private frameId = 0
  private lastSprite: GameState['customSprite'] | undefined
  private lastDefault: GameState['defaultHero'] | undefined
  private disposed = false

  constructor(
    role: WindowRole,
    senderId: string,
    callbacks: WindowSyncCallbacks = {},
  ) {
    this.role = role
    this.senderId = senderId
    this.callbacks = callbacks
    this.channel = new BroadcastChannel(SYNC_CHANNEL_NAME)
    this.channel.addEventListener('message', this.handleMessage)
    document.body.dataset.syncRole = role

    if (role === 'viewport') {
      this.sendPing()
      this.pingTimer = window.setInterval(this.sendPing, PING_INTERVAL_MS)
      window.addEventListener('pagehide', this.notifyClosed)
    } else {
      this.cleanupTimer = window.setInterval(this.removeStaleWindows, SYNC_CLEANUP_MS)
    }
  }

  hasConnectedViewports(): boolean {
    return this.registry.size > 0
  }

  getPeerZoom(): number | null {
    if (!this.peerZoom || typeof window === 'undefined') return null
    const ownDpr = window.devicePixelRatio || 1
    if (Math.abs(ownDpr - this.peerZoom.dpr) > 0.02) return null
    return this.peerZoom.zoom
  }

  updateHostRect(windowRect: GameWindow): void {
    this.hostRect = { ...windowRect }
  }

  updateViewportRect(windowRect: GameWindow, zoom: number, pushImmediately = false): void {
    this.viewportRect = { ...windowRect }
    this.viewportZoom = zoom
    if (!pushImmediately) return
    const now = performance.now()
    if (now - this.lastPingAt >= PING_PUSH_MIN_MS) {
      this.sendPing()
    }
  }

  broadcastFrame(state: GameState): void {
    if (this.role !== 'host' || this.disposed) return
    this.frameId += 1
    const snapshot = state.createSnapshot(this.frameId)
    if (this.lastSprite === state.customSprite) delete snapshot.customSprite
    if (this.lastDefault === state.defaultHero) delete snapshot.defaultHero
    this.lastSprite = state.customSprite
    this.lastDefault = state.defaultHero
    this.post({
      type: 'frameState',
      role: 'host',
      senderId: this.senderId,
      timestamp: performance.now(),
      snapshot,
    })
  }

  requestVirtualMode(reason: VirtualModeReason): void {
    this.post({
      type: 'switchVirtualMode',
      senderId: this.senderId,
      timestamp: performance.now(),
      reason,
    })
  }

  sendRemoteInput(input: RemoteInputPayload): void {
    if (this.role !== 'viewport' || this.disposed) return
    this.post({
      type: 'remoteInput',
      role: 'viewport',
      senderId: this.senderId,
      timestamp: performance.now(),
      input: {
        pressedKeys: [...input.pressedKeys],
        ...(input.jump ? { jump: true } : {}),
        ...(input.reset ? { reset: true } : {}),
        ...(input.alignDelta ? { alignDelta: { ...input.alignDelta } } : {}),
        ...(input.alignReset ? { alignReset: true } : {}),
      },
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer)
    if (this.cleanupTimer !== null) window.clearInterval(this.cleanupTimer)
    window.removeEventListener('pagehide', this.notifyClosed)
    this.channel.removeEventListener('message', this.handleMessage)
    this.channel.close()
    this.registry.clear()
    this.remoteInputTimestamps.clear()
    this.peerZoom = null
    if (this.role === 'host') this.callbacks.onRemoteInputClear?.()
  }

  private post(message: BroadcastMessage): void {
    if (!this.disposed) this.channel.postMessage(message)
  }

  private readonly sendPing = (): void => {
    if (!this.viewportRect || this.disposed) return
    const now = performance.now()
    this.lastPingAt = now
    this.post({
      type: 'ping',
      role: 'viewport',
      senderId: this.senderId,
      timestamp: now,
      window: { ...this.viewportRect },
      zoom: this.viewportZoom,
      dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    })
    document.body.dataset.lastPing = String(now)
  }

  private readonly notifyClosed = (): void => {
    this.post({
      type: 'windowClosed',
      role: 'viewport',
      senderId: this.senderId,
      timestamp: performance.now(),
      windowId: this.senderId,
    })
  }

  private readonly handleMessage = (event: MessageEvent<BroadcastMessage>): void => {
    const message = event.data
    if (!message || message.senderId === this.senderId) return

    if (message.type === 'ping' && this.role === 'host') {
      const now = performance.now()
      if (!this.registry.has(message.senderId)) {
        this.lastSprite = undefined
        this.lastDefault = undefined
      }
      this.registry.set(message.senderId, {
        windowRect: { ...message.window, id: message.senderId },
        lastSeen: now,
      })
      if (
        typeof message.zoom === 'number' &&
        Number.isFinite(message.zoom) &&
        message.zoom >= 0.25 &&
        message.zoom <= 4 &&
        typeof message.dpr === 'number' &&
        Number.isFinite(message.dpr)
      ) {
        this.peerZoom = { zoom: message.zoom, dpr: message.dpr }
      }
      if (this.remoteInputTimestamps.has(message.senderId)) {
        this.remoteInputTimestamps.set(message.senderId, now)
      }
      document.body.dataset.lastPing = String(now)
      this.emitWindows()
      return
    }

    if (message.type === 'frameState' && this.role === 'viewport') {
      this.callbacks.onSnapshot?.(message.snapshot)
      return
    }

    if (message.type === 'remoteInput' && this.role === 'host') {
      if (message.input.pressedKeys.length > 0) {
        this.remoteInputTimestamps.set(message.senderId, performance.now())
      } else {
        this.remoteInputTimestamps.delete(message.senderId)
      }
      this.callbacks.onRemoteInput?.(message.senderId, message.input)
      return
    }

    if (message.type === 'windowClosed' && this.role === 'host') {
      this.remoteInputTimestamps.delete(message.windowId)
      this.callbacks.onRemoteInputClear?.(message.windowId)
      this.removeWindow(message.windowId)
      return
    }

    if (message.type === 'switchVirtualMode') {
      this.callbacks.onSwitchToVirtual?.(message.reason)
    }
  }

  private removeWindow(windowId: string): void {
    this.remoteInputTimestamps.delete(windowId)
    if (!this.registry.delete(windowId)) return
    if (this.registry.size === 0) this.peerZoom = null
    this.callbacks.onRemoteInputClear?.(windowId)
    this.emitWindows()
    this.callbacks.onWindowClosed?.(windowId)
  }

  private readonly removeStaleWindows = (): void => {
    const now = performance.now()
    for (const [windowId, record] of this.registry) {
      if (now - record.lastSeen <= PING_TIMEOUT_MS) continue
      this.registry.delete(windowId)
      if (this.registry.size === 0) this.peerZoom = null
      this.remoteInputTimestamps.delete(windowId)
      this.callbacks.onRemoteInputClear?.(windowId)
      this.emitWindows()
    }
    for (const [sourceId, lastActive] of this.remoteInputTimestamps) {
      if (now - lastActive <= PING_TIMEOUT_MS) continue
      this.remoteInputTimestamps.delete(sourceId)
      this.callbacks.onRemoteInputClear?.(sourceId)
    }
  }

  private emitWindows(): void {
    if (!this.hostRect) return
    const windows = [
      { ...this.hostRect },
      ...Array.from(this.registry.values(), (record) => ({ ...record.windowRect })),
    ]
    this.callbacks.onWindowsChange?.(windows)
  }
}
