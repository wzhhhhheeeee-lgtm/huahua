// Kenney Particle Pack (1.1) textures, CC0, sourced from the GitHub mirror
// https://github.com/ETdoFresh/kenney.nl/tree/master/particlePack_1.1
// See assets/vfx/LICENSE.txt for attribution.
import flame01Url from '../../assets/vfx/flame_01.png'
import star01Url from '../../assets/vfx/star_01.png'
import flare01Url from '../../assets/vfx/flare_01.png'
import spark05Url from '../../assets/vfx/spark_05.png'

const bundleUrls: Record<string, string> = {
  flame_01: flame01Url,
  star_01: star01Url,
  flare_01: flare01Url,
  spark_05: spark05Url,
}

// Textures shipped with the original public/ folder resolve from the web root;
// everything else comes from the bundled assets above.
export function resolveVfxUrl(texture: string): string {
  return bundleUrls[texture] ?? `/vfx/${texture}.png`
}
