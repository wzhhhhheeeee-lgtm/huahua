<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { countTotalBestShards, type CampaignProgress } from '../core/ProgressStore'
import { LEVELS } from '../levels/index'
import { WORLDS } from '../levels/meta'
import { closeModalDialog, installDialogControls, openModalDialog } from '../utils/dialogHelper'
import DialogCloseButton from './DialogCloseButton.vue'

const props = defineProps<{
  helpOpen: boolean
  completionOpen: boolean
  fullscreenOpen: boolean
  fullscreenCountdown: number
  progress?: CampaignProgress
}>()

const completedCount = computed(() => props.progress?.completedLevels.length ?? 0)
const totalBestShards = computed(() => (props.progress ? countTotalBestShards(props.progress) : 0))

const emit = defineEmits<{
  closeHelp: []
  restartGame: []
  dismissCompletion: []
  openHelpFromCompletion: []
  restoreFullscreen: []
  switchVirtualNow: []
  dismissFullscreen: []
}>()

const helpDialogRef = ref<HTMLDialogElement | null>(null)
const completionDialogRef = ref<HTMLDialogElement | null>(null)
const fullscreenDialogRef = ref<HTMLDialogElement | null>(null)
const cleanups: Array<() => void> = []

function syncDialog(dialog: HTMLDialogElement | null, open: boolean): void {
  if (open) openModalDialog(dialog)
  else void closeModalDialog(dialog)
}

watch(() => props.helpOpen, (open) => syncDialog(helpDialogRef.value, open), { flush: 'post' })
watch(() => props.completionOpen, (open) => syncDialog(completionDialogRef.value, open), { flush: 'post' })
watch(() => props.fullscreenOpen, (open) => syncDialog(fullscreenDialogRef.value, open), { flush: 'post' })

onMounted(() => {
  cleanups.push(
    installDialogControls(helpDialogRef.value, true),
    installDialogControls(completionDialogRef.value, true),
    installDialogControls(fullscreenDialogRef.value, false),
  )
})

onBeforeUnmount(() => {
  for (const cleanup of cleanups) cleanup()
})

function handleDialogClose(event: Event, onDismiss: () => void): void {
  const dialog = event.target
  if (dialog instanceof HTMLDialogElement) dialog.returnValue = ''
  onDismiss()
}
</script>

