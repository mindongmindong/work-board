// A small Markdown renderer shared by the chat panel (chat.js) and the document viewer (doc.html).
// Text is escaped first; then bold · lists · numbered lists · tables · code · links · quotes · headings.
// md(src) draws headings as bold lines (chat); md(src, true) draws them as <h1>…<h4> (documents).
// Code is something to copy: a ``` block is a box with 「복사」 (and 「터미널에 넣기」 when it is a shell command and the page
// has a terminal, term.js), a short `code` copies when pressed. The box's looks are in graph.css, the presses at the end here.
var BoardMd=(function(){var DOC=false;
function e(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
/* 작은 마크다운 변환기: 글은 먼저 escape, 그다음 굵게 · 목록 · 번호 목록 · 표 · 코드 · 링크 · 인용 · 제목 */
function inline(s){return e(s).split(/(```[^`]+```|``[^`]+``|`[^`]+`)/).map(function(p,i){if(i%2)return '<code class="cpy" title="눌러서 복사">'+p.replace(/^`+ ?| ?`+$/g,"")+"</code>";
  var links=[];p=p.replace(/\[([^\]]+)\]\(((?:https?:\/\/|file:\/\/|\/|\.\/)[^\s)]+|[\w./-]+\.(?:html|md))\)/g,function(m,t,u){links.push('<a href="'+u+'" target="_blank" rel="noopener">'+t+"</a>");return "\u0000"+(links.length-1)+"\u0000"});
  p=p.replace(/(^|[\s(（])((?:https?|file):\/\/[^\s<)）]+)/g,function(m,a,u){links.push('<a href="'+u+'" target="_blank" rel="noopener">'+u+"</a>");return a+"\u0000"+(links.length-1)+"\u0000"});
  p=p.replace(/\*\*([^*]+)\*\*/g,"<b>$1</b>");
  return p.replace(/\u0000(\d+)\u0000/g,function(m,n){return links[+n]})}).join("")}
function cells(l){return l.trim().replace(/^\|/,"").replace(/\|$/,"").split("|").map(function(c){return c.trim()})}
// a ``` line: [indent, marks, word after them]
function fence(l){var m=/^(\s*)(`{3,}|~{3,})([^`]*)$/.exec(l||"");return m&&{n:m[1].replace(/\t/g,"    ").length,m:m[2],lang:m[3].trim().split(/\s+/)[0].toLowerCase()}}
function ind(l){return /^\s*/.exec(l)[0].replace(/\t/g,"    ").length}
// the box's text: no empty lines around it, and without the indent every line shares
function tidy(b){b=b.slice();while(b.length&&!b[0].trim())b.shift();while(b.length&&!b[b.length-1].trim())b.pop();
  var n=b.reduce(function(a,l){return l.trim()?Math.min(a,/^[ \t]*/.exec(l)[0].length):a},1e9);
  return b.map(function(l){return l.slice(l.trim()?n:0).replace(/\s+$/,"")}).join("\n")}
// a shell command: said so after the marks, or (nothing said) the first line starts like one
var SH=/^(sh|bash|zsh|shell|console|terminal)$/,CMD=/^(cd|ls|git|gh|npm|npx|pnpm|yarn|corepack|node|python3?|pip3?|uv|brew|curl|wget|ssh|scp|rsync|docker|kubectl|helm|aws|gcloud|terraform|tsh|psql|mysql|redis-cli|launchctl|open|cat|tail|head|grep|rg|find|sed|awk|mkdir|cp|mv|rm|ln|chmod|kill|pkill|lsof|ps|echo|export|source|sudo|bash|sh|zsh|tmux|make|orca|claude|codex|twg|mvn|gradle|cargo|go|java|defaults|xcode-select|pbcopy|pbpaste)$/;
function shell(lang,t){if(lang)return SH.test(lang);
  var f=(t.split("\n").filter(function(l){return l.trim()&&!/^\s*#/.test(l)})[0]||"").trim().split(/\s+/),w=f[0]||"";
  while(/^[A-Za-z_]\w*=\S*$/.test(w)&&f.length>1){f.shift();w=f[0]}
  return CMD.test(w)||/^(\.{1,2}|~)\/[\w.\/-]+$/.test(w)||/^[\w.\/~-]+\/[\w.-]+\.(sh|py|rb|command)$/.test(w)||/^gradlew$/.test(w)}
function box(b,lang){var t=tidy(b);if(!t)return "";
  return '<div class="cbox"'+(shell(lang,t)?" data-sh":"")+'><div class="cbb"><button type="button" class="cbt trm" data-toterm>터미널에 넣기</button><button type="button" class="cbt" data-copy aria-live="polite">복사</button></div><pre><code>'+e(t)+"</code></pre></div>"}
// What an answer asks the person: a line that is only the heading 「정할 것」 and the numbered questions under it. Around
// the words it may have heading or bold marks, a colon, a count (「정할 것 2개」 · 「정할 것 (3/4)」), a note in brackets and a
// time word before (「아침에 정할 것」); the words inside a sentence or a list item are no heading (lead/guard.py has the same line).
// {at: where the heading starts, items: [{no, rec: it names a recommendation}]}, null without a question.
var ASKH=/^[ \t>]*(?:#{1,6}[ \t]+)?(?:\*\*)?[ \t]*(?:(?:아침에|오늘|지금|내일|먼저)[ \t]+)?정할 것(?:[ \t]*\d+[ \t]*(?:개|건|가지)?)?[ \t]*[:：]?(?:\*\*)?[ \t]*(?:\([^()\n]*\))?[ \t]*[:：]?(?:\*\*)?[ \t]*[:：]?[ \t]*\r?$/m;
// the next part of an answer ends the questions: a heading, or a line that is only bold words (server.py NEXT_HEAD, lead/guard.py)
var NEXTH=/^(?:[ \t]{0,3}#{1,6}[ \t]+\S|\*\*(?!추천|근거)[^*\n]+\*\*[ \t]*[:：]?[ \t]*\r?$)/m;
function asks(src){var s=String(src||""),t=s.replace(/^[ \t]*```[\s\S]*?^[ \t]*```/gm,function(m){return m.replace(/[^\n]/g," ")}),h=ASKH.exec(t);if(!h)return null;
  var r=t.slice(h.index+h[0].length),z=NEXTH.exec(r),p=(z?r.slice(0,z.index):r).split(/^\s*(\d+)[.)]\s+/m),l=[];for(var i=1;i<p.length;i+=2)l.push({no:+p[i],rec:/추천(?!\s*(?:은|이)?\s*[:：]?\s*(?:없(?:음|습|다|어|는)|아직))/.test(p[i+1])});
  return l.length?{at:h.index,items:l}:null}
function md(src,doc){DOC=!!doc;var L=String(src||"").replace(/\r/g,"").split("\n"),out=[],i=0;
  var isUl=function(l){return /^\s*[-*+]\s+/.test(l)},isOl=function(l){return /^\s*\d+[.)]\s+/.test(l)},
      isTbl=function(j){return /^\s*\|.*\|\s*$/.test(L[j])&&j+1<L.length&&/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[j+1])},
      // the lines of the box opened at line i (i ends after it). Without its closing marks a box in a list item (own) ends
      // where the item ends, any other at the end of the text
      take=function(f,own){var b=[],end=function(l){var x=fence(l);return x&&!x.lang&&x.m[0]===f.m[0]&&x.m.length>=f.m.length},out=function(l){return own&&l.trim()&&ind(l)<f.n&&(isUl(l)||isOl(l))},j=i;
        while(j<L.length&&!end(L[j])&&!out(L[j]))j++;var shut=j<L.length&&end(L[j]);
        while(i<L.length&&(shut?i<j:!(own&&L[i].trim()&&ind(L[i])<f.n)))b.push(L[i++]);if(shut)i++;return box(b,f.lang)},
      isBlock=function(j){var l=L[j];return !!fence(l)||isUl(l)||isOl(l)||/^#{1,6}\s/.test(l)||/^>\s?/.test(l)||isTbl(j)};
  while(i<L.length){var l=L[i];
    var fc=fence(l);if(fc){i++;out.push(take(fc,fc.n>0));continue}
    if(isTbl(i)){var h=cells(L[i]);i+=2;var rows=[];while(i<L.length&&/^\s*\|/.test(L[i]))rows.push(cells(L[i++]));
      out.push('<div class="tw"><table><thead><tr>'+h.map(function(c){return "<th>"+inline(c)+"</th>"}).join("")+"</tr></thead><tbody>"+rows.map(function(r){return "<tr>"+h.map(function(_,k){return "<td>"+inline(r[k]||"")+"</td>"}).join("")+"</tr>"}).join("")+"</tbody></table></div>");continue}
    if(isUl(l)||isOl(l)){var ol=isOl(l),start=ol?parseInt(l,10):1,li=[],
        add=function(h){var k=li.length-1;li[k]+=(li[k]&&!/<\/div>$/.test(li[k])&&!/^<div/.test(h)?"<br>":"")+h};
      while(i<L.length){var t=L[i],same=ol?isOl(t):isUl(t),ff=li.length&&fence(t);
        if(ff&&ff.n){i++;add(take(ff,true));continue} // a box inside the item
        if(/^\s{2,}\S/.test(t)&&li.length){add(inline(t.trim().replace(/^([-*+]|\d+[.)])\s+/,"")));i++;continue} // an indented line belongs to the item above
        if(!t.trim()&&li.length){var nx=i;while(nx<L.length&&!L[nx].trim())nx++; // an empty line inside the item: only when the item goes on with a box, or after one
          if(nx<L.length&&(ind(L[nx])>=2&&(fence(L[nx])||/<\/div>$/.test(li[li.length-1]))||/<\/div>$/.test(li[li.length-1])&&(ol?isOl(L[nx]):isUl(L[nx])))){i=nx;continue}}
        if(!same)break;var it=t.replace(/^\s*([-*+]|\d+[.)])\s+/,""),fi=fence(it);i++;
        if(fi){fi.n=2;li.push(take(fi,true))}else li.push(inline(it))}
      out.push((ol?'<ol'+(start!==1?' start="'+start+'"':"")+">":"<ul>")+li.map(function(x){return "<li>"+x+"</li>"}).join("")+(ol?"</ol>":"</ul>"));continue}
    if(/^#{1,6}\s/.test(l)){var lv=l.match(/^#+/)[0].length;out.push(DOC?"<h"+Math.min(lv,4)+">"+inline(l.replace(/^#+\s*/,""))+"</h"+Math.min(lv,4)+">":'<p class="h">'+inline(l.replace(/^#+\s*/,""))+"</p>");i++;continue}
    if(/^>\s?/.test(l)){var q=[];while(i<L.length&&/^>\s?/.test(L[i]))q.push(L[i++].replace(/^>\s?/,""));out.push("<blockquote>"+(q.some(fence)?md(q.join("\n"),doc):q.map(inline).join("<br>"))+"</blockquote>");continue}
    if(/^\s*(-{3,}|\*{3,})\s*$/.test(l)){out.push("<hr>");i++;continue}
    if(!l.trim()){i++;continue}
    var p=[];while(i<L.length&&L[i].trim()&&!(p.length&&isBlock(i)))p.push(inline(L[i++]));out.push("<p>"+p.join("<br>")+"</p>")}
  return out.join("")}
/* 복사: in place, 「복사됨」 for a moment. Only a real press (isTrusted) copies or goes to the terminal. */
function old(t){var a=document.createElement("textarea"),f=document.activeElement;a.value=t;a.style.cssText="position:fixed;opacity:0";document.body.appendChild(a);a.select();var ok=false;try{ok=document.execCommand("copy")}catch(x){}a.remove();if(f&&f.focus)f.focus({preventScroll:true});return ok}
function copy(t){var no=function(){if(!old(t))throw 0};return navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(t).catch(no):new Promise(function(r){no();r()})}
if(typeof document!=="undefined")document.addEventListener("click",function(ev){if(!ev.isTrusted||!ev.target.closest)return;
  var b=ev.target.closest(".cbox [data-copy],.cbox [data-toterm]"),c=!b&&ev.target.closest("code.cpy");
  if(c&&!(getSelection()||{isCollapsed:true}).isCollapsed)return; // dragging over it to pick a part
  if(!b&&!c)return;ev.preventDefault();ev.stopPropagation();
  if(b&&b.hasAttribute("data-toterm")){if(window.boardTerm)boardTerm.put(b.closest(".cbox").querySelector("code").textContent);return}
  var el=b||c,say=function(ok){clearTimeout(el._t);el.classList.toggle("did",ok);el.classList.toggle("bad",!ok);if(b)b.textContent=ok?"복사됨":"복사 안 됨";
    el._t=setTimeout(function(){el.classList.remove("did","bad");if(b)b.textContent="복사"},1500)};
  copy(b?b.closest(".cbox").querySelector("code").textContent:c.textContent).then(function(){say(true)},function(){say(false)})},true);
return {md:md,esc:e,asks:asks}})();
if(typeof module!=="undefined")module.exports=BoardMd;
