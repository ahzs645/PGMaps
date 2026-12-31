/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import wasm from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import extractorUrl from '../../assets/forestry/photo-matching/xfeat.onnx?url'
import matcherUrl from '../../assets/forestry/photo-matching/matching.onnx?url'
import { withBase } from '@/lib/dataUrl'
import type { FeatureFrame, FeatureReply, FeatureRequest } from './photoFeatureClient'
import { overlapStrength, verifyFeatureOverlap, type FeatureOverlap } from './photoFeatureGeometry'
import {
  LEARNED_DESCRIPTOR_LENGTH,
  hasPhotoContrast,
  learnedInputSize,
  XFEAT_FRAME,
  xfeatKeypoints,
  xfeatPlacement,
  LEARNED_MATCH_FILES,
  lightGlueKeypoints,
  selectRows,
  strongestKeypoints,
} from './photoMatchers'
import type { ImageMatch } from './photoOverlap'
import type { Pixels } from './skylineFit'

const scope = self as unknown as DedicatedWorkerGlobalScope
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm }
const options = { executionProviders: ['wasm'] }
let sessions: Promise<[ort.InferenceSession, ort.InferenceSession]> | undefined
const models = () =>
  (sessions ??= Promise.all([
    ort.InferenceSession.create(extractorUrl, options),
    ort.InferenceSession.create(matcherUrl, options),
  ]))

/**
 * The optional ALIKED detector and its LightGlue matcher, read whole and checked by size: a site without the files
 * answers with its own page, which the runtime would report as a model it cannot parse.
 */
export const LEARNED_MODELS_MISSING =
  'The ALIKED and LightGlue models are not on this site. Choose XFeat, or add them with npm run photo-match:fetch-models.'
async function modelBytes({ path, size }: { path: string; size: number }): Promise<Uint8Array> {
  const response = await fetch(withBase(path)).catch(() => null)
  const bytes = response?.ok ? await response.arrayBuffer() : null
  if (bytes?.byteLength !== size) throw Error(LEARNED_MODELS_MISSING)
  return new Uint8Array(bytes)
}
let learnedSessions: Promise<[ort.InferenceSession, ort.InferenceSession]> | undefined
const learnedModels = () =>
  (learnedSessions ??= Promise.all([
    modelBytes(LEARNED_MATCH_FILES.detector).then((bytes) => ort.InferenceSession.create(bytes, options)),
    modelBytes(LEARNED_MATCH_FILES.matcher).then((bytes) => ort.InferenceSession.create(bytes, options)),
  ]).catch((error: unknown) => {
    learnedSessions = undefined
    throw error
  }))

type Features = { count: number; keypoints: Float32Array; descriptors: ort.Tensor }
/** Keypoints in the photo's pixels and as LightGlue reads them, strongest first, with their descriptors row by row. */
type LearnedFeatures = { count: number; keypoints: Float32Array; normalized: Float32Array; descriptors: Float32Array }
type Frame = { pixels: Pixels; scales: Map<number, Features>; learned?: LearnedFeatures }
const frames = new Map<string, Frame>()
const mainWidth = XFEAT_FRAME.width
const altWidth = 560

function frameFor({ key, pixels }: FeatureFrame): Frame {
  const existing = frames.get(key)
  if (existing) return existing
  if (!pixels) throw Error('The photo matcher needs the photo pixels.')
  const entry = { pixels, scales: new Map<number, Features>() }
  frames.set(key, entry)
  return entry
}

