/**
 * The patterns that `building-materials.json` can name, drawn by the graphics card from a face's own metres. Nothing
 * here is a picture. Each pattern fades to its middle tone as its pieces get as small as the screen's pixels.
 */
export const materialPatterns = {
  /** One even colour. */
  plain: { code: 0, size: [1, 1] },
  /** Blocks or bricks in courses, each a little lighter or darker. */
  block: { code: 1, size: [0.4, 0.2] },
  /** Upright ribs, as in metal cladding and cast concrete. */
  ribs: { code: 2, size: [0.3, 1] },
  /** Ribs that lie level. */
  corrugated: { code: 3, size: [1, 0.2] },
  /** Sheets with a thin joint between them. */
  panels: { code: 4, size: [1.5, 1.2] },
  /** Boards that lie level, with grain. */
  boards: { code: 5, size: [3.6, 0.2] },
  /** Upright boards. */
  'boards-up': { code: 6, size: [0.2, 3.6] },
  /** Raised seams that run down a roof. */
  seams: { code: 7, size: [0.45, 1] },
  /** Stones of all shapes, with mortar between them. */
  stone: { code: 8, size: [0.45, 0.35] },
  gravel: { code: 9, size: [0.12, 0.12] },
  /** Cast concrete: wide joints and a cloudy face. */
  concrete: { code: 10, size: [2.4, 2.2] },
  stucco: { code: 11, size: [0.25, 0.25] },
  /** Panes between pale bars. */
  glazing: { code: 12, size: [1.2, 1.5] },
  /** Carpet tiles: no joint to see, each a little lighter or darker by how it was laid. */
  tiles: { code: 13, size: [0.6, 0.6] },
  /** Grass and low shrubs, in tufts. */
  planted: { code: 14, size: [0.09, 0.09] },
  /** Small pavers, each meeting the side of the next, as `groundTextures.ts` lays them on the ground. The size is half a paver. */
  herringbone: { code: 15, size: [0.1, 0.1] },
} as const satisfies Record<string, { code: number; size: readonly [number, number] }>
export type MaterialPattern = keyof typeof materialPatterns

/** `pattern(tint, place, look)` gives a face's colour. `look` is a row of `materialTable`. */
export const patternShader = `
  float hash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float cloud(vec2 p){
    vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  // 1 on a joint at each whole number, as wide as the pixel at least. Then none where the joints run together.
  float joint(float x,float wide,float pixel){
    float d=abs(fract(x-.5)-.5), w=max(wide,pixel*.5);
    return (1.-smoothstep(w-pixel*.5,w+pixel*.5,d))*(wide/w);
  }
  float seen(float pixel){ return 1.-smoothstep(.22,.6,pixel); }
  vec3 pattern(vec3 tint,vec2 place,vec4 look){
    vec2 p=place/look.yz, e=fwidth(p), pixel=e*look.yz;
    int kind=int(look.x+.5);
    if(kind==0) return tint;
    float su=seen(e.x), sv=seen(e.y), s=su*sv, tone=0.;
    if(kind==1||kind==5){
      float row=floor(p.y), shift=kind==1?.5*mod(row,2.):hash(vec2(row,7.));
      float u=p.x+shift;
      float each=hash(vec2(floor(u),row))-.5;
      tone=each*(kind==1?.13:.16)*s;
      tone-=(kind==1?.2:.3)*sv*joint(p.y,kind==1?.045:.05,e.y);
      tone-=(kind==1?.2:.25)*s*joint(u,kind==1?.022:.004,e.x);
      if(kind==5) tone+=(cloud(vec2(place.x*1.7+row*9.,place.y*38.))-.5)*.14*seen(pixel.y*38.);
    }else if(kind==6){
      float row=floor(p.x);
      tone=(hash(vec2(row,3.))-.5)*.16*su-.3*su*joint(p.x,.05,e.x);
      tone+=(cloud(vec2(place.x*38.,place.y*1.7+row*9.))-.5)*.14*seen(pixel.x*38.);
    }else if(kind==2||kind==3){
      float x=kind==2?p.x:p.y, w=kind==2?su:sv;
      tone=w*.11*sin(6.28318*x);
    }else if(kind==4){
      tone=(hash(floor(p))-.5)*.035*s-.2*(su*joint(p.x,.008,e.x)+sv*joint(p.y,.01,e.y));
    }else if(kind==7){
      float d=fract(p.x);
      tone=su*(.12*joint(p.x,.05,e.x)-.16*joint(p.x-.1,.05,e.x))+(d-.5)*.02*su;
    }else if(kind==8){
      if(s>0.){
        vec2 i=floor(p),f=fract(p); float near=9.,next=9.; vec2 cell=i;
        for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){
          vec2 g=vec2(x,y); vec2 c=g+.5+.38*(vec2(hash(i+g),hash(i+g+57.))*2.-1.)-f;
          float d=dot(c,c);
          if(d<near){next=near;near=d;cell=i+g;}else if(d<next)next=d;
        }
        float gap=sqrt(next)-sqrt(near);
        tone=s*((hash(cell+11.)-.5)*.42-.22*(1.-smoothstep(.05,.09+max(e.x,e.y),gap)));
      }
    }else if(kind==9){
      tone=s*(hash(floor(p))-.5)*.22+(cloud(place*.35)-.5)*.03;
    }else if(kind==10){
      tone=(cloud(place*vec2(.9,.6))-.5)*.08-.16*(su*joint(p.x,.006,e.x)+sv*joint(p.y,.007,e.y));
    }else if(kind==11){
      tone=s*(cloud(p*2.)-.5)*.09+(cloud(place*.5)-.5)*.05;
    }else if(kind==12){
      float bars=max(su*joint(p.x,.03,e.x),sv*joint(p.y,.025,e.y));
      tint*=1.+look.w*((hash(floor(p))-.5)*.16*s);
      return mix(tint,vec3(dot(tint,vec3(.35)))+.3,bars*.55*look.w);
    }else if(kind==13){
      tone=s*((hash(floor(p))-.5)*.05+(mod(floor(p.x)+floor(p.y),2.)-.5)*.025);
    }else if(kind==14){
      vec2 q=mat2(.8,.6,-.6,.8)*p;
      tone=s*((cloud(vec2(q.x*2.6,q.y*.8))-.5)*.3+(cloud(vec2(q.x*.7,q.y*2.2)+9.)-.5)*.2)+(cloud(place*1.1)-.5)*.14;
    }else if(kind==15){
      // Steps 0 and 1 are the halves of a paver that lies across, 2 and 3 of one that lies up.
      vec2 i=floor(p); float at=mod(i.x-i.y,4.), across=at<1.5?1.:0.;
      vec2 start=across>.5?vec2(i.x-at,i.y):vec2(i.x,i.y-(3.-at)), end=start+vec2(1.+across,2.-across);
      vec2 rim=min(p-start,end-p); float fine=max(e.x,e.y), w=max(.075,fine*.5);
      tone=s*((hash(start)-.5)*.1-.24*(1.-smoothstep(w-fine*.5,w+fine*.5,min(rim.x,rim.y)))*(.075/w));
      tone+=(cloud(place*.6)-.5)*.05;
    }
    return tint*(1.+tone*look.w);
  }`
