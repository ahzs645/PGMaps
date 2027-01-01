import { DocumentTitleField } from '@/components/ui/document-title-field'
import { PlateFields } from './PlateFields'
import { ChartBar, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, NullableNumberField, SelectField } from '@/components/ui/form-field'
import { FigureDesign, GraphFields, ClassFields } from './ResearchControls'
import { acceptsContext, studyDefaults, type Design } from './designs'
import type { Draft } from './usePublicationMaps'
import { ToggleRow } from '@/components/ui/toggle-row'
import { RAMPS, type RampId, type StyleClassification } from '@/lib/layerStyle'
import {
  defaultOptions,
  METHODS,
  measures,
  methodsFor,
  needsField,
  PAGES,
  type FigureOptions,
  type Method,
  type Page,
  type PublicationSource,
} from './model'

interface Props {
  source: PublicationSource
  sources: PublicationSource[]
  draft: Draft
  setDraft: (draft: Draft) => void
  update: (patch: Partial<FigureOptions>) => void
  autoDistance?: number
  onStyleChange: () => void
}

export function PublicationSettings({ source, sources, draft, setDraft, update, autoDistance, onStyleChange }: Props) {
  const { layerId, contextId, options: o } = draft
  const layerTitle = source.name.slice(0, 100)
  const standard = o.design === 'map'
  const graph = o.design === 'ranks' || o.design === 'regression' || o.design === 'seasonal'
  const context = sources.find((s) => s.id === contextId)
  const { method, page } = o
  const numeric = measures(source)
  const isSurface = method === 'idw' || method === 'kde'
  const chooseClasses = method !== 'layer' && method !== 'gi-star'
  const spatial = method !== 'layer' && method !== 'graduated'
  const showOverlay = (isSurface || method === 'hex') && page !== 'comparison'

  const changeMethod = (next: Method) =>
    update({
      method: next,
      field: needsField(next) ? o.field || numeric[0]?.key || '' : '',
      distance: null,
      units: '',
      breaks: [],
      classField: '',
      legendTitle: '',
      page: next === 'layer' && source?.style.type === 'simple' && page === 'comparison' ? 'double' : page,
    })

  function changeDesign(design: Design) {
    const options = {
      ...defaultOptions(source),
      title: o.title,
      credit: o.credit,
      dpi: o.dpi,
      ...(design === 'map'
        ? {}
        : studyDefaults(
            design,
            source,
            numeric.map((a) => a.key),
          )),
    }
    if (
      options.field &&
      o.field &&
      numeric.some((a) => a.key === o.field) &&
      ![options.secondField, options.thirdField, options.groupField].includes(o.field)
    ) {
      options.field = o.field
      options.units = o.units
    }
    setDraft({
      layerId,
      contextId: acceptsContext(design, context) ? contextId : undefined,
      options,
    })
    onStyleChange()
  }
  return (
    <>
      <FigureDesign source={source} design={o.design} onChange={changeDesign} />
      {standard && (
        <SelectField label="Map type" value={method} onChange={(e) => changeMethod(e.target.value as Method)}>
          {methodsFor(source).map((id) => (
            <option key={id} value={id}>
              {id === 'graduated' && source.geometry === 'fill' ? 'Choropleth' : METHODS[id]}
            </option>
          ))}
        </SelectField>
      )}
      {method !== 'layer' && !!numeric.length && (
        <div className="flex gap-2">
          <SelectField
            fieldClassName="min-w-0 flex-1"
            label={
              method === 'kde'
                ? 'Weight'
                : method === 'hex'
                  ? 'Aggregation'
                  : o.design === 'ranks'
                    ? 'First measure'
                    : o.design === 'regression'
                      ? 'Response'
                      : 'Measurement'
            }
            value={o.field}
            onChange={(e) => update({ field: e.target.value, units: '' })}
          >
            {!needsField(method) && <option value="">{method === 'kde' ? 'Unweighted sites' : 'Count sites'}</option>}
            {numeric.map((a) => (
              <option value={a.key} key={a.key}>
                {method === 'hex' ? 'Mean of ' : ''}
                {a.label}
              </option>
            ))}
          </SelectField>
          {o.field && o.design !== 'ranks' && (
            <FormField label="Units" className="w-20">
              <input
                className={FORM_INPUT_CLASS}
                maxLength={20}
                value={o.units}
                onChange={(e) => update({ units: e.target.value })}
              />
            </FormField>
          )}
        </div>
      )}
      {graph && <GraphFields source={source} options={o} update={update} />}
      {method === 'kde' && (
        <SelectField
          label="Density kernel"
          value={o.kernel}
          onChange={(e) => update({ kernel: e.target.value as FigureOptions['kernel'], distance: null })}
        >
          <option value="quartic">Quartic</option>
          <option value="gaussian">Gaussian</option>
        </SelectField>
      )}
      {spatial && (
        <NullableNumberField
          label={
            method === 'hex'
              ? 'Hexagon side (m)'
              : method === 'gi-star'
                ? 'Neighbour distance (m)'
                : method === 'kde' && o.kernel === 'gaussian'
                  ? 'Bandwidth σ (m)'
                  : 'Search radius (m)'
          }
          placeholder={autoDistance ? `Auto · ${autoDistance}` : 'Auto'}
          min={1}
          max={500000}
          clampOn="never"
          value={o.distance}
          onValueChange={(distance) => update({ distance })}
          description={
            method === 'kde'
              ? 'KDE measures site density. Use IDW to map temperature or other measured values.'
              : method === 'idw'
                ? 'Power 2. Areas outside the search radius stay blank.'
                : undefined
          }
        />
      )}
      {chooseClasses && !graph && (
        <div className="grid grid-cols-2 gap-2">
          {standard && (
            <>
              <SelectField
                label="Colour ramp"
                value={o.ramp}
                onChange={(e) => update({ ramp: e.target.value as RampId })}
              >
                {Object.entries(RAMPS).map(([id, r]) => (
                  <option value={id} key={id}>
                    {r.label}
                  </option>
                ))}
              </SelectField>
              <SelectField
                disabled={!!o.breaks.length}
                label="Classes"
                value={o.classes}
                onChange={(e) => update({ classes: Number(e.target.value) })}
              >
                {[3, 4, 5, 6, 7].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </SelectField>
            </>
          )}
          <SelectField
            disabled={!!o.breaks.length}
            fieldClassName="col-span-2"
            label="Class breaks"
            value={o.classification}
            onChange={(e) => update({ classification: e.target.value as StyleClassification })}
          >
            <option value="equal-interval">Equal intervals</option>
            <option value="quantile">Quantiles</option>
          </SelectField>
        </div>
      )}
      {chooseClasses && !graph && (
        <details
          className="text-xs"
          open={o.design === 'susceptibility' || o.breaks.length > 0 || !!o.classField || !!o.legendTitle || undefined}
        >
          <summary className="cursor-pointer font-medium">Legend and custom breaks</summary>
          <div className="mt-2 space-y-3">
            <ClassFields source={source} options={o} update={update} />
          </div>
        </details>
      )}
      {standard && source.geometry === 'fill' && (
        <SelectField
          label="Polygon outlines"
          value={o.polygonOutline ?? 'standard'}
          onChange={(e) => update({ polygonOutline: e.target.value as FigureOptions['polygonOutline'] })}
        >
          <option value="standard">Standard</option>
          <option value="fine">Fine</option>
          <option value="none">None</option>
        </SelectField>
      )}
      {standard && showOverlay && (
        <ToggleRow
          label="Show observation sites"
          icon={MapPin}
          active={o.showPoints}
          onClick={() => update({ showPoints: !o.showPoints })}
        />
      )}
      {acceptsContext(o.design) && (
        <SelectField
          label="Context layer"
          value={contextId ?? ''}
          onChange={(e) =>
            setDraft({ ...draft, contextId: e.target.value || undefined, options: { ...o, contextLabelField: '' } })
          }
        >
          <option value="">None</option>
          {sources
            .filter((s) => s.id !== layerId && acceptsContext(o.design, s))
            .map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
                {s.hidden ? ' · hidden' : ''}
              </option>
            ))}
        </SelectField>
      )}
      {context && (standard || ['corridor', 'plate', 'susceptibility'].includes(o.design)) && (
        <SelectField
          label="Context labels"
          value={o.contextLabelField}
          onChange={(e) => update({ contextLabelField: e.target.value })}
        >
          <option value="">No labels</option>
          {context.attributes.map((a) => (
            <option value={a.key} key={a.key}>
              {a.label}
            </option>
          ))}
        </SelectField>
      )}
      {o.design === 'corridor' && (
        <FormField label="Legend title">
          <input
            className={FORM_INPUT_CLASS}
            value={o.legendTitle}
            maxLength={60}
            onChange={(e) => update({ legendTitle: e.target.value })}
          />
        </FormField>
      )}
      {o.design === 'plate' && <PlateFields draft={draft} setDraft={setDraft} />}
      {(o.design === 'susceptibility' || o.design === 'plate') && (
        <>
          <FormField
            label="Hillshade (optional)"
            description="Use a single-band, 8-bit grayscale GeoTIFF in the same map projection, up to 64 MB. Its contents will be included in the QGIS project."
          >
            <input
              className={FORM_INPUT_CLASS}
              type="file"
              accept=".tif,.tiff"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                setDraft({ ...draft, reliefFile: file })
              }}
            />
          </FormField>
          {draft.reliefFile && (
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs">{draft.reliefFile.name}</span>
              <Button size="sm" variant="outline" onClick={() => setDraft({ ...draft, reliefFile: undefined })}>
                Remove hillshade
              </Button>
            </div>
          )}
        </>
      )}
      {(standard || o.design === 'plate') && (!showOverlay || o.showPoints) && (
        <SelectField
          label="Label features"
          value={o.labelField}
          onChange={(e) => update({ labelField: e.target.value })}
        >
          <option value="">No labels</option>
          {source.attributes.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </SelectField>
      )}
      <div className="space-y-3 border-t pt-3">
        <DocumentTitleField
          label="Figure title"
          follows={layerTitle}
          followsLabel="the layer name"
          value={o.title === layerTitle ? undefined : o.title}
          onChange={(title) => update({ title: title?.slice(0, 100) ?? layerTitle })}
        />
        <FormField label="Source and date">
          <input
            className={FORM_INPUT_CLASS}
            maxLength={160}
            value={o.credit}
            onChange={(e) => update({ credit: e.target.value })}
          />
        </FormField>
        {standard && (
          <SelectField label="Print layout" value={page} onChange={(e) => update({ page: e.target.value as Page })}>
            {Object.entries(PAGES).map(([id, p]) => (
              <option
                key={id}
                value={id}
                disabled={id === 'comparison' && method === 'layer' && source.style.type === 'simple'}
              >
                {p.name} · {p.width} mm
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          label="PNG and raster PDF resolution"
          value={o.dpi}
          onChange={(e) => update({ dpi: Number(e.target.value) as 300 | 600 })}
        >
          <option value={300}>300 dpi</option>
          <option value={600}>600 dpi</option>
        </SelectField>
        {standard && (method !== 'layer' || source.style.type !== 'simple') && (
          <>
            <ToggleRow
              label="Class share chart"
              icon={ChartBar}
              active={o.chart}
              onClick={() => update({ chart: !o.chart })}
            />
            {o.chart && source.geometry === 'fill' && (
              <SelectField
                label="Share by"
                value={o.areaShare ? 'area' : 'count'}
                onChange={(e) => update({ areaShare: e.target.value === 'area' })}
              >
                <option value="count">Number of features</option>
                <option value="area">Polygon area</option>
              </SelectField>
            )}
          </>
        )}
      </div>
    </>
  )
}
