<script setup lang="ts">
import { computed } from 'vue'
import {
  getCurrentTutorialStep,
  isTutorialComplete,
  TUTORIAL_STEPS,
  type TutorialFlags,
} from '../core/TutorialProgress'

const props = defineProps<{
  visible: boolean
  flags: TutorialFlags
  objective: string
}>()

const emit = defineEmits<{
  close: []
}>()

const currentStep = computed(() => getCurrentTutorialStep(props.flags))
const complete = computed(() => isTutorialComplete(props.flags))
const doneCount = computed(() => TUTORIAL_STEPS.filter((step) => props.flags[step.id]).length)
</script>

<template>
  <aside
    v-if="visible"
    class="tutorial-coach"
    :class="{ 'is-complete': complete }"
    role="region"
    aria-label="第一关上手"
  >
    <header class="coach-head">
      <span class="coach-label">第一关上手</span>
      <span class="coach-count" role="status">{{ doneCount }} / {{ TUTORIAL_STEPS.length }}</span>
      <button type="button" class="coach-close" aria-label="收起上手提示" title="收起" @click="emit('close')">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </button>
    </header>

    <div class="coach-progress" aria-hidden="true">
      <span
        v-for="step in TUTORIAL_STEPS"
        :key="step.id"
        :class="{ 'is-done': flags[step.id], 'is-current': currentStep?.id === step.id }"
      ></span>
    </div>

    <template v-if="complete">
      <p class="coach-index">教学完成</p>
      <p class="coach-title">第一关就教到这里</p>
      <p class="coach-detail">{{ objective }}</p>
      <p class="coach-remind">后面几关靠自己摸索。卡关时点顶栏「指引」，查看当前该做什么。</p>
      <footer class="coach-foot">
        <span class="coach-auto">卡住？点顶栏「指引」</span>
        <button type="button" class="coach-cta" @click="emit('close')">完成</button>
      </footer>
    </template>

    <template v-else>
      <div class="coach-basics">
        <p><span>目标</span>拿到钥匙，走进传送门</p>
        <p><span>功能</span>拖动 / 缩放 / 叠窗改变地形 · <kbd>Ctrl+O</kbd> 工具窗 · <kbd>Ctrl+V</kbd> 切换模式</p>
      </div>
      <p class="coach-index">第 {{ doneCount + 1 }} 步 · 共 {{ TUTORIAL_STEPS.length }} 步</p>
      <p class="coach-title">{{ currentStep?.title }}</p>
      <p class="coach-detail">{{ currentStep?.detail }}</p>
      <div class="coach-keys" aria-hidden="true">
        <kbd v-for="key in currentStep?.keys ?? []" :key="key" class="keycap">{{ key }}</kbd>
      </div>
      <footer class="coach-foot">
        <span class="coach-auto">完成动作后自动前进</span>
        <span class="coach-auto">卡关？点顶栏「指引」</span>
      </footer>
    </template>
  </aside>
</template>
