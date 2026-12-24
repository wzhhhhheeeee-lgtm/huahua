<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { countTotalBestShards, type CampaignProgress } from '../core/ProgressStore'
import { LEVELS } from '../levels/index'
import { getWorldForLevel, LEVEL_META, WORLDS } from '../levels/meta'
import { closeModalDialog, openModalDialog } from '../utils/dialogHelper'

const props = defineProps<{
  levelId: number
  progress?: CampaignProgress
  accountLabel?: string
}>()

const completedCount = computed(() => props.progress?.completedLevels.length ?? 0)
const totalBestShards = computed(() => (props.progress ? countTotalBestShards(props.progress) : 0))

function isLevelCompleted(levelId: number): boolean {
  return props.progress?.completedLevels.includes(levelId) ?? false
}

function getLevelBestShards(levelId: number): number {
  return props.progress?.bestShards[levelId] ?? 0
}

const emit = defineEmits<{
  start: [levelId: number]
  openHelp: []
  openAccount: [tab: 'login' | 'register']
}>()

function pickInitialLevel(requested: number, progress?: CampaignProgress): number {
  if (requested !== 1 || !progress || progress.completedLevels.length === 0) return requested
  const nextUncleared = LEVELS.find((level) => !progress.completedLevels.includes(level.id))
  return nextUncleared ? nextUncleared.id : requested
}

const initialLevel = pickInitialLevel(props.levelId, props.progress)
const dialogRef = ref<HTMLDialogElement | null>(null)
const startButtonRef = ref<HTMLButtonElement | null>(null)
const previewVideoRef = ref<HTMLVideoElement | null>(null)
const previewPlaying = ref(false)
const previewMotionQuery = typeof window !== 'undefined'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null
const prefersReducedMotion = ref(previewMotionQuery?.matches ?? false)
const selectedLevel = ref<number>(initialLevel)
const activeWorldId = ref<number>(getWorldForLevel(initialLevel).id)

const visibleLevels = computed(() => {
  const world = WORLDS.find((w) => w.id === activeWorldId.value) ?? WORLDS[0]!
  return LEVELS.filter((level) => level.id >= world.range[0] && level.id <= world.range[1])
})

const selected = computed(() => LEVELS.find((level) => level.id === selectedLevel.value) ?? LEVELS[0]!)
const selectedMeta = computed(() => LEVEL_META[selected.value.id] ?? LEVEL_META[1]!)
const startLabel = computed(() => {
  if (completedCount.value > 0 && !isLevelCompleted(selected.value.id)) return `继续第 ${selected.value.id} 关`
  return selected.value.id === 1 ? '从第 1 关开始' : `进入第 ${selected.value.id} 关`
})

function formatIndex(id: number): string {
  return String(id).padStart(2, '0')
}

function selectWorld(worldId: number): void {
  activeWorldId.value = worldId
  const world = WORLDS.find((w) => w.id === worldId)
  if (!world) return
  if (selectedLevel.value < world.range[0] || selectedLevel.value > world.range[1]) {
    selectedLevel.value = world.range[0]
  }
}

function startPreviewPlayback(): void {
  const video = previewVideoRef.value
  if (!video) return
  video.muted = true
  void video.play().catch(() => {
    previewPlaying.value = false
  })
}

function togglePreviewPlayback(): void {
  const video = previewVideoRef.value
  if (!video) return
  if (video.paused || video.ended) startPreviewPlayback()
  else video.pause()
}

function handlePreviewKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
  event.preventDefault()
  togglePreviewPlayback()
}

function handlePreviewMotionChange(event: MediaQueryListEvent): void {
  prefersReducedMotion.value = event.matches
  if (event.matches) previewVideoRef.value?.pause()
  else startPreviewPlayback()
}

onMounted(() => {
  openModalDialog(dialogRef.value)
  previewMotionQuery?.addEventListener('change', handlePreviewMotionChange)
  if (!previewMotionQuery?.matches) startPreviewPlayback()
  void nextTick(() => startButtonRef.value?.focus())
})

onBeforeUnmount(() => {
  previewMotionQuery?.removeEventListener('change', handlePreviewMotionChange)
  void closeModalDialog(dialogRef.value)
})

