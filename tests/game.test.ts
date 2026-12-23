import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ref } from 'vue'
import {
  computeBrowserViewport,
  CoordinateMapper,
  getBrowserZoom,
} from '../frontend/src/core/CoordinateMapper.ts'
import { GameState } from '../frontend/src/core/GameState.ts'
import { getLevelObjective } from '../frontend/src/core/LevelObjectives.ts'
import { getActivePlatforms, stepPhysics } from '../frontend/src/core/Physics.ts'
import { computeWindowSnap } from '../frontend/src/core/WindowSnapping.ts'
import { LEVELS } from '../frontend/src/levels/index.ts'
import { level1 } from '../frontend/src/levels/level1.ts'
import { getWaterLevel, level2 } from '../frontend/src/levels/level2.ts'
import { level3 } from '../frontend/src/levels/level3.ts'
import { isExpandedWindow } from '../frontend/src/modules/FullscreenDetect.ts'
import { getCompactToolSize } from '../frontend/src/modules/ToolWindowLayout.ts'
import { LevelManager } from '../frontend/src/modules/LevelManager.ts'
import { getVirtualScale } from '../frontend/src/modules/VirtualWindow.ts'
import { useWindowSizing } from '../frontend/src/modules/useWindowSizing.ts'
import {
  DEFAULT_WINDOW_SETTINGS,
  getTargetWindowLayout,
  isWindowSizeSuitable,
  loadWindowSettings,
} from '../frontend/src/modules/WindowSizer.ts'
import {
  BLUE_HERO_SPRITE,
  BUILTIN_HERO_PRESETS,
  DEFAULT_HERO_CONFIG,
  drawHeroSprite,
  PINK_HERO_SPRITE,
  getDefaultHeroLabel,
  HERO_FRAMES,
  HERO_PALETTE,
  HERO_SPRITE_HEIGHT,
  HERO_SPRITE_WIDTH,
  KEY_SPRITE,
  resolveDefaultSprite,
  type HeroPose,
} from '../frontend/src/renderer/PixelSprites.ts'
import { drawArcadeBackdrop } from '../frontend/src/renderer/BackdropPainter.ts'
import { ParticleSystem } from '../frontend/src/renderer/ParticleSystem.ts'
import { eraseConnectedRegion, pixelizeRgbaToSprite } from '../frontend/src/renderer/Pixelizer.ts'
import { MOVE_SPEED, PLAYER_SIZE, TOOL_WINDOW_SIZE } from '../frontend/src/utils/constants.ts'

function touches(
  state: GameState,
  target: { x: number; y: number },
  radius: number,
): boolean {
  const nearestX = Math.max(state.player.x, Math.min(target.x, state.player.x + PLAYER_SIZE))
  const nearestY = Math.max(state.player.y, Math.min(target.y, state.player.y + PLAYER_SIZE))
  const dx = target.x - nearestX
  const dy = target.y - nearestY
  return dx * dx + dy * dy <= radius * radius
}

function traverseTo(
  state: GameState,
  x: number,
  floorY: number,
  jump = false,
  manager?: LevelManager,
): void {
  for (let frame = 0; frame < 160; frame += 1) {
    state.player.vx = Math.max(-MOVE_SPEED, Math.min(MOVE_SPEED, x - state.player.x))
    stepPhysics(state, jump && frame === 0)
    manager?.checkVictory()
    if (state.player.x === x && state.player.y === floorY - PLAYER_SIZE && state.player.isGrounded) return
  }
  assert.fail(`Failed to reach (${x}, ${floorY}), player at (${state.player.x}, ${state.player.y})`)
}

