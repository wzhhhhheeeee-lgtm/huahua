import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { LIGHTHOUSE_BASE, LIGHTHOUSE_TOWER } from '../levels/level1'
import type { LevelData } from '../utils/types'

interface BuildingSpec {
  x: number
  width: number
  height: number
  litSeed: number
}

const GRID_STEP = 64
const BUILDING_PITCH = 140
const LIGHTHOUSE_SKY = ['#100f1f', '#211b34', '#382940'] as const
const TIDAL_SKY = ['#081620', '#0c2736', '#15394a'] as const
const FOLD_SKY = ['#0d0b20', '#1b163a', '#31244c'] as const
const THEME_SKIES: Record<string, readonly [string, string, string]> = {
  mario: ['#0d243b', '#173e5c', '#29607a'],
  sonic: ['#07263a', '#0c435a', '#166558'],
  cuphead: ['#2a1426', '#421e33', '#5c2c38'],
  hollow: ['#0b0f17', '#162030', '#243145'],
  celeste: ['#141838', '#232957', '#3f3b6e'],
  dkc: ['#102116', '#1b3821', '#314f26'],
  meatboy: ['#240c11', '#3d131a', '#571f23'],
  rayman: ['#1f1333', '#362152', '#4c3266'],
  finale: ['#120e29', '#231a47', '#3f2757'],
}
const THEME_TINTS: Record<string, string> = {
  mario: 'rgba(14, 165, 233, 0.14)',
  sonic: 'rgba(16, 185, 129, 0.16)',
  cuphead: 'rgba(244, 114, 182, 0.16)',
  hollow: 'rgba(15, 23, 42, 0.34)',
  celeste: 'rgba(99, 102, 241, 0.2)',
  dkc: 'rgba(132, 204, 22, 0.12)',
  meatboy: 'rgba(220, 38, 38, 0.2)',
  rayman: 'rgba(168, 85, 247, 0.18)',
  finale: 'rgba(139, 92, 246, 0.2)',
}
let backdropImage: HTMLImageElement | undefined

function getReadyBackdrop(): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null
  if (!backdropImage) {
    backdropImage = new Image()
    backdropImage.fetchPriority = 'high'
    backdropImage.src = '/level-background.jpg'
  }
  return backdropImage.complete && backdropImage.naturalWidth > 0 ? backdropImage : null
}

export class BackdropCache {
  private layer: CanvasRenderingContext2D | null = null
  private level: LevelData | null = null
  private viewport: readonly number[] = []
  private image: HTMLImageElement | null = null
  private ready = false

  draw(context: CanvasRenderingContext2D, state: GameState, mapper: CoordinateMapper, dpr: number): void {
    const { x, y } = mapper.screenToWorld({ x: 0, y: 0 })
    const viewport = [x, y, mapper.width, mapper.height, mapper.scale, dpr]
    const pixelWidth = context.canvas.width
    const pixelHeight = context.canvas.height
    const image = getReadyBackdrop()
    if (this.level !== state.level || this.image !== image || viewport.some((value, index) => value !== this.viewport[index])) {
      // Let a moving or resizing window paint directly. Cache once its view settles.
      this.level = state.level
      this.image = image
      this.viewport = viewport
      this.ready = false
      drawArcadeBackdrop(context, state, mapper, image)
      return
    }
    if (pixelWidth * pixelHeight > 8_000_000) {
      drawArcadeBackdrop(context, state, mapper, image)
      return
    }
    if (!this.ready) {
      this.layer ??= document.createElement('canvas').getContext('2d', { alpha: false })
      if (!this.layer) {
        drawArcadeBackdrop(context, state, mapper, image)
        return
      }
      if (this.layer.canvas.width !== pixelWidth) this.layer.canvas.width = pixelWidth
      if (this.layer.canvas.height !== pixelHeight) this.layer.canvas.height = pixelHeight
      this.layer.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawArcadeBackdrop(this.layer, state, mapper, image)
      this.ready = true
    }
    if (this.layer) {
      context.drawImage(this.layer.canvas, 0, 0, pixelWidth / dpr, pixelHeight / dpr)
    }
  }
}

