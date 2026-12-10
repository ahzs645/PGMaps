import type { LegalParcel, ParcelRecord } from './parcelRecords'
import type { BylawLink } from './sources'

const council = (document: number, page: number) =>
  `https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=${document}#page=${page}`
const parcelLayer = 'https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Cadastre/FeatureServer/6'

function cityParcels(pids: string[]): BylawLink {
  const query = new URLSearchParams({
    where: `ParcelID IN (${pids.map((pid) => "'" + pid + "'").join(',')})`,
    outFields: 'ParcelID,LotID,DistrictLotID,LegalPlanID,CivicAddress',
    returnGeometry: 'false',
    f: 'pjson',
  })
  return { url: `${parcelLayer}/query?${query}`, label: 'Current City parcel records' }
}

const glendale = ['032592493', '032592507']
const vista = ['032689314', '032399481', '032689284', '032689292', '032689306', '014215446']
const weisbrod = ['011689684']

interface ParcelLineage {
  amendment: string
  current: string[]
  earlier: string
  finding: string
  sources: BylawLink[]
  earlierLegal?: LegalParcel
}

export function parcelLineage(pid: string | null): ParcelLineage | undefined {
  if (!pid) return undefined
  if (glendale.includes(pid)) {
    return {
      amendment: '9436',
      current: glendale,
      earlier: 'Lot 8 · District Lot 2433 · Plan 16589',
      earlierLegal: { lot: '8', districtLot: '2433', plan: '16589' },
      finding:
        'Subdivision SD100818 identifies the original lot. The adopted map’s split matches the two current lots on Plan EPP143235. The text of Bylaw 9436 says District Lot 243 and needs review.',
      sources: [{ label: 'Bylaw 9436 · adopted exhibit', url: council(28441, 3) }, cityParcels(glendale)],
    }
  }
  if (vista.includes(pid) || pid === '005287391') {
    return {
      amendment: '9446',
      current: vista,
      earlier: 'Part of Lot 1 · District Lot 1605 · Plan 30863',
      earlierLegal: { lot: '1', districtLot: '1605', plan: '30863' },
      finding:
        'City subdivision SD100799 names the original lot. The amended area intersects these current City polygons. PID 005-287-391 still carries the old description and its current outline misses the amended area. Confirm parcel succession from registered plans.',
      sources: [
        { label: 'Bylaw 9446 · adopted exhibit', url: council(33461, 3) },
        cityParcels(['005287391', ...vista]),
      ],
    }
  }
  if (weisbrod.includes(pid)) {
    return {
      amendment: '9435',
      current: weisbrod,
      earlier: 'Lot 2 · District Lot 2433 · Plan 16774',
      finding:
        'The original whole-lot exhibit matches the current legal description. The City parcel lists 4054 and 4076 Weisbrod Road. The adopted RM2 area still needs review against the RT1 GIS.',
      sources: [{ label: 'Bylaw 9435 · adopted exhibit', url: council(24287, 3) }, cityParcels(weisbrod)],
    }
  }
}

export function parcelRecordConflict(
  pid: string | null,
  record: ParcelRecord,
): { detail: string; source: BylawLink } | null {
  if (
    pid === '005235847' &&
    record.kind === 'planning' &&
    record.id === 'RZ100860' &&
    record.status === 'IN-PROGRESS'
  ) {
    return {
      detail:
        'Application status conflict. The planning feed lists this rezoning as in progress. Council minutes record final adoption of Bylaw 9591 on May 25, 2026.',
      source: { label: 'Council adoption of Bylaw 9591', url: council(37910, 7) },
    }
  }
  if (pid === '011689684' && record.kind === 'permit' && record.id === 'DD001266') {
    return {
      detail:
        'Later demolition permit. Its completion adds to the building and use chronology. The adopted RM2 and mapped RT1 discrepancy remains under review.',
      source: { label: 'Bylaw 9435 · adopted exhibit', url: council(24287, 3) },
    }
  }
  return null
}
