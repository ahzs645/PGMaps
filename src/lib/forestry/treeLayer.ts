/**
 * A MapLibre custom layer that draws the stand, instanced.
 *
 * Generated trees use instanced branch meshes up close, fading into the
 * same silhouettes used while assets load and on slower devices. Hybrid
 * and billboard styles use only silhouettes. Solid cones support plan views.
 *
 * This deliberately takes MapLibre's own projection matrix rather than going
 * through a deck.gl overlay. With 3D terrain and a camera at eye level, the
 * map's centre point is a long way off and far below sea level, and deck.gl
 * reads that centre elevation as the camera's reference height — which lands
 * its camera at sea level while MapLibre's is on the hillside. Nothing draws.
 * Taking `modelViewProjectionMatrix` straight from the render call sidesteps the
 * whole camera-sync question: the trees are projected by exactly the matrix that
 * projected the ground under them.
 */

import { silhouetteFor } from './forestSimulation'
import { crownShader, link, pixelNoise, vertexShader } from './treeShaders'
import { createBranchRenderer, type DetailStand } from './branchRenderer'
import { loadTreeLibrary, type DetailSource, type TreeLibrary } from './treeDetail'
import { MercatorCoordinate } from 'maplibre-gl'

import type { ForestMesh, TreeInstance, ViewingGap } from './treeModel'
import { CONE_BASE_DIAMETER, SPECIES_CROWN_RATIO, crownColor } from './treeModel'
import { BILLBOARD_ASPECT, CLUMP_WIDTH_FACTOR, atlasCell, type ImpostorAtlas } from './impostor'

/** What MapLibre v5 hands a custom layer's render method. */
type RenderArgs = {
  modelViewProjectionMatrix?: ArrayLike<number>
  defaultProjectionData?: { mainMatrix?: ArrayLike<number> }
}

export type TreeStyle = 'generated' | 'billboard' | 'solid' | 'hybrid'

const SOLID_VERTEX_SHADER = `#version 300 es
precision highp float;

${crownShader}
in vec3 a_position;
in vec3 a_normal;
in float a_bark;
/** Mercator position of the stem base. */
in vec3 a_offset;
/** Crown width and tree height, in metres. */
in vec2 a_scale;
in vec3 a_color;

uniform mat4 u_matrix;
uniform vec3 u_eye;
uniform vec4 u_range;
out vec2 v_fade;
out float v_distance;
// Fading in and fading out as separate amounts, so the fragment can dither
// them against complementary halves of the same noise: where one band fades out
// the next fades in over exactly the pixels it leaves.
vec2 fade(float d) {
  return vec2(smoothstep(u_range.x, u_range.y, d), smoothstep(u_range.z, u_range.w, d));
}
// A viewing gap: unit direction (mercator frame), length in metres, cosine of
// its half-angle. Length 0 is no gap. Stems inside it are not drawn.
uniform vec4 u_gap;
bool inGap(vec2 offset, float metres) {
  if (u_gap.z <= 0.0 || metres > u_gap.z || metres < 0.5) return false;
  return dot(normalize(offset - u_eye.xy), u_gap.xy) > u_gap.w;
}
/** One metre, in mercator units at this latitude. */
uniform float u_meterScale;

out vec3 v_color;
out vec3 v_normal;

void main() {
  // Mercator y runs south, so north-facing geometry flips.
  vec3 metres = vec3(a_position.x * a_scale.x, -a_position.y * a_scale.x, a_position.z * a_scale.y);
#ifdef CROWN_PROFILE
  if(a_bark < .5) metres.xy *= radial(reachA, reachB, bearing(metres.xy));
#endif
  v_distance = length(a_offset.xy - u_eye.xy) / u_meterScale;
  v_fade = fade(v_distance);
  gl_Position = v_fade.x > 0.0 && v_fade.y < 1.0 && !inGap(a_offset.xy, v_distance) ? u_matrix * vec4(a_offset + metres * u_meterScale, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);

  v_color = mix(a_color, vec3(0.29, 0.23, 0.17), a_bark);
  // Non-uniform scaling skews a normal, so divide by the scale rather than
  // carrying the mesh normal through unchanged.
  v_normal = normalize(vec3(a_normal.x / a_scale.x, -a_normal.y / a_scale.x, a_normal.z / a_scale.y));
}`

