/* ambient.js: two things that only make the office feel alive (user, 12-29). Nothing here is data.
   - Orcas: in the 2D view one or two orcas swim in the sea behind the igloos, round an iceberg, now and then a fin or a
     back above the water and a breath, then down again. Pictures: 3d/art/orca2d.webp (Blender, 3d/art/ambient.json);
     the 3D view draws its own on the island's sea (office3d.js). They take no pointer and no screen reader sees them.
   - Santa's house: in the snow beside the lead's igloo (2D, #santa2) and on the island (3D, office3d.js). Pressed, a
     small window opens like a door and the Santa penguin waves. A picture put in by hand at 3d/art/santa-pop.(webp|png|
     jpg|gif) is shown there instead (that file is not tracked: .gitignore). */
var BoardSanta=(function(){
var ART="3d/art/",RM=matchMedia("(prefers-reduced-motion: reduce)"),BOX=null,OPENER=null,EXTS=["webp","png","jpg","gif"];
function make(){BOX=document.createElement("div");BOX.className="santap";BOX.hidden=true;BOX.setAttribute("role","dialog");BOX.setAttribute("aria-label","산타 집");
  BOX.innerHTML='<div class="santap-c"><button type="button" class="santap-x" aria-label="닫기">\u00d7</button><div class="santap-st"><img class="santap-pic" alt="산타" hidden>'+
    '<div class="santap-pg" role="img" aria-label="산타 펭귄이 손을 흔듭니다"></div><span class="santap-dr" aria-hidden="true"><i></i><i></i></span></div><p class="santap-say">메리 크리스마스!</p></div>';
  document.body.appendChild(BOX);BOX.querySelector(".santap-x").addEventListener("click",close)}
// the picture put in by hand: the folder's listing names it, so a missing one is never asked for (no 404 in the console)
function own(){return fetch(ART,{cache:"no-store"}).then(function(r){return r.ok?r.text():""}).then(function(t){for(var i=0;i<EXTS.length;i++)if(t.indexOf('href="santa-pop.'+EXTS[i]+'"')>=0)return ART+"santa-pop."+EXTS[i]+"?t="+Date.now();return ""},function(){return ""})}
function open(btn){if(!BOX)make();OPENER=btn||null;var c=BOX.querySelector(".santap-c"),pic=BOX.querySelector(".santap-pic"),pg=BOX.querySelector(".santap-pg");
  own().then(function(src){pic.hidden=!src;pg.hidden=!!src;BOX.classList.toggle("pic",!!src);if(src)pic.src=src;else pic.removeAttribute("src");
    BOX.hidden=false;var r=btn&&btn.getBoundingClientRect(),cr=c.getBoundingClientRect();
    if(r&&r.width)c.style.transformOrigin=(r.left+r.width/2-cr.left).toFixed(0)+"px "+(r.top+r.height*.7-cr.top).toFixed(0)+"px";
    BOX.classList.remove("in");void c.offsetWidth;if(!RM.matches)BOX.classList.add("in");BOX.querySelector(".santap-x").focus({preventScroll:true});
    document.addEventListener("keydown",key,true);document.addEventListener("pointerdown",away,true)})}
function close(){if(!BOX||BOX.hidden)return;BOX.hidden=true;BOX.classList.remove("in");document.removeEventListener("keydown",key,true);document.removeEventListener("pointerdown",away,true);
  if(OPENER&&document.contains(OPENER))OPENER.focus({preventScroll:true});OPENER=null}
// Esc closes only this window (the office's own Esc, leaving an igloo, waits for the next press)
function key(e){if(e.key==="Escape"){e.stopPropagation();e.preventDefault();close()}}
function away(e){if(!BOX.querySelector(".santap-c").contains(e.target)&&(!OPENER||!OPENER.contains(e.target)))close()}
var b2=document.getElementById("santa2");if(b2)b2.addEventListener("click",function(){if(BOX&&!BOX.hidden&&OPENER===b2)close();else open(b2)});
return {open:open,close:close}})();

