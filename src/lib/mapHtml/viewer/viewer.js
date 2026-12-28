/*
 * The page inside a saved map (docs/map-html.md). `document.ts` joins this folder's files into one script and puts it
 * into the HTML beside MapLibre and the map's own data. So they stay plain JavaScript that imports only from each
 * other, no two of them use one name at the top level for different things, and none holds a closing script tag.
 */
import { analyse, openData } from './analysis.js'
import { $, area, areaText, button, distance, download, figure, fileStem, icon, lengthText, make } from './page.js'

const FEATURE_INDEX = '__pgmaps'

function problem(text) {
  $('problem').hidden = false
  $('problem').textContent = text
}

const bytesOf = (base64) => {
  const text = atob(base64)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}
const unpack = (id) => {
  const element = $(id)
  const stream = new Blob([bytesOf(element.textContent.trim())]).stream().pipeThrough(new DecompressionStream('gzip'))
  element.remove()
  return new Response(stream)
}

async function start() {
  if (typeof DecompressionStream === 'undefined')
    throw new Error('This map needs a newer browser: one from 2023 or later.')
  const [saved, data, engine, worker] = await Promise.all([
    unpack('saved-map').json(),
    $('saved-data') ? unpack('saved-data').arrayBuffer() : new ArrayBuffer(0),
    unpack('saved-engine').arrayBuffer(),
    unpack('saved-worker').arrayBuffer(),
  ])
  const script = (code) => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  const maplibregl = await import(script(engine))
  maplibregl.setWorkerUrl(script(worker))
  draw(saved, openData(saved, new Uint8Array(data)), maplibregl)
}

// -- Tiles kept in the file ----------------------------------------------------------------------------------------------

function tileAddress(template, z, x, y, scheme) {
  const size = 40075016.68557849 / 2 ** z
  const west = -20037508.342789244 + x * size
  const north = 20037508.342789244 - y * size
  let quadkey = ''
  for (let bit = z; bit > 0; bit--) quadkey += ((x >> (bit - 1)) & 1) + 2 * ((y >> (bit - 1)) & 1)
  return template
    .replace(/{prefix}/g, (x % 16).toString(16) + (y % 16).toString(16))
    .replace(/{z}/g, z)
    .replace(/{x}/g, x)
    .replace(/{y}/g, scheme === 'tms' ? 2 ** z - y - 1 : y)
    .replace(/{ratio}/g, '')
    .replace(/{quadkey}/g, quadkey)
    .replace(/{bbox-epsg-3857}/g, [west, north - size, west + size, north].join(','))
}

function serveTiles(tiles, maplibregl) {
  maplibregl.addProtocol('saved', async ({ url }, controller) => {
    const [, source, z, x, y] = /^saved:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url)
    const { tiles: kept, remote, scheme, kind } = tiles[decodeURIComponent(source)]
    const tile = kept[`${z}/${x}/${y}`]
    if (tile) return { data: bytesOf(tile).buffer }
    if (remote) {
      const response = await fetch(tileAddress(remote, +z, +x, +y, scheme), { signal: controller.signal })
      if (response.ok) return { data: await response.arrayBuffer() }
    }
    // An empty vector tile draws nothing; a missing picture leaves the coarser one below it in place.
    if (kind === 'vector') return { data: new ArrayBuffer(0) }
    throw new Error('This tile is not in the file.')
  })
}

// -- Opacity -------------------------------------------------------------------------------------------------------------

const OPACITY = {
  fill: ['fill-opacity'],
  line: ['line-opacity'],
  circle: ['circle-opacity', 'circle-stroke-opacity'],
  symbol: ['icon-opacity', 'text-opacity'],
  raster: ['raster-opacity'],
  heatmap: ['heatmap-opacity'],
  'fill-extrusion': ['fill-extrusion-opacity'],
  hillshade: ['hillshade-exaggeration'],
  'color-relief': ['color-relief-opacity'],
}
/** An opacity times `by`. A zoom ramp must stay outermost, so its outputs are what get multiplied. */
function dimmed(value, by) {
  if (value === undefined) return by
  if (typeof value === 'number') return value * by
  if (Array.isArray(value)) {
    if (/^interpolate/.test(value[0])) return value.map((part, i) => (i >= 4 && i % 2 === 0 ? dimmed(part, by) : part))
    if (value[0] === 'step') return value.map((part, i) => (i >= 2 && i % 2 === 0 ? dimmed(part, by) : part))
    return ['*', by, value]
  }
  if (value && value.stops) return { ...value, stops: value.stops.map(([at, part]) => [at, dimmed(part, by)]) }
  return value
}