const SOLID_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 v_color;
in vec3 v_normal;
in vec2 v_fade;
in float v_distance;
out vec4 fragColor;
void clipCoverage() {
  float noise = ${pixelNoise};
  if (noise >= v_fade.x || noise < v_fade.y) discard;
}

/** A late-morning sun from the south-east, which is how BC hillshades are lit. */
const vec3 SUN = vec3(0.4767, -0.3575, 0.8027);

void main() {
  clipCoverage();
  vec3 normal = normalize(v_normal);
  float lambert = max(dot(normal, SUN), 0.0);
  // A little sky fill from above, so north faces are shaded rather than black.
  float sky = 0.5 + 0.5 * normal.z;
  fragColor = vec4(v_color * (0.30 + 0.24 * sky + 0.62 * lambert), 1.0);
}`

const BILLBOARD_VERTEX_SHADER = `#version 300 es
precision highp float;

/** Card corner: x across in [-0.5, 0.5], y up in [0, 1]. */
${crownShader}
in vec3 a_corner;
uniform float u_cardPlanes;
/** Mercator position of the stem base. */
in vec3 a_offset;
/** Card width and height, in metres. */
in vec2 a_scale;
/** Top-left of this tree's cell in the atlas. */
in vec2 a_cell;
/** Per-stem tint, so a stand is not one drawing repeated in one colour. */
in vec4 a_tint;

uniform mat4 u_matrix;
uniform vec3 u_eye;
uniform vec4 u_range;
out vec2 v_fade;
out float v_distance;
// Fading in and fading out as separate amounts, so the fragment can dither
// them against complementary halves of the same noise: where one band fades out
// the next fades in over exactly the pixels it leaves.
vec2 fade(float d) {
  return vec2(smoothstep(u_range.x, u_range.y, d), smoothstep(u_range.z, u_range.w, d));
}
// A viewing gap: unit direction (mercator frame), length in metres, cosine of
// its half-angle. Length 0 is no gap. Stems inside it are not drawn.
uniform vec4 u_gap;
bool inGap(vec2 offset, float metres) {
  if (u_gap.z <= 0.0 || metres > u_gap.z || metres < 0.5) return false;
  return dot(normalize(offset - u_eye.xy), u_gap.xy) > u_gap.w;
}
uniform float u_meterScale;
uniform vec2 u_cellSize;

out vec2 v_uv;
out vec3 v_tint;

