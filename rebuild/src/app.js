import {readCard,extractNumber,extractName} from './recognition.js';
import {searchCards,getCardDetails,detailsToFields} from './catalog.js';
import {loadCollection,saveCollection,exportCollection,importCollection} from './storage.js';

const $=id=>document.getElementById(id);
let photo=null,collection=loadCollection(),matches=[],cameraStream=null,cameraFrame=0,cameraReady=false,cameraCanvas=null,cameraCtx=null,detectedRect=null,cameraStableFrames=0;
const fields=['name','set','number','rarity','variant','stage','family','kind','elementType','functionType','hp','weakness','resistance','retreat','illustrator','regulationMark','dexId','abilities','attacks','effect','languageCode'];
const VARIANT_ORDER=['normal','ex','gx','v','vmax','vstar','radiante','shiny','rainbow','promo','otras'];
function status(s){$('progress').textContent=s}
function value(id){return $(id).value.trim()}
function fill(data){for(const k of fields)if(data[k]!==undefined&&$(k))$(k).value=data[k]??''}
function safe(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function stageNumber(s){const v=String(s||'').toLowerCase();if(/stage\s*2|fase\s*2|stufe\s*2|fase final/.test(v))return 2;if(/stage\s*1|fase\s*1|stufe\s*1/.test(v))return 1;if(/basic|básic|basico/.test(v))return 0;return Number(s)||0}
function variantRank(s){const v=String(s||'Normal').toLowerCase().replace(/[\s_-]/g,'');const i=VARIANT_ORDER.indexOf(v);return i<0?VARIANT_ORDER.length:i}
function familyKey(c,list=collection){let parent=String(c.family||'').trim();if(!parent)return String(c.name||'').trim().toLocaleLowerCase();const seen=new Set();while(parent&&!seen.has(parent.toLocaleLowerCase())){const key=parent.toLocaleLowerCase();seen.add(key);const parentCard=list.find(x=>String(x.name||'').trim().toLocaleLowerCase()===key);if(parentCard&&parentCard.family){parent=String(parentCard.family).trim();continue}return key}return String(c.name||'').trim().toLocaleLowerCase()}
function orderedCards(list){
 const familyOrder=new Map();
 list.forEach(c=>{const f=familyKey(c,list);if(!familyOrder.has(f))familyOrder.set(f,familyOrder.size)});
 return list.slice().sort((a,b)=>{
  // Primero se agrupa la línea evolutiva; la variante nunca puede mandar
  // una carta nueva al principio del álbum solo por ser Normal en vez de VMAX.
  const fa=familyKey(a,list),fb=familyKey(b,list);
  if(familyOrder.get(fa)!==familyOrder.get(fb))return familyOrder.get(fa)-familyOrder.get(fb);
  const sa=stageNumber(a.stageOrder??a.stage),sb=stageNumber(b.stageOrder??b.stage);if(sa!==sb)return sa-sb;
  const va=variantRank(a.variant),vb=variantRank(b.variant);if(va!==vb)return va-vb;
  return String(a.name||'').localeCompare(String(b.name||''),'es');
 });
}
function recalculatePositions(){const sorted=orderedCards(collection);sorted.forEach((c,i)=>c.position=i+1);return sorted}
function persist(){recalculatePositions();try{saveCollection(collection);renderCollection();return true}catch(e){collection=loadCollection();renderCollection();status(e.message||'No se pudo guardar la colección.');return false}}
function previewPosition(){
 const name=value('name'),family=value('family')||name;
 if(!name){status('Escribe o reconoce primero el nombre de la carta.');return}
 const draft={id:'__draft__',name,family,variant:value('variant')||'Normal',stageOrder:stageNumber(value('stage'))};
 const sorted=orderedCards([...collection,draft]);const pos=sorted.findIndex(c=>c.id==='__draft__')+1;
 $('position').value=pos;
 const page=Math.floor((pos-1)/9)+1,slot=((pos-1)%9)+1;
 status('Posición prevista: '+pos+' · Página '+page+' · Hueco '+slot+'. Se confirmará al guardar.');
}
function usePhoto(file){photo=file||null;$('recognize').disabled=!photo;if(photo){$('preview').src=URL.createObjectURL(photo);$('preview').style.display='block';status('Imagen lista. Pulsa «Analizar carta».')}}
$('photo').addEventListener('change',e=>usePhoto(e.target.files?.[0]));
async function startCamera(){
 try{
  cameraReady=false;
  cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:2560},frameRate:{ideal:30,max:30}},audio:false});
  const video=$('cameraVideo');video.srcObject=cameraStream;$('cameraPanel').hidden=false;
  const track=cameraStream.getVideoTracks()[0];
  try{
   const caps=track.getCapabilities?.()||{},advanced=[];
   if(caps.focusMode?.includes('continuous'))advanced.push({focusMode:'continuous'});
   if(caps.exposureMode?.includes('continuous'))advanced.push({exposureMode:'continuous'});
   if(caps.whiteBalanceMode?.includes('continuous'))advanced.push({whiteBalanceMode:'continuous'});
   if(advanced.length)await track.applyConstraints({advanced});
  }catch(e){console.info('La cámara no permite fijar todos los modos automáticos',e)}
  await video.play();status('Cámara abierta. Coloca la carta completa dentro del marco rojo.');
  cameraCheck();
 }catch(e){status('No se pudo abrir la cámara. Comprueba el permiso de cámara y usa «Elegir foto existente».')}
}
function stopCamera(){
 if(cameraFrame)cancelAnimationFrame(cameraFrame);cameraFrame=0;
 if(cameraStream)cameraStream.getTracks().forEach(t=>t.stop());
 cameraStream=null;cameraReady=false;cameraStableFrames=0;detectedRect=null;cameraCanvas=null;cameraCtx=null;$('cameraVideo').srcObject=null;$('cameraPanel').hidden=true;
}
function luminance(data,x,y,w){const i=(Math.round(y)*w+Math.round(x))*4;return .299*data[i]+.587*data[i+1]+.114*data[i+2]}
function cameraCheck(){
 const video=$('cameraVideo');
 if(!cameraStream||video.readyState<2||!video.videoWidth||!video.videoHeight){cameraFrame=requestAnimationFrame(cameraCheck);return}
 const W=240,H=320;
 if(!cameraCanvas){cameraCanvas=document.createElement('canvas');cameraCanvas.width=W;cameraCanvas.height=H;cameraCtx=cameraCanvas.getContext('2d',{willReadFrequently:true})}
 const targetAspect=W/H,vw=video.videoWidth,vh=video.videoHeight;
 let sx=0,sy=0,sw=vw,sh=vh;
 if(vw/vh>targetAspect){sw=vh*targetAspect;sx=(vw-sw)/2}else{sh=vw/targetAspect;sy=(vh-sh)/2}
 cameraCtx.drawImage(video,sx,sy,sw,sh,0,0,W,H);
 const data=cameraCtx.getImageData(0,0,W,H).data;
 // Busca cada borde en una pequeña ventana alrededor de la guía: no depende de
 // que la carta coincida píxel a píxel con cuatro coordenadas fijas.
 const x0=39,x1=201,y0=34,y1=260;
 const findEdge=(axis,base,from,to)=>{
  let best={offset:0,mean:0,ratio:0};
  for(let offset=-10;offset<=10;offset++){
   const vals=[];
   for(let i=0;i<42;i++){
    const t=.10+.80*i/41;
    const x=axis==='horizontal'?Math.round(from+(to-from)*t):base+offset;
    const y=axis==='horizontal'?base+offset:Math.round(from+(to-from)*t);
    const v=axis==='horizontal'
     ?Math.abs(luminance(data,x,y+4,W)-luminance(data,x,y-4,W))
     :Math.abs(luminance(data,x+4,y,W)-luminance(data,x-4,y,W));
    vals.push(v);
   }
   const mean=vals.reduce((s,v)=>s+v,0)/vals.length,ratio=vals.filter(v=>v>=12).length/vals.length;
   const score=mean*(.55+.45*ratio);
   if(score>best.mean*(.55+.45*best.ratio))best={offset,mean,ratio};
  }
  return best;
 };
 const top=findEdge('horizontal',y0,x0,x1),bottom=findEdge('horizontal',y1,x0,x1);
 const left=findEdge('vertical',x0,y0,y1),right=findEdge('vertical',x1,y0,y1);
 const edges=[top,bottom,left,right];
 const good=edges.every(e=>e.mean>=11&&e.ratio>=.30)
  &&(x1+right.offset)>(x0+left.offset+100)
  &&(y1+bottom.offset)>(y0+top.offset+150);
 if(good){
  detectedRect={x:x0+left.offset,y:y0+top.offset,w:(x1+right.offset)-(x0+left.offset),h:(y1+bottom.offset)-(y0+top.offset)};
  cameraStableFrames=Math.min(5,cameraStableFrames+1);
 }else{
  cameraStableFrames=0;detectedRect=null;
 }
 cameraReady=cameraStableFrames>=3;
 $('cameraGuide').classList.toggle('ready',cameraReady);
 $('capture').disabled=!cameraReady;
 $('cameraStatus').textContent=cameraReady
  ?'Carta detectada y estable. Ya puedes hacer la foto.'
  :'Buscando los cuatro bordes… centra la carta completa y usa un fondo que contraste.';
 cameraFrame=requestAnimationFrame(cameraCheck);
}
$('startCamera').addEventListener('click',startCamera);
$('closeCamera').addEventListener('click',stopCamera);
$('capture').addEventListener('click',()=>{
 if(!cameraReady||!cameraStream||!detectedRect)return;
 const video=$('cameraVideo'),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 const W=240,H=320,targetAspect=W/H,vw=video.videoWidth,vh=video.videoHeight;
 let sx=0,sy=0,sw=vw,sh=vh;
 if(vw/vh>targetAspect){sw=vh*targetAspect;sx=(vw-sw)/2}else{sh=vw/targetAspect;sy=(vh-sh)/2}
 const r=detectedRect,rx=r.x/W,ry=r.y/H,rw=r.w/W,rh=r.h/H;
 const cropX=sx+sw*rx,cropY=sy+sh*ry,cropW=sw*rw,cropH=sh*rh;
 const scale=Math.min(1,2200/Math.max(cropW,cropH));
 canvas.width=Math.max(1,Math.round(cropW*scale));canvas.height=Math.max(1,Math.round(cropH*scale));
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(video,cropX,cropY,cropW,cropH,0,0,canvas.width,canvas.height);
 canvas.toBlob(blob=>{if(blob){usePhoto(new File([blob],'pokebinder-capture.jpg',{type:'image/jpeg'}));stopCamera()}},'image/jpeg',.96);
});
$('recognize').addEventListener('click',async()=>{
 if(!photo)return;$('recognize').disabled=true;
 try{
  status('Mejorando la imagen y leyendo el nombre…');
  const lang=$('language').value,ocr=await readCard(photo,lang,p=>status('Leyendo texto de la carta… '+p+'%'));
  // El nombre se toma del bloque de texto con mayor altura; los ataques, del siguiente bloque grande detectado en el cuerpo.
  const name=ocr.largestName||extractName([ocr.nameCandidate,ocr.titleTight,...(ocr.titleAlternatives||[])].filter(Boolean).join('\n'));
  const number=extractNumber(ocr.bottom);
  $('name').value=name;$('number').value=number;
  $('abilities').value='';$('attacks').value=ocr.secondLargestAttack||'';$('effect').value='';
  $('languageCode').value=ocr.languageWasGuessed?'':(ocr.detectedLanguage||'');
  if(name)previewPosition();
  status('Nombre leído: '+(name||'no confirmado')+(ocr.confidence?' · confianza OCR '+Math.round(ocr.confidence)+'%':'')+'. Buscando en el catálogo…');
  await lookup(name,lang,number,ocr);
  if(ocr.languageWasGuessed)status('No se pudo confirmar el idioma automáticamente. Se buscaron coincidencias en varios idiomas; comprueba las imágenes.');
  else status('Lectura terminada. Comprueba nombre, número e imágenes antes de elegir una coincidencia.');
 }catch(e){status('No se pudo analizar: '+e.message)}
 finally{$('recognize').disabled=false}
});
function imageUrl(card){
 if(!card)return '';
 const pictureId=card.picture?.front?.image||card.variants?.find(v=>v.picture?.front?.image)?.picture?.front?.image||'';
 const raw=String(card.image||(pictureId?'https://img.cardcorpus.com/s1/480/'+encodeURIComponent(pictureId)+'.avif':'')).trim();
 if(!raw)return '';
 if(/^https?:\/\//i.test(raw)){
  if(/\.(?:avif|webp|png|jpe?g)(?:\?.*)?$/i.test(raw))return raw;
  return raw.replace(/\/$/,'')+'/high.webp';
 }
 const cleanRaw=raw.replace(/\/$/,'');
 if(/\.(?:avif|webp|png|jpe?g)(?:\?.*)?$/i.test(cleanRaw))return cleanRaw;
 if(/\/high$/i.test(cleanRaw))return cleanRaw+'.webp';
 return cleanRaw+'/high.webp';
}
function imageHash(source,isUrl=false){
 return new Promise(resolve=>{
  const img=new Image(),objectUrl=isUrl?'':URL.createObjectURL(source);
  if(isUrl)img.crossOrigin='anonymous';
  img.onload=()=>{
   try{
    const w=16,h=15,canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    // Compara principalmente la ilustración central, no el marco ni los textos.
    const sx=img.width*.10,sy=img.height*.22,sw=img.width*.80,sh=img.height*.42;
    ctx.drawImage(img,sx,sy,sw,sh,0,0,w,h);
    const px=ctx.getImageData(0,0,w,h).data,gray=[],hist=new Array(12).fill(0);
    for(let i=0;i<w*h;i++){
     const r=px[i*4],g=px[i*4+1],b=px[i*4+2];
     gray.push(.299*r+.587*g+.114*b);
     hist[Math.min(3,Math.floor(r/64))]++;
     hist[4+Math.min(3,Math.floor(g/64))]++;
     hist[8+Math.min(3,Math.floor(b/64))]++;
    }
    const bits=[];
    for(let y=0;y<h;y++)for(let x=0;x<w-1;x++)bits.push(gray[y*w+x]>gray[y*w+x+1]?1:0);
    const total=w*h;for(let i=0;i<hist.length;i++)hist[i]/=total;
    resolve({bits,hist});
   }catch(e){resolve(null)}
   finally{if(objectUrl)URL.revokeObjectURL(objectUrl)}
  };
  img.onerror=()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);resolve(null)};
  img.src=isUrl?source:objectUrl;
 });
}
function hashSimilarity(a,b){
 if(!a||!b)return 0;
 let same=0;for(let i=0;i<a.bits.length;i++)if(a.bits[i]===b.bits[i])same++;
 const hash=same/a.bits.length;
 let intersection=0;for(let i=0;i<a.hist.length;i++)intersection+=Math.min(a.hist[i],b.hist[i]);
 return .72*hash+.28*(intersection/3);
}
function normalizedCategory(card){
 const raw=[card?.category,card?.cardType,card?.kind,card?.supertype].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/pokemon/.test(raw))return 'pokemon';
 if(/trainer|supporter|partidario|item|stadium|tool|entrenador|objeto|estadio|herramienta/.test(raw))return 'trainer';
 if(/energy|energia/.test(raw))return 'energy';
 return '';
}
function photoCategoryHint(ocr){
 const text=[ocr?.full,ocr?.nameCandidate,ocr?.titleTight,ocr?.bodyText,ocr?.bottom].filter(Boolean).join(' ').toLowerCase();
 if(/\b(hp|ps)\s*\d{2,3}\b/.test(text)||/\b(basic|stage\s*[12]|b[aá]sico|fase\s*[12])\b/.test(text))return 'pokemon';
 const elemental=/\b(fire|fuego|water|agua|grass|planta|lightning|rayo|psychic|psiquico|fighting|lucha|darkness|oscuridad|metal|dragon|fairy|hada|colorless|incoloro)\b/.test(text);
 if(elemental&&String(ocr?.secondLargestAttack||'').trim().length>=3)return 'pokemon';
 if(/\b(trainer|entrenador|supporter|partidario|item|objeto|stadium|estadio|tool|herramienta)\b/.test(text))return 'trainer';
 if(/\b(basic energy|special energy|energ[ií]a b[aá]sica|energ[ií]a especial)\b/.test(text))return 'energy';
 return '';
}
function isPokemonCard(card){
 if(normalizedCategory(card)==='pokemon')return true;
 if(normalizedCategory(card))return false;
 return !!(card?.hp||card?.types?.length||card?.stage||card?.evolveFrom||card?.attacks?.length);
}
function filterPhotoCandidates(cards,hint,confirmedOnly=false){
 if(hint!=='pokemon')return cards;
 return cards.filter(card=>{
  const category=normalizedCategory(card);
  if(category==='trainer'||category==='energy')return false;
  return confirmedOnly?isPokemonCard(card):true;
 });
}
function cardTypeScore(card,ocr){
 const hint=photoCategoryHint(ocr),category=normalizedCategory(card);
 if(!hint||!category)return 0;
 return hint===category?3:0;
}
function attackEvidenceScore(card,ocr){
 const text=String(ocr?.bodyText||'').toLocaleLowerCase();
 if(!text)return 0;
 const labels=[...(card.attacks||[]).map(a=>a.name),...(card.abilities||[]).map(a=>a.name)]
  .filter(Boolean).map(x=>String(x).toLocaleLowerCase().trim()).filter(x=>x.length>=4);
 let score=0;
 for(const label of labels){
  if(text.includes(label))score+=10;
  else{
   const words=label.split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>=4);
   const hits=words.filter(w=>text.includes(w)).length;
   if(words.length&&hits/words.length>=.6)score+=3;
  }
 }
 return Math.min(30,score);
}
function withTimeout(promise,ms){return Promise.race([promise,new Promise(resolve=>setTimeout(()=>resolve(null),ms))]);}
async function lookup(name=value('name'),lang=$('language').value,number=value('number'),ocr=null){
 const hasAlternativeTitle=(ocr?.titleAlternatives||[]).some(t=>String(t||'').trim().length>=3);
 if((!name||name.length<2)&&!number&&!hasAlternativeTitle){status('No he podido leer un nombre ni un número claros. Prueba otra foto o escribe el nombre para buscarlo.');return}
 matches=[];renderMatches();
 status('Buscando primero en los catálogos principales…');
 const photoHint=photoCategoryHint(ocr);
 const onPartial=list=>{
  const verified=filterPhotoCandidates(list,photoHint,true).length;
  // No se permiten clics en resultados provisionales: primero se cargan
  // detalles y se confirma que el tipo de carta coincide con la foto.
  if(verified)status('He encontrado posibles cartas Pokémon. Estoy verificando sus datos e imágenes antes de mostrártelas…');
 };
 let candidates=await searchCards(name,lang==='auto'?'auto':lang,number,ocr,onPartial);
 candidates=filterPhotoCandidates(candidates,photoHint,false);
 if(!candidates.length){
  matches=[];renderMatches();
  status('No se encontraron coincidencias. Comprueba el nombre o el número y vuelve a intentarlo.');
  return;
 }
 matches=candidates.slice(0,12);renderMatches();
 status('Encontradas '+matches.length+' coincidencias. Comprobando detalles y orden…');
 const detailedRaw=await Promise.all(candidates.slice(0,40).map(async c=>{
  try{const d=await withTimeout(getCardDetails(c),7000);return {...c,...(d||{}),__baseScore:c.__nameScore||0}}
  catch(e){console.warn('No se pudieron ampliar los detalles de',c.name,e);return c}
 }));
 const detailed=filterPhotoCandidates(detailedRaw,photoHint,true);
 if(!detailed.length){
  matches=[];renderMatches();
  status(photoHint==='pokemon'?'No he encontrado cartas Pokémon que encajen. He descartado los resultados de Entrenador y Energía para no enseñarte cartas equivocadas.':'No he podido confirmar el tipo de carta. Prueba otra foto con el nombre y la parte superior bien visibles.');
  return;
 }
 let photoHash=null;
 if(photo)photoHash=await imageHash(photo,false);
 const ranked=await Promise.all(detailed.map(async c=>{
  let visual=0;const url=imageUrl(c);
  if(photoHash&&url){const h=await imageHash(url,true);visual=Math.round(hashSimilarity(photoHash,h)*100)}
  const typeScore=cardTypeScore(c,ocr);
  const attackScore=attackEvidenceScore(c,ocr);
  return {...c,__visual:visual,__typeScore:typeScore,__attackScore:attackScore};
 }));
 matches=ranked.sort((a,b)=>
  (b.__nameScore||0)-(a.__nameScore||0)||
  (b.__typeScore||0)-(a.__typeScore||0)||
  (b.__visual||0)-(a.__visual||0)||
  (b.__attackScore||0)-(a.__attackScore||0)
 ).slice(0,12);
 renderMatches();
 status('Búsqueda terminada: '+matches.length+' coincidencias. Comprueba las imágenes, expansión y número.');
}
$('matches').addEventListener('click',async e=>{const btn=e.target.closest('[data-index]');if(!btn)return;const card=matches[Number(btn.dataset.index)];btn.disabled=true;btn.textContent='Cargando…';try{const detail=await getCardDetails(card);fill(detailsToFields(detail));$('language').value=detail.__lang||$('language').value;previewPosition();status('Ficha completada desde el catálogo. Comprueba los campos antes de guardar.')}catch(e){status('No se pudieron cargar todos los detalles; puedes completar la ficha manualmente.')}finally{btn.disabled=false;btn.textContent='Usar esta carta'}});
function renderMatches(){$('matches').innerHTML=matches.length?matches.map((c,i)=>{const img=imageUrl(c);return '<article class="match">'+(img?'<img loading="lazy" decoding="async" src="'+safe(img)+'" alt="Imagen de '+safe(c.name)+'">':'<div class="match-image-fallback">Este catálogo no ofrece imagen para esta coincidencia</div>')+'<strong>'+safe(c.name)+'</strong><small>Expansión: '+safe(c.set?.name||c.set?.id||c.set||'Sin dato')+'<br>Número: '+safe(c.localId||c.number?.printed||'Sin dato')+'<br>Idioma: '+safe(c.__lang||c.__catalog||'Sin dato')+'<br>Fuente: '+(c.__provider==='cardcorpus'?'CardCorpus':'TCGdex')+'<br>Similitud visual aprox.: '+(c.__visual?c.__visual+'%':'sin comparar')+'</small><button data-index="'+i+'">Usar esta carta</button></article>'}).join(''):'<p class="hint">Todavía no hay resultados. Si la búsqueda sigue en curso, aparecerán aquí al llegar.</p>';
 $('matches').querySelectorAll('.match img').forEach(img=>img.addEventListener('error',()=>{const fallback=document.createElement('div');fallback.className='match-image-fallback';fallback.textContent='No se pudo cargar la imagen de esta carta';img.replaceWith(fallback)},{once:true}));}
