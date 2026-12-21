/* The board's tooltip, in the inAX DS Tooltip look (packages/ui primitives/tooltip.tsx, tone "inverse"): dark inverse
   fill, inverse text, 13px, radius 8, a small arrow, 300ms delay, above the element (below when there is no room).
   Any element with a title gets it: the title moves to data-tip on first hover so the browser's own grey box never
   shows, and titles added later work the same way. Not for frames (an iframe's title names the frame for screen
   readers, and the pointer inside it never comes back to this page) nor when the title only repeats the visible text.
   Shown on hover and on keyboard focus (focus-visible) only; any press, scroll, wheel, drag, leaving the window or
   switching tabs hides it at once. */
(function(){
  var css=document.createElement("style");
  css.textContent=".ds-tip{position:fixed;z-index:1000;max-width:240px;width:max-content;padding:8px 12px;border-radius:var(--ds-shape-radius-100,8px);"+
    "background:var(--ds-color-bg-inverse,#030712);color:var(--ds-color-text-inverse,#f9fafb);font:500 13px/18px var(--ds-font-sans,inherit);"+
    "word-break:keep-all;overflow-wrap:anywhere;white-space:pre-line;pointer-events:none;opacity:0;transition:opacity var(--ds-motion-duration-fast,150ms)}"+
    ".ds-tip.on{opacity:1}.ds-tip i{position:absolute;left:var(--ax,50%);width:8px;height:8px;margin-left:-4px;background:inherit;transform:rotate(45deg)}"+
    ".ds-tip[data-dir=top] i{bottom:-4px}.ds-tip[data-dir=bottom] i{top:-4px}.ds-tip[data-dir=left] i{left:auto;right:-4px;top:var(--ay,50%);margin:-4px 0 0}"+
    "@media (prefers-reduced-motion:reduce){.ds-tip{transition:none}}";
  document.head.appendChild(css);
  var tip=null,timer=0,cur=null,GAP=6,py=0;
  function same(n,t){return String(n.textContent||"").replace(/\s+/g," ").trim()===String(t).replace(/\s+/g," ").trim()}
  function target(n){while(n&&n.nodeType===1){if(n.tagName==="IFRAME"||n.tagName==="FRAME")return null;
    if(n.hasAttribute("title")&&n.getAttribute("title")&&same(n,n.getAttribute("title"))){n.removeAttribute("title")}if(n.hasAttribute("title")&&n.getAttribute("title")){n.setAttribute("data-tip",n.getAttribute("title"));if(!n.hasAttribute("aria-label")&&!n.textContent.trim())n.setAttribute("aria-label",n.getAttribute("title"));n.removeAttribute("title")}
    if(n.hasAttribute("data-tip"))return n;n=n.parentNode}return null}
  function hide(){clearTimeout(timer);cur=null;if(tip){tip.remove();tip=null}}
  function show(el){hide();cur=el;timer=setTimeout(function(){if(cur!==el||!el.isConnected||!el.getClientRects().length)return;var text=el.getAttribute("data-tip");if(!text)return;
    tip=document.createElement("div");tip.className="ds-tip";tip.setAttribute("role","tooltip");tip.textContent=text;tip.appendChild(document.createElement("i"));document.body.appendChild(tip);
    var r=el.getBoundingClientRect(),t=tip.getBoundingClientRect(),dir=r.top-t.height-GAP<0?"bottom":"top";
    /* a tall edge (the chat panel's drag handle): beside the pointer, on its left */
    if(r.height>160&&r.width<24){var y=Math.max(8,Math.min(innerHeight-t.height-8,py-t.height/2));tip.dataset.dir="left";tip.style.top=y+"px";tip.style.left=Math.max(8,r.left-t.width-GAP)+"px";
      tip.style.setProperty("--ay",(py-y)+"px");requestAnimationFrame(function(){if(tip)tip.classList.add("on")});return}
    var top=dir==="top"?r.top-t.height-GAP:r.bottom+GAP,mid=r.left+r.width/2,left=Math.max(8,Math.min(innerWidth-t.width-8,mid-t.width/2));
    tip.dataset.dir=dir;tip.style.top=top+"px";tip.style.left=left+"px";tip.style.setProperty("--ax",Math.max(10,Math.min(t.width-10,mid-left))+"px");
    requestAnimationFrame(function(){if(tip)tip.classList.add("on")})},300)}
  document.addEventListener("mousemove",function(e){py=e.clientY},true);
  document.addEventListener("mouseover",function(e){py=e.clientY;var el=target(e.target);if(el!==cur){if(el)show(el);else hide()}});
  document.addEventListener("focusin",function(e){var el=target(e.target);if(el&&e.target.matches(":focus-visible"))show(el)});
  document.addEventListener("focusout",hide);
  document.addEventListener("pointerdown",hide,true);
  document.addEventListener("keydown",function(e){if(e.key==="Escape")hide()});
  addEventListener("scroll",hide,true);addEventListener("blur",hide);addEventListener("wheel",hide,{capture:true,passive:true});
  document.addEventListener("dragstart",hide,true);document.addEventListener("click",hide,true);
  document.addEventListener("visibilitychange",hide);
  // the pointer left the page (out of the window, or into a frame): nothing under it here any more
  document.addEventListener("mouseout",function(e){if(!e.relatedTarget||e.relatedTarget.tagName==="IFRAME")hide()});
})();
