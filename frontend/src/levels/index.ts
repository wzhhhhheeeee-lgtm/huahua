import { level1 } from './level1'
import { level2 } from './level2'
import { level3 } from './level3'
import { level4, level5 } from './world1'
import { level6, level7, level8, level9, level10 } from './world2'
import { level11, level12, level13, level14, level15 } from './world3'
import { level16, level17, level18, level19, level20 } from './world4'
import { level21, level22, level23, level24, level25 } from './world5'
import { level26, level27, level28, level29, level30 } from './world6'
import type { LevelData } from '../utils/types'

export const LEVELS: readonly LevelData[] = [
  level1, level2, level3, level4, level5,
  level6, level7, level8, level9, level10,
  level11, level12, level13, level14, level15,
  level16, level17, level18, level19, level20,
  level21, level22, level23, level24, level25,
  level26, level27, level28, level29, level30,
]

export function getLevelById(levelId: number): LevelData | undefined {
  return LEVELS.find((level) => level.id === levelId)
}
