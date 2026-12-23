import type { CoordinateMapper } from '../core/CoordinateMapper'
import type { GameState } from '../core/GameState'
import { getLevelCheckpoints } from '../core/LevelMechanics'
import { isWindBlocked } from '../core/LevelRules'

interface HudLine {
  text: string
  tone: 'ok' | 'warn' | 'info' | 'tool'
  meter?: {
    ratio: number
    threshold?: number
    color: string
  }
}

const TARGET_WATER_Y = 258
const BASE_WATER_Y = 420

export class HudPainter {
  draw(
    context: CanvasRenderingContext2D,
    state: GameState,
    mapper: CoordinateMapper,
    selfId: string,
  ): void {
    if (mapper.width < 140 || mapper.height < 96) return
    const selfWin = state.windows.find((item) => item.id === selfId)
    if (selfId !== 'main') {
      const sizeText = selfWin ? `${Math.round(selfWin.width)}×${Math.round(selfWin.height)}` : ''
      const shardText = state.level.shards?.length
        ? ` · 光尘 ${shardCount(state)}/${state.level.shards.length}`
        : ''
      this.drawBox(context, [{ text: `工具视口 ${sizeText}${shardText}`, tone: 'tool' }], mapper, 'top')
      return
    }

    const lines: HudLine[] = []
    if (state.level.stitch && !state.levelRuntime.checkpointReached) {
      lines.push({
        text: `断桥缝合 · ${state.levelRuntime.stitchActive ? '已连通' : '待对接'}`,
        tone: state.levelRuntime.stitchActive ? 'ok' : 'warn',
      })
      const zone = state.level.wind?.zones[0]
      const tool = state.windows.find(item => item.id !== 'main')
      if (zone) {
        const blocked = Boolean(tool && isWindBlocked(zone, tool))
        lines.push({ text: blocked ? '风扇 · 已挡住' : '风扇 · 强横风', tone: blocked ? 'ok' : 'warn' })
      }
    }

    const main = state.windows.find((windowRect) => windowRect.id === 'main')
    const showWater = Boolean(state.level.pool && !state.levelRuntime.checkpointReached)
    if (showWater && main) {
      const tankW = state.levelRuntime.waterBounds?.w ?? main.width
      const level = state.levelRuntime.waterLevel
      const waterRatio = Math.max(0, Math.min(1, (BASE_WATER_Y - level) / (BASE_WATER_Y - TARGET_WATER_Y)))
      lines.push({
        text: `液宽 ${Math.round(tankW)} · 水位 ${Math.round(level)}`,
        tone: level <= TARGET_WATER_Y + 12 ? 'ok' : 'info',
        meter: {
          ratio: waterRatio,
          color: level <= TARGET_WATER_Y + 12 ? '#2ee59d' : '#38bdf8',
        },
      })
    }

    if (state.level.key) {
      lines.push({
        text: `钥匙 · ${state.player.hasKey ? '已取得' : '未取得'}`,
        tone: state.player.hasKey ? 'ok' : 'warn',
      })
    }

    if (state.level.xray && !showWater && !state.player.hasKey) {
      const area = state.levelRuntime.xrayRect
        ? Math.round(state.levelRuntime.xrayRect.w * state.levelRuntime.xrayRect.h)
        : 0
      lines.push({
        text: state.levelRuntime.waterLevel < (state.level.xray.minWaterSurfaceY ?? 0)
          ? '透视台阶 · 等待水位下降'
          : `X 光透视 · ${state.levelRuntime.xrayActive ? '已激活' : '待叠加'} (${area} px²)`,
        tone: state.levelRuntime.xrayActive ? 'ok' : 'warn',
      })
    }

    if (state.level.loop && state.player.hasKey) {
      const runtime = state.levelRuntime
      const status = runtime.loopFountainActive
        ? '星泉喷涌中 · A/D 对准星门'
        : runtime.loopActive
          ? '星泉已就位 · 跳进喷泉'
          : '请贴合工具窗至主窗下方'
      lines.push({
        text: status,
        tone: runtime.loopFountainActive ? 'ok' : 'info',
      })
    }

    if (state.level.shards?.length) {
      const collected = shardCount(state)
      const total = state.level.shards.length
      lines.push({
        text: collected >= total ? `光尘 ${collected}/${total} · 全收集` : `光尘 ${collected}/${total}`,
        tone: collected >= total ? 'ok' : 'info',
      })
    }

    const checkpoints = getLevelCheckpoints(state.level)
    if (checkpoints.length > 1) {
      const reached = countBits(state.levelRuntime.reachedCheckpointMask)
      lines.push({
        text: `重生点 ${reached}/${checkpoints.length}`,
        tone: reached > 0 ? 'ok' : 'info',
      })
    }

    if (state.level.windowAssist) {
      if (state.levelRuntime.slowFieldActive) {
        lines.push({ text: '慢速透镜 · 0.5× 减速中', tone: 'info' })
      }
      const ready = state.levelRuntime.toolCatchCooldown <= 0
      lines.push({
        text: ready ? '窗底气垫 · 就绪' : '窗底气垫 · 充能中',
        tone: ready ? 'ok' : 'warn',
      })
    }

    if (lines.length === 0) return
    this.drawBox(context, lines, mapper, showWater ? 'bottom' : 'top')
  }

