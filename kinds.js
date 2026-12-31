// The kinds of work and their steps (kinds.json).
// server.py reads the same file; this is the page side of its stage_of. A card without "kind" is "code".
var BoardKinds=(function(){
var CODE={name:"코드 고침",tag:"",steps:["접수","조사","고치기","검사","합침","끝남"],run:"고치기",wait:[],pr:true};
var K={code:CODE};
// where branches land (config.json "envs", passed on in live.json): [{branch, name, waits}]
var ENVS=[{branch:"develop",name:"dev"},{branch:"release/",name:"staging",waits:true}],SHIP=null;
function J(u){return fetch(u+"?"+Date.now()).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function load(){return Promise.all([J("kinds.json"),J("live.json"),J("people"),art()]).then(function(x){if(x[0]&&x[0].code)K=x[0];if(x[1]&&x[1].envs&&x[1].envs.length){ENVS=x[1].envs;SHIP=null}if(x[2]&&x[2].cards)PEOPLE=x[2]})}
// a question the user already answered (server /say keeps the card's "decide" on the answer) is put away until the
// lead writes a new one: decide moves to "decided", "answer" says what was answered, and "answered" stops 내 차례
// list fields written by hand as one value ("#2939", "ctx_…", 93) become lists, so one odd card cannot stop a page
var LISTS=["pr","dispatch","workers","after","links"];
// "decide" written as {q, compare} instead of a line plus "compare" (AGENTS.md §1) shows as [object Object]: split it.
// a card written without "state" (AGENTS.md §1 wants one) would drop out of every view: a question waits on the
// person, a card with a worker is in progress, else not started (user 12-24: a working worker had no desk)
// a state the board does not know (the lead wrote "decide" on 12-29) counts as no state: else the office drops the card
// while the chat still lists its question
var STATES=["todo","run","ready","wait","user","done"];
function tidy(it){if(it.decide&&typeof it.decide==="object"){var dq=it.decide;if(!it.compare&&dq.compare)it.compare=dq.compare;it.decide=String(dq.q||dq.question||dq.text||"정해 주세요")}
  if(!it.state||STATES.indexOf(it.state)<0){it.state=it.decide?"wait":(it.dispatch&&String(it.dispatch).length)?"run":"todo";it._auto=1}LISTS.forEach(function(k){var v=it[k];if(v==null||Array.isArray(v))return;
  it[k]=k==="pr"||k==="after"?(String(v).match(/\d+/g)||[]).map(Number):typeof v==="object"?[v]:[v]})}
function settle(items,feed){(items||[]).forEach(function(it){if(it&&typeof it==="object")tidy(it)});(items||[]).forEach(function(it){if(!it.decide)return;
  var a=((feed||{})[String(it.no)]||[]).filter(function(x){return x.decide===it.decide&&!x.fail}).pop();
  if(!a)return;it.decided=it.decide;it.answer=a.act||a.subject||"";it.answerAt=a.at;if(a.pick)it.pick=a.pick;delete it.decide;it.answered=true;
  if(it._auto)it.state=(it.dispatch&&String(it.dispatch).length)?"run":"todo"})}
// the choices of a card's question: status.json "options" ([{v, label, href, rec}]) when the lead wrote them, else
// read from the decide text when it lists them like 「안 A(…) / 안 B(…)? 추천: B」 or 「제목: A …(추천) / B …」;
// null when it does not (the board then shows the text as it is). {title, opts:[{v,label,href,img,rec}], more, own}
function choices(it){var d=String((it&&(it.decide||it.decided))||"").trim();if(!d)return null;
  // the lead's own choices: "v" (or "key") is what the pick sends, "img" a small picture of that choice; "rec" marks the
  // recommended one (or the card's "rec" names its v). "own" says the question is the decide line itself
  if(Array.isArray(it.options)&&it.options.length>1)return {title:"",own:true,opts:it.options.map(function(o){var v=String(o.v||o.key||"");return {v:v,label:String(o.label||""),href:o.href||"",img:o.img||"",rec:!!o.rec||(it.rec!=null&&String(it.rec)===v)}}),more:""};
  var q=d.indexOf("?"),head=q<0?d:d.slice(0,q),tail=q<0?"":d.slice(q+1).trim(),title="",m=/^([^:/()]{1,30}):\s*/.exec(head);
  if(m){title=m[1].trim();head=head.slice(m[0].length)}
  var parts=head.split(/\s+\/\s+/);if(parts.length<2)return null;
  var opts=[];for(var i=0;i<parts.length;i++){var x=/^(?:안\s*)?([A-Z]|\d{1,2})(?=[\s(]|$)\s*(.*)$/.exec(parts[i].trim())||/^안\s+([^()]{1,12}?)\s*(\(.*\))?$/.exec(parts[i].trim());if(!x)return null; // 「안 A」 or a word: 「안 빨강(…)」
    var lab=(x[2]||"").trim(),rec=/추천/.test(lab);lab=lab.replace(/[,·]?\s*추천\s*/,"").replace(/\(\s*\)/,"").trim();
    var p=/^\((.*)\)$/.exec(lab);if(p)lab=p[1].trim();opts.push({v:x[1],label:lab,href:"",rec:rec})}
  var r=/추천\s*[:：]\s*(?:안\s*)?([A-Z]|\d{1,2})\b/.exec(tail);if(r){opts.forEach(function(o){o.rec=o.v===r[1]});tail=tail.replace(r[0],"").replace(/^[\s.,·]+|[\s.,·]+$/g,"")}
  else opts.forEach(function(o){var h=new RegExp("^추천\\s*[:：]\\s*(?:안\\s*)?"+o.v.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"(?=[\\s.,·]|$)").exec(tail);
    if(h){opts.forEach(function(p){p.rec=p===o});tail=tail.slice(h[0].length).replace(/^[\s.,·]+/,"")}});
  return {title:title,opts:opts,more:tail}}
// where a card stands as steps: the worker's own plan when its session has one (TodoWrite / TaskCreate, server
// /worker-live "plan"), else the card's kind steps up to the step its worker last reported (phase). {steps:[{text,status}], i (1-based, the step being done), n, now, own}
// null when there is nothing to go by: a card whose worker has not reported a step is not drawn as being on one
function progress(it,live){var p=live&&live.plan,own=!!(p&&p.length)&&it.state!=="ready";
  if(!own){var ks=of(it).steps,cur=it.state==="ready"?stageOf(it):phase(it)||it.step,k=ks.indexOf(cur),fin=it.state==="done";if(k<1||it.state==="todo")return null;
    p=ks.map(function(t,j){return {text:t,status:fin||j<k?"completed":j===k?"in_progress":"pending"}})}
  var at=-1;p.forEach(function(s,j){if(at<0&&s.status==="in_progress")at=j});
  if(at<0){at=p.filter(function(s){return s.status==="completed"}).length;if(at>=p.length)at=p.length-1}
  return {steps:p,i:at+1,n:p.length,now:(p[at]||{}).text||"",own:own}}
// a longer step name gets a wider segment, so a long one does not run into the next name on a card with eight steps
function stepW(t){return Math.max(2,String(t).length)}
// every step's name under its own segment of the bar, the current one dark and the rest gray (user 12-23, not a bare 「2/8」); a worker's own plan has long lines, so there it starts (or ends, past the middle) at the segment
function stepLabel(pg){var a=(pg.i-1)/pg.n*100,b=pg.i/pg.n*100,t=String(pg.now||"").replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]});
  if(!pg.own)return '<span class="stn">'+pg.steps.map(function(s,j){return '<span style="flex-grow:'+stepW(s.text)+'" class="'+(j<pg.i-1?"d":j===pg.i-1?"c":"")+'">'+String(s.text).split(" ").join("<br>")+'</span>'}).join("")+'</span>';
  return '<span class="stl"><span style="'+(b<=50?'left:'+a+'%;max-width:'+(100-a)+'%':'right:'+(100-b)+'%;max-width:'+b+'%')+'">'+t+'</span></span>'}
// who works on a card and the one look that worker wears everywhere (server GET /people, people.json keeps it)
var PEOPLE={cards:{},looks:{},n:5},ARTM=null,ARTQ=null;
function workerOf(no){return PEOPLE.cards[String(no)]||""}
function lookIdx(name){if(!name)return -1;var i=PEOPLE.looks[name];if(i!=null)return i;for(var h=0,k=0;k<name.length;k++)h=(h*31+name.charCodeAt(k))|0;return Math.abs(h)}
// the office's pictures: art/local (this computer's own) first, else our penguins
function art(){if(!ARTQ)ARTQ=J("art/local/manifest.json").then(function(m){return m&&m.workers?Object.assign({base:"art/local/"},m):J("art/penguin/manifest.json").then(function(p){return p&&p.workers?Object.assign({base:"art/penguin/"},p):null})}).then(function(m){ARTM=m;return m});return ARTQ}
function lookStem(name,ws){ws=ws||(ARTM&&ARTM.workers)||[];var i=lookIdx(name);return i<0||!ws.length?"":ws[i%ws.length]}
// a worker's small face (its picture's head) for list heads and the chat; nothing when there are no pictures
function face(name,cls){var st=lookStem(name);if(!st)return "";return '<span class="face'+(cls?" "+cls:"")+'" style="background-image:url(\''+ARTM.base+st+'-work.png\')" aria-hidden="true"></span>'}
function rx(s){return s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}
// a merge said at the start of short or of one of its parts (the server writes 「develop 합침(#N)」 first); a plan
// later in the line (「검사 통과면 develop 합침」) is not a merge
function shipRe(){return SHIP||(SHIP=new RegExp("(?:^|[·,.→]\\s*)(?:"+["운영","develop 합침"].concat(ENVS.filter(function(e){return e.name}).map(function(e){return rx(e.name)+(e.waits?" 전":" 배포")})).join("|")+")"))}
function of(it){return K[(it&&it.kind)||"code"]||K.code||CODE}
// merged or deployed (server.py SHIPPED): only kinds that go through a PR
function shipped(it){return it.state==="run"&&of(it).pr&&shipRe().test(it.short||"")}
// a card's own step. 「병합 대기」 is no step any more: a card that still carries it is at 검사, the last one before its merge
function phase(it){return it.phase==="병합 대기"?"검사":it.phase}
// the step a card is at: done = last, a PR kind past its merge = 합침,
// run and ready (its worker ended, the lead looks at it: 「팀장 확인 중」, user 12-29) = its phase when that is one of its kind's own working steps, otherwise the kind's "run" step; anything else = the first step
function stageOf(it){var k=of(it),s=k.steps,last=s[s.length-1],ph=phase(it);
  if(it.state==="done")return last;
  if(shipped(it))return s.indexOf("합침")>=0?"합침":last; // a kind without 합침 ends at its merge
  if(it.state==="run"||it.state==="ready")return (s.indexOf(ph)>0&&ph!==last&&ph!=="합침")?ph:k.run;
  return s[0]}
// the steps the graph draws on a card's line: a PR kind stops at 검사 (합침 goes on to the PR column), done cards are not drawn
function shown(it){var k=of(it);return k.steps.filter(function(x){return x!=="끝남"&&x!=="합침"})}
// a lone id written as a string (not a list) still counts as one
function ids(x){return x==null||x===""?[]:Array.isArray(x)?x:[x]}
function workersOf(it){return ids(it.dispatch).concat(ids(it.workers))}
function isWait(it,step){return of(it).wait.indexOf(step)>=0}
// a finished card the user put out of sight (status.json "hidden"); a card that is not done again shows despite it
function away(it){return it.state==="done"&&!!it.hidden}
// a card link that names a file on this Mac (file:///Users/… or /Users/… · ~/…) cannot open from an http page:
// it goes through the board's /file/<absolute path> (server.py file_ok decides which files); others stay as they are
function link(h){h=String(h||"");var m=/^file:\/\/(?:localhost)?(\/.*)$/i.exec(h);
  if(m)return "/file"+m[1].replace(/[^\/]+/g,function(x){return encodeURIComponent(safeDec(x))});
  if(/^\/(Users|Volumes|private|tmp)\//.test(h))return "/file"+h.replace(/[^\/?#]+/g,function(x){return encodeURIComponent(safeDec(x))});
  return h}
function safeDec(x){try{return decodeURIComponent(x)}catch(e){return x}}
// a topic card (kinds.json "topic"): a long-lived chat room only, never on the kanban · office · graph
function topic(it){return !!(it&&it.kind&&K[it.kind]&&K[it.kind].topic)}
// how long a card has been worked on (worktime.json, kept by the server): the time in 「하는 중」 only, not the waits.
// worked(no) → 「작업 43분」, or "" when nothing was counted; workedHtml keeps itself current without a redraw.
var WT={};
function worked(no){var w=WT[no];if(!w)return "";var m=Math.floor(((w.sec||0)+(w.on?Math.max(0,(Date.now()-Date.parse(w.on))/1000):0))/60),h=Math.floor(m/60);
  return "작업 "+(h?h+"시간"+(m%60?" "+m%60+"분":""):m?m+"분":"1분 미만")}
function workedHtml(no){return '<span class="wkt" data-wkt="'+(+no)+'" title="팀원이 일한 시간입니다. 답이나 확인을 기다린 시간은 빼고 셉니다.">'+worked(no)+'</span>'}
function wktDraw(){[].forEach.call(document.querySelectorAll("[data-wkt]"),function(x){var v=worked(x.getAttribute("data-wkt"));if(x.textContent!==v)x.textContent=v})}
function wktLoad(){if(!document.hidden)fetch("worktime.json?"+Date.now()).then(function(r){return r.ok?r.json():null}).then(function(j){if(j){WT=j;wktDraw()}}).catch(function(){})}
if(typeof document!=="undefined"){wktLoad();setInterval(wktLoad,15000)}
return {stepLabel:stepLabel,stepW:stepW,worked:worked,workedHtml:workedHtml,choices:choices,progress:progress,settle:settle,artBase:function(){return (ARTM&&ARTM.base)||"art/penguin/"},workerOf:workerOf,lookIdx:lookIdx,lookStem:lookStem,face:face,art:art,link:link,envs:function(){return ENVS},load:load,of:of,shipped:shipped,stageOf:stageOf,phase:phase,shown:shown,workersOf:workersOf,isWait:isWait,away:away,topic:topic,all:function(){return K}}})();
// any link on a board page that names a file on this Mac (cards, the 서류함, links inside the talk) is pointed at the
// board's /file/ before the click goes on, and opens in a new tab (the browser refuses file:// from an http page
// without a word); the page's own click handling (read marks) still runs
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href"),u=BoardKinds.link(h);
  if(u===h&&h.indexOf("/file/")!==0)return;a.setAttribute("href",u);if(a.hasAttribute("data-view"))return; // the board's viewer opens it, now from /file/
  a.target="_blank";a.rel="noopener"},true);

