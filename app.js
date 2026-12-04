// Form no Tane — local-only capture, analysis and playback.
const $=id=>document.getElementById(id);
const screen=$("screen"), ctx=screen.getContext("2d"), video=$("source"), capture=document.createElement("canvas"), cc=capture.getContext("2d",{willReadFrequently:true});
const maskCanvas=document.createElement("canvas"), mc=maskCanvas.getContext("2d"), motionCanvas=document.createElement("canvas"), motionCtx=motionCanvas.getContext("2d",{willReadFrequently:true});
motionCanvas.width=24;motionCanvas.height=16;
const modes=[
 ["delay","おくれて見る","すこし まえの うごき","おくれて <ruby>見<rt>み</rt></ruby>る"],
 ["shadow","かげを ならべる","いくつもの かげで みる"],
 ["pose","ほねで みる","からだの まがりかた"],
 ["trail","きせきを みる","うごいた みちすじ"],
 ["angle","かどを はかる","ひじ・ひざの かど"],
 ["sequence","れんぞく しゃしん","いくつかの コマを ならべる","れんぞく <ruby>写真<rt>しゃしん</rt></ruby>"],
 ["cutout","ひとだけ","うしろを けして みる"],
 ["compare","くらべる","まえと いまを くらべる"],
 ["overlay","かさねる","まえの ほねと くらべる"],
 ["dual","いまと まえ","いま・すこし まえ"],
];
const aiModes=new Set(["shadow","pose","trail","angle","cutout","overlay"]);
const edges=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32],[0,11],[0,12]];
const tips={
 "自由":"じぶんの うごきで きづいたことを さがそう。",
 "マット":"からだの まるまりかた、てを つく ばしょを みよう。",
 "とびばこ":"ふみきり、てを つく ばしょ、ちゃくちを みよう。",
 "はばとび":"うでの ふりと ひざの まがりを みよう。",
 "なわとび":"とぶ リズムと うでの いちを みよう。",
 "ボール":"うでと からだの ひねりを みよう。",
 "かけっこ":"うでの ふりと あしの はこびを みよう。",
 "ダンス":"ポーズと リズムを くらべよう。",
 "きんトレ":"ゆっくり うごいて かたちを くらべよう。"
};
let mode="delay",delay=5,speed=1,count=5,interval=.3,part="こし",sport="自由",mirror=false,grid=false,loop=true,auto=false,blur=false;
let stream=null, demoOn=false, starting=false, facing="environment", running=false, frames=[], clip=[], refFrame=null, refClip=[], index=0, paused=false, playing=false, drawMode=false, strokes=[], activeStroke=null, lastCapture=0,lastPlayback=0, startAt=0, lastAi=0, model=null, modelPromise=null, aiState="idle", latestMotion=null, motionBegin=0,lastMotion=0, moving=false,renderSerial=0, raf=0, rendered=null, session=0, lastInferTimestamp=0, lastAuto=0;
let segmenter=null,segmenterPromise=null,segmentState="idle",segmentError="",segmentGeneration=0;
const tintCanvas=document.createElement("canvas"),tintCtx=tintCanvas.getContext("2d");
const shadowColors=["#a2c5ee","#79a8e4","#517ed0","#3757aa","#168b84"];
const maskModes=new Set(["shadow","cutout"]);
let sourceKind="home",filePose=null,filePosePromise=null,filePoseState="idle",filePoseGeneration=0;
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
function say(s){$("hint").textContent=s}
function status(s){$("status").textContent=s}
function toggle(id,v){$(id).setAttribute("aria-pressed",String(v))}
function options(id,values,current,cb,format=v=>String(v)){const el=$(id);el.replaceChildren();for(const v of values){const b=document.createElement("button");b.type="button";b.textContent=format(v);b.setAttribute("aria-pressed",String(v===current));b.onclick=()=>{cb(v);for(const x of el.children)x.setAttribute("aria-pressed",String(x===b))};el.append(b)}}
options("delays",[0,3,5,10,15,30,60],delay,v=>{delay=v;renderCurrent()},v=>v===0?"いま":v+" 秒");
options("speeds",[.25,.5,.75,1],speed,v=>{speed=v},v=>v===1?"ふつう":v+" ×");
options("counts",[3,5,8,12],count,v=>{count=v;renderCurrent()},v=>v+" こ");
options("intervals",[.1,.2,.3,.5,1],interval,v=>{interval=v;renderCurrent()},v=>v+" 秒");
options("parts",["あたま","みぎて","ひだりて","こし","みぎあし","ひだりあし"],part,v=>{part=v;renderCurrent()});
options("sports",Object.keys(tips),sport,v=>{$("sportTip").textContent=tips[v];sport=v},v=>v==="自由"?"じゆう":v);$("sportTip").textContent=tips[sport];
function choose(m){const old=mode;mode=m;if(sourceKind==="file"&&running){playing=false;if(m==="shadow"&&clip.length&&clip[index].t-clip[0].t<(count-1)*interval*1000){const target=nearest(clip,clip[0].t+(count-1)*interval*1000);index=Math.max(0,clip.indexOf(target))}syncButtons()}if(m==="shadow"&&old!=="shadow"){delay=0;for(const b of $("delays").children)b.setAttribute("aria-pressed",String(b.textContent==="いま"))}
 if(maskModes.has(m)&&!demoOn&&running)loadSegmenter();for(const b of $("cards").children)b.setAttribute("aria-pressed",String(b.dataset.mode===m));$("shadowSettings").hidden=m!=="shadow";$("trackSettings").hidden=m!=="trail";if(aiModes.has(m)&&!maskModes.has(m)&&!demoOn&&running)loadAI();if(m==="compare"&&!refFrame)say("☆ まえの うごきを おしてから、もういちど やってみよう。");else if(m==="overlay"&&!refFrame)say("ほねで みる → ☆ まえの うごき → かさねる。");else if(sourceKind!=="file"&&aiModes.has(m)&&!maskModes.has(m)&&paused&&!demoOn&&!clip[index]?.pose)say("AI の じゅんびが できたら、もういちど うごいてみよう。");else if(m==="shadow")say(sourceKind==="file"?"さいせい・コマおくりで かげを みよう。":"カメラを うごかさず、からだを うごかそう。むかしの かげは うすいよ。");else say(modes.find(v=>v[0]===m)[2]);renderCurrent()}