function start(): void {
  emit('start', selectedLevel.value)
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="cover-dialog"
    closedby="none"
    aria-labelledby="cover-title"
    aria-describedby="cover-tagline"
    @cancel.prevent
  >
    <div class="cover-shell">
      <header class="cover-nav">
        <div class="cover-brand">
          <span class="cover-brand-mark" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="18" height="18">
              <rect x="2.25" y="3" width="6.4" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.5" />
              <rect x="11.35" y="3" width="6.4" height="14" rx="1" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path d="M4.6 13.2h10.8" stroke="#8ee8b8" stroke-width="1.7" stroke-linecap="round" />
            </svg>
          </span>
          <span class="cover-brand-word">滑滑窗</span>
        </div>
        <div class="cover-nav-right">
          <p class="cover-nav-note">
            <span class="cover-nav-dot" aria-hidden="true"></span>
            {{ LEVELS.length }} 关 · {{ WORLDS.length }} 大世界 · 已通 {{ completedCount }}/{{ LEVELS.length }}<template v-if="totalBestShards > 0"> · 光尘 {{ totalBestShards }}</template>
          </p>
          <div class="cover-auth" role="group" aria-label="账号登录与注册">
            <button
              v-if="accountLabel"
              type="button"
              class="cover-auth-btn is-logged-in"
              aria-haspopup="dialog"
              :aria-label="`账号与云端进度（当前：${accountLabel}）`"
              :title="`当前登录：${accountLabel}（点击查看云端进度或退出）`"
              @click="emit('openAccount', 'login')"
            >
              <span class="cover-auth-dot" aria-hidden="true"></span>
              <span>{{ accountLabel }}</span>
            </button>
            <template v-else>
              <button
                type="button"
                class="cover-auth-btn"
                aria-haspopup="dialog"
                @click="emit('openAccount', 'login')"
              >
                登录
              </button>
              <button
                type="button"
                class="cover-auth-btn is-register"
                aria-haspopup="dialog"
                @click="emit('openAccount', 'register')"
              >
                注册
              </button>
            </template>
          </div>
        </div>
      </header>

      <main class="cover-hero">
        <section class="cover-intro" aria-labelledby="cover-title">
          <h1 id="cover-title" class="cover-heading">
            <span class="cover-heading-cn">滑滑窗</span>
          </h1>
          <p id="cover-tagline" class="cover-lead">
            拖动、缩放、叠放窗口，挑战 30 道跨窗关卡。
          </p>

          <div class="cover-actions">
            <button ref="startButtonRef" type="button" class="cover-primary" @click="start">
              <span>{{ startLabel }}</span>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M3 8h9m0 0-3.5-3.5M12 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <button type="button" class="cover-secondary" @click="emit('openHelp')">
              完整说明
            </button>
          </div>

          <div class="cover-worlds" role="tablist" aria-label="选择主题世界">
            <button
              v-for="world in WORLDS"
              :key="world.id"
              type="button"
              role="tab"
              class="cover-world-tab"
              :aria-selected="activeWorldId === world.id"
              :title="world.subtitle"
              @click="selectWorld(world.id)"
            >
              <span>W{{ world.id }}</span>
              <strong>{{ world.name }}</strong>
            </button>
          </div>

          <div class="cover-levels" role="group" aria-label="选择起始关卡">
            <button
              v-for="level in visibleLevels"
              :key="level.id"
              type="button"
              class="cover-level"
              :aria-pressed="selectedLevel === level.id"
              :title="`选择第 ${level.id} 关：${level.name}`"
              @click="selectedLevel = level.id"
            >
              <span class="cover-level-index" aria-hidden="true">{{ formatIndex(level.id) }}<template v-if="isLevelCompleted(level.id)"> ✓</template></span>
              <span class="cover-level-body">
                <strong>{{ level.name }}</strong>
                <span>{{ LEVEL_META[level.id]?.tag }}<template v-if="getLevelBestShards(level.id) > 0"> · ★{{ getLevelBestShards(level.id) }}</template></span>
              </span>
            </button>
          </div>

          <p class="cover-keys" aria-label="基础按键">
            <span><kbd class="keycap">A</kbd><kbd class="keycap">D</kbd> 移动</span>
            <span><kbd class="keycap">Space</kbd> 跳跃</span>
            <span><kbd class="keycap">Ctrl+O</kbd> 工具窗</span>
          </p>
        </section>

        <figure class="cover-preview">
          <div class="cover-preview-screen">
            <video
              ref="previewVideoRef"
              class="cover-preview-video"
              src="/cover-gameplay-demo.mp4"
              poster="/cover-gameplay-poster.jpg"
              width="1280"
              height="584"
              :autoplay="!prefersReducedMotion"
              muted
              loop
              playsinline
              preload="metadata"
              tabindex="0"
              role="button"
              :aria-label="previewPlaying ? '暂停第一关实机玩法演示' : '播放第一关实机玩法演示'"
              @click="togglePreviewPlayback"
              @keydown="handlePreviewKeydown"
              @play="previewPlaying = true"
              @pause="previewPlaying = false"
            >
              当前浏览器不支持视频播放，可查看海报图了解第一关玩法。
            </video>
          </div>
          <figcaption class="cover-preview-caption">
            <span class="cover-preview-index">{{ formatIndex(selected.id) }}</span>
            <span class="cover-preview-name">{{ selected.name }}</span>
            <span class="cover-preview-note">{{ selectedMeta.note }}</span>
            <span class="cover-preview-label" aria-hidden="true">
              <svg v-if="previewPlaying" viewBox="0 0 10 10" width="8" height="8">
                <path d="M2 1.5h2.1v7H2zM5.9 1.5H8v7H5.9z" fill="currentColor" />
              </svg>
              <svg v-else viewBox="0 0 10 10" width="8" height="8">
                <path d="M2.4 1.4 8.4 5l-6 3.6z" fill="currentColor" />
              </svg>
              {{ previewPlaying ? '第1关演示' : '点击播放' }}
            </span>
          </figcaption>
        </figure>
      </main>

      <footer class="cover-footer">
        <p>建议窗口不小于 960 × 620</p>
      </footer>
    </div>
  </dialog>
</template>
