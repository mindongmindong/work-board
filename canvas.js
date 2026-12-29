/* The DS canvas shared by the 그래프 and the 사무실: an endless dotted ground (CSS .cvw in graph.css), the zoom bar
   (− · % · + · 화면에 맞추기) top right, the minimap bottom right, drag to move, ctrl/⌘ + wheel or a trackpad pinch to zoom
   around the pointer. Zoom and position are kept in localStorage under `key`, so a reload opens the same view.
   The ground reaches ROOM px past every side of the drawing, so it can always be moved, also when it is small.
   A drag may start anywhere, on a card too: once the pointer has moved a few px it moves the ground and the click
   that ends it is swallowed; a press without moving stays a click (opens the card). Two-finger scroll and the wheel
   move the ground (the browser's own scrolling).
   BoardCanvas({cv, zs, bar, mm, key, parts, skip}) → {paint, fit, zoom, show}
     fit(keep, anim) · show(el, anim): the whole drawing, or one block of it, in view; anim glides there (0.6 s)
     cv: the scrolling ground · zs: the drawing (scaled with a transform) · bar / mm: zoom bar and minimap elements
     parts: selector of the blocks the minimap draws · skip: selector a drag never starts on (text fields)
     home (optional): the element a first visit centres on, fitted but not under 75%; without it the first visit fits
   Call paint() after the drawing changes; the first paint without a saved view fits the drawing. */
