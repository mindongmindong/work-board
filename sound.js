/* sound.js: short sounds for what happens to the work, on the board page (index.html). One sound per kind:
   start  a card goes to 하는 중, or gets a new worker (the person's own words are silent)
   done   a card is done (an answer to the person and a worker's own 끝냄 are silent)
   decide a question to decide, or the person's turn           error  a worker stopped without a report, words not sent,
                                                                      or a PR check failed
   The first read after opening is the baseline, so opening the board never rings. Several kinds in one read play only the
   heaviest (KINDS order, last wins); the same kind waits 8 seconds, a lighter kind waits 2 seconds after another sound, across tabs too
   (localStorage "boardSoundAt" under a lock). The speaker button's menu turns all or one kind off and plays each once:
   localStorage "boardSound" on|off and "boardSoundOff" (kinds, comma-joined); without a pick config.json "sound" decides.
   Files of this computer, sounds/<kind>.mp3 or <kind>-<name>.mp3 (m4a · wav · ogg), replace the notes and are never
   committed; several files of one kind take turns by chance.
   Browsers keep a page silent until the person has pressed or typed on it once after opening.
   Music: this computer's files in music/ (never committed) play in name order, round and round, when the menu's 배경음악 is on
   (localStorage "boardMusic" on|off, off at first; "boardMusicVol" 0..1; "boardMusicAt" the song and second to go on from).
   One tab plays (it holds the lock "boardMusic"); when it closes, another open tab goes on. 다음 곡 reaches that tab by "boardMusicNext". */
