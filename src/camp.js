// The travelling Desert Bloom stand. Bake the furniture into two static
// batches. The atlas carries the small detail, including the radio dial.
import * as T from 'three';
import { terrainHeight } from './terrain.js';

const metal = [0.006, .005, .487, .485], walnut = [.505, .005, .49, .49];
const canvas = [.006, .507, .486, .485], radio = [.504, .502, .49, .244], enamel = [.51, .754, .478, .24];
const silver = 0xd8d5c9, black = 0x27232a, red = 0xb82e1b, brass = 0xd6a163, ivory = 0xffebc4;
const up = new T.Vector3(0, 1, 0);
const yAt = (x, z) => terrainHeight(x, z);

function campMaterial(fire, lamp) {
  const map = new T.TextureLoader().load('assets/textures/bloom-camp.webp');
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      atlas: { value: map }, hearth: { value: fire.flamePos }, light: { value: lamp.position },
      flicker: { value: 1 }, signal: { value: 0 }, wash: { value: new T.Color(0) },
    },
    vertexShader: `
      attribute vec3 tint;
      attribute float finish;
      uniform vec3 hearth, light, wash;
      uniform float flicker, signal;
      varying vec2 st;
      varying vec3 diffuse, sheen;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vec3 eye = normalize(cameraPosition - p);
        if (dot(n,eye) < 0.) n = -n;
        vec3 a = hearth - p, b = light - p;
        float flame = flicker * (.32 + .68 * max(0., dot(n, normalize(a)))) / (.62 + dot(a,a));
        float lamp = (.45 + .55 * max(0., dot(n, normalize(b)))) / (.48 + dot(b,b));
        vec3 reflected = reflect(-eye, n);
        float rim = pow(max(0.,1.-abs(dot(eye,n))), 3.);
        float strip = exp(-abs(reflected.y - .04)*10.);
        vec3 cool = vec3(.085,.115,.205) * (.76 + .38 * n.y);
        vec3 warm = vec3(1.,.42,.13)*flame*2.35 + vec3(1.,.58,.24)*lamp*1.24;
        diffuse = tint * (cool + warm + wash);
        sheen = clamp(finish,0.,1.) * ((strip*.15 + rim*.096)*vec3(.69,.81,1.) + warm * (.07 + .34 * strip));
        if (finish >= 2.) {
          diffuse = tint * (finish > 2.5 ? .5 + signal * 2. : 1.);
          sheen = vec3(0.);
        }
        st = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec2 st;
      varying vec3 diffuse, sheen;
      void main() {
        vec3 color = st.x < 0. ? diffuse : texture2D(atlas, st).rgb * diffuse;
        gl_FragColor = vec4(color + sheen, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// Each piece is authored in its prop's own frame. Flatten transforms at
// construction so the chairs, rivets, hardware and lamps have no tick cost.
export function propKit() {
  const positions = [], normals = [], colors = [], finishes = [], tex = [];
  const origin = new T.Matrix4(), rot = new T.Quaternion(), delta = new T.Vector3();
  function place(x, y, z, yaw = 0) {
    origin.makeRotationY(yaw).setPosition(x, y, z);
  }
  function add(g, color, tile, finish = 0) {
    g.applyMatrix4(origin);
    const { position: p, normal: n, uv } = g.attributes, c = new T.Color(color);
    for (let j = 0; j < (g.index?.count ?? p.count); j++) {
      const i = g.index ? g.index.getX(j) : j;
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      colors.push(c.r, c.g, c.b);
      finishes.push(finish);
      if (tile) tex.push(tile[0] + uv.getX(i)*tile[2], 1 - tile[1] - (1 - uv.getY(i))*tile[3]);
      else tex.push(-1, -1);
    }
    g.dispose();
  }
  const box = (x,y,z,w,h,d,...m) => add(new T.BoxGeometry(w,h,d).translate(x,y,z), ...m);
  const face = (x,y,z,w,h,...m) => add(new T.PlaneGeometry(w,h).translate(x,y,z), ...m);
  function bar(a,b,r,color,shine=.55,sides=6) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b);
    const h = delta.subVectors(end,start).length();
    rot.setFromUnitVectors(up,delta.normalize());
    const g = new T.CylinderGeometry(r,r,h,sides,1,true);
    add(g.applyQuaternion(rot).translate(...start.lerp(end,.5)), color, null, shine);
  }
  function surface(nx,ny,point,color,tile,finish=0) {
    const g = new T.PlaneGeometry(1,1,nx,ny), { position, uv } = g.attributes;
    for (let i=0; i<position.count; i++) position.setXYZ(i, ...point(uv.getX(i),uv.getY(i)));
    g.computeVertexNormals();
    add(g,color,tile,finish);
  }
  function batch(name,mat) {
    const g = new T.BufferGeometry();
    for (const [key,data,n] of [['position',positions,3],['normal',normals,3],['uv',tex,2],['tint',colors,3],['finish',finishes,1]])
      g.setAttribute(key, new T.Float32BufferAttribute(data,n));
    const mesh = new T.Mesh(g,mat);
    mesh.name = name;
    return mesh;
  }
  return { place, add, box, bar, face, surface, batch, origin };
}

function trailer(rack, decals) {
  const k = propKit(), { add,box,bar,face,surface } = k;
  // Cross sections run from the open galley to the rounded towing end.
  const roof = [[.03,2.12],[-.36,2.32],[-.82,2.415],[-1.54,2.48],[-2.1,2.45],
    [-2.54,2.32],[-2.93,2.06],[-3.23,1.69],[-3.41,1.24],[-3.45,.87],[-3.41,.58],[-3.34,.38]];
  const line = u => roof[Math.round(u*(roof.length-1))];
  const w = 1.16;
  surface(roof.length-1, 6, (u,v) => {
    const [z,y] = line(u);
    return [(2*v-1)*w, y,z];
  },silver,metal,.88);
  box(0,.385,-1.61,2.35,.13,3.66,black,null,.6);
  box(0,.42,.26,2.37,.13,.115,silver,null,.95);
  box(0,1.3,-.44,2.29,1.82,.14,0x391f1a);
  surface(8,6,(u,v)=>[(u-.5)*2.28,.46+1.78*v,-.363],0xffcc8a,walnut);
  face(0,1.13,-.354,2.25,.042,brass,null,.7);
  box(0,2.14,-.15,2.33,.28,.41,0x864323,walnut);
  // Raised hatch. Give the ceiling its own warm veneer and a rolled edge.
  const lid = (u,v) => [(u-.5)*2.46,2.23+.76*v-.51*v*v,.05+v*.89];
  surface(6,6,lid,0xffc26e,walnut);
  surface(6,6,(u,v)=>{const [x,y,z]=lid(u,v);return [x,y+.06,z];},silver,metal,.8);
  box(0,2.51,.945,2.48,.073,.069,silver,null,.85);
  box(0,2.52,.985,.26,.042,.038,black,null,.7);
  for(const x of [-.9,-.45,0,.45,.9]){
    box(x,2.397,.46,.075,.095,.075,brass,null,.7);
    add(new T.SphereGeometry(.063,9,6).scale(1,1.24,1).translate(x,2.32,.46),0xffb048,null,2);
    add(new T.SphereGeometry(.044,8,5).translate(x,2.269,.46),0xfff5c1,null,2);
  }
  for (const side of [-1,1]) {
    const x = side*w;
    const g = new T.PlaneGeometry(1,1,roof.length-1,4);
    const { position:p,uv } = g.attributes;
    for(let i=0;i<p.count;i++){
      const [z,top]=line(uv.getX(i)), y=.38+(top-.38)*uv.getY(i);
      p.setXYZ(i,x,y,z);
      uv.setXY(i,(.03-z)/3.5,(y-.38)/2.1);
    }
    g.computeVertexNormals();
    add(g,0xf9f4ee,metal,.88);
    box(side*1.141,1.215,-.154,.039,1.59,.4,0xdf9957,walnut);
    for(let i=1;i<roof.length;i++){
      const [z,y]=roof[i], [pz,py]=roof[i-1];
      bar([x,py,pz],[x,y,z],.023,silver);
    }
    box(x,1.25,.03,.058,1.77,.065,silver,null,.7);
    box(x,1.00,.069,.044,.89,.018,red);
    box(side*1.085,.54,.287,.142,.093,.053,0xc5311b,null,.6);
    bar([x,1.71,.08],[1.21*side,2.47,.8],.016,silver);
    bar([x,1.71,.08],[1.19*side,2.13,.48],.027,black);
    for(let i=0;i<5;i++)bar(lid((side+1)/2,i/5),lid((side+1)/2,(i+1)/5),.049,silver);
    // A folded curtain behind the side window, with a metal gasket.
    for (const [r,dist,color] of [[.414,.009,black],[.39,.024,silver],[.356,.036,black]]) {
      add(new T.CircleGeometry(r,24).scale(1.18,.76,1).rotateY(side*Math.PI/2).translate(x+side*dist,1.63,-1.77),color,null,.59);
    }
    const curtain = new T.CircleGeometry(.322,36).scale(1.18,.76,1);
    const ink = curtain.attributes.position;
    for(let i=0;i<ink.count;i++) ink.setZ(i,.01*Math.sin(ink.getX(i)*62));
    curtain.computeVertexNormals();
    add(curtain.rotateY(side*Math.PI/2).translate(x+.056*side,1.63,-1.77),0xffa14c,walnut,2);
    for (const dz of [-.26,-.14,0,.14,.26]) {
      const h = Math.sqrt(1-(dz/.38)**2)*.245;
      bar([x+.067*side,1.63-h,-1.77+dz],[x+.067*side,1.63+h,-1.77+dz],.01,0x60311c,0,4);
    }
    // Whitewalls, hubs and curved mudguards.
    const wheel=(r,width,dx,color,shine)=>add(new T.CylinderGeometry(r,r,width,24)
      .rotateZ(Math.PI/2).translate(side*(1.22+dx),.42,-1.7),color,null,shine);
    wheel(.43,.28,0,0x15161c,.03);
    wheel(.326,.03,.145,ivory,.12);
    wheel(.265,.05,.17,red,.32);
    wheel(.168,.066,.2,silver,.9);
    surface(16,2,(u,v)=>[side*(1.14+.31*v),.42+.5*Math.sin(u*Math.PI),-1.7+.5*Math.cos(u*Math.PI)],silver,null,.92);
    for (const z of [-3.02,.16]) {
      bar([side,.38,z],[side*1.055,.033,z],.035,silver);
      box(side*1.055,.023,z,.22,.052,.17,black);
    }
    bar([side*.94,.31,-3.25],[0,.31,-4.39],.06,black);
    box(side*.98,.37,-.17,.23,.56,.41,0x70462e,walnut);
    for(const z of [-1.7,-2.83,-.3]) {
      const shadow = rack.localToWorld(new T.Vector3(side*.56,0,z));
      decals.addStatic(shadow.x,shadow.z,1.42,1.32,.79);
    }
  }
  bar([0,.31,-4.39],[0,.31,-4.58],.066,silver);
  return k;
}

function chair(k,x,z,fire,decals) {
  const {box,bar,surface} = k;
  k.place(x,yAt(x,z),z,Math.atan2(fire.x-x,fire.z-z));
  const tube=0x999794;
  const sag = u => u*(1-u);
  surface(8,4,(u,v)=>[(u-.5)*.56,.43-.27*sag(u)+.05*v,.56*v-.28],ivory,canvas);
  surface(8,5,(u,v)=>[(u-.5)*.56,.42+.62*v,-.27-.18*v-.23*sag(u)],ivory,canvas);
  for(const s of [-1,1]) {
    const a = .28*s, b = .31*s;
    bar([a,.02,.29],[a,.43,-.27],.018,tube,.36);
    bar([b,.02,-.32],[b,.48,.28],.018,tube,.36);
    bar([a,.42,-.27],[a,1.06,-.458],.018,tube,.36);
    bar([a,.43,-.27],[a,.48,.28],.018,tube,.36);
    bar([b,.32,.06],[b,.66,.18],.015,tube,.36);
    box(b,.67,-.042,.073,.036,.55,ivory,walnut);
    for (const z of [-.32,.29]) {
      box(z<0?b:a,.025,z,.055,.052,.07,black);
      const foot = new T.Vector3(z<0?b:a,0,z).applyMatrix4(k.origin);
      decals.addStatic(foot.x,foot.z,.14,.14,.9);
    }
  }
  bar([-.28,.48,.28],[.28,.48,.28],.018,ivory,0);
  bar([-.28,1.04,-.45],[.28,1.04,-.45],.018,ivory,0);
}

function receiver(k,x,z) {
  const {box,bar,face} = k;
  k.place(x,yAt(x,z),z,-2.25);
  // Enamel ice chest with a raised lid and folding handles.
  box(0,.24,0,.79,.455,.46,0x8ed0de,enamel,.32);
  box(0,.48,0,.82,.094,.48,ivory,null,.32);
  box(0,.045,0,.8,.04,.469,silver,null,.7);
  box(0,.407,.247,.076,.134,.022,silver,null,.7);
  box(0,.39,.264,.046,.065,.018,black,null,.7);
  for (const s of [-1,1]) {
    const a = s*.415;
    bar([a,.23,-.094],[a,.23,.094],.017,silver);
    for (const b of [-.094,.094]) bar([a,.23,b],[a,.4,b],.011,silver);
    box(a,.391,0,.032,.065,.24,silver,null,.8);
  }
  box(-.068,.645,0,.422,.235,.16,ivory,walnut);
  face(-.068,.644,.082,.402,.21,0xfff5cf,radio);
  face(.078,.73,.084,.019,.009,0xff5922,null,3);
  bar([-.23,.75,-.04],[-.325,1.26,-.05],.005,silver);
  bar([-.325,1.26,-.05],[-.38,1.57,-.056],.003,silver);
  for(const a of [-.202,.066]) bar([a,.758,0],[a,.814,0],.009,brass);
  bar([-.202,.814,0],[.066,.814,0],.014,black);
  // Tin coffee mug
  bar([.26,.528,.02],[.26,.65,.02],.057,ivory,.29,12);
  k.add(new T.CircleGeometry(.056,12).rotateX(-Math.PI/2).translate(.26,.642,.02),0x201313);
  k.add(new T.TorusGeometry(.057,.005,4,12).rotateX(-Math.PI/2).translate(.26,.65,.02),silver,null,.7);
  k.add(new T.TorusGeometry(.036,.006,4,10).translate(.318,.596,.02),ivory);
  return new T.Vector3(-.068,.65,.04).applyMatrix4(k.origin);
}

// A brass cradle with runway stripes, just beyond the Star Drop cup.
export const jetHome = new T.Vector3(2.47,yAt(2.47,-1.71)+1.18,-1.71);
function jetStand(k,decals,obstacles) {
  const {x,y,z}=jetHome;
  k.place(x,y-1.18,z,-.95);
  const {box,bar}=k;
  box(0,.045,0,.47,.09,.41,ivory,walnut);
  box(0,.47,0,.17,.87,.2,ivory,walnut);
  for (const s of [-1,1]) {
    bar([s*.18,.08,0],[s*.065,.38,0],.025,brass);
    box(s*.11,.96,0,.012,.022,.37,ivory,null,2);
    box(s*.19,.931,0,.05,.061,.39,red);
    box(s*.19,.94,.2,.025,.014,.015,0xffab42,null,2);
  }
  box(0,.91,0,.444,.068,.39,ivory,walnut);
  box(0,.942,0,.35,.025,.389,0x111828,null,.35);
  box(0,.78,.104,.155,.075,.01,red);
  box(0,.714,.104,.155,.017,.01,ivory);
  bar([0,.957,0],[0,1.135,0],.014,brass);
  box(0,1.135,0,.044,.025,.08,black);
  decals.addStatic(x,z,.47,.46,.86);
  const support={x,z,radius:.38};
  obstacles.push(support);
  return support;
}

function pedestal(k,det) {
  const {box} = k, p=det.root.position;
  k.place(p.x,p.y-.55,p.z,det.root.rotation.y);
  box(0,.27,0,.46,.51,.41,0xe3a66a,walnut);
  for(const y of [.043,.46]) box(0,y,0,.468,.059,.421,red);
  for(const x of [-.22,.22]) for(const z of [-.2,.2]) box(x,.266,z,.038,.53,.029,brass,null,.7);
  box(0,.526,0,.515,.048,.46,ivory,walnut);
  box(0,.31,.222,.151,.047,.013,brass,null,.6);
  box(0,.29,.239,.124,.021,.03,black);
}

// Keep teleport, planting and stick movement in agreement about the trailer.
// Only clip an inward step. Room-scale tracking always belongs to the player.
function inside(x,z) {
  return (Math.abs(x)<1.46 && z> -3.67 && z<.80) || (Math.abs(x)<.72 && z> -4.77 && z<=-3.67);
}

export function buildCamp(scene,stand,fire,det,decals,obstacles) {
  const {rack,lamp} = stand;
  const mat = campMaterial(fire,lamp);
  rack.add(trailer(rack,decals).batch('Desert Bloom · galley',mat));
  const k=propKit(), furnishings=[];
  for (const [x,z,r] of [[-2.98,2.75,.56],[-1.98,4.03,.56],[.55,2.16,.55]]) {
    decals.addStatic(x,z,.76,.68,.86);
    const block={x,z,radius:r};
    obstacles.push(block);
    furnishings.push(block);
    if(x<0) chair(k,x,z,fire.pos,decals);
  }
  const dial = receiver(k,.55,2.16);
  furnishings.push(jetStand(k,decals,obstacles));
  pedestal(k,det);
  decals.addStatic(det.root.position.x,det.root.position.z,.62,.59,.88);
  scene.add(k.batch('Desert Bloom · fireside',mat));

  return {radio:dial, ...campFootprint(rack,furnishings),
    update(pulse,signal) {
      const u=mat.uniforms;
      u.wash.value.copy(pulse.color).multiplyScalar(Math.min(.6,pulse.energy*.23));
      u.flicker.value=fire.light.intensity/3.8;
      u.signal.value=signal;
    },
  };
}

export function campFootprint(rack,furnishings=[]) {
  rack.updateWorldMatrix(true,false);
  const local = new T.Vector3(), step = new T.Vector3();
  const inv = rack.matrixWorld.clone().invert();
  function blocked(p) {
    local.copy(p).applyMatrix4(inv);
    if(inside(local.x,local.z)) return true;
    for(const b of furnishings) if((p.x-b.x)**2+(p.z-b.z)**2 < b.radius**2) return true;
    return false;
  }
  return {
    blocked,
    hitsTrailer(p) {
      local.copy(p).applyMatrix4(inv);
      return Math.abs(local.x)<1.31 && local.y<2.53 && local.z> -3.52 &&
        (local.z<.06 || (local.y>2.2 && local.z<.97));
    },
    limitWalk(head,delta) {
      if (head.y>4 || Math.abs(head.x)>9 || Math.abs(head.z)>8 || blocked(head)) return;
      step.copy(head);
      step.x+=delta.x;
      if(blocked(step)) { step.x=head.x; delta.x=0; }
      step.z+=delta.z;
      if(blocked(step)) delta.z=0;
    },
  };
}
