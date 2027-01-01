// The chat panel, on the right or the left (the head's button, kept in chatSide) (the board's main place to talk), in the 폴라 chat look. index.html loads it unless ?chat=1.
// Reads the board's globals (last, FEED) and takes over say()/sayTarget(), so the board's decision buttons and
// 「이 일에 말하기」 land here. Sending is POST /say (with cid · imgs), pictures go first to POST /upload.
(function(){
var DEMO=/[?&]demo=many\b/.test(location.search);
var K=DEMO?"demo-":"";
var LS=function(k,d){try{var v=JSON.parse(localStorage.getItem(K+k));return v==null?d:v}catch(e){return d}};
var SV=function(k,v){try{localStorage.setItem(K+k,JSON.stringify(v))}catch(e){}};
var OPEN=LS("chatOpen",true),CONV=LS("chatConv",0),MODE=LS("chatMode","conv"),SEEN=LS("chatSeen",null),DONE=LS("chatChips",{}),FILT=LS("chatFilt","");
var PEND=[],PICS=[],EXP={},MAILX={},MIDX={},DRAFT={},RDRAFT={},lastSig="",lastCount={},demoFeed=null;
function $(id){return document.getElementById(id)}
function e(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function pad(n){return ("0"+n).slice(-2)}
function hhmm(x){var d=new Date(x);return pad(d.getHours())+":"+pad(d.getMinutes())}
function day(x){var d=new Date(x);return d.getFullYear()+"-"+d.getMonth()+"-"+d.getDate()}
function dayName(x){var d=new Date(x),t=new Date();t.setHours(0,0,0,0);var dd=new Date(d);dd.setHours(0,0,0,0);var n=Math.round((t-dd)/864e5);
  return n===0?"오늘":n===1?"어제":(d.getMonth()+1)+"월 "+d.getDate()+"일 ("+"일월화수목금토"[d.getDay()]+")"}
function whenShort(x){var d=new Date(x),t=new Date();return day(x)===day(t)?hhmm(x):(d.getMonth()+1)+"/"+d.getDate()}
function localIso(){var d=new Date();return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes())+":"+pad(d.getSeconds())}
function who(x){return x._t||x._g?"sys":/^사용자/.test(x.dir)?"me":/^(팀장|팀원) → 사용자$/.test(x.dir)?"lead":"mail"}
// an answer by the card's worker (reply.sh … --as <name>): drawn like the lead's answer, named and faced as that worker
function byWorker(x){return /^팀원 → 사용자$/.test(x.dir||"")}
// where a word typed in this room goes: the card's newest live worker (orca mode; the server picks the same one), else the lead
function roomWorker(no){if(DEMO||!no||topicNo(no)||!window.LIVE||window.LIVE.agents!=="orca")return null;var it=item(no);if(!it)return null;
  var ds=[].concat(it.dispatch||[]),live=(window.LIVE.workers||[]).filter(function(w){return !w.finished}).map(function(w){return w.dispatch});
  for(var i=ds.length-1;i>=0;i--)if(live.indexOf(ds[i])>=0)return {d:ds[i],name:no+"번 팀원"};return null}
function feed(){return DEMO?demoFeed:(window.FEED||{})}
function items(){return DEMO?DEMO_ITEMS:(window.last&&window.last.items)||[]}
function item(no){return items().concat(DEMO?[]:(window.AWAY||[]).concat(window.TOPICS||[])).filter(function(x){return x.no===no})[0]}
// a topic room (kinds.json "topic"): talk without a work card, named by its title only
function topicNo(no){var it=no&&item(no);return !!(it&&window.BoardKinds&&BoardKinds.topic(it))}
function topics(){return DEMO?DEMO_TOPICS:(window.TOPICS||[])}
function title(no){if(!no)return "전체";var it=item(no);return it?it.title:"지난 카드"}
function entries(no){return (feed()[String(no)]||[]).slice().sort(function(a,b){return a.at<b.at?-1:a.at>b.at?1:0})}
// what the server adds to a line that did not go, or that it could not check (review 207c): never part of the words
var FAILSUF=/ \((?:팀장 창에|팀원에게) (?:못 보냄|갔는지 모름)\)$/;
function plain(s){return String(s||"").replace(/[*`#>|]/g,"").replace(/\s+/g," ").replace(FAILSUF,"").trim()}
function unread(no){var s=(SEEN||{})[no]||"";return entries(no).filter(function(x){return x.at>s&&who(x)!=="me"}).length}

var md=BoardMd.md; // md.js (shared with doc.html)

// the whole talk: every card's words in one line of time, each one knowing its card (_no)
function allEntries(){var f=feed(),out=[];Object.keys(f).forEach(function(k){(f[k]||[]).forEach(function(x){var y={};for(var p in x)y[p]=x[p];y._no=+k||0;out.push(y)})});
  out.sort(function(a,b){return a.at<b.at?-1:a.at>b.at?1:0});return out}
// who said it: 나 · 팀장 · 팀원 (with the worker's folder when the board knows it)
function sender(x,no){var w=who(x);if(w==="me")return "나";if(w==="lead")return byWorker(x)?(no>0?no+"번 팀원":x.who||"팀원"):"팀장";var f=String(x.dir||"").split(" → ")[0];
  if(f==="팀원"){var it=item(no),n=x.disp&&!/^ctx_/.test(x.disp)?x.disp:it&&(it.workers||[])[0];return n?"팀원 "+n:"팀원"}return f||"팀원"}
function mailTo(x){var t=String(x.dir||"").split(" → ")[1];return t?"→ "+t:""}

/* 패널 뼈대: 머리 한 줄 · 내 차례 줄 · 카드 정보 · 대화 (또는 대화 목록 · 내 차례 목록) · 폴라 입력창 */
var IC=function(d,s){return '<svg width="'+(s||16)+'" height="'+(s||16)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+"</svg>"};
var ICON={back:IC('<path d="M15 6l-6 6 6 6"/>'),x:IC('<path d="M6 6l12 12M18 6L6 18"/>'),right:IC('<path d="M9 6l6 6-6 6"/>'),plus:IC('<path d="M12 5v14M5 12h14"/>'),
  up:IC('<path d="M12 19V5M6 11l6-6 6 6"/>'),down:IC('<path d="M12 5v14M6 13l6 6 6-6"/>'),ok:IC('<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>'),
  toLeft:IC('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15M17 12h-4M14.5 9.5L12.5 12l2 2.5"/>'),toRight:IC('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15M7 12h4M9.5 9.5l2 2.5-2 2.5"/>'),list:IC('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),clock:IC('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',14)};
var root=document.createElement("aside");root.className="chat";root.setAttribute("aria-label","팀장과 대화");
root.innerHTML='<button type="button" class="chat-tab" id="chTab" aria-controls="chPanel" aria-expanded="false">대화<span class="cnt" id="chTabN" hidden></span></button>'+
 '<div class="chat-panel" id="chPanel">'+
  '<div class="chat-head" id="chHead"><button type="button" class="cb ghost back" id="chBack">'+ICON.back+'<span id="chBackT">전체</span></button>'+
   '<div class="ttl" id="chTitle"></div>'+
   '<button type="button" class="cb ghost" id="chListBtn" title="카드마다 나눈 대화 목록">대화 목록<span class="c" id="chBackN" hidden></span></button>'+
   '<button type="button" class="ib" id="chSide"></button>'+
   '<button type="button" class="ib" id="chFold" aria-label="대화창 접기" title="대화창 접기">'+ICON.x+'</button>'+
   '<div class="rm" id="chRoom" hidden></div></div>'+
  '<button type="button" class="chat-mine" id="chMine" hidden></button>'+
  '<div class="chat-find" id="chFind" hidden><input type="search" id="chQ" placeholder="말 · 답 찾기" aria-label="대화에서 찾기" autocomplete="off"><button type="button" class="cb out sm" id="chDecided" aria-pressed="false">정한 것</button></div>'+
  '<ul class="chat-list" id="chList" aria-label="대화 목록" hidden></ul>'+
  '<div class="chat-mlist" id="chMineList" aria-label="결정함" hidden></div>'+
  '<div class="chat-conv" id="chConv">'+
   '<div class="chat-filt" id="chFilt" role="toolbar" aria-label="꼬리표로 거르기" hidden></div>'+
   '<section class="chat-card" id="chCard" aria-label="카드 요약" hidden></section>'+
   '<div class="chat-log" id="chLog" role="log" aria-live="polite" aria-label="대화 내용" tabindex="0"></div>'+
   '<button type="button" class="newmsg" id="chNew" hidden>새 메시지'+ICON.down+'</button>'+
   '<section class="chat-ask" id="chAsk" aria-label="정할 것" hidden></section>'+
   '<div class="chat-compose" id="chCompose"><div class="chat-sugg" id="chSugg" hidden></div><div class="box"><div class="chat-reply" id="chReply" hidden></div>'+
    '<div class="chat-pics" id="chPics"></div>'+
    '<textarea id="chText" rows="2" aria-label="팀장에게 보낼 말" placeholder="팀장에게 보낼 말을 쓰세요"></textarea>'+
    '<div class="row"><button type="button" class="rb" id="chAttach" aria-label="그림 · HTML 넣기 (붙여넣기 · 끌어 놓기도 됩니다)" title="그림 · HTML 넣기 (붙여넣기 · 끌어 놓기도 됩니다)">'+ICON.plus+'</button>'+
     '<span class="to" id="chTo"></span>'+
     '<button type="button" class="rb send" id="chSend" disabled aria-label="보내기" title="Enter 보내기 · Shift+Enter 줄 바꿈">'+ICON.up+'</button></div></div>'+
    '<input type="file" id="chFile" accept="image/png,image/jpeg,image/webp,text/html,.html,.htm" multiple hidden>'+
    '<div class="chat-hint" id="chHint" aria-live="polite">Enter 보내기 · Shift+Enter 줄 바꿈 · 파일은 붙여넣기 · 끌어 놓기도 됩니다</div>'+
   '</div></div></div>';
document.body.appendChild(root);document.body.classList.add("chat2");
var LOG=$("chLog"),TA=$("chText"),HINT=$("chHint");
// the same blue diamond the office puts above the penguin of this talk (3d/office3d.css .t3.sel::before)
var DIA='<svg class="dia" width="10" height="16" viewBox="0 0 26 40" aria-hidden="true"><polygon points="13,0 26,16 13,40 0,16" fill="#3b82f6" stroke="#1d4fc4" stroke-width="1.5"/><polygon points="13,0 26,16 13,18" fill="#93c5fd"/></svg>';
var HINT0=HINT.textContent;
var INFO=false,ASK=false,CARDNO=null; // what is open under the card line (자세히 or 정할 것, one at a time); another card starts folded

// the office marks the penguin of the talk on screen: none while the panel is folded or shows a list
window.chatTalkOpen=function(){return !!OPEN&&MODE==="conv"};
// the 결정함 is on screen: the office marks the 사장 (its desk or tag) with the same diamond
window.chatMineOpen=function(){return !!OPEN&&MODE==="mine"};
function setOpen(v){OPEN=v;SV("chatOpen",v);document.body.classList.toggle("chat-open",v);$("chTab").setAttribute("aria-expanded",v);if(window.boardSelect)window.boardSelect(CONV);
  setTimeout(function(){dispatchEvent(new Event("resize"))},0);if(v){draw(true);markSeen()}}
// which side the panel stands on
var LEFT=LS("chatSide","right")==="left";
function setSide(left,save){LEFT=left;if(save)SV("chatSide",left?"left":"right");document.body.classList.toggle("chat-left",left);
  var b=$("chSide"),t=left?"오른쪽으로 옮기기":"왼쪽으로 옮기기";b.innerHTML=left?ICON.toRight:ICON.toLeft;b.title=t;b.setAttribute("aria-label","대화창 "+t);dispatchEvent(new Event("resize"))}
$("chSide").addEventListener("click",function(){setSide(!LEFT,true)});setSide(LEFT,false);
function setMode(m){MODE=m;SV("chatMode",m);$("chList").hidden=m!=="list";$("chFind").hidden=m!=="list";$("chMineList").hidden=m!=="mine";$("chConv").hidden=m!=="conv";if(window.boardSelect)window.boardSelect(CONV);draw(true)}
var MARK={},JUMP=false; // MARK[no]: what was read when the room was opened; the 「여기부터 새 말」 line sits after it
// a room keeps what was being written in it and the question it answers (review 207b #2: back in the room, the words were plain words to its worker)
function pick(no,focus){no=isSess(no)?no:+no||0;if(CONV!==no){DRAFT[CONV]=TA.value;RDRAFT[CONV]=REPLY;TA.value=DRAFT[no]||"";REPLY=RDRAFT[no]||null;delete RDRAFT[no];drawReply();grow();CONV=no;SV("chatConv",no);lastSig="";MARK[no]=(SEEN||{})[no]||"";JUMP=true}
  if(window.boardSelect)window.boardSelect(no);
  if(MODE!=="conv")setMode("conv");else draw(true);toBottom(true);jumpNew();markSeen();pollLog();sessPoll();if(focus){if(!OPEN)setOpen(true);TA.focus()}}

/* 내 차례: 결정 · 직접 할 일, 가장 먼저 볼 것부터 (BoardFirst, 현황판의 「내 차례」 목록이 하던 일) */
function held(it){return it.state!=="done"&&!it.answered&&(it.state==="wait"||it.state==="user"||!!it.decide)}
function since(it){return Date.parse(it.since||it.added||"")||0}
// a topic room's questions count too (review 207): they show in its room, the 결정함 and 전체
function mine(){var all=items().concat(topics().filter(function(t){return BoardKinds.askCount(t)>0}));return all.filter(held).sort(window.BoardFirst?BoardFirst(all):function(a,b){return since(a)-since(b)||a.no-b.no})}
function waited(it){var x=since(it);if(!x)return "";var a=new Date(x),b=new Date();a.setHours(0,0,0,0);b.setHours(0,0,0,0);var d=Math.round((b-a)/864e5);return d<=0?"오늘":d+"일째"}
function heldWord(it){return BoardKinds.askCount(it)?"정할 것":"직접 할 일"}
function clean(s){return String(s||"").replace(/\bctx_[0-9a-f]+\b/g,"").replace(/\b[0-9a-f]{7,40}\b/g,"").replace(/[ \t]{2,}/g," ").trim()}
// 정할 것: one part for the 결정함 (사장 책상) and the card room head. The question in one line; one button per choice
// (a small picture when the lead gave one, 추천 marked) that sends the pick at once; the reasons (why),
// shown whole, nothing cut (user 12-22); 비교 보기 opens the card's comparison page in the board's modal; 「A로 정하기」 picks the
// recommended choice; a one-line box says something else. Every answer here goes to the 팀장, who wrote the question,
// whatever room it is pressed in, and names the card and the choice (「112번: 결정 A(할 일 먼저)」).
function anOf(v){return (/^([A-Z]|\d+)$/.test(v)?"안 ":"")+v} // 「안 A」 but 「중간」: 「안 중간」 would read as "not"
function ro(w){var k=w.charCodeAt(w.length-1),t=k>=0xAC00&&k<=0xD7A3?(k-0xAC00)%28:/[036]$/.test(w)?1:0;return t&&t!==8?"으로":"로"} // 중간으로 · 주황으로 · B로
// 정할 것, one form in one place (user 12-31): every question the lead asks is on its card ("asks", kinds.js), several to a
// card. The room shows its card's questions in a tray right above the box one writes in; 전체 and the 결정함 show every
// card's. A question: its words (never cut) · one button per choice that names it (a picture above when the lead gave
// one; two or more pictures open side by side) · the reasons · 보류 · 답 쓰기 (the box below then answers this question) ·
// the recommended choice as the one main button. A press is held for a few seconds with 되돌리기 before it goes to the
// lead, who wrote the question, from whatever room it is pressed in.
var HOLD={},HOLD_MS=5000,SENT={},REPLY=null,ASKFOLD=LS("chatAskFold",false);
// SENT[k]: the words of the question an answer just went for: that question hides until the feed settles it, a new one
// in the same place shows at once (review 207 #3). STALE[k]: an answer that did not go ({word, q, why}), shown on its
// question until it is pressed again or closed (review 207 #2 · #8), kept in localStorage for a day.
// GOING[k]: the cid of another page's answer to it still on its way (409 going): if that one fails, the question shows again.
var STALE=LS("chatStale",{}),GOING={};
function akey(no,id){return no+"|"+id}
function sentFor(no,q){var k=akey(no,q.id);if(SENT[k]!==q.q)return false;
  if(GOING[k]&&entries(no).some(function(y){return y.cid===GOING[k]&&y.fail})){delete SENT[k];delete GOING[k];return false}return true}
function staleSave(){var o={};Object.keys(STALE).forEach(function(k){if(Date.now()-STALE[k].at<864e5)o[k]=STALE[k]});STALE=o;SV("chatStale",o)}
function staleSet(k,word,q,why){STALE[k]={word:word,q:q,why:why,at:Date.now()};staleSave()}
function askOf(no,id){var it=item(+no);return it&&(it.asks||[]).filter(function(q){return q.id===id})[0]||null}
function askParts(q){var c=window.BoardKinds&&BoardKinds.choicesOf?BoardKinds.choicesOf(q):null,d=clean(q.q);
  if(c)return {c:c,q:c.own?d:(c.title?c.title+": ":"")+(c.more&&!c.title?d.split("?")[0]+"?":"어느 안으로 할까요?"),rec:""};
  var m=/[(\s,·]*추천\s*[:：]?\s*([^)/?]+?)\s*[)]?\s*$/.exec(d)||/추천\s*[:：]\s*([^/?.]+)/.exec(d);
  return {c:null,q:m?d.replace(m[0],"").replace(/[\s,·(]+$/,""):d,rec:m?m[1].trim():""}}
// the open questions in view: this card's in its room, every card's (in the 결정함 order) in 전체
function viewAsks(){var its=CONV?[item(CONV)].filter(Boolean):mine(),out=[];
  its.forEach(function(it){if(BoardKinds.askCount(it))(it.asks||[]).forEach(function(q){if(!sentFor(it.no,q))out.push({it:it,q:q})})});return out}
function holdLeft(h){return Math.max(1,Math.ceil((h.until-Date.now())/1000))}
function askHtml(it,q,showCard){var no=it.no,k=akey(no,q.id),p=askParts(q),c=p.c,r=c?c.opts.filter(function(o){return o.rec})[0]:null,h=HOLD[k];
  var out='<div class="dz" data-dz="'+e(k)+'" data-q="'+e(q.q)+'">'+(showCard?'<button type="button" class="dzcard" data-conv="'+no+'">'+(topicNo(no)?'<b>주제</b>':'<b>'+no+'</b>')+'<span>'+e(clean(it.title))+'</span></button>':'')+'<div class="dq">'+e(p.q)+'</div>';
  var st=STALE[k];if(st&&!h)out+='<div class="dzstale" role="status"><span>'+e(staleWords(st,q))+'</span><button type="button" class="x" data-unstale="'+e(k)+'" aria-label="이 알림 닫기">×</button></div>';
  if(h)return out+'<div class="dzhold" role="status"><span class="t"><b>'+e(h.word)+'</b> '+e(holdLeft(h))+'초 뒤 보냄</span><button type="button" class="cb out sm" data-undo="'+e(k)+'">되돌리기</button><i class="bar" style="animation-duration:'+Math.max(0,h.until-Date.now())+'ms"></i></div></div>';
  if(c){var pics=c.opts.filter(function(o){return o.img}).length;
    out+='<div class="dzo'+(pics?" pics":"")+'" role="group" aria-label="'+e(p.q)+'">'+c.opts.map(function(o){
      return '<div class="dzc'+(o.rec?" rec":"")+'">'+(o.img?'<button type="button" class="dzt" data-side="'+e(k)+'" data-at="'+e(o.v)+'" title="'+e(anOf(o.v)+(o.label?" · "+o.label:"")+" 크게 보기")+'"><img src="'+e(BoardKinds.link(o.img))+'" alt="'+e(anOf(o.v)+" 그림")+'" loading="lazy">'+(o.rec?'<span class="bdg sm rec">추천</span>':'')+'</button>':'')+
        '<button type="button" class="dzb" data-pick="'+e(o.v)+'" data-k="'+e(k)+'" aria-label="'+e(anOf(o.v)+(o.label?" "+o.label:"")+(o.rec?" · 추천":"")+ro(o.label||o.v)+" 정하기")+'"><b>'+e(o.v)+'</b><span class="l">'+e(o.label)+'</span>'+(o.rec&&!o.img?'<span class="bdg sm rec">추천</span>':'')+'</button>'+
        (o.href?'<a class="lnk2" href="'+e(BoardKinds.link(o.href))+'" target="_blank" rel="noopener" data-view>보기</a>':'')+'</div>'}).join("")+'</div>';
    if(pics>1)out+='<button type="button" class="lnk2 dzside" data-side="'+e(k)+'">그림 나란히 크게 보기</button>';
    if(c.more)out+='<div class="pm">그리고: '+e(c.more)+'</div>'}
  else if(p.rec)out+='<div class="drec"><span class="bdg">추천</span>'+e(p.rec)+'</div>';
  var why=String(q.why||"").trim();
  if(why)out+='<div class="dzw"><span class="st">근거</span><div class="wt">'+why.split(/\n+/).map(e).join("<br>")+'</div></div>';
  var main=r?'<button type="button" class="cb pri sm" data-pick="'+e(r.v)+'" data-k="'+e(k)+'">'+e(r.v)+ro(r.v)+' 정하기</button>':
    !c&&p.rec?'<button type="button" class="cb pri sm" data-pact="추천대로 해" data-k="'+e(k)+'">추천대로 해</button>':'';
  var cmp=q.compare||(q.id===""&&it.compare)||"";
  return out+'<div class="dacts acts">'+(cmp?'<a class="cb out sm" href="'+e(BoardKinds.link(cmp))+'" target="_blank" rel="noopener" data-view>비교 보기</a>':'')+'<span class="sp"></span>'+
    '<button type="button" class="lnk2" data-pact="보류" data-k="'+e(k)+'">보류</button><button type="button" class="cb ghost sm" data-reply="'+e(k)+'">답 쓰기</button>'+main+'</div></div>'}
function staleWords(st,q){return st.q!==q.q?"보내지 않은 답: "+st.word+". 그 뒤 질문이 바뀌었습니다. 새 질문을 보고 고르세요.":
  st.why==="old"?"보내지 않은 답: "+st.word+". 누른 뒤 창이 꺼졌고 1분이 넘었습니다. 그대로면 다시 누르세요.":
  "보내지 못한 답: "+st.word+". 창을 닫을 때 팀장에게 가지 않았습니다. 다시 누르세요."}
// press → held (a bar runs out) → sent; 되돌리기 takes it back before it goes. The held words name the choice.
// seen: the question's words where it was pressed (its drawn block, the pictures window as it opened); changed since, nothing
// is held and the question says so (review 207b #3)
function holdPick(k,o,act,seen){var a=k.split("|"),no=+a[0],id=a.slice(1).join("|"),q=askOf(no,id);if(!q)return;var c=BoardKinds.choicesOf(q);
  var word=o?anOf(o.v)+(o.label?" · "+o.label:"")+ro(o.label||o.v)+" 정함":act==="보류"?"보류":"추천대로";
  if(seen!=null&&seen.replace(/\s+/g," ").trim()!==String(q.q).replace(/\s+/g," ").trim()){staleSet(k,word,seen,"changed");hint("질문이 바뀌어 답을 보내지 않았습니다. 새 질문을 보고 다시 고르세요.",true);draw();return}
  var p=o?{cid:cid(),no:no,text:"결정 "+o.v+(o.label?"("+o.label+")":""),act:o.v,answer:!(c&&c.more),to:"lead",pick:{v:o.v,label:o.label,rec:o.rec},ask:id,q:q.q,imgs:[]}:
    {cid:cid(),no:no,text:"",act:act,answer:act!=="보류",to:"lead",ask:id,q:q.q,imgs:[]};
  p.word=word;if(REPLY&&akey(REPLY.no,REPLY.id)===k&&!drafted())setReply(null); // a press answers it: the box below no longer does (review 207 #9); words in it keep the band (207b #2)
  if(STALE[k]){delete STALE[k];staleSave()}
  clearTimeout((HOLD[k]||{}).t);HOLD[k]={word:word,until:Date.now()+HOLD_MS,p:p};armHold(k);holdSave();draw()}
function armHold(k){var h=HOLD[k];h.t=setTimeout(function(){var h=HOLD[k];if(!h)return;delete HOLD[k];holdSave();if(h.p.act!=="보류")SENT[k]=h.p.q;send(h.p)},Math.max(0,h.until-Date.now()))}
function undoPick(k){var h=HOLD[k];if(h)clearTimeout(h.t);delete HOLD[k];holdSave();draw()}
// A held answer survives the page (user 12-31): closing or reloading sends it at once (keepalive). The next page cannot
// read that send's result, so it keeps the sent ones (chatGone) until the feed shows their cid: hidden meanwhile, shown
// as 「보내지 못한 답」 when a minute passes without it (review 207 #8). A page that dies without pagehide leaves its held
// answers; the next page goes on with one only when it was pressed less than a minute ago and its question still reads
// the same, else it shows it as 「보내지 않은 답」 to press again (review 207 #2). The server refuses an answer whose
// question changed in any case (409).
var TAB=Math.random().toString(36).slice(2,10); // each open page keeps its own held answers (two tabs never send one twice)
function holdSave(){var o={};Object.keys(HOLD).forEach(function(k){o[k]={word:HOLD[k].word,until:HOLD[k].until,p:HOLD[k].p}});
  try{if(Object.keys(o).length){localStorage.setItem("chatHold:"+TAB,JSON.stringify({beat:Date.now(),o:o}))}else localStorage.removeItem("chatHold:"+TAB)}catch(x){}}
setInterval(function(){if(Object.keys(HOLD).length)holdSave()},5000); // a heartbeat: another page takes over only a page that stopped beating
function goneGet(){try{return JSON.parse(localStorage.getItem("chatGone")||"{}")||{}}catch(x){return {}}}
function goneSet(g){try{if(Object.keys(g).length)localStorage.setItem("chatGone",JSON.stringify(g));else localStorage.removeItem("chatGone")}catch(x){}}
addEventListener("pagehide",function(){var ks=Object.keys(HOLD);if(!ks.length)return;var gone=goneGet();
  ks.forEach(function(k){var h=HOLD[k];clearTimeout(h.t);h.p.keep=true;post(h.p);gone[k]={at:Date.now(),cid:h.p.cid,q:h.p.q,word:h.word,hide:h.p.act!=="보류"}});HOLD={};holdSave();goneSet(gone)});
function holdResume(){var g=goneGet(),now=Date.now();
  Object.keys(g).forEach(function(k){var x=g[k],no=+k.split("|")[0],f=entries(no).filter(function(y){return y.cid===x.cid}),got=f.filter(function(y){return !y.fail})[0];
    if(got){delete g[k];return}                                     // it arrived: the feed settles the question
    if(!f.length&&now-x.at<60e3){if(x.hide)SENT[k]=x.q;return}     // not yet seen: hidden for a minute at most
    delete g[k];if(SENT[k]===x.q)delete SENT[k];staleSet(k,x.word,x.q,"lost")});
  goneSet(g);
  for(var i=localStorage.length-1;i>=0;i--){var key=localStorage.key(i);if(!/^chatHold:/.test(key||"")||key==="chatHold:"+TAB)continue;var v=null;try{v=JSON.parse(localStorage.getItem(key))}catch(x){}
    if(v&&now-(v.beat||0)<15e3)continue;localStorage.removeItem(key);Object.keys((v&&v.o)||{}).forEach(function(k){var h=v.o[k];if(HOLD[k]||!h||!h.p)return;
      var a=k.split("|"),q=askOf(a[0],a.slice(1).join("|")),fresh=now-(h.until-HOLD_MS)<60e3;
      if(fresh&&q&&q.q===h.p.q){HOLD[k]=h;armHold(k)}else if(q)staleSet(k,h.word,h.p.q,"old")})}
  holdSave()}
setInterval(function(){if(window.__holdResumed)holdResume()},10000);
// the tray above the box: this room's questions (every card's in 전체), folded to one line on a press
function drawAsk(){if(REPLY&&!REPLY.stale){var rq=askOf(REPLY.no,REPLY.id); // its question closed (review 207 #9): the band goes, unless words were written for it (207b #2)
    if(!rq||rq.q!==REPLY.q||sentFor(REPLY.no,rq)||!BoardKinds.askCount(item(REPLY.no))){if(drafted()){REPLY.stale=rq&&rq.q!==REPLY.q||!rq?"changed":"closed";drawReply()}else setReply(null)}}
  var el=$("chAsk"),xs=MODE==="conv"?viewAsks():[];el.hidden=!xs.length;if(!xs.length){if(el.innerHTML)el.innerHTML="";return}
  var cards=xs.map(function(x){return x.it.no}).filter(function(n,i,a){return a.indexOf(n)===i}).length;
  var h='<button type="button" class="ah" data-asktog aria-expanded="'+!ASKFOLD+'"><span class="bdg warn">정할 것 '+xs.length+'</span>'+(!CONV&&cards>1?'<span class="w">'+cards+'개 일</span>':'')+'<span class="sp"></span><span class="w">'+(ASKFOLD?"펴기":"접기")+'</span>'+CHEV(!ASKFOLD)+'</button>'+
    (ASKFOLD?'':'<div class="al">'+xs.map(function(x){return askHtml(x.it,x.q,!CONV)}).join("")+'</div>');
  if(el.innerHTML!==h){var y=(el.querySelector(".al")||{}).scrollTop||0;el.innerHTML=h;var l=el.querySelector(".al");if(l)l.scrollTop=y}}
setInterval(function(){if(Object.keys(HOLD).length)[].forEach.call(document.querySelectorAll(".dzhold .t"),function(t){var k=t.closest("[data-dz]").dataset.dz,h=HOLD[k];if(h)t.innerHTML="<b>"+e(h.word)+"</b> "+holdLeft(h)+"초 뒤 보냄"})},500);
// the box below answers one question: a band over it names the question (a press on 답 쓰기, or the suggestion when a
// short word in 전체 reads like a pick)
function setReply(k){if(!k){REPLY=null}else{var a=k.split("|"),q=askOf(a[0],a.slice(1).join("|"));REPLY=q?{no:+a[0],id:q.id,q:q.q}:null}drawReply();if(REPLY)TA.focus()}
// a band whose question changed, closed or was answered in another page (REPLY.stale) sends nothing: a press on a question's
// 답 쓰기 picks the question, × makes the words plain words (review 207b #2)
function drafted(){return !!(TA.value.trim()||PICS.length)}
function staleReply(r){return r.stale==="changed"?"답하던 질문이 바뀌었습니다. 새 질문의 「답 쓰기」를 누르거나, 그냥 말로 보내려면 ×를 누르세요.":
  r.stale==="other"?"다른 창에서 이 질문에 답했습니다. 이 글을 그냥 말로 보내려면 ×를 누르세요.":"답하던 질문이 닫혔습니다. 이 글을 그냥 말로 보내려면 ×를 누르세요."}
function drawReply(){var b=$("chReply");b.hidden=!REPLY;b.classList.toggle("stale",!!(REPLY&&REPLY.stale));
  b.innerHTML=REPLY?'<span class="rq"><span class="n">'+REPLY.no+'번 정할 것에 답</span>'+(REPLY.stale?'<span class="sw" role="status">'+e(staleReply(REPLY))+'</span>':'')+e(clean(REPLY.q))+'</span><button type="button" class="x" data-unreply aria-label="정할 것에 답하지 않고 그냥 보내기">×</button>':"";
  if(isSess(CONV))sessBox(sessInfo(CONV));else TA.placeholder=REPLY?"답을 쓰세요":TA.dataset.ph||TA.placeholder;canSend();suggest()}
function suggest(){var b=$("chSugg"),v=TA.value.trim(),hit=null;
  if(!REPLY&&v&&v.length<=15){var xs=viewAsks(),m=/^(?:안\s*)?([A-Za-z0-9]{1,3}|[가-힣]{1,6}?)\s*(?:으로|로|요|이요|으로 해|로 해|로 할게)?[.!]?$/.exec(v);
    if(m){var t=m[1].toUpperCase(),ok=xs.filter(function(x){var c=BoardKinds.choicesOf(x.q);return c&&c.opts.some(function(o){return String(o.v).toUpperCase()===t})});
      hit=ok.length?ok.slice(0,3):xs.length===1?xs:null}}
  // the questions a short word may answer (one or a few): a press makes the box answer that one
  b.hidden=!hit;b.innerHTML=hit?hit.map(function(h){return '<button type="button" class="sg" data-reply="'+e(akey(h.it.no,h.q.id))+'">'+e(h.it.no+"번 정할 것 「"+clean(h.q.q)+"」의 답으로 보내기")+'</button>'}).join(""):""}
// a redraw keeps what the person is typing in a decision's one-line box (and the cursor in it)
function keepTyping(el,html){el.innerHTML=html}
// the 결정함 (the 사장 desk opens it): what to choose first, each with the decision part, then the decision pages; the cards
// where the person does something themselves (state user, nothing to choose) under them. A choice made anywhere takes the card out.
function isAsk(it){return BoardKinds.askCount(it)>0}
function askSum(m){return m.reduce(function(n,it){return n+BoardKinds.askCount(it)},0)}
function pages(){return window.BoardPages?BoardPages.list():[]}
// a decision page not yet answered counts as one thing to choose (the 사장 counts it too)
function mineWord(m,pg){var a=askSum(m)+(pg||[]).length,u=m.filter(function(it){return !isAsk(it)}).length;return [a?"정할 것 "+a:"",u?"할 일 "+u:""].filter(Boolean).join(" · ")||"정할 것 없음"}
// the line under the head points to the 결정함 only where this room's own questions are not in view (no second copy)
// (in 전체 the tray holds every card's questions, so the line names only what the tray does not: things to do, a card
// waiting on the person without a written question, decision pages; review 207)
function drawMine(){var m=mine(),pg=pages(),s=$("chMine"),as=m.filter(isAsk),us=m.filter(function(it){return !isAsk(it)}),here=CONV&&item(CONV),
    rest=m.filter(function(it){return CONV?it.no!==CONV:!(it.asks||[]).length}),own=MODE==="conv"&&CONV&&here&&(here.asks||[]).length;
  s.hidden=!(rest.length||pg.length)||MODE==="mine"||own;
  if(rest.length||pg.length){var f=rest.filter(isAsk)[0]||rest[0];s.innerHTML='<span class="bdg warn">'+e((CONV?"다른 일 ":"")+mineWord(rest,pg))+'</span><span class="t">'+e(f?f.no+" "+clean(f.title):pg[0].title)+'</span><span class="w">'+e(f?waited(f):"결정 페이지")+'</span>'+ICON.right}
  s.setAttribute("aria-label","결정함 열기 · "+mineWord(m,pg));
  if(MODE!=="mine")return m.length+pg.length;
  var row=function(it){return '<div class="mrow"><button type="button" class="mt" data-conv="'+it.no+'">'+(topicNo(it.no)?'<span class="tp">주제</span>':'<span class="n">'+it.no+'</span>')+'<span class="tt">'+e(clean(it.title))+'</span><span class="w">'+e(waited(it))+'</span></button>'+
    ((it.asks||[]).length?'<div class="mq md">'+it.asks.filter(function(q){return !sentFor(it.no,q)}).map(function(q){return askHtml(it,q,false)}).join("")+'</div>':'<div class="mq"><span class="bdg warn">'+heldWord(it)+'</span>'+e(clean(it.short||""))+'</div>')+'</div>'};
  var prow=function(p){return '<div class="mrow"><a class="mt" href="'+e(BoardKinds.link(p.href))+'" target="_blank" rel="noopener"><span class="n">결정</span><span class="tt">'+e(p.title)+'</span><span class="w">결정 페이지</span></a></div>'};
  // opened from an igloo's 사장: the office sends what it counted (MSCOPE: card nos, page hrefs); those first, the rest folded
  var S=MSCOPE,inS=function(it){return !S||S.nos.indexOf(it.no)>=0},inP=function(p){return !S||S.pages.indexOf(p.href)>=0},
    aA=as.filter(inS),aU=us.filter(inS),aP=pg.filter(inP),oM=m.filter(function(it){return !inS(it)}),oP=pg.filter(function(p){return !inP(p)}),on=oM.length+oP.length;
  var n=askSum(aA)+aP.length,h=aA.length+aU.length+aP.length?((aA.length||aP.length)?'<div class="mh">정할 것 <span>'+n+'</span></div>'+aA.map(row).join("")+aP.map(prow).join(""):'<div class="mh">정할 것 <span>0</span></div><div class="chat-empty sm">지금 고를 것이 없습니다.</div>')+
      (aU.length?'<div class="mh">직접 할 일 <span>'+aU.length+'</span></div>'+aU.map(row).join(""):''):'<div class="chat-empty">지금 고를 것도, 직접 할 일도 없습니다.</div>';
  h+=on?'<button type="button" class="mmore" data-mother aria-expanded="'+MOPEN+'">다른 곳 '+on+'건</button>'+(MOPEN?oM.map(row).join("")+oP.map(prow).join(""):''):'';
  var L=$("chMineList");if(L.innerHTML!==h)keepTyping(L,h);return m.length+pg.length}
var MSCOPE=null,MOPEN=false;
window.boardOpenMine=function(scope){MSCOPE=scope&&Array.isArray(scope.nos)&&Array.isArray(scope.pages)?scope:null;MOPEN=false;if(!OPEN)setOpen(true);setMode("mine");var b=$("chMineList").querySelector("button");if(b)b.focus()};
window.boardMine=function(){draw()};

/* the card of a card room: one line under the head (drawCard) */
var STATE={wait:"내 차례",user:"내 차례",todo:"시작 전",run:"하는 중",ready:"팀장 확인 중",done:"완료"};
function stepOf(it){var B=window.BoardKinds;return B?B.where(it).step:""}
// the card's worker: one name everywhere (server /people joins cards that share a worker), else what the card says
function owner(it){var w=window.BoardKinds&&BoardKinds.workerOf?BoardKinds.workerOf(it.no):"";if(w)return w;
  return (it.workers||[]).join(", ")||clean(it.who).replace(/^팀원\s*/,"").replace(/\s*\(\d+번과 같은 일꾼\)/,"")}
// the other card this card's worker is working on right now, when this card itself is not the one being worked on
function busyElse(it,w){if(!w||it.state==="run"||!window.BoardKinds)return null;
  return items().filter(function(x){return x.no!==it.no&&x.state==="run"&&BoardKinds.workerOf(x.no)===w}).sort(function(a,b){return String(b.since||"")>String(a.since||"")?1:-1})[0]||null}
// outputs the user reads (the same rule as the office's desk panel): worker briefs and "team": true notes stay off
function forUser(l){return l&&l.href&&!l.team&&!/^지시서/.test(l.label||"")}
// the card's outputs as a list: the newest one first as 「지금 볼 것」, the others folded under 「이전 자료 N개」.
// Newest by the link's "at" (else the time the server first saw it, outputs.json), else the later link in the list.
var OUTS={},outsAt=0,OLDOPEN={};
function loadOuts(){if(DEMO||Date.now()-outsAt<20000)return;outsAt=Date.now();getLive("outputs.json").then(function(j){if(j){OUTS=j;drawCard()}})}
var LKI={mock:'<rect width="18" height="7" x="3" y="3" rx="1"/><rect width="9" height="7" x="3" y="14" rx="1"/><rect width="5" height="7" x="16" y="14" rx="1"/>',
  doc:'<path d="M13 4v16M17 4v16M19 4H9.5a4.5 4.5 0 0 0 0 9H13"/>',
  shot:'<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  link:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'};
var JKW={decision:"결정",decided:"정함",report:"보고",plan:"계획",explain:"설명"},FMW={mock:"시안",doc:"문서",shot:"캡처",link:"웹"};
function lkFmt(h){var b=String(h).split("#")[0].split("?")[0];return /^\/shots\.html/.test(h)||/\.(png|jpe?g|webp|gif|svg)$/i.test(b)?"shot":/\.md$/i.test(b)?"doc":/^https?:/i.test(b)?"link":"mock"}
function lkWord(x){var j=(OUTS[x.href]||{}).kind;return JKW[j]||(/비교|지금\s*\|/.test(x.label||"")?"비교":FMW[lkFmt(x.href)])}
function lkTime(x){var a=x.at||(OUTS[x.href]||{}).first||"",t=Date.parse(a);if(!t)return "";var d=new Date(t),n=new Date(),p=function(v){return (v<10?"0":"")+v};
  return (d.toDateString()===n.toDateString()?"":(d.getMonth()+1)+"/"+d.getDate()+" ")+p(d.getHours())+":"+p(d.getMinutes())}
function lkRow(x){var f=lkFmt(x.href),t=lkTime(x);
  return '<a class="lr" href="'+e(BoardKinds.link(x.href))+'" target="_blank" rel="noopener" data-view><span class="li"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="var(--ds-color-neutral-400)"/><g transform="translate(5.5 5.5) scale(0.5417)" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">'+LKI[f]+'</g></svg></span>'+
    '<span class="lt"><span class="ln">'+e(x.label||x.href)+(BoardOpened.is(x.href)?'':' <span class="bdg sm unb">안 봄</span>')+'</span><span class="lm">'+e(lkWord(x))+(t?' · '+e(t):'')+'</span></span></a>'}
function linkList(l){if(!l.length)return [];loadOuts();
  var seen={},xs=[];l.forEach(function(x,i){if(seen[x.href]){seen[x.href].label=x.label||seen[x.href].label;return}xs.push(seen[x.href]={href:x.href,label:x.label,at:x.at,i:i})});
  var all=xs.every(function(x){return x.at||(OUTS[x.href]||{}).first});
  return xs.sort(function(a,b){var ta=all?(a.at||OUTS[a.href].first):"",tb=all?(b.at||OUTS[b.href].first):"";return ta!==tb?(ta<tb?1:-1):b.i-a.i})}
function oldLinks(it,rest){if(!rest.length)return "";var op=!!OLDOPEN[it.no];
  return '<div class="lk"><button type="button" class="lmore" data-oldlinks="'+it.no+'" aria-expanded="'+op+'">'+(op?"이전 자료 접기":"이전 자료 "+rest.length+"개")+CHEV(op)+'</button>'+(op?'<div class="lold">'+rest.map(function(x){return lkRow(x)}).join("")+'</div>':'')+'</div>'}
function CHEV(op){return '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="transform:rotate('+(op?180:0)+'deg)"><path d="M4 6l4 4 4-4"/></svg>'}
// where the card stands (kinds.js progress): the worker's own plan, else the reported step of the card's kind
function progHtml(it,L){if(!window.BoardKinds||!BoardKinds.progress||it.state==="done"||it.state==="todo")return "";var pg=BoardKinds.progress(it,L);if(!pg)return "";
  // only with something to go by (a reported step or the worker's own plan)
  return '<span class="cp"><span class="trk" aria-hidden="true">'+
    pg.steps.map(function(s,j){return '<i class="'+(j<pg.i-1?"d":j===pg.i-1?"c":"")+'"></i>'}).join("")+'</span></span>'}
// the step names: the kind's steps in a wrapping row, the worker's own plan one per line (✓ done · ▶ now · ○ later)
var STEPI={completed:'<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>',
  in_progress:'<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7.5-4.5z" fill="var(--ds-color-fill-strong)"/></svg>',
  pending:'<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/></svg>'};
function stepList(it,L){var pg=window.BoardKinds&&BoardKinds.progress&&it.state!=="done"&&it.state!=="todo"?BoardKinds.progress(it,L):null;if(!pg)return "";
  return '<ol class="cst'+(pg.own?" own":"")+'">'+pg.steps.map(function(s,j){var st=pg.own&&s.status||(j<pg.i-1?"completed":j===pg.i-1?"in_progress":"pending");
    return '<li class="'+st+'"'+(st==="in_progress"?' aria-current="step"':'')+'>'+STEPI[st]+'<span>'+e(s.text)+'</span></li>'}).join("")+'</ol>'}
// the agents in the worker's session (server /worker-live): the main one, then its sub-agents (running ones and those of
// the last 30 minutes): model, tool count, last tools
function agentsMore(L){if(!L||!L.ok||!L.model)return "";
  var one=function(nm,run,m,tools){return '<li><div class="l1"><b>'+e(nm)+'</b>'+(run?'<span class="bdg sm">도는 중</span>':'')+'<span class="m">'+e(m)+'</span></div>'+
    (tools&&tools.length?'<div class="tl">'+tools.map(function(x){return '<span>'+(String(x.line).indexOf(x.name)===0?'':'<code>'+e(x.name)+'</code>')+e(x.line)+'</span>'}).join("")+'</div>':'')+'</li>'};
  return '<ul class="cag" aria-label="에이전트">'+one("메인",!L.done,L.model,L.recent)+(L.subagents||[]).map(function(a){return one("조수 · "+(a.desc||"이름 없는 일"), /* the helper's job in its own words, not its kind's English name (fl-reviewer …) */a.run,[a.model,a.tools?"도구 "+a.tools:""].filter(Boolean).join(" · "),a.recent)}).join("")+'</ul>'}
// The talk comes first: the card is one line (step · worker · newest output · 자세히), and an open question one more
// (정할 것 · its first words · 답하기). Everything else opens under the line and folds again: by its button, by
// scrolling the talk (자세히), by answering (정할 것), by going to another card.
function drawCard(){var c=$("chCard"),it=MODE==="conv"&&CONV&&!topicNo(CONV)?item(CONV):null;c.hidden=!it;if(!it){c.innerHTML="";CARDNO=null;return}
  if(CARDNO!==it.no){CARDNO=it.no;INFO=false}
  var L=(WKS.filter(function(w){return w.data&&w.data.ok})[0]||{}).data||null;
  var xs=linkList((it.links||[]).filter(forUser)),top=xs[0],st=stepOf(it),ow=owner(it),away=!!it.hidden,prs=it.pr||[],other=busyElse(it,ow),pg=progHtml(it,L),wt=window.BoardDeps?BoardDeps.live(it,items()):[],
    depBtn=function(n,full){var x=item(n);return '<button type="button" class="lnk" data-goto="'+n+'"'+(full?'':' aria-label="'+e(n+"번 "+clean(x?x.title:""))+'"')+'>'+(full?'<i aria-hidden="true" style="background-image:url('+e(pengUrl(n))+')"></i>'+n+' '+e(clean(x?x.title:"")):n)+'</button>'};
  // the state itself is beside the title above (drawHead)
  var h='<div class="ci">'+(away?'<span class="bdg">치운 카드</span>':st?'<span class="st">'+e(st)+'</span>':'')+(window.BoardKinds&&BoardKinds.workedHtml?BoardKinds.workedHtml(it.no):'')+
    (ow?'<span class="o" title="'+e(ow)+'">'+(window.BoardKinds&&BoardKinds.face?BoardKinds.face(ow):"")+'<span>'+e([].concat(it.dispatch||[]).length||(it.workers||[]).length?it.no+"번 팀원":ow)+'</span></span>':'')+
        // the cards this one waits for (status.json "after", deps.js): only their numbers here, the titles in 자세히
    (wt.length?'<span class="cdep">기다림 '+wt.map(function(n){return depBtn(n)}).join(", ")+'</span>':'')+
    (top?'<a class="cll" href="'+e(BoardKinds.link(top.href))+'" target="_blank" rel="noopener" data-view>'+e(top.label||top.href)+'</a>'+(BoardOpened.is(top.href)?'':'<span class="bdg sm unb">안 봄</span>'):'')+
    '<button type="button" class="cb ghost sm more" data-info aria-expanded="'+INFO+'">'+(INFO?"접기":"자세히")+'</button></div>';
  // the person's own words that started this card, always on top (user 12-22 「팀원 카드에 내가 지시한 원문이 보이도록」); the whole text in 자세히
  var ask0=String(it.asked||"").trim();
  if(ask0&&!INFO)h+='<div class="ci cask"><span class="st">맡기신 말</span><span class="q" title="'+e(ask0)+'">'+e(ask0)+'</span></div>';
  // what the worker does now and where it is in its steps stay in view (card 207): the talk need not be read for it
  var pgx=it.state!=="done"&&it.state!=="todo"&&window.BoardKinds&&BoardKinds.progress?BoardKinds.progress(it,L):null,cur=pgx&&pgx.steps[Math.max(0,pgx.i-1)];
  if(!INFO&&it.state!=="done"&&clean(it.short))h+='<div class="ci cnow"><span class="st">지금</span><span class="q">'+e(clean(it.short))+'</span></div>';
  if(!INFO&&pgx&&cur)h+='<div class="ci cstep"><span class="st">단계</span>'+pg+'<span class="q">'+e(pgx.steps.length+"단계 중 "+pgx.i+"번째 · "+cur.text)+'</span></div>';
  var dn=(it.done||[]).slice(-1)[0];
  if(dn&&!(it.asks||[]).length)h+='<div class="ci cq done"><span class="st">정함</span><span class="q">'+e(clean(dn.q)+" → "+(dn.pick?anOf(dn.pick.v)+(dn.pick.label?" · "+dn.pick.label:""):dn.act||clean(dn.said)))+'</span>'+((it.done||[]).length>1?'<span class="w">외 '+((it.done||[]).length-1)+'개</span>':'')+'</div>';
  if(INFO){var row=function(k,v){return v?'<dt>'+k+'</dt><dd>'+v+'</dd>':""};
    h+='<div class="cbody"><dl class="cx">'+
      row("지금",e(clean(it.short)))+row("팀원",ow&&([].concat(it.dispatch||[]).length||(it.workers||[]).length)?e(ow):"")+
      row("단계",pg?e(st)+pg+stepList(it,L):"")+
      row("기다림",wt.map(function(n){return depBtn(n,true)}).join("<br>"))+
      // one worker, several cards: say which card it is on now, and that this one comes after
      row("순서",other?e(ow)+'는 지금 <button type="button" class="lnk" data-goto="'+other.no+'">'+other.no+'번 「'+e(clean(other.title))+'」</button>을 하는 중입니다. 이 카드는 그다음입니다.':"")+
      row("답",it.decided?e(clean(it.answer))+(it.answerAt?' · '+e(it.answerAt.slice(11,16)):'')+'. 팀장이 반영하면 카드가 바뀝니다.':"")+
      row("메모",e(clean(it.stage)))+
      row("PR",prs.map(function(n){return "#"+e(n)}).join(", "))+
      row("맡은 쪽",it.who&&clean(it.who).indexOf(ow)<0?e(clean(it.who)):"")+
      row("맡기신 말",e(String(it.asked||"").trim()))+'</dl>'+
      agentsMore(L)+oldLinks(it,xs.slice(1))+
      // a finished card can be put away from here too (index.html setAway; the card stays in status.json)
      (it.state==="done"&&!away&&typeof window.setAway==="function"?'<div class="acts"><button type="button" class="cb out sm" data-cchide="'+it.no+'" title="화면에서 치웁니다. 카드는 지워지지 않습니다.">치우기</button></div>':'')+'</div>'}
  if(c.innerHTML!==h){var b=c.querySelector(".cbody"),y=b?b.scrollTop:0;keepTyping(c,h);b=c.querySelector(".cbody");if(b)b.scrollTop=y}}
// open or fold a part, keeping the talk's words where they are on the screen
function cardOpen(info,ask,focus){var c=$("chCard"),a=c.offsetHeight,y=LOG.scrollTop;INFO=info;ASK=ask;drawCard();
  var b=LOG.style.scrollBehavior;LOG.style.scrollBehavior="auto";LOG.scrollTop=y+c.offsetHeight-a;LOG.style.scrollBehavior=b;
  var f=focus&&c.querySelector(focus);if(f)f.focus({preventScroll:true})}

/* 대화 목록 */
function convs(){var f=feed(),ks=Object.keys(f).filter(function(k){return k!=="0"&&f[k]&&f[k].length}).map(Number);
  topics().forEach(function(t){if(ks.indexOf(t.no)<0)ks.push(t.no)});
  // each room's place worked out once, not in every comparison (review 207, measured: 90 ms a draw with 72 rooms)
  var M=mine(),R={},L={};ks.forEach(function(no){var x=entries(no);R[no]=rank(no,M);L[no]=x.length?x[x.length-1].at:""});RANK=R;
  ks.sort(function(a,b){return R[a]-R[b]||(L[b]<L[a]?-1:L[b]>L[a]?1:b-a)});return [0].concat(ks)}
var RANK={};
// 0 my turn (a question, or a thing to do) · 1 a worker stopped without a word · 2 a worker at work · 3 the rest
function stopped(it){if(!it||it.state==="done"||!window.LIVE||window.LIVE.agents!=="orca")return false;var ds=[].concat(it.dispatch||[]);if(!ds.length)return false;
  var ws=(window.LIVE.workers||[]).filter(function(w){return ds.indexOf(w.dispatch)>=0});return ws.length>0&&ws.every(function(w){return w.finished})&&(it.state==="run"||/멈춤/.test(it.short||""))}
function rank(no,M){var it=item(no);if(!it)return 3;return (M||mine()).indexOf(it)>=0?0:stopped(it)?1:roomWorker(no)?2:3}
var Q="",HIT=null;
function ansWord(x){return x.pick?x.pick.v+(x.pick.label?" "+x.pick.label:""):x.act&&!x.body?x.act:plain(String(x.body||x.subject||"").replace(/^결정 (다르게: )?/,""))}
function textOf(x){return x.decide||x.about?"고른 답: "+ansWord(x)+" · "+plain(x.decide||x.about)+(x.decide?"":" (보류)"):plain(x.body||x.subject)}
// 정한 것: every answer given on the board, newest first; a press opens its room at that answer
var DECV=false;
function drawDecided(){var rows=[],q=Q.trim().toLowerCase();Object.keys(feed()).forEach(function(k){(feed()[k]||[]).forEach(function(x){if(x.decide&&!x.fail&&(!q||textOf(x).toLowerCase().indexOf(q)>=0||title(+k).toLowerCase().indexOf(q)>=0))rows.push([+k,x])})});
  rows.sort(function(a,b){return a[1].at<b[1].at?1:a[1].at>b[1].at?-1:0});
  var h=rows.map(function(r){var no=r[0],x=r[1];return '<li><button type="button" class="chat-item dec" data-conv="'+no+'" data-hit="'+e(x.cid||x.id)+'"><span class="t"><span class="n">'+no+'</span>'+e(title(no))+'</span><span class="w">'+e(whenShort(x.at))+'</span>'+
    '<span class="p"><span class="dq2">'+e(plain(x.decide))+'</span><b>'+e(ansWord(x))+'</b></span></button></li>'}).join("")||'<li class="chat-empty">'+(q?"「"+e(Q.trim())+"」가 들어간 결정이 없습니다.":"아직 정한 것이 없습니다.")+'</li>';
  if($("chList").innerHTML!==h)$("chList").innerHTML=h;return 0}
function snip(t,q){var i=t.toLowerCase().indexOf(q),a=Math.max(0,i-24),z=t.slice(a,i+q.length+60);
  return (a?"…":"")+e(z.slice(0,i-a))+"<mark>"+e(z.slice(i-a,i-a+q.length))+"</mark>"+e(z.slice(i-a+q.length))}
function drawList(){if(DECV&&MODE==="list"){var t0=0;convs().forEach(function(no){t0+=unread(no)});drawDecided();return t0}var tot=0,q=Q.trim().toLowerCase(),rows=[],lastRank=-1;convs().forEach(function(no){var x=no?entries(no):entries(0),u=unread(no),dq=no&&item(no)?BoardKinds.askCount(item(no)):0;tot+=u;
  var hits=q?x.filter(function(y){return textOf(y).toLowerCase().indexOf(q)>=0}):[],tm=q&&(no?title(no):"전체 대화").toLowerCase().indexOf(q)>=0;
  if(q&&!hits.length&&!tm)return;
  var z=hits.length?hits[hits.length-1]:x[x.length-1],tp=topicNo(no);
  var pv=z?(who(z)==="me"?"나: ":sender(z,no)+": ")+(hits.length?snip(textOf(z),q):e(textOf(z))):"아직 말이 없습니다";
  var gr=!q&&no?(RANK[no]!=null?RANK[no]:rank(no)):-1;if(gr>=0&&gr!==lastRank){rows.push('<li class="chat-gh" role="presentation">'+["내 차례","멈춤","일하는 중","그 밖"][gr]+'</li>');lastRank=gr}
  rows.push('<li><button type="button" class="chat-item'+(no===CONV?" cur":"")+(u?" unread":"")+'" data-conv="'+no+'"'+(hits.length?' data-hit="'+e(z.cid||z.id)+'"':'')+' aria-current="'+(no===CONV)+'" aria-label="'+e((no&&!tp?no+"번 ":"")+title(no)+(u?", 안 읽은 말 "+u+"개":"")+(hits.length?", 찾은 말 "+hits.length+"개":""))+'">'+
    '<span class="t">'+(no?(tp?'<span class="tp">주제</span>':'<span class="n">'+no+'</span>')+e(title(no)):"전체 대화")+'</span><span class="w">'+(z?e(whenShort(z.at)):"")+'</span>'+
    '<span class="p">'+pv+'</span><span class="bs">'+(hits.length?'<span class="bdg sm">찾음 '+hits.length+'</span>':'')+(dq?'<span class="bdg sm warn">정할 것 '+dq+'</span>':no&&stopped(item(no))?'<span class="bdg sm warn">멈춤</span>':no&&roomWorker(no)?'<span class="bdg sm">일하는 중</span>':'')+(u?'<span class="bdg sm">안 읽음 '+u+'</span>':'')+'</span></button></li>')});
  var h=rows.join("")||'<li class="chat-empty">「'+e(Q.trim())+'」가 들어간 말이 없습니다.</li>';
  if($("chList").innerHTML!==h){var f=document.activeElement&&document.activeElement.dataset&&document.activeElement.dataset.conv;$("chList").innerHTML=h;if(f!=null){var b=$("chList").querySelector('[data-conv="'+f+'"]');if(b)b.focus()}}
  return tot}

/* 대화: 말 묶음 = 같은 카드 · 같은 사람. 묶음 머리에 (전체 대화면) 카드 칩 · 누가 · 시각 */
function lastUser(list){for(var i=list.length-1;i>=0;i--)if(who(list[i])==="me")return i;return -1}
// a card's talk reads 「팀장 › (penguin) 97」: its member's penguin from the office (the same picture as its desk) and its number;
// a topic has no member, so it keeps its name
// the card's worker wears one look everywhere (server /people, kinds.js lookStem, the office's own pictures first);
// a card with no worker yet falls back to its number
function pengUrl(no){var K=window.BoardKinds,w=K&&K.workerOf?K.workerOf(no):"",st=w&&K.lookStem(w);return st?K.artBase()+st+"-work.png":"art/penguin/"+PENG[no%PENG.length]+"-work.png"}
var PENG=["p1","p2","p3","p4","p5"];fetch("art/penguin/manifest.json").then(function(r){return r.json()}).then(function(m){if(m&&m.workers&&m.workers.length)PENG=m.workers}).catch(function(){});
function faceChip(no){return '<span class="pfa" aria-hidden="true">›</span><button type="button" class="cc pf" data-filt="'+no+'" title="'+e(no+"번 "+title(no)+" · 이 카드 말만 보기")+'"><i style="background-image:url('+e(pengUrl(no))+')"></i><b>'+no+'</b></button>'}
function chip(no,f){if(f===1&&no&&!topicNo(no))return faceChip(no);if(f)return no?'<button type="button" class="cc" data-filt="'+no+'" title="'+e((topicNo(no)?title(no)+" 주제":no+"번 카드")+" 말만 보기")+'">'+(topicNo(no)?'':'<b>'+no+'</b>')+'<span>'+e(title(no))+'</span></button>':"";
  return no?'<button type="button" class="cc" data-conv="'+no+'" title="'+e(topicNo(no)?title(no)+" 주제 대화로":no+"번 카드 대화로")+'">'+(topicNo(no)?'':'<b>'+no+'</b>')+'<span>'+e(title(no))+'</span></button>':'<span class="cc all"><b>전체</b></span>'}
function stepTag(s){var m=/^\[([^\]]{1,8})\]\s*/.exec(s||"");return m?[m[1],s.slice(m[0].length)]:["",s||""]}
// a small avatar says who speaks: 팀장 dark, 나 grey, a worker outlined with its first letter
function avatar(w,sd,pno){if(pno)return '<span class="av pg" aria-hidden="true" style="background-image:url('+e(pengUrl(pno))+')"></span>';var t=w==="lead"?"팀":w==="me"?"나":String(sd||"팀원").replace(/^팀원\s*/,"").charAt(0)||"원";return '<span class="av '+(w==="lead"?"lead":w==="me"?"me":"wk")+'" aria-hidden="true">'+e(t.toUpperCase())+'</span>'}
// the lead's answer to my word sits right under it: the mail that came between folds into one line (MID),
// and the answer is marked as that word's reply (no line between the pair)
function pairs(list){var mid={},reply={},n={},pend=-1,cand=[];
  list.forEach(function(x,i){var w=who(x);
    if(w==="sys")return;
    if(w==="me"){pend=i;cand=[];return}
    if(w==="mail"){if(pend>=0)cand.push(i);return}
    // the lead's first answer after my word is shown as its answer (the feed keeps no link, and time order stays)
    if(pend<0)return;
    reply[i]=true;if(cand.length){var k=list[cand[0]].cid||list[cand[0]].id;n[k]=cand.length;cand.forEach(function(c){mid[c]=k})}
    pend=-1;cand=[]});
  return {mid:mid,reply:reply,n:n}}
function msgHtml(list){var h="",prev=null,lu=lastUser(list),all=!CONV,open=false,lastChip=null,P=pairs(list);TYPING="";
  function close(){if(open){h+="</div>";open=false}}
  list.forEach(function(x,i){var w=who(x),id=x.cid||x.id,no=x._no==null?CONV:x._no,sd=w==="sys"?"":sender(x,no);
    if(x._g){if(h.slice(-14)==="<!--wl-open-->")h+="</div>";close();if(!prev||day(prev.at)!==day(x.at)){lastChip=null;h+='<div class="chat-day" role="separator">'+e(dayName(x.at))+"</div>"}
      h+=wkGroupHtml(x,!list.slice(i+1).some(function(y){return y._g}));prev=x;return}
    var mk=P.mid[i];
    if(mk){if(h.slice(-14)==="<!--wl-open-->")h+="</div>";var ox=!!MIDX[mk],first=P.mid[i-1]!==mk,last=P.mid[i+1]!==mk;
      if(first){close();var tl=list.filter(function(y,j){return P.mid[j]===mk});
        h+='<div class="grp mid"><button type="button" class="midb msgf" tabindex="-1" data-mid="'+e(mk)+'" aria-expanded="'+ox+'"><span class="ar">'+ICON.right+'</span><span>그 사이 오간 메일 '+P.n[mk]+'개</span><time>'+e(hhmm(tl[0].at))+(tl.length>1&&hhmm(tl[tl.length-1].at)!==hhmm(tl[0].at)?"–"+e(hhmm(tl[tl.length-1].at)):"")+'</time></button>'+(ox?'<div class="wl">':'');open=true}
      if(ox){var o=!!MAILX[id],st=stepTag(x.subject);
        h+='<button type="button" class="wr msgf" data-mail="'+e(id)+'" aria-expanded="'+o+'" tabindex="-1"><span class="ar">'+ICON.right+'</span><span class="s"><b>'+e(sd+" "+mailTo(x))+'</b>'+e(clean(st[1]))+'</span><time>'+e(hhmm(x.at))+'</time></button>'+
          (o?'<div class="wb">'+e(clean(st[1]))+(x.body&&x.body!==x.subject?'<br>'+e(x.body):'')+'</div>':'')}
      if(last){if(ox)h+='</div>';close()}
      prev=x;return}
    var newDay=!prev||day(prev.at)!==day(x.at);
    // every word of mine and every answer of the lead is its own group (own time, a line between); worker mail runs stay one list
    var same=w==="mail"&&!P.mid[i-1]&&!newDay&&prev&&!prev._g&&(prev._no==null?CONV:prev._no)===no&&sender(prev,no)===sd&&Date.parse(x.at)-Date.parse(prev.at)<30*60e3;
    var mailRun=same&&w==="mail"&&who(prev)==="mail";
    if(!mailRun&&h.slice(-14)==="<!--wl-open-->")h+="</div>";
    if(newDay){close();lastChip=null;h+='<div class="chat-day" role="separator">'+e(dayName(x.at))+"</div>"}
    if(!same){close();var showChip=all&&!!no&&(!FILT||FILT==="mail");lastChip=no;
      h+='<div class="grp'+(w==="me"?" me":"")+(P.reply[i]&&!newDay?" reply":"")+(newDay?" first":"")+'"><div class="src">'+avatar(w,sd,byWorker(x)&&no)+(w==="me"?'<span class="sr">나</span>':'<span class="who">'+e(sd)+'</span>')+(w==="mail"&&mailTo(x)?'<span class="to">'+e(mailTo(x))+'</span>':'')+(showChip?chip(no,1):"")+'<time>'+e(hhmm(x.at))+'</time></div>';open=true}
    prev=x;
    if(w==="mail"){var o=!!MAILX[id],st=stepTag(x.subject),done=x.kind==="끝냄";
      // a worker's 끝냄 is one more row of the same list (a check mark instead of the arrow), never a box of its own
      if(!mailRun)h+='<div class="wl"><!--wl-open-->';else h=h.replace(/<!--wl-open-->$/,"");
      h+='<button type="button" class="wr msgf'+(done?" done":"")+'" data-mail="'+e(id)+'" aria-expanded="'+o+'" tabindex="-1"><span class="ar">'+(done?ICON.ok:ICON.right)+'</span><span class="s"><b>'+e(st[0]||(/^(소식|지시)$/.test(x.kind)?"":x.kind))+'</b>'+e(clean(st[1]))+'</span>'+(same?'<time>'+e(hhmm(x.at))+'</time>':'')+'</button>'+
        (o?'<div class="wb">'+e(clean(st[1]))+(x.body&&x.body!==x.subject?'<br>'+e(x.body):'')+'</div>':'')+"<!--wl-open-->";return}
    if(w==="me"){var text=(x.body||x.subject||"").replace(FAILSUF,""),pics=x.imgs||[],stt="",cls="";
      if(/^(그림 \d+장|HTML \d+개)( · HTML \d+개)?$/.test(text)&&pics.length)text="";
      if(x.state==="sending"){cls=" sending";stt='<div class="st">보내는 중</div>'}
      else if(x.state==="failed"||x.fail){cls=" failed";stt='<div class="st bad">'+(x.unknown?"갔는지 확인하지 못했습니다":"보내지 못했습니다")+'<button type="button" class="cb ghost sm" data-retry="'+e(id)+'" data-no="'+no+'">다시 보내기</button></div>'}
      else if(i===lu&&!list.slice(i+1).some(function(y){return who(y)==="lead"})&&x.dir==="사용자 → 팀원")stt='<div class="st">'+e((x.who||"팀원")+"에게 감")+'</div>'; // its progress shows in the worker's row below
      // words sent to another worktree's 관리 세션 (the office's old floor tabs, still in the history): answered in that window
      else if(i===lu&&/ 관리 세션$/.test(x.dir||""))stt='<div class="st">'+e(String(x.dir).split(" → ")[1]+"에게 감")+'</div>';
      else if(i===lu&&!list.slice(i+1).some(function(y){return who(y)==="lead"})){stt='<div class="st">팀장에게 감</div>';
        // until the 팀장's answer lands, one line says the word is being worked on
        if(Date.now()-Date.parse(x.at||0)<30*60e3)TYPING='<div class="grp"><div class="src">'+avatar("lead")+'<span class="who">팀장</span></div>'+
          // with the lead's transcript readable (server GET /lead-live) the row shows what the lead is actually doing
          (liveOn()?'<div class="lv" id="chLiveBody" role="status" aria-label="팀장이 하는 일"></div>':'<div class="shim" role="status">팀장이 읽고 답을 쓰는 중</div>')+'</div>'}
      var aq=x.decide||x.about||"";
      if(aq){var pk=x.pick,said=pk?'<b>'+e(pk.v)+'</b>'+(pk.label?' '+e(pk.label):''):x.act&&!x.body?'<b>'+e(x.act)+'</b>':e(String(x.body||x.subject||"").replace(/^결정 (다르게: )?/,"").replace(FAILSUF,""));
        if(!pk&&!x.act&&pics.length&&/^결정 다르게: (그림 \d+장|HTML \d+개)( · HTML \d+개)?$/.test(String(x.subject||"")))said="";
        h+='<div class="msg me ans msgf'+cls+'" tabindex="-1" data-id="'+e(id)+'" aria-label="'+e("정할 것에 답 "+hhmm(x.at))+'">'+(pics.length?'<div class="pics">'+pics.map(function(p){return isHtml(p)?hvHtml(p,"보낸 HTML"):'<a href="'+e(BoardKinds.link(p))+'" target="_blank" rel="noopener" data-view><img src="'+e(p)+'" alt="보낸 그림"></a>'}).join("")+"</div>":"")+
          '<div class="bub"><div class="aq">'+(no&&!CONV?no+'번 · ':'')+e(clean(aq))+'</div>'+(said?'<div class="aa">'+said+'</div>':'')+'</div>'+stt+'</div>';return}
      h+='<div class="msg me msgf'+cls+'" tabindex="-1" data-id="'+e(id)+'" aria-label="'+e("내 말 "+hhmm(x.at))+'">'+
        (pics.length?'<div class="pics">'+pics.map(function(p){return isHtml(p)?hvHtml(p,"보낸 HTML"):'<a href="'+e(BoardKinds.link(p))+'" target="_blank" rel="noopener" data-view><img src="'+e(p)+'" alt="보낸 그림"></a>'}).join("")+"</div>":"")+
        (text?'<div class="bub"><div class="bt'+(EXP[id]?"":" clip")+'">'+(x.act&&text.indexOf(x.act)<0?'<span class="act">'+e(x.act)+"</span>":"")+e(text)+'</div><button type="button" class="fold msgf" tabindex="-1" data-fold="'+e(id)+'" aria-expanded="'+!!EXP[id]+'" hidden>'+(EXP[id]?"내 말 접기":"내 말 펼치기")+"</button></div>":"")+stt+"</div>";return}
    var src=x.body||x.subject||"",srcHtml=md(src);
    h+='<div class="msg lead msgf" tabindex="-1" data-id="'+e(id)+'" aria-label="'+e(sd+" 답 "+hhmm(x.at))+'"><div class="md">'+srcHtml+"</div>"+hvLinks(srcHtml)+"</div>"});
  if(h.slice(-14)==="<!--wl-open-->")h+="</div>";close();
  return h.replace(/<!--wl-open-->/g,"")+TYPING}
var TYPING="";
/* HTML 미리보기: 보낸 HTML 과 답에 든 이 맥의 HTML 링크를 말풍선 안에 작게 (폭에 맞춰 줄이고 높이는 상한까지).
   남이 만든 파일일 수 있어 sandbox iframe(allow-same-origin 없음)으로만 그립니다. 누르면 보기 창에서 크게 (boardView). */
var HV_W=1024,HV_H=200;
function isHtml(u){return /\.html?(\?|#|$)/i.test(String(u||""))}
function localHtml(u){u=String(u||"").replace(/&amp;/g,"&");if(/^file:\/\//i.test(u))u="/file"+u.slice(7);else if(/^\/Users\//.test(u))u="/file"+u;
  return /^\/(f|file)\//.test(u)&&isHtml(u)?u:""}
function hvName(u){var b=decodeURIComponent(String(u).split(/[?#]/)[0].split("/").pop()||"");return b||"HTML"}
function hvHtml(href,name){return '<a class="hv" href="'+e(BoardKinds.link(href))+'" target="_blank" rel="noopener" data-view title="크게 보기"><span class="hvf"><iframe sandbox="allow-scripts" src="'+e(BoardKinds.link(href))+'" loading="lazy" tabindex="-1" aria-hidden="true" title="'+e(name)+' 미리보기"></iframe></span><span class="hvn">'+e(name)+'</span></a>'}
function hvLinks(html){var seen={},out=[];String(html).replace(/href="([^"]+)"/g,function(m,u){var l=localHtml(u);if(l&&!seen[l]&&out.length<2){seen[l]=1;out.push(l)}});
  return out.length?'<div class="hvs">'+out.map(function(u){return hvHtml(u,hvName(u))}).join("")+'</div>':""}
function fitHv(root){[].forEach.call((root||document).querySelectorAll(".hvf"),function(f){var w=f.clientWidth;if(!w)return;var s=w/HV_W,fr=f.firstChild;fr.style.transform="scale("+s+")";fr.style.height=Math.ceil(HV_H/s)+"px"})}
addEventListener("resize",function(){fitHv(LOG)});
// a message being sent shows from PEND until the feed has it; a resend of a failed one replaces the failed line meanwhile
function convList(){var list=CONV?entries(CONV):allEntries(),by={};list.forEach(function(x){if(x.cid)by[x.cid]=x});
  PEND=PEND.filter(function(p){var f=by[p.cid];if(!CONV&&!f)return true;var mineConv=p.no===CONV;return !(mineConv||!CONV)||!f||(f.fail&&p.state==="sending")});
  PEND.forEach(function(p){if(CONV&&p.no!==CONV)return;var f=by[p.cid];if(!CONV)p._no=p.no;if(f)list[list.indexOf(f)]=p;else list.push(p)});return CONV?withLog(list):overview(list)}
// 전체: every room's words in one line of time, each with its tag (card · topic); a tag in the bar above keeps only
// its words. Worker mail is the 「팀원 소식」 tag: left out of 모두, shown with its card when a card is picked.
function keep(x,f){var w=who(x),no=x._no||0;return f==="mail"?w==="mail":f?no===+f:w!=="mail"}
function overview(list){return list.filter(function(x){return !/@-?\d+$/.test(String(x.id||""))&&keep(x,FILT)}).slice(-300)} // a word copied into a second room shows once
// the bar: 모두 · 팀원 소식 · the rooms with talk, newest first (a picked tag stays even when it has gone quiet)
function tags(){var f=feed(),ks=convs().filter(function(no){return no&&(f[String(no)]||[]).some(function(x){return who(x)!=="mail"})});
  if(FILT&&FILT!=="mail"&&ks.indexOf(+FILT)<0)ks.unshift(+FILT);return ks}
function drawFilt(){var b=$("chFilt"),on=MODE==="conv"&&!CONV;b.hidden=!on;if(!on)return;
  var t=function(v,inner,lb){var cur=String(FILT)===String(v);return '<button type="button" class="cc'+(v===""?" all":"")+'" data-filt="'+v+'" aria-pressed="'+cur+'"'+(lb?' title="'+e(lb)+'"':'')+'>'+inner+'</button>'};
  var h=t("","<span>모두</span>","모든 말 (팀원 소식 빼고)")+t("mail","<span>팀원 소식</span>","팀원이 보낸 메일만")+'<span class="sep" aria-hidden="true"></span>'+
    (function(ks){var all=FMORE||ks.length<=FSHOW+1,vis=all?ks:ks.slice(0,FSHOW);if(!all&&FILT&&FILT!=="mail"&&vis.indexOf(+FILT)<0)vis=vis.concat([+FILT]);
      return vis.map(function(no){return topicNo(no)?t(no,'<span>'+e(title(no))+'</span>',title(no)+" 주제 말만"):
        t(no,'<i class="pfi" style="background-image:url('+e(pengUrl(no))+')"></i><b>'+no+'</b>',no+"번 "+title(no)+" · 이 카드 말만")}).join("")+
        (ks.length>FSHOW+1?'<button type="button" class="cc more" data-fmore aria-expanded="'+all+'">'+(all?"접기":"+"+(ks.length-FSHOW))+'</button>':"")})(tags());
  if(b.innerHTML!==h)b.innerHTML=h}
// the bar wraps instead of scrolling sideways: a card is its penguin and number only, the newest ten show, the rest open under 「+N」 (a picked tag is always among the first)
var FSHOW=3,FMORE=false;
function setFilt(v){FILT=v==null?"":String(v);SV("chatFilt",FILT);lastSig="";drawFilt();drawConv(true);toBottom(true)}
function nearBottom(){return LOG.scrollHeight-LOG.scrollTop-LOG.clientHeight<48}
function toBottom(now){var b=LOG.style.scrollBehavior;if(now)LOG.style.scrollBehavior="auto";LOG.scrollTop=LOG.scrollHeight;LOG.style.scrollBehavior=b;$("chNew").hidden=true}

/* 세션 방 (user 12-31): 카드 없는 Orca 세션 펭귄(이글루의 손님 · 이글루의 관리 세션)을 누르면 그 세션 방이 열린다.
   CONV 가 "s:<orca session id>" 이다. 말은 그 세션의 Claude 기록에서 읽고(GET /session-talk, 3초마다), 보낸 말은 그 세션의
   Orca 창에 쳐 넣는다(POST /session-say). 사람이 누르거나 Enter 를 칠 때만 보낸다. */
function isSess(no){return typeof no==="string"&&/^s:[0-9a-f-]{8,64}$/.test(no)}
var SESS={},SPEND=[];
var SSW={working:"일하는 중",waiting:"답 기다림",blocked:"답 기다림"};
function roomLab(r){return !r?"":/\//.test(r.name||"")?r.folder:r.name||r.folder||""}
function sessInfo(no){var sid=no.slice(2),d=SESS[sid],L=window.LIVE||{},R=L.rooms||[],hit=null;
  R.forEach(function(r){(r.sessions||[]).forEach(function(s){if(s.sid===sid)hit={r:r,s:s}})});
  var top=hit?R.filter(function(x){return x.id===hit.r.top})[0]||hit.r:null,ok=d?d.ok!==false&&d.listed!==false:!!hit,can=d&&d.ok?!!d.can:!!(hit&&hit.s.term);
  // the same name as the 2D desk and the 3D tag (BoardSessTitle, kinds.js): live.json's title first, the server's second
  return {sid:sid,listed:ok,loaded:!!d,read:!!(d&&d.read),readWhy:(d&&d.readWhy)||"",noWords:!!(d&&d.noWords),msgs:(d&&d.msgs)||[],title:BoardSessTitle(hit&&hit.s.title?hit.s:{title:d&&d.title})||"세션",
    state:(d&&d.state)||(hit&&hit.s.state)||"",room:(d&&d.room)||roomLab(hit&&hit.r),igloo:(d&&d.igloo)||roomLab(top),mgr:!!(hit&&hit.s.who==="manager"),
    can:ok&&can,why:!ok?(d&&d.why)||"지금 목록에 없는 세션입니다":can?"":(d&&d.why)||"Orca 창이 없는 세션이라 보낼 수 없습니다"}}
function sessPeng(I){var K=window.BoardKinds,st=K&&K.lookStem&&I.room?K.lookStem(I.room):"";return st?K.artBase()+st+"-work.png":"art/penguin/p1-work.png"}
function sessAv(I){return '<span class="av pg" aria-hidden="true" style="background-image:url('+e(sessPeng(I))+')"></span>'}
function sessWord(I){return SSW[I.state]||"쉬는 중"}
// a line Orca read has no time (orca agent read): it shows none, and no day line; its name (BoardSessIds) keeps 더 보기 on
// that one line while lines come and go around it
function sessHtml(I){var ids=BoardSessIds(I.msgs,I.sid),list=I.msgs.map(function(m,i){return {r:m.r,t:m.t,at:m.at,id:ids[i],m:m}}),h="",prev="";
  SPEND.forEach(function(p){if(p.sid===I.sid)list.push({r:"u",t:p.t,at:p.at,id:p.cid,p:p})});
  var gone=!I.listed&&I.loaded?'<div class="chat-empty sgone" role="note">'+e(I.why)+"</div>":I.loaded&&I.readWhy?'<div class="chat-empty sgone" role="note">'+e(I.readWhy)+"</div>":"";
  if(!list.length)return sessAns()+'<div class="chat-empty">'+(!I.listed?e(I.why):!I.loaded?"이 세션의 대화를 불러오는 중입니다.":!I.read?e(I.readWhy||"이 세션의 대화 기록을 찾지 못했습니다."):I.noWords?"최근 기록에 보일 말이 없습니다.":"이 세션에서 주고받은 말이 아직 없습니다.")+(I.can?"<br>아래에 쓰면 이 세션의 Orca 창으로 갑니다.":"")+"</div>";
  list.forEach(function(x){var at=x.at||"",tm=at?'<time>'+e(hhmm(at))+'</time>':"",lab=at?" "+hhmm(at):"";
    if(at&&(!prev||day(prev)!==day(at)))h+='<div class="chat-day" role="separator">'+e(dayName(at))+"</div>";if(at)prev=at;
    if(x.r==="u"){var p=x.p,stt=!p?"":p.state==="sending"?'<div class="st">보내는 중</div>':p.state==="failed"?'<div class="st bad">'+(p.unknown?"갔는지 확인하지 못했습니다":"보내지 못했습니다")+'<button type="button" class="cb ghost sm" data-sretry="'+e(p.cid)+'">다시 보내기</button></div>':'<div class="st">'+(sessLate(p)?"보냄 · 기록에 아직 없음":"보냄")+"</div>",
        pics=p&&p.prev&&p.prev.length?'<div class="pics">'+p.prev.map(function(u,i){return '<img src="'+e(u)+'" alt="보낸 그림 '+(i+1)+'">'}).join("")+"</div>":"";
      h+='<div class="grp me"><div class="src">'+avatar("me")+'<span class="sr">나</span>'+tm+'</div><div class="msg me msgf'+(p&&p.state==="sending"?" sending":p&&p.state==="failed"?" failed":"")+'" tabindex="-1" data-id="'+e(x.id)+'" aria-label="'+e("세션에 간 말"+lab)+'">'+
        (x.t?'<div class="bub"><div class="bt'+(EXP[x.id]?"":" clip")+'">'+e(x.t)+'</div><button type="button" class="fold msgf" tabindex="-1" data-fold="'+e(x.id)+'" aria-expanded="'+!!EXP[x.id]+'" hidden>'+(EXP[x.id]?"접기":"더 보기")+"</button></div>":"")+pics+stt+"</div></div>";return}
    // mail to the session and an automation's prompt: Orca records them as a user's line, but no person wrote them.
    // One row each as the card room's mail list; the row opens to the whole words
    if(x.r==="m"||x.r==="auto"){var m=x.m,auto=x.r==="auto",o=!!EXP[x.id],done=!auto&&m.kind==="끝냄",subj=auto?x.t:m.subject||x.t,more=auto?"":x.t!==subj?x.t:"";
      h+='<div class="grp'+(auto?" sys":"")+'"><div class="src">'+(auto?'<span class="av sysav" aria-hidden="true">'+ICON.clock+'</span>':m.lead?avatar("lead"):avatar("mail",m.who,m.no))+
        '<span class="who">'+e(auto?"자동 실행":m.who)+'</span><span class="to">'+e(auto?m.name:I.title+"에게")+'</span>'+tm+'</div><div class="wl">'+
        '<button type="button" class="wr msgf'+(done?" done":"")+'" data-fold="'+e(x.id)+'" aria-expanded="'+o+'" tabindex="-1"><span class="ar">'+(done?ICON.ok:ICON.right)+'</span><span class="s"><b>'+e(auto?"실행":m.kind)+'</b>'+e(clean(subj))+'</span></button>'+
        (o?'<div class="wb">'+e(auto?x.t:subj+(more?"\n"+more:""))+'</div>':'')+'</div></div>';return}
    var html=md(x.t);
    h+='<div class="grp"><div class="src">'+sessAv(I)+'<span class="who" title="'+e(I.title)+'">'+e(I.title)+'</span>'+tm+'</div><div class="msg lead msgf" tabindex="-1" data-id="'+e(x.id)+'" aria-label="'+e(I.title+" 말"+lab)+'"><div class="md">'+html+"</div>"+hvLinks(html)+"</div></div>"});
  if(I.state==="working")h+='<div class="grp"><div class="src">'+sessAv(I)+'<span class="who">'+e(I.title)+'</span></div><div class="shim" role="status">일하는 중</div></div>';
  return h+sessAns()+gone}
// an answer written in this session's room goes to the 팀장 (sendNow): while it goes, and when it did not, the room says
// so too, with 다시 보내기 (review 218); once it went it is in its card's room
function sessAns(){return PEND.filter(function(p){return p.from===CONV&&p.answer&&(p.state==="sending"||p.state==="failed")}).map(function(p){var bad=p.state==="failed";
  return '<div class="sans'+(bad?" bad":"")+'" role="'+(bad?"alert":"status")+'"><span>'+e(bad?p.no+"번 정할 것에 쓴 답을 팀장에게 보내지 못했습니다.":p.no+"번 정할 것에 쓴 답을 팀장에게 보내는 중입니다.")+"</span>"+
    (bad?'<button type="button" class="cb ghost sm" data-retry="'+e(p.cid)+'" data-no="'+p.no+'">다시 보내기</button>':"")+"</div>"}).join("")}
// a sent line the session's record does not show a minute after it went: still shown, said plainly, no spinner
function sessLate(p){return p.state==="sent"&&Date.now()-p.sent>60000}
var sessN={};
function drawSess(force){var I=sessInfo(CONV),z=I.msgs[I.msgs.length-1],mine=SPEND.filter(function(p){return p.sid===I.sid}),
    sig="S"+CONV+"|"+[I.msgs.length,z?z.at+z.t.length:"",BoardSessIds(I.msgs,I.sid).join(","),I.readWhy,I.noWords,I.state,I.listed,I.read,I.loaded,I.title,mine.map(function(p){return p.cid+p.state+(sessLate(p)?"L":"")}).join(","),PEND.filter(function(p){return p.from===CONV}).map(function(p){return p.cid+p.state}).join(","),JSON.stringify(EXP)].join("/");
  if(sig===lastSig&&!force)return;var same=lastSig.split("|")[0]===sig.split("|")[0],n=I.msgs.length+mine.length,grew=same&&n>(sessN[CONV]||0);lastSig=sig;sessN[CONV]=n;
  var stick=nearBottom(),top=LOG.scrollTop;LOG.innerHTML=sessHtml(I);fitHv(LOG);
  [].forEach.call(LOG.querySelectorAll(".msg.me .fold"),function(b){var t=b.previousElementSibling;b.hidden=!(EXP[b.dataset.fold]||t.scrollHeight>t.clientHeight+2)});
  if(!same||stick)toBottom(true);else{LOG.scrollTop=top;if(grew)$("chNew").hidden=false}}
function sessHead(tot){var I=sessInfo(CONV);$("chHead").classList.add("wk","two");markHead();
  // one line under the name: the state and the worktree it sits in (the full words are in the tooltip)
  var where=I.room||I.igloo||"",full=I.title+" · "+(I.mgr?"관리 세션":"세션")+" · "+sessWord(I)+(where?" · "+where:"")+(I.igloo&&I.igloo!==I.room?" · "+I.igloo:"");
  $("chTitle").innerHTML='<span class="tw" title="'+e(full)+'"><span class="with">'+e(I.title)+'</span></span>';
  // which session: the line of its own under the head's buttons (card 207), as a card room's
  var rmh='<span class="bdg'+(SSW[I.state]==="답 기다림"?" warn":"")+'">'+sessWord(I)+'</span>'+(where?'<span class="nm">'+e(where)+'</span>':'');
  $("chRoom").hidden=false;if($("chRoom").innerHTML!==rmh)$("chRoom").innerHTML=rmh;
  backBtn(false,true);listBtn(tot);
  $("chTabN").hidden=!tot;$("chTabN").textContent=tot;
  sessBox(I)}
// the box under a session's room: words to the session; while an answer to a card's question is written (답 쓰기) it goes
// to the 팀장, so the box says so and stays open where the session takes no words; × gives the session back (review 218)
function sessBox(I){if(REPLY){
    $("chTo").innerHTML='받는 사람 <span class="to-wk">'+avatar("lead")+'<b>팀장</b></span>'+chip(REPLY.no);
    TA.disabled=false;$("chAttach").disabled=false;TA.setAttribute("aria-label","팀장에게 보낼 답");TA.placeholder="답을 쓰세요";
    if(HINT.textContent===I.why)hint("");return}
  $("chTo").innerHTML='받는 사람 <span class="to-wk"><i style="background-image:url('+e(sessPeng(I))+')"></i><b title="'+e(I.title)+'">'+e(I.title)+'</b></span><span class="tp">Orca 창</span><button type="button" class="x" id="chToX" aria-label="세션 방 닫고 전체로" title="세션 방 닫고 전체로">×</button>';
  TA.disabled=!I.can;$("chAttach").disabled=!I.can;TA.setAttribute("aria-label",I.title+" 세션에 보낼 말");
  TA.placeholder=I.can?I.title+" 세션에 보낼 말을 쓰세요":I.why;if(!I.can)hint(I.why,true)}
// one read at a time (a slow Orca answers in up to 8 seconds): a poll while one runs asks again once it is back
var SPOLL=0;
function sessPoll(){if(DEMO||document.hidden||!OPEN||MODE!=="conv"||!isSess(CONV))return;if(SPOLL){SPOLL=2;return}SPOLL=1;var no=CONV,sid=no.slice(2);
  getLive("session-talk?id="+encodeURIComponent(sid)).then(function(j){var again=SPOLL===2;SPOLL=0;
    if(j){var old=SESS[sid],fresh=!!j.read;if(!j.title&&old&&old.title)j.title=old.title;
      // a read that failed keeps the talk the room showed; the reason shows under it (readWhy)
      if(!j.read&&j.listed!==false&&old&&old.read){j.msgs=old.msgs;j.noWords=old.noWords;j.read=true}
      SESS[sid]=j;
      // a sent line leaves once the session's own record shows it after the record it went on (BoardSessSettle);
      // unmatched it stays, marked late
      if(fresh){var shown=BoardSessSettle(j.msgs,SPEND.filter(function(p){return p.sid===sid}));
        SPEND=SPEND.filter(function(p){return shown.indexOf(p.cid)<0})}
      if(CONV===no){drawSess();drawHead(drawList());canSend()}}
    if(again)sessPoll()})}
setInterval(sessPoll,3000);
function sessPost(p){p.state="sending";drawSess();
  fetch("session-say",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:p.sid,text:p.t,pics:p.pics||[]})}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})
    .then(function(j){p.state=j&&j.ok?"sent":"failed";p.unknown=!!(j&&j.unknown);p.sent=Date.now();if(isSess(CONV))drawSess();sessPoll()})}
function sessSend(v){var I=sessInfo(CONV);if(!I.can||(!v&&!PICS.length)||PICS.some(function(x){return !x.url}))return;
  if(PICS.some(function(x){return x.html})){hint("세션에는 그림만 보낼 수 있습니다. HTML 은 빼고 보내세요.",true);return}
  if(v.length>4000){hint("글이 너무 깁니다. 4,000자 안으로 나눠서 보내세요.",true);return} // the server cuts nothing: it refuses (413, review 218 #4)
  // pictures go up first (POST /upload); the server adds their full paths to the words, so the session can open them
  var d=SESS[I.sid],p={cid:cid(),sid:I.sid,t:v,at:localIso(),state:"sending",base:d&&d.read?(d.msgs||[]).slice():null,pics:PICS.map(function(x){return x.url}),prev:PICS.map(function(x){return x.preview||x.url})};
  SPEND.push(p);TA.value="";DRAFT[CONV]="";PICS=[];drawPics();grow();toBottom(true);sessPost(p);TA.focus()}
function drawConv(force){if(isSess(CONV))return drawSess(force);var list=convList(),sig=CONV+"/"+FILT+"|"+(liveOn()?"L":"T")+wkSig()+"|"+JSON.stringify(list.map(function(x){return [x.cid||x.id,x.state||"",x.fail?1:0,(x.body||x.subject||"").length]}))+"|"+JSON.stringify(EXP)+JSON.stringify(MAILX)+JSON.stringify(MIDX)+JSON.stringify(DONE)+"|"+items().length;
  if(sig===lastSig&&!force)return;var grew=lastSig&&sig.split("|")[0]===lastSig.split("|")[0]&&list.length>(lastCount[CONV]||0);
  var newFromOthers=grew&&list.slice(lastCount[CONV]||0).some(function(x){return who(x)!=="me"});lastSig=sig;
  var stick=nearBottom(),top=LOG.scrollTop,fid=document.activeElement&&LOG.contains(document.activeElement)?(document.activeElement.dataset.id||document.activeElement.dataset.more||document.activeElement.dataset.mail||document.activeElement.dataset.mid||document.activeElement.dataset.chip):null;
  LOG.innerHTML=(list.length?msgHtml(list):'<div class="chat-empty">'+(CONV&&topicNo(CONV)?"이 주제로 주고받은 말이 아직 없습니다.<br>아래에 쓰면 팀장에게 이 주제 이야기로 갑니다.":CONV?"이 카드에 주고받은 말이 아직 없습니다.<br>아래에 쓰면 팀장에게 이 카드 이야기로 갑니다.":FILT==="mail"?"팀원 소식이 아직 없습니다.":FILT?"이 꼬리표로 주고받은 말이 아직 없습니다.":"팀장과 주고받은 말이 여기에 모입니다.")+"</div>")+wkHtml();
  lastCount[CONV]=list.length;fitHv(LOG);
  // a fold button only where the 4-line clip actually hides something (or the word is open)
  [].forEach.call(LOG.querySelectorAll(".msg.me .fold"),function(b){var t=b.previousElementSibling;b.hidden=!(EXP[b.dataset.fold]||t.scrollHeight>t.clientHeight+2)});
  if(fid!=null){var el=LOG.querySelector('[data-id="'+fid+'"],[data-more="'+fid+'"],[data-mail="'+fid+'"],[data-mid="'+fid+'"]');if(el)el.focus({preventScroll:true})}
  if(stick||!grew)stick?toBottom(true):(LOG.scrollTop=top);else{LOG.scrollTop=top;if(newFromOthers)$("chNew").hidden=false}
  newLine(list);drawLive()}
function newLine(list){var m=MARK[CONV];if(m==null)return;list.forEach(function(x){if(!x._g&&who(x)==="me"&&x.at>m)m=x.at});var nw=list.filter(function(x){return !x._g&&x.at>m&&who(x)!=="me"&&who(x)!=="mail"});if(!nw.length||nw.length===list.length&&!m)return;
  var el=LOG.querySelector('[data-id="'+(nw[0].cid||nw[0].id)+'"]');if(!el)return;var g=el.closest(".grp"),at=g&&g.querySelector(".msgf")===el?g:el;
  var d=document.createElement("div");d.className="chat-newline";d.setAttribute("role","separator");d.id="chNewLine";d.innerHTML="<span>"+e("여기부터 새 말 "+nw.length+"개")+"</span>";at.parentNode.insertBefore(d,at)}
function jumpNew(){if(!JUMP)return;JUMP=false;var l=$("chNewLine");if(l){var b=LOG.style.scrollBehavior;LOG.style.scrollBehavior="auto";LOG.scrollTop=Math.max(0,l.offsetTop-LOG.offsetTop-12);LOG.style.scrollBehavior=b}}
/* 팀장 진행: 「읽고 답을 쓰는 중」 자리에 팀장이 지금 하는 일 (GET /lead-live, 2초마다).
   카드 방에서는 그 카드 팀원의 진행도 같은 모양으로 맨 아래에 (GET /worker-live?d=<dispatch>) */
var LIVE=null,WKS=[],LIVEX={},liveSigs={};
function on(L){return !DEMO&&!!(L&&L.ok&&!L.done&&L.start)}
function liveOn(){return on(LIVE)}
function took(L){var s=Math.max(0,Math.round((Date.now()-Date.parse(L.start))/1e3)),m=Math.floor(s/60),h=Math.floor(m/60);
  return (h?h+"시간 "+(m%60)+"분":m?m+"분 "+(s%60)+"초":s+"초")+" 작업 중"}
var IC={tools:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.6-.6-.6-2.6z"/></svg>',
  mail:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>'};
// src: "lead-live" or "worker-live?d=…" (pictures come from the same place)
var MAILKIND={question:"질문",escalation:"도움 요청",worker_done:"끝냄",status:"진행",handoff:"넘김",decision_gate:"결정 기다림",dispatch:"지시"};
function mailFrom(f){f=String(f||"");var d=/(?:dispatch:)?(ctx_[\w]+)/.exec(f),it=d&&items().filter(function(x){return [].concat(x.dispatch||[]).indexOf(d[1])>=0})[0];
  return /^board_/.test(f)?"현황판":it?it.no+"번 팀원":d?"팀원":/^(orca_session_id:|term_)/.test(f)?"다른 세션":f}
function mailSubj(s){s=String(s||"").trim();var k=s.replace(/[\s_-]+/g,"_").toLowerCase();return MAILKIND[k]||s.replace(/^(question|escalation|worker_done|status|handoff)\b\s*[:·-]?\s*/i,function(m,w){return MAILKIND[w.toLowerCase()]+" · "})}
function liveHtml(L,src,tid){var st=L.start||"",pre=src+"|"+st;
  return '<div class="lv-time" data-tid="'+tid+'">'+e(took(L))+'</div>'+(L.steps||[]).map(function(s,i){
    if(s.k==="text")return '<div class="lv-text md">'+md(s.text)+'</div>';
    if(s.k==="mail")return '<div class="lv-mail">'+IC.mail+'<b>'+e(mailFrom(s.from))+'</b><span>'+e(mailSubj(s.subject))+'</span></div>';
    var k=pre+"|"+i,o=!!LIVEX[k];
    return '<div class="lv-group'+(s.run?" run":"")+'"><button type="button" class="lv-tools msgf" tabindex="-1" data-lvx="'+e(k)+'" aria-expanded="'+o+'">'+IC.tools+'<span class="l">'+e(s.label)+'</span>'+
      (s.run?'<span class="nw">'+e(s.now||"")+'</span>':'<span class="ok" aria-hidden="true">✓</span>')+'<span class="c" aria-hidden="true">'+(o?"▾":"▸")+'</span></button>'+
      (o?'<ul class="lv-items">'+s.items.map(function(t){return "<li>"+e(t)+"</li>"}).join("")+'</ul>':"")+
      ((s.imgs||[]).length?'<div class="lv-imgs">'+s.imgs.map(function(n,j){var u=src.replace(/(\?|$)/,"/img$1")+(src.indexOf("?")<0?"?":"&")+"i="+n+"&s="+encodeURIComponent(st),nm=(s.imgn||[])[j]||"그림";
        return '<a href="'+e(BoardKinds.link(u))+'" target="_blank" rel="noopener" data-view title="'+e(nm)+'"><img src="'+e(u)+'" alt="'+e(nm)+'" loading="lazy" data-try="0"><span class="nf">'+e(nm)+'</span></a>'}).join("")+'</div>':"")+'</div>'}).join("")+
    '<div class="lv-now"><span class="spin" aria-hidden="true"></span><span>'+e(L.now||"작업 중…")+'</span></div>'}
// a picture the session is still writing (or one gone since) fails to load: try again a few times, then show its
// file name in a plain tile instead of the browser's broken-image icon
LOG.addEventListener("error",function(ev){var im=ev.target;if(!im||im.tagName!=="IMG"||!im.closest(".lv-imgs"))return;var n=+im.dataset.try||0;
  if(n<3){im.dataset.try=n+1;setTimeout(function(){if(im.isConnected)im.src=im.src.replace(/&r=\d+$/,"")+"&r="+(n+1)},1500*(n+1));return}
  im.parentNode.classList.add("gone")},true);
function fill(id,L,src){var B=$(id);if(!B||!L)return;var h=liveHtml(L,src,id),sig=h.replace(/<div class="lv-time"[^>]*>[^<]*<\/div>/,"");
  if(sig===liveSigs[id]&&B.innerHTML)return;liveSigs[id]=sig;
  var stick=nearBottom(),f=document.activeElement&&B.contains(document.activeElement)?document.activeElement.dataset.lvx:null;B.innerHTML=h;
  if(f!=null){var el=B.querySelector('[data-lvx="'+f+'"]');if(el)el.focus({preventScroll:true})}if(stick)toBottom(true)}
function wkSrc(w){return "worker-live?d="+encodeURIComponent(w.d)}
function drawLive(){fill("chLiveBody",LIVE,"lead-live");WKS.forEach(function(w,i){fill("chWkBody"+i,w.data,wkSrc(w))})}
function tick(){[].forEach.call(LOG.querySelectorAll(".lv-time[data-tid]"),function(t){var id=t.dataset.tid,L=id==="chLiveBody"?LIVE:(WKS[+id.slice(8)]||{}).data;if(on(L))t.textContent=took(L)})}
// the card room's workers that are working now: the card's dispatch ids among the live workers (live.json)
function cardWorkers(){var it=CONV&&MODE==="conv"&&!DEMO?item(CONV):null;if(!it||!window.BoardKinds)return [];var ids=BoardKinds.workersOf(it);
  return ((window.LIVE&&window.LIVE.workers)||[]).filter(function(w){return w.dispatch&&ids.indexOf(w.dispatch)>=0})}
// a working member at the bottom of its card room, in the same group look as the talk (avatar · name · body)
function wkHtml(){if(logDisps().length){if(!logRun())return "";
    // what the worker does right now, in words: its newest described step (a step without a description says nothing)
    var ds=logDisps().filter(function(d){return WLOG[d]&&WLOG[d].run}),d=ds[ds.length-1],x=wkSaid(WLOG[d].items||[]).pop(),w=WKS.filter(function(k){return k.d===d})[0],L=w&&w.data;
    return '<div class="grp"><div class="src">'+avatar("wk","",CONV)+'<span class="who">'+CONV+'번 팀원</span>'+(on(L)?'<span class="lv-time" data-tid="chWkBody'+WKS.indexOf(w)+'">'+e(took(L))+'</span>':"")+'</div>'+
      '<div class="lv" role="status" aria-label="팀원이 지금 하는 일"><div class="lv-now"><span class="spin" aria-hidden="true"></span><span>'+e(x?wkLine(x):"작업 중…")+'</span></div></div></div>'}
  return WKS.map(function(w,i){return on(w.data)?'<div class="grp"><div class="src">'+avatar("wk",w.name,CONV)+'<span class="who">'+e(w.name)+'</span></div><div class="lv" id="chWkBody'+i+'" role="status" aria-label="'+e("팀원 "+w.name+"이 하는 일")+'"></div></div>':""}).join("")}
function wkSig(){return WKS.map(function(w){return w.d+(on(w.data)?"1":"0")}).join(",")+(logRun()?"R":"")}
/* 팀원 작업 기록: 일하는 팀원이 있는 카드 방에서, 그 팀원이 실제로 한 도구 호출을 메일 · 답 사이에 시간 순으로 (GET /worker-log?d=<dispatch>,
   3초마다, 방이 열려 있을 때만). 이어진 도구 호출은 한 줄로 묶어 세고 누르면 하나씩, 본 그림은 작은 미리보기 줄. 서버가 안전한 줄만 줍니다
   (명령은 우리말 설명만, 파일은 이름만, 결과 · 생각 글은 없음). */
var WLOG={},WLX={};
function logDisps(){var it=!DEMO&&OPEN&&CONV&&MODE==="conv"&&!topicNo(CONV)&&window.LIVE&&window.LIVE.agents==="orca"?item(CONV):null;return it&&window.BoardKinds?BoardKinds.workersOf(it):[]}
function logRun(){return logDisps().some(function(d){return WLOG[d]&&WLOG[d].run})}
function isoOf(ms){var d=new Date(ms);return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes())+":"+pad(d.getSeconds())}
var WKW={cmd:["명령","개 실행","명령 실행"],read:["파일","개 읽음","파일 읽음"],edit:["파일","개 고침","파일 고침"],find:["코드 찾기","번","코드 찾기"],web:["웹","번 찾음","웹 찾기"],tool:["도구","개 사용","도구 사용"]};
// the talk plus the record: sorted by time (talk first on a tie), runs of tool calls folded into one entry, runs of pictures into one row
// a card room shows the talk and what the worker is doing; mail between the lead and a worker (지시 · 소식 · 끝냄) stays
// under 「팀원 소식」, and a worker's steps after its 끝냄 (wrap-up) are left out (user 12-22: 「채팅창에 이런거 없어도 되는 정보야」)
function withLog(list){var end={};list.forEach(function(x){if(who(x)==="mail"&&x.kind==="끝냄"&&x.disp&&(!end[x.disp]||x.at>end[x.disp]))end[x.disp]=x.at});
  list=list.filter(function(x){return who(x)!=="mail"});
  var ds=logDisps(),xs=[];ds.forEach(function(d){((WLOG[d]||{}).items||[]).forEach(function(x){var at=isoOf(x.at);if(end[d]&&at>=end[d])return;xs.push({_w:x,_d:d,at:at})})});
  if(!xs.length)return list;var all=list.map(function(x,i){return [x,0,i]}).concat(xs.map(function(x,i){return [x,1,i]}));
  all.sort(function(a,b){var p=a[0].at||"",q=b[0].at||"";return p<q?-1:p>q?1:a[1]-b[1]||a[2]-b[2]});
  var out=[],g=null;all.forEach(function(r){var x=r[0];if(!x._w){g=null;out.push(x);return}var img=x._w.t==="img";
    if(!g||g._d!==x._d){g={_g:[],_d:x._d,at:x.at,id:"wk-"+x._w.id};out.push(g)}g._g.push(x._w);g.end=x.at;g.body=wkLabel(g)});return out}
function wkSaid(l){return l.filter(function(x){return x.t!=="img"&&x.x})}
function wkLine(x){return x.t==="cmd"?x.x:(WKW[x.t]||WKW.tool)[2]+" · "+x.x}
function wkLabel(g){var a=hhmm(g.at),z=hhmm(g.end||g.at);return "작업 기록 · "+a+(z!==a?"–"+z:"")}
function wkLabel_(g){var n={},order=[];g._g.forEach(function(x){if(!n[x.t]){n[x.t]=0;order.push(x.t)}n[x.t]++});
  return order.map(function(t){var w=WKW[t]||WKW.tool;return w[0]+" "+n[t]+w[1]}).join(" · ")}
function wkGroupHtml(g,last){var run=last&&logRun(),pics=g._g.filter(function(x){return x.t==="img"}),o0=!!WLX[g.id];
  var picHtml=o0&&pics.length?'<div class="lv-imgs">'+pics.map(function(x){var u="worker-log/img?d="+encodeURIComponent(g._d)+"&i="+encodeURIComponent(x.id);
    return '<a href="'+e(BoardKinds.link(u))+'" target="_blank" rel="noopener" data-view title="'+e(x.x||"그림")+'"><img src="'+e(u)+'" alt="'+e(x.x||"팀원이 본 그림")+'" loading="lazy" data-try="0"><span class="nf">'+e(x.x||"그림")+'</span></a>'}).join("")+'</div>':"";
  if(false)return '<div class="grp wkg"><div class="lv"><div class="lv-imgs" aria-label="'+e(g.body)+'">'+g._g.map(function(x){var u="worker-log/img?d="+encodeURIComponent(g._d)+"&i="+encodeURIComponent(x.id);
    return '<a href="'+e(BoardKinds.link(u))+'" target="_blank" rel="noopener" data-view title="'+e(x.x||"그림")+'"><img src="'+e(u)+'" alt="'+e(x.x||"팀원이 본 그림")+'" loading="lazy" data-try="0"><span class="nf">'+e(x.x||"그림")+'</span></a>'}).join("")+'</div></div></div>';
  // folded, the run still going shows its last three described steps, so the room says what the worker does without a press
  var o=o0,l=o?g._g.filter(function(x){return x.t!=="img"}):run?wkSaid(g._g).slice(-3):[];
  return '<div class="grp wkg"><div class="lv"><div class="lv-group'+(run?" run":"")+'"><button type="button" class="lv-tools msgf" tabindex="-1" data-wlx="'+e(g.id)+'" aria-expanded="'+o+'">'+IC.tools+'<span class="l">'+e(run?"작업 중 · "+hhmm(g.at)+"부터":g.body)+'</span>'+
    (run?'':'<span class="ok" aria-hidden="true">✓</span>')+'<span class="c" aria-hidden="true">'+(o?"▾":"▸")+'</span></button>'+
    (l.length?'<ul class="lv-items">'+l.map(function(x){return "<li>"+e(x.x?wkLine(x):(WKW[x.t]||WKW.tool)[2])+"</li>"}).join("")+'</ul>':"")+picHtml+'</div></div></div>'}
function pollLog(){if(document.hidden)return;logDisps().forEach(function(d){getLive("worker-log?d="+encodeURIComponent(d)).then(function(j){if(!j||!j.ok)return;
  var sig=function(v){var n=v&&v.items||[];return v?v.run+"/"+n.length+"/"+(n.length?n[n.length-1].id:""):""},was=sig(WLOG[d]);WLOG[d]=j;if(sig(j)!==was)drawConv(true)})})}
setInterval(pollLog,3000);
function getLive(u){return fetch(u,{cache:"no-store"}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function pollLive(){if(DEMO||document.hidden)return;
  if(TYPING||!LIVE)getLive("lead-live").then(function(j){var was=liveOn();LIVE=j;if(liveOn()!==was)drawConv(true);else drawLive()});
  var ws=OPEN?cardWorkers():[],before=wkSig();
  WKS=ws.map(function(w){var old=WKS.filter(function(x){return x.d===w.dispatch})[0];return {d:w.dispatch,name:String(w.folder||w.title||"").slice(0,40),data:old?old.data:null}});
  if(wkSig()!==before)drawConv(true);
  WKS.forEach(function(w){getLive(wkSrc(w)).then(function(j){var b=wkSig();w.data=j;if(wkSig()!==b)drawConv(true);else drawLive();drawCard()})})}
setInterval(pollLive,2000);setInterval(tick,1000);
// the head's buttons: back (to 「전체」, or out of the list back to the talk) and 대화 목록 with the count of unread words in other rooms
function backBtn(out,show){var b=$("chBack");b.hidden=!show;$("chBackT").textContent=out?"돌아가기":"전체";b.setAttribute("aria-label",out?"대화로 돌아가기":"전체 대화로")}
function listBtn(n){var b=$("chListBtn");b.hidden=n<0;$("chBackN").hidden=!(n>0);$("chBackN").textContent=n>0?n:"";b.setAttribute("aria-label","대화 목록"+(n>0?", 안 읽은 말 "+n+"개":""))}
function drawHead(tot){var no=CONV,list=MODE==="list",mn=MODE==="mine",it=item(no);
  if(isSess(no)&&!list&&!mn)return sessHead(tot);if(TA.disabled){TA.disabled=false;hint()}$("chAttach").disabled=false;
  // whom this room talks to comes first (the lead or the card's worker), then which room it is
  var tw=roomWorker(no),at=!(list||mn);
  $("chHead").classList.toggle("wk",at&&!!tw);markHead();$("chHead").classList.toggle("two",at);
  // which room: a line of its own under the head's buttons, the whole width, so the job's name and its state never run
  // into 「대화 목록」 on a narrow panel (card 207)
  $("chTitle").innerHTML=list?"대화 목록":mn?"결정함":'<span class="avw">'+avatar("lead","",tw?no:0)+DIA+'</span><span class="tw"><span class="with">'+(tw?e(tw.name):"팀장")+'과 대화</span></span>';
  var rmh=!at?"":no&&topicNo(no)?'<span class="tp">주제</span><span class="nm">'+e(title(no))+'</span>':no?'<span class="n">'+no+'</span><span class="nm">'+e(title(no))+'</span>'+(it?'<span class="bdg'+(held(it)?" warn":"")+'">'+(held(it)?heldWord(it):it.answered?"답함":STATE[it.state]||"")+'</span>':''):"전체";
  $("chRoom").hidden=!at;if($("chRoom").innerHTML!==rmh)$("chRoom").innerHTML=rmh;
  backBtn(list||mn,!!(list||mn||no));listBtn(list||mn?-1:tot-(list?0:unread(no)));
  $("chTabN").hidden=!tot;$("chTabN").textContent=tot;
  var rw=roomWorker(no);
  $("chTo").innerHTML='받는 사람 <span class="to-wk">'+(rw?'<i style="background-image:url('+e(pengUrl(no))+')"></i>':avatar("lead"))+'<b>'+(rw?e(rw.name):"팀장")+'</b></span>'+(no?chip(no)+'<button type="button" class="x" id="chToX" aria-label="카드 빼고 전체로 보내기" title="카드 빼고 전체로 보내기">×</button>':"");
  TA.setAttribute("aria-label",(rw?rw.name:"팀장")+"에게 보낼 말");
  if(!REPLY)TA.placeholder=TA.dataset.ph=rw?rw.name+"에게 보낼 말을 쓰세요 · 팀장은 깨우지 않습니다":no&&topicNo(no)?title(no)+" 이야기로 팀장에게 보낼 말을 쓰세요":no?no+"번 카드 이야기로 팀장에게 보낼 말을 쓰세요":"팀장에게 보낼 말을 쓰세요"}
function draw(force){var tot=drawList();drawMine();drawCard();drawAsk();drawFilt();if(MODE==="conv")drawConv(force);drawHead(tot);canSend()}
// chatSeenAll: up to when 「전체」 (every room in one line of time, no filter on) was on screen; the office hides the lead's
// bubble with it, as it hides a room's bubbles with chatSeen
function markSeen(){if(!OPEN||MODE!=="conv"||document.hidden)return;
  if(!CONV&&!FILT){var al=allEntries(),z=al.length?al[al.length-1].at:"";if(z&&LS("chatSeenAll","")!==z)SV("chatSeenAll",z)}
  var x=entries(CONV);if(!x.length)return;SEEN=SEEN||{};var a=x[x.length-1].at;if(SEEN[CONV]!==a){SEEN[CONV]=a;SV("chatSeen",SEEN);draw()}}

/* 보내기 */
function cid(){return "c"+Date.now().toString(36)+Math.random().toString(36).slice(2,6)}
function post(p){if(DEMO)return new Promise(function(r){setTimeout(function(){var l=demoFeed[String(p.no)]=demoFeed[String(p.no)]||[];l.push({id:"say-"+p.cid,cid:p.cid,at:localIso(),dir:"사용자 → 팀장",kind:p.act?"결정":"지시",subject:p.text||p.act||"그림",body:p.text,act:p.act,imgs:p.imgs});r(true)},400)});
  // the question's words go along: the server refuses (409) an answer whose question changed since (review 207 #1)
  return fetch("say",{method:"POST",keepalive:!!p.keep,headers:{"Content-Type":"application/json"},body:JSON.stringify({no:p.no,text:p.text,act:p.act||"",cid:p.cid,imgs:p.imgs,answer:!!p.answer,to:p.to||"",pick:p.pick||null,ask:p.ask==null?null:p.ask,q:p.q==null?null:p.q})}).then(function(r){if(r.ok)return true;if(r.status!==409)return r.status;
    return r.json().then(function(j){return j&&j.why==="answered"?"answered":j&&j.why==="going"?{going:j.cid||""}:409},function(){return 409})}).catch(function(){return false})} // 409 answered: another page answered it first; going: it is on its way
function send(p){var rw=p.to==="lead"?null:roomWorker(p.no);p.state="sending";p.at=p.at||localIso();p.dir=rw?"사용자 → 팀원":"사용자 → 팀장";if(rw)p.who=rw.name;p.kind=p.act?"결정":"지시";p.subject=p.text||p.act;p.body=p.text;if(p.q){if(p.answer)p.decide=p.q;else p.about=p.q}
  if(PEND.indexOf(p)<0)PEND.push(p);if(p.no===CONV)toBottom(true);draw();
  return post(p).then(function(r){var ok=r===true,k=p.ask!=null?akey(p.no,p.ask):"";
    if(!ok&&k)delete SENT[k]; /* not sent: the question comes back */
    var going=r&&typeof r==="object";
    if(r==="answered"||going){PEND=PEND.filter(function(q){return q!==p});if(k){SENT[k]=p.q;if(going)GOING[k]=r.going}back(p,"other");
      hint(going?"다른 창에서 이 질문의 답을 보내는 중입니다. 가지 못하면 질문이 다시 나옵니다.":"다른 창에서 이미 답한 질문입니다. 그 답이 팀장에게 갔습니다.");draw();return false}
    if(r===409||r===413){PEND=PEND.filter(function(q){return q!==p}); // nothing went: the words come back to the box, the question says why
      if(r===409&&k)staleSet(k,p.word||clean(p.text)||upload(p.imgs),p.q,"changed");
      back(p,r===409?"changed":"");
      hint(r===409?"질문이 바뀌어 답을 보내지 않았습니다. 새 질문을 보고 다시 고르세요.":"글이 너무 깁니다. 12,000자 안으로 나눠서 보내세요.",true);draw();return false}
    p.state=ok?"sent":"failed";if(!ok&&isSess(p.from)&&CONV===p.from)hint(p.no+"번 정할 것에 쓴 답을 팀장에게 보내지 못했습니다. 다시 보내기를 누르세요.",true);draw();if(p.no===CONV&&ok)toBottom();if(DEMO&&ok){PEND=PEND.filter(function(q){return q!==p});draw()}return ok})}
// words refused or overtaken come back where they were written, with the band of their question (stale: why it sends
// nothing now) so Enter does not make them plain words to the room's worker (review 207b #2)
function back(p,stale){if(p.act||!(p.text||(p.imgs||[]).length))return;var r=p.answer&&p.ask!=null?{no:p.no,id:p.ask,q:p.q,stale:stale||""}:null;
  var pics=(p.imgs||[]).map(function(u){return {url:u,preview:u,html:isHtml(u),name:hvName(u)}});
  var at=p.from!=null?p.from:p.no; // the room it was written in (전체 answers a card's question too)
  if(CONV===at){if(TA.value.trim()||PICS.length)return;TA.value=p.text||"";PICS=pics;drawPics();grow();if(r){REPLY=r;drawReply()}return}
  if(!(DRAFT[at]||"").trim()){DRAFT[at]=p.text||"";RDRAFT[at]=r}}
function upload(l){var h=(l||[]).filter(isHtml).length,n=(l||[]).length-h;return [n?"그림 "+n+"장":"",h?"HTML "+h+"개":""].filter(Boolean).join(" · ")}
// an answer to a card's question goes to the 팀장 from any room, a session's too (review 218 #1): only plain words go to the session
function sendNow(){var v=TA.value.replace(/\s+$/,"").replace(/^\s*\n/,"");if(isSess(CONV)&&!REPLY)return sessSend(v.trim());if(PICS.some(function(x){return !x.url}))return;if(!v.trim()&&!PICS.length)return;
  if(v.trim().length>12000){hint("글이 너무 깁니다. 12,000자 안으로 나눠서 보내세요.",true);return} // the server cuts nothing without a word: it refuses (413)
  if(REPLY&&REPLY.stale){hint(staleReply(REPLY),true);return}
  if(REPLY&&HOLD[akey(REPLY.no,REPLY.id)]){hint("고른 답을 보내는 중입니다. 바꾸려면 되돌리기를 누르세요.",true);return} // the held pick is the answer; the words stay (review 207c)
  var p={cid:cid(),no:CONV,from:CONV,text:v.trim(),imgs:PICS.map(function(x){return x.url})};
  if(REPLY){p.no=REPLY.no;p.answer=true;p.to="lead";p.ask=REPLY.id;p.q=REPLY.q;SENT[akey(REPLY.no,REPLY.id)]=REPLY.q;REPLY=null;drawReply()} // the band names the question it answers
  if(!CONV&&FILT)setFilt(""); // a word said in 전체 has no tag yet: back to 모두 so it is seen
  TA.value="";DRAFT[CONV]="";suggest();PICS=[];drawPics();grow();send(p);TA.focus()}
// a button answer (보류 · 추천대로 해) answers the card's question, which the 팀장 wrote: it goes to the 팀장 from any room
window.say=function(no,text,act){return send({cid:cid(),no:+no||0,text:text||"",act:act||"",to:act?"lead":"",imgs:[]})};
window.sayTarget=function(no){pick(no||0,false)};
function canSend(){$("chSend").disabled=(isSess(CONV)&&!REPLY&&!sessInfo(CONV).can)||(!TA.value.trim()&&!PICS.length)||PICS.some(function(x){return !x.url})}
function grow(){TA.style.height="auto";TA.style.height=Math.min(TA.scrollHeight,160)+"px";canSend()}

/* 그림 */
function hint(t,bad){HINT.textContent=t||HINT0;HINT.className="chat-hint"+(bad?" err":"");if(t)setTimeout(function(){if(HINT.textContent===t){HINT.textContent=HINT0;HINT.className="chat-hint"}},6000)}
function drawPics(){$("chPics").innerHTML=PICS.map(function(x,i){var nm=x.html?"HTML":"그림";return '<div class="pic'+(x.url?"":" up")+(x.html?" doc":"")+'">'+(x.html?'<span class="dn" title="'+e(x.name)+'"><b>HTML</b>'+e(x.name)+'</span>':'<button type="button" class="pm" data-mark="'+i+'" title="눌러서 그림 위에 표시하기" aria-label="그림 '+(i+1)+' 위에 표시하기"><img src="'+e(x.preview)+'" alt="넣은 그림 '+(i+1)+'"></button>')+(x.url?"":'<span class="w">올리는 중</span>')+'<button type="button" class="x" data-unpic="'+i+'" aria-label="'+nm+' '+(i+1)+' 빼기">×</button></div>'}).join("");canSend()}
function htmlFile(f){return f.type==="text/html"||/\.html?$/i.test(f.name||"")}
function addFiles(files){[].slice.call(files||[]).forEach(function(f){
  var page=htmlFile(f);
  if(page&&isSess(CONV)){hint("세션에는 그림만 보낼 수 있습니다. png · jpg · webp 를 넣으세요.",true);return}
  if(!page&&!/^image\/(png|jpeg|webp)$/.test(f.type)){hint("png · jpg · webp 그림과 HTML 파일만 넣을 수 있습니다. 다른 형식은 바꿔서 넣으세요.",true);return}
  if(page&&f.size>50*1024*1024){hint("50MB 넘는 HTML 파일은 보낼 수 없습니다. 줄여서 다시 넣으세요.",true);return}
  if(!page&&f.size>10*1024*1024){hint("10MB 넘는 그림은 보낼 수 없습니다. 줄여서 다시 넣으세요.",true);return}
  if(PICS.length>=6){hint("그림 · HTML 은 한 번에 6개까지 보낼 수 있습니다.",true);return}
  var x=page?{html:true,name:f.name||"HTML"}:{preview:URL.createObjectURL(f)};PICS.push(x);drawPics();
  var up=DEMO?Promise.resolve({url:page?"demo.html":x.preview}):fetch("upload",{method:"POST",headers:{"Content-Type":page?"text/html":f.type},body:f}).then(function(r){if(!r.ok)throw r.status;return r.json()});
  up.then(function(j){x.url=j.url;drawPics()}).catch(function(){PICS=PICS.filter(function(y){return y!==x});drawPics();hint((page?"HTML 파일":"그림")+"을 올리지 못했습니다. 다시 넣으세요.",true)})})}

/* 이벤트 */
$("chTab").addEventListener("click",function(){setOpen(true);TA.focus()});
$("chFold").addEventListener("click",function(){setOpen(false);$("chTab").focus()});
$("chBack").addEventListener("click",function(){if(MODE!=="conv"){setMode("conv");TA.focus()}else pick(0,true)});
$("chListBtn").addEventListener("click",function(){setMode("list");var f=$("chList").querySelector(".cur")||$("chList").querySelector("button");if(f)f.focus()});
$("chMine").addEventListener("click",function(){window.boardOpenMine()});
function convClick(ev){var b=ev.target.closest("[data-conv]");if(b){ev.stopPropagation();HIT=b.dataset.hit||null;pick(+b.dataset.conv,MODE!=="conv");showHit()}}
// a found word: its room opens scrolled to it, marked for a moment
function showHit(){if(!HIT)return;var el=LOG.querySelector('[data-id="'+HIT+'"],[data-mail="'+HIT+'"]');HIT=null;if(!el)return;el.scrollIntoView({block:"center"});el.classList.add("hit");setTimeout(function(){el.classList.remove("hit")},2400)}
$("chQ").addEventListener("input",function(){Q=this.value;drawList()});
$("chDecided").addEventListener("click",function(){DECV=!DECV;this.setAttribute("aria-pressed",DECV);$("chQ").placeholder=DECV?"정한 것에서 찾기":"말 · 답 찾기";drawList()});
$("chQ").addEventListener("keydown",function(ev){if(ev.key==="ArrowDown"){var b=$("chList").querySelector("button");if(b){ev.preventDefault();b.focus()}}else if(ev.key==="Escape"&&this.value){ev.preventDefault();this.value="";Q="";drawList()}});
$("chList").addEventListener("click",convClick);
$("chMineList").addEventListener("click",function(ev){if(!ev.target.closest("[data-mother]"))return;ev.stopImmediatePropagation();MOPEN=!MOPEN;drawMine();var b=$("chMineList").querySelector("[data-mother]");if(b)b.focus()});
$("chMineList").addEventListener("click",convClick);
$("chList").addEventListener("keydown",function(ev){var bs=[].slice.call(this.querySelectorAll("button")),i=bs.indexOf(document.activeElement);if(i<0)return;
  var j=ev.key==="ArrowDown"?i+1:ev.key==="ArrowUp"?i-1:ev.key==="Home"?0:ev.key==="End"?bs.length-1:-9;if(j===-9)return;ev.preventDefault();(bs[Math.max(0,Math.min(bs.length-1,j))]).focus()});
$("chCard").addEventListener("click",function(ev){var b=ev.target.closest("[data-info]");if(b){cardOpen(!INFO,false,"[data-info]");return}
  var ol=ev.target.closest("[data-oldlinks]");if(ol){var n=+ol.dataset.oldlinks;OLDOPEN[n]=!OLDOPEN[n];drawCard();var f=$("chCard").querySelector('[data-oldlinks="'+n+'"]');if(f)f.focus();return}
  if(b=ev.target.closest("[data-cchide]")){window.setAway([+b.dataset.cchide],true);return}
  if(b=ev.target.closest("[data-goto]")){pick(+b.dataset.goto,false);if(window.boardSelect)window.boardSelect(+b.dataset.goto);return}});
// a card's link or a picture in the talk opens over the board (닫기 · Esc), not in a new tab; ⌘/ctrl-click still opens a tab
$("chPanel").addEventListener("click",function(ev){var a=ev.target.closest("a[data-view]");if(a&&window.BoardLightbox&&BoardLightbox.isPic(a))return; // pictures: lightbox.js
  if(a&&window.boardView&&!(ev.metaKey||ev.ctrlKey)){ev.preventDefault();window.boardView(a.getAttribute("href"),a.textContent.trim()||"그림",CONV?CONV+"번":"전체")}});
$("chCompose").addEventListener("click",function(ev){var u=ev.target.closest("[data-unpic]");if(u){PICS.splice(+u.dataset.unpic,1);drawPics();TA.focus();return}
  var mk=ev.target.closest("[data-mark]");if(mk){markPic(+mk.dataset.mark);return}
  if(ev.target.closest("#chToX")){pick(0,true);return} // the card leaves the box; its words stay in its room with their question (review 207c)
  var c=ev.target.closest("[data-conv]");if(c){ev.preventDefault()}});
$("chFilt").addEventListener("click",function(ev){if(ev.target.closest("[data-fmore]")){FMORE=!FMORE;drawFilt();return}var b=ev.target.closest("[data-filt]");if(b)setFilt(b.dataset.filt)});
$("chFilt").addEventListener("keydown",function(ev){var bs=[].slice.call(this.querySelectorAll("button")),i=bs.indexOf(document.activeElement);if(i<0)return;
  var j=ev.key==="ArrowRight"?i+1:ev.key==="ArrowLeft"?i-1:ev.key==="Home"?0:ev.key==="End"?bs.length-1:-9;if(j===-9)return;ev.preventDefault();bs[Math.max(0,Math.min(bs.length-1,j))].focus()});
$("chSend").addEventListener("click",sendNow);
$("chAttach").addEventListener("click",function(){$("chFile").click()});
$("chFile").addEventListener("change",function(){addFiles(this.files);this.value="";TA.focus()});
TA.addEventListener("input",function(){grow();suggest()});
TA.addEventListener("keydown",function(ev){if(ev.key==="Enter"&&!ev.shiftKey&&!ev.isComposing&&ev.keyCode!==229){ev.preventDefault();sendNow()}});
TA.addEventListener("paste",function(ev){var fs=[].slice.call((ev.clipboardData||{}).files||[]).filter(function(f){return /^image\//.test(f.type)||htmlFile(f)});if(fs.length){ev.preventDefault();addFiles(fs)}});
var P=$("chPanel"),dz=0;
P.addEventListener("dragenter",function(ev){if([].indexOf.call(ev.dataTransfer.types||[],"Files")<0)return;ev.preventDefault();dz++;$("chCompose").classList.add("drop");hint("여기에 놓으면 그림 · HTML 이 들어갑니다")});
P.addEventListener("dragover",function(ev){if([].indexOf.call(ev.dataTransfer.types||[],"Files")>=0)ev.preventDefault()});
P.addEventListener("dragleave",function(){if(--dz<=0){dz=0;$("chCompose").classList.remove("drop");hint()}});
P.addEventListener("drop",function(ev){if(!ev.dataTransfer.files.length)return;ev.preventDefault();dz=0;$("chCompose").classList.remove("drop");hint();if(MODE!=="conv")setMode("conv");addFiles(ev.dataTransfer.files)});
["wheel","touchmove"].forEach(function(n){LOG.addEventListener(n,function(){if(INFO)cardOpen(false,false)},{passive:true})}); // back to the talk: 자세히 folds
LOG.addEventListener("scroll",function(){if(nearBottom())$("chNew").hidden=true});
$("chNew").addEventListener("click",function(){toBottom();LOG.focus()});
LOG.addEventListener("click",function(ev){var t=ev.target,b;
  if(b=t.closest("[data-conv]")){pick(+b.dataset.conv,false);return}
  if(b=t.closest("[data-fold]")){EXP[b.dataset.fold]=!EXP[b.dataset.fold];drawConv(true);return}
  if(b=t.closest("[data-sretry]")){var sp=SPEND.filter(function(q){return q.cid===b.dataset.sretry})[0];if(sp)sessPost(sp);return}
  if(b=t.closest("[data-filt]")){setFilt(b.dataset.filt);return}
  if(b=t.closest("[data-mid]")){MIDX[b.dataset.mid]=!MIDX[b.dataset.mid];drawConv(true);return}
  if(b=t.closest("[data-wlx]")){WLX[b.dataset.wlx]=!WLX[b.dataset.wlx];drawConv(true);return}
  if(b=t.closest("[data-lvx]")){LIVEX[b.dataset.lvx]=!LIVEX[b.dataset.lvx];liveSigs={};drawLive();return}
  if(b=t.closest("[data-mail]")){MAILX[b.dataset.mail]=!MAILX[b.dataset.mail];drawConv(true);return}
  if(b=t.closest("[data-retry]")){var no=+b.dataset.no||0,p=PEND.filter(function(q){return q.cid===b.dataset.retry})[0];
    // a line failed before this page: it goes again as it went the first time, to whom and for which question (x.again, review 207 #4)
    if(!p){var x=entries(no).filter(function(y){return (y.cid||y.id)===b.dataset.retry})[0];
      if(x){var said=(x.body||x.subject||"").replace(FAILSUF,""),ag=x.again;
        if(!ag)p={cid:x.cid||cid(),no:no,text:said,act:x.act||(x.kind==="결정"&&!x.body?said:""),imgs:x.imgs||[],at:x.at};
        else{var made=(ag.act&&said===ag.act)||/^(결정 다르게: )?(그림 \d+장|HTML \d+개)( · HTML \d+개)?$/.test(said); // words the server made, not typed
          p={cid:x.cid||cid(),no:no,text:x.body||(ag.pick||!made?said:""),act:ag.act||"",imgs:x.imgs||[],at:x.at,to:ag.to||"",ask:ag.ask,q:ag.q,answer:!!ag.answer,pick:ag.pick||null}}}}
    if(p)send(p);return}
})
LOG.addEventListener("keydown",function(ev){if(["ArrowDown","ArrowUp","Home","End"].indexOf(ev.key)<0)return;var fs=[].slice.call(LOG.querySelectorAll(".msgf")),i=fs.indexOf(document.activeElement);
  ev.preventDefault();var j=ev.key==="Home"?0:ev.key==="End"?fs.length-1:i<0?(ev.key==="ArrowUp"?fs.length-1:0):i+(ev.key==="ArrowDown"?1:-1);var f=fs[Math.max(0,Math.min(fs.length-1,j))];if(f){f.focus();f.scrollIntoView({block:"nearest"})}});
// a card in the kanban · graph (or a desk in the office) turns the talk to that card; 「이 일에 말하기」 also puts the cursor in the box
document.addEventListener("click",function(ev){var t=ev.target.closest("[data-talk]");
  if(t){ev.stopPropagation();ev.preventDefault();pick(+t.dataset.talk,true);return}
  if(root.contains(ev.target))return;
  if(ev.target.closest("[data-act],a,button,[data-fold]"))return;var c=ev.target.closest(".page [data-no]");if(c){pick(+c.dataset.no,false);return}
  var g=ev.target.closest(".task[data-id^='c:']");if(g)pick(+g.dataset.id.slice(2),false)},true);
// the office says whether it marked a penguin for this talk (office.js markedPost): the head's diamond shows only then
var PEN={no:null,on:false}; // the office marked the penguin of this talk (blue diamond)
function markHead(){$("chHead").classList.toggle("pen",PEN.on&&PEN.no===CONV)}
addEventListener("message",function(ev){if(ev.origin===location.origin&&ev.data&&ev.data.board==="marked"){PEN={no:isSess(ev.data.no)?ev.data.no:+ev.data.no,on:!!ev.data.on};markHead()}});
addEventListener("message",function(ev){if(ev.origin===location.origin&&ev.data&&ev.data.board==="pick"){pick(ev.data.no,false);if(!OPEN)setOpen(true)}}); // a press in the office (a desk) opens the folded chat too
document.addEventListener("visibilitychange",markSeen);
// 현황판이 다시 그릴 때(events) 함께 다시 그림
var orig=window.render;window.render=function(d){orig(d);if(!SEEN){SEEN={};var t0=localIso().slice(0,10)+"T00:00:00";convs().forEach(function(no){var x=entries(no).filter(function(y){return y.at<t0});if(x.length)SEEN[no]=x[x.length-1].at;else SEEN[no]=t0>((entries(no)[0]||{}).at||"")?t0:""});SV("chatSeen",SEEN);MARK[CONV]=SEEN[CONV]||"";JUMP=true}if(!window.__holdResumed){window.__holdResumed=1;holdResume()}draw();jumpNew();markSeen()};
TA.value=DRAFT[CONV]||"";

/* ?demo=many: 카드 10개 · 말 50개, 실제로 보내지 않음 */
var DEMO_ITEMS=[],DEMO_TOPICS=[];
if(DEMO){var T=["주문 목록 정렬 고침","상품 표 열 구성 시안","현황판 사무실 보기","검색창 자동 완성","가입 비교 화면","주간 매출 요약","release v1.2.0 묶음","앱 새 판 배포","권한 설정 문구 다듬기","메일 알림 묶어 보내기"];
  var st=["run","ready","wait","run","done","run","ready","user","run","todo"];DEMO_ITEMS=T.map(function(t,i){return {no:90+i,title:t,state:st[i]}});demoFeed={};
  var base=new Date();base.setDate(base.getDate()-1);base.setHours(15,2,0,0);var at=function(m){var d=new Date(base.getTime()+m*6e4);return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes())+":00"};
  var M=function(no,m,dir,kind,s,b,x){var l=demoFeed[no]=demoFeed[no]||[];var o={id:"d"+no+"-"+m+"-"+l.length,at:at(m),dir:dir,kind:kind,subject:s};if(b)o.body=b;if(x)for(var k in x)o[k]=x[k];l.push(o)};
  M(0,0,"사용자 → 팀장","지시","오늘 할 일 정리해 줘");
  M(0,1,"팀장 → 사용자","답","오늘 할 일은 세 가지입니다.","오늘 할 일은 세 가지입니다.\n\n1. **주문 목록** 정렬 고침 — 팀원이 고치는 중\n2. 상품 표 열 구성 시안 — 사용자 허락 기다림\n3. release v1.2.0 묶음 — 검사 통과 뒤 합침\n\n자세한 것은 카드마다 붙여 두었습니다.");
  M(0,1,"사용자 → 팀장","지시","2번 시안 지금 볼 수 있어?");
  M(0,2,"팀장 → 사용자","답","네, 비교 페이지를 열어 두었습니다.","네, 비교 페이지를 열어 두었습니다: [비교 페이지](/f/board-chat/compare.html)\n\n| 안 | 바뀌는 것 | 추천 |\n| --- | --- | --- |\n| 지금 | 열 다섯 개 고정 | |\n| 새 안 | 맨 왼쪽 · 맨 오른쪽 고정, 가운데 접기 | **추천** |\n\n정할 것\n1. 새 안으로 갈까요? 추천: 새 안. 넓은 화면에서 이름 열이 안 잘립니다.");
  for(var i=0;i<6;i++)M(0,60*18+i*7,i%2?"팀장 → 사용자":"사용자 → 팀장",i%2?"답":"지시",i%2?"확인했습니다. "+["dev 에 올렸습니다.","팀원에게 넘겼습니다.","내일 아침에 다시 보겠습니다."][i>>1]:["dev 에 올려 줘","가입 비교 화면 마저 해 줘","오늘은 여기까지"][i>>1]);
  M(0,60*18+50,"팀장 → 사용자","답","배포 순서를 적었습니다.","배포 순서를 적었습니다.\n\n```\nnpm ci\nnpm test\n```\n\n- 검사가 끝나면 `release/v1.2.0` 에 합칩니다\n- 앱 파일은 바뀌지 않아 **앱 새 판은 필요 없습니다**\n\n"+Array(14).join("이어지는 설명 줄입니다. 긴 답도 접지 않고 다 보입니다.\n"));
  var left=50-[].concat.apply([],Object.keys(demoFeed).map(function(k){return demoFeed[k]})).length;
  for(var n=0;n<left;n++){var no=90+n%10,m=n*13+5,r=n%4;M(no,m,r===0?"팀장 → 팀원":r===1?"팀원 → 팀장":r===2?"사용자 → 팀장":"팀장 → 사용자",r===0?"지시":r===1?"소식":r===2?"지시":"답",
    r===0?"[조사] 원인 찾아서 알려 줘":r===1?"[고치기] 원인은 정렬 기준이 날짜 대신 이름인 것입니다. 고치는 중입니다.":r===2?"이거 언제 끝나?":"30분 안에 끝납니다. 검사까지 마치면 이 카드에 알리겠습니다.")}
  M(91,60*19,"팀장 → 사용자","답","시안 두 가지를 만들었습니다.","시안 두 가지를 만들었습니다.\n\n정할 것\n1. 맨 왼쪽 열을 고정할까요? 추천: 고정. 이름이 늘 보입니다.\n2. 가운데 열은 접어 둘까요? 추천: 접기.");
  SEEN={};Object.keys(demoFeed).forEach(function(k){if(+k%3)SEEN[k]=demoFeed[k][0].at});SV("chatSeen",SEEN)}

/* 패널 폭 조절: 판 쪽 가장자리를 끌기 · 화살표 키 · 두 번 눌러 원래 폭 */
var GRIP=document.createElement("div");GRIP.className="chat-grip";GRIP.tabIndex=0;GRIP.setAttribute("role","separator");GRIP.setAttribute("aria-orientation","vertical");
GRIP.setAttribute("aria-label","대화 패널 폭");GRIP.title="끌어서 폭 조절 · 두 번 누르면 원래 폭";P.appendChild(GRIP);
GRIP.addEventListener("pointermove",function(e){GRIP.style.setProperty("--edge-y",Math.round(e.clientY-GRIP.getBoundingClientRect().top)+"px")});
function wmax(){return Math.max(320,Math.min(1000,innerWidth-480))}
function setW(w,save){if(w==null){document.documentElement.style.removeProperty("--chatw");if(save)SV("chatW",null)}
  else{w=Math.round(Math.max(320,Math.min(wmax(),w)));document.documentElement.style.setProperty("--chatw",w+"px");GRIP.setAttribute("aria-valuenow",w);if(save)SV("chatW",w)}
  dispatchEvent(new Event("resize"))}
var W0=LS("chatW",null);if(W0)setW(W0,false);
GRIP.addEventListener("pointerdown",function(ev){ev.preventDefault();GRIP.setPointerCapture(ev.pointerId);document.body.classList.add("chat-resizing");
  function at(e){return LEFT?e.clientX:innerWidth-e.clientX}
  function mv(e){setW(at(e),false)}
  function up(e){GRIP.releasePointerCapture(ev.pointerId);GRIP.removeEventListener("pointermove",mv);GRIP.removeEventListener("pointerup",up);document.body.classList.remove("chat-resizing");setW(at(e),true)}
  GRIP.addEventListener("pointermove",mv);GRIP.addEventListener("pointerup",up)});
GRIP.addEventListener("dblclick",function(){setW(null,true)});
GRIP.addEventListener("keydown",function(e){var cur=P.getBoundingClientRect().width;if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();setW(cur+((e.key==="ArrowLeft")!==LEFT?20:-20),true)}});

setOpen(OPEN);setMode(MODE==="list"||MODE==="mine"?MODE:"conv");if(window.boardSelect)window.boardSelect(CONV);if(DEMO&&window.last)draw();
// the tray, the 결정함 and the band: a choice is held for a moment (되돌리기), then goes to the lead
function askClick(ev){var b=ev.target.closest("[data-pick],[data-pact],[data-undo],[data-reply],[data-unreply],[data-asktog],[data-side],[data-unstale]");if(!b)return;ev.stopPropagation();ev.preventDefault();
  if(b.dataset.unstale){delete STALE[b.dataset.unstale];staleSave();draw();return}
  if(b.dataset.asktog!=null){ASKFOLD=!ASKFOLD;SV("chatAskFold",ASKFOLD);drawAsk();var f=$("chAsk").querySelector("[data-asktog]");if(f)f.focus();return}
  if(b.dataset.undo){undoPick(b.dataset.undo);return}
  if(b.dataset.unreply!=null){setReply(null);return}
  if(b.dataset.reply){var k=b.dataset.reply,no=+k.split("|")[0];if(!CONV||CONV!==no){/* 전체 keeps its place: the band says which card */}setReply(k);return}
  if(b.dataset.side){sideBySide(b.dataset.side,b.dataset.at);return}
  var k2=b.dataset.k,a=k2.split("|"),q=askOf(a[0],a.slice(1).join("|"));if(!q)return;
  var seen=(b.closest("[data-q]")||{dataset:{}}).dataset.q; // the words drawn with the button (review 207b #3)
  if(b.dataset.pick!=null){var c=BoardKinds.choicesOf(q),o=c&&c.opts.filter(function(x){return x.v===b.dataset.pick})[0];if(o)holdPick(k2,o,null,seen)}else holdPick(k2,null,b.dataset.pact,seen)}
["chAsk","chMineList","chCompose"].forEach(function(id){$(id).addEventListener("click",askClick,true)});
$("chAsk").addEventListener("click",convClick); // the card's name above a question in 전체 opens its room
// 9: marks on a picture before it goes (네모 · 화살표 · 번호), drawn at the picture's own size and put in its place
function markPic(i){var x=PICS[i];if(!x||x.html||!x.url)return;var im=new Image();im.onload=function(){
  var m=document.createElement("div");m.className="chat-side chat-mark";m.setAttribute("role","dialog");m.setAttribute("aria-modal","true");m.setAttribute("aria-label","그림 위에 표시하기");
  m.innerHTML='<div class="sbx"><div class="sh"><div class="tools" role="toolbar" aria-label="표시 도구"><button type="button" class="cb out sm" data-tool="box" aria-pressed="true">네모</button><button type="button" class="cb out sm" data-tool="arrow" aria-pressed="false">화살표</button><button type="button" class="cb out sm" data-tool="num" aria-pressed="false">번호</button>'+
    '<button type="button" class="cb ghost sm" data-undo-mark disabled>되돌리기</button></div><span class="sp"></span><button type="button" class="cb ghost sm" data-mx>취소</button><button type="button" class="cb pri sm" data-mok>다 그림</button></div><div class="cv"><canvas></canvas></div></div>';
  root.appendChild(m);var cv=m.querySelector("canvas"),c=cv.getContext("2d"),W=im.naturalWidth,H=im.naturalHeight,lw=Math.max(3,Math.round(Math.max(W,H)/300)),tool="box",S=[],cur=null,n=0;cv.width=W;cv.height=H;
  function pt(ev){var r=cv.getBoundingClientRect();return [(ev.clientX-r.left)*W/r.width,(ev.clientY-r.top)*H/r.height]}
  function one(s){c.strokeStyle=c.fillStyle="#e5484d";c.lineWidth=lw;c.lineCap=c.lineJoin="round";
    if(s.t==="box"){c.strokeRect(Math.min(s.a[0],s.b[0]),Math.min(s.a[1],s.b[1]),Math.abs(s.b[0]-s.a[0]),Math.abs(s.b[1]-s.a[1]))}
    else if(s.t==="arrow"){var dx=s.b[0]-s.a[0],dy=s.b[1]-s.a[1],l=Math.hypot(dx,dy)||1,h=lw*5,ux=dx/l,uy=dy/l;c.beginPath();c.moveTo(s.a[0],s.a[1]);c.lineTo(s.b[0],s.b[1]);c.stroke();
      c.beginPath();c.moveTo(s.b[0],s.b[1]);c.lineTo(s.b[0]-ux*h-uy*h*.6,s.b[1]-uy*h+ux*h*.6);c.lineTo(s.b[0]-ux*h+uy*h*.6,s.b[1]-uy*h-ux*h*.6);c.closePath();c.fill()}
    else{var r2=lw*5;c.beginPath();c.arc(s.a[0],s.a[1],r2,0,7);c.fill();c.fillStyle="#fff";c.font="700 "+Math.round(r2*1.2)+"px sans-serif";c.textAlign="center";c.textBaseline="middle";c.fillText(String(s.n),s.a[0],s.a[1]+1)}}
  function paint(){c.clearRect(0,0,W,H);c.drawImage(im,0,0);S.forEach(one);if(cur)one(cur);m.querySelector("[data-undo-mark]").disabled=!S.length}
  paint();
  cv.addEventListener("pointerdown",function(ev){ev.preventDefault();var p=pt(ev);if(tool==="num"){S.push({t:"num",a:p,n:++n});paint();return}cur={t:tool,a:p,b:p};cv.setPointerCapture(ev.pointerId)});
  cv.addEventListener("pointermove",function(ev){if(!cur)return;cur.b=pt(ev);paint()});
  cv.addEventListener("pointerup",function(){if(!cur)return;if(Math.hypot(cur.b[0]-cur.a[0],cur.b[1]-cur.a[1])>lw*2)S.push(cur);cur=null;paint()});
  var close=function(){m.remove();document.removeEventListener("keydown",esc,true)},esc=function(ev){if(ev.key==="Escape"){ev.stopPropagation();close()}};
  document.addEventListener("keydown",esc,true);
  m.addEventListener("click",function(ev){var b=ev.target.closest("button");if(ev.target===m){close();return}if(!b)return;
    if(b.dataset.tool){tool=b.dataset.tool;[].forEach.call(m.querySelectorAll("[data-tool]"),function(y){y.setAttribute("aria-pressed",y===b)});return}
    if(b.hasAttribute("data-undo-mark")){var z=S.pop();if(z&&z.t==="num")n--;paint();return}
    if(b.hasAttribute("data-mx")){close();return}
    if(b.hasAttribute("data-mok")){if(!S.length){close();return}b.disabled=true;cv.toBlob(function(bl){var pv=URL.createObjectURL(bl);
      (DEMO?Promise.resolve({url:pv}):fetch("upload",{method:"POST",headers:{"Content-Type":"image/png"},body:bl}).then(function(r){if(!r.ok)throw r.status;return r.json()}))
        .then(function(j){x.url=j.url;x.preview=pv;drawPics();close();TA.focus()}).catch(function(){b.disabled=false;hint("표시한 그림을 올리지 못했습니다. 다시 누르세요.",true)})},"image/png")}});
  };im.src=x.preview||x.url}
// a question's pictures side by side, large, over the board (a press outside or Esc closes)
function sideBySide(k,at){var a=k.split("|"),q=askOf(a[0],a.slice(1).join("|"));if(!q)return;var c=BoardKinds.choicesOf(q),os=c?c.opts.filter(function(o){return o.img}):[],seen=q.q;if(!os.length)return;
  var m=document.createElement("div");m.className="chat-side";m.setAttribute("role","dialog");m.setAttribute("aria-modal","true");m.setAttribute("aria-label",clean(q.q));
  m.innerHTML='<div class="sbx"><div class="sh"><b>'+e(clean(q.q))+'</b><button type="button" class="ib" data-sx aria-label="닫기">'+ICON.x+'</button></div><div class="sg'+(os.length>2?" three":"")+'">'+os.map(function(o){
    return '<figure'+(o.v===at?' class="at"':'')+'><img src="'+e(BoardKinds.link(o.img))+'" alt="'+e(anOf(o.v)+" 그림")+'"><figcaption><b>'+e(o.v)+'</b> '+e(o.label)+(o.rec?' <span class="bdg sm rec">추천</span>':'')+
      '<button type="button" class="cb '+(o.rec?"pri":"out")+' sm" data-spick="'+e(o.v)+'">'+e(o.v)+ro(o.v)+' 정하기</button></figcaption></figure>'}).join("")+'</div></div>';
  var close=function(){m.remove();document.removeEventListener("keydown",esc,true)},esc=function(ev){if(ev.key==="Escape"){ev.stopPropagation();close()}};
  m.addEventListener("click",function(ev){var p=ev.target.closest("[data-spick]");if(p){var o=os.filter(function(x){return x.v===p.dataset.spick})[0];close();holdPick(k,o,null,seen);return} // the question it showed (review 207b #3)
    if(ev.target===m||ev.target.closest("[data-sx]"))close()});
  document.addEventListener("keydown",esc,true);root.appendChild(m);var f=m.querySelector("[data-sx]");if(f)f.focus()}
// the kanban's 「정하기」: the card room with its decision open
window.boardDecide=function(no){pick(+no,false);ASKFOLD=false;INFO=false;draw();if(!OPEN)setOpen(true)};

})();
