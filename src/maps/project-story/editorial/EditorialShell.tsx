import { type ReactNode, type ComponentProps } from 'react'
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
