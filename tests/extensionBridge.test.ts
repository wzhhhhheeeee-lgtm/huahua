import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { buildExtensionZipBuffer } from '../backend/extensionZip.ts'
import { level1 } from '../frontend/src/levels/level1.ts'
import { level2 } from '../frontend/src/levels/level2.ts'
import { StartupWindowFit } from '../frontend/src/modules/StartupWindowFit.ts'
import {
  computeDesktopFitBounds,
  DesktopWindowFit,
  desktopFitGap,
  isDesktopFitNeeded,
} from '../frontend/src/modules/DesktopWindowFit.ts'
import {
  computeRefinedBounds,
  EXT_SOURCE,
  PAGE_SOURCE,
  WindowExtensionBridge,
} from '../frontend/src/modules/WindowExtensionBridge.ts'
import { isWindowSizeSuitable } from '../frontend/src/modules/WindowSizer.ts'

interface PostedRecord {
  data: unknown
  origin: string
}

function withFakeBrowserEnv(
  initialAttr: string | undefined,
  run: (helpers: {
    posted: PostedRecord[]
    openedUrls: string[]
    nativeMoves: Array<[number, number]>
    nativeResizes: Array<[number, number]>
    dispatchMessage: (data: unknown, origin?: string, source?: unknown) => void
  }) => Promise<void> | void,
): Promise<void> {
  const prevWindow = (globalThis as Record<string, unknown>).window
  const prevDocument = (globalThis as Record<string, unknown>).document
  const listeners = new Set<(event: MessageEvent<unknown>) => void>()
  const posted: PostedRecord[] = []
  const openedUrls: string[] = []
  const nativeMoves: Array<[number, number]> = []
  const nativeResizes: Array<[number, number]> = []

  const fakeWindow = {
    location: { origin: 'http://localhost:5173', href: 'http://localhost:5173/', search: '' },
    opener: null,
    screenX: 0,
    screenY: 0,
    devicePixelRatio: 1,
    innerWidth: 1413,
    innerHeight: 690,
    outerWidth: 1429,
    outerHeight: 790,
    screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1032 },
    localStorage: { getItem: () => null, setItem: () => undefined },
    matchMedia: () => ({ matches: false }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    moveTo(left: number, top: number) {
      nativeMoves.push([left, top])
    },
    resizeTo(width: number, height: number) {
      nativeResizes.push([width, height])
    },
    addEventListener(type: string, cb: (event: MessageEvent<unknown>) => void) {
      if (type === 'message') listeners.add(cb)
    },
    removeEventListener(type: string, cb: (event: MessageEvent<unknown>) => void) {
      if (type === 'message') listeners.delete(cb)
    },
    postMessage(data: unknown, origin: string) {
      posted.push({ data, origin })
    },
    open(url: string) {
      openedUrls.push(url)
      return { closed: false, focus: () => undefined, close: () => undefined }
    },
  }

  const fakeDocument = {
    fullscreenElement: null,
    documentElement: {
      dataset: initialAttr ? { btwWindowExtension: initialAttr } : {},
    },
  }

  ;(globalThis as Record<string, unknown>).window = fakeWindow
  ;(globalThis as Record<string, unknown>).document = fakeDocument

  const dispatchMessage = (
    data: unknown,
    origin = 'http://localhost:5173',
    source: unknown = fakeWindow,
  ): void => {
    const event = { data, origin, source } as MessageEvent<unknown>
    for (const cb of listeners) cb(event)
  }

  return Promise.resolve(run({ posted, openedUrls, nativeMoves, nativeResizes, dispatchMessage })).finally(() => {
    ;(globalThis as Record<string, unknown>).window = prevWindow
    ;(globalThis as Record<string, unknown>).document = prevDocument
  })
}

