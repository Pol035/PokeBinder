const KEY='pokebinder_rebuild_collection';
const MAX_CARDS=1080;
function validCard(card){return !!card&&typeof card==='object'&&!Array.isArray(card)&&typeof card.name==='string'&&card.name.trim().length>0}
export function loadCollection(){
 try{
  const x=JSON.parse(localStorage.getItem(KEY)||'[]');
  if(!Array.isArray(x))return [];
  return x.filter(validCard);
 }catch(e){console.warn('No se pudo leer la colección guardada',e);return []}
}
export function saveCollection(cards){
 if(!Array.isArray(cards))throw new Error('La colección no tiene un formato válido.');
 if(cards.length>MAX_CARDS)throw new Error('El álbum admite como máximo 1.080 cartas.');
 try{localStorage.setItem(KEY,JSON.stringify(cards))}
 catch(e){
  if(e?.name==='QuotaExceededError'||e?.code===22||e?.code===1014)throw new Error('El almacenamiento del móvil está lleno. Exporta una copia y libera espacio antes de guardar más cartas.');
  throw new Error('No se pudo guardar la colección en este dispositivo.');
 }
}
export function exportCollection(cards){
 const blob=new Blob([JSON.stringify({app:'PokéBinder 2.0',version:2,exportedAt:new Date().toISOString(),cards},null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='pokebinder-2-backup.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function importCollection(file){
 const data=JSON.parse(await file.text()),cards=Array.isArray(data)?data:data?.cards;
 if(!Array.isArray(cards))throw new Error('El archivo no contiene una colección válida.');
 if(cards.length>MAX_CARDS)throw new Error('La copia contiene más de 1.080 cartas y no cabe en este álbum.');
 if(!cards.every(validCard))throw new Error('La copia contiene cartas incompletas o datos no válidos.');
 return cards;
}
