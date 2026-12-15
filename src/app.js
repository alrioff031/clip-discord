import {Input,ALL_FORMATS,BlobSource,Output,Mp4OutputFormat,BufferTarget,Conversion,ConversionCanceledError,Quality,canEncodeAudio,canEncodeVideo,CanvasSink} from 'mediabunny';
import * as direct from './direct.js';
import {compress} from './fast.js';
const SOLO=document.documentElement.hasAttribute('data-solo');
const $=id=>document.getElementById(id), MO=1e6;
const mmss=t=>{t=Math.max(0,t);const m=Math.floor(t/60),s=Math.floor(t%60);return m+':'+String(s).padStart(2,'0')};
const mo=b=>(b/MO).toLocaleString('fr-FR',{maximumFractionDigits:1})+' Mo';
const vid=$('vid'),from=$('from'),to=$('to');
let now='',clips=[],ctl=null;
let file=null,info=null,url=null,outUrl=null,blob=null,conv=null,stop=false,wake=null;
// Discord gratuit : 20 Mo. On vise 19,2, on accepte de 18,6 à 19,6.
const CAP=20,AIM=19.2*MO,LOW=18.6*MO,MAX=19.6*MO;
const cap=()=>CAP,maxBytes=()=>MAX;
// Durée maximale d'un clip, en secondes.
const LONG=50;
// Limite réelle de Discord : 20 Mio, soit 20,97 millions d'octets. On vise 19,2 et on accepte jusqu'à 20,6.
const HARD=20.6*MO;
let diary=[];
const jot=t=>{diary.push(t);if(diary.length>60)diary.shift();const e=$('diary');if(e)e.textContent=diary.join('\n')};

// Certains Android n'encodent le H.264 qu'en profil Baseline : on y bascule si le profil High est refusé.
async function baseline(){
  if(baseline.done||typeof VideoEncoder==='undefined')return;baseline.done=true;
  const is=VideoEncoder.isConfigSupported.bind(VideoEncoder),ok=async codec=>{try{return(await is({codec,width:1280,height:720,bitrate:3e6,framerate:30})).supported}catch{return false}};
  if(await ok('avc1.640020')||!await ok('avc1.42E020'))return;
  const fix=c=>/^avc1\.(64|4d)/i.test(c?.codec)?{...c,codec:'avc1.42E0'+c.codec.slice(-2)}:c;
  const conf=VideoEncoder.prototype.configure;
  VideoEncoder.isConfigSupported=c=>is(fix(c));
  VideoEncoder.prototype.configure=function(c){return conf.call(this,fix(c))};
}

function blocks(used){
  const n=cap(),el=$('blocks');$('ccap').textContent=n+' Mo';
  if(el.children.length!==n){el.innerHTML='<i></i>'.repeat(n);[...el.children].forEach((b,i)=>b.style.setProperty('--c',i>15?'var(--mn)':'var(--bl)'))}
  [...el.children].forEach((b,i)=>b.style.setProperty('--f',Math.max(0,Math.min(1,used-i)).toFixed(2)));
}
function show(step){for(const s of ['edit','work','done'])$(s).hidden=s!==step;$('pick').hidden=!!step;now=step;document.documentElement.dataset.step=step||'home';preview();paint()}
function fail(t){$('err').textContent=t;$('err').hidden=!t}
function read(a,b){delete $('big').dataset.u;$('big').textContent=a;$('small').textContent=b}

// [petit côté, images/s, débit vidéo minimal, mot]
const LADDER=[[1080,60,6.5e6,'très nette'],[1080,30,2e6,'très nette'],[720,60,3.2e6,'nette'],[720,30,1.2e6,'nette'],[540,30,9e5,'correcte'],[480,30,5.5e5,'moyenne'],[360,30,0,'faible']];
function plan(){
  const dur=Math.max(.5,+to.value-+from.value),audio=info.audio?(dur>60?96e3:128e3):0;
  let a=audio;if(info.audio&&!info.reencodeAudio)a=info.abps;
  const raw=AIM*8*.99/dur-a;
  const v=Math.min(raw,info.vbps*1.5||raw,30e6),short=Math.min(info.w,info.h);
  const pick=LADDER.find(l=>l[0]<=short&&(short<1080||l[0]>=1080)&&(l[1]<=30||l[1]<=info.fps+2)&&v>=l[2])||(short>=1080?[1080,30,0,'très nette']:[Math.min(short,360),30,0,'faible']);
  return{dur,a,v,short,side:pick[0],fps:pick[1],word:pick[3],ok:raw>=2e5,
    asIs:file.size<=maxBytes()&&dur>=info.dur-.3};
}
function refresh(){
  if(!info)return;
  $('fromv').textContent=mmss(+from.value);$('tov').textContent=mmss(+to.value);
  tickPreview();
  const p=plan();blocks(0);
  read(mo(file.size),Math.round(p.dur)+' s gardées'+(info.dur>LONG+.5?', '+LONG+' s max':''));
  to.style.setProperty('--p',(+to.value/(+to.max||1)).toFixed(4));
  $('start').disabled=!p.ok;$('start').style.opacity=p.ok?1:.45;
  $('plan').textContent=!p.ok?'Ce passage est trop long pour '+cap()+' Mo. Raccourcis-le.'
    :p.asIs&&/mp4|quicktime/.test(file.type)?'Cette vidéo passe déjà sous '+cap()+' Mo : tu peux la poster telle quelle.'
    :'Image '+p.word+' : '+p.side+'p, '+p.fps+' images/s'+(p.side<720?'. Raccourcis le clip pour une meilleure image.':'');
}

