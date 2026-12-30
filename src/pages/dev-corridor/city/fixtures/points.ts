import { BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector3 } from 'three'
import { pictureColour } from '@/lib/theme/picture'
import { isUnderground, type CityLayer } from '../cityModel'
import { cutaway, FADED, type CityUniforms, type Ground } from '../terrain'
import { fixtureKinds, fixtureMarkers, fixtureStyle, type FixtureKind, type FixtureSheet } from './index'

/** One draw for the entire grid. Shared cells get a band for each visible category.
 * No fixture is a pick target. The scene disposes this mesh with the other point batches. */
export function fixturePoints(sheet: FixtureSheet, ground: Ground, common: CityUniforms) {
  const cells = fixtureMarkers(sheet)
  const positions = new Float32Array(cells.length * 3)
  const occupied = new Uint8Array(cells.length * 3)
  cells.forEach(({ at, mask }, i) => {
    positions.set([at[0], ground.surface(at) + 0.75, at[1]], 3 * i)
    for (let channel = 0; channel < fixtureKinds.length; channel++) occupied[3 * i + channel] = (mask >> channel) & 1
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('occupied', new BufferAttribute(occupied, 3))
  const enabled = new Vector3()
  const dims = new Vector3(1, 1, 1)
  const scale = { value: 1 }
  const colours = fixtureKinds.map((kind) => new Color(fixtureStyle[kind].colour).convertLinearToSRGB())
  const mesh = new Points(
    geometry,
    new ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        ...common,
        scale,
        enabledKinds: { value: enabled },
        colours: { value: colours },
        dims: { value: dims },
      },
      vertexShader: `
      attribute vec3 occupied;
      uniform vec3 enabledKinds;
      uniform float scale;
      varying float depth;
      varying vec2 at;
      varying vec3 layers;
      void main(){
        layers=occupied*enabledKinds;
        float bands=dot(layers,vec3(1.));
        vec4 v=modelViewMatrix*vec4(position,1.);
        depth=-v.z;
        at=position.xz;
        gl_Position=bands<.5 ? vec4(2.,2.,2.,1.) : projectionMatrix*v;
        // Keep each stripe wider than a device pixel even on an oblique, distant view.
        gl_PointSize=max(1.+1.1*bands,scale*clamp(5400./max(depth,1.),1.95,10.));
      }`,
      fragmentShader:
        cutaway +
        `
      uniform vec3 colours[3], dims;
      varying float depth;
      varying vec2 at;
      varying vec3 layers;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        if(r>1.)discard;
        float u=gl_PointCoord.x*dot(layers,vec3(1.));
        vec3 tint=u<layers.x ? colours[0] : (u<layers.x+layers.y ? colours[1] : colours[2]);
        float alpha=(.95-.48*opening(at))*(1.-smoothstep(.7,1.,r));
        alpha*=u<layers.x ? dims.x : (u<layers.x+layers.y ? dims.y : dims.z);
        gl_FragColor=vec4(tint,alpha*horizon(depth));
      }`,
    }),
  )
  mesh.visible = false
  mesh.renderOrder = 7
  return {
    mesh,
    resize(pixelRatio: number) {
      scale.value = pixelRatio
    },
    setLight(light: boolean) {
      fixtureKinds.forEach((kind, i) =>
        colours[i].set(pictureColour(fixtureStyle[kind].colour, light)).convertLinearToSRGB(),
      )
    },
    show(shown: Record<FixtureKind, boolean>, focus: CityLayer | null = null) {
      const fade = focus !== null && !isUnderground(focus)
      dims.fromArray(fixtureKinds.map((kind) => (fade && kind !== focus ? FADED : 1)))
      enabled.set(+shown.hydrants, +shown.catchBasins, +shown.covers)
      mesh.visible = enabled.lengthSq() > 0
    },
  }
}
