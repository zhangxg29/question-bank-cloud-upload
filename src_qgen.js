/* ===================== 资料生题：分析文件资料生成题库 ===================== */
/* 从 Word / Excel / PDF / TXT 资料中抽取知识点，自动生成 判断/填空/单选/简答 题 */
let QG = { files: [], texts: [], items: [], fresh: [], busy: false };

/* 题目数量上限：∞ 最大化用大常量表示（位运算会把 Infinity 转 0，故不用 Infinity） */
const QG_MAX = 100000;
function qgCap(v){ return (v==null || v===Infinity || v<0) ? QG_MAX : (v|0); }
function qgCapTxt(n){ return n>=QG_MAX ? '' : (' / ' + n); }

/* ---------------- 1. 文本提取 ---------------- */
async function qgExtract(file, onProgress, opts){
  const name = file.name.toLowerCase();
  const buf = await file.arrayBuffer();
  if(/\.(txt|csv|md)$/.test(name)){
    let s = new TextDecoder('utf-8', {fatal:false}).decode(buf);
    const bad = (s.match(/\uFFFD/g) || []).length;
    if(bad > s.length * 0.01){
      try { s = new TextDecoder('gbk').decode(buf); } catch(e){}
    }
    return s;
  }
  if(/\.docx$/.test(name)){
    const paras = await parseDocx(buf);
    return paras.map(r=>r.map(x=>x.t).join('')).join('\n');
  }
  if(/\.xlsx$/.test(name)) return await qgXlsxText(buf);
  if(/\.pdf$/.test(name)) return await qgPdfText(buf, onProgress, opts);
  if(/\.(doc|xls)$/.test(name)) throw new Error('旧版 .doc/.xls 浏览器解不了，请用 WPS/Office 另存为 .docx/.xlsx');
  throw new Error('不支持的文件类型：'+file.name);
}

/* xlsx：解 zip 里的 sharedStrings + 各 sheet，按行拼文本 */
/* 按需加载解析引擎（线上版瘦身不内联 PDF/Zip，离线单文件已内联时自动跳过下载） */
window.__wkScriptPromises = window.__wkScriptPromises || {};
function wkLoadScriptOnce(src){
  if(window.__wkScriptPromises[src]) return window.__wkScriptPromises[src];
  window.__wkScriptPromises[src] = new Promise(function(resolve, reject){
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = function(){ resolve(true); };
    s.onerror = function(){ reject(new Error('组件加载失败，请检查网络后重试')); };
    (document.head || document.body).appendChild(s);
  });
  return window.__wkScriptPromises[src];
}
async function ensureJsZip(){
  if(typeof JSZip !== 'undefined') return;
  await wkLoadScriptOnce('assets/jszip.min.js');
}
async function ensurePdfEngine(){
  if(typeof pdfjsLib === 'undefined'){
    await wkLoadScriptOnce('assets/pdf.min.js');
  }
  if(!QG_PDF_READY){
    var el = document.getElementById('pdfWorkerCode');
    if(!el || !(el.textContent || '').trim()){
      var r = await fetch('assets/pdf.worker.min.js');
      if(!r.ok) throw new Error('PDF 引擎下载失败，请稍后重试');
      var code = await r.text();
      if(!el){
        el = document.createElement('script');
        el.id = 'pdfWorkerCode';
        el.type = 'text/plain';
        (document.head || document.body).appendChild(el);
      }
      el.textContent = code;
    }
    qgInitPdfWorker();
  }
}
window.ensureJsZip = ensureJsZip;
window.ensurePdfEngine = ensurePdfEngine;

