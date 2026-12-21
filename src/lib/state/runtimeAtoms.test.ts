/**
 * Every atom that reads the clock or a service is built through a runtime (`docs/state-atoms.md`,
 * **Pitfalls**). A plain `Atom.make` or `Atom.fn` runs on Effect's default services: the real
 * clock, whatever `testRegistry({ now })` says. Three block planner atoms did that, and their tests,
 * which fixed the day to 10 December 2026, passed only while it was that day (fixed in `65e254d1`).
 *
 * The type checker refuses `yield* Fetch` (and the other services in `services.ts`) in a plain atom,
 * because a plain atom's effect may need nothing but its scope and registry. The clock is a default
 * service, so `isoNow`, `localDay` and `Clock.currentTimeMillis` compile anywhere and only this scan
 * catches them. It reads the source as text: every plain `Atom.make`, `Atom.fn` or `Atom.writable`
 * whose argument names a clock or service read, or calls a function (in its own file or imported)
 * that does, fails it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../..')

/** What reads the clock or a service. */
const READS =
  /\byield\*\s*(?:Fetch|GeoTiff|LocalStore|DataFiles|LocalFiles)\b|\b(?:isoNow|localDay)\b|\bClock\.(?:currentTimeMillis|currentTimeNanos|Clock)\b|\bclockWith\b|\bDateTime\.now\b/

/**
 * The machine's clock read straight in an atom's own code: never the registry's, so a test cannot
 * fix it. A plain function that does (a new plan's `created`) is not followed: no runtime would give
 * it the registry's clock, and it is not an atom's read.
 */
const MACHINE_CLOCK = /\bnew Date\(\)|\bDate\.now\(\)/

/** Where the clock and the services are defined and given: not atoms that read them. */
const DEFINES = new Set(['lib/state/clock.ts', 'lib/state/services.ts', 'lib/state/runtime.ts', 'lib/state/testing.ts'])

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name !== 'node_modules') sourceFiles(path, out)
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path)
  }
  return out
}

/** The source without comments or strings' contents, so a doc comment naming `isoNow` reads nothing. */
export function withoutComments(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? text.length : end + 2
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (c === "'" || c === '"' || c === '`') {
      // A string's words read nothing (a label, a message), so only its quotes are kept.
      i++
      while (i < text.length && text[i] !== c) i += text[i] === '\\' ? 2 : 1
      out += c + c
      i++
    } else {
      out += c
      i++
    }
  }
  return out
}

/** The text of the call's arguments, from the `(` at `open` to its match. */
function argumentsAt(text: string, open: number): string {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i)
  }
  return text.slice(open + 1)
}

interface Declaration {
  readonly name: string
  readonly text: string
  /** An atom (or family, or runtime) rather than a function a plain atom could call. */
  readonly atom: boolean
  readonly line: number
}

const DECLARATION = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+(\w+)/

/** The file's top-level declarations, each with its text up to the next. */
export function declarations(text: string): Declaration[] {
  const lines = text.split('\n')
  const found: Declaration[] = []
  let current: { name: string; start: number } | null = null
  const close = (end: number) => {
    if (!current) return
    const body = lines.slice(current.start, end).join('\n')
    const isFunction = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function/.test(body)
    const init = body.slice(body.indexOf('=') + 1).trimStart()
    const atom = !isFunction && /^(?:Atom\.|\w*[Rr]untime\s*\.)/.test(init)
    found.push({ name: current.name, text: body, atom, line: current.start + 1 })
  }
  lines.forEach((line, index) => {
    const match = DECLARATION.exec(line)
    if (!match) return
    close(index)
    current = { name: match[1], start: index }
  })
  close(lines.length)
  return found
}

/** `import { a, b as c } from '…'`: the local name, the module and the name it exports. */
function namedImports(text: string): { local: string; from: string; imported: string }[] {
  const out: { local: string; from: string; imported: string }[] = []
  for (const match of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g)) {
    for (const part of match[1].split(',')) {
      const [imported, local = imported] = part
        .replace(/^\s*type\s+/, '')
        .split(/\s+as\s+/)
        .map((s) => s.trim())
      if (imported) out.push({ local, from: match[2], imported })
    }
  }
  return out
}