(function(){
var KEY="boardSound",OFF="boardSoundOff",AT="boardSoundAt",GAP=8000,NEAR=2000,ctx=null,files={},bufs={},ids=null,cards=null,fails=null,def=false,btn=null,pop=null;
var KINDS=[["start","일을 시작할 때",[[523,0,.15],[659,.1,.25]]],
  ["done","일이 끝났을 때",[[784,0,.35],[1175,.14,.6]]],["decide","정할 것이나 직접 할 일이 생겼을 때",[[880,0,.2],[880,.2,.2],[1319,.4,.6]]],["error","멈추거나 실패했을 때",[[392,0,.3],[294,.22,.6]]]];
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
function feedKind(x){var d=x.dir||"";if(x.fail)return "error";
  if(/^팀원 →/.test(d))return x.kind==="알림"?"error":"";return ""}
// how many of a card's workers the board shows: an Orca worker counts once the live record knows it, so its sound comes
// when its room does; a read that failed keeps the count of before
function crew(it,L,was){if(!it.dispatch||L&&L.agents==="plain")return (it.dispatch||it.workers||[]).length;if(!L||L.ok===false)return was?was.w:0;
  var on=(L.workers||[]).map(function(w){return w.dispatch});return it.dispatch.filter(function(x){return on.indexOf(x)>=0}).length}
// a card's questions, each by its words: "asks" (several to a card), else the older "decide" (review 207: asks rang nothing)
function asked(it){var a=Array.isArray(it.asks)?it.asks.filter(function(x){return x&&(x.q||x.question)}).map(function(x){return String(x.q||x.question)}):[];
  return a.length?a:it.decide?[JSON.stringify(it.decide)]:[]}
function check(d){ // {feed, items, live}: every read of the board, called when the page has drawn it
  var L=d.live;if(L){def=!!L.sound;files=L.sound_files||{};songs=L.music_files||[]}draw();music();var ni={},nc={},nf={},hit=[],k,off=offs();
  Object.keys(d.feed||{}).forEach(function(no){(d.feed[no]||[]).forEach(function(x){var g=feedKind(x);if(g&&x.id)ni[x.id+(x.fail?"!":"")]=g})});
  (d.items||[]).forEach(function(it){nc[it.no]={s:it.state,q:asked(it),w:crew(it,L,cards&&cards[it.no])}});
  ((L&&L.prs)||[]).forEach(function(p){if(p.check==="검사 실패")nf[p.id]=1});
  if(ids){for(k in ni)if(!ids[k])hit.push(ni[k]);
    for(k in nc){var a=cards[k],b=nc[k];if(!a){if(b.s==="run")hit.push("start");continue}
      if(b.s!==a.s)hit.push({run:"start",done:"done",user:"decide"}[b.s]||"");else if(b.s==="run"&&b.w>a.w)hit.push("start");
      if(b.q.some(function(x){return (a.q||[]).indexOf(x)<0}))hit.push("decide")} // a new question, not one taken away
    if(L&&fails)for(k in nf)if(!fails[k])hit.push("error")}
  ids=Object.assign(ids||{},ni);cards=nc;if(L)fails=nf;
  hit=hit.filter(function(h){return h&&off.indexOf(h)<0}).sort(function(a,b){return rank(b)-rank(a)});if(hit.length&&on())ring(hit[0])}
var MU="boardMusic",MV="boardMusicVol",MA="boardMusicAt",MN="boardMusicNext",songs=[],au=null,held=null,wait=null,turn=0,bad=0,now="";
function base(f){return f.split("?")[0]}
function loud(){var v=parseFloat(get(MV));return v>=0&&v<=1?v:0.3}
function musicOn(){return get(MU)==="on"&&on()&&songs.length>0}
function keep(){if(au&&now&&held)put(MA,JSON.stringify([base(now),Math.floor(au.currentTime||0)]))}
function hush(){keep();turn++;if(wait){wait.abort();wait=null}if(au)au.pause();if(held){held();held=null}}
function song(step){if(!held)return;if(!songs.length){hush();return}
  var i=songs.map(base).indexOf(base(now)),at=0;
  if(!now){var a=null;try{a=JSON.parse(get(MA))}catch(e){}if(Array.isArray(a)){i=songs.map(base).indexOf(a[0]);if(i>=0){at=a[1]||0;step=0}}}
  i=i<0?0:(i+step)%songs.length;if(step===0&&now&&au&&au.src){au.play().catch(hush);return}
  var f=songs[i],me=++turn;now=f;
  // the whole file first: the board's server has no byte ranges, which some browsers ask for
  fetch(f).then(function(r){if(!r.ok)throw 0;return r.blob()}).then(function(b){if(me!==turn)return;
    if(!au){au=new Audio();au.addEventListener("ended",function(){song(1)});au.addEventListener("playing",function(){bad=0});au.addEventListener("error",function(){skip(turn)})}
    if(au.src)URL.revokeObjectURL(au.src);au.src=URL.createObjectURL(b);au.volume=loud();if(at)au.currentTime=at;
    return au.play().then(function(){window.dispatchEvent(new CustomEvent("board-music",{detail:{file:base(f)}}))},function(e){if(me===turn&&e.name==="NotAllowedError")hush()})}).catch(function(){skip(me)})}
// a file that cannot be read gives way to the next one; all of them unreadable: silence
function skip(me){if(me!==turn)return;if(++bad>=songs.length){bad=0;hush();return}song(1)}
function music(){if(!musicOn()){if(held||wait)hush();return}if(held||wait)return;
  var ua=navigator.userActivation;if(ua&&!ua.hasBeenActive)return; // the first press on the page comes back here
  if(!navigator.locks){held=function(){};song(0);return}
  var c=wait=new AbortController();
  navigator.locks.request(MU,{signal:c.signal},function(){if(wait!==c)return;wait=null;if(!musicOn())return;return new Promise(function(r){held=r;song(0)})}).catch(function(){if(wait===c)wait=null})}
function svg(p,c){return '<svg'+(c?' class="'+c+'"':'')+' width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>'}
var CK='<path d="M5 12.5l4.5 4.5L19 7.5"/>',SPK='<path d="M11 5L6 9H3v6h3l5 4z"/>';
function draw(){if(!btn)return;var v=on(),off=offs(),m=get(MU)==="on",s=v+"|"+off+"|"+m+"|"+(songs.length>0);if(btn.dataset.s===s)return;btn.dataset.s=s;
  btn.setAttribute("aria-label","소리: "+(v?"켜짐":"꺼짐"));btn.title="소리: "+(v?"켜짐":"꺼짐");btn.removeAttribute("data-tip");
  btn.innerHTML=svg(SPK+(v?'<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>':'<path d="M16 9.5l5 5M21 9.5l-5 5"/>'));
  var f=pop.contains(document.activeElement)?document.activeElement.dataset.f:"";
  pop.innerHTML='<button type="button" role="menuitemcheckbox" aria-checked="'+v+'" data-all="1" data-f="all">소리 켜기'+svg(CK,"ck")+'</button><i class="sep" role="separator"></i>'+KINDS.map(function(k){var o=off.indexOf(k[0])<0;
    return '<div class="snr"><button type="button" role="menuitemcheckbox" aria-checked="'+o+'" data-k="'+k[0]+'" data-f="k-'+k[0]+'"'+(v?'':' disabled')+'>'+k[1]+svg(CK,"ck")+'</button><button type="button" role="menuitem" class="snp" data-try="'+k[0]+'" data-f="t-'+k[0]+'" aria-label="'+k[1]+' 소리 들어 보기">'+svg('<path d="M8 5.5v13l10-6.5z"/>')+'</button></div>'}).join("")+(songs.length?'<i class="sep" role="separator"></i><div class="snr"><button type="button" role="menuitemcheckbox" aria-checked="'+m+'" data-music="1" data-f="music"'+(v?'':' disabled')+'>배경음악'+svg(CK,"ck")+'</button><button type="button" role="menuitem" class="snp" data-next="1" data-f="next" aria-label="다음 곡" title="다음 곡"'+(v&&m?'':' disabled')+'>'+svg('<path d="M6 5.5v13l9-6.5zM18 5.5v13"/>')+'</button></div><label class="snv">음악 크기<input type="range" min="0" max="1" step="0.05" value="'+loud()+'"'+(v&&m?'':' disabled')+'></label>':"");
  if(f){var e=pop.querySelector('[data-f="'+f+'"]');if(e)e.focus()}}
function shut(){pop.hidden=true;btn.setAttribute("aria-expanded","false")}
window.BoardSound={check:check,on:on,
  mine:function(no,st){if(cards&&cards[no])cards[no].s=st}, // the person moved this card: no sound for it
  mount:function(b,p){btn=b;pop=p;draw();
    b.addEventListener("click",function(){if(!p.hidden){shut();return}p.hidden=false;b.setAttribute("aria-expanded","true");p.querySelector("button").focus()});
    p.addEventListener("click",function(e){var x=e.target.closest("button");if(!x)return;e.stopPropagation();
      if(x.dataset.all)put(KEY,on()?"off":"on");
      else if(x.dataset.k){var o=offs(),i=o.indexOf(x.dataset.k);if(i<0)o.push(x.dataset.k);else o.splice(i,1);put(OFF,o.join(","))}
      else if(x.dataset.music)put(MU,get(MU)==="on"?"off":"on");
      else if(x.dataset.next){if(held)song(1);else put(MN,String(Date.now()))}
      else if(x.dataset.try)wake().then(function(){play(x.dataset.try)});
      draw();music()});
    p.addEventListener("input",function(e){if(e.target.type!=="range")return;put(MV,e.target.value);if(au)au.volume=loud()});
    p.addEventListener("keydown",function(e){if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;e.preventDefault();var l=[].slice.call(p.querySelectorAll("button:not(:disabled)")),i=l.indexOf(document.activeElement);l[(i+(e.key==="ArrowDown"?1:l.length-1))%l.length].focus()});
    document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!p.hidden){shut();b.focus()}});
    document.addEventListener("click",function(e){if(!p.hidden&&!b.contains(e.target)&&!p.contains(e.target))shut()});
    addEventListener("blur",function(){if(!p.hidden)shut()})}};
["pointerdown","keydown","click"].forEach(function(t){addEventListener(t,function(){if(on()&&(!ctx||ctx.state!=="running"))wake().catch(function(){});music()},true)});
addEventListener("pagehide",keep);
addEventListener("storage",function(e){draw();if(e.key===MV&&au)au.volume=loud();if(e.key===MN&&held)song(1);music()});
})();
