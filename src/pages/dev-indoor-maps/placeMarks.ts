import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { DirectoryIcon } from '../../../scripts/indoor-maps/directory/build.mjs'
import { placeIcons } from './placeIcons'
import { logoUrl, type LogoOverlay } from './placeLogos'

const pictures = new Map<string, { image: HTMLImageElement; ready: boolean }>()

/** An icon as the address of a picture, for a canvas, which cannot draw a component. */
function iconUrl(name: DirectoryIcon) {
  const box = document.createElement('div')
  const root = createRoot(box)
  flushSync(() => root.render(createElement(placeIcons[name].icon, { size: 64, color: '#1f4e5f', strokeWidth: 2.25 })))
  const svg = box.innerHTML
  root.unmount()
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}

/** The picture of a label's `mark` once it has loaded. `changed` is called when it has. */
export function markPicture(mark: string, changed: () => void, logos?: LogoOverlay): HTMLImageElement | undefined {
  // One changed in the editor is another picture under the same name.
  const key = logos && mark.startsWith('logo/') ? mark + ' ' + (logoUrl(mark.slice(5), 'map', logos) ?? '') : mark
  const kept = pictures.get(key)
  if (kept) return kept.ready ? kept.image : undefined
  const [kind, name] = mark.split('/')
  const url =
    kind === 'logo' ? logoUrl(name, 'map', logos) : name in placeIcons ? iconUrl(name as DirectoryIcon) : undefined
  if (!url) return undefined
  const image = new Image()
  const picture = { image, ready: false }
  pictures.set(key, picture)
  image.onload = () => {
    picture.ready = true
    changed()
  }
  image.src = url
  return undefined
}
