/* 사무실 「3D」: where each desk's work will be merged, and what has piled up on the way to a deploy.
   Reads live.json "git" (BoardOffice.live().git): {groups:[{branch,name}], desks:{<name>:{folder,branch,dest|base|none,pr,commits,check}},
   shelf:{<group branch>:[{pr,title,who,src,at}]}}. Draws three things over the room picture of office3d.js:
   1. 깔개: the light blue rug under each desk takes the colour of the place its work goes to. Only the rug's own pixels change
      (found once on the day picture), so desks, chairs and penguins stay on top.
   2. 유리 상자: the desks of one branch stand in one low glass box (open behind the chairs, where people walk), its name on a
      plate on the glass where nothing covers it.
   3. 책상 카드: more rows under the 2D seat's words (folder, branch, target, commits, check).
   4. 선반: one bay per group, one box per merge; a merge is carried there from the desk. */
var Branch3D=(function(){
var O=window.BoardOffice;if(!O)return null;
var I=null,G=null,SIG="",ART="3d/art/",PAL=[150,25,335,265,50,185],
  // rug cells in room metres: four rows of three desks, and the two spare rugs (two desks each)
  ROWS=[[4.1,6.3],[6.9,9.1],[9.7,11.9],[12.5,14.7]],COLS=[[0.15,3.0],[3.0,5.8],[5.8,8.25]],SROWS=[[2.95,5.05],[5.75,7.85]],SCOLS=[[9.35,11.7],[11.7,13.9]],
  CELLS=[],SHELF=null;
ROWS.forEach(function(r){COLS.forEach(function(c){CELLS.push({x:c,y:r})})});SROWS.forEach(function(r){SCOLS.forEach(function(c){CELLS.push({x:c,y:r,spare:true})})});
var esc=function(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
function el(tag,cls,box){var e=document.createElement(tag);if(cls)e.className=cls;if(box)box.appendChild(e);return e}
function on(){I=window.Office3DIn;G=(O.live()||{}).git||null;return !!(I&&I.on()&&G)}

/* ---------- groups ---------- */
function tail(b){var p=String(b||"").split("/");return p[p.length-1]||b}
function same(g,b){return g.branch===b||/\/$/.test(g.branch)&&String(b||"").indexOf(g.branch)===0}
function groups(){var out=(G.groups||[]).map(function(g){return {branch:g.branch,name:g.shelf||g.name||tail(g.branch),next:g.next||""}});
  Object.keys(G.desks||{}).forEach(function(k){var d=G.desks[k],t=d.dest||d.base;if(t&&!out.some(function(g){return same(g,t)}))out.push({branch:t,name:tail(t),auto:true})});
  out.forEach(function(g,i){g.i=i;g.hue=PAL[i%PAL.length]});return out}
var GS=[];
function info(f){return f&&G&&G.desks?G.desks[f.name]||null:null}
// where someone's work goes: {g, sure} · null when it goes nowhere (a mock-up, an investigation) or is not known
function target(f){var d=info(f);if(!d||d.none)return null;var t=d.dest||d.base,g=GS.filter(function(x){return same(x,t)})[0];return g?{g:g,sure:!!d.dest,d:d}:null}

/* ---------- seats: the ones going to the same place sit together ---------- */
var ORDER={};
// more of them than desks: the people first and the card desks after them (office3d.js cardDesk), so no one working is left in the list
function order(folk,n){var over=folk.length>n,list=folk.map(function(f,i){var t=target(f);return {id:f.id,k:t?t.g.i:99,i:i,c:over&&f.card?1:0}});list.sort(function(a,b){return a.c-b.c||a.k-b.k||a.i-b.i});ORDER={};list.forEach(function(x,i){ORDER[x.id]=i})}
var NEAR={"빈자리 13":1,"빈자리 14":1};
function free(seats){seats.forEach(function(s){if(NEAR[s.name])s.lean="왼쪽"});return seats.filter(function(s){return !NEAR[s.name]}).concat(seats.filter(function(s){return NEAR[s.name]}))}
function deskFor(id,folk,seats){if(!on())return undefined;GS=groups();order(folk,seats.length);var i=ORDER[id];return i==null?undefined:free(seats)[i]||null}

/* ---------- 1. rugs ---------- */
var CV=null,LAB=null,DAY={},MASK=null,BUSY=0,FLOORC=null;
function load(src){return new Promise(function(ok,no){var i=new Image();i.onload=function(){ok(i)};i.onerror=no;i.src=src})}
function pics(tier,time){var k=tier+time;if(!DAY[k])DAY[k]=load(ART+"room-"+time+tier+".webp");return DAY[k]}
function seatPic(n,time,tier){var k="s"+n+time+tier;if(!DAY[k])DAY[k]=load(ART+"seat"+n+"-"+time+tier+".webp");return DAY[k]}
// room metres ↔ picture pixels (K pixels a frame metre)
function aff(K){var o=I.at(0,0,0),a=I.at(1,0,0),b=I.at(0,1,0);return {K:K,a:(a[0]-o[0])*K,b:(b[0]-o[0])*K,c:o[0]*K,d:(a[1]-o[1])*K,e:(b[1]-o[1])*K,f:o[1]*K}}
function inv(A){var det=A.a*A.e-A.b*A.d;return function(u,v){var x=u-A.c,y=v-A.f;return [(A.e*x-A.b*y)/det,(-A.d*x+A.a*y)/det]}}
function hsl(r,g,b){r/=255;g/=255;b/=255;var M=Math.max(r,g,b),m=Math.min(r,g,b),l=(M+m)/2,h=0,s=0,d=M-m;if(d){s=l>.5?d/(2-M-m):d/(M+m);h=M===r?(g-b)/d+(g<b?6:0):M===g?(b-r)/d+2:(r-g)/d+4;h*=60}return [h,s,l]}
function rgb(h,s,l){var c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs(h/60%2-1)),m=l-c/2,v=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];return [(v[0]+m)*255,(v[1]+m)*255,(v[2]+m)*255]}
function isRug(r,g,b){var q=hsl(r,g,b);return q[0]>=195&&q[0]<=228&&q[1]>.2&&q[2]>.5&&q[2]<.9}
function isWood(r,g,b){var q=hsl(r,g,b);return q[0]>=28&&q[0]<=50&&q[1]>.3&&q[2]>.55&&q[2]<.86}
function cellAt(x,y){for(var i=0;i<CELLS.length;i++){var c=CELLS[i];if(x>=c.x[0]&&x<c.x[1]&&y>=c.y[0]&&y<c.y[1])return i}return -1}
function seatCell(s){return cellAt(s.p[0],s.p[1])}
// which group each rug cell shows: its desk's owner (on the sofa or not), or nothing
function cellGroups(){var m={},seats=I.seats(),folk=I.folk();folk.forEach(function(f){var fs=free(seats),i=ORDER[f.id];if(i==null||!fs[i])return;var c=seatCell(fs[i]),t=target(f);if(c>=0)m[c]=t?{h:t.g.hue,sure:t.sure,g:t.g,name:f.name}:null});return m}
// a spare desk is a picture of its own over the room: it goes into the copy before the rug is found and coloured
function spares(){return I.seats().filter(function(s){return s.spare&&s.who})}
function room(img){if(!on())return;var t=I.time(),tier=I.tier(),job=++BUSY,sp=spares();
  Promise.all([pics(tier,"day"),Promise.resolve(img)].concat(sp.map(function(s){var n=/\d+/.exec(s.name)[0];return Promise.all([seatPic(n,"day",tier),seatPic(n,t,tier),n])}))).then(function(x){if(job!==BUSY)return;draw(x[0],x[1],x.slice(2))},function(){})}
var LAST=null;
// the room picture covers WIDE (frame metres; it reaches past the frame), so its pixel 0,0 is WIDE.x,WIDE.y
function draw(day,cur,sp){LAST=[day,cur,sp];var R=I.WIDE||{x:0,y:0,w:I.FRAME.w},K=day.naturalWidth/R.w,A=aff(K);A.c-=R.x*K;A.f-=R.y*K;var back=inv(A),xs=[],ys=[];
  CELLS.forEach(function(c){[[c.x[0],c.y[0]],[c.x[1],c.y[0]],[c.x[0],c.y[1]],[c.x[1],c.y[1]]].forEach(function(p){xs.push(A.a*p[0]+A.b*p[1]+A.c);ys.push(A.d*p[0]+A.e*p[1]+A.f)})});
  var x0=Math.floor(Math.min.apply(null,xs)),y0=Math.floor(Math.min.apply(null,ys)),w=Math.ceil(Math.max.apply(null,xs))-x0,h=Math.ceil(Math.max.apply(null,ys))-y0;
  function copy(base){var c=document.createElement("canvas");c.width=w;c.height=h;var g=c.getContext("2d");g.drawImage(base,-x0,-y0);return c}
  var cd=copy(day),cc=copy(cur),SP=I.spare()||{};
  sp.forEach(function(s){var b=SP[s[2]];if(!b)return;var F=I.FRAME,r=[(b[0]*F.w-R.x)*K-x0,(b[1]*F.h-R.y)*K-y0,b[2]*F.w*K,b[3]*F.h*K];cd.getContext("2d").drawImage(s[0],r[0],r[1],r[2],r[3]);cc.getContext("2d").drawImage(s[1],r[0],r[1],r[2],r[3])});
  var D=cd.getContext("2d").getImageData(0,0,w,h).data,C=cc.getContext("2d").getImageData(0,0,w,h),Cd=C.data,out=new ImageData(w,h),Q=out.data,cg=cellGroups(),fl=floorRef(D,back,x0,y0,w);
  for(var v=0;v<h;v++)for(var u=0;u<w;u++){var k=(v*w+u)*4,r=D[k],g=D[k+1],b=D[k+2];if(!isRug(r,g,b))continue;var p=back(u+x0+.5,v+y0+.5),ci=cellAt(p[0],p[1]);if(ci<0)continue;
    var cl=CELLS[ci],m=cg[ci],gap=edge(ci,cl,p,cg),tr,tg,tb;
    if(gap){var L=hsl(r,g,b)[2]/.85;tr=fl[0]*L;tg=fl[1]*L;tb=fl[2]*L}
    else if(m){var q=hsl(r,g,b),n=rgb(m.h,Math.min(.75,q[1]*1.05),q[2]),a=1;tr=r+(n[0]-r)*a;tg=g+(n[1]-g)*a;tb=b+(n[2]-b)*a}
    else continue;
    Q[k]=Math.min(255,Cd[k]*tr/Math.max(1,r));Q[k+1]=Math.min(255,Cd[k+1]*tg/Math.max(1,g));Q[k+2]=Math.min(255,Cd[k+2]*tb/Math.max(1,b));Q[k+3]=255}
  if(!CV){CV=el("canvas","b3rug");CV.setAttribute("aria-hidden","true")}var B=I.BASE;if(CV.parentNode!==B||CV.nextSibling&&!CV.nextSibling.classList.contains("b3shelf"))B.appendChild(CV);
  CV.width=w;CV.height=h;CV.getContext("2d").putImageData(out,0,0);var F=I.FRAME;CV.style.cssText="left:"+((x0/K+R.x)/F.w*100)+"%;top:"+((y0/K+R.y)/F.h*100)+"%;width:"+(w/K/F.w*100)+"%;height:"+(h/K/F.h*100)+"%"}
// the floor's own colour in the day picture, next to the rugs
function floorRef(D,back,x0,y0,w){var n=0,s=[0,0,0];for(var k=0;k<D.length;k+=4*7){if(!isWood(D[k],D[k+1],D[k+2]))continue;s[0]+=D[k];s[1]+=D[k+1];s[2]+=D[k+2];n++}return n?[s[0]/n,s[1]/n,s[2]/n]:[232,208,168]}
// a strip of floor between two neighbours of a row that go to different places, so each group is a rug of its own
var GAP=.09;
function edge(ci,c,p,cg){var me=cg[ci]||null,key=function(m){return m?m.g.branch:""};
  for(var j=0;j<CELLS.length;j++){if(j===ci)continue;var o=CELLS[j];if(o.y[0]!==c.y[0])continue;var x=o.x[1]===c.x[0]?c.x[0]:o.x[0]===c.x[1]?c.x[1]:null;if(x==null)continue;
    if(Math.abs(p[0]-x)<GAP&&key(cg[j]||null)!==key(me))return true}return false}
// the name cards over the room, in frame metres
function tagRects(){var W=I.W.getBoundingClientRect(),k=I.FRAME.w/W.width,out=[];
  // only those who sit still: someone walking is somewhere else a moment later
  var moving=Object.keys(I.P).map(function(id){return I.P[id]}).filter(function(q){return q&&(q.walk||q.back||!q.spot)});
  [].forEach.call(I.TAGS.children,function(b){if(b.hidden||!b.offsetWidth||b.classList.contains("b3tag")||moving.some(function(q){return q.tag===b}))return;var r=b.getBoundingClientRect();out.push({l:(r.left-W.left)*k,r:(r.right-W.left)*k,t:(r.top-W.top)*k,b:(r.bottom-W.top)*k,w:6})});
  // and the penguins themselves (the middle of their square)
  Object.keys(I.P).forEach(function(id){var q=I.P[id];if(!q||!q.el||moving.indexOf(q)>=0)return;var r=q.el.getBoundingClientRect(),cw=r.width;out.push({l:(r.left+cw*.25-W.left)*k,r:(r.right-cw*.25-W.left)*k,t:(r.top+cw*.15-W.top)*k,b:(r.bottom-cw*.1-W.top)*k,w:2})});return out}
function FONT(){return "700 0.3px "+getComputedStyle(document.body).fontFamily}

/* ---------- 유리 상자: the desks of one branch inside one low glass box, its name on a plate on the glass ---------- */
var WALLS=[],PLATES=[],WH=1.0,GT=.02;
// each desk's rug, and a little of the aisle in front of it when the desk in front is not of the same branch.
// Behind the chairs the box stays open: that is the aisle people walk along (to the shelf, the sofa), so no glass crosses it.
function boxes(){var cg=cellGroups(),out={};
  CELLS.forEach(function(c,i){var m=cg[i];if(!m)return;var k=m.g.branch,dn=null;
    CELLS.forEach(function(o,j){if(!!o.spare!==!!c.spare||o.x[0]!==c.x[0])return;if(o.y[0]>=c.y[1]&&o.y[0]-c.y[1]<1)dn=j});
    var open=dn!=null&&cg[dn]&&cg[dn].g.branch===k;(out[k]=out[k]||{g:m.g,r:[]}).r.push([c.x[0],c.y[0],c.x[1],open?c.y[1]:c.y[1]+.12,open])});
  return out}
function cut(parts,a,b){var o=[];parts.forEach(function(p){if(b<=p[0]||a>=p[1]){o.push(p);return}if(a>p[0])o.push([p[0],a]);if(b<p[1])o.push([b,p[1]])});return o}
// the glass of a box: both sides and the front of its rugs, but where two of its rugs touch. out = which way the outside lies
function outline(rs){var es=[],res=[];rs.forEach(function(r){es.push({d:"y",at:r[0],a:r[1],b:r[3],out:-1},{d:"y",at:r[2],a:r[1],b:r[3],out:1});if(!r[4])es.push({d:"x",at:r[3],a:r[0],b:r[2],out:1})});
  es.forEach(function(e){var parts=[[e.a,e.b]];es.forEach(function(o){if(o!==e&&o.d===e.d&&o.out===-e.out&&Math.abs(o.at-e.at)<1e-6)parts=cut(parts,o.a,o.b)});
    parts.forEach(function(p){if(p[1]-p[0]>.02)res.push({d:e.d,at:e.at,a:p[0],b:p[1],out:e.out})})});return res}
// every pane once: two boxes side by side share the glass between them
function segs(B){var out=[];Object.keys(B).forEach(function(k){outline(B[k].r).forEach(function(e){var parts=[[e.a,e.b]];
    out.forEach(function(o){if(o.d===e.d&&Math.abs(o.at-e.at)<1e-6)parts=cut(parts,o.a,o.b)});parts.forEach(function(p){if(p[1]-p[0]>.02)out.push({d:e.d,at:e.at,a:p[0],b:p[1]})})})});return out}
function walls(){WALLS.forEach(function(c){c.remove()});WALLS=[];if(!on())return;var B=boxes();
  // cut into short pieces, each in its own place among the penguins (the nearer the camera, the higher)
  segs(B).forEach(function(sg){var n=Math.max(1,Math.ceil((sg.b-sg.a)/.45)),st=(sg.b-sg.a)/n;for(var i=0;i<n;i++)wall(sg,sg.a+i*st,sg.a+(i+1)*st,i===0,i===n-1)});
  plates(B)}
// desks in front of a pane hide it where they stand over it
function inFront(sg,st){return sg.d==="y"?st.p[0]-.75>=sg.at-.01:st.p[1]-1.25>=sg.at-.01}
function cutFront(g,sg,fx0,fy0,K){var FR=I.front(),FI=I.frontImg();if(!FI||!FI.ok)return;I.seats().forEach(function(st){var f=FR[st.name];if(!f||st.spare&&!st.who||!inFront(sg,st))return;
  g.globalCompositeOperation="destination-out";g.drawImage(FI,f.sx,f.sy,f.sw,f.sh,(f.x-fx0)*K,(f.y-fy0)*K,f.w*K,f.h*K);g.globalCompositeOperation="source-over"})}

/* the name plate: on the glass the camera sees, where no name card, penguin or desk in front covers it */
var PT=.96,PB=.52;
function plateAt(e,a,w){var f=e.at+GT/2+.004;return e.d==="x"?{o:[a,f],u:[1,0]}:{o:[f,a+w],u:[0,-1]}}
function plateQuad(c){var o=c.p.o,u=c.p.u,w=c.w,pb=PT-(PT-PB)*c.sc;return [I.at(o[0],o[1],PT),I.at(o[0]+u[0]*w,o[1]+u[1]*w,PT),I.at(o[0]+u[0]*w,o[1]+u[1]*w,pb),I.at(o[0],o[1],pb)]}
function plates(B){PLATES.forEach(function(c){c.remove()});PLATES=[];var tags=tagRects(),done=[],all={},FR=I.front(),meas=document.createElement("canvas").getContext("2d");meas.font=FONT();
  Object.keys(B).forEach(function(k){all[k]=outline(B[k].r)});
  Object.keys(B).forEach(function(k){var g=B[k].g,tw0=meas.measureText(g.name).width,long=Math.max.apply(null,all[k].map(function(e){return e.b-e.a})),
      // a name longer than the box's longest side is set smaller, down to 60%
      sc=Math.max(.6,Math.min(1,(long-.62)/tw0)),tw=tw0*sc,pw=tw+.5*sc,best=null;
    all[k].forEach(function(e){if(e.b-e.a<pw+.1)return;
      var shared=Object.keys(all).some(function(o){return o!==k&&all[o].some(function(f){return f.d===e.d&&Math.abs(f.at-e.at)<1e-6&&f.a<e.b&&f.b>e.a})}),
        // outside on the box's front and right; seen through the box on its back and left; never inside the next box
        bonus=e.out>0?(shared?-.5:.12):-.12,
        front=I.seats().filter(function(st){var f=FR[st.name];return f&&!(st.spare&&!st.who)&&inFront(e,st)}).map(function(st){var f=FR[st.name];return {l:f.x,r:f.x+f.w,t:f.y,b:f.y+f.h}});
      for(var a=e.a+.06;a+pw<=e.b-.06+1e-6;a+=.1){var c={e:e,w:pw,sc:sc,p:plateAt(e,a,pw)};c.q=plateQuad(c);c.s=plateFree(c.q,tags.concat(front),done)+bonus;if(!best||c.s>best.s)best=c}});
    if(best){done.push(best.q);plate(best,g,tw)}})}
function plateFree(q,rects,done){var ok=0,all=0,m=.08;for(var i=0;i<=8;i++)for(var j=0;j<=4;j++){var s=i/8,t=j/4,top=[q[0][0]+(q[1][0]-q[0][0])*s,q[0][1]+(q[1][1]-q[0][1])*s],bot=[q[3][0]+(q[2][0]-q[3][0])*s,q[3][1]+(q[2][1]-q[3][1])*s],x=top[0]+(bot[0]-top[0])*t,y=top[1]+(bot[1]-top[1])*t,f=true;all++;
    for(var r=0;r<rects.length&&f;r++){var R=rects[r];if(x>=R.l-m&&x<=R.r+m&&y>=R.t-m&&y<=R.b+m)f=false}for(var d=0;d<done.length&&f;d++)if(inside(done[d],x,y))f=false;if(f)ok++}return ok/all}
function plate(c,gr,tw){var F=I.FRAME,K=144,q=c.q,xs=q.map(function(p){return p[0]}),ys=q.map(function(p){return p[1]}),fx0=Math.min.apply(null,xs)-.05,fy0=Math.min.apply(null,ys)-.05,fx1=Math.max.apply(null,xs)+.05,fy1=Math.max.apply(null,ys)+.05,
    o=c.p.o,u=c.p.u,mx=o[0]+u[0]*c.w/2,my=o[1]+u[1]*c.w/2;
  var cv=el("canvas","b3wall b3plate",I.PEOPLE);cv.setAttribute("aria-hidden","true");cv.width=Math.round((fx1-fx0)*K);cv.height=Math.round((fy1-fy0)*K);
  cv.style.cssText="left:"+(fx0/F.w*100)+"%;top:"+(fy0/F.h*100)+"%;width:"+((fx1-fx0)/F.w*100)+"%;height:"+((fy1-fy0)/F.h*100)+"%;z-index:"+(Math.round((mx+my)*100)+2);
  var g=cv.getContext("2d"),P=function(x,y,z){var p=I.at(x,y,z);return [(p[0]-fx0)*K,(p[1]-fy0)*K]},p0=P(o[0],o[1],PT),pu=P(o[0]+u[0],o[1]+u[1],PT),pv=P(o[0],o[1],PT-1),night=/night|dusk/.test(I.time()),h=gr.hue;
  // plate units are metres: u along the glass (the way the name reads), v down
  g.setTransform(pu[0]-p0[0],pu[1]-p0[1],pv[0]-p0[0],pv[1]-p0[1],p0[0],p0[1]);g.scale(c.sc,c.sc);var H=PT-PB,r=.04,W=c.w/c.sc;
  g.beginPath();g.moveTo(r,0);g.lineTo(W-r,0);g.quadraticCurveTo(W,0,W,r);g.lineTo(W,H-r);g.quadraticCurveTo(W,H,W-r,H);g.lineTo(r,H);g.quadraticCurveTo(0,H,0,H-r);g.lineTo(0,r);g.quadraticCurveTo(0,0,r,0);g.closePath();
  g.fillStyle="hsl("+h+",28%,"+(night?82:95)+"%)";g.fill();g.lineWidth=.014;g.strokeStyle="hsl("+h+",30%,58%)";g.stroke();
  g.beginPath();g.arc(.2,H/2,.065,0,Math.PI*2);g.fillStyle="hsl("+h+",50%,50%)";g.fill();
  g.font=FONT();g.textBaseline="middle";g.textAlign="left";g.fillStyle="hsl("+h+",45%,22%)";g.fillText(gr.name,.34,H/2+.015);
  g.setTransform(1,0,0,1,0,0);cutFront(g,c.e,fx0,fy0,K);PLATES.push(cv)}
// one piece of glass like the 사장 방's: a thin pale frame and clear glass
function wall(sg,a0,a1,first,last){var F=I.FRAME,K=144,t=GT/2,b=sg.d==="y"?[sg.at-t,a0,0,sg.at+t,a1,WH]:[a0,sg.at-t,0,a1,sg.at+t,WH],
    ps=[[b[0],b[1],0],[b[3],b[1],0],[b[0],b[4],0],[b[3],b[4],0],[b[0],b[1],WH],[b[3],b[1],WH],[b[0],b[4],WH],[b[3],b[4],WH]].map(function(q){return I.at(q[0],q[1],q[2])}),
    fx0=Math.min.apply(null,ps.map(function(p){return p[0]}))-.05,fy0=Math.min.apply(null,ps.map(function(p){return p[1]}))-.05,fx1=Math.max.apply(null,ps.map(function(p){return p[0]}))+.05,fy1=Math.max.apply(null,ps.map(function(p){return p[1]}))+.08;
  var c=el("canvas","b3wall",I.PEOPLE);c.setAttribute("aria-hidden","true");c.width=Math.round((fx1-fx0)*K);c.height=Math.round((fy1-fy0)*K);
  c.style.cssText="left:"+(fx0/F.w*100)+"%;top:"+(fy0/F.h*100)+"%;width:"+((fx1-fx0)/F.w*100)+"%;height:"+((fy1-fy0)/F.h*100)+"%;z-index:"+Math.round(((b[0]+b[3])/2+(b[1]+b[4])/2)*100);
  var g=c.getContext("2d"),P=function(x,y,z){var p=I.at(x,y,z);return [(p[0]-fx0)*K,(p[1]-fy0)*K]},night=/night|dusk/.test(I.time()),k=night?.78:1,
    col=function(v,al){return "rgba("+v.map(function(x){return Math.round(x*k)}).join(",")+","+al+")"},FRM=col([170,204,216],.95),GL=col([186,222,234],.34),LIT=col([236,248,252],.7);
  // the face toward the camera, the frame on top and at the floor, a post at each end
  var face=sg.d==="y"?[[b[3],b[1],0],[b[3],b[4],0],[b[3],b[4],WH],[b[3],b[1],WH]]:[[b[0],b[4],0],[b[3],b[4],0],[b[3],b[4],WH],[b[0],b[4],WH]];
  poly(g,P,face,GL);
  var line=function(p,q,wd,cl){var u=P(p[0],p[1],p[2]),v=P(q[0],q[1],q[2]);g.beginPath();g.moveTo(u[0],u[1]);g.lineTo(v[0],v[1]);g.strokeStyle=cl;g.lineWidth=wd;g.lineCap="round";g.stroke()};
  line(face[3],face[2],K*.06,FRM);line(face[3],face[2],K*.02,LIT);line(face[0],face[1],K*.03,col([150,186,200],.7));
  if(first)line(face[0],face[3],K*.045,FRM);if(last)line(face[1],face[2],K*.045,FRM);
  // desks and chairs in front of it stay in front
  cutFront(g,sg,fx0,fy0,K);
  WALLS.push(c)}

/* ---------- 3. shelf ---------- */
// in front of the server and the wall beside it: one bay a group, toward a deploy from left to right; boxes stand on three boards, the rest is counted on the name
var SH={x:[9.5,13.85],y:[2.0,2.42],h:.98},BOX={w:.27,d:.3,h:.21};
function shelfGroups(){var gs=GS.filter(function(g){return !g.auto||(G.shelf&&G.shelf[g.branch]&&G.shelf[g.branch].length)});return gs.filter(function(g){return g.auto}).concat(gs.filter(function(g){return !g.auto}))}
function shelf(){var s=SH,gs=shelfGroups(),n=gs.length||1,bw=(s.x[1]-s.x[0])/n,tiers=3,th=(s.h-.06)/tiers;
  return {s:s,gs:gs,bw:bw,th:th,tiers:tiers,bays:gs.map(function(g,i){var x0=s.x[0]+i*bw,per=Math.max(1,Math.floor((bw-.1)/(BOX.w+.04))),list=((G.shelf&&G.shelf[g.branch])||[]).filter(function(x){return !HIDE[bk(x)]}),have={};list.forEach(function(x){have[x.pr]=1});(PEND[g.branch]||[]).forEach(function(x){if(!have[x.pr])list.unshift(x)});
    return {g:g,i:i,x0:x0,x1:x0+bw,per:per,cap:per*tiers,list:list}})}}
// boxes carried in before the next fetch lists them
var SC=null,STAG={},HOT=null,DROP=null,PEND={},HIDE={},SEEN=null;
function bk(x){return x.pr?"#"+x.pr:x.at+"|"+x.title}
function shade(hex,k){var n=parseInt(hex.slice(1),16);return "rgb("+[n>>16,n>>8&255,n&255].map(function(v){return Math.min(255,Math.round(v*k))}).join(",")+")"}
function poly(g,P,ps,fill,line){g.beginPath();ps.forEach(function(q,i){var p=P(q[0],q[1],q[2]);if(i)g.lineTo(p[0],p[1]);else g.moveTo(p[0],p[1])});g.closePath();g.fillStyle=fill;g.fill();if(line){g.strokeStyle=line;g.lineWidth=1;g.stroke()}}
// a box seen from the camera: its top, its +y side (left) and +x side (right)
function cube(g,P,b,col,k){var x0=b[0],y0=b[1],z0=b[2],x1=b[3],y1=b[4],z1=b[5];k=k||{};
  poly(g,P,[[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]],k.left||shade(col,.93),k.line);
  poly(g,P,[[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1]],k.right||shade(col,.8),k.line);
  poly(g,P,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],k.top||shade(col,1.04),k.line)}