export function drawArcadeBackdrop(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  image = getReadyBackdrop(),
): void {
  if (image) {
    drawImageBackdrop(context, state.level, mapper, image)
    const tint = state.level.theme ? THEME_TINTS[state.level.theme] : undefined
    if (tint) {
      context.fillStyle = tint
      context.fillRect(0, 0, mapper.width, mapper.height)
    }
    if (state.level.id === 1) drawLighthouse(context, mapper)
    return
  }

  const skyTopY = mapper.worldToCanvas({ x: 0, y: 0 }).y
  const skyBottomY = mapper.worldToCanvas({ x: 0, y: state.level.worldHeight }).y
  const gradient = context.createLinearGradient(0, skyTopY, 0, skyBottomY)
  const themed = state.level.theme ? THEME_SKIES[state.level.theme] : undefined
  const sky = themed ?? (state.level.pool ? TIDAL_SKY : state.level.loop ? FOLD_SKY : LIGHTHOUSE_SKY)
  gradient.addColorStop(0, sky[0])
  gradient.addColorStop(0.58, sky[1])
  gradient.addColorStop(1, sky[2])
  context.fillStyle = gradient
  context.fillRect(0, 0, mapper.width, mapper.height)

  drawHorizonGlow(context, state, mapper)
  drawStars(context, state, mapper)
  drawFarSkyline(context, state, mapper)
  drawSkyline(context, state, mapper)
  if (state.level.id === 1) drawLighthouse(context, mapper)
  drawBlueprintGrid(context, state, mapper)
}

function drawImageBackdrop(
  context: CanvasRenderingContext2D,
  level: LevelData,
  mapper: CoordinateMapper,
  image: HTMLImageElement,
): void {
  const main = level.initialWindows.find(window => window.id === 'main')
  const bottom = main ? main.screenY + main.height : level.worldHeight
  // The final five rows are a dark border in the supplied image.
  const imageHeight = image.naturalHeight - 5
  const width = level.worldWidth * mapper.scale
  const pixelScale = width / image.naturalWidth
  const height = imageHeight * pixelScale
  const ground = mapper.worldToCanvas({ x: 0, y: bottom })
  const top = ground.y - height
  const firstColumn = Math.floor(-ground.x / width)

  context.save()
  context.imageSmoothingEnabled = false
  function drawRow(sourceY: number, sourceHeight: number, y: number, rowHeight: number, reflectY = false): void {
    for (let column = firstColumn; ground.x + column * width < mapper.width; column++) {
      const x = ground.x + column * width
      const reflectX = column % 2 !== 0
      context.save()
      context.translate(x + (reflectX ? width : 0), y + (reflectY ? rowHeight : 0))
      context.scale(reflectX ? -1 : 1, reflectY ? -1 : 1)
      context.drawImage(image, 0, sourceY, image.naturalWidth, sourceHeight, 0, 0, width, rowHeight)
      context.restore()
    }
  }
  if (top > 0) drawRow(0, 1, 0, Math.min(top, mapper.height))
  if (top < mapper.height && ground.y > 0) drawRow(0, imageHeight, top, height)

  // Reflect the meadow below the image so deeper windows still show textured ground.
  const grassRows = Math.round(imageHeight * 0.2)
  const stripHeight = grassRows * pixelScale
  const firstStrip = Math.max(0, Math.floor(-ground.y / stripHeight))
  for (let index = firstStrip; ground.y + index * stripHeight < mapper.height; index++) {
    drawRow(imageHeight - grassRows, grassRows, ground.y + index * stripHeight, stripHeight, index % 2 === 0)
  }
  context.restore()
}

