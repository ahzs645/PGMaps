import { Button } from '@/components/ui/button'
import type { Pack, Scalar } from '../../../../packages/legal-rules/src/contract'
import { copyStreamAnswers } from '../edits'
import type { Plan } from '../plan'
import type { CrossingRecord } from './record'
import { sameStream } from './sameStream'

const shown = (v: Scalar) => (v === true ? 'Yes' : v === false ? 'No' : String(v))

/**
 * This crossing's answers about the stream, offered to the other crossings on the same mapped stream:
 * copied only on **Copy**, only where a crossing has no answer yet; a different answer is listed and kept.
 */
export function SameStreamOffer({
  plan,
  record,
  library,
  edit,
}: {
  plan: Plan
  record: CrossingRecord
  library: Pack[]
  edit: (change: (plan: Plan) => Plan) => void
}) {
  const stream = sameStream(plan, record, library)
  if (!stream?.answers.length) return null
  const targets = new Set(stream.answers.flatMap((a) => a.to.map((c) => c.key)))
  return (
    <div className="space-y-1 rounded-md border p-2 text-xs" data-testid={`crossing-same-stream-${record.key}`}>
      <p className="font-medium">
        On the same mapped stream as {stream.others.map((c) => c.label).join(', ')} (blue line key {stream.blueLineKey})
      </p>
      <p className="text-muted-foreground">
        These answers are about the stream rather than this crossing. Copy them only where they hold at the other
        crossings too: a stream can change between them.
      </p>
      <ul className="list-disc space-y-0.5 pl-4">
        {stream.answers.map((a) => (
          <li key={`${a.pack.id}:${a.fact}`}>
            {a.label} <strong>{shown(a.value)}</strong>
            {a.to.length > 0 && <> · no answer yet at {a.to.map((c) => c.label).join(', ')}</>}
            {a.differs.length > 0 && (
              <>
                {' '}
                · answered differently at {a.differs.map((d) => `${d.record.label} (${shown(d.value)})`).join(', ')},
                kept as it is
              </>
            )}
          </li>
        ))}
      </ul>
      {targets.size > 0 && (
        <Button size="sm" variant="outline" onClick={() => edit((p) => copyStreamAnswers(p, record.key, library))}>
          Copy to {targets.size} crossing{targets.size === 1 ? '' : 's'} with no answer
        </Button>
      )}
    </div>
  )
}