// -- The page ------------------------------------------------------------------------------------------------------------

/** The map, and a second one beside it that follows it while two layers are compared. */
function sideBySide(make2, first) {
  const placed = []
  const ready = []
  const loaded = []
  const views = {
    first,
    second: null,
    /** Every map whose style has loaded. */
    each: (visit) => ready.forEach(visit),
    /** For each map as it is made. */
    attach(visit) {
      placed.push(visit)
      visit(first)
      if (views.second) visit(views.second)
    },
    /** For each map once its style has loaded. */
    styled(visit) {
      loaded.push(visit)
      ready.forEach(visit)
    },
    open() {
      const second = make2(first)
      views.second = second
      placed.forEach((visit) => visit(second))
      whenReady(second)
      let leading = false
      const follow = (from, to) =>
        from.on('move', () => {
          if (leading || views.second !== second) return
          leading = true
          to.jumpTo({
            center: from.getCenter(),
            zoom: from.getZoom(),
            bearing: from.getBearing(),
            pitch: from.getPitch(),
          })
          leading = false
        })
      follow(first, second)
      follow(second, first)
      return second
    },
    close() {
      const { second } = views
      if (!second) return
      views.second = null
      if (ready.includes(second)) ready.splice(ready.indexOf(second), 1)
      const holder = second.getContainer()
      second.remove()
      holder.remove()
    },
  }
  function whenReady(map) {
    map.once('style.load', () => {
      ready.push(map)
      loaded.forEach((visit) => visit(map))
    })
  }
  whenReady(first)
  return views
}

function draw(saved, data, maplibregl) {
  serveTiles(saved.tiles, maplibregl)
  const { style, limits, size } = saved
  // The ground the page showed, in this window: a small map opens closer in a large one and the other way round.
  const zoomHere = () => {
    const fit = Math.log2(Math.min(innerWidth / size[0], innerHeight / size[1]))
    // Growing, it leaves some room round the edges for this page's own cards.
    const zoom = saved.camera.zoom + (Number.isFinite(fit) ? Math.min(fit, Math.max(0, fit - 0.4)) : 0)
    return Math.max(limits.minZoom, Math.min(limits.maxZoom, zoom))
  }
  const camera = { ...saved.camera, zoom: zoomHere() }
  for (const id of Object.keys(saved.tiles)) {
    style.sources[id].tiles = [`saved://${encodeURIComponent(id)}/{z}/{x}/{y}`]
    delete style.sources[id].scheme
  }

  const mapOn = (options) => {
    const made = new maplibregl.Map({
      minZoom: limits.minZoom,
      maxZoom: limits.maxZoom,
      maxPitch: limits.maxPitch,
      maxBounds: limits.bounds,
      attributionControl: false,
      // It ran on the page already, and a grid's canvas is not a thing the check knows.
      validateStyle: false,
      ...options,
    })
    // A tile that neither the file nor its server has is not worth a word in the console.
    made.on('error', () => {})
    made.on('styleimagemissing', () => {})
    return made
  }
  const map = mapOn({ container: 'map', style, ...camera, hash: true })
  window.savedMap = map
  const views = sideBySide((from) => {
    const container = make('div', { id: 'second', role: 'region', 'aria-label': 'Second map' })
    $('maps').append(container)
    return mapOn({
      container,
      style: from.getStyle(),
      center: from.getCenter(),
      zoom: from.getZoom(),
      bearing: from.getBearing(),
      pitch: from.getPitch(),
    })
  }, map)

  const controls = make('div', { className: 'maplibregl-ctrl maplibregl-ctrl-group' })
  const control = (label, name, onclick) => {
    const element = make('button', { type: 'button', className: 'own', title: label, 'aria-label': label, onclick })
    element.append(make('span', { className: 'maplibregl-ctrl-icon', html: icon(name) }))
    controls.append(element)
    return element
  }
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
  map.addControl({ onAdd: () => controls, onRemove: () => controls.remove() }, 'top-right')
  control('Back to the saved view', 'home', () => map.easeTo({ ...camera, zoom: zoomHere(), duration: 700 }))
  if (data.clouds.length)
    control('Look from the side, or straight down', 'tilt', () =>
      map.easeTo({ pitch: map.getPitch() > 5 ? 0 : Math.min(60, limits.maxPitch), duration: 700 }),
    )
  if (document.fullscreenEnabled)
    map.addControl(new maplibregl.FullscreenControl({ container: document.documentElement }), 'top-right')
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 110 }), 'bottom-left')
  map.addControl(new maplibregl.AttributionControl({ compact: innerWidth < 900 }), 'bottom-right')

  const pictures = saved.images.map(async ({ url, ...image }) => {
    const picture = new Image()
    picture.src = url
    await picture.decode()
    return { ...image, picture }
  })
  const styled = new Promise((resolve) => map.once('style.load', resolve))
  views.styled(async (map) => {
    for (const { source, sourceLayer, id, state } of saved.states)
      map.setFeatureState({ source, sourceLayer, id }, state)
    for (const { id, picture, pixelRatio, sdf, extra } of await Promise.all(pictures))
      // eslint-disable-next-line pgmaps/no-plain-add-image -- this map never changes its style
      if (!map.hasImage(id)) map.addImage(id, picture, { pixelRatio, sdf, ...extra })
  })

  const work = analyse(saved, data, views, maplibregl)
  layersPanel(saved, map, views, work, styled, maplibregl)
  legend(saved)
  const measuring = measure(views, control, work)
  views.attach((map) => cards(saved, map, maplibregl, measuring))
}

