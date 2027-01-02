import { Globe } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { imageryOffset, surveyDateInfo, validCaptureDate } from '../overview/location/imageryDates'
import { useRowOpen } from '../extras/rowFocus'
import type { SceneExtras } from '../extras/useSceneExtras'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import type { Picture } from './settings'
import type { Basemap } from './useBasemap'

const Link = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className="underline">
    {children}
  </a>
)

function ImagerySource({ layer, survey }: { layer: Basemap; survey: string }) {
  const { imagery } = layer
  if (!imagery) return null
  const { release, capture, missing, tiles, undated } = imagery
  const taken = validCaptureDate(capture?.date) ? capture.date : null
  const offset = imageryOffset(taken, survey)
  return (
    <>
      <p>
        {taken ? (
          <>
            Photo taken <span className="font-medium text-foreground">{taken}</span>
            {offset && ' · ' + offset}
          </>
        ) : (
          'The photo’s own date is unknown.'
        )}
      </p>
      <p>
        {[capture?.source, capture?.resolutionM && num(capture.resolutionM, 2) + ' m pixels']
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p>
        Esri World Imagery, release of {release.date}. {taken && 'The photo’s date is for the plot’s centre.'}
      </p>
      {taken && undated > 0 && (
        <p>{num(undated)} of the other releases did not give a photo date. One may be closer.</p>
      )}
      {missing > 0 && (
        <p>
          {num(missing)} of {num(tiles)} image tiles are missing.
        </p>
      )}
      <p>
        © Esri{capture?.provider && ', ' + capture.provider} and contributors.{' '}
        {release.itemUrl && <Link href={release.itemUrl}>Imagery credits</Link>}
      </p>
    </>
  )
}

function Settings({ layer, survey }: { layer: Basemap; survey: string }) {
  const { surface, imagery, shown, loading, error } = layer
  const terrain = surface?.terrain
  const gaps =
    !loading &&
    !error &&
    !!surface &&
    (!terrain || (shown === 'imagery' && !!imagery && imagery.missing + imagery.undated > 0))
  return (
    <div className="space-y-2 py-2 pr-1 text-xs">
      <SegmentedControl<Picture>
        label="Ground picture"
        value={layer.picture}
        onChange={layer.choose}
        size="sm"
        options={[
          { value: 'imagery', label: 'Imagery', title: 'Imagery closest to the survey date' },
          { value: 'terrain', label: 'Terrain', title: 'Shaded relief' },
        ]}
      />
      <p className="text-[11px] leading-4 text-muted-foreground">
        {layer.picture === 'imagery'
          ? 'The online imagery taken closest to the LiDAR survey of ' + survey + '.'
          : 'Shaded relief of the bare ground.'}
      </p>
      {loading && (
        <InlineAlert loading>
          {layer.ground
            ? layer.shown === layer.picture
              ? 'Sharpening the picture…'
              : 'Loading…'
            : 'Loading the ground…'}
        </InlineAlert>
      )}
      {error && (
        <InlineAlert tone="error" title="Could not load this picture">
          <p>{error}</p>
        </InlineAlert>
      )}
      {(error || gaps) && (
        <Button size="sm" variant="outline" onClick={layer.retry}>
          Retry
        </Button>
      )}
      {layer.ground && (
        <>
          <NumericRangeField
            label="Opacity"
            inputClassName="accent-teal-600"
            min={10}
            max={100}
            step={5}
            unit="%"
            value={layer.opacity}
            onChange={layer.setOpacity}
          />
          <div className="space-y-1 text-[11px] leading-4 text-muted-foreground" data-basemap-source="">
            {shown === 'imagery' && <ImagerySource layer={layer} survey={survey} />}
            {terrain ? (
              <>
                <p>
                  Terrain heights are relative to the plot, whose mean ground at {num(terrain.reference)} m is drawn as
                  0. The ground under the plot is drawn level.
                </p>
                <p>
                  Terrain from <Link href="https://mapterhorn.com/attribution">© Mapterhorn</Link>, one height every{' '}
                  {num(terrain.window.cellSizeMeters, 1)} m.
                </p>
              </>
            ) : (
              <p>The terrain heights could not be read, so the ground is drawn level.</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export function BasemapRow({ c, extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.basemap
  const [open, setOpen] = useRowOpen('basemap')
  const survey = surveyDateInfo(c.cloud)
  return (
    <li data-scene-layer="basemap">
      <LayerBranch
        name="Basemap"
        icon={<Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={
          layer.available && (
            <LayerEye
              visible={layer.visible}
              label="Basemap"
              onToggle={() => {
                // The ground is seen from above only.
                if (!layer.visible && c.camera.elevation <= 0) c.setCamera({ ...c.camera, elevation: 28 })
                layer.show(!layer.visible)
                setOpen(true)
              }}
            />
          )
        }
      >
        {!layer.available || !survey ? (
          <p className="py-2 text-[11px] leading-4 text-muted-foreground">
            Not available here. A local file’s position is never sent online.
          </p>
        ) : layer.visible ? (
          <Settings layer={layer} survey={survey.date} />
        ) : (
          <p className="py-2 text-[11px] leading-4 text-muted-foreground">
            Air photos or shaded relief on the ground round the plot. Showing it requests map tiles for this place from
            Esri and Mapterhorn.
          </p>
        )}
      </LayerBranch>
    </li>
  )
}
