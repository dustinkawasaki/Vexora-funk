const DB_NAME="vexora-song-library",STORE="songs",DB_VERSION=1;
function openDb(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB_NAME,DB_VERSION);
  request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(STORE)){const store=db.createObjectStore(STORE,{keyPath:"id"});store.createIndex("createdAt","createdAt")}};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||new Error("Song-Bibliothek konnte nicht geöffnet werden."));
 });
}
export async function saveSong(blob,meta={}){
 if(!(blob instanceof Blob)||blob.size<44)throw new Error("Keine gültige Songdatei vorhanden.");
 const db=await openDb();
 try{
  const song={id:crypto.randomUUID(),title:String(meta.title||"VEXORA Song").slice(0,80),createdAt:new Date().toISOString(),style:String(meta.style||"").slice(0,30),bpm:Number(meta.bpm)||null,blob,type:blob.type||"audio/wav"};
  await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put(song);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Speichern abgebrochen."))});
  return {id:song.id,title:song.title,createdAt:song.createdAt};
 }finally{db.close()}
}
export async function listSongs(){
 const db=await openDb();
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readonly"),req=tx.objectStore(STORE).getAll();req.onsuccess=()=>resolve((req.result||[]).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));req.onerror=()=>reject(req.error)})}
 finally{db.close()}
}
export async function deleteSong(id){
 const db=await openDb();try{await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}finally{db.close()}
}
