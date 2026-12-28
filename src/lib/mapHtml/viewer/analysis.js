/*
 * What a reader does with the grids and point clouds of a saved map (docs/map-html.md, **Grids and point clouds**):
 * values under the pointer, areas by class, two grids side by side or one less the other, and a profile along a drawn
 * line. Put into the page as `grids.js` is.
 */
import { besideLine, classOf, cloudLayer, colourCloud, unpackCloud } from './clouds.js'
import {
  cellsInRing,
  closeness,
  colourGrid,
  differenceClasses,
  frameOf,
  geoTiff,
  gridDigits,
  legendRows,
  placesAlong,
  rampAt,
  roundStep,
  shareOver,
  subtract,
  summarize,
  unpackCells,
  valueAt,
} from './grids.js'
import { $, button, distance, download, figure, fileStem, lengthText, make, select } from './page.js'

const VIRIDIS = { colors: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'] }
/** Line colours in their fixed order, one set for each ground. */
const LINES = [
  ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
]
const COLOURINGS = { z: 'Elevation', kind: 'Class', strength: 'Intensity', rgb: 'Colour' }

/** The grids and clouds, with their values read when they are first needed. */
export function openData(saved, bytes) {
  const part = ({ at, bytes: size }) => bytes.subarray(at, at + size)
  const lazy = (object, name, read) => {
    let held
    Object.defineProperty(object, name, { get: () => (held ??= read()) })
    return object
  }
  const grids = saved.grids.map((grid, i) => {
    const canvas = document.createElement('canvas')
    canvas.width = grid.width
    canvas.height = grid.height
    saved.style.sources[grid.group].canvas = canvas
    const own = {
      ...grid,
      canvas,
      frame: frameOf(grid.corners),
      line: LINES[document.documentElement.dataset.dark === undefined ? 0 : 1][i % 8],
      painted: null,
    }
    return lazy(own, 'values', () => unpackCells(part(grid), grid.width, grid.height, grid.base, grid.step))
  })
  const clouds = saved.clouds.map((cloud) => {
    const own = {
      ...cloud,
      hidden: new Set(cloud.hidden),
      state: { on: !saved.groups.find(({ id }) => id === cloud.group)?.off, size: cloud.size, opacity: 1 },
      drawn: [],
    }
    return lazy(own, 'points', () => unpackCloud(part(cloud), cloud))
  })
  return { grids, clouds }
}

/** Puts a grid's colours on its canvas, unless they are there already. */
function paint(grid) {
  if (grid.painted === grid.style) return false
  const picture = new ImageData(colourGrid(grid.values, grid.style), grid.width, grid.height)
  grid.canvas.getContext('2d').putImageData(picture, 0, 0)
  grid.painted = grid.style
  return true
}

/** A value as the reader sees it: no more digits than the cells were kept with. */
const valueText = (value, { step, unit }, signed, average) => {
  if (value !== value) return 'No value'
  // An average of whole metres is not a whole metre.
  const digits = Math.min(2, gridDigits(step) + (average ? 1 : 0))
  const text = value.toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return `${signed && value > 0 ? '+' : ''}${text}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`
}
const percent = (share) => `${figure(share * 100, share > 0 && share < 0.1 ? 1 : 0)} %`

export function analyse(saved, { grids, clouds }, views, maplibregl) {
  const { first } = views
  const byGroup = new Map([...grids, ...clouds].map((one) => [one.group, one]))
  /** Grids switched on in the list, whatever a comparison shows meanwhile. */
  const on = new Set(
    grids.filter(({ group }) => {
      const layer = saved.style.layers.find(({ id }) => id === group)
      return layer?.layout?.visibility !== 'none'
    }),
  )
  let comparing = null
  let ring = null
  let line = []

  // -- Drawing -----------------------------------------------------------------------------------------------------------
  for (const grid of on) paint(grid)
  /** Sources whose new colours wait for the grid to come into view: MapLibre takes none in before. */
  const waiting = new Set()
  const refresh = (map, id) => {
    const source = map.getSource(id)
    if (!source) return
    source.play()
    source.pause()
    if (!Object.keys(source.tiles).length) waiting.add(id)
    map.triggerRepaint()
  }
  views.attach((map) => {
    map.on('moveend', () => {
      const late = [...waiting]
      waiting.clear()
      for (const id of late) refresh(map, id)
    })
  })
  const draw = (grid) => {
    if (paint(grid)) views.each((map) => refresh(map, grid.group))
  }
  const isOn = (one) => (one.canvas ? on.has(one) : one.state.on)
  const shows = (map, one) => {
    if (!comparing) return isOn(one)
    return map === first ? one === comparing.a : one === comparing.b && !comparing.difference
  }
  const settle = () => {
    views.each((map) => {
      for (const grid of grids) {
        const visible = shows(map, grid)
        if (visible) draw(grid)
        map.setLayoutProperty(grid.group, 'visibility', visible ? 'visible' : 'none')
      }
      map.triggerRepaint()
    })
    figuresSoon()
    drawProfile()
  }

  const recolour = (cloud) => {
    const rgba = colourCloud(
      cloud.points,
      cloud.colouring,
      (share) => rampAt(VIRIDIS, share),
      cloud.usual,
      cloud.hidden,
    )
    for (const layer of cloud.drawn) layer.recolour(rgba)
    figuresSoon()
    drawProfile()
  }
  views.styled((map) => {
    for (const cloud of clouds) {
      const layer = cloudLayer(
        cloud.group,
        cloud.points,
        cloud.base,
        () => (shows(map, cloud) ? cloud.state : null),
        maplibregl.MercatorCoordinate,
      )
      layer.owner = map
      cloud.drawn.push(layer)
      map.addLayer(layer, map.getStyle().layers.find(({ type }) => type === 'symbol')?.id)
      recolour(cloud)
    }
    if (comparing) showDifference()
    settle()
  })

  // -- Legends and figures -------------------------------------------------------------------------------------------------
  const legends = $('figures')
  const swatch = (color) => {
    const box = make('span', { className: color ? 'swatch' : 'swatch clear' })
    if (color) box.style.background = color
    return box
  }
  const table = (rows, heads) =>
    make(
      'table',
      { className: 'figures' },
      make('thead', {}, make('tr', {}, ...heads.map((text) => make('th', { scope: 'col' }, text)))),
      make(
        'tbody',
        {},
        ...rows.map(([color, label, ...cells]) =>
          make(
            'tr',
            {},
            make('th', { scope: 'row' }, swatch(color), label),
            ...cells.map((text) => make('td', {}, text)),
          ),
        ),
      ),
    )
  const inside = (grid) =>
    ring &&
    cellsInRing(
      ring.map(([lng, lat]) => {
        const [u, v] = grid.frame.at(lng, lat)
        return [u * grid.width, v * grid.height]
      }),
      grid.width,
      grid.height,
    )
  function gridSection(grid, title, extra) {
    const section = make('section', {}, make('h3', {}, title))
    if (grid.detail) section.append(make('p', {}, grid.detail))
    const rows = legendRows(grid.style, grid.minimum, grid.maximum)
    const cells = inside(grid)
    const sums = summarize(grid.values, rows, cells ?? undefined)
    const size = (grid.cell[0] * grid.cell[1]) / 10000
    if (!sums.count) {
      section.append(make('p', {}, 'No values inside the drawn shape.'))
      return section
    }
    // One unit down the column, so the numbers compare.
    const total = sums.count * size
    const [unit, by] = total < 1 ? ['m²', 10000] : ['ha', 1]
    const amount = (count) => figure(count * size * by, total * by < 100 ? 2 : total * by < 1000 ? 1 : 0)
    const lines = rows.map((row, i) => [
      row.color,
      row.label,
      amount(sums.counts[i]),
      percent(sums.counts[i] / sums.count),
    ])
    if (sums.other) lines.push([null, 'Other values', amount(sums.other), percent(sums.other / sums.count)])
    const empty = sums.cells - sums.count
    if (empty) lines.push([null, 'No value', amount(empty), ''])
    section.append(table(lines, [grid.unit || 'Value', unit, '%']))
    if (grid.style.kind !== 'categories') {
      const text = (value) => valueText(value, grid, extra)
      const said = [
        `Mean ${valueText(sums.mean, grid, extra, true)}`,
        `median ${text(sums.median)}`,
        `95 % under ${text(sums.p95)}`,
        `${text(sums.minimum)} to ${text(sums.maximum)}`,
      ]
      if (extra) said.splice(2, 1)
      section.append(make('p', {}, `${said.join(', ')}.`))
      if (grid.quantity === 'height' && !extra)
        section.append(
          make('p', {}, `${percent(shareOver(grid.values, 2, cells ?? undefined))} of the cells are 2 m or taller.`),
        )
    }
    if (extra) section.append(...extra(cells ?? undefined, size))
    return section
  }
  function differenceSection() {
    const { a, b, made } = comparing
    return gridSection(made.grid, `${b.label} less ${a.label}`, (cells, size) => {
      const near = a.unit === 'm' ? 0.1 : made.grid.style.classes.find(({ min }) => min > 0)?.min
      const { count, distance: apart, spread, near: close } = closeness(made.grid.values, near, cells)
      const said = [
        make(
          'p',
          {},
          `${figure(count, 0)} cells compared, ${valueText(apart, made.grid, false, true)} apart on average (root mean square ${valueText(spread, made.grid, false, true)}). ${percent(close)} are within ${figure(near, 3)} ${a.unit}.`,
        ),
      ]
      if (!cells)
        for (const [one, count] of [
          [b, made.onlyFirst],
          [a, made.onlySecond],
        ])
          // Under a hundredth of a hectare is an edge, not a gap.
          if (count * size >= 0.005)
            said.push(make('p', {}, `Only ${one.label} has a value over ${figure(count * size, 2)} ha.`))
      if (made.averaged)
        said.push(
          make('p', {}, `The finer one is averaged over each ${figure(made.grid.cell[0], 1)} m cell of the coarser.`),
        )
      return said
    })
  }
  function cloudSection(cloud) {
    const { points, colouring, usual } = cloud
    const section = make('section', {}, make('h3', {}, cloud.label))
    section.append(make('p', {}, `${figure(cloud.count, 0)} returns${cloud.detail ? `. ${cloud.detail}` : ''}`))
    if (points.kind) {
      const counts = new Map()
      for (const code of points.kind) counts.set(code, (counts.get(code) ?? 0) + 1)
      const rows = [...counts].sort(([a], [b]) => a - b)
      if (colouring === 'kind' || rows.length > 1)
        section.append(
          table(
            rows.map(([code, count]) => {
              const [name, color] = classOf(code)
              return [
                colouring === 'kind' && !cloud.hidden.has(code) ? color : null,
                name,
                percent(count / cloud.count),
              ]
            }),
            ['Class', '%'],
          ),
        )
    }
    if (colouring === 'z') {
      const bar = make('div', { className: 'ramp' })
      bar.style.background = `linear-gradient(90deg, ${VIRIDIS.colors.join(', ')})`
      const [low, high] = usual.map((value) => `${figure(value, 0)} m`)
      section.append(bar, make('div', { className: 'ends' }, make('span', {}, low), make('span', {}, high)))
    }
    if (colouring === 'rgb' && cloud.rgbLabel)
      section.append(make('p', {}, `Coloured by ${cloud.rgbLabel.toLowerCase()}.`))
    return section
  }
  let waitingFigures = 0
  /** Counting millions of cells waits until the change that asked for it is on the screen. */
  function figuresSoon() {
    clearTimeout(waitingFigures)
    waitingFigures = setTimeout(() => {
      const sections = []
      if (ring && grids.length) sections.push(make('p', { className: 'said' }, 'Areas are for the shape you drew.'))
      if (comparing?.difference) sections.push(differenceSection())
      else
        for (const one of comparing ? new Set([comparing.a, comparing.b]) : [...grids, ...clouds].filter(isOn))
          sections.push(one.canvas ? gridSection(one, one.label) : cloudSection(one))
      legends.replaceChildren(...sections)
      $('legend').hidden = !sections.length && !$('legend-body').querySelector('.frozen')
    }, 60)
  }

  // -- Values under the pointer --------------------------------------------------------------------------------------------
  const reading = $('values')
  const crosses = new Map()
  const heads = {}
  const readAt = (lngLat) => {
    const { lng, lat } = lngLat ?? {}
    if (comparing) {
      const { a, b, made, difference } = comparing
      const say = (grid, signed) => (lngLat && grid.canvas ? valueText(valueAt(grid, lng, lat), grid, signed) : '')
      heads.a.textContent = say(a)
      heads.b.textContent = difference ? say(made.grid, true) : say(b)
      views.each((map) => {
        const cross = crosses.get(map)
        if (!cross) return
        cross.hidden = !lngLat
        if (!lngLat) return
        const { x, y } = map.project(lngLat)
        cross.style.transform = `translate(${x}px, ${y}px)`
      })
      reading.hidden = true
      return
    }
    const rows = lngLat
      ? grids
          .filter((grid) => on.has(grid))
          .map((grid) => [grid, valueAt(grid, lng, lat)])
          .filter(([, value]) => value === value)
      : []
    reading.hidden = !rows.length
    reading.replaceChildren(
      ...rows.map(([grid, value]) => {
        const row = legendRows(grid.style, grid.minimum, grid.maximum).find((one) => one.value === value)
        return make(
          'div',
          {},
          make('span', {}, grid.label),
          make('strong', {}, row ? row.label : valueText(value, grid)),
        )
      }),
    )
  }
  views.attach((map) => {
    let frame = 0
    const read = ({ lngLat }) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => readAt(lngLat))
    }
    map.on('mousemove', read)
    map.on('click', read)
    map.on('mouseout', () => {
      cancelAnimationFrame(frame)
      readAt(null)
    })
  })

  // -- Two grids side by side ----------------------------------------------------------------------------------------------
  const opener = make('button', { type: 'button', className: 'wide', 'aria-pressed': 'false' }, 'Compare two layers')
  const all = [...grids, ...clouds]
  const sameKind = (a, b) => !a.canvas === !b.canvas && a.unit === b.unit && a.quantity === b.quantity
  const DIFFERENCE = 'own-difference'
  /** The second grid less the first, as a grid. The last few pairs are kept: going back to one costs nothing. */
  const pairs = new Map()
  const differenceOf = (a, b) => {
    const key = `${a.id}\n${b.id}`
    if (pairs.has(key)) return pairs.get(key)
    const made = subtract(b, a)
    const { on: base, values } = made
    const canvas = document.createElement('canvas')
    canvas.width = base.width
    canvas.height = base.height
    const range = Math.max(a.maximum, b.maximum) - Math.min(a.minimum, b.minimum)
    let [minimum, maximum] = [Infinity, -Infinity]
    for (const value of values) {
      if (value < minimum) minimum = value
      if (value > maximum) maximum = value
    }
    made.grid = {
      ...{ id: DIFFERENCE, group: DIFFERENCE, label: 'Difference', quantity: '', unit: a.unit },
      ...{ width: base.width, height: base.height, corners: base.corners, frame: base.frame, cell: base.cell },
      ...{ step: Math.max(a.step, b.step), values, minimum, maximum, canvas, painted: null },
      style: { kind: 'classes', classes: differenceClasses(a.unit, range, closeness(values, 0).distance) },
    }
    if (pairs.size > 3) pairs.delete(pairs.keys().next().value)
    pairs.set(key, made)
    return made
  }
  const showDifference = () => {
    const map = views.second
    if (!map || !comparing || !map.getLayer(comparing.a.group)) return
    if (map.getLayer(DIFFERENCE)) map.removeLayer(DIFFERENCE)
    if (map.getSource(DIFFERENCE)) map.removeSource(DIFFERENCE)
    if (!comparing.difference) return
    const { grid } = comparing.made
    paint(grid)
    map.addSource(DIFFERENCE, { type: 'canvas', animate: false, canvas: grid.canvas, coordinates: grid.corners })
    const { layers } = map.getStyle()
    map.addLayer(
      {
        id: DIFFERENCE,
        type: 'raster',
        source: DIFFERENCE,
        paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 },
      },
      layers[layers.findIndex(({ id }) => id === comparing.b.group) + 1]?.id,
    )
  }
  const compared = () => {
    const { a, b } = comparing
    const takes = a !== b && a.canvas && sameKind(a, b)
    if (!takes) comparing.difference = false
    if (comparing.difference) comparing.made = differenceOf(a, b)
    heads.difference.disabled = !takes
    heads.difference.title = takes ? `${b.label} less ${a.label}` : 'Takes two grids that measure the same thing'
    heads.difference.setAttribute('aria-pressed', String(comparing.difference))
    showDifference()
    settle()
    readAt(null)
  }
  function compare() {
    if (comparing) return stopComparing()
    const shown = all.filter(isOn)
    const a = shown[0] ?? all[0]
    const others = [...shown, ...all].filter((one) => one !== a)
    comparing = { a, b: others.find((one) => sameKind(a, one)) ?? others[0], difference: false }
    document.body.dataset.comparing = ''
    opener.setAttribute('aria-pressed', 'true')
    opener.textContent = 'Stop comparing'
    const pick = (side, label) =>
      select(
        label,
        all.map((one) => [one.group, one.label]),
        comparing[side].group,
        (group) => {
          comparing[side] = byGroup.get(group)
          compared()
        },
      )
    heads.a = make('output', {})
    heads.b = make('output', {})
    heads.difference = make(
      'button',
      {
        type: 'button',
        className: 'wide',
        onclick: () => {
          comparing.difference = !comparing.difference
          compared()
        },
      },
      'Difference',
    )
    const bars = [
      make('div', { className: 'map-head card' }, pick('a', 'Layer on the first map'), heads.a),
      make(
        'div',
        { className: 'map-head card' },
        pick('b', 'Layer on the second map'),
        heads.b,
        heads.difference,
        button('Stop comparing', 'close', stopComparing),
      ),
    ]
    const second = views.open()
    ;[first, second].forEach((map, i) => {
      const cross = make('div', { className: 'cross', hidden: true })
      crosses.set(map, cross)
      map.getContainer().append(bars[i], cross)
    })
    if (innerWidth <= 900 && $('panel-head').getAttribute('aria-expanded') === 'true') $('panel-head').click()
    compared()
  }
  function stopComparing() {
    comparing = null
    delete document.body.dataset.comparing
    opener.setAttribute('aria-pressed', 'false')
    opener.textContent = 'Compare two layers'
    for (const cloud of clouds) cloud.drawn = cloud.drawn.filter(({ owner }) => owner === first)
    views.close()
    crosses.clear()
    for (const element of first.getContainer().querySelectorAll('.map-head, .cross')) element.remove()
    settle()
  }
  opener.onclick = compare

  // -- A profile along the drawn line --------------------------------------------------------------------------------------
  const board = make('div', { className: 'profile', hidden: true })
  const strip = { width: 5 }
  const HIGH = 148
  const place = new maplibregl.Marker({ element: make('div', { className: 'profile-place' }) })
  let profile = null
  const tools = make('div', { className: 'profile-tools' })
  if (clouds.length)
    tools.append(
      make(
        'label',
        {},
        'Returns within',
        select(
          'Width of the strip the returns are taken from',
          [2, 5, 10, 20, 50].map((width) => [width, `${width} m`]),
          strip.width,
          (width) => {
            strip.width = Number(width)
            drawProfile()
          },
        ),
      ),
    )
  if (saved.downloads && grids.length)
    tools.append(
      make(
        'button',
        {
          type: 'button',
          className: 'wide',
          onclick: () => {
            if (!profile) return
            // The quote mark keeps a spreadsheet from running a layer's name as a formula, as `src/lib/csv.ts` does.
            const quoted = (text) => `"${text.replace(/^\s*(?=[=+@-])/, "'$&").replaceAll('"', '""')}"`
            const shown = profile.charts.flatMap(({ lines }) => lines)
            const head = [
              'metres',
              'longitude',
              'latitude',
              ...shown.map(({ grid }) => quoted(`${grid.label} (${grid.unit})`)),
            ]
            const rows = profile.places.map(([metres, lng, lat], i) => [
              metres.toFixed(2),
              lng.toFixed(7),
              lat.toFixed(7),
              ...shown.map(({ values, grid }) =>
                values[i][1] === values[i][1] ? values[i][1].toFixed(gridDigits(grid.step)) : '',
              ),
            ])
            download('profile.csv', [head, ...rows].map((row) => row.join(',')).join('\n'), 'text/csv')
          },
        },
        'Download CSV',
      ),
    )
  const charts = make('div', { className: 'charts' })
  board.append(tools, charts)

  const lengthsOf = (points) => {
    const lengths = [0]
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]))
    return lengths
  }
  function drawProfile() {
    const lengths = lengthsOf(line)
    const total = lengths.at(-1)
    const shown = comparing ? [...new Set([comparing.a, comparing.b])] : all.filter(isOn)
    const usable = shown.filter(({ canvas, style }) => canvas && style.kind !== 'categories')
    const cloudsOn = shown.filter(({ canvas }) => !canvas)
    const wasOpen = !board.hidden
    board.hidden = !(total > 0 && (usable.length || cloudsOn.length))
    document.body.toggleAttribute('data-profile', !board.hidden)
    if (board.hidden) {
      profile = null
      place.remove()
      charts.replaceChildren()
      return
    }
    if (!wasOpen && innerWidth <= 900 && $('legend-head').getAttribute('aria-expanded') === 'true')
      $('legend-head').click()
    const COUNT = 600
    // Heights and elevations are both metres and never one axis: a chart for each thing measured.
    const kinds = new Map()
    const kindOf = (key, name, unit) => {
      if (!kinds.has(key)) kinds.set(key, { name, unit, lines: [], returns: [] })
      return kinds.get(key)
    }
    const NAMES = {
      height: 'Height above ground',
      elevation: 'Elevation',
      slope: 'Slope',
      cover: 'Cover',
      'height difference': 'Height difference',
    }
    const places = placesAlong(line, lengths, COUNT)
    for (const cloud of cloudsOn) {
      const found = besideLine(cloud.points, line, lengths, strip.width, cloud.hidden)
      kindOf('elevation|m', NAMES.elevation, 'm').returns.push({ cloud, found })
    }
    for (const grid of usable)
      kindOf(
        `${grid.quantity || grid.id}|${grid.unit}`,
        NAMES[grid.quantity] ?? (grid.quantity || grid.label),
        grid.unit,
      ).lines.push({ grid, values: places.map(([metres, ...at]) => [metres, valueAt(grid, ...at)]) })
    profile = { total, places, charts: [...kinds.values()], at: null }
    charts.replaceChildren(...profile.charts.map((chart) => chartOf(chart)))
    for (const chart of profile.charts) sketch(chart)
  }

  const nearestAt = (at) => Math.round((at / profile.total) * (profile.places.length - 1))
  const pointAt = (index) => {
    profile.at = index
    for (const chart of profile.charts) sketch(chart)
    if (index === null) return void place.remove()
    const [, lng, lat] = profile.places[index]
    place.setLngLat([lng, lat]).addTo(first)
  }
  function chartOf(chart) {
    chart.canvas = make('canvas', { tabIndex: 0, role: 'img', 'aria-label': `${chart.name} along the line` })
    chart.said = make('output', {})
    const key = make(
      'div',
      { className: 'keys' },
      make('strong', {}, `${chart.name}${chart.unit ? `, ${chart.unit}` : ''}`),
    )
    chart.lines.forEach((one) => {
      const stroke = make('i')
      stroke.style.background = one.grid.line
      one.said = make('b')
      key.append(make('span', {}, stroke, one.grid.label, one.said))
    })
    const returns = chart.returns.reduce((sum, { found }) => sum + found.length / 3, 0)
    if (chart.returns.length) key.append(make('span', {}, `${figure(returns, 0)} returns`))
    key.append(chart.said)
    chart.canvas.onpointermove = (event) => {
      const box = chart.canvas.getBoundingClientRect()
      const share = (event.clientX - box.left - chart.left) / (box.width - chart.left - 8)
      pointAt(share < 0 || share > 1 ? null : nearestAt(share * profile.total))
    }
    chart.canvas.onpointerleave = () => pointAt(null)
    chart.canvas.onkeydown = (event) => {
      const step = { ArrowLeft: -5, ArrowRight: 5 }[event.key]
      if (!step) return
      event.preventDefault()
      pointAt(Math.max(0, Math.min(profile.places.length - 1, (profile.at ?? 0) + step)))
    }
    return make('figure', {}, key, chart.canvas)
  }
  function sketch(chart) {
    const { canvas, lines, returns, unit } = chart
    const wide = canvas.clientWidth
    if (!wide) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(wide * ratio)
    canvas.height = Math.round(HIGH * ratio)
    const pen = canvas.getContext('2d')
    pen.scale(ratio, ratio)
    const css = window.getComputedStyle(document.documentElement)
    const ink = (name) => css.getPropertyValue(name)
    if (!chart.range) {
      let [low, high] = [Infinity, -Infinity]
      const take = (value) => {
        if (value < low) low = value
        if (value > high) high = value
      }
      for (const { values } of lines) for (const [, value] of values) take(value)
      for (const { found } of returns) for (let i = 1; i < found.length; i += 3) take(found[i])
      if (low > high) [low, high] = [0, 1]
      const step = roundStep(high - low || 1, 4)
      chart.step = step
      chart.range = [Math.floor(low / step + 1e-9) * step, Math.max(Math.ceil(high / step - 1e-9) * step, low + step)]
    }
    const [low, high] = chart.range
    pen.font = '11px system-ui, sans-serif'
    const ticks = []
    for (let at = low; at <= high + chart.step / 100; at += chart.step) ticks.push(Number(at.toFixed(9)))
    const said = ticks.map((at) => figure(at, 3))
    chart.left = Math.max(...said.map((text) => pen.measureText(text).width)) + 10
    const [left, right, top, bottom] = [chart.left, wide - 8, 6, HIGH - 20]
    const x = (metres) => left + (metres / profile.total) * (right - left)
    const y = (value) => bottom - ((value - low) / (high - low)) * (bottom - top)
    pen.fillStyle = ink('--soft')
    pen.strokeStyle = ink('--edge')
    pen.lineWidth = 1
    pen.textBaseline = 'middle'
    pen.textAlign = 'right'
    ticks.forEach((at, i) => {
      pen.beginPath()
      pen.moveTo(left, Math.round(y(at)) + 0.5)
      pen.lineTo(right, Math.round(y(at)) + 0.5)
      pen.stroke()
      pen.fillText(said[i], left - 6, y(at))
    })
    const along = roundStep(profile.total, Math.max(2, Math.floor((right - left) / 110)))
    pen.textBaseline = 'alphabetic'
    for (let at = 0; at <= profile.total; at += along) {
      pen.textAlign = at ? 'center' : 'left'
      if (x(at) < right - 14) pen.fillText(lengthText(at), x(at), HIGH - 5)
    }
    for (const { cloud, found } of returns) {
      const rgba = (cloud.rgba ??= new Map())
      if (rgba.of !== cloud.colouring) {
        rgba.of = cloud.colouring
        rgba.is = colourCloud(cloud.points, cloud.colouring, (share) => rampAt(VIRIDIS, share), cloud.usual, new Set())
      }
      const size = found.length > 60000 ? 1 : 1.6
      for (let i = 0; i < found.length; i += 3) {
        const at = found[i + 2] * 4
        pen.fillStyle = `rgb(${rgba.is[at]} ${rgba.is[at + 1]} ${rgba.is[at + 2]})`
        pen.fillRect(x(found[i]) - size / 2, y(found[i + 1]) - size / 2, size, size)
      }
    }
    pen.lineWidth = 2
    pen.lineJoin = 'round'
    for (const { grid, values } of lines) {
      pen.strokeStyle = grid.line
      pen.beginPath()
      let drawing = false
      for (const [metres, value] of values) {
        if (value !== value) drawing = false
        else if (drawing) pen.lineTo(x(metres), y(value))
        else {
          pen.moveTo(x(metres), y(value))
          drawing = true
        }
      }
      pen.stroke()
    }
    const { at } = profile
    for (const { said: words, grid, values } of lines)
      words.textContent = at === null ? '' : valueText(values[at][1], grid)
    chart.said.textContent =
      at === null
        ? unit === 'm'
          ? `Heights drawn ${figure((bottom - top) / (high - low) / ((right - left) / profile.total), 1)} times the distance`
          : ''
        : `at ${lengthText(profile.places[at][0])}`
    if (at === null) return
    pen.strokeStyle = ink('--soft')
    pen.lineWidth = 1
    pen.beginPath()
    pen.moveTo(x(profile.places[at][0]), top)
    pen.lineTo(x(profile.places[at][0]), bottom)
    pen.stroke()
    for (const { grid, values } of lines) {
      const value = values[at][1]
      if (value !== value) continue
      pen.fillStyle = grid.line
      pen.strokeStyle = ink('--panel')
      pen.lineWidth = 2
      pen.beginPath()
      pen.arc(x(values[at][0]), y(value), 4, 0, 7)
      pen.fill()
      pen.stroke()
    }
  }
  addEventListener('resize', () => profile?.charts.forEach(sketch))

  // -- What the list of layers offers --------------------------------------------------------------------------------------
  const field = (label, control) => make('label', {}, label, control)
  function options(group) {
    const one = byGroup.get(group)
    if (!one) return []
    if (!one.canvas) {
      const size = make('input', {
        type: 'range',
        ...{ min: 1, max: 8, step: 0.5, value: one.size },
        oninput: () => {
          one.state.size = Number(size.value)
          views.each((map) => map.triggerRepaint())
        },
      })
      const names = { ...COLOURINGS, ...(one.rgbLabel ? { rgb: one.rgbLabel } : {}) }
      const made = [
        field(
          'Colour',
          select(
            `Colour ${one.label} by`,
            ['z', ...one.has].map((key) => [key, names[key]]),
            one.colouring,
            (key) => {
              one.colouring = key
              recolour(one)
            },
          ),
        ),
        field('Point size', size),
      ]
      const kinds = one.has.includes('kind') ? [...new Set(one.points.kind)].sort((a, b) => a - b) : []
      if (kinds.length > 1)
        made.push(
          make(
            'div',
            { className: 'kinds', role: 'group', 'aria-label': 'Classes shown' },
            ...kinds.map((code) => {
              const box = make('input', {
                type: 'checkbox',
                checked: !one.hidden.has(code),
                onchange: () => {
                  one.hidden[box.checked ? 'delete' : 'add'](code)
                  recolour(one)
                },
              })
              return make('label', {}, box, classOf(code)[0])
            }),
          ),
        )
      return made
    }
    const made = []
    if (one.styles.length)
      made.push(
        field(
          'Colours',
          select(
            `Colours of ${one.label}`,
            [['', 'As saved'], ...one.styles.map(({ label }, i) => [i, label])],
            '',
            (key) => {
              one.own ??= one.style
              one.style = key === '' ? one.own : one.styles[key].style
              settle()
            },
          ),
        ),
      )
    if (saved.downloads && one.native)
      made.push(
        make(
          'button',
          {
            type: 'button',
            className: 'wide',
            onclick: () => download(`${fileStem(one.label)}.tif`, geoTiff(one), 'image/tiff'),
          },
          'Download GeoTIFF',
        ),
      )
    return made
  }

  figuresSoon()
  return {
    options,
    has: (group) => byGroup.has(group),
    show(group, visible) {
      const one = byGroup.get(group)
      if (one.canvas) {
        on[visible ? 'add' : 'delete'](one)
        settle()
        return
      }
      one.state.on = visible
      views.each((map) => map.triggerRepaint())
      figuresSoon()
      drawProfile()
    },
    /** Dims a cloud; a grid's picture is dimmed as any layer is. */
    fade(group, share) {
      const one = byGroup.get(group)
      if (one.canvas) return false
      one.state.opacity = share
      views.each((map) => map.triggerRepaint())
      return true
    },
    compare: all.length > 1 ? opener : null,
    board: grids.length || clouds.length ? board : null,
    drawn(points) {
      line = points
      const shape = points.length > 2 ? points : null
      const changed = !!(shape || ring)
      ring = shape
      if (changed && grids.length) figuresSoon()
      drawProfile()
    },
  }
}
