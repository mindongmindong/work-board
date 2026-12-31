/* lightbox.js: a picture link on a board page (pictures in the talk, live progress previews, the 서류함, office
   bubbles) opens over a dimmed page instead of a new tab. The dim is the DS bg-dim; the buttons and the name sit on
   white DS surfaces (the product image viewer's floating bar: bg-base, border-base, radius-075, shadow-md).
   Esc or a click on the dim closes; ← → step through the pictures of the same message; focus moves into the viewer
   and back to the clicked picture on close. Links that are not pictures (html, md, ...) keep opening in a new tab.
   Inside the office iframe the board page's viewer is used, so the dim covers the whole window.
   Cmd/Ctrl/Shift/middle clicks keep the browser's own behaviour. */
var BoardLightbox=(function(){
var PIC=/\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i,
    // the pictures of one message (or one live step, one 서류함 group, one bubble) form one set to step through
    GROUP=".msg,.lv-imgs,.pics,.lv,.og,.outs,.bubble,.bub,[data-lb-group]";
function href(a){var h=a.getAttribute("href")||"";return window.BoardKinds&&BoardKinds.link?BoardKinds.link(h):h}
function isPic(a){if(!a||!a.getAttribute)return false;var u=href(a),p=u.split(/[?#]/)[0];
  try{p=decodeURIComponent(p)}catch(e){}
  return PIC.test(p)||/^\/((lead|worker)-live|helper-log)\/img$/.test(p)}
function nameOf(a,u){var t=a.getAttribute("title")||"";if(t)return t;var im=a.querySelector("img"),al=im&&im.getAttribute("alt")||"";
  var p=u.split(/[?#]/)[0].split("/").pop()||"";try{p=decodeURIComponent(p)}catch(e){}
  return PIC.test(p)?p:(al||p||"그림")}
var X='<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    L='<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5"/></svg>',
    R='<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5L13 10l-5.5 5.5"/></svg>';
var CSS='.lbx{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;font-family:var(--ds-font-sans)}'+
  '.lbx[hidden]{display:none}'+
  '.lbx-dim{position:absolute;inset:0;background:var(--ds-color-bg-dim,rgba(0,0,0,.6))}'+
  '.lbx-fig{position:relative;margin:0;display:flex;align-items:center;justify-content:center;max-width:calc(100vw - 160px);max-height:calc(100vh - 152px);pointer-events:none}'+
  '.lbx-img{display:block;max-width:calc(100vw - 160px);max-height:calc(100vh - 152px);object-fit:contain;border-radius:var(--ds-shape-radius-100);background:#fff;box-shadow:var(--ds-effect-shadow-md);pointer-events:auto}'+
  '.lbx-miss{padding:16px 20px;border-radius:var(--ds-shape-radius-100);background:var(--ds-color-surface-overlay);font-size:14px;line-height:20px;color:var(--ds-color-text-subtle);pointer-events:auto}'+
  '.lbx-miss[hidden]{display:none}'+
  '.lbx-sf{position:absolute;display:flex;align-items:center;gap:2px;padding:4px;border:1px solid var(--ds-color-border-base);border-radius:var(--ds-shape-radius-100);background:var(--ds-color-surface-overlay);box-shadow:var(--ds-effect-shadow-md)}'+
  '.lbx-bar{top:16px;right:16px}'+
  '.lbx-b{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;min-width:32px;padding:0 10px;border:0;border-radius:var(--ds-shape-radius-075);background:none;font:inherit;font-size:13px;line-height:18px;color:var(--ds-color-text-base);text-decoration:none;cursor:pointer}'+
  '.lbx-b.ic{padding:0;width:32px;color:var(--ds-color-text-subtle)}'+
  '.lbx-b:hover{background:var(--board-on-card)}'+
  '.lbx-b:focus-visible{outline:2px solid var(--ds-color-focus-ring);outline-offset:-2px}'+
  '.lbx-nav{top:50%;transform:translateY(-50%);padding:4px}'+
  '.lbx-nav.prev{left:16px}.lbx-nav.next{right:16px}'+
  '.lbx-nav .lbx-b{width:40px;height:40px;padding:0}'+
  '.lbx-nav[hidden]{display:none}'+
  '.lbx-cap{bottom:16px;left:50%;transform:translateX(-50%);max-width:min(720px,calc(100vw - 160px));gap:8px;padding:6px 12px;font-size:13px;line-height:20px;color:var(--ds-color-text-base)}'+
  '.lbx-cap .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
  '.lbx-cap .ct{flex:none;color:var(--ds-color-text-subtlest);font-variant-numeric:tabular-nums}'+
  '.lbx-cap .ct:empty{display:none}';
var box=null,list=[],at=0,back=null;
function build(){if(box)return box;var st=document.createElement("style");st.textContent=CSS;document.head.appendChild(st);
  box=document.createElement("div");box.className="lbx";box.hidden=true;box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");box.setAttribute("aria-label","그림 크게 보기");
  box.innerHTML='<div class="lbx-dim" data-lbx-close></div><figure class="lbx-fig"><img class="lbx-img" alt=""><div class="lbx-miss" hidden>그림을 불러오지 못했습니다</div></figure>'+
    '<div class="lbx-sf lbx-bar"><a class="lbx-b" target="_blank" rel="noopener" data-lbx-tab>새 탭으로 열기</a><button type="button" class="lbx-b ic" aria-label="닫기" data-lbx-close>'+X+'</button></div>'+
    '<div class="lbx-sf lbx-nav prev"><button type="button" class="lbx-b" aria-label="이전 그림" data-lbx-step="-1">'+L+'</button></div>'+
    '<div class="lbx-sf lbx-nav next"><button type="button" class="lbx-b" aria-label="다음 그림" data-lbx-step="1">'+R+'</button></div>'+
    '<div class="lbx-sf lbx-cap"><span class="nm"></span><span class="ct"></span></div>';
  document.body.appendChild(box);
  var img=box.querySelector(".lbx-img"),miss=box.querySelector(".lbx-miss");
  img.addEventListener("error",function(){img.hidden=true;miss.hidden=false});
  img.addEventListener("load",function(){img.hidden=false;miss.hidden=true});
  box.addEventListener("click",function(e){var s=e.target.closest("[data-lbx-step]");if(s){show(at+ +s.dataset.lbxStep);return}
    if(e.target.closest("[data-lbx-close]"))close();else if(e.target.closest("[data-lbx-tab]"))setTimeout(close,0)});
  box.addEventListener("keydown",function(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close()}
    else if(e.key==="ArrowLeft"&&list.length>1){e.preventDefault();show(at-1)}else if(e.key==="ArrowRight"&&list.length>1){e.preventDefault();show(at+1)}
    else if(e.key==="Tab"){var f=[].filter.call(box.querySelectorAll("a,button"),function(x){return x.offsetParent!==null});if(!f.length)return;
      var i=f.indexOf(document.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();f[f.length-1].focus()}else if(!e.shiftKey&&i===f.length-1){e.preventDefault();f[0].focus()}}});
  return box}
function show(i){var n=list.length;at=(i%n+n)%n;var p=list[at],img=box.querySelector(".lbx-img");
  box.querySelector(".lbx-miss").hidden=true;img.hidden=false;img.src=p.url;img.alt=p.name;
  box.querySelector("[data-lbx-tab]").setAttribute("href",p.url);
  box.querySelector(".lbx-cap .nm").textContent=p.name;box.querySelector(".lbx-cap .ct").textContent=n>1?(at+1)+" / "+n:"";
  [].forEach.call(box.querySelectorAll(".lbx-nav"),function(x){x.hidden=n<2})}
// open(list of {url,name}, index, element to focus again on close)
function open(l,i,from){build();list=l;back=from||null;show(i||0);box.hidden=false;
  var c=box.querySelector("[data-lbx-close].lbx-b");c.focus({preventScroll:true})}
function close(){if(!box||box.hidden)return;box.hidden=true;box.querySelector(".lbx-img").removeAttribute("src");
  if(back&&back.isConnected)try{back.focus({preventScroll:true})}catch(e){}back=null}
function setOf(a){var g=a.closest(GROUP),as=g?[].filter.call(g.querySelectorAll("a[href]"),isPic):[a];if(as.indexOf(a)<0)as=[a];
  var seen={},l=[],idx=0;as.forEach(function(x){var u=href(x);if(seen[u]!=null){if(x===a)idx=seen[u];return}seen[u]=l.length;if(x===a)idx=l.length;l.push({url:u,name:nameOf(x,u)})});
  return {list:l,i:idx}}
document.addEventListener("click",function(e){if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  var a=e.target.closest&&e.target.closest("a[href]");if(!a||!isPic(a)||a.closest(".lbx"))return;
  var s=setOf(a),host=window;
  try{if(window.parent!==window&&window.parent.BoardLightbox)host=window.parent}catch(x){}
  e.preventDefault();host.BoardLightbox.open(s.list,s.i,a)});
return {open:open,close:close,isPic:isPic}})();
