'use strict';
// Shared by the settings preview and the public media import interface.
(function(root){
  const defaults={enabled:0,asset:'bird-dance',rate:12,size:80,opacity:85,speed:100,life:800,spacing:12,follow:0};
  function normalize(input={}){
    const v={...defaults,...input};
    for(const [key,min,max] of [['rate',1,60],['size',24,256],['opacity',5,100],['speed',25,400],['life',200,3000],['spacing',0,100]])v[key]=Math.round(Math.max(min,Math.min(max,Number.isFinite(Number(v[key]))?Number(v[key]):defaults[key])));
    v.enabled=Number(v.enabled)===1?1:0;v.follow=Number(v.follow)===1?1:0;return v;
  }
  // Only remove background connected to the image boundary; dark eyes stay intact.
  function removeBackground(image,mode='auto',tolerance=42){
    if(mode==='keep')return image;
    const {width:w,height:h,data:d}=image,n=w*h;
    const corners=[0,(w-1)*4,(h-1)*w*4,(n-1)*4];
    if(mode==='auto'&&corners.some(i=>d[i+3]<250))return image;
    const color=mode==='white'?[255,255,255]:mode==='black'?[0,0,0]:[0,1,2].map(c=>Math.round(corners.reduce((s,i)=>s+d[i+c],0)/4));
    if(mode==='auto'&&corners.some(i=>Math.hypot(...color.map((c,j)=>d[i+j]-c))>tolerance))return image;
    const queue=new Int32Array(n),seen=new Uint8Array(n);let head=0,tail=0;
    const push=i=>{if(i<0||i>=n||seen[i])return;seen[i]=1;const p=i*4;if(d[p+3]===0||Math.hypot(d[p]-color[0],d[p+1]-color[1],d[p+2]-color[2])<=tolerance){queue[tail++]=i;d[p+3]=0;}};
    for(let x=0;x<w;x++){push(x);push((h-1)*w+x);}for(let y=0;y<h;y++){push(y*w);push(y*w+w-1);}
    while(head<tail){const i=queue[head++],x=i%w;if(x)push(i-1);if(x<w-1)push(i+1);push(i-w);push(i+w);}
    return image;
  }
  async function convert(file,options={}){
    if(!(file instanceof Blob)||!file.size||file.size>40*1024*1024)throw Error('trailFileError');
    const fps=Math.max(1,Math.min(30,Number(options.fps)||15)),start=Math.max(0,Math.min(86400,Number(options.start)||0)),duration=Math.max(.1,Math.min(6,Number(options.duration)||3));
    const edge=192,frames=[],delays=[];let width,height;
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    function capture(source,delay){
      if(!width){const w=source.displayWidth||source.videoWidth||source.naturalWidth||source.width,h=source.displayHeight||source.videoHeight||source.naturalHeight||source.height;if(!w||!h||w*h>40000000)throw Error('trailDecodeError');const s=Math.min(1,edge/Math.max(w,h));width=canvas.width=Math.max(1,Math.round(w*s));height=canvas.height=Math.max(1,Math.round(h*s));}
      ctx.clearRect(0,0,width,height);ctx.drawImage(source,0,0,width,height);
      const data=removeBackground(ctx.getImageData(0,0,width,height),options.background||'auto',Number(options.tolerance)||42);
      frames.push(data);delays.push(Math.max(20,Math.round(delay)));
    }
    const url=URL.createObjectURL(file);let decoder;
    const wait=(target,event,action)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>done(Error('trailDecodeError')),15000);const good=()=>done(),bad=()=>done(Error('trailDecodeError'));function done(error){clearTimeout(timer);target.removeEventListener(event,good);target.removeEventListener('error',bad);error?reject(error):resolve();}target.addEventListener(event,good,{once:true});target.addEventListener('error',bad,{once:true});try{action();}catch(e){done(e);}});
    try{
      if(file.type==='image/gif'||/\.gif$/i.test(file.name||'')){
        if(!root.ImageDecoder)throw Error('trailGifUnsupported');
        decoder=new ImageDecoder({data:await file.arrayBuffer(),type:'image/gif'});await decoder.tracks.ready;
        let time=0,next=start*1000,sampleTime=0;
        for(let i=0;i<decoder.tracks.selectedTrack.frameCount&&frames.length<90;i++){
          const {image}=await decoder.decode({frameIndex:i});
          try{const delay=(image.duration||100000)/1000;if(time+delay>next&&next<(start+duration)*1000){const at=next;if(frames.length)delays[delays.length-1]=Math.max(20,Math.round(at-sampleTime));capture(image,delay);sampleTime=at;next+=Math.ceil((time+delay-next)/(1000/fps))*1000/fps;}time+=delay;if(time>=(start+duration)*1000)break;}finally{image.close();}
        }
        if(frames.length)delays[delays.length-1]=Math.max(20,Math.round(Math.min(time,(start+duration)*1000)-sampleTime));
      }else if(file.type.startsWith('video/')||/\.(mp4|webm|mov|m4v)$/i.test(file.name||'')){
        const video=document.createElement('video');video.muted=true;video.preload='auto';
        try{await wait(video,'loadeddata',()=>{video.src=url;video.load();});
          const end=Math.min(video.duration,start+duration);if(!Number.isFinite(end)||start>=end)throw Error('trailRangeError');
          for(let time=start;time<end-0.001&&frames.length<90;time+=1/fps){if(Math.abs(video.currentTime-time)>.001)await wait(video,'seeked',()=>video.currentTime=time);capture(video,1000/fps);}
        }finally{video.removeAttribute('src');video.load();}
      }else{
        const img=new Image();await wait(img,'load',()=>img.src=url);capture(img,1000);
      }
      if(!frames.length)throw Error('trailRangeError');
      const cols=Math.min(10,frames.length),atlas=document.createElement('canvas');atlas.width=width*cols;atlas.height=height*Math.ceil(frames.length/cols);
      const ac=atlas.getContext('2d');frames.forEach((frame,i)=>ac.putImageData(frame,(i%cols)*width,Math.floor(i/cols)*height));
      return {name:(file.name||'Trail').replace(/\.[^.]+$/,'').slice(0,60),width,height,cols,delays,png:atlas.toDataURL('image/png')};
    }finally{decoder?.close();URL.revokeObjectURL(url);}
  }
  function frameAt(delays,age,speed=100){const total=delays.reduce((a,b)=>a+b,0);let time=(age*speed/100)%total;for(let i=0;i<delays.length;i++){if(time<delays[i])return i;time-=delays[i];}return 0;}
  function glide(stamp,dt){
    const decay=Math.exp(-8*Math.max(0,dt)/1000),travel=(1-decay)/8;
    stamp.x+=stamp.vx*travel;stamp.y+=stamp.vy*travel;stamp.vx*=decay;stamp.vy*=decay;
  }
  class FramePacer {
    constructor(){this.rates=[60,45,30,24,20,15];this.level=0;this.next=0;this.lastTick=-1;this.tickMs=0;this.costMs=0;this.overload=this.spare=-1;}
    get frameRate(){return this.rates[this.level];}
    ready(now){
      if(this.lastTick>=0){const gap=now-this.lastTick;
        if(gap>0&&gap<250)this.tickMs=this.tickMs?this.tickMs+(gap-this.tickMs)*.1:gap;
        else if(gap>=250){this.tickMs=0;this.overload=this.spare=-1;this.next=now;}
      }
      this.lastTick=now;if(now+.01<this.next)return false;
      const period=1000/this.frameRate;this.next=this.next===0||now-this.next>period*2?now+period:this.next+period;return true;
    }
    record(now,milliseconds){
      this.costMs=this.costMs?this.costMs+(milliseconds-this.costMs)*.15:milliseconds;
      let period=1000/this.frameRate;
      if(this.costMs>period*.75||this.tickMs>period*1.2){
        this.spare=-1;if(this.overload<0)this.overload=now;
        if(now-this.overload<500||this.level===this.rates.length-1)return;
        do{this.level++;period=1000/this.frameRate;}while(this.level<this.rates.length-1&&(this.costMs>period*.7||this.tickMs>period*1.1));
      }else{
        this.overload=-1;
        if(this.level===0||this.costMs>500/this.rates[this.level-1]||this.tickMs>1100/this.rates[this.level-1]){this.spare=-1;return;}
        if(this.spare<0)this.spare=now;
        if(now-this.spare<3000)return;
        this.level--;
      }
      this.next=now+1000/this.frameRate;this.overload=this.spare=-1;
    }
  }
  class Playback {
    constructor(delays){this.delays=delays;this.stamps=[];this.mediaTime=0;this.nextEmit=0;this.previous=null;this.lastTime=null;this.emitted=null;this.moving=false;}
    step(now,pointer,v){
      const old=this.previous,dt=this.lastTime===null?0:Math.max(0,now-this.lastTime),moved=pointer&&old&&(pointer.x!==old.x||pointer.y!==old.y);this.lastTime=now;
      if(moved){
        if(!this.moving)this.nextEmit=now;
        const interval=1000/v.rate;let count=0;
        this.nextEmit=Math.max(this.nextEmit,now-interval*3);
        while(this.nextEmit<=now+.001&&count++<4){
          const f=Math.max(0,Math.min(1,(this.nextEmit-old.time)/(dt||1))),x=old.x+(pointer.x-old.x)*f,y=old.y+(pointer.y-old.y)*f;
          if(!this.emitted||Math.hypot(x-this.emitted.x,y-this.emitted.y)>=v.spacing){
            if(this.stamps.length>=192)this.stamps.shift();
            this.stamps.push({x,y,vx:(pointer.x-old.x)/(dt||1)*350,vy:(pointer.y-old.y)/(dt||1)*350,born:this.nextEmit,frame:frameAt(this.delays,this.mediaTime+dt*f,v.speed)});this.emitted={x,y};
          }
          this.nextEmit+=interval;
        }
        this.mediaTime+=dt;
      }
      this.moving=!!moved;this.previous=pointer?{...pointer,time:now}:null;
      this.stamps=this.stamps.filter(s=>now-s.born<v.life);
      if(v.follow)for(const stamp of this.stamps)glide(stamp,Math.max(0,now-Math.max(now-dt,stamp.born)));
      return this.stamps;
    }
  }
  root.DesklandTrailCore={defaults,normalize,removeBackground,convert,frameAt,glide,Playback,FramePacer};
  if(typeof module!=='undefined')module.exports=root.DesklandTrailCore;
})(typeof window==='undefined'?globalThis:window);
