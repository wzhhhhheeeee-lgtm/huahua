export type HeroPose = 'idle1' | 'idle2' | 'blink' | 'walk1' | 'walk2' | 'jump' | 'fall'

// Standalone pixel fallback (primary rendering uses lossless 68x76 /hero-blue.png and /hero-pink.png).
const BLUE_FALLBACK_ROWS: readonly string[] = [
  'OOOOOO........OOOOOO',
  'OBBBBO........OBBBBO',
  'OBBBBOOOOOOOOOOBBBBO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OBBBBKKKKBBBBBBKKKKO',
  'OBBBBKKKKBBBBBBKKKKO',
  'OBBBBKKKKBBBBBBKKKKO',
  'OBBBBKKKKBBBBBBKKKKO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OBBBBBBBBBBBBBBBBBBO',
  'OOOOOOBBBBBBBBWWOOOO',
  '....OBBBBBBBBBWWOO..',
  '....OBBBBBBBBBOOO...',
  '....OWWBBBBBBBOOO...',
  '....OWWBBBBBBBBBO...',
  '....OOOOBBBBBBBBO...',
  '....OBBBOOOOOOOOO...',
  '....OBBBO...........',
  '....OOOOO...........',
]

export const HERO_FRAMES: Record<HeroPose, readonly string[]> = {
  idle1: BLUE_FALLBACK_ROWS,
  idle2: BLUE_FALLBACK_ROWS,
  blink: BLUE_FALLBACK_ROWS,
  walk1: BLUE_FALLBACK_ROWS,
  walk2: BLUE_FALLBACK_ROWS,
  jump: BLUE_FALLBACK_ROWS,
  fall: BLUE_FALLBACK_ROWS,
}
