import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { dai, cao, tomkins } from './publication/plots'
import { tennekes, caspari, elevation, wu, uddin } from './publication/maps'
import { writePublication } from './publication-input'
import type { Illustration } from '../src/features/publication/research/art'

const usage = 'npm run publication:studies -- --out <new directory> [--data <research inputs folder>] [--print]'
async function run() {
  const {
    values: { data, out, help, print },
  } = parseArgs({
    options: {
      out: { type: 'string' },
      data: { type: 'string' },
      help: { type: 'boolean' },
      print: { type: 'boolean' },
    },
  })
  if (help) return console.log(usage)
  if (!out) throw Error(usage)
  await mkdir(out)
  const printer = print ? await (await import('./publication/print')).startPrinter() : undefined
  try {
    for (const [study, plot] of Object.entries({ cao, dai, tomkins })) {
      const graph: Illustration = await plot()
      const path = join(out, study)
      await mkdir(path)
      await writeFile(join(path, 'figure.svg'), graph.svg)
      await writeFile(join(path, 'caption.txt'), graph.note + '\n')
      if (graph.statistics) await writeFile(join(path, 'statistics.json'), JSON.stringify(graph.statistics, null, 2))
      await printer?.print(graph.svg, path, 600)
      console.log(study, graph.width, graph.height)
    }
    if (!data) return
    for (const [name, render] of Object.entries({ tennekes, caspari, elevation, uddin, wu })) {
      const figure = await render(join(data, name === 'elevation' ? 'dai' : name))
      const destination = join(out, name)
      await writePublication(figure, destination)
      if (name === 'uddin') await copyFile(join(data, 'uddin', 'dhaka-attribution.md'), join(destination, 'README.md'))
      await printer?.print(figure.svg, destination, figure.analysis.options.dpi)
      console.log(name, figure.analysis.count, figure.analysis.used, figure.warnings)
    }
  } finally {
    await printer?.close()
  }
}

run().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
})
