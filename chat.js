// 오른쪽 채팅 패널. index.html loads it only with ?chat=2 until the user approves.
// Reads the board's globals (last, FEED) and takes over say()/sayTarget(), so the board's decision buttons and
// 「이 일에 말하기」 land here. Sending is POST /say (with cid · imgs), pictures go first to POST /upload.
(function(){
var DEMO=/[?&]demo=many\b/.test(location.search);
var K=DEMO?"demo-":"";
var LS=function(k,d){try{var v=JSON.parse(localStorage.getItem(K+k));return v==null?d:v}catch(e){return d}};
var SV=function(k,v){try{localStorage.setItem(K+k,JSON.stringify(v))}catch(e){}};
var OPEN=LS("chatOpen",true),CARDFOLD=LS("chatCardFold",false),CONV=LS("chatConv",0),MODE=LS("chatMode","conv"),SEEN=LS("chatSeen",null),DONE=LS("chatChips",{});
var PEND=[],PICS=[],MAILX={},DRAFT={},lastSig="",lastCount={},demoFeed=null;
function $(id){return document.getElementById(id)}
function e(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function pad(n){return ("0"+n).slice(-2)}
function hhmm(x){var d=new Date(x);return pad(d.getHours())+":"+pad(d.getMinutes())}
function day(x){var d=new Date(x);return d.getFullYear()+"-"+d.getMonth()+"-"+d.getDate()}
function dayName(x){var d=new Date(x),t=new Date();t.setHours(0,0,0,0);var dd=new Date(d);dd.setHours(0,0,0,0);var n=Math.round((t-dd)/864e5);
  return n===0?"오늘":n===1?"어제":(d.getMonth()+1)+"월 "+d.getDate()+"일 ("+"일월화수목금토"[d.getDay()]+")"}
function whenShort(x){var d=new Date(x),t=new Date();return day(x)===day(t)?hhmm(x):(d.getMonth()+1)+"/"+d.getDate()}
function localIso(){var d=new Date();return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes())+":"+pad(d.getSeconds())}
function who(x){return /^사용자/.test(x.dir)?"me":x.dir==="팀장 → 사용자"?"lead":"mail"}
function feed(){return DEMO?demoFeed:(window.FEED||{})}
function items(){return DEMO?DEMO_ITEMS:(window.last&&window.last.items)||[]}
function item(no){return items().concat(DEMO?[]:window.AWAY||[]).filter(function(x){return x.no===no})[0]}
function title(no){if(!no)return "전체";var it=item(no);return it?it.title:"지난 카드"}
function entries(no){return (feed()[String(no)]||[]).slice().sort(function(a,b){return a.at<b.at?-1:a.at>b.at?1:0})}
function plain(s){return String(s||"").replace(/[*`#>|]/g,"").replace(/\s+/g," ").replace(/ \(팀장 창에 못 보냄\)$/,"").trim()}
function unread(no){var s=(SEEN||{})[no]||"";return entries(no).filter(function(x){return x.at>s&&who(x)!=="me"}).length}

var md=BoardMd.md; // md.js
// 「정할 것」 다음에 번호 항목이 있으면 그 수 (빠른 답 칩)
function decisions(src){var s=String(src||""),k=s.search(/정할 것/);if(k<0)return 0;var m=s.slice(k).match(/^\s*\d+[.)]\s+/gm);return m?m.length:0}

/* 패널 뼈대 */
var root=document.createElement("aside");root.className="chat";root.setAttribute("aria-label","팀장과 대화");
root.innerHTML='<button type="button" class="chat-tab" id="chTab" aria-controls="chPanel" aria-expanded="false">대화<span class="cnt" id="chTabN" hidden></span></button>'+
 '<div class="chat-panel" id="chPanel">'+
  '<div class="chat-head"><button type="button" class="ib" id="chBack" aria-label="대화 목록"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg><span class="cnt" id="chBackN" hidden></span></button>'+
   '<div class="ttl"><b id="chTitle">대화</b><span id="chSub"></span></div>'+
   '<button type="button" class="ib" id="chFold" aria-label="대화창 접기" title="대화창 접기"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>'+
  '<ul class="chat-list" id="chList" aria-label="대화 목록" hidden></ul>'+
  '<div class="chat-conv" id="chConv">'+
   '<section class="chat-card" id="chCard" aria-label="카드 요약" hidden></section>'+
   '<div class="chat-log" id="chLog" role="log" aria-live="polite" aria-label="대화 내용" tabindex="0"></div>'+
   '<button type="button" class="newmsg" id="chNew" hidden>새 메시지 ↓</button>'+
   '<div class="chat-compose" id="chCompose">'+
    ''+
    '<div class="chat-pics" id="chPics"></div>'+
    '<div class="chat-in"><button type="button" class="ib" id="chAttach" aria-label="그림 넣기 (붙여넣기 · 끌어 놓기도 됩니다)" title="그림 넣기 (붙여넣기 · 끌어 놓기도 됩니다)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/></svg></button>'+
     '<textarea id="chText" rows="1" aria-label="팀장에게 보낼 말" placeholder="팀장에게 보낼 말을 쓰세요"></textarea>'+
     '<button type="button" class="send" id="chSend" disabled title="Enter 보내기 · Shift+Enter 줄 바꿈">보내기</button></div>'+
    '<input type="file" id="chFile" accept="image/png,image/jpeg,image/webp" multiple hidden>'+
    '<div class="chat-hint" id="chHint" aria-live="polite"></div>'+
   '</div></div></div>';
document.body.appendChild(root);document.body.classList.add("chat2");
var LOG=$("chLog"),TA=$("chText"),HINT=$("chHint");
var HINT0=HINT.textContent;

function setOpen(v){OPEN=v;SV("chatOpen",v);document.body.classList.toggle("chat-open",v);$("chTab").setAttribute("aria-expanded",v);
  setTimeout(function(){dispatchEvent(new Event("resize"))},0);if(v){draw(true);markSeen()}}
function setMode(m){MODE=m;SV("chatMode",m);$("chList").hidden=m!=="list";$("chConv").hidden=m==="list";draw(true)}
function pick(no,focus){no=+no||0;if(CONV!==no){DRAFT[CONV]=TA.value;TA.value=DRAFT[no]||"";grow();CONV=no;SV("chatConv",no);lastSig=""}
  if(MODE!=="conv")setMode("conv");else draw(true);toBottom(true);markSeen();if(focus){if(!OPEN)setOpen(true);TA.focus()}}

/* 목록 */
function convs(){var f=feed(),ks=Object.keys(f).filter(function(k){return k!=="0"&&f[k]&&f[k].length}).map(Number);
  var lastAt=function(no){var x=entries(no);return x.length?x[x.length-1].at:""};
  ks.sort(function(a,b){return lastAt(b)<lastAt(a)?-1:lastAt(b)>lastAt(a)?1:b-a});return [0].concat(ks)}
function pendingDecision(x){for(var i=x.length-1;i>=0;i--){if(who(x[i])==="me")return false;if(who(x[i])==="lead")return decisions(x[i].body||x[i].subject)>0&&!DONE[x[i].cid||x[i].id]}return false}
function drawList(){var tot=0;var h=convs().map(function(no){var x=entries(no),z=x[x.length-1],u=unread(no),dq=pendingDecision(x);tot+=u;
  var pv=z?(who(z)==="me"?"나: ":who(z)==="lead"?"팀장: ":z.dir+": ")+plain(z.body||z.subject):"아직 말이 없습니다";
  return '<li><button type="button" class="chat-item'+(no===CONV?" cur":"")+(u?" unread":"")+'" data-conv="'+no+'" aria-current="'+(no===CONV)+'" aria-label="'+e((no?no+"번 ":"")+title(no)+(u?", 안 읽은 말 "+u+"개":""))+'">'+
    '<span class="num'+(no?"":" all")+'">'+(no||"전체")+'</span><span class="t">'+e(no?title(no):"전체 · 카드 없는 말")+'</span><span class="w">'+(z?e(whenShort(z.at)):"")+'</span>'+
    '<span class="p">'+(dq?'<span class="dq">결정</span>':"")+e(pv)+'</span>'+(u?'<span class="u">'+u+'</span>':'<span></span>')+'</button></li>'}).join("");
  if($("chList").innerHTML!==h){var f=document.activeElement&&document.activeElement.dataset&&document.activeElement.dataset.conv;$("chList").innerHTML=h;if(f!=null){var b=$("chList").querySelector('[data-conv="'+f+'"]');if(b)b.focus()}}
  return tot}

/* 대화 */
function lastUser(list){for(var i=list.length-1;i>=0;i--)if(who(list[i])==="me")return i;return -1}
function msgHtml(list){var h="",prev=null,lu=lastUser(list);TYPING="";
  list.forEach(function(x,i){var w=who(x),id=x.cid||x.id;
    if(!prev||day(prev.at)!==day(x.at))h+='<div class="chat-day" role="separator">'+e(dayName(x.at))+"</div>";
    var cont=prev&&who(prev)===w&&w!=="mail"&&hhmm(prev.at)===hhmm(x.at)&&day(prev.at)===day(x.at);prev=x;
    if(w==="mail"){var o=!!MAILX[id];var ms=String(x.subject||"").replace(/^\[(조사|고치기|검사)\]\s*/,"$1: ");
      h+='<div class="cmail'+(o?" open":"")+'"><button type="button" class="msgf" data-mail="'+e(id)+'" aria-expanded="'+o+'" tabindex="-1"><span class="k">'+e(hhmm(x.at))+" "+e(x.dir)+(/^(소식|지시)$/.test(x.kind)?"":" · "+e(x.kind))+'</span><span class="s">'+e(ms)+'</span><span class="c" aria-hidden="true">'+(o?"▾":"▸")+"</span></button></div>";return}
    if(w==="me"){var text=(x.body||x.subject||"").replace(/ \(팀장 창에 못 보냄\)$/,""),pics=x.imgs||[],st="",cls="";
      if(/^그림 \d+장$/.test(text)&&pics.length)text="";
      if(x.state==="sending"){cls=" sending";st='<div class="st">보내는 중</div>'}
      else if(x.state==="failed"||x.fail){cls=" failed";st='<div class="st bad">보내지 못했습니다<button type="button" data-retry="'+e(id)+'">다시 보내기</button></div>'}
      else if(i===lu&&!list.slice(i+1).some(function(y){return who(y)==="lead"})){st='<div class="st">✓ 팀장에게 감</div>';
        // until the 팀장's answer lands, a typing row says the word is being worked on
        // with the lead's transcript readable (server GET /lead-live) the row shows what the lead is actually doing
        if(Date.now()-Date.parse(x.at||0)<30*60e3)TYPING=liveOn()?'<div class="msg lead live" id="chLive" role="status" aria-label="팀장이 하는 일"><div class="meta">팀장</div><div class="lv" id="chLiveBody"></div></div>':
          '<div class="msg lead typing" role="status" aria-label="팀장이 답을 쓰는 중"><div class="meta">팀장</div><div class="bub"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>읽고 답을 쓰는 중</div></div>'}
      h+='<div class="msg me msgf'+cls+(cont?" cont":"")+'" tabindex="-1" data-id="'+e(id)+'" aria-label="'+e("내 말 "+hhmm(x.at))+'">'+(cont?"":'<div class="meta">'+e(hhmm(x.at))+"</div>")+
        (pics.length?'<div class="pics">'+pics.map(function(p){return '<a href="'+e(p)+'" target="_blank" rel="noopener"><img src="'+e(p)+'" alt="보낸 그림"></a>'}).join("")+"</div>":"")+
        (text?'<div class="bub">'+(x.act&&text.indexOf(x.act)<0?'<span class="act">'+e(x.act)+"</span>":"")+e(text)+"</div>":"")+st+"</div>";return}
    var all=x.body||x.subject||"",n=decisions(all),k=n?all.search(/^.*정할 것/m):-1,src=k>0?all.slice(0,k).replace(/\s+$/,""):k===0?"":all,dec=k>=0?all.slice(k):"";
    var answered=list.slice(i+1).some(function(y){return who(y)!=="mail"})||Object.keys(FEED||{}).some(function(k){return (FEED[k]||[]).some(function(y){return /사용자 → 팀장/.test(y.dir||"")&&(y.at||"")>(x.at||"")})}); // any later word from the user, in any thread, answers it // chips only on the latest 팀장 answer, and only until the user says something after it
    var chips=n&&!answered&&!DONE[id]?'<div class="chips" role="group" aria-label="정할 것 빠른 답"><button type="button" class="pri msgf" tabindex="-1" data-chip="추천대로 해" data-for="'+e(id)+'" data-n="'+n+'">'+(n>1?"모두 추천대로 해":"추천대로 해")+'</button><button type="button" class="msgf" tabindex="-1" data-chip="보류" data-for="'+e(id)+'" data-n="'+n+'">보류</button><button type="button" class="msgf" tabindex="-1" data-chip="" data-for="'+e(id)+'">다르게 말하기</button></div>':"";
    h+='<div class="msg lead msgf'+(cont?" cont":"")+'" tabindex="-1" data-id="'+e(id)+'" aria-label="'+e("팀장 답 "+hhmm(x.at))+'">'+(cont?"":'<div class="meta">팀장 · '+e(hhmm(x.at))+"</div>")+
      '<div class="bub">'+(src?'<div class="md">'+md(src)+"</div>":"")+
      (dec?'<div class="md dec">'+md(dec)+"</div>":"")+"</div>"+chips+"</div>"});
  return h+TYPING}
var TYPING="";
// a message being sent shows from PEND until the feed has it; a resend of a failed one replaces the failed line meanwhile
function convList(){var list=entries(CONV),by={};list.forEach(function(x){if(x.cid)by[x.cid]=x});
  PEND=PEND.filter(function(p){var f=p.no===CONV&&by[p.cid];return !f||(f.fail&&p.state==="sending")});
  PEND.forEach(function(p){if(p.no!==CONV)return;var f=by[p.cid];if(f)list[list.indexOf(f)]=p;else list.push(p)});return list}
function nearBottom(){return LOG.scrollHeight-LOG.scrollTop-LOG.clientHeight<48}
function toBottom(now){var b=LOG.style.scrollBehavior;if(now)LOG.style.scrollBehavior="auto";LOG.scrollTop=LOG.scrollHeight;LOG.style.scrollBehavior=b;$("chNew").hidden=true}
function drawConv(force){var list=convList(),sig=CONV+"|"+(liveOn()?"L":"T")+wkSig()+"|"+JSON.stringify(list.map(function(x){return [x.cid||x.id,x.state||"",x.fail?1:0,(x.body||x.subject||"").length]}))+"|"+JSON.stringify(MAILX)+JSON.stringify(DONE);
  if(sig===lastSig&&!force)return;var grew=lastSig&&sig.split("|")[0]===lastSig.split("|")[0]&&list.length>(lastCount[CONV]||0);
  var newFromOthers=grew&&list.slice(lastCount[CONV]||0).some(function(x){return who(x)!=="me"});lastSig=sig;
  var stick=nearBottom(),top=LOG.scrollTop,fid=document.activeElement&&LOG.contains(document.activeElement)?(document.activeElement.dataset.id||document.activeElement.dataset.mail||document.activeElement.dataset.chip):null,fsel=fid!=null?document.activeElement.className:"";
  var talked=list.some(function(x){return who(x)!=="mail"});
  LOG.innerHTML=(list.length?msgHtml(list)+(CONV&&!talked?'<div class="chat-empty one">아직 주고받은 말이 없습니다</div>':""):'<div class="chat-empty">'+(CONV?"아직 주고받은 말이 없습니다":"카드를 고르지 않고 보낸 말과 팀장 답이 여기에 모입니다.")+"</div>")+wkHtml();
  lastCount[CONV]=list.length;
  if(fid!=null){var el=LOG.querySelector('[data-id="'+fid+'"],[data-mail="'+fid+'"]');if(el)el.focus({preventScroll:true})}
  if(stick||!grew)stick?toBottom(true):(LOG.scrollTop=top);else{LOG.scrollTop=top;if(newFromOthers)$("chNew").hidden=false}
  drawLive()}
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
function liveHtml(L,src,tid){var st=L.start||"",pre=src+"|"+st;
  return '<div class="lv-time" data-tid="'+tid+'">'+e(took(L))+'</div>'+(L.steps||[]).map(function(s,i){
    if(s.k==="text")return '<div class="lv-text md">'+md(s.text)+'</div>';
    if(s.k==="mail")return '<div class="lv-mail">'+IC.mail+'<b>'+e(s.from)+'</b><span>'+e(s.subject)+'</span></div>';
    var k=pre+"|"+i,o=!!LIVEX[k];
    return '<div class="lv-group'+(s.run?" run":"")+'"><button type="button" class="lv-tools msgf" tabindex="-1" data-lvx="'+e(k)+'" aria-expanded="'+o+'">'+IC.tools+'<span class="l">'+e(s.label)+'</span>'+
      (s.run?'<span class="nw">'+e(s.now||"")+'</span>':'<span class="ok" aria-hidden="true">✓</span>')+'<span class="c" aria-hidden="true">'+(o?"▾":"▸")+'</span></button>'+
      (o?'<ul class="lv-items">'+s.items.map(function(t){return "<li>"+e(t)+"</li>"}).join("")+'</ul>':"")+
      ((s.imgs||[]).length?'<div class="lv-imgs">'+s.imgs.map(function(n){var u=src.replace(/(\?|$)/,"/img$1")+(src.indexOf("?")<0?"?":"&")+"i="+n+"&s="+encodeURIComponent(st);return '<a href="'+e(u)+'" target="_blank" rel="noopener"><img src="'+e(u)+'" alt="그림 미리보기" loading="lazy"></a>'}).join("")+'</div>':"")+'</div>'}).join("")+
    '<div class="lv-now"><span class="spin" aria-hidden="true"></span><span>'+e(L.now||"작업 중…")+'</span></div>'}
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
function wkHtml(){return WKS.map(function(w,i){return on(w.data)?'<div class="msg lead live wk" role="status" aria-label="'+e("팀원 "+w.name+"이 하는 일")+'"><div class="meta">팀원 · '+e(w.name)+'</div><div class="lv" id="chWkBody'+i+'"></div></div>':""}).join("")}
function wkSig(){return WKS.map(function(w){return w.d+(on(w.data)?"1":"0")}).join(",")}
function getLive(u){return fetch(u,{cache:"no-store"}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function pollLive(){if(DEMO||document.hidden)return;
  if(TYPING||!LIVE)getLive("lead-live").then(function(j){var was=liveOn();LIVE=j;if(liveOn()!==was)drawConv(true);else drawLive()});
  var ws=OPEN?cardWorkers():[],before=wkSig();
  WKS=ws.map(function(w){var old=WKS.filter(function(x){return x.d===w.dispatch})[0];return {d:w.dispatch,name:String(w.title||w.folder||"").slice(0,40),data:old?old.data:null}});
  if(wkSig()!==before)drawConv(true);
  WKS.forEach(function(w){getLive(wkSrc(w)).then(function(j){var b=wkSig();w.data=j;if(wkSig()!==b)drawConv(true);else drawLive()})})}
setInterval(pollLive,2000);setInterval(tick,1000);
function drawHead(tot){var no=CONV,list=MODE==="list";
  $("chTitle").innerHTML=list?"대화 목록":no?'<span class="n">'+no+"</span>"+e(title(no)):"전체";
  var it=item(no);$("chSub").textContent=list?"":no?(it?({wait:"내 차례",user:"내 차례",todo:"시작 전",run:"하는 중",ready:"합치기 기다림",done:"완료"})[it.state]||"":"지금 현황판에 없는 카드"):"";$("chSub").hidden=!$("chSub").textContent||(!list&&!!it);$("chBack").hidden=list;
  var other=tot-(list?0:unread(no));$("chBackN").hidden=list||!other;$("chBackN").textContent=other;$("chBack").setAttribute("aria-label",list?"대화로 돌아가기":"대화 목록"+(other?", 안 읽은 말 "+other+"개":""));
  $("chTabN").hidden=!tot;$("chTabN").textContent=tot;
  TA.placeholder=no?no+"번 카드 이야기로 팀장에게 보낼 말을 쓰세요":"팀장에게 보낼 말을 쓰세요"}
/* 카드 머리: 대화방 맨 위에 그 카드의 상태 · 정할 것 · 요약 · 결과물 (어느 보기에서 열어도 같음) */
var STATEWORD={wait:"내 차례",user:"내 차례",todo:"시작 전",run:"하는 중",ready:"합치기 기다림",done:"완료"};
// the same rule as the office cabinet (office.js forUser): worker briefs and "team": true notes stay off
function forUser(l){return l&&l.href&&!l.team&&!/^지시서/.test(l.label||"")}
var cardSig="";
function drawCard(){var C=$("chCard"),it=MODE==="conv"&&CONV?item(CONV):null;
  if(!it){C.hidden=true;C.innerHTML="";cardSig="";return}
  var away=!!it.hidden,ls=(it.links||[]).filter(forUser),st=away?"치운 카드":STATEWORD[it.state]||"";
  var sig=JSON.stringify([it.no,it.state,away,it.decide||"",it.short||"",ls,CARDFOLD]);if(sig===cardSig)return;cardSig=sig;
  var top='<div class="cc-top"><span class="cc-st s-'+e(away?"away":it.state)+'">'+e(st)+'</span><span class="cc-short" title="'+e(it.short||"")+'">'+e(it.short||(it.decide?"정할 것이 있습니다":""))+'</span>'+
    '<button type="button" class="cc-fold" id="chCardFold" aria-expanded="'+!CARDFOLD+'" aria-controls="chCardBody">'+(CARDFOLD?"펼치기":"접기")+'</button></div>';
  var body='<div class="cc-body" id="chCardBody"'+(CARDFOLD?" hidden":"")+'>'+
    (it.decide?'<div class="cc-dec"><b>정할 것</b> '+e(it.decide)+'</div>'+
      // the same buttons and request as 내 차례 (index.html acts → say(no,"",act)); 다르게 말하기 goes to the box below
      '<div class="acts cc-acts"><button type="button" class="pri" data-act="추천대로 해" data-no="'+it.no+'">추천대로 해</button><button type="button" data-act="보류" data-no="'+it.no+'">보류</button><button type="button" data-ccdiff="1">다르게 말하기</button></div>':"")+
    (ls.length?'<div class="cc-outs" aria-label="결과물">'+ls.map(function(l){return '<a class="lk" href="'+e(l.href)+'" target="_blank" rel="noopener">'+e(l.label||l.href)+'</a>'}).join("")+'</div>':"")+
    (it.state==="done"&&!away&&typeof window.setAway==="function"?'<div class="cc-row"><button type="button" class="cc-hide" data-cchide="'+it.no+'" title="화면에서 치웁니다. 카드는 지워지지 않습니다.">치우기</button></div>':"")+
    '</div>';
  C.innerHTML=top+body;C.hidden=false}
$("chCard").addEventListener("click",function(ev){var t=ev.target,b;
  if(t.closest("#chCardFold")){CARDFOLD=!CARDFOLD;SV("chatCardFold",CARDFOLD);drawCard();$("chCardFold").focus();return}
  if(t.closest("[data-ccdiff]")){TA.focus();TA.placeholder="정할 것에 다르게 답할 말을 쓰세요";return}
  if(b=t.closest("[data-cchide]")){window.setAway([+b.dataset.cchide],true);return}
  if(b=t.closest("a.lk")){if(ev.metaKey||ev.ctrlKey||/^https?:/.test(b.getAttribute("href"))||typeof window.view!=="function")return;ev.preventDefault();window.view(b)}});
function draw(force){var tot=drawList();if(MODE==="conv")drawConv(force);drawHead(tot);drawCard();canSend()}
function markSeen(){if(!OPEN||MODE!=="conv"||document.hidden)return;var x=entries(CONV);if(!x.length)return;SEEN=SEEN||{};var a=x[x.length-1].at;if(SEEN[CONV]!==a){SEEN[CONV]=a;SV("chatSeen",SEEN);draw()}}

/* 보내기 */
function cid(){return "c"+Date.now().toString(36)+Math.random().toString(36).slice(2,6)}
function post(p){if(DEMO)return new Promise(function(r){setTimeout(function(){var l=demoFeed[String(p.no)]=demoFeed[String(p.no)]||[];l.push({id:"say-"+p.cid,cid:p.cid,at:localIso(),dir:"사용자 → 팀장",kind:p.act?"결정":"지시",subject:p.text||p.act||"그림",body:p.text,act:p.act,imgs:p.imgs});r(true)},400)});
  return fetch("say",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({no:p.no,text:p.text,act:p.act||"",cid:p.cid,imgs:p.imgs})}).then(function(r){return r.ok}).catch(function(){return false})}
function send(p){p.state="sending";p.at=p.at||localIso();p.dir="사용자 → 팀장";p.kind=p.act?"결정":"지시";p.subject=p.text||p.act;p.body=p.text;
  if(PEND.indexOf(p)<0)PEND.push(p);if(p.no===CONV)toBottom(true);draw();
  return post(p).then(function(ok){p.state=ok?"sent":"failed";draw();if(p.no===CONV&&ok)toBottom();if(DEMO&&ok){PEND=PEND.filter(function(q){return q!==p});draw()}return ok})}
function sendNow(){var v=TA.value.replace(/\s+$/,"").replace(/^\s*\n/,"");if(PICS.some(function(x){return !x.url}))return;if(!v.trim()&&!PICS.length)return;
  var p={cid:cid(),no:CONV,text:v.trim(),imgs:PICS.map(function(x){return x.url})};TA.value="";DRAFT[CONV]="";PICS=[];drawPics();grow();send(p);TA.focus()}
window.say=function(no,text,act){return send({cid:cid(),no:+no||0,text:text||"",act:act||"",imgs:[]})};
window.sayTarget=function(no){pick(no||0,false)};
function canSend(){$("chSend").disabled=(!TA.value.trim()&&!PICS.length)||PICS.some(function(x){return !x.url})}
function grow(){TA.style.height="auto";TA.style.height=Math.min(TA.scrollHeight,160)+"px";canSend()}

/* 그림 */
function hint(t,bad){HINT.textContent=t||HINT0;HINT.className="chat-hint"+(bad?" err":"");if(t)setTimeout(function(){if(HINT.textContent===t){HINT.textContent=HINT0;HINT.className="chat-hint"}},6000)}
function drawPics(){$("chPics").innerHTML=PICS.map(function(x,i){return '<div class="pic'+(x.url?"":" up")+'"><img src="'+e(x.preview)+'" alt="넣은 그림 '+(i+1)+'">'+(x.url?"":'<span class="w">올리는 중</span>')+'<button type="button" class="x" data-unpic="'+i+'" aria-label="그림 '+(i+1)+' 빼기">×</button></div>'}).join("");canSend()}
function addFiles(files){[].slice.call(files||[]).forEach(function(f){
  if(!/^image\/(png|jpeg|webp)$/.test(f.type)){hint("png · jpg · webp 그림만 넣을 수 있습니다. 다른 형식은 바꿔서 넣으세요.",true);return}
  if(f.size>10*1024*1024){hint("10MB 넘는 그림은 보낼 수 없습니다. 줄여서 다시 넣으세요.",true);return}
  if(PICS.length>=6){hint("그림은 한 번에 6장까지 보낼 수 있습니다.",true);return}
  var x={preview:URL.createObjectURL(f)};PICS.push(x);drawPics();
  var up=DEMO?Promise.resolve({url:x.preview}):fetch("upload",{method:"POST",headers:{"Content-Type":f.type},body:f}).then(function(r){if(!r.ok)throw r.status;return r.json()});
  up.then(function(j){x.url=j.url;drawPics()}).catch(function(){PICS=PICS.filter(function(y){return y!==x});drawPics();hint("그림을 올리지 못했습니다. 다시 넣으세요.",true)})})}

/* 이벤트 */
$("chTab").addEventListener("click",function(){setOpen(true);TA.focus()});
$("chFold").addEventListener("click",function(){setOpen(false);$("chTab").focus()});
$("chBack").addEventListener("click",function(){setMode(MODE==="list"?"conv":"list");var f=MODE==="list"?$("chList").querySelector(".cur")||$("chList").querySelector("button"):TA;if(f)f.focus()});
$("chList").addEventListener("click",function(ev){var b=ev.target.closest("[data-conv]");if(b)pick(+b.dataset.conv,true)});
$("chList").addEventListener("keydown",function(ev){var bs=[].slice.call(this.querySelectorAll("button")),i=bs.indexOf(document.activeElement);if(i<0)return;
  var j=ev.key==="ArrowDown"?i+1:ev.key==="ArrowUp"?i-1:ev.key==="Home"?0:ev.key==="End"?bs.length-1:-9;if(j===-9)return;ev.preventDefault();(bs[Math.max(0,Math.min(bs.length-1,j))]).focus()});
$("chCompose").addEventListener("click",function(ev){var u=ev.target.closest("[data-unpic]");if(u){PICS.splice(+u.dataset.unpic,1);drawPics();TA.focus()}});
$("chSend").addEventListener("click",sendNow);
$("chAttach").addEventListener("click",function(){$("chFile").click()});
$("chFile").addEventListener("change",function(){addFiles(this.files);this.value="";TA.focus()});
TA.addEventListener("input",grow);
TA.addEventListener("keydown",function(ev){if(ev.key==="Enter"&&!ev.shiftKey&&!ev.isComposing&&ev.keyCode!==229){ev.preventDefault();sendNow()}});
TA.addEventListener("paste",function(ev){var fs=[].slice.call((ev.clipboardData||{}).files||[]).filter(function(f){return /^image\//.test(f.type)});if(fs.length){ev.preventDefault();addFiles(fs)}});
var P=$("chPanel"),dz=0;
P.addEventListener("dragenter",function(ev){if([].indexOf.call(ev.dataTransfer.types||[],"Files")<0)return;ev.preventDefault();dz++;$("chCompose").classList.add("drop");hint("여기에 놓으면 그림이 들어갑니다")});
P.addEventListener("dragover",function(ev){if([].indexOf.call(ev.dataTransfer.types||[],"Files")>=0)ev.preventDefault()});
P.addEventListener("dragleave",function(){if(--dz<=0){dz=0;$("chCompose").classList.remove("drop");hint()}});
P.addEventListener("drop",function(ev){if(!ev.dataTransfer.files.length)return;ev.preventDefault();dz=0;$("chCompose").classList.remove("drop");hint();if(MODE!=="conv")setMode("conv");addFiles(ev.dataTransfer.files)});
LOG.addEventListener("scroll",function(){if(nearBottom())$("chNew").hidden=true});
$("chNew").addEventListener("click",function(){toBottom();LOG.focus()});
LOG.addEventListener("click",function(ev){var t=ev.target,b;
  if(b=t.closest("[data-lvx]")){LIVEX[b.dataset.lvx]=!LIVEX[b.dataset.lvx];liveSigs={};drawLive();return}
  if(b=t.closest("[data-mail]")){MAILX[b.dataset.mail]=!MAILX[b.dataset.mail];drawConv(true);return}
  if(b=t.closest("[data-retry]")){var p=PEND.filter(function(q){return q.cid===b.dataset.retry})[0];
    if(!p){var x=entries(CONV).filter(function(y){return (y.cid||y.id)===b.dataset.retry})[0];if(x)p={cid:x.cid||cid(),no:CONV,text:(x.body||x.subject||"").replace(/ \(팀장 창에 못 보냄\)$/,""),act:x.act||(x.kind==="결정"&&!x.body?x.subject.replace(/ \(팀장 창에 못 보냄\)$/,""):""),imgs:x.imgs||[],at:x.at}}
    if(p)send(p);return}
  if(b=t.closest("[data-chip]")){var id=b.dataset.for;if(!b.dataset.chip){TA.focus();TA.placeholder="정할 것에 다르게 답할 말을 쓰세요";return}
    DONE[id]=1;SV("chatChips",DONE);var n=+b.dataset.n||1;send({cid:cid(),no:CONV,text:"정할 것"+(n>1?" 모두":"")+": "+b.dataset.chip,act:b.dataset.chip,imgs:[]});return}});
LOG.addEventListener("keydown",function(ev){if(["ArrowDown","ArrowUp","Home","End"].indexOf(ev.key)<0)return;var fs=[].slice.call(LOG.querySelectorAll(".msgf")),i=fs.indexOf(document.activeElement);
  ev.preventDefault();var j=ev.key==="Home"?0:ev.key==="End"?fs.length-1:i<0?(ev.key==="ArrowUp"?fs.length-1:0):i+(ev.key==="ArrowDown"?1:-1);var f=fs[Math.max(0,Math.min(fs.length-1,j))];if(f){f.focus();f.scrollIntoView({block:"nearest"})}});
// 카드를 그래프 · 칸반 · 내 차례에서 누르면 그 카드 대화로 (패널을 억지로 열지는 않음), 「이 일에 말하기」는 입력 칸으로
document.addEventListener("click",function(ev){if(root.contains(ev.target))return;var t=ev.target.closest("[data-talk]");if(t){pick(+t.dataset.talk,true);return}
  if(ev.target.closest("[data-act],a,button.fold,[data-fold]"))return;var c=ev.target.closest(".page [data-no]");if(c){pick(+c.dataset.no,false);return}
  var g=ev.target.closest(".task[data-id^='c:']");if(g)pick(+g.dataset.id.slice(2),false)},true);
addEventListener("message",function(ev){if(ev.origin===location.origin&&ev.data&&ev.data.board==="pick")pick(ev.data.no,false)});
document.addEventListener("visibilitychange",markSeen);
// 현황판이 다시 그릴 때(events) 함께 다시 그림
var orig=window.render;window.render=function(d){orig(d);if(!SEEN){SEEN={};convs().forEach(function(no){var x=entries(no);if(x.length)SEEN[no]=x[x.length-1].at});SV("chatSeen",SEEN)}draw();markSeen()};
TA.value=DRAFT[CONV]||"";

/* ?demo=many: 카드 10개 · 말 50개, 실제로 보내지 않음 */
var DEMO_ITEMS=[];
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

/* 패널 폭 조절: 왼쪽 가장자리를 끌기 · 화살표 키 · 두 번 눌러 원래 폭 */
var GRIP=document.createElement("div");GRIP.className="chat-grip";GRIP.tabIndex=0;GRIP.setAttribute("role","separator");GRIP.setAttribute("aria-orientation","vertical");
GRIP.setAttribute("aria-label","대화 패널 폭");GRIP.title="끌어서 폭 조절 · 두 번 누르면 원래 폭";P.appendChild(GRIP);
function wmax(){return Math.max(320,Math.min(1000,innerWidth-480))}
function setW(w,save){if(w==null){document.documentElement.style.removeProperty("--chatw");if(save)SV("chatW",null)}
  else{w=Math.round(Math.max(320,Math.min(wmax(),w)));document.documentElement.style.setProperty("--chatw",w+"px");GRIP.setAttribute("aria-valuenow",w);if(save)SV("chatW",w)}
  dispatchEvent(new Event("resize"))}
var W0=LS("chatW",null);if(W0)setW(W0,false);
GRIP.addEventListener("pointerdown",function(ev){ev.preventDefault();GRIP.setPointerCapture(ev.pointerId);document.body.classList.add("chat-resizing");
  function mv(e){setW(innerWidth-e.clientX,false)}
  function up(e){GRIP.releasePointerCapture(ev.pointerId);GRIP.removeEventListener("pointermove",mv);GRIP.removeEventListener("pointerup",up);document.body.classList.remove("chat-resizing");setW(innerWidth-e.clientX,true)}
  GRIP.addEventListener("pointermove",mv);GRIP.addEventListener("pointerup",up)});
GRIP.addEventListener("dblclick",function(){setW(null,true)});
GRIP.addEventListener("keydown",function(e){var cur=P.getBoundingClientRect().width;if(e.key==="ArrowLeft"){e.preventDefault();setW(cur+20,true)}else if(e.key==="ArrowRight"){e.preventDefault();setW(cur-20,true)}});

setOpen(OPEN);setMode(MODE==="list"?"list":"conv");if(DEMO&&window.last)draw();
})();
