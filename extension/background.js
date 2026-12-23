const MIN_WINDOW_SIZE = 200
const MAX_WINDOW_WIDTH = 7680
const MAX_WINDOW_HEIGHT = 4320

const LOCAL_TAB_PATTERNS = [
  'http://localhost/*',
  'https://localhost/*',
  'http://127.0.0.1/*',
  'https://127.0.0.1/*',
  'http://0.0.0.0/*',
  'https://0.0.0.0/*',
]

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function clampInt(value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(max, Math.max(min, Math.round(value)))
}

function optionalInt(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.round(value)
}

async function ensureNormalWindowState(windowId) {
  const current = await chrome.windows.get(windowId)
  if (!current.state || current.state === 'normal') return false

  await chrome.windows.update(windowId, { state: 'normal' })
  // Wait briefly for OS window managers (e.g. Windows DWM) to finish restoring from maximized/fullscreen.
  for (let i = 0; i < 6; i += 1) {
    await delay(35)
    const next = await chrome.windows.get(windowId)
    if (next.state === 'normal') break
  }
  return true
}

async function resizeSenderWindow(windowId, payload) {
  const width = clampInt(payload?.width, MIN_WINDOW_SIZE, MAX_WINDOW_WIDTH)
  const height = clampInt(payload?.height, MIN_WINDOW_SIZE, MAX_WINDOW_HEIGHT)
  if (width === null || height === null) {
    return { ok: false, error: 'invalid_dimensions' }
  }

  const wasNonNormal = await ensureNormalWindowState(windowId)

  const updateInfo = { width, height, focused: true }
  const left = optionalInt(payload?.left)
  const top = optionalInt(payload?.top)
  if (left !== undefined) updateInfo.left = left
  if (top !== undefined) updateInfo.top = top

  let updated = await chrome.windows.update(windowId, updateInfo)
  if (
    wasNonNormal &&
    (updated.state !== 'normal' ||
      Math.abs((updated.width ?? 0) - width) > 24 ||
      Math.abs((updated.height ?? 0) - height) > 24)
  ) {
    await delay(70)
    updated = await chrome.windows.update(windowId, updateInfo)
  }

  return {
    ok: true,
    window: {
      left: updated.left,
      top: updated.top,
      width: updated.width,
      height: updated.height,
      state: updated.state,
    },
  }
}

async function setTabBadge(tabId, text, color) {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color })
    await chrome.action.setBadgeText({ tabId, text })
  } catch {
    // Ignore tabs that closed before badge update.
  }
}

async function injectContentIntoTab(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  })
  await setTabBadge(tabId, 'ON', '#2ee59d')
}

async function injectMatchingLocalTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: LOCAL_TAB_PATTERNS })
    for (const tab of tabs) {
      if (typeof tab.id !== 'number') continue
      try {
        await injectContentIntoTab(tab.id)
      } catch {
        // Ignore restricted or unloaded tabs.
      }
    }
  } catch {
    // Ignore query failures.
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void injectMatchingLocalTabs()
})

chrome.runtime.onStartup.addListener(() => {
  void injectMatchingLocalTabs()
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'BTW_BRIDGE_ACTIVE') {
    ;(async () => {
      if (typeof sender.tab?.id === 'number') {
        await setTabBadge(sender.tab.id, 'ON', '#2ee59d')
      }
      sendResponse({ ok: true })
    })()
    return true
  }

  if (message?.type !== 'BTW_RESIZE_WINDOW') return undefined
  const windowId = sender.tab?.windowId
  if (typeof windowId !== 'number') {
    sendResponse({ ok: false, error: 'missing_window_id' })
    return false
  }

  ;(async () => {
    try {
      const result = await resizeSenderWindow(windowId, message.payload)
      sendResponse(result)
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      sendResponse({ ok: false, error: text })
    }
  })()

  return true
})

chrome.action.onClicked.addListener(async (tab) => {
  if (typeof tab.id !== 'number') return
  try {
    await injectContentIntoTab(tab.id)
  } catch {
    await setTabBadge(tab.id, '!', '#fbbf24')
  }
})