async function open(f){
  fail('');if(!f)return;
  if(typeof VideoEncoder==='undefined'){fail("Cet appareil ne sait pas compresser de vidéo dans une page. Mets l'iPhone à jour (iOS 16.4 ou plus).");return}
  $('picktxt').textContent='Lecture…';
  try{
    const input=new Input({source:new BlobSource(f),formats:ALL_FORMATS});
    const vt=await input.getPrimaryVideoTrack();
    if(!vt)throw Error('novideo');
    if(!await vt.canDecode())throw Error('nodecode');
    await baseline();
    if(!await canEncodeVideo('avc'))throw Error('noencode');
    const at=await input.getPrimaryAudioTrack();
    const vs=await vt.computePacketStats(150),as=at?await at.computePacketStats(150):null;
    const nativeAac=await canEncodeAudio('aac');
    const acodec=at?await at.getCodec():null,adec=at?await at.canDecode():false;
    const start=Math.max(0,await input.getFirstTimestamp());
    const dur=await input.computeDuration();
    info={start,dur:dur,w:await vt.getDisplayWidth(),h:await vt.getDisplayHeight(),fps:vs.averagePacketRate||30,
      vbps:f.size*8/dur,audio:!!at,abps:as?as.averageBitrate:0,acodec,vcodec:await vt.getCodec(),adec,nativeAac,
      reencodeAudio:!!at&&adec&&(acodec!=='aac'||as.averageBitrate>14e4)};
    input.dispose?.();
    file=f;
    if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(f);
    vid.src=url+'#t=0.01';vid.hidden=false;
    for(const r of[from,to]){r.max=dur.toFixed(1)}
    const tooLong=dur>LONG+.5;
    // Par défaut : les 50 premières secondes.
    document.querySelector('[name=keep][value="0"]+span').textContent=tooLong?'Début, '+LONG+' s':'Tout';
    document.querySelector('[name=keep][value="50"]').parentElement.hidden=!tooLong;
    document.querySelector('[name=keep][value="30"]').parentElement.hidden=dur<=30.5;
    $('keep').parentElement.hidden=dur<=30.5;
    from.value=0;to.value=tooLong?LONG:dur.toFixed(1);
    document.querySelector('[name=keep][value="0"]').checked=true;
    $('ctitle').textContent='Clip prêt';show('edit');refresh();
  }catch(e){
    console.error(e);reset();
    fail(e.message==='nodecode'?"Ce téléphone ne sait pas lire ce format. Sur la PS5, règle les captures en MP4, 1080p."
      :e.message==='noencode'?"Cet appareil ne sait pas produire de vidéo MP4 ici."
      :"Je n'arrive pas à lire ce fichier. Vérifie que c'est bien une vidéo.");
  }
  $('picktxt').textContent='Choisir une vidéo';
}

