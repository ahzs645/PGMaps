'use strict'
const $ = (id) => document.getElementById(id),
  ctx = $('map').getContext('2d', { alpha: false }),
  number = new Intl.NumberFormat('en-CA'),
  fmt = (x) => number.format(x)
const icons = {
  info: 'M12 16v-4m0-4v.3M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  leaf: 'M20 3C18 7 5 2 4 13c-1 8 11 10 15 1 1-3 1-7 1-11ZM3 21 14 10',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  ruler: 'm3 15 12-12 6 6-12 12zM6 12l3 3m1-7 3 3m1-7 3 3',
  search: 'm17 17 5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  home: 'M3 10 12 3l9 7v11h-6v-8H9v8H3Z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6 18 18M6 18 18 6',
  box: 'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M8 12h8m-4-4v8',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
}
document
  .querySelectorAll('[data-i]')
  .forEach((el) =>
    el.insertAdjacentHTML(
      'afterbegin',
      '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[el.dataset.i] + '"/></svg>',
    ),
  )
const safe = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const named = {
  SX: 'Hybrid spruce',
  AT: 'Trembling aspen',
  AC: 'Cottonwood / poplar',
  BL: 'Subalpine fir',
  FDI: 'Interior Douglas-fir',
  PLI: 'Interior lodgepole pine',
  PL: 'Lodgepole pine',
  SB: 'Black spruce',
  EP: 'Paper birch',
  LW: 'Western larch',
}
const codes = ['SX', 'AT', 'EP', 'AC', 'FDI', 'PLI', 'BL', 'SB', ''],
  standNames = codes.map((k) => named[k] || 'No stand species'),
  standColors = ['#136855', '#eca542', '#b9cb4a', '#3da4cb', '#a75f34', '#5084b6', '#69559f', '#203f5e', '#a8b7b7']
const heightNames = ['3 – <5 m', '5 – <10 m', '10 – <15 m', '15 – <20 m', '20 – <30 m', '30 m and up'],
  heightColors = ['#c4d58a', '#86c98b', '#40ab86', '#0a8377', '#105469', '#312e63']
const denNames = ['1 – 49', '50 – 99', '100 – 199', '200 – 299', '300 – 399', '400 and up'],
  denColors = ['#dbdaa5', '#acca81', '#6cb873', '#209574', '#116361', '#163345']
const parkColors = ['#097257', '#d07b28', '#3977be', '#d24d74', '#7958b9', '#b3bb2c', '#247984', '#78898a']
const band = (h) => (h < 500 ? 0 : h < 1000 ? 1 : h < 1500 ? 2 : h < 2000 ? 3 : h < 3000 ? 4 : 5),
  dband = (n) => (n < 50 ? 0 : n < 100 ? 1 : n < 200 ? 2 : n < 300 ? 3 : n < 400 ? 4 : 5)
const data = async (id) => {
  const node = $(id),
    txt = node.textContent
  node.remove()
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(txt) : Uint8Array.from(atob(txt), (c) => c.charCodeAt(0))
  return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}
let v,
  base,
  crs,
  xs,
  ys,
  id,
  z,
  area,
  stand,
  link,
  byRow,
  parks,
  parkNames,
  codeIndex,
  roads,
  border,
  water,
  labels,
  ready = false,
  mode = 'height',
  predictions = null,
  colour = 'group',
  scoreFloor = 0,
  shortlist = false,
  filter = '',
  low = 300,
  sel = null,
  bbox = null,
  drawing = false,
  pending = 0,
  timer = 0,
  screenW,
  screenH,
  dpr,
  cx,
  cy,
  s,
  minS,
  grid,
  gridStep,
  counts,
  inventoryFilter = [],
  highlight = null
const W = () => screenW,
  H = () => screenH,
  world = (x, y) => [(x - W() / 2) / s + cx, (y - H() / 2) / s + cy],
  sx = (x) => (x - cx) * s + W() / 2,
  sy = (y) => (y - cy) * s + H() / 2
const view = () => [...world(0, 0), ...world(W(), H())],
  inBox = (x, y, b) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3]
