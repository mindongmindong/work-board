/* 사무실 「3D」 보기: the same people as the 2D office, sitting in one room seen from a fixed camera.
   Reads nothing of its own: office.js hands over its data (window.BoardOffice) and calls Office3D.update() after each
   drawing and Office3D.mail() for each new message. The 2D office stays the default; nothing under 3d/art/ is fetched
   before 3D is chosen (localStorage "officeDim").
   Every place comes from 3d/자리.json. A point of the room becomes a point of the picture in at(); the picture is a
   FRAME of 36 × 20 metres and everything on it is placed in % of it, so a zoom only changes the size of one box.
   People: one canvas each (1.7 m square), drawn from a strip of frames (3d/art/<look>.webp, order in NEED); what stands
   in front of someone is cut out of their canvas with its outline (3d/art/front.webp + front.json). */
var Office3D=(function(){
var O=window.BoardOffice,CVW=document.querySelector(".ocvw"),BAR=CVW&&CVW.querySelector(".zb");if(!O||!BAR)return null;
var ART="3d/art/",FRAME={w:36,h:20,cy:5.2},CELL=1.7,PX=72, // PX: pixels of one metre at 100%
  RM=matchMedia("(prefers-reduced-motion: reduce)"),KEY="officeDim",VIEW="office3dView",DESKS="office3dDesks",
  SIT=20e3,LEAVE=180e3,SPEED=.96, // sits down after 20 s of work, gets up 3 min after it; metres a second on foot (a step is .12 m a frame)
  CNT={type:7,idle:7,hand:7,resty:7,restx:7,stand:7,walksw:4,walkse:4,walkne:4,walknw:4},
  WORKER=["type","hand","resty","restx","stand","walksw","walkse","walkne","walknw"],NEED={boss:["idle"],lead:["type","idle","stand","walksw","walkse","walkne","walknw"]},LOOKS=["p1","p2","p3","p4","p5"],
  WORD={work:"일하는 중",hand:"답 기다림",rest:"쉬는 중"};
var ON=false,J=null,FRONT=null,C=null,NODES=[],DOOR=null,seats=[],sofas=[],boss=null,lead=null,P={},FIRST=true,SEL=0,TIME="",TIER="",IMG={},POP="",RAF=0,CLOCK=0,TICK=0;
var esc=function(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})};
function el(tag,cls,box){var e=document.createElement(tag);if(cls)e.className=cls;if(box)box.appendChild(e);return e}
function cut(s,n){var a=Array.from(String(s||""));return a.length>n?a.slice(0,n-1).join("").trim()+"…":a.join("")}
function keep(k,v){try{localStorage.setItem(k,typeof v==="string"?v:JSON.stringify(v))}catch(e){}}
function kept(k){try{return JSON.parse(localStorage.getItem(k)||"null")}catch(e){return null}}

/* ---------- the page around it ---------- */
var seg=el("span","dimseg");seg.setAttribute("role","group");seg.setAttribute("aria-label","보기");
seg.innerHTML='<button type="button" data-dim="2d">2D</button><button type="button" data-dim="3d">3D</button><i></i>';BAR.insertBefore(seg,BAR.firstChild);
var ROOT=el("div","o3"),VP=el("div","o3v",ROOT),W=el("div","o3w",VP),BASE=el("div","o3b",W),PEOPLE=el("div","o3p",W),TAGS=el("div","o3t",W),FOOT=el("div","o3f",ROOT),POPUP=el("div","o3l",ROOT),WAIT=el("div","o3n",ROOT);
ROOT.hidden=true;POPUP.hidden=true;WAIT.setAttribute("role","status");VP.setAttribute("aria-label","3D 사무실");VP.setAttribute("role","group");CVW.insertBefore(ROOT,document.getElementById("todo"));

