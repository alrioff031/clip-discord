// Envoi direct dans un canal Discord par webhook. Rien de secret dans ce fichier :
// l'adresse du webhook reste dans le navigateur de chaque personne.
export const CLIENT_ID='1579304539255738418'; // identifiant public de l'application Discord (bouton « Se connecter avec Discord »)
const API='https://discord.com/api/v10';
const $=id=>document.getElementById(id);
const HOOK=/^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/(\d{15,22}\/[\w-]{40,120})/;
const here=()=>location.origin+location.pathname;
let cfg={},onchange=()=>{};

function clean(o){
  const r={};if(!o||typeof o!=='object')return r;
  if(/^\d{15,22}\/[\w-]{40,120}$/.test(o.w))r.w=o.w;
  if(typeof o.n==='string'&&o.n.trim())r.n=o.n.trim().slice(0,80);
  if(/^https:\/\/cdn\.discordapp\.com\/(avatars\/\d+\/(a_)?[0-9a-f]+|embed\/avatars\/\d)\.png(\?size=\d+)?$/.test(o.a))r.a=o.a;
  return r;
}
const pack=o=>btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unpack=t=>{try{return clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)))))}catch{return{}}};
export function parse(t){
  t=String(t).trim();const h=t.match(HOOK);if(h)return{w:h[1]};
  const c=t.match(/#c=([\w-]+)/)||t.match(/^clip-([\w-]+)$/);return c?unpack(c[1]):{};
}
function store(){try{localStorage.setItem('discord',JSON.stringify(cfg))}catch{}draw();onchange()}
export const isOn=()=>!!cfg.w;

// Discord refuse les noms qui contiennent « discord » ou « clyde ».
const nick=()=>cfg.n&&!/discord|clyde/i.test(cfg.n)?cfg.n:cfg.n?'Joueur':undefined;
export function post(blob,name,progress,signal,text=''){
  text=text.trim().slice(0,2000); // message envoyé avec la vidéo, 2 000 caractères au plus chez Discord
  const form=()=>{const f=new FormData();
    f.append('payload_json',JSON.stringify({...(text?{content:text}:{}),username:nick(),avatar_url:cfg.a,allowed_mentions:{parse:[]},attachments:[{id:0,filename:name}]}));
    f.append('files[0]',blob,name);return f};
  const target=API+'/webhooks/'+cfg.w;
  return new Promise((ok,no)=>{
    const x=new XMLHttpRequest();let moved=false;
    x.open('POST',target+'?wait=true');
    x.upload.onprogress=e=>{if(e.loaded)moved=true;if(e.lengthComputable)progress(e.loaded/e.total)};
    x.onload=()=>{
      let j={};try{j=JSON.parse(x.responseText)}catch{}
      if(x.status>=200&&x.status<300)return ok('sure');
      no(Error(x.status===404||x.status===401?"Ce webhook n'existe plus. Demande un nouveau lien."
        :x.status===413||j.code===40005||j.code===50045?'Discord trouve la vidéo trop lourde. Raccourcis-la.'
        :x.status===429?'Trop de vidéos à la suite. Réessaie dans '+Math.ceil(j.retry_after||5)+' s.'
        :'Discord a refusé la vidéo ('+x.status+(j.message?' '+j.message:'')+').'));
    };
    x.onabort=()=>no(Object.assign(Error('Envoi annulé.'),{name:'AbortError'}));
    x.onerror=()=>{
      if(moved)return no(Error('Connexion coupée pendant l\'envoi. Regarde dans le canal avant de renvoyer.'));
      // Bloqué avant tout envoi : second essai sans lecture de la réponse.
      fetch(target,{method:'POST',mode:'no-cors',body:form(),signal}).then(()=>ok('peutetre'),()=>no(Error('Pas de connexion à Discord. Réessaie.')));
    };
    signal?.addEventListener('abort',()=>x.abort());
    x.send(form());
  });
}

const panel=()=>{const d=$('cfg');if(!d.open)d.showModal()};
const say=t=>{$('cfgmsg').textContent=t;$('cfgmsg').hidden=!t};
async function activate(found){
  if(!found.w&&!found.n){say("Ce n'est pas une adresse de webhook ni un lien d'invitation valide.");return false}
  if(found.w){
    say('Vérification…');
    try{const r=await fetch(API+'/webhooks/'+found.w);if(r.status===404||r.status===401){say("Ce webhook n'existe pas ou plus.");return false}}catch{}
  }
  cfg={...cfg,...found};store();say(cfg.w?'Envoi direct activé.':'Profil enregistré.');return true;
}
async function copy(t,done){
  try{await navigator.clipboard.writeText(t);say(done)}
  catch{$('code').value=t;$('code').select();say('Copie le texte de la case.')}
}
function login(){
  const s=crypto.randomUUID();try{localStorage.setItem('dstate',s)}catch{}
  location.href='https://discord.com/oauth2/authorize?'+new URLSearchParams({client_id:CLIENT_ID,response_type:'token',scope:'identify',redirect_uri:here(),state:s});
}
async function back(q){
  let mine='';try{mine=localStorage.getItem('dstate')||'';localStorage.removeItem('dstate')}catch{}
  panel();say('Lecture de ton profil Discord…');
  try{
    const r=await fetch(API+'/users/@me',{headers:{Authorization:'Bearer '+q.get('access_token')}});if(!r.ok)throw 0;
    const u=await r.json();
    const p=clean({n:u.global_name||u.username,a:u.avatar?`https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`:`https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id)>>22n)%6n)}.png`});
    if(mine&&mine===q.get('state')){cfg={...cfg,...p};store();say('Connecté : '+p.n+'.')}
    else say('');
    // La connexion a pu s'ouvrir hors de l'icône : ce code permet de reporter le profil dedans.
    if(/iPhone|iPad|iPod/.test(navigator.userAgent)&&!navigator.standalone){
      $('pcode').hidden=false;$('pcopy').onclick=()=>copy('clip-'+pack({...p,...(cfg.w?{w:cfg.w}:{})}),"Code copié. Ouvre l'icône Clip Discord et colle-le.");
    }
  }catch{say('La connexion à Discord a échoué. Réessaie.')}
}
function draw(){
  $('cfgst').textContent=cfg.w?'activé':'à configurer';
  $('cfgbtn').classList.toggle('todo',!cfg.w);$('cfglab').hidden=!!cfg.w;
  $('cfgava').hidden=!(cfg.w&&cfg.a);$('cfgico').style.display=cfg.w&&cfg.a?'none':'';if(cfg.a)$('cfgava').src=cfg.a;
  $('ready').hidden=!cfg.w;$('codelab').textContent=cfg.w?'Adresse du canal':"Colle l'adresse du webhook, ou le lien donné par un pote";$('codeok').textContent=cfg.w?'Enregistrer les changements':'Activer';if(cfg.w&&document.activeElement!==$('code'))$('code').value='https://discord.com/api/webhooks/'+cfg.w;
  if(document.activeElement!==$('nick'))$('nick').value=cfg.n||'';
  $('ava').hidden=!cfg.a;if(cfg.a)$('ava').src=cfg.a;
  $('login').hidden=!CLIENT_ID;$('login').textContent=cfg.a?'Actualiser ma photo Discord':'Se connecter avec Discord';
}
export function start(cb){
  onchange=cb;try{cfg=clean(JSON.parse(localStorage.getItem('discord')))}catch{}
  $('cfgbtn').hidden=false;$('cfgbtn').onclick=()=>{say('');panel()};
  $('cfgx').onclick=()=>$('cfg').close();
  $('cfg').onclick=e=>{if(e.target===$('cfg')){const r=$('cfg').getBoundingClientRect();if(e.clientY>r.bottom||e.clientY<r.top||e.clientX<r.left||e.clientX>r.right)$('cfg').close()}};
  // Rien ne s'active tout seul : adresse et pseudo sont enregistrés ensemble, au bouton.
  $('codeok').onclick=async()=>{
    const t=$('code').value.trim();if(!t){say("Colle d'abord l'adresse.");return}
    const found=parse(t),typed=$('nick').value.trim();
    if(typed&&typed!==(cfg.n||''))found.n=typed.slice(0,80);
    const wasOn=!!cfg.w;
    if(!parse(t).w&&!parse(t).n){say("Cette adresse n'est pas valide. Vérifie que tu l'as copiée en entier.");return}
    if(!typed&&!parse(t).n)delete cfg.n;
    if(await activate(found)){$('code').blur();$('nick').blur();draw();say(cfg.w?(wasOn?'Changements enregistrés.':'Envoi direct activé.')+(cfg.n?' Pseudo : '+cfg.n+'.':' Ajoute un pseudo pour signer tes clips.'):'Profil enregistré.')}
  };
  $('invite').onclick=()=>copy(here()+'#c='+pack({w:cfg.w}),'Lien copié. Envoie-le seulement à tes potes.');
  $('login').onclick=login;
  // Photo introuvable (changée sur Discord) : on remontre l'icône.
  $('cfgava').onerror=()=>{$('cfgava').hidden=true;$('cfgico').style.display=''};
  $('off').onclick=()=>{if(!$('off').dataset.ok){$('off').dataset.ok=1;$('off').textContent='Confirmer';setTimeout(()=>{delete $('off').dataset.ok;$('off').textContent="Désactiver l'envoi direct"},4e3);return}delete cfg.w;$('code').value='';store();say('Envoi direct désactivé.')};
  const hash=location.hash;
  if(/^#(c|access_token|token_type|error)=/.test(hash))history.replaceState(null,'',location.pathname);
  if(hash.startsWith('#c=')){panel();activate(parse(hash))}
  else{const q=new URLSearchParams(hash.slice(1));if(q.get('access_token'))back(q)}
  draw();cb();
}
