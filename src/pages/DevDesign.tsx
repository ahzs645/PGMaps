import { useEffect, useState } from 'react'
import {
  BookOpen,
  Palette,
  MapPin,
  Spline,
  Shapes,
  SlidersHorizontal,
  Search,
  Settings as Gear,
  FolderOpen,
  Share2,
  Undo2,
  Redo2,
  Eye,
  Save,
  X,
  Copy,
  Pointer,
  PanelLeft,
  RotateCw,
} from 'lucide-react'
import { MapSidebarShell, InlineAlert } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { useClipboardText } from '@/hooks/useClipboardText'
import { MarkerFlyout, PathFlyout, Areas, useMapEditor } from '@/components/map-editor'
import { DesignMap } from '@/components/map-editor/DesignMap'
import { Action, Swatches } from '@/components/map-editor/fields'
import { StoryEditor } from '@/components/map-editor/Story'
import { Layers } from '@/components/map-editor/Layers'
import { Settings, Search as Find } from '@/components/map-editor/Settings'
import { ColorsPanel } from '@/components/map-editor/ColorsPanel'
import { assetURL } from '@/components/map-editor/document'
import { designURL } from '@/components/map-editor/storage'
import { Files } from '@/components/map-editor/Files'
import { Share } from '@/components/map-editor/Share'
import '@/components/map-editor/lab.css'

