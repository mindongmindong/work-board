// 현황판 「사무실」 보기: every worktree is an igloo, its worker the penguin inside, the worker's helpers small penguins beside it.
// Reads status.json · live.json · feed.json only; talking goes through POST /say like index.html.
(function(){
var DEMO=(new URLSearchParams(location.search)).get("demo")||"";
var LASTSAID=null,D=null,LV=null,FD={},SEEN=null,PANEL=null,LASTFOCUS=null,OUT={},KNOWN=null,CABSIG="",MDH={};
var RM=matchMedia("(prefers-reduced-motion: reduce)");
var $=function(id){return document.getElementById(id)};

function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
// no code names, dispatch ids or commit hashes on screen
function clean(s){return String(s||"").replace(/\*\*/g,"").replace(/\bctx_[0-9a-f]+\b/g,"").replace(/\b(task|feat|fix)\/[\w.\-\/]+/g,"").replace(/\([0-9a-f]{7,40}\)/g,"").replace(/\b[0-9a-f]{7,40}\b/g,"").replace(/\(\s*[,·]?\s*\)/g,"").replace(/,\s*\)/g,")").replace(/\(\s*,\s*/g,"(").replace(/[ \t]{2,}/g," ").trim()}
function dayDiff(x){var a=new Date(x),b=new Date();a.setHours(0,0,0,0);b.setHours(0,0,0,0);return Math.round((b-a)/864e5)}
function hm(x){var d=new Date(x);return (dayDiff(x)>0?(d.getMonth()+1)+"-"+d.getDate()+" ":"")+("0"+d.getHours()).slice(-2)+":"+("0"+d.getMinutes()).slice(-2)}
function shipped(it){return BoardKinds.shipped(it)}
function prsOf(){var m={};((LV&&LV.prs)||[]).forEach(function(p){m[p.id]=p});return m}
function prState(p){if(!p)return "gone";return /실패|멈춤/.test(p.check)?"bad":p.check==="검사 통과"?"ok":"run"}
var PRWORD={run:"검사 중",ok:"통과",bad:"실패",gone:"끝남"};

// what one desk shows: kind work/rest/hand/empty, the step on the monitor, the PR notes
function deskOf(it){var P=prsOf(),prs=(it.pr||[]).slice(-2).map(function(n){return {n:n,s:prState(P[n])}});
  var ws=((LV&&LV.workers)||[]).filter(function(w){return BoardKinds.workersOf(it).indexOf(w.dispatch)>=0});
  var idle=ws.length>0&&ws.every(function(w){return w.idle});
  var bad=prs.some(function(p){return p.s==="bad"});
  // waiting on the person (wait · user): the member's last working step stays on the monitor; finished today: 끝남 until the day ends
  var mine=!it.answered&&(it.state==="wait"||it.state==="user"),over=it.state==="done";
  // the board's own step (kanban · graph · chat): a card waiting on the person stays at the step its work reached (review 209)
  var step=it.state==="todo"?"":BoardKinds.where(it).step;
  // waiting with no worker yet (a start condition, no dispatch): an empty desk, not a member at rest
  var nobody=it.state==="wait"&&!(it.dispatch&&[].concat(it.dispatch).length)&&!it.who&&!(it.workers&&it.workers.length);
  // red and a raised hand only when the user must decide; a failed check is the member's to fix (orange)
  // a decision (decide or 내 차례(결정)) raises a hand; 내 차례(작업) leans back until the user has done it
  var kind=(it.state==="todo"||nobody)?"empty":(it.decide||mine&&it.state==="wait")?"hand":mine&&it.state==="user"?"rest":(it.state==="ready"||over||shipped(it)||idle||BoardKinds.isWait(it,step))?"rest":"work";
  // merged but not shipped: nothing for anyone to do until the next release is put together, and the lead asks then
  var calm=!it.decide&&!bad&&(shipped(it)||over),into=(/(\S+) 합침/.exec(it.short||"")||[])[1];
  var why=nobody&&!it.decide?"아직 팀원 없음 · 시작 조건 기다림":it.decide?clean(it.decide)+(BoardKinds.askCount(it)>1?" · 외 "+(BoardKinds.askCount(it)-1)+"개":""):mine?(it.state==="wait"?"결정 기다림":"직접 할 일 기다림")+(it.short?" · "+clean(it.short):""):bad?"검사 실패 · 팀원이 고치는 중":over?"오늘 끝남 · 결과물은 카드 방에":calm?(into?into+"에 들어감 · ":"")+"할 일 없음 · 다음 배포 고를 때 팀장이 물음":"";
  if(it.state==="todo"&&it.short)why=clean(it.short); // not started or waiting on other work: say what it waits for, not 「시작 전」
  return {no:it.no,title:it.title,kind:kind,step:step,prs:it.state==="todo"?[]:prs,why:why,bad:bad&&!it.decide,calm:calm,held:mine&&kind==="rest",over:over,it:it}}

/* ---------- drawing ---------- */
/* The monitor colour says who acts next. Only the person's turn (decide red, own task amber) and a failed check (orange) are
   strong; a worker at work is a pale screen with its step, so a glance finds the seats that need the person. */
// office.css :root has every --of-* colour of the drawing, once for the light room and once for the dark one
var SCREEN={mine:"#FBBF24",bad:"#D97706",on:"var(--of-scr-on)",off:"var(--of-scr-off)",done:"var(--of-scr-done)",lead:"#1E3A8A"},
    INK={mine:"#3D2A00",bad:"var(--of-ink-bad)",on:"var(--of-ink-on)",off:"var(--of-ink-off)"};
function screen(o){var k=o.kind;
  if(k==="empty")return ["","none"];
  if(o.it&&o.it.kind==="deploy"&&(o.step==="DB"||o.step==="앱"))o=Object.assign({},o,{step:o.step+" 배포"}); // 「앱」 alone on a monitor says nothing
  // the person's turn (a choice, a task of their own, or another card of this seat that asks) in the words of the top count
  if(o.held||k==="hand"||o.ask)return ["정할 것","mine"];
  if(o.bad)return [o.step,"bad"];
  if(o.it&&o.it.state==="ready")return ["팀장 확인","off"];
  if(k==="rest")return [o.step,o.step==="합침"||o.step==="끝남"?"done":"off"];
  return [o.step,"on"]}

// the card the board's chat panel is on: its desk is marked (the board posts {board:"sel",no})
var SELNO=0,MINEON=false;
// the 사장 and the 서류함 wear the diamond while their list is open (the board's 결정함, or the panel here)
function bossOn(){return MINEON||!!PANEL&&PANEL.t==="tray"}
function cabOn(){return !!PANEL&&PANEL.t==="cab"}
function markFixed(){var b=document.querySelector("[data-tray]"),c=document.querySelector("[data-cab]");if(b)b.classList.toggle("sel",bossOn());if(c)c.classList.toggle("sel",cabOn());if(window.Office3D&&Office3D.mark)Office3D.mark()}
addEventListener("message",function(e){if(e.origin!==location.origin||!e.data||e.data.board!=="sel")return;MINEON=!!e.data.mine;markFixed();SELNO=e.data.open===false?-1:typeof e.data.no==="string"&&/^s:/.test(e.data.no)?e.data.no:+e.data.no||0;
  [].forEach.call(document.querySelectorAll(".job[data-job]"),function(j){var on=SELNO&&j.dataset.job===String(SELNO);if(on)j.setAttribute("aria-current","true");else j.removeAttribute("aria-current")});
  [].forEach.call(document.querySelectorAll(".desk[data-desk],.desk[data-lead]"),function(b){var on=b.dataset.lead?leadSel():SELNO&&(b.dataset.desk===String(SELNO)||(" "+(b.dataset.cards||"")+" ").indexOf(" "+SELNO+" ")>=0);b.classList.toggle("sel",!!on);if(on)b.setAttribute("aria-current","true");else b.removeAttribute("aria-current")});
  [].forEach.call(document.querySelectorAll(".desk[data-sess]"),function(b){var on=SELNO==="s:"+b.dataset.sess;b.classList.toggle("sel",on);if(on)b.setAttribute("aria-current","true");else b.removeAttribute("aria-current")});markedPost()});
// tells the board whether a desk here belongs to the talk on screen, so the chat head shows the same diamond only then
var MARKED="";
// only a marked desk or 3D tag on screen counts (a desk inside a closed igloo, or an igloo's own 관리 세션, does not)
function markedPost(){if(parent===window)return;var on=[].some.call(document.querySelectorAll(".desk.sel,.o3t .t3.sel"),function(e){var r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=="hidden"}),k=SELNO+":"+on;if(k===MARKED)return;MARKED=k;try{parent.postMessage({board:"marked",no:SELNO,on:on},location.origin)}catch(e){}}
setInterval(markedPost,1000); // the 3D room changes (igloo in or out, 2D/3D) without a render here
// inside the board with the chat on 「전체」 (no card): the talk is with the lead, so the lead's card is the selected one
function leadSel(){return parent!==window&&!SELNO}
// a bubble goes once its room was opened (user 12-22): a word already on screen there stays off until a newer one comes;
// what is going on now (답 쓰는 중 · 지금 하는 일 · 정할 것) is off only while that room is open, the room shows it itself
function chatLS(k,d){try{var v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}}
function wasRead(no,at){return at<=((chatLS("chatSeen",{})||{})[no]||"")}
function roomOpen(no){return parent!==window&&chatLS("chatOpen",true)&&chatLS("chatMode","conv")==="conv"&&+chatLS("chatConv",0)===(+no||0)}
addEventListener("storage",function(e){if(/^chat(Seen|SeenAll|Open|Mode|Conv)$/.test(e.key||"")&&D)render()});
// a seat's picture is its room (roomScene below): the worker's penguin at its desk in the igloo
function deskSvg(o){var k=o.kind;
  return roomScene({lit:k==="work",stem:k==="empty"?"":seatStem(o),state:o.held||k==="hand"?"hand":k==="work"&&o.step==="검사"?"check":k,mon:screen(o),hand:k==="hand",kind:k,hs:o.hs,ms:o.ms})}
function leadSvg(busy,hs){return roomScene({lead:true,lit:busy,stem:ART&&ART.lead,state:busy?"work":"rest",mon:["","lead"],hs:hs,ms:machines()})}
// the user's own seat: the boss penguin behind a wide desk with a 「사장」 plate; the papers to answer sit on it, a red flag when there is something
function bossSvg(n){return artBoss(n)}
/* ---------- picture characters ----------
   The people are pictures from a folder with a manifest: art/local/manifest.json first (this computer's own pictures,
   never committed), else art/penguin/manifest.json (our own penguins, committed; "rig": true = the members and their
   helpers are drawn by penguin.js, the boss is a picture). Neither (or ?art=0): the rooms stay empty.
   {"workers":["p1",...], "boss":"boss", "lead":"lead"} names file stems in that folder:
   <worker>-work|rest|hand|check, <boss>-idle|wait, <lead>-work|rest, each .gif (moving)
   and .png (first frame, used when motion is reduced). */
var ART=null;
// the penguin's size on a desk; its feet stay on the desk top (y 108) whatever the size
var PENG=88;
function artImg(stem,state,cx){return '<image href="'+esc(ART.base||"art/local/")+esc(stem)+'-'+state+(RM.matches?".png":".gif")+'" x="'+(cx-PENG/2)+'" y="'+(108-PENG)+'" width="'+PENG+'" height="'+PENG+'"/>'}
function flatDesk(x,w,stroke){return '<rect x="'+x+'" y="100" width="'+w+'" height="20" rx="6" fill="var(--of-desk)" stroke="'+(stroke||"var(--of-desk-line)")+'" stroke-width="'+(stroke?2:1)+'"/>'}
function flatMonitor(x,text,mode){var on=!!mode&&mode!=="none",color=SCREEN[mode]||"var(--of-scr-none)",ink=INK[mode]||"#fff",cx=x+32;
  if(mode==="done")text="✓ "+text;
  return '<rect x="'+(cx-4)+'" y="92" width="8" height="7" fill="var(--of-metal)"/><rect x="'+(cx-12)+'" y="97" width="24" height="3" rx="1.5" fill="var(--of-metal)"/>'+
  '<rect x="'+x+'" y="50" width="64" height="42" rx="5" fill="var(--of-frame)"/><rect x="'+(x+3)+'" y="53" width="58" height="36" rx="3" fill="'+(on?color:"var(--of-scr-none)")+'"/>'+
  (on&&text?'<text x="'+cx+'" y="75.5" text-anchor="middle" font-size="12.5" font-weight="700" fill="'+ink+'">'+esc(text)+'</text>':'')+
  (mode==="lead"?'<rect x="'+(x+10)+'" y="61" width="36" height="3" rx="1.5" fill="var(--of-scr-lines)"/><rect x="'+(x+10)+'" y="68" width="26" height="3" rx="1.5" fill="var(--of-scr-lines)"/><rect x="'+(x+10)+'" y="75" width="32" height="3" rx="1.5" fill="var(--of-scr-lines)"/>':'')}
function flatMug(x){return '<g><rect x="'+x+'" y="86" width="13" height="14" rx="3" fill="var(--of-paper)" stroke="var(--of-metal)"/><path d="M'+(x+13)+' 89 q5 0 5 4 q0 4 -5 4" fill="none" stroke="var(--of-metal)" stroke-width="1.6"/>'+
  '<g class="steam" stroke="var(--of-steam)" stroke-width="1.6" fill="none" stroke-linecap="round"><path d="M'+(x+4)+' 82 q-2 -3 0 -6 q2 -3 0 -6"/><path d="M'+(x+9)+' 82 q-2 -3 0 -6 q2 -3 0 -6"/></g></g>'}
function flatPapers(x,n,label){var s="";for(var i=0;i<n;i++)s+='<rect x="'+x+'" y="'+(97-i*3)+'" width="36" height="3" rx="1" fill="'+(i%2?"var(--of-paper-2)":"var(--of-paper)")+'" stroke="var(--of-paper-line)" stroke-width=".8"/>';
  return s+(label?'<text x="'+(x+18)+'" y="'+(88-n*3)+'" text-anchor="middle" font-size="10" font-weight="600" fill="var(--of-label)">'+esc(label)+'</text>':'')}
// the picture of a member: the one penguin with this member's things on (penguin.js), or a picture of this computer's own set
function artWho(stem,state){return '<g class="hbody" data-look="'+esc(stem)+'" data-state="'+state+'">'+(ART.rig&&BoardPenguin.LOOKS[stem]?BoardPenguin.svg(stem,state):artImg(stem,state,110))+'</g>'}
// one worker, one look everywhere (server /people)
function seatStem(o){var w=ART&&ART.workers||[],nm=o.who||(o.it?memberOf(o.it):"")||(o.no?"":o.title);return !w.length?"":nm?BoardKinds.lookStem(nm,w):w[o.no%w.length]}
function artBoss(n){var s='<svg viewBox="-20 0 240 160" aria-hidden="true">';
  if(ART&&ART.boss)s+=artImg(ART.boss,n?"wait":"idle",100);
  s+=flatDesk(-10,220)+'<rect x="80" y="104" width="40" height="12" rx="2" fill="var(--of-plate)" stroke="var(--of-plate-line)"/><text x="100" y="113.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="#3F2E12">사장</text>';
  s+=flatPapers(2,Math.min(n,5),"");
  if(n)s+='<path d="M34 '+(97-Math.min(n,5)*3)+' l0 -16 l12 4.5 l-12 4.5" fill="#DC2626" stroke="#B91C1C" stroke-width="1"/>';
  s+='<rect x="160" y="86" width="30" height="14" rx="2" fill="var(--of-pad)" stroke="var(--of-pad-line)"/><path d="M175 86 L175 100" stroke="var(--of-pad-line)"/>';
  return s+'</svg>'}
function plane(){return '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M2 11 L22 3 L15 21 L11 13 Z" fill="var(--of-paper)" stroke="#1E4FD8" stroke-width="1.4" stroke-linejoin="round"/><path d="M11 13 L22 3" stroke="#1E4FD8" stroke-width="1.2"/></svg>'}

// the 서류함 beside the lead desk: a grey filing cabinet, manila folders sticking out of the open top drawer,
// as many folders as outputs in progress (up to six); the count itself is the 「안 본 것 N」 badge under it, only when N > 0
function cabinetSvg(n){var s='<svg viewBox="0 0 130 160" aria-hidden="true"><ellipse cx="65" cy="146" rx="52" ry="7" fill="var(--of-shadow)"/>';
  s+='<rect x="24" y="40" width="82" height="104" rx="4" fill="var(--of-cab)"/><rect x="100" y="42" width="6" height="100" rx="2" fill="var(--of-cab-dark)"/>';
  s+='<rect x="22" y="36" width="86" height="7" rx="2" fill="var(--of-cab-dark)"/>';
  var k=Math.min(n,6);for(var i=0;i<k;i++){var x=32+i*10,c=["var(--of-fold-1)","var(--of-fold-2)","var(--of-fold-3)"][i%3];s+='<path d="M'+x+' 44 L'+x+' '+(30-(i%2)*4)+' l4 -4 l10 0 l2 4 L'+(x+16)+' 44 Z" fill="'+c+'" stroke="var(--of-fold-line)" stroke-width=".8"/>'}
  [46,78,110].forEach(function(y,i){s+='<rect x="28" y="'+y+'" width="70" height="29" rx="3" fill="'+(i?"var(--of-cab-front)":"var(--of-cab-top)")+'" stroke="var(--of-cab-line)" stroke-width=".8"/>'+
    '<rect x="53" y="'+(y+17)+'" width="20" height="4" rx="2" fill="var(--of-cab-pull)"/>'+
    '<rect x="51" y="'+(y+4)+'" width="24" height="10" rx="1.5" fill="var(--of-paper)" stroke="var(--of-cab-line)" stroke-width=".7"/>'});
  return s+'</svg>'}
function sheet(){return '<svg viewBox="0 0 24 28" width="22" height="26"><path d="M3 2 L16 2 L21 7 L21 26 L3 26 Z" fill="var(--of-paper)" stroke="var(--of-cab-dark)" stroke-width="1.3" stroke-linejoin="round"/><path d="M16 2 L16 7 L21 7" fill="none" stroke="var(--of-cab-dark)" stroke-width="1.1"/><path d="M7 12 H17 M7 16 H17 M7 20 H13" stroke="var(--of-tray)" stroke-width="1.4"/></svg>'}

/* ---------- page ---------- */
// cards the user put away (status.json "hidden") are out of the office too
function items(){return ((D&&D.items)||[]).filter(function(it){return !BoardKinds.away(it)})}
function desks(){var all=items(),today=new Date().toDateString(),held=function(it){return !it.answered&&(it.state==="wait"||it.state==="user"||!!it.decide)},
    // cards waiting on the user get a desk too, first, so the whole team is in the room; desks finished today stay, last, until the day ends
    act=all.filter(function(it){return it.state==="run"||it.state==="ready"||it.state==="wait"||it.state==="user"||(it.state==="done"&&it.since&&new Date(it.since).toDateString()===today)})
      .sort(function(a,b){return ((a.state==="done")-(b.state==="done"))||(held(b)-held(a))||a.no-b.no});
  var out=act.map(deskOf);
  // a worker no card names still gets a desk, so nobody working is missing; one that belongs to a card (a new
  // dispatch of it) sits at that card's desk instead of a desk of its own
  ((LV&&LV.workers)||[]).forEach(function(w,i){if(!cardOfWorker(w))out.push({no:0,key:"w"+i,title:w.title,kind:w.idle?"rest":"work",step:"",prs:[],why:"",it:null,disp:w.dispatch})});
  all.filter(function(it){return it.state==="todo"}).sort(function(a,b){return a.no-b.no}).forEach(function(it){out.push(deskOf(it))});
  return out}
// one seat per worker: the cards one worker holds (server /people: same name or same Orca dispatch) sit together,
// the card being worked on first; cards with no worker, cardless workers and today's finished desks keep a seat each
function seats(ds){var out=[],by={};
  ds.forEach(function(d){var w=!d.over&&d.no&&d.kind!=="empty"?memberOf(d.it):"";if(!w){out.push({one:d});return}
    if(!by[w]){by[w]={who:w,jobs:[]};out.push(by[w])}by[w].jobs.push(d)});
  out.forEach(function(x){if(!x.jobs)return;var work=x.jobs.filter(function(d){return d.kind==="work"}).sort(function(a,b){return String(b.it.since||"")>String(a.it.since||"")?1:-1});
    x.cur=work[0]||null;x.rep=x.cur||x.jobs.filter(function(d){return d.kind==="hand"})[0]||x.jobs[0];
    var r=function(d){return d===x.rep?0:d.kind==="hand"?1:2};x.jobs.sort(function(a,b){return r(a)-r(b)||a.no-b.no})});
  return out}
/* layers: a seat whose card waits for cards at other seats (status.json "after") stands a row under them, in the
   middle of its targets, so the waiting reads as a tree: lead → the row of members → the seats that wait for them.
   Waiting for a seat that itself waits makes one more row. When a target is done its line goes and the seat moves up.
   Places are counted in grid columns (1 = first); a half column is a seat between two (moved right by half a column).
   In a row, the seats with more targets are placed first (they need the middle); a seat whose middle is taken moves to
   the nearest free half column of its row, right first. */
var COLW=380+24; // one column of .team: seat width + column gap (office.css)
function seatNos(x){return x.jobs?x.jobs.map(function(j){return j.no}):x.one&&x.one.no?[x.one.no]:[]}
function layers(live){var all=(D&&D.items)||[],of={};live.forEach(function(x,i){seatNos(x).forEach(function(n){of[n]=i})});
  // the seats each seat waits for (its own cards' targets that sit at another seat)
  var tg=live.map(function(x,i){var t={};seatNos(x).forEach(function(n){var it=all.filter(function(c){return c.no===n})[0];
    if(it)BoardDeps.live(it,all).forEach(function(m){if(m in of&&of[m]!==i)t[of[m]]=1})});return Object.keys(t).map(Number)});
  var dp=[],on=[];function d(i){if(dp[i]!=null)return dp[i];if(on[i])return 0;on[i]=1;var k=0;tg[i].forEach(function(j){k=Math.max(k,d(j)+1)});on[i]=0;return dp[i]=k}
  live.forEach(function(x,i){d(i)});
  var at=[],used={},rows=0,cols=0;
  function free(r,c){return !(used[r]||[]).some(function(u){return Math.abs(u-c)<1})}
  function put(i,r,c){(used[r]=used[r]||[]).push(c);at[i]={row:r,col:c};rows=Math.max(rows,r+1);cols=Math.max(cols,Math.ceil(c))}
  // the seats that wait for nobody: five to a row, the next five a row under them
  var k0=0;live.forEach(function(x,i){if(dp[i])return;put(i,Math.floor(k0/5),k0%5+1);k0++});
  var deep=live.map(function(x,i){return i}).filter(function(i){return dp[i]}).sort(function(a,b){return dp[a]-dp[b]||tg[b].length-tg[a].length||a-b});
  deep.forEach(function(i){var cs=tg[i].map(function(j){return at[j].col}),c=Math.round((Math.min.apply(null,cs)+Math.max.apply(null,cs)))/2,r=dp[i];
    for(var k=0;;k++){var t=c+(k%2?(k+1)/4:-k/4);if(t>=1&&free(r,t)){put(i,r,t);break}if(k>400){put(i,r,c+101);break}}});
  return {at:at,rows:rows,cols:cols}}
// a card row's state word on a worker seat: what is being done, else why it waits
function jobWord(d){if(d.kind==="hand")return ["결정 기다림","warn"];if(d.it&&d.it.answered&&d.kind!=="work")return ["답함 · 반영 기다림",""];if(d.held)return ["직접 할 일","warn"];if(d.bad)return ["검사 실패","danger"];
  if(d.kind==="work")return [(d.step?d.step+" ":"")+"하는 중",""];if(d.calm)return ["할 일 없음",""];if(d.it&&d.it.state==="ready")return ["팀장 확인 중",""];return ["대기",""]}
// the card a live worker works for: its dispatch in a card's list (put-away cards too), a card naming its folder
// (who · workers), the card of another live worker in the same folder, or a title that starts with the card number
function cardOfWorker(w){var all=(D&&D.items)||[],folder=String(w.folder||""),hit=null;
  all.forEach(function(it){if(!hit&&BoardKinds.workersOf(it).indexOf(w.dispatch)>=0)hit=it});if(hit)return hit;
  if(folder)all.forEach(function(it){if(!hit&&(String(it.who||"").replace(/^팀원\s*/,"").trim()===folder||(it.workers||[]).map(String).indexOf(folder)>=0))hit=it});if(hit)return hit;
  if(folder)((LV&&LV.workers)||[]).forEach(function(x){if(hit||x===w||String(x.folder||"")!==folder)return;all.forEach(function(it){if(!hit&&BoardKinds.workersOf(it).indexOf(x.dispatch)>=0)hit=it})});if(hit)return hit;
  var m=/^\s*(\d+)\s*(번|·|\.|:)/.exec(String(w.title||""));if(m)all.forEach(function(it){if(!hit&&it.no===+m[1])hit=it});
  return hit}
// everything the user must answer: 내 차례 cards and desks with something to decide (one count, one place)
// the decision pages the 사장 counts here: in the main view and in the lead's igloo, not in another igloo (a page names no
// card); while the lead's worktree is not known (no lead room), in every igloo, since the 사장 desk is only inside one
function dpages(){var k=igOpenKey(),lt=leadTop();return !k||k==="lead"||!lt||k===lt?BoardPages.list():[]}
function mine(){return items().filter(function(it){return !it.answered&&(it.state==="wait"||it.state==="user"||((it.state==="run"||it.state==="ready")&&it.decide))}).sort(BoardFirst(items()))}
function leadMail(re){re=re||/^팀장 →/;var best=null;Object.keys(FD).forEach(function(no){(FD[no]||[]).forEach(function(m){if(re.test(m.dir)&&(!best||m.at>best.m.at))best={no:+no,m:m}})});return best}

/* ---------- 서류함: card links are the outputs ---------- */
var OKW={mock:"시안",doc:"문서",shot:"캡처",link:"웹"};
function bare(h){return String(h).split("#")[0].split("?")[0]}
// the kind comes from the address: a picture or the shots page is a 캡처, a .md a 문서, any other page on this Mac or
// under /f/ a 시안, an address on the web (http) a 웹 link
function outKind(l){var h=bare(l.href);
  if(/^\/shots\.html/.test(l.href)||/\.(png|jpe?g|webp|gif|svg)$/i.test(h))return "shot";
  if(/\.md$/i.test(h))return "doc";
  if(/^https?:/i.test(h))return "link";
  return "mock"}
// the cabinet holds what the user reads; worker briefs and lead/worker working notes ("team": true) stay off it
function forUser(l){return !l.team&&!/^지시서/.test(l.label||"")}
function outs(){var list=[],O=OUT||{};items().forEach(function(it){var seen={};(it.links||[]).forEach(function(l){if(!l||!l.href||!forUser(l))return;var o=O[l.href]||{};
    // the same address twice on one card is one output (the later name wins)
    if(seen[l.href]){seen[l.href].label=l.label||seen[l.href].label;return}
    var mem=memberOf(it);list.push(seen[l.href]={href:l.href,url:BoardKinds.link(l.href),label:l.label||l.href,no:it.no,title:it.title,done:it.state==="done",at:l.at||o.first||it.since||it.added||"",kind:outKind(l),jk:o.kind||"",ask:!!it.decide,i:list.length,mem:mem,by:l.by||mem||"팀장"})})});
  return list.sort(function(a,b){return a.at<b.at?1:a.at>b.at?-1:b.no-a.no||b.i-a.i})}
// who made a card's outputs: the card's member (its 「who」, its plain-mode worker name, else the worker its dispatch
// names); none means the lead. A link's own "by" wins row by row.
function memberOf(it){var p=BoardKinds.workerOf(it.no);if(p)return p;var w=String(it.who||"").replace(/^팀원\s*/,"").replace(/\s*\(\d+번과 같은 일꾼\)/,"").trim();if(w&&w!=="팀장"&&!/^\(일꾼 없음\)/.test(w))return w;
  if((it.workers||[]).length)return String(it.workers[0]);
  var ws=((LV&&LV.workers)||[]).filter(function(x){return BoardKinds.workersOf(it).indexOf(x.dispatch)>=0});return ws.length?clean(ws[0].title):""}
// what the user has opened: this browser only (localStorage); on the very first visit everything already there counts as read
var RK="office.outputs.read";
function readMap(){try{return JSON.parse(localStorage.getItem(RK)||"null")}catch(e){return null}}
function saveRead(m){try{localStorage.setItem(RK,JSON.stringify(m))}catch(e){}}
function READ(){if(!DEMO){var o={};outs().forEach(function(x){if(BoardOpened.is(x.href))o[x.href]=1});return o}var m=readMap();if(!m){m={};outs().forEach(function(o){m[o.href]=1});if(D&&!DEMO)saveRead(m)}return m}
function markRead(h){if(!DEMO){BoardOpened.mark([h]);return}var m=readMap()||{};m[h]=1;saveRead(m)}

// under the card: one line, a badge and a few words; the question itself is the bubble's
function seatLine(d,who){var it=d.it||{};return d.kind==="hand"?(it.decide?'':esc(clean(it.short||""))):
      d.held?'<span class="bd warning">직접 할 일</span>'+esc(clean(it.short||"")):
      d.bad?'<span class="bd danger">검사 실패</span>팀원이 고치는 중':
      d.over?'<span class="bd">끝남</span>'+esc((d.prs.length?"PR "+d.prs.map(function(p){return p.n}).join(" · ")+" · ":"")+(clean(it.short||"")||(cabinetOn()?"결과물은 서류함에":"결과물은 카드 방에"))):
      d.kind==="empty"?esc(d.why||"시작 전"):
      d.calm?esc(d.why):esc(who&&d.no?who+" · ":"")+'<b class="sw '+BoardKinds.stageWord(d)[1]+'">'+esc(BoardKinds.stageWord(d)[0])+'</b>'}
// a seat for one card (no worker yet, a cardless worker, or a desk finished today)
function cardSeat(d){var id=d.no||d.key,it=d.it||{},lv=seatLive([d]),cl={hs:[],ms:lv.ms};
  var memo=d.over?"":d.prs.map(function(p){return '<span class="memo '+p.s+'"><b>PR '+p.n+'</b>'+PRWORD[p.s]+'</span>'}).join("");
  var label=(d.no?d.no+"번 ":"")+d.title+" · "+({work:d.step+" 하는 중",rest:d.over?"오늘 끝남":d.calm?d.step+" · 할 일 없음":d.held?"직접 할 일 기다림":(d.step||"")+" 기다림",hand:"정할 것 있음",empty:"시작 전"}[d.kind]);
  var who=(d.no&&memberOf(it))||(d.no?"":clean(d.title)),
    line=seatLine(d,who);
  var on=d.no&&d.no===SELNO;
  return seatBubble([d],d,who)+'<button type="button" class="desk seat '+d.kind+(d.held?" held":"")+(d.over?" over":"")+(on?" sel":"")+'" data-desk="'+esc(id)+'"'+(d.no?' data-dep-from="'+d.no+'"':'')+(on?' aria-current="true"':'')+' aria-label="'+esc(label)+'">'+deskSvg(Object.assign({},d,cl))+memo+depMarks([d])+plate(roomOf(d.it,d.disp))+
    '<span class="name">'+(d.no?'<span class="no">'+d.no+'</span>':'')+'<span class="t">'+esc(clean(d.title))+'</span></span><span class="line">'+line+'</span>'+aides(cl.hs,cl.ms)+'</button>'+
    (ART&&ART.rig&&!d.over&&d.kind!=="empty"?'<span class="hbtns"><button type="button" data-fx="hit" aria-label="'+esc(who||clean(d.title))+' 때리기" title="때리기">👊</button><button type="button" data-fx="joy" aria-label="'+esc(who||clean(d.title))+' 칭찬하기" title="칭찬하기">👏</button></span>':'')+(d.over&&d.no?'<button type="button" class="dx" data-dx="'+d.no+'" aria-label="'+d.no+'번 카드 치우기" title="화면에서 치웁니다. 카드는 지워지지 않습니다."><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>':'')+kids(lv.hs,seatStem(d))}
// above a seat (no name in the bubble: the desk below shows it, user 12-22): a question of any of its cards (stays), else what the worker's session is doing now (GET /worker-live),
// else its newest word to the lead (fades, then goes)
function seatBubble(jobs,rep,who){var q=jobs.filter(function(d){return d.it&&d.it.decide&&!d.over})[0];
  if(jobs.some(function(d){return d.no&&roomOpen(d.no)}))return "";
  // several questions on the card: the bubble counts them and names the first (card 207)
  if(q){var qn=BoardKinds.askCount(q.it),more=qn>1?"외 "+(qn-1)+"개":"";
    return bubble({seat:true,who:who||"팀장",note:qn>1?"정할 것 "+qn:"정할 것",html:esc(clean(q.it.decide))+(more?'<span class="more"> · '+esc(more)+'</span>':''),desk:q.no,keep:true,cls:"ask",label:q.no+"번 정할 것 "+qn+"개: "+clean(q.it.decide)+(more?" "+more:"")})}
  if(rep.over)return "";var wn=wkNow(rep);
  if(wn&&rep.it&&wn===clean(rep.it.short||""))return ""; // the desk below already says it
  if(wn)return bubble({seat:true,who:who||"팀원",html:'<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="lvnow">'+esc(wn)+'</span>',desk:rep.no||rep.key,keep:true,cls:"typing",label:(rep.no?rep.no+"번 ":"")+(who||"팀원")+" 지금: "+wn});
  var wm=null,wno=0;jobs.forEach(function(d){var m=d.no?lastFrom(d.no):null;if(m&&/^note-/.test(m.id||""))m=null; /* a progress note is the desk's own line already */if(m&&!wasRead(d.no,m.at)&&(!wm||m.at>wm.at)){wm=m;wno=d.no}});
  return wm?bubble({seat:true,who:who||"팀원",at:wm.at,html:esc(clean(wm.subject)),desk:wno,fade:WFADE,label:wno+"번 "+(who||"팀원")+"의 말: "+clean(wm.subject)}):""}
// a worker's seat: its picture at the desk of the card it works on (monitor · PR notes of that card), its name, and
// one row per card it holds: the card being worked on dark, the rest quiet with why they wait; a row opens its card
// the worker's live session for a card (server /worker-live, polled for working workers), or null
function liveOf(it){var ids=BoardKinds.workersOf(it);for(var i=ids.length-1;i>=0;i--)if(WKL[ids[i]]&&WKL[ids[i]].ok)return WKL[ids[i]];return null}
// the steps of the card being worked on, one segment each: done dark, the current one brand, the rest light
function track(pg){return '<span class="trk" aria-hidden="true">'+pg.steps.map(function(s,j){return '<i style="flex-grow:'+(pg.own?1:BoardKinds.stepW(s.text))+'" class="'+(j<pg.i-1?"d":j===pg.i-1?"c":"")+'"></i>'}).join("")+'</span>'}
// under the picture, one block per card the worker holds: number + title (never cut to one line), then what is going on,
// then the step track of the card being worked on. The worker's own name shows only when a card names it (「who」 · 「workers」);
// an Orca dispatch title says the same thing as the card title, so it stays in the label and the tooltip.
function workerSeat(x){var d=x.rep,who=x.who,nos=x.jobs.map(function(j){return j.no}),on=SELNO&&nos.indexOf(SELNO)>=0,many=x.jobs.length>1;
  var room=roomOfSeat(x),lv=seatLive(x.jobs),whs=guestsOf(room);
  var label=who+" 자리 · "+x.jobs.map(function(j){return j.no+"번 "+clean(j.title)+" "+jobWord(j)[0]}).join(" · ")+
    whs.map(function(h){return " · 같은 방의 다른 세션 "+h.word}).join("");
  var rows=x.jobs.map(function(j){var w=jobWord(j),lit=j===x.cur||(!x.cur&&j===d),cur=SELNO&&j.no===SELNO,pg=lit&&j.it&&(j.kind==="work"||j.it.state==="ready")?BoardKinds.progress(j.it,liveOf(j.it)):null;
    var mg=merged(j.it&&j.it.short?clean(j.it.short):""),sw=BoardKinds.stageWord(j),now=sw[0]+(mg.text?" · "+mg.text:"");
    return '<button type="button" class="job'+(lit?" on":"")+'" data-job="'+j.no+'"'+(cur?' aria-current="true"':'')+' aria-label="'+esc(j.no+"번 "+clean(j.title)+" · "+now)+'" title="'+esc(j.no+"번 "+clean(j.title)+"\n"+now)+'">'+
      '<span class="n">'+j.no+'</span><span class="t">'+esc(clean(j.title))+'</span><span class="s"><b class="sw '+sw[1]+'">'+esc(sw[0])+'</b>'+esc(mg.text?" · "+mg.text:"")+'</span><span class="s2">'+BoardKinds.workedHtml(j.no)+(lit?prLine(j.prs,mg.nums):"")+'</span>'+
      (pg?'<span class="pg">'+track(pg)+BoardKinds.stepLabel(pg).replace(/<br>/g," ")+'</span>':"")+(lit?'<span class="jf" aria-hidden="true"><span class="jft">'+esc(clean(j.title))+'</span><span class="jfs">'+esc(now)+'</span></span>':'')+'</button>'}).join("");
  // the room that waits for the person: an orange edge and a 「정할 것」 mark; a room whose fix waits to be merged says so on its monitor
  var wait=x.jobs.some(function(j){return j.held||j.kind==="hand"}),ready=!wait&&x.jobs.some(function(j){return j.it&&j.it.state==="ready"});
  return '<div class="dwrap wk">'+seatBubble(x.jobs,d,who)+'<button type="button" class="desk seat wseat '+d.kind+(wait?" igwait":"")+(ready?" igready":"")+(on?" sel":"")+'" data-desk="'+d.no+'" data-cards="'+nos.join(" ")+'" data-dep-cards="'+nos.join(" ")+'"'+(on?' aria-current="true"':'')+' aria-label="'+esc(label)+'">'+
    deskSvg(Object.assign({},d,{who:who,ask:x.jobs.some(function(j){return j.kind==="hand"}),hs:whs,ms:lv.ms}))+depMarks(x.jobs)+plate(room)+igTags(whs,lv.ms)+(wait?'<span class="igbadge">정할 것</span>':'')+'</button>'+
    (ART&&ART.rig?'<span class="hbtns"><button type="button" data-fx="hit" aria-label="'+esc(who)+' 때리기" title="때리기">👊</button><button type="button" data-fx="joy" aria-label="'+esc(who)+' 칭찬하기" title="칭찬하기">👏</button></span>':'')+
    '<div class="jobs'+(many?" many":"")+'" role="group" aria-label="'+esc(who+ga(who))+' 맡은 카드"><span class="who">'+esc(igOwner(who,room))+'</span>'+rows+aides(whs,lv.ms)+'</div></div>'+kids(lv.hs,seatStem(Object.assign({},d,{who:who})))}
/* 때리기 · 칭찬하기 on a worker seat: a picture play in this browser only. Nothing is sent to the worker or the lead.
   One play at a time; a render that comes during a play waits for its end (a render rebuilds the seats). */
var LEADS={on:false,say:""}; // what the lead does, for the 3D view
var HIT=0,HITRE=0,FXBTN='<span class="hbtns"><button type="button" data-fx="hit" aria-label="팀장 때리기" title="때리기">👊</button><button type="button" data-fx="joy" aria-label="팀장 칭찬하기" title="칭찬하기">👏</button></span>';
$("leadzone").addEventListener("click",function(e){var f=e.target.closest("[data-fx]");if(!f)return;e.stopPropagation();fxRun(f.closest(".dwrap"),f.dataset.fx)},true);
function fxRun(w,kind){if(HIT||!w||(WALKER&&w.querySelector(WALKER)))return;var svg=w.querySelector(".seat svg"),b=svg&&svg.querySelector(".hbody");if(!b||!BoardPenguin.LOOKS[b.dataset.look])return;HIT=1;
  var fin=function(){HIT=0;if(HITRE){HITRE=0;render()}};
  BoardPlay.run({wrap:w,svg:svg,base:ART.base,look:b.dataset.look,state:b.dataset.state,kind:kind,still:RM.matches}).then(fin,fin)}

function render(){if(HIT){HITRE=1;return}if(away()){DIRTY=1;return}DIRTY=0;setTimeout(markedPost,0);
  document.body.classList.toggle("noplay",!LV||LV.play===false);var ds=desks(),my=mine(),c={work:0,rest:0,hand:0,empty:0};ds.forEach(function(d){c[d.kind]++});
  // the top line: every card counted once, in the state its room shows (the person's turn first)
  var IA=items().filter(function(it){return it.state!=="done"}),cw=IA.filter(function(it){return (it.state==="run"||it.state==="ready")&&my.indexOf(it)<0}).length,ct=IA.filter(function(it){return it.state==="todo"}).length;
  setHtml($("sum"),'<span><i class="lg work"></i>하는 중 <b>'+cw+'</b></span><span><i class="lg empty"></i>시작 전 <b>'+ct+'</b></span>');
  var lm=leadMail(),um=leadMail(/^사용자 → 팀장/),busy=c.work+c.hand>0,now=Date.now();
  // the user's word newer than the lead's last answer: the bubble says it is being answered, not the old answer
  var wait=um&&(!lm||um.m.at>lm.m.at)&&now-Date.parse(um.m.at)<30*60e3;if(wait)busy=true;
  // helpers inside the lead's own session (a critic, a reviewer): small cards in the members' row while they run and for 10 minutes after
  var hp=helpers(),lhs=guestsOf(leadRoom());if(hp.some(function(x){return x.run}))busy=true;
  // 팀장: the last answer beside the seat (fading after 10 minutes, gone after an hour), or 「답 쓰는 중」
  var lb=wait?roomOpen(0)||roomOpen(um.no)?"":bubble({who:"팀장",note:"답 쓰는 중",no:um.no,html:'<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="lvnow">'+esc((/[가-힣]/.test(liveNow()||"")?liveNow():"")||"사장 말을 읽고 답을 쓰는 중")+'</span>',cls:"typing",keep:true}):
    lm&&now-Date.parse(lm.m.at)<BUB_GONE&&!wasRead(lm.no,lm.m.at)&&lm.m.at>chatLS("chatSeenAll","")?bubble({who:"팀장",at:lm.m.at,no:lm.no,html:esc(clean(lm.m.subject))}):"";
  var tl=wait?"답 쓰는 중":busy?"일하는 중":"쉬는 중";
  var lmg=igMgr("lead");setHtml($("leadzone"),lmg?mgrSeat(lmg):'<div class="dwrap">'+lb+'<button type="button" class="desk seat lead'+(leadSel()?" sel":"")+'" data-lead="1"'+(leadSel()?' aria-current="true"':'')+' aria-label="팀장 자리 · '+tl+'">'+
    leadSvg(busy,lhs)+plate(leadRoom())+igTags(lhs,machines(),4)+'<span class="role">팀장</span><span class="tl">'+tl+'</span>'+aides(lhs,machines())+'</button>'+(ART&&ART.rig&&ART.lead?FXBTN:"")+'</div>');
  // an org chart on an endless ground: the work in one row under the lead, today's finished desks in one row below
  var live=seats(ds.filter(function(d){return !d.over})),over=ds.filter(function(d){return d.over}).map(function(d){return {one:d}});
  // the rooms the seats stand in; a worktree of this project with a window open and no card gets a room of its own after them
  // a seat in a room of another top worktree goes into that worktree's big igloo; the rest stays in the lead's
  CLAIMED={};IGSEATS={};ROOMSTEM={};
  var seatIn=function(x){var r=x.jobs?roomOfSeat(x):roomOf(x.one.it,x.one.disp);if(r&&r.id){CLAIMED[r.id]=1;ROOMSTEM[r.id]=seatStem(x.jobs?Object.assign({},x.rep,{who:x.who}):x.one)}
    var g=igOf(r);if(g==="lead")return true;(IGSEATS[g]=IGSEATS[g]||[]).push(x);return false};
  live=live.filter(seatIn);over=over.filter(seatIn);
  // the cards of each other igloo (finished ones too), so the 사장 · 서류함 inside one count only its own
  IGNOS={};Object.keys(IGSEATS).forEach(function(t){var m=IGNOS[t]={};IGSEATS[t].forEach(function(x){(x.jobs?x.jobs.map(function(j){return j.no}):[x.one.no]).forEach(function(n){if(n)m[n]=1})})});
  var myIg=my.filter(function(it){return inIg(it.no)}),dpn=dpages().length;
  // a top worktree other than the lead's is a big igloo when something is in it: a seat, a session or a machine left on
  IGBIG={};var IGG=village()?igGroups():{},ilt=leadTop();Object.keys(IGG).forEach(function(t){if(t!==ilt&&(IGSEATS[t]||IGG[t].rooms.some(function(r){return (r.sessions||[]).length||r.terms})))IGBIG[t]=1});
  homeRooms().open.forEach(function(r){live.push({room:r})});
  if(hp.length)live.push({kids:hp}); // the lead's own helpers: right of its members
  var L=layers(live),parts=[],mid=Math.max(0,Math.floor((over.length-L.cols)/2)); // many finished desks widen the grid: the working ones stay under the lead
  live.forEach(function(x,i){var p=L.at[i];parts.push({k:x.kids?"kids":x.jobs?"w"+x.who:x.room?"r"+x.room.id:"c"+(x.one.no||x.one.key),cls:x.jobs||x.kids?"unit":"dwrap",style:'grid-row:'+(p.row+1)+';grid-column:'+(Math.floor(p.col)+mid)+(p.col%1?';left:'+COLW/2+'px':''),h:x.kids?kids(x.kids,ART&&ART.lead,true):x.jobs?workerSeat(x):x.room?roomCard(x.room):cardSeat(x.one)})});
  over.forEach(function(x,i){parts.push({k:"o"+x.one.no,cls:"dwrap",style:'grid-row:'+(L.rows+1)+';grid-column:'+(i+1),h:cardSeat(x.one)})});
  patch($("team"),parts);
  $("team").style.setProperty("--cols",Math.max(L.cols,over.length,1));
  // the user's last word floats beside the 사장 seat like the 팀장's answer does beside the lead desk
  var ub=um&&!wait&&now-Date.parse(um.m.at)<BUB_GONE?bubble({who:"사장",at:um.m.at,no:um.no,html:esc(clean(um.m.subject))}):"";
  // the 사장 desk is the 결정함: how many choices wait (each question, and each decision page not answered) and things to do
  // oneself; the same numbers as the chat's tray and 결정함 (card 207). A press opens the list
  var na=myIg.reduce(function(n,it){return n+BoardKinds.askCount(it)},0)+dpn,nu=myIg.filter(function(it){return !BoardKinds.askCount(it)}).length,nb=na+nu,
mw=[na?"정할 것 "+na:"",nu?"직접 할 일 "+nu:""].filter(Boolean).join(" · ");
  setHtml($("entry"),'<div class="dwrap">'+ub+'<button type="button" class="desk seat boss tray'+(nb?"":" zero")+(bossOn()?" sel":"")+'" data-tray="1" aria-label="사장 자리 · 결정함 · '+(mw||"정할 것 없음")+'">'+bossSvg(nb)+
    '<span class="role">사장</span><span class="tl">'+(nb?'<span class="bd warning">'+mw+'</span>눌러서 고르기':'정할 것 없음')+'</span></button></div>');
  // the 서류함 left of the lead desk: outputs still in progress on the drawer, new (unopened) ones as a badge; config "cabinet": false leaves it out
  if(cabinetOn()){var os=igOuts(),rd=READ(),nNew=os.filter(function(o){return !rd[o.href]}).length,nAct=os.filter(function(o){return !o.done}).length;
  setHtml($("cabzone"),'<button type="button" class="desk seat cab'+(cabOn()?" sel":"")+'" data-cab="1" aria-label="서류함 · 결과물 '+os.length+'건'+(nNew?' · 안 본 것 '+nNew+'건':'')+'">'+cabinetSvg(nAct)+
    '<span class="role">서류함</span>'+(nNew?'<span class="tl"><span class="bd brand">안 본 것 '+nNew+'</span></span>':'')+'</button>')}else setHtml($("cabzone"),"");
  igDraw(my);igBoss();drawTodo();drawEmpty();drawIsles();
  document.body.classList.toggle("anim",!RM.matches);
  document.querySelector(".page").classList.toggle("anim",!RM.matches);
  markPressed();
  // the desk the lead last spoke to gets a short outline
  if(lm&&lm.m.id!==LASTSAID){var w=deskEl(lm.no);if(w&&LASTSAID!==null){w.classList.add("said");setTimeout(function(){w.classList.remove("said")},2000)}LASTSAID=lm.m.id}
  LEADS={on:busy,say:wait?tl:liveNow()};
  if(PANEL)fillPanel();drawTree();drawDeps();if(OC)OC.paint();if(window.Office3D)Office3D.update();
  // the first visit ever opens on the whole ground (all igloos); after that the canvas keeps its own place
  if(IGFIRST&&OC&&!dim3()){IGFIRST=false;IGSEEN=true;igSave();if(rooms().length)OC.fit(true)}
  // the first 2D paint inside an open igloo: a place kept from another layout (the ground, another igloo) can show
  // none of it, only empty floor; then the igloo comes into view
  if(!IGSEEN&&OC&&!dim3()){IGSEEN=true;var ie=village()&&rooms().length&&OPENIG?igEl(OPENIG):null,ib=ie&&ie.querySelector(".igin");
    if(ib){var V=$("ocv").getBoundingClientRect(),B=ib.getBoundingClientRect();if(B.width&&(B.right<V.left+80||B.left>V.right-80||B.bottom<V.top+80||B.top>V.bottom-80))OC.show(ib,false)}}}

if(window.BoardSky)BoardSky.chip($("skychip"));

/* ---------- speech bubbles ----------
   A bubble's head names who spoke (팀장 · 사장 · the member), then the time and, for a card's talk, the card chip;
   the body is two lines at most. A spoken word fades after a while and then goes; a question (정할 것) stays. */
var BUB_FADE=10*60e3,BUB_GONE=60*60e3,WFADE=5*60e3,WGONE=15*60e3;
var TOPICS=[]; // topic rooms (kinds.json "topic"): not desks, but their talk names the topic in a bubble
function cardChip(no){if(!+no)return "";var it=((D&&D.items)||[]).concat(TOPICS).filter(function(x){return x.no===+no})[0];
  return '<span class="chip">'+(+no<0?'':'<b>'+(+no)+'</b>')+(it?'<span>'+esc(clean(it.title))+'</span>':'')+'</span>'}
function bubble(o){var age=o.at?Date.now()-Date.parse(o.at):0,tag=o.desk!=null?"button":"div",old=!o.keep&&age>(o.fade||BUB_FADE);
  return '<'+tag+(tag==="button"?' type="button" data-desk="'+esc(o.desk)+'" aria-label="'+esc(o.label||"")+'"':' aria-hidden="true"')+' class="bub'+(o.cls?" "+o.cls:"")+(old?" old":"")+'">'+
    (function(){var h=(o.seat?'':'<b>'+esc(o.who)+'</b>')+(o.note?'<span class="n">'+esc(o.note)+'</span>':'')+(o.at?'<time>'+esc(hm(Date.parse(o.at)))+'</time>':'')+cardChip(o.no);return h?'<span class="h">'+h+'</span>':''})()+
    '<span class="s">'+o.html+'</span></'+tag+'>'}
// a member's last word to the lead on its card, while it is fresh
function lastFrom(no){var l=(FD[no]||[]).filter(function(m){return /^팀원 → (팀장|사용자)/.test(m.dir)}).pop();return l&&Date.now()-Date.parse(l.at)<WGONE?l:null}

/* ---------- org chart lines: 사장 → 팀장 → a bar over the first row of desks, one drop to each ----------
   Measured in the drawing's own units (offsets inside #floor), so the canvas zoom does not move them. */
function off(el,f){var x=0,y=0,e=el;while(e&&e!==f){x+=e.offsetLeft;y+=e.offsetTop;e=e.offsetParent}return {x:x,y:y}}
function drawTree(){var f=$("floor"),boss=document.querySelector("#entry .seat"),lead=document.querySelector("#leadzone .seat"),t=$("tree");
  if(!t){t=document.createElementNS("http://www.w3.org/2000/svg","svg");t.id="tree";t.setAttribute("aria-hidden","true");f.insertBefore(t,f.firstChild)}
  t.setAttribute("width",f.offsetWidth);t.setAttribute("height",f.offsetHeight);
  if(lead&&!lead.offsetParent)lead=$("igleadout"); // the lead's igloo is closed: the line ends at its dome
  if(!boss||!boss.offsetParent||!lead||!lead.offsetParent){t.innerHTML="";return} // the overview has no 사장 row
  function box(el){var p=off(el,f);return {x:p.x+el.offsetWidth/2,top:p.y,bottom:p.y+el.offsetHeight}}
  var b=box(boss),l=box(lead),ds=[].slice.call(document.querySelectorAll("#team .seat,#team .kids.own")).filter(function(e){return e.offsetParent}),d="M"+b.x+" "+b.bottom+"V"+l.top;
  if(ds.length){var bx=ds.map(box),top=Math.min.apply(null,bx.map(function(x){return x.top})),row=bx.filter(function(x){return x.top<top+4}),y=l.bottom+28;
    var xs=row.map(function(x){return x.x}).concat([l.x]);d+="M"+l.x+" "+l.bottom+"V"+y+"M"+Math.min.apply(null,xs)+" "+y+"H"+Math.max.apply(null,xs);
    row.forEach(function(x){d+="M"+x.x+" "+y+"V"+x.top})}
  t.innerHTML='<path d="'+d+'" fill="none" stroke="var(--ds-color-border-strong)" stroke-width="1.25"/>'+treeMore(f)}
addEventListener("resize",function(){drawTree();drawDeps()});

/* ---------- lines from a waiting desk to the desks it waits for (deps.js) ----------
   A waiting desk stands a row under its targets (layers()), so its line goes up from its top as a tree branch into the
   target's bottom; two desks in one row (no layer between them, e.g. a loop) keep the arc under the row. Lines into one
   desk spread along it, nearer pairs nested inside farther ones. Measured like the tree. */
function depMarks(jobs){var all=(D&&D.items)||[],h=jobs.map(function(j){return j.it?BoardDeps.marks(j.it,all):""}).join("");return h?'<span class="dmk">'+h+'</span>':""}
function drawDeps(){var f=$("floor");if(!f||!D)return;var bx={};
  function at(no){if(!(no in bx)){var e=deskEl(no);if(e&&e.offsetParent){var p=off(e,f);bx[no]={el:e,l:p.x,t:p.y,r:p.x+e.offsetWidth,b:p.y+e.offsetHeight,w:e.offsetWidth,h:e.offsetHeight}}else bx[no]=null}return bx[no]}
  var list=BoardDeps.pairs(items(),D.items||[]);list.forEach(function(p){p.a=at(p.from);p.b=at(p.to)});
  list=list.filter(function(p){return !(p.a&&p.b&&p.a.el===p.b.el)}); // two cards at one worker's seat
  var key=function(p){if(!p.a||!p.b)return 0;var x=(p.a.l+p.a.r)/2,tx=(p.b.l+p.b.r)/2;return x<tx?x:1e7-x};
  BoardDeps.slots(list,"to",function(x,y){return key(x)-key(y)});BoardDeps.slots(list,"from",function(){return 0});
  // depth by rank: into one desk, each farther line runs a step lower, so the arcs nest apart instead of in one bundle
  var dist=function(p){return p.a&&p.b?Math.abs(p.a.l-p.b.l):0};
  list.forEach(function(p){p.dip=16+10*list.filter(function(q){return q.to===p.to&&dist(q)<dist(p)}).length});
  // a waiting desk a row under its target: a tree branch up into it; desks side by side (no layer between): the arc
  BoardDeps.paint(f,list,function(p){return !p.a?null:!p.b?false:p.a.t>=p.b.b?BoardDeps.elbow(p.a,p.b,p,28):BoardDeps.arc(p.a,p.b,p,88)},f.offsetWidth,f.offsetHeight);
  BoardDeps.bindHover(f,function(t){var s=t.closest&&t.closest(".seat[data-desk]");return s?+s.dataset.desk||0:0})}
if(typeof ResizeObserver==="function")new ResizeObserver(function(){drawDeps()}).observe($("floor"));

/* ---------- paper plane on new mail ---------- */
function center(el){var p=off(el,$("floor"));return {x:p.x+el.offsetWidth/2,y:p.y+el.offsetHeight*0.45}}
function fly(fromEl,toEl,icon){if(!fromEl||!toEl||!fromEl.offsetParent||!toEl.offsetParent||RM.matches)return;var a=center(fromEl),b=center(toEl),p=document.createElement("div");
  p.innerHTML=icon||plane();p.style.cssText="position:absolute;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px";$("sky").appendChild(p);
  var mx=(a.x+b.x)/2,my=Math.min(a.y,b.y)-90,k=[],N=24;
  for(var i=0;i<=N;i++){var t=i/N,x=(1-t)*(1-t)*a.x+2*(1-t)*t*mx+t*t*b.x,y=(1-t)*(1-t)*a.y+2*(1-t)*t*my+t*t*b.y,
    dx=2*(1-t)*(mx-a.x)+2*t*(b.x-mx),dy=2*(1-t)*(my-a.y)+2*t*(b.y-my),ang=Math.atan2(dy,dx)*180/Math.PI+22;
    k.push({transform:"translate("+x+"px,"+y+"px) rotate("+ang+"deg) scale("+(1+Math.sin(t*Math.PI)*.35)+")",opacity:i===N?0:1})}
  p.animate(k,{duration:1500,easing:"ease-in-out"}).onfinish=function(){p.remove()}}
// a new output: one sheet flies from the member's desk (or the lead, when the card has no desk) into the 서류함
// (no 서류함, config "cabinet": false: no sheet flies)
function checkOutputs(){var cur={};outs().forEach(function(o){cur[o.href]=o.no});
  if(KNOWN&&cabinetOn()){var C=document.querySelector("[data-cab]"),n=0;Object.keys(cur).forEach(function(h){if(KNOWN[h]||n>=3)return;var f=deskEl(cur[h])||document.querySelector("[data-lead]");
    setTimeout(function(){if(window.Office3D&&Office3D.on())Office3D.sheet(cur[h]);else fly(f,C,sheet())},n++*350)})}
  KNOWN=cur}
function deskEl(no){return document.querySelector('.seat[data-desk="'+no+'"]')||document.querySelector('.seat[data-cards~="'+no+'"]')}
/* ---------- a report is carried on foot (user 12-23) ----------
   The one who sends stands up behind the desk, walks out over the right edge of its own card, comes in over the left edge
   of the receiver's card, hands the sheet over, walks back out and sits down again. The desk's lower edge (y 120 of the
   seat picture) is the floor. The 사장 only receives. One errand at a time; while the page is hidden none starts.
   The walker is the same penguin as at the desk (penguin.js walk), so its face and its things stay as they are. */
var ERR=[],ERRON=false,WALKER="", // WALKER: the seat whose penguin is out walking
  FLOOR=120,PXS=78,STEPS=680;
function walkStem(el){var b=el&&ART&&ART.rig&&el.querySelector(".hbody");return b&&BoardPenguin.LOOKS[b.dataset.look]?b.dataset.look:""}
// the seats are drawn again on every load, so a seat is kept by its selector, not by its element
function seatSel(el){return el.dataset.lead?"[data-lead]":el.dataset.tray?"[data-tray]":'.seat[data-desk="'+el.dataset.desk+'"]'}
function carry(fromEl,toEl){if(!fromEl||!toEl||fromEl===toEl||!fromEl.offsetParent||!toEl.offsetParent||RM.matches||document.hidden)return;var st=walkStem(fromEl);if(!st){fly(fromEl,toEl);return}
  var a=seatSel(fromEl),b=seatSel(toEl);if(ERR.some(function(x){return x.a===a&&x.b===b}))return; // the same way twice is one walk
  ERR.push({a:a,b:b,stem:st});if(ERR.length>3)ERR.shift();if(!ERRON)nextErrand()}
// a see-through copy of a seat's card laid on it: what walks inside is cut at the card's edge; `behind` = its own desk and the helpers beside it are drawn again, in front of the walker
function stage(sel,stem,behind){var c=document.querySelector(sel);if(!c)return null;var v=c.querySelector("svg");if(!v)return null;
  var p=off(c,$("floor")),cr=c.getBoundingClientRect(),vr=v.getBoundingClientRect(),k=cr.width/c.offsetWidth||1,vb=v.viewBox.baseVal,u=vr.width/k/vb.width,
    x0=(vr.left-cr.left)/k-vb.x*u,y0=(vr.top-cr.top)/k-vb.y*u,box=document.createElement("div"),w=document.createElement("i");
  box.className="walkbox";box.style.cssText="left:"+p.x+"px;top:"+p.y+"px;width:"+c.offsetWidth+"px;height:"+(y0+FLOOR*u-(behind?4:0))+"px"; // behind its own desk it ends inside the desk; elsewhere at the desk's lower edge: nothing of the walker shows under the desk
  var W=88*u,sv=document.createElementNS("http://www.w3.org/2000/svg","svg"),pg=BoardPenguin.build(sv,stem);
  w.className="walker";w.style.width=w.style.height=W+"px";sv.setAttribute("viewBox","-120 0 240 240");sv.setAttribute("width",W);sv.setAttribute("height",W);w.appendChild(sv);box.appendChild(w);
  if(behind){var d=v.cloneNode(true);[].slice.call(d.children).forEach(function(e){if(!/^(hdesk|hmon|igh guest)$/.test(e.getAttribute("class")))e.remove()});d.style.cssText="position:absolute;margin:0;left:"+(vr.left-cr.left)/k+"px;top:"+(vr.top-cr.top)/k+"px;width:"+vr.width/k+"px;height:"+vr.height/k+"px";box.appendChild(d)}
  $("sky").appendChild(box);
  return {box:box,l:(0-x0)/u-50,r:(c.offsetWidth-x0)/u+50,pg:sv,
    put:function(x,pose,dy){pg.set(pose);w.style.transform="translate("+(x0+x*u-W/2)+"px,"+(y0+(FLOOR+(dy||0))*u-BoardPenguin.FOOT*BoardPenguin.K*u+(behind?-1:-2))+"px)"}}}
function nextErrand(){if(HIT){ERRON=true;setTimeout(nextErrand,500);return} // a play first ends
  var e=ERR.shift();if(!e){ERRON=false;return}ERRON=true;WALKER=e.a;
  var hide=document.createElement("style"),S=null,seatX=OX,dead=false;
  function end(){if(dead)return;dead=true;WALKER="";if(S)S.box.remove();hide.remove();setTimeout(nextErrand,400)}
  function open(sel,behind){if(S)S.box.remove();S=stage(sel,e.stem,behind);if(!S)end();return S}
  function run(ms,draw,then){if(dead)return;var t0=0;requestAnimationFrame(function f(t){if(dead)return;t0=t0||t;var q=Math.min(1,(t-t0)/ms);draw(q,t-t0);if(q<1)requestAnimationFrame(f);else then()})}
  var P=BoardPenguin,stand=P.POSE.stand,give={hr:4,fx:5,px:.8,L:stand.L,R:[84,196,100,212,0],paper:1,pdx:14},SITS=11+P.sink(e.stem)*P.K;
  // feet and way go together: two steps every STEPS ms; the first and the last moment ease out of and into standing
  function walk(x1,x2,paper,then){var dir=x2<x1?-1:1,len=Math.abs(x2-x1)/PXS*1000;run(len,function(q,ms){S.put(x1+(x2-x1)*q,P.mix(Object.assign({},stand,{paper:paper?1:0}),P.walk(ms/STEPS,dir,paper),Math.min(1,ms/160,(len-ms)/160)))},then)}
  function wait(ms,then){setTimeout(function(){if(!dead)then()},ms)}
  function turn(x,a,b,ms,then){run(ms,function(q){S.put(x,P.mix(a,b,q*q*(3-2*q)))},then)}
  if(!open(e.a,true))return;hide.textContent=e.a+" .hbody{opacity:0}";document.head.appendChild(hide);
  var tray=e.b==="[data-tray]",stop=tray?38:50,held=Object.assign({},stand,{paper:1}),src=document.querySelector(e.a+" .hbody"),sit=Object.assign({},P.POSE[src?src.dataset.state:"work"]);
  run(420,function(q){S.put(seatX,P.mix(sit,held,q),SITS*(1-q)*(1-q))},function(){wait(180,function(){
    walk(seatX,S.r,true,function(){wait(260,function(){if(!open(e.b,false))return;
      walk(S.l,stop,true,function(){turn(stop,held,give,260,function(){wait(560,function(){
        var sh=document.createElement("i");sh.className="handed";sh.innerHTML=sheet();S.box.appendChild(sh);var bx=S.box.getBoundingClientRect(),r=S.pg.querySelector(".pg-paper").getBoundingClientRect(),k=bx.width/S.box.offsetWidth||1,x=(r.left+r.width/2-bx.left)/k,y=(r.top+r.height/2-bx.top)/k;
        sh.animate([{transform:"translate("+x+"px,"+y+"px)",opacity:1},{transform:"translate("+(x+22)+"px,"+(y+4)+"px)",opacity:1,offset:.7},{transform:"translate("+(x+24)+"px,"+(y+10)+"px)",opacity:0}],{duration:620,easing:"ease-out",fill:"forwards"});
        var free=Object.assign({},give,{paper:0});S.put(stop,free);wait(300,function(){turn(stop,free,stand,300,function(){walk(stop,S.l,false,function(){wait(260,function(){if(!open(e.a,true))return;
          walk(S.r,seatX,false,function(){run(320,function(q){S.put(seatX,P.mix(stand,sit,q),SITS*q*q)},end)})})})})})})})})})})})})}
function checkMail(){var ids={};Object.keys(FD).forEach(function(no){(FD[no]||[]).forEach(function(m){ids[m.id]=no})});
  if(SEEN){Object.keys(ids).forEach(function(id){if(SEEN[id])return;var no=ids[id],m=(FD[no]||[]).find(function(x){return x.id===id});if(!m)return;if(window.Office3D&&Office3D.on()){Office3D.mail(m.dir,no);return}
    var L=document.querySelector("[data-lead]"),T=document.querySelector("[data-tray]"),W=deskEl(no);
    if(/^팀장 → 팀원/.test(m.dir))carry(L,W);else if(/^팀원 → 팀장/.test(m.dir))carry(W,L);else if(/^팀원 → 사용자/.test(m.dir))carry(W||L,T);else if(/→ 사용자/.test(m.dir))carry(L,T)})}
  SEEN=ids}

/* ---------- panel ---------- */
function markPressed(){markFixed();document.querySelectorAll(".desk[aria-pressed]").forEach(function(e){e.removeAttribute("aria-pressed")});
  [].forEach.call(document.querySelectorAll("[data-helper]"),function(x){if(PANEL&&PANEL.t==="helper"&&PANEL.id===x.dataset.helper&&PANEL.of===x.dataset.of)x.setAttribute("aria-pressed","true");else x.removeAttribute("aria-pressed")});
  if(!PANEL||PANEL.t==="helper")return;var sel=PANEL.t==="lead"?"[data-lead]":PANEL.t==="cab"?"[data-cab]":"[data-tray]";var e=PANEL.t==="desk"?deskEl(PANEL.id):document.querySelector(sel);if(e)e.setAttribute("aria-pressed","true")}
function talkHtml(list){return list.length?'<div class="talk">'+list.map(function(x){return '<div><span>'+esc(hm(Date.parse(x.at)))+' · '+esc(x.dir)+'</span>'+esc(clean(x.subject))+'</div>'}).join("")+'</div>':'<div class="muted">주고받은 말 없음</div>'}
var KINDWORD={work:"하는 중",rest:"기다림",hand:"정할 것 있음",empty:"시작 전"};
function fillPanel(){var b=$("pbody"),t=$("ptitle"),say=$("psay");
  if(PANEL.t==="helper"){fillHelper(b,t);say.hidden=true;return}
  if(PANEL.t==="desk"){var d=desks().find(function(x){return String(x.no||x.key)===String(PANEL.id)});
    if(!d){t.textContent="끝난 일";b.innerHTML='<div class="muted">이 자리의 일이 끝났습니다.</div>';say.hidden=true;return}
    var it=d.it||{},f=(FD[d.no]||[]).slice(-3).reverse(),rd=READ(),links=outs().filter(function(o){return o.no===d.no&&d.no}).map(function(o){return outRow(o,rd)}).join("");
    t.innerHTML=(d.no?'<span class="no">'+d.no+'</span>':'')+esc(clean(d.title));
    b.innerHTML='<div><span class="chip '+d.kind+'">'+esc(d.step==="기다림"?"내 차례 기다림":(d.step?d.step+" · ":"")+(d.calm?"할 일 없음":KINDWORD[d.kind]))+'</span>'+d.prs.map(function(p){return ' <span class="chip '+(p.s==="bad"?"hand":p.s==="ok"?"empty":"work")+'">PR '+p.n+' '+PRWORD[p.s]+'</span>'}).join("")+'</div>'+
      (it.decide?'<div class="decide"><b>정할 것'+((it.asks||[]).length>1?" "+it.asks.length:"")+'</b><br>'+((it.asks||[]).length>1?it.asks.map(function(q){return esc(clean(q.q))}).join("<br>"):esc(clean(it.decide)))+'</div>':'')+
      (it.short?'<div><h3>요약</h3>'+esc(clean(it.short))+'</div>':'')+
      '<div><h3>최근 대화</h3>'+talkHtml(f)+'</div>'+
      (links?'<div><h3>결과물</h3><div class="outs">'+links+'</div></div>':'')+
      (it.state==="done"&&d.no?'<div><button type="button" class="ohide" data-ohide="'+d.no+'" title="화면에서 치웁니다. 카드는 지워지지 않습니다.">치우기</button></div>':'');fillMd(b);
    say.hidden=!d.no;$("plabel").textContent="이 일에 말하기";return}
  if(PANEL.t==="lead"){var all=[];Object.keys(FD).forEach(function(no){(FD[no]||[]).forEach(function(m){if(/팀장/.test(m.dir))all.push(Object.assign({no:no},m))})});
    all.sort(function(a,b){return a.at<b.at?1:-1});
    t.textContent="팀장";b.innerHTML='<div><h3>최근 대화</h3>'+(all.length?'<div class="talk">'+all.slice(0,6).map(function(x){return '<div><span>'+esc(hm(Date.parse(x.at)))+' · '+x.no+'번 · '+esc(x.dir)+'</span>'+esc(clean(x.subject))+'</div>'}).join("")+'</div>':'<div class="muted">주고받은 말 없음</div>')+'</div>';
    say.hidden=false;$("plabel").textContent="팀장에게 말하기";return}
  if(PANEL.t==="cab"){fillCab(t,b);say.hidden=true;return}
  // inside an igloo: what its 사장 counted first (trayScope), the rest folded under 「다른 곳 M건」; the overview lists all
  var my=mine(),pg=BoardPages.list(),sc=trayScope(),inS=function(it){return !sc||sc.nos.indexOf(it.no)>=0},inP=function(p){return !sc||sc.pages.indexOf(p.href)>=0},
    aM=my.filter(inS),aP=pg.filter(inP),oM=my.filter(function(it){return !inS(it)}),oP=pg.filter(function(p){return !inP(p)}),n=aM.length+aP.length,o=oM.length+oP.length;
  var list=function(m,p){return '<div class="mine">'+m.map(function(it){return '<button type="button" data-open="'+it.no+'">'+it.no+' '+esc(clean(it.title))+((it.asks||[]).length?'<small>'+esc(clean(it.asks[0].q))+'</small>':it.decide?'<small>'+esc(clean(it.decide))+'</small>':it.state==="user"?'<small>직접 할 일'+(it.short?' · '+esc(clean(it.short)):'')+'</small>':'')+'</button>'}).join("")+
    p.map(function(p){return '<a class="out dpg" href="'+esc(BoardKinds.link(p.href))+'" target="_blank" rel="noopener" data-out="'+esc(p.href)+'" aria-label="결정 페이지 '+esc(p.title)+'">'+esc(p.title)+'<small>결정 페이지 · '+esc(dayHm(new Date(p.mtime*1000).toISOString()))+'</small></a>'}).join("")+'</div>'};
  t.textContent="결정함";
  b.innerHTML='<div><h3>'+(n?"정할 것 "+n:"정할 것 없음")+'</h3>'+(n?list(aM,aP):'')+'</div>'+
    (o?'<div><button type="button" class="tmore" data-trayother aria-expanded="'+TRAYMORE+'">다른 곳 '+o+'건</button>'+(TRAYMORE?list(oM,oP):'')+'</div>':'');
  say.hidden=true}
/* 조수가 한 일 (GET /helper-log?of=lead|<dispatch>&id=<helper>), read every 3 seconds while its panel is open and it runs.
   The same steps in the same words as a member's room (chat.js wkLine); steps that say nothing are counted in one row. */
var HLOG=null,HW={cmd:["명령","개 실행"],read:["파일","개 읽음","파일 읽음"],edit:["파일","개 고침","파일 고침"],find:["코드 찾기","번"],web:["웹","번 찾음","웹 찾기"],tool:["도구","개 사용","도구 사용"],img:["그림","장 봄"]};
function pollHelper(){var p=PANEL;if(!p||p.t!=="helper"||document.hidden||HLOG&&HLOG.state!=="run")return;
  fetch("helper-log?of="+encodeURIComponent(p.of)+"&id="+encodeURIComponent(p.id),{cache:"no-store"}).then(function(r){return r.ok?r.json():null}).catch(function(){return null}).then(function(j){
    if(PANEL!==p)return;if(j&&j.ok)HLOG=j;else if(!HLOG)HLOG={state:"none"};fillPanel()})}
setInterval(pollHelper,3000);
function hTime(ms){return ms?hm(ms):""}
function helperRows(p,xs){var g=[];xs.forEach(function(x){var said=!!x.x&&x.t!=="img",z=g[g.length-1];if(z&&said&&z.said&&z.t===x.t&&z.l[0].x===x.x)return;if(z&&!said&&!z.said&&z.t===x.t)z.l.push(x);else g.push({t:HW[x.t]?x.t:"tool",said:said,l:[x]})});
  var last="";return g.map(function(z){var x=z.l[0],w=HW[z.t],at=hTime(x.at),tm=at===last?"":at;last=at;
    return '<li><time>'+tm+'</time><span>'+esc(z.said?(x.t==="cmd"?x.x:w[2]+" · "+x.x):w[0]+" "+z.l.length+w[1])+
      (z.t==="img"?'<span class="hpics" data-lb-group>'+z.l.map(function(y){var u="/helper-log/img?of="+encodeURIComponent(p.of)+"&id="+encodeURIComponent(p.id)+"&i="+encodeURIComponent(y.id);
        return '<a href="'+esc(u)+'" target="_blank" rel="noopener" title="'+esc(y.x||"그림")+'"><img src="'+esc(u)+'" alt="'+esc(y.x||"조수가 본 그림")+'" loading="lazy"></a>'}).join("")+'</span>':'')+'</span></li>'}).join("")}
function fillHelper(b,t){var p=PANEL,L=HLOG,h=null,xs=L&&L.items||[],z=xs[xs.length-1];
  if(L&&L.run&&z&&z.x&&z.t!=="img"&&(z.t==="cmd"?z.x:HW[z.t][2]+" · "+z.x)===L.now)xs=xs.slice(0,-1); // what it does now stands at the end, once
  if(L&&L.ok)h='<div class="hst '+esc(L.state)+'"><span class="chip '+(L.run?"work":"empty")+'">'+KIDW[L.state]+'</span>'+BoardKinds.spentHtml(L.sec,L.on)+'<span>'+esc(helperOf(p.of))+'</span></div>'+
    (xs.length?'<ol class="hlog">'+helperRows(p,xs)+'</ol>':L.run?'':'<div class="muted">남은 기록이 없습니다.</div>')+
    (L.run?'<div class="hnow" role="status"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>'+esc(L.now||"맡은 일을 시작하는 중")+'</span></div>':'');
  else h='<div class="muted">'+(L?"이 조수의 기록을 찾지 못했습니다.":"기록을 불러오는 중")+'</div>';
  t.textContent=L&&L.ok?L.desc||"이름 없는 일":"조수";
  if(b._hl===h&&b.firstChild)return;var low=b.scrollHeight-b.scrollTop-b.clientHeight<40;b._hl=h;b.innerHTML=h;if(low)b.scrollTop=b.scrollHeight}
// who called it: the lead, or the member of the card
function helperOf(of){if(of==="lead")return "팀장의 조수";var w=((LV&&LV.workers)||[]).filter(function(x){return x.dispatch===of})[0],it=w&&cardOfWorker(w);return it&&it.no?it.no+"번 팀원의 조수":"팀원의 조수"}
// the kind of an output as the product DS artifact icon (FileTypeIcon kind="artifact"): a grey rounded tile with a white
// mark per format (page · document · picture · web); a not-opened output wears a small brand dot on the tile's corner,
// so every name starts at the same place
var OKI={mock:'<rect width="18" height="7" x="3" y="3" rx="1"/><rect width="9" height="7" x="3" y="14" rx="1"/><rect width="5" height="7" x="16" y="14" rx="1"/>',
  doc:'<path d="M13 4v16M17 4v16M19 4H9.5a4.5 4.5 0 0 0 0 9H13"/>',
  shot:'<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  link:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'};
function okIcon(k,nw){return '<span class="oi">'+(nw?'<i class="nd" aria-hidden="true"></i>':'')+'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="var(--ds-color-neutral-400)"/><g transform="translate(5.5 5.5) scale(0.5417)" stroke="var(--ds-color-icon-on-fill,#fff)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">'+(OKI[k]||OKI.link)+'</g></svg></span>'}
function dayHm(at){var t=Date.parse(at);if(!t)return "";var d=new Date(t),n=new Date();return d.toDateString()===n.toDateString()?hm(t):(d.getMonth()+1)+"/"+d.getDate()+" "+hm(t)}
// one output = one row of the DS drive list (최근): icon · name, and under it 「kind · time」 (a document's first heading,
// or who made it when that is not the card's member, follows)
function outRow(o,rd,card){var nw=!rd[o.href],u=o.url||o.href,k=o.kind,
    sub=(card?esc(o.no+"번 "+clean(o.title))+" · ":"")+esc(OKW[k])+(o.at?" · "+esc(dayHm(o.at)):"")+(k==="doc"?'<span data-md="'+esc(u)+'">'+(MDH[u]?" · "+esc(MDH[u]):"")+'</span>':"")+(o.by!==(o.mem||"팀장")?" · "+esc(clean(o.by))+" 만듦":"");
  return '<a class="out'+(nw?" new":"")+'" href="'+esc(u)+'" target="_blank" rel="noopener" data-out="'+esc(o.href)+'" data-no="'+o.no+'" aria-label="'+esc(OKW[k]+" "+clean(o.label)+(nw?" · 아직 안 엶":""))+'">'+
    okIcon(k,nw)+'<span class="ot"><span class="ol">'+esc(clean(o.label))+'</span><span class="om">'+sub+'</span></span></a>'}
// outputs grouped by card (number · title), the worker (its face and name) on the right; groups by their newest output
function groups(list){var g={},order=[];list.forEach(function(o){if(!g[o.no]){g[o.no]=[];order.push(o.no)}g[o.no].push(o)});return order.map(function(n){return g[n]})}
function groupHtml(os,rd){var o=os[0],w=o.mem?clean(o.mem):"팀장";
  return '<section class="og" data-no="'+o.no+'"><div class="oh"><span class="bno">'+o.no+'</span><span class="oht">'+esc(clean(o.title))+'</span><span class="ohw">'+(o.mem?BoardKinds.face(o.mem):"")+'<span>'+esc(w)+'</span></span></div><div class="outs">'+
    os.map(function(x){return outRow(x,rd)}).join("")+'</div></section>'}
function fillMd(b){b.querySelectorAll("[data-md]").forEach(function(e){var h=e.dataset.md;if(MDH[h]!=null){e.textContent=MDH[h]?" · "+MDH[h]:"";return}MDH[h]="";
    fetch(bare(h)+"?raw=1").then(function(r){return r.ok?r.text():""}).then(function(x){var m=/^\s*#{1,3}\s+(.+)$/m.exec(x)||/^\s*(\S.*)$/m.exec(x);MDH[h]=m?m[1].trim().slice(0,90):"";
      document.querySelectorAll("[data-md]").forEach(function(z){if(z.dataset.md===h)z.textContent=MDH[h]?" · "+MDH[h]:""})}).catch(function(){})})}
// what an output asks of the user: its page's own mark (<meta name="jy-kind">, server outputs.json "kind") first;
// without one, the newest output of a card with an open question waits for an answer
var WAITD=7,KEEPD=2;
function waits(o,newest){return o.jk?o.jk==="decision":o.ask&&o.href===newest[o.no]}
function ageDays(at){var t=Date.parse(at);return t?(Date.now()-t)/864e5:0}
// the 서류함 panel (read and keep; what waits for an answer is the 결정함's, user 12-22): two tabs, 진행 중 (cards not
// done) by card, kept 2 days (7 for an output a question still waits on); older ones and finished cards' are under 끝남.
// Redrawn only when something changed
var CABTAB=0;
function fillCab(t,b){var os=igOuts(),rd=READ(),newest={};os.forEach(function(o){if(!newest[o.no])newest[o.no]=o.href});
  os.forEach(function(o){o.wait=!o.done&&waits(o,newest);o.stale=ageDays(o.at)>(o.wait?WAITD:KEEPD)});
  var act=os.filter(function(o){return !o.done&&!o.stale}),old=os.filter(function(o){return o.done||o.stale});
  var sig=CABTAB+JSON.stringify(os.map(function(o){return o.href+o.at+o.no+o.by+o.label+o.mem+!!rd[o.href]+o.done+o.wait+o.stale}));
  t.textContent="서류함";
  if(sig===CABSIG&&b.querySelector(".otabs"))return;CABSIG=sig;var l=CABTAB?old:act;
  b.innerHTML='<div class="otabs" role="tablist" aria-label="서류함 보기"><button type="button" role="tab" class="otab" data-cabtab="0" aria-selected="'+!CABTAB+'">진행 중<span class="c">'+act.length+'</span></button><button type="button" role="tab" class="otab" data-cabtab="1" aria-selected="'+!!CABTAB+'">끝남<span class="c">'+old.length+'</span></button></div>'+
    '<div class="olist" role="tabpanel">'+
    (l.length?groups(l).map(function(g){return groupHtml(g,rd)}).join(""):'<div class="muted">'+(CABTAB?"끝난 일의 결과물이 없습니다.":"진행 중인 일의 결과물이 없습니다.")+'</div>')+'</div>';
  fillMd(b)}
// inside the board the right chat panel is the one place to talk; only the 서류함 opens its own panel here
// (and a helper, which has no talk: what it did opens here, on this page)
// what an igloo's 사장 counts (the same rule as its desk and 3D tag: inIg cards, dpages pages); null in the overview
var TRAYMORE=false;
function trayScope(){if(!OPENIG||!igOpenKey())return null;return {nos:mine().filter(function(it){return inIg(it.no)}).map(function(it){return it.no}),pages:dpages().map(function(p){return p.href})}}
function openPanel(p,from){if(parent!==window&&p.t!=="cab"&&p.t!=="helper"){if(PANEL)closePanel();try{parent.postMessage(p.t==="tray"?{board:"mine",scope:trayScope()}:{board:"pick",no:p.t==="sess"?"s:"+p.id:p.t==="desk"?+p.id||0:0},location.origin)}catch(e){}return}
  if(p.t==="sess")return; // a session room lives in the board's chat only
  document.body.classList.add("popen");var same=PANEL&&PANEL.t===p.t&&String(PANEL.id)===String(p.id);PANEL=p;LASTFOCUS=from||document.activeElement;
  if(!same){$("ptext").value="";$("pmsg").textContent="";$("pmsg").className="pmsg";TRAYMORE=false}
  if(!same)$("pbody")._hl=null;if(p.t==="helper"&&!same){HLOG=null;pollHelper()}
  fillPanel();if(p.t==="helper"&&!same)$("pbody").scrollTop=$("pbody").scrollHeight;markPressed();var el=$("panel");el.classList.add("open");el.setAttribute("aria-hidden","false");
  setTimeout(function(){($("psay").hidden?$("pclose"):$("ptext")).focus()},30)}
function closePanel(){PANEL=null;document.body.classList.remove("popen");var el=$("panel");el.classList.remove("open");el.setAttribute("aria-hidden","true");markPressed();if(LASTFOCUS&&document.contains(LASTFOCUS))LASTFOCUS.focus()}
function opened(e){var a=e.target.closest("[data-out]");if(!a||(e.type==="auxclick"&&e.button!==1))return;markRead(a.dataset.out);setTimeout(render,0)}
document.addEventListener("auxclick",opened);
// pointing at an output (mouse or keyboard) outlines the desk it came from, like the lead's 「said」 outline
var LIT=null;function lite(no){if(window.Office3D&&Office3D.on())Office3D.lite(PANEL&&PANEL.t==="cab"?no:0);if(LIT){LIT.classList.remove("lit");LIT=null}var w=no&&PANEL&&PANEL.t==="cab"?deskEl(no):null;if(w){w.classList.add("lit");LIT=w}}
["mouseover","focusin"].forEach(function(ev){$("pbody").addEventListener(ev,function(e){var g=e.target.closest("[data-no]");lite(g?g.dataset.no:0)})});
$("pbody").addEventListener("mouseleave",function(){lite(0)});$("pbody").addEventListener("focusout",function(e){if(!$("pbody").contains(e.relatedTarget))lite(0)});
document.addEventListener("click",function(e){if(e.target.closest("[data-allseen]")){BoardTodo((D&&D.items)||[]).forEach(function(x){x.left.forEach(function(l){markRead(l.href)})});setTimeout(render,0);return}if(e.target.closest("[data-out]")){var both=e.target.closest("[data-todo]");if(both)openPanel({t:"desk",id:both.dataset.todo},both);return opened(e)}var tm=e.target.closest("[data-trayother]");if(tm){TRAYMORE=!TRAYMORE;fillPanel();var g=document.querySelector("[data-trayother]");if(g)g.focus();return}var tb=e.target.closest("[data-cabtab]");if(tb){CABTAB=+tb.dataset.cabtab;fillPanel();var f=document.querySelector('[data-cabtab="'+CABTAB+'"]');if(f)f.focus();return}var c=e.target.closest("[data-cab]");if(c)return openPanel({t:"cab",id:0},c);
  var td=e.target.closest("[data-todo]");if(td){openPanel({t:"desk",id:td.dataset.todo},td);return}
  var hp=e.target.closest("[data-helper]");if(hp){openPanel({t:"helper",id:hp.dataset.helper,of:hp.dataset.of},hp);return}
  var ss=e.target.closest("[data-sess]");if(ss){openPanel({t:"sess",id:ss.dataset.sess},ss);return}
  var j=e.target.closest("[data-job]");if(j){openPanel({t:"desk",id:j.dataset.job},deskEl(j.dataset.job));return}
  var d=e.target.closest("[data-desk]"),l=e.target.closest("[data-lead]"),t=e.target.closest("[data-tray]"),o=e.target.closest("[data-open]");
  if(d)openPanel({t:"desk",id:d.dataset.desk},d);else if(l)openPanel({t:"lead",id:0},l);else if(t)openPanel({t:"tray",id:0},t);
  else if(o){var w=deskEl(o.dataset.open);if(w)openPanel({t:"desk",id:o.dataset.open},w);else location.href="/"}});
$("pclose").addEventListener("click",closePanel);
// put a finished desk away (or back) through the board's POST /hide, with the same 6-second 「되돌리기」 as the kanban
var TOASTT=0;
function setHidden(no,hide,undo){var it=((D&&D.items)||[]).filter(function(x){return x.no===no})[0];if(!it||it.state!=="done")return;
  if(hide)it.hidden=true;else delete it.hidden;if(hide&&PANEL&&PANEL.t==="desk"&&String(PANEL.id)===String(no))closePanel();render();
  if(!DEMO)fetch("hide",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({nos:[no],hidden:hide})}).then(function(r){if(!r.ok)throw 0}).catch(function(){toast((hide?"치운 것":"다시 보이게 한 것")+"을 저장하지 못했습니다. 다시 누르세요.",null);load()});
  if(!undo)toast(no+(hide?"번 카드를 치웠습니다.":"번 카드를 다시 보입니다."),function(){setHidden(no,!hide,true)})}
function toast(text,undo){var T=$("otoast");T.querySelector("span").textContent=text;T.querySelector("button").hidden=!undo;T.hidden=false;
  T.onclick=function(e){if(!undo||!e.target.closest("button"))return;T.hidden=true;clearTimeout(TOASTT);undo()};clearTimeout(TOASTT);TOASTT=setTimeout(function(){T.hidden=true},6000)}
$("pbody").addEventListener("click",function(e){var h=e.target.closest("[data-ohide]");if(h)setHidden(+h.dataset.ohide,true)});
["team","igtown"].forEach(function(id){$(id).addEventListener("click",function(e){var f=e.target.closest("[data-fx]");if(f){e.stopPropagation();fxRun(f.closest(".dwrap"),f.dataset.fx);return}var x=e.target.closest("[data-dx]");if(x){e.stopPropagation();setHidden(+x.dataset.dx,true)}})});
document.addEventListener("keydown",function(e){if(e.key!=="Escape")return;if(PANEL)closePanel();else if(document.querySelector(".o3l:not([hidden]),.o3c:not([hidden])"))return;else if(rooms().length&&OPENIG)igLeave()});
function send(){var v=$("ptext").value.trim(),m=$("pmsg"),btn=$("psend");if(!v||!PANEL)return;var no=PANEL.t==="desk"?+PANEL.id:0;
  if(DEMO){m.className="pmsg";m.textContent="시험 화면이라 보내지 않았습니다.";return}
  btn.disabled=true;m.className="pmsg";m.textContent="보내는 중…";
  fetch("say",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({no:no,text:v,act:""})}).then(function(r){
    btn.disabled=false;if(!r.ok)throw 0;$("ptext").value="";m.textContent="팀장에게 보냈습니다."}).catch(function(){btn.disabled=false;m.className="pmsg err";m.textContent="팀장 창에 보내지 못했습니다. 다시 보내세요."})}
