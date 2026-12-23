import type { CustomSpriteData } from '../utils/types'
import { findOpaqueBounds, stripSolidBackdrop, type BgRemovalMode } from './BackdropRemoval'
import { oklabDistSq, type OklabColor } from './ColorSpace'
import {
  buildCropBuffer,
  sliceCropRegion,
  type CropBuffer,
  type GridCellSample,
  type NormalizedCropRect,
} from './PixelPreprocess'
import { encodeSpriteGrid } from './PixelQuantize'

export type { NormalizedCropRect }
export type FramingMode = 'full' | 'upper' | 'chibi'

export interface PixelizeOptions {
  name?: string
  cols?: number
  rows?: number
  removeBg?: boolean
  bgMode?: BgRemovalMode
  addOutline?: boolean
  maxColors?: number
  tolerance?: number
  framing?: FramingMode
  crop?: NormalizedCropRect | null
}

interface CellBox {
  sx0: number
  sy0: number
  sx1: number
  sy1: number
  cx: number
  cy: number
}

/**
 * Converts an RGBA image buffer into a clean pixel-art sprite using background removal,
 * cel abstraction, grid-aligned SLIC superpixel sampling, and pixel-art morphological polish.
 */
export function pixelizeRgbaToSprite(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: PixelizeOptions = {},
): CustomSpriteData {
  const cols = options.cols ?? 24
  const rows = options.rows ?? 26
  const removeBg = options.removeBg ?? true
  const bgMode = options.bgMode ?? 'edge'
  const addOutline = options.addOutline ?? true
  const tolerance = options.tolerance ?? 54
  const framing = options.framing ?? 'full'
  const maxColors = Math.max(4, Math.min(36, options.maxColors ?? 16))

  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    throw new Error('无效的图像像素缓冲区')
  }

  const sliced = sliceCropRegion(rgba, width, height, options.crop)
  const work = sliced.data
  const workW = sliced.width
  const workH = sliced.height

  if (removeBg) stripSolidBackdrop(work, workW, workH, tolerance, bgMode)

  let bounds = findOpaqueBounds(work, workW, workH)
  if (bounds && framing === 'upper') {
    const bw = bounds.maxX - bounds.minX + 1
    const bh = bounds.maxY - bounds.minY + 1
    const upperRatio = bh / Math.max(1, bw) >= 1.15 ? 0.56 : 0.78
    const upperMaxY = Math.min(
      bounds.maxY,
      bounds.minY + Math.max(8, Math.round(bh * upperRatio)) - 1,
    )
    bounds = findOpaqueBounds(work, workW, workH, {
      minX: bounds.minX,
      minY: bounds.minY,
      maxX: bounds.maxX,
      maxY: upperMaxY,
    })
  }

  const grid: (GridCellSample | null)[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => null),
  )

  if (bounds) {
    const pad = addOutline ? 1 : 0
    const fitW = Math.max(1, cols - pad * 2)
    const fitH = Math.max(1, rows - pad * 2)
    const cropW = bounds.maxX - bounds.minX + 1
    const cropH = bounds.maxY - bounds.minY + 1
    const scale = Math.min(fitW / cropW, fitH / cropH)

    let targetW = Math.max(1, Math.min(fitW, Math.round(cropW * scale)))
    let targetH = Math.max(1, Math.min(fitH, Math.round(cropH * scale)))
    const useChibiWarp = framing === 'chibi' && isFullBodyProportions(work, workW, bounds)
    if (useChibiWarp && cropW / cropH < 0.84) {
      targetW = Math.max(targetW, Math.min(fitW, Math.round(cropW * scale * 1.22)))
      targetH = Math.max(targetH, Math.min(fitH, Math.round(fitH * 0.94)))
    }

    const startX = pad + Math.floor((fitW - targetW) / 2)
    const startY = pad + (fitH - targetH)
    const cropBuf = buildCropBuffer(
      work,
      workW,
      bounds.minX,
      bounds.minY,
      cropW,
      cropH,
      targetW,
      targetH,
    )

    const boxes = useChibiWarp
      ? buildChibiCellBoxes(cropBuf, targetW, targetH)
      : framing === 'chibi'
        ? buildPortraitChibiBoxes(cropBuf, targetW, targetH)
        : buildStandardCellBoxes(cropBuf, targetW, targetH)

    sampleSlicGrid(cropBuf, grid, boxes, startX, startY, targetW, targetH)
    if (framing === 'chibi' && !useChibiWarp) {
      taperPortraitBustCorners(grid, startX, startY, targetW, targetH)
    }
    flattenGridCelRegions(grid, cols, rows)
  }

  return encodeSpriteGrid(grid, addOutline, cols, rows, maxColors, options.name ?? '自定义角色')
}

