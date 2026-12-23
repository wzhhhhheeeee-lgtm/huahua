<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { GameState } from '../core/GameState'
import { nudgeWindowByKey } from '../core/VirtualUiHelpers'
import { MouseInput } from '../input/MouseInput'
import { getVirtualScale, getVirtualWindowStyle, getWindowSizeLimits } from '../modules/VirtualWindow'
import { Canvas2D } from '../renderer/Canvas2D'
import type { GameWindow, SnapGuide } from '../utils/types'

const props = defineProps<{
  windowRect: GameWindow
  stageRect: GameWindow
  otherWindows: GameWindow[]
  state: GameState
}>()

const emit = defineEmits<{
  change: [windowRect: GameWindow]
  snapGuides: [guides: SnapGuide[]]
  announce: [message: string]
}>()

const sectionRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const scale = computed(() => getVirtualScale(props.state.level, props.stageRect))
let renderer: Canvas2D | null = null
let mouseInput: MouseInput | null = null

function handleHandleKeyDown(event: KeyboardEvent): void {
  const limits = getWindowSizeLimits(props.state, props.windowRect.id)
  const result = nudgeWindowByKey(
    event.key,
    props.windowRect,
    props.stageRect,
    limits.minWidth,
    scale.value,
    limits,
    event.shiftKey,
  )
  if (!result) return
  event.preventDefault()
  emit('change', result.next)
  emit('announce', `工具窗口已${result.label}`)
}

onMounted(() => {
  if (!sectionRef.value || !canvasRef.value) return
  renderer = new Canvas2D(canvasRef.value, props.state, null, {
    authority: false,
    getWindowId: () => props.windowRect.id,
    getScale: () => scale.value,
  })
  mouseInput = new MouseInput(sectionRef.value, {
    isEnabled: () => true,
    getWindow: () => props.windowRect,
    getHost: () => props.stageRect,
    getOtherWindows: () => props.otherWindows,
    getMinWidth: () => getWindowSizeLimits(props.state, props.windowRect.id).minWidth,
    getMinHeight: () => getWindowSizeLimits(props.state, props.windowRect.id).minHeight,
    getMaxWidth: () => getWindowSizeLimits(props.state, props.windowRect.id).maxWidth,
    getMaxHeight: () => getWindowSizeLimits(props.state, props.windowRect.id).maxHeight,
    getScale: () => scale.value,
    onChange: (windowRect) => emit('change', windowRect),
    onSnapGuides: (guides) => emit('snapGuides', guides),
  })
  renderer.start()
})

onBeforeUnmount(() => {
  mouseInput?.dispose()
  renderer?.dispose()
  mouseInput = null
  renderer = null
})
</script>

<template>
  <section
    ref="sectionRef"
    class="virtual-window tool-window"
    :class="{ 'is-narrow': windowRect.width < 160 }"
    :style="getVirtualWindowStyle(windowRect, stageRect, scale)"
  >
    <header class="virtual-titlebar">
      <button
        type="button"
        class="virtual-drag-btn"
        data-window-drag
        aria-label="工具窗口拖拽手柄，可用方向键移动位置"
        @keydown="handleHandleKeyDown"
      >
        <svg class="drag-grip" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <circle cx="3" cy="3" r="1.1" /><circle cx="8" cy="3" r="1.1" />
          <circle cx="3" cy="6" r="1.1" /><circle cx="8" cy="6" r="1.1" />
          <circle cx="3" cy="9" r="1.1" /><circle cx="8" cy="9" r="1.1" />
        </svg>
        <span class="win-status-dot is-tool" aria-hidden="true"></span>
        <span class="win-tag win-tag-tool">TOOL</span>
        <span class="win-label">工具窗口</span>
        <span class="win-dims">{{ Math.round(windowRect.width) }}×{{ Math.round(windowRect.height) }}</span>
      </button>
    </header>
    <div class="virtual-window-content">
      <canvas
        ref="canvasRef"
        class="game-canvas"
        aria-label="虚拟工具窗口游戏画面"
      ></canvas>
    </div>
    <div class="window-reticle" aria-hidden="true">
      <span class="reticle-corner reticle-bl"></span>
      <span class="reticle-corner reticle-br"></span>
      <span class="resize-grip-right"></span>
      <span class="resize-grip-bottom"></span>
    </div>
  </section>
</template>