/* ---------- the room: places, ways ---------- */
// a point of the room → metres from the frame's top left corner
function at(x,y,z){var q=C.p(x,y,z||0),F=J["바닥"];return [q[0]-(F["가로x"]-F["세로y"])/2*Math.SQRT1_2+FRAME.w/2,q[1]-FRAME.cy+FRAME.h/2]}
function pc(p){return [(p[0]/FRAME.w*100).toFixed(3)+"%",(p[1]/FRAME.h*100).toFixed(3)+"%"]}
function dist(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1])}
function near(p){var best=null;NODES.forEach(function(n,i){n.to.forEach(function(j){if(j<i)return;var a=n.p,b=NODES[j].p,l=dist(a,b),t=l?Math.max(0,Math.min(1,((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/l/l)):0,q=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],d=dist(p,q);
  if(!best||d<best.d-1e-6)best={d:d,q:q,a:i,b:j}})});return best}
// the walking lanes as a graph: a lane's end that lies on another lane joins it there
function lanes(){var pts=[],segs=[];NODES=[];
  function node(p){for(var i=0;i<NODES.length;i++)if(dist(NODES[i].p,p)<.02)return i;NODES.push({p:p,to:[]});return NODES.length-1}
  J["길"].forEach(function(r){var q=r["점"];q.forEach(function(p){pts.push(p)});for(var i=1;i<q.length;i++)segs.push([q[i-1],q[i]])});
  segs.forEach(function(s){var l=dist(s[0],s[1]),on=[];pts.forEach(function(p){if(Math.abs(dist(s[0],p)+dist(p,s[1])-l)<.005)on.push(p)});
    on.sort(function(a,b){return dist(s[0],a)-dist(s[0],b)});for(var i=1;i<on.length;i++){var a=node(on[i-1]),b=node(on[i]);if(a!==b&&NODES[a].to.indexOf(b)<0){NODES[a].to.push(b);NODES[b].to.push(a)}}})}
// the way between two points of the lanes ({q,a,b} from near())
function way(s,e){if((s.a===e.a&&s.b===e.b))return [s.q,e.q];var D=NODES.map(function(){return 1e9}),from=[],todo=NODES.map(function(n,i){return i});
  [s.a,s.b].forEach(function(i){D[i]=dist(s.q,NODES[i].p)});
  while(todo.length){todo.sort(function(a,b){return D[a]-D[b]});var i=todo.shift();NODES[i].to.forEach(function(j){var d=D[i]+dist(NODES[i].p,NODES[j].p);if(d<D[j]-1e-9){D[j]=d;from[j]=i}})}
  var z=D[e.a]+dist(NODES[e.a].p,e.q)<=D[e.b]+dist(NODES[e.b].p,e.q)?e.a:e.b,out=[e.q];while(z!=null){out.unshift(NODES[z].p);z=from[z]}out.unshift(s.q);
  return out.filter(function(p,i){return !i||dist(p,out[i-1])>.02})}
function place(seat,p){var side=seat["쪽"],desk=seat["종류"]==="책상",face=side==="x"?[1,0]:[0,1],out=desk?null:[p[0]+face[0]*.95,p[1]+face[1]*.95],n=near(out||p),
    d=dist(p,n.q),off=desk?(d>1.1?[p[0]+(n.q[0]-p[0])*.75/d,p[1]+(n.q[1]-p[1])*.75/d]:n.q):out;
  return {name:seat["이름"],p:p,side:side,desk:desk,spare:!!seat["빈자리"],lean:seat["이름표쪽"]||"",off:off,on:n}}
function plan(){C=Board3D.camera(J);lanes();seats=[];sofas=[];
  J["자리"].forEach(function(s){var ps=Board3D.seatPoints(J,s);if(!ps.length)return;ps.forEach(function(p){var q=place(s,p);if(!q.desk){q.i=sofas.length;sofas.push(q)}else if(q.name==="사장")boss=q;else if(q.name==="팀장")lead=q;else seats.push(q)})});
  var d=J["문"][0];DOOR=near([(d["에서"]+d["까지"])/2,0])}

/* ---------- what hides whom ---------- */
function boxes(){var m={},t=J["유리"]["두께"]/2;J["자리"].forEach(function(s){var M=J["모양"][s["종류"]];if(!M["상자"])return;var bs=M["상자"].concat(M["의자"]||[]).map(function(b){return Board3D.placed(s,b)}),q={};
    [["x0",Math.min],["y0",Math.min],["x1",Math.max],["y1",Math.max]].forEach(function(k){q[k[0]]=k[1].apply(null,bs.map(function(b){return b[k[0]]}))});m[s["이름"]]=[q]});
  m["유리"]=J["유리"]["선"].map(function(l){return {x0:l[0][0]-t,x1:l[1][0]+t,y0:l[0][1]-t,y1:l[1][1]+t}});return m}
var BOXES={};
// the outlines in front of someone at p (own = the seat they sit in, already right in the picture)
function front(p,own){var c=at(p[0],p[1],(p[2]||0)+.5),out=[];Object.keys(FRONT).forEach(function(n){if(n===own)return;var f=FRONT[n],s=seats.filter(function(x){return x.name===n})[0];if(s&&s.spare&&!s.who)return;
    if(c[0]+.6<f.x||c[0]-.6>f.x+f.w||c[1]+.85<f.y||c[1]-.85>f.y+f.h)return;
    if((BOXES[n]||[]).some(function(b){return b.x0>=p[0]-.05||b.y0>=p[1]-.05}))out.push(f)});return out}

/* ---------- pictures: only the ones in use, in the size in use ---------- */
function img(name){var k=name+TIER;if(!IMG[k]){var i=IMG[k]=new Image();i.decoding="async";i.src=ART+name+TIER+".webp";i.onload=function(){i.ok=true;for(var id in P)P[id].last=""};i.onerror=function(){delete IMG[k]}}return IMG[k]}
function strip(look){var i=img(look);if(i.ok)return i;var o=IMG[look+(TIER?"":"@2x")];return o&&o.ok?o:null}
function start(ps,look){var l=NEED[look]||WORKER,n=0;for(var i=0;i<l.length;i++){if(l[i]===ps)return n;n+=CNT[l[i]]}return 0}
var TINT={day:"",dawn:"rgba(255,176,150,.10)",dusk:"rgba(150,62,40,.16)",night:"rgba(14,18,44,.22)"};
function paint(q){var s=strip(q.look),k=q.ps+q.f+TIME+(q.cutv||0);if(!s||q.last===k)return;q.last=k;var n=s.naturalHeight,c=q.cv,g=q.g;if(c.width!==n)c.width=c.height=n;
  g.globalCompositeOperation="source-over";g.clearRect(0,0,n,n);g.drawImage(s,(start(q.ps,q.look)+q.f)*n,0,n,n,0,0,n,n);
  if(TINT[TIME]){g.globalCompositeOperation="source-atop";g.fillStyle=TINT[TIME];g.fillRect(0,0,n,n)}
  if(q.front.length){var F=IMG.front;if(!F.ok){q.last="";return}g.globalCompositeOperation="destination-out";var m=n/CELL,x0=q.at[0]-CELL/2,y0=q.at[1]-CELL/2;
    q.front.forEach(function(f){g.globalAlpha=f.n==="유리"?.35:1;g.drawImage(F,f.sx,f.sy,f.sw,f.sh,(f.x-x0)*m,(f.y-y0)*m,f.w*m,f.h*m)});g.globalAlpha=1}}

/* ---------- someone in the room ----------
   spot: the seat they are in (null on foot) · want: where they are going · ps/f: the pose and its frame */
function person(id,look){var e=el("div","o3h",PEOPLE),cv=el("canvas","",e),hit=el("i","",e),t=el("button","t3",TAGS);t.type="button";e.dataset.id=t.dataset.id=id;
  var q={id:id,look:look,el:e,cv:cv,g:cv.getContext("2d"),tag:t,front:[],ps:"stand",f:0,last:"",spot:null,p:[0,0,0],n:Math.floor(Math.random()*40),blink:20+Math.random()*30|0};P[id]=q;return q}
function drop(q){q.el.remove();q.tag.remove();if(q.spot)q.spot.who=null;if(q.desk&&q.desk.who===q.id)q.desk.who=null;delete P[q.id]}
function stand(q,p,own){q.p=p;var c=q.at=at(p[0],p[1],(p[2]||0)+.5),l=pc(c),h=(J["이름표높이"]||1.14)+(q===P.boss?.08:q.ps==="hand"?.12:0),t=pc(at(p[0],p[1],(p[2]||0)+h));
  q.el.style.left=l[0];q.el.style.top=l[1];q.el.style.zIndex=Math.round((p[0]+p[1])*100);q.tag.style.left=t[0];q.tag.style.top=t[1];q.tag._p=null;
  var fr=front(p,own),v=fr.map(function(f){return f.n}).join();q.front=fr;q.cutv=q.walk?(q.cutv||0)+1:v}
function lean(q,s){q.tag.classList.toggle("to-r",!!s&&s.lean==="오른쪽");q.tag.classList.toggle("to-l",!!s&&s.lean==="왼쪽")}
function seated(q){return q.spot.desk?(q.st==="hand"&&q.look!=="lead"&&q.look!=="boss"?"hand":q.st==="work"&&q.look!=="boss"?"type":q.look==="lead"||q.look==="boss"?"idle":"type"):"rest"+q.spot.side}
function take(q,s){if(q.spot&&q.spot!==s)q.spot.who=null;q.spot=s;if(s!==lead&&s!==boss)s.who=q.id;q.walk=null;q.ps=seated(q);q.f=0;stand(q,s.p,s.name);lean(q,s);q.el.classList.remove("walk");q.tag.classList.remove("walk")}
// on foot: a hop off the seat, the lanes, a hop onto the next one
function go(q,to,then,stop){var s=q.spot?q.spot:null,a=s?s.on:near(q.p),b=to?to.on:stop,pts=[];
  if(RM.matches||!ON||document.hidden){q.held=0;off(q,false);if(to)take(q,to);if(then)then();return}
  pts=way(a,b);if(s&&dist(s.off,a.q)>.05)pts.unshift(s.off);if(!s&&dist(q.p,pts[0])>.05)pts.unshift([q.p[0],q.p[1]]);if(to&&dist(to.off,b.q)>.05)pts.push(to.off);
  pts=pts.filter(function(p,i){return !i||dist(p,pts[i-1])>.02});
  var w={from:s,to:to,pts:pts,i:0,hop:s?0:1,t:0,d:0,el:0,then:then,len:pts.reduce(function(l,p,i){return i?l+dist(p,pts[i-1]):0},0),gone:!!q.gone};
  // the way is taken: stay where one is and look again a moment later
  q.held=q.held||performance.now();if(clash(q,w)&&performance.now()-q.held<HOLD){q.hold=true;if(to&&to!==lead)to.who=q.id;if(!s&&!q.busy)off(q,true);setTimeout(function(){if(P[q.id]===q&&q.hold){q.hold=false;go(q,to,then,stop)}},300);return}
  q.held=0;off(q,false);if(s&&!q.back)s.who=null; // an errand keeps the desk
  q.walk=w;if(to&&to!==lead)to.who=q.id;q.spot=null;lean(q,null);q.el.classList.add("walk");q.tag.classList.add("walk");label();run()}
var HOP=.36,HOLD=60e3,ROOM=.95; // ROOM: two on foot stay this many metres apart
function off(q,v){q.el.classList.toggle("off",v);q.tag.classList.toggle("off",v)}
// where a walk is e seconds after its start; null once its walker sits or is out of the door
function spotAt(w,e){var p=w.pts,z=p[p.length-1],m;if(w.from){if(e<HOP){m=e/HOP;return [w.from.p[0]+(p[0][0]-w.from.p[0])*m,w.from.p[1]+(p[0][1]-w.from.p[1])*m]}e-=HOP}
  var d=e*SPEED;if(d>=w.len){if(w.gone)return null;if(!w.to)return z;m=(e-w.len/SPEED)/HOP;return m>=1?null:[z[0]+(w.to.p[0]-z[0])*m,z[1]+(w.to.p[1]-z[1])*m]}
  for(var i=1;i<p.length;i++){var l=dist(p[i-1],p[i]);if(d<=l)return [p[i-1][0]+(p[i][0]-p[i-1][0])*d/l,p[i-1][1]+(p[i][1]-p[i-1][1])*d/l];d-=l}return z}
// would this walk, started now, come too near anyone on foot or standing at someone's place?
function clash(q,w){var end=w.len/SPEED+2*HOP;return Object.keys(P).some(function(id){var o=P[id];if(o===q||!o.walk&&(o.spot||!o.busy))return false;
  for(var e=0;e<=end;e+=.15){var a=spotAt(w,e),b=o.walk?spotAt(o.walk,o.walk.el+e):o.p;if(a&&b&&dist(a,b)<ROOM)return true}return false})}
function step(q,dt){var w=q.walk;w.el+=dt;
  if(w.hop<1){w.t+=dt/HOP;var t=Math.min(1,w.t),a=w.from.p,b=w.pts[0];q.ps="stand";q.f=0;stand(q,[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]*(1-t)*(1-t)+Math.sin(t*Math.PI)*.16],w.from.name);if(t>=1){w.hop=1;w.t=0}return}
  if(w.i<w.pts.length-1){var p=w.pts[w.i],n=w.pts[w.i+1],l=dist(p,n);w.t+=dt*SPEED;w.d+=dt*SPEED;while(w.t>=l){w.t-=l;w.i++;if(w.i>=w.pts.length-1){stand(q,n);w.t=0;return}p=n;n=w.pts[w.i+1];l=dist(p,n)}
    var dx=n[0]-p[0],dy=n[1]-p[1];q.ps="walk"+(Math.abs(dx)>Math.abs(dy)?dx>0?"se":"nw":dy>0?"sw":"ne");q.f=Math.floor(w.d/.12)%4;stand(q,[p[0]+dx*w.t/l,p[1]+dy*w.t/l,0]);return}
  if(w.to){w.t+=dt/HOP;var u=Math.min(1,w.t),c=w.pts[w.pts.length-1],e=w.to.p;q.ps="stand";q.f=0;stand(q,[c[0]+(e[0]-c[0])*u,c[1]+(e[1]-c[1])*u,e[2]*u*(2-u)+Math.sin(u*Math.PI)*.12],w.to.name);if(u<1)return;take(q,w.to);label()}
  else{q.walk=null;q.ps="stand";q.f=0;q.el.classList.remove("walk");q.tag.classList.remove("walk")}
  if(w.then)w.then()}
