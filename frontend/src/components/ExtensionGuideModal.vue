<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { closeModalDialog, installDialogControls, openModalDialog } from '../utils/dialogHelper'
import type { WindowLayoutTarget } from '../utils/types'
import DialogCloseButton from './DialogCloseButton.vue'

const props = defineProps<{
  open: boolean
  extensionConnected: boolean
  targetLayout: WindowLayoutTarget
}>()

const emit = defineEmits<{
  close: []
  retryApply: []
  openFallbackPopup: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const checking = ref(false)
const notFoundHint = ref('')
const copiedTarget = ref<'url' | 'path' | null>(null)
const isEdge = typeof navigator !== 'undefined' && /\bEdg\//i.test(navigator.userAgent)
const useEdgeUrl = ref(isEdge)

const localExtensionDir = typeof __BTW_EXTENSION_DIR__ === 'string' ? __BTW_EXTENSION_DIR__ : ''
const zipDownloadUrl = `${import.meta.env.BASE_URL}btw-window-extension.zip`

const browserLabel = computed(() => (useEdgeUrl.value ? 'Edge' : 'Chrome'))
const extensionsUrl = computed(() => (useEdgeUrl.value ? 'edge://extensions' : 'chrome://extensions'))

let cleanupDialog: (() => void) | null = null
let copyResetTimer: number | null = null
let checkTimer: number | null = null

function clearCheckTimer(): void {
  if (checkTimer === null) return
  window.clearTimeout(checkTimer)
  checkTimer = null
}

function syncDialog(open: boolean): void {
  if (open) {
    notFoundHint.value = ''
    checking.value = false
    clearCheckTimer()
    openModalDialog(dialogRef.value)
  } else {
    clearCheckTimer()
    void closeModalDialog(dialogRef.value)
  }
}

watch(() => props.open, syncDialog, { flush: 'post' })
watch(() => props.extensionConnected, (connected) => {
  if (!connected) return
  checking.value = false
  notFoundHint.value = ''
  clearCheckTimer()
})

onMounted(() => {
  cleanupDialog = installDialogControls(dialogRef.value, true)
})

onBeforeUnmount(() => {
  if (copyResetTimer !== null) window.clearTimeout(copyResetTimer)
  clearCheckTimer()
  cleanupDialog?.()
})

async function copyText(text: string, target: 'url' | 'path'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    copiedTarget.value = target
    notFoundHint.value = ''
    if (copyResetTimer !== null) window.clearTimeout(copyResetTimer)
    copyResetTimer = window.setTimeout(() => {
      copiedTarget.value = null
      copyResetTimer = null
    }, 2200)
  } catch {
    notFoundHint.value = `请手动复制：${text}`
  }
}

function handleRetry(): void {
  if (checking.value) return
  checking.value = true
  notFoundHint.value = ''
  clearCheckTimer()
  emit('retryApply')
  checkTimer = window.setTimeout(() => {
    checkTimer = null
    checking.value = false
    if (props.open && !props.extensionConnected) {
      notFoundHint.value =
        '暂未检测到扩展：请确认已在扩展页打开「开发者模式」并加载插件；非 localhost 访问请在右上角点击插件图标激活。'
    }
  }, 420)
}

