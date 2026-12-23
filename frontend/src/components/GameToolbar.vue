<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { countTotalBestShards, type CampaignProgress } from '../core/ProgressStore'
import { setupToolbarFocusFallback } from '../input/ToolbarFocus'
import { LEVELS } from '../levels/index'
import { getWorldForLevel, LEVEL_META, WORLDS } from '../levels/meta'
import { closeModalDialog, installDialogControls, openModalDialog } from '../utils/dialogHelper'
import type { WindowMode } from '../utils/types'
import DialogCloseButton from './DialogCloseButton.vue'

const props = defineProps<{
  levelId: number
  levelName: string
  levelHint: string
  mode: WindowMode
  muted: boolean
  customCharacter?: boolean
  progress?: CampaignProgress
  accountLabel?: string
}>()

const emit = defineEmits<{
  selectLevel: [levelId: number]
  resetProgress: []
  openTool: []
  toggleMode: []
  toggleMute: []
  openCharacter: []
  openAccount: []
  openHelp: []
  openDesktop: []
}>()

const shellRef = ref<HTMLElement | null>(null)
const toolbarRef = ref<HTMLElement | null>(null)
const pickerDialogRef = ref<HTMLDialogElement | null>(null)
const compactToolbar = ref(false)
const hintCollapsed = ref(false)
const pendingResetProgress = ref(false)
const pickerWorldId = ref<number>(getWorldForLevel(props.levelId).id)

const completedCount = computed(() => props.progress?.completedLevels.length ?? 0)
const totalBestShards = computed(() => (props.progress ? countTotalBestShards(props.progress) : 0))

function isLevelCompleted(levelId: number): boolean {
  return props.progress?.completedLevels.includes(levelId) ?? false
}

function getLevelBestShards(levelId: number): number {
  return props.progress?.bestShards[levelId] ?? 0
}

function confirmResetProgress(): void {
  pendingResetProgress.value = false
  emit('resetProgress')
}

const pickerLevels = computed(() => {
  const world = WORLDS.find((w) => w.id === pickerWorldId.value) ?? WORLDS[0]!
  return LEVELS.filter((level) => level.id >= world.range[0] && level.id <= world.range[1])
})

let cleanupToolbar: (() => void) | null = null
let cleanupPicker: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null
let rafId: number | null = null

function updateDensity(width: number): void {
  compactToolbar.value = width < 860
}

function scheduleDensity(width: number): void {
  if (rafId !== null) cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(() => {
    rafId = null
    updateDensity(width)
  })
}

function openPicker(): void {
  pendingResetProgress.value = false
  pickerWorldId.value = getWorldForLevel(props.levelId).id
  openModalDialog(pickerDialogRef.value)
}

function chooseLevel(levelId: number): void {
  emit('selectLevel', levelId)
  void closeModalDialog(pickerDialogRef.value)
}

function stepLevel(delta: number): void {
  const next = props.levelId + delta
  if (next >= 1 && next <= LEVELS.length) emit('selectLevel', next)
}

function formatIndex(id: number): string {
  return String(id).padStart(2, '0')
}

onMounted(() => {
  if (toolbarRef.value) cleanupToolbar = setupToolbarFocusFallback(toolbarRef.value)
  cleanupPicker = installDialogControls(pickerDialogRef.value, true)
  if (shellRef.value) {
    updateDensity(shellRef.value.clientWidth || window.innerWidth)
    resizeObserver = new ResizeObserver((entries) => {
      scheduleDensity(entries[0]?.contentRect.width ?? window.innerWidth)
    })
    resizeObserver.observe(shellRef.value)
  }
})

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  cleanupPicker?.()
  cleanupToolbar?.()
})
</script>

