'use dom'
import type { DOMProps } from 'expo/dom'
import { InkControls, useInkEdit } from '@/components/field-notes/InkEdit'
import { PhotoMarkup } from '@/components/field-notes/PhotoMarkup'
import type { Tool } from '@/lib/fieldNotes/markup'
import type { Ink } from '@/lib/fieldNotes/notebook'
export default function PhotoDOM({
  image,
  tool,
  color,
  text,
  ink,
  height,
  onStroke,
  onEdit,
}: {
  tool: Tool
  color: string
  text: string
  image: string
  ink: Ink
  height: number
  dom?: DOMProps
  onEdit(ink: Ink): Promise<void>
  onStroke(stroke: Ink[number]): Promise<void>
}) {
  const edit = useInkEdit(ink, (next) => void onEdit(next))
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'auto' }}>
      <PhotoMarkup
        edit={tool === 'Edit' ? edit : undefined}
        tool={tool}
        color={color}
        text={text}
        image={image}
        ink={ink}
        height={height}
        onStroke={onStroke}
      />
      {tool === 'Edit' && <InkControls edit={edit} />}
    </div>
  )
}
