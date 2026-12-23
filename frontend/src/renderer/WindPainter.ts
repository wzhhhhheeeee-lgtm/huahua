import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { isWindBlocked } from '../core/LevelRules'
import type { Rect, WindZone } from '../utils/types'

export function drawWindZones(
  context: CanvasRenderingContext2D,
  state: GameState,
  mapper: CoordinateMapper,
  reducedMotion: boolean,
): void {
  const zones = state.level.wind?.zones
  if (!zones) return
  const time = reducedMotion ? 0 : Date.now()
  const tool = state.windows.find(item => item.id !== 'main')

  for (const zone of zones) {
    const blocked = Boolean(tool && isWindBlocked(zone, tool))
    const vent = zone.vent
    const housing = { x: vent.x - 4, y: vent.y, w: vent.w + 38, h: vent.h }
    if (!blocked && mapper.isRectVisible(zone)) {
      const origin = mapper.worldToCanvas({
        x: zone.dirX < 0 ? zone.x + zone.w : zone.x,
        y: vent.y + vent.h / 2,
      })
      context.save()
      context.translate(origin.x, origin.y)
      context.scale(zone.dirX * mapper.scale, mapper.scale)
      drawAirflow(context, zone, time)
      context.restore()
    }
    if (mapper.isRectVisible(housing)) {
      const center = mapper.worldToCanvas({ x: vent.x + vent.w / 2, y: vent.y + vent.h / 2 })
      context.save()
      context.translate(center.x, center.y)
      context.scale(mapper.scale, mapper.scale)
      drawFan(context, vent, zone.dirX, blocked, time)
      context.restore()
    }
  }
}

function drawAirflow(context: CanvasRenderingContext2D, zone: WindZone, time: number): void {
  const spread = zone.h / 2
  const glow = context.createLinearGradient(0, 0, zone.w, 0)
  glow.addColorStop(0, 'rgba(126, 220, 255, 0.29)')
  glow.addColorStop(0.6, 'rgba(78, 177, 244, 0.12)')
  glow.addColorStop(1, 'rgba(78, 177, 244, 0)')
  context.fillStyle = glow
  context.beginPath()
  context.moveTo(0, -30)
  context.quadraticCurveTo(zone.w * 0.38, -spread, zone.w, -spread)
  context.lineTo(zone.w, spread)
  context.quadraticCurveTo(zone.w * 0.38, spread, 0, 30)
  context.closePath()
  context.fill()

  context.lineCap = 'round'
  for (let lane = 0; lane < 9; lane += 1) {
    const height = (lane - 4) / 4
    context.strokeStyle = lane % 2 ? '#81c7fb' : '#d8f6ff'
    context.lineWidth = lane % 2 ? 1.3 : 2.4
    for (let streak = 0; streak < 2; streak += 1) {
      const front = ((time % 1200) / 1200 + lane * 0.137 + streak * 0.5) % 1
      const start = Math.max(0, front - (lane % 2 ? 0.14 : 0.23))
      context.globalAlpha = Math.min(1, front * 12, (1 - front) * 7) * (lane % 2 ? 0.58 : 0.86)
      context.beginPath()
      for (let sample = 0; sample <= 5; sample += 1) {
        const t = start + (front - start) * sample / 5
        const x = zone.w * t
        const y = height * (28 + (spread - 38) * t) + Math.sin(t * 10 - lane) * 11 * t
        if (sample === 0) context.moveTo(x, y)
        else context.lineTo(x, y)
      }
      context.stroke()
    }
  }

  context.globalAlpha = 0.65
  context.strokeStyle = '#c7f1ff'
  context.lineWidth = 2.5
  for (const t of [0.2, 0.47, 0.74]) {
    const x = zone.w * t
    context.beginPath()
    context.moveTo(x - 5, -5)
    context.lineTo(x + 2, 0)
    context.lineTo(x - 5, 5)
    context.stroke()
  }
}

function drawFan(
  context: CanvasRenderingContext2D,
  vent: Rect,
  direction: number,
  blocked: boolean,
  time: number,
): void {
  const accent = blocked ? '#5eeab2' : '#ffad5e'
  context.scale(-direction, 1)
  context.fillStyle = '#121b2f'
  context.fillRect(-vent.w / 2, -vent.h / 2, vent.w + 28, vent.h)
  context.fillStyle = '#354562'
  context.fillRect(2, -vent.h / 2 + 3, vent.w + 13, 5)
  context.fillRect(2, vent.h / 2 - 8, vent.w + 13, 5)
  context.fillStyle = accent
  context.fillRect(27, -vent.h / 2 + 12, 6, 4)
  context.fillRect(27, vent.h / 2 - 16, 6, 4)

  context.save()
  context.scale(0.48, 1)
  context.fillStyle = '#0b1629'
  context.strokeStyle = accent
  context.lineWidth = 4
  context.beginPath()
  context.arc(0, 0, 34, 0, Math.PI * 2)
  context.fill()
  context.stroke()

  context.save()
  context.rotate(blocked ? 0 : (time % 680) * Math.PI * 2 / 680)
  context.fillStyle = blocked ? '#516477' : '#bbe9fc'
  for (let blade = 0; blade < 4; blade += 1) {
    context.beginPath()
    context.moveTo(2, 3)
    context.bezierCurveTo(7, -4, 18, -9, 28, -5)
    context.bezierCurveTo(33, 7, 23, 18, 15, 17)
    context.quadraticCurveTo(11, 8, 2, 3)
    context.fill()
    context.rotate(Math.PI / 2)
  }
  context.restore()
  context.fillStyle = accent
  context.beginPath()
  context.arc(0, 0, 6, 0, Math.PI * 2)
  context.fill()
  context.restore()

  if (blocked) {
    context.fillStyle = 'rgba(11, 38, 39, 0.83)'
    context.fillRect(-vent.w / 2, -vent.h / 2, vent.w, vent.h)
    context.strokeStyle = accent
    context.lineWidth = 2
    context.strokeRect(-vent.w / 2, -vent.h / 2, vent.w, vent.h)
    for (let y = -vent.h / 2 + 8; y < vent.h / 2; y += 9) {
      context.fillStyle = '#32796d'
      context.fillRect(-vent.w / 2 + 3, y, vent.w - 6, 2)
    }
  }
}
