const get = (x) => document.getElementById(x),
  set = (x, s) => (get(x).innerHTML = s)
const colors = ['#30e5bb', '#ff9a5c', '#70bfff', '#ffdb59'],
  keys = Object.keys(study.names)
const titles = [
  'Four IDs recovered, with errors along the boundaries',
  'Four neighbouring trees closely match the manual labels',
  'One return crossed between two trees',
  'The fine search can also pick up neighbouring trees',
  'Separation that already worked',
]
const counts = [
  'Tree 46 now has its own ID. It kept all 756 of its returns, but the new candidate also took 406 points from tree 58.',
  'The previous model gives trees 89 and 90 the same ID. The fine search assigns separate IDs and keeps at least 96% of each tree’s returns.',
  'One of tree 28’s 576 returns went to tree 27. The other 1,954 returns in this pair were assigned correctly.',
  'The previous method matches both trees. A dense pattern of vertical returns does not always identify a separate trunk.',
  'The previous method already matches all four trees here. Check what the fine search changes before choosing it.',
]
const swatch = (c) => '<span class="swatch" style="background:' + c + '"></span>'
const pct = (x) => (100 * x).toFixed(1) + '%'
const table = (head, rows) =>
  '<table><thead><tr>' +
  head.map((x) => '<th>' + x + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows
    .map(
      (r) =>
        '<tr class="' +
        r[0] +
        '">' +
        r
          .slice(1)
          .map((x) => '<td>' + x + '</td>')
          .join('') +
        '</tr>',
    )
    .join('') +
  '</tbody></table>'
let scene = 0,
  t,
  choice,
  selected = -1,
  az,
  el = 0,
  zoom = 1,
  request = 0,
  drag
function switchCase(i) {
  scene = i
  t = study.cases[i]
  choice = ['manual', ...(t.methods ?? ['column', 's14n6'])]
  selected = -1
  az = t.angle
  el = 0
  zoom = 1
  get('mode').value = 'ids'
  get('scale').checked = false
  get('context').checked = false
  set('plot', t.plot + '　/　BC drone LiDAR')
  set('heading', t.heading ?? titles[i])
  set('note', t.note)
  set(
    'tabs',
    study.cases
      .map(
        (d, j) => '<button class="' + (j === i ? 'active' : '') + '" data-scene="' + j + '">' + d.title + '</button>',
      )
      .join(''),
  )
  get('tabs')
    .querySelectorAll('button')
    .forEach((b) => (b.onclick = () => switchCase(+b.dataset.scene)))
  refresh()
}
function refresh() {
  set(
    'keys',
    '<button aria-pressed="' +
      (selected < 0) +
      '" data-key="-1">All trees</button>' +
      t.tags
        .map(
          (id, j) =>
            '<button aria-pressed="' +
            (selected === j) +
            '" data-key="' +
            j +
            '">' +
            swatch(colors[j]) +
            ' #' +
            id +
            '</button>',
        )
        .join(''),
  )
  get('keys')
    .querySelectorAll('button')
    .forEach(
      (b) =>
        (b.onclick = () => {
          selected = selected === +b.dataset.key ? -1 : +b.dataset.key
          refresh()
        }),
    )
  const cards = choice.map((m, j) => {
    const manual = !j,
      arr = t.info[m],
      match = manual ? 0 : arr.filter((x) => x.match > 0).length
    const title = manual
      ? 'Manual tree IDs'
      : '<select id="model' +
        j +
        '" aria-label="Method in panel ' +
        j +
        '">' +
        keys
          .map((n) => '<option value="' + n + '" ' + (m === n ? 'selected' : '') + '>' + study.names[n] + '</option>')
          .join('') +
        '</select>'
    const info = t.tags
      .map((tag, k) => {
        let a = manual ? t.info.column[k] : arr[k]
        return (
          '<div class="tile" style="color:' +
          colors[k] +
          '">#' +
          tag +
          (manual ? '' : ' → ' + (a.candidate > 0 ? a.candidate : '–')) +
          '<b>' +
          (manual ? (a.kept + a.missed).toLocaleString('en-CA') : pct(a.iou)) +
          '</b><small>' +
          (manual ? 'returns' : a.match > 0 ? 'matched' : 'unresolved') +
          '</small></div>'
        )
      })
      .join('')
    return (
      '<div class="panel"><div class="label">' +
      title +
      '<span class="tag">' +
      (manual ? 'Reference' : match + ' / ' + t.tags.length + ' matched') +
      '</span></div><canvas id="c' +
      j +
      '" aria-label="' +
      (manual ? 'Manual' : study.names[m]) +
      ' point cloud"></canvas><div class="tiles" style="grid-template-columns:repeat(' +
      t.tags.length +
      ',1fr)">' +
      info +
      '</div></div>'
    )
  })
  set('panes', cards.join(''))
  for (let j = 0; j < 3; j++) {
    if (j)
      get('model' + j).onchange = (e) => {
        choice[j] = e.target.value
        refresh()
      }
    let c = get('c' + j)
    c.onpointerdown = (e) => {
      c.setPointerCapture(e.pointerId)
      drag = [e.clientX, e.clientY, az, el]
    }
    c.onpointermove = (e) => {
      if (!drag) return
      az = ((drag[2] + (e.clientX - drag[0]) * 0.52 + 540) % 360) - 180
      el = Math.max(0, Math.min(90, drag[3] + (e.clientY - drag[1]) * 0.4))
      schedule()
    }
    c.onpointerup = c.onlostpointercapture = () => (drag = null)
  }
  updateText()
  draw()
}
function updateText() {
  const a = t.info[choice[2]],
    i = selected
  const detail = i < 0 ? '' : a[i]
  set(
    'summary',
    detail
      ? '<b>Tree ' +
          detail.manual +
          ' · ' +
          study.names[choice[2]] +
          '</b>　' +
          detail.kept +
          ' kept　 ' +
          detail.missed +
          ' missed　 ' +
          detail.foreign +
          ' from outside this tree　 ' +
          pct(detail.iou) +
          ' IoU'
      : t.methods && choice[2] === t.methods[1] && choice[1] === t.methods[0]
        ? t.description
        : choice[2] === 's14n6' && choice[1] === 'column'
          ? counts[scene]
          : 'The right panel uses ' +
            study.names[choice[2]] +
            '. Select a tree to isolate its best candidate or switch to point errors to see omissions and contamination.',
  )
  set(
    'detail',
    table(
      ['Manual ID', 'Best ID', 'Kept', 'Missed', 'From outside', 'Purity', 'Completeness', 'IoU', 'Outside view¹'],
      a.map((z, k) => [
        i === k ? 'focus' : '',
        '#' + z.manual,
        z.candidate > 0 ? z.candidate : '—',
        z.kept,
        z.missed,
        z.foreign,
        pct(z.purity),
        pct(z.recall),
        pct(z.iou),
        z.outside_crop,
      ]),
    ),
  )
  get('detail').insertAdjacentHTML(
    'beforeend',
    '<div class="fine">¹ Candidate returns outside the cropped point set. Scores use the entire plot, even when zoom or clipping hides points.</div>',
  )
}
function draw() {
  const m = get('mode').value,
    err = m === 'error',
    all = m === 'all',
    iso = selected !== -1
  const co = Math.cos((az * Math.PI) / 180),
    si = Math.sin((az * Math.PI) / 180),
    ct = Math.cos((el * Math.PI) / 180),
    st = Math.sin((el * Math.PI) / 180)
  get('az').value = az
  get('el').value = el
  get('zoom').value = zoom
  get('side').classList.toggle('active', el === 0)
  get('plan').classList.toggle('active', el === 90)
  const ztop = Math.ceil(t.height) + 0.4,
    stretch = get('scale').checked ? 1 : 1 + 1.1 * ct
  const half = (ztop + 1.8) / 2
  const projected = t.points.map((p) => [
    (p[0] * co - p[1] * si) * 0.01,
    (p[2] * 0.01 - half) * ct - (p[0] * si + p[1] * co) * 0.01 * st,
    t.tags.indexOf(p[3]),
    p,
  ])
  for (let j = 0; j < 3; j++) {
    let canvas = get('c' + j),
      w = canvas.clientWidth,
      h = canvas.clientHeight
    canvas.width = 2 * w
    canvas.height = 2 * h
    const ctx = canvas.getContext('2d')
    ctx.scale(2, 2)
    const range = (ztop - 1.8) * ct + t.span * st,
      sy = Math.min((h - 37) / range, (w - 50) / (t.span * stretch)) * zoom,
      sx = sy * stretch
    const X = (x) => w / 2 + 8 + x * sx,
      Y = (y) => h / 2 - 2 - y * sy
    ctx.fillStyle = '#abc4c3'
    ctx.font = '11px Arial'
    if (el === 0)
      for (let z = 5; z < t.height + 0.1; z += 5) {
        let a = Y(z - half)
        if (a < h - 20 && a > 12) {
          ctx.fillStyle = '#254047'
          ctx.fillRect(39, a, w - 54, 1)
          ctx.fillStyle = '#9eb8b8'
          ctx.fillText(z + ' m', 9, a + 3)
        }
      }
    const name = choice[j],
      idx = keys.indexOf(name) + 4,
      owners = new Map(),
      rows = t.info[name]
    if (j)
      rows.forEach((r, i) => {
        if (r.candidate <= 0 || (iso && selected !== i)) return
        let k = owners.get(r.candidate)
        if (k === undefined || r.iou > rows[k].iou) owners.set(r.candidate, i)
      })
    let buckets = new Map()
    for (let [x, y, ref, p] of projected) {
      let a = j ? owners.get(p[idx]) : ref,
        truth = ref >= 0 && (!iso || ref === selected),
        found = j ? a !== undefined : truth
      let key = 'context'
      if (!j && truth) key = colors[ref]
      else if (j && err) {
        if (truth && found && a === ref) key = '#38e4ba'
        else if (truth && found) key = '#ff646c'
        else if (truth) key = '#ffcd54'
        else if (found) key = '#ff646c'
      } else if (j && all && !iso) {
        if (truth || found) key = p[idx] > 0 ? 'hsl(' + ((p[idx] * 137.508) % 360) + ',85%,67%)' : '#aab7be'
      } else if (j && found) key = colors[a]
      else if (j && truth && !iso) key = '#829594'
      if (key === 'context' && !get('context').checked) continue
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key).push([X(x), Y(y)])
    }
    let order = [...buckets.keys()].sort((a, b) => priority(a) - priority(b))
    function priority(k) {
      return k === 'context' ? 0 : k === '#829594' ? 1 : k === '#ff646c' ? 4 : k === '#ffcd54' ? 3 : 2
    }
    for (let k of order) {
      const r = k === 'context' ? 1 : priority(k) === 1 ? 1.45 : Math.min(3, Math.max(1.85, sy * 0.11))
      ctx.fillStyle = k === 'context' ? '#a2b7b636' : k
      for (let [x, y] of buckets.get(k)) ctx.fillRect(x - r / 2, y - r / 2, r, r)
    }
    const len = sx > 148 ? 0.5 : 1
    ctx.fillStyle = '#c0d6d4'
    ctx.fillRect(13, h - 12, sx * len, 2)
    ctx.fillText(len + ' m', 14, h - 18)
    ctx.textAlign = 'right'
    ctx.fillText(el === 0 ? 'PROFILE' : el === 90 ? 'OVERHEAD' : 'TILTED', w - 12, h - 13)
  }
  set(
    'legend',
    err
      ? swatch('#38e4ba') + ' Correct　' + swatch('#ff646c') + ' Wrong ID or extra　' + swatch('#ffcd54') + ' Missed'
      : all && !iso
        ? 'Each candidate has its own hue. Grey points have no ID.'
        : 'Grey points belong to other IDs or have no ID.',
  )
  set(
    'hint',
    (el === 90 ? 'Overhead view' : el === 0 ? 'Cross-section through the full crop' : 'Tilted view') +
      ' · Horizontal scale ×' +
      stretch.toFixed(1) +
      ' · Scores use full-plot IoU. ' +
      (err
        ? swatch('#38e4ba') + ' Correct　' + swatch('#ff646c') + ' Wrong ID or extra　' + swatch('#ffcd54') + ' Missed'
        : iso
          ? 'The isolated candidate may include other trees.'
          : all
            ? 'Fragment colours use the local candidate ID.'
            : 'A shared ID takes the colour of its strongest match. Grey marks other assignments.') +
      '<span class="screen"> Drag to rotate. Select a tree number to isolate it.</span>',
  )
}
function schedule() {
  cancelAnimationFrame(request)
  request = requestAnimationFrame(draw)
}
get('az').oninput = (e) => {
  az = +e.target.value
  schedule()
}
get('el').oninput = (e) => {
  el = +e.target.value
  schedule()
}
get('zoom').oninput = (e) => {
  zoom = +e.target.value
  schedule()
}
for (let k of ['mode', 'context', 'scale']) get(k).onchange = schedule
get('side').onclick = () => {
  el = 0
  az = t.angle
  zoom = 1
  draw()
}
get('plan').onclick = () => {
  el = 90
  az = 0
  zoom = 1
  draw()
}
get('reset').onclick = () => switchCase(scene)
window.onresize = schedule
function updateScores() {
  const order = [
    'column',
    'rfMean',
    's14n6',
    'rank90',
    'raw',
    'sam',
    'grid',
    's11n6',
    'v6Path',
    'sat',
    'fora',
    'knownPath',
  ]
  let by = study.rows.filter((r) => r.group === get('sample').value)
  set(
    'scores',
    table(
      ['Method', 'Candidates', 'Matched', 'IoU ≥90%', 'Clean pairs', 'Split flags', 'Merge flags', 'F1'],
      (study.order ?? order).map((m) => {
        const r = by.find((x) => x.method === m)
        return [
          m === (study.highlight ?? 'rfMean') ? 'focus' : '',
          study.names[m],
          r.predicted,
          r.matched,
          r.at90,
          r.both_clean + ' / ' + r.pairs,
          r.splits,
          r.merges,
          r.f1.toFixed(1) + '%',
        ]
      }),
    ),
  )
}
get('sample').onchange = updateScores
updateScores()
switchCase(0)
