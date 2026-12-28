/**
 * Page-made markup (a legend, a marker, a hover card) as markup that looks the same with none of this site's
 * stylesheets: each element's computed style becomes a short class, shared by every element that looks alike.
 *
 * Styles are read in a hidden copy beside the original. Under `display: none` a computed width is what the page
 * asked for (`auto`, `50%`), not the pixels it came to, so the copy still wraps and grows in the saved page.
 * Browser-only.
 */

/** Read against the parent: written only where an element changes it. */
const INHERITED = [
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-variant-numeric',
  'font-feature-settings',
  'letter-spacing',
  'line-height',
  'text-align',
  'text-transform',
  'text-shadow',
  'white-space',
  'overflow-wrap',
  'word-break',
  'visibility',
  'direction',
  'list-style-type',
  'border-collapse',
  'border-spacing',
]

/** Read against CSS's initial value, which the saved page's reset gives every frozen element. */
const OWN: Readonly<Record<string, string>> = {
  display: 'inline',
  position: 'static',
  top: 'auto',
  right: 'auto',
  bottom: 'auto',
  left: 'auto',
  'z-index': 'auto',
  'box-sizing': 'content-box',
  width: 'auto',
  height: 'auto',
  'min-width': 'auto',
  'min-height': 'auto',
  'max-width': 'none',
  'max-height': 'none',
  'aspect-ratio': 'auto',
  'margin-top': '0px',
  'margin-right': '0px',
  'margin-bottom': '0px',
  'margin-left': '0px',
  'padding-top': '0px',
  'padding-right': '0px',
  'padding-bottom': '0px',
  'padding-left': '0px',
  'border-top-width': '0px',
  'border-right-width': '0px',
  'border-bottom-width': '0px',
  'border-left-width': '0px',
  'border-top-left-radius': '0px',
  'border-top-right-radius': '0px',
  'border-bottom-right-radius': '0px',
  'border-bottom-left-radius': '0px',
  'background-color': 'rgba(0, 0, 0, 0)',
  'background-image': 'none',
  'background-size': 'auto',
  'background-position': '0% 0%',
  'background-repeat': 'repeat',
  'box-shadow': 'none',
  opacity: '1',
  'overflow-x': 'visible',
  'overflow-y': 'visible',
  'flex-direction': 'row',
  'flex-wrap': 'nowrap',
  'flex-grow': '0',
  'flex-shrink': '1',
  'flex-basis': 'auto',
  'align-items': 'normal',
  'align-self': 'auto',
  'align-content': 'normal',
  'justify-content': 'normal',
  'justify-items': 'normal',
  'justify-self': 'auto',
  'column-gap': 'normal',
  'row-gap': 'normal',
  order: '0',
  'grid-template-columns': 'none',
  'grid-template-rows': 'none',
  'grid-auto-flow': 'row',
  'grid-column-start': 'auto',
  'grid-column-end': 'auto',
  'grid-row-start': 'auto',
  'grid-row-end': 'auto',
  transform: 'none',
  'transform-origin': '50% 50%',
  rotate: 'none',
  translate: 'none',
  scale: 'none',
  'text-overflow': 'clip',
  'text-decoration-line': 'none',
  'vertical-align': 'baseline',
  'object-fit': 'fill',
  'clip-path': 'none',
  'mask-image': 'none',
  filter: 'none',
  'mix-blend-mode': 'normal',
  'table-layout': 'auto',
  '-webkit-line-clamp': 'none',
  '-webkit-box-orient': 'horizontal',
}
const SIDES = ['top', 'right', 'bottom', 'left']
/** SVG keeps its geometry attributes; only its paint can come from a stylesheet. */
const SVG_PAINT = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
]
const CONTROLS =
  'script, style, link, iframe, object, embed, input, select, textarea, [data-map-popup-close], [role="slider"]'
const KEPT_ATTRIBUTES = new Set(['title', 'aria-label', 'aria-hidden', 'alt', 'colspan', 'rowspan', 'lang', 'dir'])
const URL_IN_CSS = /url\("([^"]+)"\)/g

export interface FrozenBook {
  /** The element as it looks now. `root` styles replace its own, for a panel the saved page places itself. */
  element(source: Element, root?: Readonly<Record<string, string>>): string
  /** A marker as it looks now. A button in one is the marker itself, so it stays even when it has no words. */
  marker(source: Element, root?: Readonly<Record<string, string>>): string
  /** A string of the page's HTML, as it looks inside `within`. */
  html(source: string): string
  /** The classes the frozen markup uses. */
  css(): string
  /** Addresses the frozen markup and its classes name. */
  readonly urls: ReadonlySet<string>
  dispose(): void
}