function isFullBodyProportions(
  data: Uint8ClampedArray,
  stride: number,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): boolean {
  const w = bounds.maxX - bounds.minX + 1
  const h = bounds.maxY - bounds.minY + 1
  if (h / Math.max(1, w) < 1.32) return false

  // Bust portraits fill the bottom edge with wide shoulders/clothes; standing figures taper at legs.
  let bottomOpaque = 0
  const bottomY = bounds.maxY - Math.max(0, Math.floor(h * 0.04))
  for (let x = bounds.minX; x <= bounds.maxX; x += 1) {
    if ((data[(bottomY * stride + x) * 4 + 3] ?? 0) >= 128) bottomOpaque += 1
  }
  return bottomOpaque / Math.max(1, w) < 0.56
}

function buildPortraitChibiBoxes(buf: CropBuffer, targetW: number, targetH: number): (CellBox | null)[] {
  // Subtle chibi emphasis on bust portraits: give upper head 64% of rows and taper shoulders.
  const splitTargetY = Math.max(2, Math.round(targetH * 0.64))
  const splitSrcY = buf.height * 0.56
  const bodySrcH = Math.max(1, buf.height - splitSrcY)
  const bodyTargetRows = Math.max(1, targetH - splitTargetY)
  const boxes: (CellBox | null)[] = new Array(targetW * targetH).fill(null)

  for (let gy = 0; gy < targetH; gy += 1) {
    const isHead = gy < splitTargetY
    const sy0 = isHead
      ? clampInt(Math.floor((gy / splitTargetY) * splitSrcY), 0, buf.height - 1)
      : clampInt(Math.floor(splitSrcY + ((gy - splitTargetY) / bodyTargetRows) * bodySrcH), 0, buf.height - 1)
    const sy1 = isHead
      ? clampInt(Math.max(sy0 + 1, Math.round(((gy + 1) / splitTargetY) * splitSrcY)), sy0 + 1, buf.height)
      : clampInt(Math.max(sy0 + 1, Math.round(splitSrcY + ((gy + 1 - splitTargetY) / bodyTargetRows) * bodySrcH)), sy0 + 1, buf.height)

    const rowInset = isHead
      ? 0
      : Math.floor(((gy - splitTargetY + 1) / bodyTargetRows) * Math.max(1, Math.floor(targetW * 0.14)))
    const rowSpanW = Math.max(1, targetW - rowInset * 2)
    for (let gx = rowInset; gx < targetW - rowInset; gx += 1) {
      const u0 = (gx - rowInset) / rowSpanW
      const u1 = (gx + 1 - rowInset) / rowSpanW
      const sx0 = clampInt(Math.floor(u0 * buf.width), 0, buf.width - 1)
      const sx1 = clampInt(Math.max(sx0 + 1, Math.round(u1 * buf.width)), sx0 + 1, buf.width)
      boxes[gy * targetW + gx] = {
        sx0, sy0, sx1, sy1,
        cx: (sx0 + sx1 - 1) * 0.5,
        cy: (sy0 + sy1 - 1) * 0.5,
      }
    }
  }
  return boxes
}

function taperPortraitBustCorners(
  grid: (GridCellSample | null)[][],
  startX: number,
  startY: number,
  targetW: number,
  targetH: number,
): void {
  const cutH = Math.max(2, Math.floor(targetH * 0.16))
  for (let dy = 0; dy < cutH; dy += 1) {
    const y = startY + targetH - 1 - dy
    const trim = Math.max(1, cutH - dy)
    for (let dx = 0; dx < trim && dx * 2 < targetW; dx += 1) {
      grid[y]![startX + dx] = null
      grid[y]![startX + targetW - 1 - dx] = null
    }
  }
}