var LASTT=0;
function run(){if(!RAF){LASTT=0;RAF=requestAnimationFrame(function f(t){RAF=0;var dt=LASTT?Math.min(.1,(t-LASTT)/1000):.016,on=false;LASTT=t;if(!ON||away())return;
  Object.keys(P).forEach(function(id){var q=P[id];if(!q||!q.walk)return;step(q,dt);if(P[id]){paint(q);if(q.walk)on=true}});lift();if(on)RAF=requestAnimationFrame(f);else settle()})}}
function away(){return document.hidden||O.away()}
// the one clock of everyone who is not on foot: 8 pictures a second
function tick(){if(!ON||away())return;TICK++;for(var id in P){var q=P[id];if(q.walk){if(!RAF)run();continue}q.n++;var ps=q.ps,six=CNT[ps]===7,slow=ps==="type"?1:ps==="hand"?2:4,still=RM.matches||(ps==="type"&&(q.st!=="work"||q.n%56>44));
    if(!still)q.f=Math.floor(q.n/slow)%6;else q.f=0;if(--q.blink<=0&&six&&!RM.matches&&(q.f===0||slow===4)){q.f=6;q.blink=18+Math.random()*34|0}paint(q)}
  if(TICK%8===0)settle();if(TICK%240===0)clock()}