  private drawBox(
    context: CanvasRenderingContext2D,
    lines: readonly HudLine[],
    mapper: CoordinateMapper,
    verticalAlign: 'top' | 'bottom',
  ): void {
    context.save()
    context.font = '500 12px "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif'
    context.textAlign = 'left'
    context.textBaseline = 'middle'

    const padX = 12
    const padY = 8
    const dotSpace = 14
    const maxAllowed = Math.max(80, mapper.width - padX * 2 - dotSpace - 20)
    const textWidth = Math.min(
      maxAllowed,
      Math.max(...lines.map((line) => context.measureText(line.text).width)),
    )
    const boxW = Math.max(124, textWidth + padX * 2 + dotSpace)
    const contentH = lines.reduce((acc, line) => acc + (line.meter ? 29 : 19), 0)
    const boxH = contentH + padY * 2 - 2
    const left = Math.max(8, mapper.width - boxW - 10)
    const top = verticalAlign === 'bottom' ? Math.max(8, mapper.height - boxH - 10) : 10

    roundedRectPath(context, left, top, boxW, boxH, 9)
    context.fillStyle = 'rgba(11, 16, 28, 0.86)'
    context.fill()
    context.strokeStyle = 'rgba(148, 163, 184, 0.28)'
    context.lineWidth = 1
    context.stroke()

    // Subtle top hairline highlight
    context.strokeStyle = 'rgba(226, 232, 240, 0.09)'
    context.beginPath()
    context.moveTo(left + 8, top + 1)
    context.lineTo(left + boxW - 8, top + 1)
    context.stroke()

    let cursorY = top + padY
    for (const line of lines) {
      const cy = cursorY + 9
      const color = dotColor(line.tone)
      context.fillStyle = color
      context.beginPath()
      context.arc(left + padX + 3, cy, 3.2, 0, Math.PI * 2)
      context.fill()

      context.fillStyle = '#e8edf5'
      context.fillText(line.text, left + padX + dotSpace, cy, textWidth)

      if (line.meter) {
        const barX = left + padX + dotSpace
        const barY = cursorY + 20
        const barW = Math.max(40, boxW - padX * 2 - dotSpace)
        const barH = 5
        roundedRectPath(context, barX, barY, barW, barH, 2.5)
        context.fillStyle = 'rgba(148, 163, 184, 0.18)'
        context.fill()

        const fillW = Math.max(line.meter.ratio > 0.02 ? 4 : 0, barW * line.meter.ratio)
        if (fillW > 0) {
          roundedRectPath(context, barX, barY, fillW, barH, 2.5)
          context.fillStyle = line.meter.color
          context.fill()
        }
        if (line.meter.threshold !== undefined) {
          const tx = Math.round(barX + barW * line.meter.threshold)
          context.fillStyle = 'rgba(226, 232, 240, 0.65)'
          context.fillRect(tx, barY - 1, 1.5, barH + 2)
        }
      }
      cursorY += line.meter ? 29 : 19
    }
    context.restore()
  }
}

function roundedRectPath(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  context.beginPath()
  if (typeof context.roundRect === 'function') {
    context.roundRect(x, y, w, h, r)
    return
  }
  context.moveTo(x + r, y)
  context.arcTo(x + w, y, x + w, y + h, r)
  context.arcTo(x + w, y + h, x, y + h, r)
  context.arcTo(x, y + h, x, y, r)
  context.arcTo(x, y, x + w, y, r)
  context.closePath()
}

function dotColor(tone: HudLine['tone']): string {
  if (tone === 'ok') return '#2ee59d'
  if (tone === 'warn') return '#fbbf24'
  if (tone === 'tool') return '#f472b6'
  return '#38bdf8'
}

function shardCount(state: GameState): number {
  return countBits(state.levelRuntime.collectedShards)
}

function countBits(value: number): number {
  let bits = value
  let count = 0
  while (bits !== 0) {
    count += 1
    bits &= bits - 1
  }
  return count
}
