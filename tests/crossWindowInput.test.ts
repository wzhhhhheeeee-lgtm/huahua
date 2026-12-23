import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GameState } from '../frontend/src/core/GameState.ts'
import { KeyboardInput } from '../frontend/src/input/KeyboardInput.ts'
import { FullscreenDetect } from '../frontend/src/modules/FullscreenDetect.ts'
import { WindowManager } from '../frontend/src/modules/WindowManager.ts'
import { WindowSync } from '../frontend/src/modules/WindowSync.ts'
import { MOVE_SPEED, PING_TIMEOUT_MS } from '../frontend/src/utils/constants.ts'
import type { RemoteInputPayload } from '../frontend/src/utils/types.ts'

type Listener = (event: unknown) => void

class ListenerHub {
  private readonly listeners = new Map<string, Set<Listener>>()

  add(type: string, cb: Listener): void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set<Listener>()
      this.listeners.set(type, set)
    }
    set.add(cb)
  }

  remove(type: string, cb: Listener): void {
    this.listeners.get(type)?.delete(cb)
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    const set = this.listeners.get(type)
    if (!set) return
    for (const cb of [...set]) cb(event)
  }
}

interface FakeChannelBus {
  channels: Map<string, Set<FakeBroadcastChannel>>
}

class FakeBroadcastChannel {
  private readonly bus: FakeChannelBus
  private readonly name: string
  private readonly hub = new ListenerHub()
  private closed = false

  constructor(name: string, bus: FakeChannelBus) {
    this.name = name
    this.bus = bus
    let set = bus.channels.get(name)
    if (!set) {
      set = new Set<FakeBroadcastChannel>()
      bus.channels.set(name, set)
    }
    set.add(this)
  }

  addEventListener(type: string, cb: Listener): void {
    this.hub.add(type, cb)
  }

  removeEventListener(type: string, cb: Listener): void {
    this.hub.remove(type, cb)
  }

  postMessage(data: unknown): void {
    if (this.closed) return
    const peers = this.bus.channels.get(this.name)
    if (!peers) return
    for (const peer of [...peers]) {
      if (peer === this || peer.closed) continue
      peer.hub.dispatch('message', { data })
    }
  }

  close(): void {
    this.closed = true
    this.bus.channels.get(this.name)?.delete(this)
  }
}

interface FakeWindowContext {
  windowHub: ListenerHub
  documentHub: ListenerHub
  fakeWindow: Record<string, unknown>
  fakeDocument: {
    activeElement: null
    visibilityState: 'visible' | 'hidden'
    body: { dataset: Record<string, string> }
    addEventListener: (type: string, cb: Listener) => void
    removeEventListener: (type: string, cb: Listener) => void
  }
  intervals: Map<number, () => void>
  activate: () => void
  dispatchKey: (type: 'keydown' | 'keyup', code: string, extra?: Record<string, unknown>) => boolean
  dispatchBlur: () => void
  dispatchPageHide: () => void
  setHidden: (hidden: boolean) => void
}

