// The 3D water world behind the page: a droplet falls into the sea and the camera follows it down.
// One WebGL shader, no library. Returns false when WebGL is missing, so the page keeps its plain background.
const FRAGMENT = `
precision highp float;
uniform vec2 uRes, uMouse;
uniform float uTime, uDive, uDeep, uTintA, uImpact, uPitch;
uniform vec4 uDrop; // xyz position, w scale
uniform vec3 uTint;
const vec3 NAVY = vec3(.051,.106,.165), CARO = vec3(.369,.608,.851), PALE = vec3(.91,.933,.965);
const vec3 SUN = vec3(.33,.075,-.94);

float hash(float n){ return fract(sin(n)*43758.5453); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float n=i.x+i.y*57.;
  return mix(mix(hash(n),hash(n+1.),f.x),mix(hash(n+57.),hash(n+58.),f.x),f.y);
}
float swell(vec2 p, int count){
  float sum=0., total=0., w=1., f=.85, t=uTime*.8, a=0.;
  for(int i=0;i<13;i++){
    if(i>=count) break;
    vec2 d=vec2(sin(a),cos(a)); float x=dot(d,p)*f+t, v=exp(sin(x)-1.);
    p-=d*v*cos(x)*w*.16; sum+=v*w; total+=w; w*=.78; f*=1.24; t*=1.06; a+=1232.4;
  }
  return sum/total;
}
float height(vec2 p, int count){
  float r=length(p-uDrop.xz);
  float ring=sin(r*9.-uTime*3.6)*exp(-r*1.15)*(.022+uImpact*.09);
  return (swell(p,count)-.45)*.36+ring;
}
vec3 sky(vec3 d){
  float y=max(d.y,0.);
  vec3 c=mix(vec3(.33,.54,.76),vec3(.10,.20,.32),smoothstep(0.,.24,y));
  c=mix(c,NAVY,smoothstep(.12,.7,y));
  float s=max(dot(d,normalize(SUN)),0.);
  c+=CARO*pow(s,9.)*.3+PALE*pow(s,90.)*.4+PALE*smoothstep(.9988,.9993,s)*.6;
  vec2 q=d.xz/(y+.16);
  float cloud=smoothstep(.5,.95,noise(q*vec2(.7,1.6)+uTime*.012)*.65+noise(q*vec2(1.9,4.)-uTime*.01)*.35);
  c+=mix(CARO,PALE,.4)*cloud*.16*smoothstep(.0,.12,y);
  return c*mix(.42,1.,smoothstep(-.42,.22,d.x));
}
// Teardrop: a round cone, wobbling a little like real water.
float drop(vec3 p){
  p=(p-uDrop.xyz)/uDrop.w;
  float wob=sin(p.y*5.+uTime*2.2)*.012+sin(p.x*6.-uTime*1.7)*.01;
  const float r1=.62, r2=.035, h=1.22;
  p.y+=.22;
  // Pinch the neck so the sides curve inwards, as they do on a falling drop.
  float neck=smoothstep(.12,.75,p.y)*(1.-smoothstep(.95,1.3,p.y)*.6);
  vec2 q=vec2(length(p.xz)*(1.+neck*.34),p.y);
  float b=(r1-r2)/h, a=sqrt(1.-b*b), k=dot(q,vec2(-b,a)), d;
  if(k<0.) d=length(q)-r1; else if(k>a*h) d=length(q-vec2(0.,h))-r2; else d=dot(q,vec2(a,b))-r1;
  return (d+wob)*uDrop.w*.74;
}
vec3 dropNormal(vec3 p){
  vec2 e=vec2(.004,0.);
  return normalize(vec3(drop(p+e.xyy)-drop(p-e.xyy),drop(p+e.yxy)-drop(p-e.yxy),drop(p+e.yyx)-drop(p-e.yyx)));
}
bool nearDrop(vec3 ro, vec3 rd, out float t){
  vec3 o=ro-uDrop.xyz-vec3(0.,.2*uDrop.w,0.); float R=1.05*uDrop.w, b=dot(o,rd), h=b*b-dot(o,o)+R*R;
  t=0.; if(h<0.) return false; h=sqrt(h); if(-b+h<0.) return false; t=max(-b-h,0.); return true;
}
float hitDrop(vec3 ro, vec3 rd){
  float t; if(!nearDrop(ro,rd,t)) return -1.;
  float end=t+2.2*uDrop.w;
  for(int i=0;i<48;i++){ float d=drop(ro+rd*t); if(d<.003) return t; t+=d; if(t>end) break; }
  return -1.;
}
vec3 around(vec3 d){ return d.y>0. ? sky(d) : mix(vec3(.13,.28,.43),NAVY*.8,smoothstep(0.,.7,-d.y)); }
vec3 shadeDrop(vec3 p, vec3 rd){
  vec3 n=dropNormal(p); float f=.04+.96*pow(1.-max(dot(n,-rd),0.),4.);
  vec3 r=refract(rd,n,.75), q=p-n*.02; float t=.05;
  for(int i=0;i<22;i++){ float d=-drop(q+r*t); if(d<.004) break; t+=d*1.3; }
  vec3 back=dropNormal(q+r*t), o=refract(r,-back,1.33); if(dot(o,o)<.01) o=reflect(r,-back);
  vec3 inside=around(o)*mix(vec3(1.),vec3(.62,.86,1.05),clamp(t*.7,0.,1.));
  inside+=CARO*.22*exp(-abs(t-.7)*2.)+PALE*pow(max(dot(o,normalize(SUN)),0.),14.)*.55;
  vec3 c=mix(inside,around(reflect(rd,n))*1.25+.05,f);
  c+=PALE*pow(max(dot(reflect(rd,n),normalize(vec3(-.55,.75,.55))),0.),70.)*1.1;
  c+=CARO*pow(1.-max(dot(n,-rd),0.),2.5)*.42;
  return c;
}
vec3 above(vec3 ro, vec3 rd){
  float tw=1e5; vec3 c;
  if(rd.y<-.0005){
    tw=max(-ro.y/rd.y,.05);
    for(int i=0;i<3;i++) tw=clamp((height((ro+rd*tw).xz,8)-ro.y)/rd.y,.05,400.);
    vec3 p=ro+rd*tw; float e=.012+tw*.004;
    float h=height(p.xz,13), hx=height(p.xz+vec2(e,0.),13), hz=height(p.xz+vec2(0.,e),13);
    vec3 n=normalize(vec3(h-hx,e,h-hz)); n=normalize(mix(n,vec3(0.,1.,0.),smoothstep(4.,70.,tw)*.86));
    vec3 r=reflect(rd,n); r.y=abs(r.y)+.004;
    float f=.03+.97*pow(1.-max(dot(n,-rd),0.),5.);
    vec3 refl=sky(normalize(r));
    float td=hitDrop(p+n*.02,normalize(r)); if(td>0.) refl=mix(refl,CARO*.75+PALE*.25,.75);
    c=mix(mix(NAVY*.75,vec3(.10,.25,.39),clamp(h*2.6+.45,0.,1.)),refl,f);
    vec3 hz0=sky(normalize(vec3(rd.x,.004,rd.z))); c=mix(c,hz0,1.-exp(-tw*.014));
  } else c=sky(rd);
  float td=hitDrop(ro,rd);
  if(td>0.&&td<tw) c=shadeDrop(ro+rd*td,rd);
  return c;
}
vec3 below(vec3 ro, vec3 rd, vec2 uv){
  vec3 light=mix(vec3(.15,.32,.49),vec3(.065,.145,.225),uDeep), dark=mix(vec3(.055,.125,.20),NAVY*.55,uDeep);
  vec3 c=mix(dark,light,smoothstep(-.55,.7,rd.y+uv.y*.15));
  if(rd.y>.02){ // the moving surface seen from underneath
    float t=(-ro.y)/rd.y; vec2 p=(ro+rd*t).xz; float w=swell(p*1.25,9);
    c+=mix(CARO,PALE,w)*pow(w,3.2)*1.5*exp(-t*.24)*(1.-uDeep*.5);
  }
  float a=atan(uv.x-.55,1.9-uv.y);
  float ray=noise(vec2(a*9.+uTime*.05,uTime*.10))*noise(vec2(a*21.-uTime*.07,3.));
  c+=CARO*pow(ray,1.4)*smoothstep(-1.3,1.1,uv.y)*.55*(1.-uDeep*.55);
  for(int i=0;i<11;i++){ // rising bubbles
    float k=float(i), z=1.6+hash(k*3.1)*5., s=.03+hash(k*7.7)*.10;
    vec3 b=vec3((hash(k*1.7)-.5)*z*1.7,mod(hash(k*5.3)*6.+uTime*(.12+s*1.4),6.)-3.,-z);
    b.x+=sin(uTime*.7+k)*.09; b.xy-=uMouse*.05*(4./z);
    b.y+=uDeep*4.*(3./z); b.y=mod(b.y+3.,6.)-3.;
    float m=dot(b,rd), h=m*m-dot(b,b)+s*s;
    if(h>0.){ vec3 n=normalize(rd*(m-sqrt(h))-b); float rim=pow(1.-max(dot(n,-rd),0.),2.6);
      c+=mix(CARO,PALE,.5)*rim*.55+PALE*pow(max(dot(n,normalize(vec3(-.4,.8,.5))),0.),24.)*.8; }
  }
  float glow=exp(-dot(uv-vec2(.45,0.),uv-vec2(.45,0.))*.55);
  return mix(c,uTint*(.30+dot(c,vec3(.42)))*(.40+glow*.75),uTintA*(.35+glow*.45));
}
void main(){
  vec2 uv=(2.*gl_FragCoord.xy-uRes)/uRes.y;
  float pitch=mix(uPitch,mix(.24,-.02,uDeep),smoothstep(.35,1.,uDive));
  vec3 ro=vec3(uMouse.x*.14,mix(1.3,-1.7,uDive)+uMouse.y*.05,4.6);
  vec3 rd=normalize(vec3(uv*.42,-1.));
  float s=sin(pitch), co=cos(pitch); rd=vec3(rd.x,rd.y*co-rd.z*s,rd.y*s+rd.z*co);
  float edge=1.;
  if(ro.y<.75){ vec3 lens=ro+rd*.8; edge=lens.y-height(lens.xz,7); }
  vec3 c = edge>0. ? above(ro,rd) : below(vec3(ro.x,min(ro.y,-.25)-uDeep*1.6,ro.z),rd,uv);
  if(ro.y<.75) c+=mix(CARO,PALE,.5)*exp(-abs(edge)*60.)*.5; // bright line where the lens meets the water
  c*=1.-.16*dot(uv*vec2(.55,.8),uv*vec2(.55,.8));
  c+=(hash(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))-.5)/200.;
  gl_FragColor=vec4(c,1.);
}`;

