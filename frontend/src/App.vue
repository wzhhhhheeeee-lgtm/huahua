<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { SoundEffects } from './audio/SoundEffects'
import AccountModal from './components/AccountModal.vue'
import CharacterModal from './components/CharacterModal.vue'
import CoverScreen from './components/CoverScreen.vue'
import GameModals from './components/GameModals.vue'
import GameToolbar from './components/GameToolbar.vue'
import LocalVersionModal from './components/LocalVersionModal.vue'
import MainStageWindow from './components/MainStageWindow.vue'
import TutorialCoach from './components/TutorialCoach.vue'
import VirtualWindow from './components/VirtualWindow.vue'
import { getBrowserViewport } from './core/CoordinateMapper'
import { GameState } from './core/GameState'
import { getLevelObjective } from './core/LevelObjectives'
import {
  clearCampaignProgress,
  loadCampaignProgress,
  recordBestShards,
  recordLevelCompletion,
  saveCampaignProgress,
  type CampaignProgress,
} from './core/ProgressStore'
import {
  createTutorialFlags,
  isTutorialComplete,
  type TutorialFlagKey,
  type TutorialFlags,
} from './core/TutorialProgress'
import { getSnapGuideStyle, nudgeWindowByKey, windowsChanged } from './core/VirtualUiHelpers'
import { getLevelById } from './levels/index'
import { mountGameRuntime, type GameRuntimeHandle } from './modules/mountGameRuntime'
import { fetchCurrentSession, isUnauthorizedError, saveCloudProgress, type AuthSessionInfo } from './modules/authClient'
import { DesktopWindowFit } from './modules/DesktopWindowFit'
import { useDesktopMode } from './modules/useDesktopMode'
import { getVirtualScale, getVirtualWindowStyle, getWindowSizeLimits } from './modules/VirtualWindow'
import { getDefaultHeroLabel } from './renderer/PixelSprites'
import { FULLSCREEN_AUTO_FALLBACK_SEC } from './utils/constants'
import type { CustomSpriteData, DefaultHeroConfig, GameWindow, Point, SnapGuide, WindowMode } from './utils/types'

const searchParams = new URLSearchParams(window.location.search)
const isHost = searchParams.get('role') !== 'viewport'
const ownWindowId = isHost ? 'main' : crypto.randomUUID()
const skipCover = searchParams.has('level') || searchParams.get('cover') === '0'
const TUTORIAL_STORAGE_KEY = 'btw.tutorialSeen.v1'

