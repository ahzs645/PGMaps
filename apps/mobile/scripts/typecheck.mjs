// Type-checks the app. The road designer's modules the app imports from ../../src bring their own
// type graph with them (about 250 web-app files reached through `import type`), checked under this
// app's settings. Those files are the web app's, type-checked by the root project (`tsc -b`) with
// its own packages and Vite settings, so their diagnostics here are listed and counted but fail
// nothing; any diagnostic in an apps/mobile file fails the check.
import path from 'node:path'
import ts from 'typescript'

const root = path.resolve(import.meta.dirname, '..')
const configPath = path.join(root, 'tsconfig.json')
const config = ts.readConfigFile(configPath, ts.sys.readFile)
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root)
const program = ts.createProgram({ rootNames: parsed.fileNames, options: { ...parsed.options, noEmit: true } })
const diagnostics = ts.getPreEmitDiagnostics(program)
const host = { getCanonicalFileName: (f) => f, getCurrentDirectory: () => root, getNewLine: () => '\n' }
const own = diagnostics.filter((d) => !d.file || path.resolve(d.file.fileName).startsWith(root + path.sep))
const shared = diagnostics.filter((d) => !own.includes(d))
const sharedFiles = program.getSourceFiles().filter((f) => !f.fileName.includes('node_modules') && !path.resolve(f.fileName).startsWith(root + path.sep))
if (shared.length) {
  console.log(`${shared.length} diagnostic(s) in web-app files checked under the app's settings (not failing):`)
  console.log(ts.formatDiagnostics(shared, host))
}
console.log(`Checked ${sharedFiles.length} shared web-app files and ${program.getSourceFiles().length - sharedFiles.length} others.`)
if (own.length) {
  console.error(ts.formatDiagnostics(own, host))
  console.error(`${own.length} error(s) in apps/mobile.`)
  process.exit(1)
}
console.log('apps/mobile: no type errors.')
