import type { BuiltinHeroId, CustomSpriteData, DefaultHeroConfig } from '../utils/types'

export const DEFAULT_HERO_CONFIG = { kind: 'builtin', id: 'blue' } as const satisfies DefaultHeroConfig

export interface BuiltinHeroPreset {
  id: BuiltinHeroId
  label: string
  tag: string
  sprite: CustomSpriteData
}

export const BLUE_HERO_SPRITE: CustomSpriteData = {
  name: '小蓝',
  imageUrl: '/hero-blue.png',
  width: 68,
  height: 76,
  rows: [],
  palette: {},
}

export const PINK_HERO_SPRITE: CustomSpriteData = {
  name: '小粉',
  imageUrl: '/hero-pink.png',
  width: 68,
  height: 76,
  rows: [],
  palette: {},
}

export const BUILTIN_HERO_PRESETS: readonly BuiltinHeroPreset[] = [
  { id: 'blue', label: '小蓝', tag: '默认 · 蓝色款', sprite: BLUE_HERO_SPRITE },
  { id: 'pink', label: '小粉', tag: '粉色款', sprite: PINK_HERO_SPRITE },
]

export function isBuiltinHeroId(id: unknown): id is BuiltinHeroId {
  return id === 'blue' || id === 'pink'
}

export function getDefaultHeroLabel(config: DefaultHeroConfig): string {
  return resolveDefaultSprite(config).name
}

export function resolveDefaultSprite(config: DefaultHeroConfig): CustomSpriteData {
  if (config.kind === 'custom') return config.sprite
  const preset = BUILTIN_HERO_PRESETS.find((item) => item.id === config.id)
  return preset?.sprite ?? BLUE_HERO_SPRITE
}