var WT="#c9a674",WF="#b8915e",WR="#93704a",BT="#e8cb98",BF="#dcb882",BR="#b79161";
function hex(v){return "#"+v.map(function(x){return ("0"+Math.round(Math.max(0,Math.min(255,x))).toString(16)).slice(-2)}).join("")}
function boxAt(L,j){var t=Math.floor(j/L.per),c=j%L.per,gap=(L.x1-L.x0-.06-L.per*BOX.w)/(L.per+1),x=L.x0+.03+gap+c*(BOX.w+gap),s=SHELF.s,z=.05+t*SHELF.th+.025,y=s.y[1]-.03-BOX.d;return [x,y,z,x+BOX.w,y+BOX.d,z+BOX.h]}
function drawShelf(){if(!on())return;GS=groups();SHELF=shelf();var F=I.FRAME,S=SHELF,s=S.s,ps=[],K=72*2;
  [[s.x[0],s.y[0],0],[s.x[1],s.y[0],0],[s.x[0],s.y[1],0],[s.x[1],s.y[1],0],[s.x[0],s.y[0],s.h+.5],[s.x[1],s.y[0],s.h+.5]].forEach(function(q){ps.push(I.at(q[0],q[1],q[2]))});
  var fx0=Math.min.apply(null,ps.map(function(p){return p[0]}))-.3,fy0=Math.min.apply(null,ps.map(function(p){return p[1]}))-.2,fx1=Math.max.apply(null,ps.map(function(p){return p[0]}))+.3,fy1=Math.max.apply(null,ps.map(function(p){return p[1]}))+.25;
  if(!SC){SC=el("canvas","b3shelf",I.PEOPLE);SC.setAttribute("aria-hidden","true")}
  var W=Math.round((fx1-fx0)*K),H=Math.round((fy1-fy0)*K);if(SC.width!==W||SC.height!==H){SC.width=W;SC.height=H}
  SC.style.cssText="left:"+(fx0/F.w*100)+"%;top:"+(fy0/F.h*100)+"%;width:"+((fx1-fx0)/F.w*100)+"%;height:"+((fy1-fy0)/F.h*100)+"%;z-index:"+Math.round((s.x[0]+s.y[0])*100+40);
  SHELF.f=[fx0,fy0,K];var g=SC.getContext("2d"),P=function(x,y,z){var p=I.at(x,y,z);return [(p[0]-fx0)*K,(p[1]-fy0)*K]};g.clearRect(0,0,W,H);
  var night=I.time()==="night"||I.time()==="dusk",dim=night?.78:1,c=function(hex,k){return shade(hex,(k||1)*dim)};
  // soft contact shadow on the floor
  g.save();g.filter="blur("+(K*.06)+"px)";poly(g,P,[[s.x[0]-.04,s.y[0]-.02,0],[s.x[1]+.12,s.y[0]-.02,0],[s.x[1]+.12,s.y[1]+.16,0],[s.x[0]-.04,s.y[1]+.16,0]],"rgba(70,50,30,.28)");g.restore();
  var x0=s.x[0],x1=s.x[1],y0=s.y[0],y1=s.y[1],T=.03,BK=.025,top=s.h-.04;
  function tint(h,sat,l,k){return shade(hex(rgb(h,sat,l)),(k||1)*dim)}
  // the back, each bay's inside in its group's colour (darker toward each board above), boards and boxes
  cube(g,P,[x0,y0,0,x1,y0+BK,s.h],c(WF),{left:c(WF,.8),right:c(WR),top:c(WT)});
  S.bays.forEach(function(L){var gx0=L.x0+T/2,gx1=L.x1-T/2,h=L.g.hue;
    for(var t=0;t<S.tiers;t++){var z=.05+t*S.th,zt=t===S.tiers-1?top:z+S.th;
      poly(g,P,[[gx0,y0+BK,z],[gx1,y0+BK,z],[gx1,y0+BK,zt],[gx0,y0+BK,zt]],tint(h,.34,.8));
      var a=P(gx0,y0+BK,zt),b2=P(gx0,y0+BK,zt-.16),gr=g.createLinearGradient(a[0],a[1],b2[0],b2[1]);gr.addColorStop(0,"rgba(50,35,20,.34)");gr.addColorStop(1,"rgba(50,35,20,0)");
      poly(g,P,[[gx0,y0+BK,zt-.16],[gx1,y0+BK,zt-.16],[gx1,y0+BK,zt],[gx0,y0+BK,zt]],gr);
      cube(g,P,[gx0,y0+BK,z,gx1,y1,z+.025],c(WT),{left:c(WF,1.06),top:tint(h,.3,.86)})}
    var n=Math.min(L.list.length,L.cap)-(DROP&&DROP.bay===L.i?1:0);for(var j=0;j<n;j++)crate(g,P,boxAt(L,j),c,HOT&&HOT.bay===L.i&&HOT.j===j);
    if(DROP&&DROP.bay===L.i&&DROP.t<1){var b=boxAt(L,Math.min(L.list.length,L.cap)-1),u=DROP.t,zz=(1-u)*(1-u)*.45;crate(g,P,[b[0],b[1],b[2]+zz,b[3],b[4],b[5]+zz],c,false)}});
  // the sides and dividers, then the top
  S.bays.forEach(function(L,i){var a=i?L.x0-T/2:x0;cube(g,P,[a,y0,0,a+T,y1,top],c(WT),{left:c(WF),right:c(WR),top:c(WT)})});
  cube(g,P,[x1-T,y0,0,x1,y1,top],c(WT),{left:c(WF),right:c(WR),top:c(WT)});
  cube(g,P,[x0-.01,y0,top,x1+.01,y1+.01,s.h],c(WT),{left:c(WF),right:c(WR),top:c(WT)});
  // a thin line where the top meets the front
  poly(g,P,[[x0-.01,y1+.01,s.h-.004],[x1+.01,y1+.01,s.h-.004],[x1+.01,y1+.01,s.h],[x0-.01,y1+.01,s.h]],"rgba(255,245,225,.55)");
  var FR=I.front(),FI=I.frontImg(),cutN=["빈자리 13","빈자리 14"];
  if(FI&&FI.ok)cutN.forEach(function(n){var f=FR[n],st=I.seats().filter(function(x){return x.name===n})[0];if(!f||st&&st.spare&&!st.who)return;g.globalCompositeOperation="destination-out";g.drawImage(FI,f.sx,f.sy,f.sw,f.sh,(f.x-fx0)*K,(f.y-fy0)*K,f.w*K,f.h*K);g.globalCompositeOperation="source-over"});
  tags()}
