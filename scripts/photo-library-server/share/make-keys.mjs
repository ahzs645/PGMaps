// Run once on the operator's machine. Only digests.json goes to the gateway.
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const directory = process.argv[2]
if (!directory) throw Error('Give a new directory outside the repository.')
await mkdir(directory, { mode: 0o700 })
const digests = {}
for (const role of ['editor', 'manager']) {
  const key = randomBytes(32).toString('base64url')
  digests[role] = createHash('sha256').update(key).digest('hex')
  await writeFile(join(directory, role + '.txt'), key + '\n', { mode: 0o600, flag: 'wx' })
}
await writeFile(join(directory, 'digests.json'), JSON.stringify(digests), { mode: 0o600, flag: 'wx' })
