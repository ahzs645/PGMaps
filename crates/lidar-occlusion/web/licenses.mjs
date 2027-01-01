import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function notices() {
  const read = (file) => readFileSync(file, 'utf8')
  const metadata = JSON.parse(
    execFileSync(
      'cargo',
      [
        'metadata',
        '--locked',
        '--offline',
        '--filter-platform',
        'wasm32-unknown-unknown',
        '--features',
        'web',
        '--format-version=1',
      ],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
    ),
  )
  const texts = [read(existsSync('LICENSE') ? 'LICENSE' : '../../LICENSE')]
  for (const pkg of metadata.packages) {
    if (pkg.name === 'lidar-occlusion') continue
    const dir = dirname(pkg.manifest_path)
    const names = ['LICENSE-MIT', 'LICENSE.txt', 'LICENSE-UNICODE', 'NOTICE']
    if (pkg.name === 'laz') names.push('COPYING')
    const files = names.map((name) => join(dir, name)).filter((file) => existsSync(file))
    if (!files.length) throw Error('Check licence for ' + pkg.name)
    texts.push(pkg.name + ' ' + pkg.version + ' · ' + pkg.license, ...files.map(read))
  }
  return texts.join('\n\n')
}
