import type { GameState } from './GameState'
import { getActiveLevelPlatforms, isWindBlocked } from './LevelRules'

export function getLevelObjective(state: GameState): string {
  const { level, levelRuntime: runtime, player } = state
  if (runtime.portalChargeRatio >= 1) return '已穿过本关传送门'

  if (runtime.activeBarrelIndex !== null) {
    return '已在桶炮内！按 Space 朝箭头方向发射（稍后也会自动发射）'
  }
  if (player.hasKey) {
    if (!level.loop) return '钥匙已到手，跳上最后的平台，进入传送门'
    if (runtime.loopFountainActive) return '星泉喷涌中，用 A / D 对准星门'
    const main = state.windows.find(window => window.id === 'main')
    const tool = state.windows.find(window => window.id !== 'main')
    const shaftX = level.loop.shaftX ?? level.portal.x
    if (main && (shaftX < main.screenX + 10 || shaftX > main.screenX + main.width - 10)) {
      return '先拉宽或移动主窗，让右侧星门完整出现在主窗里'
    }
    if (tool) {
      if (Math.abs(tool.screenY - (main ? main.screenY + main.height : 0)) <= 40 &&
        (shaftX < tool.screenX + 16 || shaftX > tool.screenX + tool.width - 16)) {
        return '工具窗已贴合，沿主窗底边横移到星门正下方'
      }
      if (runtime.loopActive) return '星泉已就位，跳进喷泉升向星门'
    }
    return '把工具窗贴到主窗正下方，让两扇窗在星门下方横向重叠'
  }

  if (level.stitch) {
    if (runtime.checkpointReached) return '从灯塔底座连续跳上高台，收集钥匙'
    const wind = level.wind?.zones[0]
    const tool = state.windows.find(window => window.id !== 'main')
    if (runtime.stitchActive) {
      if (wind && (!tool || !isWindBlocked(wind, tool))) {
        return '绿桥已连通，保持贴窗并上下移动工具窗，盖住桥右侧的风扇出风口'
      }
      return '绿桥已连通，风扇已挡住，穿过断桥到达灯塔底座'
    }
  }
  if (level.pool) {
    if (runtime.checkpointReached) {
      const step = level.hiddenPlatforms?.[0]
      if (step && getActiveLevelPlatforms(level, runtime).includes(step)) {
        return '台阶已显影，踩着台阶跳到对岸取钥匙'
      }
      const main = state.windows.find(window => window.id === 'main')
      if (step && main && main.screenX + main.width <= step.x + 20) {
        return '先把主窗拉宽到右岸，再用工具窗照出隐藏台阶'
      }
      if (runtime.waterLevel < (level.xray?.minWaterSurfaceY ?? 0)) {
        return '在救生台上放水：拉宽主窗或抬高工具窗，让水面降到蓝线下方'
      }
      return '抬高工具窗，让两窗重叠区盖住整个金框台阶，再跳去取钥匙'
    }
    if (runtime.waterLevel <= 258) return '水位已升高，在水面起跳登上救生台'
  }
  const firstStep = level.hiddenPlatforms?.[0]
  if (level.loop && runtime.checkpointReached) return '碰到右岸平台上的钥匙即可拾取'
  if (level.loop && firstStep && player.x >= firstStep.x + firstStep.w) {
    return '在中央平台停稳，移动工具窗盖住第二块台阶，再跳到右侧取钥匙'
  }
  return level.hint
}
