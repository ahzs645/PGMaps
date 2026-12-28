/**
 * The splat maker beside the photo server: a container of its own on the same cluster, which rents a Colab machine for
 * each job and gives it back (`docs/photo-library-server.md`).
 *
 *   npm run splats -- here <folder> --title <name>
 *                                               makes one on this computer instead, for nothing (`here.mjs`)
 *   npm run splats -- set-up                    puts it there, or brings it up to date
 *   npm run splats -- sign-in                   signs it in to Google, the first time
 *   npm run splats -- start <folder> --title <name> [--gpu T4] [--minutes 60] [--steps 15000] [--splats 600000]
 *                                               a folder with images/ and sparse/0/, as COLMAP leaves it
 *   npm run splats -- status                    what it is doing, and the compute units left
 *   npm run splats -- stop                      stops the job and gives its machine back
 *   npm run splats -- get <job> <folder>        fetches a job's files
 *
 * It uses the machine and address `npm run photo-server` remembered in `.env.local`.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import console from 'node:console'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { parseArgs } from 'node:util'
import { makeHere } from './here.mjs'
import { buildViewer } from './viewer-page.mjs'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
try {
  process.loadEnvFile(path.join(ROOT, '.env.local'))
} catch {
  // Nothing is remembered yet.
}
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    title: { type: 'string' },
    gpu: { type: 'string' },
    minutes: { type: 'string' },
    steps: { type: 'string' },
    splats: { type: 'string' },
    shrink: { type: 'string' },
    keep: { type: 'boolean' },
    project: { type: 'string', default: 'unbc' },
    namespace: { type: 'string', default: 'pgmaps-photos' },
  },
})
const [doing, ...rest] = positionals
const { PHOTO_SERVER_SSH: ssh, PHOTO_SERVER_NAME: name } = process.env
const { namespace, project } = values
if (!ssh || !name || !/^[a-z0-9-]+$/.test(namespace) || !/^[a-z0-9-]+$/.test(project)) {
  console.error('Put the photo server up first: npm run photo-server')
  process.exit(2)
}

const app = 'splat-maker'
const kubectl = `kubectl -n ${namespace}`
const quote = (text) => `'${text.replaceAll("'", `'\\''`)}'`
/** Runs a command on the other machine and gives what it says. `input` is its own input: text, or another's output. */
function there(command, { input, output = 'pipe' } = {}) {
  return new Promise((resolve, reject) => {
    const run = spawn('ssh', [ssh, command], { stdio: [input ? 'pipe' : 'ignore', output, 'inherit'] })
    let said = ''
    run.stdout?.setEncoding('utf8').on('data', (text) => (said += text))
    if (typeof input === 'string') run.stdin.end(input)
    else input?.pipe(run.stdin)
    run.on('error', reject)
    run.on('close', (status) =>
      status ? reject(Error(`It ended with ${status}: ${command}\n${said}`)) : resolve(said),
    )
  })
}
const inside = (command, more) => there(`${kubectl} exec -i deploy/${app} -c ${app} -- ${command}`, more)
const worker = (...args) => `node /app/worker.mjs ${args.map(quote).join(' ')}`
/** A folder's files for `tar` on the other side. macOS adds files of its own otherwise. */
const pack = (folder, ...what) =>
  spawn('tar', ['-C', folder, '-czf', '-', ...what], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  }).stdout

