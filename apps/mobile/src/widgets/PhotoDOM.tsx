'use dom'
import type { DOMProps } from 'expo/dom'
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
}: {
  tool: Tool
  color: string
  text: string
  image: string
  ink: Ink
  height: number
  dom?: DOMProps
  onStroke(stroke: Ink[number]): Promise<void>
}) {
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden' }}>
      <PhotoMarkup tool={tool} color={color} text={text} image={image} ink={ink} height={height} onStroke={onStroke} />
    </div>
  )
}
