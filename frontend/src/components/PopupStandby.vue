<script setup lang="ts">
import type { WindowLayoutTarget } from '../utils/types'

defineProps<{
  visible: boolean
  targetLayout: WindowLayoutTarget
}>()

const emit = defineEmits<{
  focusPopup: []
  resumeHere: []
}>()
</script>

<template>
  <section
    v-if="visible"
    class="popup-standby-overlay"
    aria-labelledby="popup-standby-title"
  >
    <div class="popup-standby-card">
      <div class="popup-standby-header">
        <span class="dialog-icon dialog-icon-emerald" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="20" height="20">
            <rect x="2.5" y="4" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6" />
            <path d="M7.5 2.5h9a1 1 0 0 1 1 1v9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </span>
        <h1 id="popup-standby-title">已在独立适玩窗口中运行</h1>
      </div>
      <p>
        已打开 {{ targetLayout.canvasWidth }}×{{ targetLayout.canvasHeight }} 独立游戏窗口。
        为避免双窗口状态同步冲突，当前标签页已暂停渲染。
      </p>
      <div class="dialog-actions">
        <button type="button" @click="emit('resumeHere')">在此标签页恢复</button>
        <button type="button" class="btn-primary" @click="emit('focusPopup')">切换到游戏窗口</button>
      </div>
    </div>
  </section>
</template>