/* the name of someone on foot steps up over any card it would cover */
function tagBox(b,p){if(!b._w){b._w=b.offsetWidth;b._h2=b.offsetHeight}var w=b._w,x=p[0]*S,l=b.classList.contains("to-r")?x-18:b.classList.contains("to-l")?x-w+18:x-w/2;return {l:l,r:l+w,b:p[1]*S,t:p[1]*S-b._h2}}
function lift(){var all=[].filter.call(TAGS.children,function(b){return !b.hidden&&!b.classList.contains("off")}),still=[],go=[];
  all.forEach(function(b){var q=P[b.dataset.id],p=b._p||(b._p=[parseFloat(b.style.left)/100*FRAME.w,parseFloat(b.style.top)/100*FRAME.h]);if(q&&!q.spot)go.push([b,p]);else{still.push(tagBox(b,p));if(b._up){b._up=0;b.style.setProperty("--up","0px")}}});
  go.sort(function(a,b){return b[1][1]-a[1][1]});go.forEach(function(g){var b=g[0],k=tagBox(b,g[1]),up=0,m=b._up?20:8,hit=true;for(var n=0;hit&&n<30;n++){hit=false;still.forEach(function(o){if(k.l-m<o.r&&o.l<k.r+m&&k.t-up-3<o.b&&o.t<k.b-up+3){up=k.b-o.t+4;hit=true}})}
    still.push({l:k.l,r:k.r,t:k.t-up,b:k.b-up});if(Math.abs((b._up||0)-up)>.2){if(Math.abs((b._up||0)-up)>12&&!RM.matches)b.animate([{opacity:0},{opacity:1}],180);b._up=up;b.style.setProperty("--up",up.toFixed(1)+"px")}})}

/* ---------- where everyone belongs ---------- */
var FOLK=[],MORE={desk:[],sofa:[]},ERRAND=[];
function folk(){var by={},out=[];O.seats(O.desks()).forEach(function(x){var jobs=x.jobs||[x.one],d=x.rep||x.one;if(d.kind==="empty"||d.over)return;
    var ask=jobs.filter(function(j){return j.kind==="hand"}),q=ask[0]||x.cur||d,name=x.who||(d.it?O.memberOf(d.it):"")||O.clean(d.title),live=O.seatLive(jobs),st=ask.length?"hand":x.cur||d.kind==="work"?"work":"rest",id="m:"+name;if(by[id])id+=":"+(d.no||d.key);by[id]=1;
    out.push({id:id,name:name,look:BoardKinds.lookStem(name,LOOKS),st:st,ask:ask.length,job:q.it&&O.clean(q.title)!==name?O.clean(q.title):"",no:q.no||0,key:q.no||q.key,nos:jobs.map(function(j){return j.no}),hs:live.hs.filter(function(h){return h.run}).length,ms:live.ms.length})});
  O.homeRooms().open.forEach(function(r){var s=(r.sessions||[]).map(function(x){return x.state}),name=O.roomLabel(r);out.push({id:"r:"+r.id,name:name,look:BoardKinds.lookStem(name,LOOKS),st:s.indexOf("working")>=0?"work":"hand",ask:0,job:"사장이 연 세션",no:0,key:null,nos:[],hs:0,ms:0})});
  return out}
function deskFor(id){var m=kept(DESKS)||{},w=seats.filter(function(s){return s.name===m[id]&&(!s.who||s.who===id)})[0];
  if(!w){var held={};FOLK.forEach(function(f){if(f.id!==id&&m[f.id])held[m[f.id]]=1});w=seats.filter(function(s){return !s.who&&!held[s.name]})[0]||seats.filter(function(s){return !s.who})[0]}
  if(w&&m[id]!==w.name){m[id]=w.name;keep(DESKS,m)}return w||null}
function settle(){if(!J||!ON)return;var now=Date.now(),here={};MORE={desk:[],sofa:[]};
  FOLK.forEach(function(f){var q=P[f.id];here[f.id]=1;
    if(q&&q.look!==f.look){drop(q);q=null}
    if(!q){var home=f.st==="rest"?sofas.filter(function(s){return !s.who})[0]:deskFor(f.id);if(!home){MORE[f.st==="rest"?"sofa":"desk"].push(f);return}
      if(home.spare)spare(home,true);q=person(f.id,f.look);q.st=f.st;q.at0=now;q.info=f;
      if(FIRST||RM.matches||away())take(q,home);else{q.p=[DOOR.q[0],DOOR.q[1],0];home.who=f.id;q.back=true;go(q,home,function(){q.back=false})}}
    q.info=f;if(q.st!==f.st){q.st=f.st;q.at0=now}
    if(q.walk||q.busy||q.hold)return;
    if(q.spot){var n=null;if(!q.spot.desk&&q.st!=="rest"&&(q.st==="hand"||now-q.at0>=SIT)){n=deskFor(q.id);if(n&&n.spare)spare(n,true)}
      else if(q.spot.desk&&q.st==="rest"&&now-q.at0>=LEAVE)n=sofas.filter(function(s){return !s.who})[0];
      if(n){go(q,n);return}var ps=seated(q);if(ps!==q.ps){q.ps=ps;q.f=0;q.n=0;stand(q,q.p,q.spot.name)}}});
  Object.keys(P).forEach(function(id){var q=P[id];if(id==="lead"||id==="boss"||here[id]||q.gone)return;q.gone=true;q.hold=false;q.tag.hidden=true;if(q.walk||!q.spot||RM.matches){drop(q);return}go(q,null,function(){drop(q);label()},DOOR)});
  seats.forEach(function(s){if(s.spare)spare(s,!!s.who)});FIRST=false;errand();label()}
