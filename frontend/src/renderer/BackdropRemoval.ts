import { oklabChroma, oklabDistSq, rgbToOklab, type OklabColor, type RgbColor } from './ColorSpace'

export type { RgbColor }
export type BgRemovalMode = 'edge' | 'subject'

interface LabBuffer {
  L: Float32Array
  a: Float32Array
  b: Float32Array
  grad: Float32Array
  valley: Float32Array
}

interface CornerSeed {
  idx: number
  isBottom: boolean
  cluster: OklabColor
}

/**
 * Strips image background while preserving interior highlights, white hair, and closed contours.
 */
export function stripSolidBackdrop(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 52,
  mode: BgRemovalMode = 'edge',
): void {
  const total = width * height
  if (total === 0) return

  let transparentCount = 0
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) < 128) transparentCount += 1
  }
  const edgeTransparentRatio = measureEdgeTransparency(data, width, height)
  if (transparentCount / total > 0.08 && edgeTransparentRatio > 0.48) {
    for (let i = 3; i < data.length; i += 4) {
      if ((data[i] ?? 0) < 128) data[i] = 0
    }
    const lab = buildLabBuffer(data, width, height)
    const rimClusters = estimateCornerClusters(data, lab, width, height, true)
    if (rimClusters.length > 0) decontaminateEdges(data, lab, width, height, rimClusters)
    removeIsolatedSpecks(data, width, height)
    return
  }

  const lab = buildLabBuffer(data, width, height)
  if (mode === 'subject') {
    if (!tryUniformCornerBackdrop(data, lab, width, height, total, tolerance)) {
      stripSubjectBackdrop(data, lab, width, height, tolerance)
    }
    removeIsolatedSpecks(data, width, height)
    return
  }

  const topClusters = estimateCornerClusters(data, lab, width, height, true)
  const bottomClusters = estimateCornerClusters(data, lab, width, height, false)
  const allClusters = mergeClusterLists(topClusters, bottomClusters)
  if (allClusters.length === 0) return

  const isChecker = detectCheckerboardBorder(data, lab, width, height, allClusters)
  if (isChecker) {
    const removed = runCheckerboardFlood(data, lab, width, height, allClusters, tolerance)
    applyRemovalWithGuard(data, lab, width, height, removed, total, allClusters)
    return
  }

  const cornerSeeds = collectCornerSeeds(data, lab, width, height, topClusters, bottomClusters)
  if (cornerSeeds.length === 0) return

  const removed = runWallSealedCornerFlood(
    data,
    lab,
    width,
    height,
    cornerSeeds,
    topClusters,
    bottomClusters,
    tolerance,
  )

  applyRemovalWithGuard(data, lab, width, height, removed, total, allClusters, tolerance)
}

function tryUniformCornerBackdrop(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  total: number,
  tolerance: number,
): boolean {
  const topClusters = estimateCornerClusters(data, lab, width, height, true)
  const bottomClusters = estimateCornerClusters(data, lab, width, height, false)
  const allClusters = mergeClusterLists(topClusters, bottomClusters)
  if (allClusters.length === 0) return false
  if (detectCheckerboardBorder(data, lab, width, height, allClusters)) {
    const removed = runCheckerboardFlood(data, lab, width, height, allClusters, tolerance)
    if (removed.length >= total * 0.12) {
      applyRemovalWithGuard(data, lab, width, height, removed, total, allClusters, tolerance)
      return true
    }
    return false
  }
  const cornerSeeds = collectCornerSeeds(data, lab, width, height, topClusters, bottomClusters)
  if (cornerSeeds.length === 0) return false
  const safeTol = Math.min(tolerance, 46)
  const removed = runWallSealedCornerFlood(
    data,
    lab,
    width,
    height,
    cornerSeeds,
    topClusters,
    bottomClusters,
    safeTol,
  )
  if (removed.length < total * 0.055) return false
  applyRemovalWithGuard(data, lab, width, height, removed, total, allClusters, safeTol)
  return true
}

function applyRemovalWithGuard(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  removed: Int32Array,
  total: number,
  clusters: readonly OklabColor[],
  tolerance = 52,
): void {
  if (removed.length === 0) {
    removeIsolatedSpecks(data, width, height)
    return
  }
  const verifiedClusters = summarizeRemovedClusters(lab, removed)
  const holeClusters = verifiedClusters.length > 0 ? verifiedClusters : clusters
  for (let i = 0; i < removed.length; i += 1) {
    data[removed[i]! * 4 + 3] = 0
  }
  if (removed.length > total * 0.12) {
    stripDistinctInteriorHoles(data, lab, width, height, holeClusters, tolerance)
  }
  decontaminateEdges(data, lab, width, height, holeClusters)
  removeIsolatedSpecks(data, width, height)
}

function summarizeRemovedClusters(lab: LabBuffer, removed: Int32Array): OklabColor[] {
  const buckets = new Map<string, { count: number; L: number; a: number; b: number }>()
  const stride = Math.max(1, Math.floor(removed.length / 400))
  let sampled = 0
  for (let i = 0; i < removed.length; i += stride) {
    const idx = removed[i]!
    const pL = lab.L[idx]!
    const pa = lab.a[idx]!
    const pb = lab.b[idx]!
    const key = `${Math.floor(pL * 14)},${Math.floor((pa + 0.4) * 18)},${Math.floor((pb + 0.4) * 18)}`
    const hit = buckets.get(key)
    if (hit) {
      hit.count += 1
      hit.L += pL
      hit.a += pa
      hit.b += pb
    } else {
      buckets.set(key, { count: 1, L: pL, a: pa, b: pb })
    }
    sampled += 1
  }
  if (sampled === 0) return []
  const clusters: OklabColor[] = []
  for (const item of Array.from(buckets.values()).sort((u, v) => v.count - u.count)) {
    if (item.count / sampled < 0.08 && clusters.length > 0) break
    const avg = { L: item.L / item.count, a: item.a / item.count, b: item.b / item.count }
    if (!clusters.some((c) => oklabDistSq(c.L, c.a, c.b, avg.L, avg.a, avg.b) < 0.055 * 0.055)) {
      clusters.push(avg)
    }
    if (clusters.length >= 4) break
  }
  return clusters
}

/**
 * Computes the tight bounding box of opaque pixels within optional clip bounds.
 */
