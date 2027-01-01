/**
 * Puts the photo library server on a Kubernetes cluster, and brings it up to date (`docs/photo-library-server.md`).
 *
 *   npm run photo-server                 builds the page as it is in this checkout and sends it, with the server
 *   npm run photo-server -- --public     sends the server, and shows the public page from then on
 *   npm run photo-server -- --view <folder> --page <page.html> --title <its name> [--project unbc]
 *                                        puts a 3D view beside a project's photos: a page and all it needs
 *   npm run photo-server -- --plan-drawing <folder> [--project unbc]
 *                                        puts the small files of the floor plan drawing there, one for each floor
 *   npm run photo-server -- --public --immich <address>
 *                                        also lets people choose photos from that Immich, each with their own key
 *   npm run photo-server -- --print      shows what would be applied and changes nothing
 *
 * The first time also takes `--ssh <host>`, a machine whose `kubectl` may change the cluster, and `--name <address>`,
 * which must already lead to the cluster with a certificate for it there. Both are then remembered in `.env.local`,
 * which git leaves out: no address is kept in this repository.
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import console from 'node:console'
import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const REMEMBERED = path.join(ROOT, '.env.local')
try {
  process.loadEnvFile(REMEMBERED)
} catch {
  // Nothing is remembered yet.
}
const { PHOTO_SERVER_SSH, PHOTO_SERVER_NAME, IMMICH_URL } = process.env
const { values } = parseArgs({
  options: {
    ssh: { type: 'string', default: PHOTO_SERVER_SSH },
    name: { type: 'string', default: PHOTO_SERVER_NAME },
    public: { type: 'boolean' },
    print: { type: 'boolean' },
    immich: { type: 'string', default: IMMICH_URL },
    view: { type: 'string' },
    page: { type: 'string', default: 'index.html' },
    title: { type: 'string' },
    'plan-drawing': { type: 'string' },
    project: { type: 'string', default: 'unbc' },
    storage: { type: 'string', default: '20Gi' },
    namespace: { type: 'string', default: 'pgmaps-photos' },
    image: { type: 'string', default: 'node:24-alpine' },
  },
})
const { ssh, name, storage, namespace, image, immich } = values
if (!/^[a-z0-9.-]+$/.test(name ?? '') || !/^[a-z0-9-]+$/.test(namespace) || (!ssh && !values.print)) {
  console.error('The first time: npm run photo-server -- --ssh <host> --name <address of the server>')
  process.exit(2)
}

const code = await readFile(new URL('./server.mjs', import.meta.url), 'utf8')
const app = 'photo-library'
const labels = { app }
const metadata = { name: app, namespace, labels }
const items = [
  { apiVersion: 'v1', kind: 'Namespace', metadata: { name: namespace } },
  { apiVersion: 'v1', kind: 'ConfigMap', metadata, data: { 'server.mjs': code } },
  {
    apiVersion: 'v1',
    kind: 'PersistentVolumeClaim',
    metadata,
    spec: {
      accessModes: ['ReadWriteOnce'],
      storageClassName: 'local-path',
      resources: { requests: { storage } },
    },
  },
  {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata,
    spec: {
      replicas: 1,
      // One at a time: each keeps the records in memory.
      strategy: { type: 'Recreate' },
      selector: { matchLabels: labels },
      template: {
        metadata: { labels, annotations: { code: createHash('sha256').update(code).digest('hex').slice(0, 16) } },
        spec: {
          automountServiceAccountToken: false,
          securityContext: { runAsUser: 1000, runAsGroup: 1000, fsGroup: 1000, runAsNonRoot: true },
          containers: [
            {
              name: app,
              image,
              command: ['node', '/app/server.mjs'],
              env: [
                { name: 'DATA_DIR', value: '/data' },
                { name: 'SITE_DIR', value: '/data/.site' },
                ...(immich ? [{ name: 'IMMICH', value: immich }] : []),
              ],
              ports: [{ containerPort: 8080 }],
              readinessProbe: { httpGet: { path: '/photo-library/', port: 8080 } },
              resources: { requests: { cpu: '20m', memory: '64Mi' }, limits: { memory: '384Mi' } },
              securityContext: {
                allowPrivilegeEscalation: false,
                readOnlyRootFilesystem: true,
                capabilities: { drop: ['ALL'] },
              },
              volumeMounts: [
                { name: 'app', mountPath: '/app' },
                { name: 'data', mountPath: '/data' },
              ],
            },
          ],
          volumes: [
            { name: 'app', configMap: { name: app } },
            { name: 'data', persistentVolumeClaim: { claimName: app } },
          ],
        },
      },
    },
  },
  {
    apiVersion: 'v1',
    kind: 'Service',
    metadata,
    spec: { selector: labels, ports: [{ port: 80, targetPort: 8080 }] },
  },
  {
    apiVersion: 'networking.k8s.io/v1',
    kind: 'Ingress',
    metadata: {
      ...metadata,
      annotations: {
        'traefik.ingress.kubernetes.io/router.entrypoints': 'websecure',
        'traefik.ingress.kubernetes.io/router.tls': 'true',
      },
    },
    spec: {
      rules: [
        {
          host: name,
          http: {
            paths: [{ path: '/', pathType: 'Prefix', backend: { service: { name: app, port: { number: 80 } } } }],
          },
        },
      ],
    },
  },
]
const manifest = JSON.stringify({ apiVersion: 'v1', kind: 'List', items }, null, 2)
if (values.print) {
  console.log(manifest)
  process.exit(0)
}

/** The page as it is in this checkout. The site's data is left out: the server passes on the public site's. */
async function build() {
  const outDir = path.join(ROOT, 'node_modules/.cache/photo-library-site')
  // Tailwind looks for its settings where the command was run.
  process.chdir(ROOT)
  const vite = await import('vite')
  await vite.build({ root: ROOT, logLevel: 'warn', build: { outDir, emptyOutDir: true, copyPublicDir: false } })
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
  const about = {
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    commit: git('rev-parse', '--short', 'HEAD'),
    edited: !!git('status', '--porcelain', '--untracked-files=no'),
    built: new Date().toISOString(),
  }
  await writeFile(path.join(outDir, 'build.json'), JSON.stringify(about))
  return outDir
}