function spare(s,on){var n=/\d+/.exec(s.name)[0],i=BASE.querySelector('[data-s="'+n+'"]');if(!on){if(i)i.remove();s.shown=false;return}var src=ART+"seat"+n+"-"+TIME+TIER+".webp",f=FRONT["seat"+n];if(!i){i=el("img","o3s",BASE);i.alt="";i.dataset.s=n;var b=SPARE[n];i.style.cssText="left:"+b[0]*100+"%;top:"+b[1]*100+"%;width:"+b[2]*100+"%;height:"+b[3]*100+"%"}if(i.getAttribute("src")!==src)i.src=src}
var SPARE={};

/* ---------- a word carried on foot: to the other one's place and back ---------- */
function who(no){return FOLK.filter(function(f){return f.nos.indexOf(+no)>=0}).map(function(f){return P[f.id]})[0]||null}
function mail(dir,no){if(!ON||!J||RM.matches||away())return;var w=who(no),L=P.lead,a,b;
  if(/^팀장 → 팀원/.test(dir)){a=L;b=w}else if(/^팀원 → 팀장/.test(dir)){a=w;b=L}else if(/^팀원 → 사용자/.test(dir)){a=w||L;b=P.boss}else if(/→ 사용자/.test(dir)){a=L;b=P.boss}
  if(!a||!b||a===b||ERRAND.some(function(e){return e.a===a.id&&e.b===b.id}))return;ERRAND.push({a:a.id,b:b.id});if(ERRAND.length>3)ERRAND.shift();errand()}
function errand(){ERRAND=ERRAND.filter(function(e){var q=P[e.a],t=P[e.b];if(!q||!t||q.gone||t.gone)return false;if(q.walk||q.busy||q.hold||!q.spot||!t.spot)return true;
    var home=q.spot,on=near(t.spot===boss?[boss.p[0],boss.p[1]+1.9]:[t.spot.on.q[0]+(t.spot.desk?.55:0),t.spot.on.q[1]]);q.busy=true;q.back=true;
    go(q,null,function(){q.last="";setTimeout(function(){if(!P[q.id])return;go(q,home,function(){q.back=false;q.busy=false;settle()})},1300)},on);if(home!==lead)home.who=q.id;return false})}

/* ---------- name cards ---------- */
function put(b,cls,html,aria){if(b._h!==html){b._h=html;b.innerHTML=html;b._w=0}["work","ask","rest","sel","sys"].forEach(function(c){b.classList.toggle(c,(" "+cls+" ").indexOf(" "+c+" ")>=0)});if(b.getAttribute("aria-label")!==aria)b.setAttribute("aria-label",aria)}
function card(name,n,job){return '<span class="n"><i></i><b>'+esc(name)+'</b>'+(n?'<em>'+(+n)+'</em>':'')+'</span>'+(job?'<span class="j">'+esc(job)+'</span>':'')}
function fixed(id,pt,side){var b=TAGS.querySelector('[data-id="'+id+'"]');if(!b){b=el("button","t3",TAGS);b.type="button";b.dataset.id=id;var p=pc(at(pt[0],pt[1],pt[2]));b.style.left=p[0];b.style.top=p[1];if(side)b.classList.add(side==="오른쪽"?"to-r":"to-l")}return b}
function label(){FOLK.forEach(function(f){var q=P[f.id];if(!q)return;var sel=SEL&&f.nos.indexOf(SEL)>=0,tail=f.hs?" · 조수 "+f.hs:"",job=q.walk||q.st==="rest"&&q.spot&&!q.spot.desk?"":cut(f.job,20);
    put(q.tag,(f.st==="hand"?"ask":f.st)+(sel?" sel":""),card(f.name+tail,f.ask,job),f.name+" · "+WORD[f.st]+(f.job?" · "+f.job:"")+(f.ask?" · 정할 것 "+f.ask:"")+tail);q.tag.title=f.name+" · "+WORD[f.st]+(f.job?"\n"+f.job:"");q.el.classList.toggle("sel",!!sel)});
  var my=O.mine().length,L=O.lead(),hp=O.helpers().filter(function(h){return h.run}).length,b=P.boss,l=P.lead;
  if(b)put(b.tag,my?"ask":"rest",card("사장",my,""),"사장 자리 · "+(my?"확인할 것 "+my:"확인할 것 없음"));
  if(l){l.st=L.on?"work":"rest";put(l.tag,l.st+(O.leadSel()?" sel":""),card("팀장"+(hp?" · 조수 "+hp:""),0,L.on&&!l.walk?cut(L.say,20):""),"팀장 자리 · "+(L.on?L.say||"일하는 중":"쉬는 중"));if(l.spot&&!l.walk){var ps=seated(l);if(ps!==l.ps){l.ps=ps;l.f=0}}}
  var rd=O.READ(),nw=O.outs().filter(function(o){return !rd[o.href]}).length,F={};J["자리"].forEach(function(s){if(s["이름표"])F[s["이름"]]=s});
  put(fixed("cab",F["서류함"]["이름표"],F["서류함"]["이름표쪽"]),"sys",card("서류함"+(nw?" · 안 본 것 "+nw:""),0,""),"서류함"+(nw?" · 안 본 것 "+nw:""));
  var ms=O.machines().length+FOLK.reduce(function(n,f){return n+f.ms},0),pipe=(O.live().pipes||[])[0],sv=fixed("server",F["서버"]["이름표"],F["서버"]["이름표쪽"]);sv.disabled=true;
  put(sv,pipe?"work sys":"sys",card(pipe?"배포 #"+pipe.no:"서버",0,ms?"켜 둔 기계 "+ms:""),"서버"+(pipe?" · 배포 #"+pipe.no+" "+(pipe.name||""):"")+(ms?" · 켜 둔 기계 "+ms:""));
  // more people than places: one card that opens the list
  [["desk","moreDesk",[14,2.9,0]],["sofa","moreSofa",[14,12.4,0]]].forEach(function(m){var n=MORE[m[0]].length,c=TAGS.querySelector('[data-id="'+m[1]+'"]');if(!n){if(c)c.remove();return}put(fixed(m[1],m[2]),"sys",card("외 "+n+"명",0,""),"외 "+n+"명 · 목록 보기")});
  tight();lift();foot();todo();if(POP)popup()}
