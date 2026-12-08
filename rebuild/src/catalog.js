const API='https://api.tcgdex.net/v2';
export const API_LANGS=['es','es-mx','en','ja','ko','fr','de','it','pt-br','zh-cn','zh-tw','th','id'];
// Catálogos por idioma: la cobertura cambia según las traducciones disponibles.
const AUTO_LANGS=API_LANGS;
// Conserva letras Unicode para que japonés, coreano y chino no se conviertan en cadenas vacías.
const clean=s=>String(s||'').normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function numberKey(s){return String(s||'').toUpperCase().replace(/\s/g,'').replace(/^0+(?=\d)/,'')}
function numberCandidates(value){
 const raw=String(value||'').trim().toUpperCase().replace(/\s/g,'');
 if(!raw)return [];
 const values=[raw],beforeSlash=raw.split('/')[0];
 if(beforeSlash&&beforeSlash!==raw)values.push(beforeSlash);
 const prefix=beforeSlash.match(/^(?:TG|GG|SVP|SWSH|SM|XY|BW|DP|HGSS|PR|RC)(.*)$/);
 if(prefix?.[1])values.push(prefix[1]);
 return [...new Set(values.filter(Boolean))];
}
function scoreCard(card,name,number){
 const wanted=clean(name),actual=clean(card.name);
 let score=0;
 if(wanted&&actual===wanted)score+=120;
 else if(wanted&&(actual.startsWith(wanted)||wanted.startsWith(actual)))score+=65;
 else if(wanted&&(actual.includes(wanted)||wanted.includes(actual)))score+=35;
 const a=numberKey(number),b=numberKey(card.localId);
 if(a&&b){if(a===b)score+=130;else if(a.split('/')[0]===b)score+=75;else if(a.replace(/\/\d+$/,'')===b)score+=40}
 if(card.image)score+=2;
 return score;
}
const listCache=new Map();
async function fetchCardList(lang,field,value){
 const key=lang+'|'+field+'|'+value.toLocaleLowerCase();
 const cached=listCache.get(key);
 if(cached&&Date.now()-cached.time<10*60*1000)return cached.data;
 try{
  const url=API+'/'+lang+'/cards?'+encodeURIComponent(field)+'='+encodeURIComponent(value);
  const res=await fetch(url,{headers:{Accept:'application/json'}});
  if(!res.ok)return [];
  const data=await res.json(),cards=Array.isArray(data)?data.map(item=>({...item,__lang:lang})):[];
  listCache.set(key,{time:Date.now(),data:cards});return cards;
 }catch(e){console.warn('Catalog search failed',lang,field,e);return []}
}
export async function searchCards(name,language='es',number='',ocr=null){
 const query=String(name||'').trim(),nums=numberCandidates(number);
 if(query.length<2&&!nums.length)return [];
 const langs=language==='auto'?AUTO_LANGS:[language];
 // El OCR puede ofrecer varias lecturas del encabezado; consultar cada una evita depender
 // de una única palabra mal reconocida.
 const nameQueries=[query,ocr?.nameCandidate,ocr?.titleTight,ocr?.title]
  .map(x=>String(x||'').trim()).filter(x=>x.length>=3);
 const uniqueQueries=[...new Set(nameQueries)];
 const nameResults=uniqueQueries.length?await Promise.all(langs.flatMap(lang=>uniqueQueries.map(q=>fetchCardList(lang,'name',q)))):[];
 let candidates=nameResults.flat();
 // El número de colección no depende del idioma: se consulta en todos los catálogos
 // aunque el nombre haya producido resultados, para no perder la carta correcta.
 if(nums.length){
  const numberResults=await Promise.all(AUTO_LANGS.flatMap(lang=>nums.map(n=>fetchCardList(lang,'localId',n))));
  candidates=candidates.concat(numberResults.flat());
 }
 const unique=new Map();
 for(const card of candidates){
  const key=card.__lang+'|'+(card.id||card.name+'-'+card.localId);
  const previous=unique.get(key);
  if(!previous||scoreCard(card,query,number)>scoreCard(previous,query,number))unique.set(key,card);
 }
 return [...unique.values()]
  .map(card=>({...card,__score:Math.max(0,...uniqueQueries.map(q=>scoreCard(card,q,number)),scoreCard(card,query,number))}))
  .sort((a,b)=>b.__score-a.__score||String(a.name).localeCompare(String(b.name)))
  .slice(0,60);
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
 if(/\bex\b/i.test(original))return 'ex';
 const text=[card.name,card.suffix,card.rarity].filter(Boolean).join(' ').toUpperCase();
 const tests=[
  ['VMAX',/\bVMAX\b/],['VSTAR',/\bVSTAR\b/],['V-UNION',/V-UNION/],
  ['RADIANT',/RADIANT|RADIANTE/],['SHINY',/SHINY|SHINING/],['RAINBOW',/RAINBOW/],
  ['GX',/\bGX\b/],['EX',/\bEX\b/],['V',/\bV\b/],['PROMO',/PROMO/]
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
function elementTypeOf(card){
 const types=Array.isArray(card.types)?card.types:[];
 if(types.length)return types.join(' / ');
 const energy=String(card.energyType||'');
 if(energy&&energy!=='Basic'&&energy!=='Special')return energy;
 return '';
}
function functionOf(card){
 const category=String(card.category||'').toLowerCase();
 const text=[card.description,card.effect,...(card.abilities||[]).map(x=>x.effect),...(card.attacks||[]).map(x=>x.effect)].filter(Boolean).join(' ').toLowerCase();
 const roles=[];
 if((card.attacks||[]).length)roles.push('Ataque');
 if(/prevent|reduce|less damage|no damage|prevenir|reduce el daño|evita.*daño|heal|curar|recover/.test(text))roles.push('Defensa / curación');
 if(/draw|search your deck|from your deck|attach.*energy|roba|busca en tu mazo|mazo|adjunta.*energía|acopla.*energía/.test(text))roles.push('Búsqueda / apoyo');
 if(/increase.*damage|more damage|boost|damage.*plus|aumenta.*daño|más daño|potencia/.test(text))roles.push('Potenciación');
 if(category==='trainer'&&!roles.length)roles.push('Efecto de Entrenador');
 if(category==='energy'&&!roles.length)roles.push('Proporciona Energía');
 if(category==='pokemon'&&!roles.length)roles.push('Combate');
 return roles.join(' · ');
}
export function detailsToFields(card){
 const abilities=(card.abilities||[]).map(a=>[a.type,a.name,a.effect].filter(Boolean).join(' — ')).filter(Boolean).join('\n\n');
 const attacks=(card.attacks||[]).map(a=>{
  const cost=Array.isArray(a.cost)&&a.cost.length?'Coste: '+a.cost.join(', '):'';
  return [a.name,cost,a.effect,a.damage?'Daño: '+a.damage:''].filter(Boolean).join(' — ');
 }).filter(Boolean).join('\n\n');
 const weakness=(card.weaknesses||[]).map(x=>[x.type,x.value].filter(Boolean).join(' ')).join(', ');
 const resistance=(card.resistances||[]).map(x=>[x.type,x.value].filter(Boolean).join(' ')).join(', ');
 const effects=[card.effect,card.description,card.item?.effect].filter(Boolean);
 const evolve=card.evolveFrom||'';
 const stage=card.stage||card.evolutionStage||'';
 return {
  name:card.name||'',set:card.set?.name||'',number:card.localId||'',
  rarity:card.rarity||'',variant:guessVariant(card),stage,
  family:evolve,kind:kindOf(card),elementType:elementTypeOf(card),
  functionType:functionOf(card),hp:card.hp??'',weakness,resistance,
  retreat:card.retreat??'',illustrator:card.illustrator||'',
  regulationMark:card.regulationMark||'',
  dexId:Array.isArray(card.dexId)?card.dexId.join(', '):(card.dexId||''),
  abilities,attacks,effect:effects.join('\n\n'),
  languageCode:card.__lang||''
 };
}