/**
 * Merges smooth adjacent grid-cell shading variations into crisp flat cel bands while
 * respecting sharp semantic boundaries and preserving eye/line features.
 */
function flattenGridCelRegions(
  grid: (GridCellSample | null)[][],
  cols: number,
  rows: number,
): void {
  const threshSq = 0.068 * 0.068
  for (let pass = 0; pass < 2; pass += 1) {
    const next: (GridCellSample | null)[][] = grid.map((r) => r.map((c) => (c ? { ...c } : null)))
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const cur = grid[y]?.[x]
        if (!cur || cur.isFeature || cur.isCatchlight) continue
        let wSum = 1.2
        let sL = cur.color.L * wSum
        let sA = cur.color.a * wSum
        let sB = cur.color.b * wSum
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue
            const nb = grid[y + dy]?.[x + dx]
            if (!nb || nb.isFeature || nb.isCatchlight) continue
            const dSq = oklabDistSq(cur.color.L, cur.color.a, cur.color.b, nb.color.L, nb.color.a, nb.color.b)
            if (dSq >= threshSq) continue
            const spatial = dx === 0 || dy === 0 ? 1.0 : 0.65
            const w = spatial * Math.exp(-dSq / (0.045 * 0.045))
            wSum += w
            sL += nb.color.L * w
            sA += nb.color.a * w
            sB += nb.color.b * w
          }
        }
        next[y]![x] = {
          color: { L: sL / wSum, a: sA / wSum, b: sB / wSum },
          isFeature: false,
        }
      }
    }
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        grid[y]![x] = next[y]![x]!
      }
    }
  }
}

export function eraseConnectedRegion(
  sprite: CustomSpriteData,
  gx: number,
  gy: number,
): CustomSpriteData {
  const target = sprite.rows[gy]?.[gx]
  if (!target || target === '.') return sprite
  const grid = sprite.rows.map((row) => row.split(''))
  const visited = new Set<string>()
  const queue: [number, number][] = [[gx, gy]]
  visited.add(`${gx},${gy}`)
  while (queue.length > 0) {
    const [x, y] = queue.shift()!
    grid[y]![x] = '.'
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      const key = `${nx},${ny}`
      if (nx < 0 || nx >= sprite.width || ny < 0 || ny >= sprite.height) continue
      if (!visited.has(key) && grid[ny]?.[nx] === target) {
        visited.add(key)
        queue.push([nx, ny])
      }
    }
  }
  return { ...sprite, rows: grid.map((r) => r.join('')), palette: { ...sprite.palette } }
}

export function eraseSinglePixel(sprite: CustomSpriteData, gx: number, gy: number): CustomSpriteData {
  if (!sprite.rows[gy]?.[gx] || sprite.rows[gy]?.[gx] === '.') return sprite
  const rows = sprite.rows.map((row, idx) =>
    idx === gy ? `${row.slice(0, gx)}.${row.slice(gx + 1)}` : row,
  )
  return { ...sprite, rows, palette: { ...sprite.palette } }
}

function buildStandardCellBoxes(buf: CropBuffer, targetW: number, targetH: number): (CellBox | null)[] {
  const cellW = buf.width / targetW
  const cellH = buf.height / targetH
  const phase = findBestGridPhase(buf, targetW, targetH, cellW, cellH)
  const boxes: (CellBox | null)[] = new Array(targetW * targetH).fill(null)

  for (let gy = 0; gy < targetH; gy += 1) {
    const sy0 = clampInt(Math.floor((gy + phase.oy) * cellH), 0, buf.height - 1)
    const sy1 = clampInt(
      Math.max(sy0 + 1, Math.round((gy + 1 + phase.oy) * cellH)),
      sy0 + 1,
      buf.height,
    )
    for (let gx = 0; gx < targetW; gx += 1) {
      const sx0 = clampInt(Math.floor((gx + phase.ox) * cellW), 0, buf.width - 1)
      const sx1 = clampInt(
        Math.max(sx0 + 1, Math.round((gx + 1 + phase.ox) * cellW)),
        sx0 + 1,
        buf.width,
      )
      boxes[gy * targetW + gx] = {
        sx0,
        sy0,
        sx1,
        sy1,
        cx: (sx0 + sx1 - 1) * 0.5,
        cy: (sy0 + sy1 - 1) * 0.5,
      }
    }
  }
  return boxes
}