const toLL = (x, y) => crs.inverse([x + v.origin[0], v.origin[1] - y]).map((a) => a.toFixed(6))
const path = (polys) => {
  let p = new Path2D()
  for (const g of polys)
    for (const r of g) {
      r.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)))
      p.closePath()
    }
  return p
}
const fromY = (y) => byRow[Math.max(0, Math.min(v.height, Math.ceil(y - 0.5)))]
function unpack(buf) {
  const len = new DataView(buf).getUint32(0, true)
  v = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)))
  const N = v.n
  if (N !== 4872648 || buf.byteLength !== 4 + len + 14 * N) throw Error('The point file is incomplete')
  const raw = buf.slice(4 + len)
  let a = new Uint32Array(raw, 0, N)
  id = new Uint32Array(raw, 4 * N, N)
  z = new Uint16Array(raw, 8 * N, N)
  area = new Uint16Array(raw, 10 * N, N)
  stand = new Uint16Array(raw, 12 * N, N)
  xs = new Uint16Array(N)
  ys = new Uint16Array(N)
  byRow = new Uint32Array(v.height + 1)
  link = new Uint16Array(N)
  let pos = 0,
    t = 0,
    last = 0
  for (let i = 0; i < N; i++) {
    pos += a[i]
    id[i] = t += id[i]
    let row = Math.floor(pos / v.width)
    ys[i] = row
    xs[i] = pos % v.width
    while (last <= row) byRow[last++] = i
  }
  byRow.fill(N, last)
  parks = v.park
  const freq = new Map()
  for (let i = 0; i < parks.length; i++) {
    let q = parks[i]
    if (q[2] >= 0) link[q[2]] = i + 1
    if (q[4]) freq.set(q[4], 1 + (freq.get(q[4]) || 0))
  }
  inventoryFilter = [...freq.keys()].sort((a, b) => a.localeCompare(b))
  parkNames = [
    ...[...freq]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map((x) => x[0]),
    'Other names',
    'Name missing',
  ]
  for (let q of parks) {
    let k = parkNames.indexOf(q[4])
    q[7] = q[4] ? (k < 0 ? 6 : k) : 7
  }
  codeIndex = v.stands.map((q) => Math.max(0, codes.indexOf(q[1] || '')))
  border = path(v.boundary)
  water = path(v.water)
  crs = proj4('EPSG:4326', base.def)
  roads = base.roads
    .map(([k, name, l, t, r, b, pts]) => {
      const p = new Path2D()
      p.moveTo(pts[0], pts[1])
      let max = 0,
        lx,
        ly,
        angle
      for (let i = 2; i < pts.length; i += 2) {
        p.lineTo(pts[i], pts[i + 1])
        let dx = pts[i] - pts[i - 2],
          dy = pts[i + 1] - pts[i - 1],
          d = Math.hypot(dx, dy)
        if (d > max) {
          max = d
          lx = pts[i] - dx / 2
          ly = pts[i + 1] - dy / 2
          angle = Math.atan2(dy, dx)
          if (angle > Math.PI / 2) angle -= Math.PI
          if (angle < -Math.PI / 2) angle += Math.PI
        }
      }
      return { k, name, l, t, r, b, p, max, lx, ly, angle }
    })
    .sort((a, b) => a.k - b.k || b.max - a.max)
  base.roofGrid = new Map()
  for (let pts of base.roofs) {
    let l = Infinity,
      r = -Infinity,
      b = -Infinity,
      t = Infinity
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i] / 2,
        y = pts[i + 1] / 2
      l = Math.min(l, x)
      r = Math.max(r, x)
      t = Math.min(t, y)
      b = Math.max(b, y)
    }
    let k = Math.trunc(l / 500) + Math.trunc(t / 500) * 100
    if (!base.roofGrid.has(k)) base.roofGrid.set(k, [])
    base.roofGrid.get(k).push([l, t, r, b, pts])
  }
  base.roofs = null
  labels = base.places.filter((q) => q[1] === 'Community' || q[1] === 'Park')
}
const evidence = JSON.parse($('evidence').textContent)
const trials = new Map(JSON.parse($('trialData').textContent))
const common = {
  'Picea glauca': 'White Spruce',
  'Picea pungens': 'Colorado Blue Spruce',
  'Ulmus americana': 'American Elm',
  'Betula papyrifera': 'Paper Birch',
  'Fraxinus pennsylvanica': 'Green Ash',
}
const trialNames = [...Object.values(common), 'Conifer only', 'Broadleaf only', 'Review']
const conifers = new Set('Abies Larix Picea Pinus Pseudotsuga'.split(' '))
const broadleaves = new Set(
  'Acer Aesculus Betula Crataegus Fraxinus Ginkgo Juglans Malus Populus Prunus Quercus Salix Sorbus Syringa Tilia Ulmus'.split(
    ' ',
  ),
)
function genus(p) {
  return p[4] ? p[5].split(' ')[0] : ''
}
function groupCity(p) {
  const g = genus(p)
  if (g === 'Larix') return 'Deciduous conifer'
  if (conifers.has(g)) return 'Conifer'
  return broadleaves.has(g) ? 'Deciduous broadleaf' : ''
}
function trialName(p) {
  return common[p.decision] || (p.decision === 'Review' ? 'Review' : p.decision + ' only')
}
const isTrial = () => mode === 'trial'
const isPark = () => mode === 'parks' || isTrial()
const predicted = () => mode === 'predicted'
const predictionPalette = {
  group: ['#006252', '#c66e28', '#8d94a4'],
  confidence: ['#a9aeb3', '#a585b0', '#6588b5', '#009887', '#00443b'],
  species: [
    '#925451',
    '#86455d',
    '#c49252',
    '#c33e46',
    '#c16740',
    '#a65c23',
    '#e5a634',
    '#826534',
    '#97a032',
    '#ba577e',
    '#00634f',
    '#2e83a0',
    '#4c7267',
    '#6d4aa6',
    '#ba7dc4',
    '#6b50ad',
    '#7a3e6a',
    '#924780',
    '#16395f',
    '#c9a770',
    '#935a47',
    '#948b5a',
    '#5b743c',
    '#bd7826',
    '#808591',
  ],
}
const predictionBand = (i) =>
  colour === 'group' ? predictions.group(i) : colour === 'confidence' ? predictions.confidence(i) : predictions.label[i]
const suggestion = (i) =>
  'Est. ' + predictions.classes[predictions.label[i]].name + ' · ' + predictions.score[i] + '/100'
function show(i) {
  if (predicted()) {
    if (z[i] < low || predictions.score[i] < scoreFloor || (shortlist && !predictions.shortlist(i))) return false
    if (!filter) return true
    if (filter === 'conifer') return predictions.group(i) === 0
    if (filter === 'broadleaf') return predictions.group(i) === 1
    if (filter === 'unknown') return predictions.group(i) === 2
    return predictions.label[i] === Number(filter)
  }
  return z[i] >= low && (mode !== 'stand' || !filter || (v.stands[stand[i]][1] || '_') === filter)
}
function showP(p) {
  const i = p[2]
  if (i < 0 ? low > 300 : z[i] < low) return false
  if (isTrial()) {
    const t = trials.get(i)
    if (!t) return false
    if (!filter) return true
    if (filter === 'Conifer' || filter === 'Broadleaf') return t.decision !== 'Review' && t.group === filter
    return t.decision === filter
  }
  const g = genus(p)
  if (filter === 'conifer') return conifers.has(g)
  if (filter === 'deciduous') return broadleaves.has(g) || g === 'Larix'
  if (filter === 'broadleaf') return broadleaves.has(g)
  if (filter === 'named') return !!p[4]
  return !filter || (p[4] || '_') === filter
}
const category = (p) => (isTrial() ? trialNames.indexOf(trialName(trials.get(p[2]))) : p[7])
const pointX = (p) => (isTrial() ? xs[p[2]] + 0.5 : p[0]),
  pointY = (p) => (isTrial() ? ys[p[2]] + 0.5 : p[1])
function setFilterOptions() {
  const sel = $('filter')
  let pairs
  if (predicted())
    pairs = [
      ['', 'All model suggestions'],
      ['conifer', 'Conifer · group score ≥ 70'],
      ['broadleaf', 'Broadleaf · group score ≥ 70'],
      ['unknown', 'Group uncertain'],
      ...predictions.classes.map((c, i) => [String(i), c.name]),
    ]
  else if (isTrial())
    pairs = [
      ['', 'All trial trees'],
      ['Conifer', 'Conifers · includes group only'],
      ['Broadleaf', 'Deciduous broadleaves · includes group only'],
      ['Review', 'Review needed'],
      ...Object.entries(common).map(([k, v]) => [k, v + ' · provisional']),
    ]
  else if (isPark())
    pairs = [
      ['', 'All City records'],
      ['named', 'All named trees'],
      ['conifer', 'Conifers'],
      ['deciduous', 'Deciduous · includes larch'],
      ['broadleaf', 'Deciduous broadleaves'],
      ...inventoryFilter.map((k) => [k, k]),
      ['_', 'Name missing'],
    ]
  else
    pairs = [
      ['', 'All stand types'],
      ...codes.filter(Boolean).map((c) => [c, named[c] + ' stands']),
      ['_', 'No stand species'],
    ]
  sel.replaceChildren(...pairs.map(([k, v]) => new Option(v, k)))
}

