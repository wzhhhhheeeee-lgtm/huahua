import { loadChibiImage } from './ChibiImage'
import {
  DEFAULT_HERO_CONFIG,
  drawSpriteGrid,
  resolveDefaultSprite,
} from './PixelSprites'
import type { CustomSpriteData, DefaultHeroConfig } from '../utils/types'

export function fitSpriteInCanvas(
  canvas: HTMLCanvasElement,
  spriteWidth: number,
  spriteHeight: number,
): { x: number; y: number; pixelSize: number } {
  const pixelSize = Math.max(
    1,
    Math.floor(Math.min(canvas.width / spriteWidth, canvas.height / spriteHeight)),
  )
  return {
    x: Math.floor((canvas.width - spriteWidth * pixelSize) / 2),
    y: Math.floor((canvas.height - spriteHeight * pixelSize) / 2),
    pixelSize,
  }
}

export function paintDefaultPreview(
  canvas: HTMLCanvasElement | null,
  defaultHero: DefaultHeroConfig = DEFAULT_HERO_CONFIG,
): void {
  paintCustomPreview(canvas, resolveDefaultSprite(defaultHero))
}

const previewImages = new WeakMap<HTMLCanvasElement, string>()

export function paintCustomPreview(
  canvas: HTMLCanvasElement | null,
  sprite: CustomSpriteData | null,
): void {
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  previewImages.delete(canvas)
  if (!sprite) return
  if (sprite.imageUrl) {
    const url = sprite.imageUrl
    const image = loadChibiImage(url)
    previewImages.set(canvas, url)
    const paint = () => {
      if (previewImages.get(canvas) !== url || !image.naturalWidth) return
      const scale = Math.min(canvas.width / sprite.width, canvas.height / sprite.height)
      const w = sprite.width * scale
      const h = sprite.height * scale
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
    }
    if (image.complete) paint()
    else image.addEventListener('load', paint, { once: true })
    return
  }
  ctx.imageSmoothingEnabled = false
  const fit = fitSpriteInCanvas(canvas, sprite.width, sprite.height)
  drawSpriteGrid(ctx, sprite.rows, sprite.palette, fit.x, fit.y, fit.pixelSize, false)
}

export function canvasClickToSpriteCell(
  canvas: HTMLCanvasElement,
  sprite: CustomSpriteData,
  clientX: number,
  clientY: number,
): { gx: number; gy: number } | null {
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const cx = ((clientX - rect.left) / rect.width) * canvas.width
  const cy = ((clientY - rect.top) / rect.height) * canvas.height
  const fit = fitSpriteInCanvas(canvas, sprite.width, sprite.height)
  const gx = Math.floor((cx - fit.x) / fit.pixelSize)
  const gy = Math.floor((cy - fit.y) / fit.pixelSize)
  if (gx < 0 || gx >= sprite.width || gy < 0 || gy >= sprite.height) return null
  return { gx, gy }
}
