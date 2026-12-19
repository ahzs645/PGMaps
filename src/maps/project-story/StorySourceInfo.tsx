import { useStoryLanguage } from '@pgmaps/geo-toolkit/stories/StoryLanguageProvider'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ToolbarInfoButton } from '@/components/ui/toolbar-info-button'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { packageLinkHref } from '@/lib/dataUrl'
import { downloadProjectPackage, type ProjectPackage } from '@/lib/projectPackages'

/** Use the same slot beside search as other maps' dataset information. */
export function StorySourceInfo({ project, source = project }: { project: ProjectPackage; source?: ProjectPackage }) {
  const fr = useStoryLanguage().locale.startsWith('fr')
  const [open, setOpen] = useState(false)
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
  if (!slot) return null
  return createPortal(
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
        <Button variant="outline" className="w-full sm:w-auto" onClick={() => downloadProjectPackage(source)}>
          {fr ? 'Télécharger le récit (JSON)' : 'Download story JSON'}
        </Button>
      }
    >
      <div className="space-y-4">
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
}