const audioPlan=p=>!info.audio?null:info.reencodeAudio?{codec:'aac',quality:new Quality({bitrate:p.a}),numberOfChannels:2,forceTranscode:true}:{codec:'aac'};
// Progression affichée 5 fois par seconde au plus, avec le temps restant.
function tell(){
  const t0=performance.now();let last=0;
  return x=>{const t=performance.now();if(t-last<200)return;last=t;
    const rest=x>.05?(t-t0)/x*(1-x)/1e3:0;
    read(Math.round(x*100)+' %',rest>1?'Reste environ '+(rest<60?Math.ceil(rest)+' s':Math.ceil(rest/60)+' min'):'Compression');blocks(x*cap())};
}
async function encode(p,vbps,label,copy){
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
  const target=new BufferTarget(),output=new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target});
  const portrait=info.h>info.w,short=Math.min(info.w,info.h);
  const size=p.side<short?(portrait?{width:p.side}:{height:p.side}):{};
  const audio=audioPlan(p)||{discard:true};
  conv=await Conversion.init({input,output,tracks:'primary',showWarnings:false,
    video:copy?{codec:'avc'}:{codec:'avc',quality:new Quality({bitrate:Math.round(vbps),bitrateMode:'variable'}),keyFrameInterval:4,forceTranscode:true,...size,...(info.fps>=p.fps-1?{frameRate:p.fps}:{})},
    audio:copy?(info.audio?{codec:'aac'}:{discard:true}):audio,copy:copy?{mode:'forced',shiftTolerance:Infinity,boundaryTolerance:3}:{shiftTolerance:.1},
    trim:{start:+from.value,end:Math.min(info.dur,+to.value)}});
  const kept=conv.utilizedTracks;
  if(!kept.some(t=>t.isVideoTrack()))throw Error('novideo');
  const mute=info.audio&&!kept.some(t=>t.isAudioTrack());
  conv.onProgress=x=>{const n=Math.round(x*100);read(n+' %',label);blocks(x*cap())};
  try{await conv.execute()}finally{input.dispose?.()}
  return{blob:new Blob([target.buffer],{type:'video/mp4'}),mute};
}