function crate(g,P,b,c,hot){var k=hot?1.1:1;cube(g,P,b,c(BT,k),{left:c(BF,k),right:c(BR,k),top:c(BT,k),line:"rgba(110,78,40,.28)"});
  var mx=(b[0]+b[3])/2;poly(g,P,[[mx-.022,b[1],b[5]],[mx+.022,b[1],b[5]],[mx+.022,b[4],b[5]],[mx-.022,b[4],b[5]]],"rgba(255,250,240,.5)");
  poly(g,P,[[mx-.022,b[4],b[5]],[mx+.022,b[4],b[5]],[mx+.022,b[4],b[5]-.06],[mx-.022,b[4],b[5]-.06]],"rgba(255,250,240,.45)");
  if(hot){g.save();g.lineWidth=2.5;g.strokeStyle="rgba(37,99,235,.9)";var q=[P(b[0],b[4],b[2]),P(b[3],b[4],b[2]),P(b[3],b[1],b[2]),P(b[3],b[1],b[5]),P(b[0],b[1],b[5]),P(b[0],b[4],b[5])];g.beginPath();q.forEach(function(p,i){if(i)g.lineTo(p[0],p[1]);else g.moveTo(p[0],p[1])});g.closePath();g.stroke();g.restore()}}
// names over the bays: the group and how many wait in it
function tags(){var T=I.TAGS,S=SHELF,s=S.s;Object.keys(STAG).forEach(function(k){if(!S.bays.some(function(L){return L.g.branch===k})){STAG[k].remove();delete STAG[k]}});
  S.bays.forEach(function(L,i){var b=STAG[L.g.branch];if(!b){b=STAG[L.g.branch]=el("button","t3 sys b3tag",T);b.type="button";b.dataset.bay=L.i}b.dataset.bay=L.i;
    var col=rgb(L.g.hue,.5,.6).map(Math.round),h='<span class="n"><i style="background:rgb('+col.join(",")+')"></i><b>'+esc(L.g.name)+'</b>'+'<span class="c">'+L.list.length+'</span></span>';
    if(b._h!==h){b._h=h;b.innerHTML=h}b.setAttribute("aria-label",L.g.name+" 선반 · 상자 "+L.list.length+"개");
  });
  // the shelf runs down to the right on screen: from the last bay up, each name stands at least its own height over the next
  var k=I.W.getBoundingClientRect().width/I.FRAME.w||1,low=Infinity;
  S.bays.slice().reverse().forEach(function(L){var b=STAG[L.g.branch],p=I.at((L.x0+L.x1)/2,(s.y[0]+s.y[1])/2,s.h+.12),h=(b.getBoundingClientRect().height+4)/k;
    p[1]=Math.min(p[1],low);low=p[1]-h;var q=I.pc(p);b.style.left=q[0];b.style.top=q[1]})}