// a job that took two lines leaves the card as wide as its limit: narrow it to the words
function tight(){[].forEach.call(TAGS.children,function(b){b._w=0});[].forEach.call(TAGS.querySelectorAll(".j"),function(j){var k=j.textContent+W.classList.contains("tight");if(j._k===k)return;j._k=k;j.style.width="";if(W.classList.contains("tight"))return;var r=document.createRange();r.selectNodeContents(j);var q=r.getBoundingClientRect(),z=G||1;if(q.height/z>20)j.style.width=Math.ceil(q.width/z)+1+"px"})}

/* ---------- 빈방 · 다른 프로젝트: one quiet line that opens a list ---------- */
function foot(){var e=O.homeRooms().empty.length,h=O.homeProject(),ps={};O.rooms().forEach(function(r){if(r.project!==h)ps[r.project]=1});var n=Object.keys(ps).length,
    s=(e?'<button type="button" data-pop="empty" aria-expanded="'+(POP==="empty")+'">빈방 '+e+'</button>':'')+(e&&n?'<span aria-hidden="true">·</span>':'')+(n?'<button type="button" data-pop="isles" aria-expanded="'+(POP==="isles")+'">다른 프로젝트 '+n+'</button>':'');
  if(FOOT._h!==s){FOOT._h=s;FOOT.innerHTML=s}FOOT.hidden=!s}
function row3(name,note,key){return '<'+(key?'button type="button" data-open3="'+esc(key)+'"':'div')+' class="o3r"><b>'+esc(name)+'</b>'+(note?'<span>'+esc(note)+'</span>':'')+'</'+(key?'button':'div')+'>'}
function head3(t,n){return '<div class="o3h2">'+esc(t)+(n?' <span>'+esc(n)+'</span>':'')+'</div>'}
function popup(){var h="",R=O.rooms(),home=O.homeProject(),ps=[];
  if(POP==="empty"){var e=O.homeRooms().empty,on=e.filter(function(r){return r.terms}),off=e.filter(function(r){return !r.terms});
    if(on.length)h+=head3("켜 둔 것이 있는 방",on.length)+on.map(function(r){return row3(O.roomLabel(r),"켜 둔 기계 "+r.terms)}).join("");if(off.length)h+=head3("비어 있는 방",off.length)+off.map(function(r){return row3(O.roomLabel(r))}).join("")}
  else if(POP==="isles"){R.forEach(function(r){if(r.project!==home&&ps.indexOf(r.project)<0)ps.push(r.project)});
    h=ps.map(function(p){var rs=R.filter(function(r){return r.project===p}),occ=rs.filter(function(r){return (r.sessions||[]).length}),em=rs.length-occ.length;
      return head3(p||"이름 없는 프로젝트",em?"빈방 "+em:"")+occ.map(function(r){var w=r.sessions.filter(function(x){return /^(working|waiting|blocked)$/.test(x.state)}).pop(),x=w||r.sessions[r.sessions.length-1],t=O.clean(x.title||"");
        return row3(O.roomLabel(r),"사장이 연 세션 · "+(!w?"쉬는 중":w.state==="working"?"일하는 중":"답 기다림")+(t&&t!==O.roomLabel(r)?" · "+t:""))}).join("")}).join("")}
  else if(MORE[POP]&&MORE[POP].length)h=head3("외 "+MORE[POP].length+"명")+MORE[POP].map(function(f){return row3(f.name,WORD[f.st]+(f.job?" · "+f.job:""),f.key)}).join("");
  if(!h){POP="";POPUP.hidden=true;return}POPUP.hidden=false;if(POPUP._h!==h){POPUP._h=h;POPUP.innerHTML=h}}
function pop(k,from){POP=POP===k?"":k;if(!POP)POPUP.hidden=true;popup();foot();if(POP){POPUP.tabIndex=-1;POPUP.focus()}else if(from)from.focus()}
// 확인할 것 keeps to two rows here, so it does not grow over the desks; beside an open talk only its heading stays
function todo(){var t=document.getElementById("todo"),n=t.querySelectorAll(".tr").length,b=t.querySelector(".o3m"),m=VW&&VW<1100?0:2;t.classList.toggle("o3few",!m&&n>0);if(n<=m){if(b)b.remove();t.classList.remove("o3all");return}
  if(!b){b=el("button","o3m",t);b.type="button";b.addEventListener("click",function(){t.classList.toggle("o3all");todo()})}var w=t.classList.contains("o3all")?"접기":m?"더 보기 "+(n-m):"보기";if(b.textContent!==w)b.textContent=w;b.setAttribute("aria-expanded",t.classList.contains("o3all"))}

/* ---------- the time of day ---------- */
function param(k){var q=location.search;try{if(parent!==window&&!new RegExp("[?&]"+k+"=").test(q))q=parent.location.search}catch(e){}var m=new RegExp("[?&]"+k+"=([^&]*)").exec(q);return m?decodeURIComponent(m[1]):""}
function mins(s,d){var m=/^(\d+):(\d+)$/.exec(s||"");return m?+m[1]*60+ +m[2]:d}
function hour(){if(document.documentElement.getAttribute("data-theme")==="dark")return "night";var d=new Date(),i=window.BoardSky&&BoardSky.info()||{},m=mins(param("sky"),d.getHours()*60+d.getMinutes()),r=mins(i.rise,390),s=mins(i.set,1110);
  return m<r-40||m>=s+40?"night":m<r+80?"dawn":m>=s-80?"dusk":"day"}
