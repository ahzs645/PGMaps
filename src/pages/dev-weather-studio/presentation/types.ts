import type { Map as MapLibreMap } from 'maplibre-gl'
import type { RefObject } from 'react'
import type { FramePreset } from './capture'
import type { FieldLegend } from '../fields/scales'
import type { StormCameraHandle } from '../storm/types'
import type { Scene as ReplayScene, StudioState } from '../studio'
import type { StudioLayers } from '../useStudioLayers'

export type ReplayControls = {
  scene: ReplayScene
  state: StudioState
  layers: StudioLayers
  playing: boolean
  seek: (index: number) => void
  setPlaying: (playing: boolean) => void
}

export interface PresentationOptions {
  mode: 'map' | 'storm'
  map: MapLibreMap | null
  stormCanvasRef: RefObject<HTMLCanvasElement | null>
  /** A null time means the requested volume has not loaded yet. */
  volumeTime?: string | null
  stormCameraRef?: RefObject<StormCameraHandle | null>
  /** Captions and export margins follow the picture's scheme. */
  light?: boolean
  title: string
  timeLabel: string
  attribution: string
  legend?: FieldLegend | null
  secondaryLegend?: FieldLegend | null
  legendUrl?: string
  replay?: ReplayControls
  presenting: boolean
  onPresent: () => void
}

export interface Caption {
  headline: string
  placement: 'upper' | 'lower'
  clock: 'off' | 'utc' | 'both'
  preset: FramePreset
  marked: boolean
  providerLegend?: HTMLImageElement
}

export type Scene = PresentationOptions & Caption