export function findOpaqueBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  clipRect?: { minX: number; minY: number; maxX: number; maxY: number },
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const xStart = Math.max(0, clipRect?.minX ?? 0)
  const yStart = Math.max(0, clipRect?.minY ?? 0)
  const xEnd = Math.min(width - 1, clipRect?.maxX ?? width - 1)
  const yEnd = Math.min(height - 1, clipRect?.maxY ?? height - 1)
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = yStart; y <= yEnd; y += 1) {
    for (let x = xStart; x <= xEnd; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < 110) continue
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  return maxX >= minX && maxY >= minY ? { minX, minY, maxX, maxY } : null
}

function measureEdgeTransparency(data: Uint8ClampedArray, width: number, height: number): number {
  let edgeTotal = 0
  let edgeTrans = 0
  const check = (x: number, y: number): void => {
    edgeTotal += 1
    if ((data[(y * width + x) * 4 + 3] ?? 0) < 128) edgeTrans += 1
  }
  for (let x = 0; x < width; x += 1) {
    check(x, 0)
    if (height > 1) check(x, height - 1)
  }
  for (let y = 1; y < height - 1; y += 1) {
    check(0, y)
    if (width > 1) check(width - 1, y)
  }
  return edgeTotal === 0 ? 0 : edgeTrans / edgeTotal
}

/**
 * Builds OKLab channels plus 1px-line-sensitive gradient and dark-stroke valley maps.
 */
function buildLabBuffer(data: Uint8ClampedArray, width: number, height: number): LabBuffer {
  const total = width * height
  const L = new Float32Array(total)
  const a = new Float32Array(total)
  const b = new Float32Array(total)
  const grad = new Float32Array(total)
  const valley = new Float32Array(total)

  for (let i = 0; i < total; i += 1) {
    const off = i * 4
    const lab = rgbToOklab(data[off] ?? 0, data[off + 1] ?? 0, data[off + 2] ?? 0)
    L[i] = lab.L
    a[i] = lab.a
    b[i] = lab.b
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x
      const pL = L[idx]!
      const pa = a[idx]!
      const pb = b[idx]!

      let maxStepSq = 0
      let maxNeighborL = pL
      if (x > 0) {
        const i = idx - 1
        maxStepSq = Math.max(maxStepSq, oklabDistSq(pL, pa, pb, L[i]!, a[i]!, b[i]!))
        if (L[i]! > maxNeighborL) maxNeighborL = L[i]!
      }
      if (x + 1 < width) {
        const i = idx + 1
        maxStepSq = Math.max(maxStepSq, oklabDistSq(pL, pa, pb, L[i]!, a[i]!, b[i]!))
        if (L[i]! > maxNeighborL) maxNeighborL = L[i]!
      }
      if (y > 0) {
        const i = idx - width
        maxStepSq = Math.max(maxStepSq, oklabDistSq(pL, pa, pb, L[i]!, a[i]!, b[i]!))
        if (L[i]! > maxNeighborL) maxNeighborL = L[i]!
      }
      if (y + 1 < height) {
        const i = idx + width
        maxStepSq = Math.max(maxStepSq, oklabDistSq(pL, pa, pb, L[i]!, a[i]!, b[i]!))
        if (L[i]! > maxNeighborL) maxNeighborL = L[i]!
      }

      let centralGrad = 0
      if (x > 0 && x + 1 < width && y > 0 && y + 1 < height) {
        const dLx = (L[idx + 1]! - L[idx - 1]!) * 0.5
        const dLy = (L[idx + width]! - L[idx - width]!) * 0.5
        const dax = (a[idx + 1]! - a[idx - 1]!) * 0.5
        const day = (a[idx + width]! - a[idx - width]!) * 0.5
        const dbx = (b[idx + 1]! - b[idx - 1]!) * 0.5
        const dby = (b[idx + width]! - b[idx - width]!) * 0.5
        centralGrad = Math.sqrt(
          dLx * dLx + dLy * dLy + 1.65 * (dax * dax + day * day + dbx * dbx + dby * dby),
        )
      }

      // True 1D trough valley at 1px and 2px thickness (catches 1-2px lineart without
      // false-triggering on smooth dark backgrounds bordering bright hair).
      let trough = 0
      if (x > 0 && x + 1 < width) {
        trough = Math.max(trough, Math.min(L[idx - 1]! - pL, L[idx + 1]! - pL))
      }
      if (y > 0 && y + 1 < height) {
        trough = Math.max(trough, Math.min(L[idx - width]! - pL, L[idx + width]! - pL))
      }
      if (x > 1 && x + 2 < width) {
        trough = Math.max(trough, Math.min(L[idx - 2]! - pL, L[idx + 2]! - pL))
      }
      if (y > 1 && y + 2 < height) {
        trough = Math.max(trough, Math.min(L[idx - width * 2]! - pL, L[idx + width * 2]! - pL))
      }
      if (x > 0 && x + 1 < width && y > 0 && y + 1 < height) {
        trough = Math.max(trough, Math.min(L[idx - width - 1]! - pL, L[idx + width + 1]! - pL))
        trough = Math.max(trough, Math.min(L[idx - width + 1]! - pL, L[idx + width - 1]! - pL))
      }

      grad[idx] = Math.max(centralGrad, Math.sqrt(maxStepSq))
      valley[idx] = trough
    }
  }
  return { L, a, b, grad, valley }
}

function estimateCornerClusters(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  topHalf: boolean,
): OklabColor[] {
  const buckets = new Map<string, { count: number; L: number; a: number; b: number }>()
  let totalEdge = 0

  const addPixel = (x: number, y: number): void => {
    const idx = y * width + x
    if ((data[idx * 4 + 3] ?? 0) < 128) return
    const pL = lab.L[idx]!
    const pa = lab.a[idx]!
    const pb = lab.b[idx]!
    const key = `${Math.floor(pL * 14)},${Math.floor((pa + 0.4) * 18)},${Math.floor((pb + 0.4) * 18)}`
    const hit = buckets.get(key)
    if (hit) {
      hit.count += 1
      hit.L += pL
      hit.a += pa
      hit.b += pb
    } else {
      buckets.set(key, { count: 1, L: pL, a: pa, b: pb })
    }
    totalEdge += 1
  }

  const cornerSpanX = Math.max(2, Math.min(18, Math.floor(width * 0.15)))
  const cornerSpanY = Math.max(2, Math.min(16, Math.floor(height * 0.13)))
  const yStart = topHalf ? 0 : Math.max(0, height - cornerSpanY)
  const yEnd = topHalf ? Math.min(height, cornerSpanY) : height
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x < cornerSpanX || x >= width - cornerSpanX) addPixel(x, y)
    }
  }
  if (totalEdge === 0) return []

  const sorted = Array.from(buckets.values()).sort((u, v) => v.count - u.count)
  const clusters: OklabColor[] = []
  for (const item of sorted) {
    if (item.count / totalEdge < 0.08 && clusters.length > 0) break
    const avg: OklabColor = {
      L: item.L / item.count,
      a: item.a / item.count,
      b: item.b / item.count,
    }
    if (!clusters.some((c) => oklabDistSq(c.L, c.a, c.b, avg.L, avg.a, avg.b) < 0.055 * 0.055)) {
      clusters.push(avg)
    }
    if (clusters.length >= 4) break
  }
  return clusters
}

