import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  PROGRESS_STORAGE_KEY,
  clearCampaignProgress,
  countTotalBestShards,
  createEmptyProgress,
  loadCampaignProgress,
  mergeCampaignProgress,
  parseCampaignProgress,
  recordBestShards,
  recordLevelCompletion,
  saveCampaignProgress,
} from '../frontend/src/core/ProgressStore.ts'

describe('ProgressStore (web)', () => {
  it('sanitizes malformed or out-of-range persisted payloads', () => {
    assert.deepEqual(parseCampaignProgress(null), createEmptyProgress())
    assert.deepEqual(parseCampaignProgress('{broken'), createEmptyProgress())
    assert.deepEqual(
      parseCampaignProgress(JSON.stringify({
        completedLevels: [3, 1, 1, 99, -2, 2.5, '4'],
        bestShards: { 1: 2, 2: 0, 3: 40, 31: 5, 4: -1 },
      })),
      {
        completedLevels: [1, 3],
        bestShards: { 1: 2, 3: 16 },
      },
    )
  })

  it('tracks completed levels monotonically and retains best shard counts', () => {
    let progress = createEmptyProgress()
    progress = recordBestShards(progress, 1, 2)
    assert.equal(progress.bestShards[1], 2)
    // Lower shard count does not overwrite best record.
    assert.equal(recordBestShards(progress, 1, 1), progress)

    progress = recordLevelCompletion(progress, 2, 3)
    progress = recordLevelCompletion(progress, 1, 1)
    assert.deepEqual(progress.completedLevels, [1, 2])
    assert.equal(progress.bestShards[1], 2)
    assert.equal(progress.bestShards[2], 3)
    assert.equal(countTotalBestShards(progress), 5)
  })

  it('merges local and remote progress idempotently and clamps invalid entries', () => {
    const local = { completedLevels: [1, 3], bestShards: { 1: 4, 3: 2 } }
    const remote = { completedLevels: [2, 3, 99], bestShards: { 1: 1, 2: 5, 3: 20, 0: 3 } }
    const merged = mergeCampaignProgress(local, remote)
    assert.deepEqual(merged, {
      completedLevels: [1, 2, 3],
      bestShards: { 1: 4, 2: 5, 3: 16 },
    })
    assert.deepEqual(mergeCampaignProgress(merged, remote), merged)
  })

  it('round-trips via localStorage when available', () => {
    const store = new Map<string, string>()
    const original = (globalThis as { localStorage?: unknown }).localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v) },
        removeItem: (k: string) => { store.delete(k) },
      },
    })
    try {
      const sample = recordLevelCompletion(createEmptyProgress(), 5, 4)
      assert.equal(saveCampaignProgress(sample), true)
      assert.ok(store.has(PROGRESS_STORAGE_KEY))
      assert.deepEqual(loadCampaignProgress(), sample)
      clearCampaignProgress()
      assert.deepEqual(loadCampaignProgress(), createEmptyProgress())
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original })
    }
  })
})
