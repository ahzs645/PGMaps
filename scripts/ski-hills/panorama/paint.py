"""Paints one hill's picture and writes where its runs and lifts fall on it."""
import json, math, sys, time
import numpy as np
from PIL import Image, ImageDraw
from ground import Hill, Raster, blur, OUT
from view import choose, slices, silhouette, seen, every
SS=2
rgb=lambda h:np.array([int(h[i:i+2],16) for i in (1,3,5)],np.float32)
STYLES={
 'painted':dict(lit='#fffdf6',snow='#eef5fb',shade='#7fa6d6',deep='#4a76b4',floor='#5f8a92',far='#8fb2d8',farlit='#f4f8fd',haze='#a9c8e6',sky=['#2f78bd','#8fc3ea','#dcedf8'],
   trees=[('#1c4a44','#3f7a5e','#0f2f3a'),('#21544a','#4c8a66','#12343e'),('#184038','#35705a','#0d2a36')],snowy=.55,brush=.10,treeshade=.55,clouds=.8),
 'graphic':dict(lit='#ffffff',snow='#f3f6f8',shade='#c3d3e2',deep='#9db6cd',floor='#bcd0c6',far='#c9d8e4',farlit='#ffffff',haze='#dde8f0',sky=['#cfe3f1','#e2eef6','#f3f8fb'],
   trees=[('#7fa596','#93b6a7','#668c80'),('#8aae9f','#9dbfb0','#6f9488')],snowy=0,brush=0,treeshade=.22,clouds=0)}
def noise(shape,cell,rng):
    h,w=int(shape[0]/cell)+3,int(shape[1]/cell)+3
    a=Image.fromarray(rng.random((h,w)).astype(np.float32)).resize((int(w*cell),int(h*cell)),Image.BICUBIC); return np.asarray(a)[:shape[0],:shape[1]]
def fbm(shape,cell,rng,n=5):
    return sum(noise(shape,max(cell/2**i,1.5),rng)*.5**i for i in range(n))/sum(.5**i for i in range(n))
def conifer(tall,colors,rng,snowy):
    """One tree, drawn large and scaled down: boughs in tiers, lit from the left, some with snow on them."""
    H=160; w=int(H*.52); im=Image.new('RGBA',(w,H)); d=ImageDraw.Draw(im); mid,lit,dark=[tuple(int(c) for c in rgb(c)) for c in colors]; cx=w/2
    d.rectangle([cx-3,H*.86,cx+3,H-1],fill=(66,52,50,255)); n=rng.integers(8,11); lean=rng.uniform(-3,3)
    for i in range(n,-1,-1):
        t=i/n; y=H*(.02+.80*t); r=w*.5*(.10+.88*t**.85)*rng.uniform(.86,1.06); drop=H*(.13+.05*t); x=cx+lean*(1-t)
        L=[(x,y-H*.03)]; k=5
        for j in range(k+1):
            q=-1+2*j/k; L.append((x+q*r,y+drop*(.55+.45*abs(q))+rng.uniform(-3,3))); 
            if j<k: L.append((x+(q+1/k)*r,y+drop*.62+rng.uniform(-2,2)))
        d.polygon(L,fill=mid+(255,))
        d.polygon([(x,y),(x+r*.98,y+drop),(x+r*.45,y+drop*.7),(x+r*.1,y+drop*.95)],fill=dark+(255,))
        d.polygon([(x,y),(x-r*.9,y+drop*.95),(x-r*.35,y+drop*.62)],fill=lit+(255,))
        if snowy and rng.random()<.35+snowy*.6:
            d.polygon([(x,y-2),(x-r*.85,y+drop*.86),(x-r*.5,y+drop*.62),(x-r*.1,y+drop*.45)],fill=(236,244,251,255))
            if rng.random()<.4: d.polygon([(x+r*.2,y+drop*.4),(x+r*.8,y+drop*.86),(x+r*.4,y+drop*.62)],fill=(176,203,232,255))
    return im.resize((max(3,round(w*tall/H)),max(4,round(tall))),Image.LANCZOS)
def fit(v,lines,W,Hmax):
    """Pixels to a metre and the picture's height: the hill fills the width, or the height when it is narrow."""
    x=np.concatenate([l[0] for l in lines]); y=np.concatenate([l[1] for l in lines])
    k=min(W*.86/np.ptp(x),Hmax/np.ptp(y)); H=int(np.clip(np.ptp(y)*k*1.42,Hmax*1.1,Hmax*1.43)); 
    return k,(x.min()+x.max())/2,H,y.min(),y.max()
