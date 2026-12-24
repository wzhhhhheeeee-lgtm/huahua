<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { sameCharacter } from '../core/CharacterLibrary'
import { useCharacterWorkshop } from '../modules/useCharacterWorkshop'
import { useCropDrag } from '../modules/useCropDrag'
import { paintCustomPreview, paintDefaultPreview } from '../renderer/CharacterPreview'
import {
  BUILTIN_HERO_PRESETS,
  DEFAULT_HERO_CONFIG,
  getDefaultHeroLabel,
} from '../renderer/PixelSprites'
import { closeModalDialog, installDialogControls, openModalDialog } from '../utils/dialogHelper'
import type { BuiltinHeroId, CustomSpriteData, DefaultHeroConfig, SavedCharacter } from '../utils/types'
import DialogCloseButton from './DialogCloseButton.vue'

const props = defineProps<{
  open: boolean
  activeSprite: CustomSpriteData | null
  defaultHero: DefaultHeroConfig
  savedCharacters: SavedCharacter[]
  notice: { message: string; error?: boolean } | null
  authenticated?: boolean
}>()

const emit = defineEmits<{
  close: []
  applySprite: [sprite: CustomSpriteData | null]
  setDefaultHero: [config: DefaultHeroConfig, applyAndClose?: boolean]
  saveCharacter: [sprite: CustomSpriteData, auto?: boolean]
  removeCharacter: [id: string]
  openAccount: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const defaultPreviewRef = ref<HTMLCanvasElement | null>(null)
const customPreviewRef = ref<HTMLCanvasElement | null>(null)
const sourceImgRef = ref<HTMLImageElement | null>(null)
const pendingDeletion = ref<string | null>(null)
const QR_STORAGE_KEY = 'btw.paymentQr.v1'
const MAX_QR_BYTES = 2 * 1024 * 1024
const localPaymentQr = ref<string>(loadLocalPaymentQr())
const qrOpen = ref(false)
const qrError = ref('')
const pendingClearQr = ref(false)
const presetCanvasRefs = new Map<BuiltinHeroId, HTMLCanvasElement>()
const STYLE_CHIPS = ['黑白方块小猫', '极简像素风', '戴小礼帽', '酷炫墨镜'] as const
const workshop = useCharacterWorkshop({
  onGenerated: (sprite) => emit('saveCharacter', sprite, true),
})
const { visibleCropStyle, onCropPointerDown, onCropPointerMove, onCropPointerUp } = useCropDrag(
  sourceImgRef,
  workshop.cropRect,
  workshop.setCropRect,
)
let cleanupDialog: (() => void) | null = null

const defaultHeroLabel = computed(() => getDefaultHeroLabel(props.defaultHero))
const priceLabel = computed(() => workshop.billingInfo.value?.priceLabel ?? '¥0.50/次')
const requiresLogin = computed(() => Boolean(workshop.aiRequiresAuth.value && !props.authenticated))
const showBillingControls = computed(() => {
  const b = workshop.billingInfo.value
  return Boolean(b && (b.requireBalance || b.paymentQrUrl || b.canRedeem))
})
const insufficientBalance = computed(() => {
  const b = workshop.billingInfo.value
  return Boolean(b && b.requireBalance && b.balanceCents < b.priceCents)
})
const billingSummary = computed(() => {
  const b = workshop.billingInfo.value
  if (!b) return workshop.aiRequiresAuth.value ? '需登录账号后调用（密钥仅存服务端）' : '按成功生成记录用量'
  if (!showBillingControls.value) {
    return `已累计生成 ${b.generationCount} 次 · 需登录校验（未开启强制付费）`
  }
  const spent = `¥${(b.totalChargedCents / 100).toFixed(2)}`
  const base = `已生成 ${b.generationCount} 次 · 累计 ${spent}`
  if (b.requireBalance || b.balanceCents > 0) {
    return `${base} · 余额 ¥${(b.balanceCents / 100).toFixed(2)}`
  }
  return base
})
const previewSaved = computed(() => props.savedCharacters.some(
  character => sameCharacter(character.sprite, workshop.generatedSprite.value),
))
const previewDownload = computed(() => {
  const sprite = workshop.generatedSprite.value
  if (!sprite?.imageUrl) return null
  const extension = sprite.imageUrl.startsWith('data:image/webp;') ? 'webp' : 'png'
  return { url: sprite.imageUrl, name: `${sprite.name}.${extension}` }
})
const aiHint = computed(() => {
  if (workshop.aiAvailable.value === null) return '正在检查服务…'
  if (!workshop.aiAvailable.value) return '服务端暂未配置 API 密钥'
  if (requiresLogin.value) return '请先登录账号后再使用 AI 重绘（防未登录滥用额度）'
  if (insufficientBalance.value) return '余额不足，请先兑换或联系管理员充值'
  if (workshop.importing.value) return '正在读取参考图片…'
  if (!workshop.sourcePreviewUrl.value) return '上传参考图后即可调用 AI 生成建模'
  return showBillingControls.value
    ? `参考图已就绪 · 仅成功出图时扣费 ${priceLabel.value}`
    : '参考图已就绪 · 点击即可生成专属 Q 版角色'
})

function setPresetCanvasRef(id: BuiltinHeroId, el: unknown): void {
  if (el instanceof HTMLCanvasElement) presetCanvasRefs.set(id, el)
  else presetCanvasRefs.delete(id)
}

function paintPresetPreviews(): void {
  for (const preset of BUILTIN_HERO_PRESETS) {
    const canvas = presetCanvasRefs.get(preset.id)
    if (canvas) paintCustomPreview(canvas, preset.sprite)
  }
}

function isPresetSelected(id: BuiltinHeroId): boolean {
  return !props.activeSprite && props.defaultHero.kind === 'builtin' && props.defaultHero.id === id
}

function selectBuiltinPreset(id: BuiltinHeroId): void {
  emit('setDefaultHero', { kind: 'builtin', id }, false)
  emit('applySprite', null)
}

function loadLocalPaymentQr(): string {
  try {
    const raw = localStorage.getItem(QR_STORAGE_KEY) ?? ''
    return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(raw) ? raw : ''
  } catch {
    return ''
  }
}

const activePaymentQr = computed(() => workshop.billingInfo.value?.paymentQrUrl || localPaymentQr.value || '')

function onPaymentQrInput(event: Event): void {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  qrError.value = ''
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    qrError.value = '收款码仅支持 PNG / JPG / WebP 格式。'
    return
  }
  if (file.size > MAX_QR_BYTES) {
    qrError.value = '收款码图片请小于 2 MB。'
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const dataUrl = typeof reader.result === 'string' ? reader.result : ''
    if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)) {
      qrError.value = '读取收款码失败，请换一张图片重试。'
      return
    }
    localPaymentQr.value = dataUrl
    try {
      localStorage.setItem(QR_STORAGE_KEY, dataUrl)
    } catch {
      qrError.value = '已加载预览，但浏览器存储已满未能长期保存。'
    }
    qrOpen.value = true
  }
  reader.readAsDataURL(file)
}