function toTensor(
  photo: Pixels,
  { width, height }: { width: number; height: number },
  box = { x: 0, y: 0, width, height },
) {
  const source = new OffscreenCanvas(photo.width, photo.height).getContext('2d')
  const canvas = new OffscreenCanvas(width, height).getContext('2d')
  if (!source || !canvas) throw Error('This browser could not resize the photo.')
  const image = source.createImageData(photo.width, photo.height)
  image.data.set(photo.data)
  source.putImageData(image, 0, 0)
  canvas.imageSmoothingQuality = 'high'
  if (box.width !== width || box.height !== height) {
    canvas.fillStyle = '#808080'
    canvas.fillRect(0, 0, width, height)
  }
  canvas.drawImage(source.canvas, box.x, box.y, box.width, box.height)
  const rgba = canvas.getImageData(0, 0, width, height).data
  const plane = width * height
  const rgb = new Float32Array(plane * 3)
  for (let channel = 0; channel < 3; channel++)
    for (let i = 0; i < plane; i++) rgb[channel * plane + i] = rgba[i * 4 + channel] / 255
  return { image: new ort.Tensor('float32', rgb, [1, 3, height, width]), width, height }
}

async function describe(frame: Frame, resolution: number): Promise<Features> {
  const existing = frame.scales.get(resolution)
  if (existing) return existing
  const [extract] = await models()
  const box = xfeatPlacement(frame.pixels, resolution)
  const { image } = toTensor(frame.pixels, XFEAT_FRAME, box)
  const { keypoints, descriptors } = await extract.run({ images: image })
  const { rows, keypoints: points } = xfeatKeypoints(keypoints.data as Float32Array, frame.pixels, box)
  const columns = descriptors.dims[1]
  const features = {
    count: rows.length,
    keypoints: points,
    descriptors:
      rows.length === descriptors.dims[0]
        ? descriptors
        : new ort.Tensor('float32', selectRows(descriptors.data as Float32Array, rows, columns), [
            rows.length,
            columns,
          ]),
  }
  frame.scales.set(resolution, features)
  return features
}

async function reciprocal(a: Features, b: Features): Promise<ImageMatch[]> {
  if (Math.min(a.count, b.count) < 2) return []
  const [, match] = await models()
  const result = await match.run({ reference: a.descriptors, target: b.descriptors })
  const forward = result.ref_index.data as BigInt64Array
  const backward = result.target_index.data as BigInt64Array
  const near = result.ref_score.data as Float32Array
  const reverse = result.target_score.data as Float32Array
  const rows: Array<{ strength: number; match: ImageMatch }> = []
  for (let i = 0; i < a.count; i++) {
    const j = Number(forward[i * 2])
    const strength = near[i * 2]
    if (Number(backward[j * 2]) !== i || strength < 0.68) continue
    const distance = 1 - strength
    if (distance > 0.94 * (1 - near[i * 2 + 1]) || distance > 0.94 * (1 - reverse[j * 2 + 1])) continue
    rows.push({
      strength,
      match: [
        [a.keypoints[i * 2], a.keypoints[i * 2 + 1]],
        [b.keypoints[j * 2], b.keypoints[j * 2 + 1]],
      ],
    })
  }
  return rows.sort((a, b) => b.strength - a.strength).map((row) => row.match)
}

async function describeLearned(frame: Frame): Promise<LearnedFeatures> {
  if (frame.learned) return frame.learned
  const [detect] = await learnedModels()
  const { image, width, height } = toTensor(frame.pixels, learnedInputSize(frame.pixels.width, frame.pixels.height))
  const outputs = Object.values(await detect.run({ [detect.inputNames[0]]: image }))
  // The exports name their outputs differently; their shapes do not differ.
  const points = outputs.find(({ dims }) => dims.length === 3 && dims[2] === 2)
  const described = outputs.find(({ dims }) => dims.length === 3 && dims[2] === LEARNED_DESCRIPTOR_LENGTH)
  const scores = outputs.find(({ dims }) => dims.length === 2)
  if (!points || !described) throw Error('The ALIKED model returned no keypoints.')
  const found = Number(points.dims[1])
  const order = scores
    ? strongestKeypoints(scores.data as Float32Array)
    : strongestKeypoints(Float32Array.from({ length: found }, (_, index) => -index))
  const inInput = selectRows(Array.from(points.data as ArrayLike<number | bigint>, Number), order, 2)
  frame.learned = {
    count: order.length,
    keypoints: Float32Array.from(inInput, (value, i) =>
      i % 2 === 0 ? (value * frame.pixels.width) / width : (value * frame.pixels.height) / height,
    ),
    normalized: lightGlueKeypoints(inInput, width, height),
    descriptors: selectRows(described.data as Float32Array, order, LEARNED_DESCRIPTOR_LENGTH),
  }
  return frame.learned
}