$("psend").addEventListener("click",send);
$("ptext").addEventListener("keydown",function(e){if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();send()}});
RM.addEventListener&&RM.addEventListener("change",render);

/* ---------- the canvas (canvas.js, the same as the 그래프): drag to move, pinch or ctrl/⌘ + wheel to zoom, 화면에 맞추기 ---------- */
var OC=BoardCanvas({cv:$("ocv"),zs:$("ozs"),bar:document.querySelector(".ocvw .zb"),mm:$("omm"),key:"officeView",parts:".seat,.igout",skip:"input,textarea,select",home:"#iglead"});


/* ---------- rooms (user 12-29): every Orca worktree is an igloo ----------
   The server lists the worktrees in live.json "rooms" (orca mode): name, folder, project, whether it is the lead's, its
   sessions, and how many of its other terminals are still on. The lead sits in its own room, a card's worker in the room
   of its worktree. The lead's project's other worktrees are 빈방 (one pile right of the lead) unless a window is open
   in one; other projects are islands on the right. Plain mode has no rooms: a seat's plate is its worker's name. */
var LIVEST={working:1,waiting:1,blocked:1},CLAIMED={};
function rooms(){return (LV&&LV.rooms)||[]}
function roomLit(r){return !!r&&(r.sessions||[]).some(function(s){return LIVEST[s.state]})}
function leadRoom(){var R=rooms();return R.length?R.filter(function(r){return r.lead})[0]||null:{lead:true,name:"팀장",folder:""}}
// the room of a seat: the worktree of the card's worker (its Orca dispatch, else a live worker that works for the card),
// else the room named like the card's worker; in plain mode the worker's name is the room
function roomOf(it,disp){var R=rooms(),n=it?memberOf(it).replace(/^\((.*)\)$/,"$1"):"";if(!R.length)return n?{name:n,folder:n}:null;
  var ids=it?BoardKinds.workersOf(it):[],w=((LV&&LV.workers)||[]).filter(function(x){return x.path&&(x.dispatch===disp||ids.indexOf(x.dispatch)>=0||(it&&cardOfWorker(x)===it))}).pop(),
    hit=w&&R.filter(function(r){return r.id===w.path})[0];
  return hit||(n&&R.filter(function(r){return r.folder===n||r.name===n})[0])||null}
