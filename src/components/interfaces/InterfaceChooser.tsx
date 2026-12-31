import { Palette, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS } from '@/components/ui/form-field'
import { CommandButton } from './CommandButton'
import { useWorkspaceTheme } from './WorkspaceThemeProvider'
import { layoutIcons, useWorkspaceKit, type CommandState } from './workspaceKit'
import type { AnyLayout } from './workspaceLayoutSchema'
import './interfaces.css'

/** The quiet switcher in a workspace toolbar. On phones the command moves into More. */
export function InterfaceSwitch({
  current,
  state,
  onRun,
}: {
  current: AnyLayout
  state?: CommandState
  onRun: (id: 'chooseInterface') => void
}) {
  const Icon = layoutIcons[current.icon as keyof typeof layoutIcons] ?? layoutIcons.panels
  const caption = current.shortName ?? current.name
  return (
    <CommandButton
      id="chooseInterface"
      surface="toolbar"
      state={state}
      presentation={{
        ariaLabel: `${caption}, switch workspace interface`,
        title: `Switch workspace · ${current.name}`,
        captionFrom: 'lg',
        caption,
        icon: <Icon className="size-4" aria-hidden="true" />,
      }}
      onRun={onRun}
    />
  )
}

function WorkspaceThemeField() {
  const id = useId()
  const { state, load, reset } = useWorkspaceTheme()
  const { active, draft, request, error, preview } = state
  const [link, setLink] = useState(draft)
  const keep = preview && link === active?.link
  const pending = request && request.mode !== 'refresh'
  const name = active?.theme.name
  const label = active?.theme.style === 'arcgis-pro' ? `${name} · ArcGIS Pro` : name
  return (
    <form
      className="lp-theme"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!pending && link.trim()) load(link.trim())
      }}
    >
      <div className="lp-theme-label">
        <label htmlFor={id} className="flex items-center gap-2 text-sm font-semibold">
          <Palette className="size-4 text-primary" aria-hidden="true" />
          Workspace theme
        </label>
        <span className="text-xs text-muted-foreground" role="status">
          {active ? `${label} · ${preview ? 'Preview' : 'Active'}` : 'Site theme'}
        </span>
      </div>
      <input
        id={id}
        type="url"
        autoComplete="off"
        spellCheck={false}
        maxLength={2048}
        className={FORM_ROW_INPUT_CLASS}
        placeholder="Paste a theme page link"
        value={link}
        onChange={(event) => setLink(event.target.value)}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!!pending || !link.trim()}>
          {pending ? 'Loading…' : keep ? 'Keep for this tool' : 'Load theme'}
        </Button>
        {(active || request || error) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setLink('')
              reset()
            }}
          >
            Use site theme
          </Button>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className="basis-full text-xs text-muted-foreground" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

/** The dialog behind "Switch workspace": one card per layout, the open one marked current. */
export function InterfaceChooser<L extends AnyLayout>({
  layouts,
  onChoose,
  current,
  onCancel,
}: {
  layouts: L[]
  onChoose: (layout: L) => void
  current: L
  onCancel: () => void
}) {
  const kit = useWorkspaceKit()
  const helpHref = kit.helpHref?.(current.id)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    node.showModal()
    return () => node.close()
  }, [])

  return (
    <dialog
      className="lp-chooser-dialog"
      ref={dialog}
      aria-labelledby={titleId}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <div className="lp-launcher">
        <div className="lp-launch-head">
          <div className="lp-mast">
            {kit.brand?.full}
            <h2 id={titleId}>Choose your workspace</h2>
          </div>
          {helpHref && (
            <a href={helpHref} target="_blank" rel="noopener">
              Workflow help
            </a>
          )}
          <button className="lp-close" onClick={onCancel} aria-label="Close interface chooser">
            <X size={18} />
          </button>
        </div>
        <WorkspaceThemeField />
        <div className="lp-cards">
          {layouts.map((layout) => {
            const { id, name, description, preview } = layout
            const Icon = layoutIcons[layout.icon as keyof typeof layoutIcons] ?? layoutIcons.panels
            const isCurrent = current.id === id
            return (
              <button
                key={id}
                className="lp-card"
                data-dock={layout.toolbar?.dock ?? 'none'}
                aria-label={`Open ${name}`}
                data-tutorial-id={kit.anchors?.interfaceOption?.(layout.id)}
                aria-current={isCurrent || undefined}
                onClick={() => onChoose(layout)}
              >
                <span className="lp-preview" aria-hidden="true">
                  {preview ? (
                    <img src={`${import.meta.env.BASE_URL}interface-previews/${preview}`} alt="" />
                  ) : (
                    <Icon className="lp-preview-icon" aria-hidden="true" />
                  )}
                </span>
                <span className="lp-card-content">
                  <span className="lp-card-name">
                    <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                    {name}
                    {isCurrent && <span className="lp-current">Current</span>}
                  </span>
                  <span className="lp-description">{description}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </dialog>
  )
}
