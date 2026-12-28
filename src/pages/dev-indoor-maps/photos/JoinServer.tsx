/** Says where the photos are kept, and joins or leaves a photo server (`photoServer.ts`). */
import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Server } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SITE_CONFIG } from '@/lib/siteConfig'
import { changeServer, findServer, joined, server, serverAddress, serverAt } from './photoServer'

const hostOf = (address: string) => new URL(address).host
const joinLink = (address: string) =>
  `${SITE_CONFIG.origin}/dev/indoor-maps?view=photos&server=${encodeURIComponent(address)}`

export function JoinServer({ disabled }: { disabled: boolean }) {
  const [params] = useSearchParams()
  // A link only fills the address in: whose server photos go to is the person's to say.
  const asked = serverAddress(params.get('server') ?? '')
  const [open, setOpen] = useState(!!asked && asked !== serverAt && (!server || !!joined))
  const [typed, setTyped] = useState(asked ?? '')
  const [trouble, setTrouble] = useState('')
  const [joining, setJoining] = useState(false)

  async function join(event: FormEvent) {
    event.preventDefault()
    const address = serverAddress(typed)
    if (!address) return setTrouble('Type the server’s address, such as photos.example.org. It must be secure (https).')
    setTrouble('')
    setJoining(true)
    try {
      await findServer(address)
      changeServer(address)
    } catch (error) {
      setTrouble(error instanceof Error ? error.message : 'The photo server could not be joined.')
      setJoining(false)
    }
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {serverAt
          ? `Photos are kept on ${hostOf(serverAt)}, for everyone on its network. Changes are saved as you make them.`
          : 'Photos stay in this browser and are never uploaded. Save the library to keep it or open it somewhere else.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {serverAt && (
          <CopyButton
            text={joinLink(serverAt)}
            className={buttonVariants({ variant: 'outline', size: 'xs' })}
            title="Opens this library in another browser on the same network"
          >
            Copy link to join
          </CopyButton>
        )}
        {joined && (
          <Button size="xs" variant="outline" disabled={disabled} onClick={() => changeServer()}>
            Leave server
          </Button>
        )}
        {!server && (
          <Button size="xs" variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
            <Server /> Join a photo server
          </Button>
        )}
      </div>
      {open && (
        <PanelDialog
          title="Join a photo server"
          subtitle="See and add to a library that others on the same network share."
          onClose={() => setOpen(false)}
        >
          <form className="space-y-3 p-4" onSubmit={(event) => void join(event)}>
            <FormField label="Server address">
              <input
                className={FORM_INPUT_CLASS}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder="photos.example.org"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                autoFocus
              />
            </FormField>
            <p className="text-xs text-muted-foreground">
              Photos you add from now on go to this server, where everyone who joins can see and change them. Only join
              one you know. Photos already in this browser stay in it, and are here again when you leave.
            </p>
            {trouble && (
              <p role="alert" className="text-xs">
                {trouble}
              </p>
            )}
            <Button type="submit" size="sm" disabled={joining}>
              {joining ? 'Joining…' : 'Join'}
            </Button>
          </form>
        </PanelDialog>
      )}
    </div>
  )
}
