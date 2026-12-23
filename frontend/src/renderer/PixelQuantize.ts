import type { CustomSpriteData } from '../utils/types'
import { oklabChroma, oklabDistSq, oklabToRgb, rgbToHex, type OklabColor, type RgbColor } from './ColorSpace'
import type { GridCellSample } from './PixelPreprocess'

const TOKEN_CHARS = 'ABCDEFGHIJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'

/**
 * Quantizes sampled sprite cells into a cohesive cel palette, cleans pixel-art speckles and
 * silhouette spurs, and adds a harmonized exterior outline without double-thick dark rims.
 */
export function encodeSpriteGrid(
  grid: readonly (readonly (GridCellSample | null)[])[],
  addOutline: boolean,
  cols: number,
  rows: number,
  maxColors: number,
  name: string,
): CustomSpriteData {
  interface WeightedBucket {
    L: number
    a: number
    b: number
    weight: number
    count: number
  }
  const buckets: WeightedBucket[] = []

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const cell = grid[y]?.[x]
      if (!cell) continue
      const { L, a, b } = cell.color
      const weight =
        1 +
        (cell.isFeature ? 2.8 : 0) +
        (cell.isCatchlight ? 2.2 : 0) +
        2.0 * oklabChroma(a, b)
      const hit = buckets.find((u) => oklabDistSq(u.L, u.a, u.b, L, a, b) <= 0.02 * 0.02)
      if (hit) {
        const nextW = hit.weight + weight
        hit.L = (hit.L * hit.weight + L * weight) / nextW
        hit.a = (hit.a * hit.weight + a * weight) / nextW
        hit.b = (hit.b * hit.weight + b * weight) / nextW
        hit.weight = nextW
        hit.count += 1
      } else {
        buckets.push({ L, a, b, weight, count: 1 })
      }
    }
  }

  const centroids = quantizeOklabPalette(buckets, maxColors)
  const tokenGrid: string[][] = grid.map((row) =>
    row.map((cell) => {
      if (!cell) return '.'
      const idx = nearestCentroidIndex(cell.color, centroids)
      return TOKEN_CHARS[idx] ?? 'X'
    }),
  )

  cleanupClusterSpeckles(tokenGrid, grid, centroids, cols, rows)
  polishSilhouette(tokenGrid, grid, cols, rows)
  const outlineMask = addOutline ? computeCleanOutlineMask(tokenGrid, grid, cols, rows) : null

  const usedTokens = new Set<string>()
  const spriteRows = tokenGrid.map((row, y) =>
    row
      .map((ch, x) => {
        if (ch !== '.') {
          usedTokens.add(ch)
          return ch
        }
        return outlineMask?.[y]?.[x] ? 'O' : '.'
      })
      .join(''),
  )

  const palette: Record<string, string> = {}
  if (outlineMask && spriteRows.some((r) => r.includes('O'))) {
    palette.O = computeHarmonizedOutlineColor(tokenGrid, centroids)
  }
  centroids.forEach((c, idx) => {
    const token = TOKEN_CHARS[idx] ?? 'X'
    if (usedTokens.has(token)) {
      const rgb: RgbColor = oklabToRgb(c.L, c.a, c.b)
      palette[token] = rgbToHex(rgb)
    }
  })

  return { name, width: cols, height: rows, rows: spriteRows, palette }
}

