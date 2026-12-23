import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import {
  getBarrelAngleRad,
  getEnemyRect,
  getLaserPhase,
  getMovingPlatformRect,
  getSawCenter,
  isBarrelVisible,
  isBeatPlatformActive,
  isBoostPadVisible,
  isCrumbleSolid,
  isParryOrbVisible,
  isSpringVisible,
} from '../core/LevelMechanics'
import {
  BEAT_WARN_TICKS,
  DEFAULT_BARREL_AUTO_FIRE_TICKS,
  DEFAULT_BARREL_RADIUS,
  DEFAULT_BEAT_PERIOD_TICKS,
  DEFAULT_CRUMBLE_HOLD_TICKS,
  DEFAULT_PARRY_RADIUS,
  PLAYER_SIZE,
  SPRING_PULSE_TICKS,
  TOOL_CATCH_BAND_TOP_OFFSET,
  TOOL_CATCH_COOLDOWN_TICKS,
} from '../utils/constants'
import type { Point, Rect } from '../utils/types'

export function drawWalls(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const walls = state.level.walls
  if (!walls) return
  for (const wall of walls) {
    if (!mapper.isRectVisible(wall)) continue
    const p = mapper.worldToCanvas(wall)
    const w = wall.w * mapper.scale
    const h = wall.h * mapper.scale

    context.fillStyle = '#1e293b'
    context.fillRect(p.x, p.y, w, h)
    context.fillStyle = '#0f172a'
    context.fillRect(p.x + w * 0.25, p.y, w * 0.5, h)

    // Climbable wall-jump grip notches on left & right faces.
    const gripStep = 22
    const gripW = Math.max(2, 4 * mapper.scale)
    const gripH = Math.max(2, 6 * mapper.scale)
    context.fillStyle = '#94a3b8'
    for (let wy = wall.y + 10; wy < wall.y + wall.h - 10; wy += gripStep) {
      const gy = mapper.worldToCanvas({ x: wall.x, y: wy }).y
      context.fillRect(p.x + 1, gy, gripW, gripH)
      context.fillRect(p.x + w - gripW - 1, gy, gripW, gripH)
    }

    context.strokeStyle = '#64748b'
    context.lineWidth = Math.max(1, 1.5 * mapper.scale)
    context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
  }
}

export function drawMovingPlatforms(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const lifts = state.level.movingPlatforms
  if (!lifts) return
  const tick = state.levelRuntime.tickCount

  for (const spec of lifts) {
    const startCenter = mapper.worldToCanvas({ x: spec.x + spec.w / 2, y: spec.y + spec.h / 2 })
    const endCenter = mapper.worldToCanvas({ x: spec.endX + spec.w / 2, y: spec.endY + spec.h / 2 })
    context.save()
    context.setLineDash([5, 5])
    context.strokeStyle = 'rgba(251, 191, 36, 0.36)'
    context.lineWidth = Math.max(1, 1.6 * mapper.scale)
    context.beginPath()
    context.moveTo(startCenter.x, startCenter.y)
    context.lineTo(endCenter.x, endCenter.y)
    context.stroke()
    context.restore()

    const rect = getMovingPlatformRect(spec, tick)
    if (!mapper.isRectVisible(rect)) continue
    const p = mapper.worldToCanvas(rect)
    const w = rect.w * mapper.scale
    const h = rect.h * mapper.scale
    const isCart = spec.style === 'saw_cart'
    context.fillStyle = isCart ? '#451a03' : '#422006'
    context.fillRect(p.x, p.y, w, h)
    context.fillStyle = isCart ? '#fb923c' : '#f59e0b'
    context.fillRect(p.x, p.y, w, Math.max(2, 4.5 * mapper.scale))
    context.fillStyle = '#fef3c7'
    const rivet = Math.max(2, 3 * mapper.scale)
    context.fillRect(p.x + 5 * mapper.scale, p.y + h * 0.55, rivet, rivet)
    context.fillRect(p.x + w - 8 * mapper.scale, p.y + h * 0.55, rivet, rivet)
    context.strokeStyle = isCart ? '#fdba74' : '#fcd34d'
    context.lineWidth = 1
    context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
  }
}

