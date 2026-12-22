/* theme.js: light or dark, the same on every board page. Loaded in <head> before the page draws, so a dark page never
   flashes white. The pick (「컴퓨터 설정에 맞춤」 auto · 「밝게」 light · 「어둡게」 dark) is kept in localStorage; html[data-theme]
   holds the resolved value and graph.css has the colours. The browser's storage event tells every other board page
   (frames too) about a new pick, so they change at once. index.html draws the button. */
var BoardTheme=(function(){
var KEY="boardTheme",root=document.documentElement,sys=matchMedia("(prefers-color-scheme: dark)"),picked="";
function read(){try{var v=localStorage.getItem(KEY);return v==="light"||v==="dark"?v:"auto"}catch(e){return "auto"}}
function apply(){var p=picked||read(),t=p==="auto"?(sys.matches?"dark":"light"):p;
  if(root.getAttribute("data-theme")===t)return;
  // no transition runs while the colours change (graph.css [data-theme-switching], as in the product): the forced style
  // read makes every element take its new colour while transitions are off
  root.setAttribute("data-theme-switching","");root.setAttribute("data-theme",t);
  if(document.body)void getComputedStyle(document.body).color;
  setTimeout(function(){root.removeAttribute("data-theme-switching")},50);
  dispatchEvent(new Event("boardtheme"))}
function set(p){picked=p;try{localStorage.setItem(KEY,p);picked=""}catch(e){}apply()}
sys.addEventListener("change",apply);
addEventListener("storage",function(e){if(e.key===KEY||e.key===null)apply()});
apply();
return {get:function(){return picked||read()},set:set}})();