function loadTutorialSeen(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function saveTutorialSeen(): void {
  try {
    localStorage.setItem(TUTORIAL_STORAGE_KEY, '1')
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

const state = new GameState()
const sound = new SoundEffects()
if (isHost) {
  const initialLevel = getLevelById(Number(searchParams.get('level')))
  if (initialLevel) state.loadLevel(initialLevel)
  if (searchParams.get('muted') === '1') sound.setMuted(true)
}

const mode = ref<WindowMode>('physical')
const stageRect = ref<GameWindow>(getBrowserViewport('main'))
const uiLevelId = ref(state.currentLevelId)
const uiLevelName = ref(state.level.name)
const uiLevelHint = ref(getLevelObjective(state))
const uiGameCompleted = ref(false)
const campaignProgress = ref<CampaignProgress>(loadCampaignProgress())
const uiWindows = ref<GameWindow[]>(state.windows.map((item) => ({ ...item })))
const uiSnapGuides = ref<SnapGuide[]>([])
const muted = ref(sound.isMuted())
const helpOpen = ref(false)
const coverOpen = ref(isHost && !skipCover)
const coverLevelId = ref(state.currentLevelId)
const tutorialSeen = ref(loadTutorialSeen())
const tutorialFlags = ref<TutorialFlags>(createTutorialFlags())
const coachOpen = ref(false)
const tutorialComplete = computed(() => isTutorialComplete(tutorialFlags.value))
const characterOpen = ref(false)
const accountOpen = ref(false)
const authSession = ref<AuthSessionInfo | null>(null)
const accountLabel = computed(() => {
  if (!authSession.value) return ''
  return authSession.value.user.role === 'admin' ? `${authSession.value.user.username}·管` : authSession.value.user.username
})
const customCharacter = ref(state.customSprite !== null)
const defaultHero = ref<DefaultHeroConfig>(state.defaultHero)
const savedCharacters = shallowRef(state.savedCharacters)
const characterNotice = ref<{ message: string; error?: boolean } | null>(null)
const completionDismissed = ref(false)
const fullscreenOpen = ref(false)
const fullscreenCountdown = ref(FULLSCREEN_AUTO_FALLBACK_SEC)
const toast = ref('')
const liveAnnouncement = ref('')
const physicalAlign = ref<Point>({ ...state.physicalAlign })
const alignPillCollapsed = ref(false)
const stageRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const desktopStageRef = ref<HTMLElement | null>(null)
const mainStageRef = ref<InstanceType<typeof MainStageWindow> | null>(null)

let runtime: GameRuntimeHandle | null = null
let toastTimer: number | null = null
const desktopFit = new DesktopWindowFit()
const { phase: desktopPhase, error: desktopError, start: startDesktop, stop: stopDesktop, dropToDesktop } = useDesktopMode(
  state, () => canvasRef.value, {
    prepareWindow: async () => {
      const result = await desktopFit.prepare()
      if (result === 'fitted') showToast('已自动调整窗口，露出下方桌面')
    },
    restoreWindow: () => { void desktopFit.restore() },
  },
)
const desktopActive = computed(() => desktopPhase.value !== 'idle')
const desktopMessage = computed(() => {
  switch (desktopPhase.value) {
    case 'starting': return '正在连接 Windows 桌面…'
    case 'error': return desktopError.value
    case 'no-space': return '请还原浏览器窗口，再缩小或往上拖，露出下方的桌面。'
    case 'inside': return '按住 D 或 → 走进金色裂口，也可以点击「掉到桌面」。'
    case 'outside': return '空格跳上文件方块，按 F 抱起或放下。拖低窗口，站到金色窗沿下方再跳回。'
    case 'returned': return '你跳回了窗口。按 R 可以再玩一次。'
    default: return ''
  }
})
const localDesktopHost = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname)
const localVersionOpen = ref(false)

const mainRect = computed(() => uiWindows.value.find((item) => item.id === 'main') ?? stageRect.value)
const toolWindows = computed(() => uiWindows.value.filter((item) => item.id !== 'main'))
const virtualScale = computed(() => getVirtualScale(state.level, stageRect.value))
const anyModalOpen = computed(() =>
  coverOpen.value ||
  helpOpen.value ||
  characterOpen.value ||
  accountOpen.value ||
  localVersionOpen.value ||
  fullscreenOpen.value ||
  (uiGameCompleted.value && !completionDismissed.value),
)
const mainWindowStyle = computed(() => {
  if (mode.value === 'virtual' && !desktopActive.value) {
    return getVirtualWindowStyle(mainRect.value, stageRect.value, virtualScale.value)
  }
  return undefined
})
const showPhysicalAlignPill = computed(() =>
  isHost &&
  mode.value === 'physical' &&
  toolWindows.value.length > 0 &&
  !anyModalOpen.value,
)

watch(mode, (value) => { document.body.dataset.windowMode = value }, { immediate: true })
watch(desktopActive, (active) => {
  if (active) runtime?.fullscreenDetect?.stop()
  else if (mode.value === 'physical') runtime?.fullscreenDetect?.start()
})
watch(tutorialComplete, (complete) => {
  if (complete && coachOpen.value) liveAnnouncement.value = '第一关教学完成，后面靠自己摸索'
})

function openDesktop(): void {
  if (!localDesktopHost) {
    localVersionOpen.value = true
    return
  }
  if (runtime?.levelManager.isTransitioning()) {
    showToast('关卡正在切换，请稍后进入窗外模式。')
    return
  }
  if (anyModalOpen.value) return
  void startDesktop()
}

function dropFromWindow(): void {
  desktopStageRef.value?.focus({ preventScroll: true })
  dropToDesktop()
}

function showToast(message: string, duration = 2600): void {
  if (anyModalOpen.value) return
  toast.value = message
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toast.value = ''; toastTimer = null }, duration)
}

function syncUiFromState(): void {
  if (uiLevelId.value !== state.currentLevelId) {
    uiLevelId.value = state.currentLevelId
    uiLevelName.value = state.level.name
  }
  uiLevelHint.value = getLevelObjective(state)
  uiGameCompleted.value = state.gameCompleted
  if (physicalAlign.value.x !== state.physicalAlign.x || physicalAlign.value.y !== state.physicalAlign.y) {
    physicalAlign.value = { ...state.physicalAlign }
  }
  if (windowsChanged(uiWindows.value, state.windows)) uiWindows.value = state.windows.map((item) => ({ ...item }))
  updateTutorialProgress()
}