/** LightGlue's matches for two described photos, most confident first, in each photo's pixels. */
async function learnedMatches(a: LearnedFeatures, b: LearnedFeatures): Promise<ImageMatch[]> {
  if (Math.min(a.count, b.count) < 8) return []
  const [, match] = await learnedModels()
  const result = await match.run({
    kpts0: new ort.Tensor('float32', a.normalized, [1, a.count, 2]),
    kpts1: new ort.Tensor('float32', b.normalized, [1, b.count, 2]),
    desc0: new ort.Tensor('float32', a.descriptors, [1, a.count, LEARNED_DESCRIPTOR_LENGTH]),
    desc1: new ort.Tensor('float32', b.descriptors, [1, b.count, LEARNED_DESCRIPTOR_LENGTH]),
  })
  const names = Object.keys(result)
  const pairs = result[names.find((name) => /matches0/i.test(name)) ?? names[0]]
  const confidence = names.find((name) => /scores0/i.test(name))
  const indices = Array.from(pairs.data as ArrayLike<number | bigint>, Number)
  const scores = confidence ? (result[confidence].data as Float32Array) : null
  const rows: Array<{ strength: number; match: ImageMatch }> = []
  for (let i = 0; i + 1 < indices.length; i += 2) {
    const from = indices[i]
    const to = indices[i + 1]
    if (!(from >= 0 && from < a.count && to >= 0 && to < b.count)) continue
    rows.push({
      strength: scores ? scores[i / 2] : 1,
      match: [
        [a.keypoints[from * 2], a.keypoints[from * 2 + 1]],
        [b.keypoints[to * 2], b.keypoints[to * 2 + 1]],
      ],
    })
  }
  return rows.sort((first, second) => second.strength - first.strength).map((row) => row.match)
}

async function overlap({
  reference,
  target,
  focalRatio = 1,
  matcher = 'xfeat',
}: FeatureRequest): Promise<FeatureOverlap> {
  const a = frameFor(reference)
  const b = frameFor(target)
  if (!hasPhotoContrast(a.pixels) || !hasPhotoContrast(b.pixels)) return { matches: [], reciprocal: 0, hullShare: 0 }
  // LightGlue is trained across scale and viewpoint, so one look at each photo is enough.
  if (matcher === 'aliked-lightglue')
    return verifyFeatureOverlap(
      await learnedMatches(await describeLearned(a), await describeLearned(b)),
      a.pixels,
      b.pixels,
    )
  const check = async (first: number, second: number) => {
    const matches = await reciprocal(await describe(a, first), await describe(b, second))
    return verifyFeatureOverlap(matches, a.pixels, b.pixels)
  }
  const direct = await check(mainWidth, mainWidth)
  const options = [direct, await check(altWidth, mainWidth), await check(mainWidth, altWidth)]
  const ratio = Math.max(focalRatio, 1 / focalRatio)
  if (ratio > 1.75) {
    const zoomWidth = Math.max(320, Math.round(mainWidth / ratio / 32) * 32)
    options.push(focalRatio > 1 ? await check(mainWidth, zoomWidth) : await check(zoomWidth, mainWidth))
  }
  return options.sort((a, b) => overlapStrength(b) - overlapStrength(a))[0]
}

scope.onmessage = ({ data }: MessageEvent<FeatureRequest>) => {
  void overlap(data).then(
    (result) => scope.postMessage(result satisfies FeatureReply),
    (error: unknown) => scope.postMessage({ error: error instanceof Error ? error.message : String(error) }),
  )
}
