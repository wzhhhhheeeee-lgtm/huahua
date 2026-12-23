import { oklabChroma, oklabDistSq, rgbToOklab, type OklabColor } from './ColorSpace'

export interface NormalizedCropRect {
  x: number
  y: number
  w: number
  h: number
}

export interface CropBuffer {
  width: number
  height: number
  mask: Uint8Array
  origL: Float32Array
  origA: Float32Array
  origB: Float32Array
  smoothL: Float32Array
  smoothA: Float32Array
  smoothB: Float32Array
  feature: Float32Array
  catchlight: Uint8Array
}

export interface GridCellSample {
  color: OklabColor
  isFeature: boolean
  isCatchlight?: boolean
}

export function sliceCropRegion(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  crop: NormalizedCropRect | null | undefined,
): { data: Uint8ClampedArray; width: number; height: number } {
  if (!crop || crop.w <= 0.02 || crop.h <= 0.02) {
    return { data: new Uint8ClampedArray(rgba), width, height }
  }
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(crop.x * width)))
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(crop.y * height)))
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((crop.x + crop.w) * width)))
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((crop.y + crop.h) * height)))
  const cw = x1 - x0
  const ch = y1 - y0
  const out = new Uint8ClampedArray(cw * ch * 4)
  for (let y = 0; y < ch; y += 1) {
    const srcStart = ((y0 + y) * width + x0) * 4
    out.set(rgba.subarray(srcStart, srcStart + cw * 4), y * cw * 4)
  }
  return { data: out, width: cw, height: ch }
}

/**
 * Converts foreground pixels to OKLab, flattens continuous photo/illustration shading into
 * sharp cel regions via atrous bilateral + shock sharpening, and extracts line/eye features.
 */
export function buildCropBuffer(
  rgba: Uint8ClampedArray,
  stride: number,
  minX: number,
  minY: number,
  cw: number,
  ch: number,
  targetW: number,
  targetH: number,
): CropBuffer {
  const total = cw * ch
  const mask = new Uint8Array(total)
  const origL = new Float32Array(total)
  const origA = new Float32Array(total)
  const origB = new Float32Array(total)

  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const idx = y * cw + x
      const off = ((minY + y) * stride + (minX + x)) * 4
      if ((rgba[off + 3] ?? 0) < 110) continue
      mask[idx] = 1
      const lab = rgbToOklab(rgba[off] ?? 0, rgba[off + 1] ?? 0, rgba[off + 2] ?? 0)
      origL[idx] = lab.L
      origA[idx] = lab.a
      origB[idx] = lab.b
    }
  }

  let smoothL: Float32Array = new Float32Array(origL)
  let smoothA: Float32Array = new Float32Array(origA)
  let smoothB: Float32Array = new Float32Array(origB)

  const { feature, catchlight } = computeStructuralFeatures(
    mask,
    origL,
    origA,
    origB,
    cw,
    ch,
    targetW,
    targetH,
  )

  const cellSize = Math.max(cw / Math.max(1, targetW), ch / Math.max(1, targetH))
  if (cellSize >= 1.4) {
    // Kuwahara quadrant-variance filter flattens hair streaks, brush strokes, and 3D shading
    // into bold, razor-edged cel regions while preserving detected eye/facial feature details.
    const kRadius = Math.max(2, Math.min(4, Math.round(cellSize * 0.52)))
    const kuwahara = runKuwaharaPass(mask, smoothL, smoothA, smoothB, cw, ch, kRadius)
    smoothL = kuwahara.L
    smoothA = kuwahara.a
    smoothB = kuwahara.b

    restoreFeatureDetail(mask, feature, catchlight, origL, origA, origB, smoothL, smoothA, smoothB, cw, ch)

    const strides =
      cellSize >= 3.0
        ? [1, Math.max(1, Math.round(cellSize * 0.45)), Math.max(2, Math.round(cellSize * 0.9))]
        : [1, Math.max(1, Math.round(cellSize * 0.55))]

    for (const step of strides) {
      const thresh = step <= 1 ? 0.078 : 0.095
      const next = runAtrousBilateralPass(mask, smoothL, smoothA, smoothB, cw, ch, step, thresh)
      smoothL = next.L
      smoothA = next.a
      smoothB = next.b
    }
    const sharpened = runShockSharpen(mask, smoothL, smoothA, smoothB, cw, ch)
    smoothL = sharpened.L
    smoothA = sharpened.a
    smoothB = sharpened.b
    polishCelTone(mask, smoothL, smoothA, smoothB)
  }
  return {
    width: cw,
    height: ch,
    mask,
    origL,
    origA,
    origB,
    smoothL,
    smoothA,
    smoothB,
    feature,
    catchlight,
  }
}

