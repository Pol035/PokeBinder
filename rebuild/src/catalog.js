const API='https://api.tcgdex.net/v2';
export const API_LANGS=['es','en','ja','ko','fr','de','it','pt','zh-cn','zh-tw','th','id'];
const AUTO_LANGS=['es','en','fr','de','it','pt'];
const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function numberKey(s){return String(s||'').toLowerCase().replace(/\s/g,'').replace(/^0+(?=\d)/,'')}
function scoreCard(card,name,number){
 const wanted=clean(name),actual=clean(card.name);
 let score=0;
 if(actual===wanted)score+=120;
 else if(actual.startsWith(wanted)||wanted.startsWith(actual))score+=65;
 else if(actual.includes(wanted)||wanted.includes(actual))score+=35;
 const a=numberKey(number),b=numberKey(card.localId);
 if(a&&b){if(a===b)score+=100;else if(a.split('/')[0]===b)score+=65;else if(a.replace(/\/\d+$/,'')===b)score+=35}
 if(card.image)score+=2;
 return score;
}
export async function searchCards(name,language='es',number=''){
 const query=String(name||'').trim();
 if(query.length<2)return [];
 const langs=language==='auto'?AUTO_LANGS:[language];
 const results=await Promise.all(langs.map(async lang=>{
  try{
   const res=await fetch(API+'/'+lang+'/cards?name='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
   if(!res.ok)return [];
   const data=await res.json();
   return Array.isArray(data)?data.map(item=>({...item,__lang:lang})):[];
  }catch(e){console.warn('Catalog search failed',lang,e);return []}
 }));
 const unique=new Map();
 for(const card of results.flat()){
  const key=card.id||card.__lang+'-'+card.name+'-'+card.localId;
  const previous=unique.get(key);
  if(!previous||scoreCard(card,query,number)>scoreCard(previous,query,number))unique.set(key,card);
 }
 return [...unique.values()]
  .map(card=>({...card,__score:scoreCard(card,query,number)}))
  .sort((a,b)=>b.__score-a.__score||String(a.name).localeCompare(String(b.name)))
  .slice(0,24);
}
export async function getCardDetails(card){
 if(!card?.id||!card?.__lang)return card;
 try{
  const res=await fetch(API+'/'+card.__lang+'/cards/'+encodeURIComponent(card.id),{headers:{Accept:'application/json'}});
  if(res.ok)return {...card,...await res.json(),__lang:card.__lang};
 }catch(e){console.warn('Card detail unavailable',e)}
 return card;
}
function guessVariant(card){
 const original=String(card.name||'');
 if(/\\bex\\b/.test(original))return 'ex';
 if(/\\bEX\\b/.test(original))return 'EX';
 const text=[card.name,card.suffix,card.rarity].filter(Boolean).join(' ').toUpperCase();
 const tests=[
  ['VMAX',/\bVMAX\b/],['VSTAR',/\bVSTAR\b/],['V-UNION',/V-UNION/],
  ['RADIANT',/RADIANT|RADIANTE/],['SHINY',/SHINY|SHINING/],['RAINBOW',/RAINBOW/],
  ['GX',/\bGX\b/],['EX',/\bEX\b/],['ex',/\bEX\b/],['V',/\bV\b/],
  ['PROMO',/PROMO/]
 ];
 for(const [label,re] of tests)if(re.test(text))return label;
 if(card.variants?.includes?.('Holo'))return 'Holo';
 return 'Normal';
}
function kindOf(card){
 const category=String(card.category||'').toLowerCase();
 const sub=String(card.trainerType||card.subtype||'').toLowerCase();
 if(category==='pokemon')return 'Pokémon';
 if(category==='trainer'){
  if(/support|partid/.test(sub))return 'Entrenador · Partidario';
  if(/stadium|estadio/.test(sub))return 'Entrenador · Estadio';
  if(/tool|herramienta/.test(sub))return 'Entrenador · Herramienta Pokémon';
  return 'Entrenador · Objeto';
 }
 if(category==='energy')return card.energyType==='Special'?'Energía especial':'Energía básica';
 return 'Sin confirmar';
}
export function detailsToFields(card){
 const effects=[];
 if(card.description)effects.push(card.description);
 for(const ability of card.abilities||[]){
  const line=[ability.type,ability.name,ability.effect].filter(Boolean).join(' — ');
  if(line)effects.push(line);
 }
 for(const attack of card.attacks||[]){
  const line=[attack.name,attack.effect,attack.damage?'Daño: '+attack.damage:''].filter(Boolean).join(' — ');
  if(line)effects.push(line);
 }
 if(card.effect)effects.push(card.effect);
 const evolve=card.evolveFrom||'';
 const stage=card.stage||card.evolutionStage||'';
 return {
  name:card.name||'',set:card.set?.name||'',number:card.localId||'',
  rarity:card.rarity||'',variant:guessVariant(card),stage,
  family:evolve,kind:kindOf(card),effect:[...new Set(effects)].join('\n\n'),
  languageCode:card.__lang||''
 };
}