function mergeClusterLists(a: readonly OklabColor[], b: readonly OklabColor[]): OklabColor[] {
  const merged = [...a]
  for (const c of b) {
    if (!merged.some((m) => oklabDistSq(m.L, m.a, m.b, c.L, c.a, c.b) < 0.045 * 0.045)) {
      merged.push(c)
    }
  }
  return merged
}

function detectCheckerboardBorder(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  clusters: readonly OklabColor[],
): boolean {
  if (clusters.length < 2 || width < 16 || height < 16) return false
  const c0 = clusters[0]!
  const c1 = clusters[1]!
  if (oklabChroma(c0.a, c0.b) > 0.018 || oklabChroma(c1.a, c1.b) > 0.018) return false
  const lDiff = Math.abs(c0.L - c1.L)
  if (lDiff < 0.06 || lDiff > 0.45) return false

  const tolSq = 0.04 * 0.04
  let totalC0 = 0
  let totalC1 = 0
  const scanEdge = (count: number, getIdx: (i: number) => number): number => {
    let switches = 0
    let prev = -1
    for (let i = 0; i < count; i += 1) {
      const idx = getIdx(i)
      if ((data[idx * 4 + 3] ?? 0) < 128) continue
      const d0 = oklabDistSq(lab.L[idx]!, lab.a[idx]!, lab.b[idx]!, c0.L, c0.a, c0.b)
      const d1 = oklabDistSq(lab.L[idx]!, lab.a[idx]!, lab.b[idx]!, c1.L, c1.a, c1.b)
      const cur = Math.min(d0, d1) < tolSq ? (d0 <= d1 ? 0 : 1) : -1
      if (cur === 0) totalC0 += 1
      else if (cur === 1) totalC1 += 1
      if (cur >= 0 && prev >= 0 && cur !== prev) switches += 1
      if (cur >= 0) prev = cur
    }
    return switches
  }

  const topSwitches = scanEdge(width, (x) => x)
  const bottomSwitches = scanEdge(width, (x) => (height - 1) * width + x)
  const leftSwitches = scanEdge(height, (y) => y * width)
  const rightSwitches = scanEdge(height, (y) => y * width + width - 1)
  const minHoriz = Math.max(4, Math.floor(width * 0.05))
  const minVert = Math.max(4, Math.floor(height * 0.05))
  if (Math.max(topSwitches, bottomSwitches) < minHoriz) return false
  if (Math.max(leftSwitches, rightSwitches) < minVert) return false

  const minCount = Math.min(totalC0, totalC1)
  const maxCount = Math.max(totalC0, totalC1)
  return maxCount > 0 && minCount >= maxCount * 0.45
}