function clearLocalPaymentQr(): void {
  localPaymentQr.value = ''
  qrError.value = ''
  pendingClearQr.value = false
  try {
    localStorage.removeItem(QR_STORAGE_KEY)
  } catch {
    // Ignore storage restrictions.
  }
}

function appendStyleChip(text: string): void {
  const cur = workshop.aiExtraPrompt.value.trim()
  if (cur.includes(text)) return
  workshop.aiExtraPrompt.value = cur ? `${cur}、${text}` : text
}

function onInputChange(event: Event): void {
  const input = event.target
  if (input instanceof HTMLInputElement) {
    void workshop.handleFile(input.files?.[0])
    input.value = ''
  }
}

function onDrop(event: DragEvent): void {
  workshop.dragging.value = false
  void workshop.handleFile(event.dataTransfer?.files?.[0])
}

function useDefaultHero(): void {
  emit('applySprite', null)
  void closeModalDialog(dialogRef.value)
}

function setGeneratedAsDefault(): void {
  const sprite = workshop.generatedSprite.value
  if (!sprite) return
  emit('setDefaultHero', { kind: 'custom', sprite }, true)
}

function saveGenerated(): void {
  const sprite = workshop.generatedSprite.value
  if (sprite) emit('saveCharacter', sprite, false)
}