export function drawCrumblePlatforms(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const list = state.level.crumblePlatforms
  if (!list) return
  for (let i = 0; i < list.length; i += 1) {
    const cp = list[i]!
    if (!mapper.isRectVisible(cp)) continue
    const timer = state.levelRuntime.crumbleTimers[i] ?? 0
    const hold = cp.holdTicks ?? DEFAULT_CRUMBLE_HOLD_TICKS
    const solid = isCrumbleSolid(cp, timer)
    const p = mapper.worldToCanvas(cp)
    const w = cp.w * mapper.scale
    const h = cp.h * mapper.scale

    if (!solid) {
      context.save()
      context.setLineDash([4, 4])
      context.strokeStyle = 'rgba(253, 224, 71, 0.35)'
      context.lineWidth = 1.2
      context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
      context.restore()
      continue
    }

    const shaking = timer > 0
    const shakeX = shaking ? Math.sin(timer * 1.9) * 2.5 * mapper.scale : 0
    const shakeY = shaking ? Math.cos(timer * 2.3) * 1.2 * mapper.scale : 0
    const ratio = shaking ? Math.min(1, timer / hold) : 0

    context.fillStyle = shaking ? '#78350f' : '#d6d3d1'
    context.fillRect(p.x + shakeX, p.y + shakeY, w, h)
    context.fillStyle = shaking ? '#fbbf24' : '#f5f5f4'
    context.fillRect(p.x + shakeX, p.y + shakeY, w, Math.max(2, 5 * mapper.scale))

    // Crack lines communicate impending drop clearly.
    context.strokeStyle = shaking ? '#fef08a' : '#78716c'
    context.lineWidth = Math.max(1, 1.2 * mapper.scale)
    context.beginPath()
    context.moveTo(p.x + shakeX + w * 0.32, p.y + shakeY)
    context.lineTo(p.x + shakeX + w * 0.38, p.y + shakeY + h * 0.55)
    context.lineTo(p.x + shakeX + w * 0.3, p.y + shakeY + h)
    context.moveTo(p.x + shakeX + w * 0.68, p.y + shakeY)
    context.lineTo(p.x + shakeX + w * 0.62, p.y + shakeY + h * 0.6)
    context.lineTo(p.x + shakeX + w * 0.72, p.y + shakeY + h)
    context.stroke()

    if (shaking) {
      context.fillStyle = '#ef4444'
      context.fillRect(p.x + shakeX, p.y + shakeY + h - 3, w * (1 - ratio), 3)
    }
    context.strokeStyle = '#57534e'
    context.strokeRect(p.x + shakeX + 0.5, p.y + shakeY + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
  }
}

export function drawBeatPlatforms(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const list = state.level.beatPlatforms
  if (!list) return
  const tick = state.levelRuntime.tickCount

  for (const bp of list) {
    if (!mapper.isRectVisible(bp)) continue
    const period = Math.max(10, bp.periodTicks ?? DEFAULT_BEAT_PERIOD_TICKS)
    const active = isBeatPlatformActive(bp, tick)
    const remaining = period - (tick % period)
    const warning = active && remaining <= BEAT_WARN_TICKS && Math.floor(tick / 4) % 2 === 0
    const p = mapper.worldToCanvas(bp)
    const w = bp.w * mapper.scale
    const h = bp.h * mapper.scale
    const mainColor = bp.group === 0 ? '#fb7185' : '#38bdf8'
    const darkColor = bp.group === 0 ? '#881337' : '#0c4a6e'
    const rimColor = bp.group === 0 ? '#ffe4e6' : '#e0f2fe'

    if (!active) {
      context.save()
      context.setLineDash([4, 4])
      context.strokeStyle = bp.group === 0 ? 'rgba(251, 113, 133, 0.42)' : 'rgba(56, 189, 248, 0.42)'
      context.lineWidth = Math.max(1.2, 1.8 * mapper.scale)
      context.strokeRect(p.x + 1, p.y + 1, Math.max(1, w - 2), Math.max(1, h - 2))
      context.restore()
      continue
    }

    context.globalAlpha = warning ? 0.52 : 1
    context.fillStyle = darkColor
    context.fillRect(p.x, p.y, w, h)
    context.fillStyle = mainColor
    context.fillRect(p.x, p.y, w, Math.max(2, 5 * mapper.scale))
    // Countdown bar embedded inside the beat block.
    const ratio = remaining / period
    context.fillStyle = rimColor
    context.fillRect(p.x + 2, p.y + h - 3, Math.max(0, (w - 4) * ratio), 2)
    context.strokeStyle = rimColor
    context.lineWidth = 1
    context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
    context.globalAlpha = 1
  }
}

export function drawSprings(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const springs = state.level.springs
  if (!springs) return
  for (let i = 0; i < springs.length; i += 1) {
    const sp = springs[i]!
    if (!mapper.isRectVisible(sp)) continue
    const p = mapper.worldToCanvas(sp)
    const w = sp.w * mapper.scale
    const h = sp.h * mapper.scale
    if (!isSpringVisible(sp, state.levelRuntime)) {
      context.save()
      context.setLineDash([4, 4])
      context.strokeStyle = 'rgba(248, 113, 113, 0.45)'
      context.lineWidth = 1.4
      context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
      context.restore()
      continue
    }
    const pulse = (state.levelRuntime.springPulseTicks[i] ?? 0) / SPRING_PULSE_TICKS
    const stretch = Math.sin(pulse * Math.PI) * 5 * mapper.scale
    const dir = sp.dir ?? 'up'

    context.save()
    // Base housing
    context.fillStyle = '#334155'
    context.fillRect(p.x, p.y + h * 0.55, w, h * 0.45)
    // Coil zigzag
    context.strokeStyle = '#e2e8f0'
    context.lineWidth = Math.max(1.2, 2 * mapper.scale)
    context.beginPath()
    context.moveTo(p.x + w * 0.25, p.y + h * 0.65)
    context.lineTo(p.x + w * 0.75, p.y + h * 0.42 - stretch * 0.5)
    context.lineTo(p.x + w * 0.25, p.y + h * 0.22 - stretch)
    context.stroke()
    // Red bumper cap
    context.fillStyle = dir === 'up' ? '#ef4444' : '#f59e0b'
    context.fillRect(p.x - 1, p.y - stretch, w + 2, Math.max(3, 5.5 * mapper.scale))
    context.fillStyle = '#fef08a'
    context.fillRect(p.x + 2, p.y - stretch + 1, w - 4, Math.max(1, 2 * mapper.scale))
    if (dir === 'up_right' || dir === 'up_left') {
      const sign = dir === 'up_right' ? 1 : -1
      context.strokeStyle = '#fde047'
      context.lineWidth = Math.max(1.2, 1.8 * mapper.scale)
      const cx = p.x + w / 2
      const cy = p.y - 6 * mapper.scale - stretch
      context.beginPath()
      context.moveTo(cx - sign * 5 * mapper.scale, cy + 4 * mapper.scale)
      context.lineTo(cx + sign * 5 * mapper.scale, cy - 4 * mapper.scale)
      context.lineTo(cx + sign * 1 * mapper.scale, cy - 4 * mapper.scale)
      context.moveTo(cx + sign * 5 * mapper.scale, cy - 4 * mapper.scale)
      context.lineTo(cx + sign * 5 * mapper.scale, cy)
      context.stroke()
    }
    context.restore()
  }
}

export function drawBoostPads(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const pads = state.level.boostPads
  if (!pads) return
  const shift = reducedMotion ? 0 : (Date.now() / 65) % 12
  for (const pad of pads) {
    if (!mapper.isRectVisible(pad)) continue
    const p = mapper.worldToCanvas(pad)
    const w = pad.w * mapper.scale
    const h = pad.h * mapper.scale
    if (!isBoostPadVisible(pad, state.levelRuntime)) {
      context.save()
      context.setLineDash([4, 4])
      context.strokeStyle = 'rgba(52, 211, 153, 0.45)'
      context.lineWidth = 1.4
      context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
      context.restore()
      continue
    }

    context.save()
    context.fillStyle = '#064e3b'
    context.fillRect(p.x, p.y, w, h)
    context.strokeStyle = '#34d399'
    context.lineWidth = 1.2
    context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))

    context.beginPath()
    context.rect(p.x, p.y, w, h)
    context.clip()
    context.strokeStyle = '#fde047'
    context.lineWidth = Math.max(1.5, 2.2 * mapper.scale)
    const step = 12 * mapper.scale
    const offset = (pad.dirX > 0 ? shift : -shift) * mapper.scale
    for (let x = p.x - step; x < p.x + w + step; x += step) {
      const cx = x + offset
      const dir = pad.dirX * 4 * mapper.scale
      context.beginPath()
      context.moveTo(cx - dir, p.y + 2)
      context.lineTo(cx + dir * 0.5, p.y + h / 2)
      context.lineTo(cx - dir, p.y + h - 2)
      context.stroke()
    }
    context.restore()
  }
}