describe('CoordinateMapper and WindowSnapping', () => {
  it('maps world/screen coordinates and computes window intersection', () => {
    const win = { id: 'main', screenX: 100, screenY: 50, width: 400, height: 300 }
    const mapper = new CoordinateMapper(win, 400, 300, 1)
    assert.deepEqual(mapper.worldToScreen({ x: 120, y: 80 }), {
      canvasX: 20,
      canvasY: 30,
      isVisible: true,
    })
    assert.deepEqual(mapper.screenToWorld({ x: 20, y: 30 }), { x: 120, y: 80 })
    assert.deepEqual(
      CoordinateMapper.rectIntersection(
        { id: 'a', screenX: 0, screenY: 0, width: 200, height: 200 },
        { id: 'b', screenX: 100, screenY: 50, width: 200, height: 200 },
      ),
      { x: 100, y: 50, w: 100, h: 150 },
    )
  })

  it('snaps windows within 16px threshold and ignores beyond 16px', () => {
    const host = { id: 'host', screenX: 0, screenY: 0, width: 1280, height: 720 }
    const main = { id: 'main', screenX: 0, screenY: 60, width: 500, height: 400 }
    const nearTool = { id: 'tool', screenX: 512, screenY: 60, width: 400, height: 400 }
    const farTool = { id: 'tool', screenX: 525, screenY: 100, width: 400, height: 400 }

    const snapped = computeWindowSnap(nearTool, [main], 'move', { host, scale: 1 })
    assert.equal(snapped.snapped.screenX, 500)
    assert.ok(snapped.guides.length > 0)

    const notSnapped = computeWindowSnap(farTool, [main], 'move', { host, scale: 1 })
    assert.equal(notSnapped.snapped.screenX, 525)
    assert.equal(notSnapped.guides.length, 0)
  })

  it('normalizes zoomed browser windows into aligned physical DIP viewports without overlap', () => {
    // 90% browser zoom on Windows: two popups separated by an 11px physical gap
    const mainZoomOut = computeBrowserViewport(
      'main',
      {
        screenX: 24,
        screenY: 24,
        outerWidth: 636,
        outerHeight: 562,
        innerWidth: 689,
        innerHeight: 578,
        isPopup: true,
        isWindows: true,
      },
      { left: 0, top: 64, width: 689, height: 514 },
    )
    const toolZoomOut = computeBrowserViewport(
      'tool',
      {
        screenX: 655,
        screenY: 24,
        outerWidth: 580,
        outerHeight: 562,
        innerWidth: 627,
        innerHeight: 578,
        isPopup: true,
        isWindows: true,
      },
      { left: 0, top: 0, width: 627, height: 578 },
    )
    assert.equal(mainZoomOut.screenX, 32)
    assert.equal(mainZoomOut.width, 620)
    assert.equal(toolZoomOut.screenX, 663)
    assert.equal(toolZoomOut.width, 564)
    // Gap matches the 11px physical gap instead of overlapping negatively
    assert.equal(toolZoomOut.screenX - (mainZoomOut.screenX + mainZoomOut.width), 11)

    // 125% browser zoom in a popup
    const zoomIn = computeBrowserViewport('main', {
      screenX: 24,
      screenY: 24,
      outerWidth: 636,
      outerHeight: 562,
      innerWidth: 496,
      innerHeight: 416,
      isPopup: true,
      isWindows: true,
    })
    assert.equal(zoomIn.width, 620)
    assert.equal(zoomIn.height, 520)

    // Right-docked DevTools at 100% zoom must not be misread as zoom-in
    const devToolsZoom = getBrowserZoom({
      screenX: 0,
      screenY: 0,
      outerWidth: 1296,
      outerHeight: 768,
      innerWidth: 880,
      innerHeight: 676,
      isPopup: false,
      isWindows: true,
    })
    assert.equal(devToolsZoom, 1)

    // Edge sidebar (~44px) + bookmarks bar (~120px chrome) at 100% zoom must stay 1
    assert.equal(
      getBrowserZoom({
        screenX: 0,
        screenY: 0,
        outerWidth: 1000,
        innerWidth: 940,
        outerHeight: 700,
        innerHeight: 580,
        isPopup: false,
        isWindows: true,
      }),
      1,
    )

    // 150% zoom on a normal window with bookmarks bar (~124px chrome) must still detect 1.5
    assert.equal(
      getBrowserZoom({
        screenX: 0,
        screenY: 0,
        outerWidth: 916,
        innerWidth: 600,
        outerHeight: 720,
        innerHeight: 397,
        isPopup: false,
        isWindows: true,
      }),
      1.5,
    )

    // 125% zoom on narrow popup snaps cleanly to 1.25 preset without rounding drift
    assert.equal(
      getBrowserZoom({
        screenX: 100,
        screenY: 100,
        outerWidth: 420,
        innerWidth: 323,
        outerHeight: 560,
        innerHeight: 414,
        isPopup: true,
        isWindows: true,
      }),
      1.25,
    )

    // Narrowed canvas inside Level 2 physical host still yields exact water-squeezing width
    const narrowedL2Main = computeBrowserViewport(
      'main',
      {
        screenX: 20,
        screenY: 20,
        outerWidth: 520,
        outerHeight: 676,
        innerWidth: 504,
        innerHeight: 590,
        isPopup: false,
        isWindows: true,
      },
      { left: 0, top: 80, width: 220, height: 510 },
    )
    assert.equal(narrowedL2Main.width, 220)
    assert.equal(narrowedL2Main.screenX, 28)

    // Windows Microsoft Edge tabbed host with rounded 12px inset + 44px sidebar (diffW = 68 > 32)
    // stays aligned with a clean popup tool window (border = 7 on 200% DPI).
    const edgeHostMetrics = {
      screenX: 0,
      screenY: 0,
      outerWidth: 688,
      outerHeight: 620,
      innerWidth: 620,
      innerHeight: 500,
      isPopup: false,
      isWindows: true,
      isEdge: true,
      dpr: 2,
    }
    assert.equal(getBrowserZoom(edgeHostMetrics), 1)
    const edgeHost = computeBrowserViewport(
      'main',
      edgeHostMetrics,
      { left: 0, top: 50, width: 620, height: 450 },
    )
    // Tool popup docked flush right of host canvas (visual edge at 632px + 2px border gap => screenX = 627 with 7px DWM frame)
    const edgeTool = computeBrowserViewport(
      'tool',
      {
        screenX: 627,
        screenY: 112,
        outerWidth: 514,
        outerHeight: 492,
        innerWidth: 500,
        innerHeight: 450,
        isPopup: true,
        isWindows: true,
        isEdge: true,
        dpr: 2,
      },
      { left: 0, top: 0, width: 500, height: 450 },
    )
    assert.equal(edgeHost.screenX, 12)
    assert.equal(edgeHost.screenY, 158)
    assert.equal(edgeTool.screenX, 634)
    assert.equal(edgeTool.screenY, 147)
    // Both left & top borders preserve exact 12px vs 7px frame difference (2px bezel gap => +2 in X, -11 in Y matches actual delta)
    assert.equal(edgeTool.screenX - (edgeHost.screenX + edgeHost.width), 2)

    // Zoomed Edge tabbed host (125%) without sidebar preserves 12px border instead of clamping to 8px
    const zoomedEdgeHost = computeBrowserViewport('main', {
      screenX: 20,
      screenY: 20,
      outerWidth: 799,
      outerHeight: 660,
      innerWidth: 620,
      innerHeight: 456,
      isPopup: false,
      isWindows: true,
      isEdge: true,
    })
    assert.equal(zoomedEdgeHost.screenX, 32)
  })
})

describe('Full map projection', () => {
  it('recognizes maximized and fullscreen views without treating a shrunk window as expanded', () => {
    const screen = { width: 1920, height: 1080, availWidth: 1920, availHeight: 1032, availLeft: 0, availTop: 0 } as Screen
    const maximized = { screen, screenX: -8, screenY: -8, outerWidth: 1936, outerHeight: 1048 }
    const restored = { ...maximized, outerWidth: 1920, outerHeight: 1024 }
    assert.equal(isExpandedWindow(maximized, false), true)
    assert.equal(isExpandedWindow(restored, false), false)
    assert.equal(isExpandedWindow({ ...maximized, screenX: 120 }, false), false)
    assert.equal(isExpandedWindow(restored, true), true)
  })

  it('does not enlarge a full map beyond the native window scale', () => {
    const mapper = CoordinateMapper.fitLevel(1400, 720, 2400, 1500, 0.8)
    assert.equal(mapper.scale, 0.8)
    assert.equal(mapper.worldToCanvas({ x: 700, y: 360 }).x, 1200)
  })

  it('fits every level into both wide and narrow game canvases', () => {
    for (const level of LEVELS) {
      for (const [width, height] of [[1270, 590], [760, 420], [480, 700]] as const) {
        const mapper = CoordinateMapper.fitLevel(level.worldWidth, level.worldHeight, width, height)
        const first = mapper.worldToCanvas({ x: 0, y: 0 })
        const last = mapper.worldToCanvas({ x: level.worldWidth, y: level.worldHeight })
        const tolerance = 1e-8
        assert.ok(first.x >= -tolerance && first.y >= -tolerance)
        assert.ok(last.x <= width + tolerance && last.y <= height + tolerance)
        assert.ok(Math.abs(first.x + last.x - width) < tolerance)
        assert.ok(Math.abs(first.y + last.y - height) < tolerance)
        assert.ok(Math.abs((last.x - first.x) / (last.y - first.y) - level.worldWidth / level.worldHeight) < tolerance)
      }
    }
  })
})