async function run(){
  fail('');vid.pause();stop=false;const began=performance.now();const p=plan();if(!p.ok)return;
  $('cancel').textContent='Annuler';show('work');read('0 %','Préparation');blocks(0);$('ctitle').textContent='Compression';
  try{wake=await navigator.wakeLock?.request('screen')}catch{}
  try{
    if(info.reencodeAudio&&!info.nativeAac){
      try{const m=await import('@mediabunny/aac-encoder');m.registerAacEncoder();info.nativeAac=true}
      catch(e){console.warn('aac',e);if(info.acodec==='aac'){info.reencodeAudio=false;p.a=info.abps}}
    }
    diary=[];jot('Version '+document.documentElement.dataset.v+', source '+info.w+'x'+info.h+' '+Math.round(info.fps)+' i/s '+info.vcodec+', '+mo(file.size)+', son '+(info.acodec||'non'));
    let best=null;
    const keep=r=>{if(r.blob.size<=MAX&&(!best||r.blob.size>best.blob.size)){best={...r,side:p.side,fps:p.fps};$('cancel').textContent='Garder cette version ('+mo(best.blob.size)+')'}};
    // Le passage d'origine tient déjà sous la limite : on le coupe sans le recompresser, donc sans perte.
    if(info.vcodec==='avc'&&(!info.audio||info.acodec==='aac')&&info.vbps*p.dur/8<MAX*.95){
      try{const r=await encode(p,0,'Coupe sans perte',true);if(!r.mute&&r.blob.size<=MAX){p.side=p.short;p.fps=Math.round(info.fps);keep(r)}}
      catch(e){if(stop)throw e;console.warn('copy',e)}
    }
    if(!best){
      ctl=new AbortController();let steady=false;
      for(let i=0;i<4&&!best;i++)try{
        jot('essai '+p.side+'p'+p.fps+', '+p.dur.toFixed(1)+' s');
        const k='gain'+p.side+'x'+p.fps;let gain=0;try{gain=+localStorage.getItem(k)||0}catch{}
        const r=await compress({file,info,start:+from.value,end:Math.min(info.dur,+to.value),side:p.side,fps:p.fps,audio:audioPlan(p),aim:AIM,hard:HARD,note:jot,gain,capRate:Math.min(info.vbps*1.5,3e7),signal:ctl.signal,progress:tell(),steady});
        try{localStorage.setItem(k,r.gain.toFixed(3))}catch{}
        console.info('un passage',p.side,p.fps,r.blob.size,JSON.stringify(r.parts));best={...r,side:p.side,fps:p.fps};
      }catch(e){
        if(stop)throw new ConversionCanceledError();console.warn('passage unique',p.side,p.fps,e);
        // Encodeur qui change d'en-tête avec le débit : on garde un débit fixe.
        if(e.message==='sps'){jot('en-tête changeant');if(steady)break;steady=true;continue}
        jot('abandon '+p.side+'p'+p.fps+' : '+(e.name||'')+' '+e.message);
        // Palier suivant ; au-delà de 20 s on reste à 30 images/s, deux fois plus rapide.
        const at=LADDER.findIndex(l=>l[0]===p.side&&l[1]===p.fps),down=at<0?null:LADDER.slice(at+1).find(l=>l[0]<=p.short&&(l[1]<=30||(p.dur<=20&&l[1]<=info.fps+2)));
        // Le 1080p est obligatoire. Si la vidéo ne tient pas, on demande de la raccourcir.
        if(e.message==='trop dense'&&p.short>=1080&&(!down||down[0]<1080))throw e;
        // Sur iPhone, une panne en 1080p est retentée à débit fixe, sans passer en 720p en douce.
        if(IOS&&p.short>=1080&&(!down||down[0]<1080)&&e.message!=='encodeur'){if(steady)throw e;steady=true;continue}
        if(!down)break;p.side=down[0];p.fps=down[1];
      }
    }
    if(!best){
      // Méthode de secours. Plusieurs passes : on mesure la taille obtenue et on corrige jusqu'à frôler 19 Mo.
      const fits=l=>l[0]<=p.short&&(l[1]<=30||l[1]<=info.fps+2);
      let v=p.v,lo=null,hi=null,fell=false;const want=Math.min(AIM,p.v*p.dur/8+p.a*p.dur/8);
      for(let i=0;i<(best?6:9)&&!stop;i++){
        let r;
        try{r=await encode(p,v,i?'Passe '+(i+1)+', on vise 19 Mo':'Passe 1')}
        catch(e){
          if(best)break;if(stop||e instanceof ConversionCanceledError)throw e;
          // Téléphone incapable d'encoder à cette taille : on essaie le palier inférieur.
          const at=LADDER.findIndex(l=>l[0]===p.side&&l[1]===p.fps),down=at<0?null:LADDER.slice(at+1).find(fits);
          if(!down)throw e;console.warn('palier',p.side,p.fps,e);p.side=down[0];p.fps=down[1];lo=hi=null;fell=true;v=p.v;continue;
        }
        const size=r.blob.size;keep(r);jot('secours '+p.side+'p'+p.fps+' '+mo(size));console.info('passe',i+1,p.side,p.fps,Math.round(v/1e3)+'k',size);
        if(size<=MAX&&size>=Math.min(LOW,want*.97))break;
        const ratio=(want*8/p.dur-p.a)/Math.max(5e4,size*8/p.dur-p.a),at=LADDER.findIndex(l=>l[0]===p.side&&l[1]===p.fps);
        // Gros écart : on change de palier d'image avant de toucher au débit.
        if(ratio>1.35&&at>0&&!hi&&!fell){
          const up=LADDER.slice(0,at).filter(fits).pop();
          if(up){p.side=up[0];p.fps=up[1];lo=null;v*=Math.min(1.25,ratio);continue}
        }
        // Trop gros et le débit n'y change presque rien : l'image est trop grande pour cette taille.
        if(size>MAX&&at>=0&&(ratio<.4||(hi&&size>hi.size*.88))){
          const down=LADDER.slice(at+1).find(fits);
          if(down&&!(p.short>=1080&&down[0]<1080)){p.side=down[0];p.fps=down[1];lo=hi=null;fell=true;v=p.v;continue}
        }
        if(size<want){if(lo&&size<lo.size*1.03&&!hi)break;lo={v,size}}else hi={v,size};
        v=lo&&hi?lo.v+(hi.v-lo.v)*Math.min(.9,Math.max(.1,(want-lo.size)/(hi.size-lo.size))):v*Math.max(.4,Math.min(2.2,ratio));
        v=Math.max(8e4,Math.min(4e7,v));
      }
    }
    if(stop&&best)stop=false;
    if(stop)throw new ConversionCanceledError();
    if(!best)throw Error('toobig');
    blob=best.blob;if(outUrl)URL.revokeObjectURL(outUrl);outUrl=URL.createObjectURL(blob);
    jot('fini '+best.side+'p'+best.fps+' '+mo(blob.size)+' en '+Math.round((performance.now()-began)/1e3)+' s');
    vid.src=outUrl+'#t=0.01';show('done');blocks(blob.size/MO);
    read((blob.size/MO).toLocaleString('fr-FR',{maximumFractionDigits:1}),'Prêt pour Discord, en '+best.side+'p. Fait en '+Math.max(1,Math.round((performance.now()-began)/1e3))+'\u00a0s.');$('ctitle').textContent='Prêt pour Discord';
    // La vraie limite est de 20 Mio, soit 20,9 millions d'octets.
    $('big').dataset.u=blob.size>20*MO?' / 20,9 Mo':' / 20 Mo';
    $('dmsg').textContent=DONE;
    remember(blob,best.side+'p',p.dur);
    if(best.mute)fail("Le son de cette vidéo n'a pas pu être gardé sur cet appareil.");
  }catch(e){
    show('edit');$('ctitle').textContent='Clip prêt';refresh();
    if(!(stop||e instanceof ConversionCanceledError)){console.error(e);
      fail(e.message==='trop dense'?'Cette vidéo bouge trop pour tenir en 1080p dans 20 Mo. Garde environ '+(e.need||Math.floor(p.dur*.7))+' secondes.':e.message==='toobig'?'Impossible de descendre sous '+cap()+' Mo. Raccourcis le clip et réessaie.':"La compression s'est arrêtée. Garde la page ouverte, raccourcis un peu le clip et réessaie. ("+(e.message||e)+')')}
  }finally{conv=null;try{wake?.release()}catch{}}
}

const IOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Mac/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
if(SOLO&&IOS)$('save').textContent='Envoyer ou enregistrer';
const DONE=$('dmsg').textContent;
async function save(){
  const d=new Date(),z=n=>String(n).padStart(2,'0');
  const filename='clip-'+d.getFullYear()+z(d.getMonth()+1)+z(d.getDate())+'-'+z(d.getHours())+z(d.getMinutes())+'.mp4';
  try{
    const dl=dlReady;
    if(!dl&&SOLO){await send(blob,filename,t=>$('dmsg').textContent=t);return}
    if(!dl){$('dmsg').textContent="L'enregistrement n'est pas disponible dans cette vue. Ouvre cette page dans l'app Claude sur ton iPhone.";return}
    await dl.save({filename,data:blob});
    $('dmsg').textContent='Choisis Discord, ou enregistre la vidéo puis joins-la dans ton canal.';
  }catch(e){
    $('dmsg').textContent=e.code==='declined'?"Envoi annulé. La vidéo est toujours là, touche le bouton pour recommencer."
      :e.code==='rate_limited'?'Patiente quelques secondes puis réessaie.'
      :"L'enregistrement a échoué ici. Mets à jour l'app Claude ou ouvre cette page dans Safari.";
  }
}
// Sur téléphone : menu de partage, la vidéo passe directement à Discord sans être enregistrée.
const TOUCH=matchMedia('(pointer:coarse)').matches;
async function send(b,name,say){
  const f=new File([b],name,{type:'video/mp4'});
  if(!TOUCH){download(b,name);say('Vidéo téléchargée. Glisse-la dans ton canal Discord.');return}
  if(!navigator.canShare?.({files:[f]})){say("Ce navigateur ne sait pas partager de vidéo. Ouvre le lien dans Safari ou Chrome.");return}
  try{await navigator.share({files:[f]});say('C\'est fait.')}
  catch(e){say(e.name==='AbortError'?'Menu fermé. Le clip est toujours là.':'Clip prêt. Touche encore le bouton.')}
}
// Publication directe dans le canal, avec progression ; retoucher le bouton annule.
let flying=null;
async function publish(get,name,btn,say,note){
  if(flying){if(flying.btn===btn)flying.ctl.abort();return}
  const label=btn.textContent,ctl=new AbortController();flying={btn,ctl};let lock=null;
  try{
    btn.textContent='Envoi…';say("Envoi en cours. Garde l'appli ouverte. Touche encore le bouton pour annuler.");
    try{lock=await navigator.wakeLock?.request('screen')}catch{}
    const r=await direct.post(await get(),name,x=>{btn.textContent='Envoi '+Math.round(x*100)+' %'},ctl.signal,note?.value);
    say(r==='sure'?'Publié dans le canal.':'Envoyé. Vérifie dans le canal.');
    if(note){note.value='';note.oninput()}
  }catch(e){say(e.message||'Envoi impossible.')}
  finally{btn.textContent=label;flying=null;try{lock?.release()}catch{}}
}
function setDirect(){const on=direct.isOn();$('direct').hidden=!on;$('notebox').hidden=!on;$('save').className=on?'ghost':'go';paint()}
function download(b,name){const u=URL.createObjectURL(b),l=document.createElement('a');l.href=u;l.download=name;document.body.append(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),6e4)}
if(SOLO){
  if(TOUCH&&!IOS){$('get').hidden=false;$('get').onclick=()=>download(blob,'clip-'+Date.now()+'.mp4')}
  if(!TOUCH)$('save').textContent='Télécharger pour Discord';
}

