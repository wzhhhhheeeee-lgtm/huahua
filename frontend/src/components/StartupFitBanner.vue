<script setup lang="ts">
import type { WindowLayoutTarget } from '../utils/types'

defineProps<{
  visible: boolean
  currentSize: { width: number; height: number }
  targetLayout: WindowLayoutTarget
  extensionConnected?: boolean
  canResizeInPlace?: boolean
}>()

const emit = defineEmits<{
  applyWindowSize: []
  dismiss: []
}>()
</script>

<template>
  <aside
    v-if="visible"
    class="startup-fit-banner"
    role="region"
    aria-label="窗口大小适配提示"
  >
    <span class="startup-fit-icon" aria-hidden="true">
      <svg viewBox="0 0 18 18" width="16" height="16">
        <rect x="2" y="3" width="14" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5" />
        <path d="M9.5 6.5h3v3m0-3-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </span>
    <div class="startup-fit-copy">
      <strong>建议切换为适玩窗口大小</strong>
      <span>
        当前画布 {{ currentSize.width }}×{{ currentSize.height }}，
        {{
          extensionConnected || canResizeInPlace
            ? `点击将直接调整整个浏览器窗口为 ${targetLayout.canvasWidth}×${targetLayout.canvasHeight}（${targetLayout.label}）`
            : `建议调整为 ${targetLayout.canvasWidth}×${targetLayout.canvasHeight}（${targetLayout.label}；需启用浏览器适配插件）`
        }}
      </span>
    </div>
    <div class="startup-fit-actions">
      <button type="button" class="btn-primary" @click="emit('applyWindowSize')">
        变为适玩窗口
      </button>
      <button
        type="button"
        class="startup-dismiss-btn"
        aria-label="忽略窗口大小提示"
        title="忽略"
        @click="emit('dismiss')"
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </button>
    </div>
  </aside>
</template>
