const CDN='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const LANGS={auto:'eng+spa',es:'spa',en:'eng',ja:'jpn',ko:'kor',fr:'fra',de:'deu',it:'ita',pt:'por','pt-br':'por','zh-cn':'chi_sim','zh-tw':'chi_tra',th:'tha',id:'ind'};
const SCRIPT_PROBE='jpn+kor+chi_sim+chi_tra+tha';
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
  const promise=T.createWorker(language,1,{
   logger:m=>{if(m.status==='recognizing text'&&onProgress)onProgress(Math.round((m.progress||0)*100))}
  });
  workers.set(key,promise);
 }
 return workers.get(key);
}
function crop(file,box,scale=2){
 return new Promise((resolve,reject)=>{
  const img=new Image(),url=URL.createObjectURL(file);
  img.onload=()=>{
   const x=Math.round(img.width*box[0]),y=Math.round(img.height*box[1]);
   const w=Math.max(1,Math.round(img.width*box[2])),h=Math.max(1,Math.round(img.height*box[3]));
   const factor=Math.min(scale,1600/Math.max(w,h));
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
   ctx.drawImage(img,x,y,w,h,0,0,canvas.width,canvas.height);
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),d=pixels.data;
   for(let i=0;i<d.length;i+=4){
    const gray=.299*d[i]+.587*d[i+1]+.114*d[i+2];
    const value=gray>215?255:gray<95?0:Math.round((gray-95)*2.125);
    d[i]=d[i+1]=d[i+2]=value;
   }
   ctx.putImageData(pixels,0,0);URL.revokeObjectURL(url);resolve(canvas);
  };
  img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudo leer la imagen'))};
  img.src=url;
 });
}
function tidy(text){return String(text||'').replace(/[|]/g,'I').replace(/[\t ]+/g,' ').replace(/\n{3,}/g,'\n\n').trim()}
function detectScript(text){
 if(/[\uAC00-\uD7AF]/.test(text))return 'ko';
 if(/[\u3040-\u30ff]/.test(text))return 'ja';
 if(/[\u0E00-\u0E7F]/.test(text))return 'th';
 if(/[\u3400-\u4DBF\u4E00-\u9FFF]/.test(text))return 'zh-cn';
 return '';
}
async function autoLanguage(file,onProgress){
 // Un único pase multiescritura sobre el nombre detecta Hangul, kana y otros alfabetos asiáticos.
 // Si no aparece ninguno, usamos el OCR latino habitual sin ralentizar tres zonas innecesariamente.
 const header=await crop(file,[0,.015,1,.20],2);
 const worker=await workerFor(SCRIPT_PROBE,onProgress);
 const result=await worker.recognize(header);
 const text=tidy(result.data.text),script=detectScript(text);
 if(script)return {language:script,headerText:text,scriptProbe:true};
 return {language:'auto',headerText:'',scriptProbe:true};
}
export async function readCard(file,language,onProgress=()=>{}){
 let selected=language==='auto'?'auto':language,probe=null;
 if(selected==='auto'){
  onProgress(3);
  probe=await autoLanguage(file,onProgress);
  selected=probe.language;
 }
 const worker=await workerFor(LANGS[selected]||LANGS.auto,onProgress);
 const zones={titleTight:[0,.025,1,.145],bottom:[0,.72,1,.275],text:[0,.25,1,.53]};
 const output={};
 for(const [key,box] of Object.entries(zones)){
  if(key==='titleTight'&&probe?.headerText){output[key]=probe.headerText;continue}
  const source=await crop(file,box,2);
  const result=await worker.recognize(source);
  output[key]=tidy(result.data.text);
 }
 // Segundo OCR sobre la franja del nombre, aislando "Básico", PS y el fondo de la ilustración.
 // Esto evita que el texto de otras zonas contamine el nombre de la carta.
 const nameSource=await crop(file,[.18,.025,.60,.12],3);
 const nameResult=await worker.recognize(nameSource);
 output.nameCandidate=tidy(nameResult.data.text);
 const all=output.nameCandidate+' '+output.titleTight+' '+output.bottom+' '+output.text;
 const detectedLanguage=selected==='auto'?'es':selected;
 return {...output,full:all,detectedLanguage,languageWasGuessed:language==='auto'&&selected==='auto',scriptDetected:language==='auto'&&selected!=='auto'};
}
const NOISE=/^(pokemon|pok[eé]mon|basic|stage\s*[123]|fase\s*[123]|stufe\s*[123]|hp\s*\d*|ps\s*\d*|weakness|resistance|retreat|debilidad|resistencia|retirada|illustrator|illus\.?|no\.?|n[ºo]\.?|\d+)$/i;
export function extractName(text){
 const lines=String(text||'').split(/\n/).map(x=>x.replace(/[|]/g,'I').replace(/[^\p{L}\p{N}'’ .\-:]/gu,' ').replace(/\s+/g,' ').trim()).filter(Boolean);
 const ranked=lines.map((line,index)=>{
  const words=line.split(/\s+/),letters=(line.match(/[\p{L}]/gu)||[]).length,digits=(line.match(/\d/g)||[]).length;
  let score=letters*2+Math.min(words.length,3)*2-digits*3;
  if(NOISE.test(line))score-=100;
  if(words.length>7)score-=20;
  if(/[.!?]/.test(line))score-=5;
  if(/\b(attack|ability|damage|weakness|resistance|retreat|debilidad|resistencia|ataque|habilidad)\b/i.test(line))score-=18;
  return {line,index,score};
 }).filter(x=>x.score>3).sort((a,b)=>b.score-a.score||a.index-b.index);
 return ranked[0]?.line||'';
}
export function extractNumber(text){
 const source=String(text||'').toUpperCase().replace(/[ＯО]/g,'0').replace(/[IL|]/g,'1');
 const patterns=[/\b(\d{1,4}\s*\/\s*\d{1,4})\b/,/\b((?:TG|SVP|SWSH|SM|XY|BW|DP|HGSS|PR|RC|GG|SV)\s*\d{1,4}[A-Z]?)\b/,/\b(\d{1,4}[A-Z]?)\s*\/\s*(\d{1,4})\b/];
 for(const re of patterns){const m=source.match(re);if(m)return m[0].replace(/\s/g,'')}
 return '';
}
