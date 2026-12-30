import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { DirectoryIcon } from '../../../scripts/indoor-maps/directory/build.mjs'
import { placeIcons } from './placeIcons'
import { logoUrl, type LogoOverlay } from './placeLogos'
import { signPlate } from './presentation'

const pictures = new Map<string, { image: HTMLImageElement; ready: boolean }>()

/** An icon as the address of a picture, for a canvas, which cannot draw a component. */
function iconUrl(name: DirectoryIcon, color: string) {
  const box = document.createElement('div')
  const root = createRoot(box)
  flushSync(() => root.render(createElement(placeIcons[name].icon, { size: 64, color, strokeWidth: 2.25 })))
  const svg = box.innerHTML
  root.unmount()
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}

/** The picture of a label's `mark` once it has loaded. `changed` is called when it has. */
export function markPicture(
  mark: string,
  changed: () => void,
  logos: LogoOverlay | undefined,
  dark: boolean,
): HTMLImageElement | undefined {
  const { icon } = signPlate(dark)
  // One changed in the editor is another picture under the same name, and so is an icon in another colour.
  const isLogo = mark.startsWith('logo/')
  const key = mark + ' ' + (isLogo ? (logos && logoUrl(mark.slice(5), 'map', logos)) || '' : icon)
  const kept = pictures.get(key)
  if (kept) return kept.ready ? kept.image : undefined
  const [kind, name] = mark.split('/')
  const url =
    kind === 'logo'
      ? logoUrl(name, 'map', logos)
      : name in placeIcons
        ? iconUrl(name as DirectoryIcon, icon)
        : undefined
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
