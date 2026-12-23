export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface OklabColor {
  L: number
  a: number
  b: number
}

const SRGB_TO_LINEAR = new Float64Array(256)
for (let i = 0; i < 256; i += 1) {
  const v = i / 255
  SRGB_TO_LINEAR[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

export function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

export function rgbToOklab(r: number, g: number, b: number): OklabColor {
  const lr = SRGB_TO_LINEAR[clampByte(r)] ?? 0
  const lg = SRGB_TO_LINEAR[clampByte(g)] ?? 0
  const lb = SRGB_TO_LINEAR[clampByte(b)] ?? 0

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb

  const l_ = Math.cbrt(l)
  const m_ = Math.cbrt(m)
  const s_ = Math.cbrt(s)

  return {
    L: 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
  }
}

export function oklabToRgb(L: number, a: number, b: number): RgbColor {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b

  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_

  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s

  return {
    r: linearToSrgbByte(lr),
    g: linearToSrgbByte(lg),
    b: linearToSrgbByte(lb),
  }
}

export function oklabDistSq(
  L1: number,
  a1: number,
  b1: number,
  L2: number,
  a2: number,
  b2: number,
): number {
  const dL = L1 - L2
  const da = a1 - a2
  const db = b1 - b2
  // Emphasize chromatic hue/saturation differences slightly over pure lightness.
  return dL * dL + 1.65 * (da * da + db * db)
}

export function oklabChroma(a: number, b: number): number {
  return Math.hypot(a, b)
}

export function rgbToHex(c: RgbColor): string {
  return `#${[c.r, c.g, c.b]
    .map((n) => clampByte(n).toString(16).padStart(2, '0'))
    .join('')}`
}

function linearToSrgbByte(x: number): number {
  const clamped = Math.max(0, Math.min(1, x))
  const srgb = clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
  return clampByte(srgb * 255)
}
