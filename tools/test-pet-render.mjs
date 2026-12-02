import assert from 'node:assert/strict';
const port=process.argv[2]||'9235';
const pages=await fetch(`http://127.0.0.1:${port}/json`).then(r=>r.json());
const page=pages.find(p=>p.type==='page'&&p.url.startsWith('http://tauri.localhost'));
assert(page,'pet WebView is loaded from bundled resources');
const socket=new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
const result=await new Promise((resolve,reject)=>{
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id===1){if(m.error)reject(Error(JSON.stringify(m.error)));else resolve(m.result);}};
 socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:`(()=>{const c=document.getElementById('pet-canvas');const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let pixels=0;for(let i=3;i<d.length;i+=4)if(d[i]>64)pixels++;return {width:c.width,height:c.height,pixels};})()`,returnByValue:true}}));
});
assert(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));
const metrics=result.result.value;assert(metrics.width>1&&metrics.height>1&&metrics.pixels>1000,JSON.stringify(metrics));
console.log('PASS: native WebView canvas has visible rendered pixels',JSON.stringify(metrics));
const animation=await new Promise((resolve,reject)=>{
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id===2){if(m.error)reject(Error(JSON.stringify(m.error)));else resolve(m.result);}};
 socket.send(JSON.stringify({id:2,method:'Runtime.evaluate',params:{expression:`(async()=>{
  const ctx=document.getElementById('pet-canvas').getContext('2d'),clear=ctx.clearRect;
  let count=0;ctx.clearRect=function(...args){count++;return clear.apply(this,args);};
  const pause=v=>window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'deskland-paused',payload:v});
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  try{
   for(let i=0;i<12;i++)await pause(false);
   await wait(150);count=0;await wait(1000);const frames=count;
   await pause(true);await wait(100);count=0;await wait(250);
   return {frames,pausedFrames:count};
  }finally{ctx.clearRect=clear;await pause(false);}
 })()`,awaitPromise:true,returnByValue:true}}));
});
const motion = await new Promise((resolve, reject) => {
 socket.onmessage = e => { const m = JSON.parse(e.data); if(m.id === 3) resolve(m.result); };
 socket.onerror = reject;
 socket.send(JSON.stringify({id:3,method:'Runtime.evaluate',params:{expression:`(async()=>{
   const ctx = document.getElementById('pet-canvas').getContext('2d');
   const curve = ctx.bezierCurveTo, ellipse = ctx.ellipse, text = ctx.fillText, clear = ctx.clearRect;
   const tips = {}, legends = {}, pupils = [];
   const eyeHeights = [];
   const emit = (event,payload)=>window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event,payload});
   const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms));
   let previousTip, chestCount=0;
   ctx.clearRect=function(...args){chestCount=0;return clear.apply(this,args);};
   let suited = false;
   ctx.bezierCurveTo = function(...args){
     // The lowest point of the moving jacket panel touches the key.
     if(suited && args[2]===-24 && args[4]===0){
       const transform=ctx.getTransform();
       const tip=transform.transformPoint(new DOMPoint(0,args[5]));
       if(previousTip && transform.e<previousTip.root){tips.left=tip;tips.right=previousTip.tip;}
       previousTip={root:transform.e,tip};
     }
     return curve.apply(this,args);
   };
   ctx.ellipse = function(...args){
     if(args[2]===19 && args[3]===23){
       pupils.push(args[0]);
       const transform=ctx.getTransform();
       if(pupils.length%2===1)eyeHeights.push({y:transform.f,scale:transform.d,chestCount,time:performance.now()});
     }
     if(args[2]===19 && args[3]===12){
       chestCount++;
       const transform=ctx.getTransform();
       const tip=transform.transformPoint(new DOMPoint(args[0],args[1]+args[3]));
       if(previousTip && transform.e<previousTip.root){
         tips.left=tip;tips.right=previousTip.tip;
       }
       previousTip={root:transform.e,tip};
     }
     return ellipse.apply(this,args);
   };
   ctx.fillText=function(label,x,y,...rest){
     if(x===0 && y===0) legends[label]=ctx.getTransform().transformPoint(new DOMPoint());
     return text.call(this,label,x,y,...rest);
   };
   try {
     async function sampleGaze(relX) {
       pupils.length=0;
       for(let i=0;i<15;i++){
         await emit('kuro-cursor',{relX,relY:0.5});await wait(16);
       }
       return pupils.slice();
     }
     const left=Math.min(...await sampleGaze(-1));
     const right=Math.max(...await sampleGaze(2));
     const settings=await window.__TAURI_INTERNALS__.invoke('get_settings');
     const errors=[],returns=[];
     const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
     for(const breed of ['shush','shush-suit']) for(const [layout,orientation] of [['108','viewer'],['65','cat']]){
       suited=breed==='shush-suit';
       await emit('kuro-settings',{...settings,catBreed:breed,keyboardLayout:layout,keyboardOrientation:orientation});
       await wait(150);
       const resting={...tips};
       const mirrored=orientation==='cat';
       for(const key of ['A','Q','P']){
         const side=(key==='P')!==mirrored?'right':'left';
         const vk=key.charCodeAt(0);
         await emit('kuro-input',{kind:'keyDown',vk,repeat:false});await wait(180);
         errors.push(distance(tips[side],legends[key]));
         await emit('kuro-input',{kind:'keyUp',vk});await wait(650);
         returns.push(distance(tips[side],resting[side]));
       }
       const aSide=mirrored?'right':'left', pSide=mirrored?'left':'right';
       for(const vk of [65,80]) await emit('kuro-input',{kind:'keyDown',vk,repeat:false});
       await wait(170);
       errors.push(distance(tips[aSide],legends.A),distance(tips[pSide],legends.P));
       await emit('kuro-input',{kind:'keyUp',vk:65});await wait(650);
       returns.push(distance(tips[aSide],resting[aSide]));
       errors.push(distance(tips[pSide],legends.P));
       await emit('kuro-input',{kind:'keyUp',vk:80});await wait(650);
     }
     suited=false;
     await emit('kuro-settings',{...settings,catBreed:'shush'});
     async function hoverAt(relX,relY,duration) {
       eyeHeights.length=0;
       const end=performance.now()+duration;
       do{
         // A click-through window still receives screen coordinates with overCat false.
         await emit('kuro-cursor',{relX,relY,overCat:false});
         await wait(16);
       }while(performance.now()<end);
       return eyeHeights.slice();
     }
     const idle=await hoverAt(-1,.5,850);
     const nod=await hoverAt(.5,.39,1450);
     const gazeCenter=pupils.at(-1);
     await hoverAt(.62,.39,180);
     const gazeStill=pupils.at(-1);
     const leaves=await hoverAt(.5,.81,850);
     const peaks=nod.filter((p,i)=>i>0&&i<nod.length-1&&p.y>idle.at(-1).y+3&&p.y>nod[i-1].y&&p.y>=nod[i+1].y);
     return {left,right,errors,returns,nodStart:nod[0].y,nodLow:Math.max(...nod.map(p=>p.y)),nodEnd:nod.at(-1).y,
       nodPeriods:peaks.slice(1).map((p,i)=>p.time-peaks[i].time),
       idle:idle.at(-1).y,leftHead:leaves.at(-1).y,constantScale:nod.every(p=>p.scale===idle.at(-1).scale),
       headInFront:nod.filter(p=>p.y>idle.at(-1).y+2).every(p=>p.chestCount===2),gazeCenter,gazeStill};
   } finally {ctx.bezierCurveTo=curve;ctx.ellipse=ellipse;ctx.fillText=text;ctx.clearRect=clear;}
 })()`,awaitPromise:true,returnByValue:true}}));
});
socket.close();
assert(!motion.exceptionDetails,JSON.stringify(motion.exceptionDetails));
const pose=motion.result.value;
assert(pose.right>pose.left+30 && pose.errors.every(d=>d<8) && pose.returns.every(d=>d<1),JSON.stringify(pose));
assert(pose.nodLow>pose.nodStart+4 && pose.constantScale, 'hovering must dip the head without scaling it: '+JSON.stringify(pose));
assert(pose.nodPeriods.length>0&&pose.nodPeriods.every(t=>t>650&&t<1000),'hover nod cycle should be about 0.8 seconds: '+JSON.stringify(pose));
assert(pose.headInFront, 'the nodding head must be drawn above both chest muscles');
assert.equal(pose.gazeStill,pose.gazeCenter,'pupils must keep looking forward while hovering');
assert(Math.abs(pose.leftHead-pose.idle)<.1, 'moving onto the keyboard must let the head settle');
console.log('PASS: pupils follow cursor; left/right chest contacts A/Q/P keycaps in both layouts and rebounds',pose);
assert(!animation.exceptionDetails,JSON.stringify(animation.exceptionDetails));
const frames=animation.result.value;
console.log('Native animation sample:',JSON.stringify(frames));
assert(frames.frames>0&&frames.frames<=35,'settings updates must keep the renderer at 30fps');
assert.equal(frames.pausedFrames,0,'pause must stop every render loop');
console.log('PASS: real renderer remains capped after repeated settings updates and stops when paused');
