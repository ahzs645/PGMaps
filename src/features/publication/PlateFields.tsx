import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import type { Draft } from './usePublicationMaps'

export function PlateFields({ draft, setDraft }: { draft: Draft; setDraft: (draft: Draft) => void }) {
  const { files = [], captions = [], credit = '' } = draft.media ?? {}
  function update(i: number, file: File | null, caption: string) {
    const next = Array.from({ length: 6 }, (_, j) => (j === i ? file : (files[j] ?? null)))
    setDraft({
      ...draft,
      media: { files: next, captions: next.map((_, j) => (j === i ? caption : (captions[j] ?? ''))), credit },
    })
  }
  const any = files.some(Boolean)
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-medium">Detail images and field photos</summary>
      <p className="my-2 leading-5 text-muted-foreground">
        Empty detail panels use map views. Choose PNG or JPEG files up to 8 MB each, 24 MB total. Remove private
        metadata first. Image files and their metadata travel with the exported artwork.
      </p>
      <div className="space-y-3">
        {['Detail 1', 'Detail 2', 'Detail 3', 'Detail 4', 'Field photo C', 'Field photo D'].map((label, i) =>
          files[i] ? (
            <div key={label} className="space-y-1">
              <div className="flex gap-2 items-center">
                <span className="min-w-0 flex-1 truncate">{files[i]?.name}</span>
                <Button variant="outline" size="sm" aria-label={'Remove ' + label} onClick={() => update(i, null, '')}>
                  Remove
                </Button>
              </div>
              <FormField label={label + ' caption'}>
                <input
                  className={FORM_INPUT_CLASS}
                  maxLength={i < 4 ? 38 : 90}
                  value={captions[i] ?? ''}
                  onChange={(e) => update(i, files[i], e.target.value)}
                />
              </FormField>
            </div>
          ) : (
            <FormField key={label} label={label}>
              <input
                type="file"
                className={FORM_INPUT_CLASS}
                accept="image/jpeg,image/png"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) update(i, file, '')
                }}
              />
            </FormField>
          ),
        )}
        {any && (
          <FormField label="Image credits">
            <input
              className={FORM_INPUT_CLASS}
              maxLength={160}
              value={credit}
              onChange={(e) => setDraft({ ...draft, media: { files, captions, credit: e.target.value } })}
            />
          </FormField>
        )}
      </div>
    </details>
  )
}
