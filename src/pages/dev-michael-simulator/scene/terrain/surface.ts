import * as T from 'three'
import type { Contacts } from '../land'
import type { groundShadows } from './shadows'

export type ShadowMap = ReturnType<typeof groundShadows>

export const roadVertex = `
  attribute vec4 terrain;
  varying vec4 surface;
`

// Each vertex stores its signed distance from the trail centre, pavement
// or lawn, salt crust, and amount of loose aggregate (negative when wet).
// Track coordinates follow the actual bends of the playable mesh.
export const roadFragment = `
  varying vec4 surface;
  uniform vec4 redContact, edContact;
  uniform sampler2D shadeMap;
  uniform vec4 shadeFrame;
  float contact(vec2 worldXZ, vec4 mower) {
    vec2 p=worldXZ-mower.xy;
    if(dot(p,p)>34.)return 1.;
    mat2 local=mat2(mower.zw,-mower.w,mower.z);
    p=local*p;
    vec2 tyre=vec2(abs(p.x)-.39,abs(p.y+.037)-.55);
    vec2 shape=(p-vec2(0.,.1))*vec2(1.,.62);
    float ao=(.38+.62*smoothstep(.01,.88,dot(shape,shape)))*(.2+.8*smoothstep(.002,.059,dot(tyre,tyre)));
    #ifdef SIMPLE_SUN
      vec2 sunOffset=local*(-sun.xz/max(.43,sun.y));
      vec2 body=p-.37*sunOffset;
      body.y-=clamp(body.y,-.75,.74);
      vec2 rider=p-vec2(0.,.18);
      rider-=sunOffset*clamp(dot(rider,sunOffset)/max(.01,dot(sunOffset,sunOffset)),.21,1.44);
      float shadow=min(dot(body,body),dot(rider,rider)*1.9);
      ao*=1.-(1.-smoothstep(.12,.39,shadow))*min(.52,sunlight.r*.58);
    #endif
    return ao;
  }
  float dampness;
  // Brush too small to draw. Sparse dark specks up close, an even tone at
  // the skyline once the texture has averaged them out.
  float brushSpecks(vec2 p) {
    float speck=texture2D(mineral,p*.0083).g;
    float patchy=texture2D(mineral,mat2(.0011,.0008,-.0008,.0011)*p).r;
    return (1.-smoothstep(.29,.47,speck))*smoothstep(.28,.6,patchy);
  }
  vec3 brushTint(vec2 p) {
    float open=smoothstep(52.,95.,abs(surface.x))*(1.-surface.z)*(1.-abs(surface.y));
    return mix(vec3(1.),vec3(.5,.54,.46),open*.8*brushSpecks(p));
  }
  float materialDetail(vec2 p) {
    vec4 broad=texture2D(mineral,mat2(.052,.031,-.031,.052)*p);
    // Swap between two turned copies of the gravel in soft patches. One
    // tile repeats every 4.7 m, which showed as rows along a straight road.
    vec4 grain=mix(
      texture2D(mineral,p*.214),
      texture2D(mineral,mat2(.151,-.142,.142,.151)*p+vec2(.37,.61)),
      smoothstep(.42,.58,broad.r));
    float paving=max(0.,surface.y);
    float playa=surface.z;
    float loose=abs(surface.w);
    float dirt=1.-abs(surface.y);
    float offset=abs(surface.x)+.08*(grain.r-.5)+.18*(broad.r-.5);
    float wheel=offset-.686;
    vec4 track=texture2D(mineral,vec2(wheel*3.83+.5,p.y*.276));
    float rut=(1.-smoothstep(.086,.156,abs(wheel)))*dirt;
    float furrow=1.-smoothstep(.13,.34,abs(wheel));
    dampness=clamp(-surface.w*2.,0.,1.)*smoothstep(.52,.75,broad.r+furrow*.23+grain.r*.14);
    float rock=(grain.g-.48)*(.5+loose*1.5)+(broad.g-.48)*loose*2.1;
    float soil=(grain.r-.5)*.34+(broad.r-.5)*.42;
    float crust=(grain.b-.5)*1.21+(broad.b-.5)*.38;
    float detail=soil*(1.-.5*playa)+rock+playa*crust;
    detail=mix(detail,soil*.58+rock*.55+min(0.,broad.b-.44)*.14,paving);
    detail+=rut*((track.a-.55)*.95+(track.r-.53)*.4-.05);
    detail-=furrow*dirt*(.09-.26*(grain.r-.5));
    detail+=dirt*(1.-smoothstep(.018,.052,abs(abs(wheel)-.17)))*.083;
    float shade=texture2D(shadeMap,p*shadeFrame.xy+shadeFrame.zw).r;
    return max(.24,1.+detail-.25*dampness)*(shade*.8+.2)*contact(p,redContact)*contact(p,edContact);
  }
`

export function groundMaterial(contacts: Contacts, mineral: T.DataTexture, shadows: ShadowMap) {
  const surface = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 })
  surface.onBeforeCompile = (shader) => {
    shader.uniforms.redContact = { value: contacts.red }
    shader.uniforms.edContact = { value: contacts.ed }
    shader.uniforms.mineral = { value: mineral }
    shader.uniforms.shadeMap = { value: shadows.map }
    shader.uniforms.shadeFrame = { value: shadows.frame }
    shader.vertexShader =
      roadVertex +
      'varying vec3 world;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nworld = position; surface = terrain;',
      )
    shader.fragmentShader =
      'varying vec3 world; uniform sampler2D mineral;\n' +
      roadFragment +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb*=materialDetail(world.xz)*brushTint(world.xz);',
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor-=dampness*.66;')
  }
  return surface
}