describe('VirtualWindow scaling', () => {
  it('scales all campaign levels cleanly into a 1280x720 viewport', () => {
    const stage = { id: 'host', screenX: 0, screenY: 0, width: 1280, height: 672 }
    for (const lvl of LEVELS) {
      const scale = getVirtualScale(lvl, stage)
      assert.ok(scale > 0.18 && scale <= 1)
      assert.ok(lvl.worldWidth * scale <= stage.width)
      assert.ok(lvl.worldHeight * scale <= stage.height)
    }
  })
})

describe('Campaign physics and solvability', () => {
  it('requires a bridge across the 220px gap at different main window widths', () => {
    const state = new GameState()
    assert.equal(state.levelRuntime.stitchActive, false)
    state.player.x = 524
    state.player.y = 384
    state.player.isGrounded = true
    state.player.vx = MOVE_SPEED
    for (let frame = 0; frame < 60; frame += 1) {
      stepPhysics(state, frame === 0)
      assert.ok(state.player.x < 760 || state.player.y > 390)
    }

    state.reset()
    state.replaceWindows([
      { id: 'main', screenX: 0, screenY: 0, width: 520, height: 520 },
      { id: 'tool', screenX: 520, screenY: 0, width: 650, height: 520 },
    ])
    assert.equal(state.levelRuntime.stitchActive, true)
  })

  it('raises and lowers water using either window resize or tool squeeze', () => {
    assert.ok(getWaterLevel(160) < getWaterLevel(380))
    const state = new GameState()
    state.loadLevel(level2)
    const [main, tool] = state.windows
    assert.ok(main && tool)
    const restingLevel = state.levelRuntime.waterLevel
    assert.ok(Math.abs(restingLevel - (540 - 46_000 / 380)) < 0.01)

    state.upsertWindow({ ...tool, screenX: 190 })
    assert.ok(Math.abs(state.levelRuntime.waterLevel - 252.5) < 0.01)
    state.replaceWindows([{ ...main, width: 220 }])
    assert.ok(Math.abs(state.levelRuntime.waterLevel - 252.5) < 0.01)
    state.replaceWindows([{ ...main, width: 800 }])
    state.levelRuntime.physicalWaterReferenceWidth = 800
    state.upsertWindow({ ...main, width: 710 })
    assert.ok(state.levelRuntime.waterLevel < 200)
    state.reset()
    assert.ok(state.levelRuntime.waterLevel < 200)
    state.upsertWindow({ ...main, width: 800 })
    assert.equal(state.levelRuntime.waterLevel, restingLevel)
  })

  it('plays all three routes, restores the checkpoint, and ends at the star gate', () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
    let advance: (() => void) | undefined
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        setTimeout: (callback: () => void) => { advance = callback; return 1 },
        clearTimeout: () => { advance = undefined },
      },
    })
    try {
      const state = new GameState()
      const cleared: number[] = []
      const manager = new LevelManager(state, {
        onLevelChange: () => {},
        onToast: () => {},
        onPortalComplete: id => cleared.push(id),
      })

      const collectKey = () => {
        manager.checkVictory()
        assert.equal(state.player.hasKey, true)
      }
      const enterPortal = (next: number) => {
        assert.ok(touches(state, state.level.portal, 24))
        manager.checkVictory()
        assert.ok(advance)
        advance()
        assert.equal(state.currentLevelId, next)
        assert.equal(state.levelRuntime.checkpointReached, false)
        assert.equal(state.player.hasKey, false)
      }

      manager.loadLevel(1)
      traverseTo(state, 170, 400)
      traverseTo(state, 355, 365, true)
      state.upsertWindow({ ...state.windows[1]!, screenX: 620 })
      traverseTo(state, 478, 400, true)
      assert.match(getLevelObjective(state), /绿桥已连通/)
      traverseTo(state, 840, 400, false, manager)
      assert.equal(state.levelRuntime.checkpointReached, true)
      const climbLighthouse = () => {
        traverseTo(state, 891, 400)
        traverseTo(state, 960, 326, true)
        traverseTo(state, 1046, 268, true)
      }
      climbLighthouse()
      collectKey()
      manager.reset('fall')
      assert.equal(state.player.x, level1.checkpoint!.x - PLAYER_SIZE / 2)
      assert.equal(state.levelRuntime.checkpointReached, true)
      assert.equal(state.player.hasKey, true)
      const viewport = new GameState()
      viewport.applySnapshot(state.createSnapshot(1))
      assert.equal(viewport.levelRuntime.checkpointReached, true)
      assert.equal(viewport.player.hasKey, true)
      climbLighthouse()
      traverseTo(state, 1068, 268)
      traverseTo(state, 1168, 250, true)
      enterPortal(2)

      const tidalTool = state.windows[1]!
      state.upsertWindow({ ...tidalTool, screenX: 190 })
      for (let tick = 0; tick < 160 && !state.player.isGrounded; tick += 1) stepPhysics(state)
      assert.ok(state.player.isGrounded && state.player.y + PLAYER_SIZE === state.levelRuntime.waterLevel)
      const level2BaseSolids =
        level2.platforms.length + (level2.movingPlatforms?.length ?? 0) + (level2.walls?.length ?? 0)
      assert.equal(getActivePlatforms(state).length, level2BaseSolids)
      traverseTo(state, 124, 195, true, manager)
      assert.equal(state.levelRuntime.checkpointReached, true)
      assert.match(getLevelObjective(state), /放水/)
      state.upsertWindow({ ...tidalTool, screenX: 192, screenY: 80, height: 440 })
      assert.equal(getActivePlatforms(state).length, level2BaseSolids)
      const tidalMain = state.windows[0]!
      state.upsertWindow({ ...tidalMain, width: 220 })
      assert.match(getLevelObjective(state), /主窗拉宽/)
      state.upsertWindow(tidalMain)
      state.upsertWindow({ ...tidalTool, screenX: 192, screenY: 80 })
      assert.equal(getActivePlatforms(state).length, level2BaseSolids + 1)
      traverseTo(state, 152, 195)
      traverseTo(state, 296, 153, true)
      traverseTo(state, 408, 190, true)
      collectKey()
      traverseTo(state, 447, 190)
      traverseTo(state, 559, 137, true)
      enterPortal(3)

      state.player.x = level3.portal.x
      state.player.y = level3.portal.y
      state.player.vy = -20
      manager.checkVictory()
      assert.equal(state.gameCompleted, false)
      assert.equal(state.levelRuntime.portalChargeRatio, 0)
      manager.reset()
      const foldTool = state.windows[1]!
      const particles = new ParticleSystem()
      const [first, second] = state.level.hiddenPlatforms!
      state.upsertWindow({ ...foldTool, screenX: 250, screenY: 135 })
      assert.equal(state.levelRuntime.xrayActive, true)
      assert.ok(!getActivePlatforms(state).includes(first!))
      state.upsertWindow({ ...foldTool, screenX: 128, screenY: 135 })
      assert.ok(getActivePlatforms(state).includes(first!))
      assert.ok(!getActivePlatforms(state).includes(second!))
      particles.update(1, state)
      particles.update(17, state)
      assert.deepEqual(particles.getPulses().map(pulse => pulse.type), ['xray'])
      traverseTo(state, 146, 404)
      traverseTo(state, 281, 363, true)
      traverseTo(state, 428, 391, true)

      state.upsertWindow({ ...foldTool, screenX: 461, screenY: 173 })
      assert.ok(!getActivePlatforms(state).includes(first!))
      assert.ok(getActivePlatforms(state).includes(second!))
      particles.update(34, state)
      assert.equal(particles.getPulses().length, 2)
      traverseTo(state, 565, 332, true)
      traverseTo(state, 656, 361, true, manager)
      collectKey()
      assert.equal(state.levelRuntime.checkpointReached, true)
      assert.match(getLevelObjective(state), /主窗正下方/)
      const foldMain = state.windows[0]!
      state.upsertWindow({ ...foldMain, width: 620 })
      assert.match(getLevelObjective(state), /拉宽或移动主窗/)
      state.upsertWindow(foldMain)
      state.upsertWindow({ ...foldTool, screenX: 0, screenY: 465 })
      assert.match(getLevelObjective(state), /横移到星门正下方/)
      state.upsertWindow({ ...foldTool, screenX: 470, screenY: 465 })
      assert.equal(state.levelRuntime.loopActive, true)

      state.player.x = 520
      state.player.y = 380
      state.player.vy = 0
      stepPhysics(state)
      assert.equal(state.levelRuntime.loopFountainActive, false)

      state.upsertWindow({ ...foldTool, screenX: 800, screenY: 466 })
      assert.equal(state.levelRuntime.loopActive, false)
      state.upsertWindow({ ...foldTool, screenX: 470, screenY: 465 })
      assert.equal(state.levelRuntime.loopActive, true)

      state.player.x = 736
      state.player.y = 380
      state.player.vy = 0
      const fountainStart = stepPhysics(state)
      assert.equal(fountainStart.fountainStarted, true)
      assert.equal(state.levelRuntime.loopFountainActive, true)
      assert.ok(state.player.vy < 0)
      assert.match(getLevelObjective(state), /星泉喷涌/)

      for (let i = 0; i < 120 && !cleared.includes(3); i += 1) {
        stepPhysics(state)
        manager.checkVictory()
      }
      assert.deepEqual(cleared, [1, 2, 3])
      assert.ok(advance)
      advance = undefined
      manager.reset()
      assert.equal(state.levelRuntime.checkpointReached, false)
      assert.equal(state.player.hasKey, false)
      assert.equal(state.player.x, level3.spawn.x)
      // Verify portal 3 advances to level 4 in the 30-level campaign.
      state.player.x = level3.portal.x
      state.player.y = level3.portal.y
      state.player.hasKey = true
      state.levelRuntime.loopActive = true
      state.levelRuntime.loopFountainActive = true
      manager.checkVictory()
      assert.ok(advance)
      advance()
      assert.equal(state.currentLevelId, 4)
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
      else Reflect.deleteProperty(globalThis, 'window')
    }
  })
})