function roomOfSeat(x){var r=null;[x.rep||x.one].concat(x.jobs||[]).some(function(j){r=j&&roomOf(j.it,j.disp);return !!r});return r}
// the lead's project: its room's, else the project of a worker's room, else the first room's
function homeProject(){var l=leadRoom(),R=rooms();if(l&&l.project)return l.project;
  var w=((LV&&LV.workers)||[]).map(function(x){return R.filter(function(r){return r.id===x.path})[0]}).filter(Boolean)[0];return w?w.project:R.length?R[0].project:""}
// the lead's project's rooms no seat stands in: with a session at work a room of its own (open), else 빈방 (empty)
// all: every igloo's rooms (the 3D view has them in one room). A 관리 세션 sits at its igloo's lead seat (igMgr), so its
// room does not count it; in one office (config "village": false) only the lead's own igloo has that seat, and another
// worktree's 관리 세션 at work keeps its room open, not 빈방 (review 218)
function homeRooms(all){all=all||!village();var R=rooms(),out={open:[],empty:[]};if(!R.length)return out;var h=homeProject(),l=leadRoom(),lt=leadTop();
  R.forEach(function(r){if(r.project!==h||r===l||CLAIMED[r.id])return;var t=topOf(r);if(village()||t===lt)r=noMgr(r);if(all||t===lt)(roomLit(r)?out.open:out.empty).push(r);else if(!IGBIG[t])out.empty.push(r)});return out}