function buildChibiCellBoxes(buf: CropBuffer, targetW: number, targetH: number): (CellBox | null)[] {
  const splitTargetY = Math.max(2, Math.round(targetH * 0.52))
  const splitSrcY = buf.height * 0.39
  const headCx = computeZoneCenterX(buf, 0, Math.max(1, Math.floor(splitSrcY)))

  const headScaleY = splitTargetY / Math.max(1, splitSrcY)
  const headSrcSpanX = Math.min(
    buf.width,
    Math.max(buf.width * 0.72, targetW / Math.max(0.15, headScaleY)),
  )
  const headMinX = clampFloat(headCx - headSrcSpanX / 2, 0, Math.max(0, buf.width - headSrcSpanX))

  const bodySrcH = Math.max(1, buf.height - splitSrcY)
  const bodyTargetRows = Math.max(1, targetH - splitTargetY)
  const bodyMarginCols = Math.max(0, Math.floor(targetW * 0.08))
  const bodyInnerW = Math.max(1, targetW - bodyMarginCols * 2)
  const boxes: (CellBox | null)[] = new Array(targetW * targetH).fill(null)

  for (let gy = 0; gy < targetH; gy += 1) {
    const isHead = gy < splitTargetY
    const sy0 = isHead
      ? clampInt(Math.floor((gy / splitTargetY) * splitSrcY), 0, buf.height - 1)
      : clampInt(
          Math.floor(splitSrcY + ((gy - splitTargetY) / bodyTargetRows) * bodySrcH),
          0,
          buf.height - 1,
        )
    const sy1 = isHead
      ? clampInt(
          Math.max(sy0 + 1, Math.round(((gy + 1) / splitTargetY) * splitSrcY)),
          sy0 + 1,
          buf.height,
        )
      : clampInt(
          Math.max(
            sy0 + 1,
            Math.round(splitSrcY + ((gy + 1 - splitTargetY) / bodyTargetRows) * bodySrcH),
          ),
          sy0 + 1,
          buf.height,
        )

    for (let gx = 0; gx < targetW; gx += 1) {
      if (!isHead && (gx < bodyMarginCols || gx >= targetW - bodyMarginCols)) continue
      const u0 = isHead ? gx / targetW : (gx - bodyMarginCols) / bodyInnerW
      const u1 = isHead ? (gx + 1) / targetW : (gx + 1 - bodyMarginCols) / bodyInnerW
      const spanW = isHead ? headSrcSpanX : buf.width
      const baseMinX = isHead ? headMinX : 0
      const sx0 = clampInt(Math.floor(baseMinX + u0 * spanW), 0, buf.width - 1)
      const sx1 = clampInt(Math.max(sx0 + 1, Math.round(baseMinX + u1 * spanW)), sx0 + 1, buf.width)
      boxes[gy * targetW + gx] = {
        sx0,
        sy0,
        sx1,
        sy1,
        cx: (sx0 + sx1 - 1) * 0.5,
        cy: (sy0 + sy1 - 1) * 0.5,
      }
    }
  }
  return boxes
}

/**
 * Grid-aligned SLIC superpixel assignment snaps cell boundaries to true image contours
 * instead of slicing diagonally across rigid square mosaic boxes, then preserves sharp
 * eye/pupil/catchlight features.
 */
