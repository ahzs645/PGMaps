#!/usr/bin/env node
/**
 * What was going on round the grid on the snapshot's day: which plants were out and what each made (ONS, the day
 * before, the last it had measured), how full the reservoirs were (ONS), and where satellites saw fire (INPE).
 * Run it after build.mjs, whose lines and plants it reads. See docs/brazil-infrastructure.md.
 *
 *   node scripts/brazil-infrastructure/conditions.mjs [--date 2026-12-23] [--cache <dir>]
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { csv, DATE, OUT, text, write } from './files.mjs'
import { packPoint, packTable } from './pack.mjs'

const ONS = 'https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/'
const INPE = 'https://dataserver-coids.inpe.br/queimadas/queimadas/focos/csv/diario/Brasil/focos_diario_br_'
const HOURS = 24
const SAO_PAULO = 3 * 3_600_000
const dayAfter = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
const table = (name) => {
  const { fields, rows } = JSON.parse(readFileSync(join(OUT, name), 'utf8'))
  return rows.map((row) => Object.fromEntries(fields.map((field, i) => [field, row[i]])))
}

/** ANEEL's number for a plant, inside ONS's longer code: "UHE.PH.SP.001282-1.01". */
const number = (ceg) => ceg?.match(/\.(\d{6})-/)?.[1]
/** Hourly values by plant. ONS lists some plants in parts (Itaipu's 50 and 60 Hz halves), added up here. */
function hourly(rows, day, field) {
  const plants = new Map()
  for (const row of rows) {
    const id = number(row.ceg)
    if (!id || !row.din_instante.startsWith(day)) continue
    if (!plants.has(id)) plants.set(id, new Array(HOURS).fill(null))
    if (row[field] !== '') plants.get(id)[Number(row.din_instante.slice(11, 13))] += Number(row[field])
  }
  return plants
}

async function plantDay() {
  const date = dayAfter(DATE, -1)
  const month = date.slice(0, 7).replace('-', '_')
  const [availability, generation, hydrology, reservoirs] = await Promise.all([
    text(`availability-${DATE}.csv`, `${ONS}disponibilidade_usina_ho/DISPONIBILIDADE_USINA_${month}.csv`),
    text(`generation-${DATE}.csv`, `${ONS}geracao_usina_2_ho/GERACAO_USINA-2_${month}.csv`),
    text(`hydrology-${DATE}.csv`, `${ONS}dados_hidrologicos_di/DADOS_HIDROLOGICOS_RES_${date.slice(0, 4)}.csv`),
    text('reservoirs.csv', `${ONS}reservatorio/RESERVATORIOS.csv`),
  ]).then((files) => files.map(csv))
  const installed = hourly(availability, date, 'val_potenciainstalada')
  const available = hourly(availability, date, 'val_dispoperacional')
  const made = hourly(generation, date, 'val_geracao')
  const level = new Map(
    hydrology
      .filter((row) => row.din_instante === date && row.val_volumeutilcon !== '')
      .map((row) => [row.id_reservatorio, Number(row.val_volumeutilcon)]),
  )
  // Only dams that store water: a run-of-river one is always about full.
  const full = new Map(
    reservoirs
      .filter((row) => row.tip_reservatorio === 'RESERVATÓRIO COM USINA' && level.has(row.res_id))
      .map((row) => [number(row.ceg), level.get(row.res_id)]),
  )
  const last = HOURS - 1
  const known = new Set(table('plants.json').map(({ id }) => id))
  const ids = [...new Set([...installed.keys(), ...made.keys(), ...full.keys()])].filter((id) => known.has(id))
  const plants = ids.sort().map((id) => {
    const size = installed.get(id)?.[last]
    // A few plants make more than ONS lists as available, so what they made counts as available too.
    const offered = Math.max(available.get(id)?.[last] ?? 0, made.get(id)?.[last] ?? 0)
    const reservoir = full.get(id)
    return {
      id,
      installed: size ? Math.round(size) : null,
      out: size ? Math.max(0, Math.round(size - offered)) : null,
      reservoir: reservoir >= 0 && reservoir <= 105 ? Math.min(100, Math.round(reservoir)) : null,
      output: made.get(id)?.every((mw) => mw !== null) ? made.get(id).map((mw) => Math.round(mw)) : null,
    }
  })
  return { date, plants }
}

const KM_LAT = 110.57
const KM_LNG = 111.32
/** Kilometres from a point to a segment, on a plane laid at the point, and how far along the segment that is. */
function kmToSegment([x, y], a, b) {
  const kx = KM_LNG * Math.cos((y * Math.PI) / 180)
  const [ax, ay, bx, by] = [(a[0] - x) * kx, (a[1] - y) * KM_LAT, (b[0] - x) * kx, (b[1] - y) * KM_LAT]
  const [ux, uy] = [bx - ax, by - ay]
  const length = ux * ux + uy * uy
  const t = length ? Math.max(0, Math.min(1, -(ax * ux + ay * uy) / length)) : 0
  return { km: Math.hypot(ax + t * ux, ay + t * uy), along: t * Math.sqrt(length), length: Math.sqrt(length) }
}

