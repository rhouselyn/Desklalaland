'use strict';
let trailState={v:{...DesklandTrailCore.defaults},assets:[],error:''},trailImporting=false,trailPreview=null,trailGeneration=0;
function receiveTrail(m){const changed=JSON.stringify(trailState.assets)!==JSON.stringify(m.assets)||trailState.v.asset!==m.v.asset;trailState={...trailState,...m,v:DesklandTrailCore.normalize(m.v)};if(changed)renderTrails();else updateTrailControls();}
function trailName(asset){return asset.builtin?t('trailName_'+asset.id.replace(/-/g,'_')):asset.name;}
function setTrail(key,value){trailState.v=DesklandTrailCore.normalize({...trailState.v,[key]:value});if(!host)localStorage.setItem('deskland-trail-settings',JSON.stringify(trailState.v));send({t:'trailSet',key,value});updateTrailControls();}
function updateTrailControls(){
  const v=trailState.v;$('trailEnabled').checked=v.enabled===1;
  for(const el of document.querySelectorAll('[data-trail-key]')){const key=el.dataset.trailKey;if(el.type==='checkbox'){el.checked=v[key]===1;continue;}if(el!==document.activeElement)el.value=v[key];el.previousElementSibling.querySelector('output').textContent=key==='speed'?(v[key]/100).toFixed(2)+'×':key==='life'?(v[key]/1000).toFixed(1)+' s':v[key]+({size:' px',opacity:'%',spacing:' px',rate:' /s'}[key]||'');}
  for(const el of document.querySelectorAll('[data-trail-asset]')){const selected=el.dataset.trailAsset===v.asset;el.classList.toggle('selected',selected);el.setAttribute('aria-pressed',String(selected));}
  $('trailStatus').textContent=trailImporting?t('trailConverting'):trailState.error?t(trailState.error):t(host?(v.enabled?'trailRunning':'trailOff'):'trailBrowser');
}
function renderTrails(){
  if(!$('trailList'))return;
  $('trailList').innerHTML=trailState.assets.map(asset=>`<button class="trail-option${asset.id===trailState.v.asset?' selected':''}" data-trail-asset="${escapePet(asset.id)}" aria-pressed="${asset.id===trailState.v.asset}"><span class="trail-art"><canvas width="192" height="160" data-trail-thumb="${escapePet(asset.id)}"></canvas></span><span class="pet-copy"><strong>${escapePet(trailName(asset))}</strong><small>${t(asset.delays.length>1?'trailAnimated':'trailStill')}</small></span></button>`).join('');
  for(const asset of trailState.assets){const img=new Image();img.onload=()=>{const c=document.querySelector(`[data-trail-thumb="${asset.id}"]`);if(!c)return;const r=c.getBoundingClientRect();if(!r.width||!r.height)return;const dpr=devicePixelRatio||1;c.width=Math.round(r.width*dpr);c.height=Math.round(r.height*dpr);const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);const s=Math.min(r.width*.8/asset.width,r.height*.8/asset.height),w=asset.width*s,h=asset.height*s;ctx.drawImage(img,0,0,asset.width,asset.height,(r.width-w)/2,(r.height-h)/2,w,h);};img.src=asset.url;}
  const ranges=[['rate',1,60,1],['size',24,256,1],['opacity',5,100,1],['speed',25,400,5],['life',200,3000,100],['spacing',0,100,1]];
  $('trailControls').innerHTML=ranges.map(([key,min,max,step])=>`<div class="pet-field"><label for="trail-${key}">${t('trail_'+key)}<output></output></label><input id="trail-${key}" type="range" data-trail-key="${key}" min="${min}" max="${max}" step="${step}"></div>`).join('');
  $('trailControls').insertAdjacentHTML('beforeend',`<div class="pet-field"><label class="switch-row"><span>${t('trail_follow')}</span><input type="checkbox" data-trail-key="follow"><i class="switch"></i></label><p class="trail-hint">${t('trailFollowHint')}</p></div>`);
  $('trailDelete').disabled=!trailState.assets.some(a=>a.id===trailState.v.asset&&!a.builtin);updateTrailControls();
  if(desklandSection==='trails')startTrailPreview();
}
function stopTrailPreview(){trailGeneration++;trailPreview?.();trailPreview=null;}
async function startTrailPreview(){
  stopTrailPreview();const generation=trailGeneration,canvas=$('trailPreview'),asset=trailState.assets.find(a=>a.id===trailState.v.asset);if(!asset)return;
  const img=new Image();img.src=asset.url;try{await img.decode();}catch{return;}if(generation!==trailGeneration)return;
  const ctx=canvas.getContext('2d'),playback=new DesklandTrailCore.Playback(asset.delays),pacer=new DesklandTrailCore.FramePacer();let pointer=null,raf=0;
  const move=e=>{const r=canvas.getBoundingClientRect();pointer={x:e.clientX-r.left,y:e.clientY-r.top};};const leave=()=>{pointer=null;};
  canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerleave',leave);
  function draw(now){
    raf=requestAnimationFrame(draw);
    const r=canvas.getBoundingClientRect(),dpr=devicePixelRatio||1,pw=Math.round(r.width*dpr),ph=Math.round(r.height*dpr);if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
    const v=trailState.v,stamps=playback.step(now,pointer,{...v,spacing:v.spacing/dpr});
    if(!pacer.ready(now))return;
    const start=performance.now();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,r.width,r.height);
    for(const stamp of stamps){const age=now-stamp.born,frame=stamp.frame,scale=v.size/(dpr*Math.max(asset.width,asset.height)),w=asset.width*scale,h=asset.height*scale;ctx.globalAlpha=v.opacity/100*Math.min(1,(v.life-age)/(v.life*.45));ctx.drawImage(img,(frame%asset.cols)*asset.width,Math.floor(frame/asset.cols)*asset.height,asset.width,asset.height,stamp.x-w/2,stamp.y-h/2,w,h);}
    ctx.globalAlpha=1;
    if(stamps.length)pacer.record(now,performance.now()-start);
  }
  raf=requestAnimationFrame(draw);trailPreview=()=>{cancelAnimationFrame(raf);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerleave',leave);ctx.clearRect(0,0,canvas.width,canvas.height);};
}
// Public API: Blob/File -> portable PNG atlas + per-frame timing -> native/local library.
window.DesklandTrails={convert:DesklandTrailCore.convert,async importMedia(file,options={}){
  if(trailImporting)throw Error('trailConverting');trailImporting=true;trailState.error='';updateTrailControls();
  try{const asset=await DesklandTrailCore.convert(file,options);if(host)send({t:'trailImport',...asset});else{
    const id='custom-'+crypto.randomUUID().replaceAll('-',''),entry={...asset,id,builtin:false,url:asset.png};delete entry.png;
    const saved=JSON.parse(localStorage.getItem('deskland-trail-assets')||'[]');saved.push(entry);localStorage.setItem('deskland-trail-assets',JSON.stringify(saved));trailState.assets.push(entry);setTrail('asset',id);renderTrails();
  }return asset;}catch(error){trailState.error=error.name==='QuotaExceededError'?'trailStorageError':/^trail/.test(error.message)?error.message:'trailDecodeError';throw error;}finally{trailImporting=false;updateTrailControls();}
}};
document.getElementById('trailsTab').addEventListener('click',()=>showDesklandSection('trails'));
document.getElementById('trailEnabled').addEventListener('change',e=>setTrail('enabled',Number(e.target.checked)));
document.getElementById('trailControls').addEventListener('input',e=>{if(e.target.dataset.trailKey)setTrail(e.target.dataset.trailKey,e.target.type==='checkbox'?Number(e.target.checked):+e.target.value);});
document.getElementById('trailList').addEventListener('click',e=>{const card=e.target.closest('[data-trail-asset]');if(card){setTrail('asset',card.dataset.trailAsset);renderTrails();}});
document.getElementById('trailImport').addEventListener('click',()=>$('trailFile').click());
document.getElementById('trailFile').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{await DesklandTrails.importMedia(file,{background:$('trailBackground').value,tolerance:+$('trailTolerance').value,start:+$('trailStart').value,duration:+$('trailDuration').value,fps:+$('trailFps').value});}catch{/* status explains the error */}});
document.getElementById('trailDelete').addEventListener('click',()=>{const id=trailState.v.asset;if(host)send({t:'trailDelete',id});else{try{const assets=JSON.parse(localStorage.getItem('deskland-trail-assets')||'[]').filter(a=>a.id!==id);localStorage.setItem('deskland-trail-assets',JSON.stringify(assets));trailState.assets=trailState.assets.filter(a=>a.id!==id);setTrail('asset','bird-dance');renderTrails();}catch{trailState.error='trailStorageError';updateTrailControls();}}});
document.getElementById('trailReset').addEventListener('click',()=>{trailState.v={...DesklandTrailCore.defaults};send({t:'trailReset'});if(!host)localStorage.setItem('deskland-trail-settings',JSON.stringify(trailState.v));renderTrails();});
async function loadBrowserTrails(){if(host)return;const assets=await Promise.all(['bird-dance','bird-close','bird-round'].map(async id=>({...await fetch('trails/'+id+'.json').then(r=>r.json()),id,builtin:true,url:'trails/'+id+'.png'})));try{trailState.v=DesklandTrailCore.normalize(JSON.parse(localStorage.getItem('deskland-trail-settings')||'{}'));assets.push(...JSON.parse(localStorage.getItem('deskland-trail-assets')||'[]'));}catch{trailState.error='trailStorageError';}trailState.assets=assets;renderTrails();}
