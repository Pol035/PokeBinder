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
 // Marco 68% del ancho, proporción 63:88, centrado al 46% de la vista.
 const x0=26,x1=134,y0=22,y1=174,checks=[[],[],[],[]];
 for(let i=0;i<24;i++){
  const t=(i+1)/25,x=Math.round(x0+(x1-x0)*t),y=Math.round(y0+(y1-y0)*t);
  checks[0].push(Math.abs(luminance(data,x,y0-5,160)-luminance(data,x,y0+5,160)));
  checks[1].push(Math.abs(luminance(data,x,y1-5,160)-luminance(data,x,y1+5,160)));
  checks[2].push(Math.abs(luminance(data,x0-5,y,160)-luminance(data,x0+5,y,160)));
  checks[3].push(Math.abs(luminance(data,x1-5,y,160)-luminance(data,x1+5,y,160)));
 }
 // Umbral más permisivo: basta con detectar dos lados con contraste moderado.
 const edges=checks.map(arr=>arr.filter(v=>v>10).length/arr.length);
 cameraReady=edges.filter(v=>v>.28).length>=2;
 $('cameraGuide').classList.toggle('ready',cameraReady);
 $('capture').disabled=!cameraReady;
 $('cameraStatus').textContent=cameraReady?'¡La carta está suficientemente encuadrada! Ya puedes hacer la foto.':'Acerca y centra la carta dentro del marco. No hace falta un encuadre perfecto.';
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
 // Recorte con margen extra para que pequeñas desviaciones no corten los bordes de la carta.
 const rx=.11,ry=.05,rw=.78,rh=.82;
 const cropX=sx+sw*rx,cropY=sy+sh*ry,cropW=sw*rw,cropH=sh*rh;
 canvas.width=900;canvas.height=Math.round(900*cropH/cropW);
 ctx.drawImage(video,cropX,cropY,cropW,cropH,0,0,canvas.width,canvas.height);
 canvas.toBlob(blob=>{if(blob){usePhoto(new File([blob],'pokebinder-capture.jpg',{type:'image/jpeg'}));stopCamera()}},'image/jpeg',.94);
});
$('recognize').addEventListener('click',async()=>{if(!photo)return;$('recognize').disabled=true;try{status('Preparando el lector…');const lang=$('language').value;const ocr=await readCard(photo,lang,p=>status('Leyendo la carta… '+p+'%'));const name=extractName(ocr.titleTight)||extractName(ocr.title)||extractName(ocr.full);const number=extractNumber(ocr.bottom+' '+ocr.full);$('name').value=name;$('number').value=number;$('effect').value=ocr.text||'';$('languageCode').value=ocr.languageWasGuessed?'':(ocr.detectedLanguage||'');if(name)previewPosition();status('Lectura terminada. Buscando coincidencias…');await lookup(name,ocr.languageWasGuessed?'auto':ocr.detectedLanguage,number);if(ocr.languageWasGuessed)status('No se detectó un alfabeto asiático: se usó español/inglés. Comprueba el texto.');else status('Idioma detectado automáticamente: '+({ja:'japonés',ko:'coreano',th:'tailandés','zh-cn':'chino'}[ocr.detectedLanguage]||ocr.detectedLanguage)+'. Comprueba los resultados y elige la imagen correcta.')}catch(e){status('No se pudo analizar: '+e.message)}finally{$('recognize').disabled=false}});
async function lookup(name=value('name'),lang=$('language').value,number=value('number')){
 if((!name||name.length<2)&&!number){status('No he podido leer un nombre ni un número claros. Escríbelos manualmente y vuelve a buscar.');return}
 status('Buscando en el catálogo Pokémon por nombre y número…');matches=await searchCards(name,lang==='auto'?'auto':lang,number);renderMatches();
 status(matches.length?'He encontrado '+matches.length+' posibles coincidencias. Elige mirando la imagen, expansión y número.':'No hay una coincidencia fiable. Corrige el nombre o prueba otro idioma.');
}
$('matches').addEventListener('click',async e=>{const btn=e.target.closest('[data-index]');if(!btn)return;const card=matches[Number(btn.dataset.index)];btn.disabled=true;btn.textContent='Cargando…';try{const detail=await getCardDetails(card);fill(detailsToFields(detail));$('language').value=detail.__lang||$('language').value;previewPosition();status('Ficha completada desde el catálogo. Comprueba los campos antes de guardar.')}catch(e){status('No se pudieron cargar todos los detalles; puedes completar la ficha manualmente.')}finally{btn.disabled=false;btn.textContent='Usar esta carta'}});
function renderMatches(){$('matches').innerHTML=matches.length?matches.map((c,i)=>{const img=c.image?(c.image.endsWith('/high')?c.image+'.webp':c.image+'/high.webp'):'';return '<article class="match">'+(img?'<img loading="lazy" src="'+safe(img)+'" alt="Imagen de '+safe(c.name)+'" onerror="this.style.display=\'none\'">':'')+'<strong>'+safe(c.name)+'</strong><small>Expansión: '+safe(c.set?.name||'Sin dato')+'<br>Número: '+safe(c.localId||'Sin dato')+'<br>Idioma: '+safe(c.__lang)+'</small><button data-index="'+i+'">Usar esta carta</button></article>'}).join(''):'<p class="hint">No hay resultados todavía. Corrige el nombre o selecciona otro idioma.</p>'}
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