describe('PixelSprites integrity', () => {
  it('keeps uniform hero and key sprite rows with valid palette tokens', () => {
    for (const [pose, rows] of Object.entries(HERO_FRAMES)) {
      assert.equal(rows.length, HERO_SPRITE_HEIGHT, `${pose} height`)
      for (const row of rows) {
        assert.equal(row.length, HERO_SPRITE_WIDTH, `${pose} row width`)
        for (const ch of row) {
          if (ch !== '.') {
            assert.ok(HERO_PALETTE[ch], `${pose} missing palette token "${ch}"`)
          }
        }
      }
    }
    assert.equal(HERO_FRAMES.idle1.length, HERO_SPRITE_HEIGHT)
    assert.equal(HERO_FRAMES.idle1[0]!.length, HERO_SPRITE_WIDTH)

    assert.equal(KEY_SPRITE.length, 10)
    for (const row of KEY_SPRITE) {
      assert.equal(row.length, 10)
    }
  })

  it('draws every hero pose identically in rect count when flipping left/right', () => {
    const capture = (pose: HeroPose, facing: 1 | -1) => {
      const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = []
      const ctx = {
        fillStyle: '',
        fillRect(x: number, y: number, w: number, h: number) {
          rects.push({ x, y, w, h, fill: this.fillStyle })
        },
      } as unknown as CanvasRenderingContext2D
      const originX = 100 - (HERO_SPRITE_WIDTH * 2 - PLAYER_SIZE) / 2
      const originY = 200 + PLAYER_SIZE - HERO_SPRITE_HEIGHT * 2
      drawHeroSprite(ctx, pose, originX, originY, 2, facing)
      return rects
    }

    for (const pose of Object.keys(HERO_FRAMES) as HeroPose[]) {
      const rightRects = capture(pose, 1)
      const leftRects = capture(pose, -1)
      assert.ok(rightRects.length > 0, `${pose} right rects`)
      assert.equal(rightRects.length, leftRects.length, `${pose} flipped rect count`)
    }
  })
})

