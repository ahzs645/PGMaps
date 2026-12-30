import type { ReactNode, Ref } from 'react'
import type { RadarVolume } from '../radar-volume/types'

/** Keep the camera out of React's render loop. Pan offsets are fractions of the viewport. */
export interface StormCamera {
  /** True bearing of the view, clockwise from north. */
  yaw: number
  /** Degrees looking down from the horizon. */
  pitch: number
  zoom: number
  panX: number
  panY: number
  /** Optional in-volume eye, expressed as fractions east, north and above the base. */
  flight?: Vec3
  /** Camera tours can ease from the fitted orbit to an in-volume eye. */
  flightMix?: number
}

export interface StormCameraHandle {
  getCamera: () => StormCamera
  setCamera: (camera: StormCamera) => void
  /** Draw the scene and its scale in source CSS pixels: settled at the requested animation phase, or as
   * last shown without one. Return false if the caller should use the visible canvas instead. */
  drawForExport?: (ctx: CanvasRenderingContext2D, phaseMs?: number) => boolean
}

export interface StormSettings {
  style: 'reflectivity' | 'cloud'
  threshold: number
  /** Precipitation-rate estimates need a different display range from scanned storms. */
  forecastStyle: 'reflectivity' | 'cloud'
  forecastThreshold: number
  cloudTops: boolean
  humidityThreshold: number
  humidityStyle: 'humidity' | 'white'
  satelliteStyle: 'height' | 'white'
  minimumTopKm: number
  exaggeration: number
  density: number
  section: 'none' | 'ew' | 'ns' | 'level'
  cut: number
  grid: boolean
  places: boolean
  cores: boolean
  imagery: boolean
  rotate: boolean
  rain: boolean
  lightning: boolean
  wind: boolean
}

export const DEFAULT_STORM_SETTINGS: StormSettings = {
  style: 'reflectivity',
  threshold: 20,
  forecastStyle: 'cloud',
  forecastThreshold: 5,
  cloudTops: true,
  humidityThreshold: 85,
  humidityStyle: 'humidity',
  satelliteStyle: 'height',
  minimumTopKm: 0,
  exaggeration: 2,
  density: 116,
  section: 'none',
  cut: 50,
  grid: true,
  places: true,
  cores: false,
  imagery: false,
  rotate: false,
  rain: false,
  lightning: false,
  wind: false,
}

export interface StormProps {
  volume: RadarVolume | null
  settings: StormSettings
  onChange: (settings: StormSettings) => void
}

export interface StormSceneProps extends StormProps {
  empty?: ReactNode
  presentation?: boolean
  playing?: boolean
  initialCamera?: StormCamera
  cameraRef?: Ref<StormCameraHandle>
  canvasRef?: Ref<HTMLCanvasElement>
}

export type Vec3 = [number, number, number]
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
