const CDN='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const LANGS={auto:'eng+spa',es:'spa',en:'eng',ja:'jpn',ko:'kor',fr:'fra',de:'deu',it:'ita',pt:'por','zh-cn':'chi_sim','zh-tw':'chi_tra',th:'tha',id:'ind'};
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
 const T=await loadTesseract(),key=language==='auto'?'auto':language;
 if(!workers.has(key)){
  const w=await T.createWorker(LANGS[key]||LANGS.es,1,{
   logger:m=>{if(m.status==='recognizing text'&&onProgress)onProgress(Math.round((m.progress||0)*100))}
  });
  workers.set(key,w);
 }
 return workers.get(key);
}
function crop(file,box,scale=2){
 return new Promise((resolve,reject)=>{
  const img=new Image(),url=URL.createObjectURL(file);
  img.onload=()=>{
   const x=Math.round(img.width*box[0]),y=Math.round(img.height*box[1]);
   const w=Math.max(1,Math.round(img.width*box[2])),h=Math.max(1,Math.round(img.height*box[3]));
   // Limita el tamaño de trabajo para evitar que las fotos de móvil de alta resolución ralenticen el OCR.
   const factor=Math.min(scale,1600/Math.max(w,h));
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
   ctx.drawImage(img,x,y,w,h,0,0,canvas.width,canvas.height);
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),d=pixels.data;
   for(let i=0;i<d.length;i+=4){
    const gray=.299*d[i]+.587*d[i+1]+.114*d[i+2];
    const value=gray>205?255:gray<105?0:Math.round((gray-105)*2.55);
    d[i]=d[i+1]=d[i+2]=value;
   }
   ctx.putImageData(pixels,0,0);URL.revokeObjectURL(url);resolve(canvas);
  };
  img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudo leer la imagen'))};
  img.src=url;
 });
}
function tidy(text){
 return String(text||'').replace(/[|]/g,'I').replace(/[\\t ]+/g,' ').replace(/\\n{3,}/g,'\\n\\n').trim();
}
function detectScript(text){
 if(/[\\uAC00-\\uD7AF]/.test(text))return 'ko';
 if(/[\\u3040-\\u30ff]/.test(text))return 'ja';
 if(/[\\u0E00-\\u0E7F]/.test(text))return 'th';
 if(/[\\u4E00-\\u9FFF]/.test(text))return 'zh-cn';
 return '';
}
export async function readCard(file,language,onProgress=()=>{}){
 const selected=language==='auto'?'auto':language;
 const worker=await workerFor(selected,onProgress);
 // Solo se leen las zonas necesarias: nombre, número de colección y texto de reglas.
 // Evita procesar la carta completa y repetir OCR sobre dos encabezados casi iguales.
 const zones={
  titleTight:[0,.025,1,.145],
  bottom:[0,.72,1,.275],
  text:[0,.25,1,.53]
 };
 const output={};
 for(const [key,box] of Object.entries(zones)){
  const source=await crop(file,box,2);
  const result=await worker.recognize(source);
  output[key]=tidy(result.data.text);
 }
 const all=output.titleTight+' '+output.bottom+' '+output.text;
 const script=detectScript(all);
 const detectedLanguage=script||selected;
 return {...output,detectedLanguage,languageWasGuessed:language==='auto'&&!script};
}
const NOISE=/^(pokemon|pok[eé]mon|basic|stage\\s*[123]|fase\\s*[123]|stufe\\s*[123]|hp\\s*\\d*|ps\\s*\\d*|weakness|resistance|retreat|debilidad|resistencia|retirada|illustrator|illus\\.?|no\\.?|n[ºo]\\.?|\\d+)$/i;
export function extractName(text){
 const lines=String(text||'').split(/\\n/).map(x=>x.replace(/[|]/g,'I').replace(/[^\\p{L}\\p{N}'’ .\\-:]/gu,' ').replace(/\\s+/g,' ').trim()).filter(Boolean);
 const ranked=lines.map((line,index)=>{
  const words=line.split(/\\s+/),letters=(line.match(/[\\p{L}]/gu)||[]).length,digits=(line.match(/\\d/g)||[]).length;
  let score=letters*2+Math.min(words.length,3)*2-digits*3;
  if(NOISE.test(line))score-=100;
  if(words.length>7)score-=20;
  if(/[.!?]/.test(line))score-=5;
  if(/\\b(attack|ability|damage|weakness|resistance|retreat|debilidad|resistencia|ataque|habilidad)\\b/i.test(line))score-=18;
  return {line,index,score};
 }).filter(x=>x.score>3).sort((a,b)=>b.score-a.score||a.index-b.index);
 return ranked[0]?.line||'';
}
export function extractNumber(text){
 const source=String(text||'').toUpperCase().replace(/[ＯО]/g,'0').replace(/[IL|]/g,'1');
 const patterns=[
  /\\b(\\d{1,4}\\s*\\/\\s*\\d{1,4})\\b/,
  /\\b((?:TG|SVP|SWSH|SM|XY|BW|DP|HGSS|PR|RC|GG|SV)\\s*\\d{1,4}[A-Z]?)\\b/,
  /\\b(\\d{1,4}[A-Z]?)\\s*\\/\\s*(\\d{1,4})\\b/
 ];
 for(const re of patterns){const m=source.match(re);if(m)return m[0].replace(/\\s/g,'')}
 return '';
}
