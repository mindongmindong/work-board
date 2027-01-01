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
// numbers go into the pages' html as they are: whatever a hand wrote there, no mark-up
function plain(v){return typeof v==="string"?v.replace(/[<>&"'`]/g,""):typeof v==="number"?v:v==null?v:""}
function tidy(it){it.no=plain(it.no);if(it.decide&&typeof it.decide==="object"){var dq=it.decide;if(!it.compare&&dq.compare)it.compare=dq.compare;it.decide=String(dq.q||dq.question||dq.text||"정해 주세요")}
  normAsks(it);
  if(!it.state||STATES.indexOf(it.state)<0){it.state=it.decide?"wait":(it.dispatch&&String(it.dispatch).length)?"run":"todo";it._auto=1}LISTS.forEach(function(k){var v=it[k];if(v==null||Array.isArray(v))return;
  it[k]=k==="pr"||k==="after"?(String(v).match(/\d+/g)||[]).map(Number):typeof v==="object"?[v]:[v]});["pr","after"].forEach(function(k){if(it[k])it[k]=it[k].map(plain)})}
// a card's questions, one form for all (user 12-31 「정할 것은 한 형식 한 자리」): "asks" [{id, q, options, why, compare, rec}],
// several to a card; a card in the older form (decide · options · why · compare) is one question with the id "" (an empty
// "asks" leaves it in force). A question without an id of its own is q1, q2 … by order ("auto"): that name moves when
// one before it goes, so an answer finds it by its words alone (server.py card_ask the same)
function normAsks(it){var a=Array.isArray(it.asks)?it.asks.filter(function(x){return x&&typeof x==="object"&&(x.q||x.question)}).map(function(x,i){var own=x.id!=null&&x.id!=="";
    return {id:own?String(x.id):"q"+(i+1),auto:!own,q:String(x.q||x.question),options:Array.isArray(x.options)?x.options:null,why:String(x.why||""),compare:x.compare||"",rec:x.rec}}):null;
  if(!(a&&a.length)&&typeof it.decide==="string"&&it.decide.trim())a=[{id:"",q:it.decide,options:Array.isArray(it.options)?it.options:null,why:String(it.why||""),compare:it.compare||"",rec:it.rec}];
  it.asks=a||[];if(it.asks.length&&!it.decide)it.decide=it.asks[0].q}
// a question is answered once the feed holds a delivered answer that names it (the server keeps the question's words, and
// its id for the newer form); the open ones stay in "asks", the answered in "done" (newest last); "decide" is the first open one
function settle(items,feed){(items||[]).forEach(function(it){if(it&&typeof it==="object")tidy(it)});(items||[]).forEach(function(it){if(!it.asks||!it.asks.length)return;
  var f=(feed||{})[String(it.no)]||[],open=[],done=[];
  it.asks.forEach(function(q){var a=f.filter(function(x){return !x.fail&&x.decide===q.q&&(q.auto||x.ask==null||String(x.ask)===q.id)}).pop();
    if(a)done.push({id:q.id,q:q.q,options:q.options,pick:a.pick||null,act:a.act||"",said:a.body||a.subject||"",at:a.at});else open.push(q)});
  done.sort(function(a,b){return a.at<b.at?-1:a.at>b.at?1:0});it.asks=open;it.done=done;
  if(done.length){var z=done[done.length-1];it.decided=z.q;it.answer=z.act||z.said;it.answerAt=z.at;if(z.pick)it.pick=z.pick}
  if(open.length){it.decide=open[0].q;return}
  delete it.decide;if(!done.length)return;it.answered=true;
  if(it._auto)it.state=(it.dispatch&&String(it.dispatch).length)?"run":"todo"})}
// how many questions wait on a card: its open questions, or one for a card waiting on the person without a written one
// a finished or put-away card asks nothing, even with an old question left on it (real status.json had six such cards)
function askCount(it){return !it||it.state==="done"||away(it)||it.answered&&!(it.asks||[]).length?0:(it.asks||[]).length||(it.state==="wait"?1:0)}
// the choices of a card's question: status.json "options" ([{v, label, href, rec}]) when the lead wrote them, else
// read from the decide text when it lists them like 「안 A(…) / 안 B(…)? 추천: B」 or 「제목: A …(추천) / B …」;
// null when it does not (the board then shows the text as it is). {title, opts:[{v,label,href,img,rec}], more, own}
function choicesOf(q){return choices({decide:q.q,options:q.options,rec:q.rec})}
function choices(it){var d=String((it&&(it.decide||it.decided))||"").trim();if(!d)return null;
  // the lead's own choices: "v" (or "key") is what the pick sends, "img" a small picture of that choice; "rec" marks the
  // recommended one (or the card's "rec" names its v). "own" says the question is the decide line itself
  // a choice written with a label only is sent as its place in the list (1, 2 …)
  if(Array.isArray(it.options)&&it.options.length>1)return {title:"",own:true,opts:it.options.map(function(o,i){var v=String(o.v||o.key||i+1);return {v:v,label:String(o.label||""),href:o.href||"",img:o.img||"",rec:!!o.rec||(it.rec!=null&&String(it.rec)===v)}}),more:""};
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
  if(!own){var ks=of(it).steps,cur=it.state==="ready"||merged(it)?BoardKinds.where(it).step:phase(it)||it.step,k=ks.indexOf(cur),fin=it.state==="done";if(k<1||it.state==="todo")return null;
    p=ks.map(function(t,j){return {text:t,status:fin||j<k?"completed":j===k?"in_progress":"pending"}})}
  var at=-1;p.forEach(function(s,j){if(at<0&&s.status==="in_progress")at=j});
  if(at<0){at=p.filter(function(s){return s.status==="completed"}).length;if(at>=p.length)at=p.length-1}
  return {steps:p,i:at+1,n:p.length,now:(p[at]||{}).text||"",own:own}}
// a longer step name gets a wider segment, so a long one does not run into the next name on a card with eight steps
function stepW(t){return Math.max(2,String(t).length)}
// every step's name under its own segment of the bar, the current one dark and the rest gray (user 12-23, not a bare 「2/8」); a worker's own plan has long lines, so there it starts (or ends, past the middle) at the segment
function stepLabel(pg){var a=(pg.i-1)/pg.n*100,b=pg.i/pg.n*100,t=String(pg.now||"").replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]});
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
// merged (server.py merged has the same test): only kinds that go through a PR. With PRs, what the server found of them
// (it.merged: {PR: {into: its branch, "" when given up, at: when}}): all ended, the one merged last in a deployed branch,
// and no worker back at a step before 검사 since (it.again).
// Without a PR the lead's own short line says it; a worker's words there (it.noted) do not count
function env(b){return b==="develop"||ENVS.some(function(e){var x=e.branch||"";return x&&(b===x||/\/$/.test(x)&&b.indexOf(x)===0)})}
function merged(it){var k=of(it),m=it.merged||{},p=ids(it.pr);if(!k.pr)return false;
  if(!p.length)return it.phase==="합침"||it.short!==it.noted&&shipRe().test(it.short||"");
  if(!p.every(function(n){return m[n]&&typeof m[n].into==="string"&&typeof m[n].at==="string"}))return false;
  var last=p.map(function(n){return m[n]}).filter(function(x){return x.into}).reduce(function(a,x){return a&&a.at>=x.at?a:x},null);
  return !!last&&!((it.again||"")>last.at)&&(k.steps.indexOf("합침")<0||env(last.into))}
// merged and nobody at it: a card whose worker just ended (ready) is still the lead's to look at
function shipped(it){return it.state==="run"&&merged(it)}
// a card's own step. 「병합 대기」 is no step any more, and a 「합침」 nobody confirmed (merged) is none yet: such a card is at
// 검사, the last one before its merge
function phase(it){return (it.phase==="병합 대기"||it.phase==="합침")&&of(it).steps.indexOf("검사")>0?"검사":it.phase}
// the step a card is at: done = last, a PR kind past its merge = 합침,
// run and ready (its worker ended, the lead looks at it: 「팀장 확인 중」, user 12-29) = its phase when that is one of its kind's own working steps, otherwise the kind's "run" step; anything else = the first step
function stageOf(it){var k=of(it),s=k.steps,last=s[s.length-1],ph=phase(it);
  if(it.state==="done")return last;
  if((it.state==="run"||it.state==="ready")&&merged(it))return s.indexOf("합침")>=0?"합침":last; // a kind without 합침 ends at its merge
  if(it.state==="run"||it.state==="ready")return (s.indexOf(ph)>0&&ph!==last&&ph!=="합침")?ph:k.run;
  return s[0]}
// the steps the graph draws on a card's line: a PR kind stops at 검사 (합침 goes on to the PR column), done cards are not drawn
function shown(it){var k=of(it);return k.steps.filter(function(x){return x!=="끝남"&&x!=="합침"})}
// a lone id written as a string (not a list) still counts as one
function ids(x){return x==null||x===""?[]:Array.isArray(x)?x:[x]}
function workersOf(it){return ids(it.dispatch).concat(ids(it.workers))}
function isWait(it,step){return of(it).wait.indexOf(step)>=0}
// a card's short name on the office name tags (3D and 2D): its own "name" (the lead writes it), else the title cut:
// what stands before 「:」 or 「 · 」, without a closing (…), then whole words up to NAME_MAX letters; one word longer than
// that is cut with …. A name the lead wrote too long is cut the same way, a little later. A cut title often reads oddly (「항목 만들 때」): the lead gives such cards a name
var NAME_MAX=9;
function shortName(it){if(!it)return "";var n=String(it.name||"").trim();if(n)return words(n,NAME_MAX+1);
  var t=String(it.title||"").replace(/\*\*/g,"").replace(/[「」『』"]/g,"").trim(),h=t.split(/\s*[:：]\s*|\s+[·—-]\s+/)[0];if(h.length>=2)t=h;
  return words(t.replace(/\s*\([^)]*\)\s*$/,""),NAME_MAX)}
function words(t,max){if(t.length<=max)return t;
  var ws=[];t.split(/\s+/).some(function(w){if((ws.concat(w).join(" ")).length>max)return true;ws.push(w)});
  return ws.length?ws.join(" "):t.slice(0,max-1)+"…"}
// the step a seat shows (3D name tag, 2D rows), [word, tone]. d is office.js deskOf's (kind work/rest/hand/empty, step, held,
// bad, calm, over, it). tone: mine the person's turn (정할 것 · 직접 할 일) · bad a failed check · ready the worker ended and the lead looks (not a
// working step like 검사) · done merged or finished · work · idle
// A card waiting on the person with nobody at it yet (office.js kind empty) is the person's turn too: 시작 전 is only a card not started (todo)
function stageWord(d){var it=(d&&d.it)||{};if(!d)return ["",""];if(d.over)return ["끝남","done"];
  if(d.kind==="hand"||d.held||!it.answered&&(it.state==="wait"||it.state==="user"))return [it.decide||it.state!=="user"?"정할 것":"직접 할 일","mine"];
  if(d.kind==="empty"||it.state==="todo")return ["시작 전","idle"];if(d.bad)return ["검사 실패","bad"];if(it.state==="ready")return ["팀장 확인","ready"];
  if(d.calm)return [d.step||"합침","done"];return [d.step||"",d.kind==="work"?"work":"idle"]}
// a finished card the user put out of sight (status.json "hidden"); a card that is not done again shows despite it
function away(it){return it.state==="done"&&!!it.hidden}
// a card link that names a file on this Mac (file:///Users/… or /Users/… · ~/…) cannot open from an http page:
// it goes through the board's /file/<absolute path> (server.py file_ok decides which files); others stay as they are
function link(h){h=String(h||"");var m=/^file:\/\/(?:localhost)?(\/.*)$/i.exec(h);
  if(m)return "/file"+m[1].replace(/[^\/]+/g,function(x){return encodeURIComponent(safeDec(x))});
  if(/^\/(Users|Volumes|private|tmp)\//.test(h))return "/file"+h.replace(/[^\/?#]+/g,function(x){return encodeURIComponent(safeDec(x))});
  // only a web page, a file or an address on the board: "javascript:" and the like would run as the board itself
  try{if(/^https?:$/.test(new URL(h,location.href).protocol))return h}catch(e){}return NOWHERE}
var NOWHERE="about:blank";
function safeDec(x){try{return decodeURIComponent(x)}catch(e){return x}}
// a topic card (kinds.json "topic"): a long-lived chat room only, never on the kanban · office · graph
function topic(it){return !!(it&&it.kind&&K[it.kind]&&K[it.kind].topic)}
// how long a card has been worked on (worktime.json, kept by the server): the time in 「하는 중」 only, not the waits.
// worked(no) → 「작업 43분」, or "" when nothing was counted; workedHtml keeps itself current without a redraw.
var WT={};
function worked(no){var w=WT[no];return w?spent(w.sec,w.on?Date.parse(w.on)/1000:0):""}
// sec: seconds counted so far; on: since when it runs again (epoch seconds), 0 when it does not
function spent(sec,on){var m=Math.floor(((sec||0)+(on?Math.max(0,Date.now()/1000-on):0))/60),h=Math.floor(m/60);
  return "작업 "+(h?h+"시간"+(m%60?" "+m%60+"분":""):m?m+"분":"1분 미만")}
function workedHtml(no){return '<span class="wkt" data-wkt="'+(+no)+'" title="팀원이 일한 시간입니다. 답이나 확인을 기다린 시간은 빼고 셉니다.">'+worked(no)+'</span>'}
// a helper's time (office.js), kept current by the same clock
function spentHtml(sec,on){return '<span class="wkt" data-spent="'+(+sec||0)+","+(+on||0)+'">'+spent(sec,on)+'</span>'}
function wktDraw(){[].forEach.call(document.querySelectorAll("[data-spent]"),function(x){var p=x.dataset.spent.split(","),v=spent(+p[0],+p[1]);if(x.textContent!==v)x.textContent=v});[].forEach.call(document.querySelectorAll("[data-wkt]"),function(x){var v=worked(x.getAttribute("data-wkt"));if(x.textContent!==v)x.textContent=v})}
function wktLoad(){if(!document.hidden)fetch("worktime.json?"+Date.now()).then(function(r){return r.ok?r.json():null}).then(function(j){if(j){WT=j;wktDraw()}}).catch(function(){})}
if(typeof document!=="undefined"){wktLoad();setInterval(wktLoad,15000)}
return {askCount:askCount,choicesOf:choicesOf,stepLabel:stepLabel,stepW:stepW,worked:worked,spentHtml:spentHtml,workedHtml:workedHtml,choices:choices,progress:progress,settle:settle,artBase:function(){return (ARTM&&ARTM.base)||"art/penguin/"},workerOf:workerOf,lookIdx:lookIdx,lookStem:lookStem,face:face,art:art,link:link,NOWHERE:NOWHERE,envs:function(){return ENVS},load:load,of:of,shipped:shipped,stageOf:stageOf,phase:phase,shown:shown,workersOf:workersOf,isWait:isWait,shortName:shortName,stageWord:stageWord,away:away,topic:topic,all:function(){return K}}})();
// any link on a board page that names a file on this Mac (cards, the 서류함, links inside the talk) is pointed at the
// board's /file/ before the click goes on, and opens in a new tab (the browser refuses file:// from an http page
// without a word); the page's own click handling (read marks) still runs
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href"),u=BoardKinds.link(h);
  if(u===BoardKinds.NOWHERE){e.preventDefault();e.stopPropagation();return}
  if(u===h&&h.indexOf("/file/")!==0)return;a.setAttribute("href",u);if(a.hasAttribute("data-view"))return; // the board's viewer opens it, now from /file/
  a.target="_blank";a.rel="noopener"},true);

