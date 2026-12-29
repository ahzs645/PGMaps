import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type Scene } from 'three'

/** The desktop toolbar is outside the headset. Place instructions in the room briefly on
 * entry or grip reset. They stay put when the user turns their head. */
export function roomGuide(scene: Scene) {
  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  canvas.width = 1400
  canvas.height = 210
  const ink = canvas.getContext('2d')
  if (!ink) return
  ink.fillStyle = '#0a1d29'
  ink.fillRect(0, 0, canvas.width, canvas.height)
  ink.fillStyle = '#62ead8'
  ink.fillRect(0, 0, 8, canvas.height)
  ink.textAlign = 'center'
  ink.font = '600 47px system-ui'
  ink.fillText('Prince George   ·   Aim to move the lens', 700, 63)
  ink.fillStyle = '#f3fbff'
  ink.font = '38px system-ui'
  ink.fillText('Move a stick sideways to rotate or up and down to scale', 700, 124)
  ink.fillText('Trigger switches views   ·   Grip recentres   ·   Headset menu exits', 700, 178)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  const panel = new Mesh(new PlaneGeometry(1.08, 0.162), new MeshBasicMaterial({ map: texture }))
  panel.matrixWorldAutoUpdate = false
  panel.visible = false
  scene.add(panel)
  const eye = new Vector3()
  let until = 0
  return {
    update(now: number, viewer: XRRigidTransform, forward: Vector3, fresh: boolean) {
      if (fresh) {
        eye.copy(viewer.position)
        panel.position.copy(eye).addScaledVector(forward, 1.66)
        panel.position.y -= 0.19
        panel.matrixWorld.lookAt(eye, panel.position, panel.up).setPosition(panel.position)
        until = now + 9000
      }
      panel.visible = now < until
    },
    dispose() {
      scene.remove(panel)
      panel.material.dispose()
      panel.geometry.dispose()
      texture.dispose()
    },
  }
}
