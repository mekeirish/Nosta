const PREFIX="Nosta-";
const CACHE="Nosta-v1798328646412";
const LIBS=PREFIX+'libs';
const ASSETS=['./','./index.html','./manifest.json','./icon.png','./icon-192.png'];
const TIMEOUT=2500;

/* Bibliothèques externes gardées pour le hors ligne : fichiers js, css, polices et CDN connus */
function isLib(url){
  return url.protocol==='https:'&&url.origin!==self.location.origin&&
    (/\.(m?js|css|woff2?|ttf|otf)$/i.test(url.pathname)||/^(cdn\.|cdnjs\.|fonts\.|unpkg\.com$|esm\.sh$)/.test(url.hostname));
}
/* Lecture vérifiable d'abord (une erreur du CDN n'est jamais gardée), sinon lecture simple */
function loadLib(req){
  return fetch(req.url,{mode:'cors',credentials:'omit'}).catch(()=>fetch(req)).then(res=>{
    if(!res.ok&&res.type!=='opaque')return res;
    const copy=res.clone();
    return caches.open(LIBS).then(c=>c.put(req.url,copy)).catch(()=>{}).then(()=>res);
  });
}
/* Bibliothèques citées dans index.html : gardées dès l'installation, sans attendre le 2e lancement */
function saveLibs(){
  return caches.open(CACHE).then(c=>c.match('./index.html')).then(r=>r?r.text():'').then(html=>{
    const urls=new Set();
    const add=u=>{try{const url=new URL(u.replace(/&amp;/g,'&'));if(isLib(url))urls.add(url.href);}catch(e){}};
    for(const m of html.matchAll(/<script[^>]+src=["'](https:[^"']+)/gi))add(m[1]);
    for(const m of html.matchAll(/<link[^>]+>/gi)){const h=/stylesheet/i.test(m[0])&&m[0].match(/href=["'](https:[^"']+)/i);if(h)add(h[1]);}
    for(const m of html.matchAll(/(?:from|import)\s*\(?\s*["'](https:[^"']+)/g))add(m[1]);
    return Promise.all([...urls].slice(0,30).map(u=>caches.open(LIBS).then(c=>c.match(u)).then(hit=>hit||loadLib(new Request(u,{mode:'no-cors'}))).catch(()=>{})));
  });
}

self.addEventListener('install',e=>{
  self.skipWaiting();
  const files=caches.open(CACHE).then(c=>Promise.all(ASSETS.map(a=>c.add(new Request(a,{cache:'reload'})).catch(()=>{}))));
  e.waitUntil(files.then(()=>Promise.race([saveLibs().catch(()=>{}),new Promise(r=>setTimeout(r,15000))])));
});
self.addEventListener('activate',e=>{
  /* Uniquement les anciennes versions de CETTE app : les caches sont communs à toutes les apps du site */
  const old=k=>k.startsWith(PREFIX)&&/^v\d+$/.test(k.slice(PREFIX.length))&&k!==CACHE;
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(old).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

/* Fichiers de l'app : réseau d'abord, copie gardée si le réseau est lent, coupé ou en erreur */
function networkFirst(req){
  const page=req.mode==='navigate';
  const key=new URL(req.url);key.search='';key.hash='';
  const fromCache=()=>caches.open(CACHE).then(c=>c.match(key.href).then(r=>r||(page?c.match('./index.html'):undefined)));
  return new Promise(resolve=>{
    const timer=setTimeout(()=>fromCache().then(r=>{if(r)resolve(r);}),TIMEOUT);
    (page?fetch(req,{cache:'no-cache'}):fetch(req)).then(res=>{
      clearTimeout(timer);
      if(res.type==='opaqueredirect'||res.status===206)return resolve(res);
      if(!res.ok)return fromCache().then(r=>resolve(r||res));
      const copy=res.clone();
      caches.open(CACHE).then(c=>c.put(key.href,copy)).catch(()=>{});
      resolve(res);
    }).catch(()=>{
      clearTimeout(timer);
      fromCache().then(r=>resolve(r||Response.error()));
    });
  });
}
/* Bibliothèques : copie gardée servie tout de suite, puis rafraîchie en arrière-plan */
function libFirst(e){
  return caches.open(LIBS).then(c=>c.match(e.request.url)).then(hit=>{
    if(!hit)return loadLib(e.request);
    const fresh=loadLib(e.request).catch(()=>hit);
    e.waitUntil(fresh);
    /* CDN sans lecture vérifiable (Tailwind) : le réseau a 2,5 s, puis la copie prend le relais */
    return hit.type==='opaque'?Promise.race([fresh,new Promise(r=>setTimeout(()=>r(hit),TIMEOUT))]):hit;
  });
}
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin===self.location.origin)e.respondWith(networkFirst(req));
  else if(['script','style','font'].includes(req.destination)&&isLib(url))e.respondWith(libFirst(e));
});

self.addEventListener('push',e=>{
  let d={};
  try{d=e.data?e.data.json():{};}catch(err){d={body:e.data?e.data.text():''};}
  e.waitUntil(self.registration.showNotification(d.title||"Nosta",{body:d.body||'',icon:'./icon.png',badge:'./badge.png',tag:d.tag||'app',renotify:true,data:{url:d.url||'./'}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const target=new URL((e.notification.data&&e.notification.data.url)||'./',self.location.href).href;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const w of list){if(w.url.startsWith(self.registration.scope)&&'focus' in w)return w.focus();}return self.clients.openWindow(target);}));
});