// Historique : les clips restent dans ce navigateur, sur cet appareil.
const KEEP=10,mem=new Map();
let conn=null,note='';
// m : fiches des clips (léger), d : vidéos, c : ancien format.
const db=()=>conn??=new Promise((ok,no)=>{
  const r=indexedDB.open('clips',2),late=setTimeout(()=>no(Error('stockage trop lent')),5e3);
  r.onupgradeneeded=()=>{for(const n of['c','m','d'])if(!r.result.objectStoreNames.contains(n))r.result.createObjectStore(n,{keyPath:'id'})};
  r.onsuccess=()=>{clearTimeout(late);const d=r.result;d.onversionchange=()=>{d.close();conn=null};d.onclose=()=>{conn=null};ok(d)};
  r.onerror=()=>{clearTimeout(late);no(r.error)};
}).catch(e=>{conn=null;throw e});
async function tx(names,mode,fn){
  for(let i=0;;i++)try{
    const d=await db();
    return await new Promise((ok,no)=>{const t=d.transaction(names,mode,{durability:'strict'}),r=fn(...names.map(n=>t.objectStore(n)));t.oncomplete=()=>ok(r?.result);t.onabort=t.onerror=()=>no(t.error||Error('stockage'))});
  }catch(e){
    // iOS perd parfois la connexion à la base : on la rouvre.
    if(i>=2||e?.name==='QuotaExceededError')throw e;
    try{(await conn)?.close()}catch{}conn=null;await new Promise(r=>setTimeout(r,250));
  }
}
const forget=id=>{mem.delete(id);return tx(['m','d'],'readwrite',(m,d)=>{m.delete(id);d.delete(id)})};
const put=(meta,buf)=>tx(['m','d'],'readwrite',(m,d)=>{m.put(meta);d.put({id:meta.id,buf})});
async function getClip(c){
  if(!mem.has(c.id)){const r=await tx(['d'],'readonly',d=>d.get(c.id));if(!r)throw Error('introuvable');
    if(mem.size>1)mem.delete(mem.keys().next().value);mem.set(c.id,new Blob([r.buf],{type:'video/mp4'}))}
  return mem.get(c.id);
}
async function load(){
  if(!SOLO)return;
  try{
    for(const id of await tx(['c'],'readonly',c=>c.getAllKeys())){
      try{const r=await tx(['c'],'readonly',c=>c.get(id));await put({id,size:r.size,res:r.res,dur:r.dur,img:r.img},await r.blob.arrayBuffer())}catch(e){console.warn('migration',e)}
      await tx(['c'],'readwrite',c=>{c.delete(id)});
    }
    clips=(await tx(['m'],'readonly',m=>m.getAll())).sort((a,b)=>b.id-a.id);
    let had=0;try{had=+localStorage.getItem('clips')||0;localStorage.setItem('clips',clips.length)}catch{}
    if(!clips.length&&had)note='Le téléphone a effacé les clips gardés ici.';
  }catch(e){note="L'historique ne s'ouvre pas ("+(e?.name||'')+' '+(e?.message||e)+').'}
  paint();
}
async function thumb(b){
  const input=new Input({source:new BlobSource(b),formats:ALL_FORMATS});
  try{const t=await input.getPrimaryVideoTrack(),w=await new CanvasSink(t,{width:192}).getCanvas((await t.computeDuration())/2);
    const c=document.createElement('canvas');c.width=w.canvas.width;c.height=w.canvas.height;c.getContext('2d').drawImage(w.canvas,0,0);return c.toDataURL('image/jpeg',.7)}
  catch(e){return''}finally{input.dispose?.()}
}
async function remember(b,res,dur){
  if(!SOLO)return;
  try{
    const id=Date.now(),meta={id,size:b.size,res,dur,img:await thumb(b)},buf=await b.arrayBuffer();
    // On garde les 10 derniers clips pour ne pas remplir le téléphone.
    for(const old of clips.slice(KEEP-1))await forget(old.id);
    try{await put(meta,buf)}
    catch(e){const last=clips.at(-1);if(!last)throw e;await forget(last.id);await put(meta,buf)}
    note='';navigator.storage?.persist?.().catch(()=>{});
  }catch(e){note="Ce clip n'a pas pu être gardé ("+(e?.name||e)+').'}
  load();
}
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt)e.textContent=txt;return e}
// Lecteur plein écran des clips gardés.
async function watch(c,when){
  const d=$('player'),v=$('pvid');vid.pause();$('ptitle').textContent=when;
  if(!d.open)d.showModal();
  const b=mem.get(c.id)||await getClip(c);if(!d.open)return;
  if(v.dataset.url)URL.revokeObjectURL(v.dataset.url);
  v.dataset.url=URL.createObjectURL(b);v.src=v.dataset.url;
  v.play().catch(()=>{});
}
function unwatch(){const v=$('pvid');v.pause();v.removeAttribute('src');v.load();if(v.dataset.url){URL.revokeObjectURL(v.dataset.url);delete v.dataset.url}}
if(SOLO){
  $('player').onclose=unwatch;$('px').onclick=()=>$('player').close();
  $('player').onclick=e=>{if(e.target===$('player')||e.target.id==='pbox')$('player').close()};
}
const drafts=new Map();
function paint(){
  if(flying&&flying.btn.closest?.('#hlist'))return;
  const box=$('hist');if(!box)return;
  box.hidden=!SOLO||now!=='';if(box.hidden)return;
  $('htot').textContent=clips.length?clips.length+' sur '+KEEP+', '+mo(clips.reduce((n,c)=>n+c.size,0)):'';
  $('hnote').textContent=note||(clips.length?'':'Tes 10 derniers clips apparaîtront ici.');$('hnote').hidden=!$('hnote').textContent;
  $('hlist').replaceChildren(...clips.map(c=>{
    const li=el('li'),d=new Date(c.id),name='clip-'+c.id+'.mp4';
    const im=el('button','th'),pic=el('img');pic.alt='';if(c.img)pic.src=c.img;im.type='button';im.append(pic);
    const when=d.toLocaleDateString('fr-FR',{day:'numeric',month:'long'})+' à '+d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
    im.setAttribute('aria-label','Lire le clip du '+when);
    const tx1=el('div','ht');tx1.append(el('b','',d.toLocaleDateString('fr-FR',{day:'numeric',month:'short'})+' à '+d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})),el('span','',mmss(c.dur)+', '+c.res+', '+mo(c.size)));
    const acts=el('div','ha'),go=el('button','mini hotb',IOS?'Envoyer ou enregistrer':TOUCH?'Envoyer':'Télécharger'),del=el('button','mini','Supprimer');
    const say=t=>tx1.lastChild.textContent=t;
    const lost=()=>say('Ce clip est illisible, supprime-le.');
    // Toucher l'image ou le texte lit le clip.
    for(const z of[im,tx1]){z.onpointerdown=()=>{getClip(c).catch(()=>{})};z.onclick=()=>watch(c,when).catch(()=>{$('player').close();lost()})}
    go.onpointerdown=()=>{getClip(c).catch(()=>{})};
    go.onclick=async()=>{try{await send(mem.get(c.id)||await getClip(c),name,say)}catch{lost()}};
    if(IOS)go.style.flex='2 1 0';
    del.onclick=()=>{if(del.dataset.ok){forget(c.id).then(load)}else{del.dataset.ok=1;del.textContent='Confirmer';setTimeout(()=>{delete del.dataset.ok;del.textContent='Supprimer'},4e3)}};
    if(direct.isOn()){go.className='mini';go.textContent=TOUCH?'Partager':'Télécharger';go.style.flex='';
      // Case de message propre à chaque clip ; le brouillon survit au rafraîchissement de la liste.
      const box=el('textarea','cnote');box.rows=1;box.maxLength=2000;box.enterKeyHint='done';box.placeholder='Message avec la vidéo (facultatif)';box.setAttribute('aria-label','Message avec la vidéo');
      box.value=drafts.get(c.id)||'';box.oninput=()=>{box.value?drafts.set(c.id,box.value):drafts.delete(c.id);fit(box)};requestAnimationFrame(()=>fit(box));acts.append(box);
      const pub=el('button','mini hotb','Publier');pub.onpointerdown=go.onpointerdown;pub.onclick=()=>publish(()=>getClip(c),name,pub,say,box);acts.append(pub)}
    acts.append(go);
    if(TOUCH&&!IOS){const sv=el('button','mini','Enregistrer');sv.onclick=async()=>{try{download(await getClip(c),name);say('Vidéo téléchargée.')}catch{lost()}};acts.append(sv)}
    acts.append(del);li.append(im,tx1,acts);return li}));
}
let dlReady=null;window.claude?.use?.('downloads').then(d=>dlReady=d).catch(()=>{});