void main() {
  // Which way the camera looks, read off the matrix it handed us. The row that
  // produces clip w measures distance from the camera along the view axis, so
  // its gradient is the view direction — no camera position needed, which is
  // just as well, because MapLibre does not publish one.
  vec3 view = vec3(u_matrix[0][3], u_matrix[1][3], u_matrix[2][3]);

  // Cylindrical billboard: the card turns about the stem but never tips, so a
  // tree seen from above reads as standing rather than fallen. Screen-aligned
  // rather than aimed at a point, which keeps a stand from fanning out.
  vec3 right = cross(view, vec3(0.0, 0.0, 1.0));
  float span = length(right);
  vec2 across = span > 1e-12 ? right.xy / span : vec2(1.0, 0.0);
  // Foreground cards stand in fixed planes through the SAME stem. Their
  // orientation depends only on the stem's stable tint, never the camera.
  if (u_cardPlanes > 1.0) {
    float angle = a_tint.r * 47.0 + a_corner.z * 3.14159265359 / u_cardPlanes;
    across = vec2(cos(angle), sin(angle));
  }

  vec3 metres = vec3(across * (a_corner.x * a_scale.x), a_corner.y * a_scale.y);
#ifdef CROWN_PROFILE
  metres.xy *= radial(reachA, reachB, bearing(metres.xy));
#endif
  v_distance = length(a_offset.xy - u_eye.xy) / u_meterScale;
  v_fade = fade(v_distance);
  v_fade.y = max(v_fade.y, 1.0 - a_tint.w);
  gl_Position = v_fade.x > 0.0 && v_fade.y < 1.0 && !inGap(a_offset.xy, v_distance) ? u_matrix * vec4(a_offset + metres * u_meterScale, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);

  // The atlas is drawn y-down from the top of the cell.
  v_uv = a_cell + vec2(a_corner.x + 0.5, 1.0 - a_corner.y) * u_cellSize;
  v_tint = a_tint.rgb;
}`

const BILLBOARD_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
in vec3 v_tint;
uniform sampler2D u_atlas;
in vec2 v_fade;
in float v_distance;
out vec4 fragColor;
void clipCoverage() {
  float noise = ${pixelNoise};
  if (noise >= v_fade.x || noise < v_fade.y) discard;
}

void main() {
  clipCoverage();
  vec4 texel = texture(u_atlas, v_uv);
  // Cut out rather than blend: blended foliage needs back-to-front sorting, and
  // a stand has no back to front. A hard edge costs some aliasing and keeps the
  // depth buffer honest, so trees behind a ridge stay behind it.
  if (texel.a < 0.45) discard;
  // Filtering mixes in the transparent pixels around a crown, which are black;
  // dividing by coverage takes that dark fringe back out.
  vec3 colour = texel.rgb / max(texel.a, 0.001);
  // Tint the foliage only: bark is not green, and a tinted birch stem went pink.
  float foliage = clamp((colour.g - max(colour.r, colour.b)) * 12.0, 0.0, 1.0);
  colour *= mix(vec3(1.0), v_tint, foliage);
  fragColor = vec4(mix(colour, vec3(0.68, 0.76, 0.79), min(0.65, v_distance / 22000.0)), 1.0);
}`

export type TreeLayerOptions = {
  profiles?: boolean
  crossedCards?: 2 | 3
  style: TreeStyle
  /** Generated meshes can use inventory species or illustrative shapes for unclassified crowns. */
  detailSource?: DetailSource
  /** Required for `solid`. */
  mesh?: ForestMesh
  /** Required for all styles except `solid`. */
  atlas?: ImpostorAtlas
  range?: [number, number, number, number]
  widthScale?: number
  /** Cards are clumps (`impostorClumpShapes`): as wide as the stand's share, not one crown. */
  clumps?: boolean
}

export type TreeLayer = {
  id: string
  type: 'custom'
  renderingMode: '3d'
  onAdd: (map: unknown, gl: WebGL2RenderingContext | WebGLRenderingContext) => void
  onRemove: () => void
  render: (gl: WebGL2RenderingContext | WebGLRenderingContext, args: RenderArgs) => void
  /** Replaces the stand. Safe to call before the layer is added to the map. */
  setTrees: (trees: TreeInstance[]) => void
  setEye: (eye: { lng: number; lat: number }) => void
  /** Leaves the stems in a wedge from the eye undrawn; null draws them all. */
  setGap: (gap: ViewingGap | null) => void
  /** How many stems the layer last drew — for tests and diagnostics. */
  readonly treeCount: number
  readonly snagCount: number
  readonly detailCounts: readonly number[]
  readonly detailState: 'off' | 'loading' | 'ready' | 'fallback'
  /** Triangles per stem, which is the whole point of the billboard path. */
  readonly trianglesPerTree: number
  /** Set when the layer could not start, so a caller can say why. */
  readonly error: string | null
}

/**
 * Builds the layer. The card or mesh is uploaded once; each regrow only
 * rewrites the per-instance buffers.
 */