function drawLighthouse(
  context: CanvasRenderingContext2D,
  mapper: CoordinateMapper,
): void {
  const tower = LIGHTHOUSE_TOWER
  const base = LIGHTHOUSE_BASE
  if (!mapper.isRectVisible({ x: tower.x - 30, y: tower.y - 20, w: tower.w + 60, h: tower.h + 40 })) return
  const point = mapper.worldToCanvas(tower)
  const width = tower.w * mapper.scale
  const height = tower.h * mapper.scale
  const basePoint = mapper.worldToCanvas(base)

  // Rocky base plinth.
  context.fillStyle = 'rgba(24, 28, 46, 0.9)'
  context.fillRect(basePoint.x, basePoint.y, base.w * mapper.scale, base.h * mapper.scale)
  context.fillStyle = 'rgba(72, 84, 122, 0.5)'
  context.fillRect(basePoint.x, basePoint.y, base.w * mapper.scale, Math.max(2, 3 * mapper.scale))

  // Red and white banded tower body.
  const bandCount = 7
  for (let band = 0; band < bandCount; band += 1) {
    context.fillStyle = band % 2 === 0 ? '#8e2f3a' : '#d9deea'
    context.fillRect(
      point.x,
      point.y + (height / bandCount) * band,
      width,
      height / bandCount,
    )
  }
  context.strokeStyle = 'rgba(12, 16, 32, 0.8)'
  context.lineWidth = 1
  context.strokeRect(point.x + 0.5, point.y + 0.5, width - 1, height - 1)

  // Lamp gallery with glowing window slits.
  const gallery = { x: tower.x - 8, y: tower.y - 26, w: tower.w + 16, h: 30 }
  const galleryPoint = mapper.worldToCanvas(gallery)
  context.fillStyle = '#20263f'
  context.fillRect(galleryPoint.x, galleryPoint.y, gallery.w * mapper.scale, gallery.h * mapper.scale)
  const glow = 0.55 + 0.3 * Math.sin(Date.now() / 240)
  context.fillStyle = `rgba(255, 214, 120, ${glow})`
  context.fillRect(
    galleryPoint.x + gallery.w * 0.3 * mapper.scale,
    galleryPoint.y + 6 * mapper.scale,
    Math.max(3, gallery.w * 0.4 * mapper.scale),
    Math.max(6, 12 * mapper.scale),
  )
  context.fillStyle = '#3a4668'
  context.fillRect(galleryPoint.x, galleryPoint.y, gallery.w * mapper.scale, Math.max(2, 3 * mapper.scale))

  // Roof cap and finial.
  const roofY = point.y - 26 * mapper.scale
  context.fillStyle = '#20263f'
  context.fillRect(point.x - 8 * mapper.scale, roofY, (tower.w + 16) * mapper.scale, 4 * mapper.scale)
  context.fillStyle = '#fbbf24'
  context.fillRect(point.x + width / 2 - 1.5 * mapper.scale, roofY - 8 * mapper.scale, 3 * mapper.scale, 8 * mapper.scale)
}

function drawHorizonGlow(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const groundScreen = mapper.worldToCanvas({ x: 0, y: state.level.worldHeight })
  const glowH = Math.max(90, 220 * mapper.scale)
  const topY = groundScreen.y - glowH
  const glow = context.createLinearGradient(0, topY, 0, groundScreen.y)
  glow.addColorStop(0, 'rgba(56, 189, 248, 0)')
  glow.addColorStop(1, 'rgba(56, 189, 248, 0.075)')
  context.fillStyle = glow
  context.fillRect(0, Math.max(0, topY), mapper.width, glowH)
}

function drawBlueprintGrid(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const topLeft = mapper.screenToWorld({ x: 0, y: 0 })
  const bottomRight = mapper.screenToWorld({
    x: mapper.width / mapper.scale,
    y: mapper.height / mapper.scale,
  })
  const startX = Math.floor(Math.max(0, topLeft.x) / GRID_STEP) * GRID_STEP
  const endX = Math.min(state.level.worldWidth, Math.ceil(bottomRight.x))
  const startY = Math.floor(Math.max(0, topLeft.y) / GRID_STEP) * GRID_STEP
  const endY = Math.min(state.level.worldHeight, Math.ceil(bottomRight.y))

  context.strokeStyle = 'rgba(148, 163, 184, 0.05)'
  context.lineWidth = 1
  context.beginPath()
  for (let wx = startX; wx <= endX; wx += GRID_STEP) {
    const p = mapper.worldToCanvas({ x: wx, y: 0 })
    const x = Math.round(p.x) + 0.5
    context.moveTo(x, 0)
    context.lineTo(x, mapper.height)
  }
  for (let wy = startY; wy <= endY; wy += GRID_STEP) {
    const p = mapper.worldToCanvas({ x: 0, y: wy })
    const y = Math.round(p.y) + 0.5
    context.moveTo(0, y)
    context.lineTo(mapper.width, y)
  }
  context.stroke()

  // Calibrated crosshairs every 128px
  context.strokeStyle = 'rgba(148, 163, 184, 0.11)'
  const arm = Math.max(2, 3.5 * mapper.scale)
  context.beginPath()
  for (let wx = startX; wx <= endX; wx += GRID_STEP * 2) {
    for (let wy = startY; wy <= endY; wy += GRID_STEP * 2) {
      const p = mapper.worldToCanvas({ x: wx, y: wy })
      const cx = Math.round(p.x) + 0.5
      const cy = Math.round(p.y) + 0.5
      context.moveTo(cx - arm, cy)
      context.lineTo(cx + arm, cy)
      context.moveTo(cx, cy - arm)
      context.lineTo(cx, cy + arm)
    }
  }
  context.stroke()
}

