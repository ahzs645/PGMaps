// Room numbers the campus map can show, read from the files the map itself reads.
// Buildings 11 and 14 are drawn by the page, so offices.test.ts checks those.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { archive, pin, root, visitorFiles } from '../visitor.mjs'

/** The pinned visitor's own directory. It is a module that expects its workers beside it. */
export async function visitorDirectory() {
  const folder = mkdtempSync(join(tmpdir(), 'unbc-visitor-'))
  try {
    const { sha256 } = JSON.parse(readFileSync(pin, 'utf8'))
    for (const [name, bytes] of Object.entries(visitorFiles(readFileSync(archive), sha256))) {
      mkdirSync(dirname(join(folder, name)), { recursive: true })
      writeFileSync(join(folder, name), bytes)
    }
    const { campus } = await import(pathToFileURL(join(folder, 'campus.js')).href)
    return campus
  } finally {
    rmSync(folder, { recursive: true })
  }
}

export async function knownRooms() {
  const { directory, floors } = await visitorDirectory()
  const { numbers } = JSON.parse(readFileSync(join(root, 'src/pages/dev-indoor-maps/model-numbers.json'), 'utf8'))
  const known = new Set()
  for (const [, number, , , , alias] of numbers) known.add(number).add(alias ?? number)
  const has = (room) => /^1[14]-/.test(room) || known.has(room) || floors.some((floor) => directory.pick(room, floor))
  // The page shows a bay that is not drawn, such as 09-272B, at its room.
  return { has: (room) => has(room) || (/\d[A-Z]$/.test(room) && has(room.slice(0, -1))) }
}