function runCheckerboardFlood(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  clusters: readonly OklabColor[],
  tolerance: number,
): Int32Array {
  const total = width * height
  const tNorm = Math.max(0.08, Math.min(1.2, tolerance / 95))
  const seedTolSq = (0.018 + tNorm * 0.085) ** 2
  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0

  const pushIfBg = (idx: number): void => {
    if (visited[idx]) return
    if ((data[idx * 4 + 3] ?? 0) < 128 || minClusterDistSq(lab, idx, clusters) <= seedTolSq) {
      visited[idx] = 1
      queue[tail++] = idx
    }
  }

  for (let x = 0; x < width; x += 1) {
    pushIfBg(x)
    pushIfBg((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y += 1) {
    pushIfBg(y * width)
    pushIfBg(y * width + width - 1)
  }

  while (head < tail) {
    const idx = queue[head++]!
    const x = idx % width
    const y = (idx - x) / width
    if (x > 0) pushIfBg(idx - 1)
    if (x + 1 < width) pushIfBg(idx + 1)
    if (y > 0) pushIfBg(idx - width)
    if (y + 1 < height) pushIfBg(idx + width)
  }
  return queue.subarray(0, tail)
}

function collectCornerSeeds(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  topClusters: readonly OklabColor[],
  bottomClusters: readonly OklabColor[],
): CornerSeed[] {
  const seeds: CornerSeed[] = []
  const patch = Math.max(2, Math.min(5, Math.floor(Math.min(width, height) * 0.05)))
  const topTolSq = 0.07 * 0.07

  const addCornerPatch = (
    x0: number,
    y0: number,
    isBottom: boolean,
    clusters: readonly OklabColor[],
  ): void => {
    if (clusters.length === 0) return
    for (let dy = 0; dy < patch; dy += 1) {
      for (let dx = 0; dx < patch; dx += 1) {
        const x = Math.min(width - 1, Math.max(0, x0 + (x0 > 0 ? -dx : dx)))
        const y = Math.min(height - 1, Math.max(0, y0 + (y0 > 0 ? -dy : dy)))
        const idx = y * width + x
        if ((data[idx * 4 + 3] ?? 0) < 128) continue
        if (lab.grad[idx]! > 0.085) continue
        const p = { L: lab.L[idx]!, a: lab.a[idx]!, b: lab.b[idx]! }
        const matched = clusters.find(
          (c) => oklabDistSq(c.L, c.a, c.b, p.L, p.a, p.b) <= topTolSq,
        )
        if (matched) seeds.push({ idx, isBottom, cluster: matched })
      }
    }
  }

  addCornerPatch(0, 0, false, topClusters)
  addCornerPatch(width - 1, 0, false, topClusters)

  // Bottom corners seed only when matching top backdrop OR forming a distinct smooth bottom zone.
  const validBottomClusters = bottomClusters.filter((bc) => {
    const matchesTop = topClusters.some(
      (tc) => oklabDistSq(tc.L, tc.a, tc.b, bc.L, bc.a, bc.b) <= topTolSq,
    )
    if (matchesTop) return true
    return isSmoothBottomEdge(data, lab, width, height, bc)
  })
  addCornerPatch(0, height - 1, true, validBottomClusters)
  addCornerPatch(width - 1, height - 1, true, validBottomClusters)
  return seeds
}

function isSmoothBottomEdge(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  cluster: OklabColor,
): boolean {
  const y = height - 1
  const cornerSpan = Math.max(2, Math.floor(width * 0.16))
  let leftMatch = 0
  let rightMatch = 0
  for (let x = 0; x < cornerSpan; x += 1) {
    const lIdx = y * width + x
    const rIdx = y * width + (width - 1 - x)
    if ((data[lIdx * 4 + 3] ?? 0) >= 128 && oklabDistSq(lab.L[lIdx]!, lab.a[lIdx]!, lab.b[lIdx]!, cluster.L, cluster.a, cluster.b) < 0.055 * 0.055 && lab.grad[lIdx]! < 0.045) {
      leftMatch += 1
    }
    if ((data[rIdx * 4 + 3] ?? 0) >= 128 && oklabDistSq(lab.L[rIdx]!, lab.a[rIdx]!, lab.b[rIdx]!, cluster.L, cluster.a, cluster.b) < 0.055 * 0.055 && lab.grad[rIdx]! < 0.045) {
      rightMatch += 1
    }
  }
  return leftMatch >= Math.max(2, Math.floor(cornerSpan * 0.6)) && rightMatch >= Math.max(2, Math.floor(cornerSpan * 0.6))
}

/**
 * Seals 1px gaps in lineart barriers during corner flood fill so background removal
 * reaches cleanly up to edges without leaving halos or leaking into white hair.
 */
function runWallSealedCornerFlood(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  seeds: readonly CornerSeed[],
  topClusters: readonly OklabColor[],
  bottomClusters: readonly OklabColor[],
  tolerance: number,
): Int32Array {
  const total = width * height
  const visited = new Uint8Array(total)
  const removedList: number[] = []

  const floodWithTolerance = (
    groupSeeds: readonly CornerSeed[],
    tol: number,
    allowIntoHeadCore: boolean,
    rimOnly = false,
  ): number[] => {
    if (groupSeeds.length === 0) return []
    const tNorm = Math.max(0.06, Math.min(1.2, tol / 95))
    const groupClusters = groupSeeds.map((s) => s.cluster)
    const avgClusterL = groupClusters.reduce((acc, c) => acc + c.L, 0) / groupClusters.length
    const avgChroma =
      groupClusters.reduce((acc, c) => acc + oklabChroma(c.a, c.b), 0) / groupClusters.length
    const isPureWhiteBg = avgClusterL >= 0.92 && avgChroma < 0.028

    const rawSeedTol = 0.015 + tNorm * 0.085
    const seedTol = isPureWhiteBg && tol <= 75 ? Math.min(rawSeedTol, 0.036) : rawSeedTol
    const seedTolSq = seedTol * seedTol
    const stepTolSq = Math.max(0.014, 0.012 + tNorm * 0.032) ** 2
    const valleyBarrier = avgClusterL >= 0.9 ? 0.024 : Math.max(0.035, 0.072 - tNorm * 0.024)
    const driftFactor = isPureWhiteBg ? 1.15 : avgClusterL >= 0.82 ? 1.45 : avgClusterL < 0.45 ? 3.5 : 2.85
    const maxDriftSq = (seedTol * driftFactor) ** 2
    const smoothGradCap = avgClusterL < 0.45 ? 0.075 : 0.048

    const barrier = new Uint8Array(total)
    for (let i = 0; i < total; i += 1) {
      if ((data[i * 4 + 3] ?? 0) < 128) continue
      const cDist = minClusterDistSq(lab, i, groupClusters)
      const ch = oklabChroma(lab.a[i]!, lab.b[i]!)
      if (cDist > maxDriftSq || lab.valley[i]! > valleyBarrier || (isPureWhiteBg && ch >= 0.032)) {
        barrier[i] = 1
      }
    }

    const sealed = new Uint8Array(barrier)
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const idx = y * width + x
        if (barrier[idx]) continue
        const horiz = barrier[idx - 1] && barrier[idx + 1]
        const vert = barrier[idx - width] && barrier[idx + width]
        const diag1 = barrier[idx - width - 1] && barrier[idx + width + 1]
        const diag2 = barrier[idx - width + 1] && barrier[idx + width - 1]
        if (horiz || vert || diag1 || diag2) {
          sealed[idx] = 1
          continue
        }
        // On pure-white backdrops, also seal 2px hairline breaks in faint hair outlines.
        if (avgClusterL >= 0.9 && x > 1 && x + 2 < width && y > 1 && y + 2 < height) {
          const h2 = (barrier[idx - 1] && barrier[idx + 2]) || (barrier[idx - 2] && barrier[idx + 1])
          const v2 = (barrier[idx - width] && barrier[idx + width * 2]) || (barrier[idx - width * 2] && barrier[idx + width])
          if (h2 || v2) sealed[idx] = 1
        }
      }
    }

    const localVisited = new Uint8Array(total)
    const queue = new Int32Array(total)
    let head = 0
    let tail = 0

    for (const s of groupSeeds) {
      if (visited[s.idx] || localVisited[s.idx] || barrier[s.idx]) continue
      localVisited[s.idx] = 1
      queue[tail++] = s.idx
    }

    while (head < tail) {
      const idx = queue[head++]!
      const x = idx % width
      const y = (idx - x) / width
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x + 1 < width ? idx + 1 : -1,
        y > 0 ? idx - width : -1,
        y + 1 < height ? idx + width : -1,
      ]
      for (const nIdx of neighbors) {
        if (nIdx < 0 || visited[nIdx] || localVisited[nIdx] || sealed[nIdx]) continue
        if (rimOnly) {
          const nx = nIdx % width
          const ny = (nIdx - nx) / width
          if (ny > height * 0.26 || (nx >= width * 0.24 && nx <= width * 0.76)) continue
        }
        if ((data[nIdx * 4 + 3] ?? 0) < 128) {
          localVisited[nIdx] = 1
          queue[tail++] = nIdx
          continue
        }
        const cDist = minClusterDistSq(lab, nIdx, groupClusters)
        const stepDist = oklabDistSq(
          lab.L[idx]!, lab.a[idx]!, lab.b[idx]!,
          lab.L[nIdx]!, lab.a[nIdx]!, lab.b[nIdx]!,
        )
        const smoothGradientStep =
          cDist <= maxDriftSq && stepDist <= stepTolSq * 0.75 && lab.grad[nIdx]! <= smoothGradCap
        if ((cDist <= seedTolSq && stepDist <= stepTolSq) || smoothGradientStep) {
          localVisited[nIdx] = 1
          queue[tail++] = nIdx
        }
      }
    }

    const res = queue.subarray(0, tail)
    if (res.length >= total * 0.85) return []
    if (!allowIntoHeadCore && entersHeadCore(res, width, height)) return []
    return Array.from(res)
  }

  const commitGroup = (groupSeeds: readonly CornerSeed[], allowIntoHeadCore: boolean): void => {
    if (groupSeeds.length === 0) return
    const plans: [number, boolean, boolean][] = [
      [tolerance, allowIntoHeadCore, false],
      [Math.max(18, Math.round(tolerance * 0.45)), allowIntoHeadCore, false],
      [12, allowIntoHeadCore, false],
      [12, false, false],
      [12, false, true],
    ]
    let res: number[] = []
    for (const [tol, allowCore, rimOnly] of plans) {
      const attempt = floodWithTolerance(groupSeeds, tol, allowCore, rimOnly)
      if (attempt.length === 0) continue
      const combined = new Int32Array(removedList.length + attempt.length)
      combined.set(removedList, 0)
      combined.set(attempt, removedList.length)
      if (combined.length < total * 0.85 && !wouldShatterCoreSubject(data, width, height, combined)) {
        res = attempt
        break
      }
    }
    for (const idx of res) {
      if (!visited[idx]) {
        visited[idx] = 1
        removedList.push(idx)
      }
    }
  }

  const topSeeds = seeds.filter((s) => !s.isBottom)
  const bottomSeeds = seeds.filter((s) => s.isBottom)
  commitGroup(topSeeds.filter((s) => s.idx % width < width / 2), true)
  commitGroup(topSeeds.filter((s) => s.idx % width >= width / 2), true)

  const allowBottomCore = bottomClusters.length === 0 && topClusters.length > 0 && bottomSeeds.every((s) => visited[s.idx])
  commitGroup(bottomSeeds.filter((s) => s.idx % width < width / 2), allowBottomCore)
  commitGroup(bottomSeeds.filter((s) => s.idx % width >= width / 2), allowBottomCore)

  // Probe trapped lateral sky/background pockets along left/right edges & bottom margins.
  if (topClusters.length > 0 && removedList.length > total * 0.04) {
    const pocketTolSq = (0.015 + Math.max(0.06, Math.min(1.2, tolerance / 95)) * 0.075) ** 2
    const trySidePocket = (idx: number): void => {
      if (visited[idx] || (data[idx * 4 + 3] ?? 0) < 128 || lab.grad[idx]! > 0.045) return
      const matched = topClusters.find(
        (c) => oklabDistSq(c.L, c.a, c.b, lab.L[idx]!, lab.a[idx]!, lab.b[idx]!) <= pocketTolSq * 0.65,
      )
      if (!matched) return
      commitGroup([{ idx, isBottom: false, cluster: matched }], false)
    }
    for (let y = 2; y < height - 2; y += 3) {
      trySidePocket(y * width)
      trySidePocket(y * width + width - 1)
    }
    for (let x = 2; x < width - 2; x += 3) {
      if (x < width * 0.34 || x > width * 0.66) {
        trySidePocket((height - 1) * width + x)
      }
    }
  }

  return Int32Array.from(removedList)
}