function setSnapGuides(guides: SnapGuide[]): void {
  state.snapGuides = guides
  uiSnapGuides.value = guides
}

function applyCustomSprite(sprite: CustomSpriteData | null): void {
  let savedToLibrary = true
  if (sprite) {
    savedToLibrary = state.saveCharacter(sprite)
    savedCharacters.value = state.savedCharacters
  }
  const applied = state.setCustomSprite(sprite)
  customCharacter.value = sprite !== null
  characterOpen.value = false
  const defaultName = getDefaultHeroLabel(state.defaultHero)
  if (!applied || (sprite && !savedToLibrary)) {
    showToast(sprite ? `已临时切换为「${sprite.name}」，但浏览器存储空间已满未能持久保存` : '已恢复默认主角，但未能更新浏览器存储')
    return
  }
  showToast(sprite ? `已切换并保存「${sprite.name}」，下次游玩可直接选用` : `已恢复默认主角：${defaultName}`)
}

function updateDefaultHero(config: DefaultHeroConfig, applyAndClose = false): void {
  if (!state.setDefaultHero(config)) {
    characterNotice.value = { message: '无法保存默认角色，请检查浏览器存储空间。', error: true }
    return
  }
  defaultHero.value = state.defaultHero
  savedCharacters.value = state.savedCharacters
  if (applyAndClose) {
    state.setCustomSprite(null)
    customCharacter.value = false
    characterOpen.value = false
    showToast(`已将「${getDefaultHeroLabel(config)}」设为默认角色`)
  } else {
    const name = getDefaultHeroLabel(config)
    characterNotice.value = { message: state.customSprite
      ? `已将「${name}」设为默认角色。点击“使用默认角色”即可切换。`
      : `默认角色已更改为「${name}」。` }
  }
}

function saveCharacter(sprite: CustomSpriteData, auto = false): void {
  if (!state.saveCharacter(sprite)) {
    characterNotice.value = { message: '无法保存角色（浏览器存储空间可能已满），请先下载图片或删除旧角色。', error: true }
    return
  }
  savedCharacters.value = state.savedCharacters
  characterNotice.value = {
    message: auto
      ? `「${sprite.name}」已自动保存到角色库，下次游玩可直接选用。`
      : `「${sprite.name}」已保存到角色库。`,
  }
}

function removeCharacter(id: string): void {
  const previousDefault = state.defaultHero
  if (!state.removeSavedCharacter(id)) {
    characterNotice.value = { message: '无法删除角色，请检查浏览器存储设置。', error: true }
    return
  }
  defaultHero.value = state.defaultHero
  savedCharacters.value = state.savedCharacters
  customCharacter.value = state.customSprite !== null
  characterNotice.value = { message: previousDefault === state.defaultHero
    ? '角色已删除。'
    : '角色已删除，默认角色已恢复为小蓝。' }
}

watch(characterOpen, (open) => {
  if (open) characterNotice.value = null
})

function handleMainKeyDown(event: KeyboardEvent): void {
  if (mode.value !== 'virtual') return
  const limits = getWindowSizeLimits(state, 'main')
  const result = nudgeWindowByKey(
    event.key, mainRect.value, stageRect.value, limits.minWidth, virtualScale.value, limits, event.shiftKey,
  )
  if (!result) return
  event.preventDefault()
  updateWindowRect(result.next)
  liveAnnouncement.value = `主窗口已${result.label}`
}

function markTutorialSeen(): void {
  if (tutorialSeen.value) return
  tutorialSeen.value = true
  saveTutorialSeen()
}

function markTutorialFlag(key: TutorialFlagKey): void {
  if (!coachOpen.value || tutorialFlags.value[key]) return
  tutorialFlags.value = { ...tutorialFlags.value, [key]: true }
}

function updateTutorialProgress(): void {
  if (!coachOpen.value || state.currentLevelId !== 1) return
  const next = { ...tutorialFlags.value }
  let changed = false
  const set = (key: TutorialFlagKey, value: boolean): void => {
    if (!value || next[key]) return
    next[key] = true
    changed = true
  }

  set('move', Math.abs(state.player.x - state.level.spawn.x) >= 54)
  set('jump', state.player.vy < -3)
  set('tool', state.windows.some((windowRect) => windowRect.id !== 'main'))
  set('stitch', Boolean(state.level.stitch && state.levelRuntime.stitchActive))
  set('cross', state.levelRuntime.checkpointReached)

  if (changed) tutorialFlags.value = next
}

