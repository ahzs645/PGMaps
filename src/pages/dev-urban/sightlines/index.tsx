import { useMemo, useState } from 'react'
import { ArrowLeftRight, Download, ScanEye, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { panelToggle } from '../panels'
import type { Corridor, StartDraw, Study } from '../types'
import { exportSightline, sightlineFeatures } from './features'
import { exposureLabel, sightlineProfile } from './profile'
import { SightlineLayers, SightlineSection } from './Section'

interface SightlineOptions {
  study: Study
  active: boolean
  baseline: boolean
  onDraw: StartDraw
}

export function useSightlines({ study, active, baseline, onDraw }: SightlineOptions) {
  const [picked, setPicked] = useState<{ site: GeoJSON.Polygon; points: Corridor }>()
  const [eyeM, setEyeM] = useState(1.6)
  const [targetM, setTargetM] = useState(1.6)
  const [failed, setFailed] = useState(false)
  const points = picked?.site === study.site ? picked.points : null
  const output = useMemo(() => {
    if (!active || !points) return null
    try {
      return { profile: sightlineProfile(study, points, eyeM, targetM) }
    } catch (error) {
      return {
        error: error instanceof RangeError ? error.message : 'Could not analyse this sightline. Choose a new line.',
      }
    }
  }, [active, study, points, eyeM, targetM])
  const profile = output?.profile
  const selected = baseline ? 'existing' : 'proposed'
  const data = useMemo(() => profile && sightlineFeatures(profile, selected), [profile, selected])
  const draw = () =>
    onDraw({
      tool: 'sightline',
      onFinish: ([eye, target]) => {
        if (eye && target) {
          setPicked({ site: study.site, points: [eye, target] })
          setFailed(false)
        }
      },
    })
  const save = () => {
    if (!profile) return
    try {
      downloadText(JSON.stringify(exportSightline(profile)), 'urban-sightline.geojson', 'application/geo+json')
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  return {
    panel: active && (
      <CollapsibleSection
        label="Sightlines"
        icon={ScanEye}
        toggleProps={{ ...panelToggle('sightlines'), 'aria-label': 'Sightlines' }}
        summary={profile ? exposureLabel(profile[selected]) : 'Observer to target'}
        summaryWhenCollapsedOnly
        contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
      >
        <p>Place the observer first, then the target. The map switch selects which section to show.</p>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="Eye height"
            aria-label="Eye height"
            value={eyeM}
            unit="m"
            min={0.1}
            max={1200}
            step={0.1}
            updateOn="commit"
            clampOn="commit"
            onValueChange={setEyeM}
          />
          <NumberField
            label="Target height"
            aria-label="Target height"
            value={targetM}
            unit="m"
            min={0}
            max={1200}
            step={0.1}
            updateOn="commit"
            clampOn="commit"
            onValueChange={setTargetM}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={draw}>
            <ScanEye aria-hidden />
            {points ? 'Redraw sightline' : 'Draw sightline'}
          </Button>
          {points && (
            <>
              <TextButton
                aria-label="Swap endpoints"
                onClick={() => setPicked({ site: study.site, points: [points[1], points[0]] })}
              >
                <ArrowLeftRight className="size-3.5" aria-hidden /> Swap
              </TextButton>
              <TextButton aria-label="Clear sightline" onClick={() => setPicked(undefined)}>
                <X className="size-3.5" aria-hidden /> Clear
              </TextButton>
            </>
          )}
        </div>
        {output?.error && <InlineAlert tone="warning">{output.error}</InlineAlert>}
        {profile && (
          <>
            <SightlineSection profile={profile} baseline={baseline} />
            <TextButton aria-label="Export sightline GeoJSON" onClick={save}>
              <Download className="size-3.5" aria-hidden /> Export sightline GeoJSON
            </TextButton>
            {failed && <InlineAlert tone="error">Could not save the sightline. Try again.</InlineAlert>}
          </>
        )}
        <p className="text-muted-foreground">
          Flat ground and solid mapped buildings only. Height estimates use floors × {study.floorHeightM} m. Amber marks
          missing heights, wall runs and uncertain roof contact. Point touches, terrain, trees and unmapped buildings
          are excluded.
        </p>
      </CollapsibleSection>
    ),
    layers: data && <SightlineLayers data={data} />,
  }
}