function handleDialogClose(event: Event): void {
  const dialog = event.target
  if (dialog instanceof HTMLDialogElement) dialog.returnValue = ''
  emit('close')
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="game-dialog extension-dialog"
    closedby="any"
    aria-labelledby="extension-dialog-title"
    @close="handleDialogClose"
  >
    <div class="dialog-header">
      <span class="dialog-icon dialog-icon-sky" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <rect x="2.5" y="4" width="15" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M10.5 7.5H14V11m0-3.5-4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
      <h1 id="extension-dialog-title">2 步快速启用浏览器窗口插件</h1>
      <DialogCloseButton label="关闭扩展安装引导" @click="closeModalDialog(dialogRef)" />
    </div>

    <div class="dialog-scroll-body">
      <div class="settings-summary">
        <div class="settings-metrics">
          <span>
            适玩窗口目标：<strong>{{ targetLayout.outerWidth }} × {{ targetLayout.outerHeight }}</strong> px
            （画布 {{ targetLayout.canvasWidth }} × {{ targetLayout.canvasHeight }}）
          </span>
        </div>
        <span class="size-status-badge" :class="extensionConnected ? 'is-good' : 'is-warn'">
          {{ extensionConnected ? '已连接，可立即缩窗' : '未检测到插件' }}
        </span>
      </div>

      <p>
        浏览器限制网页直接静默装插件，但只需按下面 2 步加载一次，以后打开即永久生效，切回本页也会自动把整个窗口缩到合适大小。
      </p>

      <ol class="extension-steps">
        <li>
          <div class="extension-step-head">
            <span class="extension-step-title">复制 {{ browserLabel }} 扩展页地址并开启「开发者模式」</span>
            <button type="button" class="extension-switch-browser" @click="useEdgeUrl = !useEdgeUrl">
              {{ useEdgeUrl ? '切 Chrome 地址' : '切 Edge 地址' }}
            </button>
          </div>
          <span class="extension-step-desc">
            点击复制后按 <kbd>Ctrl+T</kbd> → <kbd>Ctrl+V</kbd> 回车打开扩展页，打开右上角「开发者模式」。
          </span>
          <div class="extension-copy-row">
            <button
              type="button"
              class="btn-primary extension-action-btn"
              @click="copyText(extensionsUrl, 'url')"
            >
              {{ copiedTarget === 'url' ? `已复制 ${extensionsUrl}` : `复制 ${extensionsUrl}` }}
            </button>
          </div>
        </li>

        <li v-if="localExtensionDir">
          <span class="extension-step-title">一键复制插件目录，在扩展页加载即自动生效</span>
          <span class="extension-step-desc">
            在扩展页点击「加载已解压的扩展程序」，直接 <kbd>Ctrl+V</kbd> 粘贴路径并回车，切回本页即自动缩放整个窗口！
          </span>
          <div class="extension-copy-row">
            <button
              type="button"
              class="btn-primary extension-action-btn"
              @click="copyText(localExtensionDir, 'path')"
            >
              {{ copiedTarget === 'path' ? '已复制插件目录路径！' : '复制插件目录路径' }}
            </button>
            <a
              :href="zipDownloadUrl"
              download="btw-window-extension.zip"
              class="extension-download-link"
            >
              下载插件包 (.zip)
            </a>
          </div>
        </li>

        <li v-else>
          <span class="extension-step-title">一键下载插件包并加载，切回本页自动生效</span>
          <span class="extension-step-desc">
            下载后解压，在扩展页点击「加载已解压的扩展程序」选中解压出的文件夹（或直接把文件夹拖入扩展页），切回本页即自动缩放整个窗口。
          </span>
          <div class="extension-copy-row">
            <a
              :href="zipDownloadUrl"
              download="btw-window-extension.zip"
              class="btn-primary extension-download-link is-primary"
            >
              一键下载插件包 (.zip)
            </a>
          </div>
        </li>
      </ol>

      <p v-if="localExtensionDir" class="extension-shortcut-tip">
        免配置快捷方式：在本地也可直接双击仓库根目录 <code>一键启动游戏(含窗口插件).cmd</code>（或运行 <code>npm run play</code>），自动带插件启动浏览器。
      </p>

      <p v-if="notFoundHint" class="extension-hint" role="status">{{ notFoundHint }}</p>
    </div>

    <div class="dialog-actions extension-dialog-actions">
      <button type="button" class="extension-fallback-btn" @click="emit('openFallbackPopup')">
        暂不装插件，改开独立弹窗
      </button>
      <div class="extension-primary-actions">
        <button type="button" @click="closeModalDialog(dialogRef)">关闭</button>
        <button type="button" class="btn-primary" autofocus :disabled="checking" @click="handleRetry">
          {{ checking ? '正在检测...' : '已加载，立即缩放窗口' }}
        </button>
      </div>
    </div>
  </dialog>
</template>