function dismissCoach(): void {
  coachOpen.value = false
  markTutorialSeen()
}

function focusGameStage(): void {
  stageRef.value?.focus({ preventScroll: true })
}

function startPlaying(levelId: number): void {
  coverLevelId.value = levelId
  coverOpen.value = false
  helpOpen.value = false
  selectLevel(levelId)
  liveAnnouncement.value = `已进入第 ${levelId} 关`
  requestAnimationFrame(focusGameStage)
}

function handleTutorialKeydown(event: KeyboardEvent): void {
  if (!coachOpen.value || anyModalOpen.value) return
  const target = event.target instanceof HTMLElement ? event.target : null
  if (target?.closest('button, input, textarea, select, [contenteditable="true"]')) return
  if (event.code === 'Space') {
    markTutorialFlag('jump')
    return
  }
  if (event.code === 'KeyA' || event.code === 'KeyD' ||
    event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
    markTutorialFlag('move')
  }
}

function selectLevel(levelId: number): void {
  helpOpen.value = false
  completionDismissed.value = false
  runtime?.levelManager.loadLevel(levelId)
  tutorialFlags.value = createTutorialFlags()
  coachOpen.value = isHost && levelId === 1 && !tutorialSeen.value
  syncUiFromState()
}

function handleMergedProgress(next: CampaignProgress): void {
  campaignProgress.value = next
  saveCampaignProgress(next)
}

function resetCampaignProgress(): void {
  clearCampaignProgress()
  campaignProgress.value = { completedLevels: [], bestShards: {} }
  showToast('已清空通关与光尘进度')
}

function updateWindowRect(windowRect: GameWindow): void {
  runtime?.windowManager.updateWindow(windowRect)
  syncUiFromState()
}

function handleOffline(): void {
  const message = '当前网络已断开，本地关卡仍可继续游玩；AI 重绘将在联网后恢复。'
  showToast(message, 4000)
  liveAnnouncement.value = message
}

function handleOnline(): void {
  const message = '网络已恢复连接。'
  showToast(message, 2500)
  liveAnnouncement.value = message
}

function handleUnhandledRejection(event: PromiseRejectionEvent): void {
  console.warn('Unhandled promise rejection:', event.reason)
}

