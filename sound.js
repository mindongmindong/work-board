/* sound.js: short sounds for what happens to the work, on the board page (index.html). One sound per kind:
   got    the person's words reached the lead or a worker      start  a card goes to 하는 중, or gets a new worker
   worker a worker reports 끝냄 (the lead still checks it)     done   an answer to the person ends, or a card is done
   decide a question to decide, or the person's turn           error  a worker stopped without a report, words not sent,
                                                                      or a PR check failed
   The first read after opening is the baseline, so opening the board never rings. Several kinds in one read play only the
   heaviest (KINDS order, last wins); the same kind waits 8 seconds, a lighter kind waits 2 seconds after another sound, across tabs too
   (localStorage "boardSoundAt" under a lock). The speaker button's menu turns all or one kind off and plays each once:
   localStorage "boardSound" on|off and "boardSoundOff" (kinds, comma-joined); without a pick config.json "sound" decides.
   The shipped sounds are in art/sounds (CC0). Files of this computer, sounds/<kind>.mp3 or <kind>-<name>.mp3 (m4a · wav · ogg), replace them and are never
   committed; several files of one kind take turns by chance.
   Browsers keep a page silent until the person has pressed or typed on it once after opening. */
(function(){
var KEY="boardSound",OFF="boardSoundOff",AT="boardSoundAt",GAP=8000,NEAR=2000,ctx=null,files={},bufs={},ids=null,cards=null,fails=null,def=false,btn=null,pop=null;
var KINDS=[["got","말이 전해졌을 때",[[660,0,.12]]],["start","일을 시작할 때",[[523,0,.15],[659,.1,.25]]],["worker","팀원이 끝냈을 때",[[587,0,.2],[587,.18,.3]]],
  ["done","답이 오거나 일이 끝났을 때",[[784,0,.35],[1175,.14,.6]]],["decide","정할 것이나 직접 할 일이 생겼을 때",[[880,0,.2],[880,.2,.2],[1319,.4,.6]]],["error","멈추거나 실패했을 때",[[392,0,.3],[294,.22,.6]]]];
function rank(k){return KINDS.map(function(x){return x[0]}).indexOf(k)}
function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
function put(k,v){try{localStorage.setItem(k,v)}catch(e){}}
function on(){var v=get(KEY);return v?v==="on":def}
function offs(){return (get(OFF)||"").split(",").filter(Boolean)}
function wake(){try{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();return ctx.state==="running"?Promise.resolve():ctx.resume()}catch(e){return Promise.reject(e)}}
function note(f,t,len){var o=ctx.createOscillator(),g=ctx.createGain();o.type="sine";o.frequency.value=f;
  g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.22,t+0.015);g.gain.exponentialRampToValueAtTime(0.0001,t+len);
  o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+len+0.05)}
// a file that cannot be read falls back to the notes
function pick(kind){var l=files[kind]||[];if(!l.length)return Promise.resolve(null);var f=l[Math.floor(Math.random()*l.length)];if(bufs[f])return Promise.resolve(bufs[f]);
  return fetch(f).then(function(r){if(!r.ok)throw 0;return r.arrayBuffer()}).then(function(a){return ctx.decodeAudioData(a)}).then(function(b){return bufs[f]=b}).catch(function(){return null})}
function play(kind){return pick(kind).then(function(b){var t=ctx.currentTime+0.02;
  if(b){var s=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination);s.start(t)}else KINDS[rank(kind)][2].forEach(function(n){note(n[0],t+n[1],n[2])});
  window.dispatchEvent(new CustomEvent("board-sound",{detail:{kind:kind,file:!!b}}))})}
// a tab that may not play (never pressed) leaves the turn to another tab
function ring(kind){wake().catch(function(){});setTimeout(function(){if(!ctx||ctx.state!=="running")return;
  var go=function(){var n=Date.now(),a={};try{a=JSON.parse(get(AT))||{}}catch(e){}if(typeof a!=="object")a={};
    if(n-(a[kind]||0)<GAP)return;for(var k in a)if(rank(k)>rank(kind)&&n-a[k]<NEAR)return;
    a[kind]=n;put(AT,JSON.stringify(a));play(kind)};
  if(navigator.locks)navigator.locks.request(AT,go);else go()},150)}
function feedKind(x){var d=x.dir||"";if(x.fail)return "error";if(/^사용자 →/.test(d))return x.cid?"got":"";if(x.kind==="답"&&/→ 사용자$/.test(d))return "done";
  if(/^팀원 →/.test(d))return x.kind==="끝냄"?"worker":x.kind==="알림"?"error":"";return ""}