/** Runs a command on the other machine and gives what it says. `input` is its own input: text, or another's output. */
function there(command, input) {
  return new Promise((resolve, reject) => {
    const run = spawn('ssh', [ssh, command], { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'inherit'] })
    let said = ''
    run.stdout.setEncoding('utf8').on('data', (text) => (said += text))
    if (typeof input === 'string') run.stdin.end(input)
    else input?.pipe(run.stdin)
    run.on('error', reject)
    run.on('close', (status) =>
      status ? reject(Error(`It ended with ${status}: ${command}\n${said}`)) : resolve(said),
    )
  })
}
const kubectl = `kubectl -n ${namespace}`
const inside = (script, input) => there(`${kubectl} exec -i deploy/${app} -- sh -c '${script}'`, input)

/** A folder's files for `tar` on the other side. macOS adds files of its own otherwise. */
const pack = (folder, ...what) =>
  spawn('tar', ['-C', folder, '-czf', '-', ...what], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })

if (values['plan-drawing']) {
  const folder = values['plan-drawing']
  const { project } = values
  const files = (await readdir(folder)).filter((file) => /^[B1-5]\.json$/.test(file)).sort()
  if (!files.length || !/^[a-z0-9-]+$/.test(project)) {
    console.error('Give a folder with files such as 1.json, one for each floor of the drawing.')
    process.exit(2)
  }
  const floors = files.map((file) => file.slice(0, -5))
  for (const [i, file] of files.entries()) {
    const { version, floor } = JSON.parse(await readFile(path.join(folder, file), 'utf8'))
    if (version !== 1 || floor !== floors[i]) throw Error(`${file} is not the drawing of Floor ${floors[i]}.`)
  }
  // It has no view.json, so it is not in the list of 3D views. Only these files go: the original stays where it is.
  const to = `/data/${project}/views`
  const packed = pack(folder, ...files)
  packed.stdin.end()
  await inside(`mkdir -p ${to} && rm -rf ${to}/.next && mkdir ${to}/.next && tar -xzf - -C ${to}/.next`, packed.stdout)
  await inside(`cat > ${to}/.next/index.json`, JSON.stringify({ version: 1, floors }))
  await inside(`rm -rf ${to}/plan-drawing && mv ${to}/.next ${to}/plan-drawing`)
  console.log(`Floors ${floors.join(', ')} of the drawing are beside the photos of ${project}.`)
  process.exit(0)
}