(function(){
var SV=document.getElementById("orca2"),CVW=document.querySelector(".ocvw"),RM=matchMedia("(prefers-reduced-motion: reduce)");if(!SV||!CVW)return;
var NS="http://www.w3.org/2000/svg",A=null,FISH=[],RAF=0,LAST=0,T0=0;
function mk(t,at,p){var e=document.createElementNS(NS,t);for(var k in at)e.setAttribute(k,at[k]);if(p)p.appendChild(e);return e}
// the icebergs of the ground picture (art/antarctica/*-ig.svg, the same four in every one), drawn again over an orca
// that swims behind them
var BERGS=[[610,388,1,1],[1130,376,-0.7,0.7],[330,376,0.6,0.6],[1330,404,1.05,1.05]];
function build(){SV.innerHTML='<defs><filter id="o2u" x="-10%" y="-20%" width="120%" height="140%"><feColorMatrix type="matrix" values="0 0 0 0 .04 0 0 0 0 .2 0 0 0 0 .32 0 0 0 .32 0"/><feGaussianBlur stdDeviation="1.4"/></filter>'+
    '<filter id="o2d" x="-10%" y="-20%" width="120%" height="140%"><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 .03 0 0 0 0 .07 0 0 0 .5 0"/><feGaussianBlur stdDeviation="1.4"/></filter><filter id="o2n"><feColorMatrix type="matrix" values=".5 0 0 0 0 0 .56 0 0 0 0 0 .7 0 .02 0 0 0 1 0"/></filter></defs><g class="o2b"></g><g class="o2i"></g><g class="o2f"></g>';
  var gi=SV.querySelector(".o2i");BERGS.forEach(function(b){var g=mk("g",{transform:"translate("+b[0]+" "+b[1]+") scale("+b[2]+" "+b[3]+")"},gi);
    mk("path",{d:"M0 0 L14 -34 L44 -62 L66 -44 L92 -52 L120 -18 L132 0 Z","class":"b1"},g);mk("path",{d:"M66 -44 L92 -52 L120 -18 L132 0 L78 0 L84 -24 Z","class":"b2"},g);mk("path",{d:"M4 3 L128 3 L108 12 L30 12 Z","class":"b3"},g)});
  var O=A.orca2,w=O.w,h=O.h;
  // two orcas in the open sea either side of the igloos: round the small iceberg on the left, and round the one on the
  // right, the other way and later
  FISH=[{cx:250,ax:175,cy:386,ay:12,berg:376,w:.12,ph:.3,k:.9},{cx:1395,ax:220,cy:404,ay:10,berg:404,w:-.1,ph:2.2,k:1}].map(function(f){
    var g=mk("g",{"class":"o2o"});f.g=g;// each picture row in its own clip (the filter and the fading sit on a group around it, so they never undo the clip)
    f.img=["full","surf","fin"].map(function(st,r){var a=mk("g",{},g),s=mk("svg",{viewBox:"0 "+r*h+" "+w+" "+h,width:w,height:h,overflow:"hidden"},a);mk("image",{href:"3d/art/orca2d.webp",width:w,height:h*3},s);return a});
    f.sp=mk("g",{"class":"o2s"},g);f.rp=mk("ellipse",{"class":"o2r",rx:0,ry:0,cx:O.at[0],cy:O.at[1]},g);f.puffs=[];for(var i=0;i<7;i++)f.puffs.push(mk("circle",{r:0},f.sp));f.blow=-9;f.was=0;return f})}
function sm(a,b,x){var t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
// where an orca is at time t (seconds): round its ellipse; up at the two long runs, a breath in the middle of each
function put(f,t){var O=A.orca2,th=f.ph+f.w*t,c=Math.cos(th),s=Math.sin(th),x=f.cx+f.ax*c,y=f.cy+f.ay*s,dx=-f.ax*s*f.w,dir=dx>=0?1:-1,
    dep=(y-(f.cy-f.ay))/(2*f.ay),k=f.k*32/O.pxm*(.82+.18*dep),run=Math.abs(s),up=sm(.5,.8,run),br=sm(.93,.985,run),night=document.documentElement.dataset.theme==="dark";
  f.g.setAttribute("transform","translate("+x.toFixed(1)+" "+y.toFixed(1)+") scale("+(dir*k).toFixed(4)+" "+k.toFixed(4)+") rotate("+(Math.sin(t*1.7+f.ph)*1.6).toFixed(2)+" "+O.at[0]+" "+O.at[1]+") translate("+(-O.at[0])+" "+(-O.at[1])+")");
  f.img[0].setAttribute("opacity",(.9-.4*up).toFixed(2));f.img[1].setAttribute("opacity",br.toFixed(2));f.img[2].setAttribute("opacity",(up*(1-br)).toFixed(2));
  var fl=night?"url(#o2n)":"";f.img[0].setAttribute("filter",night?"url(#o2d)":"url(#o2u)");f.img[1].setAttribute("filter",fl);f.img[2].setAttribute("filter",fl);
  var par=y<f.berg?SV.querySelector(".o2b"):SV.querySelector(".o2f");if(f.g.parentNode!==par)par.appendChild(f.g);
  if(br>.6&&f.was<=.6)f.blow=t;f.was=br;var bt=t-f.blow,bp=O.blow;
  f.puffs.forEach(function(p,i){var q=bt/1.6-i*.06;if(q<0||q>1){p.setAttribute("r",0);return}var a=(i/6-.5)*1.4;p.setAttribute("cx",(bp[0]+Math.sin(a)*q*26).toFixed(1));p.setAttribute("cy",(bp[1]-q*(70-Math.abs(a)*16)).toFixed(1));p.setAttribute("r",(3+q*7).toFixed(1));p.setAttribute("opacity",((1-q)*.85).toFixed(2))});
  var rq=bt/2.2;if(rq>=0&&rq<1){f.rp.setAttribute("rx",(22+rq*80).toFixed(1));f.rp.setAttribute("ry",((22+rq*80)*.16).toFixed(1));f.rp.setAttribute("opacity",((1-rq)*.7).toFixed(2))}else f.rp.setAttribute("rx",0)}
function live(){return !CVW.classList.contains("on3d")&&!document.hidden&&!RM.matches&&SV.clientWidth>0}
function frame(now){RAF=0;if(!live())return;RAF=requestAnimationFrame(frame);if(now-LAST<33)return;LAST=now;var t=(now-T0)/1000;FISH.forEach(function(f){put(f,t)})}
function go(){if(!A)return;if(RM.matches){FISH.forEach(function(f,i){put(f,i?40:13)});return}if(!RAF&&live())RAF=requestAnimationFrame(frame)}
fetch("3d/art/ambient.json").then(function(r){return r.json()}).then(function(j){A=j;build();T0=performance.now();go();
  var h=document.getElementById("santa2"),H=A.house2;if(h&&H){var sm_=h.querySelector(".santa2-s");sm_.style.left=(H.chim[0]/H.w*100).toFixed(1)+"%";sm_.style.top=(H.chim[1]/H.h*100).toFixed(1)+"%"}},function(){});
document.addEventListener("visibilitychange",go);RM.addEventListener("change",go);new MutationObserver(go).observe(CVW,{attributes:true,attributeFilter:["class"]});
})();