/* the box under the pointer: hit by its top and two sides */
function hitBox(e){if(!SHELF||!SC)return null;var r=SC.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return null;
  var K=SHELF.f[2],u=(e.clientX-r.left)/r.width*SC.width,v=(e.clientY-r.top)/r.height*SC.height,fx0=SHELF.f[0],fy0=SHELF.f[1],P=function(x,y,z){var p=I.at(x,y,z);return [(p[0]-fx0)*K,(p[1]-fy0)*K]},best=null;
  SHELF.bays.forEach(function(L){var n=Math.min(L.list.length,L.cap);for(var j=0;j<n;j++){var b=boxAt(L,j),q=[P(b[0],b[4],b[2]),P(b[3],b[4],b[2]),P(b[3],b[1],b[2]),P(b[3],b[1],b[5]),P(b[0],b[1],b[5]),P(b[0],b[4],b[5])];if(inside(q,u,v))best={bay:L.i,j:j}}});return best}
function inside(q,x,y){var c=false;for(var i=0,j=q.length-1;i<q.length;j=i++){if((q[i][1]>y)!==(q[j][1]>y)&&x<(q[j][0]-q[i][0])*(y-q[i][1])/(q[j][1]-q[i][1])+q[i][0])c=!c}return c}
// newest first: the box j counts from the bottom left, the list from the newest
function itemOf(L,j){var n=Math.min(L.list.length,L.cap);return L.list[n-1-j]}

