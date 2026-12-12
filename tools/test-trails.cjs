const assert=require('node:assert/strict');
const fs=require('node:fs');
const core=require('../prototype/trails-core.js');
const pixels=(w,h,color)=>({width:w,height:h,data:new Uint8ClampedArray(Array.from({length:w*h},()=>[...color,255]).flat())});
let img=pixels(5,5,[255,255,255]);
for(let y=1;y<4;y++)for(let x=1;x<4;x++)img.data.set([240,200,20,255],(y*5+x)*4);
img.data.set([255,255,255,255],(2*5+2)*4);
core.removeBackground(img,'white');assert.equal(img.data[3],0);assert.equal(img.data[(2*5+2)*4+3],255,'enclosed white highlight survives');
img=pixels(5,5,[0,0,0]);img.data.set([255,220,30,255],(2*5+2)*4);core.removeBackground(img,'black');assert.equal(img.data[3],0);assert.equal(img.data[(2*5+2)*4+3],255);
img=pixels(2,2,[255,255,255]);img.data[3]=0;core.removeBackground(img,'auto');assert.equal(img.data[7],255,'existing alpha is preserved');
assert.equal(core.frameAt([90,110,80],95),1);assert.equal(core.frameAt([90,110,80],150,200),0,'speed and loop');
const normalized=core.normalize({rate:200,size:-1,opacity:NaN,spacing:0});assert.equal(normalized.rate,60);assert.equal(normalized.size,24);assert.equal(normalized.spacing,0);
const zh=JSON.parse(fs.readFileSync('prototype/i18n/zh-CN.json')).ui,en=JSON.parse(fs.readFileSync('prototype/i18n/en.json')).ui;
for(const key of Object.keys(zh).filter(k=>k.startsWith('trail')))assert(en[key],key+' has English text');
for(const id of ['bird-dance','bird-close','bird-round']){const asset=JSON.parse(fs.readFileSync('prototype/trails/'+id+'.json'));assert(asset.delays.length&&asset.delays.length<=90);assert(asset.width<=192&&asset.height<=192);}
console.log('PASS: connected background removal, protected highlights/alpha, frame timing/speed, bounds, bilingual labels and cached assets');

const v=core.normalize({rate:60,spacing:0,life:3000});
const playback=new core.Playback([90,90,90,90,90,90,90,90]);
playback.step(0,{x:0,y:0},v);
for(let i=1;i<=60;i++)playback.step(i*1000/60,{x:i*4,y:0},v);
assert.equal(playback.stamps.length,60,'60 emissions/s');
const first=playback.stamps[0],frozen=first.frame;
playback.step(1100,{x:240,y:0},v);assert.equal(first.frame,frozen,'old stamps never animate');
assert(new Set(playback.stamps.map(s=>s.frame)).size>1,'successive stamps advance the source');
const initial=first.x;for(let i=1;i<=30;i++)playback.step(1100+i*16,{x:240,y:i*4},{...v,follow:1});assert(first.x>initial&&first.y===0,'old stamps keep their birth direction when the cursor turns');
const run=points=>{const model=new core.Playback([90,90]);model.step(0,{x:0,y:0},{...v,follow:1});model.step(20,{x:20,y:0},{...v,follow:1});const stamp=model.stamps[0];for(let i=0;i<points.length;i++)model.step(40+i*20,points[i],{...v,follow:1});return stamp;};
const forward=run(Array.from({length:30},(_,i)=>({x:40+i*20,y:0}))),reverse=run(Array.from({length:30},(_,i)=>({x:-i*20,y:200}))),outside=run(Array(30).fill(null));
assert.equal(forward.x,reverse.x,'later cursor movement cannot pull an existing stamp');assert.equal(forward.y,reverse.y);assert.equal(forward.x,outside.x,'glide continues after leaving the preview');assert(forward.vx<5,'drag slows the stamp within a short time');
const glide={x:0,y:0,vx:350,vy:0},distances=[];for(let i=0;i<6;i++){const x=glide.x;core.glide(glide,100);distances.push(glide.x-x);}assert(distances.every((d,i)=>i===0||d<distances[i-1]),'successive glide distances shrink');assert(glide.x<44&&glide.x>40,'total drift is bounded');
console.log('PASS: 60Hz emission, static frames, independent inertia, shrinking speed, bounded drift and pointer-leave glide');

const pacer=new core.FramePacer();let time=0,draws=0;
const drive=(ms,gap,cost)=>{const end=time+ms;for(;time<end;time+=gap)if(pacer.ready(time)){draws++;pacer.record(time,cost);}};
drive(1000,1000/144,2);assert.equal(pacer.frameRate,60);assert(draws>=59&&draws<=61,'high-refresh displays never exceed 60 composites/s');
drive(1800,50,36);assert(pacer.frameRate<=20,'sustained slow rendering and timer stalls lower the composition rate');
const reduced=pacer.frameRate;drive(500,1000/60,2);assert.equal(pacer.frameRate,reduced,'brief recovery cannot cause frame-rate oscillation');
drive(18000,1000/60,2);assert.equal(pacer.frameRate,60,'sustained headroom gradually restores 60fps');
time+=1000;drive(200,1000/60,2);assert.equal(pacer.frameRate,60,'an idle gap does not count as sustained overload');
const slowPlayback=new core.Playback([90,90]),slowPacer=new core.FramePacer();let renderCount=0;
slowPlayback.step(0,{x:0,y:0},v);
for(let i=1;i<=180;i++){const now=i*1000/60;slowPlayback.step(now,{x:i*4,y:0},v);if(slowPacer.ready(now)){renderCount++;slowPacer.record(now,40);}}
assert.equal(slowPlayback.stamps.length,180,'lower composition rate retains the requested 60 emissions/s');
assert(renderCount<120,'overload actually skips composites instead of queuing catch-up frames');
slowPlayback.step(6100,null,v);assert.equal(slowPlayback.stamps.length,0,'expiry still follows elapsed time under reduced rendering');
console.log('PASS: 144Hz cap, measured overload backoff, recovery hysteresis, independent emissions and real-time expiry');