function restoreFeatureDetail(
  mask: Uint8Array,
  feature: Float32Array,
  catchlight: Uint8Array,
  origL: Float32Array,
  origA: Float32Array,
  origB: Float32Array,
  smoothL: Float32Array,
  smoothA: Float32Array,
  smoothB: Float32Array,
  cw: number,
  ch: number,
): void {
  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const idx = y * cw + x
      if (!mask[idx]) continue
      let nearFeature = feature[idx]! >= 0.14 || catchlight[idx] === 1
      if (!nearFeature) {
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || nx >= cw || ny < 0 || ny >= ch) continue
          const nIdx = ny * cw + nx
          if (feature[nIdx]! >= 0.18 || catchlight[nIdx] === 1) {
            nearFeature = true
            break
          }
        }
      }
      if (nearFeature) {
        smoothL[idx] = origL[idx]!
        smoothA[idx] = origA[idx]!
        smoothB[idx] = origB[idx]!
      }
    }
  }
}

/**
 * O(1) integral-image Kuwahara filter replaces textured shading with flat cel-art patches.
 */
function runKuwaharaPass(
  mask: Uint8Array,
  srcL: Float32Array,
  srcA: Float32Array,
  srcB: Float32Array,
  cw: number,
  ch: number,
  radius: number,
): { L: Float32Array; a: Float32Array; b: Float32Array } {
  const iw = cw + 1
  const ih = ch + 1
  const sz = iw * ih
  const satM = new Float64Array(sz)
  const satL = new Float64Array(sz)
  const satL2 = new Float64Array(sz)
  const satA = new Float64Array(sz)
  const satA2 = new Float64Array(sz)
  const satB = new Float64Array(sz)
  const satB2 = new Float64Array(sz)

  for (let y = 0; y < ch; y += 1) {
    let rowM = 0
    let rowL = 0
    let rowL2 = 0
    let rowA = 0
    let rowA2 = 0
    let rowB = 0
    let rowB2 = 0
    const srcRow = y * cw
    const outRow = (y + 1) * iw
    const prevRow = y * iw
    for (let x = 0; x < cw; x += 1) {
      const idx = srcRow + x
      if (mask[idx]) {
        const L = srcL[idx]!
        const a = srcA[idx]!
        const b = srcB[idx]!
        rowM += 1
        rowL += L
        rowL2 += L * L
        rowA += a
        rowA2 += a * a
        rowB += b
        rowB2 += b * b
      }
      const o = outRow + x + 1
      const p = prevRow + x + 1
      satM[o] = satM[p]! + rowM
      satL[o] = satL[p]! + rowL
      satL2[o] = satL2[p]! + rowL2
      satA[o] = satA[p]! + rowA
      satA2[o] = satA2[p]! + rowA2
      satB[o] = satB[p]! + rowB
      satB2[o] = satB2[p]! + rowB2
    }
  }

  const outL = new Float32Array(srcL)
  const outA = new Float32Array(srcA)
  const outB = new Float32Array(srcB)

  const query = (sat: Float64Array, x0: number, y0: number, x1: number, y1: number): number =>
    sat[(y1 + 1) * iw + (x1 + 1)]! - sat[y0 * iw + (x1 + 1)]! - sat[(y1 + 1) * iw + x0]! + sat[y0 * iw + x0]!

  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const idx = y * cw + x
      if (!mask[idx]) continue
      const quads: [number, number, number, number][] = [
        [Math.max(0, x - radius), Math.max(0, y - radius), x, y],
        [x, Math.max(0, y - radius), Math.min(cw - 1, x + radius), y],
        [Math.max(0, x - radius), y, x, Math.min(ch - 1, y + radius)],
        [x, y, Math.min(cw - 1, x + radius), Math.min(ch - 1, y + radius)],
      ]
      let bestVar = Infinity
      let bestL = srcL[idx]!
      let bestA = srcA[idx]!
      let bestB = srcB[idx]!

      for (const [x0, y0, x1, y1] of quads) {
        const n = query(satM, x0, y0, x1, y1)
        if (n < 2) continue
        const mL = query(satL, x0, y0, x1, y1) / n
        const mA = query(satA, x0, y0, x1, y1) / n
        const mB = query(satB, x0, y0, x1, y1) / n
        const vL = Math.max(0, query(satL2, x0, y0, x1, y1) / n - mL * mL)
        const vA = Math.max(0, query(satA2, x0, y0, x1, y1) / n - mA * mA)
        const vB = Math.max(0, query(satB2, x0, y0, x1, y1) / n - mB * mB)
        const v = vL + 1.65 * (vA + vB)
        if (v < bestVar) {
          bestVar = v
          bestL = mL
          bestA = mA
          bestB = mB
        }
      }
      outL[idx] = bestL
      outA[idx] = bestA
      outB[idx] = bestB
    }
  }
  return { L: outL, a: outA, b: outB }
}