function clock(){var t=hour(),big=S*(window.devicePixelRatio||1)>80?"@2x":"";if(t===TIME&&big===TIER)return;var time=t!==TIME;TIME=t;TIER=big;ROOT.dataset.time=t;
  var i=new Image(),old=BASE.querySelector(".o3g.on");i.className="o3g";i.alt="";i.draggable=false;WAIT.textContent=old?"":"사무실을 여는 중";i.onload=function(){if(TIME!==t||TIER!==big)return;WAIT.textContent="";BASE.insertBefore(i,BASE.querySelector(".o3s"));i.getBoundingClientRect();i.classList.add("on");
      var gone=[].filter.call(BASE.querySelectorAll(".o3g"),function(x){return x!==i});setTimeout(function(){gone.forEach(function(x){x.remove()})},time?900:0);seats.forEach(function(s){if(s.spare&&s.who)spare(s,true)})};
  i.onerror=function(){WAIT.textContent="사무실 그림을 받지 못했습니다. 새로 고쳐 주세요.";TIME=""};i.src=ART+"room-"+t+big+".webp";
  Object.keys(IMG).forEach(function(k){if(k!=="front"&&/@2x$/.test(k)!==!!big&&!/@2x$/.test(k)===!!big)IMG[k].old=1});for(var id in P){P[id].last="";img(P[id].look)}
  if(big)Object.keys(IMG).forEach(function(k){if(IMG[k].old&&k!=="front")setTimeout(function(){if(TIER===big)delete IMG[k]},5000)})}

/* ---------- moving about: one transform while it moves, the true size when it stops ---------- */
var S=64,X=0,Y=0,S0=0,G=1,T=0,VW=0,VH=0,TOUCHED=false;
function room(){var F=J["바닥"],a=F["가로x"],d=F["세로y"],h=F["벽높이"],t=F["벽두께"],ps=[[-t,-t,h],[a,-t,h],[-t,d,h],[a,-t,0],[-t,d,-F["두께"]],[a,d,-F["두께"]]].map(function(q){return at(q[0],q[1],q[2])}),xs=ps.map(function(p){return p[0]}),ys=ps.map(function(p){return p[1]});return {x0:Math.min.apply(null,xs),x1:Math.max.apply(null,xs),y0:Math.min.apply(null,ys),y1:Math.max.apply(null,ys)}}
function fitS(){var r=room(),m=J["카메라"]["둘레여백px"];return Math.min((VW-2*m)/(r.x1-r.x0),(VH-2*m)/(r.y1-r.y0))}
function minS(){return Math.min(Math.max(VW/FRAME.w,VH/FRAME.h),fitS())}
function hold(){S=Math.max(minS(),Math.min(PX*2,S));var w=FRAME.w*S,h=FRAME.h*S;X=w<=VW?(VW-w)/2:Math.max(VW-w,Math.min(0,X));Y=h<=VH?(VH-h)/2:Math.max(VH-h,Math.min(0,Y))}
function move(){hold();G=S/S0;W.style.transform="translate3d("+X.toFixed(2)+"px,"+Y.toFixed(2)+"px,0)"+(G!==1?" scale("+G.toFixed(5)+")":"");if(G!==1)W.style.setProperty("--g",(1/G).toFixed(5));W.classList.add("mv");percent();clearTimeout(T);T=setTimeout(rest,140)}
function rest(){clearTimeout(T);if(!J)return;hold();X=Math.round(X);Y=Math.round(Y);S0=S;G=1;W.style.width=FRAME.w*S+"px";W.style.height=FRAME.h*S+"px";W.style.setProperty("--g",1);W.style.transform="translate("+X+"px,"+Y+"px)";W.classList.remove("mv");todo();W.classList.toggle("tight",S<46);W.classList.toggle("near",S>=46&&S<52);tight();lift();percent();clock();
  if(TOUCHED)keep(VIEW,{s:+(S/PX).toFixed(3),x:+((VW/2-X)/S).toFixed(3),y:+((VH/2-Y)/S).toFixed(3)})}
function fit(){var r=room();S=fitS();X=VW/2-S*(r.x0+r.x1)/2;Y=VH/2-S*(r.y0+r.y1)/2;TOUCHED=false;try{localStorage.removeItem(VIEW)}catch(e){}rest()}
function zoom(s,cx,cy){if(cx==null){cx=VW/2;cy=VH/2}s=Math.max(minS(),Math.min(PX*2,s));X=cx-(cx-X)*s/S;Y=cy-(cy-Y)*s/S;S=s;TOUCHED=true;move()}
function percent(){var b=BAR.querySelector("[data-z='1']"),t=Math.round(S/PX*100)+"%";if(b&&b.textContent!==t)b.textContent=t}
function size(){if(!ON||!J)return;var w=VP.clientWidth,h=VP.clientHeight;if(!w||!h||w===VW&&h===VH)return;var cx=(VW/2-X)/S,cy=(VH/2-Y)/S,v=!S0&&kept(VIEW);VW=w;VH=h;
  if(v&&+v.s){TOUCHED=true;S=v.s*PX;X=VW/2-v.x*S;Y=VH/2-v.y*S;rest()}else if(TOUCHED){X=VW/2-cx*S;Y=VH/2-cy*S;rest()}else fit()}
BAR.addEventListener("click",function(e){var d=e.target.closest("[data-dim]");if(d){show(d.dataset.dim==="3d");return}if(!ON||!J)return;var b=e.target.closest("[data-z]");if(!b)return;e.stopImmediatePropagation();var z=b.dataset.z;if(z==="fit")fit();else zoom(z==="1"?PX:S+(z==="+"?.1:-.1)*PX)},true);
// two fingers on a trackpad move the ground, a pinch or a mouse wheel zooms
var wheelAt=0,wheelZ=false;
VP.addEventListener("wheel",function(e){e.preventDefault();if(!J)return;var r=VP.getBoundingClientRect(),n=e.timeStamp;if(n-wheelAt>200)wheelZ=!e.ctrlKey&&!e.deltaX&&(e.deltaMode===1||!!e.wheelDeltaY&&Math.abs(e.wheelDeltaY)%120===0);wheelAt=n;
  if(e.ctrlKey||e.metaKey||wheelZ)zoom(S*Math.exp(-Math.max(-60,Math.min(60,e.deltaMode===1?e.deltaY*20:e.deltaY))*(wheelZ&&!e.ctrlKey?.003:.005)),e.clientX-r.left,e.clientY-r.top);else{X-=e.deltaX;Y-=e.deltaY;TOUCHED=true;move()}},{passive:false});
