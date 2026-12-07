// Ancienne page encore en cache : on charge la version actuelle.
let n=0;try{n=+sessionStorage.getItem('vieux')||0;sessionStorage.setItem('vieux',n+1)}catch{}
if(n<4)location.replace('./?t='+Date.now()+location.hash);