function sampleSlicGrid(
  buf: CropBuffer,
  grid: (GridCellSample | null)[][],
  boxes: readonly (CellBox | null)[],
  startX: number,
  startY: number,
  targetW: number,
  targetH: number,
): void {
  const numCells = targetW * targetH
  const cellW = buf.width / Math.max(1, targetW)
  const cellH = buf.height / Math.max(1, targetH)
  const useSlic = cellW >= 1.5 && cellH >= 1.5

  if (!useSlic) {
    for (let gy = 0; gy < targetH; gy += 1) {
      for (let gx = 0; gx < targetW; gx += 1) {
        const box = boxes[gy * targetW + gx]
        if (!box) continue
        const sampled = sampleCellWithFeatures(buf, box.sx0, box.sy0, box.sx1, box.sy1, null)
        if (sampled) grid[startY + gy]![startX + gx] = sampled
      }
    }
    return
  }

  const active = new Uint8Array(numCells)
  const baseCx = new Float32Array(numCells)
  const baseCy = new Float32Array(numCells)
  const cx = new Float32Array(numCells)
  const cy = new Float32Array(numCells)
  const nodeL = new Float32Array(numCells)
  const nodeA = new Float32Array(numCells)
  const nodeB = new Float32Array(numCells)
  const nominalCellOfPixel = new Int32Array(buf.width * buf.height).fill(-1)

  for (let k = 0; k < numCells; k += 1) {
    const box = boxes[k]
    if (!box) continue
    baseCx[k] = cx[k] = box.cx
    baseCy[k] = cy[k] = box.cy

    let count = 0
    let sL = 0
    let sA = 0
    let sB = 0
    for (let y = box.sy0; y < box.sy1; y += 1) {
      for (let x = box.sx0; x < box.sx1; x += 1) {
        const idx = y * buf.width + x
        nominalCellOfPixel[idx] = k
        if (!buf.mask[idx]) continue
        count += 1
        sL += buf.smoothL[idx]!
        sA += buf.smoothA[idx]!
        sB += buf.smoothB[idx]!
      }
    }
    if (count > 0) {
      active[k] = 1
      nodeL[k] = sL / count
      nodeA[k] = sA / count
      nodeB[k] = sB / count
    }
  }

  const S = Math.max(1.5, Math.max(cellW, cellH))
  const spatialWeight = (0.088 * 0.088) / (S * S)
  const maxDrift = S * 0.45
  const owner = new Int32Array(buf.width * buf.height).fill(-1)

  for (let iter = 0; iter < 3; iter += 1) {
    owner.fill(-1)
    const sumL = new Float32Array(numCells)
    const sumA = new Float32Array(numCells)
    const sumB = new Float32Array(numCells)
    const sumX = new Float32Array(numCells)
    const sumY = new Float32Array(numCells)
    const counts = new Int32Array(numCells)

    for (let y = 0; y < buf.height; y += 1) {
      for (let x = 0; x < buf.width; x += 1) {
        const idx = y * buf.width + x
        if (!buf.mask[idx]) continue
        const nomK = nominalCellOfPixel[idx]!
        const gx0 = nomK >= 0 ? nomK % targetW : clampInt(Math.floor(x / cellW), 0, targetW - 1)
        const gy0 = nomK >= 0 ? (nomK - gx0) / targetW : clampInt(Math.floor(y / cellH), 0, targetH - 1)

        const pL = buf.smoothL[idx]!
        const pA = buf.smoothA[idx]!
        const pB = buf.smoothB[idx]!
        let bestK = -1
        let bestDist = Infinity

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = gy0 + dy
          if (ny < 0 || ny >= targetH) continue
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = gx0 + dx
            if (nx < 0 || nx >= targetW) continue
            const k = ny * targetW + nx
            if (!active[k]) continue
            const cDist = oklabDistSq(pL, pA, pB, nodeL[k]!, nodeA[k]!, nodeB[k]!)
            const dxp = x - cx[k]!
            const dyp = y - cy[k]!
            const d = cDist + (dxp * dxp + dyp * dyp) * spatialWeight
            if (d < bestDist) {
              bestDist = d
              bestK = k
            }
          }
        }
        if (bestK >= 0) {
          owner[idx] = bestK
          sumL[bestK] = (sumL[bestK] ?? 0) + pL
          sumA[bestK] = (sumA[bestK] ?? 0) + pA
          sumB[bestK] = (sumB[bestK] ?? 0) + pB
          sumX[bestK] = (sumX[bestK] ?? 0) + x
          sumY[bestK] = (sumY[bestK] ?? 0) + y
          counts[bestK] = (counts[bestK] ?? 0) + 1
        }
      }
    }

    for (let k = 0; k < numCells; k += 1) {
      const cnt = counts[k] ?? 0
      if (cnt === 0) continue
      nodeL[k] = sumL[k]! / cnt
      nodeA[k] = sumA[k]! / cnt
      nodeB[k] = sumB[k]! / cnt
      cx[k] = clampFloat(sumX[k]! / cnt, baseCx[k]! - maxDrift, baseCx[k]! + maxDrift)
      cy[k] = clampFloat(sumY[k]! / cnt, baseCy[k]! - maxDrift, baseCy[k]! + maxDrift)
    }
  }

  const cellBuckets: number[][] = Array.from({ length: numCells }, () => [])
  for (let idx = 0; idx < owner.length; idx += 1) {
    const k = owner[idx]!
    if (k >= 0) cellBuckets[k]!.push(idx)
  }

  for (let gy = 0; gy < targetH; gy += 1) {
    for (let gx = 0; gx < targetW; gx += 1) {
      const k = gy * targetW + gx
      const box = boxes[k]
      if (!box) continue
      const sampled = sampleCellWithFeatures(buf, box.sx0, box.sy0, box.sx1, box.sy1, cellBuckets[k]!)
      if (sampled) grid[startY + gy]![startX + gx] = sampled
    }
  }
}