/* which card links the person has opened (server opened.json); the board and the office read the same record */
window.BoardOpened=(function(){var M=null;
  function key(h){h=String(h||"");try{h=decodeURIComponent(h)}catch(e){}h=h.split("#")[0];if(h.indexOf(location.origin+"/")===0)h=h.slice(location.origin.length);h=h.replace(/^http:\/\/(127\.0\.0\.1|localhost):\d+(?=\/)/,function(a){return a.split(":")[2]===location.port?"":a}).replace(/^file:\/\/(localhost)?/i,"/file");return /^\/(Users|Volumes|private|tmp)\//.test(h)?"/file"+h:h}
  function forUser(l){return l&&l.href&&!l.team&&!/^지시서/.test(l.label||"")}
  return {
    load:function(){return fetch("opened.json?"+Date.now()).then(function(r){return r.ok?r.json():null}).then(function(j){if(j)M=j}).catch(function(){})},
    is:function(h){return !M||!!M[key(h)]||!!M[h]}, // not read yet: nothing is called unopened
    mark:function(hs){if(!M)return;hs=hs.filter(function(h){return !M[key(h)]});if(!hs.length)return;hs.forEach(function(h){M[key(h)]=1});
      fetch("opened",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({hrefs:hs})}).catch(function(){})},
    left:function(it){var s={};return (it.links||[]).filter(function(l){if(!forUser(l)||s[l.href]||BoardOpened.is(l.href))return false;s[l.href]=1;return true})}
  }})();