(function(){
var MIN=.3,MAX=2,ROOM=1200,MOVE=4;
function read(key,legacy){try{var v=JSON.parse(localStorage.getItem(key)||"null");if(v&&typeof v==="object"&&+v.z)return v}catch(e){}
  var z=legacy&&+localStorage.getItem(legacy);return z?{z:z}:null}
window.BoardCanvas=function(o){var CV=o.cv,ZS=o.zs,MM=o.mm,PCT=o.bar.querySelector("[data-z='1']"),saved=read(o.key,o.legacy),Z=saved?+saved.z:1,first=true,T=0;
  function clamp(z){return Math.max(MIN,Math.min(MAX,Math.round(z*100)/100))}
  // the view's top left corner in the drawing's own units
  function at(){return {x:(CV.scrollLeft-ROOM)/Z,y:(CV.scrollTop-ROOM)/Z}}
  function go(x,y){CV.scrollLeft=ROOM+x*Z;CV.scrollTop=ROOM+y*Z}
  function save(){clearTimeout(T);T=setTimeout(function(){var a=at();saved={z:Z,dx:Math.round(a.x),dy:Math.round(a.y)};try{localStorage.setItem(o.key,JSON.stringify(saved))}catch(e){}},150)}
  function apply(){ZS.style.transform=Z===1?"":"scale("+Z+")";ZS.style.margin="";
    var w=ZS.offsetWidth,h=ZS.offsetHeight;ZS.style.margin=ROOM+"px "+(w*Z-w+ROOM)+"px "+(h*Z-h+ROOM)+"px "+ROOM+"px";
    if(PCT)PCT.textContent=Math.round(Z*100)+"%";mini()}
  // zoom keeping the point (cx, cy) of the ground's box where it is; no point = the middle of the view
  function zoomTo(z,cx,cy){z=clamp(z);if(z===Z)return;if(cx==null){cx=CV.clientWidth/2;cy=CV.clientHeight/2}
    var a=at(),x=a.x+cx/Z,y=a.y+cy/Z;Z=z;apply();go(x-cx/Z,y-cy/Z);save()}
  // the whole drawing in view: centred across, centred down when it fits, else from its top
  function fit(keep,anim){var w=ZS.offsetWidth,h=ZS.offsetHeight;if(!w||!h)return;var cw=CV.clientWidth,ch=CV.clientHeight,z=clamp(Math.min(1,(cw-16)/w,(ch-16)/h));
    glide(z,(w*z-cw)/2/z,(h*z<ch?(h*z-ch)/2:-8)/z,anim,keep!==false)}
  // one block (an opened igloo) in view: fitted but not under 60 % (smaller, the cards' text goes), centred across,
  // centred down when it fits, else from its top
  function show(el,anim){var R=ZS.getBoundingClientRect(),r=el.getBoundingClientRect();if(!r.width)return;var cw=CV.clientWidth,ch=CV.clientHeight,
      bx=(r.left-R.left)/Z,by=(r.top-R.top)/Z,bw=r.width/Z,bh=r.height/Z,z=clamp(Math.max(.6,Math.min(1,(cw-48)/bw,(ch-112)/bh)));
    // 72 px at the top leaves the 「전체 보기」 bar clear of the room
    glide(z,bx+bw/2-cw/z/2,bh*z>ch-112?by-72/z:by+bh/2-(ch+40)/z/2,anim,true)}
  // move the view to zoom z with its top left at (x, y) in drawing units; anim eases there, else at once
  var GL=0;
  function glide(z,x,y,anim,keep){var a=at(),z0=Z,id=++GL;
    if(!anim){Z=z;apply();go(x,y);if(keep)save();return}
    var t0=0;requestAnimationFrame(function f(t){if(id!==GL)return;t0=t0||t;var q=Math.min(1,(t-t0)/600),e=1-Math.pow(1-q,3);
      Z=z0+(z-z0)*e;apply();go(a.x+(x-a.x)*e,a.y+(y-a.y)*e);if(q<1)requestAnimationFrame(f);else if(keep)save()})}
  function mini(){if(!MM)return;var w=ZS.offsetWidth,h=ZS.offsetHeight;if(!w||!h)return;var s=Math.min(144/w,104/h),ox=8,oy=8,R=ZS.getBoundingClientRect(),out="";
    [].forEach.call(ZS.querySelectorAll(o.parts),function(e){var r=e.getBoundingClientRect();if(!r.width)return;
      out+='<span style="left:'+(ox+(r.left-R.left)/Z*s)+'px;top:'+(oy+(r.top-R.top)/Z*s)+'px;width:'+Math.max(2,r.width/Z*s)+'px;height:'+Math.max(2,r.height/Z*s)+'px"></span>'});
    var a=at(),x0=Math.max(0,a.x),y0=Math.max(0,a.y),x1=Math.min(w,a.x+CV.clientWidth/Z),y1=Math.min(h,a.y+CV.clientHeight/Z);
    if(x1>x0&&y1>y0)out+='<b style="left:'+(ox+x0*s)+'px;top:'+(oy+y0*s)+'px;width:'+(x1-x0)*s+'px;height:'+(y1-y0)*s+'px"></b>';MM.innerHTML=out;MM.dataset.s=s;
    // everything is already on screen: the map says nothing and would cover a desk
    var V=CV.getBoundingClientRect(),all=[].every.call(ZS.querySelectorAll(o.parts),function(e){var r=e.getBoundingClientRect();
      return !r.width||(r.left>=V.left-1&&r.top>=V.top-1&&r.right<=V.right+1&&r.bottom<=V.bottom+1)});
    MM.style.visibility=all?"hidden":""}
  // first paint: the saved view (a zoom saved alone opens at the drawing's top left), none = fit; later: stay put
  function paint(){var a;
    if(first){first=false;if(!saved){if(!o.home){fit(false);return}
        // no saved view and a home: the whole drawing when that stays readable (75% or more), else 75%;
        // the home element in the middle across, the drawing's top at the top
        var h=ZS.querySelector(o.home),w=ZS.offsetWidth,hh=ZS.offsetHeight;Z=clamp(Math.max(.75,Math.min(1,(CV.clientWidth-16)/w,(CV.clientHeight-16)/hh)));apply();
        if(h){var r=h.getBoundingClientRect(),R=ZS.getBoundingClientRect();go((r.left-R.left+r.width/2)/Z-CV.clientWidth/Z/2,-24/Z)}return}
      a=saved.dx!=null?{x:saved.dx,y:saved.dy}:saved.x!=null?{x:saved.x/Z,y:saved.y/Z}:{x:-16,y:-16}}
    else a=at();
    apply();go(a.x,a.y)}
  o.bar.addEventListener("click",function(e){var b=e.target.closest("[data-z]");if(!b)return;var z=b.dataset.z;
    if(z==="fit")fit();else zoomTo(z==="1"?1:Z+(z==="+"?.1:-.1))});
  CV.addEventListener("scroll",function(){mini();save()});
  if(MM)MM.addEventListener("click",function(e){var r=MM.getBoundingClientRect(),s=+MM.dataset.s||1;
    go((e.clientX-r.left-8)/s-CV.clientWidth/Z/2,(e.clientY-r.top-8)/s-CV.clientHeight/Z/2);save()});
  // a trackpad pinch arrives as a wheel with ctrlKey; a plain wheel or two-finger swipe scrolls (moves) the ground
  CV.addEventListener("wheel",function(e){if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();var r=CV.getBoundingClientRect();
    zoomTo(Z*Math.exp(-Math.max(-60,Math.min(60,e.deltaY))*.005),e.clientX-r.left,e.clientY-r.top)},{passive:false});
  var p=null,dragged=false;
  CV.addEventListener("pointerdown",function(e){if(e.button!==0||e.pointerType==="touch"||(o.skip&&e.target.closest(o.skip)))return;
    p={x:e.clientX,y:e.clientY,l:CV.scrollLeft,t:CV.scrollTop,id:e.pointerId,on:false};dragged=false});
  CV.addEventListener("pointermove",function(e){if(!p||e.pointerId!==p.id)return;var dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(!p.on){if(Math.abs(dx)<MOVE&&Math.abs(dy)<MOVE)return;p.on=true;dragged=true;CV.classList.add("pan");try{CV.setPointerCapture(e.pointerId)}catch(x){}}
    CV.scrollLeft=p.l-dx;CV.scrollTop=p.t-dy});
  function end(){if(p&&p.on)CV.classList.remove("pan");p=null}
  CV.addEventListener("pointerup",end);CV.addEventListener("pointercancel",end);CV.addEventListener("lostpointercapture",end);
  // the click that ends a drag opens nothing
  CV.addEventListener("click",function(e){if(dragged){dragged=false;e.preventDefault();e.stopPropagation()}},true);
  CV.addEventListener("dragstart",function(e){e.preventDefault()});
  return {paint:paint,fit:fit,show:show,zoom:function(){return Z}}};
})();
