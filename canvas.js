/* The inAX canvas shared by the 그래프 and the 사무실: an endless dotted ground (CSS .cvw in graph.css), the zoom bar
   (− · % · + · 화면에 맞추기) top right, the minimap bottom right, drag to move, ctrl/⌘ + wheel or a trackpad pinch to zoom
   around the pointer. Zoom and position are kept in localStorage under `key`, so a reload opens the same view.
   BoardCanvas({cv, zs, bar, mm, key, parts, skip}) → {paint, fit, zoom}
     cv: the scrolling ground · zs: the drawing (scaled with a transform) · bar / mm: zoom bar and minimap elements
     parts: selector of the blocks the minimap draws · skip: selector a drag must not start on (cards, buttons)
   Call paint() after the drawing changes; the first paint without a saved view fits the drawing. */
(function(){
var MIN=.3,MAX=2;
function read(key,legacy){try{var v=JSON.parse(localStorage.getItem(key)||"null");if(v&&typeof v==="object"&&+v.z)return v}catch(e){}
  var z=legacy&&+localStorage.getItem(legacy);return z?{z:z}:null}
window.BoardCanvas=function(o){var CV=o.cv,ZS=o.zs,MM=o.mm,PCT=o.bar.querySelector("[data-z='1']"),saved=read(o.key,o.legacy),Z=saved?+saved.z:1,first=true,T=0;
  function clamp(z){return Math.max(MIN,Math.min(MAX,Math.round(z*100)/100))}
  function save(){clearTimeout(T);T=setTimeout(function(){saved={z:Z,x:Math.round(CV.scrollLeft),y:Math.round(CV.scrollTop)};try{localStorage.setItem(o.key,JSON.stringify(saved))}catch(e){}},150)}
  function apply(){ZS.style.transform=Z===1?"":"scale("+Z+")";ZS.style.marginRight=ZS.style.marginBottom="";
    var w=ZS.offsetWidth,h=ZS.offsetHeight;ZS.style.marginRight=(w*Z-w)+"px";ZS.style.marginBottom=(h*Z-h)+"px";
    if(PCT)PCT.textContent=Math.round(Z*100)+"%";mini()}
  // zoom keeping the point (cx, cy) of the ground's box where it is; no point = the middle of the view
  function zoomTo(z,cx,cy){z=clamp(z);if(z===Z)return;if(cx==null){cx=CV.clientWidth/2;cy=CV.clientHeight/2}
    var x=(CV.scrollLeft+cx)/Z,y=(CV.scrollTop+cy)/Z;Z=z;apply();CV.scrollLeft=x*Z-cx;CV.scrollTop=y*Z-cy;save()}
  function fit(keep){var w=ZS.offsetWidth,h=ZS.offsetHeight;if(!w||!h)return;Z=clamp(Math.min(1,(CV.clientWidth-16)/w,(CV.clientHeight-16)/h));apply();
    // centred when the drawing is smaller than the view
    CV.scrollTo(Math.max(0,(w*Z-CV.clientWidth)/2),0);if(keep!==false)save()}
  function mini(){if(!MM)return;var w=ZS.offsetWidth,h=ZS.offsetHeight;if(!w||!h)return;var s=Math.min(144/w,104/h),ox=8,oy=8,R=ZS.getBoundingClientRect(),out="";
    [].forEach.call(ZS.querySelectorAll(o.parts),function(e){var r=e.getBoundingClientRect();if(!r.width)return;
      out+='<span style="left:'+(ox+(r.left-R.left)/Z*s)+'px;top:'+(oy+(r.top-R.top)/Z*s)+'px;width:'+Math.max(2,r.width/Z*s)+'px;height:'+Math.max(2,r.height/Z*s)+'px"></span>'});
    var vw=Math.min(w,CV.clientWidth/Z),vh=Math.min(h,CV.clientHeight/Z);
    out+='<b style="left:'+(ox+CV.scrollLeft/Z*s)+'px;top:'+(oy+CV.scrollTop/Z*s)+'px;width:'+vw*s+'px;height:'+vh*s+'px"></b>';MM.innerHTML=out;MM.dataset.s=s}
  function paint(){var x=CV.scrollLeft,y=CV.scrollTop;
    if(first){first=false;if(!saved){fit(false);return}apply();if(saved.x!=null){x=saved.x;y=saved.y}}else apply();
    CV.scrollLeft=x;CV.scrollTop=y}
  o.bar.addEventListener("click",function(e){var b=e.target.closest("[data-z]");if(!b)return;var z=b.dataset.z;
    if(z==="fit")fit();else zoomTo(z==="1"?1:Z+(z==="+"?.1:-.1))});
  CV.addEventListener("scroll",function(){mini();save()});
  if(MM)MM.addEventListener("click",function(e){var r=MM.getBoundingClientRect(),s=+MM.dataset.s||1;
    CV.scrollTo({left:((e.clientX-r.left-8)/s)*Z-CV.clientWidth/2,top:((e.clientY-r.top-8)/s)*Z-CV.clientHeight/2})});
  // a trackpad pinch arrives as a wheel with ctrlKey; a plain wheel or two-finger swipe scrolls (moves) the ground
  CV.addEventListener("wheel",function(e){if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();var r=CV.getBoundingClientRect();
    zoomTo(Z*Math.exp(-Math.max(-60,Math.min(60,e.deltaY))*.005),e.clientX-r.left,e.clientY-r.top)},{passive:false});
  var p=null;CV.addEventListener("pointerdown",function(e){if(e.button!==0||(o.skip&&e.target.closest(o.skip)))return;
    p={x:e.clientX,y:e.clientY,l:CV.scrollLeft,t:CV.scrollTop};CV.classList.add("pan");CV.setPointerCapture(e.pointerId)});
  CV.addEventListener("pointermove",function(e){if(p){CV.scrollLeft=p.l-(e.clientX-p.x);CV.scrollTop=p.t-(e.clientY-p.y)}});
  CV.addEventListener("pointerup",function(){p=null;CV.classList.remove("pan")});
  CV.addEventListener("pointercancel",function(){p=null;CV.classList.remove("pan")});
  return {paint:paint,fit:fit,zoom:function(){return Z}}};
})();
