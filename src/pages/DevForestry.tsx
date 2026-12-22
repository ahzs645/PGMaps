import { Link } from 'react-router-dom'
import { TreePine } from 'lucide-react'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { usePlanWorkspace } from '@/components/forestry/PlanWorkspace'
import { Button } from '@/components/ui/button'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import PlanPanel from './forestry-plan/PlanPanel'
import { WORKSPACE_PATH } from './forestry-plan/workspace/mode'

export default function DevForestry() {
  useDocumentTitle('Forestry tools · PGMaps')
  // The workspace's own tabs lead to the tools, so its Plan shows the plan alone.
  if (usePlanWorkspace())
    return (
      <div className="container mx-auto pgmaps-toolbar-inset py-4 md:py-6">
        <h1 className="sr-only">Forestry plan</h1>
        <PlanPanel />
      </div>
    )
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        <ToolPageHeader
          className="mb-5"
          back={<DevLibraryBackLink />}
          eyebrow="Forestry"
          eyebrowIcon={TreePine}
          eyebrowClassName="text-muted-foreground"
          title="Forestry tools"
          description="Start with a block, a road or both. Check them against timber, water, views and the rules, then compare schedules."
          aside={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to="/dev/forestry/tools">All tools</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                title="The plan and its tools on one bar, with your block kept with you"
              >
                <Link to={WORKSPACE_PATH}>Open the combined workspace</Link>
              </Button>
            </div>
          }
        />
        <PlanPanel />
      </div>
    </div>
  )
}
