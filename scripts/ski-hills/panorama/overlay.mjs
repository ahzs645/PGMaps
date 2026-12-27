// Lines, names, signs, legend and run list over the painted picture; saves <hill>-<style>.jpg and the same page as SVG+HTML.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')
const dir = path.join(import.meta.dirname, '../../../tmp/ski-hills/panorama'), jobs = process.argv.slice(2)
const NAMES = { revelstoke: ['Revelstoke Mountain Resort', 'Revelstoke, BC'], hart: ['Hart Ski Hill', 'Prince George, BC'], troll: ['Troll Resort', 'Quesnel, BC'] }
const APPROX = { troll: true }
const draw = ({ scene: M, inset: I, name, place, approx, art, insetArt }) => {
  const S = M
  const COLOR = { easy: '#2f9e1b', intermediate: '#1272b6', advanced: '#111111', expert: '#111111', null: '#6b7280' }, LIFT = '#d81e28'
  const LABEL = { easy: 'Easier', intermediate: 'More difficult', advanced: 'Most difficult', expert: 'Experts only', null: 'Not rated' }
  const HARD = [null, 'easy', 'intermediate', 'advanced', 'expert'], esc = (t) => String(t).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)
  // Runs by id, each with its parts; the lifts from left to right get letters, and the runs below each its numbers.
  const runs = new Map(); for (const p of S.runs) { const r = runs.get(p.id) ?? { ...p, parts: [], rating: null }; r.parts.push(p); if (HARD.indexOf(p.rating) > HARD.indexOf(r.rating)) r.rating = p.rating; runs.set(p.id, r) }
  const lifts = [...S.lifts].sort((a, b) => b.runs.length - a.runs.length); const taken = new Set()
  for (const l of lifts) { l.own = l.runs.map((id) => runs.get(id)).filter((r) => r && !taken.has(r.id)); l.own.forEach((r) => taken.add(r.id)) }
  lifts.sort((a, b) => a.xy[0][0] - b.xy[0][0]); lifts.forEach((l, i) => (l.letter = String.fromCharCode(65 + i)))
  const groups = [...lifts.map((l) => ({ shared: l.runs.length ? 'Runs as from ' + lifts.filter((o) => o.own.some((r) => l.runs.includes(r.id))).map((o) => o.letter).join(', ') : '', title: l.name ?? 'Unnamed lift', letter: l.letter, runs: l.own })), { title: 'Reached from other runs', runs: [...runs.values()].filter((r) => !taken.has(r.id)) }]
  let n = 0; for (const g of groups) { g.runs.sort((a, b) => a.parts[0].xy[0][0] - b.parts[0].xy[0][0]); for (const r of g.runs) if (r.name) r.no = ++n }
  let sign
  const picture = (S, runs, lifts, prefix, sparse) => {
  const d = (pts) => 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L')
  const spans = (xy, seen) => { const out = []; let at = 0; for (let i = 1; i <= xy.length; i++) if (i === xy.length || seen[i] !== seen[at]) { out.push({ seen: seen[at], pts: xy.slice(Math.max(0, at - (seen[at] ? 0 : 1)), Math.min(xy.length, i + (seen[at] ? 0 : 1))) }); at = i } return out.filter((s) => s.pts.length > 1) }
  const inside = ([x, y], m = 14) => x > m && y > m && x < S.w - m && y < S.h - m
  const base = [], over = [], text = []; const hiddenStyle = (c) => `stroke="${c}" stroke-width="2.4" stroke-dasharray="2 7" opacity=".75"`
  if (!approx) for (const s of spans(S.fence.xy, S.fence.seen)) if (s.seen) base.push(`<path d="${d(s.pts)}" stroke="#fff" stroke-width="6" opacity=".7"/><path d="${d(s.pts)}" stroke="#e8850c" stroke-width="3" stroke-dasharray="11 7"/>`)
  for (const pass of [0, 1]) for (const p of [...S.runs].sort((a, b) => HARD.indexOf(a.rating) - HARD.indexOf(b.rating))) for (const s of spans(p.xy, p.seen)) {
    const c = COLOR[p.rating]; if (s.seen) base.push(pass ? `<path data-run="${p.id}" d="${d(s.pts)}" stroke="${c}" stroke-width="3.6"/>` : `<path d="${d(s.pts)}" stroke="#fff" stroke-width="7" opacity=".85"/>`); else if (!pass) base.push(`<path d="${d(s.pts)}" ${hiddenStyle(c)}/>`) }
  // Where things already stand: circles in a grid.
  const G = new Map(), C = 24, put = (x, y, r, kind) => { const k = `${Math.floor(x / C)},${Math.floor(y / C)}`; (G.get(k) ?? G.set(k, []).get(k)).push([x, y, r, kind]) }
  const near = (x, y, r, kind) => { let m = 0; const a = Math.floor(x / C), b = Math.floor(y / C); for (let i = a - 2; i <= a + 2; i++) for (let j = b - 2; j <= b + 2; j++) for (const q of G.get(`${i},${j}`) ?? []) if (q[3] === kind && Math.hypot(q[0] - x, q[1] - y) < q[2] + r) m++; return m }
  const dense = (pts, step) => { const out = []; let left = 0; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let t = left; while (t < L) { out.push([a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L]); t += step } left = t - L } return out }
  for (const p of S.runs) for (const s of spans(p.xy, p.seen)) if (s.seen) for (const q of dense(s.pts, 8)) put(q[0], q[1], 4, 'line')
  // Lifts
  const feet = []; for (const l of [...lifts]) { let [x, y] = l.xy[0]; for (let i = 0; i < 12 && feet.some((f) => Math.hypot(f[0] - x, f[1] - y) < 37); i++) x += 6.2; feet.push([x, y]); l.foot = [x, y] }
  for (const l of lifts) {
    const a = l.foot, b = l.xy.at(-1); for (const s of spans(l.xy, l.seen)) base.push(s.seen ? `<path d="${d(s.pts)}" stroke="#fff" stroke-width="9"/><path data-lift="${l.id}" d="${d(s.pts)}" stroke="${LIFT}" stroke-width="4.6"/>` : `<path d="${d(s.pts)}" ${hiddenStyle(LIFT)}/>`)
    for (const q of dense(l.xy, 6)) put(q[0], q[1], 5, 'line'); over.push(`<circle cx="${b[0]}" cy="${b[1]}" r="6.5" fill="#fff" stroke="${LIFT}" stroke-width="3.6"/>`)
    over.push(`<circle cx="${a[0]}" cy="${a[1]}" r="16" fill="${LIFT}" stroke="#fff" stroke-width="3"/><text x="${a[0]}" y="${a[1] + 6.5}" text-anchor="middle" class="no" font-size="19">${l.letter}</text>`); put(a[0], a[1], 19, 'mark'); put(b[0], b[1], 9, 'mark')
  }
  sign = (r, x, y) => { const c = COLOR[r.rating], t = r.no ?? '', k = `fill="${c}" stroke="#fff" stroke-width="2.2"`, D = (cx, q) => `M${cx} ${y - q}L${cx + q} ${y}L${cx} ${y + q}L${cx - q} ${y}Z`
    const shape = r.rating === 'easy' ? `<circle cx="${x}" cy="${y}" r="12.5" ${k}/>` : r.rating === 'intermediate' ? `<rect x="${x - 11.5}" y="${y - 11.5}" width="23" height="23" ${k}/>` : r.rating === 'expert' ? `<path d="${D(x - 7, 15)}${D(x + 7, 15)}" ${k}/><path d="${D(x - 7, 15)}${D(x + 7, 15)}" fill="${c}"/>` : r.rating === 'advanced' ? `<path d="${D(x, 17)}" ${k}/>` : `<circle cx="${x}" cy="${y}" r="10" ${k}/>`
    return `<g data-sign="${r.id}">${shape}<text x="${x}" y="${y + 5}" text-anchor="middle" class="no" font-size="${t > 99 ? 11.5 : 14}">${t}</text></g>` }
  const lines = (r) => r.parts.flatMap((p) => spans(p.xy, p.seen).filter((s) => s.seen).map((s) => dense(s.pts, 4)))
  let crowded = 0
  for (const r of [...runs.values()].sort((a, b) => (a.no ? 0 : 1) - (b.no ? 0 : 1) || a.m - b.m)) { // short ones first: they have the least choice
    if (sparse.has(r.id) || (S === I && lines(r).reduce((q, l) => q + l.length * 4, 0) < 24)) continue // those are in the inset
    const at = lines(r).flatMap((l) => l.map((q, i) => ({ q, t: i / l.length }))).filter((c) => inside(c.q, 20)); if (!at.length) continue
    const cost = (c) => near(...c.q, 15, 'mark') * 40 + near(...c.q, 12, 'line') * 1 + Math.abs(c.t - 0.35) * 6; let best = at[0], low = Infinity; for (const c of at) { const v = cost(c); if (v < low) { low = v; best = c } }
    if (near(...best.q, 11, 'mark')) crowded++; if ((!r.no || sparse.has(r.id)) && near(...best.q, 15, 'mark')) continue; put(...best.q, 15, 'mark'); over.push(sign(r, ...best.q)) }
  // Names along the lines, the longest runs first; those with no room stay in the list by their number.
  const ctx = document.createElement('canvas').getContext('2d'); let named = 0, id = 0; const why = { straight: 0, turn: 0, bad: 0, cross: 0, tries: 0 }
  const along = (label, list, size, color, strict) => {
    ctx.font = `600 ${size}px Inter`; const wide = ctx.measureText(label).width + label.length * 0.3 + 8, need = Math.ceil(wide / 4); let best = null
    for (const l of list) for (let i = 0; i + need < l.length; i += 3) for (const side of [-1, 1]) { why.tries++; let w = l.slice(i, i + need + 1); const [a, b] = [w[0], w.at(-1)]; if (b[0] < a[0]) w = [...w].reverse()
      // Smoothed, and set off to one side of the line.
      const m = w.map((_, j) => { const R = Math.min(7, j, w.length - 1 - j), q = w.slice(j - R, j + R + 1); return [q.reduce((s, p) => s + p[0], 0) / q.length, q.reduce((s, p) => s + p[1], 0) / q.length] }); if (Math.hypot(m[0][0] - m.at(-1)[0], m[0][1] - m.at(-1)[1]) < wide * 0.86) { why.straight++; continue }
      const off = side < 0 ? -7 : size * 0.72 + 7; let turn = 0
      const o = m.map((p, j) => { const e = m[Math.min(m.length - 1, j + 2)], s = m[Math.max(0, j - 2)], L = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1; return [p[0] + ((s[1] - e[1]) / L) * off, p[1] + ((e[0] - s[0]) / L) * off] })
      for (let j = 6; j < o.length; j += 4) { const A = o[j - 6], B = o[j - 3], D = o[j]; turn = Math.max(turn, Math.abs(Math.atan2((B[0] - A[0]) * (D[1] - B[1]) - (B[1] - A[1]) * (D[0] - B[0]), (B[0] - A[0]) * (D[0] - B[0]) + (B[1] - A[1]) * (D[1] - B[1])))) } if (turn > 0.45) { why.turn++; continue }
      let bad = 0, cross = 0; const body = []; for (let j = 0; j < o.length; j += 2) { const e = o[Math.min(o.length - 1, j + 1)], s = o[Math.max(0, j - 1)], L = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1, x = o[j][0] + ((e[1] - s[1]) / L) * size * 0.36, y = o[j][1] - ((e[0] - s[0]) / L) * size * 0.36; body.push([x, y]); if (!inside([x, y], 12)) bad++; bad += near(x, y, size * 0.5, 'mark') + near(x, y, size * 0.5, 'name'); cross += near(x, y, size * 0.36, 'line') }
      if (bad || cross > strict) { bad ? why.bad++ : why.cross++; continue } const v = cross * 3 + turn * 10 + Math.abs((i + need / 2) / l.length - 0.5) * 3 + (side > 0 ? 0.6 : 0); if (!best || v < best.v) best = { v, o, body } }
    if (!best) return false; for (const q of best.body) put(...q, size * 0.55, 'name'); id++; text.push(`<path id="${prefix}${id}" d="${d(best.o)}" fill="none"/><text class="nm" font-size="${size}" fill="${color}"><textPath href="#${prefix}${id}" startOffset="50%" text-anchor="middle">${esc(label)}</textPath></text>`); return true }
  for (const l of lifts) if (l.name) along(l.name, [dense(l.xy.filter((_, i) => l.seen[i]), 4)], 20, LIFT, 10)
  const list = [...runs.values()].filter((r) => r.name && !sparse.has(r.id)).sort((a, b) => b.m - a.m); for (const r of list) if (along(r.name, lines(r), 16, r.rating === 'easy' ? '#1d6d10' : r.rating === 'intermediate' ? '#0c4f82' : '#111', 3) || along(r.name, lines(r), 13.5, r.rating === 'easy' ? '#1d6d10' : r.rating === 'intermediate' ? '#0c4f82' : '#111', 5)) named++
  return { named, crowded, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${S.w}" height="${S.h}" viewBox="0 0 ${S.w} ${S.h}"><style>.no{font-family:Inter;font-weight:700;fill:#fff}.nm{font-family:Inter;font-weight:600;letter-spacing:.3px;paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round}</style><g fill="none" stroke-linecap="round" stroke-linejoin="round">${base.join('')}</g>${text.join('')}${over.join('')}</svg>` }
  }
  const main = picture(M, runs, lifts, 't', new Set(I ? M.poor : [])), svg = main.svg
  const mini = (r) => `<svg width="30" height="26" viewBox="-19 -18 38 36">${sign(r, 0, 0)}</svg>`, all = [...runs.values()], way = (b) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(b / 45) % 8]
  const unnamed = all.filter((r) => !r.name).length, facts = [[all.length, 'runs'], [lifts.length, 'lifts'], [Math.round(S.top - S.bottom) + ' m', 'top to bottom'], [(Math.max(...all.map((r) => r.m)) / 1000).toFixed(1) + ' km', 'longest run']]
  const legend = HARD.slice(1).concat(null).filter((q) => all.some((r) => r.rating === q)).map((q) => `<div>${mini({ rating: q })}${LABEL[q]}</div>`).join('') + `<div><svg width="30" height="26" viewBox="-19 -18 38 36"><circle r="14" fill="${LIFT}"/><text y="6" text-anchor="middle" class="no" font-size="17">A</text></svg>Lift, from its letter up</div>` + (approx ? '' : '<div><svg width="30" height="26"><path d="M1 13H29" stroke="#e8850c" stroke-width="4" stroke-dasharray="8 4"/></svg>Ski area boundary</div>') + (S.seenShare < 0.999 ? '<div><svg width="30" height="26"><path d="M1 13H29" stroke="#555" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/></svg>Behind the ridge</div>' : '')
  let box = '', extra = null
  if (I) { // the emptiest corner of the picture, clear of the title
    const sub = new Map(); for (const p of I.runs) { const r = sub.get(p.id) ?? { ...p, parts: [], rating: runs.get(p.id).rating, no: runs.get(p.id).no }; r.parts.push(p); sub.set(p.id, r) }
    extra = picture(I, sub, [], 'i', new Set()); const pts = [...M.runs, ...M.lifts].flatMap((q) => q.xy); let at = null
    for (let y = 190; y <= M.h - I.h - 40; y += 20) for (let x = 40; x <= M.w - I.w - 40; x += 20) { let m = 0; for (const p of pts) if (p[0] > x - 25 && p[0] < x + I.w + 25 && p[1] > y - 60 && p[1] < y + I.h + 25) m++; const v = m * 10 - Math.min(y, 1e4) / 100 - Math.abs(x + I.w / 2 - M.w / 2) / 400; if (!at || v < at.v) at = { v, x, y } }
    box = `<div class="i" style="left:${at.x}px;top:${at.y}px;width:${I.w}px;height:${I.h}px;background-image:url(${insetArt})">${extra.svg}<span>Closer, looking ${way(I.bearing)}</span></div>` }
  document.body.innerHTML = `<style>*{box-sizing:border-box;margin:0}body{width:${S.w}px;font-family:Inter;background:#fbfcfd;color:#14263a}.pic{position:relative;height:${S.h}px;background:url(${art})}.pic>svg{display:block}.t{position:absolute;left:44px;top:36px;background:#14375c;color:#fff;padding:18px 28px 20px;border-radius:6px}.t h1{font:800 52px/1.05 "Inter Display",Inter;letter-spacing:-.5px}.t p{font-size:22px;opacity:.85;margin-top:6px}.f{position:absolute;right:44px;top:36px;display:flex;gap:30px;background:#ffffffd9;padding:16px 26px;border-radius:6px}.f b{display:block;font:800 34px "Inter Display",Inter}.f span{font-size:17px;color:#40566d}.i{position:absolute;outline:6px solid #fff;box-shadow:0 0 0 8px #14375c}.i svg{display:block}.i span{position:absolute;left:0;top:0;background:#14375c;color:#fff;font-size:20px;font-weight:600;padding:9px 16px}.s{padding:28px 44px 20px;display:grid;grid-template-columns:270px 1fr;gap:40px;border-top:8px solid #14375c}.l div{display:flex;align-items:center;gap:10px;font-size:18px;height:31px}h2{font-size:18px;font-weight:700;display:flex;align-items:center;gap:8px;margin-bottom:5px;break-after:avoid}h2 i{font-style:normal;background:${LIFT};color:#fff;border-radius:50%;width:27px;height:27px;display:grid;place-items:center;font-size:16px;flex:none}.g{columns:${n > 60 ? 6 : n > 20 ? 5 : 4};column-gap:26px}.g section{margin-bottom:14px}.g p{display:flex;align-items:center;gap:7px;font-size:${n > 60 ? 16 : 18}px;height:27px;break-inside:avoid;white-space:nowrap}.g p svg{flex:none}.c{padding:12px 44px 18px;font-size:14px;color:#56697c;display:flex;justify-content:space-between;gap:40px}</style>
  <div class="pic">${svg}${box}<div class="t"><h1>${esc(name)}</h1><p>${esc(place)}, looking ${way(M.bearing)}</p></div><div class="f">${facts.map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</div></div>
  <div class="s"><div class="l">${legend}</div><div class="g">${groups.filter((g) => g.letter || g.runs.length).map((g) => `<section><h2>${g.letter ? `<i>${g.letter}</i>` : ''}${esc(g.title)}</h2>${g.runs.filter((r) => r.name).map((r) => `<p>${mini(r)}${esc(r.name)}</p>`).join('')}${g.runs.length ? '' : `<p>${g.shared || 'No runs mapped from its top'}</p>`}${g.runs.some((r) => !r.name) ? `<p>${g.runs.filter((r) => !r.name).length} without a name</p>` : ''}</section>`).join('')}</div></div>
  <div class="c"><span>A picture drawn from map data, stretched so every run can be seen. Not to scale and not for finding your way.</span><span>${esc(S.licence)}</span></div>`
  return { runs: all.length, numbered: n, named: main.named, crowded: main.crowded, inset: extra && [extra.named, extra.crowded], svg }
}
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })
await Promise.all(jobs.map(async (job) => {
  const t = Date.now(), scene = JSON.parse(fs.readFileSync(`${dir}/${job}.json`)), page = await browser.newPage({ viewport: { width: scene.w, height: scene.h } })
  await page.goto('file://' + dir + '/'); await page.setContent('<!doctype html><body>')
  const art = 'data:image/jpeg;base64,' + fs.readFileSync(`${dir}/${scene.art}`).toString('base64'), [name, place] = NAMES[scene.hill]
  const more = scene.poor.length ? JSON.parse(fs.readFileSync(`${dir}/${job}-inset.json`)) : null, url = (f) => 'data:image/jpeg;base64,' + fs.readFileSync(`${dir}/${f}`).toString('base64')
  const { svg, ...r } = await page.evaluate(draw, { scene, inset: more, insetArt: more && url(more.art), name, place, approx: APPROX[scene.hill] ?? false, art }); await page.evaluate(() => document.fonts.ready)
  fs.writeFileSync(`${dir}/${job}.svg`, svg); await page.screenshot({ path: `${dir}/${job}.png`, fullPage: true }); await page.screenshot({ path: `${dir}/${job}.jpg`, quality: 85, fullPage: true })
  console.log(job, r, 'svg', svg.length, 'ms', Date.now() - t)
}))
await browser.close()