describe('WindowExtensionBridge and direct resize sizing', () => {
  it('flags oversized canvas even when outerWidth appears narrower (e.g. zoomed out)', () => {
    const desktop = {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1032,
      availLeft: 0,
      availTop: 0,
    }
    assert.equal(
      isWindowSizeSuitable({ width: 1413, height: 690 }, { width: 930, height: 640 }, desktop),
      false,
    )
  })

  it('performs ready handshake, resize round-trip, and ignores untrusted origins', async () => {
    await withFakeBrowserEnv(undefined, async ({ posted, dispatchMessage }) => {
      let readyCount = 0
      const bridge = new WindowExtensionBridge({
        onReadyChange: (ready) => {
          if (ready) readyCount += 1
        },
      })
      assert.equal(bridge.isAvailable(), false)
      assert.equal(posted.length, 1)
      assert.deepEqual(posted[0]?.data, { source: PAGE_SOURCE, type: 'BTW_EXTENSION_PING' })

      dispatchMessage({ source: EXT_SOURCE, type: 'BTW_EXTENSION_READY' }, 'https://evil.example')
      assert.equal(bridge.isAvailable(), false)

      const waitPromise = bridge.waitForReady(200)
      dispatchMessage({ source: EXT_SOURCE, type: 'BTW_EXTENSION_READY' })
      assert.equal(await waitPromise, true)
      assert.equal(readyCount, 1)

      const resizePromise = bridge.resizeWindow({ left: 24, top: 24, width: 636, height: 640 })
      const reqMsg = posted.at(-1)?.data as { requestId: string; type: string }
      assert.equal(reqMsg.type, 'BTW_RESIZE_WINDOW')
      dispatchMessage({
        source: EXT_SOURCE,
        type: 'BTW_RESIZE_RESULT',
        requestId: reqMsg.requestId,
        ok: true,
      })
      assert.deepEqual(await resizePromise, { ok: true, error: undefined })
      bridge.dispose()
    })
  })

  it('updates StartupWindowFit resizable state when extension announces ready and applies via bridge', async () => {
    await withFakeBrowserEnv(undefined, async ({ posted, dispatchMessage }) => {
      let connectedState = false
      let resizableState = false
      let toastMessage = ''
      const fit = new StartupWindowFit({
        onPromptChange: () => undefined,
        onHandedOffChange: () => undefined,
        onTargetChange: () => undefined,
        onSettingsChange: () => undefined,
        onCanResizeChange: (v) => { resizableState = v },
        onExtensionChange: (v) => { connectedState = v },
        onToast: (msg) => { toastMessage = msg },
        onSuspendHost: () => undefined,
        onResumeHost: () => undefined,
        onRepositionTool: () => undefined,
      })
      assert.equal(fit.getExtensionConnected(), false)
      assert.equal(fit.getCanResizeInPlace(), false)

      dispatchMessage({ source: EXT_SOURCE, type: 'BTW_EXTENSION_READY' })
      assert.equal(connectedState, true)
      assert.equal(resizableState, true)
      assert.equal(fit.getExtensionConnected(), true)
      assert.equal(fit.getCanResizeInPlace(), true)

      const target = fit.computeTarget(level1, null)
      assert.ok(target.outerHeight > target.canvasHeight + 42)

      const modeResult = fit.applyPlayableWindowSize(level1, null, false)
      assert.equal(modeResult, 'resized')
      const req = posted.at(-1)?.data as { requestId: string; type: string; payload: { width: number } }
      assert.equal(req.type, 'BTW_RESIZE_WINDOW')
      assert.equal(req.payload.width, target.outerWidth)
      dispatchMessage({
        source: EXT_SOURCE,
        type: 'BTW_RESIZE_RESULT',
        requestId: req.requestId,
        ok: true,
      })
      await new Promise((resolve) => setTimeout(resolve, 10))
      assert.match(toastMessage, /直接调整浏览器为适玩窗口/)
      fit.dispose()
    })
  })

  it('computes corrective outer bounds when canvas client dimensions drift after resize', async () => {
    await withFakeBrowserEnv('1', () => {
      const fakeCanvas = { clientWidth: 620, clientHeight: 472 } as HTMLCanvasElement
      const bounds = computeRefinedBounds(
        { canvasWidth: 620, canvasHeight: 520 },
        fakeCanvas,
        { availWidth: 1920, availHeight: 1032 },
      )
      assert.deepEqual(bounds, { width: 1429, height: 838 })

      const exactCanvas = { clientWidth: 619, clientHeight: 518 } as HTMLCanvasElement
      assert.equal(
        computeRefinedBounds(
          { canvasWidth: 620, canvasHeight: 520 },
          exactCanvas,
          { availWidth: 1920, availHeight: 1032 },
        ),
        null,
      )
    })
  })

  it('opens extension guide instead of popup when disconnected, then auto-resizes once connected', async () => {
    await withFakeBrowserEnv(undefined, async ({ posted, openedUrls, dispatchMessage }) => {
      let guideOpen = false
      let afterResizeCount = 0
      let toastMessage = ''
      const fit = new StartupWindowFit({
        onPromptChange: () => undefined,
        onHandedOffChange: () => undefined,
        onTargetChange: () => undefined,
        onSettingsChange: () => undefined,
        onExtensionGuideChange: (open) => { guideOpen = open },
        onAfterResize: () => { afterResizeCount += 1 },
        onToast: (msg) => { toastMessage = msg },
        onSuspendHost: () => undefined,
        onResumeHost: () => undefined,
        onRepositionTool: () => undefined,
      })

      const result = fit.applyPlayableWindowSize(level1, null, false)
      assert.equal(result, 'needs-extension')
      assert.equal(openedUrls.length, 0)

      await new Promise((resolve) => setTimeout(resolve, 180))
      assert.equal(guideOpen, true)
      assert.equal(openedUrls.length, 0)

      dispatchMessage({ source: EXT_SOURCE, type: 'BTW_EXTENSION_READY' })
      assert.equal(guideOpen, false)
      const req = posted.at(-1)?.data as { requestId: string; type: string; payload: { width: number } }
      assert.equal(req.type, 'BTW_RESIZE_WINDOW')

      dispatchMessage({
        source: EXT_SOURCE,
        type: 'BTW_RESIZE_RESULT',
        requestId: req.requestId,
        ok: true,
      })
      await new Promise((resolve) => setTimeout(resolve, 10))
      assert.equal(afterResizeCount, 1)
      assert.match(toastMessage, /直接调整浏览器为适玩窗口/)

      const fallback = fit.openFallbackPopup(level1, null, false)
      assert.equal(fallback, 'opened-popup')
      assert.equal(openedUrls.length, 1)
      assert.match(openedUrls[0] ?? '', /window=popup/)
      fit.dispose()
    })
  })

  it('un-maximizes and resizes browser window in extension background.js and guards invalidated content.js', async () => {
    const bgSource = readFileSync(resolve(process.cwd(), 'extension/background.js'), 'utf8')
    const windowUpdates: Array<{ windowId: number; info: Record<string, unknown> }> = []
    const injectedTabs: number[] = []
    const badgeTexts: Array<{ tabId: number; text: string }> = []
    let currentState = 'maximized'
    let currentWidth = 1920
    let currentHeight = 1032
    let installedHandler: (() => void) | undefined
    let messageHandler: ((msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => unknown) | undefined

    const fakeChrome = {
      windows: {
        async get() {
          return { state: currentState, width: currentWidth, height: currentHeight, left: 0, top: 0 }
        },
        async update(windowId: number, info: Record<string, unknown>) {
          windowUpdates.push({ windowId, info })
          if (typeof info.state === 'string') currentState = info.state
          if (typeof info.width === 'number') currentWidth = info.width
          if (typeof info.height === 'number') currentHeight = info.height
          return {
            state: currentState,
            width: currentWidth,
            height: currentHeight,
            left: typeof info.left === 'number' ? info.left : 0,
            top: typeof info.top === 'number' ? info.top : 0,
          }
        },
      },
      tabs: {
        async query() {
          return [{ id: 7, url: 'http://localhost:5173/' }]
        },
      },
      scripting: {
        async executeScript(arg: { target: { tabId: number } }) {
          injectedTabs.push(arg.target.tabId)
        },
      },
      action: {
        onClicked: { addListener: () => undefined },
        async setBadgeBackgroundColor() { return undefined },
        async setBadgeText(arg: { tabId: number; text: string }) { badgeTexts.push(arg) },
      },
      runtime: {
        onInstalled: { addListener: (fn: () => void) => { installedHandler = fn } },
        onStartup: { addListener: () => undefined },
        onMessage: {
          addListener: (fn: (msg: unknown, sender: unknown, sendResponse: (res: unknown) => void) => unknown) => {
            messageHandler = fn
          },
        },
      },
    }

    vm.runInNewContext(bgSource, {
      chrome: fakeChrome,
      setTimeout,
      clearTimeout,
      Math,
      Number,
      Error,
      String,
    })

    installedHandler?.()
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual(injectedTabs, [7])
    assert.equal(badgeTexts.length, 1)
    assert.equal(badgeTexts[0]?.tabId, 7)
    assert.equal(badgeTexts[0]?.text, 'ON')

    const resizeResponse = await new Promise<Record<string, unknown>>((resolve) => {
      const keepOpen = messageHandler?.(
        { type: 'BTW_RESIZE_WINDOW', payload: { left: 24, top: 24, width: 636, height: 640 } },
        { tab: { id: 7, windowId: 42 } },
        (res) => resolve(res as Record<string, unknown>),
      )
      assert.equal(keepOpen, true)
    })
    assert.equal(resizeResponse.ok, true)
    assert.equal(windowUpdates[0]?.info.state, 'normal')
    assert.deepEqual(
      { ...windowUpdates[1]?.info },
      {
        width: 636,
        height: 640,
        focused: true,
        left: 24,
        top: 24,
      },
    )

    const contentSource = readFileSync(resolve(process.cwd(), 'extension/content.js'), 'utf8')
    const postedByContent: unknown[] = []
    const windowListeners = new Map<string, Set<(e: unknown) => void>>()
    const runtimeObj: { id?: string } = { id: 'test-ext-id' }
    const contentGlobal: Record<string, unknown> = {
      chrome: {
        runtime: runtimeObj,
      },
      window: {
        location: { origin: 'http://localhost:5173' },
        postMessage(payload: unknown) { postedByContent.push(payload) },
        addEventListener(type: string, cb: (e: unknown) => void) {
          if (!windowListeners.has(type)) windowListeners.set(type, new Set())
          windowListeners.get(type)?.add(cb)
        },
        removeEventListener(type: string, cb: (e: unknown) => void) {
          windowListeners.get(type)?.delete(cb)
        },
      },
      document: {
        readyState: 'complete',
        documentElement: { dataset: {} },
      },
    }
    contentGlobal.globalThis = contentGlobal
    vm.runInNewContext(contentSource, contentGlobal)

    assert.equal(postedByContent.length, 1)
    assert.equal((postedByContent[0] as { type: string }).type, 'BTW_EXTENSION_READY')

    runtimeObj.id = undefined
    const msgListeners = [...(windowListeners.get('message') ?? [])]
    for (const cb of msgListeners) {
      cb({
        source: contentGlobal.window,
        origin: 'http://localhost:5173',
        data: { source: PAGE_SOURCE, type: 'BTW_RESIZE_WINDOW', requestId: 'req-stale', payload: { width: 636, height: 640 } },
      })
    }
    assert.equal(postedByContent.length, 1)
    assert.equal(windowListeners.get('message')?.size ?? 0, 0)
  })

  it('packs extension directory into a valid ZIP buffer containing manifest, scripts, and icons', () => {
    const zipBuffer = buildExtensionZipBuffer(resolve(process.cwd(), 'extension'))
    assert.equal(zipBuffer.subarray(0, 4).toString('binary'), 'PK\x03\x04')
    const text = zipBuffer.toString('utf8')
    assert.ok(text.includes('manifest.json'))
    assert.ok(text.includes('background.js'))
    assert.ok(text.includes('content.js'))
    assert.ok(text.includes('icons/icon-16.png'))
    assert.ok(text.includes('icons/icon-128.png'))
  })

  it('notifies when extension resize in Level 2 is clamped by browser minimum width', async () => {
    await withFakeBrowserEnv('1', async ({ posted, dispatchMessage }) => {
      let clampedWidth = 0
      const fit = new StartupWindowFit({
        onPromptChange: () => undefined,
        onHandedOffChange: () => undefined,
        onTargetChange: () => undefined,
        onSettingsChange: () => undefined,
        onBrowserMinWidthClamped: (w) => { clampedWidth = w },
        onToast: () => undefined,
        onSuspendHost: () => undefined,
        onResumeHost: () => undefined,
        onRepositionTool: () => undefined,
      })
      fit.applyPlayableWindowSize(level2, null, false)
      const req = posted.at(-1)?.data as { requestId: string; payload: { width: number } }
      dispatchMessage({
        source: EXT_SOURCE,
        type: 'BTW_RESIZE_RESULT',
        requestId: req.requestId,
        ok: true,
        window: { width: req.payload.width + 64, height: 680 },
      })
      await new Promise((resolve) => setTimeout(resolve, 10))
      assert.equal(clampedWidth, req.payload.width + 64)
      fit.dispose()
    })
  })
})

describe('DesktopWindowFit and desktop-mode auto-fit bounds', () => {
  const screen1280 = { width: 1280, height: 800, availWidth: 1280, availHeight: 752, availLeft: 0, availTop: 0 }

  it('computes shrunk, lifted bounds for a maximized window', () => {
    const bounds = { left: -7, top: -7, width: 1293, height: 765 }
    assert.deepEqual(computeDesktopFitBounds(bounds, screen1280, 1), {
      left: 0,
      top: 0,
      width: 1248,
      height: 656,
    })
  })

  it('scales the desktop gap with device pixel ratio to cover system DPI', () => {
    assert.equal(desktopFitGap(1), 96)
    assert.equal(desktopFitGap(1.25), 120)
    assert.equal(desktopFitGap(1.5), 144)
    assert.equal(desktopFitGap(2), 192)
    const bounds = { left: -7, top: -7, width: 1293, height: 765 }
    assert.equal(computeDesktopFitBounds(bounds, screen1280, 1.5).height, 608)
  })

  it('detects windows that need fitting and skips those that already expose the desktop', () => {
    assert.equal(isDesktopFitNeeded({ left: -7, top: -7, width: 1293, height: 765 }, screen1280), true)
    assert.equal(isDesktopFitNeeded({ left: 40, top: 200, width: 900, height: 500 }, screen1280), true)
    assert.equal(isDesktopFitNeeded({ left: 40, top: 20, width: 900, height: 500 }, screen1280), false)
  })

  it('skips fitting when the current window already exposes desktop space below', async () => {
    await withFakeBrowserEnv(undefined, async ({ posted }) => {
      const fit = new DesktopWindowFit()
      assert.equal(await fit.prepare(), 'skipped')
      assert.equal(
        posted.some((entry) => (entry.data as { type?: string }).type === 'BTW_RESIZE_WINDOW'),
        false,
      )
      fit.dispose()
    })
  })

  it('reports unavailable when fitting is needed but neither extension nor popup resize works', async () => {
    await withFakeBrowserEnv(undefined, async () => {
      const win = (globalThis as Record<string, unknown>).window as {
        outerWidth: number
        outerHeight: number
      }
      win.outerWidth = 1920
      win.outerHeight = 1032
      const fit = new DesktopWindowFit()
      assert.equal(await fit.prepare(), 'unavailable')
      fit.dispose()
    })
  })

  it('auto-fits via extension before entering and restores previous bounds on exit', async () => {
    await withFakeBrowserEnv(undefined, async ({ posted, dispatchMessage }) => {
      const win = (globalThis as Record<string, unknown>).window as {
        outerWidth: number
        outerHeight: number
      }
      win.outerWidth = 1920
      win.outerHeight = 1032
      const fit = new DesktopWindowFit()
      dispatchMessage({ source: EXT_SOURCE, type: 'BTW_EXTENSION_READY' })

      const preparePromise = fit.prepare()
      const req = posted.at(-1)?.data as { type: string; requestId: string; payload: Record<string, number> }
      assert.equal(req.type, 'BTW_RESIZE_WINDOW')
      assert.deepEqual(req.payload, { left: 0, top: 0, width: 1888, height: 936 })
      dispatchMessage({
        source: EXT_SOURCE,
        type: 'BTW_RESIZE_RESULT',
        requestId: req.requestId,
        ok: true,
      })
      assert.equal(await preparePromise, 'fitted')

      const restorePromise = fit.restore()
      const restoreReq = posted.at(-1)?.data as { type: string; requestId: string; payload: Record<string, number> }
      assert.equal(restoreReq.type, 'BTW_RESIZE_WINDOW')
      assert.deepEqual(restoreReq.payload, { left: 0, top: 0, width: 1920, height: 1032 })
      dispatchMessage({
        source: EXT_SOURCE,
        type: 'BTW_RESIZE_RESULT',
        requestId: restoreReq.requestId,
        ok: true,
      })
      assert.equal(await restorePromise, true)
      assert.equal(await fit.restore(), false)
      fit.dispose()
    })
  })

  it('falls back to native moveTo/resizeTo in popup windows without the extension', async () => {
    await withFakeBrowserEnv(undefined, async ({ nativeMoves, nativeResizes }) => {
      const win = (globalThis as Record<string, unknown>).window as {
        outerWidth: number
        outerHeight: number
        location: { origin: string; href: string; search: string }
      }
      win.location.search = '?window=popup'
      win.outerWidth = 1920
      win.outerHeight = 1032
      const fit = new DesktopWindowFit()
      assert.equal(await fit.prepare(), 'fitted')
      assert.deepEqual(nativeResizes.at(-1), [1888, 936])
      assert.deepEqual(nativeMoves.at(-1), [0, 0])
      fit.dispose()
    })
  })
})
