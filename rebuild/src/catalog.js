const API='https://api.tcgdex.net/v2';
export const API_LANGS=['es','en','ja','ko','fr','de','it','pt','zh-cn','zh-tw','th','id'];
export async function searchCards(name,language='es',number=''){
 const query=String(name||'').trim();if(query.length<2)return [];
 const langs=language==='auto'?['es','en']: [language];
 const all=[];
 for(const lang of langs){
  try{
   const url=API+'/'+lang+'/cards?name='+encodeURIComponent(query);
   const res=await fetch(url,{headers:{Accept:'application/json'}});
   if(!res.ok)continue;
   const data=await res.json();
   if(Array.isArray(data))for(const item of data)all.push({...item,__lang:lang});
  }catch(e){console.warn('Catalog search failed',lang,e)}
 }
 const unique=new Map();
 for(const c of all){const key=c.id||c.name+'-'+c.localId;if(!unique.has(key))unique.set(key,c)}
 let list=[...unique.values()];
 if(number){const n=number.toLowerCase().replace(/\s/g,'').split('/')[0].replace(/^0+(?=\d)/,'');list.sort((a,b)=>{const an=String(a.localId||'').toLowerCase().replace(/^0+(?=\d)/,'');const bn=String(b.localId||'').toLowerCase().replace(/^0+(?=\d)/,'');return Number(bn===n)-Number(an===n)})}
 return list.slice(0,18);
}
export async function getCardDetails(card){
 if(!card?.id||!card?.__lang)return card;
 try{const res=await fetch(API+'/'+card.__lang+'/cards/'+encodeURIComponent(card.id),{headers:{Accept:'application/json'}});if(res.ok)return {...card,...await res.json(),__lang:card.__lang}}catch(e){console.warn('Card detail unavailable',e)}
 return card;
}
export function detailsToFields(card){
 const category=card.category||'';
 let kind='Sin confirmar';
 if(category==='Pokemon')kind='Pokémon';
 else if(category==='Trainer'){
  const sub=String(card.trainerType||card.subtype||'').toLowerCase();
  kind=sub.includes('support')||sub.includes('partid')?'Entrenador · Partidario':sub.includes('stadium')||sub.includes('estadio')?'Entrenador · Estadio':sub.includes('tool')||sub.includes('herramienta')?'Entrenador · Herramienta Pokémon':'Entrenador · Objeto';
 }else if(category==='Energy')kind=card.energyType==='Special'?'Energía especial':'Energía básica';
 const effects=[];
 if(card.description)effects.push(card.description);
 for(const a of card.abilities||[])effects.push([a.type,a.name,a.effect].filter(Boolean).join(' — '));
 for(const a of card.attacks||[])effects.push([a.name,a.effect,a.damage?'Daño: '+a.damage:''].filter(Boolean).join(' — '));
 if(card.effect)effects.push(card.effect);
 const evolve=card.evolveFrom||'';
 return {name:card.name||'',set:card.set?.name||'',number:card.localId||'',rarity:card.rarity||'',variant:guessVariant(card.name||''),stage:card.stage||'',family:evolve,kind,effect:[...new Set(effects)].join('\n\n')};
}
function guessVariant(name){const s=name.toUpperCase();for(const v of ['VMAX','VSTAR','RADIANT','GX','EX','-EX',' V',' ex'])if(s.includes(v.trim()))return v.trim();return ''}
