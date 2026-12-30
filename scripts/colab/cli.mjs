/**
 * Heavy work on a rented Colab machine (`docs/colab-jobs.md`). A job is a folder with a job.py in it.
 *
 *   npm run colab -- set-up                     puts the runner on the cluster, or brings it up to date
 *   npm run colab -- sign-in                    signs it in to Google, the first time
 *   npm run colab -- run <folder> --title <name> [--gpu T4] [--minutes 60] [--kind <name>] [--kit <name>]
 *                         [--options '{"steps": 100}'] [--forget]
 *                                               does a job from beginning to end, and fetches what it made
 *   npm run colab -- status                     what it is doing, and the compute units left
 *   npm run colab -- wait <job>                 waits for a job, and fetches what it made
 *   npm run colab -- get <job> <folder>         fetches a job's files and its log
 *   npm run colab -- stop                       stops the job and gives its machine back
 *   npm run colab -- forget <job>               deletes what a finished job left on the cluster
 *   npm run colab -- kit <name> <folder>        keeps large files there, for every job that names them
 */
import console from 'node:console'
import { homedir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { colabRunner, pack } from './reach.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    title: { type: 'string' },
    gpu: { type: 'string' },
    minutes: { type: 'string', default: '60' },
    kind: { type: 'string' },
    kit: { type: 'string' },
    options: { type: 'string', default: '{}' },
    forget: { type: 'boolean', default: false },
    project: { type: 'string', default: 'unbc' },
    namespace: { type: 'string' },
  },
})
const [doing, ...rest] = positionals
const runner = colabRunner({ namespace: values.namespace })
const here = (id) => path.join(homedir(), '.pgmaps-colab', id)

const DO = {
  'set-up': [0, async () => (await import('./set-up.mjs')).setUp(runner, values.project)],
  // It shows a link to open, and asks for the code Google shows at the end.
  'sign-in': [0, () => process.exit(runner.signIn())],
  run: [
    1,
    async (folder) => {
      const { title, gpu, kind, kit, forget } = values
      const asked = {
        title,
        gpu,
        kind,
        kit,
        forget,
        minutes: Number(values.minutes),
        options: JSON.parse(values.options),
      }
      console.log((await runner.runJob(path.resolve(folder), asked)).out)
    },
  ],
  wait: [1, async (id) => (await runner.until(id), console.log(await runner.get(id, here(id))))],
  get: [2, async (id, folder) => console.log(await runner.get(id, path.resolve(folder)))],
  forget: [1, async (id) => console.log(`${(await runner.worker(['forget', id])).title} is gone.`)],
  kit: [2, (name, folder) => runner.sendKit(name, pack(path.resolve(folder)))],
  stop: [
    0,
    async () => {
      const job = await runner.worker(['stop'])
      console.log(job ? `Stopping ${job.title}. See: npm run colab -- status` : 'Nothing is running.')
    },
  ],
  status: [
    0,
    async () => {
      const { units, jobs } = await runner.status()
      console.log(units === undefined ? 'It is not signed in to Colab.' : `${units} compute units left.`)
      for (const job of jobs) {
        const done = job.progress ? ` ${Math.round(job.progress * 100)}%` : ''
        console.log(`${job.id}  ${job.title}: ${job.state}. ${job.step}${done}`)
        if (job.warning) console.log(`  ${job.warning}`)
        if (job.unitsAfter) console.log(`  Units used meanwhile: ${(job.unitsBefore - job.unitsAfter).toFixed(2)}`)
        if (job.view) console.log(`  https://${runner.name}/photo-library/${values.project}/views/${job.view}`)
      }
    },
  ],
}
const [takes, work] = (Object.hasOwn(DO, doing ?? '') && DO[doing]) || []
if (takes !== rest.length) {
  console.error(`One of: ${Object.keys(DO).join(', ')}. See the top of scripts/colab/cli.mjs.`)
  process.exit(2)
}
await work(...rest)
