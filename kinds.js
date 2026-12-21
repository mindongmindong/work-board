// The kinds of work and their steps (kinds.json).
// server.py reads the same file; this is the page side of its stage_of. A card without "kind" is "code".
var BoardKinds=(function(){
var CODE={name:"코드 고침",tag:"",steps:["접수","조사","고치기","검사","병합 대기","합침","끝남"],run:"고치기",wait:["병합 대기"],pr:true};
var K={code:CODE};
// where branches land (config.json "envs", passed on in live.json): [{branch, name, waits}]
var ENVS=[{branch:"develop",name:"dev"},{branch:"release/",name:"staging",waits:true}],SHIP=null;
function J(u){return fetch(u+"?"+Date.now()).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}
function load(){return Promise.all([J("kinds.json"),J("live.json")]).then(function(x){if(x[0]&&x[0].code)K=x[0];if(x[1]&&x[1].envs&&x[1].envs.length){ENVS=x[1].envs;SHIP=null}})}
function rx(s){return s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}
function shipRe(){return SHIP||(SHIP=new RegExp(["운영","develop 합침"].concat(ENVS.filter(function(e){return e.name}).map(function(e){return rx(e.name)+(e.waits?" 전":" 배포")})).join("|")))}
function of(it){return K[(it&&it.kind)||"code"]||K.code||CODE}
// merged or deployed (server.py SHIPPED): only kinds that go through a PR
function shipped(it){return it.state==="run"&&of(it).pr&&shipRe().test(it.short||"")}
// the step a card is at: done = last, ready = 병합 대기 (or the step before the last), a PR kind past its merge = 합침,
// run = its phase when that is one of its kind's own working steps, otherwise the kind's "run" step; anything else = the first step
function stageOf(it){var k=of(it),s=k.steps,last=s[s.length-1];
  if(it.state==="done")return last;
  if(it.state==="ready")return s.indexOf("병합 대기")>=0?"병합 대기":s[s.length-2];
  if(shipped(it))return s.indexOf("합침")>=0?"합침":last; // a kind without 합침 ends at its merge
  if(it.state==="run")return (s.indexOf(it.phase)>0&&it.phase!==last&&it.phase!=="병합 대기"&&it.phase!=="합침")?it.phase:k.run;
  return s[0]}
// the steps the graph draws on a card's line: a PR kind stops at 병합 대기 (합침 goes on to the PR column), done cards are not drawn
function shown(it){var k=of(it);return k.steps.filter(function(x){return x!=="끝남"&&x!=="합침"})}
// a lone id written as a string (not a list) still counts as one
function ids(x){return x==null||x===""?[]:Array.isArray(x)?x:[x]}
function workersOf(it){return ids(it.dispatch).concat(ids(it.workers))}
function isWait(it,step){return of(it).wait.indexOf(step)>=0}
// a finished card the user put out of sight (status.json "hidden"); a card that is not done again shows despite it
function away(it){return it.state==="done"&&!!it.hidden}
// a topic card (kinds.json "topic"): a long-lived chat room only, never on the kanban · office · graph
function topic(it){return !!(it&&it.kind&&K[it.kind]&&K[it.kind].topic)}
return {envs:function(){return ENVS},load:load,of:of,shipped:shipped,stageOf:stageOf,shown:shown,workersOf:workersOf,isWait:isWait,away:away,topic:topic,all:function(){return K}}})();
