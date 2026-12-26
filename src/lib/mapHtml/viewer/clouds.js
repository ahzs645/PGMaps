/*
 * Point clouds in a saved map (docs/map-html.md, **Grids and point clouds**): how the returns are kept, their colours,
 * the ones along a line, and how they are drawn. Put into the page as `grids.js` is.
 */

/** Interleaves 16 bits of x and y, so returns that lie together are kept together and pack small. */
const interleave = (x, y) => {
  const spread = (value) => {
    let v = value
    v = (v | (v << 8)) & 0x00ff00ff
    v = (v | (v << 4)) & 0x0f0f0f0f
    v = (v | (v << 2)) & 0x33333333
    return (v | (v << 1)) & 0x55555555
  }
  return (spread(x) | (spread(y) << 1)) >>> 0
}

/**
 * Returns as 16-bit steps within their box: `lng`, `lat` and `z`, with `kind` (class), `strength` (0 to 255) and `rgb`
 * where there are any.
 */
export function packCloud({ lng, lat, z, kind, strength, rgb }) {
  const count = lng.length
  const box = [lng, lat, z].map((values) => {
    let low = Infinity
    let high = -Infinity
    for (const value of values) {
      if (value < low) low = value
      if (value > high) high = value
    }
    return [low, high]
  })
  const coded = [lng, lat, z].map((values, axis) => {
    const [low, high] = box[axis]
    const scale = 65535 / (high - low || 1)
    return Uint16Array.from({ length: count }, (_, i) => Math.round((values[i] - low) * scale))
  })
  // The key and the place in one number, so the platform's own sort puts them in order.
  const order = new Float64Array(count)
  for (let i = 0; i < count; i++) order[i] = interleave(coded[0][i], coded[1][i]) * 2 ** 21 + i
  order.sort()
  const extras = [kind, strength].filter(Boolean)
  const bytes = new Uint8Array(count * (6 + extras.length + (rgb ? 3 : 0)))
  coded.forEach((values, axis) => {
    let before = 0
    for (let i = 0; i < count; i++) {
      const code = values[order[i] % 2 ** 21]
      const change = (code - before) & 0xffff
      bytes[axis * 2 * count + i] = change & 255
      bytes[(axis * 2 + 1) * count + i] = change >> 8
      before = code
    }
  })
  extras.forEach((values, n) => {
    for (let i = 0; i < count; i++) bytes[(6 + n) * count + i] = values[order[i] % 2 ** 21]
  })
  if (rgb)
    for (let part = 0; part < 3; part++)
      for (let i = 0; i < count; i++)
        bytes[(6 + extras.length + part) * count + i] = rgb[(order[i] % 2 ** 21) * 3 + part]
  return { bytes, box }
}

export function unpackCloud(bytes, { count, box, has }) {
  const plane = (n) => bytes.subarray(n * count, (n + 1) * count)
  const axes = box.map(([low, high], axis) => {
    const out = new Float64Array(count)
    const fine = plane(axis * 2)
    const coarse = plane(axis * 2 + 1)
    const scale = (high - low) / 65535
    let code = 0
    for (let i = 0; i < count; i++) {
      code = (code + fine[i] + coarse[i] * 256) & 0xffff
      out[i] = low + code * scale
    }
    return out
  })
  let next = 6
  const kind = has.includes('kind') ? plane(next++) : null
  const strength = has.includes('strength') ? plane(next++) : null
  const rgb = has.includes('rgb') ? [plane(next), plane(next + 1), plane(next + 2)] : null
  return { count, lng: axes[0], lat: axes[1], z: axes[2], kind, strength, rgb }
}