export function drawParryOrbs(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const orbs = state.level.parryOrbs
  if (!orbs) return
  const now = reducedMotion ? 0 : Date.now()
  for (let i = 0; i < orbs.length; i += 1) {
    const orb = orbs[i]!
    const r = orb.radius ?? DEFAULT_PARRY_RADIUS
    if (!mapper.isRectVisible({ x: orb.x - r - 8, y: orb.y - r - 8, w: (r + 8) * 2, h: (r + 8) * 2 })) continue
    const cooldown = state.levelRuntime.parryCooldowns[i] ?? 0
    const visible = isParryOrbVisible(orb, state.levelRuntime)
    const c = mapper.worldToCanvas(orb)
    const sr = r * mapper.scale

    if (!visible) {
      context.save()
      context.setLineDash([4, 4])
      context.strokeStyle = 'rgba(244, 114, 182, 0.35)'
      context.lineWidth = 1.4
      context.beginPath()
      context.arc(c.x, c.y, sr, 0, Math.PI * 2)
      context.stroke()
      context.restore()
      continue
    }

    context.save()
    context.globalAlpha = cooldown > 0 ? 0.25 : 1
    // Outer rotating pink parry halo
    context.translate(c.x, c.y)
    context.rotate(now / 420 + i)
    context.strokeStyle = '#f472b6'
    context.lineWidth = Math.max(1.5, 2.4 * mapper.scale)
    context.setLineDash([6 * mapper.scale, 4 * mapper.scale])
    context.beginPath()
    context.arc(0, 0, sr + 3 * mapper.scale, 0, Math.PI * 2)
    context.stroke()
    context.setLineDash([])
    // Inner glowing candy core
    context.fillStyle = '#ec4899'
    context.beginPath()
    context.arc(0, 0, sr * 0.72, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = '#fdf2f8'
    context.beginPath()
    context.arc(-sr * 0.18, -sr * 0.18, sr * 0.26, 0, Math.PI * 2)
    context.fill()
    context.restore()
  }
}

export function drawBarrels(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const barrels = state.level.barrels
  if (!barrels) return
  const tick = state.levelRuntime.tickCount

  for (let i = 0; i < barrels.length; i += 1) {
    const barrel = barrels[i]!
    const r = barrel.radius ?? DEFAULT_BARREL_RADIUS
    if (!mapper.isRectVisible({ x: barrel.x - r - 60, y: barrel.y - r - 60, w: (r + 60) * 2, h: (r + 60) * 2 })) continue
    const c = mapper.worldToCanvas(barrel)
    const sr = r * mapper.scale
    const rad = getBarrelAngleRad(barrel, tick)
    const occupied = state.levelRuntime.activeBarrelIndex === i
    if (!isBarrelVisible(barrel, state.levelRuntime) && !occupied) {
      context.save()
      context.setLineDash([4, 4])
      context.strokeStyle = 'rgba(251, 191, 36, 0.45)'
      context.lineWidth = 1.4
      context.beginPath()
      context.arc(c.x, c.y, sr, 0, Math.PI * 2)
      context.stroke()
      context.restore()
      continue
    }

    context.save()
    context.translate(c.x, c.y)
    context.rotate(rad)
    // Dashed firing trajectory indicator
    context.save()
    context.setLineDash([5, 4])
    context.strokeStyle = occupied ? '#fde047' : 'rgba(253, 224, 71, 0.55)'
    context.lineWidth = Math.max(1.5, 2 * mapper.scale)
    context.beginPath()
    context.moveTo(sr + 2, 0)
    context.lineTo(sr + 38 * mapper.scale, 0)
    context.stroke()
    context.setLineDash([])
    context.beginPath()
    context.moveTo(sr + 40 * mapper.scale, 0)
    context.lineTo(sr + 30 * mapper.scale, -5 * mapper.scale)
    context.lineTo(sr + 30 * mapper.scale, 5 * mapper.scale)
    context.closePath()
    context.fillStyle = occupied ? '#fde047' : 'rgba(253, 224, 71, 0.65)'
    context.fill()
    context.restore()

    // Wooden barrel body
    const bw = sr * 1.9
    const bh = sr * 1.5
    context.fillStyle = occupied ? '#b45309' : '#78350f'
    context.fillRect(-bw / 2, -bh / 2, bw, bh)
    // Brass hoop rings
    context.fillStyle = '#fbbf24'
    context.fillRect(-bw / 2 + 3 * mapper.scale, -bh / 2, 3 * mapper.scale, bh)
    context.fillRect(bw / 2 - 6 * mapper.scale, -bh / 2, 3 * mapper.scale, bh)
    // Barrel muzzle rim
    context.fillStyle = '#1f2937'
    context.fillRect(bw / 2 - 2 * mapper.scale, -bh * 0.36, 5 * mapper.scale, bh * 0.72)
    context.strokeStyle = occupied ? '#fef08a' : '#451a03'
    context.lineWidth = Math.max(1.2, 2 * mapper.scale)
    context.strokeRect(-bw / 2, -bh / 2, bw, bh)
    context.restore()

    if (occupied) {
      const autoFire = barrel.autoFireTicks ?? DEFAULT_BARREL_AUTO_FIRE_TICKS
      if (autoFire > 0) {
        const ratio = Math.min(1, state.levelRuntime.barrelTimer / autoFire)
        context.strokeStyle = '#fde047'
        context.lineWidth = Math.max(2, 3 * mapper.scale)
        context.beginPath()
        context.arc(c.x, c.y, sr + 8 * mapper.scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio)
        context.stroke()
      }
    }
  }
}

export function drawHazards(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const hazards = state.level.hazards
  if (!hazards) return
  const tick = state.levelRuntime.hazardTickCount

  for (const h of hazards) {
    if (h.kind === 'spikes') {
      if (!mapper.isRectVisible(h)) continue
      drawSpikes(context, h, Boolean(h.pogoable), mapper)
    } else if (h.kind === 'saw') {
      const center = getSawCenter(h, tick)
      if (h.endX !== undefined || h.endY !== undefined) {
        const a = mapper.worldToCanvas({ x: h.x, y: h.y })
        const b = mapper.worldToCanvas({ x: h.endX ?? h.x, y: h.endY ?? h.y })
        context.save()
        context.setLineDash([4, 4])
        context.strokeStyle = 'rgba(248, 113, 113, 0.36)'
        context.lineWidth = 1.4
        context.beginPath()
        context.moveTo(a.x, a.y)
        context.lineTo(b.x, b.y)
        context.stroke()
        context.restore()
      }
      if (!mapper.isRectVisible({ x: center.x - h.radius - 6, y: center.y - h.radius - 6, w: (h.radius + 6) * 2, h: (h.radius + 6) * 2 })) continue
      drawSaw(context, center, h.radius, Boolean(h.pogoable), mapper, reducedMotion)
    } else if (h.kind === 'laser') {
      if (!mapper.isRectVisible(h)) continue
      drawLaser(context, h, getLaserPhase(h, tick), mapper)
    }
  }
}

function drawSpikes(
  context: CanvasRenderingContext2D,
  rect: Rect,
  pogoable: boolean,
  mapper: CoordinateMapper,
): void {
  const p = mapper.worldToCanvas(rect)
  const w = rect.w * mapper.scale
  const h = rect.h * mapper.scale
  const count = Math.max(2, Math.round(rect.w / 14))
  const toothW = w / count
  context.save()
  for (let i = 0; i < count; i += 1) {
    const x0 = p.x + i * toothW
    context.beginPath()
    context.moveTo(x0, p.y + h)
    context.lineTo(x0 + toothW / 2, p.y)
    context.lineTo(x0 + toothW, p.y + h)
    context.closePath()
    context.fillStyle = pogoable ? '#a855f7' : '#dc2626'
    context.fill()
    context.strokeStyle = pogoable ? '#f3e8ff' : '#fecaca'
    context.lineWidth = Math.max(0.8, 1.1 * mapper.scale)
    context.stroke()
  }
  context.restore()
}

function drawSaw(
  context: CanvasRenderingContext2D,
  center: Point,
  radius: number,
  pogoable: boolean,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const c = mapper.worldToCanvas(center)
  const sr = radius * mapper.scale
  const teeth = 10
  const rot = reducedMotion ? 0 : Date.now() / 110
  context.save()
  context.translate(c.x, c.y)
  context.rotate(rot)
  context.beginPath()
  for (let i = 0; i < teeth * 2; i += 1) {
    const a = (i / (teeth * 2)) * Math.PI * 2
    const rad = i % 2 === 0 ? sr : sr * 0.68
    const x = Math.cos(a) * rad
    const y = Math.sin(a) * rad
    if (i === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  }
  context.closePath()
  context.fillStyle = pogoable ? '#c084fc' : '#e2e8f0'
  context.fill()
  context.strokeStyle = pogoable ? '#581c87' : '#991b1b'
  context.lineWidth = Math.max(1, 1.5 * mapper.scale)
  context.stroke()
  context.fillStyle = pogoable ? '#7e22ce' : '#dc2626'
  context.beginPath()
  context.arc(0, 0, sr * 0.34, 0, Math.PI * 2)
  context.fill()
  context.restore()
}

function drawLaser(
  context: CanvasRenderingContext2D,
  rect: Rect,
  phase: 'off' | 'warn' | 'on',
  mapper: CoordinateMapper,
): void {
  const p = mapper.worldToCanvas(rect)
  const w = rect.w * mapper.scale
  const h = rect.h * mapper.scale
  const vertical = rect.h >= rect.w

  context.save()
  if (phase === 'off') {
    context.setLineDash([4, 6])
    context.strokeStyle = 'rgba(251, 191, 36, 0.28)'
    context.lineWidth = 1.2
    context.beginPath()
    if (vertical) {
      context.moveTo(p.x + w / 2, p.y)
      context.lineTo(p.x + w / 2, p.y + h)
    } else {
      context.moveTo(p.x, p.y + h / 2)
      context.lineTo(p.x + w, p.y + h / 2)
    }
    context.stroke()
  } else if (phase === 'warn') {
    context.fillStyle = 'rgba(251, 191, 36, 0.3)'
    context.fillRect(p.x, p.y, w, h)
    context.strokeStyle = '#fbbf24'
    context.lineWidth = 1.5
    context.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1))
  } else {
    context.fillStyle = 'rgba(244, 63, 94, 0.46)'
    context.fillRect(p.x - 2, p.y - 2, w + 4, h + 4)
    context.fillStyle = '#fb7185'
    context.fillRect(p.x, p.y, w, h)
    context.fillStyle = '#fff1f2'
    if (vertical) context.fillRect(p.x + w * 0.28, p.y, w * 0.44, h)
    else context.fillRect(p.x, p.y + h * 0.28, w, h * 0.44)
  }
  // Emitters at both ends
  context.setLineDash([])
  context.fillStyle = phase === 'on' ? '#fda4af' : '#475569'
  const cap = Math.max(4, 7 * mapper.scale)
  if (vertical) {
    context.fillRect(p.x - 2, p.y - 2, w + 4, cap)
    context.fillRect(p.x - 2, p.y + h - cap + 2, w + 4, cap)
  } else {
    context.fillRect(p.x - 2, p.y - 2, cap, h + 4)
    context.fillRect(p.x + w - cap + 2, p.y - 2, cap, h + 4)
  }
  context.restore()
}