// the open cards that wait for card n ("after", deps.js), straight or through another
window.BoardHeld=function(n,all){var got={},go=[n];while(go.length){var t=go.pop();(all||[]).forEach(function(c){if(c.no!==n&&!got[c.no]&&c.state!=="done"&&BoardDeps.live(c,all).indexOf(t)>=0){got[c.no]=1;go.push(c.no)}})}
  return Object.keys(got).map(Number).sort(function(a,b){return a-b})};
// the one order of the cards that wait for the person's word, everywhere: the card most others wait for, then the longest waiting
window.BoardFirst=function(all){return function(a,b){var x=a.since||"",y=b.since||"";return BoardHeld(b.no,all).length-BoardHeld(a.no,all).length||(x<y?-1:x>y?1:a.no-b.no)}};
/* decision pages (server GET /decisions): the .html files of the decisions folder whose <meta name="jy-kind"> is
   "decision" and that no card already asks with. The 결정함 (사장) and the top bar's 「정할 것」 count them beside the cards; a press
   opens the page. A page retagged 「decided」 or deleted leaves on the next load (the server's /events says so). */
window.BoardPages=(function(){var L=[];
  return {load:function(){return fetch("decisions?"+Date.now()).then(function(r){return r.ok?r.json():null}).then(function(j){if(j&&Array.isArray(j.pages))L=j.pages}).catch(function(){})},
    list:function(){return L}}})();
