import { useStoryLanguage } from '@pgmaps/geo-toolkit/stories/StoryLanguageProvider'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ToolbarInfoButton } from '@/components/ui/toolbar-info-button'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { usePublicationMaps } from '@/features/publication/usePublicationMaps'
import { packageLinkHref } from '@/lib/dataUrl'
import { downloadProjectPackage, type ProjectPackage } from '@/lib/projectPackages'
import type { storyPublicationSources } from './storyPublication'

interface Props {
  project: ProjectPackage
  source: ProjectPackage
  publication: ReturnType<typeof storyPublicationSources>
}

/** Use the same slot beside search as other maps' dataset information. */
export function StorySourceInfo({ project, source, publication }: Props) {
  const fr = useStoryLanguage().locale.startsWith('fr')
  const [open, setOpen] = useState(false)
  const { open: openPublication, dialog } = usePublicationMaps(publication.sources)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const findSlot = () => {
      const target = document.getElementById('dataset-info-toolbar-slot')
      if (target) setSlot(target)
      return target
    }
    if (findSlot()) return
    // Also support shells that mount the toolbar after the story.
    const observer = new MutationObserver(() => {
      if (findSlot()) observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])
  if (!slot) return dialog
  const info = createPortal(
    <PanelDialog
      open={open}
      onOpenChange={setOpen}
      size="md"
      title={fr ? 'Sources et interprétation' : 'Sources and interpretation'}
      subtitle={project.title}
      trigger={
        <ToolbarInfoButton
          aria-label={fr ? 'Sources et téléchargements' : 'Sources and downloads'}
          title={fr ? 'Sources et téléchargements' : 'Sources and downloads'}
        />
      }
      contentProps={{
        onKeyDown: (event) => {
          // Also handle Escape during the opening frame, before the modal's
          // document-level dismissable-layer listener has settled.
          if (event.key === 'Escape') {
            event.preventDefault()
            setOpen(false)
          }
        },
      }}
      footer={
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => downloadProjectPackage(source)}>
            {fr ? 'Télécharger le récit (JSON)' : 'Download story JSON'}
          </Button>
          {publication.sources.length > 0 && (
            <Button
              onClick={() => {
                setOpen(false)
                openPublication()
              }}
            >
              {fr ? 'Carte pour publication' : 'Publication map'}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {(publication.sources.length > 0 || publication.issues.length > 0) && (
          <div className="space-y-1 text-sm">
            {publication.sources.length > 0 && (
              <p>
                {fr
                  ? 'Imprimez les couches GeoJSON visibles dans toute leur étendue ou ouvrez-les dans QGIS. Les filtres du récit s’appliquent. Le fond de carte et les couches de tuiles sont exclus.'
                  : 'Print visible GeoJSON layers at their full extent or open them in QGIS. Story filters apply. The basemap and tile layers are excluded.'}
              </p>
            )}
            {publication.issues.map((issue, i) => (
              <p key={i} className="text-xs text-muted-foreground">
                {issue}
              </p>
            ))}
          </div>
        )}
        <p className="text-sm leading-6 text-muted-foreground">{project.sourceNote}</p>
        {project.details?.map((detail, index) => (
          <p key={index} className="text-sm leading-6 text-muted-foreground">
            {detail}
          </p>
        ))}
        <ul className="space-y-2 text-sm">
          {project.links
            ?.filter((link) => /^(https?:\/\/|\/(?!\/))/.test(link.href))
            .map((link) => (
              <li key={link.href}>
                <a className="text-primary underline underline-offset-4" href={packageLinkHref(link.href)}>
                  {link.label}
                </a>
              </li>
            ))}
        </ul>
      </div>
    </PanelDialog>,
    slot,
  )
  return (
    <>
      {info}
      {dialog}
    </>
  )
}
