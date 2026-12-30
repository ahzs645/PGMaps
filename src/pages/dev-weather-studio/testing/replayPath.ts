import { join } from 'node:path'

const OUTPUT = '../../../../vendor/bcdatamapper/datascrapers/weather-replays/output'

/** Where a test finds a replay archive on disk: in the submodule that publishes it. */
export const replayPath = (name: string) => join(import.meta.dirname, OUTPUT, name)