const mini=[];
for(const [m,title,sub,ruby] of modes){const b=document.createElement("button");b.className="mode";b.dataset.mode=m;b.setAttribute("aria-pressed",String(mode===m));const c=document.createElement("canvas");c.width=240;c.height=114;c.setAttribute("aria-hidden","true");const label=document.createElement("span");label.innerHTML=ruby||title;const desc=document.createElement("small");desc.textContent=sub;b.append(c,label,desc);b.onclick=()=>choose(m);$("cards").append(b);mini.push([c,m])}
function samplePose(t){const phase=((t%2.4)+2.4)%2.4/2.4, p=phase*Math.PI*2, jump=Math.max(0,Math.sin(p))*.23,x=.28+.44*phase, y=.58-jump;
const q=Array.from({length:33},()=>({x,y,visibility:1}));const put=(i,dx,dy)=>q[i]={x:x+dx,y:y+dy,visibility:1};const s=Math.sin(p);put(0,0,-.24);put(11,-.048,-.13);put(12,.048,-.13);put(13,-.09,-.04-.13*s);put(14,.09,-.04-.13*s);put(15,-.13,.02-.22*s);put(16,.13,.02-.22*s);put(23,-.037,.05);put(24,.037,.05);put(25,-.06-.025*s,.16);put(26,.06+.025*s,.16);put(27,-.09,.28);put(28,.09,.28);put(31,-.12,.29);put(32,.12,.29);return q}
function line(g,a,b,w,h,color,width){if(!a||!b||a.visibility<.35||b.visibility<.35)return;g.strokeStyle=color;g.lineWidth=width;g.lineCap="round";g.beginPath();g.moveTo(a.x*w,a.y*h);g.lineTo(b.x*w,b.y*h);g.stroke()}
function figure(g,p,w,h,color,width,points=false){if(!p)return;for(const [a,b] of edges)line(g,p[a],p[b],w,h,color,width);if(points){g.fillStyle="#ffd66a";for(const i of [0,11,12,13,14,15,16,23,24,25,26,27,28]){const a=p[i];if(a&&a.visibility>=.35){g.beginPath();g.arc(a.x*w,a.y*h,Math.max(2,w*.006),0,Math.PI*2);g.fill()}}}else{const a=p[0];g.fillStyle=color;g.beginPath();g.arc(a.x*w,a.y*h,h*.062,0,Math.PI*2);g.fill()}}
function miniBg(g,w,h){g.fillStyle="#e1ede4";g.fillRect(0,0,w,h);g.strokeStyle="#94b6ad";g.lineWidth=1;g.beginPath();g.moveTo(0,h*.9);g.lineTo(w,h*.9);g.stroke()}
function miniRender(t){for(const [c,m] of mini){const g=c.getContext("2d"),w=c.width,h=c.height;miniBg(g,w,h);const p=samplePose(t);if(m==="shadow"){for(let i=4;i>=0;i--){g.globalAlpha=(5-i)/6;figure(g,samplePose(t-i*.16),w,h,"#20766c",7)}g.globalAlpha=1}else if(m==="sequence"){for(let i=0;i<3;i++){g.save();g.translate(w*i/3,0);figure(g,samplePose(t-i*.3),w/3,h,"#186d69",4);g.restore()}}else if(m==="compare"||m==="dual"){g.save();g.scale(.5,1);figure(g,samplePose(t-.5),w,h,"#7c9b9b",7);g.translate(w,0);figure(g,p,w,h,"#176d70",7);g.restore();g.fillStyle="#b1cbc1";g.fillRect(w/2,0,2,h)}else if(m==="overlay"){figure(g,samplePose(t-.25),w,h,"#9eafa9",5,true);figure(g,p,w,h,"#147a72",4,true)}else{figure(g,p,w,h,m==="cutout"?"#173c48":"#20766c",m==="pose"||m==="angle"?3:8,m==="pose"||m==="angle");if(m==="trail"){g.beginPath();for(let i=20;i>=0;i--){const a=samplePose(t-i*.035)[23];if(i===20)g.moveTo(a.x*w,a.y*h);else g.lineTo(a.x*w,a.y*h)}g.strokeStyle="#d68136";g.lineWidth=3;g.stroke()}if(m==="angle"){const a=p[25];g.fillStyle="#bd6d28";g.font="bold 15px sans-serif";g.fillText("角度",a.x*w+8,a.y*h)}if(m==="delay"){g.fillStyle="#173c48";g.font="bold 12px sans-serif";g.fillText("−5 s",8,16)}}}}
let lastMini=0;function animateMini(t){if(t-lastMini>100){miniRender(reduced?900:t/1000);lastMini=t}requestAnimationFrame(animateMini)}requestAnimationFrame(animateMini);
async function loadAI(){if(sourceKind==="file")return loadFilePose();if(model)return model;if(modelPromise)return modelPromise;aiState="loading";status("AI を じゅんび中…");say("すこし まってね。カメラは そのまま つかえるよ。");modelPromise=(async()=>{try{const base="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";let pkg;try{pkg=await import(base+"/vision_bundle.mjs")}catch{pkg=await import(base+"/vision_bundle.js")}const {FilesetResolver,PoseLandmarker}=pkg;const vision=await FilesetResolver.forVisionTasks(base+"/wasm");const opts={baseOptions:{modelAssetPath:"https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"},runningMode:"VIDEO",numPoses:1,outputSegmentationMasks:true,minPoseDetectionConfidence:.45,minPosePresenceConfidence:.45,minTrackingConfidence:.45};try{model=await PoseLandmarker.createFromOptions(vision,{...opts,baseOptions:{...opts.baseOptions,delegate:"GPU"}})}catch{model=await PoseLandmarker.createFromOptions(vision,{...opts,baseOptions:{...opts.baseOptions,delegate:"CPU"}})}aiState="ready";if(running){status("AI OK");say("ぜんしんを うつして、もういちど うごいてみよう。")}return model}catch(e){console.warn(e);aiState="failed";if(running){status("AI を つかえない");say("AI の じゅんびが できなかったよ。ネットにつないで カードを もういちど おしてね。ふつうの カメラは つかえるよ。")}return null}finally{modelPromise=null}})();return modelPromise}
// Segmentation is independent of pose: a person mask is available even
// when an elbow or knee cannot be tracked. IMAGE mode allows older frames.
async function loadSegmenter(){
 if(segmenter)return segmenter;
 if(segmenterPromise)return segmenterPromise;
 segmentState="loading";segmentError="";if(running){status("かげの AI を じゅんび中…");say("かげの AI を じゅんびしているよ。")}
 segmenterPromise=(async()=>{try{
  const base="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
  let pkg;try{pkg=await import(base+"/vision_bundle.mjs")}catch{pkg=await import(base+"/vision_bundle.js")}
  const vision=await pkg.FilesetResolver.forVisionTasks(base+"/wasm");
  const opts={baseOptions:{modelAssetPath:"https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",delegate:"CPU"},runningMode:"IMAGE",outputCategoryMask:false,outputConfidenceMasks:true};
  try{segmenter=await pkg.ImageSegmenter.createFromOptions(vision,opts)}
  catch{segmenter=await pkg.ImageSegmenter.createFromOptions(vision,{...opts,baseOptions:{...opts.baseOptions,delegate:"GPU"}})}
  segmentState="ready";segmentGeneration++;if(running&&maskModes.has(mode)){status("かげの AI OK");say("ぜんしんを うつして うごいてみよう。");renderCurrent()}return segmenter;
 }catch(e){console.warn("Person segmentation unavailable",e);segmentState="failed";segmentError=String(e);if(running&&maskModes.has(mode)){status("かげ AI: べつの方法を じゅんび");say("かげの AI が つかえないので、ほねの AI で ためすよ。");await loadAI();renderCurrent()}return null}finally{segmenterPromise=null}})();
 return segmenterPromise;
}
function getMask(mask){
 if(!mask)return null;
 const w=mask.width,h=mask.height,data=mask.getAsFloat32Array(),mw=Math.min(240,w),mh=Math.max(1,Math.round(h*mw/w));
 maskCanvas.width=mw;maskCanvas.height=mh;const img=mc.createImageData(mw,mh);
 let foreground=0;
 for(let y=0;y<mh;y++)for(let x=0;x<mw;x++){
  const v=data[Math.min(h-1,Math.floor(y*h/mh))*w+Math.min(w-1,Math.floor(x*w/mw))],i=(y*mw+x)*4;
  if(v>.52)foreground++;
  img.data[i]=255;img.data[i+1]=255;img.data[i+2]=255;img.data[i+3]=Math.round(Math.max(0,Math.min(1,(v-.25)/.40))*255);
 }
 if(foreground<Math.max(8,mw*mh*.001)||foreground>mw*mh*.97)return null;
 mc.putImageData(img,0,0);return maskCanvas.toDataURL("image/png");
}
function segmentPerson(source){
 if(!segmenter)return null;
 let mask=null;
 try{segmenter.segment(source,result=>{
  const masks=result.confidenceMasks||[];
  // SelfieSegmenter: background 0, person 1; some builds expose only foreground.
  mask=getMask(masks.length>1?masks[1]:masks[0]);
 })}catch(e){console.warn("Person mask inference failed",e);segmentError=String(e);segmentState="failed";try{segmenter.close()}catch{}segmenter=null;if(running&&maskModes.has(mode))loadAI()}
 return mask;
}
async function ensureMask(f){
 if(sourceKind==="file"&&f&&!f.mask&&!segmenter&&segmentState==="failed"&&filePose){await ensureFilePose(f);return f.mask}
 if(!f||f.mask||!segmenter||f.maskGeneration===segmentGeneration)return f?.mask||null;
 const token=session,gen=segmentGeneration,im=await image(f.src);
 if(token!==session||!running||gen!==segmentGeneration||!segmenter)return null;
 f.maskGeneration=gen;
 if(im)f.mask=segmentPerson(im);
 return f.mask;
}
function shadowFrames(arr,at,n,step){
 // Use unique frames, never select a later frame; allow small sampling jitter.
 const out=Array(n).fill(null),used=new Set(),maxGap=Math.max(180,step*.65);
 for(let j=n-1;j>=0;j--){
  const wanted=at-(n-1-j)*step;
  let best=null,d=Infinity;
  for(let k=arr.length-1;k>=0;k--){const f=arr[k];if(f.t>at||used.has(f)||f.t>wanted+maxGap)continue;if(f.t<wanted-maxGap)break;const delta=Math.abs(f.t-wanted);if(delta<d){best=f;d=delta}}
  if(best){out[j]=best;used.add(best)}
 }
 return out;
}
function drawTintedMask(g,im,w,h,color,alpha){
 if(tintCanvas.width!==w||tintCanvas.height!==h){tintCanvas.width=w;tintCanvas.height=h}
 tintCtx.setTransform(1,0,0,1,0,0);tintCtx.globalCompositeOperation="source-over";tintCtx.clearRect(0,0,w,h);
 tintCtx.drawImage(im,0,0,w,h);tintCtx.globalCompositeOperation="source-in";tintCtx.fillStyle=color;tintCtx.fillRect(0,0,w,h);tintCtx.globalCompositeOperation="source-over";
 g.globalAlpha=alpha;g.drawImage(tintCanvas,0,0,w,h);g.globalAlpha=1;
}
function checkMotion(t){if(!auto||paused||demoOn)return;motionCtx.drawImage(capture,0,0,24,16);const data=motionCtx.getImageData(0,0,24,16).data;const gray=new Uint8Array(384);let diff=0;for(let i=0;i<gray.length;i++){gray[i]=(data[i*4]+data[i*4+1]+data[i*4+2])/3;if(latestMotion)diff+=Math.abs(gray[i]-latestMotion[i])}if(latestMotion){const d=diff/gray.length;if(d>9){if(!moving){moving=true;motionBegin=t}lastMotion=t}else if(moving&&t-lastMotion>850){if(lastMotion-motionBegin>600&&t-lastAuto>3500){lastAuto=t;freezeClip();say("うごきが おわったよ！ もういちど みてみよう。");playing=true;index=0;lastPlayback=t;syncButtons()}moving=false}}latestMotion=gray}
function makeDemo(t){const p=samplePose((t-startAt)/1000);miniBg(cc,capture.width,capture.height);figure(cc,p,capture.width,capture.height,"#1b6765",capture.height*.045);return p}
function captureFrame(t){if(!running)return;let pose=null,mask=null;if(demoOn){pose=makeDemo(t)}else{if(video.readyState<2)return;cc.drawImage(video,0,0,capture.width,capture.height);if(model&&(blur||aiModes.has(mode)&&(!maskModes.has(mode)||!segmenter&&segmentState==="failed"))&&t-lastAi>=125){lastAi=t;try{const ts=Math.max(lastInferTimestamp+1,t);lastInferTimestamp=ts;model.detectForVideo(capture,ts,result=>{pose=result.landmarks[0]?.map(p=>({x:p.x,y:p.y,visibility:p.visibility??1}))||null;mask=getMask(result.segmentationMasks?.[0])})}catch(e){console.warn(e);aiState="failed";try{model.close()}catch{}model=null;status("AI エラー");say("AI が とまったよ。カードを もういちど おしてね。")}}}
 if(!demoOn&&maskModes.has(mode)&&segmenter&&!mask)mask=segmentPerson(capture);
 // Capture anonymized frames whenever the privacy switch is on; fail closed if no face position.
 if(blur&&!demoOn){if(pose?.[0]?.visibility>=.35)hideFace(cc,pose,capture.width,capture.height);else{cc.fillStyle="#142c36";cc.fillRect(0,0,capture.width,capture.height);cc.fillStyle="#fff";cc.font="16px sans-serif";cc.fillText("かおを かくしています",12,28)}}
 const f={t,src:capture.toDataURL("image/jpeg",.68),pose,mask,maskGeneration:!demoOn&&maskModes.has(mode)&&segmenter?segmentGeneration:0};frames.push(f);while(frames.length>1&&(frames[0].t<t-65000||frames.length>530))frames.shift();checkMotion(t)}
