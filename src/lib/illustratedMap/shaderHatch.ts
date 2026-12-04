/**
 * The live map's hatch drawn by the GPU from the ground under each pixel (`ShaderHatchLayer`), a
 * trial beside the worker's tiles (`MapHatchLayer`). Tiles keep their strokes' size per whole
 * zoom and jump at each one; this hatch is anchored to the ground and never jumps: as the map
 * zooms in the strokes grow with the ground, and each doubling of the ground's scale brings in
 * the next finer set, the strokes between the strokes growing from their rows' middles and each
 * row parting in the middle, so what is on screen is never finer than the recipe and at most twice its size, as the
 * tiles are between whole zooms.
 *
 * Octaves nest: level m + 1's strokes are level m's and the ones between them, its rows level m's
 * rows split in two. What varies stroke to stroke (a patch's lean, its rows' sag, where a row
 * starts) is read from the level below and the level itself and mixed by how far the zoom has gone
 * between them, so at the moment one level hands over to the next every value is the same on both
 * sides: nothing jumps, things slide. Pure arithmetic and shader text; no DOM or network access.
 */
import type { OrganicHatchRecipe } from '@pgmaps/geo-toolkit/patterns'

/** Rings of `[longitude, latitude]` points, as `HatchTileAreas` carries them. */
type Rings = readonly (readonly (readonly [number, number])[])[]

/** CSS pixels across the whole Web Mercator world at zoom 0 (MapLibre's tile size). */
export const WORLD_TILE_PX = 512

/** The recipe as the shader reads it, lengths in CSS pixels. */
export interface ShaderHatchParams {
  /** Height of one row of strokes at the octave's middle. */
  bandPx: number
  /** Strokes per row's height: the spacing is `bandPx / strokesPerBand`, a whole division so octaves nest. */
  strokesPerBand: number
  strokePx: number
  /** The blank between rows, a share of the row's height. */
  gap: number
  /** Largest lean of a patch and the lean every patch shares, radians. */
  lean: number
  leanBias: number
  /** How far a patch's rows sag at its sides, in rows: they arc like stacked hillsides. */
  sag: number
  /** Patches are `2 ** patchShift` rows wide and half that tall. */
  patchShift: number
  seed: number
  color: [number, number, number]
  opacity: number
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/**
 * The recipe's stroke sizes and patches for the shader. A contour recipe has no patches of its
 * own: it is drawn in wide patches (64 rows) that barely lean, its curvature as their rows' arc.
 */
export function shaderHatchParams(recipe: OrganicHatchRecipe): ShaderHatchParams {
  const scale = recipe.scale > 0 ? recipe.scale : 1
  const bandPx = recipe.bandHeight * scale
  const spacingPx = recipe.spacing * scale
  const patch = recipe.style === 'patch' ? recipe.patch : undefined
  const patchShift = patch ? clamp(Math.round(Math.log2((patch.patchSize * scale) / bandPx)), 2, 8) : 6
  const hex = recipe.color.replace('#', '')
  const channel = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255
  const radians = (deg: number) => (deg * Math.PI) / 180
  return {
    bandPx,
    strokesPerBand: Math.max(1, Math.round(bandPx / spacingPx)),
    strokePx: recipe.strokeWidth * scale,
    gap: 0.25,
    lean: radians(patch?.lean ?? 8),
    leanBias: radians(patch?.leanBias ?? 0),
    // The page 8 patches (curvature 16, 32 rows wide) arc about two rows from middle to side.
    sag: clamp(recipe.curvature / 8, 0, 4) * 2 ** (patchShift - 5),
    patchShift,
    seed: Math.round(recipe.seed) >>> 0,
    color: [channel(0), channel(2), channel(4)],
    opacity: clamp(recipe.opacity, 0, 1),
  }
}

/**
 * Which octave a zoom draws and how far it has gone towards the next: level `m` puts one row
 * `2 ** -m` of the world tall, so on screen a row is `bandPx · 2 ** t`, from `bandPx` as the level
 * starts to twice that as it hands over.
 */
export function hatchOctave(zoom: number, bandPx: number): { level: number; t: number } {
  const position = Math.log2((WORLD_TILE_PX * 2 ** zoom) / bandPx)
  const level = Math.floor(position)
  return { level, t: position - level }
}

/**
 * A Web Mercator coordinate (0–1) at a level, split into its whole rows and the part of a row
 * left over, exactly: the shader adds the leftover to the ground offset and the whole rows to the
 * cell index, so neither loses precision at a fine level.
 */
export function levelOrigin(mercator: number, level: number): { whole: number; part: number } {
  const scaled = mercator * 2 ** level
  const whole = Math.floor(scaled)
  return { whole, part: scaled - whole }
}

/** Longitude and latitude to Web Mercator's unit square (x east, y south). */
export function mercator([lng, lat]: readonly [number, number]): [number, number] {
  const sin = Math.sin((clamp(lat, -85.05, 85.05) * Math.PI) / 180)
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)]
}

