/* The board's one penguin (office.js seats · walk, play.js 때리기 · 칭찬하기).
   One body for everybody: head, torso, belly and feet are fixed outlines; a flipper is the
   same leaf shape bent along a curve. The FACE is one set of numbers (EYE · BEAK) and is never scaled or redrawn: a pose
   may only lower the lids, turn the pupils, tilt the brows, add a tear, or move and lean the face as a whole.
   What a member wears (LOOKS) is drawn here too and hangs on the head or the neck, so a new thing is one entry in WEAR.
   Units: the seat picture's own 240 px square, x 0 = the middle; the desk cuts it at y 240, the feet stand at FOOT. */
window.BoardPenguin=(function(){
var NS="http://www.w3.org/2000/svg",BLACK="#1b1b1a",WHITE="#f5f4f2",FOOT=303,NECK=172,UID=0;
var EYE={dx:24,y:140,r:12.3,ring:4},BEAK={y:154,w:21,h:9.6,fill:"#fba896"};
// right half outlines from the middle of the top to the middle of the bottom: a start, then cubic curves
var HEAD=[[0,93],[30,93,47,110,52.7,140],[54.5,150,56,160,56,168],[56,177,28,181,0,181]],
    TORSO=[[0,128],[40,128,53.6,144,55.35,156],[57.4,170,64.6,190,69.2,206],[72,220,72.5,236,72.5,248],[72.5,282,44,300,0,300]],
    BELLY=[[0,183],[30,183,58.6,207,58.6,242],[58.6,274,34,292,0,292]],
    FEET="M-17 0 C-22 0 -24 -3 -23.5 -6 C-22.5 -11 -16.5 -13.8 -9 -13.5 L12 -11 C19 -10 23 -7.5 23 -4 C23 -1.2 21 0 17 0 Z";
var LOOKS={p1:{scarf:"blue"},p2:{hat:"green"},p3:{scarf:"yellow"},p4:{hat:"pink"},p5:{scarf:"purple"},lead:{headset:"grey"}};
var TONE={blue:"#53b1f1",yellow:"#fabb1b",purple:"#af90f1",green:["#89eeba","#80e3ae"],pink:["#fd82ae","#fa7ba9"],grey:["#6f6f6e","#8b8b8a"]};

function f(n){return Math.round(n*100)/100}
// a smooth closed line through points (Catmull-Rom as cubic curves)
function smooth(p){var n=p.length,g=function(i){return p[(i+n)%n]},s="M"+f(p[0][0])+" "+f(p[0][1]);
  for(var i=0;i<n;i++){var a=g(i-1),b=g(i),c=g(i+1),d=g(i+2);s+="C"+f(b[0]+(c[0]-a[0])/6)+" "+f(b[1]+(c[1]-a[1])/6)+" "+f(c[0]-(d[0]-b[0])/6)+" "+f(c[1]-(d[1]-b[1])/6)+" "+f(c[0])+" "+f(c[1])}
  return s+"Z"}
function whole(h){var s="M"+h[0].join(" "),i,e=h.map(function(c){return c.slice(-2)});for(i=1;i<h.length;i++)s+="C"+h[i].join(" ");
  for(i=h.length-1;i>0;i--){var c=h[i];s+="C"+[-c[2],c[3],-c[0],c[1],-e[i-1][0],e[i-1][1]].join(" ")}return s+"Z"}
var D={head:whole(HEAD),torso:whole(TORSO),belly:whole(BELLY)};
// the flipper: its half width from the shoulder to the tip, laid along shoulder → bend → tip
var LEAF=[8,9.4,11,12.3,13.1,13.3,13.3,13.5,13.9,14,13.2];
function leaf(s,c,t){var l=[],r=[],n=LEAF.length-1,i,q;
  for(i=0;i<=n;i++){q=i/n;var m=1-q,x=m*m*s[0]+2*m*q*c[0]+q*q*t[0],y=m*m*s[1]+2*m*q*c[1]+q*q*t[1],dx=m*(c[0]-s[0])+q*(t[0]-c[0]),dy=m*(c[1]-s[1])+q*(t[1]-c[1]),k=Math.hypot(dx,dy)||1,w=LEAF[i];dx/=k;dy/=k;
    l.push([x-dy*w,y+dx*w]);r.unshift([x+dy*w,y-dx*w]);
    if(i===0)var cap0=[[x-dx*w*.72+dy*w*.7,y-dy*w*.72-dx*w*.7],[x-dx*w,y-dy*w],[x-dx*w*.72-dy*w*.7,y-dy*w*.72+dx*w*.7]];
    if(i===n)var cap1=[[x+dx*w*.72-dy*w*.7,y+dy*w*.72+dx*w*.7],[x+dx*w,y+dy*w],[x+dx*w*.72+dy*w*.7,y+dy*w*.72-dx*w*.7]]}
  return smooth(cap0.concat(l,cap1,r))}

/* things to wear: on "head" (moves with the head, may lag behind it) or "neck". svg(tone) draws it on the bare penguin. */
var WEAR={
  hat:{on:"head",svg:function(c){return '<path d="M-48 128 C-41 104 -22 100 0 100 C22 100 41 104 48 128 Q0 142 -48 128Z" fill="'+BLACK+'"/><path d="M-44 99 C-41 80 -23 69.5 0 69.5 C23 69.5 41 80 44 99 Z" fill="'+c[1]+'"/>'+
    '<path d="M-49.3 129 C-54 118 -53.5 101 -43.5 96 C-30 88 -14 86 0 86 C14 86 30 88 43.5 96 C53.5 101 54 118 49.3 129 C41 113 22 107 0 107 C-22 107 -41 113 -49.3 129 Z" fill="'+c[0]+'" stroke="'+c[0]+'" stroke-width="1.6" stroke-linejoin="round"/>'}},
  scarf:{on:"neck",svg:function(c){return '<path d="M-58.6 169.5 C-63.5 175 -67.6 183.5 -66.4 191.5 C-60 196.5 -38 202.8 0 202.8 C38 202.8 60 196.5 66.4 191.5 C67.6 183.5 63.5 175 58.6 169.5 C42 177.5 20 181 0 181 C-20 181 -42 177.5 -58.6 169.5 Z" fill="'+c+'"/>'}},
  headset:{on:"head",svg:function(c){return '<path d="M-57 128 A57 46.5 0 0 1 57 128" fill="none" stroke="'+c[0]+'" stroke-width="5.4"/>'+
    '<path d="M54 150 C52 162 44 167 30 167.5" fill="none" stroke="'+c[1]+'" stroke-width="3.6" stroke-linecap="round"/><ellipse cx="26" cy="168" rx="7.6" ry="5.4" transform="rotate(-10 26 168)" fill="'+c[1]+'"/>'+
    '<path d="M-49 123 C-60 119 -67 128 -67 140 C-67 152 -60 160 -49 156 Z M49 123 C60 119 67 128 67 140 C67 152 60 160 49 156 Z" fill="'+c[0]+'"/>'}},
  glasses:{on:"face",svg:function(){return '<g fill="none" stroke="#c79a5b" stroke-width="3.4" stroke-linecap="round"><circle cx="-24" cy="140" r="17"/><circle cx="24" cy="140" r="17"/><path d="M-7.2 137.5 Q0 133.5 7.2 137.5 M-41 137 L-52 133.5 M41 137 L52 133.5"/></g>'}}};

function el(n,a,p){var e=document.createElementNS(NS,n);for(var k in a)e.setAttribute(k,a[k]);if(p)p.appendChild(e);return e}
/* the pose at rest. body: x y r (whole penguin), sx sy (torso, from the feet). head: hx hy hr, hs (its own squash), dent (the crown pushed in). bel: the belly spread.
   face: fx fy fr · lid 0..1 · px py -1..1 · brow 0..1 (shown), bt (tilt, + is sad), bx by (drawn to
   the middle, down) · peek (the right lid this much more open) · pool (water standing in the eye) · tear 0..1 (run down). wear: wr wx wy (lag), ws (pressed flat).
   wings: L R = [bend x, bend y, tip x, tip y, on] in rest units, on 1 = the bend and tip follow the head; drop lowers the
   shoulders. feet: lx ly lr rx ry rr. hold: paper · mug · lens. */
var REST={x:0,y:0,r:0,sx:1,sy:1,hx:0,hy:0,hr:0,hs:1,fx:0,fy:0,fr:0,lid:0,px:0,py:0,brow:0,bt:0,tear:0,wr:0,wx:0,wy:0,ws:1,dent:0,bel:0,peek:0,bx:0,by:0,pool:0,drop:0,
  L:[-74,238,-31,221,0],R:[76,236,33,234,0],lx:0,ly:0,lr:0,rx:0,ry:0,rr:0,paper:0,pdx:-20,mug:0,lens:0,tearo:1,dim:0};
var POSE={work:{},rest:{lid:1,mug:1,L:[-74,238,-26,227,0],R:[74,238,28,227,0]},check:{lens:1,L:[-90,250,-42,192,0],R:[80,226,62,254,0]},hand:{L:[-80,226,-62,254,0],R:[72,160,67,112,0]},stand:{L:[-80,226,-74,250,0],R:[80,226,74,250,0]}};
function lookOf(k){return typeof k==="string"?LOOKS[k]||{}:k||{}}
function wearSvg(look,on){return Object.keys(look).map(function(k){var w=WEAR[k];return w&&w.on===on?w.svg(TONE[look[k]]||look[k]):""}).join("")}

// build(parent <g>, look) → {g, set(pose)}; a pose names only what differs from REST
function build(p,look){look=lookOf(look);var id="pg"+(++UID),g=el("g",{"class":"pg"},p),P={},ty=TONE;
  P.t=el("g",{},g);P.t.innerHTML='<path d="'+D.torso+'" fill="'+BLACK+'"/><path d="'+D.belly+'" fill="'+WHITE+'"/>';P.b=P.t.lastChild; // slides down out of sight when the head bows over it
  P.lf=el("path",{d:FEET,fill:"#ffb20f"},g);P.rf=el("path",{d:FEET,fill:"#ffb20f"},g);
  P.paper=el("g",{"class":"pg-paper"},g);P.paper.innerHTML='<rect x="-19" y="-23" width="38" height="46" rx="2.5" fill="#fff" stroke="#c9ced6" stroke-width="1.6"/><path d="M-11 -11H11M-11 -1H11M-11 9H5" stroke="#9aa1ac" stroke-width="3.2" stroke-linecap="round"/>';
  P.mug=el("g",{},g);P.mug.innerHTML='<path d="M17 -8 q11 0 11 8 q0 8 -11 8" fill="none" stroke="#d8cfc4" stroke-width="4"/><path d="M-17 -15 H17 V11 Q17 17 11 17 H-11 Q-17 17 -17 11 Z" fill="#ece4da"/><ellipse cx="0" cy="-15" rx="17" ry="3.4" fill="#8a6a50"/><g class="steam"><path d="M0 -23 q-6 -7 0 -14 q6 -7 0 -14" fill="none" stroke="#b9bcc2" stroke-width="3" stroke-linecap="round"/></g>';
  P.L0=el("path",{"class":"pg-w l",fill:BLACK},g);P.R0=el("path",{"class":"pg-w r",fill:BLACK},g);
  P.n=el("g",{},g);P.n.innerHTML=wearSvg(look,"neck");
  P.h=el("g",{},g);P.hs=el("path",{d:D.head,fill:BLACK},P.h);P.w=el("g",{},P.h);P.w.innerHTML=wearSvg(look,"head");
  P.f=el("g",{"class":"pg-face"},P.h);
  P.f.innerHTML='<defs>'+[-1,1].map(function(s){return '<clipPath id="'+id+(s<0?"l":"r")+'"><circle cx="'+s*EYE.dx+'" cy="'+EYE.y+'" r="'+(EYE.r+.4)+'"/></clipPath>'}).join("")+'</defs>'+
    [-1,1].map(function(s){var x=s*EYE.dx;return '<g clip-path="url(#'+id+(s<0?"l":"r")+')"><circle class="pg-eye" cx="'+x+'" cy="'+EYE.y+'" r="'+EYE.r+'" fill="#fff"/><circle class="pg-pup" cx="'+x+'" cy="'+EYE.y+'" r="'+(EYE.r-EYE.ring)+'" fill="#000"/><rect class="pg-lid" x="'+(x-16)+'" y="'+(EYE.y-EYE.r-28)+'" width="32" height="27" fill="'+BLACK+'"/></g>'+
      '<path class="pg-shut" d="M'+(x-11)+' '+(EYE.y+1.5)+' Q'+x+' '+(EYE.y+6.5)+' '+(x+11)+' '+(EYE.y+1.5)+'" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'+
      '<path class="pg-brow" d="M'+(x-9)+' '+(EYE.y-18.5)+'H'+(x+9)+'" stroke="#d9d9d6" stroke-width="3" stroke-linecap="round"/>'}).join("")+
    '<path class="pg-beak" d="M'+(-BEAK.w/2)+' '+BEAK.y+' C'+(-BEAK.w*.3)+' '+(BEAK.y-BEAK.h*.62)+' '+BEAK.w*.3+' '+(BEAK.y-BEAK.h*.62)+' '+BEAK.w/2+' '+BEAK.y+' C'+BEAK.w*.3+' '+(BEAK.y+BEAK.h*.7)+' '+(-BEAK.w*.3)+' '+(BEAK.y+BEAK.h*.7)+' '+(-BEAK.w/2)+' '+BEAK.y+'Z" fill="'+BEAK.fill+'"/>'+
    '<g class="pg-tear"><path fill="none" stroke="#b7d9ea" stroke-width="2.6" stroke-linecap="round"/><circle r="2.7" fill="#b7d9ea"/></g>'+wearSvg(look,"face");
  P.lens=el("g",{"class":"pg-lens"},g);P.lens.innerHTML='<path d="M-9 17 L-15 37" stroke="#9b9b99" stroke-width="6" stroke-linecap="round"/><circle r="18.5" fill="rgba(255,255,255,.12)" stroke="#a9a9a7" stroke-width="5"/>';
  P.L1=el("path",{"class":"pg-over",fill:BLACK},g);P.R1=el("path",{"class":"pg-over",fill:BLACK},g);
  var q=function(s){return [].slice.call(P.f.querySelectorAll(s))},pup=q(".pg-pup"),lid=q(".pg-lid"),shut=q(".pg-shut"),brow=q(".pg-brow"),tear=P.f.querySelector(".pg-tear"),was={};
  function put(e,k,v){var n=k+(e._k||(e._k=++UID));if(was[n]!==v){was[n]=v;e.setAttribute(k,v)}}
  function T(e,s){put(e,"transform",s)}
  function show(e,on){put(e,"opacity",on>.99?1:on<.01?0:f(on))}
  function set(o){var a={};for(var k in REST)a[k]=o&&o[k]!=null?o[k]:REST[k];
    T(g,"translate("+f(a.x)+" "+f(a.y)+") rotate("+f(a.r)+" 0 "+FOOT+")");
    T(P.lf,"translate("+f(-29+a.lx)+" "+f(FOOT+a.ly)+") rotate("+f(a.lr)+")");T(P.rf,"translate("+f(29+a.rx)+" "+f(FOOT+a.ry)+") rotate("+f(a.rr)+") scale(-1 1)");
    T(P.t,"translate(0 "+FOOT+") scale("+f(a.sx)+" "+f(a.sy)+") translate(0 "+(-FOOT)+")");
    var B=function(x,y){return [x*a.sx,FOOT-(FOOT-y)*a.sy]},N=B(0,NECK),c=Math.cos(a.hr*Math.PI/180),s=Math.sin(a.hr*Math.PI/180),nx=N[0]+a.hx,ny=N[1]+a.hy,wide=1+(1-a.hs)*.6,
        H=function(x,y){x*=wide;y=(y-NECK)*a.hs;return [nx+x*c-y*s,ny+x*s+y*c]};
    T(P.b,"translate(0 242) scale("+f(1+a.bel)+" "+f(1-a.bel)+") translate(0 "+f(Math.max(0,a.hy-9)*6-242)+")");T(P.n,"translate("+f(N[0]+a.hx*.35)+" "+f(N[1]+a.hy*.3)+") rotate("+f(a.hr*.5)+") scale("+f(a.sx)+" 1) translate(0 "+(-NECK)+")");
    T(P.h,"translate("+f(nx)+" "+f(ny)+") rotate("+f(a.hr)+")");
    put(P.hs,"d",a.dent>.01?whole([[0,HEAD[0][1]+12*a.dent],[22,93+12*a.dent,47,102+6*a.dent,52.7,140]].concat(HEAD.slice(2))):D.head);
    T(P.hs,"scale("+f(wide)+" "+f(a.hs)+") translate(0 "+(-NECK)+")");
    // worn on the head: keeps its size, sits on the squashed head's top, turns about the crown when it lags
    T(P.w,"translate("+f(a.wx)+" "+f((118-NECK)*a.hs+a.wy)+") rotate("+f(a.wr)+") scale("+f(wide)+" "+f(a.ws)+") translate(0 -118)");
    T(P.f,"translate("+f(a.fx)+" "+f((EYE.y-NECK)*a.hs-EYE.y+a.fy)+") rotate("+f(a.fr)+" 0 "+EYE.y+")");
    pup.forEach(function(e){T(e,"translate("+f(a.px*3.2)+" "+f(a.py*3.2)+")")});
    [0,1].forEach(function(i){var l=Math.max(0,a.lid-(i?a.peek:0));T(lid[i],"translate(0 "+f(1+l*(EYE.r*2+1))+")");show(shut[i],(l-.8)*5)});
    brow.forEach(function(e,i){show(e,a.brow);T(e,"translate("+f((i?-1:1)*a.bx)+" "+f(a.by)+") rotate("+f((i?1:-1)*a.bt)+" "+(i?1:-1)*EYE.dx+" "+(EYE.y-18.5)+")")});
    show(tear,a.tear>0||a.pool>0?a.tearo:0);if(a.tear>0||a.pool>0){var y0=EYE.y+EYE.r-1,y1=y0+a.tear*19;put(tear.firstChild,"d","M"+(EYE.dx+3)+" "+y0+"V"+f(y1));put(tear.firstChild,"opacity",a.tear>.05?1:0);put(tear.lastChild,"cx",EYE.dx+3);put(tear.lastChild,"cy",f(y1));put(tear.lastChild,"r",f(2.8*Math.max(a.pool,a.tear>0?1:0)))}
    [["L",-1],["R",1]].forEach(function(w){var v=a[w[0]],on=v[4]||0,m=function(x,y){var b=B(x,y),h=H(x,y);return [b[0]+(h[0]-b[0])*on,b[1]+(h[1]-b[1])*on]},S=B(w[1]*45,179+a.drop),d=leaf(S,m(v[0],v[1]),m(v[2],v[3])),over=on>.5;
      put(P[w[0]+"1"],"d",d);show(P[w[0]+"1"],over?1:0);put(P[w[0]+"1"],"fill","#"+[27+on*17,27+on*17,26+on*17].map(function(n){return Math.round(n).toString(16)}).join(""));
      // held to the head: under the head the space between flipper and face is filled, so nothing shines through
      if(over){var C1=m(v[0],v[1]),T1=m(v[2],v[3]);d="M"+[f(S[0]),f(S[1])]+"Q"+[f(C1[0]),f(C1[1]),f(T1[0]),f(T1[1])]+"L"+[f(nx),f(ny-40*a.hs)]+"Z"}
      put(P[w[0]+"0"],"d",d)});
    show(P.paper,a.paper);if(a.paper){var t=B(a.R[2],a.R[3]);T(P.paper,"translate("+f(t[0]+a.pdx)+" "+f(t[1]-4)+") rotate("+f(a.r*-.4)+")")}
    show(P.mug,a.mug);T(P.mug,"translate("+f(N[0]+1)+" 220)");
    show(P.lens,a.lens);var e0=H(-24+a.fx,EYE.y);T(P.lens,"translate("+f(e0[0])+" "+f(e0[1])+")");
    [P.w,P.n,P.t,P.f].forEach(function(e){put(e,"style",a.dim>.01?"filter:brightness("+f(1-a.dim)+")":"")})}
  set({});return {g:g,set:set}}
// a mix of two poses, q 0..1
function mix(a,b,q){var o={};for(var k in REST){var u=a[k]!=null?a[k]:REST[k],v=b[k]!=null?b[k]:REST[k];o[k]=Array.isArray(u)?u.map(function(x,i){return x+(v[i]-x)*q}):u+(v-u)*q}return o}
// hats sit a little lower in the chair, so the cap stays in the picture
function sink(look){return lookOf(look).hat?13:0}
function seated(look,state){return Object.assign({y:sink(look)},POSE[state]||{})}
// pictures as markup (a seat is drawn as a string), made once each: the same picture is the same text, so an unchanged seat stays as it is
var MADE={};
function once(k,make){return MADE[k]||(MADE[k]=make())}
// seated, in the desk's own units, cut inside the desk plate
function svg(look,state){return once(look+"|"+state,function(){var d=document.createElementNS(NS,"g"),id="pc"+(++UID);build(d,look).set(seated(look,state));
  return '<clipPath id="'+id+'"><rect x="0" y="-60" width="220" height="170"/></clipPath><g clip-path="url(#'+id+')"><g class="pg-'+state+'" transform="'+SEAT+'">'+d.innerHTML+'</g></g>'})}
// on its feet, whole, x -120..120 · y 68..308: a helper; out = on its way to the door on the right
function figure(look,out){return once(look+(out?"|out":"|stand"),function(){var d=document.createElementNS(NS,"g");build(d,look).set(out?Object.assign({},POSE.stand,{fx:5,px:.8}):POSE.stand);
  return '<g class="pg-fig">'+d.innerHTML+'</g>'})}
/* one moment of the walk: ph = where in the two steps (0..1), dir 1 right, -1 left. The same front body waddles; the face
   only slides a little to the side it walks to. */
function walk(ph,dir,paper){var q=Math.sin(ph*6.283),q2=Math.sin(ph*6.283-.7),up=Math.max(0,q),dn=Math.max(0,-q);
  return {x:q*3,y:-3*Math.abs(q),r:q*4.5,hr:-q*2.6,wr:-q2*1.6,fx:5*dir,px:.8*dir,ly:-13*up,lr:9*up*dir,ry:-13*dn,rr:9*dn*dir,
    L:[-82,226-q*5,-76,247-q*3,0],R:paper?[78,236,20,226,0]:[82,226+q*5,76,247+q*3,0],paper:paper?1:0}}
var SEAT="translate(110 20) scale(.36667)";
return {EYE:EYE,BEAK:BEAK,LOOKS:LOOKS,WEAR:WEAR,TONE:TONE,POSE:POSE,REST:REST,FOOT:FOOT,SEAT:SEAT,K:.36667,build:build,mix:mix,svg:svg,figure:figure,sink:sink,seated:seated,walk:walk}})();
