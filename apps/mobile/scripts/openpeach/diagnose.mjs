// Report each upstream compatibility problem independently. The CLI otherwise
// exits on the first bundle error. None of these probes use the native adapter.
import { build, file } from 'bun'
import { log } from 'node:console'
import { createRequire } from 'node:module'
import { join } from 'node:path'

export async function diagnose({ op, app, project, shared, bundleResolvedReactNativeProject }) {
  const { createMetroCompatPlugin, createCommunityStubFallbackPlugin } = await import(
    join(op, 'packages/react-native/src/bundler.ts')
  )
  const { createProjectResolverPlugin } = await import(join(op, 'packages/react-native/src/project-resolver.ts'))
  const fromApp = createRequire(join(app, 'package.json'))
  const { transformSync } = fromApp('@babel/core')
  const plugins = ['babel-plugin-syntax-hermes-parser', '@babel/plugin-transform-flow-strip-types'].map((id) =>
    fromApp.resolve(id),
  )
  const strip = {
    name: 'react-native-flow',
    setup(builder) {
      builder.onLoad({ filter: /\/react-native\/.*\.js$/ }, async ({ path }) => {
        const contents = await file(path).text()
        if (!contents.includes('@flow')) return
        const result = transformSync(contents, { filename: path, configFile: false, babelrc: false, plugins })
        return { loader: 'jsx', contents: result.code }
      })
    },
  }

  async function probe(label, run) {
    try {
      await run()
      log(label, 'succeeded')
    } catch (err) {
      log(label, err.errors?.map((k) => [k.position?.file, k.position?.line, k.message]) ?? err.message)
    }
  }

  for (const [label, entryPath, aliases] of [
    ['Field', project.entryPath, {}],
    ['Field with Metro aliases', project.entryPath, shared],
    ['TransitLayers', join(app, 'src/maps/TransitLayers.tsx'), {}],
  ])
    await probe(label, async () => {
      const result = await bundleResolvedReactNativeProject({ ...project, entryPath }, { platform: 'ios', aliases })
      await result.loadModule()
    })
  await probe('Field bundle with Metro aliases and Flow types removed', async () => {
    const result = await build({
      entrypoints: [project.entryPath],
      format: 'esm',
      target: 'bun',
      external: ['canvaskit-wasm'],
      jsx: { runtime: 'automatic', importSource: 'react' },
      plugins: [
        strip,
        createMetroCompatPlugin(shared, { includeCommunityFallback: false }),
        createProjectResolverPlugin(project, { platform: 'ios' }),
        createCommunityStubFallbackPlugin(shared),
      ],
    })
    if (!result.success) throw new Error(result.logs.map((l) => l.message).join('\n'))
  })
}
