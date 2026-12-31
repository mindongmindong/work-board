/* The office floor plan (자리.json) as plain boxes, seen through the plan's own camera: an orthographic view turned
   「옆」 degrees and tilted 「위」 degrees. Every place comes from 자리.json; nothing here holds a position.
   Board3D.draw(el, plan, people) fills el with an <svg> (floor, furniture, people) and the name cards over it.
   people: {seats:{"팀원 1":{name,job,state,ask}}, rest:[names], tags:{"서버":{name,job,state}}}
   state: work · ask · rest. */
var Board3D=(function(){
var RAD=Math.PI/180;
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function shade(hex,k){var n=parseInt(hex.slice(1),16);return "rgb("+[n>>16,n>>8&255,n&255].map(function(v){return Math.round(v*k)}).join(",")+")"}

// world metres → screen, before scale and shift
function camera(J){var a=J["카메라"]["옆"]*RAD,b=J["카메라"]["위"]*RAD,ca=Math.cos(a),sa=Math.sin(a),sb=Math.sin(b),cb=Math.cos(b);
  return {sb:sb,cb:cb,p:function(x,y,z){return [x*ca-y*sa,(x*sa+y*ca)*sb-(z||0)*cb]}}}
// the scale and shift that put the whole room in a w×h view
function fit(J,w,h){var C=camera(J),F=J["바닥"],W=F["가로x"],D=F["세로y"],H=F["벽높이"],t=F["벽두께"],m=J["카메라"]["둘레여백px"],
    ps=[[-t,-t,H],[W,-t,H],[-t,D,H],[W,-t,-F["두께"]],[-t,D,-F["두께"]],[W,D,-F["두께"]]].map(function(q){return C.p(q[0],q[1],q[2])}),
    xs=ps.map(function(q){return q[0]}),ys=ps.map(function(q){return q[1]}),x0=Math.min.apply(null,xs),x1=Math.max.apply(null,xs),y0=Math.min.apply(null,ys),y1=Math.max.apply(null,ys),
    s=Math.min((w-2*m)/(x1-x0),(h-2*m)/(y1-y0)),ox=w/2-s*(x0+x1)/2,oy=h/2-s*(y0+y1)/2;
  return {s:s,C:C,at:function(x,y,z){var q=C.p(x,y,z);return [ox+s*q[0],oy+s*q[1]]}}}

// a shape's own point (it looks toward +y) → the room, for a seat that looks toward "y", "-y" (turned half round) or "x"
function turn(seat,x,y){var s=seat["쪽"];return s==="x"?[seat.x+y,seat.y+x]:s==="-y"?[seat.x-x,seat.y-y]:[seat.x+x,seat.y+y]}
function placed(seat,b){var a=turn(seat,b[0],b[1]),c=turn(seat,b[0]+b[3],b[1]+b[4]);
  return {x0:Math.min(a[0],c[0]),x1:Math.max(a[0],c[0]),y0:Math.min(a[1],c[1]),y1:Math.max(a[1],c[1]),z0:b[2],z1:b[2]+b[5],color:b[6]}}
function seatPoints(J,seat){return (J["모양"][seat["종류"]]["앉는곳"]||[]).map(function(p){return turn(seat,p[0],p[1]).concat(p[2])})}
// every place to rest, in the order of the file
function restSeats(J){var r=[];J["자리"].forEach(function(s){if(/^소파/.test(s["종류"]))seatPoints(J,s).forEach(function(p){r.push({p:p,seat:s})})});return r}

function draw(el,J,people){
  var w=el.clientWidth,h=el.clientHeight,V=fit(J,w,h),s=V.s,at=V.at,K=J["색"],F=J["바닥"],W=F["가로x"],D=F["세로y"],T=F["벽두께"],out=[],things=[],tags=[],P=people||{};
  function pt(a){return a.map(function(v){return v.toFixed(1)}).join(",")}
  function poly(ps,fill,more){return '<polygon points="'+ps.map(function(q){return pt(at(q[0],q[1],q[2]||0))}).join(" ")+'" fill="'+fill+'"'+(more||"")+'/>'}
  function rect(x,y,fill,more,z){z=z||0;return poly([[x[0],y[0],z],[x[1],y[0],z],[x[1],y[1],z],[x[0],y[1],z]],fill,more)}
  // the three sides the camera sees: top, +y (left), +x (right)
  function box(b,color,more){return poly([[b.x0,b.y1,b.z0],[b.x1,b.y1,b.z0],[b.x1,b.y1,b.z1],[b.x0,b.y1,b.z1]],shade(color,.92),more)+
    poly([[b.x1,b.y0,b.z0],[b.x1,b.y1,b.z0],[b.x1,b.y1,b.z1],[b.x1,b.y0,b.z1]],shade(color,.84),more)+
    poly([[b.x0,b.y0,b.z1],[b.x1,b.y0,b.z1],[b.x1,b.y1,b.z1],[b.x0,b.y1,b.z1]],color,more)}
  // words lying on a level surface; dir "x" runs down to the right, "-y" up to the right
  function flat(text,x,y,z,size,dir,color,anchor){var o=at(x,y,z),c=V.C.p(1,0,0),d=V.C.p(0,1,0),k=s*size/100,m=dir==="-y"?[-d[0],-d[1],c[0],c[1]]:[c[0],c[1],d[0],d[1]];
    return '<text transform="matrix('+m.map(function(v){return (v*k).toFixed(4)}).join(",")+','+o[0].toFixed(1)+','+o[1].toFixed(1)+')" font-size="100" font-weight="700" fill="'+color+'"'+(anchor?' text-anchor="'+anchor+'"':'')+'>'+esc(text)+'</text>'}

  // outside: snow to every edge, the sea behind the right wall, ice in it
  var O=J["바깥"];out.push('<rect width="100%" height="100%" fill="'+K["눈"]+'"/>');
  out.push(poly(O["바다"],K["바다"],' stroke="#fff" stroke-width="'+(s*.25).toFixed(1)+'" stroke-linejoin="round"'));
  O["눈언덕"].forEach(function(m){var c=at(m[0],m[1],0);out.push('<ellipse cx="'+c[0].toFixed(1)+'" cy="'+c[1].toFixed(1)+'" rx="'+(m[2]*s).toFixed(1)+'" ry="'+(m[2]*s*.42).toFixed(1)+'" fill="'+K["눈그늘"]+'"/>')});
  O["얼음"].forEach(function(b){out.push(box({x0:b[0],y0:b[1],z0:b[2],x1:b[0]+b[3],y1:b[1]+b[4],z1:b[2]+b[5]},K[b[6]]))});

  // floor, its areas, the walking lanes
  out.push(box({x0:-T,y0:-T,z0:-F["두께"],x1:W,y1:D,z1:0},K["바닥"]));
  J["구역"].forEach(function(z){out.push(rect(z.x,z.y,K[z["색"]],z["점선"]?' stroke="#9aa3b0" stroke-width="1.5" stroke-dasharray="6 5"':""))});
  J["길"].forEach(function(r){out.push('<polyline points="'+r["점"].map(function(q){return pt(at(q[0],q[1],0))}).join(" ")+'" fill="none" stroke="#8b7a63" stroke-opacity=".55" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round" stroke-linejoin="round"/>')});
  J["구역"].forEach(function(z){var g=z["글자"];out.push(flat(z["이름"],g[0],g[1],0,.44,g[2],"#4b5563"))});

  // the two walls at the back, with their windows and the door
  var H=F["벽높이"],wh=J["창높이"];
  function onWall(wall,a,b,z0,z1,fill,more){return poly(wall==="x0"?[[0,a,z0],[0,b,z0],[0,b,z1],[0,a,z1]]:[[a,0,z0],[b,0,z0],[b,0,z1],[a,0,z1]],fill,more)}
  out.push(box({x0:-T,y0:-T,z0:0,x1:0,y1:D,z1:H},K["벽"]),box({x0:-T,y0:-T,z0:0,x1:W,y1:0,z1:H},K["벽"]),onWall("x0",0,D,0,H,K["벽왼쪽"]),onWall("y0",0,W,0,H,K["벽오른쪽"]));
  J["창"].forEach(function(c){out.push(onWall(c["벽"],c["에서"],c["까지"],wh[0],wh[1],K["창"],' stroke="#fff" stroke-width="3"'))});
  J["문"].forEach(function(c){out.push(onWall(c["벽"],c["에서"],c["까지"],0,c["높이"],K["창"],' stroke="#a8927a" stroke-width="3"'));
    out.push(flat(c["이름"],(c["에서"]+c["까지"])/2,.6,0,.44,"x","#4b5563","middle"))});

  // furniture, glass and people go back to front together
  function thing(b,html){things.push({b:b,html:html})}
  function put(seat,list){list.forEach(function(b){var q=placed(seat,b);thing(q,box(q,K[q.color]))})}
  var G=J["펭귄"];
  function penguin(p,side,o,lean){var r=G["폭"]/2,hh=G["높이"],c=at(p[0],p[1],p[2]+hh/2),rx=r*s,ry=s*Math.hypot(hh/2*V.C.cb,r*V.C.sb),f=side==="x"?1:-1;
    function el(dx,dy,a,b,fill,more){return '<ellipse cx="'+(c[0]+dx*rx).toFixed(1)+'" cy="'+(c[1]+dy*ry).toFixed(1)+'" rx="'+(a*rx).toFixed(1)+'" ry="'+(b*ry).toFixed(1)+'" fill="'+fill+'"'+(more||"")+'/>'}
    var g='<g class="p3" data-who="'+esc(o.name)+'">';
    if(o.state==="ask"&&!o.boss)g+='<path d="M'+pt([c[0]-f*rx*.75,c[1]])+' L'+pt([c[0]-f*rx*1.25,c[1]-ry*.95])+'" stroke="#1f2430" stroke-width="'+(rx*.38).toFixed(1)+'" stroke-linecap="round"/>';
    // one who looks toward "-y" turns their back to the camera: no belly, eyes or beak
    g+=el(0,0,1,1,"#1f2430")+(side==="-y"?"":el(f*.3,.34,.62,.6,"#ffffff")+el(f*.1,-.42,.11,.08,"#fff")+el(f*.62,-.42,.09,.08,"#fff")+el(f*.4,-.24,.16,.08,"#f0a63a"));
    if(o.headset)g+='<path d="M'+pt([c[0]-rx*.8,c[1]-ry*.35])+' A'+pt([rx*.85,ry*.75])+' 0 0 1 '+pt([c[0]+rx*.8,c[1]-ry*.35])+'" fill="none" stroke="#6b7280" stroke-width="'+(rx*.16).toFixed(1)+'"/>'+el(-.86,-.3,.16,.17,"#6b7280")+el(.86,-.3,.16,.17,"#6b7280");
    if(o.boss)g+=el(f*.32,-.04,.2,.07,"#c0392b");
    g+='</g>';thing({x0:p[0]-r*.7,x1:p[0]+r*.7,y0:p[1]-r*.7,y1:p[1]+r*.7,z0:p[2],z1:p[2]+hh},g);
    tags.push({at:at(p[0],p[1],p[2]+J["이름표높이"]),o:o,lean:lean})}
  J["자리"].forEach(function(seat){var M=J["모양"][seat["종류"]],who=(P.seats||{})[seat["이름"]],spare=seat["빈자리"]&&!who;
    if(spare){ // a place for later: only its outline on the floor
      var a=turn(seat,-.75,-.35),b=turn(seat,.75,.35);
      out.push(rect([a[0],b[0]],[a[1],b[1]],"#fff",' fill-opacity=".6" stroke="#9aa3b0" stroke-width="1.5" stroke-dasharray="4 4"'));
      out.push(flat(seat["이름"].replace(/\D/g,""),seat.x,seat.y+.14,0,.42,"x","#6b7280","middle"));return}
    put(seat,M["상자"]);if(M["의자"])put(seat,M["의자"]);
    var no=seat["이름"].replace(/\D/g,"");
    if(M["번호"]&&no){var q=turn(seat,M["번호"][0],M["번호"][1]);thing({x0:q[0],x1:q[0]+.3,y0:q[1]-.3,y1:q[1],z0:.75,z1:.76},flat(no,q[0]+.1,q[1],.74,.36,"x","#4b5563","middle"))}
    if(who)penguin(seatPoints(J,seat)[0],seat["쪽"],who);
    var tg=(P.tags||{})[seat["이름"]];if(tg&&seat["이름표"])tags.push({at:at.apply(null,seat["이름표"]),o:tg,lean:seat["이름표쪽"]})});
  var rs=restSeats(J),rest=P.rest||[];
  rest.slice(0,rs.length).forEach(function(n,i){penguin(rs[i].p,rs[i].seat["쪽"],{name:n,state:"rest"},rs[i].seat["이름표쪽"])});
  J["유리"]["선"].forEach(function(l){var t=J["유리"]["두께"]/2,b={x0:l[0][0],x1:l[1][0],y0:l[0][1],y1:l[1][1],z0:0,z1:J["유리"]["높이"]};
    if(b.x0===b.x1){b.x0-=t;b.x1+=t}else{b.y0-=t;b.y1+=t}
    thing(b,box(b,K["유리"],' fill-opacity=".34" stroke="#7fa9bf" stroke-width="1"'))});
  out.push(order(things,V).map(function(t){return t.html}).join(""));

  el.classList.add("v3");el.classList.toggle("tight",s<46);
  el.innerHTML='<svg width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" aria-hidden="true">'+out.join("")+'</svg>'+
    tags.map(function(t){var o=t.o;return '<div class="t3 '+(o.state||"")+(t.lean==="오른쪽"?" to-r":t.lean==="왼쪽"?" to-l":"")+'" style="left:'+t.at[0].toFixed(1)+'px;top:'+t.at[1].toFixed(1)+'px"><span class="n"><i></i><b>'+esc(o.name)+'</b>'+(o.ask?'<em>'+(+o.ask)+'</em>':'')+'</span>'+(o.job?'<span class="j">'+esc(o.job)+'</span>':'')+'</div>'}).join("");
  // a job that took two lines leaves the card as wide as its limit: narrow it to the words
  [].forEach.call(el.querySelectorAll(".t3 .j"),function(j){var r=document.createRange();r.selectNodeContents(j);var q=r.getBoundingClientRect();if(!el.classList.contains("tight")&&q.height>20)j.style.width=Math.ceil(q.width)+1+"px"});
  return {scale:s}}

/* Which box hides which: when two boxes meet on the screen, the one that ends before the other begins on x, y or z is
   behind it. Then a plain walk from the back. */
function order(list,V){var e=1e-6;list.forEach(function(t){var b=t.b,ps=[];[b.x0,b.x1].forEach(function(x){[b.y0,b.y1].forEach(function(y){[b.z0,b.z1].forEach(function(z){ps.push(V.C.p(x,y,z))})})});
    var xs=ps.map(function(p){return p[0]}),ys=ps.map(function(p){return p[1]});t.r=[Math.min.apply(null,xs),Math.max.apply(null,xs),Math.min.apply(null,ys),Math.max.apply(null,ys)];t.back=[];t.seen=0});
  function before(a,b){return a.x1<=b.x0+e||a.y1<=b.y0+e||a.z1<=b.z0+e}
  for(var i=0;i<list.length;i++)for(var j=i+1;j<list.length;j++){var a=list[i],b=list[j];
    if(a.r[1]<=b.r[0]||b.r[1]<=a.r[0]||a.r[3]<=b.r[2]||b.r[3]<=a.r[2])continue;
    var ab=before(a.b,b.b),ba=before(b.b,a.b);if(ab&&!ba)b.back.push(a);else if(ba&&!ab)a.back.push(b)}
  var out=[];function go(t){if(t.seen)return;t.seen=1;t.back.forEach(go);out.push(t)}
  list.slice().sort(function(a,b){return (a.b.x0+a.b.y0+a.b.z0)-(b.b.x0+b.b.y0+b.b.z0)}).forEach(go);return out}

return {draw:draw,camera:camera,fit:fit,placed:placed,seatPoints:seatPoints,restSeats:restSeats}})();
if(typeof module!=="undefined")module.exports=Board3D;