/* the rows behind 「정할 것」 (ask) and the results not opened yet: one row per card, whether it waits for the person's word (ask), has results not opened yet (left, newest
   first) or both. What to look at first is on top (user 12-23): a word waited for, the card more open cards wait for
   ("after", deps.js; the row says which), open work before finished; then the longest waited for a word, the newest
   for a result. 칸반 · 그래프 split it into the top bar's 「정할 것」 (ask rows) and 「안 본 결과물」. */
window.BoardTodo=function(items){var K=BoardKinds,all=items||[],first=BoardFirst(all);
  return (items||[]).filter(function(it){return !K.topic(it)}).map(function(it){
    var ask=!K.away(it)&&!it.answered&&(it.state==="wait"||it.state==="user"||((it.state==="run"||it.state==="ready")&&!!it.decide)),
      left=BoardOpened.left(it).sort(function(a,b){return (a.at||"")<(b.at||"")?1:-1}),past=!ask&&it.state==="done",l=left[0],
      hold=it.state==="done"?[]:BoardHeld(it.no,all),
      say=ask?(typeof it.decide==="string"&&it.decide?it.decide:it.short||(it.state==="user"?"직접 할 일":"정해 주세요")):l?(l.label||"보기")+(left.length>1?" 외 "+(left.length-1)+"개":""):"";
    return {it:it,ask:ask,left:left,past:past&&!!l,hold:hold.length,say:say+(hold.length?" · "+hold.join(", ")+"번이 기다림":""),at:l&&l.at||it.since||""}}).filter(function(x){return x.ask||x.left.length})
    .sort(function(a,b){return (b.ask-a.ask)||(a.past-b.past)||(b.hold-a.hold)||(a.ask?first(a.it,b.it):a.at<b.at?1:a.at>b.at?-1:b.it.no-a.it.no)})};
/* (user 12-31) the name of an Orca session's penguin: the same words on the 2D desk, the 3D tag and the chat room head */
window.BoardSessTitle=function(s){return String(s&&s.title||"").replace(/\*\*/g,"").replace(/\bctx_[0-9a-f]+\b/g,"").replace(/\b(task|feat|fix)\/[\w.\-\/]+/g,"").replace(/\([0-9a-f]{7,40}\)/g,"").replace(/\b[0-9a-f]{7,40}\b/g,"").replace(/\(\s*[,·]?\s*\)/g,"").replace(/[ \t]{2,}/g," ").trim()};
