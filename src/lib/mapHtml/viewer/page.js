/*
 * What both parts of a saved map's page use (docs/map-html.md): elements, icons, files, lengths and areas. Put into the
 * page as `grids.js` is.
 */
export const $ = (id) => document.getElementById(id)

export const ICONS = {
  chevron: '<path d="m6 9 6 6 6-6"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  home: '<path d="M3 11 12 3l9 8M5 9.5V21h14V9.5"/>',
  measure: '<path d="M3 16 16 3l5 5L8 21zM7 12l2 2M10 9l3 3M13 6l2 2"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 21h16"/>',
  tilt: '<path d="M12 3 3 8l9 5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
}
export const icon = (name, className = '') =>
  `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`

/** An element with its properties and children; text is always set as text. */
export function make(tag, props = {}, ...children) {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (name === 'html') element.innerHTML = value
    else if (name in element && !name.startsWith('aria')) element[name] = value
    else element.setAttribute(name, value)
  }
  element.append(...children.filter((child) => child !== null && child !== undefined))
  return element
}
export const button = (label, name, onclick, className = 'icon') =>
  make('button', { type: 'button', className, title: label, 'aria-label': label, html: icon(name), onclick })

/** Hands the reader a file. */
export function download(name, content, type) {
  const link = make('a', { href: URL.createObjectURL(new Blob([content], { type })), download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
/** A file name from what the reader calls a thing. */
export const fileStem = (label) =>
  label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'layer'

/** A labelled list to choose from: `options` as [value, text]. */
export const select = (label, options, value, onchange) => {
  const element = make(
    'select',
    { 'aria-label': label, onchange: () => onchange(element.value) },
    ...options.map(([key, text]) => make('option', { value: key }, text)),
  )
  element.value = value
  return element
}

const RADIUS = 6371008.8
const rad = (degrees) => (degrees * Math.PI) / 180
export function distance([lng1, lat1], [lng2, lat2]) {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(a)))
}
export function area(points) {
  let sum = 0
  points.forEach(([lng, lat], i) => {
    const [nextLng, nextLat] = points[(i + 1) % points.length]
    sum += rad(nextLng - lng) * (2 + Math.sin(rad(lat)) + Math.sin(rad(nextLat)))
  })
  return Math.abs((sum * RADIUS * RADIUS) / 2)
}
export const figure = (value, digits) => value.toLocaleString('en-CA', { maximumFractionDigits: digits })
export const lengthText = (m) => (m < 1000 ? `${figure(m, 0)} m` : `${figure(m / 1000, m < 10000 ? 2 : 1)} km`)
export const areaText = (m2) =>
  m2 < 10000 ? `${figure(m2, 0)} m²` : m2 < 1e7 ? `${figure(m2 / 10000, 1)} ha` : `${figure(m2 / 1e6, 1)} km²`