/** A set of rings as triangle fans for a stencil (even-odd by inverting), relative to `origin`. */
export interface RingFans {
  /** x, y pairs in Web Mercator units less the origin. */
  positions: Float32Array
  indices: Uint32Array
  /** The rings' Web Mercator box. */
  bounds: [number, number, number, number]
}

/**
 * Each ring as a fan from its first point: a point inside the rings lies in an odd number of the
 * fan's triangles, so inverting a stencil bit per triangle marks exactly the even-odd inside, holes
 * and islands included, with no triangulation.
 */
export function ringFans(rings: Rings, origin: readonly [number, number]): RingFans {
  let points = 0
  let triangles = 0
  for (const ring of rings) {
    const n = ringLength(ring)
    if (n < 3) continue
    points += n
    triangles += n - 2
  }
  const positions = new Float32Array(points * 2)
  const indices = new Uint32Array(triangles * 3)
  const bounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  let p = 0
  let i = 0
  for (const ring of rings) {
    const n = ringLength(ring)
    if (n < 3) continue
    const first = p
    for (let k = 0; k < n; k++) {
      const [x, y] = mercator(ring[k])
      if (x < bounds[0]) bounds[0] = x
      if (y < bounds[1]) bounds[1] = y
      if (x > bounds[2]) bounds[2] = x
      if (y > bounds[3]) bounds[3] = y
      positions[p * 2] = x - origin[0]
      positions[p * 2 + 1] = y - origin[1]
      p++
    }
    for (let k = 1; k < n - 1; k++) {
      indices[i++] = first
      indices[i++] = first + k
      indices[i++] = first + k + 1
    }
  }
  return { positions, indices, bounds }
}

/** A ring's points without the closing repeat of its first. */
function ringLength(ring: readonly (readonly [number, number])[]) {
  const n = ring.length
  return n > 1 && ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1] ? n - 1 : n
}

/** The mask's program: the fans, placed by the map's matrix and the fans' origin. */
export const MASK_VERTEX = `#version 300 es
in vec2 a_pos;
uniform mat4 u_matrix;
void main() { gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0); }`

