#!/usr/bin/env node
/**
 * Builds the snapshot behind /dev/brazil-infrastructure (`public/data/brazil-infrastructure/`). See
 * docs/brazil-infrastructure.md for each source, its licence and what was left out on purpose.
 *
 *   node scripts/brazil-infrastructure/build.mjs [--date 2026-12-23] [--cache <dir>]
 *
 * Downloads go to the cache folder and are read from there on the next run. The line flows are published for one day
 * at a time, so `--date` has to be the day infraestruturabrasil.com.br shows now, unless its file is in the cache.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { packLine, packPoint, packTable } from './pack.mjs'

const run = promisify(execFile)
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at > 0 ? process.argv[at + 1] : fallback
}
const DATE = option('date', new Date().toISOString().slice(0, 10))
const CACHE = option('cache', join(tmpdir(), 'brazil-infrastructure'))
const OUT = new URL('../../public/data/brazil-infrastructure/', import.meta.url).pathname
const SLOTS = 48
const MISSING = -32768
mkdirSync(CACHE, { recursive: true })
mkdirSync(OUT, { recursive: true })

/** Downloaded with curl, which follows the machine's proxy; public hosts here drop connections, hence the retries. */
async function download(name, url, ...extra) {
  const file = join(CACHE, name)
  if (existsSync(file)) return file
  const part = file + '.part'
  await run('curl', ['-fsSL', '--retry', '6', '--retry-all-errors', '--retry-delay', '2', '-m', '240', '--compressed',
    '-A', 'open-map-data/1.0', '-o', part, ...extra, url]) // prettier-ignore
  renameSync(part, file)
  return file
}
const text = async (...args) => readFileSync(await download(...args), 'utf8')
const json = async (...args) => JSON.parse(await text(...args))

/** Semicolon-separated rows with optional quotes, as ANEEL and ONS publish them. */
function csv(source) {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/)
  const cells = (line) =>
    [...line.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;]*))/g)].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2]).trim())
  const head = cells(lines[0])
  return lines
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const row = cells(line)
      return Object.fromEntries(head.map((name, i) => [name, row[i]]))
    })
}
/** "1.400,50", ",00" and "1400" to a number. */
const decimal = (value) => (value ? Number(value.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) : 0)
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const inBrazil = ([lng, lat]) => lng > -74.5 && lng < -28 && lat > -34.5 && lat < 5.8
/** Registers in capitals ("USINA SÃO MARTINHO") as a title; short codes and roman numerals keep theirs. */
const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])
const titled = (value) =>
  value !== value.toUpperCase()
    ? value
    : value.toLowerCase().replace(/[\p{L}\d]+/gu, (word, at) => {
        if (at && SMALL.has(word)) return word
        if (/^(gnl|fpso|bp|fs|sa|ute|uhe|ii|iii|iv|vi|uisa|inpasa)$/.test(word)) return word.toUpperCase()
        return word[0].toUpperCase() + word.slice(1)
      })

const SITE = 'https://infraestruturabrasil.com.br/dados/'
const ONS = 'https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/'
const IBGE = 'https://servicodados.ibge.gov.br/api/'
const anp = (layer) =>
  `https://geomaps.anp.gov.br/geoserver/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=${layer}` +
  '&outputFormat=application/json&srsName=EPSG:4326'

const write = (name, value) => {
  const body = JSON.stringify(value)
  writeFileSync(join(OUT, name), body)
  console.log(name.padEnd(22), `${(body.length / 1024).toFixed(0)} KB`)
}

