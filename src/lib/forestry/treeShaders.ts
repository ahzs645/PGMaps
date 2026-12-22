// The same threshold on both passes makes mesh and silhouette coverage complementary.
export const pixelNoise = 'fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))'
/** A shader with optional parts compiled in. Without any, the source as it stands. */
export function define(source: string, names: readonly string[]) {
  return names.reduce((text, name) => text.replace('#version 300 es', `#version 300 es\n#define ${name}`), source)
}

export const crownShader = `
#ifdef CROWN_PROFILE
layout(location=7) in vec4 reachA;
layout(location=8) in vec4 reachB;
// Mercator points south. The survey indexes counterclockwise from east.
float sectorOf(vec2 xy) {
  return length(xy) < 1e-6 ? 0. : atan(-xy.y,xy.x)*1.273239545+8.;
}
float sector(vec4 a, vec4 b, int i) {
  return (i&4)==0 ? a[i&3] : b[i&3];
}
float radial(vec4 a, vec4 b, float angle) {
  int i=int(floor(angle));
  return mix(sector(a,b,i),sector(a,b,i+1),fract(angle));
}
#endif
`

export const branchVertex = `#version 300 es
${crownShader}
#ifdef CROWN_PROFILE
layout(location=9) in vec4 lowA;
layout(location=10) in vec4 lowB;
layout(location=11) in vec4 midA;
layout(location=12) in vec4 midB;
layout(location=13) in vec4 topA;
layout(location=14) in vec4 topB;
#endif
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 color;
layout(location=3) in vec3 leaf;
layout(location=4) in vec3 base;
layout(location=5) in vec4 instance;
layout(location=6) in float coverage;
uniform mat4 matrix;
uniform float unit;
out vec3 tint;
out vec3 facing;
out vec3 tex;
out vec3 local;
flat out float fraction;
void main(){
  // TreeGen is Y up. Our Mercator frame uses east, south and elevation.
  mat2 spin=mat2(instance.z,instance.w,-instance.w,instance.z);
  vec2 xy=spin*position.xz*instance.x;
#ifdef CROWN_PROFILE
  float a=sectorOf(xy);
  float band=clamp((position.y-.375)*4.,0.,2.);
  vec4 rowA=mix(mix(lowA,midA,min(1.,band)),topA,max(0.,band-1.));
  vec4 rowB=mix(mix(lowB,midB,min(1.,band)),topB,max(0.,band-1.));
  // Bend outward branch tips towards the better supported neighbouring sector.
  float tip=smoothstep(.035,.16,length(position.xz));
  float turn=.3*tip*(radial(rowA,rowB,a+.75)-radial(rowA,rowB,a-.75));
  mat2 bend=mat2(cos(turn),-sin(turn),sin(turn),cos(turn));
  a+=turn*1.273239545;
  xy=bend*xy*mix(1.,radial(reachA,reachB,a)*radial(rowA,rowB,a),tip);
  spin=bend*spin;
#endif
  local=vec3(xy,position.y*instance.y);
  facing=vec3(spin*normal.xz,normal.y);
  gl_Position=matrix*vec4(base+local*unit,1.);
  tint=color*(1.05+.09*instance.w);
  tex=leaf;
  fraction=coverage;
}`

export const branchFragment = `#version 300 es
precision highp float;
in vec3 tint;
in vec3 facing;
in vec3 tex;
in vec3 local;
flat in float fraction;
uniform sampler2D foliage;
out vec4 frag;
float hash(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 a=floor(p), b=fract(p);
 b=b*b*(3.-2.*b);
 return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);
}
void main(){
 if(${pixelNoise}>=fraction)discard;
 vec3 n=normalize(facing);
 float sun=dot(n,normalize(vec3(.72,.33,.61)));
 float light;
 if(tex.z>.5){
   if(texture(foliage,tex.xy).r<.31)discard;
   light=.68+abs(sun)*.94+n.z*.15;
 }else{
   vec2 grain=vec2(atan(local.x,local.y)*9.,local.z*4.);
   float m=noise(grain*vec2(2.1,1.25)+noise(grain*.47)*1.3);
   float fine=noise(grain*vec2(5.,6.));
   light=(.42+.69*smoothstep(.12,.54,m)+.5*fine)*(.72+max(0.,sun)*1.5);
 }
 frag=vec4(tint*sqrt(light*(.68+.32*smoothstep(0.,4.,local.z))),1.);
}`

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Tree shader failed to compile: ${log}`)
  }
  return shader
}

export function link(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram {
  const program = gl.createProgram()!
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource)
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'link failed')
  }
  return program
}
