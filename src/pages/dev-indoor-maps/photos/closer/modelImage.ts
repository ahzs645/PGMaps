/** The campus model from a camera, as a picture that can be shown twice, enlarged and drawn over like a photo. */
import { useEffect, useState } from 'react'
import type { ResolvedLight } from '@/lib/engines/conditions'
import { photoCamera, photoFrame, type Camera } from '../../campusPhoto'
import type { Indoors } from '../../walk/indoor.worker'
import type { ModelPicture } from '../../walk/ModelPicture'
import { CAMPUS } from '../../walk/modelSettings'
import { eyeOf } from '../sightings'

export interface ModelLook {
  indoors?: Indoors
  light: ResolvedLight
  month?: number
}

export function modelImage({ canvas, stage }: ModelPicture, pose: Camera, { indoors, light, month }: ModelLook) {
  const { width, height } = pose
  const { camera, scale, middle } = photoCamera(photoFrame(CAMPUS), pose)
  const [wide, high] = [width * scale, height * scale]
  stage.show(indoors)
  stage.season(month)
  stage.light(light)
  stage.size(wide, high, 1, camera.verticalFovDegrees)
  stage.draw({ eye: eyeOf(pose), bearing: pose.bearing, pitch: pose.pitch })
  // The renderer's camera is upright: it draws more than the photo has, which is turned and cut to the photo here.
  const image = document.createElement('canvas')
  image.width = width
  image.height = height
  const context = image.getContext('2d')
  if (!context) throw Error('This browser could not draw the model.')
  context.translate(middle[0] * width, middle[1] * height)
  context.rotate((pose.roll * Math.PI) / 180)
  context.drawImage(canvas, -wide / 2, -high / 2, wide, high)
  return image
}

/** The same, to be shown. The one before stays until the next is there. */
export function useModelImage(picture: ModelPicture | undefined, pose: Camera | undefined, look: ModelLook) {
  const [url, setUrl] = useState<string>()
  const { indoors, light, month } = look
  useEffect(() => {
    if (!picture || !pose) return
    let live = true
    let made = ''
    modelImage(picture, pose, { indoors, light, month }).toBlob((blob) => {
      if (!blob || !live) return
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => {
      live = false
      // After the next one took its place.
      if (made) setTimeout(() => URL.revokeObjectURL(made), 2000)
    }
  }, [picture, pose, indoors, light, month])
  return picture && pose ? url : undefined
}