function entersHeadCore(indices: readonly number[] | Int32Array, width: number, height: number): boolean {
  if (indices.length === 0) return false
  const xMin = Math.floor(width * 0.32)
  const xMax = Math.ceil(width * 0.68)
  const yMin = Math.floor(height * 0.16)
  const yMax = Math.ceil(height * 0.66)
  const coreArea = Math.max(1, (xMax - xMin + 1) * (yMax - yMin + 1))
  let hits = 0
  for (const idx of indices) {
    const x = idx % width
    const y = (idx - x) / width
    if (x >= xMin && x <= xMax && y >= yMin && y <= yMax) hits += 1
  }
  return hits / coreArea > 0.04
}

/**
 * Detects when flood removal leaked into a portrait's hair/face and shattered the core
 * subject into disconnected eye/mouth fragments.
 */
function wouldShatterCoreSubject(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  removed: Int32Array,
): boolean {
  if (removed.length === 0) return false
  const total = width * height
  const isRemoved = new Uint8Array(total)
  for (let i = 0; i < removed.length; i += 1) isRemoved[removed[i]!] = 1

  const x0 = Math.floor(width * 0.25)
  const x1 = Math.ceil(width * 0.75)
  const y0 = Math.floor(height * 0.14)
  const y1 = Math.ceil(height * 0.62)

  // Count how many corner pixels were removed vs how much interior head-zone got hollowed out.
  let coreRemoved = 0
  let coreOpaque = 0
  let topCenterSurviving = 0
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const idx = y * width + x
      if ((data[idx * 4 + 3] ?? 0) < 128) continue
      if (isRemoved[idx]) {
        coreRemoved += 1
      } else {
        coreOpaque += 1
        if (y < height * 0.28) topCenterSurviving += 1
      }
    }
  }
  const coreTotal = coreRemoved + coreOpaque
  if (coreTotal === 0) return false

  // If the core hair/face zone was hollowed out while portrait lower torso/hair borders remain, it leaked!
  const coreDropRatio = coreRemoved / coreTotal
  if (coreDropRatio <= 0.32) return false

  let outerFrameOpaque = 0
  let outerFrameTotal = 0
  for (let y = 0; y < y0; y += 1) {
    for (let x = Math.floor(width * 0.22); x <= Math.ceil(width * 0.78); x += 1) {
      const idx = y * width + x
      if ((data[idx * 4 + 3] ?? 0) < 128) continue
      outerFrameTotal += 1
      if (!isRemoved[idx]) outerFrameOpaque += 1
    }
  }
  let lowerBodyOpaque = 0
  let lowerBodyTotal = 0
  for (let y = y1 + 1; y < height; y += 1) {
    for (let x = Math.floor(width * 0.2); x <= Math.ceil(width * 0.8); x += 1) {
      const idx = y * width + x
      if ((data[idx * 4 + 3] ?? 0) < 128) continue
      lowerBodyTotal += 1
      if (!isRemoved[idx]) lowerBodyOpaque += 1
    }
  }
  const hasTopHairFragments = outerFrameTotal > 0 && outerFrameOpaque / outerFrameTotal > 0.04
  const hasPortraitLowerBody = lowerBodyTotal > 0 && lowerBodyOpaque / lowerBodyTotal > 0.32
  if (coreDropRatio > 0.38 && (hasTopHairFragments || hasPortraitLowerBody || topCenterSurviving > 3)) {
    return true
  }

  // Verify whether remaining pixels inside the image actually have disconnected fragments.
  let smallCoreFragments = 0
  const seen = new Uint8Array(total)
  const q = new Int32Array(total)
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const start = y * width + x
      if (seen[start] || isRemoved[start] || (data[start * 4 + 3] ?? 0) < 128) continue
      let h = 0
      let t = 0
      seen[start] = 1
      q[t++] = start
      while (h < t) {
        const cur = q[h++]!
        const cx = cur % width
        const cy = (cur - cx) / width
        for (const n of [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < width ? cur + 1 : -1,
          cy > 0 ? cur - width : -1,
          cy + 1 < height ? cur + width : -1,
        ]) {
          if (n >= 0 && !seen[n] && !isRemoved[n] && (data[n * 4 + 3] ?? 0) >= 128) {
            seen[n] = 1
            q[t++] = n
          }
        }
      }
      if (t < total * 0.08) smallCoreFragments += 1
    }
  }
  return smallCoreFragments >= 2 || (coreDropRatio > 0.5 && smallCoreFragments >= 1)
}