/**
 * Sparse 3x3 atrous bilateral filter expands the smoothing field across gradient ramps
 * while keeping semantic region boundaries sharp.
 */
function runAtrousBilateralPass(
  mask: Uint8Array,
  srcL: Float32Array,
  srcA: Float32Array,
  srcB: Float32Array,
  cw: number,
  ch: number,
  step: number,
  colorThresh = 0.12,
): { L: Float32Array; a: Float32Array; b: Float32Array } {
  const total = cw * ch
  const outL = new Float32Array(total)
  const outA = new Float32Array(total)
  const outB = new Float32Array(total)
  const colorThreshSq = colorThresh * colorThresh
  const spatialWeights = [
    0.52, 0.78, 0.52,
    0.78, 1.0,  0.78,
    0.52, 0.78, 0.52,
  ]

  for (let y = 0; y < ch; y += 1) {
    for (let x = 0; x < cw; x += 1) {
      const idx = y * cw + x
      if (!mask[idx]) continue
      const cL = srcL[idx]!
      const cA = srcA[idx]!
      const cB = srcB[idx]!
      let sumW = 0
      let accL = 0
      let accA = 0
      let accB = 0

      for (let ky = -1; ky <= 1; ky += 1) {
        const ny = y + ky * step
        if (ny < 0 || ny >= ch) continue
        const rowOff = ny * cw
        const kRow = (ky + 1) * 3
        for (let kx = -1; kx <= 1; kx += 1) {
          const nx = x + kx * step
          if (nx < 0 || nx >= cw) continue
          const nIdx = rowOff + nx
          if (!mask[nIdx]) continue
          const dSq = oklabDistSq(cL, cA, cB, srcL[nIdx]!, srcA[nIdx]!, srcB[nIdx]!)
          if (dSq >= colorThreshSq) continue
          const rangeW = 1 - dSq / colorThreshSq
          const w = (spatialWeights[kRow + kx + 1] ?? 0.52) * rangeW * rangeW
          sumW += w
          accL += srcL[nIdx]! * w
          accA += srcA[nIdx]! * w
          accB += srcB[nIdx]! * w
        }
      }

      if (sumW > 0) {
        outL[idx] = accL / sumW
        outA[idx] = accA / sumW
        outB[idx] = accB / sumW
      } else {
        outL[idx] = cL
        outA[idx] = cA
        outB[idx] = cB
      }
    }
  }
  return { L: outL, a: outA, b: outB }
}

/**
 * Kramer-Bruckner style morphological shock sharpening collapses soft anti-aliased edge ramps
 * into crisp 0px boundaries so downsampled grid cells never pick muddy intermediate colors.
 */
function runShockSharpen(
  mask: Uint8Array,
  srcL: Float32Array,
  srcA: Float32Array,
  srcB: Float32Array,
  cw: number,
  ch: number,
): { L: Float32Array; a: Float32Array; b: Float32Array } {
  const outL = new Float32Array(srcL)
  const outA = new Float32Array(srcA)
  const outB = new Float32Array(srcB)

  for (let y = 1; y < ch - 1; y += 1) {
    for (let x = 1; x < cw - 1; x += 1) {
      const idx = y * cw + x
      if (!mask[idx]) continue
      const cL = srcL[idx]!
      const cA = srcA[idx]!
      const cB = srcB[idx]!

      let minIdx = idx
      let maxIdx = idx
      let minL = cL
      let maxL = cL
      for (const dy of [-1, 0, 1]) {
        for (const dx of [-1, 0, 1]) {
          const nIdx = (y + dy) * cw + (x + dx)
          if (!mask[nIdx]) continue
          const nL = srcL[nIdx]!
          if (nL < minL) { minL = nL; minIdx = nIdx }
          if (nL > maxL) { maxL = nL; maxIdx = nIdx }
        }
      }

      if (maxL - minL < 0.18) continue
      const dMin = oklabDistSq(cL, cA, cB, srcL[minIdx]!, srcA[minIdx]!, srcB[minIdx]!)
      const dMax = oklabDistSq(cL, cA, cB, srcL[maxIdx]!, srcA[maxIdx]!, srcB[maxIdx]!)
      const targetIdx = dMin <= dMax ? minIdx : maxIdx
      outL[idx] = cL * 0.22 + srcL[targetIdx]! * 0.78
      outA[idx] = cA * 0.22 + srcA[targetIdx]! * 0.78
      outB[idx] = cB * 0.22 + srcB[targetIdx]! * 0.78
    }
  }
  return { L: outL, a: outA, b: outB }
}

