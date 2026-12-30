import type { Document } from 'document-kit'
import { heading, p, REPORT_THEME, t, table } from '@/lib/documentKit/blocks'
import { bareWords, landOf, landWords, parcelName, planWords, type Dig } from './land'
import { clock, formatReading, type TwinCondition, type TwinSite } from './model'
import { reading } from './models'
import type { Paper } from './paper'
import { localDayOf } from '@/lib/localDay'

export interface Notice {
  title: string
  to: string
  clauses: { heading: string; text: string }[]
  /** Where the facts are from, beyond the condition's own sources. */
  sources?: string[]
  /** A sheet for whoever reviews the letter. It is a file of its own, so it cannot go out with it. */
  enclosure?: { title: string; text: string; rows: string[][] }
}
/** What a person still has to fill in, as it stands in the letter. */
export const blanksOf = (notice: Notice): string[] =>
  [notice.to, ...notice.clauses.map((clause) => clause.text)].flatMap((text) => text.match(/\[[^\]]+\]/g) ?? [])

/** The words of the letter. Facts come from the condition; blanks stay blank for a person to fill. */
export function draftNotice(condition: TwinCondition, site: TwinSite, assetName: string, dig?: Dig): Notice {
  const now = formatReading(condition, reading(condition.series, 0))
  const date = clock(site, 0, 'date')
  const facts = `On ${date} the ${condition.readingOf} read ${now} at ${condition.place}.`
  if (condition.kind === 'digging') {
    const lots = dig ? [...landOf(dig).private, ...landOf(dig).public] : []
    const company = dig?.company ?? 'the pipeline company'
    const pipe = dig ? `${dig.company}'s ${dig.pipeline} gas pipeline` : assetName
    return {
      title: 'Notice to stop work near a pipeline',
      to: 'The party carrying out the work [name to be confirmed]',
      clauses: [
        {
          heading: 'Right-of-way',
          text: `${pipe} near ${condition.place.split(', near ')[1] ?? condition.place} is drawn inside ${dig && planWords(dig) ? `statutory right-of-way ${planWords(dig)} of the ${dig.stretchM.toLocaleString('en-CA')} m the report could be about` : 'a statutory right-of-way [plan number to be added]'}. [Registration number and holder to be confirmed on the title.]`,
        },
        {
          heading: 'Facts',
          text: dig
            ? `Report ${dig.id}, submitted ${dig.submitted}: ${dig.work.charAt(0).toLowerCase()}${dig.work.slice(1)}, ${dig.distanceM} m from the pipe and ${dig.depthM} m deep. Written consent from ${company}: ${dig.consent.toLowerCase()}. Locate request: ${dig.locate.toLowerCase()}. The position in the report is good to about 1 km.`
            : `${condition.about} The position in the report is good to about 1 km.`,
        },
        {
          heading: 'Risk',
          text: 'Digging near a pipeline that has not been located can break it. A break can injure people, start a fire and release product into the ground and water.',
        },
        {
          heading: 'What you must do',
          text: `Stop all digging within 30 m of the pipeline now. Do not backfill until ${company} has seen the cut. Before any further work, request a locate through BC 1 Call and ${dig?.consent === 'Yes' ? `keep to every condition of the written consent ${company} gave` : `get written consent from ${company} for that work`}. Reply by [date] to [name and telephone].`,
        },
        {
          heading: 'Law',
          text: 'Canadian Energy Regulator Act and the Pipeline Damage Prevention Regulations: a ground disturbance within 30 m of a pipeline needs a locate and written consent first. [Section to be confirmed by counsel.]',
        },
        {
          heading: 'Rights reserved',
          text: 'This notice does not waive any right or remedy. The Canada Energy Regulator will be told of the work and of your response.',
        },
      ],
      sources: ['ParcelMap BC'],
      ...(dig && {
        enclosure: {
          title: 'For legal only: whose land it could be',
          text: [
            `The position in report ${dig.id} is good to about 1 km, so the work could be on ${landWords(dig)} along the pipe. The report does not say which.`,
            bareWords(dig),
            'Owner names are not in the public parcel map. Search the title of each lot that has a PID; for the others, ask the Crown land office.',
          ]
            .filter(Boolean)
            .join(' '),
          rows: lots.map((lot) => [
            parcelName(lot).split(',')[0],
            lot.pid ?? 'none',
            lot.plan ?? 'none',
            `${lot.ha} ha`,
            lot.pipeM ? `${lot.pipeM} m` : 'beside it',
          ]),
        },
      }),
    }
  }
  const action = condition.actions.find((item) => item.kind === 'notice')
  return {
    title: action?.draft.title ?? 'Notice',
    to: condition.kind === 'clearance' ? 'The landholder [name to be confirmed]' : 'The system operator on duty',
    clauses: [
      { heading: 'Asset', text: `${assetName}, ${condition.place}.` },
      { heading: 'Facts', text: `${facts} ${condition.about}` },
      { heading: 'Risk', text: `${condition.impact.title}. ${condition.impact.text}` },
      {
        heading: 'Request',
        text: `${action?.draft.lines.join('. ') ?? 'Please confirm receipt'}. ${condition.recommendation.Operations}`,
      },
      { heading: 'Next word', text: 'A further notice follows when the reading changes level, or within 12 hours.' },
    ],
  }
}

export function noticeDocument(notice: Notice, condition: TwinCondition, site: TwinSite): Document {
  return {
    metadata: { title: notice.title },
    theme: REPORT_THEME,
    sections: [
      {
        body: [
          p([
            t('DRAFT FOR REVIEW. Made from public records in a demonstration; not sent to anyone.', { italic: true }),
          ]),
          heading(1, notice.title),
          p([t(`Date: ${clock(site, 0, 'date')}`)]),
          p([t(`To: ${notice.to}`)]),
          ...notice.clauses.flatMap((clause, i) => [heading(2, `${i + 1}. ${clause.heading}`), p([t(clause.text)])]),
          p([t('Signed: ______________________________')], { spacing: { before: 24 } }),
          p(
            [
              t(
                `Sources: ${[...condition.sources.map((source) => source.label), ...(notice.sources ?? [])].join('; ')}.`,
              ),
            ],
            {
              spacing: { before: 12 },
            },
          ),
        ],
      },
    ],
  }
}

/** The reviewer's own sheet. Never part of the letter's file. */
export function landDocument(sheet: NonNullable<Notice['enclosure']>): Document {
  return {
    metadata: { title: sheet.title },
    theme: REPORT_THEME,
    sections: [
      {
        body: [
          p([t('NOT FOR SENDING. Made from public records in a demonstration.', { italic: true })]),
          heading(1, sheet.title),
          p([t(sheet.text)]),
          ...(sheet.rows.length
            ? [table(['Land', 'PID', 'Plan', 'Size', 'Pipe inside'], sheet.rows, [28, 20, 20, 16, 16])]
            : []),
          p([t('Source: ParcelMap BC.')], { spacing: { before: 12 } }),
        ],
      },
    ],
  }
}

export async function noticePdf(
  notice: Notice,
  condition: TwinCondition,
  site: TwinSite,
  paper: Paper,
  part: 'letter' | 'legal' = 'letter',
): Promise<Blob> {
  const { kitDocumentPdf } = await import('@/branding/kitDocumentFiles')
  const { bytes } = await kitDocumentPdf(
    part === 'legal' && notice.enclosure ? landDocument(notice.enclosure) : noticeDocument(notice, condition, site),
    localDayOf(site.now),
    { dark: paper === 'dark' },
  )
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}