// The ranking is stable through a jump or a pan. Only a rectangle or a
// changed filter can change the candidates. Keep the ten best without sorting
// the entire inventory. Always test a peak's centre, even for City links.
let lastRanking = ''
function ranking() {
  const key = JSON.stringify([mode, filter, low, bbox, scoreFloor, shortlist])
  if (key === lastRanking) return
  lastRanking = key
  const best = []
  let eligible = 0
  function add(i) {
    if (i < 0 || z[i] < low) return
    if (bbox && !inBox(xs[i] + 0.5, ys[i] + 0.5, bbox)) return
    eligible++
    let j = best.length
    if (j === 10 && z[i] < z[best[9]]) return
    while (j > 0 && (z[i] > z[best[j - 1]] || (z[i] === z[best[j - 1]] && id[i] < id[best[j - 1]]))) j--
    if (j < 10) {
      best.splice(j, 0, i)
      if (best.length > 10) best.pop()
    }
  }
  if (isPark()) {
    for (const p of parks) if (showP(p)) add(p[2])
  } else {
    const end = bbox ? fromY(bbox[3]) : v.n
    for (let i = bbox ? fromY(bbox[1]) : 0; i < end; i++) if (show(i)) add(i)
  }
  $('rankingScope').textContent = bbox ? 'Count area' : 'Citywide'
  $('leader').replaceChildren()
  $('others').replaceChildren()
  $('more').hidden = best.length < 2
  $('more').open = false
  $('otherCount').textContent = 'Show next ' + Math.max(0, best.length - 1) + ' · ' + fmt(eligible) + ' eligible peaks'
  $('rankNote').textContent = !eligible
    ? 'No measured peaks. Try a larger area or another filter.'
    : predicted()
      ? z[best[0]] > 6000
        ? 'Extreme height. Check for structures before treating it as a tree.'
        : 'Ranked by height. Scores show model support out of 100.'
      : isTrial()
        ? 'Held-out predictions only. Species require agreement.'
        : isPark()
          ? ['deciduous', 'conifer', 'broadleaf'].includes(filter)
            ? 'Groups use recorded genera. Citywide, 20 named links lack a genus.'
            : 'Only linked peaks qualify. City matches can be off by up to 2.5 m.'
          : mode === 'stand'
            ? 'These peaks are in matching stands. Individual species may differ.'
            : z[best[0]] > 6000
              ? 'Extreme height. Check for structures before treating it as a tree.'
              : 'Select a result to inspect the peak.'
  best.forEach((i, j) => {
    const k = link[i] - 1,
      p = parks[k],
      btn = document.createElement('button')
    const label = predicted() ? suggestion(i) : isTrial() ? trialName(trials.get(i)) : p?.[4] || 'Peak ' + fmt(id[i])
    btn.innerHTML =
      '<small>' + (j + 1) + '</small><span>' + safe(label) + '</span><b>' + (z[i] / 100).toFixed(2) + ' m ↗</b>'
    btn.onclick = () => {
      toggleBox(false)
      resetFind()
      highlight = null
      mark({ i, k, x: xs[i] + 0.5, y: ys[i] + 0.5, rank: j + 1 }, true)
    }
    $(j === 0 ? 'leader' : 'others').append(btn)
  })
}
const sw = () =>
  predicted()
    ? predictionPalette[colour]
    : isPark()
      ? parkColors
      : mode === 'stand'
        ? standColors
        : mode === 'height'
          ? heightColors
          : denColors
