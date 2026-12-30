/** Puts the Colab runner on the cluster, or brings it up to date (`docs/colab-jobs.md`). */
import { createHash } from 'node:crypto'
import console from 'node:console'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { URL } from 'node:url'
import { buildViewer } from '../photo-library-server/splats/viewer-page.mjs'
import { APP, pack, ROOT } from './reach.mjs'

export async function setUp({ kubectl, namespace, there, inside, status }, project) {
  const busy = await status().then(
    ({ jobs }) => jobs.some(({ state }) => state === 'running' || state === 'waiting'),
    () => false,
  )
  if (busy) throw Error('It is doing a job. Wait for it, or stop it first.')

  const viewer = path.join(ROOT, 'node_modules/.cache/splat-viewer')
  await buildViewer(viewer)

  const code = Object.fromEntries(
    await Promise.all(
      ['worker.mjs', 'machine.py', 'start.py'].map(async (file) => [
        file,
        await readFile(new URL(`./${file}`, import.meta.url), 'utf8'),
      ]),
    ),
  )
  const labels = { app: APP }
  const metadata = { name: APP, namespace, labels }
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
                name: APP,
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
              { name: 'app', configMap: { name: APP } },
              { name: 'tmp', emptyDir: {} },
              { name: 'data', persistentVolumeClaim: { claimName: APP } },
              { name: 'photos', persistentVolumeClaim: { claimName: 'photo-library' } },
            ],
          },
        },
      },
    },
  ]
  const manifest = JSON.stringify({ apiVersion: 'v1', kind: 'List', items })
  process.stdout.write(await there('kubectl apply -f -', { input: manifest }))
  await there(`${kubectl} rollout status deployment/${APP} --timeout=300s`)
  await inside(`sh -c 'mkdir -p /data/viewer && tar -xzf - -C /data/viewer'`, { input: pack(viewer) })
  console.log('It is there. The first time, sign it in: npm run colab -- sign-in')
}