/* ---------- 2. the desk card: four rows more ---------- */
function rows(id){var q=I.P[id],f=q&&q.info;if(!f||!G)return "";var d=info(f);if(!d)return "";var t=target(f),pr=d.pr?"#"+(+d.pr):"";
  // where it goes, said as done, asked or not asked yet
  var to=!t?(d.none?"없음 · "+esc(d.none)+" 일":"없음"):esc(t.g.name)+' <span class="b3s">'+(t.sure?(d.merged?"합쳐짐":"합치기 요청 중")+(pr?" "+pr:""):"아직 요청 전")+"</span>";
  var chk=d.check?(/실패/.test(d.check)?'<span class="b3bad">'+esc(d.check)+"</span>":esc(d.check)):'<span class="b3s">'+(t&&t.sure?"없음":"요청 전")+"</span>";
  return '<dl class="b3d"><dt>작업 폴더</dt><dd>'+esc(d.folder)+'</dd><dt>브랜치</dt><dd class="b3m">'+esc(d.branch)+'</dd><dt>합칠 곳</dt><dd>'+to+'</dd><dt>커밋</dt><dd>'+(+d.commits||0)+'개</dd><dt>자동 검사</dt><dd>'+chk+"</dd></dl>"}
function key(id){return rows(id)}
function more(card,id){var h=rows(id);if(!h)return;var t=document.createElement("template");t.innerHTML=h;card.appendChild(t.content)}

