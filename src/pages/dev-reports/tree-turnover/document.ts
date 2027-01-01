/** The editable tables, findings and sources for the same selection as the on-screen article. */
import type { Block, Document, ImageData, TableBlock } from 'document-kit'
import { b, heading, link, p, REPORT_THEME, t, table } from '@/lib/documentKit/blocks'
import { documentTitle } from '@/lib/documentTitle'
import { treeTurnover } from '../catalogue'
import { type Analysis, type Selection, forestLabels, zones } from './analysis'
import {
  type Axes,
  balanceReading,
  gradientLabels,
  midpointRanges,
  regionalReading,
  responseLabels,
  snapshotDate,
  sources,
} from './content'
import { annual, balance, temperature } from './display'

export type ReportInput = {
  result: Analysis
  selection: Selection
  axes: Axes
  title?: string
  zones: boolean
  figure: boolean
}

function numericTable(head: string[], rows: string[][], widths: number[]): TableBlock {
  const block = table(head, rows, widths)
  return {
    ...block,
    size: 9,
    keepTogether: true,
    columnAlign: head.map((_, i) => (i === 0 ? 'left' : 'right')),
    cellPadding: { left: 4, right: 4, top: 3, bottom: 3 },
    rows: block.rows.map((row, index) =>
      index === 0 ? { ...row, cells: head.map((content, i) => ({ content, align: i === 0 ? 'left' : 'right' })) } : row,
    ),
  }
}

function regionalTable({ regional }: Analysis) {
  return numericTable(
    ['Region', 'Surveys', 'Units', 'Intervals', 'Mortality', 'Recruitment', 'Turnover'],
    regional.map(({ region, firstSurvey, lastSurvey, units, intervals, measures: m }) => [
      region,
      m ? firstSurvey + '–' + lastSurvey : '—',
      String(units),
      String(intervals),
      ...(m ? [annual(m.mortality), annual(m.recruitment), annual(m.turnover)] : ['—', '—', '—']),
    ]),
    [15, 16, 9, 12, 15, 18, 15],
  )
}

function zoneBlocks({ byZone }: Analysis): Block[] {
  return [
    heading(1, 'Ecological zones'),
    p(
      'In B.C.’s Biogeoclimatic Ecosystem Classification (BEC), CWH represents our coastal sample and BWBS the boreal sample. We grouped the other six zones in the interior. Only sampled zones appear below.',
    ),
    numericTable(
      ['BEC zone', 'Units', 'Intervals', 'Mortality', 'Recruitment', 'Turnover', '°C', 'mm/yr'],
      byZone.map(({ zone, units, intervals, measures: m }) => [
        zone + '  ' + zones[zone].name,
        String(units),
        String(intervals),
        annual(m.mortality),
        annual(m.recruitment),
        annual(m.turnover),
        temperature(m.temperature).replace(' °C', ''),
        balance(m.balance).replace(' mm', ''),
      ]),
      [34, 7, 10, 10, 13, 11, 6, 9],
    ),
    p(
      'Medians for this selection. Rates are annual. The last two columns give mean annual temperature and annual water balance.',
      { style: 'small' },
    ),
  ]
}

