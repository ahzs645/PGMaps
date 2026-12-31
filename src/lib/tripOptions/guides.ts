/**
 * The guide pages of a package, made ready to read on the page. An HTML guide is someone's program: it runs in a frame
 * with no origin of its own (`GUIDE_SANDBOX`), so it cannot read this site's storage or pages, under a policy that lets
 * it load pictures and nothing else. Its own pictures are written into it, and its links to other files of the package
 * are handed to the page. No DOM or network access here.
 */
import { toBase64 } from '../bytes'

/** What a guide may do: run, and open a link in a tab. Never `allow-same-origin`. */
export const GUIDE_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox'
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob: https:',
  'font-src data:',
  'connect-src data: blob:',
  "form-action 'none'",
].join('; ')

const PICTURES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  svg: 'image/svg+xml',
}
const pictureType = (path: string) => PICTURES[path.split('.').at(-1)?.toLowerCase() ?? '']

export const guideKind = (file: string): 'page' | 'markdown' | 'text' =>
  /\.html?$/i.test(file) ? 'page' : /\.md$/i.test(file) ? 'markdown' : 'text'

/** Where a link in `file` leads inside the package, or null when it leaves the package or its folder. */
export function linkedFile(file: string, href: string): { file: string; hash: string } | null {
  if (/^([a-z][a-z\d+.-]*:|\/|#|$)/i.test(href)) return null
  const [path, hash = ''] = href.split('#', 2)
  const parts = file.split('/').slice(0, -1)
  let decoded: string
  try {
    decoded = decodeURIComponent(path.split('?')[0])
  } catch {
    return null
  }
  for (const part of decoded.split('/')) {
    if (part === '..') {
      if (!parts.length) return null
      parts.pop()
    } else if (part && part !== '.') parts.push(part)
  }
  return parts.length ? { file: parts.join('/'), hash } : null
}

const SOURCE = /(<img\b[^>]*?\ssrc=")([^"]+)(")/gi
/** The pictures of the package a guide shows, by path from the trip file. */
export const guidePictures = (html: string, file: string): string[] => [
  ...new Set(
    [...html.matchAll(SOURCE)].flatMap(([, , src]) => {
      const path = linkedFile(file, src)?.file
      return path && pictureType(path) ? [path] : []
    }),
  ),
]

/** What a guide says to the page when a link to another file of the package is clicked. */
export interface GuideMessage {
  guideLink: string
}
export const readGuideMessage = (data: unknown): string | null => {
  const link = data && typeof data === 'object' ? (data as Partial<GuideMessage>).guideLink : undefined
  return typeof link === 'string' && link.length < 1000 ? link : null
}

/** Links within the guide stay with it, those to the web open a tab, and those to the package are the page's to open. */
const LINKS = `<script>addEventListener('click', (event) => {
  const link = event.target instanceof Element && event.target.closest('a[href]')
  if (!link || event.defaultPrevented) return
  const href = link.getAttribute('href')
  if (/^https?:/i.test(href)) {
    link.target = '_blank'
    link.rel = 'noreferrer'
  } else if (!/^([a-z][a-z\\d+.-]*:|#|$)/i.test(href)) {
    event.preventDefault()
    parent.postMessage({ guideLink: href }, '*')
  }
})</script>`

/** The page to put in the frame: its policy first, before anything of its own is read. */
export function guideDocument(html: string, file: string, pictures: Map<string, Uint8Array>): string {
  const shown = html.replace(SOURCE, (whole, before: string, src: string, after: string) => {
    const path = linkedFile(file, src)?.file
    const data = path && pictures.get(path)
    return data ? `${before}data:${pictureType(path)};base64,${toBase64(data)}${after}` : whole
  })
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">${LINKS}${shown}`
}