export function drawEnemies(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
): void {
  const enemies = state.level.enemies
  if (!enemies) return
  const tick = state.levelRuntime.hazardTickCount

  for (let i = 0; i < enemies.length; i += 1) {
    if ((state.levelRuntime.enemyCooldowns[i] ?? 0) !== 0) continue
    const spec = enemies[i]!
    const rect = getEnemyRect(spec, tick)
    if (!mapper.isRectVisible(rect)) continue
    const p = mapper.worldToCanvas(rect)
    const w = rect.w * mapper.scale
    const h = rect.h * mapper.scale
    const kind = spec.kind ?? 'goomba'
    const bob = Math.abs(Math.sin(tick * 0.22 + i)) * 2 * mapper.scale

    context.save()
    if (kind === 'goomba') {
      // Classic mushroom dome
      context.fillStyle = '#92400e'
      context.beginPath()
      context.arc(p.x + w / 2, p.y + h * 0.46 - bob, w * 0.5, Math.PI, 0)
      context.lineTo(p.x + w, p.y + h * 0.65 - bob)
      context.lineTo(p.x, p.y + h * 0.65 - bob)
      context.closePath()
      context.fill()
      // Stem & feet
      context.fillStyle = '#fef3c7'
      context.fillRect(p.x + w * 0.24, p.y + h * 0.62 - bob, w * 0.52, h * 0.3)
      context.fillStyle = '#1c1917'
      context.fillRect(p.x + w * 0.14, p.y + h * 0.84, w * 0.26, h * 0.16)
      context.fillRect(p.x + w * 0.6, p.y + h * 0.84, w * 0.26, h * 0.16)
      // Eyes
      context.fillStyle = '#ffffff'
      context.fillRect(p.x + w * 0.26, p.y + h * 0.36 - bob, Math.max(2, w * 0.16), Math.max(2, h * 0.2))
      context.fillRect(p.x + w * 0.58, p.y + h * 0.36 - bob, Math.max(2, w * 0.16), Math.max(2, h * 0.2))
    } else if (kind === 'beetle') {
      context.fillStyle = '#0e7490'
      context.fillRect(p.x, p.y + h * 0.18 - bob * 0.5, w, h * 0.65)
      context.fillStyle = '#67e8f9'
      context.fillRect(p.x + 2, p.y + h * 0.2 - bob * 0.5, w - 4, h * 0.18)
      context.fillStyle = '#164e63'
      context.fillRect(p.x + w * 0.15, p.y + h * 0.82, w * 0.2, h * 0.18)
      context.fillRect(p.x + w * 0.65, p.y + h * 0.82, w * 0.2, h * 0.18)
    } else {
      // Hovering drone
      context.fillStyle = '#334155'
      context.beginPath()
      context.arc(p.x + w / 2, p.y + h * 0.5 - bob, w * 0.46, 0, Math.PI * 2)
      context.fill()
      context.strokeStyle = '#94a3b8'
      context.lineWidth = 1.2
      context.stroke()
      context.fillStyle = '#ef4444'
      context.fillRect(p.x + w * 0.25, p.y + h * 0.42 - bob, w * 0.5, Math.max(2, h * 0.18))
    }
    context.restore()
  }
}