function createFakeWindowContext(
  bus: FakeChannelBus,
  search = '',
  screenX = 100,
): FakeWindowContext {
  const windowHub = new ListenerHub()
  const documentHub = new ListenerHub()
  const intervals = new Map<number, () => void>()
  let nextTimerId = 1

  const fakeDocument = {
    activeElement: null,
    visibilityState: 'visible' as 'visible' | 'hidden',
    body: { dataset: {} as Record<string, string> },
    addEventListener(type: string, cb: Listener) {
      documentHub.add(type, cb)
    },
    removeEventListener(type: string, cb: Listener) {
      documentHub.remove(type, cb)
    },
  }

  const fakeWindow: Record<string, unknown> = {
    location: { origin: 'http://localhost:5173', href: `http://localhost:5173/${search}`, search },
    opener: search.includes('role=viewport') ? {} : null,
    innerWidth: 500,
    innerHeight: 420,
    outerWidth: 516,
    outerHeight: 462,
    screenX,
    screenY: 40,
    screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1032 },
    addEventListener(type: string, cb: Listener) {
      windowHub.add(type, cb)
    },
    removeEventListener(type: string, cb: Listener) {
      windowHub.remove(type, cb)
    },
    setInterval(cb: () => void) {
      const id = nextTimerId++
      intervals.set(id, cb)
      return id
    },
    clearInterval(id: number) {
      intervals.delete(id)
    },
    setTimeout,
    clearTimeout,
    close() {
      windowHub.dispatch('pagehide', {})
    },
  }

  class BoundChannel extends FakeBroadcastChannel {
    constructor(name: string) {
      super(name, bus)
    }
  }

  const activate = (): void => {
    ;(globalThis as Record<string, unknown>).window = fakeWindow
    ;(globalThis as Record<string, unknown>).document = fakeDocument
    ;(globalThis as Record<string, unknown>).BroadcastChannel = BoundChannel
  }

  return {
    windowHub,
    documentHub,
    fakeWindow,
    fakeDocument,
    intervals,
    activate,
    dispatchKey(type, code, extra = {}) {
      let prevented = false
      activate()
      windowHub.dispatch(type, {
        code,
        repeat: false,
        ctrlKey: false,
        metaKey: false,
        preventDefault() {
          prevented = true
        },
        ...extra,
      })
      return prevented
    },
    dispatchBlur() {
      activate()
      windowHub.dispatch('blur', {})
    },
    dispatchPageHide() {
      activate()
      windowHub.dispatch('pagehide', {})
    },
    setHidden(hidden: boolean) {
      activate()
      fakeDocument.visibilityState = hidden ? 'hidden' : 'visible'
      documentHub.dispatch('visibilitychange', {})
    },
  }
}

function withCrossWindowEnv(
  run: (tools: {
    bus: FakeChannelBus
    createContext: (search?: string, screenX?: number) => FakeWindowContext
    setNow: (value: number) => void
  }) => void,
): void {
  const globals = globalThis as Record<string, unknown>
  const prevWindow = globals.window
  const prevDocument = globals.document
  const prevChannel = globals.BroadcastChannel
  const prevNow = performance.now
  let fakeNow = 1000
  performance.now = () => fakeNow

  const bus: FakeChannelBus = { channels: new Map() }
  try {
    run({
      bus,
      createContext: (search = '', screenX = 100) => createFakeWindowContext(bus, search, screenX),
      setNow: (value) => {
        fakeNow = value
      },
    })
  } finally {
    performance.now = prevNow
    globals.window = prevWindow
    globals.document = prevDocument
    globals.BroadcastChannel = prevChannel
  }
}

