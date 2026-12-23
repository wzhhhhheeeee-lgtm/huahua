import type { WindowLayoutTarget } from '../utils/types'
import { openPlayablePopupWindow } from './WindowSizer'

interface PopupHandoffCallbacks {
  onOpened: () => void
  onResumed: () => void
}

export class PopupHandoff {
  private readonly callbacks: PopupHandoffCallbacks
  private popupWindow: Window | null = null
  private pollTimer: number | null = null

  constructor(callbacks: PopupHandoffCallbacks) {
    this.callbacks = callbacks
  }

  open(target: WindowLayoutTarget, levelId: number, muted: boolean): boolean {
    const popup = openPlayablePopupWindow(target, levelId, muted)
    if (!popup) return false
    this.popupWindow = popup
    popup.focus()
    this.callbacks.onOpened()
    this.startPoll()
    return true
  }

  focus(): void {
    this.popupWindow?.focus()
  }

  resumeHere(): void {
    this.stopPoll()
    if (this.popupWindow && !this.popupWindow.closed) this.popupWindow.close()
    this.popupWindow = null
    this.callbacks.onResumed()
  }

  dispose(): void {
    this.stopPoll()
  }

  private startPoll(): void {
    this.stopPoll()
    this.pollTimer = window.setInterval(() => {
      if (!this.popupWindow || !this.popupWindow.closed) return
      this.popupWindow = null
      this.stopPoll()
      this.callbacks.onResumed()
    }, 500)
  }

  private stopPoll(): void {
    if (this.pollTimer === null) return
    window.clearInterval(this.pollTimer)
    this.pollTimer = null
  }
}
