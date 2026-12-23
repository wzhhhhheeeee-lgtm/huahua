import { MOVE_SPEED } from '../utils/constants'
import type { MovementKeyCode, Player, RemoteInputPayload } from '../utils/types'

interface KeyboardInputCallbacks {
  isEnabled?: () => boolean
  onToggleVirtual?: () => void
  onOpenTool?: () => void
  onAlignNudge?: (dx: number, dy: number) => void
  onAlignReset?: () => void
  onRemoteInput?: (input: RemoteInputPayload) => void
}

const MOVEMENT_KEYS: readonly MovementKeyCode[] = [
  'KeyA',
  'KeyD',
  'ArrowLeft',
  'ArrowRight',
]

const MOVEMENT_KEY_SET = new Set<string>(MOVEMENT_KEYS)

const HANDLED_KEYS = new Set([
  ...MOVEMENT_KEYS,
  'Space',
  'KeyR',
  'KeyV',
  'KeyO',
])

function isMovementKey(code: string): code is MovementKeyCode {
  return MOVEMENT_KEY_SET.has(code)
}

export class KeyboardInput {
  private readonly pressedKeys = new Set<string>()
  private readonly remotePressedKeys = new Map<string, Set<MovementKeyCode>>()
  private readonly remoteJumpHeldSources = new Set<string>()
  private readonly callbacks: KeyboardInputCallbacks
  private jumpRequested = false
  private resetRequested = false

  constructor(callbacks: KeyboardInputCallbacks = {}) {
    this.callbacks = callbacks
    window.addEventListener('keydown', this.handleKeyDown)
    window.addEventListener('keyup', this.handleKeyUp)
    window.addEventListener('blur', this.clear)
    window.addEventListener('pagehide', this.clear)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange)
    }
  }

  updatePlayer(player: Player): void {
    const left = this.isKeyActive('KeyA') || this.isKeyActive('ArrowLeft')
    const right = this.isKeyActive('KeyD') || this.isKeyActive('ArrowRight')
    player.vx = left === right ? 0 : left ? -MOVE_SPEED : MOVE_SPEED
  }

  applyRemoteInput(sourceId: string, input: RemoteInputPayload): void {
    const activeKeys = new Set<MovementKeyCode>()
    for (const code of input.pressedKeys) {
      if (isMovementKey(code)) activeKeys.add(code)
    }
    if (activeKeys.size === 0) this.remotePressedKeys.delete(sourceId)
    else this.remotePressedKeys.set(sourceId, activeKeys)

    if (input.jump) this.jumpRequested = true
    if (typeof input.jumpHeld === 'boolean') {
      if (input.jumpHeld) this.remoteJumpHeldSources.add(sourceId)
      else this.remoteJumpHeldSources.delete(sourceId)
    }
    if (input.reset) this.resetRequested = true
  }

  clearRemoteSource(sourceId: string): void {
    this.remotePressedKeys.delete(sourceId)
    this.remoteJumpHeldSources.delete(sourceId)
  }

  clearRemoteInputs(): void {
    this.remotePressedKeys.clear()
    this.remoteJumpHeldSources.clear()
  }

  consumeJump(): boolean {
    const requested = this.jumpRequested
    this.jumpRequested = false
    return requested
  }

  isJumpHeld(): boolean {
    return this.pressedKeys.has('Space') || this.remoteJumpHeldSources.size > 0
  }

  consumeReset(): boolean {
    const requested = this.resetRequested
    this.resetRequested = false
    return requested
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown)
    window.removeEventListener('keyup', this.handleKeyUp)
    window.removeEventListener('blur', this.clear)
    window.removeEventListener('pagehide', this.clear)
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    }
    this.clear()
    this.clearRemoteInputs()
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.callbacks.isEnabled?.() === false) {
      this.clear()
      return
    }
    const active = typeof document !== 'undefined' ? document.activeElement : null
    const inDialog =
      (typeof HTMLDialogElement !== 'undefined' && active instanceof HTMLDialogElement) ||
      (typeof Element !== 'undefined' && active instanceof Element && active.closest('dialog'))

    if (event.altKey && !event.ctrlKey && !event.metaKey) {
      if (inDialog) return
      let dx = 0
      let dy = 0
      if (event.code === 'ArrowLeft') dx = 1
      else if (event.code === 'ArrowRight') dx = -1
      else if (event.code === 'ArrowUp') dy = 1
      else if (event.code === 'ArrowDown') dy = -1
      else if (event.code === 'Digit0') {
        event.preventDefault()
        if (!event.repeat) {
          this.callbacks.onAlignReset?.()
          this.emitRemoteInput({ alignReset: true })
        }
        return
      }
      if (dx !== 0 || dy !== 0) {
        event.preventDefault()
        this.callbacks.onAlignNudge?.(dx, dy)
        this.emitRemoteInput({ alignDelta: { x: dx, y: dy } })
      }
      return
    }

    if (!HANDLED_KEYS.has(event.code)) return
    if (
      typeof HTMLElement !== 'undefined' &&
      active instanceof HTMLElement &&
      active.hasAttribute('data-window-drag') &&
      (event.code === 'ArrowLeft' || event.code === 'ArrowRight')
    ) {
      return
    }
    if (inDialog) return
    event.preventDefault()

    if (event.ctrlKey || event.metaKey) {
      if (event.repeat) return
      if (event.code === 'KeyV') this.callbacks.onToggleVirtual?.()
      if (event.code === 'KeyO') this.callbacks.onOpenTool?.()
      return
    }

    const wasPressed = this.pressedKeys.has(event.code)
    this.pressedKeys.add(event.code)
    if (isMovementKey(event.code)) {
      if (!wasPressed) this.emitRemoteInput()
      return
    }

    if (event.repeat) return
    if (event.code === 'Space') {
      this.jumpRequested = true
      this.emitRemoteInput({ jump: true, jumpHeld: true })
    }
    if (event.code === 'KeyR') {
      this.resetRequested = true
      this.emitRemoteInput({ reset: true })
    }
  }

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const deleted = this.pressedKeys.delete(event.code)
    if (deleted && isMovementKey(event.code)) {
      this.emitRemoteInput()
    } else if (deleted && event.code === 'Space') {
      this.emitRemoteInput({ jumpHeld: false })
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      this.clear()
    }
  }

  private readonly clear = (): void => {
    const hadMovement = MOVEMENT_KEYS.some((code) => this.pressedKeys.has(code))
    const hadSpace = this.pressedKeys.has('Space')
    this.pressedKeys.clear()
    this.jumpRequested = false
    this.resetRequested = false
    if (hadMovement || hadSpace) {
      this.emitRemoteInput(hadSpace ? { jumpHeld: false } : {})
    }
  }

  private isKeyActive(code: MovementKeyCode): boolean {
    if (this.pressedKeys.has(code)) return true
    for (const keys of this.remotePressedKeys.values()) {
      if (keys.has(code)) return true
    }
    return false
  }

  private getMovementKeys(): MovementKeyCode[] {
    return MOVEMENT_KEYS.filter((code) => this.pressedKeys.has(code))
  }

  private emitRemoteInput(
    actions: {
      jump?: boolean
      jumpHeld?: boolean
      reset?: boolean
      alignDelta?: { x: number; y: number }
      alignReset?: boolean
    } = {},
  ): void {
    if (!this.callbacks.onRemoteInput) return
    this.callbacks.onRemoteInput({
      pressedKeys: this.getMovementKeys(),
      ...actions,
    })
  }
}