// where a card stands, for a page that names it: its step, and whether its worker has ended and the lead is looking
// (「팀장 확인 중」). A card that waits for the person (wait · user) is still at the step its work reached
BoardKinds.where=function(it){var B=BoardKinds,w=it.state==="wait"||it.state==="user",s=w?B.stageOf(Object.assign({},it,{state:"run"})):"",ph=B.phase(it);
  return {step:w&&(s==="합침"||B.shown(it).indexOf(ph)>0)?s:B.stageOf(it),checking:it.state==="ready"}};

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
      say=ask?(typeof it.decide==="string"&&it.decide?it.decide+(K.askCount(it)>1?" · 외 "+(K.askCount(it)-1)+"개":""):it.short||(it.state==="user"?"직접 할 일":"정해 주세요")):l?(l.label||"보기")+(left.length>1?" 외 "+(left.length-1)+"개":""):"";
    return {it:it,ask:ask,left:left,past:past&&!!l,hold:hold.length,say:say+(hold.length?" · "+hold.join(", ")+"번이 기다림":""),at:l&&l.at||it.since||""}}).filter(function(x){return x.ask||x.left.length})
    .sort(function(a,b){return (b.ask-a.ask)||(a.past-b.past)||(b.hold-a.hold)||(a.ask?first(a.it,b.it):a.at<b.at?1:a.at>b.at?-1:b.it.no-a.it.no)})};
