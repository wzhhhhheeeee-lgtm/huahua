import type { CSSProperties } from 'vue'
import type { GameState } from '../core/GameState'
import { clampWindowToHost } from '../core/WindowSnapping'
import { getHeroWindowMinSize, resolveDefaultSprite } from '../renderer/PixelSprites'
import { TITLEBAR_HEIGHT, VIRTUAL_WINDOW_MARGIN } from '../utils/constants'
import type { GameWindow, LevelData } from '../utils/types'

export interface WindowSizeLimits {
  minWidth: number
  minHeight: number
  maxWidth?: number
  maxHeight?: number
}

export function getWindowSizeLimits(state: GameState, windowId: string): WindowSizeLimits {
  const heroSprite = state.customSprite ?? resolveDefaultSprite(state.defaultHero)
  const heroMin = getHeroWindowMinSize(heroSprite)
  const initial = state.level.initialWindows.find((item) => item.id === windowId)
  return {
    minWidth: heroMin.width,
    minHeight: heroMin.height,
    maxWidth: initial?.width,
    maxHeight: initial?.height,
  }
}

export function getVirtualScale(level: LevelData, stageRect: GameWindow): number {
  const availableWidth = Math.max(1, stageRect.width - VIRTUAL_WINDOW_MARGIN * 2)
  const availableHeight = Math.max(
    1,
    stageRect.height - TITLEBAR_HEIGHT - VIRTUAL_WINDOW_MARGIN * 2,
  )
  return Math.max(
    0.18,
    Math.min(1, availableWidth / level.worldWidth, availableHeight / level.worldHeight),
  )
}

export function enterVirtualMode(state: GameState, stageRect: GameWindow): void {
  const scale = getVirtualScale(state.level, stageRect)
  const positioned = state.level.initialWindows.map((windowRect) =>
    clampWindowToHost(
      {
        ...windowRect,
        screenX: stageRect.screenX + windowRect.screenX,
        screenY: stageRect.screenY + windowRect.screenY,
      },
      {
        host: stageRect,
        ...getWindowSizeLimits(state, windowRect.id),
        scale,
      },
    ),
  )
  state.replaceWindows(positioned)
}

export function exitVirtualMode(state: GameState, hostRect: GameWindow): void {
  state.replaceWindows([{ ...hostRect, id: 'main' }])
}

export function getVirtualWindowStyle(
  windowRect: GameWindow,
  stageRect: GameWindow,
  scale = 1,
): CSSProperties {
  const x = (windowRect.screenX - stageRect.screenX) * scale
  const y = (windowRect.screenY - stageRect.screenY) * scale
  return {
    left: '0',
    top: '0',
    transform: `translate(${x}px, ${y}px)`,
    width: `${windowRect.width * scale}px`,
    height: `${windowRect.height * scale + TITLEBAR_HEIGHT}px`,
  }
}
