/**
 * Reflectivity colour tables from wxtools.org, the library radar apps share (CanadaWx links to it).
 * WxTools states no licence for its tables, so none is copied into PG Maps: the browser reads the
 * chosen file from wxtools.org (which allows it: `Access-Control-Allow-Origin: *`) and the page
 * names its author and links its page. A person can also open a `.pal` file of their own.
 * Checked 14 December 2026.
 */

export const WXTOOLS_SITE = 'https://www.wxtools.org'

export interface WxtoolsTable {
  id: string
  name: string
  /** The `.pal` file. */
  file: string
  /** Its page on wxtools.org, for the credit. */
  page: string
}

export const WXTOOLS_TABLES: readonly WxtoolsTable[] = [
  { id: 'bens-br', name: "Ben's BR", file: '/files/reflectivity/Base-Reflectivity.pal', page: '/reflectivity/bens-br' },
  {
    id: 'gr2analyst',
    name: 'GR2Analyst',
    file: '/files/reflectivity/GR2Analyst.pal',
    page: '/reflectivity/gr2analyst',
  },
  {
    id: 'classic-grlevelx',
    name: 'Classic GRLevelX',
    file: '/files/reflectivity/ClassicGRLevelXPalette.pal',
    page: '/reflectivity/classic-grlevelx',
  },
  { id: 'awips', name: 'AWIPS', file: '/files/reflectivity/AWIPS.pal', page: '/reflectivity/awips' },
  {
    id: 'nws-chicago',
    name: 'NWS Chicago',
    file: '/files/reflectivity/NWS-Chicago.pal',
    page: '/reflectivity/nws-chicago',
  },
  { id: 'dark-z', name: 'Dark Z', file: '/files/reflectivity/Dark-Z.pal', page: '/reflectivity/dark-z' },
]

export const wxtoolsUrl = (path: string) => `${WXTOOLS_SITE}${path}`

/** Every file is a few kilobytes; WxTools takes contributions up to 64 KB, so anything larger is not a table. */
export const MAX_TABLE_BYTES = 64 * 1024
