import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { localDay } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { titleFileStem } from '@/lib/documentTitle'
import { sheetPngBlob } from '@/lib/mapSheet/sheetPng'
import { figureArtwork } from '@/lib/reportFigure'
import { scheduleFigure } from '../scheduleFigure'
import { diagramSize, overviewSvg } from '../overview'
import { planningDocument, reportFacts, type ReportInput, type ReportOptions } from '../report'

export interface ReportRequest extends ReportInput {
  options: ReportOptions
  brand: unknown
}

async function picture(svg: string) {
  const { width, height } = diagramSize(svg)
  const png = await sheetPngBlob(svg, width, height, 1)
  return { bytes: new Uint8Array(await png.arrayBuffer()), format: 'png' as const, width, height }
}

async function writeReport(input: ReportRequest, day: string) {
  const { options } = input
  const facts = reportFacts(input)
  const drawing = options.mapSchedule && overviewSvg(facts, options.mapSchedule)
  const comparison = options.comparison ? scheduleFigure(facts) : undefined
  const art = comparison ? figureArtwork(comparison) : undefined
  const doc = planningDocument(
    facts,
    options,
    day,
    drawing ? await picture(drawing) : undefined,
    art
      ? {
          ...art,
          format: 'png',
          bytes: new Uint8Array(await (await sheetPngBlob(art.svg, art.width, art.height)).arrayBuffer()),
        }
      : undefined,
  )
  const { kitDocumentDocx, DOCX_TYPE } = await import('@/branding/kitDocumentFiles')
  const bytes = await kitDocumentDocx(doc, day)
  const word = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: DOCX_TYPE })
  const stem = titleFileStem(doc.metadata?.title ?? '', 'Forestry') + '-planning-report'
  try {
    const { wordPdf } = await import('@/branding/wordLayout')
    const result = await wordPdf(bytes)
    const pdf = new Blob([result.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
    return { input, word, pdf, stem, comparison, notes: result.notes }
  } catch (e) {
    // The editable file remains useful if this browser cannot load the PDF fonts.
    return {
      input,
      comparison,
      word,
      stem,
      pdf: undefined,
      notes: 'PDF preview unavailable. Download Word to print. ' + (e instanceof Error ? e.message : ''),
    }
  }
}

export const planningReportAtom = toolRuntime
  .fn((input: ReportRequest) =>
    Effect.gen(function* () {
      const day = yield* localDay
      return yield* Effect.tryPromise({ try: () => writeReport(input, day), catch: (e) => e })
    }),
  )
  .pipe(Atom.withLabel('forestry:planning-report'))