<template>
  <header ref="shellRef" class="topbar-shell">
    <div
      ref="toolbarRef"
      class="status-panel"
      role="toolbar"
      focusgroup="toolbar wrap"
      aria-label="游戏控制栏"
      aria-controls="game-stage"
    >
      <div class="toolbar-brand">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16">
            <rect x="1.5" y="2.5" width="5.5" height="11" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.5" />
            <rect x="9" y="2.5" width="5.5" height="11" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.5" />
            <path d="M3.5 10.5h9" stroke="var(--accent-emerald)" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </span>
        <div class="brand-meta">
          <span class="brand-title">滑滑窗</span>
          <span class="level-name-tag">
            <strong>L{{ levelId }}</strong>
            <span>{{ levelName }}</span>
          </span>
        </div>
      </div>

      <div class="toolbar-controls">
        <div role="group" aria-label="关卡切换" class="toolbar-group level-tabs">
          <button
            type="button"
            class="level-btn"
            :disabled="levelId <= 1"
            aria-label="上一关"
            title="上一关"
            @click="stepLevel(-1)"
          >
            ‹
          </button>
          <button
            type="button"
            class="level-btn level-picker-trigger"
            aria-haspopup="dialog"
            :title="`打开全部 ${LEVELS.length} 关选关面板`"
            @click="openPicker"
          >
            L{{ levelId }}/{{ LEVELS.length }} ▾
          </button>
          <button
            type="button"
            class="level-btn"
            :disabled="levelId >= LEVELS.length"
            aria-label="下一关"
            title="下一关"
            @click="stepLevel(1)"
          >
            ›
          </button>
        </div>

        <span role="separator" aria-orientation="vertical" class="toolbar-sep"></span>

        <div role="group" aria-label="核心操作" class="toolbar-group">
          <button
            v-if="mode === 'physical'"
            type="button"
            class="toolbar-btn"
            title="弹出独立工具窗口 (Ctrl+O)"
            @click="emit('openTool')"
          >
            <svg class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="4" width="8" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path d="M6 2h7a1 1 0 0 1 1 1v7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            <span>工具窗</span>
          </button>

          <button
            type="button"
            class="toolbar-btn is-toggle"
            :aria-pressed="mode === 'virtual'"
            title="切换单屏虚拟窗口 / 真实多窗口模式 (Ctrl+V)"
            @click="emit('toggleMode')"
          >
            <span class="status-dot" aria-hidden="true"></span>
            <span>虚拟窗</span>
          </button>
        </div>

        <span role="separator" aria-orientation="vertical" class="toolbar-sep"></span>

        <div role="group" aria-label="视图与模式" class="toolbar-group">
          <button
            type="button"
            class="toolbar-btn is-toggle"
            :aria-pressed="!hintCollapsed"
            :aria-label="hintCollapsed ? '显示关卡指引' : '隐藏关卡指引'"
            :title="hintCollapsed ? '显示关卡指引' : '隐藏关卡指引'"
            @click="hintCollapsed = !hintCollapsed"
          >
            <svg class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M1.5 8C3 5 5.3 4 8 4s5 1 6.5 4C13 11 10.7 12 8 12S3 11 1.5 8Z" fill="none" stroke="currentColor" stroke-width="1.4" />
              <circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4" />
              <path v-if="hintCollapsed" d="M3 3l10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            <span v-if="!compactToolbar">指引</span>
          </button>
          <button
            type="button"
            class="toolbar-btn"
            aria-label="窗外模式"
            title="进入窗外模式"
            @click="emit('openDesktop')"
          >
            <svg class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="1.5" y="2.5" width="13" height="8.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4" />
              <path d="M5.5 14h5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
              <path d="M8 5v3.5m0 0L6.4 6.9M8 8.5l1.6-1.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span v-if="!compactToolbar">窗外模式</span>
          </button>
        </div>

        <span role="separator" aria-orientation="vertical" class="toolbar-sep"></span>

        <div role="group" aria-label="工具" class="toolbar-group">
          <button
            type="button"
            class="toolbar-btn is-sound"
            :aria-pressed="!muted"
            :aria-label="muted ? '音效已静音，点击开启' : '音效已开启，点击静音'"
            title="开启或关闭游戏音效"
            @click="emit('toggleMute')"
          >
            <svg class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.5 6.2H5l3.5-2.7v9L5 9.8H2.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
              <path v-if="!muted" d="M11 5.5a3.5 3.5 0 0 1 0 5M13 3.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
              <path v-else d="M11 6l3.5 4m0-4L11 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            <span v-if="!compactToolbar">音效</span>
          </button>

          <button
            type="button"
            class="toolbar-btn"
            :class="{ 'is-active': Boolean(customCharacter) }"
            aria-haspopup="dialog"
            aria-label="角色建模工坊：选择内置建模或 AI 生成"
            title="角色建模工坊：选择内置建模或 AI 生成"
            @click="emit('openCharacter')"
          >
            <span v-if="customCharacter" class="status-dot" aria-hidden="true"></span>
            <svg v-else class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="4" y="2.5" width="8" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path d="M3 13.5c.8-2.2 2.4-3.2 5-3.2s4.2 1 5 3.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            <span v-if="!compactToolbar">角色</span>
          </button>
          <button
            type="button"
            class="toolbar-btn"
            :class="{ 'is-active': Boolean(accountLabel) }"
            aria-haspopup="dialog"
            :aria-label="accountLabel ? `账号与权限中心（当前：${accountLabel}）` : '账号与权限中心'"
            :title="accountLabel ? `当前登录：${accountLabel}` : '登录、云端同步与管理员控制台'"
            @click="emit('openAccount')"
          >
            <span v-if="accountLabel" class="status-dot" aria-hidden="true"></span>
            <svg v-else class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="5.5" r="2.7" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path d="M3 13.5c.8-2.2 2.4-3.2 5-3.2s4.2 1 5 3.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            <span v-if="!compactToolbar">{{ accountLabel || '账号' }}</span>
          </button>
          <button
            type="button"
            class="toolbar-btn"
            aria-haspopup="dialog"
            aria-label="玩法与快捷键说明"
            title="查看玩法与快捷键说明"
            @click="emit('openHelp')"
          >
            <svg class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path d="M6.4 6.2a1.7 1.7 0 1 1 2.4 1.5c-.6.3-.8.6-.8 1.2m0 2v.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            <span v-if="!compactToolbar">说明</span>
          </button>
        </div>
      </div>
    </div>

    <div v-if="!hintCollapsed" class="objective-strip">
      <div class="objective-main">
        <svg class="objective-icon" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" />
          <path d="M8 1.5v3m0 7v3M1.5 8h3m7 0h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </svg>
        <span class="objective-label">指引</span>
        <span class="objective-text" role="status">{{ levelHint }}</span>
      </div>
      <div class="objective-meta">
        <div class="objective-keys" aria-hidden="true">
          <span class="objective-key-pair"><kbd class="keycap">A</kbd><kbd class="keycap">D</kbd> 移动</span>
          <span class="objective-key-pair"><kbd class="keycap">Space</kbd> 跳跃</span>
          <span v-if="mode === 'physical'" class="objective-key-pair"><kbd class="keycap">Ctrl+O</kbd> 工具窗</span>
          <span class="objective-key-pair"><kbd class="keycap">Ctrl+V</kbd> 切模式</span>
        </div>
      </div>
    </div>

    <dialog
      ref="pickerDialogRef"
      class="game-dialog level-picker-dialog"
      closedby="any"
      aria-labelledby="level-picker-title"
    >
      <div class="dialog-header">
        <h1 id="level-picker-title">选择关卡（共 {{ LEVELS.length }} 关）</h1>
        <DialogCloseButton label="关闭选关面板" @click="closeModalDialog(pickerDialogRef)" />
      </div>

      <div class="picker-progress-bar">
        <span class="picker-progress-text">已通关 {{ completedCount }}/{{ LEVELS.length }} · 最佳光尘 {{ totalBestShards }}</span>
        <template v-if="completedCount > 0 || totalBestShards > 0">
          <button v-if="!pendingResetProgress" type="button" class="mini-tool-btn" @click="pendingResetProgress = true">
            清空进度
          </button>
          <span v-else class="picker-progress-confirm">
            <button type="button" class="mini-tool-btn" @click="pendingResetProgress = false">取消</button>
            <button type="button" class="mini-tool-btn is-danger" @click="confirmResetProgress">确认清空</button>
          </span>
        </template>
      </div>

      <div class="picker-world-tabs" role="tablist" aria-label="主题世界">
        <button
          v-for="world in WORLDS"
          :key="world.id"
          type="button"
          role="tab"
          class="picker-world-btn"
          :aria-selected="pickerWorldId === world.id"
          @click="pickerWorldId = world.id"
        >
          <strong>W{{ world.id }} {{ world.name }}</strong>
          <span>{{ world.range[0] }}–{{ world.range[1] }}</span>
        </button>
      </div>

      <div class="dialog-scroll-body">
        <div class="picker-grid">
          <button
            v-for="lvl in pickerLevels"
            :key="lvl.id"
            type="button"
            class="picker-card"
            :aria-pressed="levelId === lvl.id"
            @click="chooseLevel(lvl.id)"
          >
            <div class="picker-card-top">
              <span class="picker-card-index">{{ formatIndex(lvl.id) }}<template v-if="isLevelCompleted(lvl.id)"> ✓</template></span>
              <span class="picker-card-tag">
                <template v-if="getLevelBestShards(lvl.id) > 0">★{{ getLevelBestShards(lvl.id) }} · </template>{{ LEVEL_META[lvl.id]?.tag }}
              </span>
            </div>
            <strong>{{ lvl.name }}</strong>
            <p>{{ LEVEL_META[lvl.id]?.note }}</p>
          </button>
        </div>
      </div>
    </dialog>
  </header>
</template>