/** The ASPRS classes, with the colours LiDAR software commonly gives them. */
export const CLASSES = {
  0: ['Never classified', '#9aa3ab'],
  1: ['Unclassified', '#b4bcc3'],
  2: ['Ground', '#a87436'],
  3: ['Low vegetation', '#a6d96a'],
  4: ['Medium vegetation', '#4daf4a'],
  5: ['High vegetation', '#1a7837'],
  6: ['Building', '#d7301f'],
  7: ['Low noise', '#e34ae3'],
  8: ['Model key point', '#6a4ce2'],
  9: ['Water', '#2a7fd4'],
  10: ['Rail', '#5b4a42'],
  11: ['Road surface', '#58616a'],
  12: ['Overlap', '#d8c13a'],
  13: ['Wire guard', '#e08a1e'],
  14: ['Wire conductor', '#f0b429'],
  15: ['Transmission tower', '#b35806'],
  16: ['Wire connector', '#f7d154'],
  17: ['Bridge deck', '#7b8894'],
  18: ['High noise', '#b012b0'],
}
export const classOf = (code) => CLASSES[code] ?? [`Class ${code}`, '#7d8791']

/** RGBA for every return in one colouring; a hidden class is clear. */
export function colourCloud(cloud, by, ramp, [low, high], hidden) {
  const out = new Uint8Array(cloud.count * 4)
  const words = new Uint32Array(out.buffer)
  const word = ([r, g, b]) => ((255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)) >>> 0
  const hex = (text) => [1, 3, 5].map((at) => parseInt(text.slice(at, at + 2), 16))
  const classes = Uint32Array.from({ length: 256 }, (_, code) => word(hex(classOf(code)[1])))
  const table = Uint32Array.from({ length: 256 }, (_, i) =>
    by === 'strength' ? word([30 + i * 0.86, 30 + i * 0.86, 30 + i * 0.86]) : word(ramp(i / 255)),
  )
  for (let i = 0; i < cloud.count; i++) {
    if (cloud.kind && hidden.has(cloud.kind[i])) continue
    if (by === 'kind') words[i] = classes[cloud.kind[i]]
    else if (by === 'strength') words[i] = table[cloud.strength[i]]
    else if (by === 'rgb') words[i] = word([cloud.rgb[0][i], cloud.rgb[1][i], cloud.rgb[2][i]])
    else words[i] = table[Math.max(0, Math.min(255, Math.round(((cloud.z[i] - low) / (high - low || 1)) * 255)))]
  }
  return out
}

/** The returns within half of `width` metres of a line: `[metres along, elevation, place in the cloud]`, flat. */
export function besideLine(cloud, places, lengths, width, hidden) {
  // A strip a few kilometres long at most: a flat ground around its start is exact enough.
  const northward = 111195.08
  const eastward = northward * Math.cos((places[0][1] * Math.PI) / 180)
  const flat = places.map(([lng, lat]) => [(lng - places[0][0]) * eastward, (lat - places[0][1]) * northward])
  const half = width / 2
  const found = []
  const bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of flat) {
    bounds[0] = Math.min(bounds[0], x - half)
    bounds[1] = Math.min(bounds[1], y - half)
    bounds[2] = Math.max(bounds[2], x + half)
    bounds[3] = Math.max(bounds[3], y + half)
  }
  for (let i = 0; i < cloud.count; i++) {
    const x = (cloud.lng[i] - places[0][0]) * eastward
    const y = (cloud.lat[i] - places[0][1]) * northward
    if (x < bounds[0] || x > bounds[2] || y < bounds[1] || y > bounds[3]) continue
    if (cloud.kind && hidden.has(cloud.kind[i])) continue
    for (let leg = 1; leg < flat.length; leg++) {
      const [ax, ay] = flat[leg - 1]
      const dx = flat[leg][0] - ax
      const dy = flat[leg][1] - ay
      const long = Math.hypot(dx, dy)
      if (!long) continue
      const along = ((x - ax) * dx + (y - ay) * dy) / long
      const away = Math.abs((x - ax) * dy - (y - ay) * dx) / long
      if (along < 0 || along > long || away > half) continue
      found.push(lengths[leg - 1] + (along / long) * (lengths[leg] - lengths[leg - 1]), cloud.z[i], i)
      break
    }
  }
  return found
}

