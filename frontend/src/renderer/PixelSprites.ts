import { PLAYER_SIZE } from '../utils/constants'
import type { CustomSpriteData, Point } from '../utils/types'
import { HERO_FRAMES, type HeroPose } from './HeroFrames'
export {
  BLUE_HERO_SPRITE,
  BUILTIN_HERO_PRESETS,
  DEFAULT_HERO_CONFIG,
  PINK_HERO_SPRITE,
  getDefaultHeroLabel,
  isBuiltinHeroId,
  resolveDefaultSprite,
} from './DefaultHeroSprite'

export { HERO_FRAMES, type HeroPose }

export const HERO_SPRITE_WIDTH = 20
export const HERO_SPRITE_HEIGHT = 24
/** In-game render height in world units. Kept close to PLAYER_SIZE so the chibi hero fits platforms and pickups. */
export const HERO_SPRITE_TARGET_HEIGHT = 32

export function getHeroSpriteGeometry(position: Point, sprite: CustomSpriteData | null) {
  const width = sprite?.width ?? HERO_SPRITE_WIDTH
  const height = sprite?.height ?? HERO_SPRITE_HEIGHT
  const scale = sprite?.imageUrl
    ? HERO_SPRITE_TARGET_HEIGHT / height
    : sprite
      ? Math.max(0.75, Math.min(2.2, HERO_SPRITE_TARGET_HEIGHT / height))
      : HERO_SPRITE_TARGET_HEIGHT / HERO_SPRITE_HEIGHT
  const w = width * scale
  const h = height * scale
  return {
    scale,
    bounds: { x: position.x + (PLAYER_SIZE - w) / 2, y: position.y + PLAYER_SIZE - h, w, h },
  }
}

export function getHeroWindowMinSize(sprite: CustomSpriteData | null): { width: number; height: number } {
  const { bounds } = getHeroSpriteGeometry({ x: 0, y: 0 }, sprite)
  return {
    width: Math.max(PLAYER_SIZE + 8, Math.ceil(bounds.w) + 6),
    height: Math.max(PLAYER_SIZE + 8, Math.ceil(bounds.h) + 6),
  }
}

export const HERO_PALETTE: Record<string, string> = {
  O: '#5c8ec3',
  B: '#80befb',
  K: '#000000',
  W: '#ffffff',
}

const KEY_PALETTE: Record<string, string> = {
  O: '#2a1806',
  G: '#ffd166',
  g: '#f59e0b',
  W: '#fffbeb',
}

export const KEY_SPRITE: readonly string[] = [
  '...OOOO...',
  '..OGWWGO..',
  '.OGWggWGO.',
  '.OGgOOgGO.',
  '..OGGGGO..',
  '...OggO...',
  '...OGGO...',
  '...OGGGO..',
  '...OGGO...',
  '...OGGGO..',
]

const spriteCanvasCache = new Map<string, HTMLCanvasElement>()

export function drawHeroSprite(
  context: CanvasRenderingContext2D,
  pose: HeroPose,
  x: number,
  y: number,
  pixelSize: number,
  facing: 1 | -1,
): void {
  drawSpriteGrid(context, HERO_FRAMES[pose], HERO_PALETTE, x, y, pixelSize, facing === -1)
}

export function drawKeySprite(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  pixelSize: number,
): void {
  drawSpriteGrid(context, KEY_SPRITE, KEY_PALETTE, x, y, pixelSize, false)
}

export function drawSpriteGrid(
  context: CanvasRenderingContext2D,
  rows: readonly string[],
  palette: Record<string, string>,
  originX: number,
  originY: number,
  pixelSize: number,
  flipX: boolean,
): void {
  const height = rows.length
  const width = rows[0]?.length ?? 0
  if (width === 0 || height === 0) return

  if (typeof document !== 'undefined') {
    const cached = getCachedSpriteCanvas(rows, palette, width, height)
    if (cached) {
      const drawW = Math.max(1, Math.round(width * pixelSize))
      const drawH = Math.max(1, Math.round(height * pixelSize))
      const dx = Math.round(originX)
      const dy = Math.round(originY)
      context.save()
      context.imageSmoothingEnabled = false
      if (flipX) {
        context.translate(dx + drawW, dy)
        context.scale(-1, 1)
        context.drawImage(cached, 0, 0, drawW, drawH)
      } else {
        context.drawImage(cached, dx, dy, drawW, drawH)
      }
      context.restore()
      return
    }
  }

  for (let row = 0; row < height; row += 1) {
    const line = rows[row]
    if (!line) continue
    const y0 = Math.round(originY + row * pixelSize)
    const y1 = Math.round(originY + (row + 1) * pixelSize)
    const cellH = Math.max(1, y1 - y0)
    let col = 0
    while (col < width) {
      const ch = line[flipX ? width - 1 - col : col]
      if (!ch || ch === '.') { col += 1; continue }
      let end = col + 1
      while (end < width && line[flipX ? width - 1 - end : end] === ch) end += 1
      const color = palette[ch]
      if (color) {
        const x0 = Math.round(originX + col * pixelSize)
        const x1 = Math.round(originX + end * pixelSize)
        context.fillStyle = color
        context.fillRect(x0, y0, Math.max(1, x1 - x0), cellH)
      }
      col = end
    }
  }
}

function getCachedSpriteCanvas(
  rows: readonly string[],
  palette: Record<string, string>,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  const key = `${rows.join('\n')}|${JSON.stringify(palette)}`
  const existing = spriteCanvasCache.get(key)
  if (existing) return existing
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  for (let y = 0; y < height; y += 1) {
    const line = rows[y]
    if (!line) continue
    for (let x = 0; x < width; x += 1) {
      const ch = line[x]
      if (!ch || ch === '.') continue
      const color = palette[ch]
      if (!color) continue
      ctx.fillStyle = color
      ctx.fillRect(x, y, 1, 1)
    }
  }
  if (spriteCanvasCache.size > 48) spriteCanvasCache.clear()
  spriteCanvasCache.set(key, canvas)
  return canvas
}
