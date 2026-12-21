// graph view (할 일마다 한 줄: 접수 → 조사 → 고치기 → 검사 → 병합 대기 → PR → 가지 → 배포 환경), shared by index.html and graph.html
var drawGraph=(function(){

function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
// steps per kind of work come from kinds.js (same list as the server's stage_of)
var shipped=BoardKinds.shipped,stageOf=BoardKinds.stageOf;
function hm(x){var d=new Date(x),t=new Date();var same=d.toDateString()===t.toDateString();return (same?"":(d.getMonth()+1)+"-"+d.getDate()+" ")+("0"+d.getHours()).slice(-2)+":"+("0"+d.getMinutes()).slice(-2)}
function getJSON(u){return fetch(u+"?"+Date.now()).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function drawGraph(root,d,L,SG){
  SG=SG||{};
  // every card not done, also the ones waiting on the person (wait · user · a decision asked): those are marked 「내 차례 기다림」
  var all=d.items.filter(function(it){return it.state!=="done"});
  function held(it){return it.state==="wait"||it.state==="user"||!!it.decide}
  // a waiting card stays on the step it reached (its phase), otherwise its kind's first step
  function stepOf(it){var s=BoardKinds.shown(it);return (it.state==="wait"||it.state==="user")&&s.indexOf(it.phase)>0?it.phase:stageOf(it)}
  var deploys=all.filter(function(it){return it.env}),tasks=all.filter(function(it){return !it.env});
  var prs={};((L&&L.prs)||[]).forEach(function(p){prs[p.id]=p});
  var edges=[],prN=[],brN=[],enN=[],seenB={},seenE={};
  // environments (config "envs"): a branch reaches the one whose "branch" it equals (or starts with, when that ends in "/");
  // the "waits" one (staging) waits for status.json "now" steps and is drawn first
  var ENVS=BoardKinds.envs(),envOf=function(b){return ENVS.filter(function(e){var x=e.branch||"";return x.slice(-1)==="/"?b.indexOf(x)===0:b===x})[0]};
  var BR=function(b){var e=envOf(b);return e&&e.waits?0:1},EN=ENVS.filter(function(e){return e.waits}).concat(ENVS.filter(function(e){return !e.waits})).map(function(e){return e.name});
  var mainB=(ENVS.filter(function(e){return !e.waits&&(e.branch||"").slice(-1)!=="/"})[0]||{branch:"develop"}).branch;
  function env(name){if(seenE[name])return;seenE[name]=1;var w=ENVS.some(function(e){return e.name===name&&e.waits}),st=w?(d.now&&d.now.steps||[]):[];var done=!st.length||st.every(function(s){return s.done});
    var dep=deploys.filter(function(it){return it.env===name}).map(function(it){return '<div class="dep">● '+it.no+' '+esc(it.title)+'</div>'}).join("");
    enN.push({id:"e:"+name,o:EN.indexOf(name),cls:done?"ok":"run",html:'<div class="k">배포 환경</div><b>'+esc(name)+'</b>'+(w&&!done?' <span class="badge b-gray">release 판 기다림</span>':'')+dep})}
  function branch(b){if(seenB[b])return;seenB[b]=1;brN.push({id:"b:"+b,o:BR(b),cls:"",html:'<div class="k">가지</div>'+esc(b)});var e=envOf(b);if(e){env(e.name);edges.push(["b:"+b,"e:"+e.name,"#9ca3af"])}}
  var ids={};tasks.forEach(function(it){(it.pr||[]).forEach(function(n){ids[n]=1})});Object.keys(prs).forEach(function(n){ids[n]=1});
  Object.keys(ids).forEach(function(n){var p=prs[n]||{title:"(닫힘 · 합쳐짐)",dest:"",check:""},bad=/실패|멈춤/.test(p.check),ok=p.check==="검사 통과";
    prN.push({id:"p:"+n,o:(p.dest?BR(p.dest):2)*1e5-n,cls:bad?"block":ok?"ok":p.check?"run":"",html:'<div class="k">PR #'+esc(n)+(p.check?' <span class="badge '+(bad?"b-block":ok?"b-ok":"b-run")+'">'+esc(p.check)+'</span>':'')+(p.dest?' → '+esc(p.dest):'')+'</div>'+esc(p.title)+(bad?'<div class="why">막힘: 자동 검사 실패</div>':'')});
    if(p.dest){branch(p.dest);edges.push(["p:"+n,"b:"+p.dest,ok?"#1f8d39":"#9ca3af"])}});
  var inDev=tasks.filter(function(it){return shipped(it)&&!(it.pr||[]).length});
  if(inDev.length){prN.push({id:"p:indev",o:1.5e5,cls:"ok",html:'<div class="k"><span class="badge b-ok">합침</span> → '+esc(mainB)+'</div>이미 '+esc(mainB)+' 에 들어간 일 '+inDev.length+'건'});branch(mainB);edges.push(["p:indev","b:"+mainB,"#1f8d39"])}
  [prN,brN,enN].forEach(function(a){a.sort(function(x,y){return x.o-y.o})});
  var po={};prN.forEach(function(n,i){po[n.id]=i});
  tasks.sort(function(a,b){return held(b)-held(a)||b.no-a.no}); // waiting on the person first
  var col0="",col1="";
  // every line has as many slots as the longest kind on screen: a shorter kind leaves its last slots empty, so the steps stay in columns
  var width=tasks.reduce(function(m,it){return Math.max(m,BoardKinds.shown(it).length)},0);
  tasks.forEach(function(it){var STEPS=BoardKinds.shown(it),sg=stepOf(it),cur=STEPS.indexOf(sg),merged=sg==="합침",bad=held(it),h=SG[it.no]||{},K=BoardKinds.of(it);
    if(merged)cur=STEPS.length;
    col0+='<div class="task'+(bad?" hold":"")+'" data-id="c:'+it.no+'"><div class="t"><span class="no">'+it.no+'</span>'+(K.tag?'<span class="kd" title="'+esc(K.name)+'">'+esc(K.tag)+'</span>':'')+esc(it.title)+'</div>'+(bad?'<div class="why"><b>'+(it.decide||it.state==="wait"?"결정 기다림":"직접 할 일 기다림")+'</b> '+esc(it.decide||it.short||"")+'</div>':'')+'</div>';
    col1+='<div class="chain">'+STEPS.map(function(s,i){var c=i<cur?"done":i===cur?(bad?"hold":"cur"):"",t=h[s];
      var first=i===0,idle=first||BoardKinds.isWait(it,s)||(it.state==="ready"&&i===cur); // waiting steps are not 하는 중; a finished worker waits
      if(i===cur&&idle&&!bad)c="cur wait";
      var sm=i<cur?(t?hm(t):"✓"):i===cur?(bad?"내 차례 기다림":first?"시작 전":idle?"기다림"+(t?" · "+hm(t)+"부터":""):"하는 중"+(t?" · "+hm(t)+"부터":"")):"";
      return (i?'<span class="ln'+(i<=cur?" done":"")+'"></span>':'')+'<div class="st '+c+'"'+(i===STEPS.length-1?' data-id="s:'+it.no+'"':'')+'>'+esc(s)+(sm?'<small>'+esc(sm)+'</small>':'')+'</div>'}).join("")+
      new Array(Math.max(0,width-STEPS.length)+1).join('<span class="ln gap"></span><div class="st gap"></div>')+'</div>';
    (it.pr||[]).forEach(function(n){edges.push(["s:"+it.no,"p:"+n,cur>=STEPS.length-1?"#1f8d39":"#d1d5db"])});
    if(merged&&!(it.pr||[]).length)edges.push(["s:"+it.no,"p:indev","#1f8d39"])});
  function stack(a){return a.map(function(n){return '<div class="n '+n.cls+'" data-id="'+esc(n.id)+'">'+n.html+'</div>'}).join("")||'<div class="sub">없음</div>'}
  root.querySelector(".ggrid").innerHTML='<div><div class="colh">할 일</div><div class="rows">'+(col0||'<div class="sub">없음</div>')+'</div></div><div><div class="colh">단계</div><div class="rows">'+col1+'</div></div>'+
    '<div><div class="colh">PR</div>'+stack(prN)+'</div><div><div class="colh">가지</div>'+stack(brN)+'</div><div><div class="colh">배포 환경</div>'+stack(enN)+'</div>';
  var G=root.querySelector(".ggrid"),W=root.getBoundingClientRect(),S=root.querySelector(".gedges");
  S.setAttribute("width",0);S.setAttribute("height",0); // measure without the old drawing, so a narrower grid (chat panel open) is not held wide
  S.setAttribute("width",root.scrollWidth);S.setAttribute("height",root.scrollHeight);
  var sx=root.scrollLeft,out="";
  function box(id){var e=G.querySelector('[data-id="'+id+'"]');return e?e.getBoundingClientRect():null}
  edges.forEach(function(e){var a=box(e[0]),b=box(e[1]);if(!a||!b)return;var x1=a.right-W.left+sx,y1=a.top+a.height/2-W.top,x2=b.left-W.left+sx,y2=b.top+b.height/2-W.top,mx=(x1+x2)/2;
    out+='<path d="M'+x1+' '+y1+' C'+mx+' '+y1+' '+mx+' '+y2+' '+(x2-6)+' '+y2+'" fill="none" stroke="'+e[2]+'" stroke-width="1.75"/><path d="M'+(x2-8)+' '+(y2-4)+' L'+(x2-1)+' '+y2+' L'+(x2-8)+' '+(y2+4)+'" fill="none" stroke="'+e[2]+'" stroke-width="1.75"/>'});
  S.innerHTML=out;
  return tasks.length}

return drawGraph})();