const panels = [
  ['story', 'Story', 'Story layouts', BookOpen],
  ['colors', 'Colors', 'Theme & colors', Palette],
  ['markers', 'Marker', 'Marker tool', MapPin],
  ['paths', 'Path', 'Path tool', Spline],
  ['areas', 'Area', 'Area tool', Shapes],
  ['layers', 'Style', 'Style', SlidersHorizontal],
  ['items', 'Find', 'Map elements', Search],
  ['files', 'Files', 'Save & import', FolderOpen],
  ['share', 'Share', 'Share & export', Share2],
  ['settings', 'Settings', 'Settings', Gear],
] as const
export default function DevDesign() {
  const ed = useMapEditor()
  const { doc, preview, embed } = ed
  const { settings: v, theme: t, studio: s } = doc
  const [hide, collapse] = useState(false)
  const [menu, show] = useState(false)
  const [device, size] = useState<[number, number] | null>(null)
  const clipboard = useClipboardText()
  const swatches = [
    ...new Set([
      t.primaryColor,
      t.backgroundColor,
      t.waterColor,
      t.landcoverColor,
      t.roadColor,
      t.labelColor,
      t.textPrimary,
      t.articleBackground,
      '#ffffff',
      '#000000',
      ...s.markers.flatMap((m) => [m.color1, m.color2]),
      ...s.paths.flatMap((p) => p.fillColors),
      ...s.areas.flatMap((a) => [a.fill, a.stroke]),
    ]),
  ].slice(0, 36)
  const active = panels.find((p) => p[0] === ed.panel)!
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        ed.cancel()
        ed.setSelection([])
        show(false)
        if (preview && !embed) ed.setPreview(false)
        return
      }
      if (preview) return
      const target = e.target as HTMLElement | null
      const writing = target?.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target?.tagName ?? '')
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 's') {
          e.preventDefault()
          ed.save()
          ed.download()
        }
        if (!writing && e.key.toLowerCase() === 'z') {
          e.preventDefault()
          if (e.shiftKey) ed.redo()
          else ed.undo()
        }
      } else if (!writing && (e.key === 'Delete' || e.key === 'Backspace') && ed.selection.length) {
        e.preventDefault()
        ed.remove()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  useEffect(() => {
    if (!preview) return
    const title = document.title
    const icon = document.createElement('link')
    const description = document.createElement('meta')
    icon.rel = 'icon'
    if (v.icon) {
      icon.href = assetURL(s, v.icon)
      document.head.append(icon)
    }
    if (v.description) {
      description.name = 'description'
      description.content = v.description
      document.head.append(description)
    }
    document.title = v.shareTitle || doc.meta.title
    return () => {
      icon.remove()
      description.remove()
      document.title = title
    }
  }, [preview, v.shareTitle, v.icon, v.description, s, doc.meta.title])
  const enter = () => {
    ed.cancel()
    ed.setSelection([])
    ed.setPreview(true)
  }
  const copy = async () => {
    const url = designURL(doc)
    if (!url) {
      ed.notify('This map is too large for a link. Transfer the JSON file from Files.')
      return
    }
    const result = await clipboard.copy(url)
    ed.notify(
      result
        ? 'Share URL copied. Anyone with this link can read the saved content.'
        : 'Copy the link manually from Share.',
    )
  }
  if (ed.pending)
    return (
      <div role="status" className="p-6">
        Opening local design…
      </div>
    )
  const title = ed.selected ? 'Edit ' + ed.panel.slice(0, -1) : active[2]
  const scale = Math.max(0.5, Math.min(2, Number(ed.params.get('scale')) || 1))
  return (
    <Swatches.Provider value={swatches}>
      <div
        className={
          'design-lab ' + (preview ? 'preview ' : '') + (hide ? 'panels-hidden ' : '') + (embed ? 'embedded' : '')
        }
      >
        {!preview && (
          <header className="lab-top">
            <Button
              aria-label="Toggle editor"
              title="Toggle editor"
              size="icon"
              variant="ghost"
              onClick={() => collapse(!hide)}
            >
              <PanelLeft />
            </Button>
            <b className="lab-brand">Design Lab</b>
            <span className="lab-save">
              {ed.saveFailed
                ? 'Save failed'
                : ed.saved !== doc
                  ? ed.autosave
                    ? 'Saving…'
                    : 'Unsaved'
                  : ed.localOnly
                    ? 'Saved locally'
                    : ed.canUndo
                      ? 'Saved'
                      : 'Ready'}
            </span>
            <div className="flex-1" />
            <Button
              aria-label="Undo"
              title="Undo"
              size="icon"
              variant="ghost"
              disabled={!ed.canUndo}
              onClick={() => {
                ed.cancel()
                ed.setSelection([])
                ed.undo()
              }}
            >
              <Undo2 />
            </Button>
            <Button aria-label="Redo" title="Redo" size="icon" variant="ghost" disabled={!ed.canRedo} onClick={ed.redo}>
              <Redo2 />
            </Button>
            <Button aria-label="Save in browser" title="Save in browser" size="icon" variant="ghost" onClick={ed.save}>
              <Save />
            </Button>
            <Button aria-label="Copy share URL" title="Copy share URL" size="icon" variant="ghost" onClick={copy}>
              <Copy />
            </Button>
            <Button size="sm" onClick={enter}>
              <Eye size={15} />
              Preview
            </Button>
          </header>
        )}
        <div className="lab-body">
          {!preview && !hide && (
            <>
              <nav aria-label="Design tools" className="lab-rail">
                <button aria-label="Select / move" title="Select / move" onClick={() => ed.navigate('items')}>
                  <Pointer />
                  Select
                </button>
                {panels.map(([id, label, full, Icon]) => (
                  <button
                    aria-label={full}
                    key={id}
                    title={full}
                    aria-pressed={ed.panel === id}
                    onClick={() => ed.navigate(id)}
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
              </nav>
              <aside className="lab-sidebar">
                <MapSidebarShell
                  key={ed.panel + (ed.selected?.id ?? '')}
                  title={title}
                  titleClassName="text-base"
                  headerClassName="py-2.5 px-4"
                  scrollClassName="p-4 pt-3"
                  className="shadow-none"
                  actions={
                    ed.selected ? (
                      <Button variant="ghost" size="sm" aria-label="Deselect" onClick={() => ed.setSelection([])}>
                        <X size={15} />
                      </Button>
                    ) : undefined
                  }
                >
                  {ed.panel === 'story' ? (
                    <StoryEditor ed={ed} />
                  ) : ed.panel === 'colors' ? (
                    <ColorsPanel ed={ed} />
                  ) : ed.panel === 'markers' ? (
                    <MarkerFlyout editor={ed} />
                  ) : ed.panel === 'paths' ? (
                    <PathFlyout editor={ed} />
                  ) : ed.panel === 'areas' ? (
                    <Areas ed={ed} />
                  ) : ed.panel === 'layers' ? (
                    <Layers ed={ed} />
                  ) : ed.panel === 'items' ? (
                    <Find ed={ed} />
                  ) : ed.panel === 'files' ? (
                    <Files ed={ed} />
                  ) : ed.panel === 'share' ? (
                    <Share ed={ed} copy={copy} device={device} size={size} enter={enter} />
                  ) : (
                    <Settings ed={ed} />
                  )}
                </MapSidebarShell>
              </aside>
            </>
          )}
          <div className="lab-workspace">
            {preview && !embed && (
              <div className="lab-preview-bar" style={{ color: v.shareColor, backgroundColor: v.shareBackground }}>
                {v.icon && <img src={assetURL(s, v.icon)} className="size-7 rounded" alt="" />}
                <div className="mr-auto min-w-0">
                  <strong className="block truncate">{v.shareTitle || doc.meta.title}</strong>
                  {v.description && <p className="truncate text-xs">{v.description}</p>}
                </div>
                {device && (
                  <Action onClick={() => size([device[1], device[0]])}>
                    <RotateCw size={14} />
                    Rotate
                  </Action>
                )}
                {v.menu && <Action onClick={() => show(!menu)}>Explore</Action>}
                <Action
                  onClick={() => {
                    ed.setPreview(false)
                    show(false)
                  }}
                >
                  Edit map
                </Action>
              </div>
            )}
            {menu && preview && (
              <aside className="lab-menu">
                <Find ed={ed} />
              </aside>
            )}
            <div className="lab-frame">
              <div
                className="lab-viewport"
                style={
                  preview && device && !embed
                    ? { width: device[0], height: device[1] }
                    : embed
                      ? { zoom: scale }
                      : undefined
                }
              >
                <DesignMap ed={ed} />
              </div>
            </div>
          </div>
        </div>
        {ed.message && (
          <div className="lab-message" role="status">
            <InlineAlert>
              <div className="flex items-center gap-3">
                {ed.message}
                <button aria-label="Dismiss message" onClick={() => ed.notify('')}>
                  <X size={15} />
                </button>
              </div>
            </InlineAlert>
          </div>
        )}
      </div>
    </Swatches.Provider>
  )
}
