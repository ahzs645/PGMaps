import { fetchGfsProfile } from './gfsProfileFetch'
import { fetchNative, fetchNativeField } from './nativeFetch'
import type { GfsAtmosphereRequest, NativeJob, NativeReply } from './nativeGrid'

self.onmessage = async ({ data }: MessageEvent<NativeJob | GfsAtmosphereRequest>) => {
  try {
    if ('lead' in data) {
      const profile = await fetchGfsProfile(data)
      const { terrain, surfacePressure, temperature, humidity, u, v, levels } = profile
      const fields = [
        terrain,
        surfacePressure,
        temperature,
        humidity,
        u,
        v,
        ...levels.flatMap((plane) => [plane.height, plane.humidity, plane.u, plane.v]),
      ]
      self.postMessage({ profile } satisfies NativeReply, { transfer: fields.map((field) => field.buffer) })
      return
    }
    if (data.field) {
      const values = await fetchNativeField(data, data.field, data.spans)
      self.postMessage({ values } satisfies NativeReply, { transfer: values.map((v) => v.buffer) })
      return
    }
    const slices = await fetchNative(data)
    const transfer = slices.flatMap(({ u, v, pressure }) => [u.buffer, v.buffer, pressure.buffer])
    self.postMessage({ slices } satisfies NativeReply, { transfer })
  } catch (cause) {
    const error =
      cause instanceof TypeError
        ? 'NOAA GFS is unreachable. Check your connection or choose a replay.'
        : cause instanceof Error
          ? cause.message
          : 'Could not load this NOAA forecast.'
    self.postMessage({ error } satisfies NativeReply)
  }
}