var gs=0;VP.addEventListener("gesturestart",function(e){e.preventDefault();gs=S});VP.addEventListener("gesturechange",function(e){e.preventDefault();var r=VP.getBoundingClientRect();zoom(gs*e.scale,e.clientX-r.left,e.clientY-r.top)});
var drag=null,dragged=false;
VP.addEventListener("pointerdown",function(e){if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,X:X,Y:Y,id:e.pointerId,on:false};dragged=false});
VP.addEventListener("pointermove",function(e){if(!drag||e.pointerId!==drag.id)return;var dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.on){if(Math.abs(dx)<4&&Math.abs(dy)<4)return;drag.on=dragged=true;VP.classList.add("pan");try{VP.setPointerCapture(e.pointerId)}catch(x){}}X=drag.X+dx;Y=drag.Y+dy;TOUCHED=true;move()});
["pointerup","pointercancel","lostpointercapture"].forEach(function(n){VP.addEventListener(n,function(){if(drag&&drag.on)VP.classList.remove("pan");drag=null})});
// 3D cards answer here; a press must not reach the 2D office's own page-wide clicks
VP.addEventListener("click",function(e){if(dragged){dragged=false;e.preventDefault();e.stopPropagation();return}var t=e.target.closest("[data-id]");if(!t){if(POP)pop(POP);return}var id=t.dataset.id,q=P[id],from=q?q.tag:t;
  if(id==="boss")O.openPanel({t:"tray",id:0},from);else if(id==="lead")O.openPanel({t:"lead",id:0},from);else if(id==="cab")O.openPanel({t:"cab",id:0},from);else if(id==="moreDesk")pop("desk",from);else if(id==="moreSofa")pop("sofa",from);else if(q&&q.info&&q.info.key)O.openPanel({t:"desk",id:q.info.key},from)});
["mouseover","mouseout","focusin","focusout"].forEach(function(n){VP.addEventListener(n,function(e){var t=e.target.closest("[data-id]"),q=t&&P[t.dataset.id];if(q){var on=n==="mouseover"||n==="focusin";q.el.classList.toggle("lit",on);q.tag.classList.toggle("lit",on)}})});
// a name card reached by the keyboard comes into view
TAGS.addEventListener("focusin",function(e){var t=e.target.closest(".t3");VP.scrollLeft=VP.scrollTop=0;if(!t||!t.matches(":focus-visible"))return;var r=t.getBoundingClientRect(),v=VP.getBoundingClientRect(),dx=r.left<v.left+16?v.left+16-r.left:r.right>v.right-16?v.right-16-r.right:0,dy=r.top<v.top+16?v.top+16-r.top:r.bottom>v.bottom-16?v.bottom-16-r.bottom:0;if(dx||dy){X+=dx;Y+=dy;move()}});
FOOT.addEventListener("click",function(e){var b=e.target.closest("[data-pop]");if(b)pop(b.dataset.pop,b)});
POPUP.addEventListener("click",function(e){var r=e.target.closest("[data-open3]");if(r)O.openPanel({t:"desk",id:r.dataset.open3},r)});
document.addEventListener("keydown",function(e){if(e.key!=="Escape"||!ON||!POP)return;var k=POP,b=FOOT.querySelector('[data-pop="'+k+'"]');pop(k,b)});

/* ---------- on and off ---------- */
function get(u){return fetch(u).then(function(r){if(!r.ok)throw 0;return r.json()})}
var LOADING=null;
function load(){return LOADING||(LOADING=Promise.all([get("3d/"+encodeURIComponent("자리.json")),get(ART+"front.json")]).then(function(x){J=x[0];FRONT={};SPARE=x[1].seats;plan();BOXES=boxes();Object.keys(x[1].at||{}).forEach(function(n){var b=x[1].at[n];BOXES[n]=[{x0:b[0],y0:b[1],x1:b[2],y1:b[3]}]});var a=x[1].front;Object.keys(a).forEach(function(n){var f=a[n];FRONT[n]={n:n,x:f[0]*FRAME.w,y:f[1]*FRAME.h,w:f[2]*FRAME.w,h:f[3]*FRAME.h,sx:f[4],sy:f[5],sw:f[6],sh:f[7]}});
    var F=IMG.front=new Image();F.onload=function(){F.ok=true;for(var id in P)P[id].last=""};F.src=ART+"front.webp";W.style.setProperty("--cell",CELL/FRAME.w*100+"%");W.style.setProperty("--cellh",CELL/FRAME.h*100+"%")},function(){LOADING=null;WAIT.textContent="사무실 그림을 받지 못했습니다. 새로 고쳐 주세요."}))}
function show(on){keep(KEY,on?"3d":"2d");turn(on)}
function turn(on){var was=ON;ON=on;seg.querySelectorAll("button").forEach(function(b){b.setAttribute("aria-pressed",String((b.dataset.dim==="3d")===on))});CVW.classList.toggle("on3d",on);ROOT.hidden=!on;
  if(!on){clearInterval(CLOCK);CLOCK=0;POP="";POPUP.hidden=true;if(was)O.repaint();return}
  load().then(function(){if(!ON||!J)return;VW=VH=0;size();update();if(!CLOCK)CLOCK=setInterval(tick,125)})}
function update(){if(!ON||!J||!O.ready())return;percent();FOLK=folk();
  if(!P.boss){var b=person("boss","boss");b.st="rest";take(b,boss);var l=person("lead","lead");l.st=O.lead().on?"work":"rest";take(l,lead);clock();img("boss");img("lead")}
  settle()}
addEventListener("message",function(e){if(e.origin===location.origin&&e.data&&e.data.board==="sel"){SEL=+e.data.no||0;if(ON&&J)label()}});
addEventListener("boardtheme",function(){if(ON&&J)clock()});
document.addEventListener("visibilitychange",function(){if(ON&&J&&!document.hidden){clock();settle()}});
if(typeof ResizeObserver==="function")new ResizeObserver(size).observe(VP);else addEventListener("resize",size);
var dim="";try{dim=localStorage.getItem(KEY)||""}catch(e){}turn(dim==="3d");
return {on:function(){return ON&&!!J},update:update,mail:mail}})();