function compressPhoto(file){return new Promise(resolve=>{if(!file){resolve('');return}const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{const scale=Math.min(1,420/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(url);resolve(canvas.toDataURL('image/jpeg',.66))};img.onerror=()=>{URL.revokeObjectURL(url);resolve('')};img.src=url})}
$('suggestPosition').addEventListener('click',previewPosition);
$('save').addEventListener('click',async()=>{
 if(!value('name')){status('Escribe el nombre de la carta antes de guardarla.');return}
 const name=value('name'),set=value('set'),number=value('number');
 const key=[name.toLowerCase(),set.toLowerCase(),number.toLowerCase()].join('|');
 const duplicate=collection.find(c=>(c.key||[c.name,c.set,c.number].map(x=>String(x||'').toLowerCase()).join('|'))===key);
 if(duplicate&&!confirm('Ya tienes una carta con el mismo nombre, expansión y número en la posición '+(duplicate.position||'?')+'. ¿Quieres guardar otra copia igualmente?')){status('No se ha guardado: posible duplicado.');return}
 const image=await compressPhoto(photo);
 const card={id:crypto.randomUUID?.()||String(Date.now()+Math.random()),...Object.fromEntries(fields.map(k=>[k,value(k)])),stageOrder:stageNumber(value('stage')),image,key,addedAt:new Date().toISOString()};
 collection.push(card);const sorted=recalculatePositions();
 if(sorted.length>1080){collection=collection.filter(c=>c.id!==card.id);status('El álbum ya está completo: 1.080 posiciones.');return}
 if(!persist())return;const pos=card.position,page=Math.floor((pos-1)/9)+1,slot=((pos-1)%9)+1;
 $('position').value=pos;status('Carta guardada. Posición '+pos+' · Página '+page+' · Hueco '+slot+'.');
 for(const k of fields)$(k).value='';$('photo').value='';$('preview').style.display='none';photo=null;$('recognize').disabled=true;matches=[];$('matches').innerHTML='<p class="hint">Aquí aparecerán las coincidencias encontradas.</p>';
});
$('clear').addEventListener('click',()=>{for(const k of fields)$(k).value='';$('position').value='';matches=[];$('matches').innerHTML='<p class="hint">Aquí aparecerán las coincidencias encontradas.</p>';status('Ficha vaciada.')});
function renderCollection(){
 const sorted=recalculatePositions();$('stats').textContent=collection.length;$('free').textContent=1080-collection.length;
 const keys=collection.map(c=>c.key||[c.name,c.set,c.number].map(x=>String(x||'').toLowerCase()).join('|'));
 $('dupes').textContent=keys.filter((k,i)=>keys.indexOf(k)!==i).length;
 const album=$('album');album.innerHTML='';const byPos=new Map(sorted.map(c=>[Number(c.position),c]));
 for(let i=1;i<=1080;i++){
  const c=byPos.get(i),slot=document.createElement('div');slot.className='album-slot'+(c?' filled':'');slot.dataset.position=String(i);
  slot.title=c?(c.name+' · '+(c.set||'Sin expansión')+' · '+(c.number||'Sin número')+' · Posición '+i):'Posición '+i;
  if(c){slot.innerHTML=c.image?'<img src="'+safe(c.image)+'" alt="'+safe(c.name)+'"><span class="slot-number">'+i+'</span>':'<span class="slot-info">'+safe(c.name)+'<span class="slot-number">'+i+'</span></span>'}
  else slot.textContent=String(i);
  album.appendChild(slot);
 }
 const list=$('collection');
 if(!sorted.length){list.innerHTML='<p class="hint">Todavía no hay cartas guardadas.</p>';return}
 list.innerHTML=sorted.map(c=>'<div class="collection-item">'+(c.image?'<img src="'+safe(c.image)+'" alt="">':'')+'<div class="card-info"><b>'+safe(c.name)+'</b><small>'+safe(c.family||c.name)+' · '+safe(c.variant||'Normal')+' · '+safe(c.set||'Sin expansión')+' · '+safe(c.number||'Sin número')+' · '+safe(c.languageCode||'Idioma sin confirmar')+'</small></div><span class="position-tag">#'+c.position+'</span><button class="secondary" data-remove="'+safe(c.id)+'">Quitar</button></div>').join('');
}
$('album').addEventListener('click',e=>{const slot=e.target.closest('[data-position]');if(!slot)return;const pos=Number(slot.dataset.position),card=collection.find(c=>Number(c.position)===pos);if(card){status('Posición '+pos+': '+card.name+' · '+(card.set||'Sin expansión')+' · '+(card.number||'Sin número'));slot.classList.add('active');setTimeout(()=>slot.classList.remove('active'),1500)}else status('La posición '+pos+' está libre.')});
$('collection').addEventListener('click',e=>{const btn=e.target.closest('[data-remove]');if(!btn)return;const id=btn.dataset.remove;if(confirm('¿Quitar esta carta del álbum?')){collection=collection.filter(c=>String(c.id)!==String(id));if(persist())status('Carta quitada. Las posiciones se han recalculado.')}});
$('go').addEventListener('click',()=>{const p=Number(value('jump'));if(!Number.isInteger(p)||p<1||p>1080){status('Escribe una posición entre 1 y 1080.');return}const el=$('album').children[p-1];el.scrollIntoView({behavior:'smooth',block:'center'});el.classList.add('active');setTimeout(()=>el.classList.remove('active'),1800)});
$('export').addEventListener('click',()=>exportCollection(collection));
$('import').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;try{const imported=await importCollection(file);collection=imported.map(c=>({...c,stageOrder:c.stageOrder??stageNumber(c.stage)}));if(persist())status('Copia importada correctamente.')}catch(err){status('No se pudo importar: '+err.message)}e.target.value=''});
for(const id of ['name','family','variant','stage'])$(id).addEventListener('input',()=>{if(value('name'))previewPosition()});
$('name').addEventListener('keydown',e=>{if(e.key==='Enter')lookup()});
const lookupButton=document.createElement('button');lookupButton.className='secondary';lookupButton.textContent='Buscar por nombre';lookupButton.addEventListener('click',()=>lookup());$('name').parentElement.appendChild(lookupButton);
renderCollection();
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(console.warn);
