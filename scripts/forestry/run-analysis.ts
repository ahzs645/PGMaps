/**
 * Runs `/dev/forestry/visual-quality`'s sightline analysis off the page, in Node (`analysis-runner/runner.ts`): the
 * same `runAnalysisJob` the analysis worker runs, printing the figures step 3's Results panel shows.
 *
 *   npm run visuals:run-analysis -- <file> [--json] [--archive=<out.zip>] [--cache=<dir>] [--no-cache]
 *
 * <file> is a Saved views file (`pgmaps-driving-preview`), a project (`.pgvq.zip` or its JSON), a bare scene, or a
 * sightline archive (`pgmaps-sightline-inputs-v1`), which is replayed from the inputs it holds, with no network, and
 * checked against the figures it recorded. --archive writes this run's own archive, which the page replays.
 * `npm run visuals:analysis-server` serves the same runs over HTTP.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { readRunFile, replayArchive, runScene } from './analysis-runner/runner.ts'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const file = args.find((a) => !a.startsWith('--'))
if (!file) {
  console.error(
    'Usage: run-analysis <saved views | project | scene | sightline archive> [--json] [--archive=<out.zip>]',
  )
  process.exit(2)
}
const read = await readRunFile(new Uint8Array(readFileSync(file)))
if ('archive' in read) {
  const out = await replayArchive(read.archive)
  if (flag('json')) console.log(JSON.stringify({ file, ...out }, null, 2))
  else {
    console.log(`Replayed ${file}: ${out.matchesRecorded ? 'matches' : 'DIFFERS FROM'} the figures it recorded`)
    for (const m of out.mismatches ?? []) console.log(`  ${m}`)
    console.log(`  state ${out.state}; result sha256 ${out.resultSha256.slice(0, 16)}; ${out.ms} ms`)
  }
  process.exit(out.matchesRecorded ? 0 : 1)
}
const { archiveBytes, ...out } = await runScene(read.scene, {
  cacheDir: flag('no-cache') ? null : (option('cache') ?? 'tmp/run-analysis-cache'),
  archive: !!option('archive'),
})
if (archiveBytes) writeFileSync(option('archive')!, archiveBytes)
if (flag('json')) console.log(JSON.stringify({ file, ...out }, null, 2))
else {
  console.log(`${out.scene ?? file}: ${out.stations} station(s), ${out.sightlines.toLocaleString('en-CA')} sightlines`)
  console.log(
    `  terrain ${out.tiles.total} tiles (${out.tiles.fromCache} cached, ${out.tiles.missing} missing) ${out.ms.terrain} ms; ` +
      `VRI ${((out.provenance.vegetation.bytes ?? 0) / 1e6).toFixed(2)} MB ${out.ms.vegetation} ms; total ${out.ms.total} ms`,
  )
  console.log(`  run ${out.state}${out.gaps.length ? `: ${out.gaps[0]}` : ''}`)
  for (const row of out.rows)
    console.log(`  ${row.label} (${row.qualifier ?? ''}): ${row.value}${row.note ? `\n      ${row.note}` : ''}`)
  console.log(
    `  input sha256 ${out.provenance.inputSha256.slice(0, 16)}, result sha256 ${out.provenance.resultSha256.slice(0, 16)}`,
  )
  if (archiveBytes) console.log(`  wrote ${option('archive')}`)
}
