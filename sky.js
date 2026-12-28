/* sky.js: the sky that follows the time of day over the Antarctica ground (graph.css --board-ground), on the office, the
   kanban and the graph. Opt-in (user 12-23): the board's 화면 밝기 menu has 「하늘 시간 변화」, kept in localStorage
   "boardSky" ("on"; default off). Off is the plain ground (art/antarctica/light.svg · dark.svg with their own fixed sky),
   no chip, and no location asked. On: the ground pictures without a sky (light-land.svg · dark-land.svg, stars.svg)
   under a sky this file draws. It draws one picture in the
   same 1600×1000 frame (preserveAspectRatio slice = the CSS cover/center the ground already uses, so it pans and scales
   the same way): the sky colour, the stars, the sun and the moon on an arc from the left (east) horizon to the right
   (west) behind the mountains, then the dark land and the light land cross-faded by daylight. The picture is set as
   --board-ground on <html> and drawn again every minute.
   Sunrise and sunset: the NOAA formula (1–2 minutes off) for the browser's place (navigator.geolocation, asked once and
   kept in localStorage "boardSkyLoc", asked only once the switch is on); until it answers or when it is refused, 판교 37.39N 127.11E. The time zone is the
   browser's. Only the ground goes dark at night (user 12-23, 2A); cards and text keep the theme's colours. In the dark
   theme the ground stays dark: the night sky, the dark land, no sun.
   Debug: ?sky=HH:MM draws that time of day, ?skyd=YYYY-MM-DD that date (on the page or the board around the office);
   either turns the sky on for that page only.
   BoardSky.chip(el) keeps el's text as 「<place> · 해 뜸 HH:MM · 해 짐 HH:MM · <달 이름>」. */
