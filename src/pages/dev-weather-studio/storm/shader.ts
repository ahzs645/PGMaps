import { RADAR_OFFSET, RADAR_SCALE } from '../radar-volume/types'

export const vertex = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`

export const fragment = `#version 300 es
precision highp float;
precision highp sampler3D;
precision highp sampler2D;
precision highp int;
uniform sampler3D uCells;
uniform sampler2D uColor;
uniform sampler2D uMap, uTerrain, uPeaks;
uniform int uSpan;
uniform bool uRelief;
uniform vec2 uElevation;
uniform sampler3D uNoise;
uniform vec3 uSize, uEye, uRight, uUp, uForward, uMin, uMax;
uniform vec2 uBuffer, uViewport, uCenter;
uniform float uFocus, uThreshold, uDensity, uLimit, uGrid, uFlight;
uniform bool uLight, uClouds, uSatellite, uHumidity, uPaired, uTops;
out vec4 result;

// Pixel-stable jitter breaks up banding without moving the storm.
float jitter(vec2 xy) {
  return fract(52.982 * fract(dot(xy, vec2(.06711056, .00583715))));
}

// Terrain is sampled at DEM cell centres. Along a ray, the height within
// each bilinear patch is quadratic. Use the first intersection, including
// grazes where both endpoints of the step are above ground. Fractions are
// local to the patch segment for stable arithmetic on long flight rays.
float patchHit(ivec2 cell, ivec2 size, vec3 p, vec3 delta) {
  ivec2 nw = max(cell - 1, ivec2(0)), se = min(cell, size - 1);
  float h = texelFetch(uTerrain,nw,0).r;
  float dx = texelFetch(uTerrain,ivec2(se.x,nw.y),0).r - h;
  float dy = texelFetch(uTerrain,ivec2(nw.x,se.y),0).r - h;
  float bend = texelFetch(uTerrain,se,0).r - h - dx - dy;
  float c = p.z - h - dx*p.x - dy*p.y - bend*p.x*p.y;
  if (c <= 0.) return 0.;
  float b = delta.z - (dx + bend*p.y)*delta.x - (dy + bend*p.x)*delta.y;
  float a = -bend*delta.x*delta.y;
  float d = b*b - 4.*a*c;
  if (a+b+c > 0. && !(a>0. && b<0. && b>-2.*a && d>=0.)) return -1.;
  float root = sqrt(max(0.,d));
  return clamp(b<0. ? 2.*c/(root-b) : (-b-root)/(2.*a), 0., 1.);
}

// Distances to the next east/west and north/south cell walls.
vec2 crossings(ivec2 cell, ivec2 edge, vec2 origin, vec2 rate) {
  vec2 dt = (vec2(cell+edge)-origin) / rate;
  return mix(dt, vec2(1.e20), lessThan(abs(rate), vec2(1.e-12)));
}

// Trace outside the weather clip box as well, including valleys below the
// lowest radar layer. Skip entire tiles when their maximum elevation cannot
// intersect the ray. Using the same index as picking prevents a narrow
// ridge being skipped on a near-horizontal pass.
float terrainHit(vec3 eye,vec3 ray,vec3 inv) {
  vec3 low = (vec3(0.,0.,uElevation.x-.0002)-eye)*inv;
  vec3 high = (vec3(1.,1.,uElevation.y+.0002)-eye)*inv;
  vec3 a=min(low,high),b=max(low,high);
  float t=max(0.,max(max(a.x,a.y),a.z)), endAt=min(min(b.x,b.y),b.z);
  if (t>endAt) return -1.;

  ivec2 size = textureSize(uTerrain,0);
  vec2 origin = vec2(eye.x,1.-eye.y)*vec2(size)+.5;
  vec2 rate = vec2(ray.x,-ray.y)*vec2(size);
  ivec2 edge = ivec2(greaterThanEqual(rate,vec2(0.)));
  ivec2 stride = 2*edge-1;
  ivec2 tileCount = textureSize(uPeaks,0);
  ivec2 tile = clamp(ivec2(floor((origin+rate*t)/float(uSpan))),ivec2(0),tileCount-1);

  // A straight line crosses at most columns + rows distinct tiles.
  for (int k=0; k<tileCount.x+tileCount.y; ++k) {
    vec2 wall = crossings(tile,edge,origin/float(uSpan),rate/float(uSpan));
    float stopAt = max(t,min(endAt,min(wall.x,wall.y)));
    float bottom = eye.z + ray.z*(ray.z<0.?stopAt:t);
    if (bottom<=texelFetch(uPeaks,tile,0).r+1.e-6) {
      ivec2 first = tile*uSpan, last = min(size,first+uSpan-1);
      ivec2 cell = clamp(ivec2(floor(origin+rate*t)),first,last);
      for (int j=0; j<2*uSpan; ++j) {
        vec2 side = crossings(cell,edge,origin,rate);
        float nextAt = max(t,min(stopAt,min(side.x,side.y)));
        vec3 p = vec3(clamp(origin+t*rate-vec2(cell),0.,1.),eye.z+t*ray.z);
        float hit = patchHit(cell,size,p,(nextAt-t)*vec3(rate,ray.z));
        if (hit>=0.) return t+(nextAt-t)*hit;
        if (nextAt>=stopAt) break;
        cell += stride*ivec2(lessThanEqual(side,vec2(nextAt)));
        t=nextAt;
      }
    }
    if (stopAt>=endAt) break;
    tile += stride*ivec2(lessThanEqual(wall,vec2(stopAt)));
    t=stopAt;
  }
  return -1.;
}

