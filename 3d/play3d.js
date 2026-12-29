/* 때리기 · 칭찬하기 in the 3D room: the 2D play (play.js) with the same moments, words and order. The penguin's poses are
   strips of frames (3d/art/hit-<look>-<place>.webp, joy-…), fetched when someone is first pointed at; the fist, the
   mittens, the hearts and the dust are drawn over it here, in metres around the one who is played. */
var Play3D=(function(){
var ART="3d/art/",U=1.072/233.5,COS=.809, // a unit of the penguin in metres; how tall a metre of height looks
  HIT=[0,215,270,620,740,770,800,822,845,875,905,935,970,1005,1045,1090,1150,1230,1420,1500,1590,1700,1760,1830,1865,1900,1950,1975,2130,2200,2290,2430,2500,2610,2820,2880,2960,3040,3110,3185,3260,3340,3415,3490,3565,3640,3715,3800,3870,3940,4020,4100,4190,4270,4420,4465,4510,4650,4690,4790,4880].map(function(t,i){return [t,i]}),
  JOY=[[0,0],[60,1],[120,2],[270,3],[300,4],[330,2],[480,3],[540,4],[570,2],[690,4],[720,3],[750,2],[810,5],[870,6],[900,7],[930,8],[960,9],[990,16],[1020,11],[1080,12],[1110,13],[1170,14],[1200,11],[1230,15],[1260,16],[1290,17],[1320,18],[1350,19],[1410,20],[1440,6],[1470,30],[1500,26],[1530,17],[1560,25],[1590,24],[1650,25],[1680,8],[1710,7],[1740,19],[1800,28],[1830,29],[1920,30],[1950,31],[2070,30],[2130,29],[2220,30],[2280,31],[2400,32],[2430,34],[2460,33],[2700,34],[2760,35],[2820,0]],
  BLOW=620,LIFT=710,FREE=800,CLAPS=[250,470,690],
  KIND={hit:{end:5000,still:3250,seq:HIT,say:[[0,""],[3020,"죄송합니다…"],[3900,""]]},joy:{end:3000,still:1900,seq:JOY,say:[[0,""],[900,"신난다!"],[1700,"고맙습니다!"],[2800,""]]}};
var EASE={io:function(x){return x*x*(3-2*x)},in:function(x){return x*x*x},out:function(x){return 1-Math.pow(1-x,3)},lin:function(x){return x},back:function(x){var c=1.9;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2)}};
function at(k,t){if(t<=k[0][0])return k[0][1];for(var i=1;i<k.length;i++)if(t<k[i][0]){var a=k[i-1],b=k[i];return a[1]+(b[1]-a[1])*EASE[b[2]||"io"]((t-a[0])/(b[0]-a[0]))}return k[k.length-1][1]}
function pick(k,t){var v=k[0][1];for(var i=0;i<k.length&&t>=k[i][0];i++)v=k[i][1];return v}
function shiver(t){return (Math.sin(t/7.3)+Math.sin(t/11.9+1)*.7+Math.sin(t/4.7+2)*.35)/2*(.45+.55*Math.abs(Math.sin(t/143)*Math.sin(t/61+.6)))}
var IMG={};
function load(n){var p=IMG[n];if(p&&!p.bad)return p.go;p=IMG[n]={ok:false,i:new Image()};p.go=new Promise(function(res,rej){p.i.onload=function(){p.ok=true;res(p.i)};p.i.onerror=function(){p.bad=true;rej()}});p.go.catch(function(){});p.i.src=ART+n+".webp";return p.go}
// the pictures of one play
function need(kind,look,place){return Promise.all([load(kind+"-"+look+"-"+place),load("props")].concat(kind==="hit"?[load("fist")]:[]))}
// heights over the seat, in metres: the crown at rest, pressed flat, stretched with the fist
function crown(look){return look==="p2"||look==="p4"?[1.07,.6,1.16]:look==="lead"?[1.01,.5,1.08]:[.965,.46,1.05]}
/* one play. draw(t, g, m) paints what is around the penguin on g: 0,0 is the seat, m pixels a metre, y up is minus; it
   returns {frame, dx (metres), dim, jolt, word}. */
function scene(kind,look){var K=KIND[kind],hit=kind==="hit",R=crown(look),F=IMG.fist&&IMG.fist.i,Q=IMG.props&&IMG.props.i,up=function(z){return -z*COS};
  function img(im,c,n,w,x,y,o){var cw=im.naturalWidth/n,h=w*im.naturalHeight/cw;o=o||{};g0.save();g0.globalAlpha=o.a==null?1:Math.max(0,o.a);g0.translate(x*m0,y*m0);if(o.r)g0.rotate(o.r*Math.PI/180);g0.scale(o.sx||1,o.sy||1);g0.drawImage(im,c*cw,0,cw,im.naturalHeight,-w/2*m0,-h*(o.foot==null?.5:o.foot)*m0,w*m0,h*m0);g0.restore()}
  var g0,m0,FW=1.2,FOOT=.905; // where in its picture the fist ends below
  return {end:K.end,still:K.still,draw:function(t,g,m){g0=g;m0=m;var o={frame:pick(K.seq,t),dx:0,dim:0,jolt:0,word:pick(K.say,t)},d,i,s,q,e;
    if(hit){
      d=at([[1910,0],[2150,1],[2420,.45],[2600,1],[2950,.25],[3200,.45],[3700,0]],t);if(d>0)o.dx=shiver(t)*3.4*d*U;
      o.dim=at([[40,0],[480,.32],[BLOW,.28],[1400,.1],[3300,.1],[3700,0]],t);
      if(t>=BLOW){d=Math.max(0,t-LIFT);o.jolt=.045*Math.exp(-d/110)*Math.cos(d/140*6.283)-.05*Math.exp(-(d+55)/150)*Math.abs(Math.sin((d+55)/230*3.1416))}
      // the lines of the blow, on both sides of the head
      if(t>=BLOW&&t<BLOW+300){d=(t-BLOW)/300;e=.36+.12*EASE.out(d);g.save();g.globalAlpha=t<LIFT?1:1-EASE.in(d);g.strokeStyle="#fff";g.lineWidth=.035*m;g.lineCap="round";g.shadowColor="rgba(20,30,50,.55)";g.shadowBlur=.03*m;
        [-1,1].forEach(function(s){[[0,-.09,.13,-.2],[.05,.02,.2,0],[.01,.12,.13,.2]].forEach(function(l){g.beginPath();g.moveTo(s*(e+l[0])*m,(up(R[1])+l[1])*m);g.lineTo(s*(e+l[2])*m,(up(R[1])+l[3])*m);g.stroke()})});g.restore()}
      for(i=0;i<2;i++){s=i?1:-1;q=Math.max(0,Math.min(1,(t-LIFT)/460));e=EASE.out(q);if(q>0&&q<1)img(Q,3,4,.5,s*(.4+e*.14),.02-e*.09,{a:.9*(1-q*q),sx:s*(.7+e*.5),sy:.7+e*.5})}
      // the fist: comes in, draws back, drops, stays flat on the head, rides up with it, lets go, and waits above
      var on=t>=BLOW&&t<FREE,z=t<BLOW?at([[300,R[0]+1],[430,R[0]+.5,"out"],[470,R[0]+.5],[580,R[0]+.86],[BLOW,R[1],"in"]],t):t<LIFT?R[1]:t<FREE?at([[LIFT,R[1]],[FREE,R[2]]],t):at([[FREE,R[2]],[860,R[0]+.55,"out"],[1060,R[0]+.42],[3350,R[0]+.44],[3800,R[0]+.95]],t),a=at([[300,0],[370,1],[3560,1],[3800,0]],t);
      if(t>=585&&t<BLOW)img(F,0,2,FW,0,up(R[0]+.35),{a:.38,foot:FOOT,sx:.92,sy:1.4});else if(t>=BLOW&&t<BLOW+22)img(F,1,2,FW,0,up(R[1]+.3),{a:.25,foot:FOOT,sx:.92,sy:1.4});
      if(a>0)img(F,on?1:0,2,FW,at([[FREE,0],[1100,.1]],t),up(z)+.005,{a:a,foot:FOOT,r:t<BLOW?at([[430,0],[580,-7],[BLOW,0]],t):0,sx:on?at([[BLOW,1.1],[LIFT,1.1],[FREE,.97]],t):1,sy:on?at([[BLOW,.88],[LIFT,.88],[FREE,1.06]],t):1})}
    else{
      var shut=CLAPS.some(function(c){return t>=c-10&&t<c+95});e=at([[40,.7],[170,1,"back"]],t);
      img(Q,shut?1:0,4,.78,0,up(R[0])-.2+at([[40,.1],[170,0,"back"],[730,0],[860,-.1]],t),{a:at([[40,0],[120,1],[740,1],[850,0]],t),sx:shut?.94:e,sy:shut?1.05:e});
      if(t>1335){d=t-1335;o.jolt=.02*Math.exp(-d/110)*Math.cos(d/180*6.283)}
      for(i=0;i<4;i++){s=i%2?1:-1;q=Math.max(0,Math.min(1,(t-[960,1030,1780,1880][i])/900));if(q>0&&q<1)img(Q,2,4,.42,s*(.5+(i%3)*.03)+Math.sin(q*7+i)*.03,-.55-EASE.out(q)*(s<0?.4:.6),{a:q>.65?(1-q)/.35:1,r:s*8,sx:[1,.8,1,.88][i]*Math.min(1,EASE.back(Math.min(1,q*5))),sy:[1,.8,1,.88][i]*Math.min(1,EASE.back(Math.min(1,q*5)))})}}
    return o}}}
return {need:need,scene:scene,rate:1,pic:function(kind,look,place){var p=IMG[kind+"-"+look+"-"+place];return p&&p.ok?p.i:null}}})();