async function qgXlsxText(buf){
await ensureJsZip();
const zip = await JSZip.loadAsync(buf);
  let shared = [];
  const ss = zip.file('xl/sharedStrings.xml');
  if(ss){
    const xml = await ss.async('string');
    const sis = xml.match(/<si\b[\s\S]*?<\/si>/g) || [];
    shared = sis.map(si=>{
      const ts = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
      return ts.map(t=>decodeXml(t.replace(/<[^>]+>/g,''))).join('');
    });
  }
  const sheets = Object.keys(zip.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort();
  const lines = [];
  for(const fn of sheets){
    const xml = await zip.file(fn).async('string');
    const rows = xml.match(/<row\b[\s\S]*?<\/row>/g) || [];
    for(const r of rows){
      const cells = r.match(/<c\b[\s\S]*?(?:<\/c>|\/>)/g) || [];
      const vals = [];
      for(const c of cells){
        const tv = /t="(\w+)"/.exec(c);
        const inline = /<is\b[\s\S]*?<\/is>/.exec(c);
        if(inline){
          const t = (inline[0].match(/<t\b[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '';
          vals.push(decodeXml(t));
          continue;
        }
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c);
        if(!v) continue;
        let val = decodeXml(v[1]);
        if(tv && tv[1]==='s') val = shared[+val] || '';
        if(tv && tv[1]==='b') val = val==='1' ? '是' : '否';
        vals.push(val);
      }
      const line = vals.filter(x=>x!=='').join(' ').trim();
      if(line) lines.push(line);
    }
  }
  return lines.join('\n');
}

/* pdf：pdf.js 逐页取文本层，按 y 坐标分行 */
let QG_PDF_READY = false;
function qgInitPdfWorker(){
  if(QG_PDF_READY) return;
  const el = document.getElementById('pdfWorkerCode');
  const code = el ? el.textContent : '';
  if(!code) throw new Error('PDF 引擎未加载');
  const url = URL.createObjectURL(new Blob([code], {type:'text/javascript'}));
  pdfjsLib.GlobalWorkerOptions.workerSrc = url;
  QG_PDF_READY = true;
}
/* ---------------- OCR 引擎（扫描件兜底，按需加载，不内联进主文件） ---------------- */
const QG_OCR_CDN = 'https://cdn.jsdelivr.net/gh/zhangxg29/question-bank-cloud-upload@main/ocr-assets/';
let QG_OCR = null, QG_OCR_BASE = '';

function qgLoadScript(src){
  return new Promise((res,rej)=>{
    const s = document.createElement('script');
    s.src = src; s.onload = res;
    s.onerror = ()=>rej(new Error('OCR 组件加载失败：'+src));
    document.head.appendChild(s);
  });
}
/* 探测 OCR 资源路径：优先同目录 ocr-assets，再回退在线 CDN */
async function qgResolveOcrBase(){
  if(QG_OCR_BASE) return QG_OCR_BASE;
  const here = location.href.replace(/[#?].*$/,'').replace(/[^/]*$/,'');
  const list = [here+'ocr-assets/', QG_OCR_CDN];
  for(const b of list){
    try{
      const r = await fetch(b+'ppocr_keys_v1.txt');
      if(r.ok){ QG_OCR_BASE = b; return b; }
    }catch(e){}
  }
  throw new Error('未找到 OCR 引擎资源（本地 ocr-assets 与在线 CDN 均不可用），请联网后重试');
}
async function qgEnsureOcr(onProgress){
  if(QG_OCR) return QG_OCR;
  const base = await qgResolveOcrBase();
  onProgress && onProgress('加载 OCR 引擎组件…');
  if(!window.ort) await qgLoadScript(base+'ort.min.js');
  await qgLoadScript(base+'esearch-ocr.umd.cjs');
  const ort = window.ort;
  ort.env.wasm.wasmPaths = base;
  const threads = (typeof self!=='undefined' && self.crossOriginIsolated)
    ? Math.min(4, navigator.hardwareConcurrency||4) : 1;
  ort.env.wasm.numThreads = threads;
  onProgress && onProgress('加载 OCR 识别模型…');
  const OCR = window['esearch-ocr'];
  const dic = await (await fetch(base+'ppocr_keys_v1.txt')).text();
  await OCR.init({
    ort,
    detPath: base+'ppocr_det.onnx',
    recPath: base+'ppocr_rec.onnx',
    dic,
    ortOption: { numThreads: threads }
  });
  QG_OCR = OCR;
  return OCR;
}
/* 从 OCR 结果按阅读顺序提取每行文字 */
function qgOcrLines(res){
  return (res.src||[]).map(s=>{
    if(typeof s.text==='string') return s.text;
    if(Array.isArray(s.text)) return s.text.map(x=>(x&&x.t)||'').join('');
    return '';
  }).filter(Boolean);
}

async function qgPdfText(buf, onProgress, opts){
await ensurePdfEngine();
  const doc = await pdfjsLib.getDocument({data:new Uint8Array(buf), useSystemFonts:true}).promise;
  const np = doc.numPages;
  const out = [];
  for(let i=1;i<=np;i++){
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    let lastY = null, line = '';
    tc.items.forEach(it=>{
      const y = it.transform ? it.transform[5] : 0;
      if(lastY===null) lastY = y;
      if(Math.abs(y-lastY) > 4){
        if(line.trim()) out.push(line.trim());
        line = ''; lastY = y;
      }
      line += it.str;
    });
    if(line.trim()) out.push(line.trim());
  }
  const chars = out.join('').replace(/\s/g,'').length;
  const isScan = np >= 3 && chars/np < 15;
  // 有文字层：直接返回；quick 预分类模式也不触发 OCR
  if(!isScan || (opts && opts.quick)){ try{doc.destroy();}catch(e){} return out.join('\n'); }

  // 扫描件：逐页渲染成图片，调 OCR 识别
  onProgress && onProgress('检测到扫描件（无文字层），启动 OCR，共 ' + np + ' 页…');
  const OCR = await qgEnsureOcr(onProgress);
  const ocrOut = [];
  for(let i=1;i<=np;i++){
    const page = await doc.getPage(i);
    const viewport = page.getViewport({scale:2.0});
    const cv = document.createElement('canvas');
    cv.width = viewport.width; cv.height = viewport.height;
    await page.render({canvasContext:cv.getContext('2d'), viewport}).promise;
    const res = await OCR.ocr(cv);
    ocrOut.push(qgOcrLines(res).join('\n'));
    onProgress && onProgress('OCR 识别进度 ' + i + ' / ' + np + ' 页');
  }
  try{doc.destroy();}catch(e){}
  return ocrOut.join('\n');
}

/* ---------------- 2. 文本清洗与切分 ---------------- */
/* 去掉两个中文（含中文标点）之间的排版空格，修复“基 本 过 程”这类字间空格；保留英文/数字内部空格 */
function qgCleanCjkSpaces(s){
  const CJK = '\\u4e00-\\u9fa5\\u3000-\\u303f\\uff00-\\uffef';
  let prev;
  do {
    prev = s;
    s = s.replace(new RegExp('(['+CJK+'])[ \\t]+(['+CJK+'])','g'), '$1$2');
  } while(s !== prev);
  return s;
}
/* 一行是否已完整收尾（句末标点 / 引号闭合） */
function qgLineClosed(s){
  return /[。！？…”』」）]/.test(s.slice(-1));
}
/* 行首是否带条文编号（说明是新的一条，不应与上一行残句粘连） */
function qgStartsNewItem(s){
  return /^\d{1,2}\s+[\u4e00-\u9fa5]/.test(s) || /^\d{1,2}[)）.、．]/.test(s);
}
/* 相邻两行是否应合并：PDF 视觉换行常把一条长条文拆成多行 */
function qgNeedJoin(prev, next){
  if(!prev) return false;
  if(qgStartsNewItem(next)) return false;              // 下一行是新条文，不合并
  if(/^[)）」』，、。；：]/.test(next)) return true;   // 下一行以闭合/接续符号开头，如 “)越”
  if(qgLineClosed(prev)) return false;
  if(/[；;]$/.test(prev)) return false;                // 分号视为一款结束
  return true;                                         // 行末无句末标点，视为残句向下合并
}
/* 合并跨行残句，尽量拼回完整条文 */
function qgJoinLines(text){
  const out = [];
  text.split('\n').forEach(ln=>{
    const s = ln.trim();
    if(!s) return;
    if(out.length && qgNeedJoin(out[out.length-1], s)){
      out[out.length-1] = out[out.length-1].replace(/[ \t]+$/,'') + s.replace(/^[ \t]+/,'');
    }else{
      out.push(s);
    }
  });
  return out.join('\n');
}
function qgNormalize(t){
  return qgCleanCjkSpaces(String(t||'')
    .replace(/\r/g,'')
    .replace(/\u00a0/g,' ')
    .replace(/[ \t\u3000]+/g,' ')
    .replace(/\n{2,}/g,'\n')
    .trim());
}
/* 去掉重复出现的页眉页脚短行 */
function qgDropHeaders(text){
  const lines = text.split('\n');
  const cnt = {};
  lines.forEach(l=>{ const k=l.trim(); if(k && k.length<=22) cnt[k]=(cnt[k]||0)+1; });
  return lines.filter(l=>{
    const k = l.trim();
    if(!k) return false;
    if(k.length<=22 && cnt[k]>=3) return false;
    if(/^第\s*\d+\s*页/.test(k)) return false;
    if(/^[-—\s\d]+$/.test(k)) return false;
    return true;
  }).join('\n');
}
/* 去掉题号、答案标记、选项字母等题库格式残留 */
function qgStripMark(t){
  return String(t)
    .replace(/^[\s　]*[（(]\s*[√×╳]\s*[）)]\s*/,'')
    .replace(/[（(]\s*[√×╳]\s*[）)]\s*$/,'')
    .replace(/^[\s　]*第[一二三四五六七八九十百千\d]{1,4}\s*[条章节款项]\s*/,'')
    .replace(/^[\s　]*\d+(?:\.\s*\d+)+\s*/,'')
    .replace(/^[\s　]*[（(]?\s*[\d一二三四五六七八九十]{1,3}\s*[)）.、．]\s*/,'')
    .replace(/^[\s　]*\d{1,2}\s+(?=[\u4e00-\u9fa5])/,'')
    .replace(/^[\s　]*(答|参考答案)\s*[:：]\s*/,'')
    .replace(/^[\s　]*[一二三四五六七八九十]{1,2}\s*[、．.]\s*(?=.)/,'')
    .trim();
}
/* 句子是否完整：技术/法规文档的完整句都以句末标点收尾，无标点的多为跨行碎片或标题，一律丢弃 */
function qgComplete(s){
  return /[。！？；;]$/.test(s);
}
function qgSentences(text){
  const out = [];
  text.split('\n').forEach(line=>{
    let raw = line.trim();
    if(!raw) return;
    // 选项行、答案行、纯题号行不参与出题
    if(/^[（(]?\s*[A-E]\s*[)）.、．]/.test(raw)) return;
    if(/^答\s*[:：]|^参考答案/.test(raw)) return;
    raw = qgStripMark(raw);
    if(!raw) return;
    raw.split(/(?<=[。！？!?；;])\s*/).forEach(s=>{
      s = qgStripMark(s.trim().replace(/^[、，,;；\s]+/,''));
      // 标题行（无标点、短）不参与出题
      if(!/[。，；：！？、]/.test(s) && s.length < 32) return;
      if(s.length >= 16 && s.length <= 150 && qgComplete(s)) out.push(s);
    });
  });
  return out;
}
function qgParagraphs(text){
  return text.split('\n')
    .map(l=>qgStripMark(l.trim()))
    .filter(l=>l.length>=8 && !/^[（(]?\s*[A-E]\s*[)）.、．]/.test(l));
}

/* ---------------- 3. 挖空候选 ---------------- */
const QG_UNITS = '(?:MPa|kPa|Pa|℃|°C|米|毫米|厘米|公里|千米|mm|cm|km|kg|千克|公斤|吨|克|小时|分钟|秒钟|h|min|kV|V|伏|安培|欧姆|Ω|立方米|m3|m³|升|%)';
const QG_STOP = /^(第[一二三四五六七八九十百\d]+[条章节款项]|注|见|如表|如下|其中|因此|但是|并且|如果|同时|以及|或者|以上|以下|本章|本节|规定|办法|要求|内容|情况)$/;
const QG_PREFIX_BAD = /[的了在是和与或及并把被对给向由从为以于须设确显让使令应当必]/;
const QG_NOUN = '(?:阀门|阀|分离器|过滤器|流量计|压力表|温度计|压缩机|调压器|安全阀|放空管|管道|管线|球阀|闸阀|法兰|垫片|密封圈|滤芯|探头|传感器|控制柜|配电柜|接地|电阻|压力|温度|流量|浓度|含量|极限|学时|标准|制度|规程|台账|记录|装置|系统|设备|仪表|气源|气瓶|火源|警戒|演练|预案|排污|检测|监护|信号|呼吸器|检测仪|检测器|对讲机|急救箱|电话|隐患|工作服|标志|围栏|警示|报警|防护|作业票|许可证|盲板|置换|通风|围堰|绝缘|器材|措施|职责|责任|控制器|执行器|泵|罐|箱体|接头|螺栓|检测仪|报警仪|灭火器|消防栓|应急灯|洗眼器|防护用品|操作规程)';
function qgCandidates(sent){
  const out = [];
  let m;
  // 3.1 数字+单位（最可靠）
  const re1 = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(' + QG_UNITS + ')', 'g');
  while((m = re1.exec(sent))) out.push({t:(m[1]+m[2]).replace(/\s+/g,''), i:m.index, score:12, kind:'num'});
  // 3.2 纯数字（2 位以上）
  const re2 = /(?<![\d.])\d{2,}(?![\d.])/g;
  while((m = re2.exec(sent))) out.push({t:m[0], i:m.index, score:7, kind:'num'});
  // 3.3 书名号 / 引号内专有名词
  const re3 = /《([^》]{2,14})》|“([^”]{2,14})”/g;
  while((m = re3.exec(sent))){ const v = m[1] || m[2]; out.push({t:v, i:m.index+1, score:10, kind:'term'}); }
  // 3.4 行业名词（前缀短，避免挖出半个谓语）
  const re4 = new RegExp('([\\u4e00-\\u9fa5]{2,4})' + QG_NOUN, 'g');
  while((m = re4.exec(sent))){
    if(m[0].length > 10) continue;
    const noun = m[0].slice(m[1].length);
    let pre = m[1];
    if(QG_PREFIX_BAD.test(pre)){
      let last = -1;
      for(let i=0;i<pre.length;i++){ if(QG_PREFIX_BAD.test(pre[i])) last = i; }
      pre = last>=0 ? pre.slice(last+1) : pre;
      if(pre.length < 2) continue;
    }
    out.push({t:pre+noun, i:m.index+(m[1].length-pre.length), score:8, kind:'term'});
  }
  // 3.5 顿号列举项
  const re5 = /[、，,]([\u4e00-\u9fa5]{2,8})[、，,。；;]/g;
  while((m = re5.exec(sent))) out.push({t:m[1], i:m.index+1, score:5, kind:'term'});
  // 3.6 括号内内容
  const re6 = /[（(]([^（）()]{2,12})[）)]/g;
  while((m = re6.exec(sent))){
    if(/^\d+(\.\d+)?分$/.test(m[1])) continue;
    out.push({t:m[1], i:m.index+1, score:9, kind:'term'});
  }
  // 同一位置保留最高分；同文本只留首次；每句最多 4 个候选
  const seen = new Set(), picked = [];
  out.sort((a,b)=>b.score-a.score || a.i-b.i).forEach(c=>{
    if(!c.t || seen.has(c.t) || picked.length >= 4) return;
    if(c.i < 0 || c.i + c.t.length > sent.length) return;
    if(c.t.length > 12) return;
    if(QG_STOP.test(c.t)) return;
    if(/^[\d一二三四五六七八九十]+$/.test(c.t)) return;
    if(sent.slice(0, c.i).trim().length < 2) return;          // 句首留字
    if(sent.slice(c.i + c.t.length).trim().length < 2) return; // 句尾留字
    seen.add(c.t); picked.push(c);
  });
  return picked;
}
const QG_VERB = /(应当|必须|立即|严禁|禁止|不得|擅自|进行|切断|停止|撤离|关闭|开启|检查|组织|设置|配备|更换|放空|复测|达到|保持|确保|适用|负责|包括|按照)/;
/* 干扰项：长度贴近（±1 优先，其次 ±2）、不出现在原句里；优先纯名词性说法 */
function qgDistractors(term, pool, n, sent){
  const base = pool.filter(x=>
    x.t !== term &&
    !sent.includes(x.t) &&
    !term.includes(x.t) && !x.t.includes(term)
  );
  const pick = tol=>{
    const cands = base.filter(x=>Math.abs(x.t.length - term.length) <= tol);
    // 优先纯名词性说法（不含动作词），更像选项
    cands.sort((a,b)=>{
      const av = QG_VERB.test(a.t)?1:0, bv = QG_VERB.test(b.t)?1:0;
      if(av !== bv) return av - bv;
      return (b.hits||1) - (a.hits||1);
    });
    return cands;
  };
  const out = [];
  for(const tol of [1, 2]){
    const head = pick(tol).slice(0, 60);
    shuffle(head);
    for(const c of head){ if(out.length>=n) break; if(!out.includes(c.t)) out.push(c.t); }
    if(out.length>=n) break;
  }
  return out.slice(0, n);
}
/* 数字改错：用于错误判断题 */
function qgCorrupt(sent){
  let m = /(\d+(?:\.\d+)?)(\s*)(MPa|kPa|℃|°C|米|mm|cm|m|kg|分钟|小时|%|V|A|Ω)/.exec(sent);
  if(m){
    const num = parseFloat(m[1]);
    let nv;
    if(num <= 1) nv = num + 1;
    else if(num < 10) nv = Math.round(num*10)/10 + (Math.random()<0.5?0.5:-0.5);
    else nv = Math.round(num * (Math.random()<0.5 ? 1.2 : 0.8));
    if(nv <= 0 || nv === num) nv = num + 1;
    return sent.slice(0,m.index) + nv + m[2] + m[3] + sent.slice(m.index+m[0].length);
  }
  const pairs = [['必须','无需'],['应当','无需'],['严禁','允许'],['禁止','允许'],['不得','可以'],['立即','暂不'],['需要','无需'],['均须','无需'],['一律','可以不']];
  for(const [a,b] of pairs){
    const idx = sent.indexOf(a);
    if(idx > 2){
      return sent.slice(0,idx) + b + sent.slice(idx+a.length);
    }
  }
  return null;
}

/* ---------------- 4. 各题型生成 ---------------- */
/* 若挖空落在括号内，连括号一起挖，避免出现“（（ ））” */
function qgBlankRange(sent, c){
  let i = c.i, t = c.t;
  const L = sent[i-1], R = sent[i + c.t.length];
  if((L === '（' || L === '(') && (R === '）' || R === ')')){
    i = i - 1;
    t = sent.slice(i, c.i + c.t.length + 1);
  }
  return {i:i, t:t};
}
function qgMakeBlank(sent, c){
  if(!c) c = qgCandidates(sent)[0];
  if(!c) return null;
  const rg = qgBlankRange(sent, c);
  const parts = [
    {k:'t', v:sent.slice(0, rg.i)},
    {k:'b', v:rg.t},
    {k:'t', v:sent.slice(rg.i + rg.t.length)}
  ].filter(p=>p.v!=='');
  if(parts.filter(p=>p.k==='b').length !== 1) return null;
  return {qtype:'blank', parts, blanks:[c.t], n:1, src:sent};
}
function qgMakeJudge(sent, wantWrong){
  if(!wantWrong) return {qtype:'judge', stem:sent, answer:'√', src:sent};
  const bad = qgCorrupt(sent);
  if(!bad || bad===sent) return null;
  return {qtype:'judge', stem:bad, answer:'×', src:sent};
}
function qgMakeSingle(sent, c, pool, distractFn){
  if(!c) c = qgCandidates(sent)[0];
  if(!c) return null;
  const dis = distractFn ? distractFn(c.t, sent, 3) : qgDistractors(c.t, pool, 3, sent);
  if(dis.length < 3) return null;
  const all = [c.t].concat(dis);
  shuffle(all);
  const letters = ['A','B','C','D'];
  const rg = qgBlankRange(sent, c);
  const options = all.map((t,i)=>({k:letters[i], t}));
  const ansIdx = all.indexOf(c.t);
  const stem = (sent.slice(0,rg.i) + '（　）' + sent.slice(rg.i + rg.t.length)).replace(/\s+/g,' ').trim();
  if(stem.length < 10) return null;
  return {qtype:'single', stem, options, answer:letters[ansIdx], src:sent};
}
/* 简答：抓清单式内容（行内编号 / 连续编号行 / 句内顿号列举） */
function qgMakeShort(paras){
  const out = [];
  for(let i=0;i<paras.length;i++){
    const p = paras[i];
    let items = [];
    let lead = '';
    // a) 段内编号：①②③ 或 （一）（二）（三） 或 (1)(2)(3)
    const numRe = /[①②③④⑤⑥⑦⑧⑨⑩]|[（(][一二三四五六七八九十]{1,2}[)）]/g;
    const hits = p.match(numRe);
    if(hits && hits.length>=3){
      const seg = p.split(numRe).slice(1).map(s=>s.replace(/[。；;，,]$/,'').trim()).filter(Boolean);
      if(seg.length>=3){ items = seg; lead = p.split(numRe)[0]; }
    }
    // b) 后续连续编号行
    if(!items.length){
      for(let j=i+1;j<Math.min(paras.length, i+12);j++){
        const mm = /^[（(]?([0-9]{1,2}|[一二三四五六七八九十]{1,2})[)）.、．]\s*(.+)$/.exec(paras[j]);
        if(mm) items.push(mm[2].replace(/[。；;，,]$/,'').trim());
        else if(items.length) break;
        else if(j>i+1) break;
      }
      if(items.length>=3) lead = p;
    }
    // c) 句内顿号列举：包括 A、B、C 和 D
    if(!items.length){
      const lm = /^(.{4,60}?)(?:包括|分为|含有|涵盖|由)([^。；]{6,120})[。；]?$/.exec(p);
      if(lm){
        const body = lm[2].split(/[。；]/)[0];
        const cleanSeg = s=>s.split(/[、，,]|和|及/)
          .map(x=>x.replace(/^[等如以为]+/,'').replace(/(?:等|等方面|等项|等几种|两种方式|三类|四方面|几个方面)$/,'').trim())
          .filter(x=>x.length>=2 && x.length<=18);
        // 先只取第一个逗号前的顿号序列，避免把后半句混进答案
        let seg = cleanSeg(body.split(/，/)[0]);
        if(seg.length<3 && body.includes('，')) seg = cleanSeg(body);
        if(seg.length>=3 && seg.length<=8){ items = seg; lead = lm[1]; }
      }
    }
    if(items.length>=3){
      lead = (lead||p).replace(/[：:]\s*$/,'').replace(/[。；;？?]\s*$/,'').trim();
      if(lead.length>56){
        const cut = lead.lastIndexOf('，', 42);
        lead = cut > 8 ? lead.slice(cut+1) : lead.slice(-46);
      }
      let stem;
      if(/[？?]\s*$/.test(p)) stem = p;
      else if(/下列(职责|行为|情形|规定|内容|事项|措施|条件|要求|权利|义务)$/.test(lead)) stem = lead.replace(/下列/, '哪些') + '？';
      else if(/^(简述|试述|叙述|说明|介绍|描述)/.test(lead)) stem = lead + '？';
      else if(/(内容|方面|要素|要点|项目|事项|步骤|程序)$/.test(lead)) stem = lead + '包括哪些？';
      else stem = lead + (/(包括|分为|如下|以下|几个|要素|要点|内容|哪些|方面)/.test(lead) ? '' : '包括哪些内容') + '？';
      const answer = items.map((t,k)=>(k+1)+'. '+t).join('；');
      if(answer.length>=20 && answer.length<=500) out.push({qtype:'short', stem, answer, src:p});
    }
  }
  return out;
}

/* ---------------- 4.5 题型裂变（单选 → 判断 / 填空） ---------------- */
/* 把单选题的空格替换为指定文本，得到完整陈述句 */
function qgSingleFull(single, fill){
  return single.stem.replace(/（\s*）|\(\s*\)/, fill);
}
/* 一道单选 → 1 道正确判断 + 若干错误判断（每个错误项）+ 1 道填空，最多 5 题 */
function qgFissionFromSingle(single){
  const out = [];
  const correct = single.options.find(o=>o.k===single.answer);
  if(!correct) return out;
  const bm = /（\s*）|\(\s*\)/.exec(single.stem);
  if(!bm) return out;
  // 正确判断：正确项填回，答案 √
  out.push({qtype:'judge', stem:qgSingleFull(single, correct.t), answer:'√', src:single.src, fission:1});
  // 错误判断：每个错误项填回，答案 ×
  single.options.filter(o=>o.k!==single.answer).forEach(o=>{
    out.push({qtype:'judge', stem:qgSingleFull(single, o.t), answer:'×', src:single.src, fission:1});
  });
  // 填空：正确答案挖空
  const parts = [
    {k:'t', v:single.stem.slice(0, bm.index)},
    {k:'b', v:bm[0]},
    {k:'t', v:single.stem.slice(bm.index + bm[0].length)}
  ].filter(p=>p.v.trim()!=='');
  if(parts.some(p=>p.k==='b')){
    out.push({qtype:'blank', parts, blanks:[correct.t], n:1, src:single.src, fission:1});
  }
  return out;
}

/* 题目最终质量校验：选项/答案/题干有效性，拦截残缺、空格碎片、重复选项 */
function qgValidQuestion(q){
  if(!q) return false;
  if(q.qtype==='single'){
    if(!q.options || q.options.length!==4) return false;
    const ts = q.options.map(o=>o.t);
    if(ts.some(t=>!t || !t.trim() || t.length>12)) return false;
    if(new Set(ts.map(x=>x.trim())).size!==4) return false;
    if(!q.stem || q.stem.length<12) return false;
  }
  if(q.qtype==='blank'){
    if(!q.blanks || q.blanks.length===0 || q.blanks.some(b=>!b || !b.trim())) return false;
    if(!q.parts || q.parts.filter(p=>p.k==='t').length===0) return false;
  }
  if(q.qtype==='judge'){
    if(!q.stem || q.stem.length<8) return false;
  }
  if(q.qtype==='short'){
    if(!q.stem || !q.answer || q.answer.length<10) return false;
  }
  const text = q.stem || (q.parts||[]).map(p=>p.v).join('');
  if(/\s{2,}/.test(text)) return false;            // 残留多空格
  if(/^[，、。；：）)]/.test(text)) return false;  // 以标点开头
  return true;
}

/* ---------------- 5. 主生成流程 ---------------- */
async function qgGenerate(quota, onLog){
  const log = onLog || function(){};
  const tick = ()=>new Promise(r=>setTimeout(r, 0));
  const raws = [];
  for(const f of QG.files){
    log('解析 ' + f.name + ' …');
    try{
      const t = await qgExtract(f, log);
      raws.push(t);
    }catch(e){
      log('× ' + f.name + '：' + e.message);
    }
  }
  let text = raws.join('\n');
  text = qgJoinLines(qgDropHeaders(qgNormalize(text)));
  const chars = text.replace(/\s/g,'').length;
  log('有效正文 ' + chars + ' 字');
  QG.text = text;
  if(chars < 80) throw new Error('资料文字太少，无法出题');

  const sents = qgSentences(text);
  const paras = qgParagraphs(text);
  log('切出 ' + sents.length + ' 个句子，' + paras.length + ' 个段落');
  await tick();

  // 候选池（供单选干扰项用），同时统计每个说法在资料里出现的次数
  const pool = [];
  const freq = new Map();
  sents.slice(0, 5000).forEach(s=>{
    qgCandidates(s).forEach(c=>{
      pool.push(c);
      freq.set(c.t, (freq.get(c.t)||0)+1);
    });
  });
  pool.forEach(c=>{ c.hits = freq.get(c.t) || 1; });

  // 干扰项按“说法长度”分桶并去重，避免每道单选都全量遍历整个候选池
  const byLen = new Map();
  const uniqT = new Set();
  pool.forEach(c=>{
    if(uniqT.has(c.t)) return;
    uniqT.add(c.t);
    const L = c.t.length;
    if(!byLen.has(L)) byLen.set(L, []);
    byLen.get(L).push(c.t);
  });
  function fastDistractors(term, sent, n){
    const out = [], seen = new Set([term]);
    for(const tol of [1,2]){
      for(let L=term.length-tol; L<=term.length+tol; L++){
        const bucket = byLen.get(L); if(!bucket) continue;
        for(const t of bucket){
          if(seen.has(t) || sent.includes(t) || term.includes(t) || t.includes(term)) continue;
          seen.add(t); out.push(t);
          if(out.length>=n) return out;
        }
      }
      if(out.length>=n) break;
    }
    return out;
  }

  const used = new Set();
  const norm = s=>normKey(s);
  const items = [];
  /* 骨架配额按题型独立：同一源句子在“同一题型”内最多出 2 道，避免同一条文被反复挖空；
     不同题型（判断/填空/单选）是对同一知识点的不同考法，互不挤占 */
  const SKEL_CAP = 2;
  const skelCount = new Map();
  const skelKey = (type,s)=>type+'#'+norm(s);
  function skelPass(type,s){ return (skelCount.get(skelKey(type,s))||0) < SKEL_CAP; }
  function skelBump(type,s){ const k=skelKey(type,s); skelCount.set(k,(skelCount.get(k)||0)+1); }

  function take(arr, n, make){
    let got = 0;
    for(const s of arr){
      if(got >= n) break;
      const k = norm(s);
      if(used.has(k)) continue;
      const q = make(s);
      if(!q) continue;
      used.add(k);
      items.push(q);
      got++;
    }
    return got;
  }

  const nJudge = qgCap(quota.judge), nBlank = qgCap(quota.blank), nSingle = qgCap(quota.single), nShort = qgCap(quota.short);

  // 判断题：奇数位改错，偶数位保持正确
  if(nJudge > 0){
    let got = 0, flip = 0;
    for(const s of sents){
      if(got >= nJudge) break;
      const k = norm(s);
      if(used.has(k) || !skelPass('judge',s)) continue;
      const q = qgMakeJudge(s, flip%2===1);
      if(!q || !qgValidQuestion(q)) continue;
      flip++;
      used.add(k); skelBump('judge',s);
      items.push(q);
      got++;
    }
    log('判断题生成 ' + got + qgCapTxt(nJudge));
    await tick();
  }
  // 填空题：逐句逐候选挖空
  if(nBlank > 0){
    let got = 0;
    for(const s of sents){
      if(got >= nBlank) break;
      if(!skelPass('blank',s)) continue;
      for(const c of qgCandidates(s)){
        if(got >= nBlank || !skelPass('blank',s)) break;
        const q = qgMakeBlank(s, c);
        if(!q || !qgValidQuestion(q)) continue;
        const k = norm(q.parts.map(p=>p.v).join('') + '#' + c.t);
        if(used.has(k)) continue;
        used.add(k); skelBump('blank',s); items.push(q); got++;
      }
    }
    log('填空题生成 ' + got + qgCapTxt(nBlank));
    await tick();
  }
  // 单选题：逐句逐候选挖空
  if(nSingle > 0){
    let got = 0;
    for(const s of sents){
      if(got >= nSingle) break;
      if(!skelPass('single',s)) continue;
      for(const c of qgCandidates(s)){
        if(got >= nSingle || !skelPass('single',s)) break;
        const q = qgMakeSingle(s, c, pool, fastDistractors);
        if(!q || !qgValidQuestion(q)) continue;
        const k = norm(q.stem + '#' + c.t);
        if(used.has(k)) continue;
        used.add(k); skelBump('single',s); items.push(q); got++;
      }
    }
    log('单选题生成 ' + got + qgCapTxt(nSingle));
    await tick();
  }
  // 简答题
  if(nShort > 0){
    const shorts = qgMakeShort(paras);
    let got = 0;
    for(const q of shorts){
      if(got >= nShort) break;
      if(!qgValidQuestion(q)) continue;
      const k = norm(q.stem);
      if(used.has(k)) continue;
      used.add(k);
      items.push(q);
      got++;
    }
    log('简答题生成 ' + got + qgCapTxt(nShort));
  }

  // 题型裂变：单选 → 判断（正/误）+ 填空，追加题量
  if(quota.fission){
    const singles = items.filter(q=>q.qtype==='single');
    let add = 0;
    for(const sg of singles){
      for(const q of qgFissionFromSingle(sg)){
        if(!qgValidQuestion(q)) continue;
        const k = q.qtype==='blank'
          ? norm(q.parts.map(p=>p.v).join('') + '#' + q.blanks.join(''))
          : norm(q.stem);
        if(used.has(k)) continue;
        used.add(k); items.push(q); add++;
      }
    }
    log('题型裂变：' + singles.length + ' 道单选，追加 ' + add + ' 题');
  }

  log('合计 ' + items.length + ' 题');
  return items;
}

/* ---------------- 6. 面板 UI ---------------- */
function openQgenPanel(presetCat, opts){
  opts = opts || {};
  if((presetCat === '注册安全工程师' || opts.fromZa) && !canManageZaBank()){ toast('注安资料生题仅题库管理员开放'); return; }
  const main = document.getElementById('main');
  const cats = qgKnownCats();
  QG.presetCat = presetCat || null;
  QG.fromZa = !!opts.fromZa;
  const isUpdate = !!presetCat;
  const headTitle = QG.fromZa ? ('🧠 注安资料生题（目标：' + esc(presetCat || '注册安全工程师') + '）') : (isUpdate ? ('♻️ 更新题库：' + esc(presetCat)) : '📑 资料生题');
  const catLabel = isUpdate ? '更新目标类目（已锁定，重复题自动跳过，只增不删）' : '题库类目（选文件后自动识别，可手动修改；新类目自动建库）';
  const catInput = isUpdate
    ? `<input id="qgCat" value="${esc(presetCat)}" readonly style="flex:1;padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:#f2f6f6;color:#555">`
    : `<input id="qgCat" placeholder="如：安全类、消防类、设备类" style="flex:1;padding:9px 10px;border:1px solid var(--line);border-radius:8px">`;
  const catPick = (!isUpdate && cats.length)
    ? '<select id="qgCatPick" style="width:120px"><option value="">已有…</option>'+cats.map(c=>`<option>${esc(c)}</option>`).join('')+'</select>' : '';
  main.innerHTML = `
  <div class="card">
    <div class="row"><div><b>${headTitle}</b>
      <div class="muted" style="margin-top:2px">上传 Word / Excel / PDF / TXT，自动抽取知识点生成题库</div></div>
      <button class="${QG.fromZa?'pri-btn':'sec-btn'}" id="qgBack" ${QG.fromZa?'style="width:auto;margin-top:0;font-weight:800;padding:10px 14px;font-size:14px;white-space:nowrap;flex-shrink:0"':''}>${QG.fromZa?'‹ 返回注安专区':'返回'}</button></div>
  </div>
  <div class="card">
    <label class="muted">资料文件（可多选）</label>
    <input id="qgFile" type="file" multiple accept=".docx,.xlsx,.pdf,.txt,.md,.csv" style="width:100%;margin:8px 0 6px">
    <div id="qgFileList" class="muted" style="font-size:12px;line-height:1.8"></div>
  </div>
  <div class="card">
    <label class="muted">${catLabel}</label>
    <div style="display:flex;gap:8px;margin:6px 0 4px">
      ${catInput}
      ${catPick}
    </div>
    <div id="qgCatHint" class="muted" style="font-size:12px;margin-bottom:10px"></div>
    <div class="muted" style="margin-bottom:6px">生成数量（已锁死，自动按资料榨出最多题）</div>
    <div class="qg-maxbox">
      <span class="qg-inf">∞</span>
      <span class="qg-maxlbl">题目最多化<br><small>判断 · 填空 · 单选 · 简答 全部拉满</small></span>
    </div>
    <label style="display:flex;align-items:flex-start;gap:8px;margin-top:12px;cursor:pointer;line-height:1.5">
      <input type="checkbox" id="qgFission" style="width:16px;height:16px;margin-top:2px">
      <span>题型裂变：单选题自动转成判断题、填空题（1 道单选最多变 5 道，题量翻倍）</span>
    </label>
  </div>
  <button class="pri-btn" id="qgRun">${isUpdate?'♻️ 检索并增量更新':'🧠 一键检索并生成'}</button>
  <div id="qgResult"></div>`;

  document.getElementById('qgBack').onclick = ()=>{ if(QG.fromZa) openZaZone(); else (isUpdate ? openMyLibrary() : showAdminPanel()); };
  document.getElementById('qgFile').onchange = async e=>{
    QG.files = Array.prototype.slice.call(e.target.files);
    document.getElementById('qgFileList').innerHTML = QG.files.map(f=>
      '· '+esc(f.name)+' <span style="color:#888">'+(f.size/1024).toFixed(0)+' KB</span>').join('<br>');
    const hint = document.getElementById('qgCatHint');
    const ci = document.getElementById('qgCat');
    if(isUpdate){ hint.textContent = '类目已锁定为「' + presetCat + '」，重复题将自动跳过'; return; }
    hint.textContent = '正在识别类目…';
    const cat = await qgPreCat(QG.files);
    // 用户未手动填写时才自动覆盖
    if(!ci.value.trim()){
      ci.value = cat;
      hint.textContent = '已自动识别为「' + cat + '」，可手动修改';
    }else{
      hint.textContent = '建议类目「' + cat + '」，保留你已填的「' + ci.value + '」';
    }
  };
  const pick = document.getElementById('qgCatPick');
  if(pick) pick.onchange = ()=>{ if(pick.value) document.getElementById('qgCat').value = pick.value; };
  document.getElementById('qgRun').onclick = qgRunFromPanel;
}

/* ---------------- 自动分类器 ---------------- */
const QG_CAT_RULES = [
  {cat:'安全类', kw:['安全生产','安全事故','隐患','危险化学品','重大危险源','安全管理','安全责任','违章','安全检查','安全规程','安全生产法','安全法','安全培训','安全警示','事故隐患','安全生产责任制']},
  {cat:'消防类', kw:['消防','火灾','灭火','防火','火警','喷淋','应急照明','疏散','防火堤','可燃气体报警','灭火器','消防设施']},
  {cat:'应急类', kw:['应急','预案','演练','抢险','救援','突发事件','应急处置','应急响应','应急物资','应急演练']},
  {cat:'设备类', kw:['压缩机','阀门','过滤器','分离器','流量计','仪表','压力容器','SCADA','计量','调压','储气','设备','机泵','储罐']},
  {cat:'操作类', kw:['操作规程','作业','操作','运行','巡检','维护','保养','检修','工艺','启停','切换','投运','维抢修']},
  {cat:'职业健康类', kw:['职业健康','职业病','劳动防护','防护用品','职业卫生','健康监护','粉尘','防毒','劳保','个体防护']},
  {cat:'环保类', kw:['环保','环境','排污','废水','废气','环评','生态','三废','污染','环境保护']}
];
/* 按关键词命中数判定类目；优先用云端 exam_types 的动态关键词，未加载时回退内置规则；
   正文不命中再看文件名；都不命中归综合类 */
function qgAutoCat(text, filename){
  const src = String(text||'').slice(0, 20000);
  let rules = QG_CAT_RULES;
  if(typeof EXAM_TYPES!=='undefined' && EXAM_TYPES.length){
    const dyn = EXAM_TYPES
      .filter(t=>!t.builtin)
      .map(t=>({cat:t.name, kw: (typeof examTypeKwList==='function')?examTypeKwList(t.name):String(t.keywords||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean)}))
      .filter(r=>r.kw.length);
    if(dyn.length) rules = dyn;
  }
  let best = null, bestScore = 0;
  rules.forEach(rule=>{
    let score = 0;
    rule.kw.forEach(k=>{ if(!k)return; const m = src.split(k).length - 1; if(m>0) score += m; });
    if(score > bestScore){ bestScore = score; best = rule.cat; }
  });
  if(best) return best;
  const fn = filename || '';
  for(const rule of rules){
    if(rule.kw.some(k=>k && fn.indexOf(k) >= 0)) return rule.cat;
  }
  return '综合类';
}
/* 选文件后轻量预分类：只取文字层，不触发 OCR */
async function qgPreCat(files){
  try{
    const f = files[0];
    const t = await qgExtract(f, null, {quick:true});
    return qgAutoCat(t, f.name);
  }catch(e){ return '综合类'; }
}

function qgKnownCats(){
  // 优先列出云端配置的全部专业类型（含尚未出题的空类型），回退到现有类目
  if(typeof EXAM_TYPES!=='undefined' && EXAM_TYPES.length){
    return EXAM_TYPES.filter(t=>!t.builtin).map(t=>t.name);
  }
  return customCatList();
}

async function qgRunFromPanel(){
  let cat = document.getElementById('qgCat').value.trim();
  if(cat === '注册安全工程师' && !canManageZaBank()){ toast('注册安全工程师题库仅管理员可生题'); return; }
  if(!QG.files.length){ toast('请先选择资料文件'); return; }
  // 数量锁死 ∞：四类全部按资料最大化
  const quota = {
    judge: QG_MAX,
    blank: QG_MAX,
    single: QG_MAX,
    short: QG_MAX,
    fission: document.getElementById('qgFission').checked
  };
  const box = document.getElementById('qgResult');
  const btn = document.getElementById('qgRun');
  btn.disabled = true; btn.textContent = '正在检索…';
  box.innerHTML = '<div class="card"><div class="muted" id="qgLog">准备中…</div></div>';
  const logEl = document.getElementById('qgLog');
  const log = m=>{ logEl.innerHTML += '<br>' + esc(m); };
  try{
    const items = await qgGenerate(quota, log);
    // 类目为空时用全文自动识别兜底
    if(!cat){
      cat = qgAutoCat(QG.text, QG.files.map(f=>f.name).join(' '));
      document.getElementById('qgCat').value = cat;
    }
    QG.items = items;
    QG.cat = cat;
    renderQgenResult();
  }catch(e){
    box.innerHTML = '<div class="card"><div class="empty">生成失败：'+esc(e.message)+'</div></div>';
  }
  btn.disabled = false; btn.textContent = '🧠 一键检索并生成';
}

function renderQgenResult(){
  const box = document.getElementById('qgResult');
  const items = QG.items;
  const cnt = {single:0, multiple:0, judge:0, blank:0, short:0};
  items.forEach(x=>cnt[x.qtype]++);
  // 去重：与现有题库（内置 + 自定义 CUSTOM_LIB）比对
  const exist = new Set();
  ALL_Q.forEach(q=>exist.add(normKey(q.stem)));
  (JOB.blanks||[]).forEach(b=>exist.add(normKey(b.parts.map(p=>p.v).join(''))));
  (JOB.shorts||[]).forEach(s=>exist.add(normKey(s.stem)));
  customCatList().forEach(c=>{
    CUSTOM_TYPES.forEach(t=>{
      customRows(c,t).forEach(r=>{
        if(t==='blank' && r.parts) exist.add(normKey(r.parts.map(p=>p.v).join('')));
        else if(r.stem) exist.add(normKey(r.stem));
      });
    });
  });
  const fresh = [], dup = [];
  items.forEach(it=>{
    const stem = it.qtype==='blank' ? it.parts.map(p=>p.v).join('') : it.stem;
    const k = normKey(stem);
    if(exist.has(k)) dup.push(it); else { exist.add(k); fresh.push(it); }
  });
  QG.fresh = fresh;
  const tname = {single:'单选', multiple:'多选', judge:'判断', blank:'填空', short:'简答'};
  const prev = fresh.slice(0,10).map((it,i)=>{
    const stem = it.qtype==='blank' ? it.parts.map(p=>p.k==='b'?'＿＿':p.v).join('') : it.stem;
    let extra = '';
    if(it.qtype==='single') extra = ' <span style="color:#888">'+it.options.map(o=>o.k+'.'+o.t).join(' ')+'</span>';
    if(it.qtype==='judge') extra = ' <span style="color:#888">答案 '+(it.answer==='√'?'√':'×')+'</span>';
    return '<div class="list-item"><span class="q-type">'+tname[it.qtype]+'</span>'+esc(stem)+extra+'</div>';
  }).join('');
  box.innerHTML = `
  <div class="card">
    <b>生成结果：${esc(QG.cat)}</b>
    <div style="margin:8px 0;line-height:1.9;font-size:14px">
      判断 <b>${cnt.judge}</b> · 填空 <b>${cnt.blank}</b> · 单选 <b>${cnt.single}</b> · 简答 <b>${cnt.short}</b><br>
      可入库 <b style="color:var(--ok)">${fresh.length}</b> 题 · 与现有题库重复剔除 <b style="color:var(--warn)">${dup.length}</b> 题
    </div>
    ${fresh.length?'<div class="muted" style="margin-bottom:6px">预览（前 10 题）：</div>'+prev:''}
    <button class="pri-btn" ${fresh.length?'':'disabled style="opacity:.5"'} id="qgImport">确认入库 ${fresh.length} 题 → ${esc(QG.cat)}</button>
  </div>`;
  const b = document.getElementById('qgImport');
  if(b) b.onclick = qgConfirmImport;
}

async function qgConfirmImport(){
  const btn = document.getElementById('qgImport');
  const cat = QG.cat;
  if(cat === '注册安全工程师' && !canManageZaBank()){ toast('注册安全工程师题库仅管理员可导入'); return; }
  const srcName = QG.files.map(f=>f.name).join('、').slice(0,80);
  // 分类写进 source_file 前缀，不依赖数据库新增列；不挂技能等级
  const srcTag = '【' + cat + '】' + srcName;
  const rows = QG.fresh.map(it=>({
    qtype: it.qtype,
    level: 'common',
    category: cat,
    stem: it.qtype==='blank' ? it.parts.filter(p=>p.k==='t').map(p=>p.v).join('') : it.stem,
    options: (it.qtype==='single'||it.qtype==='multiple') ? it.options : null,
    answer: it.qtype==='blank' ? it.blanks.join('；') : it.answer,
    parts: it.qtype==='blank' ? it.parts : null,
    source_file: srcTag
  }));
  btn.disabled = true; btn.textContent = '正在写入…';
  try{
    let inserted = [];
    for(let i=0;i<rows.length;i+=200){
      const r = await sbFetch('custom_questions','POST', rows.slice(i,i+200));
      inserted = inserted.concat(r);
    }
    mergeCustomRows(inserted);
    toast('已入库 ' + inserted.length + ' 题，分类「' + cat + '」');
    if(QG.fromZa){
      openZaZone();
      setTimeout(function(){ toast('资料生成的新题已入库并同步进注安专区！'); }, 900);
    }else{
      QG.presetCat ? openMyLibrary() : openQgenPanel();
    }
  }catch(e){
    btn.disabled = false; btn.textContent = '确认入库';
    toast('入库失败：' + e.message);
  }
}

/* ---------------- 我的题库（独立浏览） ---------------- */
function openMyLibrary(){
  const main = document.getElementById('main');
  const cats = customCatList();
  const cards = cats.map(cat=>{
    const badges = CUSTOM_TYPES.map(t=>{
      const n = customTypeCount(cat,t);
      return n ? `<span class="lib-badge">${CUSTOM_TYPE_NAME[t]} ${n}</span>` : '';
    }).join('');
    return `<div class="card lib-card">
      <div class="row"><b>📁 ${esc(cat)}</b><b style="color:var(--pri)">${customCatTotal(cat)} 题</b></div>
      <div class="lib-badges">${badges}</div>
      <div class="lib-actions">
        <button class="sec-btn lib-view" data-cat="${esc(cat)}">查看题目</button>
        <button class="sec-btn lib-update" data-cat="${esc(cat)}">♻️ 更新题库</button>
      </div>
    </div>`;
  }).join('');
  main.innerHTML = `
    <div class="card">
      <div class="row"><div><b>📚 我的题库（检索生成 · 独立成库）</b>
        <div class="muted">共 ${cats.length} 个类目 · ${customGrandTotal()} 题，与技能鉴定等级题库完全隔离</div></div>
        <button class="sec-btn" id="libBack">返回</button>
      </div>
    </div>
    ${cats.length ? cards : '<div class="card"><div class="empty">还没有检索生成的题库，请上传文件出题</div></div>'}
    <button class="pri-btn" id="libNew">🧠 上传文件新建题库</button>`;
  document.getElementById('libBack').onclick = ()=>render();
  const bn = document.getElementById('libNew');
  if(bn) bn.onclick = ()=>openQgenPanel();
  main.querySelectorAll('.lib-view').forEach(b=>b.onclick=()=>openLibCat(b.dataset.cat));
  main.querySelectorAll('.lib-update').forEach(b=>b.onclick=()=>openQgenPanel(b.dataset.cat));
}

function openLibCat(cat, filterType){
  const main = document.getElementById('main');
  filterType = filterType || 'all';
  const filterBtns = ['all'].concat(CUSTOM_TYPES).map(t=>{
    const n = t==='all' ? customCatTotal(cat) : customTypeCount(cat,t);
    const label = t==='all' ? '全部' : CUSTOM_TYPE_NAME[t];
    return `<button class="sec-btn lib-filter ${filterType===t?'on':''}" data-t="${t}" ${n?'':'disabled'}>${label} ${n}</button>`;
  }).join('');
  const types = filterType==='all' ? CUSTOM_TYPES : [filterType];
  let idx = 0;
  const items = [];
  types.forEach(t=>{
    customRows(cat,t).forEach(r=>{ idx++; items.push(libQuestionHtml(r,idx)); });
  });
  main.innerHTML = `
    <div class="card">
      <div class="row"><div><b>📁 ${esc(cat)}</b>
        <div class="muted">共 ${customCatTotal(cat)} 题</div></div>
        <button class="sec-btn" id="lcBack">返回题库</button>
      </div>
      <div class="lib-filters">${filterBtns}</div>
    </div>
    ${items.join('') || '<div class="card"><div class="empty">该筛选下暂无题目</div></div>'}`;
  document.getElementById('lcBack').onclick = ()=>openMyLibrary();
  main.querySelectorAll('.lib-filter').forEach(b=>b.onclick=()=>openLibCat(cat,b.dataset.t));
  main.querySelectorAll('.lib-del').forEach(b=>b.onclick=async()=>{
    if(!confirm('确定删除这道题吗？将同时从云端题库删除，不可恢复。')) return;
    const id = +b.dataset.id, qtype = b.dataset.qtype;
    const row = customRows(cat,qtype).find(x=>x.id===id);
    try{ await customDeleteRow(row); toast('已删除'); openLibCat(cat,filterType); }
    catch(e){ toast('删除失败：'+e.message); }
  });
}

function libQuestionHtml(r, num){
  const tname = CUSTOM_TYPE_NAME[r.qtype];
  let body = '';
  if(r.qtype==='blank' && r.parts){
    const inner = r.parts.map(p=>p.k==='b'?'<span class="lib-blank">（　）</span>':esc(p.v)).join('');
    body = inner + `<div class="lib-ans">填空答案：<b>${esc(r.answer)}</b></div>`;
  }else if(r.qtype==='judge'){
    body = esc(r.stem) + `<div class="lib-ans">答案：<b>${r.answer==='√'?'√':'×'}</b></div>`;
  }else if(r.qtype==='short'){
    body = esc(r.stem) + `<div class="lib-ans">参考答案：${esc(r.answer)}</div>`;
  }else{
    const right = String(r.answer).split(',');
    const opts = (r.options||[]).map(o=>`<div class="lib-opt ${right.includes(o.k)?'lib-right':''}">${o.k}. ${esc(o.t)}</div>`).join('');
    body = esc(r.stem) + opts + `<div class="lib-ans">答案：<b>${esc(r.answer)}</b></div>`;
  }
  return `<div class="card lib-q">
    <div class="row"><span class="q-type">${tname}</span>
      ${(typeof catFromRow==='function' && catFromRow(r) === '注册安全工程师' && !canManageZaBank()) ? '' : '<button class="danger-btn lib-del" data-id="' + r.id + '" data-qtype="' + r.qtype + '" style="padding:4px 12px">删除</button>'}
    </div>
    <div class="lib-body">${body}</div>
    <div class="muted" style="font-size:11px;margin-top:6px">来源：${esc(r.source_file||'')}</div>
  </div>`;
}