onMounted(() => {
  window.addEventListener('keydown', handleTutorialKeydown, true)
  window.addEventListener('offline', handleOffline)
  window.addEventListener('online', handleOnline)
  window.addEventListener('unhandledrejection', handleUnhandledRejection)
  if (!navigator.onLine) handleOffline()
  void fetchCurrentSession().then((info) => { authSession.value = info })
  if (isHost && !coverOpen.value && uiLevelId.value === 1 && !tutorialSeen.value) coachOpen.value = true
  const mainEl = mainStageRef.value?.sectionRef
  if (!canvasRef.value || !mainEl) return
  runtime = mountGameRuntime({
    isHost, ownWindowId, initialMode: mode.value, state, sound,
    canvasEl: canvasRef.value, mainWindowEl: mainEl,
    getStageEl: () => stageRef.value, getMode: () => mode.value,
    getMainRect: () => mainRect.value, getStageRect: () => stageRect.value,
    getToolWindows: () => toolWindows.value, getVirtualScale: () => virtualScale.value,
    isPaused: () => anyModalOpen.value,
    isDesktopActive: () => desktopActive.value,
    isFullscreenOpen: () => fullscreenOpen.value,
    onModeChange: (value) => {
      mode.value = value
      if (value === 'virtual') {
        runtime?.fullscreenDetect?.stop()
        fullscreenOpen.value = false
      } else {
        runtime?.fullscreenDetect?.start()
      }
      syncUiFromState()
    },
    onStageRectChange: (rect) => {
      stageRect.value = rect
      syncUiFromState()
    },
    onUpdateWindow: updateWindowRect,
    onPhysicalAlignChange: (align) => {
      physicalAlign.value = align
    },
    onSnapGuides: setSnapGuides,
    onFullscreenChange: (visible) => { fullscreenOpen.value = visible },
    onFullscreenCountdown: (seconds) => { fullscreenCountdown.value = seconds },
    onToast: showToast,
    onShardCollected: (levelId, collected) => {
      const next = recordBestShards(campaignProgress.value, levelId, collected)
      if (next !== campaignProgress.value) {
        campaignProgress.value = next
        saveCampaignProgress(next)
      }
    },
    onPortalComplete: (levelId, collected) => {
      const next = recordLevelCompletion(campaignProgress.value, levelId, collected)
      campaignProgress.value = next
      saveCampaignProgress(next)
      if (authSession.value) {
        void saveCloudProgress(next).catch((err) => {
          if (isUnauthorizedError(err)) {
            authSession.value = null
            showToast('登录会话已过期，进度已保存在本地。', 3200)
          }
        })
      }
    },
    onSyncUi: syncUiFromState,
    onLevelChanged: () => {
      if (state.currentLevelId !== 1) coachOpen.value = false
      syncUiFromState()
    },
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleTutorialKeydown, true)
  window.removeEventListener('offline', handleOffline)
  window.removeEventListener('online', handleOnline)
  window.removeEventListener('unhandledrejection', handleUnhandledRejection)
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  desktopFit.dispose()
  runtime?.dispose(); sound.dispose()
})
</script>

<template>
  <main class="game-root">
    <GameToolbar
      v-if="isHost" :level-id="uiLevelId" :level-name="uiLevelName" :level-hint="uiLevelHint"
      :mode="mode" :muted="muted" :custom-character="customCharacter"
      :progress="campaignProgress"
      :account-label="accountLabel"
      :inert="desktopActive"
      @select-level="selectLevel" @reset-progress="resetCampaignProgress"
      @open-tool="runtime?.windowManager.openToolWindow()" @toggle-mode="runtime?.windowManager.toggleVirtualMode()"
      @toggle-mute="muted = sound.toggleMute()" @open-character="characterOpen = true"
      @open-account="accountOpen = true"
      @open-help="helpOpen = true"
      @open-desktop="openDesktop"
    />
    <div id="game-stage" ref="stageRef" class="stage-area" tabindex="-1" aria-label="游戏舞台">
      <MainStageWindow
        ref="mainStageRef" :mode="desktopActive ? 'physical' : mode" :width="mainRect.width" :height="mainRect.height"
        :window-style="mainWindowStyle"
        @nudge-key="handleMainKeyDown"
      >
        <canvas ref="canvasRef" class="game-canvas" :class="{ 'desktop-canvas-hidden': desktopActive }"
          :aria-label="`滑滑窗 关卡${uiLevelId}游戏画面`" />
        <section v-if="desktopActive" ref="desktopStageRef" class="desktop-stage" tabindex="-1" aria-label="窗外模式">
          <div>
            <h2>把窗户拉低一点</h2>
            <p role="status">{{ desktopMessage }}</p>
          </div>
          <div class="desktop-stage-actions">
            <button v-if="desktopPhase === 'inside'" type="button" class="toolbar-btn" @click="dropFromWindow">掉到桌面</button>
            <button v-if="desktopPhase === 'error'" type="button" class="toolbar-btn" @click="startDesktop">重试</button>
            <button type="button" class="toolbar-btn" @click="stopDesktop">退出窗外模式</button>
          </div>
        </section>
      </MainStageWindow>
      <aside
        v-if="showPhysicalAlignPill && !desktopActive"
        class="physical-align-pill"
        :class="{ 'is-collapsed': alignPillCollapsed }"
        role="region"
        aria-label="跨窗接缝像素对齐微调"
      >
        <button
          v-if="alignPillCollapsed"
          type="button"
          class="physical-align-toggle"
          title="展开跨窗接缝微调 (可用 Alt+方向键)"
          @click="alignPillCollapsed = false"
        >
          对齐 X:{{ physicalAlign.x }} Y:{{ physicalAlign.y }}
        </button>
        <template v-else>
          <span class="physical-align-readout" title="支持直接按 Alt+方向键实时微调，Alt+0 归零">
            对齐 X:{{ physicalAlign.x }} Y:{{ physicalAlign.y }}
          </span>
          <div class="physical-align-btns" role="group" aria-label="微调工具窗画面位置">
            <button type="button" class="align-step-btn" title="工具窗画面左移 1px (Alt+←)" aria-label="工具窗画面向左微调 1 像素" @click="runtime?.windowManager.nudgePhysicalAlign(1, 0)">←</button>
            <button type="button" class="align-step-btn" title="工具窗画面上移 1px (Alt+↑)" aria-label="工具窗画面向上微调 1 像素" @click="runtime?.windowManager.nudgePhysicalAlign(0, 1)">↑</button>
            <button type="button" class="align-step-btn" title="工具窗画面下移 1px (Alt+↓)" aria-label="工具窗画面向下微调 1 像素" @click="runtime?.windowManager.nudgePhysicalAlign(0, -1)">↓</button>
            <button type="button" class="align-step-btn" title="工具窗画面右移 1px (Alt+→)" aria-label="工具窗画面向右微调 1 像素" @click="runtime?.windowManager.nudgePhysicalAlign(-1, 0)">→</button>
            <button
              type="button"
              class="align-reset-btn"
              title="对齐偏移归零 (Alt+0)"
              :disabled="physicalAlign.x === 0 && physicalAlign.y === 0"
              @click="runtime?.windowManager.resetPhysicalAlign()"
            >
              0
            </button>
            <button
              type="button"
              class="startup-dismiss-btn"
              aria-label="收起对齐微调栏"
              title="收起"
              @click="alignPillCollapsed = true"
            >
              ×
            </button>
          </div>
        </template>
      </aside>
      <template v-if="isHost && mode === 'virtual' && !desktopActive">
        <VirtualWindow
          v-for="windowRect in toolWindows" :key="windowRect.id" :window-rect="windowRect"
          :stage-rect="stageRect" :other-windows="uiWindows.filter((item) => item.id !== windowRect.id)"
          :state="state" @change="updateWindowRect" @snap-guides="setSnapGuides"
          @announce="(msg) => { liveAnnouncement = msg }"
        />
        <div
          v-for="(guide, idx) in uiSnapGuides" :key="idx" class="snap-guide"
          :data-axis="guide.axis" :style="getSnapGuideStyle(guide, stageRect, virtualScale)" aria-hidden="true"
        />
      </template>
      <TutorialCoach
        v-if="isHost"
        :visible="coachOpen && !anyModalOpen && !desktopActive"
        :flags="tutorialFlags"
        :objective="uiLevelHint"
        @close="dismissCoach"
      />
      <div role="region" aria-label="游戏通知" class="toast-region">
        <div v-if="toast && !anyModalOpen" class="toast" role="status">
          <span class="toast-dot" aria-hidden="true"></span><span>{{ toast }}</span>
        </div>
      </div>
    </div>
    <GameModals
      :help-open="isHost && helpOpen"
      :completion-open="isHost && uiGameCompleted && !completionDismissed && !coverOpen && !helpOpen && !characterOpen && !accountOpen && !localVersionOpen"
      :fullscreen-open="isHost && fullscreenOpen && !coverOpen && !helpOpen && !characterOpen && !accountOpen && !localVersionOpen"
      :fullscreen-countdown="fullscreenCountdown"
      :progress="campaignProgress"
      @close-help="helpOpen = false" @restart-game="selectLevel(1)"
      @dismiss-completion="completionDismissed = true" @open-help-from-completion="completionDismissed = true; helpOpen = true"
      @restore-fullscreen="runtime?.fullscreenDetect?.restore()"
      @switch-virtual-now="runtime?.windowManager.enterVirtualMode('fullscreen')" @dismiss-fullscreen="fullscreenOpen = false"
    />
    <CharacterModal
      :open="isHost && characterOpen" :active-sprite="state.customSprite" :default-hero="defaultHero"
      :saved-characters="savedCharacters" :notice="characterNotice"
      @close="characterOpen = false" @apply-sprite="applyCustomSprite" @set-default-hero="updateDefaultHero"
      @save-character="saveCharacter" @remove-character="removeCharacter"
    />
    <AccountModal
      :open="isHost && accountOpen"
      :session="authSession"
      :progress="campaignProgress"
      @close="accountOpen = false"
      @session-change="(info) => { authSession = info }"
      @progress-merged="handleMergedProgress"
    />
    <LocalVersionModal
      :open="isHost && localVersionOpen"
      @close="localVersionOpen = false"
    />
    <CoverScreen
      v-if="isHost && coverOpen"
      :level-id="coverLevelId"
      :progress="campaignProgress"
      @start="startPlaying"
      @open-help="helpOpen = true"
    />
    <div class="visually-hidden" aria-live="polite">{{ liveAnnouncement }}</div>
  </main>
</template>
