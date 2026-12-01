import { VexoraAudioEngine } from "./engine.js";
const host=document.getElementById("vexora-engine-status");
const preview=document.getElementById("vexora-engine-player");
const make=document.getElementById("vexora-engine-beat");
const test=document.getElementById("vexora-engine-test");
const low=document.getElementById("vexora-eq-low"), mid=document.getElementById("vexora-eq-mid"), high=document.getElementById("vexora-eq-high");
let engine=null, currentUrl=null;
function status(message){if(host)host.textContent=message}
function ensureEngine(){if(!engine)engine=new VexoraAudioEngine();return engine}
for(const [el,key] of [[low,"lowDb"],[mid,"midDb"],[high,"highDb"]]){
  el?.addEventListener("input",()=>{const e=ensureEngine();e.setEQ({[key]:Number(el.value)});document.getElementById(el.id+"-value").textContent=Number(el.value)>0?"+"+el.value+" dB":el.value+" dB";});
}
test?.addEventListener("click",async()=>{
  test.disabled=true;
  try{
    const e=ensureEngine();await e.resume();
    const osc=e.context.createOscillator(),gain=e.context.createGain();
    osc.type="sawtooth";osc.frequency.setValueAtTime(110,e.context.currentTime);osc.frequency.exponentialRampToValueAtTime(440,e.context.currentTime+1.1);
    gain.gain.setValueAtTime(.0001,e.context.currentTime);gain.gain.exponentialRampToValueAtTime(.16,e.context.currentTime+.04);gain.gain.exponentialRampToValueAtTime(.0001,e.context.currentTime+1.3);
    osc.connect(gain).connect(e.input);osc.start();osc.stop(e.context.currentTime+1.35);
    status("Audio Engine aktiv – Signalweg und Master-Ausgang funktionieren.");
  }catch(err){status("Audio Engine: "+(err.message||"Fehler"));}
  finally{test.disabled=false;}
});
make?.addEventListener("click",async()=>{
  make.disabled=true;status("VEXORA Engine rendert den Beat lokal …");
  try{
    const e=ensureEngine();
    const blob=await e.renderBeat({bpm:Number(document.getElementById("songBpm")?.value||150),style:document.getElementById("songStyle")?.value||"hardtek",bars:16});
    if(currentUrl)URL.revokeObjectURL(currentUrl);
    currentUrl=URL.createObjectURL(blob);preview.src=currentUrl;preview.hidden=false;preview.load();
    const download=document.getElementById("vexora-engine-download");
    download.href=currentUrl;download.hidden=false;
    status("Engine-Beat fertig: 16 Takte, Stereo-WAV, 44,1 kHz. Die Verarbeitung lief lokal.");
  }catch(err){status("Beat-Rendering fehlgeschlagen: "+(err.message||"Unbekannter Fehler"));}
  finally{make.disabled=false;}
});
window.addEventListener("pagehide",()=>{if(currentUrl)URL.revokeObjectURL(currentUrl);});