function quantizeOklabPalette(
  buckets: readonly { L: number; a: number; b: number; weight: number; count: number }[],
  maxColors: number,
): OklabColor[] {
  if (buckets.length === 0) return []
  if (buckets.length <= maxColors) {
    return buckets.map((b) => ({ L: b.L, a: b.a, b: b.b }))
  }

  const minSep = maxColors <= 12 ? 0.046 : maxColors <= 16 ? 0.036 : maxColors <= 24 ? 0.030 : 0.024
  const minSepSq = minSep * minSep
  const centroids: OklabColor[] = []
  let first = buckets[0]!
  for (const b of buckets) {
    if (b.weight > first.weight) first = b
  }
  centroids.push({ L: first.L, a: first.a, b: first.b })

  while (centroids.length < maxColors) {
    let bestBucket = buckets[0]!
    let bestScore = -1
    let bestRawDist = 0
    for (const b of buckets) {
      let minDist = Infinity
      for (const c of centroids) {
        const d = oklabDistSq(b.L, b.a, b.b, c.L, c.a, c.b)
        if (d < minDist) minDist = d
      }
      const score = b.weight * minDist
      if (minDist >= minSepSq && score > bestScore) {
        bestScore = score
        bestBucket = b
        bestRawDist = minDist
      }
    }
    if (bestScore <= 1e-6 || bestRawDist < minSepSq) break
    centroids.push({ L: bestBucket.L, a: bestBucket.a, b: bestBucket.b })
  }

  const assignments = new Int32Array(buckets.length)
  const clusterWeights = new Float64Array(centroids.length)

  for (let iter = 0; iter < 12; iter += 1) {
    for (let i = 0; i < buckets.length; i += 1) {
      const b = buckets[i]!
      assignments[i] = nearestCentroidIndex({ L: b.L, a: b.a, b: b.b }, centroids)
    }

    const sums = centroids.map(() => ({ L: 0, a: 0, b: 0, w: 0 }))
    for (let i = 0; i < buckets.length; i += 1) {
      const b = buckets[i]!
      const s = sums[assignments[i]!]!
      s.L += b.L * b.weight
      s.a += b.a * b.weight
      s.b += b.b * b.weight
      s.w += b.weight
    }

    for (let k = 0; k < centroids.length; k += 1) {
      const s = sums[k]!
      clusterWeights[k] = s.w
      if (s.w > 0) {
        centroids[k] = { L: s.L / s.w, a: s.a / s.w, b: s.b / s.w }
      }
    }
  }

  const mergeDist = maxColors <= 12 ? 0.038 : maxColors <= 16 ? 0.030 : maxColors <= 24 ? 0.025 : 0.020
  return mergeCloseCentroids(centroids, clusterWeights, mergeDist)
}

function mergeCloseCentroids(
  centroids: OklabColor[],
  weights: Float64Array,
  minDist: number,
): OklabColor[] {
  const minDistSq = minDist * minDist
  const sameHueDistSq = (minDist * 1.42) ** 2
  const indexed = centroids
    .map((c, i) => ({ c, w: weights[i] ?? 1 }))
    .sort((u, v) => v.w - u.w)
  const kept: OklabColor[] = []
  for (const item of indexed) {
    const c = item.c
    const chromaC = oklabChroma(c.a, c.b)
    const merged = kept.some((k) => {
      const dSq = oklabDistSq(k.L, k.a, k.b, c.L, c.a, c.b)
      if (dSq < minDistSq) return true
      if (dSq >= sameHueDistSq) return false
      const chromaK = oklabChroma(k.a, k.b)
      // Collapse close same-hue shading twins (e.g. cyan hair bands) while preserving distinct pastel/eye hues.
      if (chromaC < 0.02 || chromaK < 0.02) return false
      const cosAngle = (k.a * c.a + k.b * c.b) / (chromaK * chromaC)
      return cosAngle > 0.92 && Math.abs(k.L - c.L) < 0.07
    })
    if (!merged) kept.push(c)
  }
  return kept
}

function nearestCentroidIndex(color: OklabColor, centroids: readonly OklabColor[]): number {
  let bestIdx = 0
  let bestDist = Infinity
  for (let i = 0; i < centroids.length; i += 1) {
    const c = centroids[i]!
    const d = oklabDistSq(color.L, color.a, color.b, c.L, c.a, c.b)
    if (d < bestDist) {
      bestDist = d
      bestIdx = i
    }
  }
  return bestIdx
}

/**
 * Eliminates isolated 1-2px non-feature color noise inside hair/skin/cloth regions so
 * quantized tones read as deliberate flat pixel-art clusters rather than mosaic confetti.
 */
