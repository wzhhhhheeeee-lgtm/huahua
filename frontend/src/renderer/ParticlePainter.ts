import type { CoordinateMapper } from '../core/CoordinateMapper'
import { PULSE_DURATION_MS, type ParticleSystem, type ParticleType } from './ParticleSystem'
import { resolveVfxUrl } from './VfxTextures'

type Texture =
  | 'circle_05'
  | 'light_01'
  | 'smoke_04'
  | 'spark_04'
  | 'flame_01'
  | 'star_01'
  | 'flare_01'
  | 'spark_05'

const textures = new Map<Texture, HTMLImageElement>()
const tints = new Map<string, HTMLCanvasElement>()

const styles: Record<ParticleType, { texture: Texture; color: string; size: number }> = {
  stitch: { texture: 'spark_04', color: '#52ffd0', size: 11 },
  splash: { texture: 'spark_04', color: '#85d9ff', size: 10 },
  xray: { texture: 'spark_04', color: '#9ee8ff', size: 9 },
  fountain: { texture: 'spark_05', color: '#d9f7ff', size: 11 },
  portal: { texture: 'spark_04', color: '#ffe6a0', size: 16 },
  fail: { texture: 'spark_04', color: '#fb7185', size: 9 },
  key: { texture: 'spark_04', color: '#ffd166', size: 13 },
  dust: { texture: 'smoke_04', color: '#cbd5e1', size: 13 },
  shard: { texture: 'star_01', color: '#ffd166', size: 13 },
  flame: { texture: 'flame_01', color: '#ffb35c', size: 16 },
  wind: { texture: 'spark_05', color: '#9be8ff', size: 12 },
  seam: { texture: 'spark_05', color: '#6dffc4', size: 11 },
  steam: { texture: 'smoke_04', color: '#cfeefc', size: 20 },
  bubble: { texture: 'circle_05', color: '#c9f3ff', size: 8 },
}

export function drawEffectTexture(
  context: CanvasRenderingContext2D,
  texture: Texture,
  color: string,
  x: number,
  y: number,
  size: number,
): boolean {
  const key = `${texture}:${color}`
  let tinted = tints.get(key)
  if (!tinted) {
    let image = textures.get(texture)
    if (!image) {
      image = new Image()
      image.src = resolveVfxUrl(texture)
      textures.set(texture, image)
    }
    if (!image.complete || !image.naturalWidth) return false
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const paint = canvas.getContext('2d')
    if (!paint) return false
    paint.drawImage(image, 0, 0, canvas.width, canvas.height)
    paint.globalCompositeOperation = 'source-in'
    paint.fillStyle = color
    paint.fillRect(0, 0, canvas.width, canvas.height)
    tints.set(key, canvas)
    tinted = canvas
  }
  context.drawImage(tinted, x - size / 2, y - size / 2, size, size)
  return true
}

export function renderParticles(
  context: CanvasRenderingContext2D,
  particles: ParticleSystem,
  mapper: CoordinateMapper,
): void {
  context.save()
  context.imageSmoothingEnabled = true
  for (const pulse of particles.getPulses()) {
    const progress = 1 - pulse.life / PULSE_DURATION_MS
    const size = pulse.diameter * (0.22 + 0.78 * progress)
    if (!isEffectVisible(mapper, pulse.x, pulse.y, size)) continue
    const point = mapper.worldToCanvas(pulse)
    const diameter = size * mapper.scale
    const color = styles[pulse.type].color
    context.globalAlpha = (1 - progress) * 0.85
    if (!drawEffectTexture(context, 'circle_05', color, point.x, point.y, diameter)) {
      context.strokeStyle = color
      context.lineWidth = Math.max(1, mapper.scale * 2)
      context.beginPath()
      context.arc(point.x, point.y, diameter / 2, 0, Math.PI * 2)
      context.stroke()
    }
  }
  for (const particle of particles.getItems()) {
    const { texture, color, size } = styles[particle.type]
    if (!isEffectVisible(mapper, particle.x, particle.y, size)) continue
    const point = mapper.worldToCanvas(particle)
    const baseAlpha = particle.type === 'dust' ? 0.55 : particle.type === 'steam' ? 0.42 : 0.9
    context.globalAlpha = Math.min(1, particle.life / 250) * baseAlpha
    if (!drawEffectTexture(context, texture, color, point.x, point.y, size * mapper.scale)) {
      const dot = Math.max(1, 3 * mapper.scale)
      context.fillStyle = color
      context.fillRect(point.x - dot / 2, point.y - dot / 2, dot, dot)
    }
  }
  context.restore()
}

function isEffectVisible(mapper: CoordinateMapper, x: number, y: number, size: number): boolean {
  return mapper.isRectVisible({ x: x - size / 2, y: y - size / 2, w: size, h: size })
}