/* ---------- the box card and the bay list ---------- */
var BC=null;
function when(s){var d=new Date(s),n=new Date(),hm=("0"+d.getHours()).slice(-2)+":"+("0"+d.getMinutes()).slice(-2);if(d.toDateString()===n.toDateString())return "오늘 "+hm;var y=new Date(n-864e5);if(d.toDateString()===y.toDateString())return "어제 "+hm;return (d.getMonth()+1)+"월 "+d.getDate()+"일 "+hm}
function boxRow(x){return '<div class="b3r"><b>'+esc(x.title||tail(x.src)||"제목 없음")+'</b><span>'+[x.pr?"#"+(+x.pr):"",when(x.at)+" 합침",x.who?x.who+" 팀원":""].filter(Boolean).map(esc).join(" · ")+"</span></div>"}
// the place its boxes go next: the group the settings name, else the next bay
function next(L){var n=L.g.next,g=n&&GS.filter(function(x){return same(x,n)||x.branch===n})[0];if(n)return g?g.name:"";var b=SHELF.bays[SHELF.bays.indexOf(L)+1];return b?b.g.name:""}
function boxCard(L,j){var x=itemOf(L,j);if(!x)return "";return '<div class="b3h"><i style="background:rgb('+rgb(L.g.hue,.5,.6).map(Math.round).join(",")+')"></i>'+esc(L.g.name)+'</div>'+boxRow(x)+(x.src?'<div class="b3m b3src">'+esc(x.src)+"</div>":"")}
// what the boxes wait for, and since when the oldest one
function bayLine(L){var o=L.list[L.list.length-1],n=next(L),p=[n?"다음에 갈 곳 "+n:"",o&&o.at?"가장 오래 기다린 것 "+when(o.at):""].filter(Boolean);return p.length?'<div class="b3sub">'+esc(p.join(" · "))+"</div>":""}
function bayCard(L){return '<div class="b3h"><i style="background:rgb('+rgb(L.g.hue,.5,.6).map(Math.round).join(",")+')"></i>'+esc(L.g.name)+' <span>'+L.list.length+'</span></div>'+bayLine(L)+'<div class="b3list">'+L.list.slice().map(boxRow).join("")+"</div>"}
function openCard(html,near){if(!BC){BC=el("div","o3c b3c",I.ROOT);BC.setAttribute("role","group")}BC.innerHTML=html;BC.hidden=false;
  // under the shelf, so the shelf and its names stay in sight; else above it; else on its left. Never over the zoom bar.
  var v=I.ROOT.getBoundingClientRect(),r=SC.getBoundingClientRect(),zb=document.querySelector(".zb"),z=zb&&zb.offsetWidth?zb.getBoundingClientRect():null,
    top=z?z.bottom-v.top+8:8,list=BC.querySelector(".b3list");if(list)list.style.maxHeight=Math.max(120,Math.min(340,v.height-top-120))+"px";
  var w=BC.offsetWidth,h=BC.offsetHeight,cx=near.x-v.left-w/2,hit=function(x,y){return z&&x<z.right-v.left&&x+w>z.left-v.left&&y<z.bottom-v.top&&y+h>z.top-v.top},
    fit=function(x,y){return x>=8&&y>=8&&x+w<=v.width-8&&y+h<=v.height-8&&!hit(x,y)},cl=function(x){return Math.max(8,Math.min(v.width-w-8,x))},
    tries=[[cl(cx),r.bottom-v.top+8],[cl(cx),r.top-v.top-h-8],[r.left-v.left-w-8,Math.max(top,Math.min(v.height-h-8,r.top-v.top+(r.height-h)/2))]],at=null;
  for(var t=0;t<tries.length&&!at;t++)if(fit(tries[t][0],tries[t][1]))at=tries[t];
  if(!at)at=[Math.max(8,tries[2][0]),Math.max(top,Math.min(v.height-h-8,tries[2][1]))];
  BC.style.left=at[0]+"px";BC.style.top=at[1]+"px"}
