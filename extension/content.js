(() => {
  const EXT_SOURCE = 'btw-window-extension'
  const PAGE_SOURCE = 'btw-game-page'
  const VERSION = '1.1.0'

  function isRuntimeAlive() {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id)
  }

  function markDocumentReady() {
    if (document.documentElement) {
      document.documentElement.dataset.btwWindowExtension = '1'
    }
  }

  function postToPage(payload) {
    const targetOrigin =
      window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '*'
    window.postMessage(payload, targetOrigin)
  }

  function cleanupDeadScript() {
    window.removeEventListener('message', handleWindowMessage)
    window.removeEventListener('pageshow', handlePageShow)
  }

  function announceReady(notifyBackground = false) {
    if (!isRuntimeAlive()) {
      cleanupDeadScript()
      return
    }
    markDocumentReady()
    postToPage({
      source: EXT_SOURCE,
      type: 'BTW_EXTENSION_READY',
      version: VERSION,
    })
    if (notifyBackground) {
      chrome.runtime.sendMessage({ type: 'BTW_BRIDGE_ACTIVE' }).catch(() => undefined)
    }
  }

  function handlePageShow() {
    announceReady(false)
  }

  function handleWindowMessage(event) {
    if (!isRuntimeAlive()) {
      cleanupDeadScript()
      return
    }
    if (event.source !== window) return
    if (event.origin !== window.location.origin) return
    const data = event.data
    if (!data || data.source !== PAGE_SOURCE) return

    if (data.type === 'BTW_EXTENSION_PING') {
      announceReady(true)
      return
    }

    if (data.type === 'BTW_RESIZE_WINDOW') {
      ;(async () => {
        try {
          const response = await chrome.runtime.sendMessage({
            type: 'BTW_RESIZE_WINDOW',
            payload: data.payload,
          })
          postToPage({
            source: EXT_SOURCE,
            type: 'BTW_RESIZE_RESULT',
            requestId: data.requestId,
            ok: Boolean(response?.ok),
            window: response?.window,
            error: response?.error,
          })
        } catch (error) {
          if (!isRuntimeAlive()) {
            cleanupDeadScript()
            return
          }
          const text = error instanceof Error ? error.message : String(error)
          postToPage({
            source: EXT_SOURCE,
            type: 'BTW_RESIZE_RESULT',
            requestId: data.requestId,
            ok: false,
            error: text,
          })
        }
      })()
    }
  }

  if (globalThis.__btwWindowBridgeInstalled) {
    announceReady(false)
    return
  }
  globalThis.__btwWindowBridgeInstalled = true

  window.addEventListener('message', handleWindowMessage)
  window.addEventListener('pageshow', handlePageShow)

  announceReady(false)
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => announceReady(false), { once: true })
  }
})()
