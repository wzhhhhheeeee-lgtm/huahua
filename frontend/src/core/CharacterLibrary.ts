import { DEFAULT_HERO_CONFIG, isBuiltinHeroId } from '../renderer/DefaultHeroSprite'
import type { CustomSpriteData, DefaultHeroConfig, SavedCharacter } from '../utils/types'

const STORAGE_KEY = 'btw.defaultHero.v1'

interface CharacterSettings {
  library: SavedCharacter[]
  defaultHero: DefaultHeroConfig
}

export function parseCustomSprite(rawObj: unknown): CustomSpriteData | null {
  if (!rawObj || typeof rawObj !== 'object') return null
  const parsed = rawObj as Partial<CustomSpriteData>
  if (typeof parsed.name === 'string' && typeof parsed.imageUrl === 'string' &&
      /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+=*$/.test(parsed.imageUrl) &&
      Number.isInteger(parsed.width) && Number.isInteger(parsed.height) &&
      parsed.width! > 0 && parsed.height! > 0) {
    return { name: parsed.name, imageUrl: parsed.imageUrl, width: parsed.width!, height: parsed.height!, rows: [], palette: {} }
  }
  if (
    typeof parsed.name === 'string' &&
    Array.isArray(parsed.rows) &&
    parsed.rows.length > 0 &&
    parsed.rows.every((row) => typeof row === 'string') &&
    parsed.palette &&
    typeof parsed.palette === 'object'
  ) {
    return {
      name: parsed.name,
      width: Number(parsed.width) || parsed.rows[0]?.length || 16,
      height: Number(parsed.height) || parsed.rows.length,
      rows: [...parsed.rows],
      palette: { ...parsed.palette },
    }
  }
  return null
}

export function sameCharacter(first: CustomSpriteData, second: CustomSpriteData | null): boolean {
  if (!second || first.name !== second.name || first.width !== second.width || first.height !== second.height) {
    return false
  }
  if (first.imageUrl || second.imageUrl) return first.imageUrl === second.imageUrl
  return JSON.stringify(first.rows) === JSON.stringify(second.rows) &&
    JSON.stringify(first.palette) === JSON.stringify(second.palette)
}

function generateCharacterId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `char_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

export function addCharacter(library: SavedCharacter[], sprite: CustomSpriteData): SavedCharacter[] {
  if (library.some(character => sameCharacter(character.sprite, sprite))) return library
  return [{ id: generateCharacterId(), sprite }, ...library]
}

export function loadCharacterSettings(): CharacterSettings {
  const defaults: CharacterSettings = { library: [], defaultHero: DEFAULT_HERO_CONFIG }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const stored = JSON.parse(raw)
    if (!stored || typeof stored !== 'object') return defaults
    const library: SavedCharacter[] = []
    if (Array.isArray(stored.library)) {
      for (const entry of stored.library) {
        const sprite = parseCustomSprite(entry?.sprite)
        if (typeof entry?.id === 'string' && sprite && !library.some(character => character.id === entry.id)) {
          library.push({ id: entry.id, sprite })
        }
      }
    }
    const selected = stored.selected ?? stored
    if (selected.kind === 'custom') {
      const sprite = library.find(character => character.id === selected.id)?.sprite ?? parseCustomSprite(selected.sprite)
      if (sprite) return { library: addCharacter(library, sprite), defaultHero: { kind: 'custom', sprite } }
    }
    if (selected.kind === 'builtin' && isBuiltinHeroId(selected.id)) {
      return { library, defaultHero: { kind: 'builtin', id: selected.id } }
    }
    return { ...defaults, library }
  } catch {
    return defaults
  }
}

export function saveCharacterSettings(library: SavedCharacter[], config: DefaultHeroConfig): boolean {
  let selected: { kind: DefaultHeroConfig['kind']; id: string }
  if (config.kind === 'custom') {
    const entry = library.find(character => sameCharacter(character.sprite, config.sprite))
    if (!entry) return false
    selected = { kind: 'custom', id: entry.id }
  } else {
    selected = config
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ library, selected }))
    return true
  } catch {
    return false
  }
}