async function network() {
  const [lines, substations, distribution] = await Promise.all([
    json('linhas.geojson', SITE + 'linhas.geojson'),
    json('subestacoes.geojson', SITE + 'subestacoes.geojson'),
    json('distribuicao.geojson', SITE + 'distribuicao.geojson'),
  ])
  const flow = readFileSync(await download(`fluxo-${DATE}.bin`, SITE + 'fluxo.bin'))
  const rows = flow.length / 2 / SLOTS
  if (!Number.isInteger(rows)) throw new Error('fluxo.bin is not whole rows of 48 half-hours')
  if (lines.features.some(({ properties }) => properties.o >= rows)) throw new Error('A line points past fluxo.bin')
  writeFileSync(join(OUT, 'flow.bin'), flow)
  const geometry = ({ type, coordinates }) => (type === 'LineString' ? [coordinates] : coordinates).map(packLine)
  write(
    'lines.json',
    packTable(
      ['name', 'kv', 'km', 'row', 'mva', 'path'],
      lines.features.map(({ properties: p, geometry: g }) => ({
        name: p.n.replace(/\s*\(\s*\)/g, ''), kv: p.kv, km: p.km, row: p.o, mva: p.cap, path: geometry(g),
      })), // prettier-ignore
    ),
  )
  write(
    'substations.json',
    packTable(
      ['name', 'kind', 'kv', 'mva', 'owner', 'town', 'uf', 'at'],
      substations.features.map(({ properties: p, geometry: g }) => ({
        name: p.n, kind: p.t, kv: p.kv, mva: p.mva || null, owner: p.dono, town: p.mun, uf: p.uf,
        at: packPoint(g.coordinates),
      })), // prettier-ignore
    ),
  )
  write(
    'distribution.json',
    packTable(
      ['name', 'kv', 'km', 'owner', 'path'],
      distribution.features.map(({ properties: p, geometry: g }) => ({
        name: p.n, kv: p.kv, km: p.km, owner: p.dono, path: geometry(g),
      })), // prettier-ignore
    ),
  )
  const km = (features) => Math.round(features.reduce((sum, { properties }) => sum + (properties.km || 0), 0))
  return {
    transmissionKm: km(lines.features),
    distributionKm: km(distribution.features),
    substations: substations.features.length,
    flowRows: rows,
    flowMissing: new Int16Array(flow.buffer, flow.byteOffset, rows * SLOTS).filter((mw) => mw === MISSING).length,
  }
}

const FUELS = {
  Hídrica: 'hydro',
  Eólica: 'wind',
  Solar: 'solar',
  Fóssil: 'fossil',
  Biomassa: 'biomass',
  Nuclear: 'nuclear',
}
const PHASES = { Operação: 0, Construção: 1, 'Construção não iniciada': 2 }