describe('WindowSizer layout and suitability', () => {
  it('computes level-matched, standard, and compact playable layouts within screen bounds', () => {
    const desktop = {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1032,
      availLeft: 0,
      availTop: 0,
    }
    const l1 = getTargetWindowLayout('level', level1, desktop)
    assert.equal(l1.canvasWidth, level1.initialWindows[0].width)
    assert.equal(l1.canvasHeight, level1.initialWindows[0].height)
    assert.ok(l1.outerWidth < desktop.availWidth)
    assert.ok(l1.outerHeight < desktop.availHeight)

    const l2 = getTargetWindowLayout('level', level2, desktop)
    assert.equal(l2.canvasWidth, 800)
    assert.equal(l2.canvasHeight, 580)

    const std = getTargetWindowLayout('standard', level1, desktop)
    assert.equal(std.canvasWidth, 760)
    assert.equal(std.canvasHeight, 560)

    const smallScreen = {
      width: 1024,
      height: 600,
      availWidth: 1024,
      availHeight: 560,
      availLeft: 0,
      availTop: 0,
    }
    const clamped = getTargetWindowLayout('standard', level3, smallScreen)
    assert.ok(clamped.outerWidth <= smallScreen.availWidth)
    assert.ok(clamped.outerHeight <= smallScreen.availHeight)
  })

  it('flags maximized, oversized, and undersized windows while accepting playable windows', () => {
    const desktop = {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1032,
      availLeft: 0,
      availTop: 0,
    }
    assert.equal(
      isWindowSizeSuitable({ width: 1900, height: 940 }, { width: 1920, height: 1032 }, desktop),
      false,
    )
    assert.equal(
      isWindowSizeSuitable({ width: 1280, height: 640 }, { width: 1296, height: 730 }, desktop),
      false,
    )
    assert.equal(
      isWindowSizeSuitable({ width: 340, height: 320 }, { width: 356, height: 410 }, desktop),
      false,
    )
    assert.equal(
      isWindowSizeSuitable({ width: 620, height: 560 }, { width: 636, height: 694 }, desktop),
      true,
    )
    assert.deepEqual(loadWindowSettings(), DEFAULT_WINDOW_SETTINGS)
  })

  it('initializes useWindowSizing without temporal dead zone errors', () => {
    const state = new GameState()
    const canvasRef = ref<HTMLCanvasElement | null>(null)
    const stageRect = ref({ id: 'main', screenX: 0, screenY: 0, width: 620, height: 520 })
    const sizing = useWindowSizing(state, canvasRef, stageRect, {
      isMuted: () => false,
      onBeforeApply: () => undefined,
      onSuspendHost: () => undefined,
      onResumeHost: () => undefined,
      onRepositionTool: () => undefined,
      onToast: () => undefined,
    })
    assert.equal(sizing.targetLayout.value.canvasWidth, 620)
    assert.equal(sizing.targetLayout.value.canvasHeight, 520)
    sizing.dispose()
  })
})

describe('Tool window popup defaults', () => {
  it('caps the child window at the compact tool size while keeping smaller level tool windows', () => {
    const toolOf = (level: typeof level1) => level.initialWindows.find(item => item.id === 'tool')
    assert.deepEqual(getCompactToolSize(toolOf(level1)), {
      width: TOOL_WINDOW_SIZE,
      height: TOOL_WINDOW_SIZE,
    })
    assert.deepEqual(getCompactToolSize(toolOf(level2)), { width: 340, height: 390 })
    assert.deepEqual(getCompactToolSize(toolOf(level3)), { width: 310, height: 290 })
    assert.deepEqual(getCompactToolSize(undefined), {
      width: TOOL_WINDOW_SIZE,
      height: TOOL_WINDOW_SIZE,
    })
  })
})

