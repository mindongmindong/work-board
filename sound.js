/* sound.js: a short chime when work ends, on the board page (index.html). It rings when
   - the lead or a worker finishes an answer to the person (feed "… → 사용자", kind 답), or
   - a card becomes done, becomes the person's turn (user), or gets a question to decide.
   A worker's own 끝냄 does not ring: the lead still checks that work and answers after it.
   The first read after opening is the baseline, so opening the board never rings. What comes within 8 seconds rings
   once, across tabs too (localStorage "boardSoundAt" under a lock). The speaker button turns it on and off, kept in
   localStorage "boardSound"; without a pick, config.json "sound" (live.json) decides, off by default.
   A sound file of this computer, sounds/done.mp3 (m4a · wav · ogg), replaces the notes and is never committed.
   Browsers keep a page silent until the person has pressed or typed on it once after opening. */
(function(){
var KEY="boardSound",AT="boardSoundAt",GAP=8000,ctx=null,file="",buf=null,ids=null,cards=null,def=false,btn=null;
function on(){var v=null;try{v=localStorage.getItem(KEY)}catch(e){}return v?v==="on":def}
function wake(){try{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();return ctx.state==="running"?Promise.resolve():ctx.resume()}catch(e){return Promise.reject(e)}}
function note(f,t,len){var o=ctx.createOscillator(),g=ctx.createGain();o.type="sine";o.frequency.value=f;
  g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.22,t+0.015);g.gain.exponentialRampToValueAtTime(0.0001,t+len);
  o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+len+0.05)}
// sounds/done.* on this computer (live.json "sound_file") plays instead of the two notes; a file that cannot be read falls back
function sound(){if(!file)return Promise.resolve(null);if(buf&&buf.f===file)return Promise.resolve(buf.b);var f=file;
  return fetch(f).then(function(r){if(!r.ok)throw 0;return r.arrayBuffer()}).then(function(a){return ctx.decodeAudioData(a)}).then(function(b){buf={f:f,b:b};return b}).catch(function(){return null})}
function chime(){return sound().then(function(b){var t=ctx.currentTime+0.02;
  if(b){var s=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination);s.start(t)}else{note(784,t,0.35);note(1175,t+0.14,0.6)}
  window.dispatchEvent(new CustomEvent("board-chime",{detail:b?"file":"notes"}))})}
// a tab that may not play (never pressed) leaves the turn to another tab
function ring(){wake();setTimeout(function(){if(!ctx||ctx.state!=="running")return;
  var go=function(){var n=Date.now(),l=0;try{l=+localStorage.getItem(AT)||0}catch(e){}if(n-l<GAP)return;try{localStorage.setItem(AT,String(n))}catch(e){}chime()};
  if(navigator.locks)navigator.locks.request(AT,go);else go()},150)}
function check(d){ // {feed, items, def}: every read of the board
  def=!!d.def;file=d.file||"";draw();var ni={},nc={},hit=false,k;
  Object.keys(d.feed||{}).forEach(function(no){(d.feed[no]||[]).forEach(function(x){if(x.kind==="답"&&/→ 사용자$/.test(x.dir||"")&&x.id)ni[x.id]=1})});
  (d.items||[]).forEach(function(it){nc[it.no]={s:it.state,q:it.decide?JSON.stringify(it.decide):""}});
  if(ids){for(k in ni)if(!ids[k])hit=true;
    for(k in nc){var a=cards[k],b=nc[k];if(!a)continue;if(b.s!==a.s&&(b.s==="done"||b.s==="user"))hit=true;if(b.q&&b.q!==a.q)hit=true}}
  ids=Object.assign(ids||{},ni);cards=nc;if(hit&&on())ring()}
function draw(){if(!btn)return;var v=on(),s=String(v);if(btn.getAttribute("aria-pressed")===s)return;btn.setAttribute("aria-pressed",s);
  btn.title=v?"끝나면 소리 켜짐":"끝나면 소리 꺼짐";btn.removeAttribute("data-tip");
  btn.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z"/>'+(v?'<path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>':'<path d="M16 9.5l5 5M21 9.5l-5 5"/>')+'</svg>'}
window.BoardSound={check:check,on:on,
  mine:function(no,st){if(cards&&cards[no])cards[no].s=st}, // the person moved this card: no chime for it
  mount:function(b){btn=b;draw();b.addEventListener("click",function(){var v=!on();try{localStorage.setItem(KEY,v?"on":"off")}catch(e){}draw();if(v)wake().then(chime)})}};
["pointerdown","keydown"].forEach(function(t){addEventListener(t,function(){if(on()&&(!ctx||ctx.state!=="running"))wake().catch(function(){})},true)});
addEventListener("storage",draw);
})();