function cleanupClusterSpeckles(
  tokenGrid: string[][],
  sourceGrid: readonly (readonly (GridCellSample | null)[])[],
  centroids: readonly OklabColor[],
  cols: number,
  rows: number,
): void {
  const tokenColor = new Map<string, OklabColor>()
  centroids.forEach((c, i) => {
    tokenColor.set(TOKEN_CHARS[i] ?? 'X', c)
  })

  for (let pass = 0; pass < 3; pass += 1) {
    for (let y = 1; y < rows - 1; y += 1) {
      for (let x = 1; x < cols - 1; x += 1) {
        const cur = tokenGrid[y]![x]!
        if (cur === '.' || sourceGrid[y]?.[x]?.isFeature) continue
        const neighbors = [
          tokenGrid[y - 1]![x]!,
          tokenGrid[y + 1]![x]!,
          tokenGrid[y]![x - 1]!,
          tokenGrid[y]![x + 1]!,
        ]
        const opaqueNeighbors = neighbors.filter((n) => n !== '.')
        if (opaqueNeighbors.length < 3) continue

        const counts = new Map<string, number>()
        for (const n of opaqueNeighbors) counts.set(n, (counts.get(n) ?? 0) + 1)

        let topToken = cur
        let topCount = 0
        for (const [tok, cnt] of counts.entries()) {
          if (cnt > topCount) { topCount = cnt; topToken = tok }
        }

        const sameCount = counts.get(cur) ?? 0
        if (topToken !== cur) {
          const cA = tokenColor.get(cur)
          const cB = tokenColor.get(topToken)
          if (cA && cB) {
            const distSq = oklabDistSq(cA.L, cA.a, cA.b, cB.L, cB.a, cB.b)
            if ((topCount >= 3 && distSq < 0.25 * 0.25) || (sameCount === 0 && topCount >= 2 && distSq < 0.19 * 0.19)) {
              tokenGrid[y]![x] = topToken
              continue
            }
          }
        }

        // 8-neighbor streak killer: collapses 1px-wide vertical/horizontal shading streaks inside hair/clothes.
        const eightCounts = new Map<string, number>()
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue
            const nTok = tokenGrid[y + dy]![x + dx]!
            if (nTok !== '.') eightCounts.set(nTok, (eightCounts.get(nTok) ?? 0) + 1)
          }
        }
        let bestEightTok = cur
        let bestEightCnt = 0
        for (const [tok, cnt] of eightCounts.entries()) {
          if (cnt > bestEightCnt) { bestEightCnt = cnt; bestEightTok = tok }
        }
        const curEight = eightCounts.get(cur) ?? 0
        if (bestEightTok !== cur && bestEightCnt >= 5 && curEight <= 2) {
          const cA = tokenColor.get(cur)
          const cB = tokenColor.get(bestEightTok)
          if (cA && cB && oklabDistSq(cA.L, cA.a, cA.b, cB.L, cB.a, cB.b) < 0.21 * 0.21) {
            tokenGrid[y]![x] = bestEightTok
          }
        }
      }
    }
  }

  // Collapse small non-feature islands inside flat regions into their surrounding shade.
  const maxSpeckArea = cols >= 48 ? 4 : 3
  const visited = Array.from({ length: rows }, () => new Uint8Array(cols))
  for (let y = 1; y < rows - 1; y += 1) {
    for (let x = 1; x < cols - 1; x += 1) {
      const tok = tokenGrid[y]![x]!
      if (tok === '.' || visited[y]![x] || sourceGrid[y]?.[x]?.isFeature) continue
      const comp: [number, number][] = []
      const q: [number, number][] = [[x, y]]
      visited[y]![x] = 1
      let touchesFeature = false
      let touchesEmpty = false
      const borderCounts = new Map<string, number>()

      while (q.length > 0) {
        const [cx, cy] = q.shift()!
        comp.push([cx, cy])
        if (sourceGrid[cy]?.[cx]?.isFeature) touchesFeature = true
        for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]] as const) {
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) { touchesEmpty = true; continue }
          const nTok = tokenGrid[ny]![nx]!
          if (nTok === '.') { touchesEmpty = true; continue }
          if (nTok === tok) {
            if (!visited[ny]![nx]) { visited[ny]![nx] = 1; q.push([nx, ny]) }
          } else {
            borderCounts.set(nTok, (borderCounts.get(nTok) ?? 0) + 1)
          }
        }
      }

      if (comp.length <= maxSpeckArea && !touchesFeature && !touchesEmpty && borderCounts.size > 0) {
        let bestTok = tok
        let bestCnt = 0
        for (const [bt, cnt] of borderCounts.entries()) {
          if (cnt > bestCnt) { bestCnt = cnt; bestTok = bt }
        }
        const cA = tokenColor.get(tok)
        const cB = tokenColor.get(bestTok)
        if (cA && cB && oklabDistSq(cA.L, cA.a, cA.b, cB.L, cB.a, cB.b) < 0.175 * 0.175) {
          for (const [px, py] of comp) tokenGrid[py]![px] = bestTok
        }
      }
    }
  }
}

