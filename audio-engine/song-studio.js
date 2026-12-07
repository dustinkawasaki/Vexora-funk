import { VexoraAudioEngine } from "./engine.js";
import { finalizeAudioBuffer } from "./mastering.js";
import { saveSong } from "./song-library.js";
import { analyzePitchKey, correctPitchBlob } from "./pitch-correction.js";
import "./daw.js";
(()=> {
 const recordBtn=document.getElementById('recordButton'),stopBtn=document.getElementById('stop'),playBtn=document.getElementById('play'),downloadBtn=document.getElementById('download');
 const status=document.getElementById('status'),player=document.getElementById('player'),canvas=document.getElementById('visualizer'),ctx=canvas.getContext('2d');
 const autoModeBtn=document.getElementById('autoMode'),advancedModeBtn=document.getElementById('advancedMode'),advancedSettings=document.getElementById('advancedSettings'),modeHint=document.getElementById('modeHint');
 const volumeSlider=document.getElementById('playbackVolume'),volumeValue=document.getElementById('volumeValue');
 const applyTuneBtn=document.getElementById('applyTune'),restoreBtn=document.getElementById('restoreOriginal'),tuneStatus=document.getElementById('tuneStatus'),tuneAmount=document.getElementById('tuneAmount'),tuneAmountValue=document.getElementById('tuneAmountValue');
 let stream=null,recorder=null,chunks=[],audioUrl=null,originalUrl=null,originalBlob=null,audioContext=null,analyser=null,raf=0;
 function setStatus(s){status.textContent=s}
 function resize(){const dpr=window.devicePixelRatio||1;canvas.width=Math.max(1,canvas.clientWidth*dpr);canvas.height=Math.max(1,canvas.clientHeight*dpr)}
 function drawIdle(){cancelAnimationFrame(raf);resize();ctx.clearRect(0,0,canvas.width,canvas.height);ctx.strokeStyle='#58d4c3';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,canvas.height/2);ctx.lineTo(canvas.width,canvas.height/2);ctx.stroke()}
 function draw(){if(!analyser)return;const data=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(data);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.lineWidth=2;ctx.strokeStyle='#82aaff';ctx.beginPath();const step=canvas.width/data.length;for(let i=0;i<data.length;i++){const y=(data[i]/255)*canvas.height;i===0?ctx.moveTo(0,y):ctx.lineTo(i*step,y)}ctx.stroke();raf=requestAnimationFrame(draw)}
 async function start(){recordBtn.disabled=true;setStatus('Mikrofonberechtigung wird angefragt …');try{
   if(!window.isSecureContext)throw new Error('Mikrofonzugriff ist nur über eine sichere HTTPS-Verbindung möglich.');
   if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error('Dieser Browser unterstützt die benötigte Aufnahmefunktion nicht. Bitte öffne das Studio in Chrome oder einem aktuellen Browser.');
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   audioContext=new(window.AudioContext||window.webkitAudioContext)();await audioContext.resume();analyser=audioContext.createAnalyser();analyser.fftSize=2048;audioContext.createMediaStreamSource(stream).connect(analyser);chunks=[];const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onstop=()=>{const blob=new Blob(chunks,{type:recorder.mimeType||'audio/webm'});if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=URL.createObjectURL(blob);originalUrl=audioUrl;originalBlob=blob;player.src=audioUrl;applyTuneBtn.disabled=false;restoreBtn.disabled=true;tuneStatus.textContent='Aufnahme bereit für Auto-Tune.';player.hidden=false;playBtn.disabled=false;downloadBtn.disabled=false;downloadBtn.dataset.type=blob.type;setStatus('Aufnahme fertig. Du kannst sie anhören oder speichern.');
   window.dispatchEvent(new CustomEvent('vexora:source-ready',{detail:{name:'Mikrofonaufnahme'}}));stream?.getTracks().forEach(t=>t.stop());stream=null;audioContext?.close();audioContext=null;analyser=null;drawIdle();recordBtn.disabled=false;stopBtn.disabled=true};recorder.start();stopBtn.disabled=false;setStatus('Aufnahme läuft …');draw()}catch(e){recordBtn.disabled=false;const messages={NotAllowedError:'Mikrofonzugriff wurde nicht erlaubt. Bitte in den Website-Einstellungen das Mikrofon freigeben und erneut versuchen.',PermissionDeniedError:'Mikrofonzugriff wurde blockiert. Bitte die Mikrofonberechtigung im Browser freigeben.',NotFoundError:'Es wurde kein Mikrofon gefunden. Bitte prüfe dein angeschlossenes Mikrofon.',NotReadableError:'Das Mikrofon wird gerade von einer anderen App verwendet oder ist nicht verfügbar.',SecurityError:'Der Browser blockiert das Mikrofon, weil die Verbindung nicht sicher ist.'};setStatus(messages[e.name]||e.message||'Mikrofonzugriff fehlgeschlagen. Bitte Berechtigung und Mikrofon prüfen.');stream?.getTracks().forEach(t=>t.stop());stream=null;audioContext?.close();audioContext=null;analyser=null;drawIdle()}}
 
 let currentTuneMode='auto';
 async function makeWav(blob,voiceInfo=null){
   const detected=voiceInfo||(currentTuneMode==='auto'?await analyzeVoice(blob):{
     key:Number(document.getElementById('tuneKey').value),
     scale:document.getElementById('tuneScale').value
   });
   tuneStatus.textContent='Erkannte Tonart: '+(detected.pitchClass||'manuell')+' · '+(detected.scale==='major'?'Dur':'Moll')+'. VEXORA korrigiert die Tonhöhe …';
   return correctPitchBlob(blob,{
     key:detected.key,
     scale:detected.scale,
     amount:Number(tuneAmount.value),
     autoDirector:document.getElementById('autoDirector').checked,
     onProgress:percent=>{tuneStatus.textContent='VEXORA Auto-Tune … '+percent+'%'}
   });
 }
 tuneAmount.addEventListener('input',()=>tuneAmountValue.textContent=tuneAmount.value+'%');
 function setStudioMode(mode){
   currentTuneMode=mode;
   const advanced=mode==='advanced';
   advancedSettings.hidden=!advanced;
   autoModeBtn.setAttribute('aria-pressed',String(!advanced));
   advancedModeBtn.setAttribute('aria-pressed',String(advanced));
   if(!advanced){
     document.getElementById('tuneKey').value='0';
     document.getElementById('tuneScale').value='minor';
     tuneAmount.value='75';tuneAmountValue.textContent='75%';
     document.getElementById('autoDirector').checked=true;
     modeHint.textContent='Automatik ist aktiv: VEXORA analysiert deine Stimme lokal, erkennt eine passende Tonart und passt die Korrektur bei gehaltenen Tönen an. Das ist keine Cloud-KI.';
   }else{
     modeHint.textContent='Du hast die Kontrolle: Passe Tonart, Tonleiter, Stärke und Auto-Director selbst an.';
   }
 }
 autoModeBtn.addEventListener('click',()=>setStudioMode('auto'));
 advancedModeBtn.addEventListener('click',()=>setStudioMode('advanced'));
 setStudioMode('auto');
 applyTuneBtn.addEventListener('click',async()=>{
   if(!originalBlob)return;applyTuneBtn.disabled=true;restoreBtn.disabled=true;tuneStatus.textContent='VEXORA startet die Tonhöhenanalyse …';
   try{const result=await makeWav(originalBlob);if(audioUrl&&audioUrl!==originalUrl)URL.revokeObjectURL(audioUrl);audioUrl=URL.createObjectURL(result.blob);player.src=audioUrl;player.load();restoreBtn.disabled=false;downloadBtn.disabled=false;downloadBtn.dataset.type='audio/wav';tuneStatus.textContent='Fertig! Adaptive Auto-Tune-Korrektur angewendet. Erkannte langgezogene Stellen: '+result.sustainedSections+'. In diesen Passagen wurde stärker korrigiert.';setStatus('Auto-Tune-Version ist bereit.')}
   catch(e){tuneStatus.textContent='Auto-Tune fehlgeschlagen: '+(e.message||'Unbekannter Fehler')}
   finally{applyTuneBtn.disabled=false}
 });
 restoreBtn.addEventListener('click',()=>{if(!originalUrl)return;if(audioUrl&&audioUrl!==originalUrl)URL.revokeObjectURL(audioUrl);audioUrl=originalUrl;player.src=originalUrl;player.load();restoreBtn.disabled=true;tuneStatus.textContent='Originalaufnahme wiederhergestellt.';downloadBtn.dataset.type=originalBlob?.type||'audio/webm'});

 volumeSlider.addEventListener('input',()=>{const volume=Number(volumeSlider.value);player.volume=volume/100;volumeValue.textContent=volume+'%'});player.volume=1;
 recordBtn.addEventListener('click',start);stopBtn.addEventListener('click',()=>{if(recorder&&recorder.state!=='inactive')recorder.stop()});playBtn.addEventListener('click',()=>player.play());downloadBtn.addEventListener('click',()=>{if(!audioUrl)return;const a=document.createElement('a');a.href=audioUrl;a.download='vexora-aufnahme.'+((downloadBtn.dataset.type||'').includes('wav')?'wav':(downloadBtn.dataset.type||'').includes('mp4')?'mp4':'webm');a.click()});window.addEventListener('resize',drawIdle);drawIdle();

 const songStyle=document.getElementById('songStyle'),songBpm=document.getElementById('songBpm'),songBpmValue=document.getElementById('songBpmValue'),songKey=document.getElementById('songKey'),generateSongBtn=document.getElementById('generateSong'),sendSongBtn=document.getElementById('sendSong'),songStatus=document.getElementById('songStatus'),songQuotaStatus=document.getElementById('songQuotaStatus');
 let generatedSongBlob=null;
 songBpm.addEventListener('input',()=>songBpmValue.textContent=songBpm.value+' BPM');
 function encodeMonoWav(samples,sr){const b=new ArrayBuffer(44+samples.length*2),v=new DataView(b),w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i))};w(0,'RIFF');v.setUint32(4,b.byteLength-8,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,samples.length*2,true);for(let i=0,o=44;i<samples.length;i++,o+=2){const x=Math.max(-1,Math.min(1,samples[i]));v.setInt16(o,x<0?x*32768:x*32767,true)}return new Blob([b],{type:'audio/wav'})}

 function pitchClassName(n){return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((n%12)+12)%12]}
 async function analyzeVoice(blob){return analyzePitchKey(blob)}
 function encodeStereoWav(left,right,sr){
  const frames=Math.max(left.length,right.length),buffer=new ArrayBuffer(44+frames*4),v=new DataView(buffer);
  const write=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i))};
  write(0,'RIFF');v.setUint32(4,buffer.byteLength-8,true);write(8,'WAVE');write(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,sr,true);v.setUint32(28,sr*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);write(36,'data');v.setUint32(40,frames*4,true);
  let o=44;for(let i=0;i<frames;i++){for(const data of [left,right]){const x=Math.max(-1,Math.min(1,data[i]||0));v.setInt16(o,x<0?x*32768:x*32767,true);o+=2}}
  return new Blob([buffer],{type:'audio/wav'});
 }
 async function mixVoiceAndBeat(vocalBlob,beatBlob,settings={}){
  const AC=window.OfflineAudioContext||window.webkitOfflineAudioContext,LiveAC=window.AudioContext||window.webkitAudioContext;
  if(!AC||!LiveAC)throw Error('Song-Mixing wird in diesem Browser nicht unterstützt.');
  const sr=22050,decode=async blob=>{const a=new LiveAC({sampleRate:sr});try{return await a.decodeAudioData(await blob.arrayBuffer())}finally{await a.close()}};
  const [vocal,beat]=await Promise.all([decode(vocalBlob),decode(beatBlob)]);
  const offset=Math.max(0,Math.min(16,Number(settings.vocalOffsetBars??4)))*4*60/Number(songBpm.value),voiceStart=Math.round(offset*sr);
  const frames=Math.max(beat.duration*sr,voiceStart+vocal.duration*sr),ctx=new AC(2,Math.ceil(frames),sr);
  const graph=VexoraAudioEngine.createStudioMixGraph(ctx,{bpm:Number(songBpm.value),musicStyle:settings.style||songStyle.value,vocalStyle:settings.vocalStyle||"auto",autoVocal:settings.autoVocal!==false});
  graph.voiceInput.gain.value=settings.voiceMuted?0:Math.max(0,Math.min(1.5,Number(settings.voiceVolume??.94)));
  if(graph.voicePan)graph.voicePan.pan.value=Math.max(-1,Math.min(1,Number(settings.voicePan??0)));
  const beatSrc=ctx.createBufferSource(),beatFrames=Math.ceil(beat.duration*sr),beatBuf=ctx.createBuffer(2,beatFrames,sr);
  for(let channel=0;channel<2;channel++){
   const source=beat.getChannelData(Math.min(channel,beat.numberOfChannels-1)),target=beatBuf.getChannelData(channel);
   for(let i=0;i<beatFrames;i++){const p=i*beat.sampleRate/sr,lo=Math.floor(p),frac=p-lo;target[i]=(source[lo]||0)*(1-frac)+(source[Math.min(lo+1,source.length-1)]||0)*frac}
  }
  beatSrc.buffer=beatBuf;beatSrc.connect(graph.beatInput);beatSrc.start(0);
  const vocalBuf=ctx.createBuffer(1,Math.ceil(vocal.duration*sr),sr),vocalData=vocalBuf.getChannelData(0),srcVocal=vocal.getChannelData(0);
  for(let i=0;i<vocalData.length;i++){const p=i*vocal.sampleRate/sr,lo=Math.floor(p),frac=p-lo;vocalData[i]=(srcVocal[lo]||0)*(1-frac)+(srcVocal[Math.min(lo+1,srcVocal.length-1)]||0)*frac}
  // Gentle local downward expander reduces quiet room noise between phrases without an external AI service.
  if(settings.autoVocal!==false){
   const block=Math.max(128,Math.round(sr*.02));let gain=1;
   for(let start=0;start<vocalData.length;start+=block){
    const end=Math.min(vocalData.length,start+block);let energy=0;
    for(let i=start;i<end;i++)energy+=vocalData[i]*vocalData[i];
    const rms=Math.sqrt(energy/Math.max(1,end-start));
    const target=rms<0.0022?0.42:1;
    const smoothing=target<gain?0.28:0.07;
    for(let i=start;i<end;i++){gain+=(target-gain)*smoothing;vocalData[i]*=gain}
   }
  }
  const voiceSrc=ctx.createBufferSource();voiceSrc.buffer=vocalBuf;voiceSrc.connect(graph.voiceInput);voiceSrc.start(offset);
  const rendered=await ctx.startRendering();
  finalizeAudioBuffer(rendered, -1, 1.8);
  const left=rendered.getChannelData(0),right=rendered.getChannelData(1);
  return encodeStereoWav(left,right,sr);
 }
 async function composeLocalBeat(voiceInfo=null){
  const AC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!AC)throw Error('Lokale Audio-Komposition wird nicht unterstützt. Bitte Chrome verwenden.');
  const sr=22050,bpm=Number(songBpm.value),beat=60/bpm,bars=32,duration=bars*4*beat;
  const ctx=new AC(2,Math.ceil(duration*sr),sr);
  const master=ctx.createGain(),bus=ctx.createDynamicsCompressor(),limiter=ctx.createDynamicsCompressor();
  master.gain.value=.78;bus.threshold.value=-16;bus.knee.value=10;bus.ratio.value=2.8;bus.attack.value=.006;bus.release.value=.18;
  limiter.threshold.value=-1.2;limiter.knee.value=0;limiter.ratio.value=18;limiter.attack.value=.001;limiter.release.value=.08;
  master.connect(bus).connect(limiter).connect(ctx.destination);
  const style=songStyle.value,key=voiceInfo?voiceInfo.key:Number(songKey.value);
  const major=voiceInfo?.scale==='major',scale=major?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,10];
  const progression=major?[0,7,9,5]:[0,8,3,10];
  let seed=(Date.now()^Math.floor(Math.random()*4294967295))>>>0;
  const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
  const hz=m=>440*Math.pow(2,(m-69)/12);
  const panNode=(amount=0)=>{const p=ctx.createStereoPanner();p.pan.value=amount;p.connect(master);return p};
  const noiseBuffer=ctx.createBuffer(1,sr, sr);
  const noiseData=noiseBuffer.getChannelData(0);for(let i=0;i<sr;i++)noiseData[i]=rand()*2-1;
  function envelope(g,t,peak,attack,decay,end){g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(.0002,peak),t+attack);g.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+decay+end))}
  function noise(t,d,vol,cut=5000,pan=0,kind='highpass'){
   if(t<0||t>=duration)return;
   const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
   src.buffer=noiseBuffer;filter.type=kind;filter.frequency.setValueAtTime(cut,t);
   gain.gain.setValueAtTime(Math.max(.0001,vol),t);gain.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+d));
   src.connect(filter).connect(gain).connect(panNode(pan));src.start(t);src.stop(Math.min(duration,t+d));
  }
  function kick(t,power=1){
   if(t<0||t>=duration)return;
   const osc=ctx.createOscillator(),gain=ctx.createGain(),click=ctx.createBufferSource(),cf=ctx.createBiquadFilter(),cg=ctx.createGain();
   osc.type='sine';osc.frequency.setValueAtTime(165,t);osc.frequency.exponentialRampToValueAtTime(style==='hardstyle'?38:43,t+.16);
   gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(.98*power,t+.004);gain.gain.exponentialRampToValueAtTime(.0001,t+.34);
   osc.connect(gain).connect(panNode(0));osc.start(t);osc.stop(Math.min(duration,t+.35));
   click.buffer=noiseBuffer;cf.type='highpass';cf.frequency.value=3200;cg.gain.setValueAtTime(.12*power,t);cg.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+.018));
   click.connect(cf).connect(cg).connect(panNode(0));click.start(t);click.stop(Math.min(duration,t+.02));
  }
  function snare(t,vol=.22,pan=0){
   noise(t,.19,vol,1250,pan);
   const o=ctx.createOscillator(),g=ctx.createGain();o.type='triangle';o.frequency.setValueAtTime(190,t);o.frequency.exponentialRampToValueAtTime(105,t+.09);
   g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol*.42,t+.003);g.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+.12));
   o.connect(g).connect(panNode(pan));o.start(t);o.stop(Math.min(duration,t+.13));
  }
  function bass(t,midi,d,vol=.2,accent=1){
   if(t>=duration)return;
   const sub=ctx.createOscillator(),subGain=ctx.createGain(),mid=ctx.createOscillator(),filter=ctx.createBiquadFilter(),midGain=ctx.createGain();
   sub.type='sine';sub.frequency.value=hz(midi-12);
   mid.type=style==='hardtek'||style==='hardstyle'?'sawtooth':'triangle';mid.frequency.value=hz(midi);
   filter.type='lowpass';filter.frequency.setValueAtTime(style==='hardtek'?1500:style==='hardstyle'?1900:850,t);filter.frequency.exponentialRampToValueAtTime(150,t+d);
   subGain.gain.setValueAtTime(.0001,t);subGain.gain.exponentialRampToValueAtTime(vol*.72*accent,t+.008);subGain.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+d));
   midGain.gain.setValueAtTime(.0001,t);midGain.gain.exponentialRampToValueAtTime(vol*.48*accent,t+.012);midGain.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+d));
   sub.connect(subGain).connect(panNode(0));mid.connect(filter).connect(midGain).connect(panNode(-.08));
   sub.start(t);mid.start(t);sub.stop(Math.min(duration,t+d+.01));mid.stop(Math.min(duration,t+d+.01));
  }
  function synth(t,midi,d,vol=.06,wave='sawtooth',pan=0,cut=4200){
   if(t>=duration)return;
   const osc=ctx.createOscillator(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
   osc.type=wave;osc.frequency.value=hz(midi);filter.type='lowpass';filter.frequency.setValueAtTime(cut,t);
   filter.frequency.linearRampToValueAtTime(Math.max(700,cut*.55),Math.min(duration,t+d));
   gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),t+.012);gain.gain.setValueAtTime(Math.max(.0002,vol*.72),Math.max(t+.013,t+d*.65));gain.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+d));
   osc.connect(filter).connect(gain).connect(panNode(pan));osc.start(t);osc.stop(Math.min(duration,t+d+.02));
  }
  function chord(t,root,vol=.035){
   const intervals=major?[0,4,7,11]:[0,3,7,10];
   for(let i=0;i<intervals.length;i++){
    synth(t,root+intervals[i]+12,3.55,vol/(i===3?1.4:1),'sawtooth',i%2?-.34:.34,style==='chill'?1100:2600);
   }
  }
  function riser(t,d){
   if(t>=duration)return;
   const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
   src.buffer=noiseBuffer;filter.type='bandpass';filter.frequency.setValueAtTime(500,t);filter.frequency.exponentialRampToValueAtTime(9500,Math.min(duration,t+d));
   gain.gain.setValueAtTime(.0001,t);gain.gain.linearRampToValueAtTime(.11,Math.min(duration,t+d));
   src.connect(filter).connect(gain).connect(panNode(0));src.start(t);src.stop(Math.min(duration,t+d));
  }
  for(let bar=0;bar<bars;bar++){
   const start=bar*4*beat,section=bar<4?'intro':bar<8?'build':bar<20?'drop':bar<24?'break':bar<28?'drop2':'outro';
   const active=section==='drop'||section==='drop2',build=section==='build',breakdown=section==='break',outro=section==='outro';
   const root=key+progression[Math.floor(bar/2)%4]+48;
   if(bar===7||bar===11||bar===19||bar===23||bar===27)riser(start-2*beat,2*beat);
   if(section==='intro'){if(bar>=2){kick(start,.62);noise(start+2*beat,.12,.08,900,-.2)}}
   else if(outro){if(bar===28||bar===30)kick(start,.58);if(bar===28)chord(start,root,.025)}
   else{
    for(let step=0;step<16;step++){
     const t=start+step*beat/4;
     const quarter=step%4===0,backbeat=step===4||step===12;
     const hard=style==='hardtek'||style==='hardstyle';
     const kickHit=hard?quarter:(style==='techno'?quarter:step===0||step===8);
     if(kickHit&&!breakdown)kick(t,(step===0?1:.82)*(build?.72:active?1:.86));
     if(backbeat&&!breakdown)snare(t,active?.25:.17,step===4?-.12:.12);
     if(!breakdown&&step%2===0)noise(t,.045,active?.085:.05,style==='chill'?7200:8500,step%4===0?-.3:.3);
     if(!breakdown&&(step===6||step===14))noise(t,.14,active?.105:.065,5200,step===6?-.25:.25);
     if(active&&hard&&step%4===2&&rand()>.42)noise(t,.028,.045,7600,rand()>.5?.38:-.38);
     if(quarter&&!breakdown&&step%8===0)bass(t,root,beat*.82,active?.23:.15,step===0?1:.85);
    }
    if(!breakdown){
     chord(start,root,active?.035:build?.025:.02);
     for(let step=0;step<8;step++){
      const degree=scale[(bar*2+step*2+(active?0:1))%scale.length],midi=key+degree+72+(style==='hardstyle'?12:0);
      if(active||build||step%2===0)synth(start+step*beat/2,midi,active?beat*.42:beat*.55,active?.052:.032,style==='chill'?'triangle':'sawtooth',step%2?-.22:.22,active?5200:3300);
     }
    }else{
     chord(start,root,.045);
     for(let step=0;step<4;step++)synth(start+step*beat,root+scale[(step*2)%scale.length]+24,beat*.8,.045,'triangle',step%2?-.3:.3,1800);
    }
   }
   if((bar===7||bar===11||bar===19||bar===23||bar===27)&&!outro){
    for(let n=0;n<8;n++)noise(start+4*beat-beat/2+n*beat/16,.035,.035+n*.009,6500+n*280,rand()>.5?.4:-.4);
   }
   if((section==='drop'||section==='drop2')&&bar%4===3){
    for(let n=0;n<4;n++)snare(start+3*beat+n*beat/8,.075+n*.025,n%2?-.25:.25);
   }
  }
  const rendered=await ctx.startRendering();finalizeAudioBuffer(rendered,-1,1.8);
  return encodeStereoWav(rendered.getChannelData(0),rendered.getChannelData(1),sr);
 }
 async function refreshSongQuota(){const token=sessionStorage.getItem('vexora-session');if(!token){songQuotaStatus.textContent='Bitte zuerst im Dashboard mit Discord verbinden. Tageslimit: 3 Songs.';generateSongBtn.disabled=true;createVocalSongBtn.disabled=true;return}try{const r=await fetch('https://vexora-discord.dustinleon11.workers.dev/api/music/quota',{headers:{Authorization:'Bearer '+token},cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error||'Limit konnte nicht geladen werden');if(d.unlimited){songQuotaStatus.textContent='👑 Owner-Modus aktiv: unbegrenzt viele Generierungen.';generateSongBtn.disabled=false;createVocalSongBtn.disabled=false}else{songQuotaStatus.textContent='Heute verwendet: '+d.used+' / '+d.limit+' Songs · Noch verfügbar: '+d.remaining;generateSongBtn.disabled=d.remaining<=0;createVocalSongBtn.disabled=d.remaining<=0}}catch(e){songQuotaStatus.textContent='Limitprüfung nicht verfügbar: '+e.message+' · Generierung bleibt gesperrt.';generateSongBtn.disabled=true;createVocalSongBtn.disabled=true}}

 const createVocalSongBtn=document.getElementById('createVocalSong');
 async function reserveSongGeneration(){
  const token=sessionStorage.getItem('vexora-session');if(!token)throw Error('Bitte zuerst im VEXORA-Dashboard mit Discord verbinden.');
  const res=await fetch('https://vexora-discord.dustinleon11.workers.dev/api/music/quota/consume',{method:'POST',headers:{Authorization:'Bearer '+token},cache:'no-store'});
  const data=await res.json().catch(()=>({}));if(!res.ok){if(data.error==='daily_limit_reached')songQuotaStatus.textContent='Tageslimit erreicht: '+data.used+' / '+data.limit+' Songs. Morgen geht es weiter.';throw Error(data.error==='daily_limit_reached'?'Du hast heute bereits 3 Songs generiert.':(data.error||'Limitprüfung fehlgeschlagen.'))}
  songQuotaStatus.textContent=data.unlimited?'👑 Owner-Modus aktiv: unbegrenzt viele Generierungen.':'Heute verwendet: '+data.used+' / '+data.limit+' Songs · Noch verfügbar: '+data.remaining;
 }
 refreshSongQuota();
 createVocalSongBtn.addEventListener('click',async()=>{
  if(!originalBlob){songStatus.textContent='Bitte zuerst oben deine Stimme aufnehmen und die Aufnahme stoppen.';return}
  generateSongBtn.disabled=true;createVocalSongBtn.disabled=true;sendSongBtn.disabled=true;
  try{
   await reserveSongGeneration();
   const mode=window.__vexoraBeatMode||"auto";
   songStatus.textContent=mode==="auto"?'VEXORA analysiert deine Stimme und sucht eine passende Tonart …':'VEXORA übernimmt deine Beat-Einstellungen …';
   const voiceInfo=mode==="auto"?await analyzeVoice(originalBlob):{key:Number(songKey.value),scale:document.getElementById('tuneScale').value||'minor',pitchClass:pitchClassName(Number(songKey.value)),samples:0};
   document.getElementById('tuneKey').value=String(voiceInfo.key);document.getElementById('tuneScale').value=voiceInfo.scale;
   if(window.__vexoraDAWSettings?.tuneAmount!==undefined)tuneAmount.value=String(window.__vexoraDAWSettings.tuneAmount);
   tuneStatus.textContent='Erkannte musikalische Basis: '+voiceInfo.pitchClass+' '+(voiceInfo.scale==='major'?'Dur':'Moll')+'. Auto-Tune wird vorbereitet …';
   const dawSettings=window.__vexoraDAWSettings||{};
   const tuned=await makeWav(originalBlob,voiceInfo);
   songStatus.textContent='Stimme wird korrigiert. VEXORA bereitet deinen Beat vor …';
   const beatBlob=window.__vexoraCustomBeatBlob||await composeLocalBeat(voiceInfo);
   window.__vexoraCustomBeatBlob=null;
   songStatus.textContent='Gesang und Beat werden zu einer Songdatei gemischt …';
   generatedSongBlob=await mixVoiceAndBeat(tuned.blob,beatBlob,dawSettings);
   window.__vexoraDAWSettings=null;
   if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=URL.createObjectURL(generatedSongBlob);player.src=audioUrl;player.hidden=false;player.load();playBtn.disabled=false;downloadBtn.disabled=false;downloadBtn.dataset.type='audio/wav';sendSongBtn.disabled=false;
   songStatus.textContent='Fertig! '+voiceInfo.pitchClass+' '+(voiceInfo.scale==='major'?'Dur':'Moll')+' erkannt. Deine Auto-Tune-Stimme und der passende Beat sind in einer WAV-Datei gemischt. Du kannst sie anhören, speichern oder an Discord senden.';
   setStatus('VEXORA-Song mit korrigierter Stimme erstellt.');
   window.dispatchEvent(new CustomEvent('vexora:song-ready',{detail:{ok:true}}));
  }catch(e){songStatus.textContent='Song-Erstellung fehlgeschlagen: '+(e.message||'Unbekannter Fehler')}
  finally{await refreshSongQuota();createVocalSongBtn.disabled=false;if(!generateSongBtn.disabled)generateSongBtn.disabled=false}
 });
 generateSongBtn.addEventListener('click',async()=>{generateSongBtn.disabled=true;createVocalSongBtn.disabled=true;sendSongBtn.disabled=true;try{await reserveSongGeneration();songStatus.textContent='VEXORA komponiert Drums, Bass, Akkorde und Melodie lokal …';generatedSongBlob=await composeLocalBeat();if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=URL.createObjectURL(generatedSongBlob);player.src=audioUrl;player.hidden=false;player.load();playBtn.disabled=false;downloadBtn.disabled=false;downloadBtn.dataset.type='audio/wav';sendSongBtn.disabled=false;songStatus.textContent='Dein Beat ist fertig! Anhören, als WAV speichern oder an deinen Discord-DM senden.';setStatus('Lokaler VEXORA-Beat erstellt.')}catch(e){songStatus.textContent='Song-Erstellung fehlgeschlagen: '+(e.message||'Unbekannter Fehler')}finally{await refreshSongQuota();createVocalSongBtn.disabled=false;if(!generateSongBtn.disabled)generateSongBtn.disabled=false}});
 sendSongBtn.addEventListener('click',async()=>{if(!generatedSongBlob)return;const token=sessionStorage.getItem('vexora-session');if(!token){songStatus.textContent='Bitte zuerst im VEXORA-Dashboard mit Discord verbinden und das Musikstudio erneut öffnen.';return}if(generatedSongBlob.size>8*1024*1024){songStatus.textContent='Die Datei ist für den Discord-Versand zu groß.';return}sendSongBtn.disabled=true;songStatus.textContent='Song wird an deinen eigenen Discord-DM gesendet …';try{const form=new FormData();form.append('file',generatedSongBlob,'VEXORA-Song.wav');const res=await fetch('https://vexora-discord.dustinleon11.workers.dev/api/music/send',{method:'POST',headers:{Authorization:'Bearer '+token},body:form,credentials:'include'});const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(data.error||'Discord-Versand fehlgeschlagen (HTTP '+res.status+').');songStatus.textContent='Erfolgreich! VEXORA hat dir den Beat als Discord-DM geschickt.'}catch(e){songStatus.textContent='Versand nicht möglich: '+(e.message||'Bitte später erneut versuchen.')}finally{sendSongBtn.disabled=false}});


 window.VexoraStudio={
  setInputBlob(blob,name='Audiodatei'){
   if(!(blob instanceof Blob)||!blob.size)throw new Error('Die Audiodatei ist leer oder ungültig.');
   originalBlob=blob;
   if(audioUrl)URL.revokeObjectURL(audioUrl);
   audioUrl=URL.createObjectURL(blob);originalUrl=audioUrl;player.src=audioUrl;player.hidden=false;player.load();
   playBtn.disabled=false;downloadBtn.disabled=false;downloadBtn.dataset.type=blob.type||'audio/wav';
   applyTuneBtn.disabled=false;restoreBtn.disabled=true;tuneStatus.textContent='Audio bereit für VEXORA Auto-Tune.';
   setStatus(name+' geladen.');window.dispatchEvent(new CustomEvent('vexora:source-ready',{detail:{name}}));
  },
  startRecording(){recordBtn.click()},
  stopRecording(){stopBtn.click()},
  createSong(mode='auto',settings={}){
   if(createVocalSongBtn.disabled){
    const reason=songQuotaStatus.textContent||"";
    throw new Error(reason.includes("Bitte zuerst")?"Bitte verbinde zuerst dein Discord-Konto im Dashboard.":reason.includes("Limit")?"Dein Song-Tageslimit ist erreicht oder konnte nicht geprüft werden.": "Song-Erstellung ist momentan gesperrt: "+reason);
   }
   window.__vexoraBeatMode=mode;
   if(settings.style)songStyle.value=settings.style;
   if(settings.bpm){songBpm.value=String(settings.bpm);songBpm.dispatchEvent(new Event('input'))}
   if(settings.key!==undefined){songKey.value=String(settings.key);document.getElementById('tuneKey').value=String(settings.key)}
   if(settings.scale){document.getElementById('tuneScale').value=settings.scale}
   if(settings.tuneAmount!==undefined){tuneAmount.value=String(settings.tuneAmount);tuneAmountValue.textContent=String(settings.tuneAmount)+'%'}
   createVocalSongBtn.click();
  },
  clearSource(){
   originalBlob=null;generatedSongBlob=null;
   if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=null;originalUrl=null;
   player.removeAttribute('src');player.load();player.hidden=true;
   playBtn.disabled=true;downloadBtn.disabled=true;applyTuneBtn.disabled=true;restoreBtn.disabled=true;
   setStatus('Bereit – noch keine Aufnahme gestartet.');
  },
  getSongBlob(){return generatedSongBlob},
  sendSong(){sendSongBtn.click()},
  downloadSong(){if(!generatedSongBlob)return;const url=URL.createObjectURL(generatedSongBlob),a=document.createElement('a');a.href=url;a.download='VEXORA-Song.wav';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
 };
})();