function isDefaultCharacter(sprite: CustomSpriteData): boolean {
  return props.defaultHero.kind === 'custom' && sameCharacter(sprite, props.defaultHero.sprite)
}

function confirmDeletion(character: SavedCharacter): void {
  emit('removeCharacter', character.id)
}

function applyGenerated(): void {
  if (!workshop.generatedSprite.value) return
  emit('applySprite', workshop.generatedSprite.value)
  void closeModalDialog(dialogRef.value)
}

watch(() => props.open, (isOpen) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (isOpen) {
    pendingDeletion.value = null
    pendingClearQr.value = false
    if (!workshop.sourcePreviewUrl.value) workshop.generatedSprite.value = props.activeSprite
    void workshop.refreshAiAvailability()
    openModalDialog(dialog)
    requestAnimationFrame(() => {
      paintPresetPreviews()
      paintDefaultPreview(defaultPreviewRef.value, props.defaultHero)
      paintCustomPreview(customPreviewRef.value, workshop.generatedSprite.value)
    })
  } else {
    void closeModalDialog(dialog)
  }
}, { flush: 'post' })

watch(() => props.defaultHero, (nextDefault) => {
  if (!props.open) return
  requestAnimationFrame(() => {
    paintDefaultPreview(defaultPreviewRef.value, nextDefault)
  })
}, { deep: true, flush: 'post' })

watch(workshop.generatedSprite, sprite => paintCustomPreview(customPreviewRef.value, sprite), { flush: 'post' })

watch(() => props.savedCharacters, (characters, previous) => {
  const removed = previous.find(character => character.id === pendingDeletion.value)
  if (!removed || characters.some(character => character.id === removed.id)) return
  pendingDeletion.value = null
  if (sameCharacter(removed.sprite, workshop.generatedSprite.value)) {
    workshop.generatedSprite.value = null
    workshop.aiStatusMsg.value = ''
  }
})

onMounted(() => {
  cleanupDialog = installDialogControls(dialogRef.value, true)
})
onBeforeUnmount(() => { cleanupDialog?.() })