/** Where each return is drawn, from an origin kept in double precision; worked out once for every map it stands on. */
function drawnPlaces(cloud, base, MercatorCoordinate) {
  if (cloud.places) return cloud.places
  const middle = [cloud.lng, cloud.lat].map((values) => values[Math.floor(values.length / 2)] ?? 0)
  const origin = MercatorCoordinate.fromLngLat(middle)
  const rise = origin.meterInMercatorCoordinateUnits()
  const places = new Float32Array(cloud.count * 3)
  for (let i = 0; i < cloud.count; i++) {
    const at = MercatorCoordinate.fromLngLat([cloud.lng[i], cloud.lat[i]])
    places[i * 3] = at.x - origin.x
    places[i * 3 + 1] = at.y - origin.y
    places[i * 3 + 2] = (cloud.z[i] - base) * rise
  }
  return (cloud.places = { origin, places })
}

/** The returns as a layer of one map. `look` is asked each frame for their `size` and `opacity`, or null for none. */
export function cloudLayer(id, cloud, base, look, MercatorCoordinate) {
  const { origin, places } = drawnPlaces(cloud, base, MercatorCoordinate)
  let gl
  let program
  let vao
  let colours
  let map
  let fresh = null
  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    recolour(rgba) {
      fresh = rgba
      map?.triggerRepaint()
    },
    onAdd(on, context) {
      map = on
      gl = context
      const shader = (type, source) => {
        const made = gl.createShader(type)
        gl.shaderSource(made, source)
        gl.compileShader(made)
        return made
      }
      program = gl.createProgram()
      gl.attachShader(
        program,
        shader(
          gl.VERTEX_SHADER,
          `#version 300 es
          in vec3 place; in vec4 colour; uniform mat4 matrix; uniform float size; out vec4 tint;
          void main(){tint=colour;gl_Position=colour.a>0.0?matrix*vec4(place,1.0):vec4(2.0,2.0,2.0,1.0);gl_PointSize=size;}`,
        ),
      )
      gl.attachShader(
        program,
        shader(
          gl.FRAGMENT_SHADER,
          `#version 300 es
          precision mediump float; in vec4 tint; uniform float opacity; out vec4 result;
          void main(){vec2 d=gl_PointCoord-0.5;if(dot(d,d)>0.25)discard;result=vec4(tint.rgb*opacity,opacity);}`,
        ),
      )
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
      vao = gl.createVertexArray()
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, places, gl.STATIC_DRAW)
      const place = gl.getAttribLocation(program, 'place')
      gl.enableVertexAttribArray(place)
      gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0)
      colours = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, colours)
      gl.bufferData(gl.ARRAY_BUFFER, cloud.count * 4, gl.DYNAMIC_DRAW)
      const colour = gl.getAttribLocation(program, 'colour')
      gl.enableVertexAttribArray(colour)
      gl.vertexAttribPointer(colour, 4, gl.UNSIGNED_BYTE, true, 0, 0)
      gl.bindVertexArray(null)
    },
    render(_context, args) {
      const state = look()
      if (!state?.opacity) return
      gl.bindVertexArray(vao)
      if (fresh) {
        gl.bindBuffer(gl.ARRAY_BUFFER, colours)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, fresh)
        fresh = null
      }
      // The origin is taken out in double precision: a float alone would shake the points by metres.
      const m = args.defaultProjectionData.mainMatrix
      const matrix = new Float32Array(16)
      for (let i = 0; i < 12; i++) matrix[i] = m[i]
      for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * origin.x + m[4 + i] * origin.y + m[12 + i]
      gl.useProgram(program)
      gl.uniformMatrix4fv(gl.getUniformLocation(program, 'matrix'), false, matrix)
      gl.uniform1f(gl.getUniformLocation(program, 'size'), state.size * map.getPixelRatio())
      gl.uniform1f(gl.getUniformLocation(program, 'opacity'), state.opacity)
      gl.enable(gl.DEPTH_TEST)
      gl.depthMask(true)
      gl.depthFunc(gl.LEQUAL)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArrays(gl.POINTS, 0, cloud.count)
      gl.bindVertexArray(null)
    },
  }
}