async function setUp() {
  const busy = await inside(worker('status')).then(
    (said) => JSON.parse(said).jobs.some(({ state }) => state === 'running' || state === 'waiting'),
    () => false,
  )
  if (busy) throw Error('It is making a splat. Wait for it, or stop it first.')

  const viewer = path.join(ROOT, 'node_modules/.cache/splat-viewer')
  await buildViewer(viewer)

  const code = {
    'worker.mjs': await readFile(new URL('./worker.mjs', import.meta.url), 'utf8'),
    'gsplat-job.py': await readFile(new URL('./gsplat-job.py', import.meta.url), 'utf8'),
  }
  const labels = { app }
  const metadata = { name: app, namespace, labels }
  const env = Object.entries({
    HOME: '/data/home',
    DATA_DIR: '/data',
    COLAB: '/data/bin/colab',
    UV_CACHE_DIR: '/tmp/uv',
    UV_PYTHON_INSTALL_DIR: '/data/uv/python',
    UV_TOOL_DIR: '/data/uv/tools',
    UV_TOOL_BIN_DIR: '/data/bin',
    // The slim image has no certificates of its own, and without them the live line to a machine closes at once.
    SSL_CERT_FILE: '/data/uv/tools/google-colab-cli/lib/python3.12/site-packages/certifi/cacert.pem',
  }).map(([key, value]) => ({ name: key, value }))
  const securityContext = {
    allowPrivilegeEscalation: false,
    readOnlyRootFilesystem: true,
    capabilities: { drop: ['ALL'] },
  }
  const own = [
    { name: 'data', mountPath: '/data' },
    { name: 'tmp', mountPath: '/tmp' },
  ]
  const items = [
    { apiVersion: 'v1', kind: 'ConfigMap', metadata, data: code },
    {
      apiVersion: 'v1',
      kind: 'PersistentVolumeClaim',
      metadata,
      spec: {
        accessModes: ['ReadWriteOnce'],
        storageClassName: 'local-path',
        resources: { requests: { storage: '10Gi' } },
      },
    },
    // No Service and no Ingress: nothing on the network can reach it, so nobody there can spend compute units.
    {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata,
      spec: {
        replicas: 1,
        strategy: { type: 'Recreate' },
        selector: { matchLabels: labels },
        template: {
          metadata: {
            labels,
            annotations: { code: createHash('sha256').update(JSON.stringify(code)).digest('hex').slice(0, 16) },
          },
          spec: {
            automountServiceAccountToken: false,
            enableServiceLinks: false,
            // Time to give a rented machine back before it ends.
            terminationGracePeriodSeconds: 180,
            securityContext: { runAsUser: 1000, runAsGroup: 1000, fsGroup: 1000, runAsNonRoot: true },
            initContainers: [
              {
                name: 'colab',
                image: 'ghcr.io/astral-sh/uv:bookworm-slim',
                // Later releases keep the sign-in in the system's keyring, which a container has none of.
                command: ['uv', 'tool', 'install', '--python', '3.12', 'google-colab-cli==0.7.5'],
                env: env.filter(({ name }) => name !== 'SSL_CERT_FILE'),
                resources: { limits: { memory: '512Mi' } },
                securityContext,
                volumeMounts: own,
              },
            ],
            containers: [
              {
                name: app,
                image: 'node:24-bookworm-slim',
                command: ['node', '/app/worker.mjs'],
                env,
                resources: { requests: { cpu: '20m', memory: '64Mi' }, limits: { memory: '768Mi' } },
                securityContext,
                volumeMounts: [
                  { name: 'app', mountPath: '/app' },
                  ...own,
                  // Of the photo server's disk it sees the 3D views only, not the photos.
                  { name: 'photos', mountPath: '/views', subPath: `${project}/views` },
                ],
              },
            ],
            volumes: [
              { name: 'app', configMap: { name: app } },
              { name: 'tmp', emptyDir: {} },
              { name: 'data', persistentVolumeClaim: { claimName: app } },
              { name: 'photos', persistentVolumeClaim: { claimName: 'photo-library' } },
            ],
          },
        },
      },
    },
  ]
  const manifest = JSON.stringify({ apiVersion: 'v1', kind: 'List', items })
  process.stdout.write(await there('kubectl apply -f -', { input: manifest }))
  await there(`${kubectl} rollout status deployment/${app} --timeout=300s`)
  await inside(`sh -c 'mkdir -p /data/viewer && tar -xzf - -C /data/viewer'`, { input: pack(viewer, '.') })
  console.log('It is there. The first time, sign it in: npm run splats -- sign-in')
}

const numbers = () =>
  Object.fromEntries(
    ['minutes', 'steps', 'splats', 'shrink'].flatMap((key) =>
      values[key] === undefined ? [] : [[key, Number(values[key])]],
    ),
  )
if (doing === 'here' && rest.length === 1)
  await makeHere(path.resolve(rest[0]), { ...numbers(), title: values.title, project, keep: values.keep })
else if (doing === 'set-up') await setUp()
else if (doing === 'sign-in') {
  // It shows a link to open, and asks for the code Google shows at the end.
  const run = spawn('ssh', ['-t', ssh, `${kubectl} exec -it deploy/${app} -c ${app} -- /data/bin/colab usage`], {
    stdio: 'inherit',
  })
  run.on('close', (status) => process.exit(status ?? 1))
} else if (doing === 'start' && rest.length === 1) {
  const [folder] = rest
  const has = await readdir(folder)
  if (!has.includes('images') || !(await readdir(path.join(folder, 'sparse/0'))).length)
    throw Error('The folder needs images/ and sparse/0/.')
  const options = { title: values.title, gpu: values.gpu, ...numbers() }
  process.stdout.write(
    await inside(worker('add', JSON.stringify(options)), { input: pack(folder, 'images', 'sparse/0') }),
  )
} else if (doing === 'status') {
  const { units, jobs } = JSON.parse(await inside(worker('status')))
  console.log(units === undefined ? 'It is not signed in to Colab.' : `${units} compute units left.`)
  for (const job of jobs) {
    const done = job.progress ? ` ${Math.round(job.progress * 100)}%` : ''
    console.log(`${job.id}  ${job.title}: ${job.state}. ${job.step}${done}${job.warning ? `\n  ${job.warning}` : ''}`)
    if (job.unitsAfter) console.log(`  Units used meanwhile: ${(job.unitsBefore - job.unitsAfter).toFixed(2)}`)
    if (job.view) console.log(`  https://${name}/photo-library/${project}/views/${job.view}`)
  }
} else if (doing === 'stop') {
  const job = JSON.parse(await inside(worker('stop')))
  console.log(job ? `Stopping ${job.title}. See: npm run splats -- status` : 'Nothing is running.')
} else if (doing === 'get' && rest.length === 2 && /^[0-9a-f-]+$/.test(rest[0])) {
  const [id, folder] = rest
  await mkdir(folder, { recursive: true })
  const unpack = spawn('tar', ['-xf', '-', '-C', folder], { stdio: ['pipe', 'inherit', 'inherit'] })
  await inside(`tar -cf - -C /data/jobs/${id} .`, { output: unpack.stdin })
} else {
  console.error(
    'One of: here <folder> --title <name>, set-up, sign-in, start <folder> --title <name>, status, stop, get <job> <folder>',
  )
  process.exit(2)
}