describe('Image pixelizer and custom sprite sync', () => {
  it('strips multi-tone sky/grass backdrop while preserving eyes and 24x26 dimensions', () => {
    const w = 48
    const h = 52
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4
        const inHead = (x - 24) ** 2 + (y - 20) ** 2 <= 13 * 13
        const inFace = (x - 24) ** 2 + (y - 22) ** 2 <= 9 * 9
        const inEye = y >= 17 && y < 20 && ((x >= 20 && x < 22) || (x >= 26 && x < 28))
        const inBody = x >= 15 && x < 33 && y >= 32 && y < 48
        if (inEye) {
          rgba[idx] = 15; rgba[idx + 1] = 15; rgba[idx + 2] = 20
        } else if (inFace) {
          rgba[idx] = 255; rgba[idx + 1] = 255; rgba[idx + 2] = 255
        } else if (inHead || inBody) {
          rgba[idx] = 45; rgba[idx + 1] = 160; rgba[idx + 2] = 225
        } else if (y < 34) {
          // Multi-tone gradient blue sky backdrop
          rgba[idx] = 135; rgba[idx + 1] = 190 + Math.floor(y / 3); rgba[idx + 2] = 248
        } else {
          // Olive-yellow bottom corner ground backdrop
          rgba[idx] = 150; rgba[idx + 1] = 155; rgba[idx + 2] = 65
        }
        rgba[idx + 3] = 255
      }
    }

    const sprite = pixelizeRgbaToSprite(rgba, w, h, {
      name: '多背景测试',
      removeBg: true,
      addOutline: true,
      maxColors: 14,
      tolerance: 54,
    })

    assert.equal(sprite.width, 24)
    assert.equal(sprite.height, 26)
    assert.equal(sprite.rows.length, 26)
    for (const row of sprite.rows) assert.equal(row.length, 24)
    // Both top sky and bottom-left ground corners should be removed cleanly
    assert.equal(sprite.rows[0]?.[0], '.')
    assert.equal(sprite.rows[25]?.[0], '.')
    assert.equal(sprite.rows[25]?.[23], '.')
    // Dark eye pixels should survive feature-preserving cell sampling
    const nonOutlineDark = Object.entries(sprite.palette).some(
      ([token, hex]) => token !== 'O' && parseInt(hex.slice(1, 3), 16) < 40,
    )
    assert.equal(nonOutlineDark, true)

    const cleared = eraseConnectedRegion(sprite, 12, 12)
    assert.equal(cleared.rows[12]?.[12], '.')
  })

  it('strips checkerboard backdrop, ignores corner noise specks, and preserves crisp features at 48x52', () => {
    const w = 160
    const h = 200
    const rgba = new Uint8ClampedArray(w * h * 4)
    let seed = 7
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0xffffffff - 0.5
    }

    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4
        const nx = x / w
        const ny = y / h
        const sq = ((x >> 3) + (y >> 3)) & 1
        let r = sq ? 255 : 204
        let g = sq ? 255 : 204
        let b = sq ? 255 : 204
        let fg = false

        const inHead = (nx - 0.5) ** 2 / 0.12 ** 2 + (ny - 0.22) ** 2 / 0.10 ** 2 <= 1
        const inEye = Math.abs(ny - 0.22) < 0.018 && (Math.abs(nx - 0.45) < 0.016 || Math.abs(nx - 0.55) < 0.016)
        const inPupil = Math.abs(ny - 0.22) < 0.01 && (Math.abs(nx - 0.45) < 0.008 || Math.abs(nx - 0.55) < 0.008)
        const inBody = Math.abs(nx - 0.5) < 0.10 && ny >= 0.32 && ny < 0.88

        if (inPupil) { r = 18; g = 22; b = 38; fg = true }
        else if (inEye) { r = 42; g = 148; b = 240; fg = true }
        else if (inHead) { r = 252; g = 224; b = 202; fg = true }
        else if (inBody) { r = 64; g = 122; b = 212; fg = true }

        if (fg) {
          const jitter = rand() * 18
          r = Math.max(0, Math.min(255, Math.round(r + jitter)))
          g = Math.max(0, Math.min(255, Math.round(g + jitter)))
          b = Math.max(0, Math.min(255, Math.round(b + jitter)))
        }

        rgba[idx] = r
        rgba[idx + 1] = g
        rgba[idx + 2] = b
        rgba[idx + 3] = 255
      }
    }
    // Inject an isolated 1px corner artifact that should be discarded rather than warping bounds.
    rgba[0] = 20; rgba[1] = 20; rgba[2] = 20; rgba[3] = 255

    const sprite = pixelizeRgbaToSprite(rgba, w, h, {
      cols: 48,
      rows: 52,
      maxColors: 16,
      framing: 'chibi',
      removeBg: true,
      addOutline: true,
    })

    assert.equal(sprite.width, 48)
    assert.equal(sprite.height, 52)
    assert.equal(sprite.rows[0]?.[0], '.')
    assert.equal(sprite.rows[51]?.[47], '.')

    const headRows = sprite.rows.slice(0, 26)
    const hasDarkPupil = headRows.some((row) =>
      [...row].some((ch) => {
        if (ch === '.' || ch === 'O') return false
        const hex = sprite.palette[ch]
        return hex ? parseInt(hex.slice(1, 3), 16) < 60 : false
      }),
    )
    const hasBlueIris = headRows.some((row) =>
      [...row].some((ch) => {
        if (ch === '.' || ch === 'O') return false
        const hex = sprite.palette[ch]
        return hex ? parseInt(hex.slice(5, 7), 16) - parseInt(hex.slice(1, 3), 16) > 60 : false
      }),
    )
    assert.equal(hasDarkPupil, true)
    assert.equal(hasBlueIris, true)
    // Cel smoothing + min separation should keep the palette compact instead of 16 noisy shades.
    assert.equal(Object.keys(sprite.palette).length <= 10, true)
  })

  it('supports crop isolation, upper framing, and subject extraction on textured scenes', () => {
    const w = 160
    const h = 160
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4
        const nx = x / w
        const ny = y / h
        let r = Math.round(50 + Math.sin(nx * 18) * 30 + ny * 40)
        let g = Math.round(115 + Math.cos(ny * 20) * 28)
        let b = Math.round(70 + (1 - ny) * 40)

        const inHead = (nx - 0.5) ** 2 + (ny - 0.3) ** 2 <= 0.13 ** 2
        const inEye = Math.abs(ny - 0.29) < 0.025 && (Math.abs(nx - 0.45) < 0.02 || Math.abs(nx - 0.55) < 0.02)
        const inSuit = Math.abs(nx - 0.5) < 0.14 && ny >= 0.42 && ny < 0.88

        if (inEye) { r = 20; g = 20; b = 30 }
        else if (inHead) { r = 250; g = 216; b = 192 }
        else if (inSuit) { r = 225; g = 70; b = 85 }

        rgba[idx] = r
        rgba[idx + 1] = g
        rgba[idx + 2] = b
        rgba[idx + 3] = 255
      }
    }

    const upper = pixelizeRgbaToSprite(rgba, w, h, {
      cols: 36,
      rows: 40,
      bgMode: 'subject',
      framing: 'upper',
      crop: { x: 0.2, y: 0.1, w: 0.6, h: 0.85 },
    })

    assert.equal(upper.width, 36)
    assert.equal(upper.height, 40)
    assert.equal(upper.rows[0]?.[0], '.')
    const hasSkin = Object.entries(upper.palette).some(
      ([tok, hex]) => tok !== 'O' && parseInt(hex.slice(1, 3), 16) > 220 && parseInt(hex.slice(3, 5), 16) > 180,
    )
    assert.equal(hasSkin, true)
  })

  it('preserves white-haired portrait touching borders and pale hair shading without collapsing core', () => {
    const w = 120
    const h = 120
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4
        const nx = x / w
        const ny = y / h
        let r = 255
        let g = 255
        let b = 255

        const hairCrown = ((nx - 0.5) / 0.44) ** 2 + ((ny - 0.52) / 0.54) ** 2 <= 1
        const hairStrand = ny < 0.25 && Math.abs(nx - 0.5) < 0.32 && ((Math.floor(x / 7) & 1) === 0)
        const inFace = ((nx - 0.5) / 0.26) ** 2 + ((ny - 0.62) / 0.28) ** 2 <= 1
        const inEye = Math.abs(ny - 0.54) < 0.045 && (Math.abs(nx - 0.4) < 0.045 || Math.abs(nx - 0.6) < 0.045)
        const inPupil = Math.abs(ny - 0.54) < 0.022 && (Math.abs(nx - 0.4) < 0.022 || Math.abs(nx - 0.6) < 0.022)
        const inBlush = Math.abs(ny - 0.67) < 0.032 && (Math.abs(nx - 0.35) < 0.045 || Math.abs(nx - 0.65) < 0.045)

        if (inPupil) { r = 30; g = 18; b = 16 }
        else if (inEye) { r = 186; g = 166; b = 90 }
        else if (inBlush) { r = 238; g = 132; b = 118 }
        else if (inFace) { r = 251; g = 226; b = 214 }
        else if (hairStrand) { r = 232; g = 231; b = 239 }
        else if (hairCrown) { r = 250; g = 248; b = 252 }

        rgba[idx] = r
        rgba[idx + 1] = g
        rgba[idx + 2] = b
        rgba[idx + 3] = 255
      }
    }

    const sprite = pixelizeRgbaToSprite(rgba, w, h, {
      cols: 36,
      rows: 40,
      bgMode: 'edge',
      tolerance: 54,
      framing: 'full',
      removeBg: true,
      addOutline: true,
    })

    let opaque = 0
    for (const row of sprite.rows) for (const ch of row) if (ch !== '.') opaque += 1
    assert.equal(opaque / (36 * 40) >= 0.45, true)
    assert.equal(sprite.rows[0]?.[0], '.')
    assert.ok(sprite.palette.O, 'missing exterior outline token')

    const crownTokens = sprite.rows.slice(1, 14).join('')
    const hasWhiteHair = Object.entries(sprite.palette).some(
      ([tok, hex]) =>
        tok !== 'O' &&
        crownTokens.includes(tok) &&
        parseInt(hex.slice(1, 3), 16) >= 220 &&
        parseInt(hex.slice(3, 5), 16) >= 220 &&
        parseInt(hex.slice(5, 7), 16) >= 220,
    )
    assert.equal(hasWhiteHair, true)

    const midTokens = sprite.rows.slice(14, 30).join('')
    const hasDarkEye = Object.entries(sprite.palette).some(
      ([tok, hex]) => tok !== 'O' && midTokens.includes(tok) && parseInt(hex.slice(1, 3), 16) < 70,
    )
    assert.equal(hasDarkEye, true)
  })

  it('strips uniform corner backdrop cleanly in subject mode without carving holes in skin or hair', () => {
    const w = 140
    const h = 160
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4
        const nx = x / w
        const ny = y / h
        let r = 255
        let g = 246
        let b = 215

        const inHair = ((nx - 0.5) / 0.44) ** 2 + ((ny - 0.52) / 0.45) ** 2 <= 1
        const inTorso = ny >= 0.55 && Math.abs(nx - 0.5) <= 0.42
        const inFace = ((nx - 0.5) / 0.25) ** 2 + ((ny - 0.44) / 0.2) ** 2 <= 1
        const inEye = Math.abs(ny - 0.42) < 0.03 && (Math.abs(nx - 0.41) < 0.035 || Math.abs(nx - 0.59) < 0.035)

        if (inEye) { r = 22; g = 38; b = 46 }
        else if (inFace) { r = 250; g = 208; b = 184 }
        else if (inHair) { r = 235; g = 164; b = 152 }
        else if (inTorso) { r = 34; g = 38; b = 48 }

        rgba[idx] = r
        rgba[idx + 1] = g
        rgba[idx + 2] = b
        rgba[idx + 3] = 255
      }
    }

    const sprite = pixelizeRgbaToSprite(rgba, w, h, {
      cols: 48,
      rows: 52,
      bgMode: 'subject',
      tolerance: 54,
      removeBg: true,
      addOutline: true,
    })

    assert.equal(sprite.rows[0]?.[0], '.')
    assert.equal(sprite.rows[0]?.[47], '.')
    let opaque = 0
    for (const row of sprite.rows) for (const ch of row) if (ch !== '.') opaque += 1
    assert.equal(opaque / (48 * 52) >= 0.5, true)

    const faceCenter = sprite.rows[22]?.slice(16, 32) ?? ''
    assert.equal(faceCenter.includes('.'), false)
    const hasPinkHair = Object.entries(sprite.palette).some(
      ([tok, hex]) => tok !== 'O' && parseInt(hex.slice(1, 3), 16) > 205 && parseInt(hex.slice(3, 5), 16) < 185,
    )
    assert.equal(hasPinkHair, true)
  })

  it('syncs customSprite across host and viewport snapshots', () => {
    const host = new GameState()
    const viewport = new GameState()
    const sample = {
      name: '定制小人',
      width: 16,
      height: 17,
      rows: Array.from({ length: 17 }, () => '....AAAAAAAA....'),
      palette: { A: '#fbbf24' },
    }
    host.setCustomSprite(sample)
    viewport.applySnapshot(host.createSnapshot(1))
    assert.deepEqual(viewport.customSprite, sample)

    host.setCustomSprite(null)
    viewport.applySnapshot(host.createSnapshot(2))
    assert.equal(viewport.customSprite, null)
  })

  it('uses only the uniform 68x76 lossless blue and pink PNG heroes and supports switching, persistence, and sync', () => {
    assert.deepEqual(DEFAULT_HERO_CONFIG, { kind: 'builtin', id: 'blue' })
    assert.equal(resolveDefaultSprite(DEFAULT_HERO_CONFIG), BLUE_HERO_SPRITE)
    assert.equal(getDefaultHeroLabel(DEFAULT_HERO_CONFIG), '小蓝')
    assert.deepEqual(BUILTIN_HERO_PRESETS.map((p) => p.id), ['blue', 'pink'])
    assert.equal(BLUE_HERO_SPRITE.imageUrl, '/hero-blue.png')
    assert.equal(PINK_HERO_SPRITE.imageUrl, '/hero-pink.png')
    assert.equal(BLUE_HERO_SPRITE.width, 68)
    assert.equal(BLUE_HERO_SPRITE.height, 76)
    assert.equal(PINK_HERO_SPRITE.width, 68)
    assert.equal(PINK_HERO_SPRITE.height, 76)
    for (const preset of BUILTIN_HERO_PRESETS) {
      assert.equal(preset.sprite.width, 68)
      assert.equal(preset.sprite.height, 76)
      assert.deepEqual(preset.sprite.rows, [])
    }

    const storageMap = new Map<string, string>()
    const originalStorage = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => { storageMap.set(key, value) },
        removeItem: (key: string) => { storageMap.delete(key) },
      },
    })

    try {
      const host = new GameState()
      const viewport = new GameState()
      assert.deepEqual(host.defaultHero, { kind: 'builtin', id: 'blue' })

      host.setDefaultHero({ kind: 'builtin', id: 'pink' })
      assert.equal(getDefaultHeroLabel(host.defaultHero), '小粉')
      assert.deepEqual(new GameState().defaultHero, { kind: 'builtin', id: 'pink' })
      viewport.applySnapshot(host.createSnapshot(0))
      assert.deepEqual(viewport.defaultHero, { kind: 'builtin', id: 'pink' })

      const customDefault = {
        name: '我的默认小人',
        width: 16,
        height: 17,
        rows: Array.from({ length: 17 }, () => '....BBBBBBBB....'),
        palette: { B: '#38bdf8' },
      }
      host.setDefaultHero({ kind: 'custom', sprite: customDefault })
      assert.equal(getDefaultHeroLabel(host.defaultHero), '我的默认小人')
      assert.deepEqual(resolveDefaultSprite(host.defaultHero), customDefault)

      const reloaded = new GameState()
      assert.deepEqual(reloaded.defaultHero, { kind: 'custom', sprite: customDefault })

      viewport.applySnapshot(host.createSnapshot(3))
      assert.deepEqual(viewport.defaultHero, { kind: 'custom', sprite: customDefault })

      host.setDefaultHero(DEFAULT_HERO_CONFIG)
      viewport.applySnapshot(host.createSnapshot(4))
      assert.deepEqual(viewport.defaultHero, DEFAULT_HERO_CONFIG)
      const stored = JSON.parse(storageMap.get('btw.defaultHero.v1')!)
      for (const id of ['mono', 'ink', 'panda', 'silver', 'duck', 'classic']) {
        storageMap.set('btw.defaultHero.v1', JSON.stringify({ ...stored, selected: { kind: 'builtin', id } }))
        const migrated = new GameState()
        assert.deepEqual(migrated.defaultHero, DEFAULT_HERO_CONFIG)
        assert.deepEqual(migrated.savedCharacters.map(entry => entry.sprite), [customDefault])
      }

      const chibi = {
        name: 'Q 版小人',
        imageUrl: 'data:image/webp;base64,Y2hpYmk=',
        width: 226,
        height: 384,
        rows: [],
        palette: {},
      }
      assert.equal(host.saveCharacter(chibi), true)
      assert.equal(host.saveCharacter({ ...chibi }), true)
      assert.equal(host.setDefaultHero({ kind: 'custom', sprite: chibi }), true)
      const saved = new GameState()
      assert.deepEqual(saved.savedCharacters.map(entry => entry.sprite), [chibi, customDefault])
      assert.deepEqual(saved.defaultHero, { kind: 'custom', sprite: chibi })

      // Deduplicates customSprite storage via refId when already in savedCharacters.
      assert.equal(saved.setCustomSprite(chibi), true)
      const storedCustomRaw = JSON.parse(storageMap.get('btw.customSprite.v1')!)
      const current = saved.savedCharacters[0]!
      assert.deepEqual(storedCustomRaw, { refId: current.id })
      assert.deepEqual(new GameState().customSprite, chibi)

      // Legacy full-object customSprite format still loads cleanly.
      storageMap.set('btw.customSprite.v1', JSON.stringify(customDefault))
      assert.deepEqual(new GameState().customSprite, customDefault)

      saved.setCustomSprite(chibi)
      assert.equal(saved.removeSavedCharacter(current.id), true)
      assert.equal(saved.customSprite, null)
      const afterRemoval = new GameState()
      assert.deepEqual(afterRemoval.defaultHero, DEFAULT_HERO_CONFIG)
      assert.deepEqual(afterRemoval.savedCharacters.map(entry => entry.sprite), [customDefault])
      assert.equal(afterRemoval.customSprite, null)

      storageMap.set('btw.defaultHero.v1', JSON.stringify({ kind: 'custom', sprite: customDefault }))
      const fromLegacy = new GameState()
      assert.deepEqual(fromLegacy.defaultHero, { kind: 'custom', sprite: customDefault })
      assert.deepEqual(fromLegacy.savedCharacters.map(entry => entry.sprite), [customDefault])
      assert.equal(fromLegacy.removeSavedCharacter(fromLegacy.savedCharacters[0]!.id), true)
      assert.deepEqual(new GameState().defaultHero, DEFAULT_HERO_CONFIG)

      // Reports failure cleanly when localStorage quota is exceeded.
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (key: string) => storageMap.get(key) ?? null,
          setItem: () => { throw new Error('QuotaExceededError') },
          removeItem: (key: string) => { storageMap.delete(key) },
        },
      })
      assert.equal(new GameState().setCustomSprite(customDefault), false)
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: originalStorage,
      })
    }
  })

  it('syncs playerFacing, clamped physicalAlign, and world-aligned sky gradients across windows', () => {
    const host = new GameState()
    const viewport = new GameState()
    host.loadLevel(level1)
    host.player.vx = -MOVE_SPEED
    stepPhysics(host, false)
    assert.equal(host.playerFacing, -1)

    host.setPhysicalAlign({ x: 3, y: -24 })
    assert.deepEqual(host.physicalAlign, { x: 3, y: -16 })

    viewport.applySnapshot(host.createSnapshot(7))
    assert.equal(viewport.playerFacing, -1)
    assert.deepEqual(viewport.physicalAlign, { x: 3, y: -16 })

    const captureSkyGradient = (win: { id: string; screenX: number; screenY: number; width: number; height: number }) => {
      const gradients: Array<[number, number, number, number]> = []
      const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
          gradients.push([x0, y0, x1, y1])
          return { addColorStop: () => undefined }
        },
        fillRect: () => undefined,
        beginPath: () => undefined,
        moveTo: () => undefined,
        lineTo: () => undefined,
        stroke: () => undefined,
      } as unknown as CanvasRenderingContext2D
      const mapper = new CoordinateMapper(win, win.width, win.height, 1)
      drawArcadeBackdrop(ctx, host, mapper)
      return gradients[0]!
    }

    const mainGrad = captureSkyGradient({ id: 'main', screenX: 0, screenY: 0, width: 620, height: 520 })
    const toolGrad = captureSkyGradient({ id: 'tool', screenX: 620, screenY: 120, width: 420, height: 360 })
    // World y=0 and y=720 map to matching monitor Y (main y=0..720 vs tool y=-120..600 -> delta = -120)
    assert.deepEqual(mainGrad, [0, 0, 0, level1.worldHeight])
    assert.deepEqual(toolGrad, [0, -120, 0, level1.worldHeight - 120])
  })
})