function stripDistinctInteriorHoles(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  clusters: readonly OklabColor[],
  tolerance: number,
): void {
  if (clusters.length === 0) return

  const holeTolSq = (0.018 + (tolerance / 95) * 0.065) ** 2
  const whiteHoleTolSq = 0.028 * 0.028
  const total = width * height
  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)

  for (let start = 0; start < total; start += 1) {
    if (visited[start] || (data[start * 4 + 3] ?? 0) < 128) continue
    if (minClusterDistSq(lab, start, clusters) > holeTolSq) continue

    let head = 0
    let tail = 0
    let touchesBorder = false
    let sumX = 0
    let sumL = 0
    visited[start] = 1
    queue[tail++] = start

    while (head < tail) {
      const idx = queue[head++]!
      const x = idx % width
      const y = (idx - x) / width
      sumX += x
      sumL += lab.L[idx]!
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) touchesBorder = true
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x + 1 < width ? idx + 1 : -1,
        y > 0 ? idx - width : -1,
        y + 1 < height ? idx + width : -1,
      ]
      for (const nIdx of neighbors) {
        if (nIdx < 0 || visited[nIdx] || (data[nIdx * 4 + 3] ?? 0) < 128) continue
        if (minClusterDistSq(lab, nIdx, clusters) <= holeTolSq) {
          visited[nIdx] = 1
          queue[tail++] = nIdx
        }
      }
    }

    if (touchesBorder || tail < 8 || tail >= total * 0.18) continue
    const avgX = sumX / tail
    const avgL = sumL / tail
    const isLateralPocket = avgX < width * 0.34 || avgX > width * 0.66
    const isWhiteLike = avgL >= 0.84
    if (isWhiteLike) {
      // Only strip enclosed white pockets outside torso/face spine when matching pure corner backdrop.
      const closeWhite = minClusterDistSq(lab, start, clusters) <= whiteHoleTolSq
      if (!isLateralPocket || !closeWhite) continue
    }
    for (let i = 0; i < tail; i += 1) {
      data[queue[i]! * 4 + 3] = 0
    }
  }
}

/**
 * Extracts foreground subjects on complex/textured backgrounds using color models,
 * border-anchored Minimum Barrier Distance (MBD), and edge-aware MRF relaxation.
 */