async function plants() {
  const siga = csv(
    await text(
      'siga.csv',
      'https://dadosabertos.aneel.gov.br/dataset/6d90b77c-c5f5-4d81-bdec-7bc619494bb9/resource/11ec447d-698d-4ab8-977f-b424d5deee6a/download/siga-empreendimentos-geracao.csv',
    ),
  )
  const skipped = {}
  const skip = (why) => void (skipped[why] = (skipped[why] ?? 0) + 1)
  const records = siga.flatMap((row) => {
    const fuel = FUELS[row.DscOrigemCombustivel]
    const phase = PHASES[row.DscFaseUsina]
    const kw = decimal(row.MdaPotenciaFiscalizadaKw) || decimal(row.MdaPotenciaOutorgadaKw)
    const at = [decimal(row.NumCoordEEmpreendimento), decimal(row.NumCoordNEmpreendimento)]
    if (!fuel) return (skip('fuel ' + row.DscOrigemCombustivel), [])
    if (phase === undefined) return (skip('phase ' + row.DscFaseUsina), [])
    if (kw < 75) return (skip('under 75 kW'), [])
    if (!at[0] || !at[1] || !inBrazil(at)) return (skip('no usable coordinate'), [])
    const owners = row.DscPropriRegimePariticipacao?.split(/,\s*(?=[\d.,]+% para)/)
      .map((part) => part.replace(/^[\d.,]+% para\s*/i, '').replace(/\s*\([A-Z-]+\)\s*$/, ''))
      .filter(Boolean)
    return {
      id: row.IdeNucleoCEG, name: row.NomEmpreendimento.replace(/\(\s+/g, '('), kind: row.SigTipoGeracao, fuel, phase, mw: round(kw / 1000, kw < 1000 ? 3 : 1),
      owner: owners?.length > 2 ? `${owners[0]} +${owners.length - 1}` : owners?.join(', ') || null,
      town: row.DscMuninicpios?.split(/,\s*(?=[^,]+ - [A-Z]{2})/)[0] || null, uf: row.SigUFPrincipal,
      start: row.DatEntradaOperacao || null, at: packPoint(at),
    } // prettier-ignore
  })
  // The register repeats a few plants line for line. Two different plants under one number would break their links.
  const plants = new Map()
  for (const record of records) {
    const known = plants.get(record.id)
    if (known && JSON.stringify(known) !== JSON.stringify(record)) throw new Error(`Two plants are ${record.id}`)
    if (known) skip('repeated in the register')
    plants.set(record.id, record)
  }
  const unique = [...plants.values()].sort((a, b) => b.mw - a.mw)
  write(
    'plants.json',
    packTable(['id', 'name', 'kind', 'fuel', 'phase', 'mw', 'owner', 'town', 'uf', 'start', 'at'], unique),
  )
  console.log('  plants left out:', skipped)
  return unique
}

/** The day's programme by source, MW, and the marginal cost for the Southeast, R$/MWh; both 48 half-hours. */
async function day() {
  const stamp = DATE.replaceAll('-', '_')
  const programme = csv(await text(`programme-${DATE}.csv`, `${ONS}programacao_diaria/PROGRAMACAO_DIARIA_${stamp}.csv`))
  const generation = Object.fromEntries(
    ['hydro', 'wind', 'solar', 'rooftop', 'nuclear', 'thermal'].map((source) => [source, new Array(SLOTS).fill(0)]),
  )
  const TYPES = { EÓLICA: 'wind', HIDRÁULICA: 'hydro', SOLAR: 'solar', TÉRMICA: 'thermal' }
  for (const row of programme) {
    const mw = Number(row.val_geracaoprogramada) || 0
    // Interchange with Argentina and Uruguay is listed as plants; Paraguay's half of Itaipu does feed Brazil.
    if (!mw || ['AR', 'UY'].includes(row.id_estado)) continue
    const source = /^MMGD/i.test(row.nom_usina)
      ? 'rooftop'
      : /^ANGRA \d/i.test(row.nom_usina)
        ? 'nuclear'
        : TYPES[row.tip_geracao]
    if (!source) throw new Error(`Unknown generation type ${row.tip_geracao}`)
    generation[source][Number(row.num_patamar) - 1] += mw
  }
  for (const series of Object.values(generation)) series.forEach((mw, i) => (series[i] = Math.round(mw)))
  const year = DATE.slice(0, 4)
  const cost = csv(await text(`cmo-${DATE}.csv`, `${ONS}cmo_tm/CMO_SEMIHORARIO_${year}.csv`))
    .filter((row) => row.id_subsistema === 'SE' && row.din_instante.startsWith(DATE))
    .sort((a, b) => a.din_instante.localeCompare(b.din_instante))
    .map((row) => round(Number(row.val_cmo), 2))
  if (cost.length !== SLOTS) throw new Error(`Expected 48 half-hours of marginal cost, got ${cost.length}`)
  return { generation, marginalCost: cost }
}

/**
 * Wikidata sites by class; closed and historic ones are left out by their end date, or by name where it has none.
 * Its operators are years behind (Guarulhos is still Infraero's there), so they are not read.
 */
const SITES = `
SELECT DISTINCT ?i ?iLabel ?kind ?at ?links WHERE {
  { VALUES (?c ?kind) { (wd:Q44782 "port") (wd:Q644371 "airport") (wd:Q820477 "mine") (wd:Q190928 "shipyard") } }
  UNION { VALUES (?label ?kind) { ("assembly plant"@en "vehicles") ("automobile factory"@en "vehicles") ("pulp mill"@en "pulp")
    ("steel mill"@en "steel") ("aluminium smelter"@en "aluminium") ("chemical plant"@en "chemicals") } ?c rdfs:label ?label }
  ?i wdt:P31 ?c ; wdt:P17 wd:Q155 ; wdt:P625 ?at ; wikibase:sitelinks ?links .
  FILTER NOT EXISTS { ?i wdt:P576|wdt:P3999|wdt:P582 [] }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "pt,pt-br,en". }
}`
const NOT_WORKING = /Passagem|Gongo Soco|Arsenal Real|Morro Velho|Serra Pelada|Montevideo/i
/** "Carajás Mine", "Brucutu (mina)" and "mina de Paracatu" as Portuguese names. */
const siteName = (label) =>
  label
    .replace(/^(.*?)( Gold)? mine$/i, 'Mina de $1')
    .replace(/^(.*) \(mina\)$/i, 'Mina de $1')
    .replace(/^./, (letter) => letter.toUpperCase())
const WIKIDATA_KINDS = {
  port: { sector: 'logistics', least: 5, most: 14 },
  airport: { sector: 'logistics', least: 24, most: 10 },
  mine: { sector: 'mining', least: 2, most: 29 },
  shipyard: { sector: 'industry', least: 1, most: 10 },
  vehicles: { sector: 'industry', least: 0, most: 10 },
  pulp: { sector: 'industry', least: 0, most: 10 },
  steel: { sector: 'industry', least: 0, most: 10 },
  aluminium: { sector: 'industry', least: 0, most: 10 },
  chemicals: { sector: 'industry', least: 0, most: 10 },
}

async function assets(plantRecords) {
  const large = plantRecords
    .filter((plant) => plant.phase === 0 && plant.mw >= 1000)
    .map(({ name, fuel, mw, owner, town, uf, at }) => ({
      sector: 'energy', kind: fuel, name, value: mw, unit: 'MW', owner, place: town ?? uf, at, source: 'ANEEL SIGA',
    })) // prettier-ignore
  const layer = async (name) => (await json(`anp-${name.split(':')[1]}.json`, anp(name))).features
  // One at a time: ANP's server fails when asked for several layers together.
  const refineries = await layer('geoanp:refinarias')
  const lng = await layer('geoanp:terminais_gnl')
  const petrochemical = await layer('geoanp:centrais_petroquimicas')
  const units = await layer('geoanp:unidade_de_producao')
  const ethanol = await layer('geoanp:usinas_de_etanol')
  const fields = await layer('sisroc:field_shp_geoanp')
  const place = (p) => (p.MUNICIPIO ? `${titled(p.MUNICIPIO)} - ${p.UF}` : null)
  const at = (feature) => packPoint(feature.geometry.coordinates)
  /** "BÚZIOS(31/12/2024), BÚZIOS_ECO(…)" to "Búzios": the fields served, without the excess-volume contracts. */
  const fieldsServed = (list) =>
    [...list.matchAll(/([^(,]+)\(/g)].map((m) => titled(m[1].trim())).filter((name) => !/_/.test(name)).slice(0, 2).join(', ') // prettier-ignore
  const oil = [
    ...refineries.map((f) => ({
      sector: 'oil', kind: 'refinery', name: titled(f.properties.NOME) + ` (${f.properties.SIGLA})`,
      value: f.properties.CAPAC_BPD, unit: 'bbl/d', owner: titled(f.properties.EMPRESA), place: place(f.properties), at: at(f),
    })),
    ...lng.map((f) => ({
      sector: 'oil', kind: 'lng', name: f.properties.NOME.replace('Regaseificacao', 'Regaseificação').replace('Sao', 'São')
        .replace('Baia', 'Baía').replace('Acu', 'Açu')
        .replace('PA - CELBA', 'do Pará, CELBA').replace(' -GNA', ', GNA').replace(/ -? ?(CELSE|TRBA|TRSP|TR-BGUA|TGS)$/, ', $1'),
      value: f.properties.CAPACIDADE, unit: 'M m³/d', owner: f.properties.RAZAO_SOCI,
      // The register gives the port's name where the municipality belongs.
      place: f.properties.MUNICIPIO === 'Acu' ? 'São João da Barra - RJ' : place(f.properties), at: at(f),
    })),
    ...units
      .filter(({ properties: p }) => {
        const dates = [...(p.DESC_ATENDIMENTOS ?? '').matchAll(/(\d\d)\/(\d\d)\/(\d{4})/g)].map((m) => `${m[3]}-${m[2]}-${m[1]}`)
        return p.QTD_PROCESSAMENTO_PETROLEO >= 180_000 && p.DESC_TIPO_UEP !== 'FIXA' && dates.some((date) => date <= DATE)
      })
      .map((f) => ({
        sector: 'oil', kind: 'platform', name: titled(f.properties.NOM_INSTALACAO.replace(/\s+/g, ' ')),
        value: f.properties.QTD_PROCESSAMENTO_PETROLEO, unit: 'bbl/d', owner: f.properties.NOM_FANTASIA,
        place: fieldsServed(f.properties.DESC_ATENDIMENTOS), at: at(f),
      })),
  ].map((asset) => ({ ...asset, source: 'ANP' })) // prettier-ignore
  const agro = ethanol
    .filter((f) => f.geometry)
    .map((f) => ({
      sector: 'agro', kind: 'ethanol', name: titled(f.properties.NOME_USINA.replace('IMPASA', 'INPASA')),
      value: Number(f.properties.CPH_M3_DIA || 0) + Number(f.properties.CPA_M3_DIA || 0), unit: 'm³/d',
      owner: titled(f.properties.EMPRESA), place: place(f.properties), at: at(f), source: 'ANP',
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 21) // prettier-ignore
  const petro = petrochemical.map((f) => ({
    sector: 'industry', kind: 'petrochemical', name: `Central petroquímica Braskem, ${titled(f.properties.MUNICIPIO)}`,
    owner: titled(f.properties.EMPRESA), place: place(f.properties), at: at(f), source: 'ANP',
  })) // prettier-ignore
  const query = join(CACHE, 'sites.rq')
  writeFileSync(query, SITES)
  const found = await json('wikidata-sites.json', 'https://query.wikidata.org/sparql', '-H',
    'Accept: application/sparql-results+json', '--data-urlencode', `query@${query}`) // prettier-ignore
  const byKind = Map.groupBy(found.results.bindings, (row) => row.kind.value)
  const wikidata = [...byKind].flatMap(([kind, rows]) => {
    const { sector, least, most } = WIKIDATA_KINDS[kind]
    const seen = new Set()
    return rows
      .filter(({ i, iLabel, links }) => {
        const label = iLabel.value
        if (seen.has(i.value) || /^Q\d+$/.test(label) || NOT_WORKING.test(label) || Number(links.value) < least) return false
        return seen.add(i.value)
      })
      .sort((a, b) => Number(b.links.value) - Number(a.links.value))
      .slice(0, most)
      .map((row) => ({
        sector, kind, name: siteName(row.iLabel.value), source: 'Wikidata',
        url: row.i.value.replace('http:', 'https:').replace('/entity/', '/wiki/'),
        at: packPoint(row.at.value.match(/-?[\d.]+/g).map(Number)),
      })) // prettier-ignore
  })
  const slug = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') // prettier-ignore
  const all = [...large, ...oil, ...wikidata, ...agro, ...petro].map((asset) => ({ id: slug(asset.name), ...asset }))
  const twice = all.filter(({ id }, i) => all.findIndex((other) => other.id === id) !== i)
  if (twice.length) throw new Error(`Two assets share an id: ${twice.map(({ id }) => id)}`)
  write(
    'assets.json',
    packTable(['id', 'sector', 'kind', 'name', 'value', 'unit', 'owner', 'place', 'source', 'url', 'at'], all),
  )
  // The large producing offshore fields, for context round the platforms.
  const offshore = fields.filter(
    ({ properties: p }) => p.Localizaca === 'Mar' && p.ETAPA === 'Produção' && p.AREA >= 100,
  )
  write(
    'fields.json',
    packTable(
      ['name', 'owner', 'basin', 'km2', 'rings'],
      offshore.map(({ properties: p, geometry: g }) => ({
        name: titled(p.NOM_CAMPO), owner: titled(p.OPERADOR_C), basin: p.NOM_BACIA, km2: Math.round(p.AREA),
        rings: (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((polygon) => polygon.map(packLine)),
      })), // prettier-ignore
    ),
  )
  return Object.fromEntries([...Map.groupBy(all, (a) => a.sector)].map(([sector, list]) => [sector, list.length]))
}

const DATA_CENTRES = `[out:json][timeout:90];area["ISO3166-1"="BR"][admin_level=2]->.br;
(nwr["telecom"="data_center"]["name"](area.br);nwr["building"="data_center"]["name"](area.br););out center tags;`
/** Tagged as data centres in OpenStreetMap but offices, exchanges, laboratories and access providers by name. */
const NOT_DATA_CENTRE =
  /laborat|central tele|central de internet|dirigentes|\bCDL\b|provedor|telecomunica|wireless|unidade técnica|fleetnet|sferanet|way internet|\bPOP\b|departamento|divisão de/i

async function dataCentres() {
  const query = join(CACHE, 'data-centres.ql')
  writeFileSync(query, DATA_CENTRES)
  const { elements } = await json('osm-data-centres.json', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    '--data-urlencode', `data@${query}`) // prettier-ignore
  const records = elements
    .filter(({ tags }) => tags.name && !NOT_DATA_CENTRE.test(tags.name))
    .map(({ type, id, tags, lat, lon, center }) => ({
      name: tags.name, owner: tags.operator ?? null, osm: `${type}/${id}`,
      at: packPoint([lon ?? center.lon, lat ?? center.lat]),
    })) // prettier-ignore
  // One record a building: a campus mapped as several of the same name within about 1 km is one place here.
  const sites = records.filter(
    (one, i) =>
      !records.slice(0, i).some((other) => other.name === one.name &&
        Math.hypot(other.at[0] - one.at[0], other.at[1] - one.at[1]) < 100),
  ) // prettier-ignore
  write('data-centres.json', packTable(['name', 'owner', 'osm', 'at'], sites))
  return sites.length
}

/** A place to fly to: the middle of the municipality's largest ring. */
function middle(geometry) {
  const rings = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map(([outer]) => outer)
  let best = [0, 0, 0]
  for (const ring of rings) {
    let area = 0
    let x = 0
    let y = 0
    for (let i = 1; i < ring.length; i++) {
      const cross = ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1]
      area += cross
      x += (ring[i - 1][0] + ring[i][0]) * cross
      y += (ring[i - 1][1] + ring[i][1]) * cross
    }
    if (Math.abs(area) > Math.abs(best[0])) best = [area, x / (3 * area), y / (3 * area)]
  }
  return best.slice(1)
}

async function places() {
  const [names, shapes, states] = await Promise.all([
    json('municipality-names.json', IBGE + 'v1/localidades/municipios?view=nivelado'),
    json('municipality-shapes.json', IBGE + 'v3/malhas/paises/BR?formato=application/vnd.geo%2Bjson&qualidade=minima&intrarregiao=municipio'),
    json('states.json', IBGE + 'v3/malhas/paises/BR?formato=application/vnd.geo%2Bjson&qualidade=intermediaria&intrarregiao=UF'),
  ]) // prettier-ignore
  const shape = new Map(shapes.features.map((feature) => [String(feature.properties.codarea), feature.geometry]))
  const records = names.flatMap((row) => {
    const geometry = shape.get(String(row['municipio-id']))
    return geometry
      ? { name: row['municipio-nome'], uf: row['UF-sigla'], at: packPoint(middle(geometry)) }
      : (console.warn('  no shape for', row['municipio-nome']), [])
  })
  write('municipalities.json', packTable(['name', 'uf', 'at'], records))
  const uf = new Map(names.map((row) => [String(row['UF-id']), row['UF-sigla']]))
  write(
    'states.json',
    packTable(
      ['uf', 'rings'],
      states.features.map(({ properties, geometry: g }) => ({
        uf: uf.get(String(properties.codarea)),
        rings: (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((polygon) => polygon.map(packLine)),
      })),
    ),
  )
}

const [grid, plantRecords, power, centres] = await Promise.all([network(), plants(), day(), dataCentres(), places()])
const sectors = await assets(plantRecords)
write('day.json', { date: DATE, ...power, counts: { ...grid, plants: plantRecords.length,
  operating: plantRecords.filter((plant) => plant.phase === 0).length, dataCentres: centres, sectors } }) // prettier-ignore
console.log(grid, sectors)
