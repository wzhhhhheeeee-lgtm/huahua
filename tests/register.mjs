import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL
    ) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL)
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context)
      }
      const indexCandidate = new URL(`${specifier}/index.ts`, context.parentURL)
      if (existsSync(fileURLToPath(indexCandidate))) {
        return nextResolve(indexCandidate.href, context)
      }
    }
    return nextResolve(specifier, context)
  },
})