/* (user 12-31) the name of an Orca session's penguin: the same words on the 2D desk, the 3D tag and the chat room head */
window.BoardSessTitle=function(s){return String(s&&s.title||"").replace(/\*\*/g,"").replace(/\bctx_[0-9a-f]+\b/g,"").replace(/\b(task|feat|fix)\/[\w.\-\/]+/g,"").replace(/\([0-9a-f]{7,40}\)/g,"").replace(/\b[0-9a-f]{7,40}\b/g,"").replace(/\(\s*[,·]?\s*\)/g,"").replace(/[ \t]{2,}/g," ").trim()};
/* a name for each line of a session room (chat.js sessHtml; 더 보기 opens the line of that name). A line with a time is
   named by it; a line Orca read has none (orca agent read), so it is named by its words and, among lines of the same
   words, by its number: a line keeps its name while the room's last 30 lines move on, where a place number would pass
   to the next line */
window.BoardSessIds=function(msgs,sid){var p="s"+String(sid||"").slice(0,8),seen={};
  return (msgs||[]).map(function(m){if(m.at)return p+m.at+m.r;var t=m.r+"\n"+(m.t||""),h=5381;for(var i=0;i<t.length;i++)h=((h*33)^t.charCodeAt(i))>>>0;
    var k=p+"-"+h.toString(36);seen[k]=(seen[k]||0)+1;return k+"-"+seen[k]})};
