import { groundLayer } from '@/lib/legal/groundInstruments'
import type { PitCheck, PitCheckContext } from './types'

const alr = groundLayer('alr')!
const act = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02036_01'
const regulation = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/30_2019'

export function alrCheck({ part, date, read }: PitCheckContext): PitCheck {
  const pit = part === 'pit'
  const result = read?.instruments.find((row) => row.instrument === alr.id)
  const check: PitCheck = {
    id: 'alr-soil',
    title: pit ? 'Agricultural Land Reserve · gravel removal' : 'Agricultural Land Reserve · road and fill',
    status: 'unknown',
    detail: '',
    sources: [
      { label: 'BC Agricultural Land Reserve boundaries', url: alr.catalogue },
      { label: 'Agricultural Land Commission Act, ss. 20 and 20.3', url: act + '#section20' },
      {
        label: pit ? 'ALR Use Regulation, ss. 20, 26 and 35' : 'ALR Use Regulation, ss. 18, 35 and 36',
        url: regulation + (pit ? '#section26' : '#section18'),
      },
      {
        label: 'Agricultural Land Commission · soil or fill use and notice of intent',
        url: 'https://www.alc.gov.bc.ca/use-of-alr-land/soil-or-fill-use-notice-of-intent/',
      },
      ...(pit
        ? [
            {
              label: 'Agricultural Land Commission · August 2026 aggregate extraction guidance',
              url: 'https://www.alc.gov.bc.ca/app/uploads/sites/763/2026/08/NOI-Aggregate-Extraction-Guideline.pdf',
            },
          ]
        : []),
    ],
    record: {
      id: 'alr-status',
      request: `Agricultural Land Commission boundary or land-status confirmation for the footprint on ${date}`,
    },
  }
  const complete = result?.status === 'read'
  if (!result || result.status === 'failed')
    return {
      ...check,
      detail: 'Check the provincial ALR boundary across the whole footprint. The map lookup is outstanding.',
    }

  const boundary = result.slivers ?? []
  if (!result.features.length) {
    if (boundary.length) {
      const touches = boundary.map((row) => `${row.id} (${row.overlapM2} m²)`).join(', ')
      return {
        ...check,
        detail: `Small boundary overlaps require a survey or Commission boundary confirmation. Mapped boundary overlaps include ${touches}.${complete ? '' : ' The lookup is partial.'}`,
      }
    }
    if (!complete)
      return {
        ...check,
        detail: 'The ALR lookup is partial. Check the whole footprint before interpreting the empty result.',
      }
    if (date !== read?.readOn)
      return {
        ...check,
        detail: `The boundary layer read on ${read?.readOn} shows no overlap. Obtain ALR status on ${date} from the Commission.`,
      }
    return {
      ...check,
      status: 'not-triggered',
      detail: `No ALR polygon intersected this footprint in the completed provincial boundary lookup on ${date}.`,
      record: undefined,
    }
  }

  const overlaps = result.features.map((row) => row.id).join(', ')
  const condition = pit
    ? 'Section 26 requires less than 500 m³ total removed from each parcel, prompt rehabilitation to good agricultural practice after extraction or each stage, and salvage and storage of cultivable soil on the parcel. Check local prohibitions and the soil or fill requirements. The Commission generally asks for a soil or fill application for a new gravel operation.'
    : 'Compare the road work and existing right of way with s. 18. Check the separate soil removal and fill requirements in ss. 35 and 36 for excavation, imported material and road construction.'
  return {
    ...check,
    status: 'review',
    detail: `Mapped ALR overlaps include ${overlaps}.${complete ? '' : ' The lookup is partial.'}${date === read?.readOn ? '' : ` Confirm the boundary effective on ${date}.`} ${condition}`,
    record: {
      id: 'alr-decision',
      request: `ALC file, decision, conditions and site plan covering the ${pit ? 'pit' : 'road corridor'}, or the applicable permitted-use provision with evidence of each limit. Include any soil or fill notice, its disposition and the basis for proceeding on ${date}.`,
    },
  }
}
