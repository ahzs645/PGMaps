import * as T from 'three'
import { rangeFragment } from './terrain/ranges'
import { roadVertex, roadFragment, type ShadowMap } from './terrain/surface'
import type { Contacts } from './land'

/**
 * Software WebGL can spend a full second per frame on physically based
 * materials. Keep the models, sun, headlamp, local fire, fog and shadows
 * under the tyres, but light vertices and sample a reusable gravel texture.
 */
const vertex = `
  #ifdef CUTOUT
    varying vec2 cellUV;
  #endif
  #ifdef ROAD
    ${roadVertex}
  #endif
  varying vec3 tint;
  varying float haze;
  varying vec3 pos;
  uniform vec3 ambientSky,ambientSoil,sun,sunlight,lamp,lampDirection,fire;
  uniform float fog;
  void main(){
    #ifdef ROAD
      surface=terrain;
    #endif
    #ifdef CUTOUT
      cellUV=uv;
    #endif
    vec4 p=vec4(position,1.);
    vec3 n=normal;
    #ifdef USE_INSTANCING
      p=instanceMatrix*p;
      n=mat3(instanceMatrix)*n;
    #endif
    vec4 world=modelMatrix*p;
    pos=world.xyz;
    vec3 N=normalize(mat3(modelMatrix)*n);
    vec3 v=cameraPosition-pos;
    float d=max(.001,length(v));
    vec3 c=mix(ambientSoil,ambientSky,.5+.5*N.y);
    float a=max(dot(N,sun),0.);
    c+=a*sunlight;
    #ifdef BODY
      float spec=pow(max(dot(N,normalize(sun+v/d)),0.),36.)*.17;
      tint=color*c+spec*sunlight;
    #else
      tint=color*c;
    #endif
    if(lamp.y>-500.){
      vec3 dp=pos-lamp;
      float beam=smoothstep(.72,.92,dot(normalize(dp),lampDirection));
      tint+=color*vec3(1.,.85,.58)*beam*(fog>.008?10.:34.)/(6.+dot(dp,dp));
    }
    if(fire.y>-500.){
      vec3 fp=fire-pos;
      tint+=color*vec3(1.,.27,.056)*5./(.56+dot(fp,fp));
    }
    haze=1.-exp(-d*d*fog*fog);
    gl_Position=projectionMatrix*viewMatrix*world;
  }
`
const fragment = `
  #ifdef CUTOUT
    uniform sampler2D foliage;
    varying vec2 cellUV;
  #endif
  varying vec3 tint;
  varying float haze;
  varying vec3 pos;
  uniform vec3 mist;
  #ifdef RANGES
    uniform sampler2D mineral;
    uniform float fog;
    ${rangeFragment}
  #endif
  #ifdef ROAD
  #define SIMPLE_SUN
  uniform sampler2D mineral;
  uniform vec3 sun,sunlight;
  ${roadFragment}
  #endif
  void main(){
    vec3 c=tint;
    #ifdef CUTOUT
      vec4 tex=texture2D(foliage,cellUV);
      if(tex.a<.34) discard;
      c*=tex.rgb;
    #endif
    #ifdef ROAD
      c*=materialDetail(pos.xz)*brushTint(pos.xz);
      c+=dampness*vec3(.041,.051,.065)*max(.08,sunlight.r);
    #endif
    #ifdef RANGES
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
      gl_FragColor.rgb=rangeColour(gl_FragColor.rgb,pos,linearToOutputTexel(vec4(mist,1.)).rgb,fog);
    #else
      gl_FragColor=vec4(mix(c,mist,haze),1.);
      #include <colorspace_fragment>
    #endif
  }
`

export function lightMaterials(scene: T.Scene, points: Contacts) {
  let shadows: ShadowMap | undefined
  const uniforms = {
    ambientSky: { value: new T.Color() },
    ambientSoil: { value: new T.Color() },
    sunlight: { value: new T.Color() },
    sun: { value: new T.Vector3() },
    lamp: { value: new T.Vector3() },
    lampDirection: { value: new T.Vector3() },
    fire: { value: new T.Vector3() },
    fog: { value: 0 },
    mist: { value: new T.Color() },
    mineral: { value: null as T.DataTexture | null },
    shadeMap: { value: null as T.DataTexture | null },
    shadeFrame: { value: new T.Vector4() },
    redContact: { value: points.red },
    edContact: { value: points.ed },
  }
  const sun = scene.children.find((n) => n instanceof T.DirectionalLight)!
  const fill = scene.children.find((n) => n instanceof T.HemisphereLight)!
  const lamp = scene.children.find((n) => n instanceof T.SpotLight)!
  const fire = scene.children.find((n) => n instanceof T.PointLight)!
  const fog = scene.fog as T.FogExp2
  return {
    apply(parent: T.Object3D) {
      const replaced = new Map<T.MeshStandardMaterial, T.ShaderMaterial>()
      parent.traverse((o) => {
        if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshStandardMaterial)) return
        if (o.userData.shadows) {
          shadows = o.userData.shadows as ShadowMap
          uniforms.shadeMap.value = shadows.map
          uniforms.shadeFrame.value.copy(shadows.frame)
          uniforms.mineral.value = o.userData.mineral
        }
        const mat = o.material
        let lit = replaced.get(mat)
        if (!lit) {
          lit = new T.ShaderMaterial({
            uniforms: mat.map ? { ...uniforms, foliage: { value: mat.map } } : uniforms,
            vertexColors: true,
            side: mat.side,
            defines: mat.map
              ? { CUTOUT: 1 }
              : o.userData.rows
                ? { ROAD: 1 }
                : o.userData.ranges
                  ? { RANGES: 1 }
                  : mat.roughness < 0.6
                    ? { BODY: 1 }
                    : {},
            vertexShader: vertex,
            fragmentShader: fragment,
          })
          const map = mat.map
          if (map) lit.addEventListener('dispose', () => map.dispose())
          replaced.set(mat, lit)
        }
        o.material = lit
      })
      for (const m of replaced.keys()) m.dispose()
    },
    update() {
      uniforms.ambientSky.value.copy(fill.color).multiplyScalar(fill.intensity / Math.PI)
      uniforms.ambientSoil.value.copy(fill.groundColor).multiplyScalar(fill.intensity / Math.PI)
      uniforms.sunlight.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI)
      uniforms.sun.value.subVectors(sun.position, sun.target.position).normalize()
      shadows?.cast(uniforms.sun.value, sun.intensity / 3.2)
      uniforms.mist.value.copy(fog.color)
      uniforms.fog.value = fog.density
      if (lamp.visible) {
        uniforms.lamp.value.copy(lamp.position)
        uniforms.lampDirection.value.subVectors(lamp.target.position, lamp.position).normalize()
      } else uniforms.lamp.value.set(0, -1e3, 0)
      if (fire.visible) uniforms.fire.value.copy(fire.position)
      else uniforms.fire.value.set(0, -1e3, 0)
    },
    dispose() {
      shadows = undefined
      uniforms.mineral.value = null
      uniforms.shadeMap.value = null
    },
  }
}
