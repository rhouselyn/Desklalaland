const canvas=document.querySelector('#art');
const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,powerPreference:'low-power',premultipliedAlpha:false});
const controls={time:document.querySelector('#time'),wind:document.querySelector('#wind'),light:document.querySelector('#light')};
let realTime=false,paused=false,elapsed=0,previous=0,frame=0,lastDraw=0;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const wallpaper=new URLSearchParams(location.search).has('wallpaper');
const preview=new URLSearchParams(location.search).has('preview');
if(wallpaper||preview)document.body.classList.add('wall');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const smooth=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x)};
const clock=minutes=>`${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(Math.floor(minutes%60)).padStart(2,'0')}`;
function updateControls(){
  const minute=realTime?new Date().getHours()*60+new Date().getMinutes():+controls.time.value;
  document.querySelector('#timeValue').textContent=clock(minute);
  document.querySelector('#windValue').textContent=controls.wind.value+'%';
  document.querySelector('#lightValue').textContent=controls.light.value+'%';
  document.querySelector('#real').classList.toggle('selected',realTime);
  document.querySelector('#fixed').classList.toggle('selected',!realTime);
  controls.time.disabled=realTime;
  return minute;
}
for(const input of Object.values(controls))input.addEventListener('input',()=>{updateControls();draw(performance.now())});
document.querySelector('#real').onclick=()=>{realTime=true;updateControls();draw(performance.now())};
document.querySelector('#fixed').onclick=()=>{realTime=false;updateControls();draw(performance.now())};
document.querySelector('#toggle').onclick=()=>{
  const hidden=document.body.classList.toggle('clean');
  document.querySelector('#panel').inert=hidden;
  document.querySelector('#panel').setAttribute('aria-hidden',String(hidden));
  document.querySelector('#toggle').textContent=hidden?'显示控制':'隐藏控制';
};
if(!gl){document.querySelector('#error').style.display='grid';throw Error('WebGL2 unavailable')}
const vertex=`#version 300 es
in vec2 aPosition;
void main(){gl_Position=vec4(aPosition,0.,1.);}`;
const fragment=`#version 300 es
precision highp float;
uniform sampler2D uPhoto;
uniform vec2 uSize;
uniform vec4 uRect;
uniform float uTime,uWind,uDay,uWarm,uTwilight,uNight,uLight;
out vec4 color;
float band(float x,float middle,float width){float a=(x-middle)/width;return exp(-a*a*2.);}
void main(){
  vec2 screen=vec2(gl_FragCoord.x/uSize.x,1.-gl_FragCoord.y/uSize.y);
  vec2 uv=(screen-uRect.xy)/uRect.zw;
  float edge=min(min(uv.x,1.-uv.x)*uRect.z*uSize.x,min(uv.y,1.-uv.y)*uRect.w*uSize.y);
  if(edge<0.){color=vec4(0.);return;}
  // Different crowns breathe at different rates; the anchored lower trunks barely move.
  float tip=1.-.85*smoothstep(.66,.98,uv.y);
  float ripple=sin(uTime*.37+uv.y*14.+sin(uv.x*10.)*1.3)*.58
              +sin(uTime*.23+uv.x*19.-uv.y*8.)*.31
              +sin(uTime*.53-uv.y*27.+uv.x*13.)*.11;
  float drift=sin(uTime*.16+uv.x*8.-uv.y*4.)*.7+sin(uTime*.28+uv.y*12.+uv.x*17.)*.3;
  vec2 displacement=vec2(ripple*3.8,drift*2.4)*uWind*(.2+.8*tip)/vec2(872.,1177.);
  vec3 photo=texture(uPhoto,clamp(uv+displacement,vec2(.001),vec2(.999))).rgb;
  float sky=smoothstep(.055,.20,photo.b-max(photo.r*.87,photo.g*.91))*smoothstep(.19,.38,photo.b);
  float foliage=1.-sky;
  // The original blue sky and detailed silhouette remain legible at every hour.
  photo=mix(photo,photo*vec3(1.16,.89,.68),uWarm*.64);
  photo=mix(photo,photo*vec3(.83,.88,1.12),uTwilight*.50);
  photo=mix(photo,photo*vec3(.43,.55,.84)*.63,uNight*.86);
  photo*=mix(1.,.78,uWarm)+uDay*.055;
  float warmth=uLight*uWarm;
  // A few faint sun paths cross the photographic gap only near golden hour.
  vec2 ray=uv-vec2(.48,.30);
  float spread=max(.07,ray.y+.13);
  float beam=(band(ray.x/spread,.33,.18)*.58+band(ray.x/spread,-.24,.105)*.41+band(ray.x/spread,.85,.075)*.23);
  beam*=smoothstep(.03,.25,ray.y)*(1.-smoothstep(.67,.95,ray.y));
  photo+=vec3(.16,.105,.039)*beam*warmth*(.34+.66*sky);
  float halo=exp(-dot((uv-vec2(.47,.34))*vec2(3.5,3.9),(uv-vec2(.47,.34))*vec2(3.5,3.9))*2.);
  photo+=vec3(.11,.086,.042)*halo*warmth*sky*.7;
  // Give direct sunlit leaves a restrained glint, without painting over bark.
  float highlights=smoothstep(.37,.74,dot(photo,vec3(.27,.61,.12)))*foliage;
  photo+=highlights*vec3(.085,.061,.021)*warmth;
  color=vec4(clamp(photo,0.,1.),smoothstep(0.,23.,edge));
}`;
function compile(type,source){const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));return shader}
const program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);
if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
gl.useProgram(program);
const vbo=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vbo);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
const attribute=gl.getAttribLocation(program,'aPosition');gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,2,gl.FLOAT,false,0,0);
const uniform=name=>gl.getUniformLocation(program,name);
const u={size:uniform('uSize'),rect:uniform('uRect'),time:uniform('uTime'),wind:uniform('uWind'),day:uniform('uDay'),warm:uniform('uWarm'),twilight:uniform('uTwilight'),night:uniform('uNight'),light:uniform('uLight')};
const photo=new Image();photo.src='assets/canopy-source.webp';
photo.onload=()=>{const texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,photo);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);resize();tick(performance.now())};
photo.onerror=()=>{document.querySelector('#error').textContent='照片加载失败，请通过程序预览地址打开。';document.querySelector('#error').style.display='grid'};
function resize(){const pixel=Math.min(devicePixelRatio||1,1.5);const w=Math.round(innerWidth*pixel),h=Math.round(innerHeight*pixel);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h)}draw(performance.now())}
addEventListener('resize',resize);
function draw(now){if(!photo.complete||!photo.naturalWidth)return;
 const w=canvas.width,h=canvas.height;const aspect=photo.naturalWidth/photo.naturalHeight;
 const fitW=Math.min(w,h*aspect),fitH=Math.min(h,w/aspect);
 const rw=fitW/w,rh=fitH/h;
 const minutes=updateControls(),hour=minutes/60;
 const day=smooth(5.4,8.2,hour)*(1.-smooth(17.3,20.3,hour));
 const golden=Math.max(smooth(5.6,6.9,hour)*(1.-smooth(8.2,10.,hour)),smooth(15.1,16.5,hour)*(1.-smooth(18.2,19.6,hour)));
 const twilight=Math.max(smooth(18.1,19.2,hour)*(1.-smooth(20.1,21.5,hour)),smooth(4.3,5.4,hour)*(1.-smooth(6.5,7.5,hour)));
 const night=1.-smooth(4.6,7.1,hour)*(1.-smooth(18.8,21.2,hour));
 gl.uniform2f(u.size,w,h);gl.uniform4f(u.rect,(1-rw)/2,(1-rh)/2,rw,rh);
 gl.uniform1f(u.time,elapsed);gl.uniform1f(u.wind,+controls.wind.value/100);
 gl.uniform1f(u.day,day);gl.uniform1f(u.warm,golden);gl.uniform1f(u.twilight,twilight);gl.uniform1f(u.night,night);
 gl.uniform1f(u.light,+controls.light.value/100);
 gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
 lastDraw=now;
}
function tick(now){const dt=previous?Math.min((now-previous)/1000,.1):0;previous=now;
 if(!paused&&!reduced.matches&&(!document.hidden)){elapsed+=dt;if(now-lastDraw>33)draw(now)}
 else if(now-lastDraw>5000)draw(now);
 frame=setTimeout(()=>requestAnimationFrame(tick),paused||document.hidden||reduced.matches?1000:32);
}
function setPaused(value){paused=value;previous=0;clearTimeout(frame);draw(performance.now());tick(performance.now())}
addEventListener('visibilitychange',()=>{previous=0;clearTimeout(frame);if(!document.hidden)draw(performance.now());tick(performance.now())});
addEventListener('message',e=>{if(e.source!==parent)return;const m=typeof e.data==='string'?JSON.parse(e.data):e.data;if(m?.t==='pause')setPaused(!!m.v);if(m?.t==='settings'&&m.v){for(const key of ['time','wind','light'])if(Number.isFinite(m.v[key]))controls[key].value=m.v[key];if(m.v.realTime===0||m.v.realTime===1)realTime=!!m.v.realTime;draw(performance.now())}});
if(window.chrome?.webview)window.chrome.webview.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.t==='pause')setPaused(!!m.v)}catch{}});
window.canopyPreview={draw,resize,setPaused,get elapsed(){return elapsed}};
