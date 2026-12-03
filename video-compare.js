// Local saved video A/B comparison. No camera or AI is needed.
(()=>{
"use strict";
const $=id=>document.getElementById(id),panel=$("videoCompare");
if(!panel)return;
const side=n=>({n,v:$("vcVideo"+n),file:$("vcFile"+n),pick:$("vcPick"+n),clear:$("vcClear"+n),empty:$("vcEmpty"+n),name:$("vcName"+n),seek:$("vcSeek"+n),time:$("vcTime"+n),solo:$("vcSolo"+n),minus:$("vcMinus"+n),plus:$("vcPlus"+n),mark:$("vcMark"+n),label:$("vcAnchor"+n),url:null,ready:false,anchor:0,generation:0,cleanup:null});
const A=side("A"),B=side("B"),sides=[A,B],common=$("vcSeek");
let opened=false,rate=1,repeating=false,grid=false,pairPlaying=false,pos=0,raf=0,token=0,oldSelected=null,loopPending=false;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const finiteDuration=v=>Number.isFinite(v)&&v>0?v:0;
function commonLength(a,b,sa,sb){return Math.max(0,Math.min(finiteDuration(a)-sa,finiteDuration(b)-sb))}
const length=()=>A.ready&&B.ready?commonLength(A.v.duration,B.v.duration,A.anchor,B.anchor):0;
const both=()=>A.ready&&B.ready&&length()>.001;
const time=v=>(Number.isFinite(v)?v:0).toFixed(1);
function tell(s){$("vcState").textContent=s}
function setTime(s,t){if(s.ready)try{s.v.currentTime=clamp(t,0,s.v.duration)}catch{}}
function pausePair(){token++;pairPlaying=false;loopPending=false;for(const s of sides)s.v.pause();refresh()}
function syncSeek(t){pos=clamp(t,0,length());for(const s of sides)setTime(s,s.anchor+pos);refresh()}
function stopAtEnd(){pausePair();syncSeek(length());tell("おわったよ。もういちど みよう！")}
function refresh(){
 for(const s of sides){
  for(const x of [s.seek,s.solo,s.minus,s.plus,s.mark])x.disabled=!s.ready;
  s.clear.disabled=!s.url;s.seek.max=s.ready?s.v.duration:1;
  s.seek.value=s.ready?s.v.currentTime:0;
  s.time.value=time(s.v.currentTime)+" / "+time(s.ready?s.v.duration:0)+" 秒";
  s.solo.textContent=s.v.paused?"▶":"❚❚";
  s.label.textContent="はじめ："+time(s.anchor)+" 秒";
 }
 const ok=both(),len=length();
 for(const id of ["vcPlay","vcPause","vcStart","vcPrev","vcNext","vcResetMarks"])$(id).disabled=!ok;
 common.disabled=!ok;common.max=ok?len:1;common.value=clamp(pos,0,len);
 $("vcTime").value=time(pos)+" / "+time(len)+" 秒";
 $("vcPlay").disabled=!ok||pairPlaying;$("vcPause").disabled=!ok||!pairPlaying;
}
function clearSide(s){
 s.generation++;if(s.cleanup){s.cleanup();s.cleanup=null}
 s.ready=false;s.anchor=0;s.v.pause();s.v.removeAttribute("src");s.v.load();
 if(s.url)URL.revokeObjectURL(s.url);s.url=null;s.file.value="";
 s.empty.hidden=false;s.name.textContent="まだ えらんでいないよ";
}
function clearAll(){pausePair();for(const s of sides)clearSide(s);pos=0;refresh();tell("2つの どうがを えらんでね")}
function load(s,file){
 if(!file)return;pausePair();clearSide(s);pos=0;refresh();
 if(file.type&&!file.type.startsWith("video/")&&file.type!=="application/octet-stream"){s.name.textContent="どうがの ファイルを えらんでね";return}
 const gen=s.generation;
 s.url=URL.createObjectURL(file);s.name.textContent="よみこみ中…";tell("どうがを よみこんでいるよ");
 let timer;
 const cleanup=()=>{clearTimeout(timer);s.v.removeEventListener("loadedmetadata",ready);s.v.removeEventListener("error",failed)};
 const failed=()=>{if(gen!==s.generation)return;clearSide(s);s.name.textContent="この どうがは ひらけないよ";tell("べつの どうがを えらんでね（MP4など）");refresh()};
 const ready=()=>{if(gen!==s.generation)return;if(!finiteDuration(s.v.duration)){failed();return}cleanup();s.cleanup=null;s.ready=true;s.anchor=0;s.empty.hidden=true;s.name.textContent=file.name;s.v.playbackRate=rate;pos=0;refresh();tell(both()?"2つ そろったよ！":"もう1つ えらぼう")};
 s.cleanup=cleanup;s.v.addEventListener("loadedmetadata",ready);s.v.addEventListener("error",failed);timer=setTimeout(failed,25000);s.v.src=s.url;s.v.load();
}
function setRate(v){rate=v;for(const s of sides)s.v.playbackRate=v;for(const b of $("vcSpeeds").children)b.setAttribute("aria-pressed",String(Number(b.dataset.vcRate)===v))}
async function startPair(){
 if(!both())return;
 pausePair();if(pos>=length()-.025)pos=0;syncSeek(pos);
 const t=++token;pairPlaying=true;loopPending=false;refresh();
 for(const s of sides){s.v.muted=true;s.v.playbackRate=rate}
 // Both play requests are initiated in the same user action.
 try{await Promise.all(sides.map(s=>s.v.play()));if(t!==token)return;tell("いっしょに さいせい中")}
 catch(e){if(t!==token)return;pausePair();tell("さいせい できなかったよ。もういちど おしてね。");console.warn(e)}
}
function mark(s){
 if(!s.ready)return;pausePair();s.anchor=clamp(s.v.currentTime,0,Math.max(0,s.v.duration-.05));pos=0;
 refresh();tell("はじめの いちを きめたよ。いっしょに さいせいしよう。");
}
function individualSeek(s,t){pausePair();setTime(s,t);refresh();tell("ここから を おすと はじめを そろえられるよ")}
for(const s of sides){
 s.pick.onclick=()=>s.file.click();
 s.file.onchange=()=>{const f=s.file.files?.[0];if(f)load(s,f);s.file.value=""};
 s.clear.onclick=()=>{pausePair();clearSide(s);pos=0;refresh();tell("べつの どうがを えらぼう")};
 s.solo.onclick=async()=>{if(!s.ready)return;const wasPlaying=!s.v.paused&&!pairPlaying;pausePair();if(wasPlaying)return;try{if(s.v.ended)setTime(s,0);await s.v.play();refresh()}catch{tell("さいせい できなかったよ")}};
 s.seek.oninput=()=>individualSeek(s,Number(s.seek.value));
 s.minus.onclick=()=>individualSeek(s,s.v.currentTime-.1);
 s.plus.onclick=()=>individualSeek(s,s.v.currentTime+.1);
 s.mark.onclick=()=>mark(s);
 s.v.addEventListener("timeupdate",()=>{if(opened)refresh()});
 s.v.addEventListener("pause",()=>{if(opened)refresh()});
 s.v.addEventListener("play",()=>{if(opened)refresh()});
 s.v.addEventListener("error",()=>{if(s.ready){pausePair();clearSide(s);s.name.textContent="この どうがは さいせいできないよ";tell("べつの どうがを えらんでね");refresh()}});
}
$("vcPlay").onclick=startPair;$("vcPause").onclick=()=>{pausePair();tell("とめたよ")};
$("vcStart").onclick=()=>{pausePair();syncSeek(0);tell("はじめに もどったよ")};
$("vcPrev").onclick=()=>{pausePair();syncSeek(pos-1/30)};
$("vcNext").onclick=()=>{pausePair();syncSeek(pos+1/30)};
common.oninput=()=>{const t=Number(common.value);pausePair();syncSeek(t)};
$("vcResetMarks").onclick=()=>{pausePair();for(const s of sides)s.anchor=0;syncSeek(0);tell("2つの はじめを もどしたよ")};
for(const b of $("vcSpeeds").children)b.onclick=()=>setRate(Number(b.dataset.vcRate));
$("vcLoop").onclick=()=>{repeating=!repeating;$("vcLoop").setAttribute("aria-pressed",String(repeating))};
$("vcGrid").onclick=()=>{grid=!grid;$("vcGrid").setAttribute("aria-pressed",String(grid));for(const el of panel.querySelectorAll(".vc-grid"))el.hidden=!grid};
$("vcFull").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(panel.requestFullscreen)await panel.requestFullscreen();else tell("この ききは ぜんがめんに たいおうしていないよ")}catch{tell("ぜんがめんに できなかったよ")}};
function tick(){
 if(!opened)return;
 if(pairPlaying&&both()&&!loopPending){
  const len=length();
  // Use video A as the master; allow a little drift to avoid constant seeking.
  pos=clamp(A.v.currentTime-A.anchor,0,len);
  if(A.v.ended||B.v.ended||pos>=len-.025||B.v.currentTime-B.anchor>=len-.015){
   if(repeating){loopPending=true;syncSeek(0);const t=token;Promise.all(sides.map(s=>s.v.play())).then(()=>{if(t===token)loopPending=false}).catch(()=>{if(t===token)pausePair()})}else stopAtEnd();
  }else if(!A.v.seeking&&!B.v.seeking&&A.v.readyState>=2&&B.v.readyState>=2&&Math.abs((B.v.currentTime-B.anchor)-pos)>.18)setTime(B,B.anchor+pos);
 }
 refresh();raf=requestAnimationFrame(tick)
}
const card=document.createElement("button");card.type="button";card.className="mode";card.id="vcMode";card.dataset.mode="saved-video";card.setAttribute("aria-pressed","false");
card.innerHTML='<svg class="vc-preview" viewBox="0 0 240 114" aria-hidden="true"><rect x="7" y="7" width="110" height="100" rx="7" fill="#d6ebe2"/><rect x="123" y="7" width="110" height="100" rx="7" fill="#f2e5d5"/><path d="M12 93H112M128 93H228" stroke="#91ada3" stroke-width="1.5"/><text x="15" y="22" fill="#176d70" font-size="12" font-weight="bold">A</text><text x="131" y="22" fill="#a85427" font-size="12" font-weight="bold">B</text><g class="moving-a" stroke="#176d70" stroke-width="7" stroke-linecap="round" fill="none"><circle cx="62" cy="36" r="7" fill="#176d70" stroke="none"/><path d="M62 48V67M62 52L46 42M62 52L80 37M62 67L48 83M62 67L82 80"/></g><g class="moving-b" stroke="#a85427" stroke-width="7" stroke-linecap="round" fill="none"><circle cx="178" cy="36" r="7" fill="#a85427" stroke="none"/><path d="M178 48V67M178 52L163 32M178 52L196 32M178 67L161 80M178 67L197 83"/></g></svg><span>2つの <ruby>動画<rt>どうが</rt></ruby></span><small>とった どうがを くらべる</small>';
$("cards").append(card);
function open(){
 if(opened){panel.scrollIntoView({block:"start",behavior:"smooth"});return}
 opened=true;oldSelected=$("cards").querySelector('button[aria-pressed="true"]:not(#vcMode)');
 window.dispatchEvent(new Event("form-no-tane:stop-camera"));
 for(const b of $("cards").querySelectorAll(".mode"))b.setAttribute("aria-pressed",String(b===card));
 $("cameraStudio").hidden=true;$("cameraControls").hidden=true;$("videoCompareLaunch").hidden=true;panel.hidden=false;
 refresh();panel.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});raf=requestAnimationFrame(tick)
}
function close(scroll=true){
 if(!opened)return;opened=false;cancelAnimationFrame(raf);clearAll();
 if(document.fullscreenElement===panel)document.exitFullscreen().catch(()=>{});
 card.setAttribute("aria-pressed","false");if(oldSelected)oldSelected.setAttribute("aria-pressed","true");
 panel.hidden=true;$("cameraStudio").hidden=false;$("cameraControls").hidden=false;$("videoCompareLaunch").hidden=false;
 if(scroll)$("cameraStudio").scrollIntoView({block:"start",behavior:"smooth"});
}
card.onclick=open;$("videoCompareLaunch").onclick=open;$("vcBack").onclick=()=>close();
$("cards").addEventListener("click",e=>{const b=e.target.closest(".mode");if(opened&&b&&b!==card)close(false)},true);
$("reset").addEventListener("click",e=>{if(!opened)return;e.stopImmediatePropagation();if(confirm("2つの どうがを このアプリから はずす？"))clearAll()},true);
document.addEventListener("visibilitychange",()=>{if(document.hidden&&opened)pausePair()});
window.addEventListener("pagehide",()=>{if(opened)clearAll()});
refresh();
})();