function reset(){
  $('note').value='';fit();
  file=info=blob=null;vid.pause();vid.removeAttribute('src');vid.load();vid.hidden=true;$('file').value='';
  show('');read('0 / 20 Mo','Prêt à charger');$('ctitle').textContent='Carte Discord';blocks(0);fail('');
}
$('file').onchange=e=>open(e.target.files[0]);
$('other1').onclick=$('other2').onclick=()=>{reset();$('file').click()};
$('redo').onclick=()=>{vid.src=url+'#t='+Math.max(.01,+from.value);show('edit');$('ctitle').textContent='Clip prêt';fail('');refresh()};
$('start').onclick=run;$('save').onclick=save;
$('cancel').onclick=()=>{stop=true;conv?.cancel();ctl?.abort()};
// Lecteur de l'extrait : il ne montre que le passage choisi avec les curseurs.
let wish=null,asked=0,raf=0;
function seek(t){
  t=Math.max(.01,Math.min(t,(vid.duration||1e9)-.04));
  // Pendant un glissement, on attend l'image précédente avant de demander la suivante.
  if(vid.readyState<1||(vid.seeking&&performance.now()-asked<350)){wish=t;return}
  wish=null;asked=performance.now();try{vid.currentTime=t}catch{}
}
const again=()=>{if(wish!=null){const t=wish;wish=null;seek(t)}};
vid.addEventListener('seeked',()=>{again();tickPreview()});vid.addEventListener('loadedmetadata',()=>{again();tickPreview()});
// Après compression, le lecteur montre le clip fini en entier.
const A=()=>now==='done'?0:+from.value,Z=()=>now==='done'?vid.duration||0:+to.value,shown=()=>now==='edit'||now==='done';
function preview(){
  const on=shown();vid.controls=false;$('pv').hidden=!on;
  cancelAnimationFrame(raf);if(on)tickPreview();
}
function tickPreview(){
  if(!shown()||!info)return;
  const len=Math.max(.1,Z()-A()),at=Math.max(0,Math.min(len,(wish??vid.currentTime)-A()));
  $('pvt').textContent=mmss(at+.05);$('pvd').textContent=mmss(len+.05);
  const b=$('pvseek');b.max=len.toFixed(2);if(!b.matches(':active'))b.value=at.toFixed(2);b.style.setProperty('--p',(at/len*100).toFixed(1)+'%');
  $('pv').classList.toggle('on',!vid.paused);$('pvplay').setAttribute('aria-label',vid.paused?"Lire l'extrait":'Pause');
}
function roll(){
  cancelAnimationFrame(raf);
  if(shown()&&!vid.paused){
    // Fin du passage choisi : on s'arrête et on revient à son début.
    if(vid.currentTime>=Z()-.04&&!vid.seeking){vid.pause();seek(A())}
    else if(vid.currentTime<A()-.3&&!vid.seeking)seek(A());
    raf=requestAnimationFrame(roll);
  }
  tickPreview();
}
vid.addEventListener('play',roll);vid.addEventListener('pause',tickPreview);vid.addEventListener('timeupdate',()=>{if(shown()&&!vid.paused)roll()});
vid.addEventListener('ended',()=>{if(shown())seek(A())});
$('pvplay').onclick=()=>{
  if(!vid.paused){vid.pause();return}
  const t=wish??vid.currentTime;if(t<A()-.1||t>=Z()-.3)seek(A());
  vid.play().catch(()=>{});
};
$('pvseek').oninput=()=>{seek(A()+ +$('pvseek').value);tickPreview()};
from.oninput=()=>{if(+from.value>+to.value-1)from.value=Math.max(0,+to.value-1);if(+to.value-+from.value>LONG)to.value=(+from.value+LONG).toFixed(1);vid.pause();seek(A());custom()};
to.oninput=()=>{if(+to.value<+from.value+1)to.value=+from.value+1;if(+to.value-+from.value>LONG)from.value=(+to.value-LONG).toFixed(1);vid.pause();seek(Z()-.1);custom()};
function custom(){for(const r of document.querySelectorAll('[name=keep]'))r.checked=false;refresh()}
for(const r of document.querySelectorAll('[name=keep]'))r.onchange=()=>{const n=+r.value;to.value=n?info.dur.toFixed(1):Math.min(LONG,info.dur).toFixed(1);from.value=n?Math.max(0,info.dur-n).toFixed(1):0;vid.pause();seek(A());refresh()};
blocks(0);paint();load();
// Case de message : elle grandit avec le texte.
function fit(n=$('note')){n.style.height='';if(n.scrollHeight)n.style.height=Math.min(n.scrollHeight+4,150)+'px'}
$('note').oninput=()=>fit();
if(SOLO){$('direct').onclick=()=>publish(()=>blob,'clip-'+Date.now()+'.mp4',$('direct'),t=>$('dmsg').textContent=t,$('note'));direct.start(setDirect)}
// Mise à jour automatique : l'icône d'accueil garde sinon l'ancienne page en cache une dizaine de minutes.
async function update(){
  const idle=()=>now===''&&!flying&&!$('cfg').open&&!$('player').open;
  if(!SOLO||!idle())return;
  try{
    const{v}=await(await fetch('version.json?'+Date.now(),{cache:'no-store'})).json();
    if(!(v>+document.documentElement.dataset.v)||sessionStorage.getItem('maj')==v)return;
    sessionStorage.setItem('maj',v);
    await Promise.allSettled([fetch('./',{cache:'reload'})]);
    if(idle())location.replace('./?v='+v);
  }catch{}
}
addEventListener('visibilitychange',()=>{if(!document.hidden&&now===''){load();update()}});
addEventListener('visibilitychange',async()=>{if(!document.hidden&&now==='work')try{wake=await navigator.wakeLock?.request('screen')}catch{}});
addEventListener('pageshow',e=>{if(e.persisted)load()});
$('picktxt').textContent='Choisir une vidéo';
// Vidéo choisie avant la fin du chargement.
if($('file').files[0])open($('file').files[0]);
update();
// Démarrage réussi : le garde-fou de la page se désarme.
window.__ok=true;try{sessionStorage.removeItem('boot')}catch{}
if(/[?&]t=/.test(location.search))fetch('./',{cache:'reload'}).catch(()=>{});