export function createTreeLayer(id: string, options: TreeLayerOptions): TreeLayer {
  const profiles = !!options.profiles
  const generated = options.style === 'generated'
  const billboard = options.style !== 'solid'
  const tintSize = generated ? 4 : 3
  let detailStand: DetailStand | undefined
  let library: TreeLibrary | undefined
  let branches: ReturnType<typeof createBranchRenderer> | undefined
  let snagCount = 0
  let detailState: TreeLayer['detailState'] = generated ? 'loading' : 'off'
  const gapUniform = new Float32Array(4)
  let session = 0
  const fallback = (e: unknown) => {
    detailState = 'fallback'
    branches?.dispose()
    branches = undefined
    library = undefined
    console.warn('Tree meshes unavailable. Using silhouettes.', e)
  }

  let gl: WebGL2RenderingContext | null = null
  let program: WebGLProgram | null = null
  let vao: WebGLVertexArrayObject | null = null
  let texture: WebGLTexture | null = null

  let matrixLocation: WebGLUniformLocation | null = null
  let meterScaleLocation: WebGLUniformLocation | null = null
  let cellSizeLocation: WebGLUniformLocation | null = null
  let crossedLocation: WebGLUniformLocation | null = null
  let atlasLocation: WebGLUniformLocation | null = null

  const instanceBuffers: WebGLBuffer[] = []
  let offsetBuffer: WebGLBuffer | null = null
  let reachBuffer: WebGLBuffer | null = null
  let scaleBuffer: WebGLBuffer | null = null
  let thirdBuffer: WebGLBuffer | null = null
  let tintBuffer: WebGLBuffer | null = null

  let pending: TreeInstance[] | null = null
  let instanceCount = 0
  let meterScale = 1
  let error: string | null = null
  let origin = [0, 0, 0]
  let eye: { lng: number; lat: number } | undefined
  let eyeLocation: WebGLUniformLocation | null = null
  let gapLocation: WebGLUniformLocation | null = null
  let gap: ViewingGap | null = null
  let rangeLocation: WebGLUniformLocation | null = null
  const translated = new Float32Array(16)

  const atlas = options.atlas
  const mesh = options.mesh
  const cardPlanes = options.crossedCards ?? 1
  const indexCount = billboard ? cardPlanes * (profiles ? 12 : 6) : (mesh?.indices.value.length ?? 0)

  const upload = (trees: TreeInstance[]) => {
    if (!gl || !offsetBuffer || !scaleBuffer || !thirdBuffer) return

    const offsets = new Float32Array(trees.length * 3)
    const reach = profiles ? new Float32Array(trees.length * 8).fill(1) : null
    const scales = new Float32Array(trees.length * 2)
    // Billboards carry the atlas cell here; solid trees carry a crown colour.
    const third = new Float32Array(trees.length * (billboard ? 2 : 3))
    const tints = billboard ? new Float32Array(trees.length * tintSize) : null

    if (trees.length > 0) {
      // One metre is worth the same in mercator units across a patch this size,
      // so the conversion is taken once at its centre rather than per stem.
      const sample = MercatorCoordinate.fromLngLat({ lng: trees[0].lng, lat: trees[0].lat }, 0)
      meterScale = sample.meterInMercatorCoordinateUnits()
      origin = [sample.x, sample.y, 0]
    }

    trees.forEach((tree, index) => {
      const species = tree.drawing ? silhouetteFor(tree.drawing) : tree.species
      const snag = tree.drawing === 'snag'
      if (tree.profile && !snag) reach?.set(tree.profile.reach, index * 8)
      const mercator = MercatorCoordinate.fromLngLat({ lng: tree.lng, lat: tree.lat }, tree.elevationMeters)
      offsets[index * 3] = mercator.x - origin[0]
      offsets[index * 3 + 1] = mercator.y - origin[1]
      offsets[index * 3 + 2] = mercator.z ?? 0

      // A card is drawn at one aspect with the species' crown filling
      // `SPECIES_CROWN_RATIO` of the tree's height; stretching it by the stem's
      // own ratio over that gives the crown the width its stand's closure set.
      scales[index * 2] =
        tree.heightMeters *
        (billboard
          ? options.clumps
            ? tree.slenderness * CLUMP_WIDTH_FACTOR * (options.widthScale ?? 1)
            : BILLBOARD_ASPECT * (tree.slenderness / SPECIES_CROWN_RATIO[species]) * (options.widthScale ?? 1)
          : tree.slenderness / CONE_BASE_DIAMETER)
      scales[index * 2 + 1] = tree.heightMeters

      if (billboard && atlas && tints) {
        const [u, v] = atlasCell(atlas, species, tree.variant)
        third[index * 2] = u
        third[index * 2 + 1] = snag ? (atlas.rows - 1) / atlas.rows : v
        // The drawing already carries its colour; this only shifts it a little,
        // warmer or cooler, so a stand is not one tree stamped out.
        const warmth = 0.86 + tree.tone * 0.26
        tints[index * tintSize] = warmth
        tints[index * tintSize + 1] = 0.9 + (1 - tree.tone) * 0.18
        tints[index * tintSize + 2] = 0.84 + tree.tone * 0.2
        if (generated) tints[index * tintSize + 3] = 1
      } else {
        const [red, green, blue] = snag ? [119, 103, 88] : crownColor(tree.tone)
        third[index * 3] = red / 255
        third[index * 3 + 1] = green / 255
        third[index * 3 + 2] = blue / 255
      }
    })

    if (reach && reachBuffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, reachBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, reach, gl.DYNAMIC_DRAW)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, offsetBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, offsets, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, scaleBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, scales, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, thirdBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, third, gl.DYNAMIC_DRAW)
    if (tints && tintBuffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, tintBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, tints, gl.DYNAMIC_DRAW)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null)

    if (generated && tints) detailStand = { trees, offsets, tints }
    instanceCount = trees.length
  }

  const layer: TreeLayer = {
    id,
    type: 'custom',
    renderingMode: '3d',

    onAdd(_host, context) {
      if (typeof WebGL2RenderingContext === 'undefined' || !(context instanceof WebGL2RenderingContext)) {
        error = 'The 3D stand needs WebGL 2, which this browser did not give the map.'
        return
      }
      if (billboard && !atlas) {
        error = 'The 3D stand has no tree atlas to draw from.'
        return
      }
      if (!billboard && !mesh) {
        error = 'The 3D stand has no tree mesh to draw from.'
        return
      }
      gl = context

      try {
        program = billboard
          ? link(gl, vertexShader(BILLBOARD_VERTEX_SHADER, profiles), BILLBOARD_FRAGMENT_SHADER)
          : link(gl, vertexShader(SOLID_VERTEX_SHADER, profiles), SOLID_FRAGMENT_SHADER)
      } catch (linkError) {
        error = linkError instanceof Error ? linkError.message : String(linkError)
        program = null
        return
      }

      matrixLocation = gl.getUniformLocation(program, 'u_matrix')
      eyeLocation = gl.getUniformLocation(program, 'u_eye')
      gapLocation = gl.getUniformLocation(program, 'u_gap')
      rangeLocation = gl.getUniformLocation(program, 'u_range')
      meterScaleLocation = gl.getUniformLocation(program, 'u_meterScale')
      cellSizeLocation = gl.getUniformLocation(program, 'u_cellSize')
      atlasLocation = gl.getUniformLocation(program, 'u_atlas')
      crossedLocation = gl.getUniformLocation(program, 'u_cardPlanes')

      vao = gl.createVertexArray()
      gl.bindVertexArray(vao)

      const attribute = (name: string) => gl!.getAttribLocation(program!, name)
      const staticBuffer = (data: ArrayBufferView, location: number, size: number) => {
        const buffer = gl!.createBuffer()
        gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer)
        gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW)
        gl!.enableVertexAttribArray(location)
        gl!.vertexAttribPointer(location, size, gl!.FLOAT, false, 0, 0)
        instanceBuffers.push(buffer!)
        return buffer
      }
      const perInstance = (location: number, size: number) => {
        const buffer = gl!.createBuffer()
        gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer)
        gl!.enableVertexAttribArray(location)
        gl!.vertexAttribPointer(location, size, gl!.FLOAT, false, 0, 0)
        gl!.vertexAttribDivisor(location, 1)
        instanceBuffers.push(buffer!)
        return buffer
      }

      if (profiles) {
        reachBuffer = gl.createBuffer()
        instanceBuffers.push(reachBuffer!)
        gl.bindBuffer(gl.ARRAY_BUFFER, reachBuffer)
        for (let i = 0; i < 2; i++) {
          gl.enableVertexAttribArray(7 + i)
          gl.vertexAttribPointer(7 + i, 4, gl.FLOAT, false, 32, i * 16)
          gl.vertexAttribDivisor(7 + i, 1)
        }
      }
      if (billboard) {
        // One distant camera-facing card, or fixed foreground planes through the stem.
        const plane = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]
        // A centre seam keeps the stem fixed when the two sides have different radii.
        if (profiles) plane.push(0, 0, 0, 0, 1, 0)
        const indices = profiles ? [0, 4, 5, 0, 5, 3, 4, 1, 2, 4, 2, 5] : [0, 1, 2, 0, 2, 3]
        const corners = new Float32Array(
          Array.from({ length: cardPlanes }, (_, p) => plane.map((v, i) => (i % 3 === 2 ? p : v))).flat(),
        )
        staticBuffer(corners, attribute('a_corner'), 3)
        offsetBuffer = perInstance(attribute('a_offset'), 3)
        scaleBuffer = perInstance(attribute('a_scale'), 2)
        thirdBuffer = perInstance(attribute('a_cell'), 2)
        tintBuffer = perInstance(attribute('a_tint'), tintSize)

        const indexBuffer = gl.createBuffer()
        instanceBuffers.push(indexBuffer!)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
        gl.bufferData(
          gl.ELEMENT_ARRAY_BUFFER,
          new Uint16Array(
            Array.from({ length: cardPlanes }, (_, p) => indices.map((i) => i + (p * plane.length) / 3)).flat(),
          ),
          gl.STATIC_DRAW,
        )
      } else {
        staticBuffer(mesh!.attributes.positions.value, attribute('a_position'), 3)
        staticBuffer(mesh!.attributes.normals.value, attribute('a_normal'), 3)
        staticBuffer(
          mesh!.attributes.bark?.value ?? new Float32Array(mesh!.attributes.positions.value.length / 3),
          attribute('a_bark'),
          1,
        )
        offsetBuffer = perInstance(attribute('a_offset'), 3)
        scaleBuffer = perInstance(attribute('a_scale'), 2)
        thirdBuffer = perInstance(attribute('a_color'), 3)

        const indexBuffer = gl.createBuffer()
        instanceBuffers.push(indexBuffer!)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh!.indices.value, gl.STATIC_DRAW)
      }

      gl.bindVertexArray(null)
      gl.bindBuffer(gl.ARRAY_BUFFER, null)

      if (billboard && atlas) {
        texture = gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        // Premultiplied, so filtering and mipmapping blend a crown's edge with
        // the transparent texels around it correctly; the shader divides back
        // by coverage. Unpremultiplied, the edge went dark, and dividing it
        // then left a pale halo.
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        // Mipmaps are what stop the far shell from crawling as the camera moves.
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        // Clamp, or a crown wraps into the cell on the far side of the atlas.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.bindTexture(gl.TEXTURE_2D, null)
      }

      if (generated) {
        const host = _host as { triggerRepaint?: () => void }
        const ticket = ++session
        detailState = 'loading'
        loadTreeLibrary()
          .then((data) => {
            if (ticket !== session) return
            library = data
            host.triggerRepaint?.()
          })
          .catch((e) => {
            if (ticket !== session) return
            fallback(e)
            host.triggerRepaint?.()
          })
      }

      if (pending) {
        upload(pending)
        pending = null
      }
    },

    onRemove() {
      if (!gl) return
      session++
      branches?.dispose()
      branches = undefined
      library = undefined
      detailStand = undefined
      if (vao) gl.deleteVertexArray(vao)
      if (program) gl.deleteProgram(program)
      if (texture) gl.deleteTexture(texture)
      for (const buffer of instanceBuffers) gl.deleteBuffer(buffer)
      instanceBuffers.length = 0
      gl = null
      program = null
      vao = null
      texture = null
      reachBuffer = null
      offsetBuffer = null
      scaleBuffer = null
      thirdBuffer = null
      tintBuffer = null
      instanceCount = 0
    },

    render(_context, args) {
      if (!gl || !program || !vao || instanceCount === 0) return

      // v5 hands over a mercator-to-clip matrix under either name depending on
      // the projection; both are the matrix the ground was just drawn with.
      const matrix = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix
      if (!matrix) return

      // Translate in JS double precision before uploading to the GPU. Absolute
      // float Mercator coordinates otherwise make nearby trunks jitter by metres.
      for (let i = 0; i < 16; i++) translated[i] = matrix[i]
      for (let row = 0; row < 4; row++)
        translated[12 + row] =
          matrix[row] * origin[0] + matrix[4 + row] * origin[1] + matrix[8 + row] * origin[2] + matrix[12 + row]
      const eyeMercator = eye ? MercatorCoordinate.fromLngLat(eye) : null
      const station: [number, number] | null = eyeMercator
        ? [eyeMercator.x - origin[0], eyeMercator.y - origin[1]]
        : null
      if (gap) {
        const bearing = (gap.bearingDegrees * Math.PI) / 180
        gapUniform.set([
          Math.sin(bearing),
          -Math.cos(bearing),
          gap.lengthMeters,
          Math.cos((gap.halfAngleDegrees * Math.PI) / 180),
        ])
      } else gapUniform.fill(0)

      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.depthMask(true)
      gl.disable(gl.BLEND)
      gl.disable(gl.CULL_FACE)

      if (library && detailStand && tintBuffer) {
        let dirty
        try {
          branches ??= createBranchRenderer(gl, library, options.detailSource ?? 'inventory', profiles)
          dirty = branches.draw(detailStand, translated, meterScale, station, gapUniform)
          detailState = 'ready'
        } catch (e) {
          fallback(e)
          for (let i = 3; i < detailStand.tints.length; i += 4) detailStand.tints[i] = 1
          dirty = true
        }
        if (dirty) {
          gl.bindBuffer(gl.ARRAY_BUFFER, tintBuffer)
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, detailStand.tints)
          gl.bindBuffer(gl.ARRAY_BUFFER, null)
        }
      }
      gl.useProgram(program)
      gl.uniformMatrix4fv(matrixLocation, false, translated)
      gl.uniform3f(eyeLocation, station?.[0] ?? 0, station?.[1] ?? 0, 0)
      gl.uniform4fv(gapLocation, gapUniform)
      gl.uniform4fv(rangeLocation, options.range ?? [-2, -1, 99000, 100000])
      gl.uniform1f(meterScaleLocation, meterScale)

      if (billboard && atlas) {
        gl.uniform1f(crossedLocation, cardPlanes)
        gl.uniform2f(cellSizeLocation, 1 / atlas.columns, 1 / atlas.rows)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.uniform1i(atlasLocation, 0)
      }

      gl.bindVertexArray(vao)
      gl.drawElementsInstanced(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0, instanceCount)
      gl.bindVertexArray(null)
    },

    setEye(value) {
      eye = value
    },

    setGap(value) {
      gap = value
    },

    get snagCount() {
      return snagCount
    },
    setTrees(trees) {
      snagCount = trees.reduce((sum, t) => sum + Number(t.drawing === 'snag'), 0)
      if (gl && offsetBuffer) upload(trees)
      else pending = trees
    },

    get detailCounts() {
      return branches?.counts ?? [0, 0, 0]
    },
    get detailState() {
      return detailState
    },
    get treeCount() {
      return instanceCount
    },

    get trianglesPerTree() {
      return indexCount / 3
    },

    get error() {
      return error
    },
  }

  return layer
}