/* which sent lines of a session room the session's record now shows (chat.js sessPoll), so they leave the room's own
   list. A line Orca read has no time, so a sent 「네」 would match an old 「네」 (review 222 #1): each sent line keeps the
   record as it was when it went (base) and is matched only with the lines that came after it, one record line each. A line's name (BoardSessIds) cannot tell this: its number moves when old lines leave. */
window.BoardSessSeen=function(m,p){var n=function(s){return String(s||"").replace(/\s+/g," ").trim()};
  if(m.r!=="u"||(m.at&&Date.parse(m.at)<p.sent-120000))return false;var a=n(m.t),b=n(p.t);
  // the record writes the person's words as Claude Code got them: spaces may differ, a picture path may turn into [Image #N]
  if(!b)return (p.pics||[]).some(function(u){return a.indexOf(u.split("/").pop())>=0})||/\[Image #\d+\]/.test(a);
  return a===b||a.indexOf(b.slice(0,60))===0||(b.indexOf(a)===0&&a.length>=Math.min(20,b.length))};
// where the lines newer than base start in msgs: the room reads only the last 30 lines, so base is laid over msgs at the
// smallest shift where the two agree (the oldest lines of base may have left); none agree: every line is newer
window.BoardSessAfter=function(base,msgs){var b=base||[];
  for(var d=0;d<b.length;d++){var n=b.length-d,ok=n<=msgs.length;for(var i=0;i<n&&ok;i++)ok=b[d+i].r===msgs[i].r&&b[d+i].t===msgs[i].t;if(ok)return n}
  return 0};
// pend: the room's own lines in the order they went, each {cid, t, pics, sent, state, base}; the cids the record shows
// now, each record line taken once (two lines may be written the other way round). A line still going (보내는 중) waits.
// One that went before any record was read (base null) is looked for from the end of the first record it meets; every
// sent line not found takes this record as its base, so the next read looks only at what comes after it.
window.BoardSessSettle=function(msgs,pend){var shown=[],taken={};msgs=msgs||[];
  var seen=function(k,p){return !taken[k]&&BoardSessSeen(msgs[k],p)&&(taken[k]=true)};
  (pend||[]).forEach(function(p){if(p.state!=="sent")return;var k;
    if(!p.base){for(k=msgs.length-1;k>=0;k--)if(seen(k,p))return shown.push(p.cid)}
    else for(k=BoardSessAfter(p.base,msgs);k<msgs.length;k++)if(seen(k,p))return shown.push(p.cid);
    p.base=msgs.slice()});
  return shown};
