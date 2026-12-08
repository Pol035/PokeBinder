const CDN='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const LANGS={auto:'eng+spa',es:'spa','es-mx':'spa',en:'eng',ja:'jpn',ko:'kor',fr:'fra',de:'deu',it:'ita',pt:'por','pt-br':'por','zh-cn':'chi_sim','zh-tw':'chi_tra',th:'tha',id:'ind',nl:'nld',ru:'rus',pl:'pol'};
const SCRIPT_PROBE='jpn+kor+chi_sim+chi_tra+tha+rus';
let scriptPromise=null;
const workers=new Map();

async function loadTesseract(){
 if(window.Tesseract)return window.Tesseract;
 if(!scriptPromise)scriptPromise=new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=CDN;
  s.onload=()=>resolve(window.Tesseract);
  s.onerror=()=>reject(new Error('No se pudo cargar el lector OCR. Comprueba tu conexión.'));
  document.head.appendChild(s);
 });
 return scriptPromise;
}
async function workerFor(language,onProgress){
 const T=await loadTesseract(),key=language;
 if(!workers.has(key)){
  workers.set(key,T.createWorker(language,1,{
   logger:m=>{if(m.status==='recognizing text'&&onProgress)onProgress(Math.round((m.progress||0)*100))}
  }));
 }
 return workers.get(key);
}
function loadImage(file){
 return new Promise((resolve,reject)=>{
  const img=new Image(),url=URL.createObjectURL(file);
  img.onload=()=>{URL.revokeObjectURL(url);resolve(img)};
  img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudo abrir la fotografía'))};
  img.src=url;
 });
}
function makeCrop(img,box,maxSide=1800){
 const x=Math.round(img.width*box[0]),y=Math.round(img.height*box[1]);
 const w=Math.max(1,Math.round(img.width*box[2])),h=Math.max(1,Math.round(img.height*box[3]));
 const scale=Math.min(3,maxSide/Math.max(w,h));
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(img,x,y,w,h,0,0,canvas.width,canvas.height);
 return canvas;
}
function enhance(source,mode='contrast'){
 const canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0);
 const frame=ctx.getImageData(0,0,canvas.width,canvas.height),d=frame.data;
 const hist=new Uint32Array(256);
 for(let i=0;i<d.length;i+=4){const g=Math.round(.299*d[i]+.587*d[i+1]+.114*d[i+2]);hist[g]++}
 const total=d.length/4,loTarget=total*.025,hiTarget=total*.975;let sum=0,lo=0,hi=255;
 for(let i=0;i<256;i++){sum+=hist[i];if(sum>=loTarget){lo=i;break}}
 sum=0;for(let i=0;i<256;i++){sum+=hist[i];if(sum>=hiTarget){hi=i;break}}
 const span=Math.max(32,hi-lo);
 const gray=new Uint8Array(total);
 for(let p=0,j=0;p<d.length;p+=4,j++){
  let g=Math.max(0,Math.min(255,Math.round((.299*d[p]+.587*d[p+1]+.114*d[p+2]-lo)*255/span)));
  gray[j]=g;
 }
 if(mode==='adaptive'){
  const w=canvas.width,h=canvas.height,integral=new Uint32Array((w+1)*(h+1));
  for(let y=1;y<=h;y++){
   let row=0;for(let x=1;x<=w;x++){row+=gray[(y-1)*w+x-1];integral[y*(w+1)+x]=integral[(y-1)*(w+1)+x]+row}
  }
  const radius=Math.max(8,Math.round(Math.min(w,h)*.035));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const x1=Math.max(0,x-radius),y1=Math.max(0,y-radius),x2=Math.min(w-1,x+radius),y2=Math.min(h-1,y+radius);
   const A=integral[y1*(w+1)+x1],B=integral[y1*(w+1)+x2+1],C=integral[(y2+1)*(w+1)+x1],D=integral[(y2+1)*(w+1)+x2+1];
   const mean=(D-B-C+A)/((x2-x1+1)*(y2-y1+1));
   const v=gray[y*w+x]<(mean-9)?0:255,j=(y*w+x)*4;
   d[j]=d[j+1]=d[j+2]=v;d[j+3]=255;
  }
 }else{
  for(let j=0,p=0;j<gray.length;j++,p+=4){
   const g=gray[j];d[p]=d[p+1]=d[p+2]=Math.max(0,Math.min(255,Math.round((g-128)*1.22+128)));d[p+3]=255;
  }
 }
 ctx.putImageData(frame,0,0);return canvas;
}
function tidy(text){return String(text||'').replace(/[|]/g,'I').replace(/[\t ]+/g,' ').replace(/\n{3,}/g,'\n\n').trim()}
function detectScript(text){
 if(/[\uAC00-\uD7AF]/.test(text))return 'ko';
 if(/[\u0400-\u04FF]/.test(text))return 'ru';
 if(/[\u3040-\u30ff]/.test(text))return 'ja';
 if(/[\u0E00-\u0E7F]/.test(text))return 'th';
 if(/[\u3400-\u4DBF\u4E00-\u9FFF]/.test(text))return 'zh-cn';
 return '';
}
async function recognizeVariants(worker,canvas,onProgress){
 const variants=[enhance(canvas,'contrast'),enhance(canvas,'adaptive')];
 const results=[];
 for(let i=0;i<variants.length;i++){
  const result=await worker.recognize(variants[i]);
  results.push({text:tidy(result.data.text),confidence:Number(result.data.confidence)||0});
  if(onProgress)onProgress(Math.min(96,Math.round((i+1)/variants.length*100)));
 }
 return results.sort((a,b)=>b.confidence-a.confidence);
}
async function autoLanguage(img,onProgress){
 const header=makeCrop(img,[.04,.025,.92,.19],1500);
 // Primero prueba español/inglés, que es el caso habitual y el más rápido.
 const latinWorker=await workerFor('eng+spa',onProgress);
 const latinResult=await latinWorker.recognize(enhance(header,'contrast'));
 const latinText=tidy(latinResult.data.text);
 const latinLetters=(latinText.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g)||[]).length;
 if(latinLetters>=3&&(Number(latinResult.data.confidence)||0)>=32)return {language:'auto',headerText:latinText};
 // Solo descarga el reconocedor multiescritura cuando el encabezado no parece latino.
 const scriptWorker=await workerFor(SCRIPT_PROBE,onProgress);
 const scriptResult=await scriptWorker.recognize(enhance(header,'contrast'));
 const text=tidy(scriptResult.data.text),script=detectScript(text);
 return {language:script||'auto',headerText:text||latinText};
}
function bestTitleLine(text){
 const rawLines=String(text||'').split(/\n/).map(x=>x.replace(/[|]/g,'I').replace(/\b(?:HP|PS)\s*\d{1,3}\b/ig,' ').replace(/\b\d{1,3}\s*(?:HP|PS)\b/ig,' ').replace(/\s+\d{2,3}$/,' ').replace(/^(?:basic|básico|basico|stage\s*[12]|fase\s*[12])\s+/i,'').replace(/\s+/g,' ').trim()).filter(Boolean);
 const noise=/^(pokemon|pok[eé]mon|basic|stage\s*[123]|fase\s*[123]|stufe\s*[123]|hp|ps|weakness|resistance|retreat|debilidad|resistencia|retirada|illustrator|illus\.?|no\.?|n[ºo]\.?|\d+)$/i;
 return rawLines.map((line,index)=>{
  const letters=(line.match(/[\p{L}]/gu)||[]).length,digits=(line.match(/\d/g)||[]).length,words=line.split(/\s+/);
  const alphaRatio=letters/Math.max(1,line.length);
  let score=letters*4-Math.min(digits,5)*10+Math.min(words.length,3)*2-index*1.5;
  if(noise.test(line))score-=100;
  if(words.length>5)score-=35;
  if(alphaRatio<.42)score-=35;
  if(/\b(attack|ability|damage|weakness|resistance|retreat|debilidad|resistencia|ataque|habilidad|stage|basic)\b/i.test(line))score-=30;
  if(/^[^\p{L}]*$/u.test(line))score-=100;
  return {line,score,letters,alphaRatio};
 }).filter(x=>x.letters>=3&&x.alphaRatio>=.38&&x.score>5).sort((a,b)=>b.score-a.score)[0]?.line||'';
}
function cleanOCR(text){return tidy(text).split('\n').filter(line=>{
 const letters=(line.match(/[\p{L}]/gu)||[]).length;
 return letters>=2;
 }).join('\n');}