function stripSubjectBackdrop(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  tolerance: number,
): void {
  const total = width * height
  const bgSeeds: OklabColor[] = []
  const bins = 16
  const bgHist = new Float32Array(bins * bins * bins)
  const fgHist = new Float32Array(bins * bins * bins)

  const binOf = (L: number, a: number, b: number): number => {
    const bL = Math.max(0, Math.min(bins - 1, Math.floor(L * bins)))
    const ba = Math.max(0, Math.min(bins - 1, Math.floor(((a + 0.35) / 0.7) * bins)))
    const bb = Math.max(0, Math.min(bins - 1, Math.floor(((b + 0.35) / 0.7) * bins)))
    return (bL * bins + ba) * bins + bb
  }

  const mbd = computeMinimumBarrierDistance(lab, width, height)
  const step = Math.max(1, Math.floor(Math.min(width, height) / 56))
  let bgTotal = 0
  let fgTotal = 0

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = y * width + x
      if ((data[idx * 4 + 3] ?? 0) < 128) continue
      const nx = x / Math.max(1, width - 1)
      const ny = y / Math.max(1, height - 1)
      // Sample upper/corner margins plus extreme outer side/bottom-corner rims without touching lower torso/hair.
      const inRim =
        (ny < 0.38 && (nx < 0.09 || nx > 0.91)) ||
        (ny < 0.14 && (nx < 0.22 || nx > 0.78)) ||
        (ny < 0.72 && (nx < 0.04 || nx > 0.96)) ||
        (ny > 0.88 && (nx < 0.07 || nx > 0.93))
      if (inRim) {
        const L = lab.L[idx]!
        const a = lab.a[idx]!
        const b = lab.b[idx]!
        bgHist[binOf(L, a, b)] += 1
        bgTotal += 1
        addSampleCluster(bgSeeds, { L, a, b }, 16)
      }
      const inSpine = nx >= 0.32 && nx <= 0.68 && ny >= 0.14 && ny <= 0.9
      const interiorSubject = mbd[idx]! >= 0.09 && nx >= 0.14 && nx <= 0.86 && ny >= 0.12 && ny <= 0.92
      const matchesRim = mbd[idx]! < 0.11 && bgSeeds.some(
        (c) => oklabDistSq(c.L, c.a, c.b, lab.L[idx]!, lab.a[idx]!, lab.b[idx]!) < 0.032 * 0.032,
      )
      if (!matchesRim && (interiorSubject || (inSpine && (mbd[idx]! >= 0.065 || (nx >= 0.38 && nx <= 0.62 && ny >= 0.2 && ny <= 0.85))))) {
        const L = lab.L[idx]!
        const a = lab.a[idx]!
        const b = lab.b[idx]!
        const w = mbd[idx]! >= 0.14 ? 2.2 : 1.0
        fgHist[binOf(L, a, b)] += w
        fgTotal += w
      }
    }
  }
  if (bgTotal === 0 || fgTotal === 0) return

  const logLikelihood = (idx: number): number => {
    const bin = binOf(lab.L[idx]!, lab.a[idx]!, lab.b[idx]!)
    const pFg = (fgHist[bin]! + 0.15) / (fgTotal + 15)
    const pBg = (bgHist[bin]! + 0.15) / (bgTotal + 15)
    return Math.max(-2.2, Math.min(2.2, Math.log(pFg / pBg))) * 0.025
  }

  const bias = ((tolerance - 54) / 95) * 0.024
  let fgMask = new Uint8Array(total)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x
      if ((data[idx * 4 + 3] ?? 0) < 128) continue
      const nx = x / Math.max(1, width - 1) - 0.5
      const ny = y / Math.max(1, height - 1) - 0.5
      const ll = logLikelihood(idx)
      const mbdBoost = Math.max(0, Math.min(0.32, (mbd[idx]! - 0.065) * 0.68))
      const corePrior =
        Math.abs(nx) <= 0.24 && ny >= -0.38 && ny <= 0.5
          ? 0.034 * (1 - (nx / 0.26) ** 2)
          : 0
      const lineBoost = lab.L[idx]! < 0.32 && mbd[idx]! >= 0.035 && Math.abs(nx) <= 0.36 ? 0.025 : 0
      const borderPenalty = Math.abs(nx) > 0.41 || ny < -0.45 ? 0.022 : 0
      fgMask[idx] = ll + mbdBoost + corePrior + lineBoost - borderPenalty - bias > 0 ? 1 : 0
    }
  }

  for (let iter = 0; iter < 6; iter += 1) {
    const next = new Uint8Array(total)
    for (let x = 0; x < width; x += 1) {
      const bottomIdx = (height - 1) * width + x
      next[bottomIdx] = fgMask[bottomIdx] ?? 0
    }
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const idx = y * width + x
        if ((data[idx * 4 + 3] ?? 0) < 128) continue
        const ll = logLikelihood(idx)
        let neighborScore = 0
        for (const d of [-1, 1, -width, width]) {
          const nIdx = idx + d
          if ((data[nIdx * 4 + 3] ?? 0) < 128) {
            neighborScore -= 0.4
            continue
          }
          const diff = oklabDistSq(
            lab.L[idx]!, lab.a[idx]!, lab.b[idx]!,
            lab.L[nIdx]!, lab.a[nIdx]!, lab.b[nIdx]!,
          )
          const affinity = Math.exp(-diff / 0.007)
          neighborScore += (fgMask[nIdx] ? 1 : -1) * affinity
        }
        const nx = x / Math.max(1, width - 1) - 0.5
        const ny = y / Math.max(1, height - 1) - 0.5
        const corePrior =
          Math.abs(nx) <= 0.24 && ny >= -0.38 && ny <= 0.5
            ? 0.032 * (1 - (nx / 0.26) ** 2)
            : 0.012 * (0.16 - nx * nx * 2.0)
        const mbdBoost = Math.max(0, Math.min(0.32, (mbd[idx]! - 0.065) * 0.68))
        next[idx] = (ll + mbdBoost + corePrior - bias) * 55 + neighborScore > 0 ? 1 : 0
      }
    }
    fgMask = next
  }

  smoothForegroundMask(fgMask, width, height)
  fillSmallForegroundHoles(fgMask, width, height)

  let fgCount = 0
  for (let i = 0; i < total; i += 1) if (fgMask[i]) fgCount += 1
  if (fgCount < total * 0.03) return

  for (let i = 0; i < total; i += 1) {
    if (!fgMask[i]) data[i * 4 + 3] = 0
  }
  decontaminateEdges(data, lab, width, height, bgSeeds)
}

function computeMinimumBarrierDistance(
  lab: LabBuffer,
  width: number,
  height: number,
): Float32Array {
  const total = width * height
  const dist = new Float32Array(total).fill(1e6)
  const minL = new Float32Array(total)
  const maxL = new Float32Array(total)
  const minA = new Float32Array(total)
  const maxA = new Float32Array(total)
  const minB = new Float32Array(total)
  const maxB = new Float32Array(total)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x
      minL[idx] = maxL[idx] = lab.L[idx]!
      minA[idx] = maxA[idx] = lab.a[idx]!
      minB[idx] = maxB[idx] = lab.b[idx]!
      // Seed MBD=0 on top/side rims and bottom corners only so a portrait torso on y=height-1
      // never leaks zero-barrier paths upward into face/shirt pixels.
      const isBottomCorner = y === height - 1 && (x < width * 0.14 || x > width * 0.86)
      if (x === 0 || y === 0 || x === width - 1 || isBottomCorner) {
        dist[idx] = 0
      }
    }
  }

  const relax = (idx: number, nIdx: number): void => {
    const nMinL = Math.min(minL[nIdx]!, lab.L[idx]!)
    const nMaxL = Math.max(maxL[nIdx]!, lab.L[idx]!)
    const nMinA = Math.min(minA[nIdx]!, lab.a[idx]!)
    const nMaxA = Math.max(maxA[nIdx]!, lab.a[idx]!)
    const nMinB = Math.min(minB[nIdx]!, lab.b[idx]!)
    const nMaxB = Math.max(maxB[nIdx]!, lab.b[idx]!)
    const cand = (nMaxL - nMinL) + 1.1 * ((nMaxA - nMinA) + (nMaxB - nMinB))
    if (cand < dist[idx]!) {
      dist[idx] = cand
      minL[idx] = nMinL
      maxL[idx] = nMaxL
      minA[idx] = nMinA
      maxA[idx] = nMaxA
      minB[idx] = nMinB
      maxB[idx] = nMaxB
    }
  }

  for (let pass = 0; pass < 3; pass += 1) {
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const idx = y * width + x
        relax(idx, idx - 1)
        relax(idx, idx - width)
      }
    }
    for (let y = height - 2; y >= 1; y -= 1) {
      for (let x = width - 2; x >= 1; x -= 1) {
        const idx = y * width + x
        relax(idx, idx + 1)
        relax(idx, idx + width)
      }
    }
  }
  return dist
}

function smoothForegroundMask(fgMask: Uint8Array, width: number, height: number): void {
  const copy = new Uint8Array(fgMask)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let count = 0
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (copy[(y + dy) * width + (x + dx)]) count += 1
        }
      }
      const idx = y * width + x
      if (copy[idx] && count <= 3) fgMask[idx] = 0
      else if (!copy[idx] && count >= 6) fgMask[idx] = 1
    }
  }
}

