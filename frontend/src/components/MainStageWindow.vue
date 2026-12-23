<script setup lang="ts">
import type { CSSProperties } from 'vue'
import { ref } from 'vue'
import type { WindowMode } from '../utils/types'

defineProps<{
  mode: WindowMode
  width: number
  height: number
  windowStyle?: CSSProperties
}>()

const emit = defineEmits<{
  nudgeKey: [event: KeyboardEvent]
}>()

const sectionRef = ref<HTMLElement | null>(null)
defineExpose({ sectionRef })
</script>

<template>
  <section
    ref="sectionRef"
    class="main-window"
    :class="{ 'is-virtual': mode === 'virtual', 'is-narrow': mode === 'virtual' && width < 160 }"
    :style="windowStyle"
  >
    <header v-if="mode === 'virtual'" class="virtual-titlebar main-titlebar">
      <button
        type="button"
        class="virtual-drag-btn"
        data-window-drag
        aria-label="主窗口拖拽手柄，可用方向键移动位置"
        @keydown="emit('nudgeKey', $event)"
      >
        <svg class="drag-grip" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <circle cx="3" cy="3" r="1.1" /><circle cx="8" cy="3" r="1.1" />
          <circle cx="3" cy="6" r="1.1" /><circle cx="8" cy="6" r="1.1" />
          <circle cx="3" cy="9" r="1.1" /><circle cx="8" cy="9" r="1.1" />
        </svg>
        <span class="win-status-dot is-main" aria-hidden="true"></span>
        <span class="win-tag win-tag-main">MAIN</span>
        <span class="win-label">主窗口</span>
        <span class="win-dims">{{ Math.round(width) }}×{{ Math.round(height) }}</span>
      </button>
    </header>
    <div class="window-content">
      <slot />
    </div>
    <div v-if="mode === 'virtual'" class="window-reticle" aria-hidden="true">
      <span class="reticle-corner reticle-bl"></span>
      <span class="reticle-corner reticle-br"></span>
      <span class="resize-grip-right"></span>
      <span class="resize-grip-bottom"></span>
    </div>
  </section>
</template>
