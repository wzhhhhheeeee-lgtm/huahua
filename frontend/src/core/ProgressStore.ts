export const PROGRESS_STORAGE_KEY = 'btw.progress.v1'

export interface CampaignProgress {
  completedLevels: number[]
  bestShards: Record<number, number>
}

export function createEmptyProgress(): CampaignProgress {
  return {
    completedLevels: [],
    bestShards: {},
  }
}

export function parseCampaignProgress(raw: string | null, maxLevel = 30): CampaignProgress {
  if (!raw) return createEmptyProgress()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return createEmptyProgress()
    const obj = parsed as { completedLevels?: unknown; bestShards?: unknown }
    const levelSet = new Set<number>()
    if (Array.isArray(obj.completedLevels)) {
      for (const item of obj.completedLevels) {
        if (typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= maxLevel) {
          levelSet.add(item)
        }
      }
    }
    const bestShards: Record<number, number> = {}
    if (obj.bestShards && typeof obj.bestShards === 'object' && !Array.isArray(obj.bestShards)) {
      for (const [key, value] of Object.entries(obj.bestShards)) {
        const levelId = Number(key)
        if (
          Number.isInteger(levelId) &&
          levelId >= 1 &&
          levelId <= maxLevel &&
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value > 0
        ) {
          bestShards[levelId] = Math.min(16, value)
        }
      }
    }
    return {
      completedLevels: [...levelSet].sort((a, b) => a - b),
      bestShards,
    }
  } catch {
    return createEmptyProgress()
  }
}

export function recordLevelCompletion(
  progress: CampaignProgress,
  levelId: number,
  collectedShards = 0,
): CampaignProgress {
  const safeId = Math.round(levelId)
  if (safeId < 1) return progress
  const hasLevel = progress.completedLevels.includes(safeId)
  const nextCompleted = hasLevel
    ? progress.completedLevels
    : [...progress.completedLevels, safeId].sort((a, b) => a - b)
  const safeShards = Number.isFinite(collectedShards) ? Math.max(0, Math.min(16, Math.round(collectedShards))) : 0
  const prevBest = progress.bestShards[safeId] ?? 0
  const nextBest = safeShards > prevBest ? { ...progress.bestShards, [safeId]: safeShards } : progress.bestShards
  if (nextCompleted === progress.completedLevels && nextBest === progress.bestShards) return progress
  return { completedLevels: nextCompleted, bestShards: nextBest }
}

export function recordBestShards(
  progress: CampaignProgress,
  levelId: number,
  collectedShards: number,
): CampaignProgress {
  const safeId = Math.round(levelId)
  const safeShards = Number.isFinite(collectedShards) ? Math.max(0, Math.min(16, Math.round(collectedShards))) : 0
  if (safeId < 1 || safeShards <= (progress.bestShards[safeId] ?? 0)) return progress
  return {
    completedLevels: progress.completedLevels,
    bestShards: { ...progress.bestShards, [safeId]: safeShards },
  }
}

export function countTotalBestShards(progress: CampaignProgress): number {
  return Object.values(progress.bestShards).reduce((sum, n) => sum + n, 0)
}

export function mergeCampaignProgress(local: CampaignProgress, remote: CampaignProgress): CampaignProgress {
  const completedSet = new Set<number>()
  for (const id of [...local.completedLevels, ...remote.completedLevels]) {
    if (Number.isInteger(id) && id >= 1 && id <= 30) completedSet.add(id)
  }
  const bestShards: Record<number, number> = {}
  for (const source of [local.bestShards, remote.bestShards]) {
    for (const [key, value] of Object.entries(source)) {
      const id = Number(key)
      if (!Number.isInteger(id) || id < 1 || id > 30 || !Number.isFinite(value) || value <= 0) continue
      bestShards[id] = Math.min(16, Math.max(bestShards[id] ?? 0, Math.round(value)))
    }
  }
  return {
    completedLevels: [...completedSet].sort((a, b) => a - b),
    bestShards,
  }
}

export function loadCampaignProgress(maxLevel = 30): CampaignProgress {
  try {
    if (typeof localStorage === 'undefined') return createEmptyProgress()
    return parseCampaignProgress(localStorage.getItem(PROGRESS_STORAGE_KEY), maxLevel)
  } catch {
    return createEmptyProgress()
  }
}

export function saveCampaignProgress(progress: CampaignProgress): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress))
    return true
  } catch {
    return false
  }
}

export function clearCampaignProgress(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(PROGRESS_STORAGE_KEY)
  } catch {
    // Ignore storage restrictions.
  }
}