/**
 * Cleans 1px interior pinholes, detached 1-2px dust fragments, and single-pixel needle spurs.
 */
function polishSilhouette(
  tokenGrid: string[][],
  sourceGrid: readonly (readonly (GridCellSample | null)[])[],
  cols: number,
  rows: number,
): void {
  // 1. Fill enclosed 1px transparent pinholes.
  for (let y = 1; y < rows - 1; y += 1) {
    for (let x = 1; x < cols - 1; x += 1) {
      if (tokenGrid[y]![x] !== '.') continue
      const dirs = [
        tokenGrid[y - 1]![x]!,
        tokenGrid[y + 1]![x]!,
        tokenGrid[y]![x - 1]!,
        tokenGrid[y]![x + 1]!,
      ]
      if (dirs.includes('.')) continue
      const counts = new Map<string, number>()
      for (const d of dirs) counts.set(d, (counts.get(d) ?? 0) + 1)
      let fill = dirs[0]!
      let best = 0
      for (const [k, v] of counts.entries()) {
        if (v > best) { best = v; fill = k }
      }
      tokenGrid[y]![x] = fill
    }
  }

  // 2. Trim isolated 1px non-feature boundary needle spurs with zero diagonal support.
  const toTrim: [number, number][] = []
  for (let y = 1; y < rows - 1; y += 1) {
    for (let x = 1; x < cols - 1; x += 1) {
      if (tokenGrid[y]![x] === '.' || sourceGrid[y]?.[x]?.isFeature) continue
      let cardinals = 0
      let diagonals = 0
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
        if (tokenGrid[y + dy]![x + dx] !== '.') cardinals += 1
      }
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        if (tokenGrid[y + dy]![x + dx] !== '.') diagonals += 1
      }
      if (cardinals <= 1 && diagonals === 0) toTrim.push([x, y])
    }
  }
  for (const [px, py] of toTrim) tokenGrid[py]![px] = '.'

  // 3. Drop tiny detached dust specks outside the primary sprite body.
  const compId = Array.from({ length: rows }, () => new Int32Array(cols).fill(-1))
  const comps: [number, number][][] = []
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (tokenGrid[y]![x] === '.' || compId[y]![x] !== -1) continue
      const id = comps.length
      const cells: [number, number][] = []
      const q: [number, number][] = [[x, y]]
      compId[y]![x] = id
      while (q.length > 0) {
        const [cx, cy] = q.shift()!
        cells.push([cx, cy])
        for (const dy of [-1, 0, 1]) {
          for (const dx of [-1, 0, 1]) {
            if (dx === 0 && dy === 0) continue
            const nx = cx + dx
            const ny = cy + dy
            if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue
            if (tokenGrid[ny]![nx] !== '.' && compId[ny]![nx] === -1) {
              compId[ny]![nx] = id
              q.push([nx, ny])
            }
          }
        }
      }
      comps.push(cells)
    }
  }
  if (comps.length > 1) {
    let mainComp = comps[0]!
    for (const c of comps) if (c.length > mainComp.length) mainComp = c
    const mainSet = new Set(mainComp.map(([mx, my]) => `${mx},${my}`))
    const isNearMain = (comp: [number, number][]): boolean =>
      comp.some(([px, py]) => {
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            if (mainSet.has(`${px + dx},${py + dy}`)) return true
          }
        }
        return false
      })
    for (const c of comps) {
      if (c === mainComp) continue
      const farCornerDust = c.length <= 5 && mainComp.length >= 40 && !isNearMain(c)
      if (c.length <= 2 || farCornerDust) {
        for (const [px, py] of c) tokenGrid[py]![px] = '.'
      }
    }
  }
}

