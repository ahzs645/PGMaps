import { BufferGeometry, Float32BufferAttribute, Mesh, ShaderMaterial } from 'three'
import { elevationAt, type Relief } from './cityModel'
import { cutaway, type Ground, type CityUniforms } from './terrain'

/** How far out the hills go, in metres from the centre. */
export const backdropEdge = ({ horizon, side, spacing }: Relief) =>
  horizon ? (horizon.spacing * (horizon.side - 1)) / 2 : (spacing * (side - 1)) / 2

/** GLSL: the hills as they are drawn round the city, and under it where it has faded with distance.
 * `slope` is `fwidth(at.y)`, taken by the caller outside any branch. `at.y` is in metres above the scene's zero, which is `base` metres above the sea. */
export const backdrop = `
  uniform float outer;
  vec3 backdropColour(vec3 at,vec3 n,float base,float depth,float slope){
    float d=max(abs(at.x),abs(at.z));
    float visibility=(1.-smoothstep(outer*.73,outer,d))*(1.-smoothstep(1500.,outer*1.26,depth));
    float z=(at.y+base)/20.;
    float delta=max(slope/20.,.0005);
    float iso=(1.-smoothstep(0.,.87,abs(fract(z+.5)-.5)/delta))*(1.-smoothstep(.38,1.1,delta));
    float tone=.30+.35*smoothstep(0.,.05,sun.y)*max(0.,dot(sun,n))+.22*light;
    vec3 tint=vec3(.017,.052,.070)*tone+vec3(.062,.215,.264)*iso;
    vec3 shaded=vec3(.115,.095,.075)*(1.15-tone)+vec3(.20,.155,.12)*iso;
    return mix(vec3(.018,.038,.055)+tint*visibility,PAPER-shaded*visibility,paper);
  }
`

/** A real topographic backdrop. The outer grid has no hit targets, no invented streets and no buildings.
 * Match the inner boundary to the finer grid and keep the two meshes disjoint. */
export function surroundings({ grid, surface }: Ground, u: CityUniforms) {
  const outer = grid.horizon
  if (!outer) return []
  const mesh = new BufferGeometry()
  const points: number[] = [],
    triangles: number[] = []
  const { side, spacing } = outer
  const edge = (grid.spacing * (grid.side - 1)) / 2,
    radius = (spacing * (side - 1)) / 2
  const base = elevationAt(grid, [0, 0])
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const x = i * spacing - radius,
        z = j * spacing - radius
      const inside = Math.max(Math.abs(x), Math.abs(z)) <= edge
      const y = inside ? surface([x, z]) : outer.elevations[j * side + i] - base
      points.push(x, y, z)
      if (i < side - 1 && j < side - 1 && (x < -edge || z < -edge || x >= edge || z >= edge)) {
        const a = j * side + i
        triangles.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
      }
    }
  mesh.setAttribute('position', new Float32BufferAttribute(points, 3))
  mesh.setIndex(triangles)
  mesh.computeVertexNormals()
  const material = new ShaderMaterial({
    uniforms: { ...u, base: { value: base }, outer: { value: backdropEdge(grid) } },
    vertexShader: `
      varying vec3 p,n;
      varying float depth;
      void main(){
        p=position;
        n=normal;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        depth=-eye.z;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:
      cutaway +
      backdrop +
      `
      varying vec3 p,n;
      varying float depth;
      uniform float base;
      void main(){
        gl_FragColor=vec4(backdropColour(p,normalize(n),base,depth,fwidth(p.y)),1.);
      }`,
  })
  return [new Mesh(mesh, material)]
}
