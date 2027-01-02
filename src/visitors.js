// Three silent points over the lake. They occupy real world positions so the
// two eyes, the rock silhouette and the ripples agree about where they are.
import * as T from 'three';
import { smoothstep } from './utils.js';

const warm = new T.Color(0xffc681);
const sight = new T.Vector3();
const center = new T.Vector3(-3,18,-114);

function formation(lake) {
  const g = new T.BufferGeometry();
  const xy = [], ids = [];
  for(let i=0;i<3;i++) {
    for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
      xy.push(x,y,0);
      ids.push(i);
    }
  }
  g.setAttribute('position',new T.Float32BufferAttribute(xy,3));
  g.setAttribute('which',new T.Float32BufferAttribute(ids,1));
  const mat = new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    uniforms:{ lightsAt:lake.uVisitors, tint:lake.uSignal },
    vertexShader:`
      attribute float which;
      uniform vec4 lightsAt[3];
      varying vec2 uvLight;
      varying float power;
      void main(){
        vec4 star=lightsAt[int(which)];
        vec4 p=viewMatrix*vec4(star.xyz,1.);
        p.xy+=position.xy*3.8;
        uvLight=position.xy;
        power=star.w;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 uvLight;
      varying float power;
      uniform vec3 tint;
      void main(){
        float r2=dot(uvLight,uvLight);
        float glow=.14*exp2(-r2*6.)+.39*exp2(-r2*51.);
        float core=exp2(-r2*208.);
        gl_FragColor=vec4(tint*(glow+core)+.55*core,power);
      }`,
  });
  const lights=new T.Mesh(g,mat);
  lights.name='Visitors';
  lights.frustumCulled=false;
  lights.visible=false;
  return lights;
}

export class Visitors {
  constructor(scene,lake,pool,audio,radio,available) {
    this.pool=pool;
    this.audio=audio;
    this.radio=radio;
    this.available=available;
    this.points=lake.uVisitors.value;
    this.tint=lake.uSignal.value;
    this.mesh=formation(lake);
    scene.add(this.mesh);
    this.answer=new T.Color();
    this.enabled=false;
    this.reset();
  }
  reset(wait=48+Math.random()*27) {
    this.mesh.visible=false;
    for(const p of this.points) p.w=0;
    this.wait=wait;
    this.age=0;
    this.signal=0;
    this.reply=Infinity;
    this.nextRing=3;
    this.trio=0;
    this.window=0;
  }
  call() {
    if(!this.enabled || !this.available() || this.mesh.visible) return false;
    this.mesh.visible=true;
    this.audio.play('receiver',this.radio,{gain:.5,refDistance:3,send:.08});
    return true;
  }
  aim(origin,ray,color,flight) {
    if(!this.enabled || !this.available()) return;
    const target=this.mesh.visible ? this.points[0] : center;
    if(sight.copy(target).sub(origin).normalize().dot(ray)<.961) return;
    if(!this.mesh.visible) {
      // Also discoverable from Free Play, where the radio is out of reach.
      if(this.window<=0) { this.window=5; this.trio=0; }
      if(++this.trio<3) return;
      this.call();
    }
    if(this.age>=23 || (Number.isFinite(this.reply) && this.age<this.reply+3.5)) return;
    this.reply=Math.max(4.2,this.age+flight+1.85);
    this.answer.setHex(color);
    this.nextRing=0;
  }
  ring(p,time) {
    // Reply with one little weightless ring per light, in the shell's color.
    const c=this.answer, pool=this.pool;
    let k=0;
    pool.spawn(48,i=>{
      const a=(k++)*Math.PI/24;
      pool.set(i,p.x,p.y,p.z,Math.cos(a)*5.4,Math.sin(a)*5.4,0,
        c.r*2.3,c.g*2.3,c.b*2.3,time,1.84,.53,.06,.68,0);
    });
  }
  update(dt,time) {
    if(!this.enabled || !this.available()) {
      if(this.mesh.visible || this.trio) this.reset();
      return;
    }
    this.window-=dt;
    if(!this.mesh.visible) {
      this.wait-=dt;
      if(this.wait<=0) this.call();
      return;
    }
    const t=this.age+=dt;
    if(t>30) return this.reset(145+Math.random()*95);
    const elapsed=t-this.reply;
    const response=smoothstep(-.3,.16,elapsed)*(1-smoothstep(2.2,4.5,elapsed));
    this.tint.copy(warm).lerp(this.answer,response);
    this.signal=(t<1.18 && t%.4<.18 ? 1 : .14)+response;
    const drift=8*(smoothstep(6,9,t)-smoothstep(14,18,t));
    const near=smoothstep(8,13,t)+.55*response;
    for(let i=0;i<3;i++) {
      const side=i===0 ? 0 : i===1 ? -1 : 1;
      const rise=Math.max(0,t-25-i*.48);
      const fade=smoothstep(1.85+i*.78,2.68+i*.78,t)*(1-smoothstep(1.45,3.8,rise));
      const p=this.points[i];
      p.set(center.x+side*(11+near*1.65)+drift+Math.sin(.63*t+i)*.73+side*rise*rise*2,
        center.y+(i ? -4 : 2.25)+Math.sin(t*.83+i)*.58+near+rise*rise*7.8,
        center.z+near*29-rise*rise*17,
        fade*(.88+.1*Math.sin(2.7*t+2*i)+.95*response));
    }
    if(this.nextRing<3 && elapsed>=this.nextRing*.26)
      this.ring(this.points[this.nextRing++],time);
  }
}
