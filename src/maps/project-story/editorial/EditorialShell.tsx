import { type ReactNode, type ComponentProps, useEffect, useState } from 'react'
import { readStoryLocation } from '@/lib/mapApps/links'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { WorkspaceProvider, useWorkspace } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { StoryChapterNavigation, useChapterNavigation } from './components/StoryChapterNavigation'
import { useSectionUrl } from './components/useSectionUrl'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import './EditorialStory.css'
function EditorialShellContent({
  title,
  onBack,
  scrollRoot,
  chapters,
  cover,
  children,
  sectionUrl = false,
}: {
  title: string
  onBack: () => void
  scrollRoot: ReadonlyRef<HTMLDivElement>
  chapters: { id: string; label: string }[]
  cover?: ReactNode
  children: ReactNode
  sectionUrl?: boolean
}) {
  const workspace = useWorkspace()
  useSectionUrl(
    scrollRoot,
    sectionUrl,
    chapters.map((chapter) => chapter.id),
  )
  const { active: chapter, scroll } = useChapterNavigation(scrollRoot, chapters)
  const [section] = useState(() =>
    !sectionUrl && typeof window !== 'undefined' ? readStoryLocation('', window.location.hash).section : undefined,
  )
  const linkedChapter = chapters.some((chapter) => chapter.id === section)
  // A link from Field can target an authored stop even when automatic
  // URL updates are disabled. Never scroll to an unrelated page element.
  useEffect(() => {
    const root = scrollRoot.current
    if (!root || !section || sectionUrl) return
    const target = document.getElementById(section)
    if (target && root.contains(target) && (target.hasAttribute('data-story-section') || linkedChapter))
      target.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [scrollRoot, sectionUrl, section, linkedChapter])
  return (
    <div className="editorial-workspace">
      <div className="editorial-project-toolbar" aria-label="Project navigation">
        <ProjectBackButton onBack={onBack} />
        <button className="editorial-project-title" aria-label={`${title}: Return to top`} onClick={() => scroll()}>
          {title}
        </button>
      </div>
      <div
        ref={scrollRoot}
        className="editorial-story"
        data-field-article
        data-field-section={sectionUrl ? undefined : chapter}
        data-theme={workspace?.theme}
        data-testid="editorial-story"
        aria-label={title}
      >
        {cover}
        <StoryChapterNavigation chapters={chapters} active={chapter} onSelect={scroll} />
        {children}
      </div>
    </div>
  )
}

/** Imported documents enter outside SharedMapLayout; retain the application's viewport presentation. */
export function EditorialShell(props: ComponentProps<typeof EditorialShellContent>) {
  const workspace = useWorkspace()
  const { resolvedTheme } = useTheme()
  if (workspace) return <EditorialShellContent {...props} />
  return (
    <WorkspaceProvider
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      eventTarget={typeof window === 'undefined' ? undefined : window}
      placement="viewport"
      responsive="viewport"
      toolbar={
        typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-map-mobile-toolbar="true"]')
      }
      onDialogOpenChange={(hidden) =>
        window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden } }))
      }
    >
      <EditorialShellContent {...props} />
    </WorkspaceProvider>
  )
}
