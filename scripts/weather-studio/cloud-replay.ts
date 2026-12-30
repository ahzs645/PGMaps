/**
 * Rebuild the two app-owned 2024 GOES case studies outside the site build.
 * Fetch NOAA source objects or supply an existing directory containing the
 * original filenames. Neither forecasts nor rendered tiles are used here.
 *
 *   npx tsx scripts/weather-studio/cloud-replay.ts [netcdf-folder]
 */
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { format } from 'prettier'
import { Dataset, File, ready } from 'h5wasm/node'
import { readClouds } from '../../src/pages/dev-weather-studio/imagery/readClouds'
import {
  catalogue,
  cropGrid,
  nominalScan,
  type SatelliteBounds,
  type SatelliteSource,
} from '../../src/pages/dev-weather-studio/imagery/satelliteGrid'

// Keep the original acquisition provenance stable across rebuilds.
interface Archive {
  name: string
  description: string
  source: SatelliteSource
  bounds: SatelliteBounds
  hour: number
  scans: { filename: string; retrievedAt: string; sha256: string }[]
}

const archives: Archive[] = [
  {
    name: 'pacific',
    description: 'November 2024 Pacific cyclone offshore British Columbia',
    source: 'goes',
    bounds: [-146, 37, -112, 57],
    hour: Date.UTC(2024, 10, 20),
    scans: [
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G18_s20243250000216_e20243250009524_c20243250011583.nc',
        retrievedAt: '2026-12-29T19:59:57Z',
        sha256: 'd69505e2aee2940ce9d4a8e087af175b9b3263badf9fec375d3a54672d52406a',
      },
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G18_s20243250010216_e20243250019524_c20243250021569.nc',
        retrievedAt: '2026-12-29T20:07:57Z',
        sha256: 'f0353af0525defbadcebbe3fb268994c261221b26c6ba6f4a204833075e790d1',
      },
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G18_s20243250020216_e20243250029524_c20243250031555.nc',
        retrievedAt: '2026-12-29T20:08:11Z',
        sha256: '476a7b37e6fecf821b8c1730e09882e257bd6f6f17a73b24a65d00f5b0be72a7',
      },
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G18_s20243250030216_e20243250039524_c20243250041542.nc',
        retrievedAt: '2026-12-29T20:08:12Z',
        sha256: '81e25487331376ebf010e9f68e25acb1124b89a3b13e40ed6d7aaa192e76027b',
      },
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G18_s20243250040216_e20243250049524_c20243250051541.nc',
        retrievedAt: '2026-12-29T20:08:13Z',
        sha256: '17490dedb18b4ecc21bcb37b0d0d5b31095f3ab907efa2381957898599127c22',
      },
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G18_s20243250050216_e20243250059524_c20243250101525.nc',
        retrievedAt: '2026-12-29T20:08:15Z',
        sha256: '9ded254b135bdeea44cff5ed91c56bb5f396b9e4339acd19f3895d33e7b0a00b',
      },
    ],
  },
  {
    name: 'milton',
    description: 'October 2024 Hurricane Milton approaching Florida',
    source: 'goes-east',
    bounds: [-94, 18, -75, 34],
    hour: Date.UTC(2024, 9, 9, 19),
    scans: [
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G16_s20242831910206_e20242831919514_c20242831923103.nc',
        retrievedAt: '2026-12-29T19:54:19Z',
        sha256: 'f1a1ca809a687dd7285824515b82628212926ee1b8afbeb3dd19e00ec0ec8deb',
      },
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G16_s20242831920206_e20242831929514_c20242831933001.nc',
        retrievedAt: '2026-12-29T20:08:17Z',
        sha256: '5ab6599775b4139ae2bfe33e19d43d8ac8b8845c00fcbb054f03c5f2623a6f02',
      },
      {
        filename: 'OR_ABI-L2-ACHAF-M6_G16_s20242831930206_e20242831939514_c20242831943024.nc',
        retrievedAt: '2026-12-29T20:08:19Z',
        sha256: 'd64572df6aae207fa20debfb36be95117858df55bb6c83d6fad36057d4eed79c',
      },
    ],
  },
]
const replays = new URL('../../vendor/bcdatamapper/datascrapers/weather-replays/output/', import.meta.url)
const folder = new URL('../../src/pages/dev-weather-studio/imagery/', import.meta.url)
const local = process.argv[2]
const directory = local ? resolve(local) : await mkdtemp(join(tmpdir(), 'pgmaps-goes-'))
await ready

for (const { name, description, source, bounds, hour, scans } of archives) {
  const { host, prefix, site } = catalogue(source, hour)
  const frames = []
  const packed = []
  for (const scan of scans) {
    const path = join(directory, scan.filename)
    const sourceUrl = host + prefix + scan.filename
    if (!local) {
      const response = await fetch(sourceUrl)
      if (!response.ok) throw new Error(scan.filename + ' returned HTTP ' + response.status)
      await writeFile(path, new Uint8Array(await response.arrayBuffer()))
    }
    try {
      const hash = createHash('sha256')
        .update(await readFile(path))
        .digest('hex')
      if (hash !== scan.sha256) throw new Error('Unexpected source bytes for ' + scan.filename)
      const file = new File(path, 'r')
      try {
        if (file.attrs.dataset_name?.value !== scan.filename) throw new Error('Unexpected netCDF source name.')
        const decoded = readClouds(file, Dataset)
        const time = nominalScan(Date.parse(decoded.startTime))
        const { heights, ...grid } = cropGrid({ time, bounds, source, sourceUrl, site }, decoded)
        // Preserve every float32 sample and NaN mask from the live projection.
        const bytes = Buffer.alloc(heights.byteLength)
        heights.forEach((value, index) => bytes.writeFloatLE(value, index * 4))
        packed.push(bytes)
        frames.push({
          ...grid,
          retrievedAt: scan.retrievedAt,
          sha256: scan.sha256,
          validSamples: heights.filter(Number.isFinite).length,
        })
      } finally {
        file.close()
      }
    } finally {
      if (!local) await unlink(path)
    }
  }
  const archive = gzipSync(Buffer.concat(packed), { level: 9 })
  const manifest = {
    product: 'NOAA ' + site + ' ABI L2 Cloud Top Height (ABI-L2-ACHAF)',
    description,
    method:
      'Nearest fixed-grid cell, good retrievals only (DQF = 0). Native resolution 10 km at nadir. No parallax correction.',
    encoding: 'Gzip, little-endian float32 geopotential metres ASL, south row first. NaN denotes no valid retrieval.',
    frames,
  }
  await writeFile(new URL(name + '-clouds.bin', replays), archive)
  await writeFile(
    new URL(name + '-clouds.json', folder),
    await format(JSON.stringify(manifest), { parser: 'json', printWidth: 120 }),
  )
  console.log(site, frames.length, 'scans', archive.byteLength, 'bytes')
}
if (!local) await rmdir(directory)
