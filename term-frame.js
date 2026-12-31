/* The inside of the board's terminal, on an address of its own (terminal.py). The board around it (term.js) is another
   origin: it says open · put · look · focus and is told what to write in its status line, never what is on the screen.
   put lands on the input line; only a key pressed in here runs it. The key that proves this browser was allowed is kept
   in IndexedDB as a CryptoKey that no script can read back. */
(function(){
if(parent===window)return; // never as a page by itself: another site could open it
var BOARD=document.documentElement.dataset.board,WS_AT="ws://"+location.host+"/ws",T=null,FIT=null,WS=null,OPENED=null,OVER=false,MUTE=false,HELD=false,ACK=0,TYPED=0,PUT=0;
function up(t,o){parent.postMessage(Object.assign({t:t},o),BOARD)}
function say(code,stay){up("say",{code:code,stay:!!stay})}
function mem(k,v){try{if(v===undefined)return sessionStorage.getItem(k)||"";if(v)sessionStorage.setItem(k,v);else sessionStorage.removeItem(k)}catch(e){return ""}}
var LIGHT={black:"#24292f",red:"#cf222e",green:"#116329",yellow:"#7d4e00",blue:"#0969da",magenta:"#8250df",cyan:"#1b7c83",white:"#6e7781",brightBlack:"#57606a",brightRed:"#a40e26",brightGreen:"#1a7f37",brightYellow:"#633c01",brightBlue:"#0550ae",brightMagenta:"#6639ba",brightCyan:"#136061",brightWhite:"#57606a"},
  DARK={black:"#484f58",red:"#ff7b72",green:"#3fb950",yellow:"#d29922",blue:"#58a6ff",magenta:"#bc8cff",cyan:"#39c5cf",white:"#b1bac4",brightBlack:"#8b949e",brightRed:"#ffa198",brightGreen:"#56d364",brightYellow:"#e3b341",brightBlue:"#79c0ff",brightMagenta:"#d2a8ff",brightCyan:"#56d4dd",brightWhite:"#ffffff"};
var LOOK={};
// the board only says dark or light: a colour from there could hide what was put on the input line (the values are graph.css's)
function look(d){var dark=!!d.dark,bg=dark?"#030712":"#ffffff",fg=dark?"#ffffff":"#030712";
  LOOK=Object.assign({background:bg,foreground:fg,cursor:fg,cursorAccent:bg,selectionBackground:dark?"rgba(147,197,253,.35)":"rgba(37,99,235,.25)"},dark?DARK:LIGHT);
  document.documentElement.style.colorScheme=dark?"dark":"light";document.body.style.background=bg;if(T)T.options.theme=LOOK}
function fit(){try{if(innerWidth>40&&innerHeight>20)FIT.fit()}catch(e){}}
function raw(b){if(WS&&WS.readyState===1)WS.send(b)}
function send(o){raw(JSON.stringify(o))}
// typed or pasted by the person. From a put until its answer nothing goes through but Ctrl+C, and right after it no Enter:
// they were meant for what stood there before (the server throws them away too)
function keyed(b,d){if(MUTE||HELD&&d!=="\x03")return;if(/[\r\n]/.test(d)&&Date.now()-PUT<800)return;TYPED=Date.now();raw(b)}
function screen(){if(T)return;var box=document.getElementById("t");
  T=new Terminal({fontFamily:"Menlo, ui-monospace, 'Apple SD Gothic Neo', monospace",fontSize:13,lineHeight:1.2,cursorBlink:true,scrollback:5000,macOptionIsMeta:false,theme:LOOK});
  FIT=new FitAddon.FitAddon();T.loadAddon(FIT);T.open(box);fit();
  var enc=new TextEncoder();
  T.onData(function(d){keyed(enc.encode(d),d)});
  T.onBinary(function(d){keyed(Uint8Array.from(d,function(c){return c.charCodeAt(0)}),d)});
  T.onResize(function(s){send({t:"size",cols:s.cols,rows:s.rows})});
  new ResizeObserver(fit).observe(box);
  // pasted text loses its control characters: an ESC in it could end the bracketed paste and run what follows
  box.addEventListener("paste",function(e){e.preventDefault();e.stopPropagation();T.paste(String(e.clipboardData.getData("text/plain")).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,""))},true)}
// the key of this browser: made from the secret the server hands over once, after the person allowed it
var KEY=null;
function store(f){return new Promise(function(ok,no){var r=indexedDB.open("terminal",1);r.onupgradeneeded=function(){r.result.createObjectStore("key")};r.onerror=no;
  r.onsuccess=function(){var d=r.result,t=d.transaction("key","readwrite"),q=f(t.objectStore("key"));t.oncomplete=function(){d.close();ok(q.result)};t.onerror=t.onabort=no}})}
function key(){return KEY?Promise.resolve(KEY):store(function(s){return s.get(1)}).then(function(k){return KEY=k||null},function(){return null})}
function learn(hex){return crypto.subtle.importKey("raw",Uint8Array.from(hex.match(/../g),function(x){return parseInt(x,16)}),{name:"HMAC",hash:"SHA-256"},false,["sign"]).then(function(k){KEY=k;return store(function(s){return s.put(k,1)}).catch(function(){}).then(function(){return k})})}
function proof(k,nonce){return crypto.subtle.sign("HMAC",k,new TextEncoder().encode(nonce)).then(function(b){return Array.from(new Uint8Array(b),hex).join("")})}
function hex(x){return (x+256).toString(16).slice(1)}
// connect(): this page's shell when it still lives, else a new one. only: no new one and no question (a reload)
function connect(only){if(OPENED)return OPENED;OVER=false;
  var p=OPENED=new Promise(function(ok,no){screen();
    var past=0,nonce="",mine=Array.from(crypto.getRandomValues(new Uint8Array(16)),hex).join(""),sure=false,asked=false,w=new WebSocket(WS_AT);w.binaryType="arraybuffer";
    var tell=function(o){if(w.readyState===1)w.send(JSON.stringify(o))},
      hello=function(k){return proof(k,"page "+nonce).then(function(s){tell({t:"open",proof:s,nonce:mine,id:mem("shell"),cols:T.cols,rows:T.rows,only:!!only})})};
    var LATE=[];
    w.onmessage=function(m){
      // nothing is shown before the other end has proved that it is the server that gave out the key
      if(!sure&&(typeof m.data!=="string"||!/^\{"t": "(who|secret|me|refused|stranger)"/.test(m.data))){LATE.push(m);return}
      if(typeof m.data!=="string"){var n=m.data.byteLength,was=past>0;past-=was?n:0;T.write(new Uint8Array(m.data),function(){if(was&&past<=0)MUTE=false;ACK+=n;if(ACK>32768||was){send({t:"drawn",n:ACK});ACK=0}});return}
      var d=JSON.parse(m.data);
      if(d.t==="who"){nonce=d.nonce;key().then(function(k){if(k)return hello(k);if(only){OVER=true;w.close();no("none");return}asked=true;say("allow",true);tell({t:"pair"})})}
      else if(d.t==="secret"&&asked)learn(d.secret).then(hello);
      else if(d.t==="me")proof(KEY,"server "+mine).then(function(s){if(s!==d.proof){w.close();return}sure=true;LATE.splice(0).forEach(function(m){w.onmessage(m)})})
      else if(d.t==="open"){WS=w;HELD=false;ACK=0;mem("shell",d.id);T.reset();past=d.past;MUTE=past>0;say("");ok()} // answers to old questions of the replayed output must not be typed again
      // the shell has shown the command by now, and this page draws it before any key goes through again
      else if(d.t==="put")T.write("",function(){PUT=Date.now();HELD=false;send({t:"shown"});say(d.why||"put");T.focus()})
      else{OVER=true;if(d.t!=="taken"&&d.t!=="refused"&&d.t!=="stranger")mem("shell","");
        // "stranger": this page holds this run's key, so whoever does not know it is not the server that gave it out. It stays
        // with its key and takes no other one; a server started again comes with another address (term.js)
        up("gone");say(d.t,true);no(d.t)}};
    // no new try by itself: a server started again has another address, which the board tells this frame's window (term.js)
    w.onclose=function(){if(WS===w)WS=null;if(OPENED===p)OPENED=null;MUTE=HELD=false;no("closed");if(!OVER){up("gone");say("cut",true)}}});
  p.catch(function(){if(OPENED===p)OPENED=null});return p}
function put(text){if(HELD||Date.now()-PUT<1000)return;if(Date.now()-TYPED<1500){say("typing");return}PUT=Date.now();HELD=true;say("wait",true);send({t:"put",text:String(text)})}
addEventListener("message",function(e){if(e.source!==parent||e.origin!==BOARD||!e.data)return;var d=e.data;
  if(d.t==="look")look(d);
  else if(d.t==="open")connect(d.only).then(function(){up("open");if(!d.only)T.focus()},function(w){if(w==="none")up("none")});
  else if(d.t==="put")connect().then(function(){put(d.text)},function(){})});
up("up")})();
