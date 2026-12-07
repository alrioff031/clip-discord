// Compression en un seul passage : la vidéo est encodée par tranches de quelques secondes, et le débit de chaque
// tranche est ajusté selon la place restante. Une tranche ratée (appli mise en pause par le téléphone) est refaite seule.
import {Input,ALL_FORMATS,BlobSource,BufferSource,Output,Mp4OutputFormat,BufferTarget,Conversion,VideoSampleSink,EncodedPacketSink,EncodedPacket,EncodedVideoPacketSource,EncodedAudioPacketSource} from 'mediabunny';

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const visible=()=>document.hidden?new Promise(r=>{const f=()=>{if(!document.hidden){document.removeEventListener('visibilitychange',f);r()}};document.addEventListener('visibilitychange',f)}):Promise.resolve();
const same=(a,b)=>{if(!a||!b)return a===b;a=bytes(a);b=bytes(b);return a.length===b.length&&a.every((x,i)=>x===b[i])};
const bytes=x=>x instanceof ArrayBuffer?new Uint8Array(x):new Uint8Array(x.buffer,x.byteOffset,x.byteLength);
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const halt=s=>{if(s.aborted)throw new DOMException('annulé','AbortError')};

async function pickCodec(width,height,framerate,bitrate){
  const px=width*height,lv=px>1280*736?(framerate>31?['2a','2a']:['28','2a']):framerate>31?['20','2a']:['1f','28'];
  for(const pr of['6400','4d00','42e0'])for(const l of lv){
    const c={codec:'avc1.'+pr+l,width,height,bitrate,framerate,latencyMode:'quality',bitrateMode:'variable',avc:{format:'avc'}};
    try{if((await VideoEncoder.isConfigSupported(c)).supported)return c}catch{}
  }
  throw Error('encodeur');
}

async function audioPart(file,trim,audio,signal){
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
  try{
    const target=new BufferTarget(),conv=await Conversion.init({input,output:new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target}),tracks:'primary',showWarnings:false,video:{discard:true},audio,copy:{shiftTolerance:.1},trim});
    if(!conv.isValid||!conv.utilizedTracks.some(t=>t.isAudioTrack()))return null;
    signal.addEventListener('abort',()=>conv.cancel(),{once:true});
    await conv.execute();
    const out=new Input({source:new BufferSource(target.buffer),formats:ALL_FORMATS}),t=await out.getPrimaryAudioTrack();
    if(!t)return null;
    const packets=[];let size=0;
    for await(const p of new EncodedPacketSink(t).packets())if(p.timestamp>-1e-3){packets.push(p.timestamp<0?p.clone({timestamp:0}):p);size+=p.byteLength}
    return packets.length?{packets,size,codec:await t.getCodec(),config:await t.getDecoderConfig()}:null;
  }finally{input.dispose?.()}
}