function sampleCellWithFeatures(
  buf: CropBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  slicIndices: readonly number[] | null,
): GridCellSample | null {
  const nominalOpaque: number[] = []
  const salient: number[] = []
  let catchlightIdx = -1
  let total = 0
  let maxFeature = 0
  const cx = (x0 + x1 - 1) * 0.5
  const cy = (y0 + y1 - 1) * 0.5
  const halfSpan = Math.max(0.5, Math.max(x1 - x0, y1 - y0) * 0.5)

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      total += 1
      const idx = y * buf.width + x
      if (!buf.mask[idx]) continue
      nominalOpaque.push(idx)
      const f = buf.feature[idx]!
      if (f > maxFeature) maxFeature = f
      if (f >= 0.2) salient.push(idx)
      if (buf.catchlight[idx] && catchlightIdx < 0) catchlightIdx = idx
    }
  }

  const assigned = slicIndices && slicIndices.length > 0 ? slicIndices : nominalOpaque
  if (total === 0 || assigned.length === 0) return null

  const minCoverage = maxFeature >= 0.24 ? 0.22 : 0.34
  if (nominalOpaque.length / total < minCoverage && assigned.length / total < 0.45) {
    return null
  }

  // Preserve crisp specular eye catchlights when distinct from dark pupil pixels.
  if (catchlightIdx >= 0 && nominalOpaque.length >= 2) {
    return {
      color: {
        L: buf.origL[catchlightIdx]!,
        a: buf.origA[catchlightIdx]!,
        b: buf.origB[catchlightIdx]!,
      },
      isFeature: true,
      isCatchlight: true,
    }
  }

  const normalColor = pickClusterMedoid(
    assigned,
    buf.smoothL,
    buf.smoothA,
    buf.smoothB,
    (idx) => {
      const px = idx % buf.width
      const py = (idx - px) / buf.width
      const dist = Math.hypot(px - cx, py - cy) / halfSpan
      return Math.max(0.35, 1.2 - dist * 0.45)
    },
    0.075,
  )

  if (salient.length >= Math.max(1, Math.ceil(Math.max(1, nominalOpaque.length) * 0.16))) {
    const featureColor = pickClusterMedoid(
      salient,
      buf.origL,
      buf.origA,
      buf.origB,
      (idx) => 1 + buf.feature[idx]! * 3,
      0.085,
    )
    if (
      featureColor &&
      (!normalColor ||
        oklabDistSq(
          featureColor.L, featureColor.a, featureColor.b,
          normalColor.L, normalColor.a, normalColor.b,
        ) >= 0.032 * 0.032)
    ) {
      return { color: featureColor, isFeature: true }
    }
  }

  return normalColor ? { color: normalColor, isFeature: false } : null
}