function rebuild() {
  grid = null
  counts = null
  if (isPark()) return
  const hmode = mode === 'height',
    den = mode === 'density',
    step = (gridStep = den ? 100 : 10),
    w = Math.ceil(v.width / step),
    h = Math.ceil(v.height / step)
  const size = w * h,
    num = new Uint16Array(size),
    val = hmode ? new Uint32Array(size) : den ? null : new Uint8Array(size),
    palette = sw().map((k) => parseInt(k.slice(1), 16)),
    tallest = predicted() ? new Uint16Array(size) : null
  for (let i = 0; i < v.n; i++) {
    if (!show(i)) continue
    let j = Math.floor(ys[i] / step) * w + Math.floor(xs[i] / step)
    num[j]++
    if (hmode) val[j] += z[i]
    else if (tallest) {
      if (z[i] > tallest[j]) {
        tallest[j] = z[i]
        val[j] = predictionBand(i)
      }
    } else if (!den) val[j] = codeIndex[stand[i]]
  }
  const img = document.createElement('canvas')
  img.width = w
  img.height = h
  const g = img.getContext('2d'),
    out = g.createImageData(w, h),
    b = out.data
  for (let i = 0; i < size; i++) {
    let n = num[i]
    if (n === 0) continue
    let k = palette[den ? dband(n) : hmode ? band(val[i] / n) : val[i]],
      o = i * 4
    b[o] = k >> 16
    b[o + 1] = (k >> 8) & 255
    b[o + 2] = k & 255
    b[o + 3] = den ? 222 : Math.min(255, 128 + n * 38)
  }
  g.putImageData(out, 0, 0)
  grid = img
  if (den) counts = num
}
function names() {
  if (predicted())
    return colour === 'group'
      ? predictions.groupNames
      : colour === 'confidence'
        ? predictions.confidenceNames
        : predictions.classes.map((c) => c.name)
  return mode === 'height'
    ? heightNames
    : isTrial()
      ? trialNames
      : isPark()
        ? parkNames
        : mode === 'stand'
          ? standNames
          : denNames
}
const tally = (b, fn) => {
  if (isPark()) {
    for (let k = 0; k < parks.length; k++) {
      let p = parks[k]
      if (showP(p) && inBox(pointX(p), pointY(p), b)) fn(p[2], k, pointX(p), pointY(p))
    }
  } else {
    let last = fromY(b[3])
    for (let i = fromY(b[1]); i < last; i++)
      if (xs[i] + 0.5 >= b[0] && xs[i] + 0.5 < b[2] && show(i)) fn(i, link[i] - 1, xs[i] + 0.5, ys[i] + 0.5)
  }
}
let currentCount = 0
function stats() {
  ranking()
  const b = bbox || view(),
    all = !bbox && inBox(v.bounds[0], v.bounds[1], b) && inBox(v.bounds[2] + 1, v.bounds[3] + 1, b),
    cats = names(),
    colors = sw(),
    bars = cats.map(() => 0)
  let n = 0,
    sum = 0,
    measured = 0,
    namedCount = 0
  tally(b, (i, k) => {
    n++
    if (i >= 0) {
      measured++
      sum += z[i]
    }
    if (k >= 0 && parks[k][4]) namedCount++
    if (isPark()) bars[category(parks[k])]++
    else if (mode === 'height') bars[band(z[i])]++
    else if (predicted()) bars[predictionBand(i)]++
    else if (mode === 'stand') bars[codeIndex[stand[i]]]++
    else bars[dband(counts[Math.floor(ys[i] / 100) * grid.width + Math.floor(xs[i] / 100)])]++
  })
  currentCount = n
  $('count').textContent = fmt(n)
  $('countName').textContent = isTrial()
    ? 'Held-out trial trees'
    : isPark()
      ? 'City tree records'
      : 'LiDAR treetop candidates'
  $('scope').textContent = bbox
    ? 'Count area · ' + fmt(Math.round(((b[2] - b[0]) * (b[3] - b[1])) / 100) / 100) + ' ha'
    : all
      ? 'Citywide'
      : 'In this view'
  $('clear').hidden = !bbox
  const fact = (t, x) => '<div><b>' + x + '</b><small>' + t + '</small></div>'
  $('facts').innerHTML =
    fact('Mean height', measured ? (sum / measured / 100).toFixed(1) + ' m' : '—') +
    (isPark()
      ? fact('With height', fmt(measured))
      : bbox
        ? fact('Peaks / ha', fmt(Math.round((n * 10000) / ((b[2] - b[0]) * (b[3] - b[1])))))
        : fact('City name links', fmt(namedCount)))
  $('legend').classList.toggle('predictions', predicted())
  $('keyTitle').textContent = predicted()
    ? { group: 'Predicted group', species: 'Best model match', confidence: 'Species score / 100' }[colour]
    : mode === 'height'
      ? 'Height above ground'
      : mode === 'density'
        ? 'Peaks per hectare'
        : isTrial()
          ? 'Model decisions'
          : isPark()
            ? 'Tree names'
            : 'Stand composition'
  $('keyHint').textContent = isTrial() ? 'Test trees' : isPark() ? 'Records' : 'Treetops'
  $('legend').innerHTML = cats
    .map(
      (k, i) =>
        '<div class="item"><i class="dot" style="background:' +
        colors[i] +
        '"></i><span>' +
        safe(k) +
        '</span><span>' +
        fmt(bars[i]) +
        '</span></div>',
    )
    .join('')
  $('note').textContent = predicted()
    ? (s < 0.4
        ? 'Colours show the tallest qualifying peak per 10 m cell. Counts include every qualifying peak. '
        : 'Select any peak for its predicted name and scores. ') + 'Group and species estimates can disagree.'
    : isTrial()
      ? 'Model trial on five species. The colour shows the provisional result. Select a peak to compare it with the City record.'
      : isPark()
        ? 'City inventory names. Unmatched records have no LiDAR height and appear only at the 3 m default.'
        : mode === 'stand'
          ? 'Colour shows the leading species in the surrounding stand. Counts are treetops in those stands, not species totals.'
          : mode === 'density'
            ? 'Each square covers 1 ha. Counts show treetops in each density range. Edge cells can be partly outside the city.'
            : s < 0.4
              ? 'Overview shows mean height in 10 m cells. Zoom in to inspect a single treetop.'
              : s > 1.15
                ? 'Dot size reflects crown width. A rust ring marks a peak linked to a named City tree.'
                : 'Dot size reflects crown width. Select a dot for height and species information.'
  $('csv').textContent = bbox ? 'Export counted trees' : 'Export visible trees'
  $('csv').insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24"><path d="' + icons.download + '"/></svg>')
  $('csv').disabled = n === 0 || n > 50000
  $('csvnote').textContent =
    n > 50000
      ? 'Zoom in or count an area of up to 50,000 trees to export a CSV.'
      : n
        ? 'CSV with coordinates, height and species sources.'
        : 'No matching trees. Try a wider area or lower height.'
}
function resize() {
  const fitted = !s || s <= minS * 1.001
  const r = $('stage').getBoundingClientRect()
  screenW = r.width
  screenH = r.height
  dpr = Math.min(devicePixelRatio || 1, 2)
  $('map').width = Math.round(screenW * dpr)
  $('map').height = Math.round(screenH * dpr)
  minS = Math.min((W() - 45) / 19760, Math.max(60, H() - 132) / 25370)
  if (fitted || s < minS) position(11584, 13844, minS)
  else refresh()
}
function refresh() {
  if (!ready) return
  requestDraw()
  clearTimeout(timer)
  timer = setTimeout(stats, 80)
}
function requestDraw() {
  if (!pending)
    pending = requestAnimationFrame(() => {
      pending = 0
      draw()
    })
}
const clip = (a, l, h) => Math.max(l, Math.min(h, a))
const northSouth = (t) => {
  let [x0, y0, x1, y1] = t
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]
}
function position(x, y, q) {
  s = clip(q, minS, 32)
  cx = clip(x, 1450, 21900)
  cy = clip(y, 1050, 26750)
  if (s > minS * 1.001 && !geomCtx.isPointInPath(border, cx, cy, 'evenodd')) {
    let d = Infinity,
      u = cx,
      w = cy
    for (let poly of v.boundary) {
      let ring = poly[0]
      for (let i = 1; i < ring.length; i++) {
        let [p, q] = ring[i - 1],
          [a, b] = ring[i],
          dx = a - p,
          dy = b - q,
          f = clip(((cx - p) * dx + (cy - q) * dy) / (dx * dx + dy * dy || 1), 0, 1)
        let xx = p + f * dx,
          yy = q + f * dy,
          e = (xx - cx) ** 2 + (yy - cy) ** 2
        if (e < d) {
          d = e
          u = xx
          w = yy
        }
      }
    }
    cx = u
    cy = w
  }
  if (s <= minS * 1.001) {
    cx = 11584
    cy = 13844 - 4 / s
  }
  refresh()
}
function home() {
  bbox = null
  highlight = null
  closeDetails()
  toggleBox(false)
  resetFind()
  position(11584, 13844, minS)
}
function zoom(f, x = W() / 2, y = H() / 2) {
  let [a, b] = world(x, y),
    k = clip(s * f, minS, 32)
  position(a - (x - W() / 2) / k, b - (y - H() / 2) / k, k)
}
function dot(x, y, r, c, stroke) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = c
  ctx.fill()
  if (stroke) {
    ctx.lineWidth = stroke
    ctx.strokeStyle = '#ffffffde'
    ctx.stroke()
  }
}
function paintParks() {
  ctx.globalAlpha = 0.94
  const r = s < 0.1 ? 2.7 : s < 0.6 ? 3.7 : 6.5
  for (let p of parks) {
    if (!showP(p)) continue
    let x = sx(pointX(p)),
      y = sy(pointY(p))
    if (x < -10 || x > W() + 10 || y < -10 || y > H() + 10) continue
    dot(x, y, r, parkColors[category(p)], s > 0.18 ? 1.1 : 0.55)
  }
  ctx.globalAlpha = 1
}
const geomCtx = document.createElement('canvas').getContext('2d')
function guide(l, t, r, b) {
  if (s < 0.18) return
  function trace(pts, d = 1) {
    ctx.moveTo(pts[0] / d, pts[1] / d)
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] / d, pts[i + 1] / d)
  }
  ctx.beginPath()
  for (const [k, x, y, x1, y1, p] of base.fields)
    if (x1 >= l && x <= r && y1 >= t && y <= b) {
      trace(p)
      ctx.closePath()
    }
  ctx.fillStyle = '#e1edd7'
  ctx.fill()
  ctx.lineWidth = Math.max(0.82 / s, 1.35)
  ctx.strokeStyle = '#c7cabb'
  ctx.beginPath()
  for (const [k, x, y, x1, y1, p] of base.paths) if (x1 >= l && x <= r && y1 >= t && y <= b) trace(p)
  ctx.stroke()
  if (s < 0.26) return
  ctx.beginPath()
  for (let u = Math.floor((l - 1500) / 500); u <= Math.floor(r / 500); u++)
    for (let w = Math.floor((t - 1500) / 500); w <= Math.floor(b / 500); w++) {
      let bunch = base.roofGrid.get(u + 100 * w)
      if (!bunch) continue
      for (let [x, y, x1, y1, p] of bunch)
        if (x1 >= l && x <= r && y1 >= t && y <= b) {
          trace(p, 2)
          ctx.closePath()
        }
    }
  ctx.fillStyle = '#dedfd7'
  ctx.fill()
  ctx.lineWidth = 0.85 / s
  ctx.strokeStyle = '#cecec7'
  ctx.stroke()
}
function draw() {
  if (!ready) return
  let [l, t, r, b] = view(),
    swatch = sw(),
    dense = mode === 'density',
    fine = s >= 0.4
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#e7ede8'
  ctx.fillRect(0, 0, W(), H())
  ctx.save()
  ctx.translate(sx(0), sy(0))
  ctx.scale(s, s)
  ctx.fillStyle = '#f9f8f0'
  ctx.fill(border, 'evenodd')
  ctx.fillStyle = '#a4cedd'
  ctx.fill(water, 'evenodd')
  ctx.lineWidth = 1 / s
  ctx.strokeStyle = '#8cbacc'
  ctx.stroke(water)
  if (grid && (!fine || dense)) {
    ctx.imageSmoothingEnabled = !dense && s < 0.12
    ctx.imageSmoothingQuality = 'high'
    ctx.globalAlpha = dense && fine ? 0.42 : 1
    ctx.drawImage(grid, 0, 0, grid.width * gridStep, grid.height * gridStep)
    ctx.globalAlpha = 1
  }
  guide(l, t, r, b)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const drawRoads = roads.filter(
    (p) => p.r >= l && p.l <= r && p.b >= t && p.t <= b && (s > 0.108 || p.k <= 3 || (s > 0.059 && p.k <= 5)),
  )
  for (let outer = 1; outer >= 0; outer--)
    for (let q of drawRoads) {
      let big = q.k <= 3,
        wide = clip(s * (big ? 11 : 6), big ? 0.95 : 0.58, 90)
      ctx.lineWidth = (outer ? wide + (big ? 1.15 : 0.9) : wide) / s
      ctx.strokeStyle = outer ? (big ? '#bcbdb0' : '#d4d7ce') : big ? '#fffbee' : '#fff'
      ctx.stroke(q.p)
    }
  ctx.lineWidth = 1.15 / s
  ctx.strokeStyle = '#4b7367'
  ctx.setLineDash([5 / s, 3 / s])
  ctx.stroke(border)
  ctx.setLineDash([])
  ctx.restore()
  if (fine && !isPark()) {
    let end = fromY(b + 14)
    ctx.globalAlpha = 0.91
    let palette = dense ? ['#12453b'] : swatch
    for (let i = fromY(t - 14); i < end; i++) {
      let x = xs[i] + 0.5
      if (x < l - 14 || x > r + 14 || !show(i)) continue
      let u = sx(x),
        v0 = sy(ys[i] + 0.5),
        color =
          palette[dense ? 0 : mode === 'height' ? band(z[i]) : predicted() ? predictionBand(i) : codeIndex[stand[i]]],
        rad = clip(Math.sqrt(area[i] / Math.PI) * s * 0.74, 1.25, 22)
      if (s < 1.1) {
        ctx.fillStyle = color
        ctx.fillRect(u - rad * 0.75, v0 - rad * 0.75, rad * 1.5, rad * 1.5)
      } else {
        dot(u, v0, rad, color, rad > 3 ? 0.85 : 0)
        if (rad > 9) dot(u, v0, 1.75, '#fff')
      }
    }
    ctx.globalAlpha = 1
  }
  if (dense && s > 0.16) {
    for (let i = clip(Math.floor(l / 100), 0, grid.width); i <= Math.min(Math.floor(r / 100), grid.width - 1); i++)
      for (
        let j = clip(Math.floor(t / 100), 0, grid.height);
        j <= Math.min(Math.floor(b / 100), grid.height - 1);
        j++
      ) {
        let n = counts[j * grid.width + i]
        if (!n) continue
        let x = sx(i * 100),
          y = sy(j * 100)
        ctx.strokeStyle = '#fff9'
        ctx.lineWidth = 0.8
        ctx.strokeRect(x, y, 100 * s, 100 * s)
        if (s > 0.35) {
          ctx.font = '600 12px system-ui'
          ctx.textAlign = 'center'
          ctx.fillStyle = '#ffffffec'
          ctx.fillRect(x + 50 * s - 15, y + 50 * s - 9, 30, 18)
          ctx.fillStyle = '#173936'
          ctx.fillText(n, x + 50 * s, y + 50 * s + 4)
        }
      }
  }
  if (isPark()) paintParks()
  if (fine && mode === 'height' && s > 1.15) {
    ctx.lineWidth = 1.65
    ctx.strokeStyle = '#bb4b23'
    for (const p of parks) {
      if (p[2] < 0 || !p[4] || z[p[2]] < low) continue
      const i = p[2],
        x = sx(xs[i] + 0.5),
        y = sy(ys[i] + 0.5)
      if (x < -23 || y < -23 || x > W() + 23 || y > H() + 23) continue
      ctx.beginPath()
      ctx.arc(x, y, clip(Math.sqrt(area[i] / Math.PI) * s * 0.74, 1.25, 22) + 1.25, 0, 2 * Math.PI)
      ctx.stroke()
    }
  }
  const labelsUsed = [],
    drawText = (txt, x, y, theta, font, color) => {
      if (
        !txt ||
        x < 30 ||
        x > W() - 30 ||
        y < 25 ||
        y > H() - 32 ||
        (y < 69 && (x < 335 || x > W() - 140)) ||
        (y < 260 && x > W() - 87)
      )
        return
      ctx.font = font
      let w = ctx.measureText(txt).width + 14,
        ww = 0.5 * Math.abs(Math.cos(theta)) * w + 8,
        hh = 0.5 * Math.abs(Math.sin(theta)) * w + 12
      if (
        x - ww < 2 ||
        x + ww > W() - 2 ||
        labelsUsed.some((o) => Math.abs(o[0] - x) < o[2] + ww && Math.abs(o[1] - y) < o[3] + hh)
      )
        return
      labelsUsed.push([x, y, ww, hh])
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(theta)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineJoin = 'round'
      ctx.lineWidth = 3.5
      ctx.strokeStyle = '#ffffffeb'
      ctx.fillStyle = color
      ctx.strokeText(txt, 0, 0)
      ctx.fillText(txt, 0, 0)
      ctx.restore()
    }
  if (s < 0.39)
    for (let n of [
      'Downtown',
      'College Heights',
      'Cranbrook Hill',
      'Hart Highlands',
      'Blackburn',
      'North Nechako',
      'Chief Lake',
      'Airport',
      'West Bowl',
      'Heritage',
      'Old Summit Lake',
      'Central Hart',
      'Fraserview',
      'Southwest',
      'Austin East',
    ]) {
      let q = labels.find((q) => q[0] === n)
      if (q) drawText(n, sx((q[2] + q[4]) / 2), sy((q[3] + q[5]) / 2), 0, '600 12px system-ui', '#29443d')
    }
  if (s > 0.08 && !dense) {
    if (s > 0.16 && s < 6)
      for (let q of labels)
        if (q[1] === 'Park')
          drawText(q[0], sx((q[2] + q[4]) / 2), sy((q[3] + q[5]) / 2), 0, '600 11px system-ui', '#34634d')
    let done = new Set()
    for (let p of drawRoads)
      if (p.max * s > 80 && !done.has(p.name)) {
        let n = labelsUsed.length
        drawText(p.name, sx(p.lx), sy(p.ly), p.angle, '500 11px system-ui', '#52605e')
        if (n !== labelsUsed.length) done.add(p.name)
      }
  }
  if (highlight) {
    let [x, y, name] = highlight
    drawText(name, sx(x), sy(y) - 19, 0, '650 12px system-ui', '#0d6251')
  }
  if (bbox || draft) {
    let a = draft || bbox
    ctx.strokeStyle = '#103f39'
    ctx.lineWidth = 2
    ctx.fillStyle = '#70cfb227'
    let dims = [sx(a[0]), sy(a[1]), s * (a[2] - a[0]), s * (a[3] - a[1])]
    ctx.fillRect(...dims)
    ctx.strokeRect(...dims)
    ctx.strokeStyle = 'white'
    ctx.setLineDash([6, 5])
    ctx.lineWidth = 1
    ctx.strokeRect(...dims)
    ctx.setLineDash([])
  }
  if (sel) {
    let x = sx(sel.x),
      y = sy(sel.y)
    dot(x, y, 10, '#0000', 5)
    ctx.strokeStyle = '#102c28'
    ctx.lineWidth = 2.6
    ctx.stroke()
    dot(x, y, 2.5, '#fff')
  }
  let length = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1].find((d) => d * s <= 94) || 1
  $('scale').innerHTML =
    (length >= 1000 ? length / 1000 + ' km' : length + ' m') + '<div style="width:' + length * s + 'px"></div>'
  $('hint').hidden = !!sel || (!!bbox && !drawing)
  $('hint').textContent = drawing
    ? 'Drag a rectangle around the trees to count'
    : fine || isPark()
      ? 'Select a tree for details'
      : 'Select a location to zoom to individual trees'
}
function find(x, y) {
  if (!isPark() && s < 0.4) return null
  let d0 = isPark() ? 14 : clip(4 * s, 10, 24),
    p = null
  const [a, b] = world(x, y),
    q = d0 / s
  tally([a - q, b - q, a + q, b + q], (i, k, u, v0) => {
    let dist = Math.hypot(sx(u) - x, sy(v0) - y)
    if (dist < d0) {
      d0 = dist
      p = { i, k, x: u, y: v0 }
    }
  })
  return p
}
function closeDetails() {
  sel = null
  $('tip').hidden = true
  $('inspect').hidden = true
  requestDraw()
}
const row = (a, b) => '<div class="spread"><span class="small">' + safe(a) + '</span><b>' + safe(b) + '</b></div>'
function inspect(o) {
  sel = o
  let { i, k, x, y } = o,
    p = parks[k],
    st = i < 0 ? [] : v.stands[stand[i]],
    ll = toLL(x, y),
    has = i >= 0,
    hasName = !!p?.[4]
  let html =
    '<div class="cap">' +
    (o.rank ? (bbox ? 'Area' : 'City') + ' rank ' + o.rank + ' · ' : '') +
    (has ? 'Peak ' + fmt(id[i]) : 'City record ' + p[3]) +
    '</div><h2>' +
    safe(hasName ? p[4] : p ? 'Name missing' : predictions ? 'Unverified peak' : 'Species unknown') +
    '</h2>'
  if (has && z[i] > 6000)
    html += '<p class="alert">Extreme return · check for a structure or other non-tree object.</p>'
  if (p) {
    if (p[5]) html += '<p><em>' + safe(p[5]) + '</em></p>'
    html +=
      '<p>City inventory #' +
      safe(p[3]) +
      (has
        ? ' · ' + Math.hypot(p[0] - xs[i] - 0.5, p[1] - ys[i] - 0.5).toFixed(1) + ' m from the LiDAR peak'
        : ' · No matched peak') +
      '</p>'
  } else html += '<p>No linked City tree record</p>'
  html +=
    '<div class="line">' +
    row('LiDAR height', has ? (z[i] / 100).toFixed(2) + ' m' : 'Unavailable') +
    (has
      ? row('Crown diameter', (2 * Math.sqrt(area[i] / Math.PI)).toFixed(1) + ' m') + row('Crown area', area[i] + ' m²')
      : '') +
    (p?.[6] ? row('Planted', p[6]) : '') +
    '</div>'
  if (p && groupCity(p)) html += row('City group', groupCity(p))
  if (has && predictions) {
    const cls = predictions.classes[predictions.label[i]],
      score = predictions.score[i],
      conifer = predictions.conifer[i],
      notes = predictions.notes(i)
    const [hits, assigned] = evidence[predictions.label[i]]
    const validation = assigned
      ? hits + ' of ' + assigned + ' predictions of this label matched held-out City records.'
      : 'No held-out City tree received this label.'
    html +=
      '<div id="predictionCard"><div class="cap">Citywide model · provisional</div><strong>' +
      safe(cls.name) +
      '</strong>' +
      (cls.conifer === null ? '' : '<em class="small">' + safe(cls.latin) + '</em>') +
      row('Species score', score + ' / 100') +
      '<div class="scoreTrack"><div style="width:' +
      score +
      '%"></div></div>' +
      row('Group estimate', predictions.groupNames[predictions.group(i)]) +
      row('Conifer score', conifer + ' / 100') +
      row('Broadleaf score', 100 - conifer + ' / 100') +
      (notes ? '<p class="alert">' + safe(notes) + '</p>' : '') +
      '<p' +
      (hits ? '' : ' class="alert"') +
      '>' +
      validation +
      '</p>' +
      '<p>Scores measure model support. City inventory training favours planted trees. Forest names are unverified.</p></div>'
  }
  const trial = trials.get(i)
  if (trial) {
    html +=
      '<div class="line"><div class="cap">Held-out model trial</div>' +
      row('Provisional result', trialName(trial)) +
      row('Extra Trees', common[trial.trees]) +
      row('Linear SVM', common[trial.linear]) +
      row('LightGBM group', trial.group) +
      row('LiDAR + seasonal NDVI', common[trial.season]) +
      row('Extra Trees score', trial.score.toFixed(2)) +
      '<p>Five possible names. Scores are uncalibrated. The City name above is the reference.</p></div>'
  }
  if (has) {
    html += '<div class="line"><div class="cap">Surrounding stand' + (st[0] ? ' · ' + st[0] : '') + '</div>'
    if (!st.length) html += '<p>No recorded stand species here.</p>'
    else {
      for (let a = 1; a < st.length; a += 2)
        if (st[a]) html += row(named[st[a]] || st[a], st[a + 1] == null ? '—' : st[a + 1] + '%')
      html += '<p>Stand composition cannot identify this tree.</p>'
    }
    html += '</div>'
  }
  $('detail').innerHTML = html + '<p class="line">' + ll[1] + '° N &nbsp; ' + (-ll[0]).toFixed(6) + '° W</p>'
  $('tip').hidden = true
  $('inspect').hidden = false
  $('inspect').scrollTop = 0
  requestDraw()
}
let draft = null,
  points = new Map(),
  drag = null,
  pinch = null