export function createFrozenBook(within: HTMLElement): FrozenBook {
  const document = within.ownerDocument
  const view = document.defaultView!
  const classes = new Map<string, string>()
  const known = new Map<string, string>()
  const urls = new Set<string>()
  const strings = document.createElement('div')
  strings.style.display = 'none'
  strings.setAttribute('aria-hidden', 'true')
  within.append(strings)

  const named = (rules: string) => {
    let name = classes.get(rules)
    if (!name) classes.set(rules, (name = `s${classes.size.toString(36)}`))
    return name
  }

  const read = (element: Element, parent: CSSStyleDeclaration | null, root?: Readonly<Record<string, string>>) => {
    const style = view.getComputedStyle(element)
    const rules: string[] = []
    const put = (name: string, value: string) => {
      if (!root || !(name in root)) rules.push(`${name}:${value}`)
    }
    if (element instanceof view.SVGElement) {
      for (const name of SVG_PAINT) {
        const value = style.getPropertyValue(name)
        if (value && (!parent || value !== parent.getPropertyValue(name))) put(name, value)
      }
      if (element.localName === 'svg')
        for (const name of [
          'display',
          'position',
          'width',
          'height',
          'flex-shrink',
          'margin-top',
          'transform',
          'overflow-x',
        ]) {
          const value = style.getPropertyValue(name)
          if (value && value !== OWN[name]) put(name, value)
        }
    } else {
      for (const name of INHERITED) {
        const value = style.getPropertyValue(name)
        if (value && (!parent || value !== parent.getPropertyValue(name))) put(name, value)
      }
      for (const [name, initial] of Object.entries(OWN)) {
        const value = style.getPropertyValue(name)
        if (value && value !== initial) put(name, value)
      }
      for (const side of SIDES)
        if (parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0) {
          put(`border-${side}-style`, style.getPropertyValue(`border-${side}-style`))
          put(`border-${side}-color`, style.getPropertyValue(`border-${side}-color`))
        }
    }
    for (const [name, value] of Object.entries(root ?? {})) rules.push(`${name}:${value}`)
    const text = rules.join(';')
    for (const match of text.matchAll(URL_IN_CSS)) urls.add(match[1])
    return { name: named(text), style }
  }

  /** Reads every style first and only then writes, so no write changes a later reading. */
  const convert = (copy: Element, cache: boolean, root?: Readonly<Record<string, string>>, marker = false) => {
    const looks: { element: Element; name: string }[] = []
    const visit = (element: Element, parent: () => CSSStyleDeclaration | null, path: string, top: boolean) => {
      const shallow = cache ? (element.cloneNode(false) as Element).outerHTML : ''
      const key = cache
        ? `${path}>${shallow}${element.previousElementSibling ? '' : '^'}${element.nextElementSibling ? '' : '$'}`
        : ''
      let name = cache ? known.get(key) : undefined
      let style: CSSStyleDeclaration | null = null
      if (!name) {
        const made = read(element, parent(), top ? root : undefined)
        name = made.name
        style = made.style
        if (cache) known.set(key, name)
      }
      looks.push({ element, name })
      const own = () => (style ??= view.getComputedStyle(element))
      for (const child of Array.from(element.children)) visit(child, own, key, false)
    }
    visit(copy, () => null, '', true)
    for (const { element, name } of looks) {
      const svg = element instanceof view.SVGElement
      for (const { name: attribute, value } of Array.from(element.attributes)) {
        if (attribute === 'src' && element.localName === 'img') {
          const address = new URL(value, document.baseURI).href
          element.setAttribute('src', address)
          urls.add(address)
        } else if (attribute === 'href' && element.localName === 'a') {
          if (/^(https?:|mailto:|tel:)/.test((element as HTMLAnchorElement).href)) {
            element.setAttribute('href', (element as HTMLAnchorElement).href)
            element.setAttribute('target', '_blank')
            element.setAttribute('rel', 'noreferrer')
          } else element.removeAttribute('href')
        } else if (
          svg
            ? /^on|^(class|style|tabindex|role)$/.test(attribute) || attribute.startsWith('data-')
            : !KEPT_ATTRIBUTES.has(attribute)
        )
          element.removeAttribute(attribute)
      }
      element.setAttribute('class', name)
    }
    // A button does nothing in the saved page: a legend's keeps its words, and its chevrons and commands go.
    for (const button of Array.from(copy.querySelectorAll('button'))) {
      const words = button.textContent?.trim() ?? ''
      if (!marker && (!words || /^(all|none|show all|hide all|clear|reset|edit)$/i.test(words))) {
        button.remove()
        continue
      }
      const span = document.createElement('span')
      span.className = button.className
      span.append(...Array.from(button.childNodes))
      button.replaceWith(span)
    }
    return copy.outerHTML
  }

  const freeze = (source: Element, root?: Readonly<Record<string, string>>, marker = false) => {
    const host = document.createElement('div')
    host.style.display = 'none'
    const copy = source.cloneNode(true) as Element
    const drawn = Array.from(source.querySelectorAll('canvas'))
    Array.from(copy.querySelectorAll('canvas')).forEach((canvas, index) => {
      const image = document.createElement('img')
      try {
        image.src = drawn[index].toDataURL('image/png')
      } catch {
        // A canvas holding another site's picture cannot be read; its place stays empty.
      }
      image.className = canvas.className
      image.style.cssText = canvas.style.cssText
      image.style.width ||= `${drawn[index].clientWidth}px`
      image.style.height ||= `${drawn[index].clientHeight}px`
      canvas.replaceWith(image)
    })
    copy.querySelectorAll(CONTROLS).forEach((control) => control.remove())
    host.append(copy)
    ;(source.parentElement ?? within).append(host)
    try {
      return convert(copy, false, root, marker)
    } finally {
      host.remove()
    }
  }

  return {
    urls,
    element: (source, root) => freeze(source, root),
    marker: (source, root) => freeze(source, root, true),
    html(source) {
      const template = document.createElement('template')
      template.innerHTML = source
      template.content.querySelectorAll(CONTROLS).forEach((control) => control.remove())
      const box = document.createElement('div')
      box.append(template.content)
      strings.replaceChildren(box)
      try {
        return convert(box, true)
      } finally {
        strings.replaceChildren()
      }
    },
    css: () => [...classes].map(([rules, name]) => `.${name}{${rules}}`).join('\n'),
    dispose: () => strings.remove(),
  }
}
