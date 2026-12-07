import { createMasterChain, finalizeAudioBuffer, audioBufferToWav24 } from "./mastering.js";
const $=id=>document.getElementById(id);
const names=["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
const tracks=[
 {id:"vocals",name:"Stimme",type:"audio",instrument:"Vocal",volume:.94,pan:0,lowCut:0,tone:0,reverb:0,delay:0,muted:false,notes:[]},
 {id:"drums",name:"Drums",type:"drums",instrument:"Kit",volume:.86,pan:0,lowCut:0,tone:0,reverb:0,delay:0,muted:false,notes:[]},
 {id:"bass",name:"Bass",type:"melody",instrument:"Sub Bass",volume:.82,pan:0,lowCut:0,tone:0,reverb:0,delay:0,muted:false,notes:[]},
 {id:"chords",name:"Chords",type:"melody",instrument:"Warm Synth",volume:.48,pan:0,lowCut:0,tone:0,reverb:0,delay:0,muted:false,notes:[]},
 {id:"lead",name:"Lead",type:"melody",instrument:"Rave Lead",volume:.5,pan:0,lowCut:0,tone:0,reverb:0,delay:0,muted:false,notes:[]},
 {id:"piano",name:"Piano",type:"melody",instrument:"Piano",volume:.55,pan:0,lowCut:0,tone:0,reverb:0,delay:0,muted:false,notes:[]}
];
const drumRows=[{midi:36,name:"Kick"},{midi:38,name:"Snare"},{midi:42,name:"Closed Hat"},{midi:46,name:"Open Hat"}];
const instruments=["Kit","Sub Bass","Reese Bass","Warm Synth","Rave Lead","Piano","Pluck","Organ","Pad"];
let selected="drums",bar=0,bpm=150,previewUrl=null,latestBlob=null,previewAudio=$("dawPreview"),liveContext=null,recordKeys=false,recordStep=0;
function note(track,b,s,pitch,len=1,velocity=.8){return {bar:b,step:s,pitch,len,velocity}}
function addDefaultPatterns(){
 const drums=tracks.find(t=>t.id==="drums"),bass=tracks.find(t=>t.id==="bass"),chords=tracks.find(t=>t.id==="chords"),lead=tracks.find(t=>t.id==="lead");
 for(let b=0;b<4;b++){
  [0,4,8,12].forEach(s=>drums.notes.push(note(drums,b,s,36,1,.95)));
  [4,12].forEach(s=>drums.notes.push(note(drums,b,s,38,1,.7)));
  for(let s=0;s<16;s+=2)drums.notes.push(note(drums,b,s,42,1,.32));
  for(let s=0;s<16;s+=4)bass.notes.push(note(bass,b,s,36,3,.8));
  [0,8].forEach(s=>[60,64,67].forEach(p=>chords.notes.push(note(chords,b,s,p,4,.45))));
  [2,6,10,14].forEach((s,i)=>lead.notes.push(note(lead,b,s,[72,76,79,76][i],2,.58)));
 }
}
function selectedTrack(){return tracks.find(t=>t.id===selected)}
function renderTimeline(){
 const host=$("dawTimeline");host.replaceChildren();
 for(const t of tracks){
  const row=document.createElement("div");row.className="daw-time-row";
  const label=document.createElement("span");label.className="daw-time-label";label.textContent=t.name;row.append(label);
  for(let b=0;b<4;b++){const clip=document.createElement("button");clip.type="button";clip.className="daw-clip"+((t.type==="audio"?!!document.getElementById("player")?.src:t.notes.some(n=>n.bar===b))?" active":"")+(b===bar?" selected":"");clip.title=t.name+" · Takt "+(b+1);clip.addEventListener("click",()=>{$("dawBar").value=String(b);bar=b;renderGrid()});row.append(clip)}
  host.append(row);
 }
}
function renderTracks(){
 const host=$("dawTrackList");host.replaceChildren();
 for(const t of tracks){
  const row=document.createElement("button");row.type="button";row.className="daw-track"+(t.id===selected?" selected":"");
  const dot=document.createElement("span");dot.className="track-dot";
  const name=document.createElement("span");name.className="track-name";name.textContent=t.name;
  const state=document.createElement("small");state.textContent=t.muted?"M":t.notes.length+" n";
  row.append(dot,name,state);row.addEventListener("click",()=>selectTrack(t.id));host.append(row);
 }
}
function selectTrack(id){selected=id;const t=selectedTrack();$("dawSelectedName").textContent=t.name;$("dawSelectedType").textContent=t.type==="drums"?" · Step-Sequencer":t.type==="audio"?" · Audio-Spur":" · Piano Roll";$("dawInstrument").value=t.instrument;$("dawInstrument").disabled=t.type!=="melody";$("dawVoiceOffsetWrap").hidden=t.type!=="audio"; $("dawVolume").value=Math.round(t.volume*100);$("dawVolumeValue").textContent=Math.round(t.volume*100)+"%";$("dawPan").value=Math.round(t.pan*100);$("dawPanValue").textContent=t.pan===0?"Mitte":t.pan<0?"L "+Math.round(-t.pan*100):"R "+Math.round(t.pan*100);$("dawMute").checked=t.muted;$("dawLowCut").value=t.lowCut||0;$("dawLowCutValue").textContent=(t.lowCut||0)+" Hz";$("dawTone").value=t.tone||0;$("dawToneValue").textContent=(t.tone||0)+" dB";$("dawReverb").value=Math.round((t.reverb||0)*100);$("dawReverbValue").textContent=Math.round((t.reverb||0)*100)+"%";$("dawDelay").value=Math.round((t.delay||0)*100);$("dawDelayValue").textContent=Math.round((t.delay||0)*100)+"%";renderTracks();renderGrid()}
function renderGrid(){
 const t=selectedTrack(),host=$("dawGrid");host.replaceChildren();
 const grid=document.createElement("div");grid.className="daw-note-grid";
 const blank=document.createElement("span");grid.append(blank);
 for(let s=0;s<16;s++){const h=document.createElement("span");h.className="daw-step-head";h.textContent=String(s+1);grid.append(h)}
 if(t.type==="audio"){
  const info=document.createElement("div");info.style.cssText="grid-column:1/-1;padding:20px;border:1px solid #33516d;border-radius:10px;background:repeating-linear-gradient(90deg,#142b3c 0 5px,#18354a 5px 8px);color:#d8eaff;min-height:110px";
  const player=document.getElementById("player");info.textContent=player?.src?"🎙️ Deine Aufnahme ist als Vocal-Spur eingebunden. Lautstärke und Startposition stellst du unten im Mixer ein.":"🎙️ Füge zuerst im Songstudio eine Stimme hinzu. Danach wird sie hier als Vocal-Spur verwendet.";grid.append(info);host.append(grid);return;
 }else if(t.type==="drums"){
  for(const r of drumRows){
   const label=document.createElement("span");label.className="daw-row-label";label.textContent=r.name;grid.append(label);
   for(let s=0;s<16;s++){const cell=document.createElement("button");cell.type="button";const active=t.notes.some(n=>n.bar===bar&&n.step===s&&n.pitch===r.midi);cell.className="daw-cell"+(active?" active drum-active":"");cell.setAttribute("aria-label",r.name+" Step "+(s+1));cell.addEventListener("click",()=>{const i=t.notes.findIndex(n=>n.bar===bar&&n.step===s&&n.pitch===r.midi);if(i>=0)t.notes.splice(i,1);else t.notes.push(note(t,bar,s,r.midi,1,.8));renderGrid();renderTimeline();renderTracks()});grid.append(cell)}
  }
 }else{
  for(let row=0;row<12;row++){
   const midi=72-row,label=document.createElement("span");label.className="daw-row-label";label.textContent=names[((midi%12)+12)%12]+(Math.floor(midi/12)-1);grid.append(label);
   for(let s=0;s<16;s++){const cell=document.createElement("button");cell.type="button";const active=t.notes.some(n=>n.bar===bar&&n.step===s&&n.pitch===midi);cell.className="daw-cell"+(active?" active":"");cell.setAttribute("aria-label",label.textContent+" Step "+(s+1));cell.addEventListener("click",()=>{const i=t.notes.findIndex(n=>n.bar===bar&&n.step===s&&n.pitch===midi);if(i>=0)t.notes.splice(i,1);else t.notes.push(note(t,bar,s,midi,Number($("dawNoteLength").value)||2,.75));renderGrid();renderTimeline();renderTracks()});grid.append(cell)}
  }
 }
 host.append(grid);
}
function renderKeyboard(){
 const host=$("dawKeys");host.replaceChildren();
 for(let i=0;i<12;i++){
  const midi=60+i,button=document.createElement("button");button.type="button";button.textContent=names[i];button.title="Note "+names[i]+" spielen";
  button.addEventListener("click",async()=>{
   try{
    const AC=window.AudioContext||window.webkitAudioContext;if(!liveContext)liveContext=new AC();if(liveContext.state==="suspended")await liveContext.resume();
    const t=selectedTrack(),now=liveContext.currentTime,o=liveContext.createOscillator(),g=liveContext.createGain();
    o.type=t.instrument==="Rave Lead"||t.instrument==="Reese Bass"?"sawtooth":t.instrument==="Piano"?"triangle":"sine";
    o.frequency.value=midiHz(midi);g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(.18,now+.012);g.gain.exponentialRampToValueAtTime(.0001,now+.28);o.connect(g).connect(liveContext.destination);o.start(now);o.stop(now+.3);
    if(recordKeys&&t.type==="melody"){t.notes.push(note(t,bar,recordStep,midi,Number($("dawNoteLength").value)||2,.75));recordStep=(recordStep+1)%16;$("dawRecordPosition").textContent="Step "+(recordStep+1);renderGrid();renderTimeline();renderTracks()}
   }catch(e){$("dawStatus").textContent="Keyboard-Audio nicht verfügbar: "+e.message}
  });
  host.append(button);
 }
}
$("dawRecordKeys").addEventListener("click",()=>{recordKeys=!recordKeys;recordStep=0;$("dawRecordKeys").setAttribute("aria-pressed",String(recordKeys));$("dawRecordKeys").textContent=recordKeys?"● Einspielen: An":"● Einspielen: Aus";$("dawRecordPosition").textContent="Step 1";if(recordKeys&&selectedTrack().type!=="melody"){const first=tracks.find(t=>t.type==="melody");if(first)selectTrack(first.id)}});
function midiHz(m){return 440*Math.pow(2,(m-69)/12)}
function addEnv(ctx,node,gain,t,duration,peak){
 const g=ctx.createGain();g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(.0002,peak),t+.008);g.gain.setValueAtTime(Math.max(.0002,peak),Math.max(t+.009,t+duration*.65));g.gain.exponentialRampToValueAtTime(.0001,t+duration);node.connect(g).connect(gain);return g;
}
function makeNoise(ctx){const b=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.25),ctx.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;return b}
function drum(ctx,out,kind,t,beat,vel,noise){
 if(kind===36){
  const o=ctx.createOscillator(),g=ctx.createGain(),click=ctx.createBufferSource(),f=ctx.createBiquadFilter(),cg=ctx.createGain();
  o.type="sine";o.frequency.setValueAtTime(158,t);o.frequency.exponentialRampToValueAtTime(42,t+.145);
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.98*vel,t+.004);g.gain.exponentialRampToValueAtTime(.0001,t+.31);
  o.connect(g).connect(out);o.start(t);o.stop(t+.32);
  click.buffer=noise;f.type="highpass";f.frequency.value=3200;cg.gain.setValueAtTime(.1*vel,t);cg.gain.exponentialRampToValueAtTime(.0001,t+.018);
  click.connect(f).connect(cg).connect(out);click.start(t);click.stop(t+.02);
 }else if(kind===38){
  const src=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain(),body=ctx.createOscillator(),bg=ctx.createGain();
  src.buffer=noise;f.type="highpass";f.frequency.value=1450;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.32*vel,t+.003);g.gain.exponentialRampToValueAtTime(.0001,t+.19);
  src.connect(f).connect(g).connect(out);src.start(t);src.stop(t+.2);
  body.type="triangle";body.frequency.setValueAtTime(205,t);body.frequency.exponentialRampToValueAtTime(110,t+.085);bg.gain.setValueAtTime(.0001,t);bg.gain.exponentialRampToValueAtTime(.12*vel,t+.003);bg.gain.exponentialRampToValueAtTime(.0001,t+.12);
  body.connect(bg).connect(out);body.start(t);body.stop(t+.13);
 }else{
  const src=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();
  src.buffer=noise;f.type="highpass";f.frequency.value=kind===46?4800:kind===49?7200:kind===51?6200:7600;
  const dur=kind===46?.18:kind===49?.62:kind===51?.24:.052,level=kind===49?.24:kind===51?.15:.16;
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(level*vel,t+.002);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  src.connect(f).connect(g).connect(out);src.start(t);src.stop(t+dur);
 }
}
async function renderBeat(){
 const AC=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!AC)throw Error("Dein Browser unterstützt den Audio-Export nicht.");
 const rate=44100,beat=60/bpm,bars=32,duration=bars*4*beat,ctx=new AC(2,Math.ceil(duration*rate),rate),master=ctx.createGain();master.gain.value=.78;
 createMasterChain(ctx,master,{lowShelfDb:0,presenceDb:0});
 const noise=makeNoise(ctx);
 for(const t of tracks){
  if(t.muted||t.type==="audio")continue;
  const gain=ctx.createGain();gain.gain.value=t.volume;const pan=ctx.createStereoPanner();pan.pan.value=t.pan;
  const hp=ctx.createBiquadFilter();hp.type="highpass";hp.frequency.value=Number(t.lowCut)||20;hp.Q.value=.707;
  const tone=ctx.createBiquadFilter();tone.type="peaking";tone.frequency.value=2600;tone.Q.value=.8;tone.gain.value=Number(t.tone)||0;
  hp.connect(tone).connect(gain).connect(pan).connect(master);
  if((t.reverb||0)>.001){const convolver=ctx.createConvolver(),wet=ctx.createGain(),ir=ctx.createBuffer(2,Math.floor(rate*1.35),rate);for(let c=0;c<2;c++){const a=ir.getChannelData(c);for(let i=0;i<a.length;i++){const decay=Math.pow(1-i/a.length,3.2);a[i]=(Math.random()*2-1)*decay*.22}}convolver.buffer=ir;wet.gain.value=t.reverb*.34;pan.connect(convolver).connect(wet).connect(master)}
  if((t.delay||0)>.001){const delay=ctx.createDelay(1),feedback=ctx.createGain(),wet=ctx.createGain();delay.delayTime.value=beat*.75;feedback.gain.value=.22;wet.gain.value=t.delay*.3;pan.connect(delay);delay.connect(feedback).connect(delay);delay.connect(wet).connect(master)}
  for(let fullBar=0;fullBar<bars;fullBar++){
   const patternBar=fullBar%4;
   for(const n of t.notes){if(n.bar!==patternBar)continue;const swing=(n.step%2===1&&t.type==="drums")?beat*.018:0;const at=(fullBar*4+n.step/4)*beat+swing,dur=Math.max(.055,n.len*beat/4),variation=1+(((fullBar*7+n.step*3)%5)-2)*.035,vel=Math.max(.08,Math.min(1,n.velocity*variation));
    if(t.type==="drums"){drum(ctx,gain,n.pitch,at,beat,vel,noise);continue}
    const hz=midiHz(n.pitch),inst=t.instrument;
    if(inst==="Piano"||inst==="Pluck"){
      const o=ctx.createOscillator(),g=ctx.createGain(),f=ctx.createBiquadFilter();o.type=inst==="Piano"?"triangle":"sine";o.frequency.value=hz;f.type="lowpass";f.frequency.value=inst==="Piano"?5200:3600;g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(Math.max(.0002,vel*(inst==="Piano"?.28:.24)),at+.006);g.gain.exponentialRampToValueAtTime(.0001,at+Math.min(dur,inst==="Piano"?.85:.38));o.connect(f).connect(g).connect(gain);o.start(at);o.stop(at+Math.min(dur,inst==="Piano"?.9:.4));
    }else{
      const o=ctx.createOscillator(),f=ctx.createBiquadFilter(),g=ctx.createGain();o.type=inst==="Sub Bass"?"sine":inst==="Reese Bass"||inst==="Rave Lead"?"sawtooth":inst==="Organ"?"square":"triangle";o.frequency.value=hz;f.type="lowpass";f.frequency.value=inst==="Sub Bass"?380:inst==="Reese Bass"?1100:inst==="Pad"?1900:inst==="Rave Lead"?6800:3200;f.Q.value=inst==="Rave Lead"?2.2:.7;g.gain.setValueAtTime(.0001,at);g.gain.exponentialRampToValueAtTime(Math.max(.0002,vel*(inst==="Pad"?.11:.19)),at+.012);g.gain.setValueAtTime(Math.max(.0002,vel*(inst==="Pad"?.11:.19)),Math.max(at+.013,at+dur*.72));g.gain.exponentialRampToValueAtTime(.0001,at+dur);o.connect(f).connect(g).connect(gain);o.start(at);o.stop(at+dur+.01);
      if(inst==="Reese Bass"||inst==="Rave Lead"){const o2=ctx.createOscillator(),g2=ctx.createGain();o2.type="sawtooth";o2.frequency.value=hz*(inst==="Rave Lead"?1.005:.997);g2.gain.value=vel*.07;o2.connect(g2).connect(gain);o2.start(at);o2.stop(at+dur+.01)}
    }
   }
   if(t.type==="drums"&&fullBar%8===7){const fillStart=(fullBar*4+3)*beat;for(let roll=0;roll<4;roll++)drum(ctx,gain,38,fillStart+roll*beat/4,beat,.42+roll*.1,noise);if(fullBar+1<bars)drum(ctx,gain,49,(fullBar+1)*4*beat,.25,.5,noise)}
  }
 }
 const rendered=await ctx.startRendering();
 const meter=finalizeAudioBuffer(rendered,-1,1.8);
 $("dawStatus").textContent="Mastering abgeschlossen · 44,1 kHz / 24-Bit WAV · Peak "+(20*Math.log10(Math.max(meter.peakAfter,1e-8))).toFixed(1)+" dBFS";
 return audioBufferToWav24(rendered);
}
async function preview(){const status=$("dawStatus");status.textContent="Beat wird gerendert …";$("dawPlay").disabled=true;try{latestBlob=await renderBeat();if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(latestBlob);previewAudio.src=previewUrl;previewAudio.hidden=false;await previewAudio.play();status.textContent="Dein Beat läuft. Du kannst ihn jetzt anhören."}catch(e){status.textContent="Audio-Fehler: "+e.message}finally{$("dawPlay").disabled=false}}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
function settings(){const vocal=tracks.find(t=>t.type==="audio");return {bpm,style:window.__vexoraSelectedMusicStyle||"hardtek",vocalStyle:$("dawVocalStyle").value,autoVocal:$("dawAutoVocal").checked,key:Number($("dawTuneKey").value),scale:$("dawTuneScale").value,tuneAmount:Number($("dawTuneAmount").value),voiceVolume:vocal?.volume??.94,voicePan:vocal?.pan??0,voiceMuted:vocal?.muted??false,vocalOffsetBars:Number($("dawVoiceOffset").value)||0}}
$("dawBar").addEventListener("change",()=>{bar=Number($("dawBar").value);renderGrid()});
$("dawBpm").addEventListener("change",()=>{bpm=Math.max(90,Math.min(180,Number($("dawBpm").value)||150));$("dawBpm").value=bpm});
$("dawAddTrack").addEventListener("click",()=>{const used=tracks.map(t=>t.instrument),inst=instruments.find(x=>x!=="Kit"&&!used.includes(x))||"Rave Lead",id="track-"+(tracks.length+1);tracks.push({id,name:inst+" "+(tracks.length-4),type:"melody",instrument:inst,volume:.55,pan:0,muted:false,notes:[]});renderTimeline();selectTrack(id)});
$("dawInstrument").addEventListener("change",e=>{selectedTrack().instrument=e.target.value;selectedTrack().name=e.target.value;renderTracks();renderTimeline();$("dawSelectedName").textContent=selectedTrack().name});
$("dawVolume").addEventListener("input",e=>{selectedTrack().volume=Number(e.target.value)/100;$("dawVolumeValue").textContent=e.target.value+"%";});
$("dawPan").addEventListener("input",e=>{selectedTrack().pan=Number(e.target.value)/100;$("dawPanValue").textContent=Number(e.target.value)===0?"Mitte":Number(e.target.value)<0?"L "+Math.abs(e.target.value)+"%":"R "+e.target.value+"%"});
$("dawMute").addEventListener("change",e=>{selectedTrack().muted=e.target.checked;renderTracks();renderTimeline()});
$("dawLowCut").addEventListener("input",e=>{selectedTrack().lowCut=Number(e.target.value);$("dawLowCutValue").textContent=e.target.value+" Hz"});
$("dawTone").addEventListener("input",e=>{selectedTrack().tone=Number(e.target.value);$("dawToneValue").textContent=e.target.value+" dB"});
$("dawReverb").addEventListener("input",e=>{selectedTrack().reverb=Number(e.target.value)/100;$("dawReverbValue").textContent=e.target.value+"%"});
$("dawDelay").addEventListener("input",e=>{selectedTrack().delay=Number(e.target.value)/100;$("dawDelayValue").textContent=e.target.value+"%"});
$("dawVoiceOffset").addEventListener("change",()=>{const t=tracks.find(x=>x.type==="audio");if(t)t.offsetBars=Number($("dawVoiceOffset").value)});
$("dawPlay").addEventListener("click",preview);
$("dawStop").addEventListener("click",()=>{previewAudio.pause();previewAudio.currentTime=0;$("dawStatus").textContent="Wiedergabe gestoppt."});
$("dawExport").addEventListener("click",async()=>{try{$("dawStatus").textContent="WAV wird exportiert …";latestBlob=await renderBeat();download(latestBlob,"VEXORA-Beat.wav");$("dawStatus").textContent="WAV exportiert."}catch(e){$("dawStatus").textContent=e.message}});
$("dawSaveProject").addEventListener("click",()=>download(new Blob([JSON.stringify({name:"VEXORA Projekt",bpm,tracks},null,2)],{type:"application/json"}),"VEXORA-Projekt.json"));
$("dawTuneAmount").addEventListener("input",e=>$("dawTuneValue").textContent=e.target.value+"%");
$("dawUseBeat").addEventListener("click",async()=>{try{$("dawUseBeat").disabled=true;$("dawStatus").textContent="Dein Beat wird vorbereitet …";const blob=await renderBeat();window.dispatchEvent(new CustomEvent("vexora:daw-beat-ready",{detail:{blob,settings:settings()}}));$("dawStatus").textContent="Beat übernommen. Der Song wird jetzt erstellt."}catch(e){$("dawStatus").textContent="Beat konnte nicht übernommen werden: "+e.message}finally{$("dawUseBeat").disabled=false}});
$("dawClose").addEventListener("click",()=>{previewAudio.pause();window.dispatchEvent(new Event("vexora:daw-close"))});
const inst=$("dawInstrument");for(const i of instruments){const o=document.createElement("option");o.value=i;o.textContent=i;inst.append(o)}
window.VexoraDAW={open(){ $("dawStudio").hidden=false;$("songWizard").hidden=true;const player=document.getElementById("player");if(player?.src){const vocal=tracks.find(t=>t.type==="audio");if(vocal)vocal.name="Stimme · Aufnahme"}renderTimeline();selectTrack(selected)},close(){previewAudio.pause();$("dawStudio").hidden=true;$("songWizard").hidden=false},getSettings:settings};
renderTimeline();selectTrack(selected);renderKeyboard();