function largestTextLine(results){
 const ignored=/^(?:basic|b[aá]sico|stage\\s*[123]|fase\\s*[123]|hp|ps|pokemon|pok[eé]mon|weakness|resistance|retreat|debilidad|resistencia|retirada|attack|ataque|ability|habilidad|\\d+)$/i;
 const candidates=(results||[]).flatMap(r=>(r.lines||[]).map(line=>{
  const text=String(line.text||'').replace(/\\s+/g,' ').trim();
  const letters=(text.match(/[\\p{L}]/gu)||[]).length;
  const digits=(text.match(/\\d/g)||[]).length;
  if(letters<3||ignored.test(text)||digits>letters||text.length>65)return null;
  return {text,height:Number(line.height)||0,letters};
 }).filter(Boolean));
 const unique=new Map();
 for(const item of candidates){const key=item.text.toLocaleLowerCase();if(!unique.has(key)||unique.get(key).height<item.height)unique.set(key,item)}
 return [...unique.values()].sort((a,b)=>b.height-a.height);
}
function bestOCRText(results){
 return (results||[]).map(r=>r.text||'').sort((a,b)=>{
  const quality=t=>{const letters=(t.match(/[\p{L}]/gu)||[]).length,words=(t.match(/[\p{L}]{3,}/gu)||[]).length;return words*5+letters*.15};
  return quality(b)-quality(a);
 })[0]||'';
}
async function recognizeCrop(worker,canvas,psm,onProgress){
 await worker.setParameters({tessedit_pageseg_mode:String(psm),preserve_interword_spaces:'1'});
 const variants=[enhance(canvas,'contrast'),enhance(canvas,'adaptive')],results=[];
 for(let i=0;i<variants.length;i++){
  const result=await worker.recognize(variants[i]);
  const lines=(result.data.lines||[]).map(line=>({text:tidy(line.text),height:Math.max(0,(line.bbox?.y1||0)-(line.bbox?.y0||0))/Math.max(1,canvas.height)})).filter(line=>line.text&&line.height>0);
  results.push({text:cleanOCR(result.data.text),confidence:Number(result.data.confidence)||0,lines});
  if(onProgress)onProgress(Math.min(96,Math.round((i+1)/variants.length*100)));
 }
 return results;
}

