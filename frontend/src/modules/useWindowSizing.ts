import { computed, ref, type Ref } from 'vue'
import type { GameState } from '../core/GameState'
import type { GameWindow, WindowLayoutTarget, WindowSettings } from '../utils/types'
import { StartupWindowFit } from './StartupWindowFit'

interface UseWindowSizingHooks {
  isMuted: () => boolean
  onBeforeApply: () => void
  onAfterResize?: (repositionTool: boolean) => void
  onSyncWorldOrigin?: () => void
  onBrowserMinWidthClamped?: (clampedOuterWidth: number) => void
  onSuspendHost: () => void
  onResumeHost: () => void
  onRepositionTool: () => void
  onToast: (message: string) => void
}

export function useWindowSizing(
  state: GameState,
  canvasRef: Ref<HTMLCanvasElement | null>,
  stageRect: Ref<GameWindow>,
  hooks: UseWindowSizingHooks,
) {
  const settingsOpen = ref(false)
  const startupPromptOpen = ref(false)
  const handedOffToPopup = ref(false)
  const extensionGuideOpen = ref(false)

  const fit = new StartupWindowFit({
    onPromptChange: (open) => { startupPromptOpen.value = open },
    onHandedOffChange: (handed) => { handedOffToPopup.value = handed },
    onTargetChange: (target) => { targetLayout.value = target },
    onSettingsChange: (next) => { windowSettings.value = next },
    onCanResizeChange: (canResize) => { canResizeInPlace.value = canResize },
    onExtensionChange: (connected) => { extensionConnected.value = connected },
    onExtensionGuideChange: (open) => { extensionGuideOpen.value = open },
    onAutoApplied: hooks.onBeforeApply,
    onAfterResize: hooks.onAfterResize,
    onSyncWorldOrigin: hooks.onSyncWorldOrigin,
    onBrowserMinWidthClamped: hooks.onBrowserMinWidthClamped,
    onToast: hooks.onToast,
    onSuspendHost: hooks.onSuspendHost,
    onResumeHost: hooks.onResumeHost,
    onRepositionTool: hooks.onRepositionTool,
  })

  const windowSettings = ref<WindowSettings>(fit.getSettings())
  const canResizeInPlace = ref(fit.getCanResizeInPlace())
  const extensionConnected = ref(fit.getExtensionConnected())
  const targetLayout = ref<WindowLayoutTarget>(fit.computeTarget(state.level, null))

  const currentCanvasSize = computed(() => ({
    width: stageRect.value.width,
    height: stageRect.value.height,
  }))

  const isWindowSuitable = computed(() => {
    void stageRect.value
    return fit.isCurrentlySuitable(canvasRef.value)
  })

  function updateSettings(next: WindowSettings): void {
    fit.updateSettings(next, state.level, canvasRef.value)
  }

  function applyPlayableWindow(): void {
    settingsOpen.value = false
    hooks.onBeforeApply()
    fit.applyPlayableWindowSize(state.level, canvasRef.value, hooks.isMuted())
  }

  function evaluateStartup(getIsFullscreenOpen: () => boolean): void {
    fit.evaluateStartup(state.level, canvasRef.value, getIsFullscreenOpen)
  }

  function handleViewportChange(): void {
    fit.handleViewportChange(state.level, canvasRef.value)
  }

  return {
    settingsOpen,
    startupPromptOpen,
    handedOffToPopup,
    extensionGuideOpen,
    canResizeInPlace,
    extensionConnected,
    windowSettings,
    targetLayout,
    currentCanvasSize,
    isWindowSuitable,
    updateSettings,
    applyPlayableWindow,
    evaluateStartup,
    handleViewportChange,
    openExtensionGuide: () => { extensionGuideOpen.value = true },
    dismissExtensionGuide: () => fit.dismissExtensionGuide(),
    retryExtensionAndApply: () => fit.retryExtensionAndApply(),
    openFallbackPopup: () => fit.openFallbackPopup(state.level, canvasRef.value, hooks.isMuted()),
    focusPopup: () => fit.focusPopup(),
    resumeHere: () => fit.resumeHere(),
    dismissPrompt: () => fit.dismissPrompt(),
    dispose: () => fit.dispose(),
  }
}
