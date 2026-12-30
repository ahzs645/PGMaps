import { withBase } from '@/lib/dataUrl'

/**
 * The bundled scenes' archives are served from the bcdatamapper data site
 * (docs/data-hosts.md), so neither this repository nor its Pages build carries
 * them. `VITE_DATA_HOSTS_LOCAL=1` reads the submodule's copy instead.
 */
export const replayUrl = (file: string) => withBase('/data/weather-replays/' + file)
