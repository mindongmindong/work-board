// A small Markdown renderer shared by the chat panel (chat.js) and the document viewer (doc.html).
// Text is escaped first; then bold · lists · numbered lists · tables · code · links · quotes · headings.
// md(src) draws headings as bold lines (chat); md(src, true) draws them as <h1>…<h4> (documents).
var BoardMd=(function(){var DOC=false;
function e(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
/* 작은 마크다운 변환기: 글은 먼저 escape, 그다음 굵게 · 목록 · 번호 목록 · 표 · 코드 · 링크 · 인용 · 제목 */
function inline(s){return e(s).split(/(`[^`]+`)/).map(function(p,i){if(i%2)return "<code>"+p.slice(1,-1)+"</code>";
  var links=[];p=p.replace(/\[([^\]]+)\]\(((?:https?:\/\/|file:\/\/|\/|\.\/)[^\s)]+|[\w./-]+\.(?:html|md))\)/g,function(m,t,u){links.push('<a href="'+u+'" target="_blank" rel="noopener">'+t+"</a>");return "\u0000"+(links.length-1)+"\u0000"});
  p=p.replace(/(^|[\s(（])((?:https?|file):\/\/[^\s<)）]+)/g,function(m,a,u){links.push('<a href="'+u+'" target="_blank" rel="noopener">'+u+"</a>");return a+"\u0000"+(links.length-1)+"\u0000"});
  p=p.replace(/\*\*([^*]+)\*\*/g,"<b>$1</b>");
  return p.replace(/\u0000(\d+)\u0000/g,function(m,n){return links[+n]})}).join("")}
function cells(l){return l.trim().replace(/^\|/,"").replace(/\|$/,"").split("|").map(function(c){return c.trim()})}
function md(src,doc){DOC=!!doc;var L=String(src||"").replace(/\r/g,"").split("\n"),out=[],i=0;
  var isUl=function(l){return /^\s*[-*+]\s+/.test(l)},isOl=function(l){return /^\s*\d+[.)]\s+/.test(l)},
      isTbl=function(j){return /^\s*\|.*\|\s*$/.test(L[j])&&j+1<L.length&&/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[j+1])},
      isBlock=function(j){var l=L[j];return /^```/.test(l)||isUl(l)||isOl(l)||/^#{1,6}\s/.test(l)||/^>\s?/.test(l)||isTbl(j)};
  while(i<L.length){var l=L[i];
    if(/^```/.test(l)){var b=[];i++;while(i<L.length&&!/^```/.test(L[i]))b.push(L[i++]);i++;out.push("<pre><code>"+e(b.join("\n"))+"</code></pre>");continue}
    if(isTbl(i)){var h=cells(L[i]);i+=2;var rows=[];while(i<L.length&&/^\s*\|/.test(L[i]))rows.push(cells(L[i++]));
      out.push('<div class="tw"><table><thead><tr>'+h.map(function(c){return "<th>"+inline(c)+"</th>"}).join("")+"</tr></thead><tbody>"+rows.map(function(r){return "<tr>"+h.map(function(_,k){return "<td>"+inline(r[k]||"")+"</td>"}).join("")+"</tr>"}).join("")+"</tbody></table></div>");continue}
    if(isUl(l)||isOl(l)){var ol=isOl(l),start=ol?parseInt(l,10):1,li=[];
      while(i<L.length){var t=L[i],same=ol?isOl(t):isUl(t);
        if(/^\s{2,}\S/.test(t)&&li.length){li[li.length-1]+="<br>"+inline(t.trim().replace(/^([-*+]|\d+[.)])\s+/,""));i++;continue} // an indented line belongs to the item above
        if(!same)break;li.push(inline(t.replace(/^\s*([-*+]|\d+[.)])\s+/,"")));i++}
      out.push((ol?'<ol'+(start!==1?' start="'+start+'"':"")+">":"<ul>")+li.map(function(x){return "<li>"+x+"</li>"}).join("")+(ol?"</ol>":"</ul>"));continue}
    if(/^#{1,6}\s/.test(l)){var lv=l.match(/^#+/)[0].length;out.push(DOC?"<h"+Math.min(lv,4)+">"+inline(l.replace(/^#+\s*/,""))+"</h"+Math.min(lv,4)+">":'<p class="h">'+inline(l.replace(/^#+\s*/,""))+"</p>");i++;continue}
    if(/^>\s?/.test(l)){var q=[];while(i<L.length&&/^>\s?/.test(L[i]))q.push(inline(L[i++].replace(/^>\s?/,"")));out.push("<blockquote>"+q.join("<br>")+"</blockquote>");continue}
    if(/^\s*(-{3,}|\*{3,})\s*$/.test(l)){out.push("<hr>");i++;continue}
    if(!l.trim()){i++;continue}
    var p=[];while(i<L.length&&L[i].trim()&&!(p.length&&isBlock(i)))p.push(inline(L[i++]));out.push("<p>"+p.join("<br>")+"</p>")}
  return out.join("")}
return {md:md,esc:e}})();