function drawStars(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const starStep = 84
  const maxCols = Math.ceil(state.level.worldWidth / starStep)
  for (let idx = 0; idx < maxCols; idx += 1) {
    const wx = idx * starStep + ((idx * 37) % 52)
    const wy = 20 + ((idx * 73) % 230)
    if (!mapper.isRectVisible({ x: wx - 2, y: wy - 2, w: 6, h: 6 })) continue
    const p = mapper.worldToCanvas({ x: wx, y: wy })
    const size = Math.max(1.5, 2.2 * mapper.scale)
    const rx = Math.round(p.x)
    const ry = Math.round(p.y)
    context.fillStyle = idx % 5 === 0
      ? 'rgba(125, 211, 252, 0.34)'
      : idx % 4 === 0
        ? 'rgba(251, 191, 36, 0.32)'
        : 'rgba(226, 232, 240, 0.22)'
    context.fillRect(rx, ry, size, size)
  }
}

function drawFarSkyline(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const groundY = state.level.worldHeight
  const pitch = 112
  const count = Math.ceil(state.level.worldWidth / pitch)
  const heights = [360, 420, 310, 450, 340]
  context.fillStyle = 'rgba(12, 18, 38, 0.72)'
  for (let idx = 0; idx < count; idx += 1) {
    const h = heights[idx % heights.length] ?? 360
    const rect = { x: idx * pitch + 24, y: groundY - h, w: 84, h }
    if (!mapper.isRectVisible(rect)) continue
    const p = mapper.worldToCanvas({ x: rect.x, y: rect.y })
    context.fillRect(p.x, p.y, rect.w * mapper.scale, rect.h * mapper.scale)
  }
}

function drawSkyline(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const groundY = state.level.worldHeight
  const count = Math.ceil(state.level.worldWidth / BUILDING_PITCH)
  for (let idx = 0; idx < count; idx += 1) {
    const spec = buildingSpec(idx)
    const topY = groundY - spec.height
    const rect = { x: spec.x, y: topY, w: spec.width, h: spec.height }
    if (!mapper.isRectVisible(rect)) continue

    const p = mapper.worldToCanvas({ x: rect.x, y: rect.y })
    const w = rect.w * mapper.scale
    const h = rect.h * mapper.scale
    context.fillStyle = idx % 2 === 0 ? 'rgba(17, 25, 49, 0.88)' : 'rgba(22, 32, 62, 0.82)'
    context.fillRect(p.x, p.y, w, h)

    // Stepped arcade roof cornice and subtle spire
    context.fillStyle = 'rgba(56, 74, 114, 0.45)'
    context.fillRect(p.x, p.y, w, Math.max(2, 3.5 * mapper.scale))
    if (idx % 3 === 1) {
      const spireH = Math.max(6, 16 * mapper.scale)
      context.fillRect(p.x + w * 0.5 - 1, p.y - spireH, Math.max(1.5, 2 * mapper.scale), spireH)
      context.fillStyle = 'rgba(244, 114, 182, 0.35)'
      context.fillRect(p.x + w * 0.5 - 1.5, p.y - spireH - 2, 3, 3)
    }
    drawBuildingWindows(context, spec, topY, mapper)
  }
}

function drawBuildingWindows(
  context: CanvasRenderingContext2D,
  spec: BuildingSpec,
  topY: number,
  mapper: CoordinateMapper,
): void {
  const cols = Math.floor((spec.width - 20) / 24)
  const rows = Math.floor((spec.height - 28) / 32)
  const winW = Math.max(2, 9 * mapper.scale)
  const winH = Math.max(2, 13 * mapper.scale)

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const hash = (spec.litSeed + row * 7 + col * 13) % 11
      if (hash > 3) continue
      const wx = spec.x + 12 + col * 24
      const wy = topY + 18 + row * 32
      if (!mapper.isRectVisible({ x: wx, y: wy, w: 10, h: 14 })) continue
      const p = mapper.worldToCanvas({ x: wx, y: wy })
      context.fillStyle = hash === 0
        ? 'rgba(251, 191, 36, 0.2)'
        : hash === 1
          ? 'rgba(56, 189, 248, 0.14)'
          : 'rgba(148, 163, 184, 0.1)'
      context.fillRect(p.x, p.y, winW, winH)
    }
  }
}

function buildingSpec(index: number): BuildingSpec {
  const heights = [260, 340, 220, 390, 290, 310]
  const widths = [116, 128, 108, 124, 118, 130]
  return {
    x: index * BUILDING_PITCH + 8,
    width: widths[index % widths.length] ?? 120,
    height: heights[index % heights.length] ?? 280,
    litSeed: index * 19 + 5,
  }
}