function findBestGridPhase(
  buf: CropBuffer,
  targetW: number,
  targetH: number,
  cellW: number,
  cellH: number,
): { ox: number; oy: number } {
  if (cellW < 2.2 || cellH < 2.2) return { ox: 0, oy: 0 }
  const offsets = [-0.28, 0, 0.28]
  let bestOx = 0
  let bestOy = 0
  let bestVariance = Infinity

  for (const oy of offsets) {
    for (const ox of offsets) {
      let variance = 0
      let samples = 0
      for (let gy = 0; gy < targetH; gy += 2) {
        const syA = clampInt(Math.floor((gy + 0.2 + oy) * cellH), 0, buf.height - 1)
        const syB = clampInt(Math.floor((gy + 0.8 + oy) * cellH), 0, buf.height - 1)
        for (let gx = 0; gx < targetW; gx += 2) {
          const sxA = clampInt(Math.floor((gx + 0.2 + ox) * cellW), 0, buf.width - 1)
          const sxB = clampInt(Math.floor((gx + 0.8 + ox) * cellW), 0, buf.width - 1)
          const idx1 = syA * buf.width + sxA
          const idx2 = syB * buf.width + sxB
          if (!buf.mask[idx1] || !buf.mask[idx2]) continue
          variance += oklabDistSq(
            buf.origL[idx1]!, buf.origA[idx1]!, buf.origB[idx1]!,
            buf.origL[idx2]!, buf.origA[idx2]!, buf.origB[idx2]!,
          )
          samples += 1
        }
      }
      const avgVar = samples > 0 ? variance / samples : Infinity
      if (avgVar < bestVariance) {
        bestVariance = avgVar
        bestOx = ox
        bestOy = oy
      }
    }
  }
  return { ox: bestOx, oy: bestOy }
}

function pickClusterMedoid(
  indices: readonly number[],
  L: Float32Array,
  a: Float32Array,
  b: Float32Array,
  weightFn: (idx: number) => number,
  radius: number,
): OklabColor | null {
  if (indices.length === 0) return null
  const radiusSq = radius * radius
  const clusters: { indices: number[]; weight: number; sL: number; sA: number; sB: number }[] = []

  for (const idx of indices) {
    const pL = L[idx]!
    const pA = a[idx]!
    const pB = b[idx]!
    const w = weightFn(idx)
    let matched: (typeof clusters)[number] | null = null
    let bestD = Infinity

    for (const c of clusters) {
      const mL = c.sL / c.weight
      const mA = c.sA / c.weight
      const mB = c.sB / c.weight
      const d = oklabDistSq(pL, pA, pB, mL, mA, mB)
      if (d <= radiusSq && d < bestD) {
        bestD = d
        matched = c
      }
    }
    if (matched) {
      matched.indices.push(idx)
      matched.weight += w
      matched.sL += pL * w
      matched.sA += pA * w
      matched.sB += pB * w
    } else {
      clusters.push({ indices: [idx], weight: w, sL: pL * w, sA: pA * w, sB: pB * w })
    }
  }

  let best = clusters[0]!
  for (const c of clusters) {
    if (c.weight > best.weight) best = c
  }
  const meanL = best.sL / best.weight
  const meanA = best.sA / best.weight
  const meanB = best.sB / best.weight

  let medoidIdx = best.indices[0]!
  let bestDist = Infinity
  for (const idx of best.indices) {
    const d = oklabDistSq(L[idx]!, a[idx]!, b[idx]!, meanL, meanA, meanB)
    if (d < bestDist) {
      bestDist = d
      medoidIdx = idx
    }
  }
  return { L: L[medoidIdx]!, a: a[medoidIdx]!, b: b[medoidIdx]! }
}

function computeZoneCenterX(buf: CropBuffer, yStart: number, yEnd: number): number {
  let sumX = 0
  let count = 0
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = 0; x < buf.width; x += 1) {
      if (buf.mask[y * buf.width + x]) {
        sumX += x
        count += 1
      }
    }
  }
  return count > 0 ? sumX / count : buf.width / 2
}

const clampInt = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))
const clampFloat = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))
