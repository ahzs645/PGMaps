#!/usr/bin/env node
// The core type check: compiles the files listed in files.txt, and everything they import, with
// tsconfig.core.json (ES2022, no DOM lib, no ambient @types, only the runtime globals in
// runtime-globals.d.ts). It fails on any error in a file not listed in exceptions.json, on an
// excepted file that no longer errors (so the list only shrinks), and on a listed path or pattern
// that names no file (so a move is noticed). See AGENTS.md, **Core type check**.
//
//   npm run typecheck:core
//   npm run typecheck:core -- --list     also print every file the check reached
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const rel = (file) => path.relative(root, file).split(path.sep).join('/')

/** files.txt: one path or glob per line, `#` starts a comment. */
function readList(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean)
}

const problems = []
const entries = readList(path.join(here, 'files.txt'))
const rootNames = new Set()
for (const entry of entries) {
  const matches = /[*?[{]/.test(entry)
    ? fs.globSync(entry, { cwd: root }).filter((f) => f.endsWith('.ts') && !/\.(test|d)\.ts$/.test(f))
    : fs.existsSync(path.join(root, entry))
      ? [entry]
      : []
  if (matches.length === 0) problems.push(`files.txt: ${entry} names no file (moved or removed?)`)
  for (const m of matches) rootNames.add(path.join(root, m))
}

const exceptionsFile = path.join(here, 'exceptions.json')
const exceptions = JSON.parse(fs.readFileSync(exceptionsFile, 'utf8')).exceptions
const excepted = new Map()
for (const e of exceptions) {
  if (!e.file || !e.reason) problems.push(`exceptions.json: every entry needs a file and a reason`)
  if (excepted.has(e.file)) problems.push(`exceptions.json: ${e.file} is listed twice`)
  if (!fs.existsSync(path.join(root, e.file))) problems.push(`exceptions.json: ${e.file} does not exist`)
  excepted.set(e.file, e.reason)
}

const configPath = path.join(root, 'tsconfig.core.json')
const configFile = ts.readConfigFile(configPath, ts.sys.readFile)
if (configFile.error) throw new Error(ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n'))
const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root, undefined, configPath)
// A worker file's `/// <reference lib="webworker" />` (or `lib="dom"`) would add that lib to the
// whole program and declare the browser's globals for every file reached. The host hands those libs
// over empty, so a file that needs the browser's globals fails here, as it should.
// React 19's types do the same in `@types/react/global.d.ts`: empty `Blob`, `File`, `HTMLElement`
// and other DOM interfaces, declared for every file once any checked file reaches a component's
// types. A `Blob` parameter then compiles here although no phone declares it.
const browserLib = /[\\/](lib\.(dom|webworker|scripthost)[.a-z]*\.d\.ts|@types[\\/]react[\\/]global\.d\.ts)$/
const host = ts.createCompilerHost(parsed.options)
const getSourceFile = host.getSourceFile
host.getSourceFile = (fileName, languageVersion, ...rest) =>
  browserLib.test(fileName)
    ? ts.createSourceFile(fileName, '', languageVersion)
    : getSourceFile.call(host, fileName, languageVersion, ...rest)
const program = ts.createProgram({
  rootNames: [...parsed.fileNames, ...rootNames],
  options: parsed.options,
  host,
})

const diagnostics = [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()]
for (const sf of program.getSourceFiles()) {
  if (sf.isDeclarationFile && sf.fileName.includes('/node_modules/')) continue
  diagnostics.push(...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf))
}

const reached = program
  .getSourceFiles()
  .map((sf) => rel(sf.fileName))
  .filter((f) => !f.startsWith('node_modules/') && !f.includes('/node_modules/') && !f.endsWith('.d.ts'))
if (reached.some((f) => f.startsWith('..'))) {
  problems.push(`files outside the repository were reached: ${reached.filter((f) => f.startsWith('..')).join(', ')}`)
}
// A library's types may pull in Node's globals (`/// <reference types="node" />`), which would let a
// file use `Buffer` or `process` unnoticed.
const nodeTypes = program.getSourceFiles().find((sf) => /node_modules\/@types\/node\//.test(sf.fileName))
if (nodeTypes) problems.push(`@types/node was pulled in (${rel(nodeTypes.fileName)}); its globals would go unchecked`)

const byFile = new Map()
for (const d of diagnostics) {
  const file = d.file ? rel(d.file.fileName) : '(global)'
  const where = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : undefined
  const text = `${file}${where ? `:${where.line + 1}:${where.character + 1}` : ''} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n  ')}`
  if (!byFile.has(file)) byFile.set(file, [])
  byFile.get(file).push(text)
}

let unexpected = 0
for (const [file, list] of byFile) {
  if (excepted.has(file)) continue
  unexpected += list.length
  for (const text of list) problems.push(text)
}
for (const [file, reason] of excepted) {
  if (!byFile.has(file)) {
    problems.push(
      reached.includes(file)
        ? `exceptions.json: ${file} no longer errors; remove it from the list (was: ${reason})`
        : `exceptions.json: ${file} is no longer reached by the check; remove it from the list`,
    )
  }
}

if (process.argv.includes('--list')) for (const f of reached.sort()) console.log(f)
const acceptedCount = [...byFile].filter(([f]) => excepted.has(f)).reduce((n, [, l]) => n + l.length, 0)
console.log(
  `core type check: ${rootNames.size} listed files reach ${reached.length} source files; ` +
    `${excepted.size} excepted (${acceptedCount} accepted errors), ${unexpected} unexpected errors`,
)
if (problems.length) {
  for (const p of problems) console.error(p)
  process.exit(1)
}
