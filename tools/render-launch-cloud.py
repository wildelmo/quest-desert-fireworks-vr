# Renders the smoke flipbook the launch uses. Needs numpy and Pillow, takes about
# six minutes on four cores. Run from the repository root.
import numpy as np,sys
from multiprocessing import Pool
G=160;S=256
rng=np.random.default_rng(11)
lat=[rng.random((32,32,32),dtype=np.float32) for _ in range(6)]
def noise(P,f,k,off):
    q=[(p*f+o) for p,o in zip(P,off)]
    i=[np.floor(a).astype(np.int32) for a in q];w=[a-b for a,b in zip(q,i)]
    w=[(a*a*(3-2*a)).astype(np.float32) for a in w];i0=[a&31 for a in i];i1=[(a+1)&31 for a in i];L=lat[k]
    def l(x,y,z):return L[x,y,z]
    c00=l(i0[0],i0[1],i0[2])*(1-w[0])+l(i1[0],i0[1],i0[2])*w[0]
    c10=l(i0[0],i1[1],i0[2])*(1-w[0])+l(i1[0],i1[1],i0[2])*w[0]
    c01=l(i0[0],i0[1],i1[2])*(1-w[0])+l(i1[0],i0[1],i1[2])*w[0]
    c11=l(i0[0],i1[1],i1[2])*(1-w[0])+l(i1[0],i1[1],i1[2])*w[0]
    a=c00*(1-w[1])+c10*w[1];b=c01*(1-w[1])+c11*w[1]
    return a*(1-w[2])+b*w[2]
jit=[rng.random((16,16,16,3),dtype=np.float32) for _ in range(3)]
def worley(P,f,k,u):
    q=[(p*f+3.3*k+8).astype(np.float32) for p in P];c=[np.floor(a).astype(np.int32) for a in q];fr=[a-b for a,b in zip(q,c)]
    best=np.full(P[0].shape,9.,np.float32);J=jit[k]
    for a in(-1,0,1):
        for b in(-1,0,1):
            for e in(-1,0,1):
                j=J[(c[0]+a)&15,(c[1]+b)&15,(c[2]+e)&15]
                w=.5+.42*np.sin(6.283*j+u*1.5*(k+1))
                d=(a+w[...,0]-fr[0])**2+(b+w[...,1]-fr[1])**2+(e+w[...,2]-fr[2])**2
                np.minimum(best,d,out=best)
    return 1-np.sqrt(best)
def frame(f):
    u=f/63
    ax=((np.arange(G)+.5)/G*2-1).astype(np.float32)
    X,Y,Z=np.meshgrid(ax,ax,ax,indexing='ij') # x right,y up,z toward eye
    R=.54+.21*u**.6
    s=R/.54
    # roll outward: each ring of the puff turns over as it rises
    rad=np.sqrt(X*X+Z*Z)+1e-4
    a=(.9*u)*np.exp(-((rad-.33*s)**2+(Y)**2)*5)
    P=[X/s,Y/s,Z/s]
    dr=(rad-.33*s);r2=.33*s+dr*np.cos(a)-Y*np.sin(a);y2=Y*np.cos(a)+dr*np.sin(a)
    P=[X/rad*r2/s,y2/s,Z/rad*r2/s]
    n=worley(P,2.3,0,u)*.62+worley(P,5.1,1,u)*.29+worley(P,10.7,2,u)*.15
    n+=(noise(P,26.,1,(1.,2.,u))-.5)*.05
    d=np.sqrt((X*.95)**2+(Y*1.12)**2+Z**2)
    sd=R-d+(n-.55)*.56*(.9+.25*u)
    edge=np.clip((1-np.maximum(np.maximum(np.abs(X),np.abs(Y)),0))/.10,0,1)*np.clip((.98-np.sqrt(X*X+Y*Y))/.12,0,1)
    soft=.03+.075*u
    rho=np.clip(sd/soft,0,1)*edge
    rho*=(1-.45*u)
    dx=2/G;K=26
    od=lambda A,ax_:np.cumsum(A,axis=ax_)*dx*K
    below=od(rho,1)-rho*dx*K*.5
    front=(np.cumsum(rho[:,:,::-1],axis=2)[:,:,::-1])*dx*K
    above=(np.cumsum(rho[:,::-1],axis=1)[:,::-1])*dx*K
    left=od(rho,0)
    T=np.exp(-front);w=T*(1-np.exp(-rho*dx*K))
    # powder-like multiple scattering: two decay rates per light
    ph=lambda t:.62*np.exp(-t*.42)+.38*np.exp(-t*.10)
    Rl=ph(.8*below+.2*front);Gl=ph(.6*above+.25*left+.15*front);
    Bl=np.exp(-.13*(below+above+left)/3)*np.exp(-(d/(R*.75))**2)
    al=w.sum(2);o=np.stack([(w*c).sum(2)/np.maximum(al,1e-4) for c in (Rl,Gl,Bl)]+[al],-1)
    im=np.transpose(o,(1,0,2))[::-1]
    return im.astype(np.float32)
if __name__=='__main__':
    fs=range(64) if len(sys.argv)<2 else [0,12,30,60]
    with Pool(4) as p: F=p.map(frame,fs)
    from PIL import Image
    A=np.stack(F);print([ (float(np.percentile(A[...,c][A[...,3]>.5],q)).__round__(2)) for c in range(3) for q in (2,50,98)])
    for c,(lo,hi) in enumerate([(.08,.9),(.08,.86),(.0,.2)]): A[...,c]=np.clip((A[...,c]-lo)/(hi-lo),0,1)
    ims=[Image.fromarray((np.clip(a,0,1)*255).astype(np.uint8),'RGBA').resize((S,S),Image.BICUBIC) for a in A]
    if len(fs)==64:
        at=Image.new('RGBA',(S*8,S*8))
        for i,m in enumerate(ims): at.paste(m,(i%8*S,i//8*S))
        at.save('assets/launch/cloud.webp',quality=88,alpha_quality=95,exact=True,method=5)
    pv=np.zeros((512,1024,3))
    for i,j in enumerate([0,1,2,3] if len(fs)==4 else [0,12,30,60]):
        m=np.asarray(ims[j].resize((512,512)) if False else ims[j]).astype(float)/255
        c=np.array([1.,.42,.12])*(m[...,:1]**2*1.8)+np.array([.10,.11,.17])*m[...,1:2]*1.2+np.array([1,.5,.2])*m[...,2:3]*.15
        c=c/(1+c*.4);y,x=(i//4)*256,i*256
        pv[y:y+256,x:x+256]=c*m[...,3:]+np.array([.03,.03,.07])*(1-m[...,3:])
        pv[y+256:y+512,x:x+256]=m[...,:1]*m[...,3:]
    Image.fromarray((np.clip(pv,0,1)**(1/2.2)*255).astype(np.uint8)).save('cloud-preview.jpg')
