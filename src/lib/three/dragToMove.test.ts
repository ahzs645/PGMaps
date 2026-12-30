// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { PerspectiveCamera } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { dragToMove } from './stage'

it.each([
  ['a drag moves the ground', { button: 0 }, true],
  ['Shift and a drag turns the view', { button: 0, shiftKey: true }, false],
  ['a right-drag turns the view', { button: 2 }, false],
])('%s', (_, press, moves) => {
  const canvas = document.createElement('canvas')
  Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 300 } })
  canvas.setPointerCapture = canvas.releasePointerCapture = () => {}
  const camera = new PerspectiveCamera(40, 4 / 3)
  camera.position.set(0, 50, 100)
  const controls = new OrbitControls(camera, canvas)
  dragToMove(controls)
  const turned = controls.getAzimuthalAngle()
  const event = (type: string, x: number) =>
    new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: 100, bubbles: true, ...press })
  canvas.dispatchEvent(event('pointerdown', 100))
  canvas.dispatchEvent(event('pointermove', 160))
  document.dispatchEvent(event('pointermove', 160))
  expect(controls.target.length() > 1).toBe(moves)
  expect(controls.target.y).toBeCloseTo(0)
  expect(Math.abs(controls.getAzimuthalAngle() - turned) > 0.1).toBe(!moves)
  controls.dispose()
})
