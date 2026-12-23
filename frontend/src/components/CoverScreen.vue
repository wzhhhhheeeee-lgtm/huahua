<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { countTotalBestShards, type CampaignProgress } from '../core/ProgressStore'
import { LEVELS } from '../levels/index'
import { getWorldForLevel, LEVEL_META, WORLDS } from '../levels/meta'
import { closeModalDialog, openModalDialog } from '../utils/dialogHelper'

const props = defineProps<{
  levelId: number
  progress?: CampaignProgress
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
}>()

function pickInitialLevel(requested: number, progress?: CampaignProgress): number {
  if (requested !== 1 || !progress || progress.completedLevels.length === 0) return requested
  const nextUncleared = LEVELS.find((level) => !progress.completedLevels.includes(level.id))
  return nextUncleared ? nextUncleared.id : requested
}

const initialLevel = pickInitialLevel(props.levelId, props.progress)
const dialogRef = ref<HTMLDialogElement | null>(null)
const startButtonRef = ref<HTMLButtonElement | null>(null)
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

onMounted(() => {
  openModalDialog(dialogRef.value)
  void nextTick(() => startButtonRef.value?.focus())
})

onBeforeUnmount(() => {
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
        <p class="cover-nav-note">
          <span class="cover-nav-dot" aria-hidden="true"></span>
          {{ LEVELS.length }} 关 · {{ WORLDS.length }} 大世界 · 已通 {{ completedCount }}/{{ LEVELS.length }}<template v-if="totalBestShards > 0"> · 光尘 {{ totalBestShards }}</template>
        </p>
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
            <img
              src="/cover-gameplay.webp"
              width="1220"
              height="568"
              alt="《滑滑窗》第一关实机画面：两扇浏览器窗口拼成绿桥，主角站在桥上。"
              decoding="async"
              fetchpriority="high"
            />
            <span class="cover-preview-label">实机画面</span>
          </div>
          <figcaption class="cover-preview-caption">
            <span class="cover-preview-index">{{ formatIndex(selected.id) }}</span>
            <span class="cover-preview-name">{{ selected.name }}</span>
            <span class="cover-preview-note">{{ selectedMeta.note }}</span>
          </figcaption>
        </figure>
      </main>

      <footer class="cover-footer">
        <p>建议窗口不小于 960 × 620</p>
      </footer>
    </div>
  </dialog>
</template>