def horizon(v,runs):
    x=np.concatenate([v.project(*a.T)[0] for *_,a in runs]); xs=np.linspace(x.min(),x.max(),500); ss=slices(v,500,2,v.L)[:-2]; return xs,ss,silhouette(v,xs,ss)[1],v.h.extent*.004
def paint(name,style='painted',out=OUT,only=None,W=2400,Hmax=1130):
    st=STYLES[style]; T=time.time(); h=Hill(name,only); v,info=choose(h); rng=np.random.default_rng(7); tm={'load+view':time.time()-T}; T=time.time()
    runs=[(r,p,every(h.local(p['line']),h.extent/500)) for r in h.d['runs'] for p in r['parts']]
    lifts=[(l,every(h.local(l['line']),h.extent/500)) for l in h.d['lifts']]
    fence=every(h.local(h.d['boundary']),h.extent/500)
    P=lambda a:v.project(*a.T)
    k,cx,H,y0,y1=fit(v,[P(a) for *_,a in runs]+[P(a) for _,a in lifts],W,Hmax)
    foot=H*.90; coarse=horizon(v,runs); vis=[(*P(a)[:2],seen(v,*P(a),*coarse)) for *_,a in runs]
    # The painter's licence: more page where the runs are crowded, less where there are only woods. Each way on its own, so
    # what hides what does not change.
    def warp(vals,k,at,page0,down):
        lo,hi=vals.min(),vals.max(); span=hi-lo; g=np.linspace(lo-6*span,hi+30*span,72001); dx=g[1]-g[0]; den=np.histogram(vals,np.r_[g-dx/2,g[-1]+dx/2])[0].astype(np.float32)[None]
        den=blur(np.repeat(den,3,0),span*.055/dx)[1]; r=(den/den[(g>=lo)&(g<=hi)].mean()+.25)**.42; r=np.clip(r,.62,1.7); r=blur(np.repeat(r[None],3,0),span*.03/dx)[1]
        r[g<lo-.12*span]=r[np.searchsorted(g,lo-.12*span)]; r[g>hi+.12*span]=r[np.searchsorted(g,hi+.12*span)]
        inside=(g>=lo)&(g<=hi); r/=r[inside].mean(); G=np.concatenate([[0],np.cumsum((r[1:]+r[:-1])/2*dx)])*k; G-=np.interp(at,g,G)
        return g,(page0-G if down else page0+G)
    vx,vy=[np.concatenate([q[c][q[2]] for q in vis]) for c in (0,1)]
    gx,Gx=warp(vx,k,cx,W/2,False); Gx+=W/2-(np.interp(vx.min(),gx,Gx)+np.interp(vx.max(),gx,Gx))/2; gy,Gy=warp(vy,k,y0,foot,True)
    px=lambda x:np.interp(x,gx,Gx); top_y=lambda y:np.interp(y,gy,Gy)
    # Far slope so the plain ends a little under the summit: the ranges then stand up behind it, and the summit over them.
    w,hh=W*SS,H*SS; xs=np.interp((np.arange(w)+.5)/SS,Gx,gx); ss=slices(v,2600,1300); y,top=silhouette(v,xs,ss)
    rows=np.interp((np.arange(hh)+.5)/SS,Gy[::-1],gy[::-1])
    idx=np.empty((hh,w),np.int32); order=rows[::-1]
    for c in range(w): idx[::-1,c]=np.searchsorted(top[:,c],order)
    sky=idx>=len(ss); i=np.clip(idx,1,len(ss)-1); col=np.arange(w)[None,:]
    a,b=y[i-1,col],y[i,col]; f=np.where(top[i-1,col]==a,(rows[:,None]-a)/np.maximum(b-a,1e-6),1).clip(0,1); s=(ss[i-1]*(1-f)+ss[i]*f).astype(np.float32); del f,a,b
    u=xs[None,:].astype(np.float32)/v.P(s); e,n=v.en(s,u); e=e.astype(np.float32); n=n.astype(np.float32); z=h.height(e,n); tm['ground']=time.time()-T; T=time.time()
    # Light: from the upper left of the page, on ground smoothed as a brush would.
    def slope(r,soft):
        a=blur(r.a,soft/r.d); gy,gx=np.gradient(a,r.d); return Raster(gx,r.w,r.n,r.d),Raster(-gy,r.w,r.n,r.d)
    near=[slope(h.near,h.extent*q) for q in (.012,.003)]; far=slope(h.land,60); fk=h.near.inside(e,n,h.extent*.12)
    def light(g):
        gx=g[0].at(e,n)*fk+far[0].at(e,n)*(1-fk); gy=g[1].at(e,n)*fk+far[1].at(e,n)*(1-fk)
        E=v.E*1.5; across=(gx*v.r[0]+gy*v.r[1])*E; away=(gx*v.f[0]+gy*v.f[1])*E
        L=np.array([-.72,-.25,.64]); L/=np.linalg.norm(L); m=np.sqrt(1+across**2+away**2); return (-across*L[0]-away*L[1]+L[2])/m,away
    big,away=light(near[0]); fine,_=light(near[1]); lit=big*.62+fine*.38
    q=np.quantile(lit[(~sky)&(s<v.L*1.2)],[.03,.5,.97]); q=[min(q[0],q[1]-.22),q[1],max(q[2],q[1]+.13)]; lit=np.interp(lit,q,[.08,.66,1]).astype(np.float32)
    if st['brush']:
        str_=np.asarray(Image.fromarray(rng.random((hh//14,w//3)).astype(np.float32)).resize((w,hh),Image.BICUBIC)); lit=(lit+(str_-.5)*st['brush']*2+(fbm((hh,w),90,rng)-.5)*.35).clip(0,1)
    else: lit=np.round(lit*4)/4
    wood=h.woods(e,n,z)
    # Run and lift cuts are kept clear in the woods, at least as wide as a line needs on the page.
    d=max(h.extent/1200,1.); R=h.extent*.75; m=Image.new('L',(int(2*R/d),)*2); dr=ImageDraw.Draw(m)
    def cut(a,wide): dr.line([((x+R)/d,(R-y_)/d) for x,y_ in a[:,:2]],fill=255,width=max(1,round(wide/d)),joint='curve')
    clear=max(26,17/k)
    for r in h.every:
        for p in r['parts']: cut(h.local(p['line']),clear*(.55 if r['gladed'] else 1))
    for l,a in lifts: cut(a,clear*.6)
    cuts=Raster(blur(np.asarray(m,np.float32)/255,1.5),-R,R,d); wood=wood*(1-cuts.at(e,n)*cuts.inside(e,n,50))
    c_=lambda key:rgb(st[key]); mix=lambda a,b,t:a+(b-a)*t[...,None].astype(np.float32)
    img=mix(c_('deep'),c_('shade'),(lit*3).clip(0,1)); img=mix(img,c_('snow'),(lit*2.6-.75).clip(0,1)); img=mix(img,c_('lit'),(lit*3-2).clip(0,1))
    img=mix(img,mix(c_('floor')*.72,c_('floor'),lit),(wood*1.7-.75).clip(0,.62))
    ground=~sky; shade=Image.new('L',(w,hh)); sd=ImageDraw.Draw(shade); tm['light']=time.time()-T; T=time.time()
    # Trees: as many to the page's square inch wherever the woods are closed, however steep or far.
    TH=np.clip(18*k*.55,25 if not only else 20,64)*SS; space=TH/(k*SS)*.27; far_s=v.L*3.2
    us=np.abs(xs).max()*(1+far_s/v.D)*1.02; nu=int(2*us/space); G=[]
    for lo,hi,step in ((-.5*v.L,v.L*1.2,1.),(v.L*1.2,far_s,1.9)):
        sp=space*step; gs,gu=np.meshgrid(np.arange(lo,hi,sp),np.arange(-us,us,sp),indexing='ij'); gs=gs+rng.uniform(-.5,.5,gs.shape)*sp; gu=gu+rng.uniform(-.5,.5,gu.shape)*sp; G.append((gs.ravel(),gu.ravel(),np.full(gs.size,sp)))
    gs,gu,sp=[np.concatenate(q) for q in zip(*G)]; keep=np.abs(px(gu*v.P(gs))-W/2)<W/2+30; gs,gu,sp=gs[keep],gu[keep],sp[keep]
    ge,gn=v.en(gs,gu); gz=h.height(ge,gn); x,yy=v.xy(gs,gu,gz); eps=space*.5
    ya=v.xy(gs+eps,gu,h.height(*v.en(gs+eps,gu)))[1]; area=np.abs(top_y(ya)-top_y(yy))/eps*np.abs(px(x+eps)-px(x))/eps*v.P(gs)*SS*SS
    size=TH*(v.P(gs)/v.P(v.L*.35))**1.1*rng.uniform(.62,1.28,gs.size)
    cov=h.woods(ge,gn,gz)*(1-np.clip(cuts.at(ge,gn)*1.6,0,1)*(cuts.inside(ge,gn,50)>0)); 
    want=np.clip(cov*1.3-.22,0,1)**1.2/(size*size*.30*.42); take=rng.random(gs.size)<want*area*sp*sp
    gs,x,yy,size=[q[take] for q in (gs,x,yy,size)]; X=px(x)*SS; Y=top_y(yy)*SS
    ci=np.clip(X.astype(int),0,w-1); si=np.clip(np.searchsorted(ss,gs)-3,0,len(ss)-1); lid=top_y(top[si,ci])*SS   # the nearest ridge in front, on the page
    ok=(Y-size<lid-2)&(Y>-5)&(Y-size<hh); 
    # No tree stands in front of a run or a lift that can be seen.
    lm=Image.new('L',(w,hh)); ld=ImageDraw.Draw(lm); scene={'runs':[],'lifts':[]}
    def seenline(a):
        X_,Y_,S_=P(a); return px(X_),top_y(Y_),seen(v,X_,Y_,S_,xs,ss,top,h.extent*.004)
    for r,p,a in runs:
        X_,Y_,o=seenline(a); scene['runs'].append(dict(id=r['id'],name=r['name'],rating=p['rating'],gladed=r['gladed'],xy=np.round(np.column_stack([X_,Y_]),1).tolist(),seen=o.astype(int).tolist(),m=r['lengthM'],drop=r['dropM']))
        ld.line([(q[0]*SS,q[1]*SS) for q in zip(X_[o],Y_[o])],fill=255,width=9*SS)
    for l,a in lifts:
        X_,Y_,o=seenline(a); X_=np.linspace(X_[0],X_[-1],len(X_)); Y_=np.linspace(Y_[0],Y_[-1],len(Y_)); scene['lifts'].append(dict(id=l['id'],name=l['name'],kind=l['kind'],runs=l['runs'],m=l['lengthM'],drop=l['topM']-l['bottomM'],xy=np.round(np.column_stack([X_,Y_]),1).tolist(),seen=o.astype(int).tolist()))
        ld.line([(q[0]*SS,q[1]*SS) for q in zip(X_[o],Y_[o])],fill=255,width=7*SS)
    lm=np.asarray(lm); 
    for q in (.3,.6,.85): ok&=lm[np.clip((Y-size*q).astype(int),0,hh-1),ci]==0
    glow=lit[np.clip(Y.astype(int),0,hh-1),ci]; ordr=np.argsort(-gs[ok],kind='stable'); X,Y,size,lid,gs,glow=[q[ok][ordr] for q in (X,Y,size,lid,gs,glow)]; glow=np.clip((glow+rng.uniform(-.12,.12,glow.size))*5,0,4).astype(int)
    lx,ly=.95,.28
    for X_,Y_,s_,l_ in zip(X,Y,size,lid):
        if Y_<l_+3: sd.polygon([(X_-s_*.12,Y_-1),(X_+s_*lx,Y_+s_*ly-1),(X_+s_*.16,Y_+s_*.07)],fill=255)
    sh=blur(np.asarray(shade,np.float32)/255,1.2*SS); img=mix(img,c_('deep')*.55+c_('shade')*.45,sh*st['treeshade'])
    # Air: everything further off goes to the colour of the horizon.
    away=np.clip(s-v.L*1.05,0,None); air=1-np.exp(-away/(v.D*2.6)); farc=mix(c_('far'),c_('farlit'),(lit*1.5-.25).clip(0,1)); img=mix(img,farc,np.clip(away/(v.L*3),0,1)*.85); img=mix(img,c_('haze'),(air*.72).clip(0,.8))
    t=np.linspace(0,1,hh)[:,None]; bot=max(.15,(sky.mean(1)>.02).nonzero()[0].max()/hh); t=np.clip(t/bot,0,1); S=[rgb(q) for q in st['sky']]
    skyc=np.where(t[...,None]<.6,S[0]+(S[1]-S[0])*(t/.6)[...,None],S[1]+(S[2]-S[1])*((t-.6)/.4)[...,None]).astype(np.float32)*np.ones((1,w,1),np.float32)
    if st['clouds']:
        cl=np.asarray(Image.fromarray(fbm((hh//2,w//5),70,rng,6)).resize((w,hh),Image.BICUBIC)); under=np.roll(cl,-10*SS,0); body=np.clip((cl-.54)*7,0,1)*st['clouds']*(1-.35*t); skyc=mix(skyc,mix(rgb('#b9d3ea'),rgb('#ffffff'),np.clip((cl-under)*9+.75,0,1)),body)
    img=np.where(sky[...,None],skyc,img); im=Image.fromarray(img.clip(0,255).astype(np.uint8)); tm['paint']=time.time()-T; T=time.time()
    rs=np.random.default_rng(3); cache={}
    for j,(X_,Y_,s_,l_,g_,w_) in enumerate(zip(X,Y,size,lid,gs,glow)):
        dull=min(5,int(max(0,1-math.exp(-max(0,g_-v.L*1.05)/(v.D*2.6)))*8)); key=(j%11,int(round(s_/3)*3),dull,int(w_)); sp_=cache.get(key)
        if sp_ is None:
            q=conifer(key[1],st['trees'][key[0]%len(st['trees'])],np.random.default_rng(key[0]),st['snowy'] if key[0]%3 else 0)
            a=np.asarray(q,np.float32).copy(); t=key[3]/4
            if style=='painted': a[...,:3]=a[...,:3]*(.80+.38*t)+np.array([4,14,34])*(1-t)+np.array([20,16,-6])*t*t; a=a.clip(0,255); q=Image.fromarray(a.astype(np.uint8))
            if dull: a[...,:3]+=(c_('haze')-a[...,:3])*dull/8; q=Image.fromarray(a.astype(np.uint8))
            sp_=cache[key]=q
        x_,y_=int(X_-sp_.width/2),int(Y_-sp_.height*.95)
        if y_+sp_.height>l_+3:
            if l_-y_<2: continue
            sp_=sp_.crop((0,0,sp_.width,int(l_-y_)+1))
        im.paste(sp_,(x_,y_),sp_)
    im=im.resize((W,H),Image.LANCZOS); im.save(f'{out}/{name}-{style}{"-inset" if only else ""}-art.jpg',quality=88); tm['trees']=time.time()-T
    poor=[]
    if not only:
        pts=np.vstack([np.array(q['xy'])[::3] for q in scene['runs']]); ids=np.concatenate([[q['id']]*len(q['xy'][::3]) for q in scene['runs']]); see=np.concatenate([q['seen'][::3] for q in scene['runs']])
        world=np.vstack([a[::3] for *_,a in runs]); room=np.array([np.hypot(*(pts[ids!=i]-p).T).min() for p,i in zip(pts,ids)])
        bad={i:np.median((np.minimum(room,20)/20*see)[ids==i]) for i in dict.fromkeys(ids.tolist())}; bad=[i for i,q in bad.items() if q<.5]; mid={i:world[ids==i,:2].mean(0) for i in bad}
        poor=max(([j for j in bad if np.hypot(*(mid[i]-mid[j]))<h.extent*.15] for i in bad),key=len,default=[]); poor=poor if len(poor)>=4 else []
    a=np.array([(o,1) for q in scene['runs'] for o in q['seen']]); fx,fy,o=seenline(fence)
    scene|=dict(hill=name,style=style,w=W,h=H,art=f'{name}-{style}{"-inset" if only else ""}-art.jpg',bearing=v.b,near=v.near,stretch=v.E,trees=len(X),poor=poor,seenShare=round(float(a[:,0].mean()),3),fence=dict(xy=np.round(np.column_stack([fx,fy]),1).tolist(),seen=o.astype(int).tolist()),licence=h.d['licence'],osmDate=h.d['osmDate'],top=h.z1,bottom=h.z0,seconds={q:round(t,1) for q,t in tm.items()})
    json.dump(scene,open(f'{out}/{name}-{style}{"-inset" if only else ""}.json','w'),separators=(',',':')); print(name,style,'inset' if only else '',(W,H),'k',round(k,3),'trees',len(X),'seen',scene['seenShare'],scene['seconds'],flush=True)
    return poor
if __name__=='__main__':
    style=sys.argv[2] if len(sys.argv)>2 else 'painted'; poor=paint(sys.argv[1],style)
    if poor: print('  inset for',poor); paint(sys.argv[1],style,only=set(poor),W=940,Hmax=430)
