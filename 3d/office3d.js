/* 사무실 「3D」 보기: the same people as the 2D office, sitting in one room seen from a fixed camera.
   Reads nothing of its own: office.js hands over its data (window.BoardOffice) and calls Office3D.update() after each
   drawing and Office3D.mail() for each new message. The 2D office stays the default; nothing under 3d/art/ is fetched
   before 3D is chosen (localStorage "officeDim").
   Every place comes from 3d/자리.json. A point of the room becomes a point of the picture in at(); the picture is a
   FRAME of 36 × 20 metres and everything on it is placed in % of it, so a zoom only changes the size of one box.
   The ground reaches past the frame: room-<time>.webp covers WIDE (metres from the frame's top left corner), and the
   lights of the island at its right move in ISLE (isle-<time>.mp4, a loop laid over the same picture).
   People: one canvas each (1.7 m square), drawn from a strip of frames (3d/art/<look>.webp, order in NEED); what stands
   in front of someone is cut out of their canvas with its outline (3d/art/front.webp + front.json). */
var Office3D=(function(){
var O=window.BoardOffice,CVW=document.querySelector(".ocvw"),BAR=CVW&&CVW.querySelector(".zb");if(!O||!BAR)return null;
var ART="3d/art/",FRAME={w:36,h:20,cy:5.2},WIDE={x:0,y:-4.5,w:53,h:29.8},ISLE={x:31.92,y:-4.5,w:21.08,h:20.8},CELL=1.7,PX=72, // PX: pixels of one metre at 100%
  RM=matchMedia("(prefers-reduced-motion: reduce)"),KEY="officeDim",VIEW="office3dView",DESKS="office3dDesks",
  SIT=20e3,LEAVE=180e3,SPEED=.96, // sits down after 20 s of work, gets up 3 min after it; metres a second on foot (a step is .12 m a frame)
  CNT={type:7,idle:7,hand:7,resty:7,restx:7,stand:7,walksw:4,walkse:4,walkne:4,walknw:4},
  WORKER=["type","hand","resty","restx","stand","walksw","walkse","walkne","walknw"],NEED={boss:["idle"],lead:["type","idle","stand","walksw","walkse","walkne","walknw"]},LOOKS=["p1","p2","p3","p4","p5"],
  WORD={work:"일하는 중",hand:"답 기다림",rest:"쉬는 중"};
var ON=false,J=null,FRONT=null,C=null,NODES=[],DOOR=null,seats=[],sofas=[],boss=null,lead=null,P={},FIRST=true,SEL=0,TIME="",TIER="",IMG={},POP="",RAF=0,CLOCK=0,TICK=0;
var esc=function(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
function el(tag,cls,box){var e=document.createElement(tag);if(cls)e.className=cls;if(box)box.appendChild(e);return e}
function cut(s,n){var a=Array.from(String(s||""));return a.length>n?a.slice(0,n-1).join("").trim()+"…":a.join("")}
function keep(k,v){try{localStorage.setItem(k,typeof v==="string"?v:JSON.stringify(v))}catch(e){}}
function kept(k){try{return JSON.parse(localStorage.getItem(k)||"null")}catch(e){return null}}

/* ---------- the page around it ---------- */
var seg=el("span","dimseg");seg.setAttribute("role","group");seg.setAttribute("aria-label","보기");
seg.innerHTML='<button type="button" data-dim="2d">2D</button><button type="button" data-dim="3d">3D</button><i></i>';BAR.insertBefore(seg,BAR.firstChild);
var ROOT=el("div","o3"),VP=el("div","o3v",ROOT),W=el("div","o3w",VP),BASE=el("div","o3b",W),PEOPLE=el("div","o3p",W),TAGS=el("div","o3t",W),FOOT=el("div","o3f",ROOT),POPUP=el("div","o3l",ROOT),WAIT=el("div","o3n",ROOT),CARD=el("div","o3c",ROOT);CARD.hidden=true;CARD.setAttribute("role","group");
/* the igloos seen from afar (see 「the igloos」 below): over the room, under the line at the lower left */
var VIL=el("div","o3i"),VWL=el("div","o3iw",VIL),VGR=el("img","o3ig0",VWL),VIS=el("div","o3is",VWL);ROOT.insertBefore(VIL,FOOT);VGR.alt="";VGR.draggable=false;VIL.hidden=true;VIL.setAttribute("role","group");VIL.setAttribute("aria-label","이글루 마을");
/* the stove's smoke (user 12-31): the stove is in the room picture, its pipe's top at frame point 18.76, 11.14 m */
// the server racks' lights (user 12-31): off when nothing runs, a green pair for each machine left on, a blue run down the
// racks while a deploy runs. Dots over the lights of the room picture, in its @2x pixels (rack crop 2650,850 460x360)
var SRV=(function(){var s=document.createElementNS("http://www.w3.org/2000/svg","svg"),h="";s.setAttribute("class","o3sv");s.setAttribute("viewBox","0 0 460 360");s.setAttribute("aria-hidden","true");
  [[228,123,235,127],[281,154,288,157]].forEach(function(r,k){for(var i=0;i<8;i++)for(var q=0;q<2;q++)h+='<ellipse data-i="'+(k*8+i)+'" data-q="'+q+'" cx="'+(r[q*2]).toFixed(1)+'" cy="'+(r[q*2+1]+i*16.6).toFixed(1)+'" rx="4.2" ry="3.2" style="animation-delay:'+(i*.12).toFixed(2)+'s"/>'});
  s.innerHTML=h;s.style.cssText="left:"+(2650/38.88).toFixed(3)+"%;top:"+(850/21.6).toFixed(3)+"%;width:"+(460/38.88).toFixed(3)+"%;height:"+(360/21.6).toFixed(3)+"%";PEOPLE.appendChild(s);return s})();
// the 서류함 (user 12-31): while results wait unopened, the front crate's lid stands open and that many sheets (up to 6) lie in it
var CAB=SRV.cloneNode(false);CAB.setAttribute("class","o3cb");PEOPLE.appendChild(CAB);
function cabPaper(n){n=Math.min(6,n);if(CAB.dataset.n===String(n))return;CAB.dataset.n=n;if(!n){CAB.innerHTML="";return}
  var L=[130,91],T=[170,71],R=[206,99],B=[167,117],C=[168,95],P=function(a){return a.map(function(p){return p[0].toFixed(1)+","+p[1].toFixed(1)}).join(" ")},
    mv=function(p,t){return [p[0]+(C[0]-p[0])*t,p[1]+(C[1]-p[1])*t]},add=function(p,x,y){return [p[0]+x,p[1]+y]},ins=[L,T,R,B].map(function(p){return mv(p,.12)}),
    h='<defs><clipPath id="o3cbc"><polygon points="'+P(ins)+'"/></clipPath></defs><polygon class="in" points="'+P(ins)+'"/><g clip-path="url(#o3cbc)"><polygon class="wall" points="'+P([ins[0],ins[1],add(ins[1],0,6),add(ins[0],0,6)])+'"/>';
  for(var i=0;i<n;i++)h+='<polygon class="sh" points="'+P([L,T,R,B].map(function(p){return add(mv(p,.38),i%2?1.5:-.5,10-i*1.7)}))+'"/>';
  CAB.innerHTML=h+'</g><polygon class="lid" points="'+P([T,R,add(R,-3,-40),add(T,-3,-40)])+'"/><polygon class="rim" points="'+P([add(T,-3,-40),add(R,-3,-40),add(R,-1,-37),add(T,-1,-37)])+'"/>'}
// the 사장 desk (user 12-31, 결정함 A): one yellow sheet per open decision (up to 6) stacked flat on the desk left of the
// laptop, a small orange flag on the top sheet while any wait; nothing at 0. In the room picture's @2x pixels (desk crop
// 1650,350 600x450); the sheet is the desk top's own rhombus (side 45°, up 36°), each next one 1.8 px higher
var BOSSP=SRV.cloneNode(false);BOSSP.setAttribute("class","o3bp");BOSSP.setAttribute("viewBox","0 0 600 450");BOSSP.style.cssText="left:"+(1650/38.88).toFixed(3)+"%;top:"+(350/21.6).toFixed(3)+"%;width:"+(600/38.88).toFixed(3)+"%;height:"+(450/21.6).toFixed(3)+"%";BOSSP.dataset.id="boss";PEOPLE.appendChild(BOSSP);
// the desk top itself is pressable too (the 결정함, like the 사장's tag and penguin), with 0 papers as well
var BOSSHIT='<polygon class="hit" points="250,253 313,233 421,297 360,321"/>';
function bossPaper(n){n=Math.max(0,Math.min(6,n|0));if(BOSSP.dataset.n===String(n))return;BOSSP.dataset.n=n;if(!n){BOSSP.innerHTML=BOSSHIT;return}
  var S=[[278.2,255.5],[308.2,273.5],[288.2,284.5],[258.2,266.5]],P=function(a){return a.map(function(p){return p[0].toFixed(1)+","+p[1].toFixed(1)}).join(" ")},h="";
  for(var i=0;i<n;i++)h+='<polygon class="sh" points="'+P(S.map(function(p){return [p[0]+(i%2?1.6:0),p[1]-1.8*i]}))+'"/>';
  var x=298+((n-1)%2?1.6:0),y=268.5-1.8*(n-1); // the pole stands near the top sheet's right corner
  BOSSP.innerHTML=BOSSHIT+h+'<line class="pole" x1="'+x+'" y1="'+y+'" x2="'+x+'" y2="'+(y-17).toFixed(1)+'"/><polygon class="flag" points="'+P([[x,y-17],[x+11,y-13.5],[x,y-10]])+'"/>'}
function srvLights(ms,pipe){var n=Math.min(8,ms),k=n+"/"+(pipe?1:0);if(SRV.dataset.k===k)return;SRV.dataset.k=k;
  [].forEach.call(SRV.children,function(e){var i=+e.dataset.i,q=+e.dataset.q;e.setAttribute("class",pipe&&!q?"blu":i<n*2?"grn":"")})}
var SMOKE=el("span","o3sk",PEOPLE);SMOKE.setAttribute("aria-hidden","true");SMOKE.innerHTML="<i></i><i></i><i></i><i></i>";SMOKE.style.cssText="left:"+(18.76/36*100).toFixed(3)+"%;top:"+(11.12/20*100).toFixed(3)+"%";
ROOT.hidden=true;POPUP.hidden=true;WAIT.setAttribute("role","status");VP.setAttribute("aria-label","3D 사무실");VP.setAttribute("role","group");CVW.insertBefore(ROOT,document.getElementById("todo"));

/* ---------- the room: places, ways ---------- */
// a point of the room → metres from the frame's top left corner
function at(x,y,z){var q=C.p(x,y,z||0),F=J["바닥"];return [q[0]-(F["가로x"]-F["세로y"])/2*Math.SQRT1_2+FRAME.w/2,q[1]-FRAME.cy+FRAME.h/2]}
function area(e,r){e.style.left=r.x/FRAME.w*100+"%";e.style.top=r.y/FRAME.h*100+"%";e.style.width=r.w/FRAME.w*100+"%";e.style.height=r.h/FRAME.h*100+"%"}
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
function place(seat,p){var side=seat["쪽"],desk=seat["종류"]==="책상",face=side==="x"?[1,0]:side==="-y"?[0,-1]:[0,1],out=desk?null:[p[0]+face[0]*.95,p[1]+face[1]*.95],n=near(out||p),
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
function front(p,own){var c=at(p[0],p[1],(p[2]||0)+.5),out=own&&FRONT[own+" 등"]?[FRONT[own+" 등"]]:[]; // 「등」: the back and arms of a seat that looks away, in front of its own sitter
  Object.keys(FRONT).forEach(function(n){if(n===own)return;var f=FRONT[n],s=seats.filter(function(x){return x.name===n})[0];if(s&&s.spare&&!s.who)return;
    if(c[0]+.6<f.x||c[0]-.6>f.x+f.w||c[1]+.85<f.y||c[1]-.85>f.y+f.h)return;
    // glass: one picture for every pane, so a pane counts only when it is not wholly behind on the other axis
    if((BOXES[n]||[]).some(function(b){return n==="유리"?b.x0>=p[0]-.05&&b.y1>=p[1]-.05||b.y0>=p[1]-.05&&b.x1>=p[0]-.05:b.x0>=p[0]-.05||b.y0>=p[1]-.05}))out.push(f)});return out}

/* ---------- pictures: only the ones in use, in the size in use ---------- */
function img(name){var k=name+TIER;if(!IMG[k]){var i=IMG[k]=new Image();i.decoding="async";i.src=ART+name+TIER+".webp";i.onload=function(){i.ok=true;for(var id in P)P[id].last=""};i.onerror=function(){delete IMG[k]}}return IMG[k]}
function strip(look){var i=img(look);if(i.ok)return i;var o=IMG[look+(TIER?"":"@2x")];return o&&o.ok?o:null}
function start(ps,look){if(ps==="rest-y")ps="walkne"; // seen from the back: the first step away, held still
  var l=NEED[look]||WORKER,n=0;for(var i=0;i<l.length;i++){if(l[i]===ps)return n;n+=CNT[l[i]]}return 0}
var TINT={day:"",dawn:"rgba(255,176,150,.10)",dusk:"rgba(150,62,40,.16)",night:"rgba(14,18,44,.22)"};
function paint(q){var s=strip(q.look),k=q.ps+q.f+TIME+(q.cutv||0)+(q.paper?"p":"");if(!s||q.last===k)return;q.last=k;var n=s.naturalHeight,c=q.cv,g=q.g;if(c.width!==n)c.width=c.height=n;
  g.globalCompositeOperation="source-over";g.clearRect(0,0,n,n);g.drawImage(s,(start(q.ps,q.look)+q.f)*n,0,n,n,0,0,n,n);
  if(TINT[TIME]){g.globalCompositeOperation="source-atop";g.fillStyle=TINT[TIME];g.fillRect(0,0,n,n)}
  if(q.paper&&/s[ew]$/.test(q.ps))paper(g,n/CELL,q.ps==="walkse"?1:-1);if(q.box&&window.Branch3D)Branch3D.carried(g,n/CELL,q);if(!cutOut(q,g,n))q.last=""}
// the sheet someone carries to another one, held before the belly
function paper(g,m,d){g.save();g.globalCompositeOperation="source-over";g.translate((.85+d*.13)*m,1.02*m);g.transform(1,d*-.32,0,1,0,0);g.fillStyle="#fff";g.strokeStyle="#aeb8c4";g.lineWidth=.012*m;g.beginPath();g.rect(-.1*m,-.13*m,.2*m,.26*m);g.fill();g.stroke();g.strokeStyle="#93a0ae";g.lineWidth=.016*m;[-.06,0,.06].forEach(function(y){g.beginPath();g.moveTo(-.06*m,y*m);g.lineTo((y>.05?.02:.06)*m,y*m);g.stroke()});g.restore()}
// what stands in front of someone is taken out of their picture; false while its outlines are still on the way
function cutOut(q,g,n){if(q.front.length){var F=IMG.front;if(!F.ok)return false;g.globalCompositeOperation="destination-out";var z=CELL*(q.k||1),m=n/z,x0=q.at[0]-z/2,y0=q.at[1]-z/2;
    q.front.forEach(function(f){g.globalAlpha=f.n==="유리"?.35:1;g.drawImage(F,f.sx,f.sy,f.sw,f.sh,(f.x-x0)*m,(f.y-y0)*m,f.w*m,f.h*m)});g.globalAlpha=1}return true}

/* ---------- someone in the room ----------
   spot: the seat they are in (null on foot) · want: where they are going · ps/f: the pose and its frame */
function person(id,look){var e=el("div","o3h",PEOPLE),cv=el("canvas","",e),hit=el("i","",e),t=el("button","t3",TAGS);t.type="button";e.dataset.id=t.dataset.id=id;
  var q={id:id,look:look,el:e,cv:cv,g:cv.getContext("2d"),tag:t,front:[],ps:"stand",f:0,last:"",spot:null,p:[0,0,0],n:Math.floor(Math.random()*40),blink:20+Math.random()*30|0};P[id]=q;return q}
function drop(q){nokids(q);q.el.remove();q.tag.remove();if(q.spot)q.spot.who=null;if(q.desk&&q.desk.who===q.id)q.desk.who=null;delete P[q.id];if(CID===q.id)shut()}

/* ---------- out of the door (user 12-31): someone who leaves lies down on the belly at the door, slides out along the
   snow slide behind the wall to its end and drops into the sea. SLIDE: that slide in frame metres, read off the room
   picture (3d/art/room-*.webp); out there only the wall hides them (wallHole). Motion reduced: they just go, as before. */
var SLIDE=[[24.89,8.13],[25.72,7.61],[26.69,7.06],[27.94,6.5],[29.33,5.94],[30.72,5.42],[31.97,4.86],[32.81,4.56]],SPLASH=[33.55,3.75];
// the back wall, less its door, rubbed out of a canvas whose top left corner is frame point x0,y0 (m: pixels a metre)
function wallHole(g,x0,y0,m){var F=J["바닥"],t=F["벽두께"],d=J["문"][0],H=F["벽높이"]+.18,P=function(a){var c=at(a[0],a[1],a[2]);return [(c[0]-x0)*m,(c[1]-y0)*m]};
  g.beginPath();[[[-t,0,-.3],[F["가로x"]+t,0,-.3],[F["가로x"]+t,-t,H],[-t,-t,H]],[[d["에서"],0,-.3],[d["까지"],0,-.3],[d["까지"],0,d["높이"]],[d["에서"],0,d["높이"]]]].forEach(function(r){
    r.forEach(function(a,i){var c=P(a);if(i)g.lineTo(c[0],c[1]);else g.moveTo(c[0],c[1])});g.closePath()});g.fill("evenodd")}
// lying: the walking-away picture turned so the head leads (ang), rubbed out behind the wall once through the door
// the slide sheet (3d/art/slide-<look>.webp, Blender, 1.7 m cells looking at a point .25 m up): 5 frames lying down at the door,
// 4 headings × 4 frames on the belly (164, 170, 176, 182 degrees on the ground), 5 frames diving nose first off the end
var SLH=[164,170,176,182],SF={flop:0,run:5,dive:21};
function slidePaint(q,fr,hide){var s=img("slide-"+q.look);if(!s.ok)return;var n=s.naturalHeight,c=q.cv,g=q.g;if(c.width!==n)c.width=c.height=n;
  g.globalCompositeOperation="source-over";g.globalAlpha=1;g.clearRect(0,0,n,n);g.drawImage(s,fr*n,0,n,n,0,0,n,n);
  if(TINT[TIME]){g.globalCompositeOperation="source-atop";g.fillStyle=TINT[TIME];g.fillRect(0,0,n,n)}
  if(hide){var z=CELL*(q.k||1);g.globalCompositeOperation="destination-out";g.fillStyle="#000";wallHole(g,q.at[0]-z/2,q.at[1]-z/2,n/z)}
  g.globalCompositeOperation="source-over";q.last=""}
// where a step on the picture heads on the ground (degrees, the sheet's frame of reference): right on the picture is (-x,+y)·√½,
// up on the picture is away from the eye, (-x,-y)·√½ shortened by sin 36°
function heading(a,b){var dx=b[0]-a[0],du=(a[1]-b[1])/.5878,x=-(dx+du)*Math.SQRT1_2,y=(dx-du)*Math.SQRT1_2,h=Math.atan2(y,x)*180/Math.PI;if(h<0)h+=360;
  var best=0;SLH.forEach(function(v,i){if(Math.abs(v-h)<Math.abs(SLH[best]-h))best=i});return best}
function slideAt(q,f){q.at=f;var l=pc(f);q.el.style.left=l[0];q.el.style.top=l[1];q.el.style.zIndex=0}
// the splash: 12 Blender frames (3d/art/splash.webp, 2.6 m cells looking at a point .55 m above the water) played once
function splash(f){var s=el("div","o3spl",PEOPLE),c=[f[0],f[1]-.55*.809],l=pc(c);s.style.cssText="left:"+l[0]+";top:"+l[1]+";width:"+(2.6/FRAME.w*100)+"%;height:"+(2.6/FRAME.h*100)+"%;background-image:url("+ART+"splash"+TIER+".webp)";
  setTimeout(function(){s.remove()},1150)}
// the slide's far end and the splash lie past the right edge of the usual view: glide the ground just enough to show them
function inView(f){var cv=PEOPLE.parentElement;while(cv&&cv!==document.body&&cv.scrollWidth<=cv.clientWidth)cv=cv.parentElement;if(!cv||cv===document.body)return;
  var r=PEOPLE.getBoundingClientRect(),c=cv.getBoundingClientRect(),x=r.left+r.width*f[0]/36,y=r.top+r.height*f[1]/20,dx=0,dy=0;
  if(x>c.right-200)dx=x-(c.right-200);if(y<c.top+150)dy=y-(c.top+150);if(dx||dy)cv.scrollBy({left:dx,top:dy,behavior:"smooth"})}
function slide(q){if(RM.matches||!ON||away()||!INSIDE||P[q.id]!==q){drop(q);label();return}
  q.fx=true;q.front=[];q.el.classList.remove("walk");q.last="";
  img("slide-"+q.look);var st=at(DOOR.q[0],DOOR.q[1],.25),lie=at(DOOR.q[0],DOOR.q[1],.25),pts=[lie].concat(SLIDE),ls=[0],i;for(i=1;i<pts.length;i++)ls.push(ls[i-1]+dist(pts[i-1],pts[i]));
  var tot=ls[ls.length-1],last=pts[pts.length-1],UP=at(0,0,.22)[1]-at(0,0,0)[1],T0=0,FLOP=.5,RUN=3.2,LEAP=.6,head=function(a){return a+Math.PI/2};
  function along(d){for(var i=1;i<pts.length;i++)if(d<=ls[i]){var u=(d-ls[i-1])/(ls[i]-ls[i-1]);return [pts[i-1][0]+(pts[i][0]-pts[i-1][0])*u,pts[i-1][1]+(pts[i][1]-pts[i-1][1])*u,Math.atan2(pts[i][1]-pts[i-1][1],pts[i][0]-pts[i-1][0])]}return [last[0],last[1],Math.atan2(last[1]-pts[pts.length-2][1],last[0]-pts[pts.length-2][0])]}
  var segH=[];for(i=1;i<pts.length;i++)segH.push(heading(pts[i-1],pts[i]));function hAt(d){for(var i=1;i<pts.length;i++)if(d<=ls[i])return segH[i-1];return segH[segH.length-1]}
  requestAnimationFrame(function f(t){if(P[q.id]!==q)return;if(!ON||away()||!INSIDE){drop(q);label();return}if(!T0)T0=t;var e=(t-T0)/1000;
    if(e<FLOP){var u=e/FLOP,k=u*u*(3-2*u);slideAt(q,[st[0],st[1]-Math.sin(u*Math.PI)*.1]);slidePaint(q,SF.flop+Math.min(4,Math.floor(u*5)),false)}
    else if(e<FLOP+RUN){if(!q.seen){q.seen=1;inView(SPLASH)}var u=(e-FLOP)/RUN,d=tot*(u*u*.4+u*.6),p=along(d);slideAt(q,[p[0],p[1]]);slidePaint(q,SF.run+hAt(d)*4+Math.floor(e*10)%4,d>.3)}
    else if(e<FLOP+RUN+LEAP){var u=(e-FLOP-RUN)/LEAP;slideAt(q,[last[0]+(SPLASH[0]-last[0])*u,last[1]+(SPLASH[1]-UP-last[1])*u*u-Math.sin(u*Math.PI)*.35]);slidePaint(q,SF.dive+Math.min(4,Math.floor(u*5)),false)}
    else{q.seen=0;splash(SPLASH);drop(q);label();return}
    requestAnimationFrame(f)})}
function stand(q,p,own){q.p=p;var c=q.at=at(p[0],p[1],(p[2]||0)+.5),l=pc(c),h=(J["이름표높이"]||1.14)+(q===P.boss?.08:q.ps==="hand"?.12:0),t=pc(at(p[0],p[1],(p[2]||0)+h));
  q.el.style.left=l[0];q.el.style.top=l[1];q.el.style.zIndex=Math.round((p[0]+p[1])*100);q.tag.style.left=t[0];q.tag.style.top=t[1];q.tag._p=null;
  var fr=front(p,own),v=fr.map(function(f){return f.n}).join();q.front=fr;q.cutv=q.walk?(q.cutv||0)+1:v}
function lean(q,s){q.tag.classList.toggle("to-r",!!s&&s.lean==="오른쪽");q.tag.classList.toggle("to-l",!!s&&s.lean==="왼쪽")}
function seated(q){return q.spot.desk?(q.st==="hand"&&q.look!=="lead"&&q.look!=="boss"?"hand":q.st==="work"&&q.look!=="boss"?"type":q.look==="lead"||q.look==="boss"?"idle":"type"):"rest"+q.spot.side}
function take(q,s){if(q.spot&&q.spot!==s&&q.spot.who===q.id)q.spot.who=null;q.spot=s;if(s!==lead&&s!==boss)s.who=q.id;q.walk=null;q.ps=seated(q);q.f=0;stand(q,s.p,s.name);lean(q,s);q.el.classList.remove("walk");q.tag.classList.remove("walk");if(q.want&&!q.back)setTimeout(function(){if(P[q.id]===q&&q.want)play(q.id,q.want)},120)}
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
  else{q.walk=null;if(!w.gone){q.ps="stand";q.f=0}q.el.classList.remove("walk")} // one who leaves keeps their last step (no turn to the front at the door) // stands at someone's place: the tag stays the short one that steps up
  if(w.then)w.then()}
var LASTT=0;
function run(){if(!RAF){LASTT=0;RAF=requestAnimationFrame(function f(t){RAF=0;var dt=LASTT?Math.min(.1,(t-LASTT)/1000):.016,on=false;LASTT=t;if(!ON||away())return;
  Object.keys(P).forEach(function(id){var q=P[id];if(!q||!q.walk)return;step(q,dt);if(P[id]){paint(q);if(q.walk)on=true}});lift();if(CID&&P[CID]&&P[CID].walk)spot3();if(on)RAF=requestAnimationFrame(f);else settle()})}}
function away(){return document.hidden||O.away()}
// the one clock of everyone who is not on foot: 8 pictures a second
function tick(){if(!ON||away()||!INSIDE)return;TICK++;for(var id in P){var q=P[id];if(q.fx)continue;if(q.walk){if(!RAF)run();continue}q.n++;var ps=q.ps,six=CNT[ps]===7,slow=ps==="type"?1:ps==="hand"?2:4,still=RM.matches||ps==="rest-y"||(ps==="type"&&(q.st!=="work"||q.n%56>44));
    if(!still)q.f=Math.floor(q.n/slow)%6;else q.f=0;(q.kids||[]).forEach(function(o){o.n++;o.f=RM.matches?0:Math.floor(o.n/4)%6;paint(o)});if(--q.blink<=0&&six&&!RM.matches&&(q.f===0||slow===4)){q.f=6;q.blink=18+Math.random()*34|0}paint(q)}
  if(TICK%8===0)settle();if(TICK%240===0)clock()}

/* the name of someone on foot steps up over any card it would cover */
function tagBox(b,p){if(!b._w){b._w=b.offsetWidth;b._h2=b.offsetHeight}var w=b._w,x=p[0]*S,l=b.classList.contains("to-r")?x-18:b.classList.contains("to-l")?x-w+18:x-w/2;return {l:l,r:l+w,b:p[1]*S,t:p[1]*S-b._h2}}
function lift(){var all=[].filter.call(TAGS.children,function(b){return !b.hidden&&!b.classList.contains("off")}),still=[],go=[],sat=[];
  // fixed name cards (shelf, server) first; a seated card's name card that meets one moves up (card 209: a wide name card by the shelf); walkers last
  all.forEach(function(b){var q=P[b.dataset.id],p=b._p||(b._p=[parseFloat(b.style.left)/100*FRAME.w,parseFloat(b.style.top)/100*FRAME.h]);if(q&&!q.spot)go.push([b,p]);else if(q&&b.classList.contains("sl"))sat.push([b,p]);else{still.push(tagBox(b,p));if(b._up){b._up=0;b.style.setProperty("--up","0px")}}});
  // seated name cards from the front row back: one that meets a card nearer the front (or a fixed one) moves up over it
  sat.sort(function(a,b){return b[1][1]-a[1][1]});sat.forEach(function(g){var b=g[0],k=tagBox(b,g[1]),up=0,hit=true;for(var n=0;hit&&n<10;n++){hit=false;still.forEach(function(o){if(k.l<o.r&&o.l<k.r&&k.t-up<o.b&&o.t<k.b-up){up=k.b-o.t+3;hit=true}})}
    still.push({l:k.l,r:k.r,t:k.t-up,b:k.b-up});if(Math.abs((b._up||0)-up)>.2){b._up=up;b.style.setProperty("--up",up.toFixed(1)+"px")}});
  go.sort(function(a,b){return b[1][1]-a[1][1]});go.forEach(function(g){var b=g[0],k=tagBox(b,g[1]),up=0,m=b._up?20:8,hit=true;for(var n=0;hit&&n<30;n++){hit=false;still.forEach(function(o){if(k.l-m<o.r&&o.l<k.r+m&&k.t-up-3<o.b&&o.t<k.b-up+3){up=k.b-o.t+4;hit=true}})}
    still.push({l:k.l,r:k.r,t:k.t-up,b:k.b-up});if(Math.abs((b._up||0)-up)>.2){if(Math.abs((b._up||0)-up)>12&&!RM.matches)b.animate([{opacity:0},{opacity:1}],180);b._up=up;b.style.setProperty("--up",up.toFixed(1)+"px")}})}

/* the ones who help someone (their session's helpers), small, on both sides of the desk; another session of the same room
   stands there too, a little bigger. Two at most, like in 2D; the card names them all. */
var KID=.62,GUEST=.8;
function kids(q,list){if(!q)return;if(!q.spot||!q.spot.desk||q===P.boss)list=[];var k=list.map(function(h){return h.look+h.k+(h.h?h.h.id:"")}).join()+(q.spot?q.spot.name:"");if(q.kk===k)return;q.kk=k;nokids(q);
  q.kids=list.map(function(h,i){var e=el("div","o3h junior",PEOPLE),cv=el("canvas","",e),x2=q.spot.p[0]+1.5,left=x2>13.6||x2>8.2&&x2<9.3,p=[i&&!left?x2:q.spot.p[0]+(i?-.92:.92),q.spot.p[1]+(i?left?.12:-.4:-.05),0],c=at(p[0],p[1],.5*h.k),l=pc(c);el("i","",e);e.dataset.id=q.id;if(h.h&&h.h.id){e.dataset.helper=h.h.id;e.dataset.of=h.h.of}e.style.cssText="left:"+l[0]+";top:"+l[1]+";width:calc(var(--cell)*"+h.k+");height:calc(var(--cellh)*"+h.k+");z-index:"+Math.round((p[0]+p[1])*100);
    var o={look:h.look,k:h.k,el:e,cv:cv,g:cv.getContext("2d"),ps:"stand",f:0,last:"",n:i*3+Math.floor(Math.random()*20),at:c,front:front(p)};o.cutv=o.front.map(function(f){return f.n}).join();return o})}
function nokids(q){(q.kids||[]).forEach(function(o){o.el.remove()});q.kids=[]}
function helpersOf(gs,hs,look){return gs.slice(0,1).map(function(g){return {look:O.stemOf(g.t)||"p1",k:GUEST}}).concat(hs.map(function(h){return {look:look,k:KID,h:h}})).slice(0,2)}

/* ---------- where everyone belongs ---------- */
// what the 2D office marks on a seat besides the raised hand: a failed check, something the person does, a finished one the lead looks at
function mark(jobs){return jobs.some(function(j){return j.bad})?["검사 실패","bad"]:jobs.some(function(j){return j.held})?["직접 할 일","own"]:jobs.some(function(j){return j.it&&j.it.state==="ready"})?["팀장 확인 중","ready"]:null}
var TODO=[],OVER=[]; // not started, and finished today: no one sits there, so they are two lists at the lower left
var FOLK=[],MORE={desk:[],sofa:[]},ERRAND=[];
// a card desk: a card's name card at a desk with no one at it. Every open card is on the room once (review 209): at its worker's
// desk, at a card desk of its own (its worker holds several, or nobody holds it), or in the 「외 N」 list when the desks run out
function cardDesk(j,owner,name){return {id:"c:"+j.no,card:true,owner:owner,name:name,look:LOOKS[0],st:"card",ask:asks(j),x:{one:j},job:"",now:"",d:j,mark:mark([j]),no:j.no,key:j.no,nos:[j.no],kids:[],hs:[],ms:0,mn:[]}}
// the questions waiting on one card (a card of the person's turn without a written one counts one)
function asks(j){return j.kind==="hand"?Math.max(1,BoardKinds.askCount(j.it)):0}
function folk(){var by={},out=[];TODO=[];OVER=[];O.seats(O.desks()).forEach(function(x){var jobs=x.jobs||[x.one],d=x.rep||x.one;if(!jobs.some(function(j){return O.inIg(j.no)}))return;if(d.over){OVER.push(d);return}if(d.kind==="empty"&&(!d.it||d.it.state==="todo")){TODO.push(d);return}
    if(!x.jobs&&d.it&&d.no){out.push(cardDesk(d,null,""));return} // nobody holds it: no penguin is made up from its title
    // the worker sits with the card it works on (else the one that asks); its other cards, an asking one too, have desks of their own
    var q=x.rep||d,name=x.who||O.clean(d.title),live=O.seatLive(jobs),hs=live.hs.filter(function(h){return h.run}),st=q.kind==="hand"?"hand":q.kind==="work"?"work":"rest",id="m:"+name;if(by[id])id+=":"+(d.no||d.key);by[id]=1;
    out.push({id:id,name:name,look:BoardKinds.lookStem(name,LOOKS),st:st,ask:q.it?asks(q):0,x:x,job:O.now(q)||(q.it&&O.clean(q.title)!==name?O.clean(q.title):""),now:O.now(q)||"",d:q.it?q:null,mark:mark([q]),no:q.no||0,key:q.no||q.key,nos:jobs.map(function(j){return j.no}),kids:helpersOf(O.guests(x),hs,BoardKinds.lookStem(name,LOOKS)),hs:hs,ms:live.ms.length,mn:live.ms});
    if(x.jobs)jobs.forEach(function(j){if(j!==q&&!j.over&&j.no&&j.it)out.push(cardDesk(j,id,name))})});
  O.igRooms().forEach(function(r){var s=(r.sessions||[]).map(function(x){return x.state}),name=O.roomLabel(r);var g=O.sessionOf(r),t=BoardSessTitle(g);out.push({sid:g.sid||"",id:"r:"+r.id,x:{room:r},kids:helpersOf(O.guests({room:r}),[]),mark:null,name:name,look:BoardKinds.lookStem(name,LOOKS),st:s.indexOf("working")>=0?"work":"hand",ask:0,job:t||"사장이 연 세션",no:0,key:null,nos:[],hs:[],ms:0})});
  return out}
function deskFor(id){if(window.Branch3D&&Branch3D.on()){var b=Branch3D.deskFor(id,FOLK,seats);if(b!==undefined)return b}var m=kept(DESKS)||{},w=seats.filter(function(s){return s.name===m[id]&&(!s.who||s.who===id)})[0];
  if(!w){var held={};FOLK.forEach(function(f){if(f.id!==id&&m[f.id])held[m[f.id]]=1});w=seats.filter(function(s){return !s.who&&!held[s.name]})[0]||seats.filter(function(s){return !s.who})[0]}
  if(w&&m[id]!==w.name){m[id]=w.name;keep(DESKS,m)}return w||null}
// a card desk with no one at it (its worker sits at another card): the free desk nearest that worker, so the two read as one
function nextTo(f){var o=f.owner&&P[f.owner],m=o&&o.spot&&o.spot.desk&&o.spot.p;if(!m)return null;var me=P[f.id],best=null,bd=1e9;
  seats.forEach(function(s){if(s.who&&s.who!==f.id||s===o.spot)return;var d=Math.hypot(s.p[0]-m[0],s.p[1]-m[1]);if(me&&me.spot===s)d-=.01;if(d<bd){bd=d;best=s}});return best}
// where a card desk goes: with the branch boxes on, its place in their order (beside its worker's, in the same box); else the
// free desk nearest its worker. While the worker is away from its desk (an errand, on the way) it stays where it is
function cardHome(f,q){var o=f.owner&&P[f.owner];if(q&&q.spot&&o&&!o.spot)return q.spot;return window.Branch3D&&Branch3D.on()?deskFor(f.id):nextTo(f)||deskFor(f.id)}
// a desk someone else has: a person takes it from a card desk (that card goes to the list until a desk is free), else another free desk
function freeDesk(f,s){if(!s||!s.who||s.who===f.id)return s;var o=P[s.who];if(!f.card&&o&&o.card&&!o.walk){drop(o);return s}return seats.filter(function(x){return !x.who})[0]||null}
function settle(){if(!J||!ON||!INSIDE)return;var now=Date.now(),here={};MORE={desk:[],sofa:[]};
  FOLK.filter(function(f){return !f.card}).concat(FOLK.filter(function(f){return f.card})).forEach(function(f){var q=P[f.id];here[f.id]=1;
    if(q&&q.fx)return;if(q&&q.look!==f.look){drop(q);q=null}
    if(!q){var home=f.st==="rest"?sofas.filter(function(s){return !s.who})[0]:freeDesk(f,f.card?cardHome(f):deskFor(f.id));
      if(!home&&!f.card&&f.st!=="rest"){var cq=Object.keys(P).map(function(k){return P[k]}).filter(function(o){return o.card&&o.spot&&!o.walk}).pop();if(cq){home=cq.spot;drop(cq)}}
      if(!home){MORE[f.st==="rest"?"sofa":"desk"].push(f);return}
      if(home.spare)spare(home,true);q=person(f.id,f.look);q.st=f.st;q.at0=now;q.info=f;if(f.card){q.card=true;q.el.classList.add("c3")}
      if(FIRST||RM.matches||away()||f.card)take(q,home);else{q.p=[DOOR.q[0],DOOR.q[1],0];home.who=f.id;q.back=true;go(q,home,function(){q.back=false})}}
    q.info=f;if(q.st!==f.st){q.st=f.st;q.at0=now}
    if(q.walk||q.busy||q.hold)return;
    if(f.card){var cb=cardHome(f,q);if(cb&&cb!==q.spot&&(!cb.who||cb.who===q.id)){if(cb.spare)spare(cb,true);take(q,cb)}return}
    if(q.spot){var n=null;if(!q.spot.desk&&q.st!=="rest"&&(q.st==="hand"||now-q.at0>=SIT)){n=freeDesk(f,deskFor(q.id));if(n&&n.spare)spare(n,true)}
      else if(q.spot.desk&&q.st==="rest"&&now-q.at0>=LEAVE)n=sofas.filter(function(s){return !s.who})[0];
      if(!n&&q.spot.desk&&window.Branch3D&&Branch3D.on()){var b=deskFor(q.id);if(b&&b!==q.spot&&freeDesk(f,b)===b){if(b.spare)spare(b,true);go(q,b);return}}
      if(n){go(q,n);return}var ps=seated(q);if(ps!==q.ps){q.ps=ps;q.f=0;q.n=0;stand(q,q.p,q.spot.name)}}});
  Object.keys(P).forEach(function(id){var q=P[id];if(id==="lead"||id==="boss"||here[id]||q.gone||q.fx)return;q.gone=true;q.hold=false;q.tag.hidden=true;if(q.walk||!q.spot||RM.matches){drop(q);return}go(q,null,function(){slide(q)},DOOR)});
  seats.forEach(function(s){if(s.spare)spare(s,!!s.who)});FIRST=false;errand();label()}
function spare(s,on){var n=/\d+/.exec(s.name)[0],i=BASE.querySelector('[data-s="'+n+'"]');if(!on){if(i)i.remove();s.shown=false;return}var src=ART+"seat"+n+"-"+TIME+TIER+".webp",f=FRONT["seat"+n];if(!i){i=el("img","o3s",BASE);i.alt="";i.dataset.s=n;var b=SPARE[n];i.style.cssText="left:"+b[0]*100+"%;top:"+b[1]*100+"%;width:"+b[2]*100+"%;height:"+b[3]*100+"%"}if(i.getAttribute("src")!==src)i.src=src}
var SPARE={};

/* ---------- a word carried on foot: to the other one's place and back ---------- */
function who(no){return FOLK.filter(function(f){return !f.card&&f.nos.indexOf(+no)>=0}).map(function(f){return P[f.id]})[0]||null}
function mail(dir,no){if(!ON||!J||RM.matches||away()||!INSIDE)return;var w=who(no),L=seen(P.lead),a,b;
  if(/^팀장 → 팀원/.test(dir)){a=L;b=w}else if(/^팀원 → 팀장/.test(dir)){a=w;b=L}else if(/^팀원 → 사용자/.test(dir)){a=w||L;b=P.boss}else if(/→ 사용자/.test(dir)){a=L;b=P.boss}
  if(!a||!b||a===b||ERRAND.some(function(e){return e.a===a.id&&e.b===b.id}))return;ERRAND.push({a:a.id,b:b.id});if(ERRAND.length>3)ERRAND.shift();errand()}
function errand(){ERRAND=ERRAND.filter(function(e){var q=P[e.a],t=P[e.b];if(!q||!t||q.gone||t.gone)return false;if(q.walk||q.busy||q.hold||q.fx||t.fx||!q.spot||!t.spot)return true;
    var home=q.spot,on=near(t.spot===boss?[boss.p[0],boss.p[1]+1.9]:[t.spot.on.q[0]+(t.spot.desk?.55:0),t.spot.on.q[1]]);q.busy=true;q.back=true;q.paper=true;
    go(q,null,function(){q.last="";setTimeout(function(){if(P[q.id]!==q)return;q.paper=false;q.last="";if(P[t.id]===t&&t.at)hand3(q.at,t.at)},500);setTimeout(function(){if(!P[q.id])return;go(q,home,function(){q.back=false;q.busy=false;if(q.want)play(q.id,q.want);settle()})},1300)},on);if(home!==lead)home.who=q.id;return false})}

/* ---------- name cards ---------- */
function put(b,cls,html,aria){if(b._h!==html){b._h=html;b.innerHTML=html;b._w=0}["work","ask","rest","sel","sys","rdy","sl","c3"].forEach(function(c){b.classList.toggle(c,(" "+cls+" ").indexOf(" "+c+" ")>=0)});if(b.getAttribute("aria-label")!==aria)b.setAttribute("aria-label",aria)}
var MK={own:"!",ready:"✓"};
// the running helpers of someone, in the name card: what each does now, one row each; more than two, or a room drawn small, are one count (the card beside it names them all)
function helpRows(hs){if(!hs.length)return "";return '<span class="h hc'+(hs.length>2?" on":"")+'"><b>조수</b> '+hs.length+'명 일하는 중</span>'+(hs.length>2?[]:hs).map(function(h){return '<span class="h"><b>조수</b> '+esc(cut(h.now||h.t,34))+'</span>'}).join("")}
function helpAria(hs){return hs.map(function(h){return " · 조수 "+h.t+(h.now?" "+h.now:"")}).join("")}
function card(name,n,job,m){return '<span class="n"><i></i><b>'+esc(name)+'</b>'+(n?'<em>'+(+n)+'</em>':'')+(m&&MK[m[1]]?'<em class="'+m[1]+'">'+MK[m[1]]+'</em>':'')+'</span>'+(job?'<span class="j">'+(m&&m[1]==="bad"?'<u>'+esc(m[0])+'</u> ':'')+esc(job)+'</span>':'')}
// a card's name card (card 209): number · short name · step on one line; under it, only for a member at work, what it does now
function stepCard(f,job){var d=f.d,w=BoardKinds.stageWord(d);return '<span class="n"><i></i><b>'+esc(d.no+" "+BoardKinds.shortName(d.it))+'</b><s class="sw '+w[1]+'">'+esc(w[0])+'</s>'+(f.ask?'<em>'+(+f.ask)+'</em>':'')+(f.mark&&f.mark[1]==="own"?'<em class="own">!</em>':'')+'</span>'+(job?'<span class="j">'+esc(job)+'</span>':'')}
function stepAria(f,job){var d=f.d;return d.no+"번 "+O.clean(d.it.title)+" · "+BoardKinds.stageWord(d)[0]+(f.card?" · "+(f.name?f.name+"이 맡은 다른 카드":"맡은 팀원 없음"):" · "+f.name)+(job?" · 지금 "+job:"")+(f.ask?" · 정할 것 "+f.ask:"")}
function fixed(id,pt,side){var b=TAGS.querySelector('[data-id="'+id+'"]');if(!b){b=el("button","t3",TAGS);b.type="button";b.dataset.id=id;var p=pc(at(pt[0],pt[1],pt[2]));b.style.left=p[0];b.style.top=p[1];if(side)b.classList.add(side==="오른쪽"?"to-r":"to-l")}return b}
// the talk that is open: the board's chat, or this page's own panel
function on3(no){var o=O.opened();return !!no&&(no===SEL||!!o&&o.t==="desk"&&+o.id===no)}
function label(){var op=O.opened()||{};FOLK.forEach(function(f){var q=P[f.id];if(!q)return;kids(q,f.kids);var sel=(f.d?[f.no]:f.nos).some(on3)||!!f.sid&&SEL==="s:"+f.sid,rdy=f.mark&&f.mark[1]==="ready"&&f.st==="rest",job=!q.spot?"":rdy?f.mark[0]:q.st==="rest"&&!q.spot.desk?"":cut(f.job,f.mark&&f.mark[1]==="bad"?13:20);
    if(f.d){var nw=q.spot&&q.spot.desk&&f.st==="work"&&f.now?cut(f.now,16):"";put(q.tag,"sl "+(f.card?"c3 rest":f.st==="hand"?"ask":f.st)+(sel?" sel":""),stepCard(f,nw)+(q.spot&&!f.card?helpRows(f.hs):""),stepAria(f,nw)+helpAria(f.hs));q.el.classList.toggle("sel",!!sel);return}
    put(q.tag,(f.st==="hand"?"ask":f.st)+(sel?" sel":"")+(rdy?" rdy":""),card(f.name,f.ask,job,q.spot?f.mark:null)+(q.spot?helpRows(f.hs):""),f.name+" · "+WORD[f.st]+(f.job?" · "+f.job:"")+(f.mark?" · "+f.mark[0]:"")+(f.ask?" · 정할 것 "+f.ask:"")+helpAria(f.hs));q.el.classList.toggle("sel",!!sel)});
  // the 사장 counts what the 2D desk counts: each question (a card of the person's turn without one counts one) and each decision page
  var my=O.mine().filter(function(it){return O.inIg(it.no)}).reduce(function(n,it){return n+Math.max(1,BoardKinds.askCount(it))},0)+(O.pages?O.pages().length:0),L=O.lead(),hp=O.helpers().filter(function(h){return h.run}),b=P.boss,l=P.lead;
  bossPaper(my);
  if(b)put(b.tag,(my?"ask":"rest")+(O.bossOn&&O.bossOn()?" sel":""),card("사장",my,""),"사장 자리 · 결정함 · "+(my?"정할 것 "+my:"정할 것 없음"));
  var mg=O.igMgr(),mt=mg&&BoardSessTitle(mg.s)||"관리 세션";
  if(l&&!l.el.hidden&&mg){kids(l,[]);l.st=mg.s.state==="working"?"work":"rest";var msel=op.t==="lead"||!!mg.s.sid&&SEL==="s:"+mg.s.sid;put(l.tag,l.st+(msel?" sel":""),card(mt,0,""),mt+" 자리 · 관리 세션 · "+(l.st==="work"?"일하는 중":"쉬는 중")+(mg.s.sid?" · 대화 열기":""));if(l.spot&&!l.walk&&!l.fx){var ps=seated(l);if(ps!==l.ps){l.ps=ps;l.f=0}}}
  else if(l&&!l.el.hidden){kids(l,helpersOf(O.leadGuests(),hp,"lead"));l.st=L.on?"work":"rest";put(l.tag,l.st+(O.leadSel()||op.t==="lead"?" sel":""),card("팀장",0,L.on&&l.spot?cut(L.say,20):"")+(l.spot?helpRows(hp):""),"팀장 자리 · "+(L.on?L.say||"일하는 중":"쉬는 중")+helpAria(hp));if(l.spot&&!l.walk&&!l.fx){var ps=seated(l);if(ps!==l.ps){l.ps=ps;l.f=0}}}
  var rd=O.READ(),nw=O.outs().filter(function(o){return !rd[o.href]&&O.inIg(o.no)}).length,F={};J["자리"].forEach(function(s){if(s["이름표"])F[s["이름"]]=s});
  // the 서류함 (config "cabinet": false leaves it out: no lid, no sheets, no tag)
  if(O.cabinetOn()&&F["서류함"]){cabPaper(nw);put(fixed("cab",F["서류함"]["이름표"],F["서류함"]["이름표쪽"]),"sys"+(O.cabOn&&O.cabOn()?" sel":""),card("서류함",0,"").replace("</b>","</b>"+(nw?'<em class="nw">안 본 것 '+nw+'</em>':"")),"서류함"+(nw?" · 안 본 것 "+nw:""))}
  else{cabPaper(0);var ct=TAGS.querySelector('[data-id="cab"]');if(ct)ct.remove()}
  var ms=O.machines().length+FOLK.reduce(function(n,f){return n+f.ms},0),pipe=(O.live().pipes||[])[0],sv=fixed("server",F["서버"]["이름표"],F["서버"]["이름표쪽"]);srvLights(ms,!!pipe);
  put(sv,pipe?"work sys":"sys",card(pipe?"배포 #"+pipe.no:"서버",0,ms?"켜 둔 기계 "+ms:""),"서버"+(pipe?" · 배포 #"+pipe.no+" "+(pipe.name||""):"")+(ms?" · 켜 둔 기계 "+ms:""));
  // more people than places: one card that opens the list
  [["desk","moreDesk",[14,2.9,0]],["sofa","moreSofa",[14,12.4,0]]].forEach(function(m){var n=MORE[m[0]].length,c=TAGS.querySelector('[data-id="'+m[1]+'"]');if(!n){if(c)c.remove();return}var w=MORE[m[0]].every(function(f){return f.d})?"장":"명";put(fixed(m[1],m[2]),"sys",card("외 "+n+w,0,""),"외 "+n+w+" · 목록 보기")});
  tight();lift();foot();todo();if(POP)popup();if(CID)fill();if(window.Branch3D)Branch3D.label()}
// a job that took two lines leaves the card as wide as its limit: narrow it to the words
function tight(){[].forEach.call(TAGS.children,function(b){b._w=0});[].forEach.call(TAGS.querySelectorAll(".j"),function(j){var k=j.textContent+W.classList.contains("tight");if(j._k===k)return;j._k=k;j.style.width="";if(W.classList.contains("tight"))return;var r=document.createRange();r.selectNodeContents(j);var q=r.getBoundingClientRect(),z=G||1;if(q.height/z>20)j.style.width=Math.ceil(q.width/z)+1+"px"})}

/* ---------- the card beside someone: everything the 2D seat says and lets one press ----------
   Its words, steps and buttons are the 2D office's own (office.js seatHtml); only the drawing of the room is left out,
   since the room is all around. It opens on pointing at a penguin or its name and on reaching the name by keyboard. */
var CID="",CT=0,CIN=false;
function cell2(c,q){return c.querySelector(q)}
function fill(){var q=P[CID],x=q&&q.info&&q.info.x,h=CID==="server"?machineCard():O.seatHtml(CID,x);if(h&&window.Branch3D)h+=Branch3D.key(CID);if(!q&&!/^(cab|server)$/.test(CID)||q&&!q.info&&!/^(lead|boss)$/.test(CID)||!h){shut();return}
  if(CARD._h!==h){CARD._h=h;var t=document.createElement("template"),f=CARD.querySelector(":focus"),fk=f&&(f.dataset.fx||f.dataset.job||f.dataset.desk);t.innerHTML=h;var c=t.content,box=el("div"),seat=cell2(c,".seat"),top=el("div","ct",box),name=q&&q.info?q.info.name:"";
    if(seat){[].slice.call(seat.children).forEach(function(e){if(e.tagName==="svg"||/^ig(ml|mh|tag)\b/.test(e.className))e.remove()});
      var pl=cell2(seat,".plate"),bd=cell2(seat,".igbadge"),fx=cell2(c,".hbtns"),bub=cell2(c,".bub"),jobs=cell2(c,".jobs"),kd=cell2(c,".kids");
      if(pl)top.appendChild(pl);if(bd)top.appendChild(bd);if(q&&q.info&&q.info.st==="rest"&&q.info.mark&&q.info.mark[1]==="ready")el("span","bd",top).textContent=q.info.mark[0];if(fx)top.appendChild(fx);
      [].forEach.call(seat.querySelectorAll(".dep-mark"),function(e){e.hidden=false});
      [].forEach.call(c.querySelectorAll(".jf"),function(e){e.remove()});
      if(bub)box.appendChild(bub);
      if(jobs){box.appendChild(jobs);var d=cell2(seat,".dmk");if(d)box.appendChild(d)}else{seat.className="cs";box.appendChild(seat)}
      if(kd)box.appendChild(kd);
      var own=cell2(box,".jobs .who");if(name&&!pl&&own){top.insertBefore(Object.assign(el("b","cn"),{textContent:name}),top.firstChild);if(own.textContent===name)own.remove()}}
    else box.appendChild(c);
    CARD.textContent="";while(box.firstChild)CARD.appendChild(box.firstChild);if(window.Branch3D)Branch3D.more(CARD,CID);if(!top.childNodes.length)top.remove();CARD.setAttribute("aria-label",(name||{lead:"팀장",boss:"사장",cab:"서류함",server:"서버"}[CID]||"")+" 카드");if(fk){var n=[].filter.call(CARD.querySelectorAll("button"),function(b){return (b.dataset.fx||b.dataset.job||b.dataset.desk)===fk})[0];if(n)n.focus()}}
  spot3()}
// the server: what was left on, and by whom
function machineCard(){var l=[];O.machines().forEach(function(m){l.push(["팀장",m])});FOLK.forEach(function(f){(f.mn||[]).forEach(function(m){l.push([f.name,m])})});var ps=O.live().pipes||[];
  return ps.map(function(p){return '<div class="cr"><b>배포 #'+(+p.no)+'</b><span>'+esc(p.name||"")+'</span></div>'}).join("")+l.map(function(x){return '<div class="cr"><b>'+esc(x[1].t)+'</b><span>'+esc(x[0]+" · "+O.onFor(x[1]))+'</span></div>'}).join("")||'<div class="cr"><span>켜 둔 기계 없음</span></div>'}
function box3(e){var r=e.getBoundingClientRect(),v=ROOT.getBoundingClientRect();return {l:r.left-v.left,t:r.top-v.top,r:r.right-v.left,b:r.bottom-v.top}}
function over(a,b){return Math.max(0,Math.min(a.r,b.r)-Math.max(a.l,b.l))*Math.max(0,Math.min(a.b,b.b)-Math.max(a.t,b.t))}
// where it goes: beside the one it belongs to, whole on the screen, on the side where it covers the fewest other names
function spot3(){var t=TAGS.querySelector('[data-id="'+CSS.escape(CID)+'"]'),q=P[CID];if(!t||t.hidden)return shut();var a=box3(t);
  if(q){var h=box3(q.el),w=h.r-h.l;a={l:Math.min(a.l,h.l+w*.27),r:Math.max(a.r,h.l+w*.73),t:a.t,b:Math.max(a.b,h.t+w*.78)}}
  var W0=CARD.offsetWidth,H0=CARD.offsetHeight,VR=ROOT.clientWidth,VB=ROOT.clientHeight,my=(a.t+a.b)/2-H0/2,mx=(a.l+a.r)/2-W0/2,clampX=function(x){return Math.max(8,Math.min(VR-W0-8,x))},clampY=function(y){return Math.max(8,Math.min(VB-H0-8,y))};
  var rest=[].filter.call(TAGS.children,function(b){return b!==t&&!b.hidden}).map(box3).concat([].filter.call(CVW.querySelectorAll(".todo,.zb"),function(e){return e.offsetWidth}).map(function(e){var b=box3(e);b.k=6;return b})),best=null;
  [[a.r+6,my],[a.l-W0-6,my],[mx,a.b+6],[mx,a.t-H0-6],[a.r+6,a.t],[a.l-W0-6,a.t],[a.r+6,a.b-H0],[a.l-W0-6,a.b-H0]].forEach(function(p,i){var c={l:clampX(p[0]),t:clampY(p[1])};c.r=c.l+W0;c.b=c.t+H0;var bad=over(c,a)*30+rest.reduce(function(n,b){return n+over(c,b)*(b.k||1)},0)+i*40;if(!best||bad<best.bad)best={bad:bad,c:c}});
  CARD.style.left=Math.round(best.c.l)+"px";CARD.style.top=Math.round(best.c.t)+"px";ties();side3()}
function open3(id){clearTimeout(CT);if(CID===id)return;if(CID)lit(CID,false);CID=id;CARD._h="";CARD.hidden=false;lit(id,true);fill();ready3(P[id])}
function shut(){clearTimeout(CT);if(!CID)return;lit(CID,false);CID="";CARD.hidden=true;CARD.textContent="";CARD._h="";ties()}
function lit(id,on){var q=P[id],t=q?q.tag:TAGS.querySelector('[data-id="'+CSS.escape(id)+'"]');if(q)q.el.classList.toggle("lit",on);if(t)t.classList.toggle("lit",on)}
// pointing: a short wait before it opens, a longer one before it leaves or moves on to the next, so the pointer can reach its buttons
function point(id){clearTimeout(CT);if(id===CID)return;CT=setTimeout(function(){if(!drag||!drag.on)open3(id)},CID?260:110)}
function leave(){clearTimeout(CT);if(CID)CT=setTimeout(function(){if(!CARD.contains(document.activeElement)&&!(TAGS.contains(document.activeElement)&&document.activeElement.matches(":focus-visible")&&document.activeElement.dataset.id===CID))shut()},320)}
CARD.addEventListener("mouseenter",function(){clearTimeout(CT)});CARD.addEventListener("mouseleave",leave);
CARD.addEventListener("click",function(e){var t=TAGS.querySelector('[data-id="'+CSS.escape(CID)+'"]'),b=e.target.closest("button");if(!b)return;e.stopPropagation();
  if(b.dataset.fx){play(CID,b.dataset.fx);return}var s=b.dataset;O.openPanel(s.helper?{t:"helper",id:s.helper,of:s.of}:s.sess?{t:"sess",id:s.sess}:s.lead?{t:"lead",id:0}:s.tray?{t:"tray",id:0}:s.cab?{t:"cab",id:0}:{t:"desk",id:s.job||s.desk},t);shut()});
// the keyboard goes from a name into its card and back to the names
ROOT.addEventListener("keydown",function(e){if(!CID)return;var t=TAGS.querySelector('[data-id="'+CSS.escape(CID)+'"]'),bs=[].filter.call(CARD.querySelectorAll("button"),function(b){return b.offsetWidth}),i=bs.indexOf(document.activeElement);
  if(e.key==="Escape"){e.stopPropagation();if(i>=0)t.focus();shut();return}
  if(e.key!=="Tab"||!bs.length)return;if(document.activeElement===t&&!e.shiftKey){e.preventDefault();bs[0].focus()}
  else if(i>=0&&(e.shiftKey?i>0:i<bs.length-1)){e.preventDefault();bs[i+(e.shiftKey?-1:1)].focus()}
  else if(i>=0){if(e.shiftKey){e.preventDefault();t.focus()}else{var l=[].filter.call(TAGS.children,function(b){return !b.hidden&&!b.disabled}),n=l[l.indexOf(t)+1]||FOOT.querySelector("button");if(n){e.preventDefault();n.focus()}else shut()}}});
CARD.addEventListener("focusout",function(){setTimeout(function(){if(CID&&!CARD.contains(document.activeElement)&&!CARD.matches(":hover")&&document.activeElement!==document.body&&document.activeElement.dataset&&document.activeElement.dataset.id!==CID&&!TAGS.contains(document.activeElement))shut()},0)});

/* 때리기 · 칭찬하기 (play3d.js): in this browser only, nothing is sent. One play at a time; whoever it is on stays as they
   are until it ends, whatever news comes in. Someone on foot is played when they have sat down. */
var FX=null,FXL=el("canvas","o3z",W),SAY=el("div","o3say",W),FXW=3,FXH=4.4,FXY=2.9; // the canvas around the seat, in metres; the seat's own height in it
FXL.hidden=true;SAY.hidden=true;SAY.setAttribute("aria-hidden","true");
function spotOf(q){return q.spot.desk?"desk":q.spot.side==="-y"?"resty":"rest"+q.spot.side} // no back-view strip: a sofa that looks away plays the "y" one
function canPlay(q){return !!q&&!q.card&&q.look!=="boss"&&!document.body.classList.contains("noplay")}
function ready3(q){if(canPlay(q)&&q.spot){Play3D.need("hit",q.look,spotOf(q)).catch(function(){});Play3D.need("joy",q.look,spotOf(q)).catch(function(){})}}
function play(id,kind){var q=P[id];if(FX||!canPlay(q))return;if(q.walk||q.hold||q.busy||!q.spot){q.want=kind;return}q.want="";
  FX={q:q,kind:kind};q.fx=true;var f=FX,place=spotOf(q);
  Play3D.need(kind,q.look,place).then(function(){if(FX!==f)return;if(P[id]!==q||!ON){over3();return}
    f.sc=Play3D.scene(kind,q.look);f.strip=Play3D.pic(kind,q.look,place);var c=at(q.p[0],q.p[1],q.p[2]||0),l=pc([c[0],c[1]-FXY+FXH/2]);f.c=c;FXL.style.cssText="left:"+l[0]+";top:"+l[1]+";width:"+FXW/FRAME.w*100+"%;height:"+FXH/FRAME.h*100+"%";
    FXL.hidden=false;q.tag.classList.add("fx");f.rest=null;
    if(RM.matches){frame3(f,f.sc.still);setTimeout(function(){if(FX===f)over3()},1800);return}
    var t0=0,t=0;frame3(f,0);requestAnimationFrame(function go(n){if(FX!==f)return;if(t0)t+=Math.min(n-t0,100)*Play3D.rate;t0=n;if(t>=f.sc.end||!ON||P[id]!==q){over3();return}frame3(f,t);requestAnimationFrame(go)})},function(){if(FX===f)over3()})}
// one moment: the strip's frame on the penguin's own canvas, the rest on the canvas over the names
function frame3(f,t){var q=f.q,n=Math.round(CELL*(TIER?108:72)),m=n/CELL,c=FXL,g=c.getContext("2d"),w=Math.round(FXW*m),h=Math.round(FXH*m);if(c.width!==w||c.height!==h){c.width=w;c.height=h}g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,w,h);g.setTransform(1,0,0,1,w/2,FXY*m);
  var o=f.sc.draw(t,g,m),k=q.g,s=f.strip,z=s.naturalHeight;if(q.cv.width!==n)q.cv.width=q.cv.height=n;k.globalCompositeOperation="source-over";k.globalAlpha=1;k.clearRect(0,0,n,n);k.imageSmoothingQuality="high";k.drawImage(s,o.frame*z,0,z,z,o.dx*m,0,n,n);
  k.globalCompositeOperation="source-atop";if(o.dim>.01){k.fillStyle="rgba(0,0,0,"+o.dim+")";k.fillRect(0,0,n,n)}if(TINT[TIME]){k.fillStyle=TINT[TIME];k.fillRect(0,0,n,n)}cutOut(q,k,n);q.last="";
  jolt(f,o.jolt);if(SAY.textContent!==o.word){SAY.textContent=o.word;SAY.hidden=!o.word;side3()}}
// the words stand on the right of the head; on the left, or under the penguin, when the card or the edge is there
function side3(){if(!FX||!FX.c||SAY.hidden)return;var c=FX.c,V={l:4,t:4,r:ROOT.clientWidth-4,b:ROOT.clientHeight-4},K=CARD.hidden?null:box3(CARD),best=null;
  [["",.4,-.66],["left",-.4,-.66],["under",0,.3]].forEach(function(s){var h=pc([c[0]+s[1],c[1]+s[2]]);SAY.className="o3say "+s[0];SAY.style.left=h[0];SAY.style.top=h[1];if(best&&!best.bad)return;var b=box3(SAY),bad=(b.r-b.l)*(b.b-b.t)-over(b,V)+(K?over(b,K):0);if(bad<1)bad=0;if(!best||bad<best.bad)best={bad:bad,s:s[0],h:h}});
  SAY.className="o3say "+best.s;SAY.style.left=best.h[0];SAY.style.top=best.h[1]}
// the desk jumps under the blow: its own piece of the room's picture, drawn a little higher or lower for a moment
function jolt(f,y){var q=f.q,F=q.spot&&q.spot.desk&&FRONT[q.spot.name],on=Math.abs(y)>.004;if(!F||!on){if(f.dk){f.dk.remove();f.dk=null}return}
  if(!f.dk){var pic=el("canvas","");f.dk=el("canvas","o3s",PEOPLE);f.dk._p=pic;var b=BASE.querySelector(".o3g.on"),M=IMG.front;c=f.dk,g=pic.getContext("2d");c.width=pic.width=F.sw;c.height=pic.height=F.sh;if(!b||!b.complete||!M||!M.ok)return;g.drawImage(M,F.sx,F.sy,F.sw,F.sh,0,0,F.sw,F.sh);g.globalCompositeOperation="source-in";
    var kx=b.naturalWidth/WIDE.w,ky=b.naturalHeight/WIDE.h,sp=q.spot.spare&&BASE.querySelector('[data-s="'+/\d+/.exec(q.spot.name)[0]+'"]');if(sp){var sx=SPARE[/\d+/.exec(q.spot.name)[0]],x0=sx[0]*FRAME.w,y0=sx[1]*FRAME.h,ax=sp.naturalWidth/(sx[2]*FRAME.w),ay=sp.naturalHeight/(sx[3]*FRAME.h);g.drawImage(sp,(F.x-x0)*ax,(F.y-y0)*ay,F.w*ax,F.h*ay,0,0,F.sw,F.sh)}else g.drawImage(b,(F.x-WIDE.x)*kx,(F.y-WIDE.y)*ky,F.w*kx,F.h*ky,0,0,F.sw,F.sh);
    c.style.cssText="left:"+F.x/FRAME.w*100+"%;top:"+F.y/FRAME.h*100+"%;width:"+F.w/FRAME.w*100+"%;height:"+F.h/FRAME.h*100+"%;z-index:"+(+q.el.style.zIndex+1)}
  // the one who sits there stays in front of the chair
  var k=f.dk.getContext("2d"),u=F.sw/F.w,dy=y*COS3*u;k.globalCompositeOperation="copy";k.drawImage(f.dk._p,0,0);k.globalCompositeOperation="destination-out";k.drawImage(q.cv,(q.at[0]-CELL/2-F.x)*u,(q.at[1]-CELL/2-F.y)*u-dy,CELL*u,CELL*u);
  f.dk.style.transform="translateY("+(y*COS3*S).toFixed(2)+"px)"}
var COS3=.809;
function over3(){var f=FX;if(!f)return;FX=null;if(f.dk)f.dk.remove();FXL.hidden=true;SAY.hidden=true;SAY.textContent="";f.q.fx=false;f.q.tag.classList.remove("fx");f.q.last="";if(P[f.q.id]===f.q)paint(f.q);if(ON)settle()}

// the sheet goes over from the one who brought it
function hand3(a,b){if(!ON||RM.matches||away())return;var e=el("i","o3sh",W);e.innerHTML=SHEET;e.animate([{left:a[0]/FRAME.w*100+"%",top:(a[1]+.1)/FRAME.h*100+"%",opacity:1},{left:(a[0]*.3+b[0]*.7)/FRAME.w*100+"%",top:((a[1]*.3+b[1]*.7)-.15)/FRAME.h*100+"%",opacity:1,offset:.75},{left:b[0]/FRAME.w*100+"%",top:b[1]/FRAME.h*100+"%",opacity:0}],{duration:700,easing:"ease-out"}).onfinish=function(){e.remove()}}
/* a new result: one sheet flies from its maker (or the lead) to the 서류함 */
function sheet3(no){if(!ON||!J||RM.matches||away()||!INSIDE)return;var q=who(no)||seen(P.lead),c=TAGS.querySelector('[data-id="cab"]');if(!q||!c)return;var e=el("i","o3sh",W),a=q.at,b=[parseFloat(c.style.left)/100*FRAME.w,parseFloat(c.style.top)/100*FRAME.h+.6],mx=(a[0]+b[0])/2,my=Math.min(a[1],b[1])-1.4,k=[];
  for(var i=0;i<=20;i++){var t=i/20,u=1-t;k.push({left:(u*u*a[0]+2*u*t*mx+t*t*b[0])/FRAME.w*100+"%",top:(u*u*a[1]+2*u*t*my+t*t*b[1])/FRAME.h*100+"%",opacity:i===20?0:1})}e.innerHTML=SHEET;
  e.animate(k,{duration:1500,easing:"ease-in-out"}).onfinish=function(){e.remove()}}
var LITE="";function lite(no){if(LITE&&LITE!==CID)lit(LITE,false);var q=ON&&no&&who(no);LITE=q?q.id:"";if(q)lit(q.id,true)}
var SHEET='<svg viewBox="0 0 24 28" width="22" height="26"><path d="M3 2 L16 2 L21 7 L21 26 L3 26 Z" fill="#fff" stroke="#7b8794" stroke-width="1.3" stroke-linejoin="round"/><path d="M7 12 H17 M7 16 H17 M7 20 H13" stroke="#9aa5b1" stroke-width="1.4"/></svg>';

/* lines from someone to the ones they wait for (status.json "after"): shown for the one pointed at and for the open talk */
var LINES=document.createElementNS("http://www.w3.org/2000/svg","svg");LINES.setAttribute("class","o3x");LINES.setAttribute("aria-hidden","true");W.insertBefore(LINES,TAGS);
function ties(){var q=P[CID],nos=q&&q.info?q.info.nos.slice():[];if(SEL>0)nos.push(SEL);var h="",seen={};
  if(nos.length)O.waits().forEach(function(p){if(nos.indexOf(p.from)<0&&nos.indexOf(p.to)<0)return;var a=who(p.from),b=who(p.to),k=a&&b&&a.id+">"+b.id;if(!a||!b||a===b||a.walk||b.walk||seen[k])return;seen[k]=1;
    var x1=a.at[0]*100,y1=a.at[1]*100-8,x2=b.at[0]*100,y2=b.at[1]*100-8,l=Math.hypot(x2-x1,y2-y1)||1,g=34/l;x1+=(x2-x1)*g;y1+=(y2-y1)*g;x2-=(x2-x1)*g;y2-=(y2-y1)*g;
    h+='<path d="M'+x1.toFixed(1)+" "+y1.toFixed(1)+" Q"+((x1+x2)/2).toFixed(1)+" "+((y1+y2)/2-l*.16).toFixed(1)+" "+x2.toFixed(1)+" "+y2.toFixed(1)+'" marker-end="url(#o3a)"/>'});
  h=h&&'<defs><marker id="o3a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L8 4 L0 8 Z"/></marker></defs>'+h;if(LINES._h!==h){LINES._h=h;LINES.innerHTML=h}}
LINES.setAttribute("viewBox","0 0 "+FRAME.w*100+" "+FRAME.h*100);

/* ---------- 빈방 · 다른 프로젝트: one quiet line that opens a list ---------- */
function foot(){var e=VK&&VK!=="lead"?0:O.homeRooms().empty.length,h=O.homeProject(),ps={};O.rooms().forEach(function(r){if(r.project!==h)ps[r.project]=1});var n=Object.keys(ps).length,
    s=[["igs","다른 이글루",VK?0:VMORE.length],["todo","시작 전",TODO.length],["over","오늘 끝남",OVER.length],["empty","빈방",e],["isles","다른 프로젝트",n]].filter(function(x){return x[2]}).map(function(x){return '<button type="button" data-pop="'+x[0]+'" aria-expanded="'+(POP===x[0])+'">'+x[1]+' '+x[2]+'</button>'}).join('<span aria-hidden="true">·</span>');
  if(FOOT._h!==s){FOOT._h=s;FOOT.innerHTML=s}FOOT.hidden=!s}
function row3(name,note,key,tip){return '<'+(key?'button type="button" data-open3="'+esc(key)+'"':'div')+' class="o3r"'+(tip?' title="'+esc(tip)+'"':'')+'><b>'+esc(name)+'</b>'+(note?'<span>'+esc(note)+'</span>':'')+'</'+(key?'button':'div')+'>'}
// a card nobody sits at: its number, title and line are the 2D seat's; a finished one can be put away
function row4(d,x){return '<div class="o3rr"><button type="button" class="o3r" data-open3="'+esc(d.no||d.key)+'"><b>'+(d.no?'<span class="no">'+(+d.no)+'</span> ':'')+esc(O.clean(d.title))+'</b><span>'+O.seatLine(d,"")+'</span></button>'+(x?'<button type="button" class="o3hide" data-hide3="'+(+d.no)+'" aria-label="'+(+d.no)+'번 카드 치우기" title="화면에서 치웁니다. 카드는 지워지지 않습니다.">치우기</button>':'')+'</div>'}
function head3(t,n){return '<div class="o3h2">'+esc(t)+(n?' <span>'+esc(n)+'</span>':'')+'</div>'}
function popup(){var h="",R=O.rooms(),home=O.homeProject(),ps=[];
  if(POP==="igs"&&VMORE.length&&!VK)h=head3("다른 이글루",VMORE.length)+VMORE.map(function(g){return '<button type="button" class="o3r" data-enter3="'+esc(g.key)+'"><b>'+esc(g.label)+'</b><span>'+esc(g.name+" · "+g.chips.map(function(c){return c[1]}).join(" · "))+'</span></button>'}).join("");
  else if(POP==="todo"&&TODO.length)h=head3("시작 전",TODO.length)+TODO.map(function(d){return row4(d)}).join("");
  else if(POP==="over"&&OVER.length)h=head3("오늘 끝남",OVER.length)+OVER.map(function(d){return row4(d,true)}).join("");
  else if(POP==="empty"){var e=O.homeRooms().empty,on=e.filter(function(r){return r.terms}),off=e.filter(function(r){return !r.terms});
    if(on.length)h+=head3("켜 둔 것이 있는 방",on.length)+on.map(function(r){return row3(O.roomLabel(r),"켜 둔 기계 "+r.terms,null,O.roomTip(r))}).join("");if(off.length)h+=head3("비어 있는 방",off.length)+off.map(function(r){return row3(O.roomLabel(r),"",null,O.roomTip(r))}).join("")}
  else if(POP==="isles"){R.forEach(function(r){if(r.project!==home&&ps.indexOf(r.project)<0)ps.push(r.project)});
    h=ps.map(function(p){var rs=R.filter(function(r){return r.project===p}),occ=rs.filter(function(r){return (r.sessions||[]).length}),em=rs.length-occ.length;
      var on=function(x){return /^(working|waiting|blocked)$/.test(x.state)},busy=occ.filter(function(r){return r.sessions.some(on)}).length;
      return head3(p||"이름 없는 프로젝트",[busy?"일하는 중 "+busy:"",occ.length-busy?"쉬는 중 "+(occ.length-busy):"",em?"빈방 "+em:""].filter(Boolean).join(" · "))+occ.map(function(r){var w=r.sessions.filter(function(x){return /^(working|waiting|blocked)$/.test(x.state)}).pop(),x=w||r.sessions[r.sessions.length-1],t=O.clean(x.title||"");
        return row3(O.roomLabel(r),"사장이 연 세션 · "+(!w?"쉬는 중":w.state==="working"?"일하는 중":"답 기다림")+(t&&t!==O.roomLabel(r)?" · "+t:"")+r.sessions.filter(function(y){return y!==x&&on(y)}).map(function(y){return " · 같은 방의 다른 세션 "+O.sessWord(y)}).join(""),null,O.roomTip(r))}).join("")}).join("")}
  else if(MORE[POP]&&MORE[POP].length)h=head3("외 "+MORE[POP].length+(MORE[POP].every(function(f){return f.d})?"장":"명"))+MORE[POP].map(function(f){return f.d?row3(f.d.no+" "+BoardKinds.shortName(f.d.it),BoardKinds.stageWord(f.d)[0]+(f.name?" · "+f.name:"")+(f.now?" · "+f.now:""),f.key):row3(f.name,(WORD[f.st]||"")+(f.job?" · "+f.job:""),f.key)}).join("");
  if(!h){POP="";POPUP.hidden=true;return}POPUP.hidden=false;if(POPUP._h!==h){POPUP._h=h;POPUP.innerHTML=h}}
function pop(k,from){POP=POP===k?"":k;if(!POP)POPUP.hidden=true;popup();foot();if(POP){POPUP.tabIndex=-1;POPUP.focus()}else if(from)from.focus()}

/* ---------- the time of day ---------- */
function param(k){var q=location.search;try{if(parent!==window&&!new RegExp("[?&]"+k+"=").test(q))q=parent.location.search}catch(e){}var m=new RegExp("[?&]"+k+"=([^&]*)").exec(q);return m?decodeURIComponent(m[1]):""}
function mins(s,d){var m=/^(\d+):(\d+)$/.exec(s||"");return m?+m[1]*60+ +m[2]:d}
function hour(){if(document.documentElement.getAttribute("data-theme")==="dark")return "night";var d=new Date(),i=window.BoardSky&&BoardSky.info()||{},m=mins(param("sky"),d.getHours()*60+d.getMinutes()),r=mins(i.rise,390),s=mins(i.set,1110);
  return m<r-40||m>=s+40?"night":m<r+80?"dawn":m>=s-80?"dusk":"day"}
// CABV: the pictures drawn with the 서류함 or without (config "cabinet"; known only once live.json is in)
var CABV=null;
function clock(){var t=hour(),big=S*(window.devicePixelRatio||1)>80?"@2x":"",cv=O.cabinetOn();if(t===TIME&&big===TIER&&cv===CABV)return;var time=t!==TIME;TIME=t;TIER=big;CABV=cv;ROOT.dataset.time=t;
  var i=new Image(),old=BASE.querySelector(".o3g.on");i.className="o3g";area(i,WIDE);i.alt="";i.draggable=false;WAIT.textContent=old?"":"사무실을 여는 중";i.onload=function(){if(TIME!==t||TIER!==big||CABV!==cv)return;WAIT.textContent="";BASE.insertBefore(i,BASE.querySelector(".o3s"));i.getBoundingClientRect();i.classList.add("on");
      var gone=[].filter.call(BASE.querySelectorAll(".o3g"),function(x){return x!==i});setTimeout(function(){gone.forEach(function(x){x.remove()})},time?900:0);seats.forEach(function(s){if(s.spare&&s.who)spare(s,true)});if(window.Branch3D)Branch3D.room(i)};
  i.onerror=function(){WAIT.textContent="사무실 그림을 받지 못했습니다. 새로 고쳐 주세요.";TIME=""};i.src=ART+"room-"+t+(cv?"":"-nocab")+big+".webp";vtime();if(time)isle();
  Object.keys(IMG).forEach(function(k){if(k!=="front"&&/@2x$/.test(k)!==!!big&&!/@2x$/.test(k)===!!big)IMG[k].old=1});for(var id in P){P[id].last="";img(P[id].look)}
  if(big)Object.keys(IMG).forEach(function(k){if(IMG[k].old&&k!=="front")setTimeout(function(){if(TIER===big)delete IMG[k]},5000)})}

// the island's lights (none with config "stage": false): fetched whole, so the loop never asks again; still while out of sight, and not at all with reduced motion
var SHINE=null,SHINES={};
function isle(){var t=TIME,st=O.stageOn();if(SHINE&&(SHINE.dataset.time!==t||!st)){SHINE.pause();SHINE.remove();SHINE=null}if(!ON||!J||!t||!st||RM.matches){if(SHINE)SHINE.pause();star();return}if(SHINE){glow();return}
  (SHINES[t]||(SHINES[t]=fetch(ART+"isle-"+t+".mp4").then(function(r){if(!r.ok)throw 0;return r.blob()}).then(function(b){return URL.createObjectURL(b)}))).then(function(u){if(TIME!==t||SHINE||!ON||!O.stageOn())return;var v=SHINE=el("video","o3lt",BASE);area(v,ISLE);v.dataset.time=t;v.muted=v.loop=v.playsInline=true;v.setAttribute("aria-hidden","true");v.addEventListener("playing",function(){v.classList.add("on")});v.src=u;glow()},function(){delete SHINES[t]})}
function glow(){star();if(!SHINE)return;var on=ON&&INSIDE&&!document.hidden&&!RM.matches&&X+ISLE.x*S<VW&&X+(ISLE.x+ISLE.w)*S>0&&Y+ISLE.y*S<VH&&Y+(ISLE.y+ISLE.h)*S>0;if(!on)SHINE.pause();else if(SHINE.paused){var p=SHINE.play();if(p)p.catch(function(){})}}
// the dancer on the stage (star-<day|night>.webp; none with config "stage": false): a grid of STAR.n frames drawn through
// the plan's camera, feet at STAR.x, STAR.y (metres of the frame). No picture, no dancer. Still while out of sight; one
// held frame with reduced motion
var STAR={x:39.799,y:11.205,ax:2.068,ay:3.002,w:4.078,h:4.049,fw:568,fh:564,n:67,col:10,fps:20},STARS={},DANCE=null,STARF=0,START=0;
function star(){if(!ON||!J||!TIME||!O.stageOn()){STARF&&cancelAnimationFrame(STARF);STARF=0;if(DANCE&&!O.stageOn()){DANCE.remove();DANCE=null}return}var t=TIME==="night"?"night":"day",i=STARS[t];
  if(!i){i=STARS[t]=new Image();i.onload=function(){i.ok=true;star()};i.src=ART+"star-"+t+".webp"}if(!i.ok)return;
  if(!DANCE){DANCE=el("canvas","o3st",BASE);DANCE.width=STAR.fw;DANCE.height=STAR.fh;DANCE.setAttribute("aria-hidden","true");area(DANCE,{x:STAR.x-STAR.ax,y:STAR.y-STAR.ay,w:STAR.w,h:STAR.h})}
  if(DANCE.dataset.t!==t){DANCE.dataset.t=t;DANCE.f=-1}var x=X+(STAR.x-STAR.ax)*S,y=Y+(STAR.y-STAR.ay)*S,on=INSIDE&&!document.hidden&&x<VW&&x+STAR.w*S>0&&y<VH&&y+STAR.h*S>0;
  if(!on||RM.matches){if(STARF)cancelAnimationFrame(STARF);STARF=0;if(on)step3(0);return}if(!STARF)STARF=requestAnimationFrame(function go(n){STARF=requestAnimationFrame(go);if(!START)START=n;step3(Math.floor((n-START)/1000*STAR.fps)%STAR.n)})}
function step3(f){var i=STARS[DANCE.dataset.t],g=DANCE.getContext("2d");if(DANCE.f===f)return;DANCE.f=f;g.clearRect(0,0,STAR.fw,STAR.fh);g.drawImage(i,f%STAR.col*STAR.fw,Math.floor(f/STAR.col)*STAR.fh,STAR.fw,STAR.fh,0,0,STAR.fw,STAR.fh)}
RM.addEventListener("change",function(){if(SHINE&&RM.matches){SHINE.pause();SHINE.remove();SHINE=null}else isle();star()});

/* ---------- moving about: one transform while it moves, the true size when it stops ---------- */
var S=64,X=0,Y=0,S0=0,G=1,T=0,VW=0,VH=0,TOUCHED=false;
function room(){var F=J["바닥"],a=F["가로x"],d=F["세로y"],h=F["벽높이"],t=F["벽두께"],ps=[[-t,-t,h],[a,-t,h],[-t,d,h],[a,-t,0],[-t,d,-F["두께"]],[a,d,-F["두께"]]].map(function(q){return at(q[0],q[1],q[2])}),xs=ps.map(function(p){return p[0]}),ys=ps.map(function(p){return p[1]});return {x0:Math.min.apply(null,xs),x1:Math.max.apply(null,xs),y0:Math.min.apply(null,ys),y1:Math.max.apply(null,ys)}}
function fitS(){var r=room(),m=J["카메라"]["둘레여백px"];return Math.min((VW-2*m)/(r.x1-r.x0),(VH-2*m)/(r.y1-r.y0))}
function minS(){return Math.min(Math.max(VW/WIDE.w,VH/WIDE.h),fitS())}
function hold(){S=Math.max(minS(),Math.min(PX*2,S));X=edge(X,WIDE.x*S,WIDE.w*S,VW);Y=edge(Y,WIDE.y*S,WIDE.h*S,VH)}
function edge(p,a,l,v){return l<=v?(v-l)/2-a:Math.max(v-l-a,Math.min(-a,p))}
function move(){hold();G=S/S0;W.style.transform="translate3d("+X.toFixed(2)+"px,"+Y.toFixed(2)+"px,0)"+(G!==1?" scale("+G.toFixed(5)+")":"");if(G!==1)W.style.setProperty("--g",(1/G).toFixed(5));W.classList.add("mv");glow();percent();shut();clearTimeout(T);T=setTimeout(rest,140)}
// 확인할 것 (one office only, office.js drawTodo) in the 3D view: two rows, the rest behind 「더 보기」; one button on a narrow screen
function todo(){var t=document.getElementById("todo");if(!t||t.hidden)return;var n=t.querySelectorAll(".tr").length,b=t.querySelector(".o3m"),m=VW&&VW<=1100?0:2;t.classList.toggle("o3few",!m&&n>0);if(n<=m){if(b)b.remove();t.classList.remove("o3all");return}
  if(!b){b=el("button","o3m",t);b.type="button";b.addEventListener("click",function(){t.classList.toggle("o3all");todo()})}var w=t.classList.contains("o3all")?"접기":m?"더 보기 "+(n-m):"보기";if(b.textContent!==w)b.textContent=w;b.setAttribute("aria-expanded",t.classList.contains("o3all"))}
function rest(){clearTimeout(T);if(!J)return;hold();X=Math.round(X);Y=Math.round(Y);S0=S;G=1;W.style.width=FRAME.w*S+"px";W.style.height=FRAME.h*S+"px";W.style.setProperty("--g",1);W.style.transform="translate("+X+"px,"+Y+"px)";W.classList.remove("mv");todo();W.classList.toggle("tight",S<46);W.classList.toggle("near",S>=46&&S<52);W.classList.toggle("snug",S<60);tight();lift();percent();clock();glow();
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
VP.addEventListener("click",function(e){if(dragged){dragged=false;e.preventDefault();e.stopPropagation();return}if(window.Branch3D&&Branch3D.click(e)){shut();return}var t=e.target.closest("[data-id]");if(!t){shut();if(POP)pop(POP);return}if(t.dataset.helper){shut();O.openPanel({t:"helper",id:t.dataset.helper,of:t.dataset.of},P[t.dataset.id]&&P[t.dataset.id].tag);return}if(!/^more|server/.test(t.dataset.id)&&e.detail)shut();var id=t.dataset.id,q=P[id],from=q?q.tag:t;
  if(id==="boss")O.openPanel({t:"tray",id:0},from);else if(id==="lead"){var mg=O.igMgr();if(!mg)O.openPanel({t:"lead",id:0},from);else if(mg.s.sid)O.openPanel({t:"sess",id:mg.s.sid},from)}else if(id==="cab")O.openPanel({t:"cab",id:0},from);else if(id==="moreDesk")pop("desk",from);else if(id==="moreSofa")pop("sofa",from);else if(q&&q.info&&q.info.key)O.openPanel({t:"desk",id:q.info.key},from);else if(q&&q.info&&q.info.sid)O.openPanel({t:"sess",id:q.info.sid},from)});
VP.addEventListener("mouseover",function(e){var t=e.target.closest("[data-id]");if(t&&!/^more/.test(t.dataset.id))point(t.dataset.id);else if(t||CID)leave()});VP.addEventListener("mouseout",function(e){if(!e.relatedTarget||!VP.contains(e.relatedTarget))leave()});
TAGS.addEventListener("focusin",function(e){var t=e.target.closest(".t3");if(t&&t.matches(":focus-visible")&&!/^more/.test(t.dataset.id))open3(t.dataset.id)});
// a name card reached by the keyboard comes into view
TAGS.addEventListener("focusin",function(e){var t=e.target.closest(".t3");VP.scrollLeft=VP.scrollTop=0;if(!t||!t.matches(":focus-visible"))return;var r=t.getBoundingClientRect(),v=VP.getBoundingClientRect(),dx=r.left<v.left+16?v.left+16-r.left:r.right>v.right-16?v.right-16-r.right:0,dy=r.top<v.top+16?v.top+16-r.top:r.bottom>v.bottom-16?v.bottom-16-r.bottom:0;if(dx||dy){X+=dx;Y+=dy;move()}});
FOOT.addEventListener("click",function(e){var b=e.target.closest("[data-pop]");if(b)pop(b.dataset.pop,b)});
POPUP.addEventListener("click",function(e){var g=e.target.closest("[data-enter3]");if(g){pop(POP);O.igEnter(g.dataset.enter3);return}var d=e.target.closest("[data-hide3]");if(d){O.hide(+d.dataset.hide3);POPUP.focus();return}var r=e.target.closest("[data-open3]");if(r)O.openPanel({t:"desk",id:r.dataset.open3},r)});
document.addEventListener("keydown",function(e){if(e.key!=="Escape"||!ON||!POP)return;var k=POP,b=FOOT.querySelector('[data-pop="'+k+'"]');pop(k,b)});

/* ---------- the igloos (user 12-29): every Orca top worktree is an igloo, as in the 2D office ----------
   From afar the room is not shown: the igloos stand on one ice island (3d/art/village-*.webp and igloo-*.webp, made in
   Blender with the room's camera; their places in 3d/art/village.json), the lead's in front, the others around it,
   other projects small on floes of their own. Pressing an igloo flies to it: the camera comes close, the dome lifts and
   the room inside opens with only that igloo's people. 「전체 보기」 (office.js #igbar) and Esc go back out. The open
   igloo is the 2D office's (localStorage office.igloo), so the two views always show the same one. */
var VK=null,INSIDE=false,IGL=null,VS=1,VMORE=[];
function seen(q){return q&&!q.el.hidden?q:null}
// the lead sits only in the lead's igloo
function lead3(){var l=P.lead;if(!l)return;var off=!!VK&&VK!=="lead"&&!O.igMgr();if(l.el.hidden===off)return;l.el.hidden=l.tag.hidden=off;nokids(l);l.kk=""}
function igloo(){var k=O.igOpen()||"";if(k===VK)return;var from=VK;VK=k;
  var anim=from!==null&&!RM.matches&&!away()&&!!IGL,node;shut();over3();if(POP==="igs")pop(POP);CVW.classList.toggle("o3out",!k);
  if(k){Object.keys(P).forEach(function(id){if(id!=="boss"&&id!=="lead")drop(P[id])});ERRAND=[];FIRST=true;INSIDE=true;glow();lead3();
    node=anim&&!from&&igNode(k,true);if(node)dive(node,true);else{VIL.hidden=true;VP.style.visibility=""}}
  else{INSIDE=false;glow();VIL.hidden=false;village();node=anim&&igNode(from,true);if(node)dive(node,false);else VP.style.visibility="hidden"}}
// the camera to the igloo and into its room (inn), or back out to the island
function dive(node,inn){var r=ROOT.getBoundingClientRect(),a=node.querySelector(".o3ga").getBoundingClientRect(),W0=r.width,H0=r.height,cx=a.left-r.left,cy=a.top-r.top,
    iw=node.offsetWidth*1,Z=Math.max(2.6,W0*1.6/iw),vl=VWL.offsetLeft,vt=VWL.offsetTop,tx=W0/2-vl-(cx-vl)*Z,ty=H0/2-vt-(cy-vt)*Z,s0=Math.min(.45,iw*.9/W0),
    far="translate(0px,0px) scale(1)",near="translate("+tx.toFixed(1)+"px,"+ty.toFixed(1)+"px) scale("+Z.toFixed(3)+")",
    small="translate("+(cx-s0*W0/2).toFixed(1)+"px,"+(cy-s0*H0/2).toFixed(1)+"px) scale("+s0.toFixed(3)+")",T=820,E="cubic-bezier(.5,0,.2,1)",
    kv=[{transform:far},{transform:near}],kp=[{transform:small,opacity:0,clipPath:"circle(22% at 50% 50%)"},{transform:small,opacity:0,clipPath:"circle(22% at 50% 50%)",offset:.25},{transform:"none",opacity:1,clipPath:"circle(80% at 50% 50%)"}],
    kd=[{transform:"translateY(0)",opacity:1},{transform:"translateY(-30%)",opacity:0,offset:.45},{transform:"translateY(-30%)",opacity:0}],
    ko=inn?[{opacity:1},{opacity:1,offset:.45},{opacity:0}]:[{opacity:0},{opacity:1,offset:.55},{opacity:1}];
  if(!inn){kv.reverse();kp.reverse();kd.reverse()}
  (ROOT._dive||[]).forEach(function(x){x.cancel()});VIL.hidden=false;VP.style.visibility="";ROOT.classList.add("dive");
  var img=node.querySelector("img"),o={duration:T,easing:E},l=[VWL.animate(kv,o),VIL.animate(ko,{duration:T}),img.animate(kd,o),VP.animate(kp,o)];ROOT._dive=l;
  l[3].onfinish=function(){if(ROOT._dive!==l)return;ROOT._dive=null;ROOT.classList.remove("dive");VIL.hidden=INSIDE;VP.style.visibility=INSIDE?"":"hidden"}}
function night(){return TIME==="night"}
function vtime(){if(!IGL)return;VGR.src=ART+"village-"+(night()?"night":"day")+".webp";[].forEach.call(VIS.children,vimg);if(AMB)occ()}
function vimg(n){var s=ART+"igloo-"+(night()?"night":"day")+(n._lit?"-lit":"")+".webp",i=n.querySelector("img");if(i.getAttribute("src")!==s)i.src=s}
// the island fits the view whole; the sea goes on past its edges in the island's own colour
function vfit(){if(!IGL||!ON)return;var V=IGL.village,w=V.w/V.pxm,h=V.h/V.pxm,W0=ROOT.clientWidth,H0=ROOT.clientHeight;if(!W0||!H0)return;
  VS=Math.min(W0/49,H0/21);var fw=w*VS,fh=h*VS;VWL.style.width=fw+"px";VWL.style.height=fh+"px";VWL.style.left=Math.round(W0/2-fw/2)+"px";VWL.style.top=Math.round(H0/2-fh*.535)+"px"}
// one igloo: its picture, the smoke, the tunnel to press and its name plate under it; made once, filled on each look
function igNode(key,find){var n=[].filter.call(VIS.children,function(c){return c.dataset.ig===key})[0];if(n||find)return n||null;
  n=el("div","o3gi",VIS);n.dataset.ig=key;n.innerHTML='<img alt="" draggable="false"><i class="o3ga"></i><span class="o3gs" aria-hidden="true"><i></i><i></i><i></i></span><button type="button" class="o3gd" tabindex="-1" aria-hidden="true"></button><span class="o3gt" aria-hidden="true">들어가기</span><button type="button" class="o3gl"></button>';return n}
function igPut(n,at,k,g,isle){var V=IGL.village,S=IGL.igloo,FW=V.w/V.pxm,FH=V.h/V.pxm,m=k/S.pxm,ax=at[0]/V.pxm,ay=at[1]/V.pxm,pct=function(v,t){return (v/t*100).toFixed(3)+"%"};
  n.style.cssText="left:"+pct(ax-S.at[0]*m,FW)+";top:"+pct(ay-S.at[1]*m,FH)+";width:"+pct(S.w*m,FW)+";height:"+pct(S.h*m,FH)+";z-index:"+Math.round(at[1]);
  var q=function(sel,x,y){var e=n.querySelector(sel);e.style.left=(x/S.w*100).toFixed(2)+"%";e.style.top=(y/S.h*100).toFixed(2)+"%";return e};
  q(".o3ga",S.at[0],(S.at[1]+S.top[1])/2);q(".o3gs",S.chim[0],S.chim[1]);q(".o3gt",S.door[0],S.door[1]-34);q(".o3gl",S.at[0],S.door[1]+10);
  var d=q(".o3gd",S.at[0]-215,S.top[1]-14);d.style.width=(430/S.w*100).toFixed(2)+"%";d.style.height=((S.door[1]+24-S.top[1])/S.h*100).toFixed(2)+"%";
  n.classList.toggle("isle",!!isle);n.classList.toggle("lit",!!g.lit);n.classList.toggle("lead",!!g.lead);if(isle)n.dataset.isle="1";n._lit=!!g.lit;vimg(n);
  var b=n.querySelector(".o3gl"),h=isle?'<b>'+esc(g.name)+'</b><small>'+esc(g.sub||"다른 프로젝트")+'</small>':
    '<span class="pl"><i aria-hidden="true"></i>'+esc(g.label)+'</span><b>'+esc(g.name)+'</b><small>'+esc(g.project?g.project+" 프로젝트":"이름 없는 프로젝트")+'</small><span class="cnt">'+g.chips.map(function(c){return '<span class="'+c[0]+'">'+esc(c[1])+'</span>'}).join("")+'</span>',
    lab=isle?g.name+" · "+(g.sub||"")+" · 목록 보기":g.label+" 이글루 들어가기 · "+g.chips.map(function(c){return c[1]}).join(" · ");
  if(b._h!==h){b._h=h;b.innerHTML=h}if(b.getAttribute("aria-label")!==lab)b.setAttribute("aria-label",lab);b.title=isle?"":g.tip||""}
function village(){if(!IGL||!ON)return;if(!VWL.style.width)vfit();var V=IGL.village,gs=O.igloos(),is=O.isles(),keep={},n=0;VMORE=[];
  gs.forEach(function(g){var at=g.lead?V.lead:V.others[n];if(!g.lead){if(!at){VMORE.push(g);return}n++}keep[g.key]=1;igPut(igNode(g.key),at,at[2]||1,g)});
  is.slice(0,V.isles.length).forEach(function(p,i){var last=i===V.isles.length-1&&is.length>V.isles.length,g=last?{name:"다른 프로젝트 "+(is.length-i),sub:is.slice(i).map(function(x){return x.name}).join(" · ")}:p,k="isle:"+i;
    keep[k]=1;igPut(igNode(k),V.isles[i],V.isles[i][2],{name:g.name,sub:g.sub,lit:!!p.busy&&!last},true)});
  [].slice.call(VIS.children).forEach(function(c){if(!keep[c.dataset.ig])c.remove()});if(!VK)foot();oGo()}
function focusIg(k){var n=igNode(k,true),b=n&&n.querySelector(".o3gl");if(b)b.focus({preventScroll:true})}
VIL.addEventListener("click",function(e){var n=e.target.closest(".o3gi");if(!n||ROOT.classList.contains("dive"))return;e.stopPropagation();if(n.dataset.isle){pop("isles",n.querySelector(".o3gl"));return}O.igEnter(n.dataset.ig)});

/* ---------- the island's sea (user 12-29) ----------
   Two orcas swim round the island: one in front between the near icebergs, one far behind. Each is under water most of
   the time (a dim shape), then shows its fin, now and then its back with a breath, and goes down again. Pictures:
   3d/art/orca3d.webp (Blender, 16 headings × under water · back up · fin, 3d/art/ambient.json); the ice in front of
   them is drawn again over them (orca-occ-*.webp, the island with its sea cut out), so an orca behind an iceberg is
   hidden by it. One frame loop, only while the island is on screen. */
var AMB=null,ORC=[],ORAF=0,OLAST=0,OT0=performance.now(),
  VOA=el("div","o3oa"),VOT=el("img","o3oc"),VOB=el("div","o3oa"),VOC=el("img","o3oc"),VOF=el("div","o3oa");
[VOA,VOT,VOB,VOC,VOF].forEach(function(e){e.setAttribute("aria-hidden","true");VWL.insertBefore(e,VIS)});VOT.alt=VOC.alt="";VOT.draggable=VOC.draggable=false;
function vpx(u,w,z){var V=IGL.village;return [V.w/2+u*V.pxm,V.h/2-((w-6)*Math.sin(36*Math.PI/180)+(z-V.z)*Math.cos(36*Math.PI/180))*V.pxm]}
function vpc(v,t){return (v/t*100).toFixed(3)+"%"}
function occ(){var V=IGL.village,t=night()?"night":"day";[[VOT,"top"],[VOC,"bot"]].forEach(function(x){var b=AMB.occ[x[1]],s=ART+"orca-occ-"+t+"-"+x[1]+".webp";
  if(x[0].getAttribute("src")!==s)x[0].src=s;x[0].style.cssText="left:"+vpc(b[0],V.w)+";top:"+vpc(b[1],V.h)+";width:"+vpc(b[2],V.w)+";height:"+vpc(b[3],V.h)})}
function orcas(){if(ORC.length)return;var V=IGL.village,O3=AMB.orca3;
  // the front one round the two near icebergs (behind them on its far side), the back one beyond the far icebergs
  ORC=[{cu:2,cw:-11.2,ru:13.5,rw:2.6,w:.085,ph:1,off:3,mid:-11.8,k:.9},{cu:-2,cw:24.2,ru:14,rw:1.3,w:-.075,ph:.5,off:12,back:true,k:.8}].map(function(o){
    var f=V.pxm/O3.pxm*o.k;o.el=el("div","o3o",o.back?VOA:VOF);o.el.innerHTML='<i></i><i></i><i></i><span class="o3sp"><b></b><b></b><b></b></span><span class="o3rp"></span>';
    o.el.style.width=vpc(O3.w*f,V.w);o.el.style.height=vpc(O3.h*f,V.h);o.f=f;o.i=o.el.querySelectorAll("i");o.sp=o.el.querySelector(".o3sp");o.rp=o.el.querySelector(".o3rp");o.fr=-1;o.was=0;return o})}
function sm3(a,b,x){var t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
function orca(o,t){var V=IGL.village,O3=AMB.orca3,th=o.ph+o.w*t,c=Math.cos(th),s=Math.sin(th),u=o.cu+o.ru*c,w=o.cw+o.rw*s,
    a=Math.atan2(o.rw*c*o.w,-o.ru*s*o.w)*180/Math.PI,fr=((Math.round(a/22.5)%16)+16)%16,p=vpx(u,w,-0.35),
    q=((t+o.off)%20)/20,fin=sm3(.42,.5,q)*(1-sm3(.85,.92,q)),up=sm3(.62,.67,q)*(1-sm3(.76,.81,q));
  o.el.style.left=vpc(p[0]-O3.at[0]*o.f,V.w);o.el.style.top=vpc(p[1]-O3.at[1]*o.f,V.h);o.el.style.transform="rotate("+(Math.sin(t*1.6+o.ph)*1.5).toFixed(2)+"deg)";
  if(fr!==o.fr){o.fr=fr;for(var r=0;r<3;r++)o.i[r].style.backgroundPosition=(fr/15*100).toFixed(3)+"% "+(r*50)+"%";var b=O3.blow[fr];
    o.sp.style.left=o.rp.style.left=(b[0]/O3.w*100).toFixed(1)+"%";o.sp.style.top=o.rp.style.top=(b[1]/O3.h*100).toFixed(1)+"%"}
  o.i[0].style.opacity=(.24*(1-up)).toFixed(3);o.i[1].style.opacity=up.toFixed(3);o.i[2].style.opacity=(fin*(1-up)).toFixed(3);
  if(up>.5&&o.was<=.5&&!RM.matches){o.el.classList.remove("blow");void o.el.offsetWidth;o.el.classList.add("blow")}o.was=up;
  var box=o.back?VOA:w>o.mid?VOB:VOF;if(o.el.parentNode!==box)box.appendChild(o.el)}
function oLive(){return ON&&!INSIDE&&!VIL.hidden&&!document.hidden&&!RM.matches&&!!AMB&&!!IGL}
function oFrame(now){ORAF=0;if(!oLive())return;ORAF=requestAnimationFrame(oFrame);if(now-OLAST<40)return;OLAST=now;var t=(now-OT0)/1000;ORC.forEach(function(o){orca(o,t)})}
// still pictures for reduced motion: the front orca shows its fin, the back one is under water
function oGo(){if(!AMB||!IGL||!ON)return;orcas();occ();if(RM.matches){orca(ORC[0],10.5-ORC[0].off+20);orca(ORC[1],40);return}if(!ORAF&&oLive())ORAF=requestAnimationFrame(oFrame)}
fetch(ART+"ambient.json").then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(j){AMB=j;village()},function(){});
document.addEventListener("visibilitychange",function(){if(ON)oGo()});RM.addEventListener("change",function(){if(ON)oGo()});

/* ---------- on and off ---------- */
function get(u){return fetch(u).then(function(r){if(!r.ok)throw 0;return r.json()})}
var LOADING=null;
function load(){return LOADING||(LOADING=Promise.all([get("3d/"+encodeURIComponent("자리.json")),get(ART+"front.json"),get(ART+"village.json")]).then(function(x){J=x[0];IGL=x[2];FRONT={};SPARE=x[1].seats;plan();BOXES=boxes();Object.keys(x[1].at||{}).forEach(function(n){var b=x[1].at[n];BOXES[n]=[{x0:b[0],y0:b[1],x1:b[2],y1:b[3]}]});var a=x[1].front;Object.keys(a).forEach(function(n){var f=a[n];FRONT[n]={n:n,x:f[0]*FRAME.w,y:f[1]*FRAME.h,w:f[2]*FRAME.w,h:f[3]*FRAME.h,sx:f[4],sy:f[5],sw:f[6],sh:f[7]}});
    var F=IMG.front=new Image();F.onload=function(){F.ok=true;for(var id in P)P[id].last=""};F.src=ART+"front.webp";W.style.setProperty("--cell",CELL/FRAME.w*100+"%");W.style.setProperty("--cellh",CELL/FRAME.h*100+"%")},function(){LOADING=null;WAIT.textContent="사무실 그림을 받지 못했습니다. 새로 고쳐 주세요."}))}
function show(on){keep(KEY,on?"3d":"2d");turn(on)}
function turn(on){var was=ON;ON=on;seg.querySelectorAll("button").forEach(function(b){b.setAttribute("aria-pressed",String((b.dataset.dim==="3d")===on))});CVW.classList.toggle("on3d",on);ROOT.hidden=!on;
  if(!on){glow();shut();over3();clearInterval(CLOCK);CLOCK=0;POP="";POPUP.hidden=true;CVW.classList.remove("o3out");if(was){O.repaint();O.igFocus()}return}if(!was)O.repaint();
  load().then(function(){if(!ON||!J)return;VW=VH=0;VK=null;size();clock();update();isle();if(!CLOCK)CLOCK=setInterval(tick,125)})}
function update(){if(!ON||!J||!O.ready())return;if(TIME){clock();isle()}percent();igloo();FOLK=folk();
  if(!P.boss){var b=person("boss","boss");b.st="rest";take(b,boss);var l=person("lead","lead");l.st=O.lead().on?"work":"rest";take(l,lead);clock();img("boss");img("lead")}
  lead3();settle();village()}
addEventListener("message",function(e){if(e.origin===location.origin&&e.data&&e.data.board==="sel"){SEL=e.data.open===false?-1:typeof e.data.no==="string"&&/^s:/.test(e.data.no)?e.data.no:+e.data.no||0;if(ON&&J){label();ties()}}});
addEventListener("boardtheme",function(){if(ON&&J)clock()});
document.addEventListener("visibilitychange",function(){glow();if(ON&&J&&!document.hidden){clock();settle()}});
if(typeof ResizeObserver==="function")new ResizeObserver(function(){size();vfit()}).observe(VP);else addEventListener("resize",function(){size();vfit()});
var dim="";try{dim=localStorage.getItem(KEY)||""}catch(e){}turn(dim==="3d");
window.Office3DIn={J:function(){return J},at:at,pc:pc,near:near,go:go,take:take,paint:paint,stand:stand,P:P,seats:function(){return seats},folk:function(){return FOLK},BASE:BASE,PEOPLE:PEOPLE,TAGS:TAGS,W:W,ROOT:ROOT,VP:VP,CARD:CARD,FRAME:FRAME,WIDE:WIDE,CELL:CELL,S:function(){return S},time:function(){return TIME},tier:function(){return TIER},RM:RM,settle:settle,spare:function(){return SPARE},front:function(){return FRONT},frontImg:function(){return IMG.front},shut:shut,away:away,on:function(){return ON&&!!J}};
return {on:function(){return ON&&!!J},update:update,focusIg:focusIg,mail:mail,sheet:sheet3,lite:lite,mark:function(){if(ON&&J)label()}}})();
