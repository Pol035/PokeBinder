const CDN='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const LANGS={auto:'eng+spa',es:'spa',en:'eng',ja:'jpn',ko:'kor',fr:'fra',de:'deu',it:'ita',pt:'por','zh-cn':'chi_sim','zh-tw':'chi_tra',th:'tha',id:'ind'};
let scriptPromise=null,workers=new Map();
async function loadTesseract(){if(window.Tesseract)return window.Tesseract;if(!scriptPromise)scriptPromise=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=CDN;s.onload=()=>resolve(window.Tesseract);s.onerror=()=>reject(new Error('No se pudo cargar el lector OCR. Comprueba tu conexión.'));document.head.appendChild(s)});return scriptPromise}
async function workerFor(language,onProgress){const T=await loadTesseract();if(!workers.has(language)){const w=await T.createWorker(LANGS[language]||LANGS.es,1,{logger:m=>{if(m.status==='recognizing text'&&onProgress)onProgress(Math.round((m.progress||0)*100))}});workers.set(language,w)}return workers.get(language)}
function crop(file,box){return new Promise((resolve,reject)=>{const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{const canvas=document.createElement('canvas'),x=Math.round(img.width*box[0]),y=Math.round(img.height*box[1]),w=Math.round(img.width*box[2]),h=Math.round(img.height*box[3]);canvas.width=Math.max(1,w);canvas.height=Math.max(1,h);const ctx=canvas.getContext('2d');ctx.drawImage(img,x,y,w,h,0,0,w,h);URL.revokeObjectURL(url);resolve(canvas)};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('No se pudo leer la imagen'))};img.src=url})}
function tidy(text){return String(text||'').replace(/[|]/g,'I').replace(/[ \\t]+/g,' ').replace(/\\n{3,}/g,'\\n\\n').trim()}
function detectScript(text){if(/[\uAC00-\uD7AF]/.test(text))return 'ko';if(/[\u3040-\u30ff]/.test(text))return 'ja';if(/[\u0E00-\u0E7F]/.test(text))return 'th';if(/[\u4E00-\u9FFF]/.test(text))return 'zh-cn';return ''}
export async function readCard(file,language,onProgress=()=>{}){
 const selected=language==='auto'?'auto':language;
 const worker=await workerFor(selected,onProgress);
 // Leer imagen completa y regiones con el mismo worker: evita cargar el modelo varias veces.
 const zones={full:[0,0,1,1],title:[0,0,1,.25],bottom:[0,.76,1,.24],text:[0,.28,1,.52]};
 const output={};
 for(const [key,box] of Object.entries(zones)){
  const source=key==='full'?file:await crop(file,box);
  const result=await worker.recognize(source);
  output[key]=tidy(result.data.text);
 }
 const script=detectScript(output.full+' '+output.title);
 return { ...output,detectedLanguage:script||selected,languageWasGuessed:language==='auto'&&!script };
}
export function extractNumber(text){const m=String(text||'').match(/\b(\d{1,4}\s*\/\s*\d{1,4}|TG\d{1,2}|SVP\s*\d{1,3}|SWSH\s*\d{1,3})\b/i);return m?m[0].replace(/\s/g,''):''}
export function extractName(text){return String(text||'').split(/\n/).map(x=>x.trim()).filter(x=>x.length>1).sort((a,b)=>b.length-a.length)[0]||''}
