import { useState } from 'react'
import { Camera, Download, Ellipsis, EyeOff, Route } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { useMap } from '@/components/ui/map'
import { useNotifications } from '@/components/ui/notification'
import { savePicture } from './savePicture'

/** What else can be done with either map: a tour, a picture of it, and the map alone. */
export function SkiMapMenu({
  name,
  fileName,
  onTour,
  onExport,
  onHide,
  pictures,
}: {
  name: string
  fileName: string
  /** Undefined where the hill has no tour. */
  onTour?: () => void
  onExport?: () => void
  onHide: () => void
  /** False where the browser cannot save a file, as in Field's web view. */
  pictures: boolean
}) {
  const { map } = useMap()
  const notifications = useNotifications()
  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (!map || saving) return
    setSaving(true)
    try {
      await savePicture(map, { name, fileName })
    } catch (reason) {
      notifications.push({
        id: 'ski-picture',
        tone: 'error',
        message: reason instanceof Error ? reason.message : 'The picture could not be made.',
      })
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="flex flex-col overflow-hidden rounded-md border border-border bg-background shadow-sm">
      <ActionMenu
        label="Tour, picture and full view"
        trigger={<Ellipsis className="size-4" aria-hidden="true" />}
        triggerTitle="Tour, picture and full view"
        triggerClassName="flex size-11 items-center justify-center transition-colors hover:bg-accent dark:hover:bg-accent/40 workspace-desktop:size-8 touch:!size-11"
        items={[
          onTour && {
            id: 'tour',
            label: 'Guided tour',
            description: 'The camera goes round the hill',
            icon: <Route className="size-4" />,
            onSelect: onTour,
          },
          onExport && {
            id: 'print',
            label: 'Export trail map',
            description: 'Square sign or poster · PDF, SVG or PNG',
            icon: <Download className="size-4" />,
            onSelect: onExport,
          },
          pictures && {
            id: 'picture',
            label: saving ? 'Saving the picture…' : 'Save a picture',
            description: 'The map as it is now, with its credits',
            icon: <Camera className="size-4" />,
            disabled: saving,
            onSelect: () => void save(),
          },
          {
            id: 'hide',
            label: 'Hide the buttons',
            description: 'Only the map, until you bring them back',
            icon: <EyeOff className="size-4" />,
            onSelect: onHide,
          },
        ]}
      />
    </div>
  )
}