function closeCard(){if(BC)BC.hidden=true;if(HOT){HOT=null;drawShelf()}}
function click(e){if(!on())return false;var t=e.target.closest(".b3tag");if(t){var L=SHELF.bays[+t.dataset.bay];if(L){var r=t.getBoundingClientRect();openCard(bayCard(L),{x:r.right,y:r.top+r.height/2});HOT=null;drawShelf();return true}}
  var b=hitBox(e);if(b){HOT=b;drawShelf();openCard(boxCard(SHELF.bays[b.bay],b.j),{x:e.clientX,y:e.clientY});return true}if(BC&&!BC.hidden&&!(BC.contains(e.target)))closeCard();return false}

/* ---------- a merge: the one whose desk it came from carries a box to the shelf ---------- */
function carry(name,box,to){if(!on())return;var f=I.folk().filter(function(x){return x.name===name})[0],q=f&&I.P[f.id],t=f&&target(f),br=to||t&&t.g.branch;if(!q||!br)return;var L=SHELF.bays.filter(function(b){return b.g.branch===br})[0];if(!L)return;
  var tag=STAG[L.g.branch],me=I.TAGS.querySelector('[data-id="'+(window.CSS&&CSS.escape?CSS.escape(f.id):f.id)+'"]');
  var add=function(){delete HIDE[bk(box)];(PEND[L.g.branch]=PEND[L.g.branch]||[]).push(box)},put=function(){add();DROP={bay:L.i,t:0};if(tag){tag.classList.remove("b3pop");void tag.offsetWidth;tag.classList.add("b3pop")}var t0=performance.now();(function f(n){DROP.t=Math.min(1,(n-t0)/260);drawShelf();if(DROP.t<1)requestAnimationFrame(f);else{DROP=null;drawShelf()}})(t0)};
  if(I.RM.matches||!q.spot){add();drawShelf();return}
  var home=q.spot,s=SHELF.s,stop=I.near([(L.x0+L.x1)/2,s.y[1]+.35]);q.busy=true;q.back=true;q.box=true;q.b3col=rgb(L.g.hue,.5,.6).map(Math.round);q.last="";
  // the other names step back while the box goes in, so the one carrying it and the bay it goes to are seen
  if(me)me.classList.add("b3walk");if(tag)tag.classList.add("b3to");I.ROOT.classList.add("b3carry");
  I.go(q,null,function(){setTimeout(function(){q.box=false;q.last="";put();setTimeout(function(){I.ROOT.classList.remove("b3carry");if(me)me.classList.remove("b3walk");if(tag)tag.classList.remove("b3to");I.go(q,home,function(){q.back=false;q.busy=false;I.settle()})},500)},250)},stop)}
