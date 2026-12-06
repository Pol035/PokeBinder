const KEY='pokebinder_rebuild_collection';
export function loadCollection(){try{const x=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(x)?x:[]}catch{return []}}
export function saveCollection(cards){localStorage.setItem(KEY,JSON.stringify(cards))}
export function exportCollection(cards){const blob=new Blob([JSON.stringify({app:'PokéBinder 2.0',version:2,exportedAt:new Date().toISOString(),cards},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='pokebinder-2-backup.json';a.click();URL.revokeObjectURL(url)}
export async function importCollection(file){const data=JSON.parse(await file.text());const cards=Array.isArray(data)?data:data.cards;if(!Array.isArray(cards))throw new Error('El archivo no contiene una colección válida');return cards}
