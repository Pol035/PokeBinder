const API='https://api.tcgdex.net/v2';
export const API_LANGS=['es','es-mx','en','ja','ko','fr','de','it','pt-br','zh-cn','zh-tw','th','id'];
const AUTO_LANGS=API_LANGS;
const clean=s=>String(s||'').normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function numberKey(s){return String(s||'').toUpperCase().replace(/\s/g,'').replace(/^0+(?=\d)/,'')}
function numberCandidates(value){
 const raw=String(value||'').trim().toUpperCase().replace(/\s/g,'');
 if(!raw)return [];
 const values=[raw],beforeSlash=raw.split('/')[0];
 if(beforeSlash&&beforeSlash!==raw)values.push(beforeSlash);
 const prefix=beforeSlash.match(/^(?:TG|GG|SVP|SWSH|SM|XY|BW|DP|HGSS|PR|RC|SV)(.*)$/);
 if(prefix?.[1])values.push(prefix[1]);
 return [...new Set(values.filter(Boolean))];
}
function editSimilarity(a,b){
 a=clean(a);b=clean(b);if(!a||!b)return 0;
 if(a===b)return 1;
 if(Math.abs(a.length-b.length)>Math.max(3,Math.floor(Math.max(a.length,b.length)*.45)))return 0;
 let prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const cur=[i];
  for(let j=1;j<=b.length;j++)cur[j]=Math.min(cur[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
  prev=cur;
 }
 return Math.max(0,1-prev[b.length]/Math.max(a.length,b.length));
}
function scoreCard(card,name,number){
 const wanted=clean(name),actual=clean(card.name);
 let score=0;
 if(wanted&&actual===wanted)score+=160;
 else if(wanted){
  const sim=editSimilarity(wanted,actual);
  if(actual.startsWith(wanted)||wanted.startsWith(actual))score+=Math.round(75+sim*35);
  else if(actual.includes(wanted)||wanted.includes(actual))score+=65;
  else score+=Math.round(sim*115);
  const a=new Set(wanted.match(/[\p{L}\p{N}]{2,}/gu)||[]);
  const b=new Set(actual.match(/[\p{L}\p{N}]{2,}/gu)||[]);
  const overlap=[...a].filter(x=>b.has(x)).length;
  if(overlap)score+=Math.min(25,overlap*12);
 }
 const a=numberKey(number),b=numberKey(card.localId);
 if(a&&b){
  if(a===b)score+=210;
  else if(a.split('/')[0]===b)score+=115;
  else if(a.replace(/\/\d+$/,'')===b)score+=70;
 }
 if(card.image)score+=3;
 return score;
}
const listCache=new Map();
async function fetchCardList(lang,field,value){
 const key=lang+'|'+field+'|'+String(value).toLocaleLowerCase();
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
 const rawQueries=[query,ocr?.nameCandidate,ocr?.titleTight,...(ocr?.titleAlternatives||[])];
 const nameQueries=[...new Set(rawQueries.map(x=>String(x||'').trim()).filter(x=>x.length>=3))].slice(0,4);
 if(!nameQueries.length&&!nums.length)return [];
 const langs=language==='auto'?AUTO_LANGS:[...new Set([language,'en','es','ja','ko'])];
 const nameTasks=langs.flatMap(lang=>nameQueries.map(q=>fetchCardList(lang,'name',q)));
 const numberTasks=nums.length?AUTO_LANGS.flatMap(lang=>nums.slice(0,2).map(n=>fetchCardList(lang,'localId',n))):[];
 const results=await Promise.all([...nameTasks,...numberTasks]);
 const unique=new Map();
 for(const card of results.flat()){
  const key=card.__lang+'|'+(card.id||card.name+'-'+card.localId);
  const previous=unique.get(key);
  if(!previous||scoreCard(card,query,number)>scoreCard(previous,query,number))unique.set(key,card);
 }
 return [...unique.values()]
  .map(card=>({...card,__score:Math.max(0,...nameQueries.map(q=>scoreCard(card,q,number)),scoreCard(card,query,number))}))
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
const TYPE_ES={Fire:'Fuego',Water:'Agua',Grass:'Planta',Lightning:'Rayo',Psychic:'Psíquico',Fighting:'Lucha',Darkness:'Oscuridad',Metal:'Metal',Dragon:'Dragón',Fairy:'Hada',Colorless:'Incoloro'};
function guessVariant(card){
 const text=[card.name,card.suffix,card.rarity].filter(Boolean).join(' ').toUpperCase();
 const tests=[['VMAX',/\bVMAX\b/],['VSTAR',/\bVSTAR\b/],['V-UNION',/V-UNION/],['RADIANTE',/RADIANT|RADIANTE/],['SHINY',/SHINY|SHINING/],['RAINBOW',/RAINBOW/],['GX',/\bGX\b/],['EX',/\bEX\b|\bEX$/],['V',/\bV\b/],['PROMO',/PROMO/]];
 for(const [label,re] of tests)if(re.test(text))return label;
 return 'Normal';
}
function kindOf(card){
 const category=String(card.category||'').toLowerCase();
 const sub=String(card.trainerType||card.subtype||'').toLowerCase();
 if(category==='pokemon'||category==='pokémon')return 'Pokémon';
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
 if(types.length)return types.map(t=>TYPE_ES[t]||t).join(' / ');
 const energy=String(card.energyType||'');
 if(energy&&energy!=='Basic'&&energy!=='Special')return TYPE_ES[energy]||energy;
 return '';
}
function stageLabel(stage){
 const s=String(stage||'').trim();
 if(!s)return '';
 if(/^basic$/i.test(s))return 'Básico';
 if(/^stage\s*1$/i.test(s))return 'Fase 1';
 if(/^stage\s*2$/i.test(s))return 'Fase 2';
 return s;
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
 if((category==='pokemon'||category==='pokémon')&&!roles.length)roles.push('Combate');
 return roles.join(' · ');
}
export function detailsToFields(card){
 const abilities=(card.abilities||[]).map(a=>[a.type,a.name,a.effect].filter(Boolean).join(' — ')).filter(Boolean).join('\n\n');
 const attacks=(card.attacks||[]).map(a=>{
  const cost=Array.isArray(a.cost)&&a.cost.length?'Coste: '+a.cost.map(t=>TYPE_ES[t]||t).join(', '):'';
  return [a.name,cost,a.effect,a.damage?'Daño: '+a.damage:''].filter(Boolean).join(' — ');
 }).filter(Boolean).join('\n\n');
 const weakness=(card.weaknesses||[]).map(x=>[TYPE_ES[x.type]||x.type,x.value].filter(Boolean).join(' ')).join(', ');
 const resistance=(card.resistances||[]).map(x=>[TYPE_ES[x.type]||x.type,x.value].filter(Boolean).join(' ')).join(', ');
 const effects=[card.effect,card.description,card.item?.effect].filter(Boolean);
 return {
  name:card.name||'',set:card.set?.name||'',number:card.localId||'',
  rarity:card.rarity||'',variant:guessVariant(card),stage:stageLabel(card.stage||card.evolutionStage),
  family:card.evolveFrom||'',kind:kindOf(card),elementType:elementTypeOf(card),
  functionType:functionOf(card),hp:card.hp??'',weakness,resistance,
  retreat:card.retreat??'',illustrator:card.illustrator||'',
  regulationMark:card.regulationMark||'',
  dexId:Array.isArray(card.dexId)?card.dexId.join(', '):(card.dexId||''),
  abilities,attacks,effect:effects.join('\n\n'),languageCode:card.__lang||''
 };
}