function polishCelTone(
  mask: Uint8Array,
  L: Float32Array,
  a: Float32Array,
  b: Float32Array,
): void {
  for (let i = 0; i < mask.length; i += 1) {
    if (!mask[i]) continue
    const rawL = L[i]!
    L[i] = rawL < 0.22 ? 0.05 + rawL * 0.76 : rawL
    const c = oklabChroma(a[i]!, b[i]!)
    if (c > 0.018 && c < 0.28) {
      const gain = 1.1
      a[i] = a[i]! * gain
      b[i] = b[i]! * gain
    }
  }
}

/**
 * Extracts only genuine structural dark lines/pupils and eye catchlights without firing
 * on smooth shading borders that would re-introduce mosaic noise.
 */
function computeStructuralFeatures(
  mask: Uint8Array,
  L: Float32Array,
  a: Float32Array,
  b: Float32Array,
  cw: number,
  ch: number,
  targetW: number,
  targetH: number,
): { feature: Float32Array; catchlight: Uint8Array } {
  const total = cw * ch
  const feature = new Float32Array(total)
  const catchlight = new Uint8Array(total)
  const scaleFactor = Math.max(cw / Math.max(1, targetW), ch / Math.max(1, targetH))
  const r = Math.max(2, Math.min(5, Math.round(scaleFactor * 0.9)))
  const ringOffsets: [number, number][] = [
    [-r, -r], [0, -r], [r, -r],
    [-r, 0],           [r, 0],
    [-r, r],  [0, r],  [r, r],
  ]

  for (let y = 0; y < ch; y += 1) {
    const inHeadZone = y < ch * 0.54
    for (let x = 0; x < cw; x += 1) {
      const idx = y * cw + x
      if (!mask[idx]) continue
      let count = 0
      let sumL = 0
      let minRingL = 1
      let sumA = 0
      let sumB = 0

      for (const [dx, dy] of ringOffsets) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || nx >= cw || ny < 0 || ny >= ch) continue
        const nIdx = ny * cw + nx
        if (!mask[nIdx]) continue
        count += 1
        const nL = L[nIdx]!
        sumL += nL
        if (nL < minRingL) minRingL = nL
        sumA += a[nIdx]!
        sumB += b[nIdx]!
      }
      if (count < 3) continue

      const rL = sumL / count
      const rA = sumA / count
      const rB = sumB / count
      const pL = L[idx]!
      const pA = a[idx]!
      const pB = b[idx]!

      // True dark valley (pupil / lash / deep crease) is sharply darker than surrounding region.
      const darkValley = Math.max(0, rL - pL)
      const isDarkDetail = pL < 0.46 && darkValley >= 0.2
      const inEyeBox = inHeadZone && y >= ch * 0.14 && x >= cw * 0.2 && x <= cw * 0.8
      const eyeIrisContrast =
        inEyeBox &&
        pL < 0.64 &&
        Math.sqrt(oklabDistSq(pL, pA, pB, rL, rA, rB)) >= 0.26 &&
        oklabChroma(pA, pB) > 0.06

      let s = 0
      if (isDarkDetail) s = darkValley * 1.45
      if (eyeIrisContrast) s = Math.max(s, 0.26)
      if (inEyeBox) s *= 1.15
      feature[idx] = s

      // Catchlight: bright specular dot nestled directly beside a dark pupil in head zone.
      if (inHeadZone && pL > 0.82 && minRingL < 0.34 && rL < 0.72) {
        catchlight[idx] = 1
      }
    }
  }
  return { feature, catchlight }
}
