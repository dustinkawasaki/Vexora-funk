import { listSongs, deleteSong } from "./song-library.js";
const host=document.getElementById("dashboardMusicList");
if(host){
 const urls=[];
 window.addEventListener("pagehide",()=>urls.forEach(URL.revokeObjectURL));
 const render=async()=>{
  host.replaceChildren();
  try{
   const songs=await listSongs();
   if(!songs.length){const p=document.createElement("p");p.className="muted";p.textContent="Noch keine Songs gespeichert. Erstelle im Musikstudio einen Song und wähle „Im Dashboard speichern“.";host.append(p);return}
   for(const song of songs){
    const card=document.createElement("article");card.style.cssText="border:1px solid var(--line);border-radius:14px;padding:16px;margin:12px 0;background:rgba(7,15,27,.35)";
    const title=document.createElement("h3");title.textContent=song.title||"VEXORA Song";title.style.margin="0 0 5px";
    const meta=document.createElement("p");meta.className="muted";meta.textContent=new Date(song.createdAt).toLocaleString("de-DE")+(song.style?" · "+song.style:"")+(song.bpm?" · "+song.bpm+" BPM":"");meta.style.margin="0 0 10px";
    const audio=document.createElement("audio");audio.controls=true;audio.style.width="100%";const url=URL.createObjectURL(song.blob);urls.push(url);audio.src=url;
    const actions=document.createElement("div");actions.className="actions";
    const download=document.createElement("a");download.className="btn primary";download.href=url;download.download="VEXORA-Song.wav";download.textContent="WAV herunterladen";
    const remove=document.createElement("button");remove.className="btn";remove.type="button";remove.textContent="Aus Dashboard entfernen";remove.addEventListener("click",async()=>{await deleteSong(song.id);await render()});
    actions.append(download,remove);card.append(title,meta,audio,actions);host.append(card);
   }
  }catch(error){const p=document.createElement("p");p.className="muted";p.textContent="Song-Bibliothek konnte nicht geladen werden: "+error.message;host.append(p)}
 };
 render();
}