function hideFace(g,p,w,h){const a=p?.[0];if(!a||a.visibility<.35)return;const d=Math.max(w*.1,Math.abs((p[11]?.x||0)-(p[12]?.x||0))*w*.75);g.fillStyle="#173944";g.beginPath();g.ellipse(a.x*w,a.y*h,d*.65,d*.78,0,0,Math.PI*2);g.fill()}
function nearest(arr,t,need){let lo=0,hi=arr.length-1;if(hi<0)return null;while(lo<hi){const mid=(lo+hi)>>1;if(arr[mid].t<t)lo=mid+1;else hi=mid}let best=lo>0&&Math.abs(arr[lo-1].t-t)<Math.abs(arr[lo].t-t)?lo-1:lo;if(!need)return arr[best];let match=null,d=Infinity;for(let k=Math.max(0,best-5);k<=Math.min(arr.length-1,best+5);k++)if(need(arr[k])&&Math.abs(arr[k].t-t)<d){match=arr[k];d=Math.abs(arr[k].t-t)}return d<=450?match:null}
const images=new Map();function image(src){if(!src)return Promise.resolve(null);if(images.has(src))return images.get(src);const p=new Promise(resolve=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>resolve(null);img.src=src});images.set(src,p);while(images.size>35)images.delete(images.keys().next().value);return p}
function textAt(g,s,x,y){g.fillStyle="#102731dd";g.font="bold 14px sans-serif";g.fillRect(x-4,y-15,g.measureText(s).width+8,21);g.fillStyle="#fff";g.fillText(s,x,y)}
function angle(a,b,c,w,h){if(!a||!b||!c||[a,b,c].some(p=>p.visibility<.45))return null;const u=[(a.x-b.x)*w,(a.y-b.y)*h],v=[(c.x-b.x)*w,(c.y-b.y)*h],d=Math.hypot(...u)*Math.hypot(...v);return d?Math.round(Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/d)))*180/Math.PI):null}
function location(p){if(!p)return null;if(part==="こし")return{x:(p[23].x+p[24].x)/2,y:(p[23].y+p[24].y)/2,visibility:Math.min(p[23].visibility,p[24].visibility)};return p[({"あたま":0,"みぎて":16,"ひだりて":15,"みぎあし":28,"ひだりあし":27})[part]]}
function gridLines(g,w,h){g.strokeStyle="#fff7";g.lineWidth=1;for(let i=1;i<6;i++){g.beginPath();g.moveTo(w*i/6,0);g.lineTo(w*i/6,h);g.stroke()}for(let i=1;i<4;i++){g.beginPath();g.moveTo(0,h*i/4);g.lineTo(w,h*i/4);g.stroke()}}
function drawStrokes(g){g.strokeStyle="#ffcf49";g.lineWidth=4;g.lineCap="round";g.lineJoin="round";for(const s of strokes){g.beginPath();for(let i=0;i<s.length;i++){const p=s[i];if(i===0)g.moveTo(p.x*screen.width,p.y*screen.height);else g.lineTo(p.x*screen.width,p.y*screen.height)}g.stroke()}}
let renderBusy=false,rerender=false;
async function paint(f,arr){if(!f)return;if(renderBusy){rerender=true;return}renderBusy=true;const serial=++renderSerial,m=mode,w=screen.width,h=screen.height,flip=mirror,maskMode=m==="shadow"||m==="cutout";try{
 if(sourceKind==="file"&&filePose&&(m==="pose"||m==="angle"||m==="overlay"||m==="trail")){
   if(m==="trail"){const qs=arr.filter(x=>x.t<=f.t&&x.t>=f.t-3000);for(let k=0;k<qs.length;k+=2){await ensureFilePose(qs[k]);if(serial!==renderSerial||!running||m!==mode)return}}
   await ensureFilePose(f);if(m==="overlay"&&refFrame){const ref=refClip.length>1&&clip.length>1?refClip[Math.min(refClip.length-1,Math.floor(index/(clip.length-1)*(refClip.length-1)))]:refFrame;await ensureFilePose(ref)}
   if(serial!==renderSerial||!running||m!==mode)return;
 }
 const target=aiModes.has(m)?(sourceKind==="file"&&!maskMode?(f.pose?f:null):nearest(arr,f.t,x=>x.pose)):null;
 const main=maskMode?null:await image(f.src), latest=frames.at(-1);
 const ref=refFrame&&paused&&refClip.length>1&&clip.length>1?refClip[Math.min(refClip.length-1,Math.floor(index/(clip.length-1)*(refClip.length-1)))]:refFrame;const before=ref&&m==="compare"?await image(ref.src):null;
 let extras=[],maskImg=null;
 if(m==="shadow"){
   const picks=shadowFrames(arr,f.t,count,interval*1000);
   // Sequential inference: MediaPipe owns one mutable mask buffer.
   for(const q of picks){if(q&&!demoOn&&!q.mask)await ensureMask(q);if(serial!==renderSerial||!running||m!==mode)return;}
   extras=await Promise.all(picks.map(async q=>q?{q,im:await image(q.mask)}:null));
 }
 if(m==="sequence"){const span=paused?Math.min(4500,(arr.at(-1)?.t??f.t)-(arr[0]?.t??f.t)):2500;extras=await Promise.all(Array.from({length:6},(_,j)=>{const base=arr[0]?.t??f.t;const last=arr.at(-1)?.t??f.t;const from=sourceKind==="file"?Math.max(base,Math.min(f.t-span/2,last-span)):base;const t=paused?from+span*j/5:f.t-span*(5-j)/5;const q=nearest(arr,t);return q?image(q.src).then(im=>({q,im})):null}))}
 if(m==="dual"&&latest)extras=[await image(latest.src)];
 const cutTarget=m==="cutout"?f:null;
 if(cutTarget){if(!demoOn&&!cutTarget.mask)await ensureMask(cutTarget);maskImg=await image(cutTarget.mask);}
 if(serial!==renderSerial||!running||m!==mode)return;
 ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);ctx.fillStyle="#142c36";ctx.fillRect(0,0,w,h);ctx.save();if(flip){ctx.translate(w,0);ctx.scale(-1,1)}
 if(m==="shadow"){
  ctx.fillStyle="#eff5f3";ctx.fillRect(0,0,w,h);ctx.strokeStyle="#c7d9d4";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,h*.92);ctx.lineTo(w,h*.92);ctx.stroke();
  let n=0;
  for(let j=0;j<extras.length;j++){
   const e=extras[j];if(!e)continue;
   const age=extras.length===1?1:j/(extras.length-1),color=shadowColors[Math.min(4,Math.round(age*4))],alpha=.33+.67*age;
   if(e.im){drawTintedMask(ctx,e.im,w,h,color,alpha);n++}
   else if(demoOn&&e.q.pose){ctx.globalAlpha=alpha;figure(ctx,e.q.pose,w,h,color,h*.045);ctx.globalAlpha=1;n++}
  }
  ctx.restore();
  textAt(ctx,"かげ "+n+" / "+count+" こ",12,25);
  if(!demoOn){
   if(n>0){status("かげ "+n+" / "+count+" こ");if(n<count)say(sourceKind==="file"?"すこし さきの コマに すすんでみよう。":"かげを ためているよ。うごきつづけてみよう。");else say("うすい かげから こい かげへ、うごきを みよう！")}
   else if(segmentState==="loading")textAt(ctx,"AI を じゅんび中…",12,h-16);
   else if(segmentState==="failed"&&!(sourceKind==="file"?filePose:model))textAt(ctx,"AI が つかえないよ。カードを もういちど。",12,h-16);
   else textAt(ctx,"ぜんしんを うつしてね",12,h-16);
  }
  ctx.save();if(flip){ctx.translate(w,0);ctx.scale(-1,1)}
 }
 else if(m==="sequence"){const cw=w/3,ch=h/2;for(let j=0;j<6;j++){const e=extras[j];if(!e?.im)continue;const x=(j%3)*cw,y=Math.floor(j/3)*ch;ctx.drawImage(e.im,x+2,y+2,cw-4,ch-4)}}
 else if(m==="compare"||m==="dual"){const a=m==="dual"?main:before,b=m==="dual"?extras[0]:main;if(a)ctx.drawImage(a,0,h/4,w/2,h/2);if(b)ctx.drawImage(b,w/2,h/4,w/2,h/2);ctx.strokeStyle="#9fc3bc";ctx.beginPath();ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.stroke()}
 else if(m==="cutout"&&maskImg&&cutTarget){const pic=await image(cutTarget.src);if(serial!==renderSerial||!running||m!==mode){ctx.restore();return}if(pic){const cut=document.createElement("canvas");cut.width=w;cut.height=h;const g=cut.getContext("2d");g.drawImage(pic,0,0,w,h);g.globalCompositeOperation="destination-in";g.drawImage(maskImg,0,0,w,h);ctx.fillStyle="#e7f0e9";ctx.fillRect(0,0,w,h);ctx.drawImage(cut,0,0)}}
 else if(m==="cutout"&&demoOn){ctx.fillStyle="#e7f0e9";ctx.fillRect(0,0,w,h);figure(ctx,f.pose,w,h,"#176d70",h*.045)}
 else if(m==="cutout"){ctx.fillStyle="#eff5f3";ctx.fillRect(0,0,w,h);ctx.restore();textAt(ctx,segmentState==="loading"?"AI を じゅんび中…":"ぜんしんを うつしてね",12,25);ctx.save()}
 else{if(main)ctx.drawImage(main,0,0,w,h);if(m==="pose"||m==="angle"||m==="overlay"){const p=target?.pose;if(m==="overlay"&&ref?.pose)figure(ctx,ref.pose,w,h,"#eaa757",4,true);figure(ctx,p,w,h,"#7ff7cb",4,true)}if(m==="trail"){const qs=arr.filter(x=>x.pose&&x.t<=f.t&&x.t>=f.t-3000);ctx.beginPath();let first=true,last=0;for(const q of qs){const p=location(q.pose);if(!p||p.visibility<.4){first=true;continue}if(first||q.t-last>600)ctx.moveTo(p.x*w,p.y*h);else ctx.lineTo(p.x*w,p.y*h);first=false;last=q.t}ctx.strokeStyle="#ffcb50";ctx.lineWidth=4;ctx.stroke()}}
 if(grid)gridLines(ctx,w,h);ctx.restore();
 if(m==="angle"&&target?.pose){const p=target.pose;for(const [a,b,c] of [[11,13,15],[12,14,16],[23,25,27],[24,26,28]]){const v=angle(p[a],p[b],p[c],w,h);if(v!==null)textAt(ctx,v+"°",(flip?1-p[b].x:p[b].x)*w+4,p[b].y*h-8)}}
 if(m==="compare"||m==="dual"){textAt(ctx,flip?"いま":m==="dual"?"すこし まえ":"まえ",12,25);textAt(ctx,flip?(m==="dual"?"すこし まえ":"まえ"):"いま",w/2+12,25)}
 if(m==="sequence"){for(let j=0;j<6;j++)textAt(ctx,String(j+1),j%3*w/3+8,Math.floor(j/3)*h/2+22)}
 if(aiModes.has(m)&&!target&&!demoOn&&!maskModes.has(m))textAt(ctx,sourceKind==="file"?(filePoseState==="loading"?"AI を じゅんび中…":filePoseState==="failed"?"AI が つかえないよ":"ぜんしんが うつる コマを えらぼう"):"ぜんしんを うつそう",12,25);
 drawStrokes(ctx);rendered=f;
 }finally{renderBusy=false;if(rerender){rerender=false;requestAnimationFrame(renderCurrent)}}}