if (values.view) {
  const { view, page, title, project } = values
  const short = (title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  if (!short || !/^[a-z0-9-]+$/.test(project) || !(await readdir(view)).includes(page)) {
    console.error('A view needs --title, and --page with the name of a page in its folder.')
    process.exit(2)
  }
  const to = `/data/${project}/views`
  const packed = pack(view, '.')
  packed.stdin.end()
  await inside(`mkdir -p ${to} && rm -rf ${to}/.next && mkdir ${to}/.next && tar -xzf - -C ${to}/.next`, packed.stdout)
  await inside(`cat > ${to}/.next/view.json`, JSON.stringify({ title, page }))
  await inside(`rm -rf ${to}/${short} && mv ${to}/.next ${to}/${short}`)
  console.log(`https://${name}/photo-library/${project}/views/${short}/${page}`)
  process.exit(0)
}

// Built first, so a page that does not build changes nothing there.
const site = values.public ? undefined : await build()
process.stdout.write(await there('kubectl apply -f -', manifest))
await there(`${kubectl} rollout status deployment/${app} --timeout=90s`)
// The photos stay on the disk even when the claim is deleted by mistake.
await there(
  `kubectl patch pv "$(${kubectl} get pvc ${app} -o jsonpath='{.spec.volumeName}')" -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'`,
)
if (site) {
  // A file in assets has its contents in its name, so one that is there is not sent again.
  const has = new Set((await inside('mkdir -p /data/.site/assets && ls /data/.site/assets')).split('\n'))
  const assets = await readdir(path.join(site, 'assets'))
  const others = (await readdir(site)).filter((entry) => entry !== 'assets' && entry !== 'index.html')
  const fresh = assets.filter((file) => !has.has(file))
  const packed = pack(site, '-T', '-')
  // The page itself goes last, once all it asks for is there.
  packed.stdin.end([...others, ...fresh.map((file) => `assets/${file}`), 'index.html'].join('\n') + '\n')
  await inside('tar -xzf - -C /data/.site', packed.stdout)
  // The last build's files stay for pages that are open. Older ones go.
  await inside(
    `cd /data/.site && cat > .now && touch .last && for file in $(ls assets); do grep -qxF "$file" .now .last || rm "assets/$file"; done && mv .now .last`,
    assets.join('\n') + '\n',
  )
  console.log(`Sent the page as it is here: ${fresh.length} of its ${assets.length} files were new.`)
} else {
  await inside('rm -rf /data/.site')
  console.log('It now shows the public page.')
}
if (immich && immich !== IMMICH_URL) await appendFile(REMEMBERED, `\nIMMICH_URL=${immich}\n`)
if (ssh !== PHOTO_SERVER_SSH || name !== PHOTO_SERVER_NAME)
  await appendFile(REMEMBERED, `\nPHOTO_SERVER_SSH=${ssh}\nPHOTO_SERVER_NAME=${name}\n`)
console.log(`https://${name}/dev/indoor-maps?view=photos`)
