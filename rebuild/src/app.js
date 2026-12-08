import {readCard,extractNumber,extractName} from './recognition.js';
import {searchCards,getCardDetails,detailsToFields} from './catalog.js';
import {loadCollection,saveCollection,exportCollection,importCollection} from './storage.js';

const $=id=>document.getElementById(id);
let photo=null,collection=loadCollection(),matches=[],cameraStream=null,cameraFrame=0,cameraReady=false;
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
  const va=variantRank(a.variant),vb=variantRank(b.variant);if(va!==vb)return va-vb;
  const fa=familyKey(a,list),fb=familyKey(b,list);if(familyOrder.get(fa)!==familyOrder.get(fb))return familyOrder.get(fa)-familyOrder.get(fb);
  const sa=stageNumber(a.stageOrder??a.stage),sb=stageNumber(b.stageOrder??b.stage);if(sa!==sb)return sa-sb;
  return String(a.name||'').localeCompare(String(b.name||''),'es');
 });
}
function recalculatePositions(){const sorted=orderedCards(collection);sorted.forEach((c,i)=>c.position=i+1);return sorted}
function persist(){recalculatePositions();saveCollection(collection);renderCollection()}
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
  cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
  $('cameraVideo').srcObject=cameraStream;$('cameraPanel').hidden=false;
  await $('cameraVideo').play();status('Cámara abierta. Coloca la carta dentro del marco.');
  cameraCheck();
 }catch(e){status('No se pudo abrir la cámara. Comprueba el permiso de cámara y usa «Elegir foto existente».')}
}
function stopCamera(){
 if(cameraFrame)cancelAnimationFrame(cameraFrame);cameraFrame=0;
 if(cameraStream)cameraStream.getTracks().forEach(t=>t.stop());
 cameraStream=null;$('cameraVideo').srcObject=null;$('cameraPanel').hidden=true;
}
function luminance(data,x,y,w){const i=(y*w+x)*4;return .299*data[i]+.587*data[i+1]+.114*data[i+2]}
function cameraCheck(){
 const video=$('cameraVideo');
 if(!cameraStream||video.readyState<2||!video.videoWidth||!video.videoHeight){cameraFrame=requestAnimationFrame(cameraCheck);return}
 // La guía se dibuja sobre una vista vertical 3:4. Recortamos el vídeo a esa misma proporción
 // para que las coordenadas del detector coincidan con el marco que ve la persona.
 const canvas=document.createElement('canvas');canvas.width=160;canvas.height=213;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 const targetAspect=160/213,vw=video.videoWidth,vh=video.videoHeight;
 let sx=0,sy=0,sw=vw,sh=vh;
 if(vw/vh>targetAspect){sw=vh*targetAspect;sx=(vw-sw)/2}
 else{sh=vw/targetAspect;sy=(vh-sh)/2}
 ctx.drawImage(video,sx,sy,sw,sh,0,0,160,213);
 const data=ctx.getImageData(0,0,160,213).data;
 // Coordenadas exactas del marco visible (también se usarán al recortar la foto).
 const x0=26,x1=134,y0=22,y1=174,checks=[[],[],[],[]];
 for(let i=0;i<28;i++){
  const t=.10+.80*(i/27),x=Math.round(x0+(x1-x0)*t),y=Math.round(y0+(y1-y0)*t);
  checks[0].push(Math.abs(luminance(data,x,y0-4,160)-luminance(data,x,y0+4,160)));
  checks[1].push(Math.abs(luminance(data,x,y1-4,160)-luminance(data,x,y1+4,160)));
  checks[2].push(Math.abs(luminance(data,x0-4,y,160)-luminance(data,x0+4,y,160)));
  checks[3].push(Math.abs(luminance(data,x1-4,y,160)-luminance(data,x1+4,y,160)));
 }
 // Verde solo si se distinguen los cuatro bordes; no basta con detectar dos líneas cualquiera.
 const edges=checks.map(arr=>arr.filter(v=>v>=18).length/arr.length);
 cameraReady=edges.every(v=>v>=.48)&&edges.reduce((a,b)=>a+b,0)/4>=.58;
 $('cameraGuide').classList.toggle('ready',cameraReady);
 $('capture').disabled=!cameraReady;
 $('cameraStatus').textContent=cameraReady?'Los cuatro bordes están alineados. La foto usará exactamente este marco.':'Centra la carta y alinea sus cuatro bordes con el marco rojo.';
 cameraFrame=requestAnimationFrame(cameraCheck);
}
$('startCamera').addEventListener('click',startCamera);
$('closeCamera').addEventListener('click',stopCamera);
$('capture').addEventListener('click',()=>{
 if(!cameraReady||!cameraStream)return;
 const video=$('cameraVideo'),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 const targetAspect=160/213,vw=video.videoWidth,vh=video.videoHeight;
 let sx=0,sy=0,sw=vw,sh=vh;
 if(vw/vh>targetAspect){sw=vh*targetAspect;sx=(vw-sw)/2}
 else{sh=vw/targetAspect;sy=(vh-sh)/2}
 // Recorte idéntico al marco que se ve en pantalla: ni desplazamiento ni margen añadido.
 const rx=26/160,ry=22/213,rw=(134-26)/160,rh=(174-22)/213;
 const cropX=sx+sw*rx,cropY=sy+sh*ry,cropW=sw*rw,cropH=sh*rh;
 canvas.width=900;canvas.height=Math.round(900*cropH/cropW);
 ctx.drawImage(video,cropX,cropY,cropW,cropH,0,0,canvas.width,canvas.height);
 canvas.toBlob(blob=>{if(blob){usePhoto(new File([blob],'pokebinder-capture.jpg',{type:'image/jpeg'}));stopCamera()}},'image/jpeg',.94);
});
$('recognize').addEventListener('click',async()=>{if(!photo)return;$('recognize').disabled=true;try{status('Preparando el lector…');const lang=$('language').value;const ocr=await readCard(photo,lang,p=>status('Leyendo la carta… '+p+'%'));const name=extractName(ocr.nameCandidate)||extractName(ocr.titleTight)||extractName(ocr.title)||extractName(ocr.full);const number=extractNumber(ocr.bottom+' '+ocr.full);$('name').value=name;$('number').value=number;$('abilities').value='';$('attacks').value='';$('effect').value='';$('languageCode').value=ocr.languageWasGuessed?'':(ocr.detectedLanguage||'');if(name)previewPosition();status('Nombre leído: '+(name||'no identificado')+'. Buscando coincidencias…');await lookup(name,ocr.languageWasGuessed?'auto':ocr.detectedLanguage,number,ocr);if(ocr.languageWasGuessed)status('No se detectó un alfabeto asiático: se usó español/inglés. Comprueba el texto.');else status('Idioma detectado automáticamente: '+({ja:'japonés',ko:'coreano',th:'tailandés','zh-cn':'chino'}[ocr.detectedLanguage]||ocr.detectedLanguage)+'. Comprueba los resultados y elige la imagen correcta.')}catch(e){status('No se pudo analizar: '+e.message)}finally{$('recognize').disabled=false}});
function imageUrl(card){
 if(!card?.image)return '';
 return card.image.endsWith('/high')?card.image+'.webp':card.image+'/high.webp';
}
function imageHash(source,isUrl=false){
 return new Promise(resolve=>{
  const img=new Image(),objectUrl=isUrl?'':URL.createObjectURL(source);
  if(isUrl)img.crossOrigin='anonymous';
  img.onload=()=>{
   try{
    const w=9,h=8,canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const target=63/88,ratio=img.width/img.height;
    let sx=0,sy=0,sw=img.width,sh=img.height;
    if(ratio>target){sw=img.height*target;sx=(img.width-sw)/2}else{sh=img.width/target;sy=(img.height-sh)/2}
    ctx.drawImage(img,sx,sy,sw,sh,0,0,w,h);
    const px=ctx.getImageData(0,0,w,h).data,gray=[];
    for(let i=0;i<w*h;i++)gray.push(.299*px[i*4]+.587*px[i*4+1]+.114*px[i*4+2]);
    const bits=[];for(let y=0;y<h;y++)for(let x=0;x<8;x++)bits.push(gray[y*w+x]>gray[y*w+x+1]?1:0);
    resolve(bits);
   }catch(e){resolve(null)}
   finally{if(objectUrl)URL.revokeObjectURL(objectUrl)}
  };
  img.onerror=()=>{if(objectUrl)URL.revokeObjectURL(objectUrl);resolve(null)};
  img.src=isUrl?source:objectUrl;
 });
}
function hashSimilarity(a,b){
 if(!a||!b)return 0;let same=0;for(let i=0;i<a.length;i++)if(a[i]===b[i])same++;
 return same/a.length;
}
function cardEvidenceScore(card,ocr){
 const text=String(ocr?.full||[ocr?.titleTight,ocr?.bottom,ocr?.text].join(' ')).toLocaleLowerCase();
 let score=0;
 const category=String(card.category||'').toLowerCase();
 if(category==='pokemon'&&/pokemon|pokémon|hp|ps\s*\d|weakness|debilidad|resistance|resistencia/.test(text))score+=12;
 if(category==='trainer'&&/trainer|entrenador|supporter|partidario|item|objeto|stadium|estadio/.test(text))score+=24;
 if(category==='energy'&&/energy|energía|energia|basic energy|energía básica/.test(text))score+=24;
 const typeMap={
  Fire:/\b(fire|fuego|炎|불꽃)\b/i,Water:/\b(water|agua|水|물)\b/i,
  Grass:/\b(grass|planta|hierba|草|풀)\b/i,Lightning:/\b(lightning|eléctrico|electric|雷|번개)\b/i,
  Psychic:/\b(psychic|psíquico|psiquico|超|에스퍼)\b/i,Fighting:/\b(fighting|lucha|闘|격투)\b/i,
  Darkness:/\b(darkness|oscuridad|dark|悪|악)\b/i,Metal:/\b(metal|acero|鋼|강철)\b/i,
  Dragon:/\b(dragon|dragón|龍|드래곤)\b/i,Fairy:/\b(fairy|hada|妖|페어리)\b/i
 };
 const types=Array.isArray(card.types)?card.types:[];
 for(const type of types){const re=typeMap[type];if(re&&re.test(text)){score+=26;break}}
 const candidateWords=[...(card.attacks||[]).map(a=>a.name),...(card.abilities||[]).map(a=>a.name)].join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>3);
 const ocrWords=new Set(text.split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>3));
 const overlap=new Set(candidateWords.filter(w=>ocrWords.has(w))).size;
 score+=Math.min(24,overlap*8);
 return score;
}
async function lookup(name=value('name'),lang=$('language').value,number=value('number'),ocr=null){
 if((!name||name.length<2)&&!number){status('No he podido leer un nombre ni un número claros. Escríbelos manualmente y vuelve a buscar.');return}
 status('Buscando por nombre y número de colección…');
 let candidates=await searchCards(name,lang==='auto'?'auto':lang,number,ocr);
 // Carga detalles de un grupo corto para comparar tipo, elemento y nombres de ataques.
 const top=candidates.slice(0,18);
 const detailed=await Promise.all(top.map(async c=>{const d=await getCardDetails(c);return {...c,...d,__baseScore:c.__score||0}}));
 let photoHash=null;
 if(photo)photoHash=await imageHash(photo,false);
 const ranked=await Promise.all(detailed.map(async c=>{
  let visual=0;const url=imageUrl(c);
  if(photoHash&&url){const h=await imageHash(url,true);visual=Math.round(hashSimilarity(photoHash,h)*100)}
  const evidence=cardEvidenceScore(c,ocr);
  return {...c,__visual:visual,__score:c.__baseScore+evidence+visual*.85};
 }));
 matches=ranked.sort((a,b)=>b.__score-a.__score).slice(0,12);
 renderMatches();
 status(matches.length?'He encontrado '+matches.length+' candidatas, ordenadas por nombre, número, tipo, ataques y parecido visual. Comprueba la primera y las siguientes.':'No hay coincidencias suficientes. Corrige el nombre o prueba otra foto.');
}
$('matches').addEventListener('click',async e=>{const btn=e.target.closest('[data-index]');if(!btn)return;const card=matches[Number(btn.dataset.index)];btn.disabled=true;btn.textContent='Cargando…';try{const detail=await getCardDetails(card);fill(detailsToFields(detail));$('language').value=detail.__lang||$('language').value;previewPosition();status('Ficha completada desde el catálogo. Comprueba los campos antes de guardar.')}catch(e){status('No se pudieron cargar todos los detalles; puedes completar la ficha manualmente.')}finally{btn.disabled=false;btn.textContent='Usar esta carta'}});
function renderMatches(){$('matches').innerHTML=matches.length?matches.map((c,i)=>{const img=imageUrl(c);return '<article class="match">'+(img?'<img loading="lazy" src="'+safe(img)+'" alt="Imagen de '+safe(c.name)+'" onerror="this.style.display=&#39;none&#39;">':'')+'<strong>'+safe(c.name)+'</strong><small>Expansión: '+safe(c.set?.name||'Sin dato')+'<br>Número: '+safe(c.localId||'Sin dato')+'<br>Idioma: '+safe(c.__lang)+'<br>Similitud visual aprox.: '+(c.__visual?c.__visual+'%':'sin comparar')+'</small><button data-index="'+i+'">Usar esta carta</button></article>'}).join(''):'<p class="hint">No hay resultados todavía. Corrige el nombre o selecciona otro idioma.</p>'}
function compressPhoto(file){return new Promise(resolve=>{if(!file){resolve('');return}const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{const scale=Math.min(1,500/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(url);resolve(canvas.toDataURL('image/jpeg',.72))};img.onerror=()=>{URL.revokeObjectURL(url);resolve('')};img.src=url})}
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
 persist();const pos=card.position,page=Math.floor((pos-1)/9)+1,slot=((pos-1)%9)+1;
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
$('collection').addEventListener('click',e=>{const btn=e.target.closest('[data-remove]');if(!btn)return;const id=btn.dataset.remove;if(confirm('¿Quitar esta carta del álbum?')){collection=collection.filter(c=>String(c.id)!==String(id));persist();status('Carta quitada. Las posiciones se han recalculado.')}});
$('go').addEventListener('click',()=>{const p=Number(value('jump'));if(!Number.isInteger(p)||p<1||p>1080){status('Escribe una posición entre 1 y 1080.');return}const el=$('album').children[p-1];el.scrollIntoView({behavior:'smooth',block:'center'});el.classList.add('active');setTimeout(()=>el.classList.remove('active'),1800)});
$('export').addEventListener('click',()=>exportCollection(collection));
$('import').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;try{const imported=await importCollection(file);collection=imported.map(c=>({...c,stageOrder:c.stageOrder??stageNumber(c.stage)}));persist();status('Copia importada correctamente.')}catch(err){status('No se pudo importar: '+err.message)}e.target.value=''});
for(const id of ['name','family','variant','stage'])$(id).addEventListener('input',()=>{if(value('name'))previewPosition()});
$('name').addEventListener('keydown',e=>{if(e.key==='Enter')lookup()});
const lookupButton=document.createElement('button');lookupButton.className='secondary';lookupButton.textContent='Buscar por nombre';lookupButton.addEventListener('click',()=>lookup());$('name').parentElement.appendChild(lookupButton);
renderCollection();
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(console.warn);