function methods(showZones: boolean): Block[] {
  return [
    heading(showZones ? 2 : 1, 'How to read these estimates'),
    p([
      link('Idoate-Lacasia et al. (2026)', sources.paper),
      t(
        ' studied 223 plots in 88 unmanaged European reserves. This B.C. adaptation uses 1,030 of 7,341 provincial sites. Eight qualified alone. The rest formed 258 fixed groups of compatible plots within 1 km, matched on project, ownership, survey dates, ecological classification and climate cell.',
      ),
    ]),
    p(
      'We required three or more consecutive surveys, 5–20 years apart, with at least 0.2 ha, 150 live stems and 10 m²/ha of live basal area at the start of each interval. Conifers or broadleaf trees dominated at 70% or more of initial basal area. Other units were mixed.',
    ),
    p(
      'Mortality (%) = 100 × ln(initial live count / survivors) ÷ years elapsed. Recruitment uses the final live count in place of the initial one. It includes smaller trees crossing the threshold and new eligible tags. Trees that entered and died between surveys can go undetected.',
    ),
    p([
      t(
        'We averaged annual precipitation minus potential evapotranspiration and weighted temperatures by days, from the year after the first survey through the last. Each 0.5° cell can span several elevations. The ',
      ),
      link('European archive', sources.archive),
      t(
        ' supplies precomputed degree-days above 5.5 °C. We omitted that measure because the exact modified sine calculation remains unverified.',
      ),
    ]),
    heading(2, 'Limits of the comparison'),
    p(
      'The full record has 234 conifer-dominated, 27 mixed and 5 broadleaf-dominated units. Of 801 intervals, 672 have midpoints in 1970–1999. The last midpoint was 2009.5. Recent drought and wildfire effects require newer surveys.',
    ),
    p([
      t('We screened for known harvest using plot records and '),
      link('cutblocks', sources.harvest),
      t(
        ' and excluded sites with annual mortality of 10% or more. Incomplete histories prevent us from confirming unmanaged conditions. The interval CSV flags ',
      ),
      link('pest survey', sources.pests),
      t(' overlaps, which cannot establish the cause of death.'),
    ]),
    heading(2, 'Data and licences'),
    p(
      [
        t(
          'Province of British Columbia, Forest Analysis and Inventory Branch, April 2026. Contains information licensed under the ',
        ),
        link('Open Government Licence – British Columbia', sources.bc),
        t('.'),
      ],
      { style: 'small' },
    ),
    p(
      [
        t('Harris, Jones and Osborn (2021), Climatic Research Unit, University of East Anglia and Met Office. '),
        link('CRU TS v4.05, CEDA', sources.climate),
        t('. Contains public sector information licensed under the '),
        link('Open Government Licence v3.0', sources.uk),
        t('.'),
      ],
      { style: 'small' },
    ),
  ]
}

export function turnoverDocument(input: ReportInput, picture?: ImageData): Document {
  const { result, selection, axes } = input
  const title = documentTitle(input.title, treeTurnover.title)
  const { sites, units, intervals, cells } = result.totals
  const water = balanceReading(result)
  const weighting = selection.basis === 'interval' ? 'Each interval has equal weight.' : 'Each unit has equal weight.'
  const selectionText = forestLabels[selection.forest] + ', census midpoints ' + midpointRanges[selection.period]
  const caption =
    responseLabels[axes.response] + ' by ' + gradientLabels[axes.gradient].toLowerCase().replace('°c', '°C')
  const findings: Block[] = [
    heading(1, title),
    p([b(selectionText + '. '), t(weighting + ' ' + snapshotDate)], {
      style: 'note',
    }),
    p(regionalReading(result, selection)),
    p([
      t('The selection covers ' + intervals + ' intervals in ' + units + ' study units, drawn from ' + sites + ' '),
      link('permanent sample plot sites', sources.plots),
      t(
        ' in ' +
          cells +
          ' climate cells. ' +
          (selection.period === 'shared'
            ? 'We use the boreal conifer midpoint range for all regions. Survey dates can extend beyond it.'
            : 'The regions cover different years. The boreal surveys in the full record span only 1973–1997.'),
      ),
    ]),
    heading(2, 'Median annual rates by region'),
    regionalTable(result),
    p(
      'Surveys track live trees at least 10 cm in diameter at breast height. Recruitment counts trees entering this size class. Turnover averages mortality and recruitment within each interval. ' +
        (selection.basis === 'unit'
          ? 'We take the median within each unit before the median across units.'
          : 'Every interval counts once, so units surveyed more often have more influence.'),
      { style: 'note' },
    ),
  ]
  if (input.figure && picture)
    findings.push(
      {
        type: 'figure',
        image: picture,
        fit: { width: 500, height: 198 },
        alt: caption + '. Each point represents one survey interval, grouped by region.',
      },
      p('Each point represents one survey interval. The same study unit can contribute several points.', {
        style: 'small',
      }),
    )
  if (water) findings.push(heading(2, water.title), p(water.finding), p(water.limits, { style: 'note' }))
  findings.push(
    p([
      b('These findings describe historical growth plots. '),
      t(
        'Uneven coverage and incomplete management records limit regional comparisons and cannot establish a province-wide trend.',
      ),
    ]),
  )
  return {
    theme: REPORT_THEME,
    metadata: { title },
    sections: [{ body: findings }, { body: [...(input.zones ? zoneBlocks(result) : []), ...methods(input.zones)] }],
  }
}
