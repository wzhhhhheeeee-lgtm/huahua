import { LOOP_FOUNTAIN_TOP_PADDING, PLAYER_SIZE } from '../utils/constants'
import { refreshLevelRuntime } from './LevelRules'
import type { GameState } from './GameState'

export interface LoopStepOutcome {
  handled: boolean
  startedNow: boolean
}

export function refreshAdvancedLevelRules(state: GameState): LoopStepOutcome {
  refreshLevelRuntime(state.level, state.levelRuntime, state.windows)
  return {
    handled: false,
    startedNow: false,
  }
}

export function isInFountain(state: GameState, y = state.player.y): boolean {
  const config = state.level.loop
  const runtime = state.levelRuntime
  const main = state.windows.find((item) => item.id === 'main')
  const tool = state.windows.find((item) => item.id !== 'main')
  if (!config || !runtime.loopActive || !main || !tool) return false

  const centerX = state.player.x + PLAYER_SIZE / 2
  const minX = Math.max(main.screenX, tool.screenX)
  const maxX = Math.min(main.screenX + main.width, tool.screenX + tool.width)
  const shaftX = config.shaftX ?? state.level.portal.x
  return centerX >= minX &&
    centerX <= maxX &&
    Math.abs(centerX - shaftX) <= config.fountainColumnHalfWidth &&
    y <= tool.screenY + tool.height &&
    y >= state.level.portal.y - LOOP_FOUNTAIN_TOP_PADDING
}

export function applyAdvancedVerticalForce(state: GameState): LoopStepOutcome {
  const outcome: LoopStepOutcome = {
    handled: false,
    startedNow: false,
  }
  const config = state.level.loop
  const runtime = state.levelRuntime
  if (!config) return outcome

  if (!runtime.loopActive || !isInFountain(state)) {
    runtime.loopFountainActive = false
    return outcome
  }

  const wasActive = runtime.loopFountainActive
  runtime.loopFountainActive = true
  state.player.vy = -config.fountainSpeed
  outcome.handled = true
  outcome.startedNow = !wasActive
  return outcome
}
