import { readFileSync } from 'node:fs'
import plugin, { SCOPES } from './index.mjs'

/** The files `allowlist.json` excuses from each rule today. */
export function readAllowlist(url = new URL('./allowlist.json', import.meta.url)) {
  return JSON.parse(readFileSync(url, 'utf8')).excused
}

/**
 * One flat-config entry a rule, scoped by `SCOPES`, less the files the allowlist excuses (or none,
 * with `excused: {}`, which is how `check-allowlist.mjs` sees whether a listed file still breaks it).
 */
export function pgmapsConfigs({ excused = readAllowlist() } = {}) {
  return Object.entries(SCOPES).map(([name, scope]) => ({
    files: scope.files,
    ignores: [...scope.ignores, ...(excused[name] ?? [])],
    plugins: { pgmaps: plugin },
    rules: { [`pgmaps/${name}`]: 'error' },
  }))
}
