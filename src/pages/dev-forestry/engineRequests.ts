/** Negotiate additive adapter features before transferring a capture's buffers. */
import type { EngineCaptureRequest } from './engineCapture'
import { ACCEPTS_RENDER_OPTIONS, parseEngineRenderOptions, type EngineRenderOptions } from './engineRenderOptions'
import { finalStandForEngine } from '@/lib/engines/sceneComponents'
import { engineAccepts } from '@/lib/engines/scenePosting'

export function captureForEngine(
  request: EngineCaptureRequest,
  capabilities: unknown,
  renderOptions?: EngineRenderOptions,
): EngineCaptureRequest {
  const plain = { ...request }
  delete plain.renderOptions
  return {
    ...plain,
    ...(request.stand ? { stand: finalStandForEngine(request.stand, capabilities) } : {}),
    ...(engineAccepts(capabilities, ACCEPTS_RENDER_OPTIONS) && renderOptions
      ? { renderOptions: parseEngineRenderOptions(renderOptions) }
      : {}),
  }
}

/** Engines that cut a capture to the caller's deadline when its request says how long the caller still waits. */
export const ACCEPTS_CAPTURE_TIME_LEFT = 'capture-time-left-v1'

/**
 * The request with how long the caller still waits (`timeLeftMs`, whole milliseconds, at least 1), for engines that
 * accept it; others get the request unchanged.
 */
export function withTimeLeft(
  request: EngineCaptureRequest,
  capabilities: unknown,
  timeLeftMs: number,
): EngineCaptureRequest {
  if (!engineAccepts(capabilities, ACCEPTS_CAPTURE_TIME_LEFT) || !Number.isFinite(timeLeftMs)) return request
  return { ...request, timeLeftMs: Math.max(1, Math.floor(timeLeftMs)) }
}
