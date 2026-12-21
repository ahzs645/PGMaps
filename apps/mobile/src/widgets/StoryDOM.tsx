'use dom'

import type { DOMProps } from 'expo/dom'
import { useState } from 'react'
import type { StoryItem } from '../projects/documents'

// Only approved public video and image assets use the media bridge.
type Asset = Exclude<StoryItem, { type: 'diagram' }>
export default function StoryDOM({ item }: { item: Asset; dom?: DOMProps }) {
  return <StoryContent item={item} key={item.src} />
}
function StoryContent({ item }: { item: Asset }) {
  const [error, fail] = useState(false)
  if (error)
    return (
      <p>
        {item.src.startsWith('data:')
          ? 'Media unavailable in this download.'
          : 'Media unavailable. Check the connection or open the full story.'}
      </p>
    )
  return (
    <>
      <style>
        {
          'html{color-scheme:light dark;font:15px system-ui}body{margin:0}img,video{display:block;width:100%;height:100vh;object-fit:contain}'
        }
      </style>
      {item.type === 'video' ? (
        <video controls playsInline preload="none" src={item.src} onError={() => fail(true)} />
      ) : (
        <img src={item.src} alt={item.label} onError={() => fail(true)} />
      )}
    </>
  )
}