vec3 ground(vec2 uv) {
  vec2 xy = uv * uSize.xy / max(0.1, uGrid);
  vec2 delta = abs(fract(xy - .5) - .5) / max(vec2(.0001), fwidth(xy));
  float grid = uGrid > 0. ? 1. - smoothstep(.05, .85, min(delta.x, delta.y)) : 0.;
  vec3 map = texture(uMap, vec2(uv.x, 1. - uv.y)).rgb;
  float light = uSatellite ? .86 : textureLod(uCells, vec3(uv, 0.), 0.).b;
  if (uLight) return map * (.7 + .3 * light) - vec3(.30, .26, .22) * grid * .5;
  vec3 albedo = mix(map, vec3(.054, .132, .171), .34);
  return albedo * (.32 + .54 * light) + vec3(.28, .57, .66) * grid * .31;
}

void main() {
  vec2 screen = gl_FragCoord.xy / uBuffer * uViewport;
  vec2 pos = (screen - uCenter) / uFocus;
  vec3 ray = normalize(uForward + pos.x * uRight + pos.y * uUp) / uSize;
  vec3 eye = uEye / uSize;
  vec3 parallel = mix(vec3(1e-8),vec3(-1e-8),greaterThanEqual(eye,vec3(1.)));
  vec3 inv = 1. / mix(ray, parallel, lessThan(abs(ray), vec3(1e-8)));
  vec3 t0 = (uMin - eye) * inv;
  vec3 t1 = (uMax - eye) * inv;
  vec3 tmin = min(t0, t1), tmax = max(t0, t1);
  float entry = max(0., max(max(tmin.x, tmin.y), tmin.z));
  float exitDist = min(min(tmax.x, tmax.y), tmax.z);

  float glow = exp(-3.8 * length(pos * vec2(.82, 1.) + vec2(.012, .04)));
  vec3 sky = uLight ? mix(vec3(.62, .76, .88), vec3(.79, .88, .95), glow)
                    : mix(vec3(.018, .043, .083), vec3(.068, .140, .21), glow);
  vec3 haze = uLight ? vec3(.80, .88, .94) : vec3(.54, .7, .83);
  if (uFlight > 0.) {
    float horizon = ray.z * uSize.z;
    vec3 air = mix(haze, uLight ? vec3(.36, .58, .82) : vec3(.035, .12, .26),
      1. - exp(-3.6 * max(horizon, 0.)));
    air = mix(air, uLight ? vec3(.62, .72, .80) : vec3(.06, .11, .17), smoothstep(.0, .22, -horizon));
    sky = mix(sky, air, uFlight);
  }
  float floorAt = uRelief ? terrainHit(eye,ray,inv) : (ray.z<0.? -eye.z*inv.z : -1.);
  vec2 uv = eye.xy + floorAt * ray.xy;
  if (floorAt >= 0. && all(greaterThanEqual(uv, vec2(-.00001))) && all(lessThanEqual(uv, vec2(1.00001)))) {
    exitDist = min(exitDist,floorAt);
    vec3 terrain = ground(uv);
    float mist = clamp(length((uv - eye.xy) * uSize.xy) / length(uSize.xy), 0., 1.);
    sky = mix(terrain, haze, uFlight * mist * .78);
  }

  vec4 accum = vec4(0.);
  if (entry < exitDist) {
    vec3 span = (exitDist - entry) * ray;
    float count = clamp(ceil(1.5 * length(span * vec3(textureSize(uCells, 0)))), 4., uLimit);
    vec3 stepRay = span / count;
    float stepLength = length(stepRay * vec3(1., 1., .48)) * uDensity;
    float voxelLength = length(stepRay * vec3(textureSize(uCells, 0))) * uDensity;
    vec3 first = eye + entry * ray + stepRay * jitter(gl_FragCoord.xy);
    for(int i = 0; i < 240; ++i) {
      if (float(i) >= count || accum.a > .992) break;
      vec3 coord = first + float(i) * stepRay;
      vec4 cell = textureLod(uCells, coord, 0.);
      if (uSatellite) {
        if (cell.a < .015) continue;
        float km = clamp(cell.r / cell.a, 0., 1.);
        vec3 top = uClouds ? mix(vec3(.42,.54,.7),vec3(1.,.99,.96),sqrt(km))
          : textureLod(uColor, vec2((255. * km + .5) / 256., .5), 0.).rgb;
        float illumination = clamp(cell.b / cell.a, 0., 1.);
        top *= uClouds ? mix(vec3(.41,.49,.63),vec3(1.13,1.11,1.06),illumination)
                       : vec3(.87 + .17 * illumination);
        float alpha = 1. - exp(-2.9 * cell.a * voxelLength);
        accum += (1. - accum.a) * vec4(top, 1.) * alpha;
        continue;
      }
      if (uPaired) {
        if (uTops && cell.a > .005) {
          // A translucent ice-coloured sheet is captured in the same depth
          // order as the radar, without creating any sub-cloud reflectivity.
          vec3 tint = mix(vec3(.49,.80,.98),vec3(.95,.99,1.),coord.z);
          float alpha = 1. - exp(-.34 * cell.a * voxelLength);
          accum += (1. - accum.a) * vec4(tint,1.) * alpha;
        }
        cell.a = 0.;
      }
      float code = 255. * cell.r / max(cell.g, .0001);
      if (uHumidity) {
        if (cell.g <= .5) continue;
        float rh = (code - 2.) * .5;
        if (rh < uThreshold) {
          ivec3 grid = textureSize(uCells,0);
          ivec3 index = clamp(ivec3(coord * vec3(grid)), ivec3(0), grid - ivec3(1));
          code = texelFetch(uCells, index, 0).r * 255.;
          rh = (code - 2.) * .5;
          if (rh < uThreshold) continue;
        }
        float density = 4. + 26. * smoothstep(uThreshold - 1., 100., rh);
        vec3 hue = textureLod(uColor, vec2((code + .5) / 256., .5), 0.).rgb;
        vec3 color = uClouds ? mix(vec3(.23,.33,.46),vec3(.96,.98,1.),cell.b)
                             : hue * (.75 + .65 * cell.b) + .075 * cell.b;
        float alpha = 1. - exp(-density * stepLength);
        accum += (1. - accum.a) * vec4(color,1.) * alpha;
        continue;
      }
      float dbz = (code - ${RADAR_OFFSET.toFixed(1)}) / ${RADAR_SCALE.toFixed(1)};
      bool echo = cell.g > .5 && dbz >= uThreshold;
      // A local maximum may occupy only one gate. Interpolation alone can
      // drop that entire core just below a high user-selected cutoff.
      if (!echo && uThreshold > 40. && cell.g > .5 && dbz > uThreshold - 12.) {
        ivec3 grid = textureSize(uCells,0);
        ivec3 index = clamp(ivec3(coord * vec3(grid)), ivec3(0), grid - ivec3(1));
        code = texelFetch(uCells, index, 0).r * 255.;
        dbz = (code - ${RADAR_OFFSET.toFixed(1)}) / ${RADAR_SCALE.toFixed(1)};
        echo = dbz >= uThreshold;
      }
      if (!echo && cell.a < .02) continue;
      float strength = echo ? clamp((dbz - min(uThreshold, 20.) + 1.5) / 32., 0., 1.) : 0.;
      float density = echo ? .47 + strength * strength * strength * 34. : 0.;
      vec3 color;
      if (uClouds) {
        // Texture and sunlight are illustrative. Reflectivity never uses this noise.
        float vapor = textureLod(uNoise, coord * vec3(1.8, 1.8, 1.), 0.).r;
        vapor = mix(vapor, textureLod(uNoise, coord * vec3(5., 5., 3.), 0.).r, .32);
        density = max(density, cell.a * cell.a * 13.) * smoothstep(.05, .66, vapor);
        vec3 ambient = mix(vec3(.117, .185, .30), vec3(.42, .54, .68), coord.z);
        color = ambient + vec3(.91, .83, .70) * cell.b * (.7 + .42 * vapor);
      } else {
        color = textureLod(uColor, vec2((code + .5) / 256., .5), 0.).rgb;
        color = pow(color, vec3(1.35)) * (.71 + .49 * cell.b + .18 * strength);
      }
      float alpha = 1. - exp(-density * stepLength);
      accum += (1. - accum.a) * vec4(color, 1.) * alpha;
    }
  }
  result = vec4(accum.rgb + (1. - accum.a) * sky, 1.);
}`