function resolveModule(fromFile: string, spec: string, files: ReadonlySet<string>): string | undefined {
  const base = spec.startsWith('@/')
    ? join(SRC, spec.slice(2))
    : spec.startsWith('.')
      ? resolve(dirname(fromFile), spec)
      : null
  if (!base) return undefined
  return [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((p) => files.has(p))
}

/** One pattern for every name in `names`, or null for none. */
const namesPattern = (names: ReadonlySet<string>) =>
  names.size ? new RegExp(`(?<![\\w.$])(${[...names].join('|')})\\b`) : null

/** What in the text reads the clock or a service: the read itself or a function that does. */
const readIn = (text: string, names: RegExp | null) => READS.exec(text)?.[0] ?? names?.exec(text)?.[1]

export interface PlainAtomRead {
  readonly file: string
  readonly line: number
  readonly declaration: string
  /** The read, or the function that reads. */
  readonly reads: string
}

/**
 * Plain atoms that read the clock or a service, directly or through a function that does. `sources`
 * maps an absolute path to its text.
 */
export function plainAtomReads(sources: ReadonlyMap<string, string>): PlainAtomRead[] {
  const files = new Set(sources.keys())
  const reading = new Map<string, Set<string>>([...files].map((file) => [file, new Set<string>()]))
  const parsed = new Map<
    string,
    { imports: { local: string; target: string; imported: string }[]; decls: Declaration[] }
  >()
  for (const [file, raw] of sources) {
    // Imports read from the source as written: their module names are strings.
    const imports = namedImports(raw).flatMap(({ local, from, imported }) => {
      const target = resolveModule(file, from, files)
      return target ? [{ local, target, imported }] : []
    })
    parsed.set(file, { imports, decls: declarations(withoutComments(raw)) })
  }
  /** The names in `file` known to read: its own and those it imports. */
  const knownIn = (file: string, imports: { local: string; target: string; imported: string }[]) => {
    const known = new Set(reading.get(file))
    for (const { local, target, imported } of imports) if (reading.get(target)?.has(imported)) known.add(local)
    return namesPattern(known)
  }
  // Functions that read, to a fixed point across files through their imports.
  for (let changed = true; changed; ) {
    changed = false
    for (const [file, { imports, decls }] of parsed) {
      const own = reading.get(file)!
      const known = knownIn(file, imports)
      for (const decl of decls) {
        if (decl.atom || own.has(decl.name)) continue
        const body = decl.text.replace(DECLARATION, '')
        if (readIn(body, known)) {
          own.add(decl.name)
          changed = true
        }
      }
    }
  }
  const found: PlainAtomRead[] = []
  for (const [file, { imports, decls }] of parsed) {
    if (DEFINES.has(relative(SRC, file))) continue
    const known = knownIn(file, imports)
    for (const decl of decls) {
      for (const call of decl.text.matchAll(/(?<![\w.])Atom\.(?:make|fn|writable)\b(?:<[^(]*>)?\(/g)) {
        const args = argumentsAt(decl.text, call.index! + call[0].length - 1)
        const reads = readIn(args, known) ?? MACHINE_CLOCK.exec(args)?.[0]
        if (reads) {
          found.push({ file: relative(SRC, file), line: decl.line, declaration: decl.name, reads })
          break
        }
      }
    }
  }
  return found
}

describe('atoms that read the clock or a service', () => {
  it('are built through a runtime', { timeout: 20000 }, () => {
    const sources = new Map(sourceFiles(SRC).map((file) => [file, readFileSync(file, 'utf8')] as const))
    // Only modules that build atoms can hold one; the rest still lend their functions.
    expect(plainAtomReads(sources)).toEqual([])
  })

  it('catches a plain atom that stamps a day, directly or through a helper', () => {
    const helper = resolve(SRC, 'pages/example/state/helper.ts')
    const atoms = resolve(SRC, 'pages/example/state/atoms.ts')
    const sources = new Map([
      [helper, `import { isoNow } from '@/lib/state/clock'\nexport const stamp = (get: unknown) => isoNow\n`],
      [
        atoms,
        [
          `import { Atom } from 'effect/reactivity'`,
          `import { toolRuntime } from '@/lib/state/runtime'`,
          `import { stamp } from './helper'`,
          `/** isoNow in a comment reads nothing. */`,
          `export const valueAtom = Atom.make(0).pipe(Atom.keepAlive)`,
          `export const throughRuntimeAtom = toolRuntime.fn((x: number, get) => stamp(get))`,
          `export const plainAtom = Atom.fn((x: number, get) =>`,
          `  stamp(get),`,
          `)`,
          `export const familyAtom = Atom.family((key: string) => Atom.make(() => Date.now()))`,
        ].join('\n'),
      ],
    ])
    expect(plainAtomReads(sources).map((read) => read.declaration)).toEqual(['plainAtom', 'familyAtom'])
  })
})
