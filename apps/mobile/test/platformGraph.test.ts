import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve, relative } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

// Follow native runtime imports only. A type-only reference to a screen is not a cycle.
// Shared code is covered separately by typecheck:core and each actual Metro export.
const root = resolve(import.meta.dirname, '../src')
const dependencies = new Map<string, string[]>()
function imports(file: string) {
  const known = dependencies.get(file)
  if (known) return known
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
  })
  const items = ts.preProcessFile(outputText, true, true).importedFiles.map((i) => i.fileName)
  dependencies.set(file, items)
  return items
}
it.each(['ios', 'android'])(
  'resolves the %s mobile graph without cycles or foreign controls',
  (platform) => {
    const seen = new Set<string>()
    const visit = (file: string, stack: string[]) => {
      const name = relative(root, file)
      if (stack.includes(name)) throw Error([...stack, name].join(' → '))
      if (seen.has(name)) return
      seen.add(name)
      for (const id of imports(file)) {
        if (id.startsWith(platform === 'ios' ? '@expo/ui/jetpack-compose' : '@expo/ui/swift-ui'))
          throw Error(name + ' imports ' + id)
        if (!id.startsWith('.')) continue
        const path = resolve(dirname(file), id)
        if (relative(root, path).startsWith('..')) continue
        if (id.endsWith('.json')) {
          // Metro treats JSON as a leaf module. Check the file and its syntax.
          JSON.parse(readFileSync(path, 'utf8'))
          continue
        }
        const match = ['', '/index']
          .flatMap((base) =>
            [platform + '.', 'native.', ''].flatMap((prefix) =>
              ['ts', 'tsx', 'js'].map((ext) => path + base + '.' + prefix + ext),
            ),
          )
          .find(existsSync)
        if (!match) throw Error('Unresolved ' + id + ' in ' + name)
        visit(match, [...stack, name])
      }
    }
    visit(resolve(root, 'App.tsx'), [])
    for (const control of [
      'MapEntry',
      'MapNavigation',
      'SegmentedPicker',
      'Sheet',
      'Progress',
      'DangerButton',
      'RideButton',
    ])
      expect(seen.has('components/native/' + control + (platform === 'android' ? '.android' : '') + '.tsx')).toBe(true)
  },
  20000,
)
