'use dom'

import type { DOMProps } from 'expo/dom'
import { useState } from 'react'
import { RadialHierarchy } from '../../../../packages/geo-toolkit/src/stories/diagrams/RadialHierarchy'
import { CategoryDotDiagram } from '../../../../packages/geo-toolkit/src/stories/diagrams/CategoryDotDiagram'
import type { StoryItem } from '../projects/documents'

// Bundled diagram components and inert media tags only. The native host supplies an
// approved public asset URL, never page HTML, local observations or location.
export default function StoryDOM({ item }: { item: StoryItem; dom?: DOMProps }) {
  return (
    <StoryContent item={item} key={JSON.stringify(item.type === 'diagram' ? [item.label, item.stepId] : item.src)} />
  )
}
function StoryContent({ item }: { item: StoryItem }) {
  const [selected, onSelect] = useState<string | null>(null)
  const [error, fail] = useState(false)
  if (error) return <p>Media unavailable. Check the connection or open the full story.</p>
  const props =
    item.type === 'diagram' ? { categories: item.categories, selectedCategory: selected, onSelect } : undefined
  return (
    <>
      <style>{`
 :root{color-scheme:light dark;font:15px system-ui}body,figure{margin:0}
 svg,img,video{display:block;width:100%;max-height:260px;object-fit:contain}
 button{border:0;border-radius:10px;padding:9px;margin:3px;font:inherit}
 button[aria-pressed=true]{background:#155cbd;color:white}ul{padding-left:12px;list-style:none}
 h3{margin:4px 0}.story-category-controls span{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px}
 `}</style>
      {item.type === 'diagram' ? (
        item.diagram.type === 'category-dots' ? (
          <CategoryDotDiagram {...props!} diagram={item.diagram} stepId={item.stepId} />
        ) : (
          <RadialHierarchy {...props!} {...item.diagram} />
        )
      ) : item.type === 'video' ? (
        <video controls playsInline preload="none" src={item.src} onError={() => fail(true)} />
      ) : (
        <img src={item.src} alt={item.label} onError={() => fail(true)} />
      )}
    </>
  )
}