function onDialogClose(event: Event): void {
  const dialog = event.target
  if (dialog instanceof HTMLDialogElement) dialog.returnValue = ''
  emit('close')
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="game-dialog character-dialog"
    closedby="any"
    aria-labelledby="character-dialog-title"
    @close="onDialogClose"
  >
    <div class="dialog-header">
      <span class="dialog-icon dialog-icon-sky" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20">
          <rect x="5" y="3" width="10" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6" />
          <path d="M4 17c1-3 3-4.2 6-4.2s5 1.2 6 4.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </span>
      <h1 id="character-dialog-title">角色建模工坊</h1>
      <DialogCloseButton label="关闭角色工坊" @click="closeModalDialog(dialogRef)" />
    </div>

    <div class="dialog-scroll-body">
    <section class="char-preset-section" aria-label="选择内置人物建模">
      <div class="char-section-head">
        <h2>选择人物建模</h2>
        <span>点击立即切换并设为默认</span>
      </div>
      <div class="char-preset-grid" role="group" aria-label="内置人物建模列表">
        <button
          v-for="preset in BUILTIN_HERO_PRESETS"
          :key="preset.id"
          type="button"
          class="char-preset-card"
          :aria-pressed="isPresetSelected(preset.id)"
          @click="selectBuiltinPreset(preset.id)"
        >
          <span class="char-preset-stage">
            <canvas
              :ref="(el) => setPresetCanvasRef(preset.id, el)"
              width="96"
              height="96"
              :class="preset.sprite.imageUrl ? 'chibi-preview-canvas' : 'pixel-preview-canvas'"
              :aria-label="`${preset.label} 预览`"
            />
          </span>
          <strong>{{ preset.label }}</strong>
          <small>{{ isPresetSelected(preset.id) ? '当前使用中' : preset.tag }}</small>
        </button>
      </div>
    </section>

    <p class="char-desc">上传参考图（可框选局部），使用服务端已配置的 AI API 生成专属角色建模；密钥仅保存于服务端，不暴露给前端。</p>

    <div
      class="char-dropzone"
      :class="{ 'is-dragover': workshop.dragging.value }"
      @dragover.prevent="workshop.dragging.value = true"
      @dragleave.prevent="workshop.dragging.value = false"
      @drop.prevent="onDrop"
    >
      <div class="char-file-info">
        <span class="dialog-icon dialog-icon-sky" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="18" height="18">
            <rect x="3" y="4" width="14" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6" />
            <path d="M6 13l2.5-2.5L11 13l2.5-3 3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </span>
        <div class="char-file-meta">
          <label class="char-file-label" for="char-file-input">
            {{ workshop.sourceFileName.value ? `已载入：${workshop.sourceFileName.value}` : '拖拽图片到此处，或点击右侧选择文件' }}
          </label>
          <span class="char-file-sub">支持 PNG · JPG · WebP · GIF</span>
        </div>
      </div>
      <input
        id="char-file-input"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        class="char-file-input"
        @change="onInputChange"
      />
    </div>

    <section class="char-ai-panel" aria-label="AI 生成角色建模">
      <div class="char-ai-bar">
        <div class="char-ai-info">
          <div class="char-ai-title-row">
            <span class="char-ai-title">AI 上传图生成建模</span>
            <span v-if="showBillingControls" class="char-price-pill">{{ priceLabel }}</span>
          </div>
          <span class="char-ai-hint">{{ aiHint }}</span>
          <span class="char-billing-meta">{{ billingSummary }}</span>
        </div>
        <button v-if="workshop.aiAvailable.value === false" type="button" class="mini-tool-btn char-ai-btn"
          @click="workshop.refreshAiAvailability">重新检查</button>
        <button v-else-if="requiresLogin" type="button" class="mini-tool-btn char-ai-btn"
          @click="emit('openAccount')">去登录</button>
        <button
          v-else
          type="button"
          class="mini-tool-btn char-ai-btn"
          :disabled="!workshop.aiAvailable.value || !workshop.sourcePreviewUrl.value || insufficientBalance || workshop.aiRedrawing.value || workshop.importing.value"
          @click="workshop.redrawWithAi"
        >
          {{ workshop.aiRedrawing.value ? '正在生成…' : insufficientBalance ? '额度不足' : showBillingControls ? `生成建模（${priceLabel}）` : '生成建模' }}
        </button>
      </div>

      <template v-if="showBillingControls">
      <div class="char-qr-toolbar">
        <button type="button" class="mini-tool-btn" @click="qrOpen = !qrOpen">
          {{ qrOpen ? '收起收款码' : `扫码付 ${priceLabel}` }}
        </button>
        <label v-if="!workshop.billingInfo.value?.paymentQrUrl" class="mini-tool-btn char-qr-upload">
          {{ localPaymentQr ? '更换收款码' : '上传收款码' }}
          <input type="file" accept="image/png,image/jpeg,image/webp" class="visually-hidden" @change="onPaymentQrInput" />
        </label>
        <button
          v-if="!workshop.billingInfo.value?.paymentQrUrl && localPaymentQr && !pendingClearQr"
          type="button"
          class="mini-tool-btn char-delete"
          @click="pendingClearQr = true"
        >
          清除
        </button>
        <template v-else-if="!workshop.billingInfo.value?.paymentQrUrl && localPaymentQr && pendingClearQr">
          <button type="button" class="mini-tool-btn" @click="pendingClearQr = false">取消</button>
          <button type="button" class="mini-tool-btn char-delete" @click="clearLocalPaymentQr">确认清除</button>
        </template>
      </div>

      <p v-if="qrError" class="char-error" role="alert">{{ qrError }}</p>

      <div v-if="qrOpen" class="char-qr-panel">
        <img v-if="activePaymentQr" :src="activePaymentQr" alt="收款码" class="char-qr-img" />
        <div v-else class="char-qr-empty">
          <p>尚未设置收款码</p>
          <span>可点击上方「上传收款码」本地预览，或将图片保存为 <code>frontend/public/payment-qr.png</code> 并配置 <code>AI_REDRAW_PAYMENT_QR_URL=/payment-qr.png</code>。</span>
        </div>
        <p class="char-qr-note">个人收款码不支持自动回调；扫码付 {{ priceLabel }} 后，请输入管理员发放的兑换码激活额度。正式部署请用环境变量锁定收款码，防止访客本地替换。</p>
      </div>

      <div v-if="workshop.billingInfo.value?.canRedeem" class="char-redeem-row">
        <input
          v-model="workshop.redeemCode.value"
          type="text"
          maxlength="64"
          placeholder="输入兑换码充值额度"
          :disabled="workshop.redeeming.value"
        />
        <button
          type="button"
          class="mini-tool-btn"
          :disabled="workshop.redeeming.value || !workshop.redeemCode.value.trim()"
          @click="workshop.redeemCodeSubmit"
        >
          {{ workshop.redeeming.value ? '兑换中…' : '兑换' }}
        </button>
      </div>
      </template>

      <div v-if="workshop.aiAvailable.value && workshop.sourcePreviewUrl.value" class="char-ai-extra">
        <label class="char-ai-field">
          <span>补充要求（可选）</span>
          <input
            v-model="workshop.aiExtraPrompt.value"
            :disabled="workshop.aiRedrawing.value"
            type="text"
            maxlength="500"
            placeholder="如：黑白方块小猫、戴小礼帽"
          />
        </label>
        <div class="char-style-chips" role="group" aria-label="快捷风格标签">
          <button
            v-for="chip in STYLE_CHIPS"
            :key="chip"
            type="button"
            class="mini-tool-btn"
            :disabled="workshop.aiRedrawing.value"
            @click="appendStyleChip(chip)"
          >
            + {{ chip }}
          </button>
        </div>
      </div>
    </section>

    <p v-if="workshop.errorMsg.value" class="char-error" role="alert">{{ workshop.errorMsg.value }}</p>
    <p v-if="workshop.aiStatusMsg.value" class="char-status" role="status">{{ workshop.aiStatusMsg.value }}</p>

    <div class="char-compare">
      <div class="char-card">
        <span class="char-card-label">默认 · {{ defaultHeroLabel }}</span>
        <div class="char-stage">
          <canvas
            ref="defaultPreviewRef"
            width="192"
            height="192"
            class="chibi-preview-canvas"
            :aria-label="`默认角色 ${defaultHeroLabel} 预览`"
          />
        </div>
        <div v-if="defaultHero.kind === 'custom'" class="char-brush-row">
          <button type="button" class="mini-tool-btn" @click="emit('setDefaultHero', DEFAULT_HERO_CONFIG, true)">
            恢复内置默认
          </button>
        </div>
      </div>
      <div v-if="workshop.sourcePreviewUrl.value" class="char-card">
        <span class="char-card-label">
          参考图（可框选）
        </span>
        <div class="char-stage">
          <div
            class="char-crop-surface"
            @pointerdown="!workshop.aiRedrawing.value && !workshop.importing.value && onCropPointerDown($event)"
            @pointermove="onCropPointerMove"
            @pointerup="onCropPointerUp"
            @pointercancel="onCropPointerUp"
          >
            <img
              ref="sourceImgRef"
              :src="workshop.sourcePreviewUrl.value"
              :alt="workshop.sourceFileName.value"
              draggable="false"
              class="char-source-img"
            />
            <div v-if="visibleCropStyle" class="char-crop-box" :style="visibleCropStyle" />
          </div>
        </div>
        <div class="char-brush-row">
          <button
            v-if="workshop.cropRect.value"
            type="button"
            class="mini-tool-btn"
            :disabled="workshop.aiRedrawing.value || workshop.importing.value"
            @click="workshop.setCropRect(null)"
          >
            重置选区
          </button>
          <span v-else-if="!workshop.cropRect.value" class="char-crop-hint">拖拽框选局部</span>
        </div>
      </div>
      <div class="char-card char-card-highlight">
        <span class="char-card-label">
          角色预览
        </span>
        <div class="char-stage">
          <canvas
            v-show="workshop.generatedSprite.value"
            ref="customPreviewRef"
            width="192"
            height="192"
            class="chibi-preview-canvas"
            aria-label="角色效果预览"
          />
          <div v-if="!workshop.generatedSprite.value" class="char-empty-box">
            <span class="char-empty-hint">生成后在这里预览</span>
          </div>
        </div>
        <a v-if="previewDownload" class="char-download" :href="previewDownload.url" :download="previewDownload.name">
          下载图片
        </a>
      </div>
    </div>

    <section class="char-library" aria-labelledby="char-library-title">
      <h2 id="char-library-title">角色库</h2>
      <p v-if="!savedCharacters.length" class="char-library-empty">保存生成的角色后，可在这里应用、设为默认或删除。</p>
      <ul v-else class="char-library-list">
        <li v-for="character in savedCharacters" :key="character.id" class="char-library-item">
          <div class="char-library-entry">
            <img v-if="character.sprite.imageUrl" :src="character.sprite.imageUrl" alt="" loading="lazy" />
            <div class="char-library-name">
              <span>{{ character.sprite.name }}</span>
              <span v-if="isDefaultCharacter(character.sprite)" class="char-library-default">当前默认</span>
            </div>
            <div v-if="pendingDeletion !== character.id" class="char-library-actions">
              <button type="button" class="mini-tool-btn" @click="emit('applySprite', character.sprite)">应用</button>
              <button
                v-if="!isDefaultCharacter(character.sprite)"
                type="button"
                class="mini-tool-btn"
                @click="emit('setDefaultHero', { kind: 'custom', sprite: character.sprite }, true)"
              >设为默认</button>
              <button
                type="button"
                class="mini-tool-btn char-delete"
                :aria-label="`删除 ${character.sprite.name}`"
                @click="pendingDeletion = character.id"
              >删除</button>
            </div>
          </div>
          <div v-if="pendingDeletion === character.id" class="char-library-confirm">
            <span>{{ isDefaultCharacter(character.sprite) ? '删除后，默认角色会恢复为小蓝。' : '确认从角色库删除？' }}</span>
            <button type="button" class="mini-tool-btn" @click="pendingDeletion = null">取消</button>
            <button type="button" class="mini-tool-btn char-delete" @click="confirmDeletion(character)">确认删除</button>
          </div>
        </li>
      </ul>
    </section>
    </div>

    <p v-if="notice" :class="notice.error ? 'char-error' : 'char-status'" :role="notice.error ? 'alert' : 'status'">
      {{ notice.message }}
    </p>
    <div class="dialog-actions">
      <button type="button" @click="useDefaultHero">使用默认角色</button>
      <button type="button" :disabled="!workshop.generatedSprite.value || previewSaved" @click="saveGenerated">
        {{ previewSaved ? '已保存' : '保存到角色库' }}
      </button>
      <button
        type="button"
        :disabled="!workshop.generatedSprite.value"
        title="将预览角色保存为默认主角并应用"
        @click="setGeneratedAsDefault"
      >
        设为默认角色
      </button>
      <button type="button" class="btn-primary" :disabled="!workshop.generatedSprite.value" @click="applyGenerated">应用角色</button>
    </div>
  </dialog>
</template>
