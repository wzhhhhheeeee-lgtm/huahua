import { onBeforeUnmount, ref } from 'vue'
import {
  fetchAiBillingInfo,
  fetchAiRedrawStatus,
  redrawCharacterWithAi,
  redeemAiBillingCode,
  type AiBillingInfo,
} from '../renderer/AiPixelRedraw'
import { createChibiSprite } from '../renderer/ChibiImage'
import { loadImageFileToRgba, type LoadedImageBuffer } from '../renderer/ImageLoader'
import type { NormalizedCropRect } from '../renderer/PixelPreprocess'
import type { CustomSpriteData } from '../utils/types'

export interface CharacterWorkshopOptions {
  onGenerated?: (sprite: CustomSpriteData) => void
}

export function useCharacterWorkshop(options: CharacterWorkshopOptions = {}) {
  const cropRect = ref<NormalizedCropRect | null>(null)
  const dragging = ref(false)
  const errorMsg = ref('')
  const aiStatusMsg = ref('')
  const sourcePreviewUrl = ref('')
  const sourceFileName = ref('')
  const generatedSprite = ref<CustomSpriteData | null>(null)
  const aiAvailable = ref<boolean | null>(null)
  const aiRequiresAuth = ref(false)
  const billingInfo = ref<AiBillingInfo | null>(null)
  const redeemCode = ref('')
  const redeeming = ref(false)
  const aiExtraPrompt = ref('')
  const aiRedrawing = ref(false)
  const importing = ref(false)
  let reference: LoadedImageBuffer | null = null
  let revision = 0

  async function handleFile(file: File | undefined): Promise<void> {
    if (!file) return
    const id = ++revision
    errorMsg.value = ''
    aiStatusMsg.value = ''
    aiRedrawing.value = false
    importing.value = true
    try {
      const next = await loadImageFileToRgba(file, 512)
      if (id !== revision) {
        URL.revokeObjectURL(next.previewUrl)
        return
      }
      if (reference) URL.revokeObjectURL(reference.previewUrl)
      reference = next
      cropRect.value = null
      generatedSprite.value = null
      sourcePreviewUrl.value = next.previewUrl
      sourceFileName.value = file.name.replace(/\.[^.]+$/, '') || '自定义角色'
    } catch (error) {
      if (id === revision) errorMsg.value = error instanceof Error ? error.message : '无法读取图片'
    } finally {
      if (id === revision) importing.value = false
    }
  }

  async function refreshAiAvailability(): Promise<void> {
    aiAvailable.value = null
    const [status, billing] = await Promise.all([
      fetchAiRedrawStatus(),
      fetchAiBillingInfo(),
    ])
    aiAvailable.value = status.available
    aiRequiresAuth.value = status.requiresAuth
    billingInfo.value = billing
  }

  async function redeemCodeSubmit(): Promise<void> {
    if (!redeemCode.value.trim() || redeeming.value) return
    redeeming.value = true
    errorMsg.value = ''
    try {
      const updated = await redeemAiBillingCode(redeemCode.value)
      billingInfo.value = updated
      redeemCode.value = ''
      aiStatusMsg.value = `兑换成功！当前余额 ¥${(updated.balanceCents / 100).toFixed(2)}`
    } catch (error) {
      errorMsg.value = error instanceof Error ? error.message : '兑换失败，请检查兑换码。'
    } finally {
      redeeming.value = false
    }
  }

  async function redrawWithAi(): Promise<void> {
    if (!reference || !aiAvailable.value || aiRedrawing.value || importing.value) return
    const id = revision
    aiRedrawing.value = true
    errorMsg.value = ''
    aiStatusMsg.value = '正在绘制 Q 版小人…'
    try {
      const file = await redrawCharacterWithAi({
        rgba: reference.data, width: reference.width, height: reference.height,
        crop: cropRect.value, extraPrompt: aiExtraPrompt.value, fileName: sourceFileName.value,
      })
      if (id !== revision) return
      const result = await loadImageFileToRgba(file, 512)
      try {
        if (id !== revision) return
        const sprite = createChibiSprite(result, sourceFileName.value)
        generatedSprite.value = sprite
        const updatedBilling = await fetchAiBillingInfo()
        if (updatedBilling) billingInfo.value = updatedBilling
        const costText = updatedBilling && (updatedBilling.requireBalance || updatedBilling.paymentQrUrl)
          ? `（本次计费 ${updatedBilling.priceLabel}）`
          : ''
        options.onGenerated?.(sprite)
        aiStatusMsg.value = `绘制完成${costText}。`
      } finally {
        URL.revokeObjectURL(result.previewUrl)
      }
    } catch (error) {
      if (id === revision) {
        errorMsg.value = error instanceof Error ? error.message : '生成失败，请重试。'
        aiStatusMsg.value = generatedSprite.value ? '本次重绘失败，仍可使用上一次的预览。' : ''
      }
    } finally {
      if (id === revision) aiRedrawing.value = false
    }
  }

  function setCropRect(rect: NormalizedCropRect | null): void {
    if (!aiRedrawing.value && !importing.value) cropRect.value = rect
  }

  onBeforeUnmount(() => {
    revision++
    if (reference) URL.revokeObjectURL(reference.previewUrl)
  })
  return {
    cropRect, dragging, errorMsg, aiStatusMsg, sourcePreviewUrl, sourceFileName, generatedSprite,
    aiAvailable, aiRequiresAuth, billingInfo, redeemCode, redeeming, aiExtraPrompt, aiRedrawing, importing,
    handleFile, refreshAiAvailability, redeemCodeSubmit, redrawWithAi, setCropRect,
  }
}