// why an empty room may still matter: what was left on in it
function keepWhy(r){return r.terms?["켜 둔 기계 "+r.terms]:[]}
// a room's name on its plate: the lead's is 「팀장 방」, a name that is a branch shows its folder (the branch on hover)
function roomLabel(r){return !r?"":r.lead?"팀장 방":/\//.test(r.name)?r.folder:r.name}
function roomTip(r){return !r?"":r.lead?"팀장 방"+(r.folder?" · 폴더 "+r.folder:""):r.name+(r.folder&&r.folder!==r.name?" · 폴더 "+r.folder:"")}
// every session is someone at work: the lead's and a card worker's are the room's owner, any other one (a session the
// user opened in the same worktree) stands in the room as a guest, named by its title; the plate lists them all on hover
var SSTW={working:"일하는 중",waiting:"답 기다림",blocked:"답 기다림"};
function sessWord(x){return (clean(x.title||"")||"세션")+" — "+(SSTW[x.state]||"쉬는 중")}
// only a session that is at work stands in the room: a finished one gives the person nothing to do (it stays in the name plate's list)
function guestsOf(r,but){return ((r&&r.sessions)||[]).filter(function(x){return !x.who&&x!==but&&LIVEST[x.state]}).map(function(x){return {t:clean(x.title||"")||"세션",run:!!LIVEST[x.state],guest:true,word:sessWord(x)}})}
function plate(r){if(!r)return "";var ss=r.sessions||[],tip=roomTip(r)+(ss.length>1?"\n"+ss.map(function(x){return "· "+sessWord(x)}).join("\n"):"");
  return '<span class="plate" title="'+esc(tip)+'"><i aria-hidden="true"></i>'+esc(roomLabel(r))+'</span>'}
// the owner under the big penguin: the worker's role without the room's name (「팀원」 · 「디자인 팀원」)
function igOwner(who,r){var w=String(who||"");if(r){w=w.split(r.folder).join("").split(r.name).join("")}w=w.replace(/[()]/g," ").replace(/\s{2,}/g," ").trim();return w||"팀원"}

/* ---------- big igloos (user 12-29): one per Orca top worktree ----------
   A worker's child worktree (server rooms[].top, Orca parentWorktreeId) belongs to its parent's igloo; a seat whose room
   is gone sits in the lead's. Closed, an igloo shows only its outside (name plate, project, counts, a warm tunnel and
   chimney smoke while someone works, that one's penguin in the round window); its tunnel is the one thing to press.
   Inside the lead's igloo are today's seats. The open igloo is kept in localStorage (office.igloo: its key, "" = the
   overview), so a reload starts where the person was; a render never opens, closes or moves anything, only a press does.
   Plain mode has no rooms: the lead's igloo is the whole floor, always open. */
var IGK="office.igloo",OPENIG=null,IGFIRST=false,IGSEEN=false,IGSEATS={},IGBIG={},ROOMSTEM={},IGNOS={},IGLIST=[],ISLIST=[],IGLATER=0;
try{OPENIG=localStorage.getItem(IGK)}catch(e){}IGFIRST=OPENIG===null;OPENIG=OPENIG||"";
function igSave(){try{localStorage.setItem(IGK,OPENIG)}catch(e){}}
function topOf(r){return r?r.top||r.id||"":""}
function leadTop(){var l=leadRoom();return l&&l.id?topOf(l):""}
// the igloo a room's seat goes in: "lead" for the lead's worktree tree (and for no room), else its top worktree
function igOf(r){var t=topOf(r);return !t||t===leadTop()||!village()?"lead":t}
function igGroups(){var G={};rooms().forEach(function(r){var t=topOf(r);(G[t]=G[t]||{id:t,rooms:[]}).rooms.push(r)});return G}
function igHash(s){var n=0;s=String(s);for(var i=0;i<s.length;i++)n=(n*31+s.charCodeAt(i))>>>0;return n.toString(36)}
// the penguins of the sessions at work in some rooms: the lead's own, a card worker's seat look, else the room's guest look
function winStems(rs){var out=[];rs.forEach(function(r){var ss=(r.sessions||[]).filter(function(s){return LIVEST[s.state]}),own=ss[ss.length-1];
  ss.forEach(function(s){out.push(s.who==="lead"||s.who==="manager"?ART&&ART.lead:s.who==="worker"&&ROOMSTEM[r.id]?ROOMSTEM[r.id]:s===own?stemOf(r.name):stemOf(clean(s.title||"")||"세션"))})});return out.filter(Boolean)}
// a closed big igloo: snow blocks in rows with staggered joints; a chimney behind it, the round window on the left
function bigDome(key,lit,stems){var y=206,id=igHash(key),path="M14 "+y+" C14 70 90 10 180 10 C270 10 346 70 346 "+y+" Z",b=ART&&(ART.base||"art/penguin/"),wx=92,wy=128,
    s='<svg class="igdome" viewBox="0 0 360 220" aria-hidden="true"><g class="igchim"><rect x="250" y="8" width="26" height="60" rx="2" class="igch-b"/><path d="M250 26H276M250 44H276M263 11V26M256 26V44M270 26V44" class="igch-l"/><rect x="246" y="2" width="34" height="9" rx="2" class="igch-t"/></g>';
  // smoke only while someone works inside; with motion reduced one still wisp (CSS)
  if(lit)s+='<g class="smoke"><circle cx="263" cy="-6" r="7"/><circle cx="263" cy="-6" r="7"/><circle cx="263" cy="-6" r="7"/><path class="smk-still" d="M263 -2 q-7 -9 0 -18 q7 -9 0 -18"/></g>';
  s+='<ellipse cx="180" cy="'+(y+4)+'" rx="176" ry="9" class="ig-shadow"/><path d="'+path+'" class="igd-snow"/><clipPath id="igdc'+id+'"><path d="'+path+'"/></clipPath><g clip-path="url(#igdc'+id+')"><path d="M180 10 C300 30 346 110 346 '+y+' L240 '+y+' C270 120 240 40 180 10Z" class="igd-shade"/>';
  for(var r=0,yy=y;yy>10;r++,yy-=26){s+='<path d="M0 '+yy+' H360" class="igd-seam"/>';for(var x=r%2?24:0;x<360;x+=48)s+='<path d="M'+x+' '+yy+' V'+(yy-26)+'" class="igd-seam"/>'}
  s+='</g><path d="'+path+'" class="igd-edge"/><circle cx="'+wx+'" cy="'+wy+'" r="29" class="igw-frame"/><circle cx="'+wx+'" cy="'+wy+'" r="24" class="igw-in'+(lit?" on":"")+'"/>';
  if(lit&&stems.length&&b)s+='<clipPath id="igwc'+id+'"><circle cx="'+wx+'" cy="'+wy+'" r="24"/></clipPath><image clip-path="url(#igwc'+id+')" href="'+esc(b+stems[0]+"-work.png")+'" x="'+(wx-35)+'" y="'+(wy-48)+'" width="70" height="70"/>';
  if(lit&&stems.length>1)s+='<g class="igw-more"><rect x="'+(wx+12)+'" y="'+(wy+12)+'" width="32" height="20" rx="10"/><text x="'+(wx+28)+'" y="'+(wy+26.5)+'" text-anchor="middle">+'+(stems.length-1)+'</text></g>';
  return s+'<path d="M4 '+y+' H356" class="igd-foot"/></svg>'}
function tunnel(){return '<svg viewBox="0 0 96 66" aria-hidden="true"><path class="tun" d="M2 62 V36 Q2 4 48 4 Q94 4 94 36 V62 Z"/><path class="tseam" d="M8 40 H88 M8 22 Q48 -2 88 22"/><path class="mouth" d="M26 62 V40 Q26 20 48 20 Q70 20 70 40 V62 Z"/><path class="warm" d="M30 62 V42 Q30 25 48 25 Q66 25 66 42 V62 Z"/><path d="M0 62 H96" class="igd-foot"/></svg>'}
// what the outside says: who works inside, the cards in it, the machines left on, what waits for the person (only when there is)
function igStats(rs,nos,my){var w=0,t=0;rs.forEach(function(r){w+=(r.sessions||[]).filter(function(s){return LIVEST[s.state]}).length;t+=r.terms||0});
  var k=my.filter(function(it){return nos.indexOf(it.no)>=0}).length,c=[];
  if(w)c.push(["w","일하는 중 "+w]);c=c.concat(igCards(nos));if(!w&&!nos.length)c.push(["","세션 없음"]);if(t)c.push(["","켜 둔 기계 "+t]);if(k)c.push(["k","정할 것 "+k]);
  return {lit:w>0,chips:c}}
// the cards in an igloo, one chip each in the words of the 3D name cards: number and step (card 209); past three, a count
function igCards(nos){var by={};items().forEach(function(it){by[it.no]=it});var c=[];
  nos.slice(0,3).forEach(function(n){var it=by[n];if(!it)return;var w=BoardKinds.stageWord(deskOf(it));c.push(["sw "+w[1],n+" "+w[0],n+"번 "+clean(it.title)+" · "+w[0]])});
  if(nos.length>3)c.push(["","외 "+(nos.length-3)+"장",nos.slice(3).map(function(n){return by[n]?n+"번 "+clean(by[n].title)+" · "+BoardKinds.stageWord(deskOf(by[n]))[0]:""}).join("\n")]);return c}
function bigOut(key,r,st,stems){var plateT=r.folder||r.name||(key==="lead"?"팀장 방":""),txt=st.chips.map(function(c){return c[1]}).join(" · ");
  return '<span class="plate" title="'+esc(roomTip(r))+'"><i aria-hidden="true"></i>'+esc(plateT)+'</span>'+bigDome(key,st.lit,stems)+
    '<button type="button" class="igdoor'+(st.lit?" lit":"")+'" data-enter="'+esc(key)+'" aria-label="'+esc(plateT+" 이글루 들어가기 · "+txt)+'">'+tunnel()+'<span class="tip">들어가기</span></button>'+
    '<div class="iglab"><b title="'+esc(r.name)+'">'+esc(r.name)+'</b><small>'+esc(r.project?r.project+" 프로젝트":"이름 없는 프로젝트")+'</small><span class="cnt">'+st.chips.map(function(c){return '<span class="'+c[0]+'"'+(c[2]?' title="'+esc(c[2])+'"':'')+'>'+esc(c[1])+'</span>'}).join("")+'</span></div>'}
function igNos(x){return x.jobs?x.jobs.map(function(j){return j.no}):x.one.no&&!x.one.over?[x.one.no]:[]}
function igDraw(my){var R=rooms(),plain=!R.length||!village(),G=igGroups(),lt=leadTop(),l=leadRoom()||{},el=$("iglead"),act=document.activeElement,foc=act&&act.dataset&&act.dataset.enter;
  // the ledger's managing session is not open (no room is the lead's): no lead's igloo, its cards stay in the board's lists (user, 12-31)
  var nol=!plain&&!l.id;el.classList.toggle("plain",plain);el.classList.toggle("nolead",nol);if(nol&&OPENIG==="lead")setTimeout(igLeave);
  // the lead's igloo: every card not seated in another igloo
  var away={};Object.keys(IGSEATS).forEach(function(t){IGSEATS[t].forEach(function(x){igNos(x).forEach(function(n){away[n]=1})})});
  var lnos=items().filter(function(it){return it.state!=="done"&&!away[it.no]}).map(function(it){return it.no}),lrs=(G[lt]||{rooms:l.id?[l]:[]}).rooms,lst=igStats(lrs,lnos,my);
  setHtml($("igleadout"),plain?"":bigOut("lead",l,lst,winStems(lrs)));
  // the same igloos for the 3D view (3d/office3d.js draws them on its own ground)
  IGLIST=plain||nol?[]:[{key:"lead",lead:true,label:l.folder||l.name||"팀장 방",name:l.name||"",project:l.project||"",chips:lst.chips,lit:lst.lit,tip:roomTip(l)}];
  setHtml($("igleaddl"),plain||nol?"":esc((l.folder||l.name||"팀장 방")+" · 팀장 있음"));
  // the other igloos: the lead's project first, then by name
  var ks=Object.keys(IGBIG).sort(function(a,b){var A=G[a].rooms[0],B=G[b].rooms[0],h=homeProject();return ((B.project===h)-(A.project===h))||String(A.project).localeCompare(B.project)||String(A.name).localeCompare(B.name)});
  setHtml($("ighead"),ks.length?(nol?"이글루":"다른 이글루"):"");
  setHtml($("igtown"),ks.map(function(t){var g=G[t],top=g.rooms.filter(function(r){return r.id===t})[0]||g.rooms[0],xs=IGSEATS[t]||[],nos=[];xs.forEach(function(x){nos=nos.concat(igNos(x))});
    var st=igStats(g.rooms,nos,my),open=OPENIG===t,plateT=top.folder||top.name,
      // inside: its seats, then a card for each room with a window open and no seat, else a quiet line
      inner=xs.map(function(x){return x.jobs?'<div class="unit">'+workerSeat(x)+'</div>':'<div class="dwrap">'+cardSeat(x.one)+'</div>'}).join("")+ // as in #team: a worker is a unit (its desk, then its helpers' small cards)
        g.rooms.map(noMgr).filter(function(r){return !CLAIMED[r.id]&&r.sessions.length}).map(function(r){return '<div class="dwrap">'+roomCard(r)+'</div>'}).join(""),mg=igMgr(t);
    IGLIST.push({key:t,label:plateT,name:top.name,project:top.project||"",chips:st.chips,lit:st.lit,tip:roomTip(top)});
    if(!inner){var tm=0;g.rooms.forEach(function(r){tm+=r.terms||0});inner='<p class="igempty">'+esc("세션 없음"+(tm?" · 켜 둔 기계 "+tm:""))+'</p>'}
    return '<section class="bigig'+(open?" open":"")+'" data-ig="'+esc(t)+'" aria-label="'+esc(plateT+" 이글루")+'"><div class="igout">'+bigOut(t,top,st,winStems(g.rooms))+'</div>'+
      '<div class="igin"><span class="igdl">'+esc(plateT+" · "+top.name)+'</span><div class="igboss"></div>'+(mg?'<div class="front"><div class="lrow"><section class="leadzone" aria-label="관리 세션 자리">'+mgrSeat(mg)+'</section></div></div>':'')+'<div class="igseats">'+inner+'</div><span class="rdoor" aria-hidden="true"></span></div></section>'}).join(""));
  // an igloo that is gone (its worktree removed) leaves the person in the overview
  if(!plain&&OPENIG&&!igEl(OPENIG)){OPENIG="";igSave()}
  igApply();
  if(foc){var f=document.querySelector('[data-enter="'+CSS.escape(foc)+'"]');if(f&&f!==act)f.focus()}}
// a card belongs to the open igloo: the lead's holds every card no other igloo seats; the overview holds all
function inIg(no){var k=igOpenKey();if(!k)return true;if(k!=="lead")return !!(IGNOS[k]&&IGNOS[k][no]);for(var t in IGNOS)if(IGNOS[t][no])return false;return true}
// 확인할 것, fixed at the top left of the ground (user 12-23): BoardTodo (kinds.js), one row per card; inside an igloo what waits
// for the person is that igloo's own, a result not opened yet always shows. A press opens the
// result not opened yet, if there is one, and the card's talk. Always there, one quiet line at 0.
function drawTodo(){var el=$("todo");el.hidden=village();if(el.hidden){if(el.dataset.h){el.dataset.h="";el.innerHTML=""}return}var T=BoardTodo((D&&D.items)||[]).filter(function(x){return x.left.length||inIg(x.it.no)}),un=T.some(function(x){return x.left.length});
  var rows=T.map(function(x){var no=x.it.no,t=clean(x.it.title),s=clean(x.say),l=x.left[0],tip=' title="'+esc(t+"\n"+s)+'"';
    return (l?'<a class="tr out" href="'+esc(BoardKinds.link(l.href))+'" target="_blank" rel="noopener" data-out="'+esc(l.href)+'" data-no="'+no+'" data-todo="'+no+'"'+tip+'>':'<button type="button" class="tr" data-todo="'+no+'"'+tip+'>')+
      '<span class="n">'+no+'</span><span class="tx"><span class="t1">'+esc(t)+'</span><span class="t2">'+esc(s)+'</span></span>'+(x.ask?'<span class="nb ask">'+(BoardKinds.askCount(x.it)&&x.it.state!=="user"?"정할 것 "+BoardKinds.askCount(x.it):"직접 할 일")+'</span>':"")+(l?'<span class="nb">안 봄</span>':"")+(l?'</a>':'</button>')}).join("");
  var h='<h2>'+(T.length?'확인할 것<span class="c">'+T.length+'</span>'+(un?'<button type="button" class="all" data-allseen>모두 본 것으로</button>':""):'확인할 것 없음')+'</h2>'+(T.length?'<div class="tl">'+rows+'</div>':"");
  el.classList.toggle("zero",!T.length);if(el.dataset.h!==h){el.dataset.h=h;el.innerHTML=h}}
function igOuts(){return outs().filter(function(o){return inIg(o.no)})}
// the 서류함 is kept unless config.json says "cabinet": false (a board that does not want it, README)
function cabinetOn(){return !(LV&&LV.cabinet===false)}
// the 3D room's dancer and island lights are kept unless config.json says "stage": false; not before live.json is in,
// so neither shows for a moment and goes
function stageOn(){return !!LV&&LV.stage!==false}
// one office (config "village": false): no igloo village; every seat, card and room is in the lead's igloo, always open,
// as the board was before the village (the 2D and the 3D view both); the default is the village
function village(){return !(LV&&LV.village===false)}
// the 사장 · 서류함 row stands at the top inside the open igloo; in the overview it waits, hidden, on the floor.
// Called after every igDraw: a rebuilt igloo row drops the moved node, so it is put back each time
var BROW=$("bossrow"); // kept by reference: a rebuilt igloo row takes it out of the page until igBoss puts it back
function igBoss(){var row=BROW,k=igOpenKey(),h=k&&igEl(k),slot=h&&h.querySelector(".igin .igboss"),f=$("floor");
  if(slot){if(row.parentNode!==slot)slot.appendChild(row)}else if(row.parentNode!==f)f.insertBefore(row,$("iglead"))}
function igEl(k){return document.querySelector('.bigig[data-ig="'+CSS.escape(k)+'"]')}
// the 2D and the 3D view share the open igloo
function igOpenKey(){return rooms().length&&village()?OPENIG:"lead"}
// the rooms of the open igloo with a session at work and no seat (the 3D view seats them as the 2D one does)
function igRooms(){var k=igOpenKey();if(k==="lead")return homeRooms().open;var g=k&&igGroups()[k];return g?g.rooms.map(noMgr).filter(function(r){return !CLAIMED[r.id]&&r.sessions.length}):[]}
// an igloo's managing session (server rooms[].sessions who "manager": a 🧭 session) sits at its lead desk; its room keeps the rest
function igMgr(k){var t=k==="lead"?leadTop():k,m=null;if(t)rooms().forEach(function(r){if(topOf(r)===t)(r.sessions||[]).forEach(function(s){if(s.who==="manager")m={r:r,s:s}})});return m}
function noMgr(r){return Object.assign({},r,{sessions:(r.sessions||[]).filter(function(s){return s.who!=="manager"})})}
function mgrSeat(m){return '<div class="dwrap">'+roomCard(Object.assign({},m.r,{sessions:[m.s]}),"관리 세션",ART&&ART.lead)+'</div>'}
function dim3(){return document.querySelector(".ocvw").classList.contains("on3d")}
function igApply(){FAR();var k=igOpenKey();[].forEach.call(document.querySelectorAll(".bigig"),function(b){b.classList.toggle("open",b.dataset.ig===k)});
  var on=!!rooms().length&&!!OPENIG&&village(),b=$("igbar");b.hidden=!on;$("floor").classList.toggle("inig",on);if(on){var e=igEl(OPENIG),p=e&&e.querySelector(".plate");$("igbarn").textContent=(p?p.textContent:"")+" 이글루 안"}}
// the dome's blocks lift off the room in place (a snow cover over the opened room fades up and away)
function igCover(box){var p=off(box,$("floor")),c=document.createElement("div");c.className="igcover";c.style.cssText="left:"+p.x+"px;top:"+p.y+"px;width:"+box.offsetWidth+"px;height:"+box.offsetHeight+"px";
  $("sky").appendChild(c);requestAnimationFrame(function(){requestAnimationFrame(function(){c.classList.add("gone")})});setTimeout(function(){c.remove()},1400)}
// in the 3D view the 2D canvas is moved to the igloo when the 2D view comes back (igFocus)
function igEnter(k){OPENIG=k;igSave();igApply();render();var el=igEl(k),box=el&&el.querySelector(".igin");if(!box)return;if(dim3()){IGLATER=1;$("igall").focus();return}
  if(!RM.matches)igCover(box);OC.show(box,!RM.matches);$("igall").focus()}
function igLeave(){var k=OPENIG;if(!k||!village())return;OPENIG="";igSave();igApply();render();if(dim3()){IGLATER=1;if(window.Office3D)Office3D.focusIg(k);return}OC.fit(true,!RM.matches);var d=document.querySelector('[data-enter="'+CSS.escape(k)+'"]');if(d)d.focus()}
$("igall").addEventListener("click",igLeave);
// the dome itself does not open: its tunnel blinks three times, so the place to press is plain
$("floor").addEventListener("click",function(e){var d=e.target.closest("[data-enter]");if(d){igEnter(d.dataset.enter);return}
  var g=e.target.closest(".igdome");if(!g)return;var b=g.parentNode.querySelector(".igdoor");if(!b)return;b.classList.remove("flash");void b.offsetWidth;b.classList.add("flash");setTimeout(function(){b.classList.remove("flash")},1400)});

/* ---------- the igloo picture ---------- */
function bz(a,b,c,d,t){var u=1-t;return [u*u*u*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t*t*t*d[0],u*u*u*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t*t*t*d[1]]}
// a dome over x0..x1 with its foot at y; r = how far in (0 outer); the left half as a cubic, mirrored for the right
function domeHalf(x0,x1,y,top,r){var m=(x0+x1)/2;x0+=r;top+=r;return [[x0,y],[x0,y-(y-top)*.9],[x0+(m-x0)*.45,top],[m,top]]}
function domePath(x0,x1,y,top,r){var L=domeHalf(x0,x1,y,top,r),m=(x0+x1)/2,R=L.map(function(p){return [2*m-p[0],p[1]]});
  return "M"+L[0]+" C"+L[1]+" "+L[2]+" "+L[3]+" C"+R[2]+" "+R[1]+" "+R[0]+" Z"}
// snow blocks in two rings with joints half a block apart; a room at work is warm inside, its light cut to the inner wall
function iglooBack(x0,x1,y,top,th,lit){var mid=th/2,s='<g class="igl'+(lit?" on":"")+'">';
  s+='<path d="'+domePath(x0,x1,y,top,0)+'" class="ig-snow"/>';
  s+='<path d="'+domePath(x0,x1,y,top,mid).replace(" Z","")+'" class="ig-seam" fill="none"/>';
  var A=domeHalf(x0,x1,y,top,0),B=domeHalf(x0,x1,y,top,mid),C=domeHalf(x0,x1,y,top,th),m=(x0+x1)/2;
  [[A,B,[.12,.36,.62,.88]],[B,C,[.24,.5,.76,.99]]].forEach(function(g){g[2].forEach(function(t){var p=bz(g[0][0],g[0][1],g[0][2],g[0][3],t),q=bz(g[1][0],g[1][1],g[1][2],g[1][3],t);
    s+='<path d="M'+p+" L"+q+" M"+(2*m-p[0])+","+p[1]+" L"+(2*m-q[0])+","+q[1]+'" class="ig-seam"/>'})});
  s+='<path d="'+domePath(x0,x1,y,top,th)+'" class="ig-in"/>';
  if(lit){var cid="igc"+[x0,x1,y,top,th].join("_");s+='<clipPath id="'+cid+'"><path d="'+domePath(x0,x1,y,top,th)+'"/></clipPath><ellipse clip-path="url(#'+cid+')" cx="'+m+'" cy="'+(y-30)+'" rx="'+((x1-x0)/2-th-6)+'" ry="'+((y-top-th)*.75)+'" class="ig-glow"/>'}
  return s+'<path d="M'+(x0-6)+" "+y+" H"+(x1+6)+'" class="ig-foot"/></g>'}
function tinyIgloo(lit){return '<svg viewBox="-24 -6 248 126" aria-hidden="true">'+iglooBack(-20,220,114,-2,22,lit)+'</svg>'}
function emptyPile(n){var s='<svg viewBox="0 0 150 96" aria-hidden="true"><ellipse cx="75" cy="88" rx="70" ry="6" class="ig-shadow"/>';
  [[8,86,62],[78,146,62],[38,112,86]].forEach(function(p,i){if(i<Math.min(3,n))s+='<g transform="translate('+p[0]+','+(p[2]-48)+') scale('+((p[1]-p[0])/240)+')"><g transform="translate(20,6)">'+iglooBack(-20,220,114,-2,24,false)+'</g></g>'});
  return s+'</svg>'}
// a machine left on: a small box with vents, a turning wheel, a lit strip and a cord to the wall; nobody's face
function igMachine(x,y){return '<g class="igm"><path d="M'+(x+11)+' '+(y+28)+' q0 6 -10 6 h-6" class="igm-c"/><rect x="'+x+'" y="'+y+'" width="22" height="28" rx="3" class="igm-b"/>'+
  '<path d="M'+(x+5)+' '+(y+6)+'h12M'+(x+5)+' '+(y+10)+'h12" class="igm-v"/><circle cx="'+(x+11)+'" cy="'+(y+19)+'" r="4.6" class="igm-g" style="transform-origin:'+(x+11)+'px '+(y+19)+'px"/><circle cx="'+(x+11)+'" cy="'+(y+19)+'" r="1.6" class="igm-h"/><circle cx="'+(x+18.5)+'" cy="'+(y+25)+'" r="1.3" class="igm-l"/></g>'}
// the picture inside a room, 336 × 170, everyone at a place of their own: the machines at the left wall (x 14–64), the desk
// (72–194) with the owner at its right end (x 160), up to two other sessions on the free floor, the door on the right.
// The session's helpers do not stand in it: they are cards under the room (kids). y counts from the desk's own drawing
// (floor at 124); IGUP is the extra height over it (the picture starts at y -IGUP)
var IGW=336,IGH=170,IGUP=20,GS=84,FLR=124,OX=160,DX=72,GX=[226,278],DOORX=312,MX=[14,42];
function igSpots(hs){var gs=(hs||[]).filter(function(h){return h.run}).concat((hs||[]).filter(function(h){return !h.run}));
  return {sp:gs.slice(0,2).map(function(h,i){return {h:h,cx:GX[gs.length>1?i:1]}}),more:Math.max(0,gs.length-2)}}
// a small penguin on its feet, whole: another session in the room
function standing(stem,cx,cls,z){return '<svg class="'+cls+'" x="'+(cx-z/2)+'" y="'+(FLR-z+2)+'" width="'+z+'" height="'+z+'" viewBox="'+(ART.rig?"-120 68":"0 0")+' 240 240">'+
  (ART.rig&&BoardPenguin.LOOKS[stem]?BoardPenguin.figure(stem):'<image href="'+esc((ART.base||"art/penguin/")+stem+"-work.png")+'" width="240" height="240"/>')+'</svg>'}
// a penguin for someone without a worker's name (a window of another project): the same name keeps the same look
// 이 or 가 after a name, by how its last letter is read
function ga(t){var c=String(t).trim().slice(-1),n=c.charCodeAt(0)-0xAC00;return (n>=0&&n<11172?n%28:/[013678lmnr]/i.test(c))?"이":"가"}
function stemOf(t){var w=ART&&ART.workers||[];if(!w.length)return "";var n=0;for(var i=0;i<t.length;i++)n=(n*31+t.charCodeAt(i))>>>0;return w[n%w.length]}
/* o: lit, stem (the owner's picture, "" for none), state (work · rest · hand · check), mon [text, mode], hand, kind, lead,
   hs (other sessions in the room), ms (machines). 때리기 · 칭찬하기 (fxRun) move the penguin (hbody), the desk (hdesk), the monitor (hmon). */
function roomScene(o){var b=ART&&(ART.base||"art/penguin/"),s='<svg class="igscene" viewBox="0 '+(-IGUP)+' '+IGW+' '+IGH+'" aria-hidden="true">',S=igSpots(o.hs);
  s+=iglooBack(-4,IGW+4,FLR,-2-IGUP,14,o.lit);
  s+='<path d="M'+(DOORX-17)+' '+FLR+' V84 Q'+(DOORX-17)+' 64 '+DOORX+' 64 Q'+(DOORX+17)+' 64 '+(DOORX+17)+' 84 V'+FLR+' Z" class="ig-door"/>';
  (o.ms||[]).slice(0,2).forEach(function(m,i){s+=igMachine(MX[i],FLR-30)});
  var who=o.stem&&b?artWho(o.stem,o.state):"";if(who&&ART.rig)s+='<g transform="translate('+(OX-110)+' 0)">'+who+'</g>'; // behind the desk
  s+='<g class="hdesk">'+flatDesk(DX,122,o.hand?"#DC2626":"")+(!o.lead&&o.kind==="rest"&&o.state!=="hand"?flatMug(DX+104):"")+'</g>';
  s+='<g class="hmon">'+flatMonitor(DX+2,o.mon[0],o.mon[1])+'</g>';
  // a picture of this computer's own set ends at the desk top: in front of it, a raised hand on the side away from the screen
  if(who&&!ART.rig)s+='<g transform="'+(o.state==="hand"?'translate('+(OX+110)+' 0) scale(-1 1)':'translate('+(OX-110)+' 0)')+'">'+who+'</g>';
  if(b)S.sp.forEach(function(p){s+=standing(stemOf(p.h.t),p.cx,"igh guest"+(p.h.run?"":" rest"),GS)});
  return s+'</svg>'}
// what each one in the picture is (세션 · 기계): one word at its feet, never cut; what it does is said in full under the picture (aides).
// top: where the picture starts inside the seat (its padding plus the picture's margin)
function igTags(hs,ms,top){var S=igSpots(hs),left=22;top=(top==null?10:top)+IGUP;ms=ms||[];
  return S.sp.map(function(p){return '<span class="igtag" style="left:'+(left+p.cx)+'px;top:'+(top+FLR-8)+'px" title="'+esc("같은 방의 다른 세션 · "+p.h.word)+'">세션</span>'}).join("")+
    (S.more?'<span class="igtag more" style="left:'+(left+245)+'px;top:'+(top+20)+'px">세션 '+S.more+'개 더</span>':'')+
    (ms.length?'<span class="igmh" style="width:'+(ms.length>1?50:22)+'px;left:'+(left+MX[0])+'px;top:'+(top+FLR-32)+'px" title="'+esc(ms.map(function(m){return "기계 · "+m.t}).join("\n"))+'"></span><span class="igml" style="left:'+(left+(ms.length>1?39:MX[0]+11))+'px;top:'+(top+FLR-8)+'px">기계'+(ms.length>1?" "+ms.length:"")+'</span>':'')}
// the helpers (조수) a session called: small cards under its card, tied to it by lines the way the members hang under the lead
// (user 12-29), two to a row. Each says what a member's seat says: the work it was given, what it does now, how long, and
// 하는 중 · 끝남 · 멈춤; a press opens what it did (openPanel "helper"). Every running one is there; the ones that ended stay
// faded until the server drops them, as long as there is room (six), the rest is one count.
// own: the lead's helpers, a place of their own in the members' row, so the line from the lead comes down on them
var KIDW={run:"하는 중",done:"끝남",stopped:"멈춤"};
function kids(hs,stem,own){hs=hs||[];if(!hs.length)return "";var on=hs.filter(function(h){return h.run}),end=hs.filter(function(h){return !h.run}),room=Math.max(0,6-on.length),rows=[],b=ART&&(ART.base||"art/penguin/");
  if(end.length>room)end=end.slice(0,Math.max(0,room-1));var left=hs.length-on.length-end.length;
  var T=on.concat(end).map(function(h){var w=KIDW[h.st],time=h.sec||h.on?BoardKinds.spentHtml(h.sec,h.on):"",
      // the helper of a server that does not tell its id yet cannot be opened: a plain box
      tag=h.id?'button type="button" data-helper="'+esc(h.id)+'" data-of="'+esc(h.of)+'"':"div";
    return '<div class="kid '+h.st+(h.run?"":" off")+'" role="listitem"><'+tag+' class="kb">'+(b&&stem?'<svg class="kidp" viewBox="'+(ART.rig?"-120 68":"0 0")+' 240 240" aria-hidden="true">'+(ART.rig&&BoardPenguin.LOOKS[stem]?BoardPenguin.figure(stem):'<image href="'+esc(b+stem+"-work.png")+'" width="240" height="240"/>')+'</svg>':'')+
      '<span class="kw"><b>조수</b>'+w+(time?' · '+time:'')+'</span><span class="kt">'+esc(h.t)+'</span>'+
      (h.now?'<span class="kn"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>'+esc(h.now)+'</span></span>':'')+
      '<span class="kf" aria-hidden="true"><span>'+esc(h.t)+'</span><span>'+w+'</span></span></'+tag.split(" ")[0]+'></div>'});
  if(left)T.push('<div class="kid off" role="listitem"><span class="kb"><span class="kt">끝난 조수 '+left+'명 더</span></span></div>');
  while(T.length)rows.push(T.splice(0,2));
  return '<div class="kids'+(own?" own":"")+'" role="list" aria-label="조수 '+hs.length+'명">'+rows.map(function(x){return '<div class="kr'+(x.length>1?" two":"")+'">'+x.join("")+'</div>'}).join("")+'</div>'}
// what the ones in the picture do, one row each in words that wrap and are never cut; the card grows with them. Running
// ones first; the ones that are done go when there are more than five rows, and the rest is one count
function onFor(m){return m.min<1?"방금 켬":m.min<60?m.min+"분째":Math.floor(m.min/60)+"시간째"}
function aides(hs,ms){var R=(hs||[]).map(function(h){return {k:"세션",t:h.t,w:h.run?"일하는 중":"쉬는 중",on:h.run}})
      .concat((ms||[]).map(function(m){return {k:"기계",t:m.t,w:onFor(m),on:true}}));
  if(!R.length)return "";R=R.filter(function(r){return r.on}).concat(R.filter(function(r){return !r.on}));
  var more=R.length-5;return '<span class="aides">'+R.slice(0,5).map(function(r){return '<span class="aide'+(r.on?"":" off")+'"><b>'+r.k+'</b><span>'+esc(r.t)+'</span><i>'+r.w+'</i></span>'}).join("")+(more>0?'<span class="aide off"><b></b><span>'+more+'개 더</span></span>':'')+'</span>'}
// the session a room is named after: the one at work, else the last
function sessionOf(r){return (r.sessions||[]).filter(function(x){return LIVEST[x.state]}).pop()||(r.sessions||[]).slice(-1)[0]||{}}
// a room with a window open and no card (another project's, or one of this project the board has no card for)
function roomCard(r,w,stem){var lit=roomLit(r),ss=sessionOf(r),
    st=!lit?"쉬는 중":ss.state==="working"?"일하는 중":"답 기다림",t=BoardSessTitle(ss),gs=guestsOf(r,ss),
    // (user 12-31) a press opens the session's own room in the board's chat; the open one carries the blue diamond
    sid=/^[0-9a-f-]{8,64}$/.test(ss.sid||"")?ss.sid:"",on=!!sid&&SELNO==="s:"+sid,tg=sid?"button":"div",lab=roomLabel(r)+" · "+(w||"사장이 연 세션")+" · "+(t?t+" · ":"")+st;
  return '<'+tg+(sid?' type="button" data-sess="'+sid+'"':' role="group"')+' class="desk seat iroom'+(lit?" on":"")+(on?" sel":"")+'"'+(on?' aria-current="true"':'')+' aria-label="'+esc(lab+(sid?" · 대화 열기":""))+'">'+roomScene({lit:lit,stem:stem||stemOf(r.name),state:lit?"work":"rest",mon:["",lit?"on":"off"],kind:lit?"work":"rest",hs:gs})+plate(r)+igTags(gs,[])+
    '<span class="iw">'+(w||"사장이 연 세션")+'</span>'+(t?'<span class="it">'+esc(t)+'</span>':'')+'<span class="is">'+st+'</span>'+aides(gs,[])+'</'+tg+'>'}

/* ---------- 빈방: one pile right of the lead; its list opens under it ---------- */
var EOPEN=false;
function drawEmpty(){var el=$("emptyzone"),rs=homeRooms().empty;if(!rs.length){setHtml(el,"");return}
  var keep=rs.filter(function(r){return keepWhy(r).length}),loose=rs.filter(function(r){return !keepWhy(r).length});
  var row=function(r){return '<div class="er" title="'+esc(roomTip(r))+'"><span class="ern">'+esc(roomLabel(r))+'</span>'+keepWhy(r).map(function(w){return '<span class="bd brand">'+esc(w)+'</span>'}).join("")+'</div>'};
  setHtml(el,'<button type="button" class="desk seat epile" data-epile="1" aria-expanded="'+EOPEN+'" aria-controls="elist" aria-label="빈방 '+rs.length+'개'+(keep.length?' · 켜 둔 것 있음 '+keep.length:'')+' · 목록 '+(EOPEN?"닫기":"보기")+'">'+emptyPile(rs.length)+'<span class="role">빈방 '+rs.length+'</span>'+(keep.length?'<span class="tl">켜 둔 것 있음 '+keep.length+'</span>':'')+'</button>'+
    '<div class="elist" id="elist"'+(EOPEN?'':' hidden')+'><div class="eh"><b>빈방 '+rs.length+'</b></div>'+
    (keep.length?'<div class="eg"><div class="egh">켜 둔 것이 있는 방 <b>'+keep.length+'</b></div>'+keep.map(row).join("")+'</div>':'')+
    (loose.length?'<div class="eg"><div class="egh">비어 있는 방 <b>'+loose.length+'</b></div>'+loose.map(row).join("")+'</div>':'')+'</div>')}

/* ---------- other projects: an ice island each; folded it is one line, opened its rooms with a window open ---------- */
var ISOPEN={};
function drawIsles(){var el=$("isles"),lt=leadTop(),R=rooms().filter(function(r){var t=topOf(r);return t!==lt&&!IGBIG[t]}),h=homeProject(),ps=[],anyOpen=false;R.forEach(function(r){if(r.project!==h&&ps.indexOf(r.project)<0)ps.push(r.project)});
  var html=ps.map(function(p){var rs=R.filter(function(r){return r.project===p}),occ=rs.filter(function(r){return (r.sessions||[]).length}),em=rs.length-occ.length,
      busy=occ.filter(roomLit),rest=occ.length-busy.length,open=busy.length>0||!!ISOPEN[p],name=p||"이름 없는 프로젝트";if(open)anyOpen=true;
    var sub=[busy.length?"일하는 중 "+busy.length:"",rest?"쉬는 중 "+rest:"",em?"빈방 "+em:""].filter(Boolean).join(" · ");
    if(!open)return '<button type="button" class="isle fold" data-isle="'+esc(p)+'" aria-expanded="false" aria-label="'+esc(name+" · "+sub+" · 펴기")+'"><span class="iglm">'+tinyIgloo(false)+'</span><span class="ix"><b>'+esc(name)+'</b><span>'+esc(sub)+'</span></span></button>';
    return '<section class="isle" aria-label="'+esc(name)+'"><div class="ih"><b>'+esc(name)+'</b><span>'+esc(sub)+'</span>'+(busy.length?'':'<button type="button" class="ifold" data-isle="'+esc(p)+'" aria-expanded="true" aria-label="'+esc(name)+' 접기">접기</button>')+'</div><div class="irooms">'+
      occ.map(roomCard).join("")+(em?'<div class="iempty">'+emptyPile(Math.min(em,3))+'<span>빈방 '+em+'</span></div>':'')+'</div></section>'}).join("");
  setHtml(el,ps.length?'<div class="ihead">다른 프로젝트</div>'+html:"");
  ISLIST=ps.map(function(p){var rs=R.filter(function(r){return r.project===p}),occ=rs.filter(function(r){return (r.sessions||[]).length}),busy=occ.filter(roomLit).length,em=rs.length-occ.length;
    return {project:p,name:p||"이름 없는 프로젝트",busy:busy,sub:[busy?"일하는 중 "+busy:"",occ.length-busy?"쉬는 중 "+(occ.length-busy):"",em?"빈방 "+em:""].filter(Boolean).join(" · ")}});
  $("floor").classList.toggle("isle-open",anyOpen)}
$("floor").addEventListener("click",function(e){var b=e.target.closest("[data-epile],[data-isle]");if(!b)return;
  if(b.dataset.epile)EOPEN=!EOPEN;else ISOPEN[b.dataset.isle]=!ISOPEN[b.dataset.isle];
  var k=b.dataset.epile?"[data-epile]":'[data-isle="'+CSS.escape(b.dataset.isle)+'"]';drawEmpty();drawIsles();if(OC)OC.paint();var f=document.querySelector(k);if(f)f.focus()});

/* ---------- what a seat says ---------- */
// the helpers and machines of a worker's room: from the live record of each card's worker (GET /worker-live)
function seatLive(jobs){var hs=[],ms=[],seen={};jobs.forEach(function(j){deskDisp(j).forEach(function(id){var L=WKL[id];if(!L||seen[id])return;seen[id]=1;hs=hs.concat(helpers(L,id));ms=ms.concat(machines(L))})});return {hs:hs,ms:ms}}
// 「<branch> 합침(#N)」 in a card's line names a branch: taken out, and its fixes said in plain words beside the time
function merged(s){var nums=[],t=String(s||"").replace(/[\w.\/-]+\s*합침\s*\(#(\d+)\)\s*·?\s*/g,function(m,n){nums.push(+n);return ""}).replace(/\s*·\s*$/,"").trim();return {text:t,nums:nums}}
var PRW={run:"검사 중",ok:"검사 통과",bad:"검사 실패",gone:"반영됨"};
// a card's fixes (PRs) in plain words, the numbers on hover; merged ones the line named count as 반영됨
function prLine(prs,nums){var all=(prs||[]).slice();(nums||[]).forEach(function(n){if(!all.some(function(p){return p.n===n}))all.push({n:n,s:"gone"})});if(!all.length)return "";
  var by={},ord=[];all.forEach(function(p){if(!by[p.s]){by[p.s]=0;ord.push(p.s)}by[p.s]++});
  return '<span class="prl" title="'+esc(all.map(function(p){return "PR "+p.n+" "+PRW[p.s]}).join("\n"))+'">'+esc("수정 "+ord.map(function(k){return by[k]+"건 "+PRW[k]}).join(" · "))+'</span>'}
// zoomed out under 60 %: the step line and the helpers' tags go, number · title · state grow, in the same boxes
var FAR=function(){};
(function(){var z=$("ozs");if(!z)return;FAR=chk;function chk(){var m=/scale\(([\d.]+)\)/.exec(z.style.transform||""),v=m?+m[1]:1;document.documentElement.classList.toggle("far",v<0.6&&!dim3())}
  new MutationObserver(chk).observe(z,{attributes:true,attributeFilter:["style"]});chk()})();
// the rows under the first one hang from the same bar, down a line left of the cards
function treeMore(f){var ds=[].slice.call(document.querySelectorAll("#team .seat,#team .kids.own")).filter(function(e){return e.offsetParent});if(!ds.length)return "";
  function box(el){var p=off(el,f);return {x:p.x+el.offsetWidth/2,l:p.x,top:p.y}}
  var bx=ds.map(box),top=Math.min.apply(null,bx.map(function(x){return x.top})),more=bx.filter(function(x){return x.top>top+4});if(!more.length)return "";
  var lead=document.querySelector("#leadzone .seat");if(!lead||!lead.offsetParent)return "";var lb=off(lead,f).y+lead.offsetHeight+28,gx=Math.min.apply(null,bx.map(function(x){return x.l}))-12,d="";
  var rows={};more.forEach(function(x){(rows[x.top]=rows[x.top]||[]).push(x)});
  var tops=Object.keys(rows).map(Number).sort(function(a,b){return a-b});
  d+="M"+gx+" "+lb+"V"+(tops[tops.length-1]-28);
  tops.forEach(function(y){var r=rows[y],xs=r.map(function(x){return x.x});d+="M"+gx+" "+(y-28)+"H"+Math.max.apply(null,xs);r.forEach(function(x){d+="M"+x.x+" "+(y-28)+"V"+y})});
  // the side line meets the bar under the lead
  var first=bx.filter(function(x){return x.top<top+4});d+="M"+gx+" "+lb+"H"+Math.min.apply(null,first.map(function(x){return x.x}));
  return '<path d="'+d+'" fill="none" stroke="var(--ds-color-border-strong)" stroke-width="1.25"/>'}

/* ---------- drawing again: only what changed, and nothing while out of sight ----------
   A box whose HTML is the same is left alone, so its penguins keep moving and nothing is laid out again. While the tab
   is hidden, or the board shows another tab (index.html posts {board:"shown"}), nothing is drawn and the pictures stop;
   the first look after that draws once. */
// cut shapes get a name of their own in each place: a name shared with a hidden igloo cuts nothing
var OWNID=0;
function ownIds(h){var n=++OWNID;return h.replace(/(<clipPath id="|url\(#)([^")]+)/g,"$1$2-"+n)}
function setHtml(el,h){if(el&&el._h!==h){el._h=h;el.innerHTML=ownIds(h)}}
function patch(box,list){var old={},prev=null;[].forEach.call(box.children,function(c){old[c.dataset.k]=c});
  list.forEach(function(p){var c=old[p.k];delete old[p.k];
    if(!c||c._h!==p.h||c._s!==p.style||c.className!==p.cls){var n=document.createElement("div");n.className=p.cls;n.dataset.k=p.k;n.setAttribute("style",p.style);n.innerHTML=ownIds(p.h);n._h=p.h;n._s=p.style;if(c)box.replaceChild(n,c);c=n}
    var want=prev?prev.nextSibling:box.firstChild;if(c!==want)box.insertBefore(c,want);prev=c});
  Object.keys(old).forEach(function(k){old[k].remove()})}
var SHOWN=true,DIRTY=0;
function away(){return document.hidden||!SHOWN}
function look(){document.documentElement.classList.toggle("away",away());if(!away()&&DIRTY&&D)render()}
document.addEventListener("visibilitychange",look);
addEventListener("message",function(e){if(e.origin!==location.origin||!e.data||e.data.board!=="shown")return;SHOWN=!!e.data.on;look()});

/* ---------- data ---------- */
// what the lead is doing right now (server GET /lead-live); empty when the transcript is not set or not readable
var LIVE=null;
function liveNow(){return !DEMO&&LIVE&&LIVE.ok&&!LIVE.done?String(LIVE.now||"작업 중").slice(0,80):""}
// the helpers inside a session (the lead's by default; a worker's from its /worker-live record): running ones and, for
// 10 minutes after, the ones that are done
// of: whose helpers, "lead" or the worker's dispatch (GET /helper-log asks with it)
function helpers(L,of){L=L===undefined?LIVE:L;return DEMO||!L?[]:(L.subagents||[]).filter(function(a){return a.run||a.ago<600}).map(function(a){
  return {t:String(a.desc||"이름 없는 일"),run:!!a.run,st:a.run?"run":a.state==="stopped"?"stopped":"done",id:a.id||"",of:of||"lead",now:a.run?String(a.now||""):"",sec:a.sec||0,on:a.on||0}})}
// commands a session left running (a server, a wait for a check): machines, not penguins; nobody thinks in them
function machines(L){L=L===undefined?LIVE:L;return DEMO||!L?[]:(L.machines||[]).map(function(a){return {t:String(a.desc||"명령 실행"),min:Math.floor((a.ago||0)/60)}})}
// every 3 seconds while an answer is being written, every 12 otherwise (helpers go on after the lead's answer)
var LTICK=0;
function pollLive(){if(DEMO||document.hidden)return;var um=leadMail(/^사용자 → 팀장/),lm=leadMail();if(LIVE&&!(um&&(!lm||um.m.at>lm.m.at))&&++LTICK%4)return;
  getJSON("lead-live").then(function(j){var sig=function(){return liveNow()+"|"+JSON.stringify([helpers(),machines()])},a=sig();LIVE=j;if(sig()!==a&&D)render()})}
setInterval(pollLive,3000);
// each working member's session the same way (GET /worker-live?d=<dispatch>): the desk shows what it is doing now
var WKL={},WTICK=0;
function deskDisp(d){if(!d.it)return d.disp?[d.disp]:[];var ids=BoardKinds.workersOf(d.it).slice();
  ((LV&&LV.workers)||[]).forEach(function(w){if(w.dispatch&&ids.indexOf(w.dispatch)<0&&cardOfWorker(w)===d.it)ids.push(w.dispatch)});return ids}
function wkNow(d){if(DEMO)return "";var ds=deskDisp(d);for(var i=0;i<ds.length;i++){var L=WKL[ds[i]];if(L&&L.ok&&!L.done){var n=String(L.now||"작업 중");
  // a command without a description says nothing, and the desk already shows the card's own line
  return (n==="명령 실행"||n==="작업 중")&&d.it&&d.it.short?"":n.slice(0,60)}}return ""}
function pollWorkers(){if(DEMO||document.hidden||!LV)return;WTICK++;
  // a member whose turn ended can still wait for its helpers: asked too, seldom (every 30 seconds; 12 while one runs)
  var here=(LV.workers||[]).filter(function(w){return w.dispatch&&!(w.idle&&w.finished)}),
    ask=here.filter(function(w){var L=WKL[w.dispatch];return !w.idle||!L||!(WTICK%10)||!(WTICK%4)&&helpers(L).some(function(h){return h.run})}).map(function(w){return w.dispatch}),
    live=here.map(function(w){return w.dispatch});
  Object.keys(WKL).forEach(function(k){if(live.indexOf(k)<0)delete WKL[k]});
  ask.forEach(function(k){getJSON("worker-live?d="+encodeURIComponent(k)+"&").then(function(j){var sig=function(v){return JSON.stringify(v&&[v.ok,v.done,v.now,v.plan,helpers(v),machines(v)])},a=sig(WKL[k]);WKL[k]=j||{};
    if(sig(j)!==a&&D)render()})})}
setInterval(pollWorkers,3000);
function getJSON(u){return fetch(u+"?"+Date.now()).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
// read once: art/local (this computer's own pictures, never committed) first, then the penguins in art/penguin;
// ?art=0 leaves the rooms without penguins (the igloos, desks and screens stay)
function artFrom(dir){return getJSON(dir+"manifest.json").then(function(m){return m&&(m.workers||m.boss||m.lead)?Object.assign({base:dir},m):null})}
var NOART=/[?&]art=0\b/.test(location.search);
// penguin art: fetched again on each load() until it arrives (a server restart during the first fetch left the office without penguins for good)
function artTry(){return NOART||ART?Promise.resolve():artFrom("art/local/").then(function(m){return m||artFrom("art/penguin/")}).then(function(m){if(m){ART=m;if(m.rig)BoardPlay.load(m.base)}},function(){})}
var ARTP=artTry();
function load(){return Promise.all([getJSON("status.json"),getJSON("live.json"),getJSON("feed.json"),BoardKinds.load(),getJSON("outputs.json"),artTry(),BoardOpened.load(),BoardPages.load()]).then(function(x){if(!x[0])return;D=x[0];BoardKinds.settle(D.items,x[2]);TOPICS=(D.items||[]).filter(BoardKinds.topic);D.items=(D.items||[]).filter(function(it){return !BoardKinds.topic(it)});LV=x[1]||{};FD=x[2]||{};OUT=x[4]||{};render();checkMail();checkOutputs()})}
function demo(kind){var T=Date.now(),iso=function(m){var d=new Date(T-m*6e4);return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,19)};
  if(kind==="empty"){D={items:[]};LV={workers:[],prs:[]};FD={};render();checkMail();return}
  var titles=["주문 표: 열 고정 단추","분류 트리: 끌어 놓기로 옮기기","상품 일괄 등록 엑셀 받기","영수증 미리보기 글꼴","장바구니 저장 오류","쿠폰 날짜 검사","배송지 자동 채우기","주문 이력 검색 속도","요금제 비교 화면","회원 목록 정렬","등급 코드 이름 바꾸기","검색: 추천어 채우기","권한 없는 화면 안내","비밀번호 바뀜 알림 메일","송장 인쇄 쪽 나눔"];
  var ph=["조사","고치기","검사"],it=[],prs=[];
  titles.forEach(function(t,i){var no=101+i,st=i>=13?"todo":i%5===3?"ready":"run";var o={no:no,title:t,state:st,phase:ph[i%3],short:"팀원이 "+ph[i%3]+" 중 · 고친 뒤 develop PR",dispatch:["d"+no]};
    if(i===2)o.decide="기존 엑셀 양식을 그대로 받을지, 새 양식만 받을지";if(i===8)o.decide="비교 화면을 두 칸으로 볼지 한 칸 겹쳐 볼지";
    if(i%4===1&&st!=="todo"){o.pr=[2900+i];prs.push({id:2900+i,check:i===5?"검사 실패":i===9?"검사 통과":"검사 중",dest:"develop"})}
    it.push(o)});
  ["주문 한 바퀴 써 보기","스테이징 배포 승인","새 앱 판 설치 확인","반품 사유 목록 고르기","환불 정책 정하기","표 색 정하기"].forEach(function(t,i){it.push({no:120+i,title:t,state:i%2?"user":"wait",decide:i%2?"":"추천: 안 A"})});
  D={items:it};LV={workers:it.filter(function(x){return x.state==="run"}).map(function(x,i){return {title:x.title,dispatch:"d"+x.no,idle:i===4}}),prs:prs};
  FD={};it.slice(0,13).forEach(function(x,i){FD[x.no]=[{id:"m"+x.no+"a",at:iso(90-i*5),dir:"팀장 → 팀원",kind:"지시",subject:x.title+" 시작하세요"},{id:"m"+x.no+"b",at:iso(40-i*2),dir:"팀원 → 팀장",kind:"소식",subject:"원인을 찾았습니다. 고치는 중입니다"}]});
  render();checkMail();
  var n=0;setInterval(function(){var x=it[n%13],up=n%2===0;n++;FD[x.no].push({id:"live"+n,at:iso(0),dir:up?"팀원 → 팀장":"팀장 → 팀원",kind:"소식",subject:up?"검사 통과했습니다":"다음 단계로 넘어가세요"});render();checkMail()},4000)}
if(DEMO)Promise.all([BoardKinds.load(),ARTP]).then(function(){demo(DEMO)});
// inside the board page (embed) that page says when to read, so its sound comes with this picture and not before it
else{setInterval(load,30000);load();window.boardLoad=load;if(parent===window||!/[?&]embed=1\b/.test(location.search))try{new EventSource("events").onmessage=load}catch(e){}}
// for the 3D view (3d/office3d.js): the same data and the same ways to open a talk
window.BoardOffice={sessionOf:sessionOf,selKey:function(){return SELNO},ready:function(){return !!D},desks:desks,seats:seats,seatLive:seatLive,memberOf:memberOf,clean:clean,rooms:rooms,homeRooms:function(){return homeRooms()},igRooms:igRooms,igMgr:function(){return igMgr(igOpenKey())},igOpen:igOpenKey,inIg:inIg,igloos:function(){return IGLIST},isles:function(){return ISLIST},igEnter:igEnter,igLeave:igLeave,
  igFocus:function(){if(!IGLATER||!OC)return;IGLATER=0;var e=OPENIG?igEl(OPENIG):null,box=e&&e.querySelector(".igin");if(box)OC.show(box,false);else if(rooms().length)OC.fit(true,false)},onFor:onFor,homeProject:homeProject,roomLabel:roomLabel,mine:mine,pages:dpages,outs:outs,READ:READ,
  helpers:function(){return helpers()},machines:function(){return machines()},live:function(){return LV||{}},lead:function(){return LEADS},leadSel:leadSel,bossOn:bossOn,cabOn:cabOn,cabinetOn:cabinetOn,stageOn:stageOn,away:away,openPanel:openPanel,
  // the seat of one person as the 2D office draws it: the 3D hover card is made of its words and buttons
  seatHtml:function(t,x){var z={lead:"leadzone",boss:"entry",cab:"cabzone"}[t],mg=t==="lead"&&igMgr(igOpenKey());if(mg)return mgrSeat(mg);return z?($(z)._h||"")+(t==="lead"?kids(helpers(),ART&&ART.lead):""):x.room?roomCard(x.room):x.jobs?workerSeat(x):cardSeat(x.one)},
  // what someone is doing now, in the words of the 2D card (its own title when there is nothing to say yet)
  now:function(d){return wkNow(d)||merged(d.it&&d.it.short?clean(d.it.short):"").text},seatLine:seatLine,hide:function(no){setHidden(no,true)},guests:function(x){return x.room?guestsOf(x.room,sessionOf(x.room)):guestsOf(roomOfSeat(x))},leadGuests:function(){return guestsOf(leadRoom())},stemOf:stemOf,roomTip:roomTip,sessWord:sessWord,
  waits:function(){return D?BoardDeps.pairs(items(),D.items||[]):[]},opened:function(){return PANEL},base:function(){return ART&&ART.base},repaint:function(){if(D)render()}};
})();

// inside the full board (index.html 「사무실」 보기): no own header
if(/[?&]embed=1/.test(location.search)){var _h=document.querySelector("header.top");if(_h)_h.style.display="none";document.documentElement.classList.add("embed")}

// result links open in the board's modal (index.html boardView) when the office sits inside the board; outside pages
// (claude.ai and other http addresses) and Cmd/Ctrl/Shift clicks keep the browser's own new tab (user 12-22)
document.addEventListener("click",function(e){if(parent===window||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  var a=e.target.closest("a.out");if(!a)return;var h=a.getAttribute("data-out")||a.getAttribute("href")||"";if(!h||/^https?:/i.test(h))return;
  e.preventDefault();try{parent.postMessage({board:"view",href:h,label:(a.getAttribute("aria-label")||a.textContent||"").trim(),no:+a.dataset.no||0},location.origin)}catch(x){}});