function fillSmallForegroundHoles(fgMask: Uint8Array, width: number, height: number): void {
  const total = width * height
  const exterior = new Uint8Array(total)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0

  const seed = (idx: number): void => {
    if (!fgMask[idx] && !exterior[idx]) {
      exterior[idx] = 1
      queue[tail++] = idx
    }
  }
  for (let x = 0; x < width; x += 1) {
    seed(x)
    seed((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y += 1) {
    seed(y * width)
    seed(y * width + width - 1)
  }
  while (head < tail) {
    const idx = queue[head++]!
    const x = idx % width
    const y = (idx - x) / width
    if (x > 0) seed(idx - 1)
    if (x + 1 < width) seed(idx + 1)
    if (y > 0) seed(idx - width)
    if (y + 1 < height) seed(idx + width)
  }

  for (let i = 0; i < total; i += 1) {
    if (!fgMask[i] && !exterior[i]) fgMask[i] = 1
  }
}

function addSampleCluster(clusters: OklabColor[], sample: OklabColor, maxCount: number): void {
  if (clusters.some((c) => oklabDistSq(c.L, c.a, c.b, sample.L, sample.a, sample.b) < 0.045 * 0.045)) {
    return
  }
  if (clusters.length < maxCount) clusters.push(sample)
}

function decontaminateEdges(
  data: Uint8ClampedArray,
  lab: LabBuffer,
  width: number,
  height: number,
  bgClusters: readonly OklabColor[],
): void {
  const fringeTolSq = 0.055 * 0.055
  const sameColorSq = 0.032 * 0.032
  const updates: { idx: number; srcIdx: number }[] = []

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = y * width + x
      if ((data[idx * 4 + 3] ?? 0) < 128) continue
      const touchesTrans =
        (data[(idx - 1) * 4 + 3] ?? 0) < 128 ||
        (data[(idx + 1) * 4 + 3] ?? 0) < 128 ||
        (data[(idx - width) * 4 + 3] ?? 0) < 128 ||
        (data[(idx + width) * 4 + 3] ?? 0) < 128
      if (!touchesTrans) continue

      const selfBgDist = minClusterDistSq(lab, idx, bgClusters)
      if (selfBgDist > fringeTolSq) continue

      let similarPeers = 0
      let bestInterior = -1
      let bestBgDist = selfBgDist
      for (const dy of [-1, 0, 1]) {
        for (const dx of [-1, 0, 1]) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          const ny = y + dy
          const nIdx = ny * width + nx
          if ((data[nIdx * 4 + 3] ?? 0) < 128) continue
          const selfSim = oklabDistSq(
            lab.L[idx]!, lab.a[idx]!, lab.b[idx]!,
            lab.L[nIdx]!, lab.a[nIdx]!, lab.b[nIdx]!,
          )
          if (selfSim <= sameColorSq) similarPeers += 1

          const isInterior =
            nx > 0 &&
            nx < width - 1 &&
            ny > 0 &&
            ny < height - 1 &&
            (data[(nIdx - 1) * 4 + 3] ?? 0) >= 128 &&
            (data[(nIdx + 1) * 4 + 3] ?? 0) >= 128 &&
            (data[(nIdx - width) * 4 + 3] ?? 0) >= 128 &&
            (data[(nIdx + width) * 4 + 3] ?? 0) >= 128
          if (!isInterior) continue
          const nBgDist = minClusterDistSq(lab, nIdx, bgClusters)
          if (nBgDist > bestBgDist * 2.4) {
            bestBgDist = nBgDist
            bestInterior = nIdx
          }
        }
      }
      if (similarPeers <= 1 && bestInterior >= 0) updates.push({ idx, srcIdx: bestInterior })
    }
  }

  for (const { idx, srcIdx } of updates) {
    const off = idx * 4
    const sOff = srcIdx * 4
    data[off] = data[sOff] ?? 0
    data[off + 1] = data[sOff + 1] ?? 0
    data[off + 2] = data[sOff + 2] ?? 0
  }
}

function removeIsolatedSpecks(data: Uint8ClampedArray, width: number, height: number): void {
  const total = width * height
  const compId = new Int32Array(total).fill(-1)
  const queue = new Int32Array(total)
  interface Component {
    id: number
    area: number
    minX: number
    minY: number
    maxX: number
    maxY: number
  }
  const components: Component[] = []

  for (let start = 0; start < total; start += 1) {
    if (compId[start] !== -1 || (data[start * 4 + 3] ?? 0) < 128) continue
    const id = components.length
    let head = 0
    let tail = 0
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    compId[start] = id
    queue[tail++] = start

    while (head < tail) {
      const idx = queue[head++]!
      const x = idx % width
      const y = (idx - x) / width
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y

      for (const dy of [-1, 0, 1]) {
        for (const dx of [-1, 0, 1]) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
          const nIdx = ny * width + nx
          if (compId[nIdx] === -1 && (data[nIdx * 4 + 3] ?? 0) >= 128) {
            compId[nIdx] = id
            queue[tail++] = nIdx
          }
        }
      }
    }
    components.push({ id, area: tail, minX, minY, maxX, maxY })
  }

  if (components.length <= 1) return
  let main = components[0]!
  for (const c of components) {
    if (c.area > main.area) main = c
  }

  const margin = Math.max(4, Math.round(Math.min(width, height) * 0.08))
  const minKeepArea = Math.max(4, Math.round(main.area * 0.008))
  const keep = new Uint8Array(components.length)

  for (const c of components) {
    const nearMain =
      c.maxX >= main.minX - margin &&
      c.minX <= main.maxX + margin &&
      c.maxY >= main.minY - margin &&
      c.minY <= main.maxY + margin
    if (c.id === main.id || c.area >= minKeepArea || (nearMain && c.area >= 3)) {
      keep[c.id] = 1
    }
  }

  for (let i = 0; i < total; i += 1) {
    const id = compId[i]!
    if (id >= 0 && !keep[id]) data[i * 4 + 3] = 0
  }
}

function minClusterDistSq(lab: LabBuffer, idx: number, clusters: readonly OklabColor[]): number {
  const L = lab.L[idx]!
  const a = lab.a[idx]!
  const b = lab.b[idx]!
  let best = Infinity
  for (const c of clusters) {
    const d = oklabDistSq(L, a, b, c.L, c.a, c.b)
    if (d < best) best = d
  }
  return best
}
