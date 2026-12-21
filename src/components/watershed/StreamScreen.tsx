import { crossingProximity } from '../../lib/watershed/evidence'
import { screeningSummary, type CorridorScreen } from '../../lib/watershed/corridorScreen'
import { FISH_LABELS, WATERSHED_LABELS, STREAM_STATUS_LABELS } from '../../lib/watershed/streamClass'
import { MODELLED_WIDTH_ATTRIBUTION } from '../../lib/watershed/modelledWidth'

type Row = { id: string; name: string; report?: CorridorScreen }
function CrossingReview({ item: r }: { item: CorridorScreen['mapped'][number] }) {
  const scenarios = r.alternatives
  return (
    <li className="border-t py-1.5">
      <strong>
        {Math.round(r.chainage)} m · {r.name}
      </strong>{' '}
      · {r.passage}
      <div>
        {r.upstreamAreaHa !== undefined && (
          <>Mapped area {r.upstreamAreaHa.toLocaleString('en-CA', { maximumFractionDigits: 2 })} ha · </>
        )}
        {r.widthM !== null && (
          <>
            {r.estimate ? 'Approx. ' : ''}
            {r.widthM.toFixed(2)} m ({r.source}) ·{' '}
          </>
        )}
        {r.excluded ? (
          'Class withheld'
        ) : r.candidate ? (
          'Provisional ' + r.candidate
        ) : scenarios ? (
          <>
            {scenarios.ifFishOrWatershed} if fish or community watershed · {scenarios.ifNeither} only if assessed
            non-fish and outside
          </>
        ) : (
          'Class unresolved'
        )}
      </div>
      {r.importedClass && (
        <div>
          Source {r.importedClass}
          {(r.candidate && r.importedClass !== r.candidate) ||
          (scenarios && r.importedClass !== scenarios.ifFishOrWatershed && r.importedClass !== scenarios.ifNeither)
            ? ' · check disagreement'
            : ''}
        </div>
      )}
      {r.riparian?.widths && (
        <div>
          {r.riparian.group} · RRZ {r.riparian.widths.reserveM} m · RMZ {r.riparian.widths.managementM} m per side (
          {r.riparian.widthBasis})
        </div>
      )}
      {!!r.riparian?.flags.length && <div>{r.riparian.flags.join(' · ')}</div>}
      {r.reviewedClass && (
        <div>
          Reviewer {r.reviewedClass} · {STREAM_STATUS_LABELS[r.status]}
        </div>
      )}
      {r.fish !== 'unresolved' && <div>Fish · {FISH_LABELS[r.fish]}</div>}
      {r.communityWatershed !== 'unresolved' && <div>{WATERSHED_LABELS[r.communityWatershed]}</div>}
      {r.nearEdgesM.length > 0 && <div>Check bank-to-bank width near {r.nearEdgesM.join(' / ')} m.</div>}
      {r.outstanding.length > 0 && <div>{r.outstanding.join(' · ')}</div>}
      {r.lengthM != null && (
        <div>
          Proposed pipe · {r.lengthM} m ({r.components.length} length points) ·{' '}
          {r.slopePercent == null ? (
            'slope unknown'
          ) : r.slopePercent < 0 ? (
            'adverse slope, check inverts'
          ) : (
            <>
              {r.slopePercent.toFixed(2)}% ({r.components.slope} slope points)
            </>
          )}
        </div>
      )}
      {!r.excluded && (
        <div className={r.components.width ? 'font-semibold text-amber-800 dark:text-amber-300' : undefined}>
          {r.widthRatio === null ? (
            'Pipe width ratio unavailable'
          ) : (
            <>
              Channel / pipe ({r.diameterM} m) = {r.widthRatio.toFixed(2)} · {r.constriction} constriction (
              {r.components.width} width points)
            </>
          )}
        </div>
      )}
    </li>
  )
}

export function StreamScreen({ rows }: { rows: Row[] }) {
  if (!rows.some((r) => r.report)) return null
  return (
    <section className="min-w-0 space-y-1 rounded-md border p-2 text-xs break-words" data-testid="road-stream-screen">
      <h3 className="font-semibold">Watershed and fish passage</h3>
      {rows.map(({ id, name, report }) => {
        if (!report) return <div key={id}>{name} · screening unavailable</div>
        const { ground, error } = report
        const proximity = crossingProximity(ground?.contacts ?? [], report.mapped)
        return (
          <details key={id}>
            <summary className="cursor-pointer py-1">
              <strong>{name}</strong> · {screeningSummary(report)}
            </summary>
            {error && <div>{error}</div>}
            {!report.hasStreams && <div>Load stream lines to check mapped crossings.</div>}
            <ul>
              {report.mapped.map((item, i) => (
                <CrossingReview key={i} item={item} />
              ))}
            </ul>
            {ground && (
              <div className="border-t py-1">
                Existing ground · {Number(ground.cellM.toFixed(2))} m grid · ≥{ground.thresholdHa} ha upstream
                {ground.missing > 0 && <> · {ground.missing} missing cells</>}
                {ground.gaps && <div>Ground is missing along the road. Check gaps in the field.</div>}
                <ul>
                  {ground.contacts.slice(0, 30).map((c, i) => (
                    <li key={i}>
                      ≈{Math.round(c.chainage)} m · {c.areaHa.toFixed(2)} ha{c.limited ? ' · edge or data gap' : ''} ·{' '}
                      {proximity[i].kind === 'nearby'
                        ? 'near mapped crossing'
                        : proximity[i].kind === 'ambiguous'
                          ? 'ambiguous overlap'
                          : 'terrain only'}
                    </li>
                  ))}
                </ul>
                {ground.contacts.length > 30 && (
                  <div>First 30 contacts shown. Run detailed drainage to inspect the corridor.</div>
                )}
              </div>
            )}
            <p>
              Terrain contacts may duplicate mapped crossings or miss channels. Confirm the bed, banks, fish access,
              pipe slope, embedment and outlet drop on site. A ratio alone cannot establish passage.
            </p>
            {report.mapped.some((r) => r.upstreamAreaHa !== undefined || r.estimate) && (
              <p className="text-muted-foreground">{MODELLED_WIDTH_ATTRIBUTION}</p>
            )}
          </details>
        )
      })}
      <p className="text-muted-foreground">
        Preliminary BC classes · verify crossings and allowances before selection. Screening adds no cost.
      </p>
    </section>
  )
}
