import { captureChartSvg, rasterizeChart, type ChartSeries } from '@pgmaps/geo-toolkit/visualizations/react'
import { downloadBlob } from '@/lib/download'
import { svgToPdfBlob } from '@/lib/svgToPdf'

/** The toolkit captures the chart; PG Maps owns filenames, PDF dependency and browser downloads. */
export function chartDownloads(title: string, subtitle: string, series: readonly ChartSeries[]) {
  return (['png', 'jpeg', 'svg', 'pdf'] as const).map((format) => ({
    id: format,
    label: `Download ${format.toUpperCase()}`,
    disabled: !series.length,
    onSelect: async (panel: HTMLElement) => {
      const plot = panel.querySelector<HTMLElement>('.water-chart-area')
      if (!plot?.querySelector('svg')) throw new Error('Select observations to export a chart.')
      const snapshot = captureChartSvg(plot, { title, subtitle, series })
      const filename = `water-temperature-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      if (format === 'svg') return downloadBlob(snapshot.blob, `${filename}.svg`)
      // The PDF draws the chart's own SVG as vectors: sharp at any zoom, its text selectable.
      if (format === 'pdf')
        return downloadBlob(
          await svgToPdfBlob(await snapshot.blob.text(), { width: snapshot.width, height: snapshot.height }),
          `${filename}.pdf`,
        )
      const image = await rasterizeChart(snapshot, format === 'jpeg' ? 'image/jpeg' : 'image/png')
      downloadBlob(image, `${filename}.${format}`)
    },
  }))
}
