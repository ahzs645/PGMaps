import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { boundaryProblems, walk } from './graph.mjs'

const importer = 'src/lib/library.ts'

function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'road-graph-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '--quiet'], { cwd: root })
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, body)
  }
  return root
}

test('walks typed multiline glob arrays and negative patterns, not string or comment lookalikes', (t) => {
  const root = fixture(t, {
    [importer]: [
      "// import.meta.glob('/src/pages/*.ts')",
      `const prose = "import.meta.glob('/src/pages/*.ts')"`,
      'export const modules = import.meta',
      '  .glob<unknown>([',
      "    '../../packages/legal-rules/**/*.json',",
      "    '!/packages/legal-rules/**/excluded.json',",
      "  ], { import: 'default' })",
      "export const extra = import.meta.glob('/src/lib/loaders/*.ts', { eager: true })",
    ].join('\n'),
    'packages/legal-rules/current.json': '{}',
    'packages/legal-rules/versions/draft.json': '{}',
    'packages/legal-rules/versions/excluded.json': '{}',
    'packages/legal-rules/.private.json': '{}',
    'packages/legal-rules/README.md': '',
    'src/lib/loaders/test.ts': "import './sibling.json'",
    'src/lib/loaders/sibling.json': '{}',
    'src/pages/other.ts': '',
  })
  const graph = walk(root, [importer])
  assert.deepEqual([...graph.reached.keys()].sort(), [
    'packages/legal-rules/current.json',
    'packages/legal-rules/versions/draft.json',
    importer,
    'src/lib/loaders/sibling.json',
    'src/lib/loaders/test.ts',
  ])
  assert.deepEqual(boundaryProblems(root, graph, new Map()), [])
})

test('fails the boundary for unsupported globs and matches the export cannot copy', (t) => {
  const root = fixture(t, {
    [importer]: "import.meta.glob('./*.json')",
    'src/lib/other.ts': 'import.meta.glob(pattern)',
    'src/lib/unsupported.ts': "import.meta.glob('./*.json', { exhaustive: true })",
    'src/lib/outside.ts': "import.meta.glob('../../../*.json')",
    'src/lib/ignored.json': '{}',
    '.gitignore': 'ignored.json\n',
  })
  const graph = walk(root, [importer, 'src/lib/other.ts', 'src/lib/unsupported.ts', 'src/lib/outside.ts'])
  const diagnostic = boundaryProblems(root, graph, new Map()).join('\n')
  assert.match(diagnostic, /library.ts matches "src\/lib\/ignored.json"/)
  assert.match(diagnostic, /other.ts: import.meta.glob requires literal/)
  assert.match(diagnostic, /unsupported.ts: unsupported import.meta.glob options/)
  assert.match(diagnostic, /outside.ts: .*must stay inside the repository/)
})

test('files of pinned submodules are carried by the submodule, not copied separately', (t) => {
  const root = fixture(t, {
    [importer]: "import.meta.glob('/vendor/brandkit/library/fonts/**/*')",
    'vendor/brandkit/library/fonts/example.woff2': 'font bytes',
  })
  const graph = walk(root, [importer])
  assert.deepEqual([...graph.reached.keys()], [importer])
  assert.deepEqual(boundaryProblems(root, graph, new Map()), [])
})

test('follows ESM .js imports to portable chart source and still rejects a page dependency', (t) => {
  const root = fixture(t, {
    [importer]: "import '../../vendor/graph-kit/src/report'",
    'vendor/graph-kit/src/report.ts': "export * from './report-data.js'",
    'vendor/graph-kit/src/report-data.ts': "import '../../../src/pages/unrelated'",
    'src/pages/unrelated.ts': 'export {}',
  })
  const graph = walk(root, [importer])
  assert.deepEqual(graph.missing, [])
  assert.ok(graph.reached.has('vendor/graph-kit/src/report-data.ts'))
  const issues = boundaryProblems(root, graph, new Set())
  assert.equal(issues.length, 1)
  assert.match(issues[0], /unrelated/)
})
