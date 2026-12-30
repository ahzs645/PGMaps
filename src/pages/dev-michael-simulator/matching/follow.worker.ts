/// <reference lib="webworker" />
import { terrainProfile, type Pixels, type ProfilePoint } from '@/lib/photoMatching/skylineFit'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { createFollower, greyFrom } from './follow'
import { east, north, south, terrainElevation, west } from './terrainElevation'

export type FollowRequest =
  | { id: number; kind: 'grid'; data: Uint8ClampedArray; fine?: Uint16Array }
  | { id: number; kind: 'begin'; time: number; pixels: Pixels; pose: PhotoPose }
  | { id: number; kind: 'step'; time: number; pixels: Pixels; keep: boolean }
  | { id: number; kind: 'rewind' }
export type FollowReply = { id: number; answer?: unknown; error?: string }

const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<FollowRequest>) => void
  postMessage: (reply: FollowReply) => void
}
const follower = createFollower()
let at: ((lng: number, lat: number) => number) | undefined

function ridgeFrom(pose: PhotoPose): ProfilePoint[] {
  if (!at) throw Error('Waiting for the trip elevation grid.')
  const height = at
  const elevationAt = (lng: number, lat: number) =>
    lng >= west && lng <= east && lat >= south && lat <= north ? height(lng, lat) : NaN
  return terrainProfile(pose, { elevationAt }, { from: 0, to: 359.9, step: 0.1, maxDistanceMeters: 75000 })
}

function answer(request: FollowRequest) {
  switch (request.kind) {
    case 'grid':
      at = terrainElevation(request.data, request.fine)
      return
    case 'begin':
      return follower.begin(greyFrom(request.pixels), request.pose, request.time, ridgeFrom(request.pose))
    case 'rewind':
      return follower.rewind()
    case 'step':
      return follower.step(greyFrom(request.pixels), request.time, request.keep)
  }
}
scope.onmessage = ({ data }) => {
  try {
    scope.postMessage({ id: data.id, answer: answer(data) })
  } catch (error) {
    scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'Could not follow this shot.' })
  }
}
