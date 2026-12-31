/**
 * Holds `allowlist.json` to what the code breaks today, as `scripts/core-typecheck/check.mjs` holds
 * its exceptions: it lints each listed file with its rule switched on and fails when a listed file
 * no longer breaks the rule (or no longer exists), so the list only shrinks. A new break in a file
 * not listed fails `npm run lint` itself.
 *
 *   node scripts/eslint-plugin-pgmaps/check-allowlist.mjs          check the listed files
 *   node scripts/eslint-plugin-pgmaps/check-allowlist.mjs --scan   list every break in src (slow)
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { ESLint } from 'eslint'
import tseslint from 'typescript-eslint'
import { SCOPES } from './index.mjs'
import { pgmapsConfigs, readAllowlist } from './config.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

function linter() {
  return new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      { ignores: ['**/dist/**', '**/node_modules/**'] },
      { linterOptions: { reportUnusedDisableDirectives: 'off' } },
      { files: ['**/*.{ts,tsx,mts}'], languageOptions: { parser: tseslint.parser } },
      { files: ['**/*.{js,mjs,jsx}'], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } },
      ...pgmapsConfigs({ excused: {} }),
    ],
  })
}

/** Rule name to the files breaking it, each relative to the repository root. */
async function breaks(files) {
  const results = await linter().lintFiles(files)
  const found = {}
  for (const result of results) {
    for (const message of result.messages) {
      if (message.fatal) throw new Error(`${result.filePath}: ${message.message}`)
      // Only this plugin's rules run here; directives naming others are not ours to judge.
      if (!message.ruleId?.startsWith('pgmaps/')) continue
      const name = message.ruleId.slice('pgmaps/'.length)
      ;(found[name] ??= new Set()).add(path.relative(ROOT, result.filePath))
    }
  }
  return found
}

/** Problems with the allowlist: an unknown rule, a missing file, or a listed file now clean. */
export async function checkAllowlist(excused = readAllowlist()) {
  const problems = []
  const listed = []
  for (const [name, files] of Object.entries(excused)) {
    if (!SCOPES[name]) problems.push(`${name}: no such rule`)
    for (const file of files) {
      if (!existsSync(path.join(ROOT, file))) problems.push(`${name}: ${file} does not exist; remove it from the list`)
      else listed.push(file)
    }
  }
  const found = listed.length ? await breaks([...new Set(listed)]) : {}
  for (const [name, files] of Object.entries(excused)) {
    for (const file of files) {
      if (existsSync(path.join(ROOT, file)) && !found[name]?.has(file))
        problems.push(`${name}: ${file} no longer breaks the rule; remove it from allowlist.json`)
    }
  }
  return problems
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (process.argv.includes('--scan')) {
    const found = await breaks(['src'])
    const out = Object.fromEntries(Object.entries(found).map(([name, files]) => [name, [...files].sort()]))
    console.log(JSON.stringify(out, null, 2))
  } else {
    const problems = await checkAllowlist()
    for (const problem of problems) console.error(problem)
    if (problems.length) process.exit(1)
    const count = Object.values(readAllowlist()).reduce((sum, files) => sum + files.length, 0)
    console.log(`Lint allowlist: ${count} excused files, each still breaking its rule.`)
  }
}
