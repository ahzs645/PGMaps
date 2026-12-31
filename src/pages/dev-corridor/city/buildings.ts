import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  LineSegments,
  Mesh,
  ShaderMaterial,
  ShapeUtils,
  Vector2,
} from 'three'
import { colourYear } from './cityModel'
import { lightPictureColour } from '@/lib/theme/picture'
import { drapeFootprint } from './roofDrape'
import type { CityData, XY } from './sceneData'
import { cutaway, type CityUniforms, type Ground } from './terrain'
import { drawInTiles } from './tiles'

/** Batch all roofs and walls, and all edges, into two draw calls. Keep the building index on every vertex for picking.
 * The city supplies one height per outline. A flat roof is an envelope, not inferred floor counts or architecture. */
export function cityBuildings(data: CityData, ground: Ground, u: CityUniforms, archive = false) {
  const xyz: number[] = [],
    info: number[] = [],
    palette: number[] = [],
    projection: number[] = [],
    edges: number[] = [],
    faces: number[] = []
  const source = archive ? data.archive! : data.buildings
  source.forEach((b, id) => {
    const rings = b.rings.map((ring) => {
      const end = ring.at(-1)!
      return (ring[0][0] === end[0] && ring[0][1] === end[1] ? ring.slice(0, -1) : ring).map((p) => new Vector2(...p))
    })
    const tris = ShapeUtils.triangulateShape(rings[0], rings.slice(1))
    const roofStart = xyz.length / 3
    const colour = parseInt(colourYear(b.year).slice(1), 16)
    const base = ground.surface(b.at)
    const vertex = (x: number, y: number, z: number, shade: number) => {
      xyz.push(x, y, z)
      info.push(id, b.year ?? 0, shade)
      projection.push(b.height === null ? -1 : Math.max(0, y - base))
      palette.push((colour >> 16) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255)
      return xyz.length / 3 - 1
    }
    if (b.height === null) {
      drapeFootprint(ground.grid, rings, tris, (x, y, z) => vertex(x, y + 0.25, z, 0.42), faces, edges)
      return
    }
    const roof = base + b.height + 0.25
    for (const p of rings.flat()) vertex(p.x, roof, p.y, 1)
    // Moving the XY outlines onto XZ reverses the face normal. Roofs face the sky in both editions.
    for (const tri of tris) faces.push(roofStart + tri[0], roofStart + tri[2], roofStart + tri[1])
    let offset = roofStart
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          bNext = ring[(i + 1) % ring.length]
        edges.push(offset + i, offset + ((i + 1) % ring.length))
        const bottom = (p: Vector2) => Math.min(base, ground.surface(p.toArray() as XY)) - 0.35
        const direction = Math.atan2(bNext.y - a.y, bNext.x - a.x)
        const side = 0.33 + 0.22 * Math.abs(Math.sin(direction + 0.2))
        const wall = xyz.length / 3
        vertex(a.x, bottom(a), a.y, side * 0.58)
        vertex(bNext.x, bottom(bNext), bNext.y, side * 0.58)
        vertex(a.x, roof, a.y, side)
        vertex(bNext.x, roof, bNext.y, side)
        faces.push(wall, wall + 1, wall + 2, wall + 2, wall + 1, wall + 3)
        edges.push(wall, wall + 2)
      }
      offset += ring.length
    }
  })
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  mesh.setAttribute('roofHeight', new Float32BufferAttribute(projection, 1))
  mesh.setAttribute('info', new Float32BufferAttribute(info, 3))
  mesh.setAttribute('ageColour', new Float32BufferAttribute(palette, 3))
  mesh.setIndex(faces)
  mesh.computeVertexNormals()
  const outline = new BufferGeometry()
  for (const key of ['position', 'info', 'ageColour', 'normal']) outline.setAttribute(key, mesh.getAttribute(key))
  outline.setIndex(edges)
  const shader = (wire: boolean) =>
    new ShaderMaterial({
      uniforms: u,
      defines: { WIRE: wire ? 1 : 0, ARCHIVED: archive ? 1 : 0 },
      transparent: true,
      side: DoubleSide,
      forceSinglePass: true,
      depthWrite: !wire,
      polygonOffset: !wire,
      polygonOffsetUnits: 1,
      polygonOffsetFactor: 1,
      vertexShader: `
      attribute vec3 info, ageColour;
      varying vec3 at, colour;
      varying float shade, depth, pick, isVisible;
      uniform float cutoff, selected, age, paper;
      uniform vec3 sun;
      void main(){
        at=position;
        vec4 v=modelViewMatrix * vec4(position,1.);
        depth=-v.z;
        pick=1.-step(.25,abs(info.x-selected));
        isVisible=step(info.y,cutoff);
        shade=info.z*(.84+.32*smoothstep(0.,.05,sun.y)*max(dot(normal,sun),0.));
        float roof=smoothstep(.50,1.,info.z);
        vec3 material=mix(mix(vec3(.19,.41,.54),vec3(.36,.66,.78),roof),mix(vec3(.60,.70,.77),vec3(.90,.945,.97),roof),paper);
        colour=mix(material,ageColour,age);
        gl_Position=projectionMatrix*v;
      }`,
      fragmentShader:
        cutaway +
        `
      varying vec3 at, colour;
      varying float shade, depth, pick, isVisible;
      uniform float age, splitPx, dimBuildings;
      void main(){
        if(isVisible<.5)discard;
        #if ARCHIVED
        if(gl_FragCoord.x>=splitPx)discard;
        #else
        if(gl_FragCoord.x<splitPx)discard;
        #endif
        float sliced = opening(at.xz);
        float far = horizon(depth);
        vec3 emissive=mix(vec3(1.,.83,.41),vec3(.93,.52,.02),paper);
        #if WIRE
          vec3 line=mix(mix(vec3(.24,.70,.89),vec3(.36,.52,.63),paper),colour*mix(1.23,.72,paper),age);
          vec3 c=mix(line,emissive,pick);
          float a=mix((.64+.20*light)*(1.-sliced*.77),1.,pick);
        #else
          float lit=mix(.18+shade*(.42+.31*light),(.66+.34*shade)*(.88+.12*light),paper);
          vec3 c=mix(colour*lit,emissive*(.4+.54*shade),pick);
          float a=mix(.98-sliced*.88,.93,pick);
        #endif
        #if ARCHIVED
          c=mix(c,c.bgr*vec3(1.,.9,.76),1.-pick);
        #endif
        gl_FragColor=vec4(c,a*far*mix(dimBuildings,1.,pick));
      }`,
    })
  const solids = new Mesh(mesh, shader(false))
  const lines = new LineSegments(outline, shader(true))
  solids.renderOrder = 6
  lines.renderOrder = 7
  drawInTiles(solids, 3)
  drawInTiles(lines, 2)
  /** The age colours of a light page are darker. The outlines share the attribute. */
  function setLight(light: boolean) {
    const tint = mesh.getAttribute('ageColour')
    const year = mesh.getAttribute('info')
    const shades = new Map<number, [number, number, number]>()
    for (let i = 0; i < tint.count; i++) {
      const built = year.getY(i)
      let shade = shades.get(built)
      if (!shade) {
        const dark = colourYear(built || null)
        const hex = parseInt((light ? lightPictureColour(dark) : dark).slice(1), 16)
        shades.set(built, (shade = [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]))
      }
      tint.setXYZ(i, ...shade)
    }
    tint.needsUpdate = true
  }
  return { solids, lines, setLight }
}