function toggleBox(on) {
  drawing = on
  draft = null
  $('box').setAttribute('aria-pressed', on)
  $('map').style.cursor = on ? 'crosshair' : 'grab'
  if (on) closeDetails()
  requestDraw()
}
function mark(p, fit) {
  if (!p) return
  closeDetails()
  if (fit || s < 1.8) {
    let k = fit ? 2.6 : Math.max(2.3, s)
    position(p.x + (W() > 690 ? 145 / k : 0), p.y + (W() > 690 ? 0 : (H() * 0.2) / k), k)
  }
  inspect(p)
}
function switchMode(next) {
  mode = next
  low = +$('min').value * 100
  filter = ''
  closeDetails()
  let spec = mode === 'stand' || isPark() || predicted()
  $('predictionTools').hidden = !predicted()
  document
    .querySelectorAll('[data-mode]')
    .forEach((btn) => btn.setAttribute('aria-pressed', btn.dataset.mode === (spec ? 'species' : mode)))
  $('source').value = spec ? mode : 'height'
  $('filterlabel').hidden = !spec
  document.querySelector('aside').scrollTo(0, 0)
  if (spec) setFilterOptions()
  rebuild()
  refresh()
}
function clearSearch() {
  $('results').hidden = true
}
function resetFind() {
  $('query').value = ''
  $('searchClear').hidden = true
  clearSearch()
}
function applyPlace(q) {
  toggleBox(false)
  closeDetails()
  bbox = null
  clearSearch()
  $('query').value = q[0]
  $('searchClear').hidden = false
  let x = (q[2] + q[4]) / 2,
    y = (q[3] + q[5]) / 2
  highlight = [x, y, q[0]]
  position(x, y, Math.min(W() / Math.max(220, q[4] - q[2]), H() / Math.max(190, q[5] - q[3])) * 0.78)
}
function search() {
  let q = $('query').value.trim().toLowerCase(),
    host = $('results')
  $('searchClear').hidden = !q
  host.hidden = false
  host.replaceChildren()
  let choices = q
    ? base.places
        .filter((a) => a[0].toLowerCase().includes(q))
        .sort((a, b) => a[0].toLowerCase().indexOf(q) - b[0].toLowerCase().indexOf(q) || a[0].length - b[0].length)
    : [
        'Lheidli T’enneh Memorial Park',
        'Cottonwood Island Park',
        'College Heights',
        'Downtown',
        'Cranbrook Hill',
        'Hart Highlands',
      ]
        .map((n) => base.places.find((p) => p[0] === n))
        .filter(Boolean)
  for (let p of choices.slice(0, 10)) {
    const btn = document.createElement('button')
    btn.innerHTML = safe(p[0]) + '<small>' + safe(p[1]) + '</small>'
    btn.onclick = () => applyPlace(p)
    host.append(btn)
  }
  if (!choices.length) host.textContent = 'No street, park or area found.'
}
function download() {
  stats()
  if (currentCount > 50000 || !currentCount) return
  let rows = [
    [
      'source',
      'crown_id',
      'city_record_id',
      'latitude',
      'longitude',
      'lidar_height_m',
      'crown_area_m2',
      'crown_diameter_m',
      'city_common_name',
      'city_scientific_name',
      'match_distance_m',
      'vri_leading_species',
      'vri_leading_pct',
      'vri_year',
      'city_group',
      'model_lidar',
      'model_linear',
      'model_lightgbm_group',
      'model_lidar_season',
      'model_score',
      'model_decision',
      'peak_latitude',
      'peak_longitude',
      ...(predictions
        ? [
            'predicted_name',
            'predicted_scientific_name',
            'species_score_100',
            'predicted_group',
            'conifer_score_100',
            'prediction_flags',
            'review_shortlist',
          ]
        : []),
    ],
  ]
  tally(bbox || view(), (i, k, x, y) => {
    let p = parks[k],
      ll = toLL(x, y),
      st = i >= 0 ? v.stands[stand[i]] : []
    const trial = trials.get(i),
      peak = i >= 0 ? toLL(xs[i] + 0.5, ys[i] + 0.5) : []
    rows.push([
      predicted() ? 'Citywide model' : isTrial() ? 'Model trial' : isPark() ? 'City' : 'LiDAR',
      i >= 0 ? id[i] : '',
      p?.[3],
      ll[1],
      ll[0],
      i >= 0 ? z[i] / 100 : '',
      i >= 0 ? area[i] : '',
      i >= 0 ? (2 * Math.sqrt(area[i] / Math.PI)).toFixed(1) : '',
      p?.[4],
      p?.[5],
      i >= 0 && p ? Math.hypot(p[0] - xs[i] - 0.5, p[1] - ys[i] - 0.5).toFixed(2) : '',
      named[st[1]],
      st[2],
      st[0],
      p ? groupCity(p) : '',
      trial?.trees,
      trial?.linear,
      trial?.group,
      trial?.season,
      trial?.score,
      trial?.decision,
      peak[1],
      peak[0],
      ...(predictions
        ? i < 0
          ? Array(7).fill('')
          : [
              predictions.classes[predictions.label[i]].name,
              predictions.classes[predictions.label[i]].latin,
              predictions.score[i],
              predictions.groupNames[predictions.group(i)],
              predictions.conifer[i],
              predictions.notes(i),
              predictions.shortlist(i),
            ]
        : []),
    ])
  })
  if (rows.length > 50001 || rows.length < 2) return
  const a = document.createElement('a')
  a.download = 'Prince-George-' + (isPark() ? 'records' : 'treetops') + '-' + (rows.length - 1) + '.csv'
  a.href = URL.createObjectURL(
    new Blob(
      [rows.map((r) => r.map((x) => '"' + String(x ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n')],
      { type: 'text/csv' },
    ),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 6000)
}
function bind() {
  $('about').onclick = () => $('infoBox').showModal()
  $('infoClose').onclick = () => $('infoBox').close()
  $('csv').onclick = download
  $('dismiss').onclick = closeDetails
  for (let btn of document.querySelectorAll('[data-mode]'))
    btn.onclick = () => {
      let m = btn.dataset.mode
      switchMode(
        m === 'species'
          ? $('source').value === 'height'
            ? predictions
              ? 'predicted'
              : 'parks'
            : $('source').value
          : m,
      )
    }
  $('source').onchange = (e) => switchMode(e.target.value)
  for (const id of ['filter', 'colour', 'floor', 'shortlist'])
    $(id).onchange = () => {
      filter = $('filter').value
      colour = $('colour').value
      scoreFloor = Number($('floor').value)
      shortlist = $('shortlist').checked
      closeDetails()
      rebuild()
      refresh()
    }
  $('min').oninput = (e) => {
    $('minVal').textContent = e.target.value + ' m'
    $('minVal').title = 'Release to apply'
  }
  $('min').onchange = (e) => {
    low = +e.target.value * 100
    closeDetails()
    rebuild()
    refresh()
  }
  $('query').oninput = search
  $('query').onfocus = search
  $('query').onkeydown = (e) => {
    if (e.key === 'Enter') $('results').firstElementChild?.click()
    if (e.key === 'Escape') resetFind()
  }
  $('searchClear').onclick = () => {
    resetFind()
    highlight = null
    requestDraw()
  }
  document.addEventListener('pointerdown', (e) => {
    if (!$('finder').contains(e.target)) clearSearch()
  })
  $('home').onclick = home
  $('plus').onclick = () => zoom(1.8)
  $('minus').onclick = () => zoom(1 / 1.8)
  $('box').onclick = () => toggleBox(!drawing)
  $('clear').onclick = () => {
    bbox = null
    closeDetails()
    refresh()
  }
  $('sample').onclick = () => {
    bbox = null
    toggleBox(false)
    $('min').value = 3
    $('minVal').textContent = '3 m'
    switchMode('parks')
    resetFind()
    highlight = null
    const p = parks[0]
    $('query').value = 'Lheidli T’enneh Memorial Park'
    $('searchClear').hidden = false
    mark({ i: p[2], k: 0, x: p[0], y: p[1] }, true)
  }
  const canvas = $('map')
  const pointer = (e) => {
    const b = canvas.getBoundingClientRect()
    return [e.clientX - b.left, e.clientY - b.top]
  }
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      let [x, y] = pointer(e)
      $('tip').hidden = true
      zoom(Math.exp(-clip(e.deltaY * (e.deltaMode ? 16 : 1) * (e.ctrlKey ? 0.016 : 0.0038), -0.72, 0.72)), x, y)
    },
    { passive: false },
  )
  function zoomState() {
    let [[x0, y0], [x1, y1]] = Array.from(points.values())
    return [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(1, Math.hypot(x1 - x0, y1 - y0))]
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    let [x, y] = pointer(e)
    points.set(e.pointerId, [x, y])
    $('tip').hidden = true
    if (points.size === 2) {
      pinch = zoomState()
      drag = null
      draft = null
      return
    }
    drag = { x, y, cx, cy, moved: false }
    if (drawing) draft = [...world(x, y), ...world(x, y)]
  }
  canvas.onpointermove = (e) => {
    let [x, y] = pointer(e)
    if (points.has(e.pointerId)) points.set(e.pointerId, [x, y])
    if (pinch && points.size >= 2) {
      let [a, b, d] = zoomState()
      zoom(d / pinch[2], a, b)
      position(cx + (pinch[0] - a) / s, cy + (pinch[1] - b) / s, s)
      pinch = [a, b, d]
      return
    }
    if (drag) {
      let dx = x - drag.x,
        dy = y - drag.y
      if (Math.hypot(dx, dy) > 3) drag.moved = true
      if (!drag.moved) return
      if (drawing) {
        draft = [...world(drag.x, drag.y), ...world(x, y)]
        requestDraw()
      } else position(drag.cx - dx / s, drag.cy - dy / s, s)
      return
    }
    if (drawing || e.pointerType === 'touch') return
    let o = find(x, y),
      tip = $('tip')
    tip.hidden = !o || !!sel
    canvas.style.cursor = o ? 'pointer' : 'grab'
    if (!tip.hidden) {
      tip.innerHTML =
        '<b>' +
        safe(
          predicted() ? suggestion(o.i) : isTrial() ? trialName(trials.get(o.i)) : parks[o.k]?.[4] || 'Species unknown',
        ) +
        '</b> · ' +
        (o.i < 0 ? 'No height' : (z[o.i] / 100).toFixed(1) + ' m')
      tip.style.left = Math.max(6, Math.min(W() - tip.offsetWidth - 7, x + 13)) + 'px'
      tip.style.top = Math.max(6, y - tip.offsetHeight - 10) + 'px'
    }
  }
  canvas.onpointerleave = () => {
    $('tip').hidden = true
  }
  canvas.onpointercancel = (e) => {
    points.delete(e.pointerId)
    pinch = null
    drag = null
    draft = null
    requestDraw()
  }
  canvas.onpointerup = (e) => {
    points.delete(e.pointerId)
    if (pinch) {
      pinch = null
      drag = null
      return
    }
    if (!drag) return
    let [x, y] = pointer(e),
      moved = drag.moved
    drag = null
    if (drawing) {
      if (draft && Math.abs(draft[0] - draft[2]) * s > 5 && Math.abs(draft[1] - draft[3]) * s > 5) {
        document.querySelector('aside').scrollTo(0, 0)
        bbox = northSouth(draft)
        toggleBox(false)
        refresh()
      } else {
        draft = null
        requestDraw()
      }
      return
    }
    if (moved) return
    const o = find(x, y)
    if (o) {
      mark(o, false)
      return
    }
    closeDetails()
    if (s < 0.4) {
      let a = world(x, y)
      position(...a, Math.max(0.55, s * 4.2))
    }
  }
  document.addEventListener('keydown', (e) => {
    if ($('infoBox').open || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return
    if (e.key === 'Escape') {
      if (sel) closeDetails()
      else {
        toggleBox(false)
        bbox = null
        refresh()
      }
    }
    if (e.key === '+' || e.key === '=') zoom(1.5)
    if (e.key === '-') zoom(1 / 1.5)
    if (e.key === 'Home') home()
    let d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (d) {
      e.preventDefault()
      position(cx + (d[0] * 105) / s, cy + (d[1] * 105) / s, s)
    }
  })
  window.addEventListener('resize', resize)
}
async function init() {
  let [a, b] = await Promise.all([data('streets'), data('trees')])
  base = JSON.parse(new TextDecoder().decode(a))
  unpack(b)
  const hash = $('predictions').dataset.grid
  if (hash) {
    predictions = readPredictions(new Uint8Array(await data('predictions')), v.n, hash)
    $('source').add(new Option('Citywide predictions · 4.87M', 'predicted'), 1)
    $('predictionHelp').hidden = false
  }
  bind()
  if (predictions) switchMode('predicted')
  else rebuild()
  ready = true
  resize()
  stats()
  draw()
  $('splash').hidden = true
}
init().catch((err) => {
  $('loadMsg').textContent =
    'Unable to read the map. Open the full file in a current version of Chrome or Safari. ' + err.message
  console.error(err)
})
