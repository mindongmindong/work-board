// Lines from a card to the cards it waits for (status.json "after": card numbers), shared by the kanban and the
// graph (index.html) and the office desks (office.js).
// Rules: a number that is not on the board, or whose card is done or put away, draws nothing (nothing left to wait for).
// A target that is still open but has no element in the view gets a small 「93번 기다림」 mark on the waiting card instead.
// Look: thin pale lines drawn behind the cards (they show in the gaps), several lines into one card spread along its
// edge so they do not pile up; hovering a card colours its own lines and lifts them over the cards.
var BoardDeps=(function(){
var NS="http://www.w3.org/2000/svg";
function after(it){return (Array.isArray(it&&it.after)?it.after:[]).map(Number).filter(function(n){return n>0&&n!==it.no})}
function byNo(all){var m={};(all||[]).forEach(function(x){m[x.no]=x});return m}
// the cards it still waits for
function live(it,all){var m=byNo(all);return after(it).filter(function(n){var t=m[n];return t&&t.state!=="done"&&!t.hidden})}
// every line to draw: [{from,to}] for the open cards of a view
function pairs(items,all){var out=[];(items||[]).forEach(function(it){if(it.state==="done"||it.hidden)return;live(it,all||items).forEach(function(n){out.push({from:it.no,to:n})})});return out}
// a small line on top of a waiting card: 「↳ 112 · 119 기다림」 (empty when it waits for nothing open)
function head(it,all){var l=live(it,all);return l.length?'<span class="dep-head" title="이 카드는 '+l.join(", ")+'번이 끝나기를 기다립니다">↳ '+l.join(" · ")+' 기다림</span>':""}
// layers: how deep each of the given cards stands under the cards it waits for, among those cards only. 0 waits for
// none of them, else one more than its deepest target; a loop is cut (a card met again on the way counts as 0).
function depths(items,all){var m={},on={},set={};(items||[]).forEach(function(it){set[it.no]=it});
  function d(it){if(it.no in m)return m[it.no];if(on[it.no])return 0;on[it.no]=1;var k=0;
    live(it,all||items).forEach(function(n){if(set[n])k=Math.max(k,d(set[n])+1)});on[it.no]=0;return m[it.no]=k}
  (items||[]).forEach(d);return m}
// a list order for the layers: the cards that wait for none keep their order, each waiting card goes right under the
// last of its targets (after the cards already hung there), shallow layers first
function order(items,all){var dp=depths(items,all),out=items.filter(function(it){return !dp[it.no]});
  items.filter(function(it){return dp[it.no]}).sort(function(a,b){return dp[a.no]-dp[b.no]}).forEach(function(it){
    var ts=live(it,all||items),at=-1;out.forEach(function(x,i){if(ts.indexOf(x.no)>=0)at=i});
    var j=at+1;while(at>=0&&j<out.length&&dp[out[j].no]>dp[out[at].no])j++;out.splice(j,0,it)});
  return {list:out,depth:dp}}
// one hidden mark per target; show() unhides the ones whose target has no element in the view
function marks(it,all){return live(it,all).map(function(n){return '<span class="dep-mark" data-dep-to="'+n+'" hidden>'+n+'번 기다림</span>'}).join("")}
function setMarks(root,from,to,on){var c=root.querySelectorAll('[data-dep-from="'+from+'"] .dep-mark[data-dep-to="'+to+'"],[data-dep-cards~="'+from+'"] .dep-mark[data-dep-to="'+to+'"]');
  [].forEach.call(c,function(m){m.hidden=!on})}
// group the lines by target (and by source) and give each its slot along that edge, ordered by the other end, so
// lines into one card fan out instead of meeting in one point
function slots(list,key,order){var g={};list.forEach(function(p){(g[p[key]]=g[p[key]]||[]).push(p)});
  Object.keys(g).forEach(function(k){var l=g[k].sort(order);l.forEach(function(p,i){p[key+"I"]=i;p[key+"N"]=l.length})})}
function svgEl(parent,cls){var s=parent.querySelector(":scope > svg."+cls.split(" ").join(".")+(cls.indexOf("top")>=0?"":":not(.top)"));
  if(!s){s=document.createElementNS(NS,"svg");s.setAttribute("class",cls);s.setAttribute("aria-hidden","true");parent.insertBefore(s,cls.indexOf("top")>=0?null:parent.firstChild)}return s}
var DEFS='<defs><marker id="dep-a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 Z" style="fill:var(--dep-line)"/></marker>'+
  '<marker id="dep-h" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 Z" style="fill:var(--dep-hot)"/></marker></defs>';
// paint the lines: host is the positioned box the coordinates are measured in; route(p) gives a path or null
// (no element for the target: the mark instead). The lines go into an svg behind the cards and, when hot, one over them.
function paint(host,list,route,w,h){var under=svgEl(host,"deps"),over=svgEl(host,"deps top");
  [under,over].forEach(function(s){s.setAttribute("width",w);s.setAttribute("height",h)});
  var out="";list.forEach(function(p){var d=route(p);setMarks(host,p.from,p.to,d===false);if(!d)return;
    out+='<path d="'+d+'" data-from="'+p.from+'" data-to="'+p.to+'" marker-end="url(#dep-a)"/>'});
  under.innerHTML=DEFS+out;over.innerHTML=DEFS;host._deps={under:under,over:over};hot(host,host._depHot||0)}
// colour the lines of one card (0: none) and copy them into the svg over the cards
function hot(host,no){host._depHot=no;var D=host._deps;if(!D)return;var o="";
  [].forEach.call(D.under.querySelectorAll("path[data-from]"),function(p){var on=!!no&&(+p.dataset.from===no||+p.dataset.to===no);p.classList.toggle("dim",!!no&&!on);
    if(on)o+='<path d="'+p.getAttribute("d")+'" marker-end="url(#dep-h)"/>'});
  D.over.innerHTML=DEFS+o}
// hover: el.closest(sel) names the card(s) of the element under the pointer
function bindHover(host,nosOf){if(host._depBound)return;host._depBound=1;
  host.addEventListener("mouseover",function(e){var n=nosOf(e.target);if(n!==host._depHot)hot(host,n)});
  host.addEventListener("mouseleave",function(){hot(host,0)})}
// a box relative to host (getBoundingClientRect, so it works inside a scrolled view; not for a zoomed canvas)
function rel(el,host){var a=el.getBoundingClientRect(),b=host.getBoundingClientRect(),k=b.width/host.offsetWidth||1;return {l:(a.left-b.left)/k,t:(a.top-b.top)/k,r:(a.right-b.left)/k,b:(a.bottom-b.top)/k,w:a.width/k,h:a.height/k}}
// side to side, for cards in columns: leave the waiting card's side facing the target, enter the target's facing side
// at its slot; cards in the same column bow out to the left
function side(a,b,p){var ty=b.t+b.h*(p.toI+1)/(p.toN+1),sy=a.t+a.h*(p.fromI+1)/(p.fromN+1),ac=(a.l+a.r)/2,bc=(b.l+b.r)/2;
  if(Math.abs(ac-bc)<a.w/2){var x=Math.min(a.l,b.l),bow=p.bow||10+6*p.toI;return "M"+x+" "+sy+" C"+(x-bow)+" "+sy+" "+(x-bow)+" "+ty+" "+(x-1)+" "+ty}
  var left=bc<ac,x1=left?a.l:a.r,x2=left?b.r+1:b.l-1,m=(x1+x2)/2;return "M"+x1+" "+sy+" C"+m+" "+sy+" "+m+" "+ty+" "+x2+" "+ty}
// a tree branch, for a waiting desk standing under its targets: up from the waiting desk's top to a bar a little under
// the target, along the bar, and up into the target's bottom at its slot (targets in one row share the bar, so the lines
// of one waiting desk read as one branch: the stem, the bar, a short drop to each target)
function elbow(a,b,p,gap){var bw=Math.min(b.w*0.5,100),tx=b.l+b.w/2-bw/2+bw*(p.toN>1?p.toI/(p.toN-1):0.5),sx=(a.l+a.r)/2,y=b.b+(gap||28);
  return "M"+sx+" "+a.t+" V"+y+" H"+tx+" V"+(b.b+1)}
// under a row, for desks side by side: leave the waiting desk's bottom, enter the target's bottom at its slot, and bow
// down the more the farther apart they are, or by p.dip (nearer pairs nest inside farther ones)
function arc(a,b,p,maxDip){var bw=Math.min(b.w*0.7,140),tx=b.l+b.w/2-bw/2+bw*(p.toN>1?p.toI/(p.toN-1):0.5),sx=(a.l+a.r)/2,y1=a.b,y2=b.b+1,
  dip=p.dip||Math.min(maxDip||90,24+Math.abs(sx-tx)*0.12),y=Math.max(y1,y2)+dip;
  return "M"+sx+" "+y1+" C"+sx+" "+y+" "+tx+" "+y+" "+tx+" "+y2}
return {after:after,live:live,pairs:pairs,marks:marks,slots:slots,paint:paint,hot:hot,bindHover:bindHover,rel:rel,side:side,arc:arc,elbow:elbow,head:head,depths:depths,order:order}})();