function check(d){ // {feed, items, live}: every read of the board
  var L=d.live;if(L){def=!!L.sound;files=L.sound_files||{}}draw();var ni={},nc={},nf={},hit=[],k,off=offs();
  Object.keys(d.feed||{}).forEach(function(no){(d.feed[no]||[]).forEach(function(x){var g=feedKind(x);if(g&&x.id)ni[x.id+(x.fail?"!":"")]=g})});
  (d.items||[]).forEach(function(it){nc[it.no]={s:it.state,q:it.decide?JSON.stringify(it.decide):"",w:(it.dispatch||it.workers||[]).length}});
  ((L&&L.prs)||[]).forEach(function(p){if(p.check==="검사 실패")nf[p.id]=1});
  if(ids){for(k in ni)if(!ids[k])hit.push(ni[k]);
    for(k in nc){var a=cards[k],b=nc[k];if(!a){if(b.s==="run")hit.push("start");continue}
      if(b.s!==a.s)hit.push({run:"start",done:"done",user:"decide"}[b.s]||"");else if(b.s==="run"&&b.w>a.w)hit.push("start");
      if(b.q&&b.q!==a.q)hit.push("decide")}
    if(L&&fails)for(k in nf)if(!fails[k])hit.push("error")}
  ids=Object.assign(ids||{},ni);cards=nc;if(L)fails=nf;
  hit=hit.filter(function(h){return h&&off.indexOf(h)<0}).sort(function(a,b){return rank(b)-rank(a)});if(hit.length&&on())ring(hit[0])}
function svg(p,c){return '<svg'+(c?' class="'+c+'"':'')+' width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>'}
var CK='<path d="M5 12.5l4.5 4.5L19 7.5"/>',SPK='<path d="M11 5L6 9H3v6h3l5 4z"/>';
function draw(){if(!btn)return;var v=on(),off=offs(),s=v+"|"+off;if(btn.dataset.s===s)return;btn.dataset.s=s;
  btn.setAttribute("aria-label","소리: "+(v?"켜짐":"꺼짐"));btn.title="소리: "+(v?"켜짐":"꺼짐");btn.removeAttribute("data-tip");
  btn.innerHTML=svg(SPK+(v?'<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>':'<path d="M16 9.5l5 5M21 9.5l-5 5"/>'));
  var f=pop.contains(document.activeElement)?document.activeElement.dataset.f:"";
  pop.innerHTML='<button type="button" role="menuitemcheckbox" aria-checked="'+v+'" data-all="1" data-f="all">소리 켜기'+svg(CK,"ck")+'</button><i class="sep" role="separator"></i>'+KINDS.map(function(k){var o=off.indexOf(k[0])<0;
    return '<div class="snr"><button type="button" role="menuitemcheckbox" aria-checked="'+o+'" data-k="'+k[0]+'" data-f="k-'+k[0]+'"'+(v?'':' disabled')+'>'+k[1]+svg(CK,"ck")+'</button><button type="button" role="menuitem" class="snp" data-try="'+k[0]+'" data-f="t-'+k[0]+'" aria-label="'+k[1]+' 소리 들어 보기">'+svg('<path d="M8 5.5v13l10-6.5z"/>')+'</button></div>'}).join("");
  if(f){var e=pop.querySelector('[data-f="'+f+'"]');if(e)e.focus()}}
function shut(){pop.hidden=true;btn.setAttribute("aria-expanded","false")}
window.BoardSound={check:check,on:on,
  mine:function(no,st){if(cards&&cards[no])cards[no].s=st}, // the person moved this card: no sound for it
  mount:function(b,p){btn=b;pop=p;draw();
    b.addEventListener("click",function(){if(!p.hidden){shut();return}p.hidden=false;b.setAttribute("aria-expanded","true");p.querySelector("button").focus()});
    p.addEventListener("click",function(e){var x=e.target.closest("button");if(!x)return;e.stopPropagation();
      if(x.dataset.all)put(KEY,on()?"off":"on");
      else if(x.dataset.k){var o=offs(),i=o.indexOf(x.dataset.k);if(i<0)o.push(x.dataset.k);else o.splice(i,1);put(OFF,o.join(","))}
      else if(x.dataset.try)wake().then(function(){play(x.dataset.try)});
      draw()});
    p.addEventListener("keydown",function(e){if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;e.preventDefault();var l=[].slice.call(p.querySelectorAll("button:not(:disabled)")),i=l.indexOf(document.activeElement);l[(i+(e.key==="ArrowDown"?1:l.length-1))%l.length].focus()});
    document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!p.hidden){shut();b.focus()}});
    document.addEventListener("click",function(e){if(!p.hidden&&!b.contains(e.target)&&!p.contains(e.target))shut()});
    addEventListener("blur",function(){if(!p.hidden)shut()})}};
["pointerdown","keydown"].forEach(function(t){addEventListener(t,function(){if(on()&&(!ctx||ctx.state!=="running"))wake().catch(function(){})},true)});
addEventListener("storage",function(){draw()});
})();