export function drawWindowAssistOverlays(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  playerPosition: Point,
): void {
  const runtime = state.levelRuntime
  if (runtime.respawnInvulnTicks > 0) {
    const c = mapper.worldToCanvas({
      x: playerPosition.x + PLAYER_SIZE / 2,
      y: playerPosition.y + PLAYER_SIZE / 2,
    })
    const blink = Math.floor(runtime.respawnInvulnTicks / 4) % 2 === 0
    context.save()
    context.strokeStyle = blink ? 'rgba(253, 224, 71, 0.9)' : 'rgba(114, 255, 213, 0.72)'
    context.lineWidth = Math.max(1.5, 2.4 * mapper.scale)
    context.beginPath()
    context.arc(c.x, c.y, 17 * mapper.scale, 0, Math.PI * 2)
    context.stroke()
    context.restore()
  }

  if (!state.level.windowAssist) return
  const tool = state.windows.find((item) => item.id !== 'main')
  if (!tool) return
  const toolRect: Rect = { x: tool.screenX, y: tool.screenY, w: tool.width, h: tool.height }
  if (!mapper.isRectVisible(toolRect)) return

  const p = mapper.worldToCanvas(toolRect)
  const w = toolRect.w * mapper.scale
  const h = toolRect.h * mapper.scale

  if (runtime.slowFieldActive) {
    context.save()
    context.fillStyle = 'rgba(56, 189, 248, 0.08)'
    context.fillRect(p.x, p.y, w, h)
    context.setLineDash([7, 5])
    context.strokeStyle = 'rgba(125, 211, 252, 0.72)'
    context.lineWidth = 2
    context.strokeRect(p.x + 1, p.y + 1, Math.max(1, w - 2), Math.max(1, h - 2))
    context.setLineDash([])
    context.fillStyle = 'rgba(12, 74, 110, 0.86)'
    context.fillRect(p.x + 8, p.y + 8, 92, 20)
    context.fillStyle = '#e0f2fe'
    context.font = '600 11px "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif'
    context.fillText('0.5× 慢速透镜', p.x + 16, p.y + 22)
    context.restore()
  }

  // Draggable Tool-Window bottom Air-Cushion rescue bar.
  const cushionY = tool.screenY + tool.height - TOOL_CATCH_BAND_TOP_OFFSET + 14
  const cp = mapper.worldToCanvas({ x: tool.screenX + 8, y: cushionY })
  const cw = Math.max(16, (tool.width - 16) * mapper.scale)
  const ch = Math.max(3, 5 * mapper.scale)
  const cooldown = runtime.toolCatchCooldown
  const ready = cooldown <= 0
  const fillRatio = ready ? 1 : Math.max(0, 1 - cooldown / TOOL_CATCH_COOLDOWN_TICKS)

  context.save()
  context.fillStyle = ready ? 'rgba(16, 185, 129, 0.25)' : 'rgba(148, 163, 184, 0.2)'
  context.fillRect(cp.x, cp.y, cw, ch)
  context.fillStyle = ready ? '#34d399' : '#fbbf24'
  context.fillRect(cp.x, cp.y, cw * fillRatio, ch)
  context.setLineDash([4, 4])
  context.strokeStyle = ready ? 'rgba(167, 243, 208, 0.7)' : 'rgba(251, 191, 36, 0.45)'
  context.lineWidth = 1
  context.strokeRect(cp.x + 0.5, cp.y + 0.5, Math.max(1, cw - 1), Math.max(1, ch - 1))
  context.restore()
}