function computeCleanOutlineMask(
  tokenGrid: readonly (readonly string[])[],
  sourceGrid: readonly (readonly (GridCellSample | null)[])[],
  cols: number,
  rows: number,
): boolean[][] {
  // Only outline exterior space (and large >= 4-cell enclosed gaps), never stray pinholes.
  const canOutline = Array.from({ length: rows }, () => Array.from({ length: cols }, () => false))
  const seen = Array.from({ length: rows }, () => new Uint8Array(cols))

  for (let sy = 0; sy < rows; sy += 1) {
    for (let sx = 0; sx < cols; sx += 1) {
      if (tokenGrid[sy]?.[sx] !== '.' || seen[sy]![sx]) continue
      const cells: [number, number][] = []
      const q: [number, number][] = [[sx, sy]]
      seen[sy]![sx] = 1
      let touchesBorder = false
      while (q.length > 0) {
        const [x, y] = q.shift()!
        cells.push([x, y])
        if (x === 0 || x === cols - 1 || y === 0 || y === rows - 1) touchesBorder = true
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue
          if (tokenGrid[ny]?.[nx] === '.' && !seen[ny]![nx]) {
            seen[ny]![nx] = 1
            q.push([nx, ny])
          }
        }
      }
      if (touchesBorder || cells.length >= Math.max(12, Math.floor(cols * rows * 0.04))) {
        for (const [cx, cy] of cells) canOutline[cy]![cx] = true
      }
    }
  }

  const mask = Array.from({ length: rows }, () => Array.from({ length: cols }, () => false))
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      if (!canOutline[y]?.[x]) continue
      const dirs = [
        [x, y - 1],
        [x, y + 1],
        [x - 1, y],
        [x + 1, y],
      ] as const
      let needsOutline = false
      for (const [nx, ny] of dirs) {
        const tok = tokenGrid[ny]?.[nx]
        if (!tok || tok === '.') continue
        const neighborCell = sourceGrid[ny]?.[nx]
        // Keep uniform 1px outer outline except on ultra-dark edge lines (< 0.08).
        const alreadyDarkRim =
          neighborCell !== null &&
          neighborCell !== undefined &&
          neighborCell.color.L < 0.08 &&
          hasLighterInterior(sourceGrid, nx, ny)
        if (!alreadyDarkRim) {
          needsOutline = true
          break
        }
      }
      mask[y]![x] = needsOutline
    }
  }
  return mask
}

function hasLighterInterior(
  grid: readonly (readonly (GridCellSample | null)[])[],
  x: number,
  y: number,
): boolean {
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
    const c = grid[y + dy]?.[x + dx]
    if (c && c.color.L >= 0.34) return true
  }
  return false
}

function computeHarmonizedOutlineColor(
  tokenGrid: readonly (readonly string[])[],
  centroids: readonly OklabColor[],
): string {
  const tokenMap = new Map<string, OklabColor>()
  centroids.forEach((c, i) => tokenMap.set(TOKEN_CHARS[i] ?? 'X', c))

  let sumL = 0
  let sumA = 0
  let sumB = 0
  let count = 0
  const rows = tokenGrid.length
  const cols = tokenGrid[0]?.length ?? 0

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const tok = tokenGrid[y]?.[x]
      if (!tok || tok === '.') continue
      const onRim =
        y === 0 || y === rows - 1 || x === 0 || x === cols - 1 ||
        tokenGrid[y - 1]?.[x] === '.' || tokenGrid[y + 1]?.[x] === '.' ||
        tokenGrid[y]?.[x - 1] === '.' || tokenGrid[y]?.[x + 1] === '.'
      if (!onRim) continue
      const c = tokenMap.get(tok)
      if (!c || c.L < 0.25) continue
      sumL += c.L
      sumA += c.a
      sumB += c.b
      count += 1
    }
  }

  const avgL = count > 0 ? sumL / count : 0.65
  const avgA = count > 0 ? sumA / count : 0
  const avgB = count > 0 ? sumB / count : 0
  // Match crisp pixel-art ink outlines against both bright white/pastel fills and #0b1020 stage.
  const outL = avgL > 0.62 ? 0.25 : 0.23
  const outA = Math.max(-0.03, Math.min(0.045, avgA * 0.35))
  const outB = Math.max(-0.04, Math.min(0.045, avgB * 0.35 - 0.005))
  return rgbToHex(oklabToRgb(outL, outA, outB))
}
