/* The board's terminal (server: terminal.py): a strip under the board, beside the talk, with the person's own shell.
   「터미널」 opens and folds it; folded, the shell goes on. A reloaded page comes back to its shell.
   The shell itself is drawn by term-frame.html in a frame on the terminal's own address, so nothing that runs on the
   board can read it or type into it. put(text) is what 「터미널에 넣기」 calls: the command lands on the input line and the person presses Enter. */
var boardTerm=(function(){
var ON="",BOX=null,F=null,UP=false,WAIT=[],AT="",BTN=document.getElementById("trm"),root=document.documentElement;
var X='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
var SAY={put:"넣었습니다. 확인하고 Enter 를 누르세요.",wait:"넣는 중입니다. 지금 누른 키는 들어가지 않습니다.",busy:"돌고 있는 명령이나 질문이 있어 넣지 않았습니다. 끝나면 다시 누르세요.",lines:"이 셸에는 여러 줄을 한꺼번에 넣을 수 없습니다. 「복사」를 눌러 한 줄씩 옮기세요.",
  big:"글이 너무 길어 넣지 않았습니다. 「복사」로 옮기세요.",part:"일부만 들어갔습니다. Ctrl+C 로 지우세요.",empty:"넣을 명령이 없습니다.",typing:"입력하는 중이라 넣지 않았습니다. 다시 누르세요.",
  allow:"맥에 뜬 창에서 「허용」을 누르세요.",refused:"허용하지 않아 열지 않았습니다. 1분 뒤 다시 여세요.",stranger:"터미널 서버가 바뀌었습니다. 현황판을 새로 고치세요.",
  cut:"연결이 끊겼습니다. 「새로 열기」를 누르세요.",restart:"현황판 서버가 다시 켜졌습니다. 「새로 열기」를 누르세요.",end:"셸이 끝났습니다.",taken:"다른 창에서 이 터미널을 열었습니다.",full:"터미널이 너무 많이 열려 있습니다. 다른 창의 터미널을 끝내고 다시 여세요.",
  down:"터미널을 열지 못했습니다. 현황판 서버가 켜져 있는지 확인하세요."};
function $(id){return document.getElementById(id)}
function mem(k,v){try{if(v===undefined)return sessionStorage.getItem(k)||"";if(v)sessionStorage.setItem(k,v);else sessionStorage.removeItem(k)}catch(e){return ""}}
var sayT=0;
function say(code,stay){var m=$("tdMsg");clearTimeout(sayT);m.textContent=Object.prototype.hasOwnProperty.call(SAY,code)?SAY[code]:"";if(code&&!stay)sayT=setTimeout(function(){m.textContent=""},6000)}
function shown(){return document.body.classList.contains("term-open")}
function height(h,save){var max=Math.max(160,innerHeight-240);h=Math.round(Math.max(140,Math.min(max,h||320)));root.style.setProperty("--termh",h+"px");$("tdGrip").setAttribute("aria-valuenow",h);if(save)try{localStorage.setItem("boardTermH",h)}catch(e){}}
function build(){if(BOX)return;BOX=document.createElement("section");BOX.className="tdock";BOX.id="tdock";BOX.setAttribute("aria-label","터미널");
  BOX.innerHTML='<div class="tdg" id="tdGrip" role="separator" aria-orientation="horizontal" aria-label="터미널 높이" tabindex="0"></div>'+
    '<div class="tdh"><b>터미널</b><span class="tdm" id="tdMsg" role="status"></span><button type="button" class="b out sm" id="tdNew" hidden>새로 열기</button><button type="button" class="ib" id="tdX" aria-label="터미널 접기" title="터미널 접기">'+X+'</button></div><iframe class="tdb" id="tdBody" title="터미널 화면"></iframe>';
  document.body.appendChild(BOX);F=$("tdBody");
  var g=$("tdGrip"),h0=0;try{h0=+localStorage.getItem("boardTermH")}catch(e){}height(h0);
  g.addEventListener("pointerdown",function(e){e.preventDefault();g.setPointerCapture(e.pointerId);var y=e.clientY,h=BOX.offsetHeight,mv=function(v){height(h+y-v.clientY)};document.body.classList.add("term-drag");
    g.addEventListener("pointermove",mv);g.addEventListener("lostpointercapture",function(){g.removeEventListener("pointermove",mv);document.body.classList.remove("term-drag");height(BOX.offsetHeight,true);dispatchEvent(new Event("resize"))},{once:true})});
  g.addEventListener("keydown",function(e){var d=e.key==="ArrowUp"?24:e.key==="ArrowDown"?-24:0;if(d){e.preventDefault();height(BOX.offsetHeight+d,true)}});
  addEventListener("resize",function(){if(shown())height(BOX.offsetHeight)});
  addEventListener("boardtheme",look);
  $("tdX").addEventListener("click",function(){show(false);BTN.focus()});
  $("tdNew").addEventListener("click",function(){open()});
  addEventListener("message",function(e){if(e.source!==F.contentWindow||e.origin!==AT||!e.data)return;var d=e.data;
    if(d.t==="up"){UP=true;look();WAIT.splice(0).forEach(post)}
    else if(d.t==="say")say(d.code,d.stay);
    else if(d.t==="gone")$("tdNew").hidden=false;
    else if(d.t==="none"){say("");show(false)}})}
function look(){if(UP)post({t:"look",dark:root.dataset.theme==="dark"})}
function post(o){F.contentWindow.postMessage(o,AT)}
// says it to the frame, which is loaded at the first word
var downT=0;
function tell(o){if(UP){post(o);return}if(WAIT.push(o)===1)F.src=AT+"/";clearTimeout(downT);downT=setTimeout(function(){if(!UP){WAIT=[];$("tdNew").hidden=false;say("down",true)}},5000)}
function show(v){build();document.body.classList.toggle("term-open",v);BTN.setAttribute("aria-expanded",v);mem("boardTermOpen",v?"1":"");setTimeout(function(){dispatchEvent(new Event("resize"))},0)}
function open(o){show(true);$("tdNew").hidden=true;tell(o||{t:"open"});F.focus()}
if(BTN)BTN.addEventListener("click",function(){
  if(location.hostname!=="127.0.0.1"){location.href="http://127.0.0.1:"+location.port+"/";return} // the terminal opens on this address only (terminal.py frame-ancestors)
  if(shown())show(false);else open()});
return {on:function(){return !!ON},
  // v: the terminal's own address (live.json), or false when it is off
  ready:function(v){v=/^[0-9a-f]{32}\.localhost:\d+$/.test(v)?v:"";if(v===ON||!BTN)return;ON=v;AT="http://"+v;BTN.hidden=!v;root.classList.toggle("has-term",!!v&&location.hostname==="127.0.0.1");
    var was=F&&F.src;if(was){clearTimeout(downT);UP=false;WAIT=[];F.src="about:blank"} // the server started again, at another address
    if(!v){if(BOX)show(false)}
    else if(was){if(shown()){$("tdNew").hidden=false;say("restart",true)}}
    // a reload: back to the shell that was open, if it still lives
    else if(mem("boardTermOpen")&&location.hostname==="127.0.0.1"){show(true);tell({t:"open",only:true})}},
  put:function(t){if(ON)open({t:"put",text:String(t)})}}})();