function fold(head, body, open) {
  const set = (next) => {
    body.hidden = !next
    head.setAttribute('aria-expanded', String(next))
  }
  head.onclick = () => set(body.hidden)
  set(open)
  return set
}

function layersPanel(saved, map, views, work, styled, maplibregl) {
  const { style, groups, basemap } = saved
  const byId = new Map(style.layers.map((layer) => [layer.id, layer]))
  $('panel-head').insertAdjacentHTML('beforeend', icon('chevron', 'chevron'))
  fold($('panel-head'), $('panel-body'), innerWidth > 640)
  const body = $('panel-body')

  const standing = markers(saved, map, maplibregl)
  const list = make('div')
  const row = (label, onToggle, more, color, on = true) => {
    const box = make('input', { type: 'checkbox', checked: on, onchange: () => onToggle(box.checked) })
    const swatch = color ? make('span', { className: 'swatch' }) : null
    if (swatch) swatch.style.background = color
    const line = make('div', { className: 'layer' }, make('label', {}, box, swatch, make('span', {}, label)))
    list.append(line)
    if (more) {
      const open = button(`Options for ${label}`, 'more', () => {
        more.hidden = !more.hidden
        open.setAttribute('aria-expanded', String(!more.hidden))
      })
      open.setAttribute('aria-expanded', 'false')
      more.hidden = true
      line.append(open)
      list.append(more)
    }
  }
  if (standing.length)
    row('Markers', (on) => {
      for (const marker of standing) marker.getElement().style.display = on ? '' : 'none'
    })
  for (const group of groups) {
    const slider = make('input', {
      type: 'range',
      min: 0,
      max: 100,
      value: 100,
      oninput: () => {
        if (work.has(group.id) && work.fade(group.id, slider.value / 100)) return
        for (const id of group.layers) {
          const layer = byId.get(id)
          for (const name of OPACITY[layer.type] ?? [])
            views.each((map) => map.setPaintProperty(id, name, dimmed(layer.paint?.[name], slider.value / 100)))
        }
      },
    })
    const more = make('div', { className: 'more' }, ...work.options(group.id), make('label', {}, 'Opacity', slider))
    if (saved.downloads && group.sources.length) {
      const save = make('button', { type: 'button', className: 'wide', html: icon('download') }, 'Download GeoJSON')
      save.firstChild.style.width = '14px'
      save.onclick = () => {
        const features = group.sources.flatMap((id) =>
          style.sources[id].data.features.map((feature) => {
            const properties = { ...feature.properties }
            delete properties[FEATURE_INDEX]
            return { ...feature, properties }
          }),
        )
        download(
          `${fileStem(group.label)}.geojson`,
          JSON.stringify({ type: 'FeatureCollection', features }),
          'application/geo+json',
        )
      }
      more.append(save)
    }
    row(
      group.label,
      (on) => {
        if (work.has(group.id)) return work.show(group.id, on)
        for (const id of group.layers)
          views.each((map) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'))
      },
      more,
      undefined,
      !group.off,
    )
  }
  if (list.childElementCount) body.append(make('h2', {}, 'Layers'), list)
  if (work.compare) body.append(work.compare)

  const show = (choice) => {
    for (const id of basemap.layers) {
      const { type } = byId.get(id)
      // Imagery keeps the map's names; the plain ground keeps only its colour.
      const on = choice === 'map' || type === 'background' || (choice === 'satellite' && type === 'symbol')
      views.each((map) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'))
    }
    for (const id of basemap.satellite)
      views.each((map) => map.setLayoutProperty(id, 'visibility', choice === 'satellite' ? 'visible' : 'none'))
  }
  styled.then(() => show(basemap.start))
  if (basemap.choices.length > 1) {
    const NAMES = { map: 'Map', satellite: 'Satellite', none: 'None' }
    const choices = make('div', { className: 'choices', role: 'radiogroup', 'aria-label': 'Base map' })
    const pick = (choice, focus) => {
      for (const option of choices.children) {
        const on = option.dataset.choice === choice
        option.setAttribute('aria-checked', String(on))
        option.tabIndex = on ? 0 : -1
        if (on && focus) option.focus()
      }
    }
    for (const choice of basemap.choices) {
      const option = make('button', { type: 'button', role: 'radio' }, NAMES[choice])
      option.dataset.choice = choice
      option.onclick = () => {
        pick(choice)
        show(choice)
      }
      choices.append(option)
    }
    choices.onkeydown = (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
      if (!step) return
      event.preventDefault()
      const at = basemap.choices.indexOf(document.activeElement.dataset.choice)
      const next = basemap.choices[(at + step + basemap.choices.length) % basemap.choices.length]
      pick(next, true)
      show(next)
    }
    pick(basemap.start)
    body.append(make('h2', {}, 'Base map'), choices)
  }

  const about = make('div', { id: 'about' })
  const when = new Date(saved.saved).toLocaleDateString('en-CA', { dateStyle: 'long' })
  about.append(make('p', {}, `Saved from PGMaps on ${when}. The map shows its data as it was then.`))
  if (basemap.choices.some((choice) => choice !== 'none'))
    about.append(make('p', {}, 'The base map is read online, so it stays blank without a connection.'))
  if (saved.notes.length) about.append(make('ul', {}, ...saved.notes.map((text) => make('li', {}, text))))
  if (saved.credits) about.append(make('p', {}, `Sources: ${saved.credits}`))
  body.append(about)
}

function legend(saved) {
  if (!saved.legends.length && !saved.grids.length && !saved.clouds.length) return
  $('legend').hidden = false
  $('legend-head').insertAdjacentHTML('beforeend', icon('chevron', 'chevron'))
  for (const html of saved.legends) {
    const panel = make('div', { className: 'frozen', html })
    // This card already says Legend.
    const words = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT)
    while (words.nextNode()) {
      const text = words.currentNode.data.trim()
      if (/^legend$/i.test(text)) words.currentNode.parentElement.remove()
      if (text) break
    }
    $('legend-body').append(panel)
  }
  fold($('legend-head'), $('legend-body'), innerWidth > 640)
}

function markers(saved, map, maplibregl) {
  return saved.markers.map((item) => {
    const element = make('div', { className: 'saved-marker' }, make('div', { className: 'frozen', html: item.html }))
    const marker = new maplibregl.Marker({
      element,
      anchor: item.anchor,
      offset: item.offset,
      rotation: item.rotation,
    }).setLngLat([item.lng, item.lat])
    const popupOf = (html, className) =>
      new maplibregl.Popup({ offset: 14, closeButton: false, className, maxWidth: 'none' }).setDOMContent(
        make('div', { className: 'frozen', html }),
      )
    if (item.popup) {
      element.dataset.opens = ''
      marker.setPopup(popupOf(item.popup, 'bare'))
    }
    if (item.label) element.setAttribute('aria-label', item.label)
    const tip = item.tooltip
      ? popupOf(item.tooltip, 'bare tip')
      : item.label && !item.popup
        ? new maplibregl.Popup({ offset: 14, closeButton: false, className: 'bare tip' }).setDOMContent(
            make('div', { className: 'words' }, item.label),
          )
        : null
    if (tip) {
      // A finger has no hover: a tap shows what a pointer resting on the marker would.
      element.addEventListener('pointerenter', () => tip.setLngLat(marker.getLngLat()).addTo(map))
      element.addEventListener('pointerleave', () => tip.remove())
    }
    marker.addTo(map)
    return marker
  })
}

function measure(views, control, work) {
  const state = { on: false }
  let points = []
  const bar = $('measure')
  const said = make('output', { 'aria-live': 'polite' })
  const plain = (label, onclick) => make('button', { type: 'button', className: 'wide', onclick }, label)
  const update = () => {
    const line = points.slice(1).reduce((sum, point, i) => sum + distance(points[i], point), 0)
    said.textContent = !points.length
      ? work.board
        ? 'Click the map to draw a line or an area'
        : 'Click the map to measure'
      : points.length < 3
        ? lengthText(line)
        : `${lengthText(line)} · ${areaText(area(points))} inside`
    const features = points.map((coordinates) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates },
    }))
    if (points.length > 1)
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } })
    if (points.length > 2)
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [[...points, points[0]]] },
      })
    views.each((map) => map.getSource('own-measure')?.setData({ type: 'FeatureCollection', features }))
    work.drawn(points)
  }
  const ready = (map) => {
    map.getCanvas().style.cursor = state.on ? 'crosshair' : ''
    map.doubleClickZoom[state.on ? 'disable' : 'enable']()
  }
  const toggle = () => {
    state.on = !state.on
    points = []
    bar.hidden = !state.on
    opener.setAttribute('aria-pressed', String(state.on))
    views.each(ready)
    update()
  }
  const opener = control(work.board ? 'Measure, and draw a profile' : 'Measure distance and area', 'measure', toggle)
  opener.setAttribute('aria-pressed', 'false')
  const tools = make(
    'div',
    { className: 'tools' },
    said,
    plain('Undo', () => {
      points.pop()
      update()
    }),
    plain('Clear', () => {
      points = []
      update()
    }),
    button('Stop measuring', 'close', toggle),
  )
  bar.append(tools, ...(work.board ? [work.board] : []))
  views.attach((map) =>
    map.on('click', ({ lngLat }) => {
      if (!state.on) return
      points.push([lngLat.lng, lngLat.lat])
      update()
    }),
  )
  addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.on) toggle()
  })
  views.styled((map) => {
    ready(map)
    // A second map starts as a copy of the first, drawing and all.
    if (map.getSource('own-measure')) return update()
    map.addSource('own-measure', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    const color = '#e4572e'
    map.addLayer({
      id: 'own-measure-fill',
      type: 'fill',
      source: 'own-measure',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': color, 'fill-opacity': 0.12 },
    })
    map.addLayer({
      id: 'own-measure-line',
      type: 'line',
      source: 'own-measure',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': color, 'line-width': 2.5 },
    })
    map.addLayer({
      id: 'own-measure-point',
      type: 'circle',
      source: 'own-measure',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-color': '#fff', 'circle-radius': 4, 'circle-stroke-color': color, 'circle-stroke-width': 2 },
    })
  })
  return state
}

