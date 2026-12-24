import { findOpaqueBounds, stripSolidBackdrop } from './BackdropRemoval'
import type { LoadedImageBuffer } from './ImageLoader'
import type { CustomSpriteData } from '../utils/types'

const images = new Map<string, HTMLImageElement>()

export function loadChibiImage(url: string): HTMLImageElement {
  const cached = images.get(url)
  if (cached) return cached
  const image = new Image()
  image.src = url
  if (images.size >= 5) images.delete(images.keys().next().value!)
  images.set(url, image)
  return image
}

const MAX_SPRITE_DIMENSION = 256

export function createChibiSprite(buffer: LoadedImageBuffer, name: string): CustomSpriteData {
  const { width, height, data } = buffer
  stripSolidBackdrop(data, width, height, 35, 'edge')
  const bounds = findOpaqueBounds(data, width, height)
  if (!bounds) throw new Error('未识别到角色，请重新生成。')
  const cropW = bounds.maxX - bounds.minX + 1
  const cropH = bounds.maxY - bounds.minY + 1
  const sourceCanvas = document.createElement('canvas')
  sourceCanvas.width = cropW
  sourceCanvas.height = cropH
  const sourceCtx = sourceCanvas.getContext('2d')
  if (!sourceCtx) throw new Error('无法处理角色插画')
  const pixels = sourceCtx.createImageData(width, height)
  pixels.data.set(data)
  sourceCtx.putImageData(pixels, -bounds.minX, -bounds.minY)

  // Limit stored sprite size to 256px max side to preserve localStorage quota while staying sharp at the in-game display height.
  const longestSide = Math.max(cropW, cropH)
  const scale = longestSide > MAX_SPRITE_DIMENSION ? MAX_SPRITE_DIMENSION / longestSide : 1
  const targetW = Math.max(1, Math.round(cropW * scale))
  const targetH = Math.max(1, Math.round(cropH * scale))
  let outCanvas = sourceCanvas
  if (scale < 1) {
    outCanvas = document.createElement('canvas')
    outCanvas.width = targetW
    outCanvas.height = targetH
    const outCtx = outCanvas.getContext('2d')
    if (outCtx) {
      outCtx.imageSmoothingEnabled = true
      outCtx.imageSmoothingQuality = 'high'
      outCtx.drawImage(sourceCanvas, 0, 0, cropW, cropH, 0, 0, targetW, targetH)
    } else {
      outCanvas = sourceCanvas
    }
  }
  return {
    name, width: outCanvas.width, height: outCanvas.height,
    imageUrl: outCanvas.toDataURL('image/webp', 0.85), rows: [], palette: {},
  }
}