describe('Cross-window keyboard input forwarding', () => {
  it('forwards movement, jump, and reset keys from the small viewport window to host', () => {
    withCrossWindowEnv(({ createContext }) => {
      const hostCtx = createContext('', 0)
      const viewportCtx = createContext('?role=viewport', 700)
      const state = new GameState()

      hostCtx.activate()
      const hostInput = new KeyboardInput()
      const hostSync = new WindowSync('host', 'main', {
        onRemoteInput: (sourceId, input) => hostInput.applyRemoteInput(sourceId, input),
        onRemoteInputClear: (sourceId) => {
          if (sourceId) hostInput.clearRemoteSource(sourceId)
          else hostInput.clearRemoteInputs()
        },
      })

      const emitted: RemoteInputPayload[] = []
      viewportCtx.activate()
      const viewportSync = new WindowSync('viewport', 'vp-1')
      const viewportInput = new KeyboardInput({
        onRemoteInput: (input) => {
          emitted.push(input)
          viewportSync.sendRemoteInput(input)
        },
      })

      // Host lost OS focus when the user clicked another window, then clicked the small window.
      hostCtx.dispatchBlur()

      viewportCtx.dispatchKey('keydown', 'KeyD')
      viewportCtx.dispatchKey('keydown', 'KeyD', { repeat: true })
      hostInput.updatePlayer(state.player)
      assert.equal(state.player.vx, MOVE_SPEED)
      assert.equal(emitted.length, 1)

      viewportCtx.dispatchKey('keydown', 'Space')
      assert.equal(hostInput.consumeJump(), true)
      assert.equal(hostInput.consumeJump(), false)

      viewportCtx.dispatchKey('keydown', 'KeyR')
      assert.equal(hostInput.consumeReset(), true)
      assert.equal(hostInput.consumeReset(), false)

      viewportCtx.dispatchKey('keyup', 'KeyD')
      hostInput.updatePlayer(state.player)
      assert.equal(state.player.vx, 0)

      viewportCtx.activate()
      viewportInput.dispose()
      viewportSync.dispose()
      hostCtx.activate()
      hostInput.dispose()
      hostSync.dispose()
    })
  })

  it('clears held movement keys on viewport blur or hidden state without wiping host blur', () => {
    withCrossWindowEnv(({ createContext }) => {
      const hostCtx = createContext('', 0)
      const viewportCtx = createContext('?role=viewport', 700)
      const state = new GameState()

      hostCtx.activate()
      const hostInput = new KeyboardInput()
      const hostSync = new WindowSync('host', 'main', {
        onRemoteInput: (sourceId, input) => hostInput.applyRemoteInput(sourceId, input),
        onRemoteInputClear: (sourceId) => {
          if (sourceId) hostInput.clearRemoteSource(sourceId)
          else hostInput.clearRemoteInputs()
        },
      })

      viewportCtx.activate()
      const viewportSync = new WindowSync('viewport', 'vp-2')
      const viewportInput = new KeyboardInput({
        onRemoteInput: (input) => viewportSync.sendRemoteInput(input),
      })

      viewportCtx.dispatchKey('keydown', 'ArrowLeft')
      hostInput.updatePlayer(state.player)
      assert.equal(state.player.vx, -MOVE_SPEED)

      // Host blur must not kill active remote viewport controls.
      hostCtx.dispatchBlur()
      hostInput.updatePlayer(state.player)
      assert.equal(state.player.vx, -MOVE_SPEED)

      // Viewport losing focus to another window must release the held movement key.
      viewportCtx.dispatchBlur()
      hostInput.updatePlayer(state.player)
      assert.equal(state.player.vx, 0)

      // Re-focusing viewport and hiding it also releases held keys.
      viewportCtx.dispatchKey('keydown', 'ArrowRight')
      hostInput.updatePlayer(state.player)
      assert.equal(state.player.vx, MOVE_SPEED)

      viewportCtx.setHidden(true)
      hostInput.updatePlayer(state.player)
      assert.equal(state.player.vx, 0)

      viewportCtx.activate()
      viewportInput.dispose()
      viewportSync.dispose()
      hostCtx.activate()
      hostInput.dispose()
      hostSync.dispose()
    })
  })

  it('clears remote keys when viewport closes, times out, or host switches to virtual mode', () => {
    withCrossWindowEnv(({ createContext, setNow }) => {
      const hostCtx = createContext('', 0)
      const viewportCtx = createContext('?role=viewport', 700)
      const hostState = new GameState()
      const viewportState = new GameState()

      hostCtx.activate()
      const hostInput = new KeyboardInput()
      const hostManager = new WindowManager(hostState, true, 'main', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onRemoteInput: (sourceId, input) => hostInput.applyRemoteInput(sourceId, input),
        onRemoteInputClear: (sourceId) => {
          if (sourceId) hostInput.clearRemoteSource(sourceId)
          else hostInput.clearRemoteInputs()
        },
        onToast: () => undefined,
      })
      hostManager.start()

      viewportCtx.activate()
      const viewportManager = new WindowManager(viewportState, false, 'vp-3', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onToast: () => undefined,
      })
      viewportManager.start()
      const viewportInput = new KeyboardInput({
        onRemoteInput: (input) => viewportManager.sendRemoteInput(input),
      })

      // Held key while viewport becomes stale past PING_TIMEOUT_MS
      viewportCtx.dispatchKey('keydown', 'KeyD')
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, MOVE_SPEED)

      setNow(1000 + PING_TIMEOUT_MS + 100)
      hostCtx.activate()
      for (const cb of hostCtx.intervals.values()) cb()
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, 0)

      // Release previous key, press again, then switch host to virtual mode (disposes host WindowSync)
      viewportCtx.dispatchKey('keyup', 'KeyD')
      viewportCtx.dispatchKey('keydown', 'KeyA')
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, -MOVE_SPEED)

      hostCtx.activate()
      hostManager.enterVirtualMode('user_request')
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, 0)
      assert.equal(hostManager.mode, 'virtual')

      // Invalid remote key codes are ignored
      hostInput.applyRemoteInput('vp-extra', {
        pressedKeys: ['Space' as never, 'KeyV' as never],
      })
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, 0)

      viewportCtx.activate()
      viewportInput.dispose()
      viewportManager.dispose()
      hostCtx.activate()
      hostInput.dispose()
      hostManager.dispose()
    })
  })

  it('clears remote keys and falls back to virtual mode on viewport pagehide', () => {
    withCrossWindowEnv(({ createContext }) => {
      const hostCtx = createContext('', 0)
      const viewportCtx = createContext('?role=viewport', 700)
      const hostState = new GameState()
      const viewportState = new GameState()

      hostCtx.activate()
      const hostInput = new KeyboardInput()
      const hostManager = new WindowManager(hostState, true, 'main', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onRemoteInput: (sourceId, input) => hostInput.applyRemoteInput(sourceId, input),
        onRemoteInputClear: (sourceId) => {
          if (sourceId) hostInput.clearRemoteSource(sourceId)
          else hostInput.clearRemoteInputs()
        },
        onToast: () => undefined,
      })
      hostManager.start()

      viewportCtx.activate()
      const viewportManager = new WindowManager(viewportState, false, 'vp-4', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onToast: () => undefined,
      })
      viewportManager.start()
      const viewportInput = new KeyboardInput({
        onRemoteInput: (input) => viewportManager.sendRemoteInput(input),
      })

      viewportCtx.dispatchKey('keydown', 'KeyD')
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, MOVE_SPEED)

      viewportCtx.dispatchPageHide()
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, 0)
      assert.equal(hostManager.mode, 'virtual')

      viewportCtx.activate()
      viewportInput.dispose()
      viewportManager.dispose()
      hostCtx.activate()
      hostInput.dispose()
      hostManager.dispose()
    })
  })

  it('waits for the expanded window before fitting the map and returns to native view immediately', () => {
    withCrossWindowEnv(({ createContext }) => {
      const ctx = createContext()
      ctx.activate()
      Object.assign(ctx.fakeWindow, { screenX: 0, screenY: 0, outerWidth: 1920, outerHeight: 1032 })
      let toolOpen = false
      const detector = new FullscreenDetect({
        needsWindowedMode: () => toolOpen,
        onChange: () => undefined,
        onRestoreHint: () => undefined,
      })
      detector.start()
      assert.equal(detector.shouldShowFullMap(0), false)
      ctx.fakeWindow.outerHeight = 980
      assert.equal(detector.shouldShowFullMap(100), false)
      ctx.fakeWindow.outerHeight = 1032
      assert.equal(detector.shouldShowFullMap(110), false)
      assert.equal(detector.shouldShowFullMap(260), true)
      toolOpen = true
      assert.equal(detector.shouldShowFullMap(261), false)
      detector.stop()
    })
  })

  it('shares popup zoom with host when DPR matches and applies physicalAlign on viewport', () => {
    withCrossWindowEnv(({ createContext }) => {
      const hostCtx = createContext('', 0)
      const viewportCtx = createContext('?role=viewport', 640)
      // Simulate 125% zoom on clean popup (outerWidth=520, innerWidth=403) and sidebar on host
      hostCtx.fakeWindow.outerWidth = 700
      hostCtx.fakeWindow.innerWidth = 620
      hostCtx.fakeWindow.outerHeight = 620
      hostCtx.fakeWindow.innerHeight = 520
      hostCtx.fakeWindow.devicePixelRatio = 1.25
      viewportCtx.fakeWindow.outerWidth = 520
      viewportCtx.fakeWindow.innerWidth = 403
      viewportCtx.fakeWindow.outerHeight = 560
      viewportCtx.fakeWindow.innerHeight = 414
      viewportCtx.fakeWindow.devicePixelRatio = 1.25

      const hostState = new GameState()
      const viewportState = new GameState()
      hostState.setPhysicalAlign({ x: -2, y: 4 })

      hostCtx.activate()
      const hostManager = new WindowManager(hostState, true, 'main', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onToast: () => undefined,
      })
      hostManager.start()

      viewportCtx.activate()
      const viewportManager = new WindowManager(viewportState, false, 'vp-zoom', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onToast: () => undefined,
      })
      viewportManager.start()
      hostManager.afterTick()

      hostCtx.activate()
      assert.equal(hostManager.getEffectiveZoom(), 1.25)
      assert.equal(hostManager.getRenderScale(), 0.8)

      viewportCtx.activate()
      viewportManager.beforeRender()
      const vpRect = viewportState.windows.find((w) => w.id === 'vp-zoom')
      assert.ok(vpRect)
      assert.equal(vpRect.screenX, 648 - hostState.worldOrigin.x - 2)

      // The real popup content starts at (650, 75), including asymmetric chrome.
      viewportCtx.windowHub.dispatch('pointermove', {
        isTrusted: true, clientX: 80, clientY: 40, screenX: 750, screenY: 125,
      })
      viewportManager.beforeRender()
      const measured = viewportState.windows.find((w) => w.id === 'vp-zoom')
      assert.equal(measured?.screenX, 650 - hostState.worldOrigin.x - 2)
      assert.equal(measured?.screenY, 75 - hostState.worldOrigin.y + 4)

      // Changing the popup frame should not cause it to re-estimate and send a different zoom.
      Object.assign(viewportCtx.fakeWindow, { outerWidth: 620, innerWidth: 620 })
      viewportManager.beforeRender()
      assert.equal(viewportManager.getRenderScale(), 0.8)
      hostCtx.activate()
      Object.assign(hostCtx.fakeWindow, { outerWidth: 800, innerWidth: 800 })
      hostManager.beforeRender()
      assert.equal(hostManager.getRenderScale(), 0.8)
      hostCtx.fakeWindow.devicePixelRatio = 1.5
      assert.equal(hostManager.getEffectiveZoom(), 1.5)
      viewportCtx.activate()

      viewportManager.dispose()
      hostCtx.activate()
      hostManager.dispose()
    })
  })

  it('nudges physicalAlign from viewport via Alt+Arrow and Alt+0 without moving player', () => {
    withCrossWindowEnv(({ createContext }) => {
      const hostCtx = createContext('', 0)
      const viewportCtx = createContext('?role=viewport', 640)
      const hostState = new GameState()
      const viewportState = new GameState()

      hostCtx.activate()
      const alignUpdates: Array<{ x: number; y: number }> = []
      const hostManager = new WindowManager(hostState, true, 'main', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onPhysicalAlignChange: (align) => alignUpdates.push(align),
        onToast: () => undefined,
      })
      const hostInput = new KeyboardInput({
        onAlignNudge: (dx, dy) => hostManager.nudgePhysicalAlign(dx, dy),
        onAlignReset: () => hostManager.resetPhysicalAlign(),
      })
      hostManager.start()

      viewportCtx.activate()
      const viewportManager = new WindowManager(viewportState, false, 'vp-align', {
        onModeChange: () => undefined,
        onStageRectChange: () => undefined,
        onToast: () => undefined,
      })
      const viewportInput = new KeyboardInput({
        onRemoteInput: (input) => viewportManager.sendRemoteInput(input),
      })
      viewportManager.start()
      hostCtx.activate()
      hostManager.afterTick()
      viewportCtx.activate()
      viewportManager.beforeRender()
      const initialY = viewportState.windows.find((w) => w.id === 'vp-align')!.screenY

      // Alt+ArrowUp nudges tool content up (physicalAlign.y = +1) without moving player horizontally
      viewportCtx.dispatchKey('keydown', 'ArrowUp', { altKey: true })
      viewportCtx.dispatchKey('keydown', 'ArrowLeft', { altKey: true })
      hostCtx.activate()
      hostInput.updatePlayer(hostState.player)
      assert.equal(hostState.player.vx, 0)
      assert.deepEqual(hostState.physicalAlign, { x: 1, y: 1 })
      assert.deepEqual(alignUpdates.at(-1), { x: 1, y: 1 })

      viewportCtx.activate()
      viewportManager.beforeRender()
      const movedWin = viewportState.windows.find((w) => w.id === 'vp-align')!
      assert.equal(movedWin.screenY, initialY + 1)

      viewportCtx.dispatchKey('keydown', 'Digit0', { altKey: true })
      assert.deepEqual(hostState.physicalAlign, { x: 0, y: 0 })

      viewportInput.dispose()
      viewportManager.dispose()
      hostCtx.activate()
      hostInput.dispose()
      hostManager.dispose()
    })
  })
})
