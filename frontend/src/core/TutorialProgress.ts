export type TutorialFlagKey = 'move' | 'jump' | 'tool' | 'stitch' | 'cross'

export interface TutorialFlags {
  move: boolean
  jump: boolean
  tool: boolean
  stitch: boolean
  cross: boolean
}

export interface TutorialStep {
  id: TutorialFlagKey
  title: string
  detail: string
  keys: readonly string[]
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'move',
    title: '先走两步',
    detail: '按 A / D 或 ← / → 向右走，靠近断桥边缘。',
    keys: ['A', 'D'],
  },
  {
    id: 'jump',
    title: '跳过缺口',
    detail: '按 Space 起跳。断桥还没接通，先别往前冲。',
    keys: ['Space'],
  },
  {
    id: 'tool',
    title: '打开工具窗',
    detail: '按 Ctrl+O，或点顶栏「工具窗」。它会变成你的第二块地形。',
    keys: ['Ctrl+O'],
  },
  {
    id: 'stitch',
    title: '拼桥并挡住风口',
    detail: '拖动工具窗标题栏，贴到主窗右侧，用窗身盖住桥右侧的风口。绿桥亮起、横风停下再走。',
    keys: ['拖动标题栏'],
  },
  {
    id: 'cross',
    title: '走到灯塔底座',
    detail: '沿绿桥向右，跳到灯塔底座，踩亮存档点。',
    keys: ['A', 'D'],
  },
]

export function createTutorialFlags(): TutorialFlags {
  return {
    move: false,
    jump: false,
    tool: false,
    stitch: false,
    cross: false,
  }
}

export function getCurrentTutorialStep(flags: TutorialFlags): TutorialStep | null {
  return TUTORIAL_STEPS.find((step) => !flags[step.id]) ?? null
}

export function isTutorialComplete(flags: TutorialFlags): boolean {
  return TUTORIAL_STEPS.every((step) => flags[step.id])
}