<template>
  <dialog
    ref="helpDialogRef"
    class="game-dialog"
    closedby="any"
    aria-labelledby="help-dialog-title"
    @close="handleDialogClose($event, () => emit('closeHelp'))"
  >
    <div class="dialog-header">
      <span class="dialog-icon dialog-icon-sky" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <rect x="2" y="3" width="7" height="14" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.6" />
          <rect x="11" y="3" width="7" height="14" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M5 13h10" stroke="#fbbf24" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </span>
      <h1 id="help-dialog-title">滑滑窗 · 玩法说明</h1>
      <DialogCloseButton label="关闭玩法说明" @click="closeModalDialog(helpDialogRef)" />
    </div>

    <div class="dialog-scroll-body">
    <p>移动、缩放或叠放窗口来改变地形。每关沿途设有多座重生点（靠近或拖工具窗扫过附近即可点亮）；跌落或碰刺会立刻从最新重生点复活并获得 <strong>1 秒无敌护盾</strong>。</p>
    <p><strong>拖窗辅助特色（第 4–30 关）</strong>：把工具窗拖到电锯/激光/小怪上可触发 <strong>0.5× 慢速透镜</strong>；失误下坠时把工具窗底边移到脚下，绿色<strong>窗底气垫</strong>会把你弹救回来！</p>
    <p>平台跳跃机关：<strong>加速带与弹簧</strong>、<strong>粉色拍击球与预警激光</strong>、<strong>蹬墙跳与紫色可弹尖刺</strong>、<strong>木桶炮</strong>、<strong>节拍红蓝台</strong>、<strong>巡逻小怪踩踏与脆块升降台</strong>。</p>
    <p>每关都散布着金色「光尘」，吃到会闪光并计入 HUD 右上角，全部收集会提示。</p>

    <div class="help-grid">
      <div class="help-item">
        <span class="help-item-label">移动与跳跃</span>
        <div class="help-item-keys">
          <kbd>A</kbd><kbd>D</kbd><span>或</span><kbd>←</kbd><kbd>→</kbd><span>移动</span>
          <kbd>Space</kbd><span>跳跃</span>
        </div>
      </div>
      <div class="help-item">
        <span class="help-item-label">快捷控制</span>
        <div class="help-item-keys">
          <kbd>R</kbd><span>重置</span>
          <kbd>Ctrl+O</kbd><span>工具窗</span>
          <kbd>Ctrl+V</kbd><span>虚拟窗</span>
        </div>
      </div>
      <div class="help-item help-item-wide">
        <span class="help-item-label">窗口交互与对齐</span>
        <div class="help-item-keys">
          <span>拖动标题栏移动位置、拖右/底边框（或聚焦标题栏按 <kbd>Shift</kbd>+<kbd>方向键</kbd>）缩放窗口：最小刚好包住角色，最大不超过当前关卡初始尺寸；靠近 16px 自动吸附对齐。</span>
        </div>
        <div class="help-item-keys">
          <span>真实双窗接缝错位时，按</span>
          <kbd>Alt</kbd><span>+</span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd><span>逐像素微调，</span>
          <kbd>Alt + 0</kbd><span>归零；主舞台左上角的对齐条也可直接点按。</span>
        </div>
      </div>
    </div>

    <div class="mechanic-strip mechanic-strip-worlds">
      <div v-for="w in WORLDS" :key="w.id" class="mechanic-chip" :data-tone="w.tone">
        <strong>W{{ w.id }} {{ w.name }}（{{ w.range[0] }}–{{ w.range[1] }}）</strong>
        <span>{{ w.subtitle }}</span>
      </div>
    </div>
    </div>

    <div class="dialog-actions">
      <button type="button" class="btn-primary" autofocus @click="closeModalDialog(helpDialogRef)">开始游玩</button>
    </div>
  </dialog>

  <dialog
    ref="completionDialogRef"
    class="game-dialog"
    closedby="any"
    aria-labelledby="completion-dialog-title"
    @close="handleDialogClose($event, () => emit('dismissCompletion'))"
  >
    <div class="dialog-header">
      <span class="dialog-icon dialog-icon-emerald" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <path d="M6 4h8v5a4 4 0 0 1-8 0V4z" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M6 6H3.5a1.5 1.5 0 0 0 0 3H6m8-3h2.5a1.5 1.5 0 0 1 0 3H14M10 13v3m-3 1h6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </span>
      <h1 id="completion-dialog-title">30 关全通</h1>
      <DialogCloseButton label="关闭通关结算" @click="closeModalDialog(completionDialogRef)" />
    </div>

    <div class="dialog-scroll-body">
    <p>全部 6 大世界、30 把钥匙已集齐，终极星门已开启！</p>
    <p v-if="props.progress" class="completion-progress-summary">
      已通关 {{ completedCount }}/{{ LEVELS.length }} · 累计最佳光尘 {{ totalBestShards }}
    </p>
    <div class="mechanic-strip mechanic-strip-worlds">
      <div v-for="w in WORLDS" :key="w.id" class="mechanic-chip" :data-tone="w.tone">
        <strong>W{{ w.id }} 通关</strong>
        <span>{{ w.name }}</span>
      </div>
    </div>
    </div>

    <div class="dialog-actions">
      <button type="button" @click="emit('openHelpFromCompletion')">查看说明</button>
      <button type="button" class="btn-primary" autofocus @click="emit('restartGame')">再玩一次</button>
    </div>
  </dialog>

  <dialog
    ref="fullscreenDialogRef"
    class="game-dialog"
    aria-labelledby="fullscreen-dialog-title"
    @close="handleDialogClose($event, () => emit('dismissFullscreen'))"
  >
    <div class="dialog-header">
      <span class="dialog-icon dialog-icon-amber" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <path d="M10 3L2.5 16.5h15L10 3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
          <path d="M10 8v4m0 2.5v.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </span>
      <h1 id="fullscreen-dialog-title">请还原窗口大小</h1>
      <DialogCloseButton label="暂时忽略" @click="closeModalDialog(fullscreenDialogRef)" />
    </div>

    <div class="dialog-scroll-body">
    <p>退出全屏或双击浏览器标题栏还原窗口，然后拖动外边框调整大小。</p>
    <div class="fullscreen-countdown-pill" role="status">
      <span>{{ fullscreenCountdown }}s 后自动切换至虚拟窗口模式</span>
    </div>
    </div>

    <div class="dialog-actions">
      <button type="button" @click="emit('restoreFullscreen')">退出全屏</button>
      <button type="button" @click="emit('switchVirtualNow')">切虚拟模式</button>
    </div>
  </dialog>
</template>
