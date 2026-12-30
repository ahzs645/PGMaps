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
  float materialDetail(vec2 p) {
    vec4 grain=texture2D(mineral,p*.214);
    vec4 broad=texture2D(mineral,mat2(.052,.031,-.031,.052)*p);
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
    float rock=(grain.g-.48)*(.44+loose*.99)+(broad.g-.48)*loose*.64;
    float soil=(grain.r-.5)*.34+(broad.r-.5)*.42;
    float crust=(grain.b-.5)*1.21+(broad.b-.5)*.38;
    float detail=soil*(1.-.5*playa)+rock+playa*crust;
    detail=mix(detail,soil*.58+rock*.55+min(0.,broad.b-.44)*.14,paving);
    detail+=rut*((track.a-.55)*1.56+(track.r-.53)*.53-.12);
    detail-=furrow*dirt*(.17-.26*(grain.r-.5));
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
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=materialDetail(world.xz);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor-=dampness*.66;')
  }
  return surface
}
