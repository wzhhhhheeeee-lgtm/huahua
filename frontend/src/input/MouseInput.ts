import {
  clampWindowToHost,
  computeWindowSnap,
} from '../core/WindowSnapping'
import { RESIZE_EDGE_SIZE } from '../utils/constants'
import type { GameWindow, SnapGuide } from '../utils/types'

type DragMode = 'move' | 'width' | 'height' | 'resize'

interface DragState {
  pointerId: number
  startX: number
  startY: number
  startWindow: GameWindow
  mode: DragMode
}

interface MouseInputOptions {
  isEnabled: () => boolean
  allowMove?: () => boolean
  allowHeightResize?: () => boolean
  getWindow: () => GameWindow
  getHost: () => GameWindow
  getOtherWindows?: () => GameWindow[]
  getMinWidth?: () => number
  getMinHeight?: () => number
  getMaxWidth?: () => number | undefined
  getMaxHeight?: () => number | undefined
  getScale?: () => number
  onChange: (windowRect: GameWindow) => void
  onSnapGuides?: (guides: SnapGuide[]) => void
}

export class MouseInput {
  private readonly container: HTMLElement
  private readonly options: MouseInputOptions
  private readonly abortController = new AbortController()
  private dragState: DragState | null = null
  private lastCandidate: GameWindow | null = null

  constructor(container: HTMLElement, options: MouseInputOptions) {
    this.container = container
    this.options = options
    const signal = this.abortController.signal
    container.addEventListener('pointerdown', this.handlePointerDown, { signal })
    container.addEventListener('pointermove', this.handlePointerMove, { signal })
    container.addEventListener('pointerup', this.handlePointerUp, { signal })
    container.addEventListener('pointercancel', this.handlePointerUp, { signal })
    container.addEventListener('lostpointercapture', this.clearDrag, { signal })
    container.addEventListener('pointerleave', this.handlePointerLeave, { signal })
  }

  dispose(): void {
    this.abortController.abort()
    this.clearDrag()
    this.container.style.cursor = ''
    delete this.container.dataset.hoverEdge
  }

  private getHitMode(event: PointerEvent): DragMode | null {
    const bounds = this.container.getBoundingClientRect()
    const allowMove = this.options.allowMove?.() ?? true
    const allowHeight = this.options.allowHeightResize?.() ?? true
    const rightHitSize = allowMove ? RESIZE_EDGE_SIZE : Math.max(RESIZE_EDGE_SIZE, 12)
    const right = event.clientX >= bounds.right - rightHitSize
    const bottom = allowHeight && event.clientY >= bounds.bottom - RESIZE_EDGE_SIZE
    if (right && bottom) return 'resize'
    if (right) return 'width'
    if (bottom) return 'height'

    if (!allowMove) return null
    const target = event.target
    if (!(target instanceof Element)) return null
    if (target.closest('button:not([data-window-drag])')) return null
    return target.closest('[data-window-drag]') ? 'move' : null
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.options.isEnabled() || event.button !== 0) return
    const mode = this.getHitMode(event)
    if (!mode) return

    event.preventDefault()
    const startWindow = { ...this.options.getWindow() }
    this.dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startWindow,
      mode,
    }
    this.lastCandidate = startWindow
    this.container.setPointerCapture(event.pointerId)
    this.container.style.cursor = this.cursorForMode(mode)
    this.container.dataset.dragging = 'true'
    this.container.dataset.dragMode = mode
    delete this.container.dataset.hoverEdge
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.options.isEnabled()) return
    const drag = this.dragState
    if (!drag) {
      const mode = this.getHitMode(event)
      this.container.style.cursor = mode ? this.cursorForMode(mode) : ''
      if (mode && mode !== 'move') this.container.dataset.hoverEdge = mode
      else delete this.container.dataset.hoverEdge
      return
    }
    if (event.pointerId !== drag.pointerId) return

    event.preventDefault()
    const next = this.updateWindow(drag, event.clientX, event.clientY)
    this.lastCandidate = next
    const snap = computeWindowSnap(
      next,
      this.options.getOtherWindows?.() ?? [],
      drag.mode,
      this.getClampBounds(),
    )
    this.options.onSnapGuides?.(snap.guides)
    this.options.onChange(next)
  }

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const drag = this.dragState
    if (!drag || event.pointerId !== drag.pointerId) return
    if (this.lastCandidate) {
      const snap = computeWindowSnap(
        this.lastCandidate,
        this.options.getOtherWindows?.() ?? [],
        drag.mode,
        this.getClampBounds(),
      )
      if (snap.guides.length > 0) {
        this.options.onChange(snap.snapped)
      }
    }
    if (this.container.hasPointerCapture(event.pointerId)) {
      this.container.releasePointerCapture(event.pointerId)
    }
    this.clearDrag()
  }

  private readonly handlePointerLeave = (): void => {
    if (!this.dragState) {
      this.container.style.cursor = ''
      delete this.container.dataset.hoverEdge
    }
  }

  private readonly clearDrag = (): void => {
    this.dragState = null
    this.lastCandidate = null
    this.container.style.cursor = ''
    delete this.container.dataset.dragging
    delete this.container.dataset.dragMode
    delete this.container.dataset.hoverEdge
    this.options.onSnapGuides?.([])
  }

  private updateWindow(drag: DragState, clientX: number, clientY: number): GameWindow {
    const next = { ...drag.startWindow }
    const scale = Math.max(0.01, this.options.getScale?.() ?? 1)
    const deltaX = (clientX - drag.startX) / scale
    const deltaY = (clientY - drag.startY) / scale

    if (drag.mode === 'move') {
      next.screenX += deltaX
      next.screenY += deltaY
    }
    if (drag.mode === 'width' || drag.mode === 'resize') {
      next.width = drag.startWindow.width + deltaX
    }
    if (drag.mode === 'height' || drag.mode === 'resize') {
      next.height = drag.startWindow.height + deltaY
    }
    return clampWindowToHost(next, this.getClampBounds())
  }

  private getClampBounds() {
    return {
      host: this.options.getHost(),
      minWidth: this.options.getMinWidth?.(),
      minHeight: this.options.getMinHeight?.(),
      maxWidth: this.options.getMaxWidth?.(),
      maxHeight: this.options.getMaxHeight?.(),
      scale: this.options.getScale?.(),
    }
  }

  private cursorForMode(mode: DragMode): string {
    if (mode === 'width') return 'col-resize'
    if (mode === 'height') return 'row-resize'
    if (mode === 'resize') return 'nwse-resize'
    return 'grabbing'
  }
}