export const MASK_FRAGMENT = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(1.0); }`

/** The hatch's program: one quad over the view, `a_ground` its corners less the view's centre. */
export const HATCH_VERTEX = `#version 300 es
in vec2 a_ground;
uniform mat4 u_matrix;
out vec2 v_ground;
void main() {
  v_ground = a_ground;
  gl_Position = u_matrix * vec4(a_ground, 0.0, 1.0);
}`

/**
 * Index 0 of each uniform pair is the level below (m − 1), index 1 the level drawn (m). Lengths
 * are in rows of the level, ground offsets in Web Mercator units from the view's centre.
 */
export const HATCH_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 v_ground;
uniform float u_scale[2];
uniform vec2 u_part[2];
uniform ivec2 u_whole[2];
uniform float u_t;
uniform float u_strokes;
uniform float u_gap;
uniform float u_width;
uniform float u_lean;
uniform float u_leanBias;
uniform float u_sag;
uniform int u_patchShift;
uniform uint u_seed;
uniform vec3 u_color;
uniform float u_opacity;
uniform sampler2D u_mask;
out vec4 o;

uint mixBits(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
float hash(ivec2 cell, uint salt) {
  uint h = mixBits(uint(cell.x) ^ mixBits(uint(cell.y) ^ mixBits(u_seed ^ salt)));
  return float(h >> 8u) / 16777216.0;
}
float hash1(int row, uint salt) { return hash(ivec2(row, 0), salt); }

// The patch under a point at one level: its lean, how far the rows sag there and their slope, from
// the point's cell. Patches are 2^k rows wide and 2^(k-1) tall, every other patch row set over by half, and
// each row starts its patch a little early or late, so seams are ragged.
void patchAt(int level, vec2 ground, out float lean, out float sag, out float slope) {
  vec2 q = ground * u_scale[level] + u_part[level];
  ivec2 cell = ivec2(floor(q)) + u_whole[level];
  int k = u_patchShift;
  int prow = cell.y >> (k - 1);
  int width = 1 << k;
  int rag = int(hash1(cell.y, 11u) * float(width / 4)) - width / 8;
  int x = cell.x + ((prow & 1) << (k - 1)) + rag;
  int pcol = x >> k;
  float across = (float(x - (pcol << k)) + fract(q.x)) / float(width);
  float h = hash(ivec2(pcol, prow), 23u) * 2.0 - 1.0;
  lean = clamp(u_leanBias + u_lean * h * abs(h), -1.2, 1.2);
  float amount = 0.5 + 0.5 * hash(ivec2(pcol, prow), 37u);
  float side = 2.0 * across - 1.0;
  sag = u_sag * amount * side * side / u_scale[level];
  slope = u_sag * amount * 4.0 * side / float(width);
}

// The row a sagged point is in at one level: its centre and where its strokes start, as ground.
void rowAt(int level, float sagged, out float centre, out float phase) {
  float q = sagged * u_scale[level] + u_part[level].y;
  float row = floor(q);
  centre = (row + 0.5 - u_part[level].y) / u_scale[level];
  phase = hash1(int(row) + u_whole[level].y, 51u) / (u_strokes * u_scale[level]);
}

void main() {
  float mask = texelFetch(u_mask, ivec2(gl_FragCoord.xy), 0).r;
  if (mask < 0.5) discard;
  // Device pixels per Web Mercator unit, from the ground's own change across a pixel.
  float px = 1.0 / max(length(dFdx(v_ground)), length(dFdy(v_ground)));
  float t = u_t;

  // Each stroke stands square to its row, then leans its patch's way.
  float lean0, sag0, slope0, lean1, sag1, slope1;
  patchAt(0, v_ground, lean0, sag0, slope0);
  patchAt(1, v_ground, lean1, sag1, slope1);
  float lean = clamp(mix(lean0, lean1, t) + atan(mix(slope0, slope1, t)), -1.2, 1.2);
  float y = v_ground.y - mix(sag0, sag1, t);

  float centre0, phase0, centre1, phase1;
  rowAt(0, y, centre0, phase0);
  rowAt(1, y, centre1, phase1);
  float centre = mix(centre0, centre1, t);
  float phase = mix(phase0, phase1, t);

  // Strokes: lines across the row at every 1/strokes of a row, leaned about the row's centre; the
  // next level's strokes between them grow from the middle of each half row to its full stroke.
  float x = v_ground.x + tan(lean) * (y - centre) - phase;
  float across = (x * u_scale[1] + u_part[1].x) * u_strokes;
  float strokePx = px / (u_scale[1] * u_strokes) * cos(lean);
  float halfWidth = 0.5 * u_width;
  float onMain = clamp(halfWidth + 0.5 - abs(fract(across + 0.5) - 0.5) * strokePx, 0.0, 1.0);
  float onMid = clamp(halfWidth + 0.5 - abs(fract(across) - 0.5) * strokePx, 0.0, 1.0);
  float down = y * u_scale[1] + u_part[1].y;
  float rowPx = px / u_scale[1];
  float midReach = 0.5 * t * (1.0 - u_gap) * 0.5 * rowPx;
  onMid *= clamp(midReach + 0.5 - abs(fract(2.0 * down) - 0.5) * 0.5 * rowPx, 0.0, 1.0) * clamp(2.0 * midReach, 0.0, 1.0);
  float ink = max(onMain, onMid);

  // Rows: a blank between rows, and the next level's blank opening in each row's middle. As the
  // middle opens the edges close to the same width, the next level's.
  float gapMain = 0.5 * u_gap * rowPx * (1.0 - 0.5 * t);
  float gapMid = 0.25 * u_gap * rowPx * t;
  float offMain = clamp(gapMain + 0.5 - abs(fract(down + 0.5) - 0.5) * rowPx, 0.0, 1.0);
  float offMid = clamp(gapMid + 0.5 - abs(fract(down) - 0.5) * rowPx, 0.0, 1.0) * clamp(2.0 * gapMid, 0.0, 1.0);
  ink *= (1.0 - offMain) * (1.0 - offMid);

  float alpha = ink * u_opacity;
  o = vec4(u_color * alpha, alpha);
}`