const TITLES = ['name', 'title', 'label', 'NAME', 'Name', 'TITLE', 'id']

function cards(saved, map, maplibregl, measuring) {
  if (!saved.details) return
  const groupOf = new Map(saved.groups.flatMap((group) => group.layers.map((id) => [id, group])))
  const ids = saved.style.layers.filter((layer) => groupOf.has(layer.id) && layer.type !== 'raster').map(({ id }) => id)
  const card = (feature, kind) => {
    const made = saved.cards[feature.layer.id]
    if (!made) return null
    const at = made.keyed
      ? made.keyed[JSON.stringify(feature.properties)]?.[kind === 'hover' ? 0 : 1]
      : made[kind]?.[feature.properties[FEATURE_INDEX]]
    return at >= 0 ? saved.texts[at] : null
  }
  const under = ({ x, y }, reach) => {
    const seen = new Set()
    const layers = ids.filter((id) => map.getLayer(id))
    return map
      .queryRenderedFeatures(
        [
          [x - reach, y - reach],
          [x + reach, y + reach],
        ],
        { layers },
      )
      .filter((feature) => {
        const own = feature.properties[FEATURE_INDEX]
        const key = `${feature.source}|${own ?? feature.id ?? JSON.stringify(feature.properties)}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
  }

  const tip = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    className: 'bare tip',
    offset: 12,
    maxWidth: 'none',
  })
  let shown = null
  const hide = () => {
    if (shown !== null) tip.remove()
    shown = null
  }
  let frame = 0
  if (matchMedia('(hover: hover)').matches) {
    map.on('mousemove', (event) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (measuring.on || map.isMoving()) return hide()
        const features = under(event.point, 0)
        map.getCanvas().style.cursor = features.length ? 'pointer' : ''
        let html = null
        for (const feature of features) if ((html = card(feature, 'hover'))) break
        if (!html) return hide()
        tip.setLngLat(event.lngLat)
        if (html === shown) return
        tip.setDOMContent(make('div', { className: 'frozen', html }))
        if (shown === null) tip.addTo(map)
        shown = html
      })
    })
    map.on('mouseout', () => {
      cancelAnimationFrame(frame)
      hide()
    })
    map.on('movestart', hide)
  }

  const table = (feature) => {
    const rows = Object.entries(feature.properties).filter(
      ([key, value]) => key !== FEATURE_INDEX && value !== null && value !== '' && value !== undefined,
    )
    return rows.length
      ? make(
          'table',
          {},
          make(
            'tbody',
            {},
            ...rows.map(([key, value]) =>
              make(
                'tr',
                {},
                make('th', { scope: 'row' }, key),
                make('td', {}, typeof value === 'number' ? figure(value, 6) : String(value)),
              ),
            ),
          ),
        )
      : null
  }
  let popup = null
  map.on('click', async (event) => {
    if (measuring.on) return
    const features = under(event.point, 3)
    if (!features.length) return
    const cluster = features[0].properties
    if (cluster.cluster) {
      const zoom = await map.getSource(features[0].source).getClusterExpansionZoom(cluster.cluster_id)
      map.easeTo({ center: features[0].geometry.coordinates, zoom })
      return
    }
    hide()
    popup?.remove()
    const content = make('div')
    popup = new maplibregl.Popup({ closeButton: false, className: 'framed', offset: 6, maxWidth: 'none' }).setLngLat(
      event.lngLat,
    )
    const page = (at) => {
      const feature = features[at]
      const own = card(feature, 'click')
      const hover = own ? null : card(feature, 'hover')
      const rows = table(feature)
      const said = own ?? hover
      const title = said
        ? groupOf.get(feature.layer.id).label
        : String(
            TITLES.map((key) => feature.properties[key]).find(
              (value) => value !== undefined && value !== '' && value !== null,
            ) ?? groupOf.get(feature.layer.id).label,
          )
      const head = make('div', { className: 'card-head' }, make('strong', {}, title))
      if (features.length > 1)
        head.append(
          button('Previous', 'back', () => page((at + features.length - 1) % features.length)),
          make('span', {}, `${at + 1} of ${features.length}`),
          button('Next', 'next', () => page((at + 1) % features.length)),
        )
      head.append(button('Close', 'close', () => popup.remove()))
      const body = make('div', { className: 'card-body' })
      if (said) body.append(make('div', { className: own ? 'frozen' : 'frozen unframed', html: said }))
      if (rows && said) body.append(make('details', {}, make('summary', {}, 'All attributes'), rows))
      else if (rows) body.append(rows)
      else if (!said) body.append('This feature has no attributes.')
      content.replaceChildren(head, body)
    }
    page(0)
    popup.setDOMContent(content).addTo(map)
  })
}

start().catch((error) => {
  console.error(error)
  problem(`This map could not open. ${error.message}`)
})
