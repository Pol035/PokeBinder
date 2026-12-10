// PokéBinder MultiSource Catalog
// Primary: CardCorpus (16 language catalogs, CC BY 4.0).
// Secondary: TCGdex (multilingual public card API).
// Card images remain hosted by their respective providers; no image scraping or mirroring.

const CORPUS='https://pokemon.cardcorpus.com/v1/';
const TCG='https://api.tcgdex.net/v2/';
const CATALOGS=['english','japanese','zh-hans','zh-hant','thai','indonesian','korean','french','german','italian','spanish','portuguese','latin-american-spanish','dutch','russian','polish'];
const LANG_TO_CATALOG={en:'english',es:'spanish','es-mx':'latin-american-spanish',ja:'japanese',ko:'korean','zh-cn':'zh-hans','zh-tw':'zh-hant',th:'thai',id:'indonesian',fr:'french',de:'german',it:'italian',pt:'portuguese','pt-br':'portuguese',nl:'dutch',ru:'russian',pl:'polish'};
const CATALOG_TO_LANG={english:'en',japanese:'ja','zh-hans':'zh-cn','zh-hant':'zh-tw',thai:'th',indonesian:'id',korean:'ko',french:'fr',german:'de',italian:'it',spanish:'es',portuguese:'pt','latin-american-spanish':'es-mx',dutch:'nl',russian:'ru',polish:'pl'};
const TYPE_ES={Fire:'Fuego',Water:'Agua',Grass:'Planta',Lightning:'Rayo',Psychic:'Psíquico',Fighting:'Lucha',Darkness:'Oscuridad',Metal:'Metal',Dragon:'Dragón',Fairy:'Hada',Colorless:'Incoloro'};
const listCache=new Map(),setCache=new Map(),textCache=new Map(),tcgCache=new Map();
async function fetchJson(url,timeoutMs=9000){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const res=await fetch(url,{headers:{Accept:'application/json'},signal:controller.signal});
  if(!res.ok)throw new Error('HTTP '+res.status);
  return await res.json();
 }finally{clearTimeout(timer)}
}
const clean=s=>String(s||'').normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function editSimilarity(a,b){
 a=clean(a);b=clean(b);if(!a||!b)return 0;if(a===b)return 1;
 if(Math.abs(a.length-b.length)>Math.max(3,Math.floor(Math.max(a.length,b.length)*.45)))return 0;
 let prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){const cur=[i];for(let j=1;j<=b.length;j++)cur[j]=Math.min(cur[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=cur}
 return Math.max(0,1-prev[b.length]/Math.max(a.length,b.length));
}
function roughOverlap(a,b){
 const grams=s=>{const out=new Set();for(let i=0;i<s.length-1;i++)out.add(s.slice(i,i+2));return out};
 const aa=grams(a),bb=grams(b);if(!aa.size||!bb.size)return 0;
 let common=0;for(const x of aa)if(bb.has(x))common++;
 return 2*common/(aa.size+bb.size);
}
function scoreName(card,query){
 const q=clean(query);if(!q)return 0;
 const names=[card.name,card.englishName,card.subtitle,card.englishSubtitle].filter(Boolean).map(clean);
 let best=0;
 for(const n of names){
  if(!n)continue;
  if(n===q){best=Math.max(best,1000);continue}
  if(n.startsWith(q)||q.startsWith(n)){best=Math.max(best,760+Math.round(Math.min(q.length,n.length)/Math.max(q.length,n.length)*100));continue}
  if(n.includes(q)||q.includes(n)){best=Math.max(best,650+Math.round(Math.min(q.length,n.length)/Math.max(q.length,n.length)*80));continue}
  if(Math.abs(n.length-q.length)>Math.max(4,Math.floor(Math.max(n.length,q.length)*.4)))continue;
  const overlap=roughOverlap(q,n);
  if(q[0]===n[0])best=Math.max(best,Math.round(editSimilarity(q,n)*600));
  else if(overlap>=.32)best=Math.max(best,Math.round(overlap*480));
 }
 return best;
}
async function json(url,cache,ttl=10*60*1000){
 const old=cache.get(url);if(old&&Date.now()-old.time<ttl)return old.value;
 try{const value=await fetchJson(url);cache.set(url,{time:Date.now(),value});return value}
 catch(e){console.warn('Catálogo no disponible:',url,e);return null}
}
async function corpusList(catalog){
 const key='cards/'+catalog+'.json';
 const data=await json(CORPUS+key,listCache,30*60*1000);
 const cards=Array.isArray(data)?data:(Array.isArray(data?.cards)?data.cards:[]);
 return cards.map(c=>({...c,__catalog:catalog,__provider:'cardcorpus'}));
}
async function corpusSet(setId){return json(CORPUS+'sets/'+setId+'.json',setCache,30*60*1000)}
async function corpusText(setId){return json(CORPUS+'text/'+setId+'.json',textCache,30*60*1000)}
function imageFromCorpus(id){return id?'https://img.cardcorpus.com/s1/480/'+encodeURIComponent(id)+'.avif':''}
function canonicalCategory(...values){
 const s=values.filter(Boolean).join(' ').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();
 if(/pokemon|pokémon/.test(s))return 'Pokemon';
 if(/trainer|entrenador|supporter|partidario|stadium|estadio|item|objeto|tool|herramienta/.test(s))return 'Trainer';
 if(/energy|energia/.test(s))return 'Energy';
 return '';
}
function corpusCategory(card,text){
 return canonicalCategory(text?.kind,text?.category,text?.supertype,card.kind,card.category,card.cardType,card.supertype,card.class);
}
function normalizeCorpus(card,setData,game,catalog){
 const t=game?.text||{},setName=setData?.name||card.set||'';
 const imageId=card.picture?.front?.image||card.variants?.find(v=>v.id===card.defaultVariant)?.picture?.front?.image||'';
 const mapAttack=a=>({name:a.name||'',cost:a.cost||[],damage:a.damage||'',effect:a.text||''});
 const mapAbility=a=>({type:a.label||'',name:a.name||'',effect:a.text||''});
 return {
  ...card,id:card.id,__provider:'cardcorpus',__catalog:catalog,__lang:card.language||CATALOG_TO_LANG[catalog]||'',
  name:card.name||t.name||'',englishName:card.englishName||'',localId:card.number?.printed||card.number?.short||'',
  image:imageFromCorpus(imageId),category:corpusCategory(card,t),trainerType:t.subtype||'',
  energyType:t.subtype||'',rarity:card.rarity||'',set:{name:setName,id:card.set||''},
  hp:t.hp??'',types:t.types||[],stage:t.stage||'',evolveFrom:t.evolvesFrom||'',
  attacks:(t.attacks||[]).map(mapAttack),abilities:(t.abilities||[]).map(mapAbility),
  weaknesses:t.weakness||[],resistances:t.resistance||[],retreat:t.retreat??'',
  illustrator:card.credit||card.artists?.map(a=>a.name).filter(Boolean).join(', ')||'',
  dexId:(card.species||[]).map(s=>s.id).filter(Boolean),
  effect:[...(t.effect||[]),...(t.rules||[]).map(r=>[r.label,r.text].filter(Boolean).join(': '))].filter(Boolean).join('\n\n'),
  description:t.flavor||'',__textChecked:game?.checked||'',__textUnsure:game?.unsure||[],
  variants:card.variants||[]
 };
}
async function getCorpusDetails(pointer){
 if(pointer.__provider!=='cardcorpus')return pointer;
 const setId=pointer.set?.id||pointer.set;
 if(!setId||!pointer.id)return pointer;
 const [setData,textData]=await Promise.all([corpusSet(setId),corpusText(setId)]);
 const card=setData?.cards?.find(c=>String(c.id)===String(pointer.id));
 const game=textData?.cards?.find(c=>String(c.id)===String(pointer.id));
 if(!card)return pointer;
 const normalized=normalizeCorpus({...card,...pointer,set:setId},setData,game,pointer.__catalog);
 return {...pointer,...normalized};
}
async function tcgList(lang,name){
 const key=lang+'|'+name.toLowerCase();const old=tcgCache.get(key);
 if(old&&Date.now()-old.time<10*60*1000)return old.value;
 try{
  const url=TCG+lang+'/cards?name='+encodeURIComponent(name);
  const data=await fetchJson(url),cards=Array.isArray(data)?data.map(c=>({...c,__provider:'tcgdex',__lang:lang})): [];
  tcgCache.set(key,{time:Date.now(),value:cards});return cards;
 }catch(e){console.warn('TCGdex no disponible',lang,e);return []}
}
function queryList(name,ocr){
 return [...new Set([name,ocr?.nameCandidate,...(ocr?.titleAlternatives||[]).map(x=>String(x||'').split('\n')[0])]
  .map(x=>String(x||'').trim()).filter(x=>clean(x).length>=3))].slice(0,3);
}
function catalogOrder(language,detectedLanguage){
 if(language==='auto'||!language){
  const detected=LANG_TO_CATALOG[detectedLanguage]||'english';
  return [...new Set([detected,'english','japanese','korean','spanish'])];
 }
 const preferred=LANG_TO_CATALOG[language]||'english';
 return [...new Set([preferred,'english','japanese','korean','spanish'])];
}
function scoreNumber(card,number){
 const q=clean(number);if(!q)return false;
 const values=[card.number?.printed,card.number?.short,card.localId].filter(Boolean).map(clean);
 return values.includes(q);
}
function scoreRows(items,queries,number){
 return items.map(card=>({...card,__nameScore:Math.max(0,...queries.map(q=>scoreName(card,q))),__numberMatch:scoreNumber(card,number)}))
  .filter(card=>card.__nameScore>=140||card.__numberMatch);
}
function mergeRows(rows){
 const merged=new Map();
 for(const card of rows){const key=mergeKey(card),old=merged.get(key);
  if(!old||(!old.image&&card.image)||(card.__nameScore||0)>(old.__nameScore||0)||(!old.attacks?.length&&card.attacks?.length))merged.set(key,{...old,...card,__nameScore:Math.max(old?.__nameScore||0,card.__nameScore||0),__numberMatch:!!(old?.__numberMatch||card.__numberMatch)});
 }
 return [...merged.values()].sort((a,b)=>(b.__nameScore||0)-(a.__nameScore||0)||Number(b.__numberMatch)-Number(a.__numberMatch)).slice(0,60);
}
async function searchCorpus(queries,language,detectedLanguage,number,onPartial){
 const priority=catalogOrder(language,detectedLanguage),first=await Promise.all(priority.map(corpusList));
 let rows=first.flat(),scored=scoreRows(rows,queries,number);
 if(onPartial)onPartial(scored);
 // En automático se recorren los 16 catálogos; los resultados iniciales se muestran mientras llegan.
 if(language==='auto'||scored.length<4){
  const remaining=CATALOGS.filter(catalog=>!priority.includes(catalog));
  const batches=[];for(let i=0;i<remaining.length;i+=4)batches.push(remaining.slice(i,i+4));
  // Los idiomas secundarios se descargan en grupos concurrentes para evitar
  // bloquear la búsqueda mientras se recorren los 16 catálogos.
  for(const batch of batches){
   const more=await Promise.all(batch.map(corpusList));
   rows.push(...more.flat());scored=scoreRows(rows,queries,number);
   if(onPartial)onPartial(scored);
  }
 }
 return scored.sort((a,b)=>(b.__nameScore||0)-(a.__nameScore||0)||Number(b.__numberMatch)-Number(a.__numberMatch)).slice(0,60);
}
async function searchTcg(queries,language,detectedLanguage){
 const preferred=language==='auto'?[...new Set([detectedLanguage||'en','en','es','ja','ko'])]:[...new Set([language,'en','es','ja','ko'])];
 const langs=preferred.filter(l=>['en','es','ja','ko','fr','de','it','pt','zh-cn','zh-tw','th','id'].includes(l));
 const tasks=queries.slice(0,3).flatMap(q=>langs.map(l=>tcgList(l,q)));
 const batches=await Promise.all(tasks);
 const out=batches.flat();
 return out.map(card=>({...card,__nameScore:Math.max(0,...queries.map(q=>scoreName(card,q)))})).filter(c=>c.__nameScore>=140);
}
function mergeKey(c){
 const set=String(c.set?.id||c.set?.name||c.set||'').toLowerCase();
 const num=String(c.localId||c.number?.printed||c.number||'').toLowerCase();
 // La misma carta en distintos idiomas comparte set+número; se conserva
 // la mejor ficha disponible en lugar de llenar la lista con duplicados.
 const canonical=clean(c.englishName||c.name);
 return set&&num?[set,num].join('|'):[canonical,set,num].join('|');
}
export async function searchCards(name,language='es',number='',ocr=null,onPartial=null){
 const queries=queryList(name,ocr),normalizedNumber=String(number||'').trim();
 if(!queries.length&&!normalizedNumber)return [];
 const current=new Map();
 const publish=()=>{if(onPartial)onPartial(mergeRows([...current.values()]));};
 const add=cards=>{for(const card of cards){const key=mergeKey(card),old=current.get(key);current.set(key,{...old,...card,__nameScore:Math.max(old?.__nameScore||0,card.__nameScore||0),__numberMatch:!!(old?.__numberMatch||card.__numberMatch)});}publish();};
 const corpusPromise=searchCorpus(queries,language,ocr?.detectedLanguage,normalizedNumber,add).then(add);
 const tcgPromise=searchTcg(queries,language,ocr?.detectedLanguage).then(add);
 await Promise.all([corpusPromise,tcgPromise]);
 return mergeRows([...current.values()]);
}
export async function getCardDetails(card){
 if(!card)return card;
 if(card.__provider==='cardcorpus')return getCorpusDetails(card);
 if(!card.id||!card.__lang)return card;
 try{return {...card,...await fetchJson(TCG+card.__lang+'/cards/'+encodeURIComponent(card.id)),__provider:'tcgdex',__lang:card.__lang}}
 catch(e){console.warn('TCGdex detail unavailable',e)}
 return card;
}
function guessVariant(card){
 const text=[card.name,card.suffix,card.rarity,...(card.variants||[]).map(v=>v.name)].filter(Boolean).join(' ').toUpperCase();
 const tests=[['VMAX',/\bVMAX\b/],['VSTAR',/\bVSTAR\b/],['V-UNION',/V-UNION/],['RADIANTE',/RADIANT|RADIANTE/],['SHINY',/SHINY|SHINING/],['RAINBOW',/RAINBOW/],['GX',/\bGX\b/],['EX',/\bEX\b/],['V',/\bV\b/],['PROMO',/PROMO/]];
 for(const [label,re] of tests)if(re.test(text))return label;
 return 'Normal';
}
function kindOf(card){
 const category=String(card.category||card.cardType||'').toLowerCase();
 const sub=String(card.trainerType||card.subtype||'').toLowerCase();
 if(category==='pokemon'||category==='pokémon')return 'Pokémon';
 if(category==='trainer'){
  if(/support|partid/.test(sub))return 'Entrenador · Partidario';
  if(/stadium|estadio/.test(sub))return 'Entrenador · Estadio';
  if(/tool|herramienta/.test(sub))return 'Entrenador · Herramienta Pokémon';
  return 'Entrenador · Objeto';
 }
 if(category==='energy')return /special|especial/.test(sub)?'Energía especial':'Energía básica';
 return 'Sin confirmar';
}
function elementTypeOf(card){
 const types=Array.isArray(card.types)?card.types:[];
 if(types.length)return types.map(t=>TYPE_ES[t]||t).join(' / ');
 return '';
}
function stageLabel(stage){
 const s=String(stage||'').trim();if(!s)return '';
 if(/^basic$/i.test(s))return 'Básico';if(/^stage\s*1$/i.test(s))return 'Fase 1';if(/^stage\s*2$/i.test(s))return 'Fase 2';return s;
}
function functionOf(card){
 const category=String(card.category||'').toLowerCase();
 const text=[card.description,card.effect,...(card.abilities||[]).map(x=>x.effect),...(card.attacks||[]).map(x=>x.effect)].filter(Boolean).join(' ').toLowerCase();
 const roles=[];if((card.attacks||[]).length)roles.push('Ataque');
 if(/prevent|reduce|less damage|no damage|prevenir|reduce el daño|evita.*daño|heal|curar|recover/.test(text))roles.push('Defensa / curación');
 if(/draw|search your deck|from your deck|attach.*energy|roba|busca en tu mazo|mazo|adjunta.*energía|acopla.*energía/.test(text))roles.push('Búsqueda / apoyo');
 if(/increase.*damage|more damage|boost|damage.*plus|aumenta.*daño|más daño|potencia/.test(text))roles.push('Potenciación');
 if(category==='trainer'&&!roles.length)roles.push('Efecto de Entrenador');
 if(category==='energy'&&!roles.length)roles.push('Proporciona Energía');
 if(category==='pokemon'&&!roles.length)roles.push('Combate');
 return roles.join(' · ');
}
export function detailsToFields(card){
 const abilities=(card.abilities||[]).map(a=>[a.type||a.label,a.name,a.effect].filter(Boolean).join(' — ')).filter(Boolean).join('\n\n');
 const attacks=(card.attacks||[]).map(a=>{
  const cost=Array.isArray(a.cost)&&a.cost.length?'Coste: '+a.cost.map(t=>TYPE_ES[t]||t).join(', '):'';
  return [a.name,cost,a.effect||a.text,a.damage?'Daño: '+a.damage:''].filter(Boolean).join(' — ');
 }).filter(Boolean).join('\n\n');
 const weakness=(card.weaknesses||[]).map(x=>[TYPE_ES[x.type]||x.type,x.value].filter(Boolean).join(' ')).join(', ');
 const resistance=(card.resistances||[]).map(x=>[TYPE_ES[x.type]||x.type,x.value].filter(Boolean).join(' ')).join(', ');
 return {
  name:card.name||'',set:card.set?.name||'',number:card.localId||card.number?.printed||'',
  rarity:card.rarity||'',variant:guessVariant(card),stage:stageLabel(card.stage),
  family:card.evolveFrom||'',kind:kindOf(card),elementType:elementTypeOf(card),
  functionType:functionOf(card),hp:card.hp??'',weakness,resistance,
  retreat:card.retreat??'',illustrator:card.illustrator||'',
  regulationMark:card.regulationMark||'',
  dexId:Array.isArray(card.dexId)?card.dexId.join(', '):Array.isArray(card.species)?card.species.map(s=>s.id).filter(Boolean).join(', '):(card.dexId||''),
  abilities,attacks,effect:[card.effect,card.description].filter(Boolean).join('\n\n'),
  languageCode:card.__lang||CATALOG_TO_LANG[card.__catalog]||''
 };
}
