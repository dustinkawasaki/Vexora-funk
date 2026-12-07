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
   tuneStatus.textContent='VEXORA analysiert deine Stimme und korrigiert die Tonhöhe …';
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
     modeHint.textContent='Automatik ist aktiv: VEXORA verwendet lokale Standardwerte und passt die Korrektur bei gehaltenen Tönen automatisch an. Das ist noch keine Cloud-KI.';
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
  const beatSrc=ctx.createBufferSource(),beatBuf=ctx.createBuffer(1,Math.ceil(beat.duration*sr),sr),beatData=beatBuf.getChannelData(0),beatMono=beat.getChannelData(0);
  for(let i=0;i<beatData.length;i++){const p=i*beat.sampleRate/sr,lo=Math.floor(p),frac=p-lo;beatData[i]=(beatMono[lo]||0)*(1-frac)+(beatMono[Math.min(lo+1,beatMono.length-1)]||0)*frac}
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
  const AC=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!AC)throw Error('Lokale Audio-Komposition wird nicht unterstützt. Bitte Chrome verwenden.');
  const sr=22050,bpm=Number(songBpm.value),beat=60/bpm,bars=32,duration=bars*4*beat,ctx=new AC(1,Math.ceil(duration*sr),sr),master=ctx.createGain();master.gain.value=.66;master.connect(ctx.destination);
  const style=songStyle.value,key=voiceInfo?voiceInfo.key:Number(songKey.value),prog=[0,7,9,5],triads=[[0,3,7],[7,10,14],[9,12,16],[5,8,12]],scale=voiceInfo?.scale==='major'?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,10];
  let seed=(Date.now()^Math.floor(Math.random()*4294967295))>>>0;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
  function tone(hz,t,d,wave,vol,a=.008,r=.08){if(t>=duration)return;const o=ctx.createOscillator(),g=ctx.createGain(),f=ctx.createBiquadFilter();o.type=wave;o.frequency.value=hz;f.type='lowpass';f.frequency.value=style==='chill'?2200:style==='hardtek'?5200:6800;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),t+a);g.gain.setValueAtTime(Math.max(.0002,vol),Math.max(t+a,t+d-r));g.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+d));o.connect(f);f.connect(g);g.connect(master);o.start(t);o.stop(Math.min(duration,t+d+.02))}
  function pluck(hz,t,vol=.075){if(t>=duration)return;const o=ctx.createOscillator(),f=ctx.createBiquadFilter(),g=ctx.createGain();o.type='triangle';o.frequency.value=hz;f.type='lowpass';f.frequency.setValueAtTime(4200,t);f.frequency.exponentialRampToValueAtTime(850,t+.24);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+.006);g.gain.exponentialRampToValueAtTime(.0001,Math.min(duration,t+.28));o.connect(f);f.connect(g);g.connect(master);o.start(t);o.stop(Math.min(duration,t+.3))}
  const nb=ctx.createBuffer(1,sr,sr),nd=nb.getChannelData(0);for(let i=0;i<sr;i++)nd[i]=rand()*2-1;
  function noise(t,d,vol,cut){if(t>=duration)return;const source=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();source.buffer=nb;f.type='highpass';f.frequency.value=cut;g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+d);source.connect(f);f.connect(g);g.connect(master);source.start(t);source.stop(Math.min(duration,t+d))}
  function kick(t,power=1){if(t>=duration)return;const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.setValueAtTime(145,t);o.frequency.exponentialRampToValueAtTime(39,t+.17);g.gain.setValueAtTime(.9*power,t);g.gain.exponentialRampToValueAtTime(.0001,t+.31);o.connect(g);g.connect(master);o.start(t);o.stop(Math.min(duration,t+.32))}
  for(let bar=0;bar<bars;bar++){
   const start=bar*4*beat,ch=prog[bar%4],intro=bar<4,outro=bar>=28,chorus=(bar>=12&&bar<20)||(bar>=24&&bar<28),verse=!intro&&!outro&&!chorus;
   if(!intro&&!outro){for(let b=0;b<4;b++){const t=start+b*beat;if(style!=='chill'||b%2===0)kick(t,chorus?1:.86);if(chorus&&b===2)kick(t+beat/2,.45);if(b===1||b===3)noise(t,.16,chorus?.23:.15,850);if(style!=='chill')noise(t,.035,chorus?.075:.045,6500);if(b===0||b===2)tone(55*Math.pow(2,(key+ch)/12),t,.42,'sawtooth',style==='hardtek'?.17:.12,.004,.14)}}
   else if(intro){if(bar>=2){kick(start);noise(start+2*beat,.12,.08,900)}}
   else{kick(start,.55);tone(55*Math.pow(2,(key+ch)/12),start,.8,'sawtooth',.09,.01,.2)}
   for(const n of triads[bar%4])tone(261.626*Math.pow(2,(key+n-60)/12),start,3.7,style==='chill'?'sine':'triangle',chorus?.055:verse?.035:.024,.18,.38);
   const melodicEvery=chorus?0.5:1;
   for(let p=0;p<4;p++){const degree=scale[(bar+p*2)%scale.length],midi=key+degree+72;pluck(440*Math.pow(2,(midi-69)/12),start+p*beat,chorus?.085:.055)}
   for(let step=0;step<8;step++)if(rand()<(chorus?.94:verse?.68:.38)){const d=scale[Math.floor(rand()*scale.length)],m=key+d+72+(style==='hardtek'?12:0)+(rand()>.72?12:0);tone(440*Math.pow(2,(m-69)/12),start+step*beat/2,style==='chill'?.38:.19,style==='hardtek'?'sawtooth':'triangle',chorus?.06:.038,.004,.12)}
   if(chorus&&style!=='chill')for(let h=0;h<8;h++)noise(start+h*beat/2,.025,.025,7800);
  }
  const out=await ctx.startRendering();finalizeAudioBuffer(out, -1, 1.8);return encodeMonoWav(out.getChannelData(0),sr)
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