// the box held before the belly, like the sheet of an errand
function carried(g,m,q){if(!/s[ew]$/.test(q.ps)&&q.ps!=="stand")return;var d=q.ps==="walkse"?1:q.ps==="walksw"?-1:0;g.save();g.globalCompositeOperation="source-over";g.translate((.85+d*.12)*m,1.0*m);
  var w=.36*m,h=.27*m,k=.12*m;g.fillStyle="#c99f6a";g.beginPath();g.moveTo(-w/2,-h/2);g.lineTo(w/2,-h/2);g.lineTo(w/2+k*.6,-h/2-k*.5);g.lineTo(-w/2+k*.6,-h/2-k*.5);g.closePath();g.fill();
  g.fillStyle="#d8b483";g.fillRect(-w/2,-h/2,w,h);g.strokeStyle="rgba(120,85,45,.45)";g.lineWidth=.008*m;g.strokeRect(-w/2,-h/2,w,h);g.fillStyle=q.b3col?"rgb("+q.b3col.join(",")+")":"rgba(255,248,235,.55)";g.fillRect(-.03*m,-h/2,.06*m,h);g.restore()}

/* ---------- with office3d.js ---------- */
// boxes new since the last fetch: the one whose desk it came from carries it in; the first fetch only counts
function arrived(){var now={},fresh=[];Object.keys(G.shelf||{}).forEach(function(br){(G.shelf[br]||[]).forEach(function(x){var k=br+"|"+bk(x);now[k]=1;if(SEEN&&!SEEN[k])fresh.push([br,x])})});SEEN=now;
  fresh.forEach(function(p){var x=p[1],d=Object.keys(G.desks||{}).filter(function(k){return G.desks[k].branch===x.src})[0];if(d&&I.folk().some(function(f){return f.name===d})){HIDE[bk(x)]=1;setTimeout(function(){carry(d,x,p[0]);if(HIDE[bk(x)]&&!I.ROOT.classList.contains("b3carry")){delete HIDE[bk(x)];drawShelf()}},0)}})}
var SAT={};
function sat(){return I.folk().map(function(f){var q=I.P[f.id];if(q&&!q.back)SAT[f.id]=q.walk||!q.spot?"-":q.spot.name||"?";return SAT[f.id]||"-"}).join()}
function label(){if(!on())return;var sig=JSON.stringify([G,sat(),I.folk().map(function(f){return f.id+":"+(ORDER[f.id])}),I.seats().map(function(s){return s.who?1:0}),I.time(),I.tier()]);
  if(sig!==SIG){SIG=sig;GS=groups();arrived();var img=I.BASE.querySelector(".o3g.on");if(img&&img.complete)room(img);drawShelf();walls()}}
document.addEventListener("keydown",function(e){if(e.key==="Escape"&&BC&&!BC.hidden)closeCard()});
return {on:on,deskFor:deskFor,room:function(i){if(on())room(i)},label:label,key:key,more:more,click:click,carry:carry,carried:carried,redraw:function(){SIG="";label()},pt:function(bay,j){var L=SHELF.bays[bay],b=boxAt(L,j),p=I.at((b[0]+b[3])/2,b[4],(b[2]+b[5])/2),r=I.W.getBoundingClientRect();return [r.left+p[0]/I.FRAME.w*r.width,r.top+p[1]/I.FRAME.h*r.height]}}})();