const $=id=>document.getElementById(id);
const sourceStep=$("sourceStep"),beatStep=$("beatStep"),progressStep=$("progressStep"),resultStep=$("resultStep");
const sourceStatus=$("wizardSourceStatus"),sourcePlayer=$("wizardSourcePlayer"),progressText=$("wizardProgress"),progressBar=$("wizardProgressBar");
let sourceName="",songObjectUrl=null;
function showStep(step){sourceStep.hidden=step!=="source";beatStep.hidden=step!=="beat";progressStep.hidden=step!=="progress";resultStep.hidden=step!=="result";}
function readySource(name){sourceName=name||"Stimme";sourceStatus.textContent=sourceName+" ist bereit. Wähle jetzt deinen Beat.";const player=$("player");if(player?.src){sourcePlayer.src=player.src;sourcePlayer.hidden=false}showStep("beat");}
$("songFile").addEventListener("change",e=>{
 const file=e.target.files?.[0];if(!file)return;
 if(!file.type.startsWith("audio/")&&!/\.(wav|mp3|m4a|webm|ogg|aac|flac)$/i.test(file.name)){sourceStatus.textContent="Bitte wähle eine Audiodatei aus.";return}
 if(file.size>30*1024*1024){sourceStatus.textContent="Die Datei ist größer als 30 MB. Bitte wähle eine kleinere Aufnahme.";return}
 try{window.VexoraStudio.setInputBlob(file,file.name);readySource(file.name)}catch(err){sourceStatus.textContent=err.message}
});
$("wizardRecord").addEventListener("click",()=>{$("recordActions").hidden=false;$("wizardStartRecord").disabled=false;$("wizardStopRecord").disabled=true;sourceStatus.textContent="Mikrofon bereit. Starte die Aufnahme."});
$("wizardStartRecord").addEventListener("click",()=>{sourceStatus.textContent="Aufnahme läuft …";$("wizardStartRecord").disabled=true;$("wizardStopRecord").disabled=false;window.VexoraStudio.startRecording()});
$("wizardStopRecord").addEventListener("click",()=>{window.VexoraStudio.stopRecording();$("wizardStopRecord").disabled=true;sourceStatus.textContent="Aufnahme wird fertiggestellt …"});
window.addEventListener("vexora:source-ready",e=>{readySource(e.detail?.name||"Stimme");$("recordActions").hidden=true;$("wizardStartRecord").disabled=false;$("wizardStopRecord").disabled=true});
$("wizardBpm").addEventListener("input",()=>{$("wizardBpmValue").textContent=$("wizardBpm").value+" BPM"});
function startCreate(mode,settings={}){
 if(!window.VexoraStudio){$("wizardBeatStatus").textContent="Songstudio wird noch geladen. Bitte kurz warten.";return}
 if(settings.tuneAmount!==undefined)window.__vexoraDAWSettings=settings;
 showStep("progress");progressBar.style.width="12%";progressText.textContent="VEXORA bereitet Stimme und Beat vor …";
 try{window.VexoraStudio.createSong(mode,settings)}catch(err){$("wizardBeatStatus").textContent=err.message;showStep("beat")}
}
$("wizardOpenDaw").addEventListener("click",()=>{
 window.__vexoraSelectedMusicStyle=$("wizardStyle").value;
 $("dawBpm").value=$("wizardBpm").value;$("dawBpm").dispatchEvent(new Event("change"));
 $("dawTuneKey").value=$("wizardKey").value;
 $("dawTuneScale").value=$("wizardScale").value;
 window.VexoraDAW?.open();
});
window.addEventListener("vexora:daw-close",()=>window.VexoraDAW?.close());
window.addEventListener("vexora:daw-beat-ready",e=>{
 const detail=e.detail||{};if(!(detail.blob instanceof Blob))return;
 window.__vexoraCustomBeatBlob=detail.blob;window.__vexoraDAWSettings=detail.settings||{};
 $("wizardBpm").value=String(detail.settings?.bpm||150);$("wizardBpmValue").textContent=$("wizardBpm").value+" BPM";
 $("wizardKey").value=String(detail.settings?.key??0);$("wizardScale").value=detail.settings?.scale||"minor";
 $("songBpm").value=$("wizardBpm").value;$("songBpm").dispatchEvent(new Event("input"));
 $("songKey").value=String(detail.settings?.key??0);$("tuneKey").value=String(detail.settings?.key??0);
 $("tuneScale").value=detail.settings?.scale||"minor";
 $("tuneAmount").value=String(detail.settings?.tuneAmount??75);$("tuneAmountValue").textContent=$("tuneAmount").value+"%";
 window.VexoraDAW?.close();startCreate("custom",{style:detail.settings?.style||window.__vexoraSelectedMusicStyle||"hardtek",bpm:detail.settings?.bpm||150,key:detail.settings?.key??0,scale:detail.settings?.scale||"minor",tuneAmount:detail.settings?.tuneAmount??75,vocalStyle:detail.settings?.vocalStyle||"auto",autoVocal:detail.settings?.autoVocal!==false});
});
$("wizardAuto").addEventListener("click",()=>startCreate("auto"));
$("wizardCustom").addEventListener("click",()=>{$("customBeatSettings").hidden=false;$("wizardBeatStatus").textContent="Stelle deinen Beat ein und starte anschließend die Song-Erstellung."});
$("wizardCreateCustom").addEventListener("click",()=>startCreate("custom",{style:$("wizardStyle").value,bpm:Number($("wizardBpm").value),key:Number($("wizardKey").value),scale:$("wizardScale").value}));
const hiddenRecordStatus=$("status");
if(hiddenRecordStatus)new MutationObserver(()=>{if(!$("recordActions").hidden)sourceStatus.textContent=hiddenRecordStatus.textContent||"Mikrofonstatus wird geladen …"}).observe(hiddenRecordStatus,{childList:true,subtree:true,characterData:true});
const legacyStatus=$("songStatus");
if(legacyStatus){new MutationObserver(()=>{const t=legacyStatus.textContent||"";progressText.textContent=t;progressBar.style.width=/fertig|erstellt/i.test(t)?"100%":/mix|Songdatei/i.test(t)?"82%":/Beat|komponiert/i.test(t)?"58%":/analysiert|korrigiert/i.test(t)?"36%":"18%";if(/Fertig!|Dein Beat ist fertig!/i.test(t)&&window.VexoraStudio.getSongBlob()){const blob=window.VexoraStudio.getSongBlob();if(songObjectUrl)URL.revokeObjectURL(songObjectUrl);songObjectUrl=URL.createObjectURL(blob);$("wizardSongPlayer").src=songObjectUrl;$("wizardResultStatus").textContent=t;showStep("result")}else if(/fehlgeschlagen|nicht möglich/i.test(t)){progressText.textContent=t;showStep("beat")}}).observe(legacyStatus,{childList:true,subtree:true,characterData:true})}
$("wizardSaveDashboard").addEventListener("click",async()=>{
 const blob=window.VexoraStudio.getSongBlob();if(!blob)return;
 $("wizardSaveDashboard").disabled=true;$("wizardSaveStatus").textContent="Song wird lokal für dein Dashboard gespeichert …";
 try{await saveSong(blob,{title:"VEXORA Song",style:$("songStyle").value,bpm:Number($("songBpm").value)});$("wizardSaveStatus").textContent="Gespeichert! Öffne im Dashboard den Bereich „Meine Songs“. Dieser Song bleibt in diesem Browser auf diesem Gerät verfügbar."}
 catch(err){$("wizardSaveStatus").textContent="Speichern fehlgeschlagen: "+err.message}
 finally{$("wizardSaveDashboard").disabled=false}
});
$("wizardSendDm").addEventListener("click",()=>{const blob=window.VexoraStudio.getSongBlob();if(!blob)return;if(blob.size>8*1024*1024){$("wizardSaveStatus").textContent="Die WAV-Datei ist größer als das Discord-Uploadlimit von 8 MB.";return}window.VexoraStudio.sendSong();$("wizardSaveStatus").textContent="Der Discord-Versand wurde gestartet. Prüfe die Meldung oben im Songstudio."});
$("wizardDownload").addEventListener("click",()=>window.VexoraStudio.downloadSong());
$("wizardNewSong").addEventListener("click",()=>{if(songObjectUrl)URL.revokeObjectURL(songObjectUrl);songObjectUrl=null;$("songFile").value="";window.VexoraStudio.clearSource();$("wizardSourcePlayer").removeAttribute("src");$("wizardSourcePlayer").hidden=true;$("wizardSourceStatus").textContent="Noch keine Stimme ausgewählt.";$("recordActions").hidden=true;$("customBeatSettings").hidden=true;$("wizardSaveStatus").textContent="Das Dashboard-Speichern hält den Song in diesem Browser auf diesem Gerät bereit.";showStep("source")});
