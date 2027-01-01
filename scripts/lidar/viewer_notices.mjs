import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const read = (dir, file) => readFileSync(path.join(dir, file), 'utf8').trim()
const packages = /^(.*\/node_modules\/(?:@[\w.-]+\/)?[\w.-]+)\//
const licenseFile = /^(?:licen[sc]e(?:-(?:mit|apache))?|notice|copying|thirdpartynotices)(?:\.(?:md|txt))?$/i

// Some published archives omit the monorepo license, or put it in a README.
// Keep the original copyright text wherever it is distributed.
function texts(dir, name, license, modules) {
  const files = readdirSync(dir)
    .filter((file) => licenseFile.test(file) || (name === '@pgmaps/geo-toolkit' && /^(?:NOTICE-|LICENSE-)/.test(file)))
    .sort()
  if (files.length) return files.map((file) => read(dir, file))
  if (license === 'MIT' && name.startsWith('@radix-ui/')) return [read(modules, '@radix-ui/react-dialog/LICENSE')]
  if (license === 'MIT' && name === 'react-remove-scroll-bar') return [read(modules, 'react-remove-scroll/LICENSE')]
  // xz-decompress v0.2.3 declares MIT and its contributors in package.json
  // but ships no licence file. Give credit and reproduce the standard MIT grant.
  if (license === 'MIT' && name === 'xz-decompress') {
    const manifest = JSON.parse(read(dir, 'package.json'))
    const names = manifest.contributors.map((person) => person.name).join(', ')
    const grant = read(modules, '../LICENSE').match(/Permission is hereby granted[\s\S]+$/)?.[0]
    // Its WebAssembly also compiles walloc and XZ Embedded (v0.2.3 Makefile).
    if (names && grant)
      return [
        'MIT License\n\n' +
          names +
          '\n' +
          manifest.homepage +
          '\n\nwalloc · Copyright (c) 2020 Igalia, S.L.\nhttps://github.com/wingo/walloc/blob/master/LICENSE.md\n\n' +
          grant,
        'XZ Embedded\nhttps://github.com/tukaani-project/xz-embedded/blob/master/COPYING\n\n' +
          'Copyright (C) The XZ Embedded authors and contributors\n\n' +
          'Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted.\n\n' +
          'THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE ' +
          'INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ' +
          'ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, ' +
          'DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR ' +
          'IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.',
      ]
  }
  if (license === 'MIT' && (name === 'splaytree' || name === 'murmurhash-js')) {
    const readme = read(dir, name === 'splaytree' ? 'Readme.md' : 'README.md')
    const section = readme.split(/^## License[^\n]*\n/m)[1]?.trim()
    if (section?.includes('Permission is hereby granted')) return [section]
  }
  if (license === 'Apache-2.0') {
    const grant = read(modules, 'brotli-dec-wasm/LICENSE-Apache.txt')
    return [name === 'lerc' ? 'Copyright 2015-2021 Esri\n\n' + grant : grant]
  }
  throw Error('Missing packaged license for ' + name)
}

/** Capture the modules actually bundled by both Vite and its separate worker builds. */
export function viewerNotices(directory) {
  const root = path.resolve(directory)
  const modules = path.join(root, 'node_modules')
  const dirs = new Set([root, path.join(root, 'packages/geo-toolkit'), path.join(modules, 'tailwindcss')])
  const plugin = () => ({
    name: 'portable-software-notices',
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        for (const id of chunk.moduleIds) {
          if (id.startsWith('\0')) continue
          const dir = packages.exec(id.replaceAll('\\', '/').split('?')[0])?.[1]
          if (dir && path.resolve(dir).startsWith(root + path.sep)) dirs.add(path.resolve(dir))
        }
      }
    },
  })
  function html() {
    const grouped = new Map()
    const add = (dir, bundledIn = '') => {
      const {
        name,
        version,
        license = dir === root ? 'MIT' : 'see license text',
      } = JSON.parse(read(dir, 'package.json'))
      const label = name + (bundledIn ? ' (bundled in ' + bundledIn + ')' : ' ' + version) + ' · ' + license
      for (const text of texts(dir, name, license, modules)) {
        if (!grouped.has(text)) grouped.set(text, new Set())
        grouped.get(text).add(label)
      }
      // Distributed browser bundles already contain code that Vite cannot see.
      if (bundledIn || (name !== 'maplibre-gl' && name !== 'polygon-clipping')) return
      // MapLibre 6 distributes its main module and tile worker separately.
      const maps =
        name === 'maplibre-gl'
          ? ['dist/maplibre-gl.mjs.map', 'dist/maplibre-gl-worker.mjs.map']
          : ['dist/polygon-clipping.umd.min.js.map']
      const nested = new Set(name === 'polygon-clipping' ? ['splaytree'] : [])
      for (const file of maps) {
        for (const source of JSON.parse(read(dir, file)).sources) {
          const dependency = /node_modules\/((?:@[\w.-]+\/)?[\w.-]+)\//.exec(source)?.[1]
          if (dependency && !dependency.startsWith('.')) nested.add(dependency)
        }
      }
      for (const dependency of nested) {
        const local = path.join(dir, 'node_modules', dependency)
        add(existsSync(local) ? local : path.join(modules, dependency), name)
      }
    }
    for (const dir of dirs) add(dir)
    const output = [...grouped]
      .map(([text, labels]) => [...labels].sort().join('\n') + '\n\n' + text)
      .sort()
      .join('\n\n────────\n\n')
    if (output.includes(root) || /file:\/\/|[?&](?:token|key|signature)=|Bearer [\w.-]{16,}/i.test(output))
      throw Error('Unexpected private reference in software notices.')
    // AboutPlot reads only textContent. Escape before insertion, including HTML-looking license examples.
    const escaped = output.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    return '<pre id="lidar-software-notices" hidden inert>' + escaped + '</pre>'
  }
  return { plugin, html }
}
