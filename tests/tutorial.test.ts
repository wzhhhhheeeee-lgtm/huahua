import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createTutorialFlags,
  getCurrentTutorialStep,
  isTutorialComplete,
  TUTORIAL_STEPS,
} from '../frontend/src/core/TutorialProgress.ts'

describe('Novice tutorial progress', () => {
  it('starts from moving and advances one action at a time', () => {
    const flags = createTutorialFlags()
    assert.equal(getCurrentTutorialStep(flags)?.id, 'move')
    flags.move = true
    assert.equal(getCurrentTutorialStep(flags)?.id, 'jump')
    flags.jump = true
    assert.equal(getCurrentTutorialStep(flags)?.id, 'tool')
    flags.tool = true
    assert.equal(getCurrentTutorialStep(flags)?.id, 'stitch')
    flags.stitch = true
    assert.equal(getCurrentTutorialStep(flags)?.id, 'cross')
  })

  it('only reports completion after all five actions are done', () => {
    const flags = createTutorialFlags()
    for (const step of TUTORIAL_STEPS.slice(0, -1)) {
      flags[step.id] = true
      assert.equal(isTutorialComplete(flags), false)
    }
    flags.cross = true
    assert.equal(isTutorialComplete(flags), true)
    assert.equal(getCurrentTutorialStep(flags), null)
  })

  it('keeps the five-step teaching script explicit', () => {
    assert.equal(TUTORIAL_STEPS.length, 5)
    assert.deepEqual(TUTORIAL_STEPS.map((step) => step.id), ['move', 'jump', 'tool', 'stitch', 'cross'])
    for (const step of TUTORIAL_STEPS) {
      assert.ok(step.title.length > 0)
      assert.ok(step.detail.length > 0)
      assert.ok(step.keys.length > 0)
    }
  })
})