const NAMES = ["uRes", "uMouse", "uTime", "uDive", "uDeep", "uTintA", "uImpact", "uPitch", "uDrop", "uTint"];
const TINT = { potable: [0.1, 0.72, 0.47], unsafe: [0.9, 0.24, 0.27] };
const FOV = 0.42, DISTANCE = 4.6, CAMERA = 1.3;
const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));

function compile(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(shader));
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export function startScene(canvas, slot, result) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  const program = gl && compile(gl);
  if (!program) return false;
  const root = document.documentElement;
  root.classList.add("gl");
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(NAMES.map((name) => [name, gl.getUniformLocation(program, name)]));

  let quality = 0.7, slow = 0, last = 0, time = 8, moving = true, dirty = true;
  let place = { x: 1, y: 1.5, size: 1, pitch: -0.03 };
  const pointer = { x: 0, y: 0 }, now = { x: 0, y: 0, dive: 0, deep: 0, tint: 0 };
  let tint = TINT.potable;

  const section = result.closest("section");
  function testing() {
    const box = section.getBoundingClientRect();
    return box.top < innerHeight * 0.6 && box.bottom > innerHeight * 0.4;
  }

  function resize() {
    const width = root.clientWidth, height = innerHeight;
    // Never draw more than about 0.9 million pixels, so ordinary laptops stay smooth.
    const scale = quality * Math.min(1, Math.sqrt(900000 / (width * height * quality * quality)));
    canvas.width = Math.max(2, Math.round(width * scale));
    canvas.height = Math.max(2, Math.round(height * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    // Put the 3D droplet exactly where the page layout leaves room for it.
    const box = slot.getBoundingClientRect();
    const x = ((box.left + box.width / 2) / height) * 2 - width / height;
    const y = 1 - ((box.top + scrollY + box.height / 2) / height) * 2;
    const pitch = width < 992 ? 0.09 : -0.03; // on phones the horizon sits lower, below the text
    const size = clamp((box.height / height) * 1.9, 0.5, 1.12);
    place = { x: x * FOV * DISTANCE, y: Math.max(0.12 + size * 0.84, CAMERA + (y * FOV + pitch) * DISTANCE), size, pitch };
    dirty = true;
  }

  function draw(stamp) {
    requestAnimationFrame(draw);
    const gap = Math.min(stamp - last, 100);
    last = stamp;
    if (document.hidden) return;
    if (moving) {
      time += gap / 1000;
      // If the computer struggles, draw fewer pixels instead of stuttering.
      slow = slow * 0.95 + gap * 0.05;
      if (slow > 27 && quality > 0.3) { quality *= 0.82; slow = 14; resize(); }
    }
    const view = innerHeight, rest = Math.max(1, root.scrollHeight - view * 2);
    const goal = { x: pointer.x, y: pointer.y, dive: clamp(scrollY / view), deep: clamp((scrollY - view) / rest), tint: TINT[result.dataset.state] && testing() ? 1 : 0 };
    // The water only takes the result's colour around the prediction section.
    if (goal.tint) tint = TINT[result.dataset.state];
    let change = 0;
    for (const key in goal) {
      const step = (goal[key] - now[key]) * (moving ? 1 - Math.exp(-gap / 130) : 1);
      now[key] += step;
      change += Math.abs(step);
    }
    if (!moving && !dirty && change < 0.0001) return;
    dirty = false;
    const fall = clamp(now.dive / 0.5) ** 1.7;
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform2f(u.uMouse, now.x, now.y);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uDive, now.dive);
    gl.uniform1f(u.uDeep, now.deep);
    gl.uniform1f(u.uPitch, place.pitch);
    gl.uniform1f(u.uTintA, now.tint);
    gl.uniform3f(u.uTint, ...tint);
    gl.uniform1f(u.uImpact, clamp(1 - Math.abs(now.dive - 0.42) / 0.2));
    gl.uniform4f(u.uDrop, place.x, place.y + Math.sin(time * 1.1) * 0.05 - fall * (place.y + 1.4), 0, place.size);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  addEventListener("resize", resize);
  addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || !moving) return;
    pointer.x = (event.clientX / innerWidth) * 2 - 1;
    pointer.y = 1 - (event.clientY / innerHeight) * 2;
  }, { passive: true });
  canvas.addEventListener("webglcontextlost", () => root.classList.remove("gl"));
  resize();
  document.fonts?.ready.then(resize);
  requestAnimationFrame(draw);
  return { setMotion(on) { moving = on; slow = 14; dirty = true; } };
}
