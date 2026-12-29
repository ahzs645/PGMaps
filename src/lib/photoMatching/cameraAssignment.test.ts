import { describe, expect, it } from 'vitest'

import { assignCameras } from './cameraAssignment'
import { cameraFile, readCameraFile } from './matchedCamera'

const pose = { lng: 0, lat: 0, altitudeMeters: 10, bearing: 5, pitch: 0, roll: 0, hfov: 60 }
const cameras = (...names: string[]) => readCameraFile(cameraFile(names.map((name) => ({ name, pose }))))

describe('cameras and their photos', () => {
  it('gives each camera to the photo it names, whatever the order or ending', () => {
    const [a, b] = cameras('a.heic', 'b.heic')
    const { assigned, left } = assignCameras([a, b], ['b.jpg', 'c.jpg', 'A.jpg'])
    expect([...assigned]).toEqual([
      [2, a],
      [0, b],
    ])
    expect(left).toEqual([])
  })

  it('leaves out a name two photos share, and a second camera for one photo', () => {
    const [a, again] = cameras('a.jpg', 'a.jpg')
    expect(assignCameras([a, again], ['a.jpg']).left).toEqual([again])
    expect(assignCameras([a], ['a.jpg', 'a.heic']).left).toEqual([a])
  })

  it('gives a file’s only camera to the open photo when the screen says so', () => {
    const [a, b] = cameras('a.jpg', 'b.jpg')
    const lone = () => 1
    expect(assignCameras([a], ['x.jpg', 'y.jpg'], { lone }).assigned.get(1)).toBe(a)
    expect(assignCameras([a], ['x.jpg', 'y.jpg']).left).toEqual([a])
    expect(assignCameras([a, b], ['x.jpg', 'y.jpg'], { lone }).left).toEqual([a, b])
  })

  it('leaves out a camera the scene does not reach', () => {
    const [a] = cameras('a.jpg')
    expect(assignCameras([a], ['a.jpg'], { usable: () => false }).left).toEqual([a])
  })
})
