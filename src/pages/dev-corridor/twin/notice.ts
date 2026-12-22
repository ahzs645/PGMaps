import type { Document } from 'document-kit'
import { heading, p, REPORT_THEME, t, table } from '@/lib/documentKit/blocks'
import { landOf, landWords, type Dig } from './land'
import { clock, formatReading, type TwinCondition, type TwinSite } from './model'
import { reading } from './models'

export interface Notice {
  title: string
  to: string
  clauses: { heading: string; text: string }[]
  /** A page that stays behind when the letter goes out. */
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
    const plan = dig && landOf(dig).plans[0]?.plan
    const lots = dig ? landOf(dig).private : []
    return {
      title: 'Notice to stop work near a pipeline',
      to: 'The party carrying out the work [name to be confirmed]',
      clauses: [
        {
          heading: 'Right-of-way',
          text: plan
            ? `Near ${condition.place.split(', near ')[1] ?? condition.place} the pipe is drawn inside the statutory right-of-way on plan ${plan}. [Registration number and holder to be confirmed on the title.]`
            : `${condition.place} is in a registered right-of-way of the pipeline company. [Registration number to be added.]`,
        },
        {
          heading: 'Facts',
          text: `${condition.about} ${condition.clues?.[0] ?? ''}. The position in the report is good to about 1 km.`,
        },
        {
          heading: 'Risk',
          text: 'Digging near a pipeline that has not been located can break it. A break can injure people, start a fire and release product into the ground and water.',
        },
        {
          heading: 'What you must do',
          text: 'Stop all digging within 30 m of the pipeline now. Do not backfill until the pipeline company has seen the cut. Before any further work, request a locate through BC 1 Call and hold the pipeline company’s written consent for that work. Reply by [date] to [name and telephone].',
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
      ...(dig && {
        enclosure: {
          title: 'For legal only: whose land it could be',
          text: `The report's position is good to about 1 km, so the work could be on ${landWords(dig)} along the pipe. The report does not say which. Owner names are not in the public parcel map: search each title by its PID.`,
          rows: lots.map((lot) => [lot.pid ?? 'none', lot.plan ?? 'none', `${lot.ha} ha`, `${lot.pipeM} m`]),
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
          p([t(`Sources: ${condition.sources.map((source) => source.label).join('; ')}.`)], {
            spacing: { before: 12 },
          }),
        ],
      },
      ...(notice.enclosure
        ? [
            {
              body: [
                heading(1, notice.enclosure.title),
                p([t(notice.enclosure.text)]),
                ...(notice.enclosure.rows.length
                  ? [table(['PID', 'Plan', 'Size', 'Pipe inside'], notice.enclosure.rows, [30, 30, 20, 20])]
                  : []),
              ],
            },
          ]
        : []),
    ],
  }
}

export async function noticePdf(notice: Notice, condition: TwinCondition, site: TwinSite): Promise<Blob> {
  const { kitDocumentPdf } = await import('@/branding/kitDocumentFiles')
  const { bytes } = await kitDocumentPdf(
    noticeDocument(notice, condition, site),
    new Date(site.now).toISOString().slice(0, 10),
  )
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}