var BoardSky=(function(){
var KEY="boardSkyLoc",ON="boardSky",LOADED=null,DEF={lat:37.39,lon:127.11,name:"판교"},RAD=Math.PI/180,LAND={},STARS="",SIG="",CHIPS=[],INFO=null;
var DAYT=[86,156,222],DAYB=[214,234,250],NT=[8,16,38],NB=[34,52,92],GLOW=[255,150,90];
function loc(){try{var v=JSON.parse(localStorage.getItem(KEY)||"null");if(v&&isFinite(v.lat)&&isFinite(v.lon))return {lat:+v.lat,lon:+v.lon,name:"현재 위치"}}catch(e){}return DEF}
function ask(){if(!navigator.geolocation)return;try{if(localStorage.getItem(KEY))return}catch(e){return}
  navigator.geolocation.getCurrentPosition(function(p){try{localStorage.setItem(KEY,JSON.stringify({lat:+p.coords.latitude.toFixed(3),lon:+p.coords.longitude.toFixed(3)}))}catch(e){}draw()},
    function(){},{maximumAge:864e5,timeout:30000})}
function param(k){var q=location.search;try{if(parent!==window&&!new RegExp("[?&]"+k+"=").test(q))q=parent.location.search}catch(e){}var m=new RegExp("[?&]"+k+"=([^&]*)").exec(q);return m?decodeURIComponent(m[1]):""}
// the day and the minute of the day to draw: now, or ?skyd= / ?sky= for a check
function when(){var d=new Date(),t=param("sky"),dd=param("skyd"),m=d.getHours()*60+d.getMinutes();
  if(/^\d{4}-\d\d-\d\d$/.test(dd))d=new Date(dd+"T12:00:00");
  var x=/^(\d{1,2}):?(\d\d)$/.exec(t);if(x)m=(+x[1])*60+(+x[2]);return {d:d,m:m}}
function solar(d,L){var y=d.getFullYear(),n=Math.round((new Date(y,d.getMonth(),d.getDate())-new Date(y,0,1))/864e5)+1,tz=-new Date(y,d.getMonth(),d.getDate(),12).getTimezoneOffset()/60;
  var g=2*Math.PI/365*(n-1),eq=229.18*(0.000075+0.001868*Math.cos(g)-0.032077*Math.sin(g)-0.014615*Math.cos(2*g)-0.040849*Math.sin(2*g));
  var dec=0.006918-0.399912*Math.cos(g)+0.070257*Math.sin(g)-0.006758*Math.cos(2*g)+0.000907*Math.sin(2*g)-0.002697*Math.cos(3*g)+0.00148*Math.sin(3*g);
  var c=Math.cos(90.833*RAD)/(Math.cos(L.lat*RAD)*Math.cos(dec))-Math.tan(L.lat*RAD)*Math.tan(dec),ha=Math.acos(Math.max(-1,Math.min(1,c)))/RAD;
  var noon=720-4*L.lon-eq+tz*60;return {rise:noon-4*ha,set:noon+4*ha,noon:noon,peak:90-Math.abs(L.lat-dec/RAD)}}
function moonAge(d){var ref=Date.UTC(2000,0,6,18,14);return(((d-ref)/864e5)%29.530588+29.530588)%29.530588}
function hm(m){m=((Math.round(m)%1440)+1440)%1440;return ("0"+Math.floor(m/60)).slice(-2)+":"+("0"+m%60).slice(-2)}
function mix(a,b,t){return a.map(function(v,i){return Math.round(v+(b[i]-v)*t)})}
function rgb(c){return "rgb("+c.join(",")+")"}
var NAMES=["삭","초승달","상현달","차가는 달","보름달","기우는 달","하현달","그믐달"];
// a body on the arc: f 0 = the left horizon at rise, 1 = the right one at set; the arc is as high as the day's noon sun
function arc(f,peak){return {x:64+1472*f,y:330-Math.sin(Math.PI*f)*290*(0.45+0.55*Math.min(1,peak/76)),up:f>-0.04&&f<1.04}}
// the picture's own words: the two land pictures' ids get a prefix so their gradients do not meet
function inner(txt,p){return txt.replace(/^[\s\S]*?<svg[^>]*>/,"").replace(/<\/svg>\s*$/,"").replace(/\bid="([^"]+)"/g,'id="'+p+'$1"').replace(/url\(#([^)]+)\)/g,"url(#"+p+"$1)")}
function load(){var get=function(u){return fetch(u).then(function(r){return r.ok?r.text():""}).catch(function(){return ""})};
  return Promise.all([get("art/antarctica/light-land.svg"),get("art/antarctica/dark-land.svg"),get("art/antarctica/stars.svg")]).then(function(x){
    if(x[0])LAND.l=inner(x[0],"l_");if(x[1])LAND.d=inner(x[1],"d_");STARS=x[2]?inner(x[2],"s_"):""})}
function on(){if(param("sky")||param("skyd"))return true;try{return localStorage.getItem(ON)==="on"}catch(e){return false}}
// off: the stylesheet's own ground comes back (the inline picture goes), the chip empties
function off(){SIG="";INFO=null;document.documentElement.style.removeProperty("--board-ground");document.documentElement.removeAttribute("data-sky-night");CHIPS.forEach(function(el){el.textContent=""})}
function draw(){if(!on())return off();if(!LOADED){LOADED=load().then(draw);ask();return}var L=loc(),w=when(),s=solar(w.d,L),dark=document.documentElement.getAttribute("data-theme")==="dark",m=w.m,tw=40;
  var day=dark?0:m<s.rise-tw||m>s.set+tw?0:m<s.rise+tw?(m-(s.rise-tw))/(2*tw):m>s.set-tw?((s.set+tw)-m)/(2*tw):1;
  var glow=dark?0:Math.max(0,1-Math.min(Math.abs(m-s.rise),Math.abs(m-s.set))/tw);
  var top=mix(NT,DAYT,day),bot=mix(mix(NB,DAYB,day),GLOW,glow*0.75),sun=arc((m-s.rise)/(s.set-s.rise),s.peak);
  // the moon: its age gives the shape and how late after the sun it rises (about 50 minutes a day)
  var age=moonAge(new Date(w.d.getFullYear(),w.d.getMonth(),w.d.getDate(),12)),ph=age/29.530588,lag=ph*1440,dayLen=s.set-s.rise;
  var dur=dayLen+(1440-2*dayLen)*(1-Math.cos(2*Math.PI*ph))/2,mr=s.noon+lag-dur/2,ms=mr+dur,mm=m;
  if(mm<mr-720)mm+=1440;if(mm>ms+720)mm-=1440;var fm=(mm-mr)/(ms-mr);
  if(fm<0||fm>1){var f2=(mm+1440-mr)/(ms-mr),f3=(mm-1440-mr)/(ms-mr);fm=f2>=0&&f2<=1?f2:f3}
  var moon=arc(fm,90-L.lat+20*Math.cos(2*Math.PI*ph)),k=Math.cos(2*Math.PI*ph),wx=30*Math.abs(k),waxing=ph<0.5;
  var name=NAMES[Math.floor(((ph+1/16)%1)*8)];
  INFO={place:L.name,rise:hm(s.rise),set:hm(s.set),moon:name,day:day};
  // a dark sky under the light theme: graph.css gives the text that sits straight on the ground a plate
  if(!dark&&day<0.5)document.documentElement.setAttribute("data-sky-night","");else document.documentElement.removeAttribute("data-sky-night");
  CHIPS.forEach(chipText);
  if(!LAND.d)return;
  var sig=[dark,top,bot,Math.round(sun.x),Math.round(sun.y),Math.round(moon.x),Math.round(moon.y),name,day.toFixed(2),glow.toFixed(2)].join("|");
  if(sig===SIG)return;SIG=sig;
  var o='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">'+
    '<defs><linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+rgb(top)+'"/><stop offset=".4" stop-color="'+rgb(bot)+'"/><stop offset="1" stop-color="'+rgb(bot)+'"/></linearGradient>'+
    '<radialGradient id="h"><stop offset=".45" stop-color="#fffdf3"/><stop offset=".6" stop-color="#ffe49a"/><stop offset="1" stop-color="#ffd36b" stop-opacity="0"/></radialGradient></defs>'+
    '<rect width="1600" height="1000" fill="url(#k)"/>';
  if(STARS&&day<0.6)o+='<g opacity="'+Math.max(0,1-day*1.6).toFixed(2)+'">'+STARS+'</g>';
  if(moon.up&&ph>0.02&&ph<0.98)o+='<g transform="translate('+moon.x.toFixed(1)+' '+moon.y.toFixed(1)+')" opacity="'+(0.45+0.55*(1-day)).toFixed(2)+'"><circle r="30" fill="#2a3350" opacity=".55"/>'+
    '<path d="M0 -30 A30 30 0 0 '+(waxing?1:0)+' 0 30 A'+wx.toFixed(1)+' 30 0 0 '+((k>0)===waxing?0:1)+' 0 -30Z" fill="#f4f1de"/></g>';
  if(!dark&&sun.up)o+='<circle cx="'+sun.x.toFixed(1)+'" cy="'+sun.y.toFixed(1)+'" r="64" fill="url(#h)"/>';
  // the dark land is whole under the light one (a cross-fade of two half-clear lands would let the sun show through the hills)
  if(day<1)o+='<g>'+LAND.d+'</g>';
  if(day>0&&LAND.l)o+='<g opacity="'+day.toFixed(2)+'">'+LAND.l+'</g>';
  if(glow>0)o+='<rect width="1600" height="1000" fill="rgb(255,170,120)" opacity="'+(glow*0.25).toFixed(2)+'" style="mix-blend-mode:multiply"/>';
  document.documentElement.style.setProperty("--board-ground",'url("data:image/svg+xml,'+encodeURIComponent(o+"</svg>")+'")')}
function chipText(el){if(!INFO){el.textContent="";return}el.textContent=INFO.place+" · 해 뜸 "+INFO.rise+" · 해 짐 "+INFO.set+" · "+INFO.moon}
draw();setInterval(draw,60e3);addEventListener("boardtheme",function(){SIG="";draw()});
// the switch flipped in another board page (the office inside the board too)
addEventListener("storage",function(e){if(e.key===ON||e.key===KEY||e.key===null){SIG="";draw()}});
function set(v){try{localStorage.setItem(ON,v?"on":"off")}catch(e){}SIG="";draw();if(v)ask()}
document.addEventListener("visibilitychange",function(){if(!document.hidden)draw()});
return {chip:function(el){if(el){CHIPS.push(el);chipText(el)}},info:function(){return INFO},draw:draw,on:on,set:set}})();