function renderCurrent(){if(!running)return;const arr=paused?clip:frames;const f=paused?arr[index]:nearest(arr,(arr.at(-1)?.t||0)-delay*1000);if(f)paint(f,arr);if(paused&&f){$("seek").value=index;$("timeLabel").value=((f.t-clip[0].t)/1000).toFixed(1)+" s";$("clock").textContent=$("timeLabel").value}else if(!paused){const elapsed=(frames.at(-1)?.t||startAt)-startAt;$("clock").textContent=delay===0?"LIVE":elapsed<delay*1000?"あと "+Math.ceil(delay-elapsed/1000)+" 秒":"−"+delay+" 秒"}}
function syncButtons(){const ready=running&&frames.length>1;$("placeholder").hidden=running||starting;$("stageTag").hidden=!running;$("clock").hidden=!running;$("stageTag").textContent=sourceKind==="file"?"▣ とった どうが":demoOn?"おためし":paused?"とめた":"● カメラ";for(const id of ["stop","full"])$(id).disabled=!running;$("switch").disabled=!running||demoOn||starting;$("freeze").disabled=!ready;$("live").disabled=!paused;$("play").disabled=!paused;$("play").textContent=playing?"❚❚ とめる":"▶ さいせい";$("freeze").textContent=paused?"❚❚ とめた":"❚❚ とめる";$("timeline").hidden=!paused;$("reference").disabled=!ready;$("clearReference").disabled=!refFrame;for(const id of ["draw","erase","save","reflect"])$(id).disabled=!paused;$("prev").disabled=!paused||index===0;$("next").disabled=!paused||index>=clip.length-1;$("seek").max=Math.max(0,clip.length-1);$("stage").classList.toggle("drawing",drawMode&&paused)}
function tick(t){if(!running)return;if(sourceKind!=="file"&&t-lastCapture>=125){lastCapture=t;captureFrame(t);if(!paused)renderCurrent();syncButtons()}if(playing&&paused&&clip.length){if(!lastPlayback)lastPlayback=t;let dt=(t-lastPlayback)*speed;if(dt>=125){const advance=Math.max(1,Math.floor(dt/125));lastPlayback=t;index+=advance;if(index>=clip.length){if(loop)index=0;else{index=clip.length-1;playing=false}}renderCurrent();syncButtons()}}raf=requestAnimationFrame(tick)}
function setSize(w,h){const ratio=Math.min(1,480/Math.max(w,h));capture.width=Math.max(1,Math.round(w*ratio));capture.height=Math.max(1,Math.round(h*ratio));screen.width=capture.width;screen.height=capture.height;$("stage").style.aspectRatio=w+"/"+h}
async function start(isDemo=false){if(starting)return;stopAll(false);starting=true;demoOn=isDemo;const token=++session;$("start").disabled=true;status("じゅんび中…");syncButtons();try{if(isDemo)setSize(640,360);else{if(!navigator.mediaDevices?.getUserMedia)throw Error("HTTPS または カメラ対応ブラウザが ひつよう");const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing},width:{ideal:640},height:{ideal:360}},audio:false});if(token!==session){s.getTracks().forEach(x=>x.stop());return}stream=s;video.srcObject=s;await video.play();if(token!==session)return;setSize(video.videoWidth||640,video.videoHeight||360);s.getVideoTracks()[0]?.addEventListener("ended",()=>{if(token===session){stopAll();say("カメラが とまったよ。もういちど はじめてね。")}})}if(token!==session)return;running=true;startAt=performance.now();lastCapture=0;lastPlayback=0;lastAi=0;status(isDemo?"おためし中":"カメラ ON");say("ぜんしんを うつして うごいてみよう！");if(!isDemo){if(maskModes.has(mode))loadSegmenter();if(blur||aiModes.has(mode)&&!maskModes.has(mode))loadAI();}raf=requestAnimationFrame(tick)}catch(e){if(token===session){stopAll(false);status("カメラ OFF");say("カメラが つかえないよ。きょか・HTTPS・ほかの アプリを かくにんしてね。");console.warn(e)}}finally{if(token===session){starting=false;$("start").disabled=false;syncButtons()}}}
function freezeClip(){if(frames.length<2)return;const t=frames.at(-1).t;const duration=Math.max(12000,delay*1000+4000);clip=frames.filter(f=>f.t>=t-duration);const current=rendered||nearest(clip,t-delay*1000);index=clip.indexOf(current);if(index<0)index=Math.max(0,clip.indexOf(nearest(clip,t-delay*1000)));paused=true;playing=false;drawMode=false;strokes=[];syncButtons();renderCurrent()}
function stopAll(clearRef=true){session++;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;running=false;starting=false;demoOn=false;paused=false;playing=false;drawMode=false;frames=[];clip=[];strokes=[];activeStroke=null;rendered=null;images.clear();renderSerial++;latestMotion=null;moving=false;motionBegin=0;lastMotion=0;lastAuto=0;if(clearRef){refFrame=null;refClip=[]}ctx.clearRect(0,0,screen.width,screen.height);$("start").disabled=false;status("カメラは OFF");syncButtons()}
$("start").onclick=()=>start();$("demo").onclick=()=>start(true);$("stop").onclick=()=>{if(sourceKind==="file"){returnToFileSetup();return}stopAll();say("おつかれさま！ カメラを とめたよ。")};
$("switch").onclick=()=>{facing=facing==="environment"?"user":"environment";start()};
$("freeze").onclick=()=>{if(paused){playing=false;syncButtons();renderCurrent()}else freezeClip()};
$("play").onclick=()=>{if(!paused)return;playing=!playing;lastPlayback=performance.now();if(playing&&index===clip.length-1)index=0;drawMode=false;syncButtons()};
$("live").onclick=()=>{paused=false;playing=false;clip=[];strokes=[];drawMode=false;syncButtons();renderCurrent()};
function seek(v){if(!paused)return;playing=false;index=Math.max(0,Math.min(clip.length-1,v));strokes=[];syncButtons();renderCurrent()}
$("prev").onclick=()=>seek(index-1);$("next").onclick=()=>seek(index+1);$("seek").oninput=e=>seek(Number(e.target.value));
$("full").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if($("stage").requestFullscreen)await $("stage").requestFullscreen();else say("この ききでは ぜんがめんに できないよ。")}catch{say("ぜんがめんに できなかったよ。")}};
$("mirror").onclick=()=>{mirror=!mirror;toggle("mirror",mirror);renderCurrent()};
$("grid").onclick=()=>{grid=!grid;toggle("grid",grid);renderCurrent()};
$("loop").onclick=()=>{loop=!loop;toggle("loop",loop)};
$("auto").onclick=()=>{auto=!auto;toggle("auto",auto);latestMotion=null;moving=false;say(auto?"うごいて とまると じどうで さいせいするよ。":"じどうを OFF にしたよ。")};
$("blur").onclick=()=>{blur=!blur;toggle("blur",blur);frames=[];clip=[];refFrame=null;refClip=[];images.clear();renderSerial++;rendered=null;paused=false;playing=false;strokes=[];drawMode=false;ctx.clearRect(0,0,screen.width,screen.height);if(blur&&!demoOn&&running)loadAI();syncButtons();say(blur?"かおを かくすよ。AI が わからない ときは がめんを かくすね。":"かおを かくす モードを OFF にしたよ。")};
$("reference").onclick=()=>{const arr=paused?clip:frames;const f=paused?clip[index]:rendered||frames.at(-1);if(!f)return;refFrame=nearest(arr,f.t,x=>x.pose)||f;refClip=arr.filter(x=>Math.abs(x.t-f.t)<2500);syncButtons();say("まえの うごきを おぼえたよ。くらべる・かさねるを おしてね。")};
$("clearReference").onclick=()=>{refFrame=null;refClip=[];syncButtons();renderCurrent()};
$("draw").onclick=()=>{if(!paused)return;playing=false;drawMode=!drawMode;toggle("draw",drawMode);syncButtons();say(drawMode?"ゆびで せんを かこう。":"かきこみ OFF")};
$("erase").onclick=()=>{strokes=[];renderCurrent()};
function point(e){const r=screen.getBoundingClientRect(),s=Math.min(r.width/screen.width,r.height/screen.height),w=screen.width*s,h=screen.height*s;return{x:Math.max(0,Math.min(1,(e.clientX-r.left-(r.width-w)/2)/w)),y:Math.max(0,Math.min(1,(e.clientY-r.top-(r.height-h)/2)/h))}}
screen.addEventListener("pointerdown",e=>{if(!drawMode||!paused)return;e.preventDefault();screen.setPointerCapture(e.pointerId);activeStroke=[point(e)];strokes.push(activeStroke)});
screen.addEventListener("pointermove",e=>{if(!activeStroke||!drawMode)return;activeStroke.push(point(e));renderCurrent()});for(const n of ["pointerup","pointercancel"])screen.addEventListener(n,()=>{activeStroke=null;renderCurrent()});
$("save").onclick=()=>{if(!paused||!confirm("この 画像を この端末に 保存する？"))return;const a=document.createElement("a");a.href=screen.toDataURL("image/png");a.download="form-no-tane-"+Date.now()+".png";a.click()};
$("reflect").onclick=()=>{if(!paused)return;$("reflectionImage").src=screen.toDataURL("image/png");$("reflectionDialog").showModal()};
$("print").onclick=()=>window.print();$("help").onclick=()=>$("helpDialog").showModal();
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());
$("reflectionDialog").addEventListener("close",()=>{$("reflectionImage").removeAttribute("src");$("good").value="";$("goal").value=""});
$("reset").onclick=()=>{if(confirm("すべての 映像を けして カメラを とめる？")){stopAll();$("reflectionDialog").close();$("reflectionImage").removeAttribute("src");$("good").value="";$("goal").value="";say("すべての 映像を けしたよ。")}};
window.addEventListener("form-no-tane:stop-camera",()=>stopAll());
window.addEventListener("pagehide",()=>{stopAll();clearFile()});document.addEventListener("visibilitychange",()=>{if(document.hidden&&sourceKind==="camera"&&(running||starting)){stopAll();say("あんしんのため カメラを とめたよ。")}else if(document.hidden&&sourceKind==="file"&&running){playing=false;syncButtons()}});syncButtons();
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));

