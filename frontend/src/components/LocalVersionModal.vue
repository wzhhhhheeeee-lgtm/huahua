<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { closeModalDialog, installDialogControls, openModalDialog } from '../utils/dialogHelper'
import DialogCloseButton from './DialogCloseButton.vue'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
let cleanupDialog: (() => void) | null = null

function syncDialog(open: boolean): void {
  if (open) openModalDialog(dialogRef.value)
  else void closeModalDialog(dialogRef.value)
}

watch(() => props.open, syncDialog, { flush: 'post' })

onMounted(() => { cleanupDialog = installDialogControls(dialogRef.value, true) })
onBeforeUnmount(() => { cleanupDialog?.() })

function handleDialogClose(event: Event): void {
  const dialog = event.target
  if (dialog instanceof HTMLDialogElement) dialog.returnValue = ''
  emit('close')
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="game-dialog local-version-dialog"
    closedby="any"
    aria-labelledby="local-version-title"
    @close="handleDialogClose"
  >
    <div class="dialog-header">
      <span class="dialog-icon dialog-icon-sky" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M10 7v4m0 0L8.2 9.2M10 11l1.8-1.8M6 17h8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
      <h1 id="local-version-title">下载 Windows 本地版</h1>
      <DialogCloseButton label="关闭本地版说明" @click="closeModalDialog(dialogRef)" />
    </div>

    <div class="dialog-scroll-body">
      <p>在线预览无法访问你的桌面，也不能启动本机程序。要在真实 Windows 桌面上使用「窗外模式」，请下载本地版：</p>

      <ol class="local-version-steps">
        <li><strong>下载并完整解压</strong> <code>BreakTheWindow-Windows.zip</code>。</li>
        <li>双击 <code>启动游戏.cmd</code>，等待浏览器自动打开游戏。</li>
        <li>点顶栏 <strong>「窗外模式」</strong>，就可以抱起桌面软件、文件或文件夹，走到回收站旁按 <kbd>F</kbd> 删除。</li>
      </ol>

      <p class="local-version-note">
        压缩包约 36 MB，内含 Node 运行时，不需要安装 Node.js；需要 Windows 10/11、Edge 或 Chrome、.NET Framework 4.x（系统自带）。
        关闭浏览器窗口后，本地服务会自动退出。
      </p>
    </div>

    <div class="dialog-actions">
      <a class="local-version-download" href="/downloads/BreakTheWindow-Windows.zip" download>下载 Windows 本地版</a>
      <button type="button" @click="closeModalDialog(dialogRef)">稍后再说</button>
    </div>
  </dialog>
</template>
