import { sliceCropRegion, type NormalizedCropRect } from './PixelPreprocess'

export interface AiBillingInfo {
  priceCents: number
  priceLabel: string
  requireBalance: boolean
  balanceCents: number
  totalChargedCents: number
  generationCount: number
  canRedeem: boolean
  paymentQrUrl?: string | null
  history: { id: string; timestamp: number; priceCents: number; label: string }[]
}

export interface AiRedrawEnvStatus {
  available: boolean
  requiresToken: boolean
  requiresAuth: boolean
}

export async function fetchAiRedrawStatus(): Promise<AiRedrawEnvStatus> {
  try {
    const response = await fetch('/api/pixel-redraw/env', { signal: AbortSignal.timeout(5000) })
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
      return { available: false, requiresToken: false, requiresAuth: false }
    }
    const data = await response.json() as Partial<AiRedrawEnvStatus>
    return {
      available: data.available === true,
      requiresToken: data.requiresToken === true,
      requiresAuth: data.requiresAuth === true,
    }
  } catch {
    return { available: false, requiresToken: false, requiresAuth: false }
  }
}

export async function fetchAiRedrawAvailability(): Promise<boolean> {
  return (await fetchAiRedrawStatus()).available
}

export async function fetchAiBillingInfo(): Promise<AiBillingInfo | null> {
  try {
    const response = await fetch('/api/pixel-redraw/billing', { signal: AbortSignal.timeout(5000) })
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return null
    return await response.json() as AiBillingInfo
  } catch {
    return null
  }
}

export async function redeemAiBillingCode(code: string): Promise<AiBillingInfo> {
  const response = await fetch('/api/pixel-redraw/billing/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: code.trim() }),
    signal: AbortSignal.timeout(8000),
  })
  const data = await response.json().catch(() => null) as (AiBillingInfo & { addedCents?: number; error?: { message?: string } }) | null
  if (!response.ok || !data || data.error) {
    throw new Error(data?.error?.message || `兑换失败（HTTP ${response.status}）`)
  }
  return data
}

export async function encodeReferenceBufferToPngBase64(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  crop: NormalizedCropRect | null,
  maxDim = 512,
): Promise<string> {
  const sliced = sliceCropRegion(rgba, width, height, crop)
  const scale = Math.min(1, maxDim / Math.max(sliced.width, sliced.height))
  const outW = Math.max(1, Math.round(sliced.width * scale))
  const outH = Math.max(1, Math.round(sliced.height * scale))

  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = sliced.width
  srcCanvas.height = sliced.height
  const srcCtx = srcCanvas.getContext('2d')
  if (!srcCtx) throw new Error('无法创建参考图编码画布')
  const imgData = srcCtx.createImageData(sliced.width, sliced.height)
  imgData.data.set(sliced.data)
  srcCtx.putImageData(imgData, 0, 0)

  const outCanvas = document.createElement('canvas')
  outCanvas.width = outW
  outCanvas.height = outH
  const outCtx = outCanvas.getContext('2d')
  if (!outCtx) throw new Error('无法创建输出编码画布')
  outCtx.fillStyle = '#ffffff'
  outCtx.fillRect(0, 0, outW, outH)
  outCtx.imageSmoothingEnabled = true
  outCtx.imageSmoothingQuality = 'high'
  outCtx.drawImage(srcCanvas, 0, 0, outW, outH)

  const dataUrl = outCanvas.toDataURL('image/png')
  return dataUrl.split(',')[1] ?? ''
}

export async function redrawCharacterWithAi(options: {
  rgba: Uint8ClampedArray
  width: number
  height: number
  crop: NormalizedCropRect | null
  extraPrompt: string
  fileName: string
}): Promise<File> {
  const referenceImage = await encodeReferenceBufferToPngBase64(
    options.rgba,
    options.width,
    options.height,
    options.crop,
  )
  const deadline = AbortSignal.timeout(250_000)
  let errorMessage: string
  try {
    const response = await fetch('/api/pixel-redraw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceImage, extraPrompt: options.extraPrompt.trim() }),
      signal: deadline,
    })
    const type = response.headers.get('content-type') ?? ''
    if (response.ok && type.startsWith('image/')) {
      const image = await response.blob()
      if (image.size) return new File([image], `${options.fileName || 'character'}-ai-chibi`, { type: image.type })
    }
    const error = type.includes('application/json')
      ? await response.json().catch(() => null) as { error?: { message?: string } } | null
      : null
    errorMessage = error?.error?.message || (response.ok
      ? '游戏服务未返回可用的图片。'
      : `游戏服务响应异常（HTTP ${response.status}），请重试。`)
  } catch (cause) {
    const message = deadline.aborted ? '等待游戏服务响应超时，可以保持参考图和要求不变再试。'
      : '浏览器与本地游戏服务的连接中断，请确认游戏服务仍在运行后重试。'
    throw new Error(message, { cause })
  }
  throw new Error(errorMessage)
}
