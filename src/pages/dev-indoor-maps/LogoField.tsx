import { useState } from 'react'
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { cn } from '@/lib/utils'
import { Logo } from './OfficeDirectory'
import { editorSteps } from './editor/steps'
import { editorRunAtom } from './state/editorView'
import { logoNamesAtom } from './state/logoPictures'
import { logoOpenAtom } from './state/logos'

/** The logo of an office or a place, chosen from the pictures in `logos/`. */
export function LogoField({
  logo,
  error,
  onChange,
}: {
  logo?: string
  error?: string
  onChange: (logo?: string) => void
}) {
  const [open, setOpen] = useState(false)
  const logoNames = useAtomValue(logoNamesAtom)
  const runner = useAtomValue(editorRunAtom)
  const openLogo = useAtomSet(logoOpenAtom)
  const choice = 'relative grid h-14 place-items-center rounded-md border bg-white p-1 hover:border-primary'
  const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <FormField label="Logo" group error={error}>
      <div className="flex items-center gap-3">
        {logo ? (
          <>
            <Logo group={{ logo }} className="h-12 max-w-32" />
            <span className="flex items-center gap-1.5">
              <Logo group={{ logo }} small className="size-8" /> in lists
            </span>
          </>
        ) : (
          <span className="text-sm">None</span>
        )}
        {logo && runner && (
          <Button
            size="xs"
            variant="outline"
            className="ml-auto"
            onClick={() => {
              openLogo(logo)
              runner.run({ action: 'step', step: editorSteps.indexOf('logos') + 1 })
            }}
          >
            Sizes
          </Button>
        )}
        <Button
          size="xs"
          variant="outline"
          className={logo && runner ? undefined : 'ml-auto'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Close' : logo ? 'Change' : 'Choose'}
        </Button>
      </div>
      {open && (
        <div className="mt-2 grid grid-cols-4 gap-2">
          <button
            type="button"
            aria-pressed={!logo}
            className={cn('grid h-14 place-items-center rounded-md border text-xs hover:border-primary', focus)}
            onClick={() => onChange()}
          >
            None
          </button>
          {logoNames.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === logo}
              aria-label={name.replace(/-/g, ' ')}
              title={name.replace(/-/g, ' ')}
              className={cn(choice, focus, name === logo && 'ring-2 ring-primary')}
              onClick={() => onChange(name)}
            >
              <Logo group={{ logo: name }} className="max-h-12 max-w-full border-0" />
              {name === logo && (
                <Check className="absolute right-0.5 top-0.5 size-4 rounded-full bg-primary p-0.5 text-primary-foreground" />
              )}
            </button>
          ))}
        </div>
      )}
    </FormField>
  )
}