// Saved-video mode shares the camera renderer, but decodes local file frames,
// never calls getUserMedia, and uses IMAGE-mode AI for arbitrary seek order.
async function loadFilePose(){
 if(filePose)return filePose;if(filePosePromise)return filePosePromise;
 filePoseState="loading";if(sourceKind==="file"){status("ほねの AI を じゅんび中…");say("AI の じゅんびが できるまで、ふつうに どうがを みられるよ。")}
 filePosePromise=(async()=>{try{
 const base="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";let pkg;try{pkg=await import(base+"/vision_bundle.mjs")}catch{pkg=await import(base+"/vision_bundle.js")}
 const vision=await pkg.FilesetResolver.forVisionTasks(base+"/wasm");
 const opts={baseOptions:{modelAssetPath:"https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",delegate:"CPU"},runningMode:"IMAGE",numPoses:1,outputSegmentationMasks:true,minPoseDetectionConfidence:.45,minPosePresenceConfidence:.45};
 try{filePose=await pkg.PoseLandmarker.createFromOptions(vision,opts)}catch{filePose=await pkg.PoseLandmarker.createFromOptions(vision,{...opts,baseOptions:{...opts.baseOptions,delegate:"GPU"}})}
 filePoseState="ready";filePoseGeneration++;if(sourceKind==="file"&&running){status("AI OK");say("さいせい・コマおくりで からだの うごきを みよう。");renderCurrent()}return filePose;
 }catch(e){filePoseState="failed";console.warn("Saved video pose unavailable",e);if(sourceKind==="file"&&running){status("AI を つかえない");say("ネットにつないで カードを もういちど おしてね。")}return null}finally{filePosePromise=null}})();return filePosePromise
}
async function ensureFilePose(f){
 if(!f||!filePose||f.filePoseGeneration===filePoseGeneration)return f?.pose;
 const token=session,gen=filePoseGeneration,im=await image(f.src);
 if(!im||token!==session||!running||sourceKind!=="file"||gen!==filePoseGeneration||!filePose)return null;
 f.filePoseGeneration=gen;try{filePose.detect(im,result=>{f.pose=result.landmarks[0]?.map(p=>({x:p.x,y:p.y,visibility:p.visibility??1}))||null;if(!f.mask)f.mask=getMask(result.segmentationMasks?.[0])})}
 catch(e){console.warn(e);filePoseState="failed";try{filePose.close()}catch{}filePose=null;if(sourceKind==="file")status("AI エラー")}
 return f.pose;
}
const fileVideo=$("fileVideo"),fileInput=$("fileInput");
let fileUrl=null,fileName="",fileReady=false,fileDuration=0,fileStart=0,fileSpan=30,fileGen=0,fileCleanup=null,fileProcessing=false;
function clipRange(duration,start,span){
 const d=Math.max(0,Number.isFinite(duration)?duration:0),from=Math.max(0,Math.min(Math.max(0,d-.1),Number(start)||0));
 return {from,to:Math.min(d,from+Math.max(.1,Math.min(60,Number(span)||30)))};
}
function sampleTimes(from,to,step=.125){
 const end=Math.max(from,to-.025),out=[];
 for(let t=from;t<=end+1e-6;t+=step)out.push(t);
 if(!out.length)out.push(from);
 return out;
}
function fileMsg(s){$("fileMessage").textContent=s}
function rangeUI(){
 const {from,to}=clipRange(fileDuration,fileStart,fileSpan);fileStart=from;
 $("fileFrom").max=Math.max(0,fileDuration-.1);$("fileFrom").value=from;
 $("fileRangeText").value=from.toFixed(1)+" 〜 "+to.toFixed(1)+" 秒";
 for(const b of $("fileSpans").children)b.setAttribute("aria-pressed",String(Number(b.dataset.seconds)===fileSpan));
}
function syncFile(){
 $("filePreview").hidden=!fileReady;$("fileRange").hidden=!fileReady;$("fileClear").disabled=!fileUrl||fileProcessing;
 $("filePick").disabled=fileProcessing;$("fileAnalyze").disabled=!fileReady||fileProcessing;$("fileFrom").disabled=fileProcessing;
 $("fileFromCurrent").disabled=fileProcessing;for(const b of $("fileSpans").children)b.disabled=fileProcessing;
 $("fileProgress").hidden=!fileProcessing;$("fileSetup").classList.toggle("extracting",fileProcessing);fileVideo.controls=!fileProcessing;
 $("fileName").textContent=fileName||"まだ えらんでいないよ";rangeUI();
}
function clearFile(){
 fileGen++;if(fileCleanup){fileCleanup();fileCleanup=null}
 fileProcessing=false;fileReady=false;fileDuration=0;fileStart=0;fileSpan=30;
 fileVideo.pause();fileVideo.removeAttribute("src");fileVideo.load();if(fileUrl)URL.revokeObjectURL(fileUrl);fileUrl=null;fileName="";fileInput.value="";
 syncFile();
}
function selectFile(file){
 if(!file||fileProcessing)return;clearFile();
 if(file.type&&!file.type.startsWith("video/")&&file.type!=="application/octet-stream"){fileMsg("どうがの ファイルを えらんでね。");return}
 fileUrl=URL.createObjectURL(file);fileName=file.name;const gen=fileGen;let timer;
 function cleanup(){clearTimeout(timer);fileVideo.removeEventListener("loadedmetadata",ready);fileVideo.removeEventListener("error",fail)}
 function fail(){if(gen!==fileGen)return;clearFile();fileMsg("この どうがは ひらけないよ。MP4 などを えらんでね。")}
 function ready(){if(gen!==fileGen)return;const d=fileVideo.duration;if(!Number.isFinite(d)||d<=0){fail();return}cleanup();fileCleanup=null;fileDuration=d;fileReady=true;fileStart=0;fileSpan=30;syncFile();fileMsg("みたい ばしょを えらんで「この どうがを みる」を おそう。")}
 fileCleanup=cleanup;fileVideo.addEventListener("loadedmetadata",ready);fileVideo.addEventListener("error",fail);timer=setTimeout(fail,25000);fileVideo.src=fileUrl;fileVideo.load();syncFile();fileMsg("どうがを よみこんでいるよ…");
}
function selectSource(next){
 stopAll();clearFile();sourceKind=next;
 $("sourceHome").hidden=next!=="home";$("sourceBar").hidden=next==="home"||next==="compare";
 $("sourceLabel").textContent=next==="file"?"とった どうがを みる":"カメラで みる";
 $("cameraStudio").hidden=next!=="camera";$("modeSection").hidden=next!=="camera";$("cameraControls").hidden=next!=="camera";
 $("fileSetup").hidden=next!=="file";$("fileToolbar").hidden=true;
 $("switch").hidden=next==="file";$("live").hidden=next==="file";$("delaySetting").hidden=next==="file";$("auto").hidden=next==="file";$("blur").hidden=next==="file";
 for(const b of $("cards").querySelectorAll(".mode")){if(b.dataset.mode==="dual")b.hidden=next==="file";if(b.dataset.mode==="delay"){const label=b.querySelector("span");if(label)label.innerHTML=next==="file"?"ふつうに <ruby>見<rt>み</rt></ruby>る":"おくれて <ruby>見<rt>み</rt></ruby>る";const desc=b.querySelector("small");if(desc)desc.textContent=next==="file"?"どうがを そのまま みる":"すこし まえの うごき"}}
 if(next==="file"){blur=false;toggle("blur",false);auto=false;toggle("auto",false);fileMsg("スマホや タブレットで とった どうがを えらんでね。")}
 if(next==="camera"||next==="file")choose("delay");
 if(next==="home")$("sourceHome").scrollIntoView({block:"start",behavior:"instant"});
 if(next==="file")$("fileSetup").scrollIntoView({block:"start",behavior:"instant"});
 if(next==="camera")$("cameraStudio").scrollIntoView({block:"start",behavior:"instant"});
}
function seekFile(t,token){
 return new Promise((resolve,reject)=>{
 let timer;
 const done=()=>{cleanup();resolve()};
 const fail=()=>{cleanup();reject(Error("動画の読み込みができませんでした"))};
 const check=()=>{if(token!==session){fail();return}if(!fileVideo.seeking&&fileVideo.readyState>=2&&Math.abs(fileVideo.currentTime-t)<.09)done()};
 function cleanup(){clearTimeout(timer);fileVideo.removeEventListener("seeked",check);fileVideo.removeEventListener("loadeddata",check);fileVideo.removeEventListener("error",fail)}
 fileVideo.addEventListener("seeked",check);fileVideo.addEventListener("loadeddata",check);fileVideo.addEventListener("error",fail);timer=setTimeout(fail,9000);
 try{if(Math.abs(fileVideo.currentTime-t)>.004||fileVideo.readyState<2)fileVideo.currentTime=t;check()}catch{fail()}
 });
}
async function analyzeFile(){
 if(!fileReady||fileProcessing||sourceKind!=="file")return;
 stopAll(false);const token=++session;fileProcessing=true;syncFile();fileVideo.pause();
 $("fileProgressBar").value=0;fileMsg("どうがを この 端末の なかで じゅんびしているよ。");
 const {from,to}=clipRange(fileDuration,fileStart,fileSpan),times=sampleTimes(from,to),out=[];
 try{
  setSize(fileVideo.videoWidth||640,fileVideo.videoHeight||360);
  for(let i=0;i<times.length;i++){
   if(token!==session||sourceKind!=="file")return;
   await seekFile(times[i],token);
   if(token!==session||sourceKind!=="file")return;
   cc.drawImage(fileVideo,0,0,capture.width,capture.height);
   out.push({t:times[i]*1000,src:capture.toDataURL("image/jpeg",.72),pose:null,mask:null});
   if(i%3===0||i===times.length-1){const pct=Math.round((i+1)/times.length*100);$("fileProgressBar").value=pct;$("fileProgressText").textContent="じゅんび中… "+pct+"%";await new Promise(r=>setTimeout(r,0))}
  }
  if(token!==session||sourceKind!=="file")return;
  frames=out;clip=out;index=0;paused=true;playing=false;running=true;demoOn=false;lastPlayback=0;strokes=[];drawMode=false;delay=0;refClip=[];refFrame=null;
  for(const b of $("delays").children)b.setAttribute("aria-pressed",String(b.textContent==="いま"));
  $("fileSetup").hidden=true;$("fileToolbar").hidden=false;$("fileActiveName").textContent=fileName+" / "+from.toFixed(1)+"〜"+to.toFixed(1)+"秒";
  $("cameraStudio").hidden=false;$("modeSection").hidden=false;$("cameraControls").hidden=false;
  choose("delay");status("どうが OK");say("みかたの カードを えらぼう！ さいせい・コマおくりで うごきを みられるよ。");syncButtons();renderCurrent();raf=requestAnimationFrame(tick);$("cameraStudio").scrollIntoView({block:"start",behavior:"instant"});
 }catch(e){if(token===session&&sourceKind==="file"){console.warn(e);fileMsg("どうがを じゅんび できなかったよ。みる じかんを みじかくするか、べつの どうがで ためしてね。")}}
 finally{if(token===session){fileProcessing=false;syncFile()}}
}
function returnToFileSetup(){
 if(sourceKind!=="file")return;stopAll();fileProcessing=false;syncFile();
 $("cameraStudio").hidden=true;$("modeSection").hidden=true;$("cameraControls").hidden=true;$("fileToolbar").hidden=true;$("fileSetup").hidden=false;
 fileMsg("みる ばしょを かえたり、べつの どうがを えらべるよ。");$("fileSetup").scrollIntoView({block:"start",behavior:"instant"});
}
$("homeCamera").onclick=()=>selectSource("camera");
$("homeFile").onclick=()=>selectSource("file");
$("homeBack").onclick=()=>selectSource("home");
window.addEventListener("form-no-tane:source-compare",()=>selectSource("compare"));
window.addEventListener("form-no-tane:source-home",()=>selectSource("home"));
$("filePick").onclick=()=>fileInput.click();
fileInput.onchange=()=>{const f=fileInput.files?.[0];if(f)selectFile(f);fileInput.value=""};
$("fileClear").onclick=()=>{clearFile();fileMsg("べつの どうがを えらぼう。")};
$("fileFrom").oninput=()=>{fileStart=Number($("fileFrom").value);rangeUI();try{fileVideo.currentTime=fileStart}catch{}};
$("fileFromCurrent").onclick=()=>{fileStart=fileVideo.currentTime;rangeUI()};
for(const b of $("fileSpans").children)b.onclick=()=>{fileSpan=Number(b.dataset.seconds);rangeUI()};
$("fileAnalyze").onclick=analyzeFile;
$("fileCancel").onclick=()=>{stopAll();fileProcessing=false;syncFile();fileMsg("じゅんびを やめたよ。もういちど えらべるよ。")};
$("fileChangeRange").onclick=returnToFileSetup;
$("reset").addEventListener("click",e=>{if(sourceKind!=="file")return;e.stopImmediatePropagation();if(confirm("この アプリから どうがを はずす？ もとの どうがは けさないよ。")){stopAll();clearFile();returnToFileSetup();fileMsg("どうがを はずしたよ。")}},true);
syncFile();