/** Every line within `reach` km of a point, with its distance and where along the line (0 to 1); the lines' pieces are kept by quarter-degree cell. */
function lineFinder(lines, reach) {
  const CELL = 0.25
  const cells = new Map()
  const unpack = (packed) => {
    let x = 0
    let y = 0
    return Array.from({ length: packed.length / 2 }, (_, i) => [
      (x += packed[2 * i]) / 10_000,
      (y += packed[2 * i + 1]) / 10_000,
    ])
  }
  const at = (value) => Math.floor(value / CELL)
  const lengths = lines.map(() => 0)
  lines.forEach(({ path }, line) => {
    for (const points of path.map(unpack))
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]]
        const start = lengths[line]
        lengths[line] += kmToSegment(a, a, b).length
        for (let x = at(Math.min(a[0], b[0])) - 1; x <= at(Math.max(a[0], b[0])) + 1; x++)
          for (let y = at(Math.min(a[1], b[1])) - 1; y <= at(Math.max(a[1], b[1])) + 1; y++) {
            const key = `${x},${y}`
            if (!cells.has(key)) cells.set(key, [])
            cells.get(key).push([line, a, b, start])
          }
      }
  })
  return (point) => {
    const near = new Map()
    for (const [line, a, b, start] of cells.get(`${at(point[0])},${at(point[1])}`) ?? []) {
      const { km, along } = kmToSegment(point, a, b)
      if (km <= reach && km < (near.get(line)?.km ?? Infinity))
        near.set(line, { km, at: (start + along) / lengths[line] })
    }
    return near
  }
}

const NEAR_KM = 2
/** These place a fire within about a kilometre. The weather satellites see it to several, so they name no line. */
const SHARP = /^(NOAA|NPP|AQUA|TERRA)/
/** Detections closer than this, in degrees, are drawn as one mark. */
const PLACE = 0.02

async function fires() {
  // INPE's files are days in UTC; Brasília's day ends three hours into the next one.
  const files = await Promise.all(
    [DATE, dayAfter(DATE, 1)].map((day) =>
      text(`fires-${day}-for-${DATE}.csv`, `${INPE}${day.replaceAll('-', '')}.csv`),
    ),
  )
  const seen = files
    .flatMap((file) => csv(file.replaceAll(',', ';')))
    .map((row) => ({ ...row, time: new Date(Date.parse(row.data_hora_gmt.replace(' ', 'T') + 'Z') - SAO_PAULO) }))
    .filter(({ time }) => time.toISOString().startsWith(DATE))
  const find = lineFinder(table('lines.json'), NEAR_KM)
  /** For each line, where along it each place with fire is, in ten-thousandths, and the detections there. */
  const byLine = new Map()
  const places = Map.groupBy(seen, ({ lon, lat }) => `${Math.round(lon / PLACE)},${Math.round(lat / PLACE)}`)
  const mean = (rows, key) => rows.reduce((sum, row) => sum + Number(row[key]), 0) / rows.length
  const records = [...places.values()].map((rows) => {
    const at = packPoint([mean(rows, 'lon'), mean(rows, 'lat')])
    const here = new Map()
    let line = null
    let km = null
    for (const row of rows) {
      if (!SHARP.test(row.satelite)) continue
      for (const [index, near] of find([Number(row.lon), Number(row.lat)])) {
        const known = here.get(index)
        if (known) known[1] += 1
        else here.set(index, [Math.round(near.at * 10_000), 1])
        if (km === null || near.km < km) [line, km] = [index, near.km]
      }
    }
    for (const [index, mark] of here) byLine.set(index, [...(byLine.get(index) ?? []), mark])
    const minutes = rows.map(({ time }) => time.getUTCHours() * 60 + time.getUTCMinutes())
    return {
      at, count: rows.length,
      first: Math.min(...minutes), last: Math.max(...minutes),
      town: rows[0].municipio, state: rows[0].estado, line, km: km === null ? null : Math.round(km * 10) / 10,
    } // prettier-ignore
  })
  records.sort((a, b) => b.count - a.count || a.at[0] - b.at[0])
  write('fires.json', packTable(['at', 'count', 'first', 'last', 'town', 'state', 'line', 'km'], records))
  const latest = seen.reduce((max, { time }) => Math.max(max, time.getTime()), 0)
  console.log(`  ${seen.length} detections in ${records.length} places, the last at ${new Date(latest).toISOString()}`)
  return {
    detections: seen.length,
    places: records.length,
    /** The lines' places in lines.json with the detections near each and where along it they were, most first. */
    lines: [...byLine]
      .map(([index, marks]) => [
        index,
        marks.reduce((sum, [, count]) => sum + count, 0),
        marks.sort((a, b) => a[0] - b[0]),
      ])
      .sort((a, b) => b[1] - a[1] || a[0] - b[0]),
  }
}

const [{ date, plants }, fire] = await Promise.all([plantDay(), fires()])
write('conditions.json', {
  date: DATE,
  plantDate: date,
  plants: packTable(['id', 'installed', 'out', 'reservoir', 'output'], plants),
  fires: fire,
})
const out = plants.filter((plant) => plant.out >= 100)
console.log(
  `  ${plants.length} plants; 100 MW or more out at ${out.length}; reservoirs ${plants.filter((plant) => plant.reservoir !== null).length}`,
)
