import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * `StudyRooms.tsx` beside `studyRooms.ts` is two files on Linux and in git, but on a Mac's usual
 * disk `./StudyRooms` also matches `studyRooms.ts`, and `.ts` is tried before `.tsx`. The page then
 * loads the wrong module and stops. CI runs on Linux and cannot see it, so this reads the names.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx']

/** The import paths in `file` that a disk ignoring letter case resolves to another file. */
function clashingImports(
  file: string,
  source: string,
  files: ReadonlySet<string>,
  folded: ReadonlyMap<string, string[]>,
) {
  const found: string[] = []
  for (const [, path] of source.matchAll(/(?:from\s*|import\s*\(?\s*|mock\(\s*)['"]((?:\.{1,2}\/|@\/)[^'"?]+)['"]/g)) {
    const base = path.startsWith('@/') ? `src/${path.slice(2)}` : posix.join(posix.dirname(file), path)
    const meant = EXTENSIONS.map((extension) => base + extension).find((name) => files.has(name))
    const matches = EXTENSIONS.flatMap((extension) => folded.get((base + extension).toLowerCase()) ?? [])
    // Field's tools try `.tsx` first, so there the module is the one that is missed.
    const got = file.startsWith('apps/mobile/') ? matches.find((name) => name !== meant) : matches[0]
    if (meant && got && got !== meant)
      found.push(`${file}: '${path}' also matches ${got}; write '${path}${posix.extname(meant)}'`)
  }
  return found
}

function fold(files: string[]) {
  const folded = new Map<string, string[]>()
  for (const file of files) folded.set(file.toLowerCase(), [...(folded.get(file.toLowerCase()) ?? []), file])
  return folded
}

describe('import paths on a disk that ignores letter case', () => {
  it('catches a component whose name differs from a module only by case', () => {
    const files = ['a/StudyRooms.tsx', 'a/studyRooms.ts', 'a/Page.tsx']
    const check = (source: string) => clashingImports('a/Page.tsx', source, new Set(files), fold(files))
    expect(check(`import { RoomExtras } from './StudyRooms'`)).toHaveLength(1)
    expect(check(`const x = lazy(() => import('./StudyRooms'))`)).toHaveLength(1)
    expect(check(`import { RoomExtras } from './StudyRooms.tsx'\nimport { rooms } from './studyRooms'`)).toEqual([])
    const field = ['src/a/StudyRooms.tsx', 'src/a/studyRooms.ts']
    const inField = (path: string) =>
      clashingImports('apps/mobile/src/x.ts', `import { rooms } from '${path}'`, new Set(field), fold(field))
    expect(inField('@/a/studyRooms')).toHaveLength(1)
    expect(inField('@/a/studyRooms.ts')).toEqual([])
  })

  it('names the extension wherever two files differ only by case', () => {
    const tracked = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src', 'standalone', 'apps/mobile'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\n')
      .filter((file) => /\.(tsx?|mts|jsx?|mjs)$/.test(file))
    const files = new Set(tracked)
    const folded = fold(tracked)
    const stems = new Map<string, Set<string>>()
    for (const file of tracked) {
      const stem = file.replace(/\.[a-z]+$/, '')
      stems.set(stem.toLowerCase(), (stems.get(stem.toLowerCase()) ?? new Set()).add(posix.basename(stem)))
    }
    // Only a file that names one of the clashing stems can hold such an import.
    const names = [...stems.values()].filter((set) => set.size > 1).flatMap((set) => [...set])
    const wanted = names.length ? new RegExp(`/(?:${names.join('|')})['"]`) : /$^/
    const problems = tracked.flatMap((file) => {
      let source: string
      try {
        source = readFileSync(resolve(root, file), 'utf8')
      } catch {
        return [] // Deleted in the working tree but still in git's list.
      }
      return wanted.test(source) ? clashingImports(file, source, files, folded) : []
    })
    expect(problems).toEqual([])
  })
})