export async function readCard(file,language,onProgress=()=>{}){
 const img=await loadImage(file);
 let selected=language==='auto'?'auto':language,probe=null;
 if(selected==='auto'){onProgress(2);probe=await autoLanguage(img,onProgress);selected=probe.language}
 const worker=await workerFor(LANGS[selected]||LANGS.auto,onProgress);
 // Se prueban varios encuadres/modos solo en las zonas donde realmente están los datos.
 const titleCanvas=makeCrop(img,[.025,.018,.95,.225],1800);
 const titleResults=await recognizeCrop(worker,titleCanvas,7,onProgress);
 const titleWide=await recognizeCrop(worker,titleCanvas,6,onProgress);
 const titleAlternatives=[...titleResults,...titleWide].map(x=>x.text).filter(Boolean);
 const titleTight=bestOCRText(titleAlternatives.map(text=>({text})));
 const nameCandidate=bestTitleLine(titleAlternatives.join('\n'));
 // El texto central/inferior se lee por separado para reconocer ataques y tipo, nunca como nombre.
 const bodyCanvas=makeCrop(img,[.045,.22,.91,.60],1800);
 const bodyResults=await recognizeCrop(worker,bodyCanvas,6,onProgress);
 const bodyText=bestOCRText(bodyResults);
 // La altura real de cada línea OCR decide los dos textos principales:
 // la línea más alta es el nombre y la siguiente línea grande del cuerpo es el ataque.
 const titleLines=largestTextLine([...titleResults,...titleWide]);
 const bodyLines=largestTextLine(bodyResults);
 // El nombre se elige solo en la franja superior; el ataque se busca en el cuerpo.
 // Las alturas se normalizan por el alto de cada recorte para poder compararlas.
 const largestName=titleLines[0]?.text||nameCandidate;
 const secondLargestAttack=bodyLines[0]?.text||'';

 const numberCanvas=makeCrop(img,[.02,.82,.96,.17],1600);
 const numberResults=await recognizeCrop(worker,numberCanvas,6,onProgress);
 const bottom=bestOCRText(numberResults);
 const detectedLanguage=selected==='auto'?'es':selected;
 const full=[nameCandidate,titleTight,bodyText,bottom].filter(Boolean).join('\n');
 return {
  nameCandidate,titleTight,titleAlternatives,largestName,secondLargestAttack,bodyText,bottom,text:bodyText,full,
  detectedLanguage,languageWasGuessed:language==='auto'&&selected==='auto',
  scriptDetected:language==='auto'&&selected!=='auto',
  confidence:Math.max(0,...titleResults.concat(titleWide).map(x=>x.confidence||0))
 };
}
export function extractName(text){return bestTitleLine(text)}
export function extractNumber(text){
 const source=String(text||'').toUpperCase().replace(/[ＯО]/g,'0').replace(/[IL|]/g,'1').replace(/S(?=\d)/g,'5');
 const patterns=[/\b((?:TG|SVP|SWSH|SM|XY|BW|DP|HGSS|PR|RC|GG|SV)\s*\d{1,4}[A-Z]?)\b/,/\b(\d{1,4}\s*\/\s*\d{1,4})\b/,/\b(\d{1,4}[A-Z]?)\s*\/\s*(\d{1,4})\b/];
 for(const re of patterns){const m=source.match(re);if(m)return m[0].replace(/\s/g,'')}
 return '';
}
