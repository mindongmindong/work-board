// graph view (할 일마다 한 줄: 접수 → 조사 → 고치기 → 검사 → PR → 가지 → 배포 환경), shared by index.html and graph.html
var drawGraph=(function(){

function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
// steps per kind of work come from kinds.js (same list as the server's stage_of)
var shipped=BoardKinds.shipped;
function hm(x){var d=new Date(x),t=new Date();var same=d.toDateString()===t.toDateString();return (same?"":(d.getMonth()+1)+"-"+d.getDate()+" ")+("0"+d.getHours()).slice(-2)+":"+("0"+d.getMinutes()).slice(-2)}
function getJSON(u){return fetch(u+"?"+Date.now()).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function drawGraph(root,d,L,SG){
  SG=SG||{};
  // every card not done, also the ones waiting on the person (wait · user · a decision asked): those are marked 「내 차례 기다림」
  var all=d.items.filter(function(it){return it.state!=="done"&&!BoardKinds.topic(it)});
  function held(it){return !it.answered&&(it.state==="wait"||it.state==="user"||!!it.decide)}
  // a waiting card stays on the step it reached (its phase), otherwise its kind's first step
  function stepOf(it){return BoardKinds.where(it).step}
  var deploys=all.filter(function(it){return it.env}),tasks=all.filter(function(it){return !it.env});
  var prs={};((L&&L.prs)||[]).forEach(function(p){prs[p.id]=p});
  var edges=[],prN=[],brN=[],enN=[],seenB={},seenE={};
  // environments (config "envs"): a branch reaches the one whose "branch" it equals (or starts with, when that ends in "/");
  // the "waits" one (staging) waits for status.json "now" steps and is drawn first
  var ENVS=BoardKinds.envs(),envOf=function(b){return ENVS.filter(function(e){var x=e.branch||"";return x.slice(-1)==="/"?b.indexOf(x)===0:b===x})[0]};
  var BR=function(b){var e=envOf(b);return e&&e.waits?0:1},EN=ENVS.filter(function(e){return e.waits}).concat(ENVS.filter(function(e){return !e.waits})).map(function(e){return e.name});
  var mainB=(ENVS.filter(function(e){return !e.waits&&(e.branch||"").slice(-1)!=="/"})[0]||{branch:"develop"}).branch;
  function env(name){if(seenE[name])return;seenE[name]=1;var w=ENVS.some(function(e){return e.name===name&&e.waits}),st=w?(d.now&&d.now.steps||[]):[];var done=!st.length||st.every(function(s){return s.done});
    var dep=deploys.filter(function(it){return it.env===name}).map(function(it){return '<div class="dep">'+it.no+' '+esc(it.title)+'</div>'}).join("");
    enN.push({id:"e:"+name,o:EN.indexOf(name),cls:done?"ok":"run",html:'<b>'+esc(name)+'</b>'+(w&&!done?'<span>release 판 기다림</span>':'')+dep})}
  function branch(b){if(seenB[b])return;seenB[b]=1;brN.push({id:"b:"+b,o:BR(b),cls:"",html:'<b>'+esc(b)+'</b>'});var e=envOf(b);if(e){env(e.name);edges.push(["b:"+b,"e:"+e.name,"var(--ds-color-chart-bar-neutral-pressed)"])}}
  var ids={};tasks.forEach(function(it){(it.pr||[]).forEach(function(n){ids[n]=1})});Object.keys(prs).forEach(function(n){ids[n]=1});
  Object.keys(ids).forEach(function(n){var p=prs[n]||{title:"(닫힘 · 합쳐짐)",dest:"",check:""},bad=/실패|멈춤/.test(p.check),ok=p.check==="검사 통과";
    prN.push({id:"p:"+n,o:(p.dest?BR(p.dest):2)*1e5-n,cls:bad?"block":ok?"ok":p.check?"run":"",html:'<b>#'+esc(n)+'</b><span class="k">'+(p.check?'<span class="bd'+(bad?" danger":"")+'">'+esc(p.check)+'</span>':'')+(p.dest?'→ '+esc(p.dest):'')+'</span><span>'+esc(p.title)+'</span>'});
    if(p.dest){branch(p.dest);edges.push(["p:"+n,"b:"+p.dest,ok?"var(--ds-color-chart-bar-neutral-pressed)":"var(--ds-color-chart-bar-neutral-pressed)"])}});
  var inDev=tasks.filter(function(it){return shipped(it)&&!(it.pr||[]).length});
  if(inDev.length){prN.push({id:"p:indev",o:1.5e5,cls:"ok",html:'<b>합침</b><span>이미 '+esc(mainB)+' 에 들어간 일 '+inDev.length+'건</span>'});branch(mainB);edges.push(["p:indev","b:"+mainB,"var(--ds-color-chart-bar-neutral-pressed)"])}
  [prN,brN,enN].forEach(function(a){a.sort(function(x,y){return x.o-y.o})});
  var po={};prN.forEach(function(n,i){po[n.id]=i});
  tasks.sort(function(a,b){return held(b)-held(a)||b.no-a.no}); // waiting on the person first
  // a card that waits for other cards on screen goes right under the last of them, indented one step per layer
  var OD=window.BoardDeps?BoardDeps.order(tasks,d.items):{list:tasks,depth:{}};tasks=OD.list;
  var col0="",col1="";
  // every line has as many slots as the longest kind on screen: a shorter kind leaves its last slots empty, so the steps stay in columns
  var width=tasks.reduce(function(m,it){return Math.max(m,BoardKinds.shown(it).length)},0);
  tasks.forEach(function(it){var STEPS=BoardKinds.shown(it),sg=stepOf(it),cur=STEPS.indexOf(sg),merged=sg==="합침",bad=held(it),h=SG[it.no]||{},K=BoardKinds.of(it);
    if(merged)cur=STEPS.length;
    var who=(it.workers||[]).join(", ")||String(it.who||"").replace(/\bctx_[0-9a-f]+\b/g,"").replace(/^팀원\s*/,"").trim();
    var dp=OD.depth[it.no]||0,ws=dp&&BoardDeps.live(it,d.items).join(" · ");
    col0+='<div class="task'+(bad?" hold":"")+(dp?" dep":"")+'"'+(dp?' style="--dep:'+dp+'"':'')+' data-id="c:'+it.no+'" data-no="'+it.no+'" data-dep-from="'+it.no+'" title="'+esc(it.title+(dp?" · "+ws+" 기다림":""))+'">'+(window.BoardDeps?BoardDeps.marks(it,d.items):'')+'<div class="t">'+(dp?'<span class="up" aria-label="'+esc(ws)+' 기다림">↳</span>':'')+'<span class="no">'+it.no+'</span>'+esc(it.title)+(K.tag?'<span class="kd">'+esc(K.tag)+'</span>':'')+'</div>'+
      '<div class="s">'+(bad?'<span class="bd warning">'+(it.decide||it.state==="wait"?"결정 기다림":"직접 할 일")+'</span>'+esc(it.decide||it.short||""):esc(who||"맡은 팀원 없음"))+'</div></div>';
    col1+='<div class="sp2">'+STEPS.map(function(s,i){var c=i<cur?"d":i===cur?"c":"",t=h[s];
      var first=i===0,idle=first||BoardKinds.isWait(it,s)||(it.state==="ready"&&i===cur); // waiting steps are not 하는 중; a finished worker waits
      var sm=i<cur?(t?hm(t):""):i===cur?(bad?"내 차례":first?"시작 전":it.state==="ready"?"팀장 확인 중":idle?"기다림":(t?hm(t)+"부터":"하는 중")):"";
      if(merged&&it.state==="ready"&&i===STEPS.length-1)sm="팀장 확인 중"; // past every step here, and still the lead's to look at
      return '<div class="s '+c+'"'+(i===STEPS.length-1?' data-id="s:'+it.no+'"':'')+'><span class="o"></span><em>'+esc(s)+'</em>'+(sm?'<small'+(i===cur&&bad?' class="h"':'')+'>'+esc(sm)+'</small>':'')+'</div>'}).join("")+
      new Array(Math.max(0,width-STEPS.length)+1).join('<div class="s gap"><span class="o"></span><em>-</em></div>')+'</div>';
    (it.pr||[]).forEach(function(n){edges.push(["s:"+it.no,"p:"+n,cur>=STEPS.length-1?"var(--ds-color-chart-bar-neutral-pressed)":"var(--ds-color-border-base)"])});
    if(merged&&!(it.pr||[]).length)edges.push(["s:"+it.no,"p:indev","var(--ds-color-chart-bar-neutral-pressed)"])});
  function stack(a){return a.map(function(n){return '<div class="n '+n.cls+'" data-id="'+esc(n.id)+'">'+n.html+'</div>'}).join("")||'<div class="sub">없음</div>'}
  root.querySelector(".ggrid").innerHTML='<div><div class="colh">할 일</div><div class="rows">'+(col0||'<div class="sub">없음</div>')+'</div></div><div><div class="colh">단계</div><div class="rows">'+col1+'</div></div>'+
    '<div><div class="colh">PR</div>'+stack(prN)+'</div><div><div class="colh">가지</div>'+stack(brN)+'</div><div><div class="colh">배포 환경</div>'+stack(enN)+'</div>';
  var G=root.querySelector(".ggrid"),W=root.getBoundingClientRect(),S=root.querySelector(".gedges");
  S.setAttribute("width",0);S.setAttribute("height",0); // measure without the old drawing, so a narrower grid (chat panel open) is not held wide
  S.setAttribute("width",root.scrollWidth);S.setAttribute("height",root.scrollHeight);
  // in the drawing's own units: a redraw while the canvas is zoomed measures scaled boxes
  var sx=root.scrollLeft,out="",k=W.width/root.offsetWidth||1;
  function box(id){var e=G.querySelector('[data-id="'+id+'"]');if(!e)return null;var r=e.getBoundingClientRect();
    return {left:(r.left-W.left)/k,right:(r.right-W.left)/k,top:(r.top-W.top)/k,width:r.width/k,height:r.height/k}}
  edges.forEach(function(e){var a=box(e[0]),b=box(e[1]);if(!a||!b)return;var st=e[0].slice(0,2)==="s:",x1=(st?a.left+a.width/2+7:a.right)+sx,y1=st?a.top+6:a.top+a.height/2,x2=b.left+sx,y2=b.top+b.height/2,mx=(x1+x2)/2;
    out+='<path d="M'+x1+' '+y1+' C'+mx+' '+y1+' '+mx+' '+y2+' '+x2+' '+y2+'" fill="none" stroke="'+e[2]+'" stroke-width="1.25"/>'});
  S.innerHTML=out;
  // lines from a waiting card to the cards it waits for (deps.js): rows in one column, so they bow out to the left
  if(window.BoardDeps){var list=BoardDeps.pairs(tasks,d.items),bx={};
    var at=function(no){if(!(no in bx)){var e=G.querySelector('.task[data-no="'+no+'"]');bx[no]=e?BoardDeps.rel(e,root):null}return bx[no]};
    list.forEach(function(p){p.a=at(p.from);p.b=at(p.to)});
    // rows above the target take its upper slots, rows below the lower ones; the farther a row, the nearer the middle
    // its slot and the wider its bow, so the arcs nest instead of crossing
    var key=function(p){return !p.a||!p.b?0:p.a.t<p.b.t?-p.a.t-1e7:-p.a.t},dist=function(p){return p.a&&p.b?Math.abs(p.a.t-p.b.t):0};
    BoardDeps.slots(list,"to",function(x,y){return key(x)-key(y)});BoardDeps.slots(list,"from",function(x,y){return x.b&&y.b?x.b.t-y.b.t:0});
    list.forEach(function(p){p.bow=10+5*list.filter(function(q){return q.to===p.to&&dist(q)<dist(p)}).length});
    BoardDeps.paint(root,list,function(p){return !p.a?null:!p.b?false:BoardDeps.side(p.a,p.b,p)},root.scrollWidth,root.scrollHeight);
    BoardDeps.bindHover(root,function(t){var c=t.closest&&t.closest(".task[data-no]");return c?+c.dataset.no:0})}
  return tasks.length}

return drawGraph})();
