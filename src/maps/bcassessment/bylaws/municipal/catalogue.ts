import { sha256Hex } from '@/lib/sha256'
import url from './catalogue.json?url'
import { observation, verifyCatalogue, type Catalogue } from './model'

let loaded: Promise<Catalogue> | undefined

async function read() {
  const response = await fetch(url)
  if (!response.ok) throw Error('Unavailable')
  const bytes = await response.arrayBuffer()
  // Browsers offer no digest on an insecure page. The page says so beside its findings.
  if (globalThis.crypto?.subtle && (await sha256Hex(bytes)) !== observation.catalogue) throw Error('Changed source')
  return verifyCatalogue(JSON.parse(new TextDecoder().decode(bytes)))
}

/** The reviewed bylaw catalogue, checked against its recorded digest. A failed load can be tried again. */
export function loadCatalogue() {
  loaded ??= read().catch((reason) => {
    loaded = undefined
    throw reason
  })
  return loaded
}
