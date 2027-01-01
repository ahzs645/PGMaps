const $ = (id) => document.getElementById(id)
const set = (id, value) => {
  $(id).textContent = value
}
const workerUrl = URL.createObjectURL(
  new Blob(
    [
      /*WORKER*/
    ],
    { type: 'text/javascript' },
  ),
)
const classes = ['Unobserved', 'Occluded', 'Empty', 'Filled']
const colours = ['#132e37', '#fa9d57', '#477487', '#68e0ad']
const view = $('view')
const ctx = view.getContext('2d')
const fmt = (x) => x.toLocaleString('en-US')
let file = null,
  worker,
  data,
  plan = false

function report(value) {
  set('message', value)
  $('message').hidden = !value
}

function start() {
  worker?.terminate()
  data = null
  $('result').hidden = true
  set('name', file?.name ?? 'Simulated forest · 64 × 16 m')
  if (file && file.size > 32 * 1024 * 1024) return report('Choose a smaller plot up to 32 MiB.')
  report('Reconstructing pulse paths and tracing voxels…')
  const w = new Worker(workerUrl)
  worker = w
  w.onerror = () => {
    if (w === worker) report('The analysis worker stopped. Try a smaller plot in a browser with WebAssembly support.')
  }
  w.onmessage = ({ data: result }) => {
    w.terminate()
    if (w !== worker) return
    if (result.error) return report(result.error)
    data = result
    const n = data.beams.length / 10
    const t = data.track.length / 8
    let ss = 0,
      support = 0
    for (let j = 0; j < data.track.length; j += 8) {
      ss += data.track[j + 6] * data.track[j + 7] ** 2
      support += data.track[j + 6]
    }
    set('rms', Math.sqrt(ss / support).toFixed(3) + ' m')
    set('estimates', fmt(t))
    set('coverage', fmt(n) + ' / ' + fmt(data.groups))
    set('incomplete', fmt(data.incomplete))
    set('returns', fmt(data.returns))
    data.counts.forEach((count, i) => set('c' + i, ((100 * count) / data.cells.length).toFixed(1) + '%'))
    const caution = file
      ? 'Original projected coordinates in metres are assumed. '
      : 'Synthetic returns from a simulated sensor 60 m above flat ground. '
    set(
      'note',
      caution +
        'Shadows extend to a flat floor at Z = ' +
        data.origin[2].toFixed(2) +
        ' m. Occlusion is a model estimate. Empty cells can still contain undetected vegetation.',
    )
    report(
      n < data.groups
        ? fmt(data.groups - n) +
            ' pulse groups could not be traced. Their recorded hits are included, but no beam or shadow was inferred for them.'
        : '',
    )
    $('result').hidden = false
    changeView(plan)
  }
  w.postMessage({ file, size: Number($('size').value), seconds: Number($('window').value) })
}

function changeView(top) {
  plan = top
  $('side').setAttribute('aria-pressed', String(!plan))
  $('top').setAttribute('aria-pressed', String(plan))
  const [nx, ny, nz] = data.shape
  const depth = plan ? nz : ny
  $('slice').max = depth - 1
  $('slice').value = Math.floor(depth * (plan ? 0.32 : 0.5))
  view.width = nx
  view.height = plan ? ny : nz
  resize()
  draw()
}

function resize() {
  if (!data) return
  const w = Math.min(view.parentElement.clientWidth - 2, (440 * view.width) / view.height)
  view.style.width = w + 'px'
  view.style.height = (w * view.height) / view.width + 'px'
}
function xyz(col, row) {
  const s = Number($('slice').value)
  const h = view.height - 1 - row
  return plan ? [col, h, s] : [col, s, h]
}
function cell([x, y, z]) {
  return data.cells[x + data.shape[0] * (y + z * data.shape[1])]
}
function coord(i, k) {
  return (data.origin[k] + data.size * (i + 0.5)).toFixed(3).replace(/0$/, '')
}
function draw() {
  const k = plan ? 2 : 1
  set('position', (plan ? 'Z' : 'Y') + ' = ' + coord(Number($('slice').value), k) + ' m')
  set(
    'dimensions',
    'X × ' + (plan ? 'Y' : 'Z') + '   ' + view.width * data.size + ' × ' + view.height * data.size + ' m',
  )
  set('readout', 'Move over a voxel to inspect its coordinates.')
  const img = ctx.createImageData(view.width, view.height)
  const rgb = colours.map((hex) =>
    hex
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16)),
  )
  for (let row = 0; row < view.height; row++) {
    for (let col = 0; col < view.width; col++) {
      const offset = 4 * (col + row * view.width)
      img.data.set(rgb[cell(xyz(col, row))], offset)
      img.data[offset + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}
function inspect(e) {
  const bounds = view.getBoundingClientRect()
  const pos = xyz(
    Math.min(view.width - 1, Math.floor(((e.clientX - bounds.left) * view.width) / bounds.width)),
    Math.min(view.height - 1, Math.floor(((e.clientY - bounds.top) * view.height) / bounds.height)),
  )
  set('readout', classes[cell(pos)] + ' · XYZ  ' + pos.map(coord).join(', ') + ' m')
}
function download(name, parts, type) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(parts, { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
$('track').onclick = () => download('track.csv', exportParts(data, 'track'), 'text/csv')
$('beams').onclick = () => download('pulses.csv', exportParts(data, 'beams'), 'text/csv')
$('voxels').onclick = () => download('voxels.json', exportParts(data, 'voxels'), 'application/json')
$('sample').onclick = () => {
  file = null
  $('size').value = '.5'
  $('window').value = '.05'
  plan = false
  start()
}
$('choose').onclick = () => $('file').click()
$('file').onchange = (e) => {
  if (e.target.files.length) {
    file = e.target.files[0]
    e.target.value = ''
    start()
  }
}
$('side').onclick = () => changeView(false)
$('top').onclick = () => changeView(true)
$('size').onchange = $('window').onchange = start
$('slice').oninput = draw
view.onpointermove = inspect
view.onclick = inspect
window.addEventListener('resize', resize)
start()
