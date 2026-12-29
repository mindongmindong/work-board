/* 때리기 · 칭찬하기 (office.js fxRun). The penguin is penguin.js's own: a play only names poses for it, so the face never
   changes. play-fist.webp: the fist coming down, the fist pressed. play-props.webp: hands apart, hands together, heart, dust.
   One clock drives everything: draw(t) sets the whole scene for a moment t, so a play can run slow or stop anywhere.
   Units are the room picture's own, with x 0 moved so the penguin's middle is 110; it stays above the desk plate (y 100).
   The fist and the mittens lie in a second picture on top of the room (.fxtop), over its name plate and marks, cut at the
   card's edge: the fist comes in over that edge. */
(function(){
var NS="http://www.w3.org/2000/svg",XL=110,GROUND=112,UID=0,G=window.BoardPenguin;
var EASE={io:function(x){return x*x*(3-2*x)},in:function(x){return x*x*x},out:function(x){return 1-Math.pow(1-x,3)},lin:function(x){return x},
  back:function(x){var c=1.9;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2)}};
// value of a track at t: [[time, value, ease into it], …]; a value is a number or a pose
function at(k,t){if(t<=k[0][0])return k[0][1];for(var i=1;i<k.length;i++)if(t<k[i][0]){var a=k[i-1],b=k[i],q=EASE[b[2]||"io"]((t-a[0])/(b[0]-a[0]));return typeof a[1]==="object"?G.mix(a[1],b[1],q):a[1]+(b[1]-a[1])*q}return k[k.length-1][1]}
function said(k,t){var v=k[0];for(var i=0;i<k.length;i++)if(t>=k[i][0])v=k[i];return [v[1],v[2]||170]}
function P(o,p){return Object.assign({},o,p)}
function el(n,a,p){var e=document.createElementNS(NS,n);for(var k in a)e.setAttribute(k,a[k]);if(p)p.appendChild(e);return e}
// one cell of a picture sheet, centred on 0,0 (or hung with its line `foot` on 0), cut by a clip path
function cell(p,href,cols,w,h,foot){var g=el("g",{opacity:0},p),x=-w/2,y=foot?-h*foot:-h/2,id="fx"+(++UID),
    c=(el("rect",{x:x,y:y,width:w,height:h},el("clipPath",{id:id},g)),el("g",{"clip-path":"url(#"+id+")"},g)),i=el("image",{href:href,x:x,y:y,width:w*cols,height:h},c),now=0;
  return {g:g,pick:function(a){if(a!==now){now=a;i.setAttribute("x",x-a*w)}},
    put:function(o){var a=o.a==null?1:o.a;g.setAttribute("opacity",a<.01?0:a);if(a>=.01)g.setAttribute("transform","translate("+o.x+" "+o.y+") rotate("+(o.r||0)+") scale("+(o.sx==null?o.s==null?1:o.s:o.sx)+" "+(o.sy==null?o.s==null?1:o.s:o.sy)+")")}}}
var OFF={x:0,y:0,a:0};

/* 때리기: a shadow falls and it stiffens · the fist draws back and drops in two frames · everything stands still, the body
   pressed flat · the head sticks to the fist, stretches and snaps off · one heavy wave runs down the body · no breath, then
   one gulp of air · it grabs the sore spot, flinches at its own touch, presses again softly · bows, rubs, says sorry while
   the fist stays above · back to work, stops once and feels the spot again. BLOW · FREE: the hit, the fist let go. */
var BLOW=620,LIFT=710,FREE=800;
function hitPoses(S,look){
  var hat=look.hat,worn=hat||look.headset,W={y:S.y},pain={lid:1,brow:1,bt:-13,bx:4,by:7},stiff=P(S,{py:-1,hy:3,drop:-5}),
    low={L:[-92,226,-66,226,0],R:[92,226,66,226,0]},grab={L:[-98,152,-38,106,1],R:[98,152,38,106,1]},away={L:[-108,150,-66,92,1],R:[108,150,66,92,1]},
    down=P(P(W,low),P(pain,{y:-1,sx:1.25,sy:.58,hs:.6,ws:hat?.74:.84,dent:1,drop:4})),pull=P(P(W,low),P(pain,{sx:.95,sy:1.06,hs:1.12,ws:1.12,hy:-2})),
    hurt=P(P(W,low),P(pain,{sx:1.03,sy:.92,hs:.93,hy:13,drop:3})),gulp=P(hurt,{sx:1.06,sy:1.04,hs:.97,hy:5,drop:-7,L:[-92,222,-70,232,0],R:[92,222,70,232,0]}),
    sunk=P(hurt,{sx:1.05,sy:.87,hy:15,r:2,hr:4,drop:9}),hold=P(P(sunk,grab),{sy:.89,hy:13}),jerk=P(P(sunk,away),{sy:.91,hy:17,hr:8,x:3,by:9}),press=P(hold,{hr:5,bt:4,by:4}),
    let_=P(press,{lid:.75,bt:14,bx:2,by:1,L:[-100,196,-88,196,0]}),
    rub=P(press,{sy:.95,hy:18,fy:6,py:1,lid:.5,bt:20,bx:1,by:0,r:2.5,hr:5,drop:10,L:[-72,238,-12,209,0]}),
    tired=P(W,{sy:.96,hy:8,fy:2,py:.6,lid:.36,brow:1,bt:17,r:1.5,hr:3,drop:10}),part=P(tired,{R:[100,216,82,204,0]}),feel=P(tired,{lid:.55,by:2,bt:12,hr:5,R:[98,152,42,112,1]}),A=hat?-9:-6;
  return {end:5000,still:3250,
    say:[[0,""],[3020,"죄송합니다…",166],[3900,""]],
    pose:[[0,S],[170,S],[270,stiff,"out"],[BLOW-6,stiff],[BLOW,down,"lin"],[LIFT,down],[FREE,pull,"io"],[FREE+45,hurt,"out"],[1420,hurt],[1590,gulp,"out"],[1640,gulp],[1760,sunk,"in"],[1790,sunk],
      [1900,hold,"in"],[1925,hold],[1975,jerk,"out"],[2070,jerk],[2290,press],[2760,press],[2880,let_,"in"],[3040,rub,"out"],[3800,rub],[3940,part],[4100,tired],[4340,tired],[4420,part,"in"],[4510,feel,"out"],[4600,feel],[4690,part],[5000,S]],
    peek:[[2380,0],[2470,.42,"out"],[2580,.42],[2640,0,"in"]],
    pool:[[2900,0],[3300,1]],tear:[[3340,0],[3760,1,"in"]],wet:[[3900,1],[4150,0]],
    // what it wears slips askew when the fist lets go and stays so
    wr:worn?[[FREE,0],[FREE+110,A-4,"out"],[FREE+210,A+2],[FREE+320,A],[4560,A],[4960,0]]:[[0,0]],wx:hat?[[FREE,0],[FREE+110,-5,"out"],[4560,-5],[4960,0]]:[[0,0]]}}
// a tremble that is never even: three beats that do not meet, louder and softer
function shiver(t){return (Math.sin(t/7.3)+Math.sin(t/11.9+1)*.7+Math.sin(t/4.7+2)*.35)/2*(.45+.55*Math.abs(Math.sin(t/143)*Math.sin(t/61+.6)))}
// how high the crown is in a pose, in the picture's units: the fist rides on it
function crownY(a,look){var y=G.FOOT-131*a.sy+(a.y||0)+(a.hy||0);return 20+(look.hat||look.headset?y-54*a.hs-(look.hat?48:39)*a.ws:y-79*a.hs)*G.K}
/* 칭찬하기: hands clap above, it looks up · leaps twice with its flippers out · rocks from foot to foot · a small bow */
function joyPoses(S){var W={y:S.y},up=P(W,{py:-1,hy:-3,L:[-80,230,-50,232,0],R:[80,230,50,232,0]}),dip=P(up,{sy:.93,hs:.98}),
    crouch=P(W,{sx:1.06,sy:.83,hs:.95,hy:2,L:[-94,214,-88,244,0],R:[94,214,88,244,0]}),fly=P(W,{sx:.97,sy:1.05,L:[-90,172,-95,122,0],R:[90,172,95,122,0],ly:4,ry:4,lr:-16,rr:16}),
    flap=P(fly,{L:[-88,176,-110,184,0],R:[88,176,110,184,0]}),land=P(W,{sx:1.08,sy:.84,hs:.95,L:[-98,190,-112,206,0],R:[98,190,112,206,0]}),
    A=P(W,{r:-5,hr:-4,wr:2,x:-3,L:[-90,176,-98,136,0],R:[90,206,100,196,0],ry:-9}),B=P(W,{r:5,hr:4,wr:-2,x:3,L:[-90,206,-100,196,0],R:[90,176,98,136,0],ly:-9}),bow=P(W,{hy:15,fy:4,lid:.4,py:.5,L:[-74,238,-14,216,0],R:[74,238,14,218,0]});
  return {end:3000,still:1900,say:[[0,""],[900,"신난다!",134],[1700,"고맙습니다!",152],[2800,""]],
    pose:[[0,S],[150,up],[240,up],[265,dip,"lin"],[360,up],[460,up],[485,dip,"lin"],[580,up],[680,up],[705,dip,"lin"],[760,up],[880,crouch],[930,fly,"out"],[1030,flap],[1120,fly],[1220,flap],[1320,fly],[1350,land,"lin"],[1450,crouch],[1510,fly,"out"],[1610,flap],[1700,fly],[1735,land,"lin"],[1840,A],[2000,B],[2160,A],[2320,B],[2480,bow],[2660,bow],[2860,S]],
    lift:[[890,0],[1120,-108,"out"],[1335,0,"in"],[1470,0],[1605,-60,"out"],[1720,0,"in"]]}}
var CLAPS=[250,470,690];

function scene(o){
  var svg=o.svg,base=o.base,stem=o.look,state=o.state,kind=o.kind,seat=svg.closest(".seat"),top=document.createElement("span"),over=el("svg",{viewBox:svg.getAttribute("viewBox"),"aria-hidden":"true"},top);
  var look=G.LOOKS[stem],hit=kind==="hit",S=(hit?hitPoses:joyPoses)(G.seated(stem,state),look),END=S.end,body=svg.querySelector(".hbody"),desk=svg.querySelector(".hdesk"),mon=svg.querySelector(".hmon"),
      m=body.parentNode.transform.baseVal,dx=m&&m.numberOfItems?m.getItem(0).matrix.e:0,mb=mon.getBBox(),mx=mb.x+mb.width/2, // where the penguin sits in this room, the middle of the monitor, the desk's ends
      dr=desk.querySelector("rect"),d0=+dr.getAttribute("x")-dx,dw=+dr.getAttribute("width"),
      id="fx"+(++UID),i,pic=base+"play-props.webp",C=function(p,w){return cell(p,pic,4,w,w)};
  // the second picture lies exactly on the first (the page may be zoomed)
  top.className="fxtop";seat.appendChild(top);
  (function(){var a=seat.getBoundingClientRect(),b=svg.getBoundingClientRect(),k=a.width/seat.offsetWidth||1;
    over.style.cssText="overflow:visible;width:"+b.width/k+"px;height:"+b.height/k+"px;left:"+((b.left-a.left)/k-seat.clientLeft)+"px;top:"+((b.top-a.top)/k-seat.clientTop)+"px"})();
  // the penguin sits behind the desk plate and is cut inside it, so the body never hangs in the air; past the desk's ends nothing shows below its top
  var back=el("g",{"class":"fxb","clip-path":"url(#"+id+")",transform:"translate("+dx+" 0)"}),cut=el("clipPath",{id:id},back);svg.insertBefore(back,desk);
  el("rect",{x:-4,y:-40,width:228,height:140},cut);el("rect",{x:d0+2,y:99,width:dw-4,height:GROUND-99},cut);
  var hold=el("g",{transform:G.SEAT},back),peng=G.build(hold,stem),front=el("g",{"class":"fxf",transform:"translate("+dx+" 0)"},over),
      near=el("g",{"class":"fxf",transform:"translate("+dx+" 0)"}), // on the desk, behind a helper that stands before it
      shade=hit&&el("ellipse",{cx:XL,cy:103,ry:3.2,fill:"#000",opacity:0},el("g",{"clip-path":"url(#"+id+"s)"},near)),bits=[],lines=hit&&el("path",{stroke:"var(--ds-color-text-subtle)","stroke-width":2,"stroke-linecap":"round",fill:"none",opacity:0},near);
  svg.insertBefore(near,mon.nextSibling);
  for(i=0;i<(hit?2:4);i++)bits.push(C(hit?near:front,16));
  var tool=hit?cell(front,base+"play-fist.webp",2,79,105.1,.92):C(front,53.7);if(hit)tool.g.setAttribute("class","fxh");
  var ghost=hit&&cell(front,base+"play-fist.webp",2,79,105.1,.92),topY=hit&&crownY(at(S.pose,BLOW),look)+2;if(hit){front.insertBefore(ghost.g,tool.g);el("rect",{x:-18.2,y:-150,width:35.8,height:55,fill:"#071b40"},tool.g)} // the sleeve goes on up, out of the card
  if(hit)el("rect",{x:d0,y:100,width:dw,height:20,rx:6},el("clipPath",{id:id+"s"},near)); // the shadow lies on the desk alone
  // a leap reaches the name plate: the top of the head is drawn once more over it
  var crown=null;if(!hit){el("rect",{x:-4,y:-40,width:228,height:67},el("clipPath",{id:id+"c"},front));crown=G.build(el("g",{transform:G.SEAT},el("g",{"clip-path":"url(#"+id+"c)"},front)),stem)}
  body.style.opacity=0;
  function draw(t){var a=Object.assign({},at(S.pose,t)),jy=0,jolt=0,hop=0,tilt=0,d;
    if(hit){
      a.tear=at(S.tear,t);a.pool=at(S.pool,t);a.tearo=at(S.wet,t);a.wr=at(S.wr,t);a.wx=at(S.wx,t);a.peek=at(S.peek,t);
      var ride=crownY(a,look)+2; // before the wave: the fist leaves with the stretched head
      // the wave: head first, then the body and belly, last what it wears; gone in 0.35 s
      var wave=function(late){var q=t-FREE-late;return q<0||q>480?0:-Math.sin(q/128*6.283)*Math.exp(-q/105)};
      if(t>FREE&&t<FREE+560){a.hs+=.17*wave(0);d=wave(38);a.sy+=.15*d;a.sx-=.11*d;a.bel=-.12*wave(64);a.drop-=9*wave(50);a.ws=(a.ws||1)+.17*wave(84)}
      // the tremble grows and dies; a last small one with the sorry
      d=at([[1910,0],[2150,1],[2420,.45],[2600,1],[2950,.25],[3200,.45],[3700,0]],t);if(d>0){a.x=(a.x||0)+shiver(t)*3*d;a.hr+=shiver(t+37)*1.1*d}
      if(t>3040&&t<3800){d=Math.sin((t-3040)/760*6.283*2.5)*Math.min(1,(t-3040)/120,(3800-t)/120);a.R=[a.R[0]+3*d,a.R[1],a.R[2]+7*d,a.R[3]-3*d,1]} // rubs the spot
      d=t>4100&&t<4340?Math.min(1,(t-4100)/80,(4340-t)/80)*Math.sin(t/70)*3:0;if(d){a.L=[a.L[0],a.L[1],a.L[2],a.L[3]+d,0];a.R=[a.R[0],a.R[1],a.R[2],a.R[3]-d,0]} // types, then stops
      a.dim=at([[40,0],[480,.32],[BLOW,.28],[1400,.1],[3300,.1],[3700,0]],t);peng.set(a);
      shade.setAttribute("opacity",at([[20,0],[480,.28],[BLOW,.42],[FREE,.3],[1400,.14],[3300,.14],[3700,0]],t));shade.setAttribute("rx",at([[20,20],[BLOW,52],[LIFT,52],[1100,34],[3700,26]],t));
      // the fist: comes in, draws back 0.15 s, drops in 0.04 s, flattens on the head, rides up with it and lets go
      var on=t>=BLOW&&t<FREE,x=at([[FREE,0],[1100,12]],t),y=t<BLOW?at([[300,-16],[430,13,"out"],[470,13],[580,-9],[BLOW,topY,"in"]],t):on?t<LIFT?topY:ride:at([[FREE,crownY(at(S.pose,FREE),look)+2],[FREE+60,-0,"out"],[FREE+260,21],[3350,20],[3800,-16]],t);
      tool.pick(on?1:0);tool.put({x:XL+x,y:y,r:t<BLOW?at([[430,0],[580,-7],[BLOW,0]],t):0,sx:on?at([[BLOW,1.09],[LIFT,1.09],[FREE,.97]],t):1,sy:on?at([[BLOW,.9],[LIFT,.9],[FREE,1.05]],t):1,a:t<300||t>3800?0:1});
      ghost.put(t>=590&&t<BLOW+18?{x:XL,y:t<BLOW?crownY(at(S.pose,t),look)-3:topY-8,sx:.92,sy:1.5,a:t<BLOW?.34:.2}:OFF);
      d=t<BLOW?1:Math.min(1,(t-BLOW)/300);lines.setAttribute("opacity",t<BLOW?0:t<LIFT?.9:.9*(1-d));
      if(t>=BLOW){var o=34+8*EASE.out(d);lines.setAttribute("d",[-1,1].map(function(s){return [[0,-3,8,-6],[2,8,10,8]].map(function(q){return "M"+(XL+s*(o+q[0]))+" "+(topY+q[1])+"L"+(XL+s*(o+q[2]))+" "+(topY+q[3])}).join("")}).join(""))}
      for(i=0;i<2;i++){var side=i?1:-1,q=Math.max(0,Math.min(1,(t-LIFT)/420)),e=EASE.out(q);bits[i].pick(3);bits[i].put(q<=0||q>=1?OFF:{x:XL+side*(40+e*8),y:95-e*4,sx:side*(.7+e*.4),sy:.7+e*.4,a:.8*(1-q*q)})}
      // desk and monitor jump once, the whole picture drops 3.5 px; all of it stands still while the fist rests
      if(t>=BLOW){d=Math.max(0,t-LIFT);jy=3.5*Math.exp(-d/70)*Math.cos(d/75*1.571);jolt=Math.min(3.5,5*Math.exp(-d/110)*Math.cos(d/140*6.283));d+=55;hop=-Math.abs(12*Math.exp(-d/150)*Math.sin(d/230*3.1416));tilt=-6.5*Math.exp(-d/170)*Math.sin(d/230*6.283)}
    }else{
      a.y+=at(S.lift,t);peng.set(a);crown.set(a);
      var shut=CLAPS.some(function(c){return t>=c-10&&t<c+95});
      tool.pick(shut?1:0);tool.put({x:XL,y:(look.hat?32:35)+at([[40,8],[170,0,"back"],[730,0],[860,-8]],t),sx:shut?.94:at([[40,.7],[170,1,"back"]],t),sy:shut?1.05:at([[40,.7],[170,1,"back"]],t),a:at([[40,0],[120,1],[740,1],[850,0]],t)});
      for(i=0;i<4;i++){var s3=i%2?1:-1,v=Math.max(0,Math.min(1,(t-[960,1030,1780,1880][i])/820));bits[i].pick(2);
        bits[i].put(v<=0||v>=1?OFF:{x:XL+s3*(39+i%3)+Math.sin(v*7+i)*2,y:78-EASE.out(v)*(s3<0?25:42),s:[.8,.65,.8,.7][i]*Math.min(1,EASE.back(Math.min(1,v*5))),r:s3*8,a:v>.65?(1-v)/.35:1})}
      d=t-1335;if(d>0){jolt=1.6*Math.exp(-d/110)*Math.cos(d/180*6.283);hop=-Math.abs(2*Math.exp(-d/110)*Math.sin(d/220*6.283))}}
    svg.style.transform=over.style.transform=Math.abs(jy)>.05?"translateY("+jy.toFixed(2)+"px)":"";
    desk.setAttribute("transform","translate(0 "+jolt.toFixed(2)+")");mon.setAttribute("transform","translate(0 "+(jolt+hop).toFixed(2)+") rotate("+tilt.toFixed(2)+" "+mx+" 100)");
    return t>=END?["",""]:said(S.say,t)}
  function end(){back.remove();near.remove();top.remove();body.style.opacity="";svg.style.transform="";desk.removeAttribute("transform");mon.removeAttribute("transform")}
  return {draw:draw,end:end,len:END,still:S.still}}

var ready={};
function load(u){return ready[u]||(ready[u]=new Promise(function(r){var i=new Image();i.onload=function(){(i.decode?i.decode():Promise.resolve()).then(r,r)};i.onerror=function(){delete ready[u];r()};i.src=u}))}
window.BoardPlay={rate:1,
  load:function(base){return Promise.all([load(base+"play-props.webp"),load(base+"play-fist.webp")])},
  // wrap: the seat's .dwrap (the words go there). still: no motion, one picture. hold: draw this moment and stay (for checks)
  run:function(o){var me=this;return me.load(o.base).then(function(){
    var sc=scene(o),say=document.createElement("span"),word="",t0=0,t=0;say.className="fxsay";say.setAttribute("aria-hidden","true");o.wrap.appendChild(say);
    function show(x){var v=sc.draw(x),w=v[0];if(w!==word){word=w;if(w){say.textContent=w;say.style.right="calc(100% - "+v[1]+"px)"}say.classList.toggle("on",!!w)}}
    function done(){sc.end();say.remove()}
    if(o.hold!=null){show(o.hold);return {at:show,done:done,len:sc.len}}
    return new Promise(function(res){
      if(o.still){show(sc.still);setTimeout(function(){done();res()},1800);return}
      show(0);requestAnimationFrame(function f(n){if(t0)t+=Math.min(n-t0,100)*me.rate;t0=n;if(t>=sc.len||!o.svg.isConnected){done();res();return}show(t);requestAnimationFrame(f)})})})}};
})();