export async function compress({file,info,start,end,side,fps,audio,aim,hard,gain,capRate,signal,progress,steady,note=()=>{}}){
  const dur=end-start;
  const sound=audio?await audioPart(file,{start,end},audio,signal):null;halt(signal);
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
  const track=await input.getPrimaryVideoTrack(),rot=await track.getRotation();
  const short=Math.min(info.w,info.h),k=Math.min(1,side/short),turned=rot%180!==0;
  const resize=k<1||info.w%2||info.h%2;
  // Sans changement de taille, les images passent directement du décodeur à l'encodeur : c'est le chemin rapide.
  const W=resize?Math.round(info.w*k/2)*2:turned?info.h:info.w,H=resize?Math.round(info.h*k/2)*2:turned?info.w:info.h;
  const out=Math.min(fps,info.fps*1.02),thin=info.fps>fps*1.15;
  const overhead=20e3+dur*(out+50)*14,budget=aim-(sound?sound.size:0)-overhead;
  if(budget<1e5)throw Error('toobig');
  const base=await pickCodec(W,H,Math.round(out),Math.round(clamp(budget*8/dur,1e5,4e7)));
  const n=Math.max(1,Math.round(dur/clamp(dur/10,2,5))),cut=i=>dur*i/n;
  const parts=[];let trimming=false,first=null,canvas=null,ctx=null,enc=null,it=null,held=null,tick=0;
  if(resize){canvas=new OffscreenCanvas(W,H);ctx=canvas.getContext('2d',{alpha:false})}

  // Durée qui tiendrait dans la limite, pour le conseil affiché.
  const dense=size=>Object.assign(Error('trop dense'),{need:Math.max(5,Math.floor(dur*hard/size*.93))});
  function rewind(){held?.close();held=null;const i=it;it=null;i?.return?.().catch(()=>{})}
  function drop(){try{enc?.close()}catch{}enc=null;held?.close();held=null;const i=it;it=null;i?.return?.().catch(()=>{})}
  // Encode les images de la tranche [a,b[ et renvoie ses paquets.
  async function slice(a,b,bitrate,job){
    const got={packets:[],size:0,bad:null};
    if(!enc){
      const me=enc=new VideoEncoder({
        output:(c,m)=>{const s=me.sink;if(!s)return;const d=m?.decoderConfig;if(d){if(!first)first=d;else if(!same(first.description,d.description))s.bad=Error('sps')}
          s.packets.push(EncodedPacket.fromEncodedChunk(c));s.size+=c.byteLength},
        error:e=>{me.err=e}});
    }
    const me=enc;me.sink=got;me.err=null;if(!steady||!me.on){me.configure({...base,bitrate:Math.round(bitrate)});me.on=true}
    if(!it){it=new VideoSampleSink(track).samples(start+a,end);held=null}
    const mine=it;let key=true,next=Math.ceil(a*out-.3);
    for(;;){
      if(job.dead)return null;halt(signal);if(me.err)throw me.err;
      let s=held;held=null;
      if(!s){const r=await mine.next();if(job.dead){r.value?.close();return null}if(r.done)break;s=r.value}
      const t=s.timestamp-start;
      if(t>=b-1e-4){held=s;break}
      let ts=Math.max(a,t);
      if(thin){if(t<next/out-.3/out){s.close();continue}ts=Math.max(a,next/out);if(ts>=b-1e-3){held=s;break}next=Math.max(next,Math.floor(t*out+.3))+1}
      let f;
      const tm={timestamp:Math.round(ts*1e6),duration:Math.round(1e6/out)};
      try{
        if(resize){s.draw(ctx,0,0,W,H);f=new VideoFrame(canvas,tm)}
        else{const v=s.toVideoFrame();try{f=new VideoFrame(v,tm)}finally{v.close()}}
      }finally{s.close()}
      try{me.encode(f,{keyFrame:key})}finally{f.close()}
      key=false;tick=performance.now();if(!trimming)progress(Math.min(1,ts/dur));
      while(me.encodeQueueSize>8&&!me.err&&!job.dead)await new Promise(r=>{const w=setTimeout(r,12);me.addEventListener('dequeue',()=>{clearTimeout(w);r()},{once:true})});
    }
    await me.flush();if(me.err)throw me.err;if(got.bad)throw got.bad;tick=performance.now();
    return got;
  }
  // Refait la tranche si l'encodeur a été coupé ou s'est figé pendant que l'appli était en arrière-plan.
  async function safe(a,b,bitrate){
    for(let tries=0;;){
      const job={dead:false};let hid=document.hidden;const mark=()=>{if(document.hidden)hid=true;else tick=performance.now()};
      document.addEventListener('visibilitychange',mark);tick=performance.now();let timer;
      try{
        const stalled=new Promise((_,no)=>{timer=setInterval(()=>{if(signal.aborted)no(new DOMException('annulé','AbortError'));else if(!document.hidden&&performance.now()-tick>12e3)no(Error('figé'))},500)});
        return await Promise.race([slice(a,b,bitrate,job),stalled]);
      }catch(e){
        job.dead=true;drop();if(signal.aborted)halt(signal);
        if(e.message==='sps'||(!hid&&++tries>1)||(hid&&++tries>6))throw e;
        note('tranche '+a.toFixed(0)+' s refaite : '+(e.name||'')+' '+e.message);console.warn('tranche refaite',e);await visible();await sleep(400);
      }finally{clearInterval(timer);document.removeEventListener('visibilitychange',mark)}
    }
  }

  try{
    let g=gain||0,spent=0;
    for(let i=0;i<n;i++){
      const a=cut(i),b=cut(i+1),left=dur-a,mean=budget/dur,even=(budget-spent)/left;
      // Prudence sur la fin : les dernières tranches n'ont plus de suite pour compenser un écart.
      const want=clamp(Math.min(even*(n-i<=3&&n>3?.95:1),capRate/8),mean*.15,mean*1.7);
      const asked=clamp(want*8/(g||1),1e5,4e7),got=await safe(a,b,asked);
      const real=got.size*8/(b-a),seen=clamp(real/asked,.3,4),prev=parts.at(-1);
      g=g?g*.45+seen*.55:seen;spent+=got.size;parts.push({a,b,asked,real,...got});
      note(Math.round(a)+' s : '+Math.round(asked/1e3)+' demandé, '+Math.round(real/1e3)+' obtenu');
      // Décision rapide : si l'encodeur ne descend plus, inutile d'aller au bout à cette taille d'image.
      if(prev&&i<=n/2&&spent*dur/b>hard*1.15&&asked<prev.asked*.8&&real>prev.real*.88)throw dense(spent*dur/b);
      if(prev&&spent*dur/b>hard*1.7)throw dense(spent*dur/b);
    }
    const total=()=>parts.reduce((s,p)=>s+p.size,0)+(sound?sound.size:0)+overhead;
    note('total '+Math.round(total()/1e3)+' ko');
    // Léger dépassement : on ne refait que la tranche la plus lourde, jamais toute la vidéo.
    trimming=true;
    let stuck=0;
    for(let r=0;r<8&&stuck<2&&total()>hard;r++){
      const over=total()-hard+15e4,p=parts.reduce((x,y)=>y.size>x.size?y:x);rewind();
      const asked=Math.max(1e5,p.asked*clamp((p.size-over)/p.size*.95,.35,.85)),got=await safe(p.a,p.b,asked);
      note('retouche '+Math.round(p.a)+' s : '+Math.round(p.size/1e3)+' vers '+Math.round(got.size/1e3)+' ko');
      if(got.size>p.size*.95)stuck++;
      if(got.size<p.size)Object.assign(p,got,{asked});
    }
    drop();
    if(total()>hard)throw dense(total());
    const target=new BufferTarget(),o=new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target});
    const vs=new EncodedVideoPacketSource('avc');o.addVideoTrack(vs,resize?{}:{rotation:rot});
    let as=null;if(sound){as=new EncodedAudioPacketSource(sound.codec);o.addAudioTrack(as)}
    await o.start();
    const vp=parts.flatMap(p=>p.packets),ap=sound?sound.packets:[];let vi=0,ai=0;
    // Paquets entrelacés dans l'ordre du temps.
    while(vi<vp.length||ai<ap.length){
      if(ai>=ap.length||(vi<vp.length&&vp[vi].timestamp<=ap[ai].timestamp)){await vs.add(vp[vi],vi?undefined:{decoderConfig:first});vi++}
      else{await as.add(ap[ai],ai?undefined:{decoderConfig:sound.config});ai++}
    }
    vs.close();as?.close();await o.finalize();
    if(target.buffer.byteLength>hard*1.01)throw dense(target.buffer.byteLength);
    return{blob:new Blob([target.buffer],{type:'video/mp4'}),mute:!!audio&&!sound,gain:g,parts:parts.map(p=>[Math.round(p.asked/1e3),Math.round(p.size*8/(p.b-p.a)/1e3)])};
  }finally{drop();input.dispose?.()}
}
