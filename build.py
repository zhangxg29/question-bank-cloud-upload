# -*- coding: utf-8 -*-
import os, json, hashlib, re, shutil

base = os.path.dirname(os.path.abspath(__file__))
tpl = open(os.path.join(base, 'app-template.html'), encoding='utf-8').read()
bank = open(os.path.join(base, 'bank-data.js'), encoding='utf-8').read()
jszip = open(os.path.join(base, 'vendor', 'jszip.min.js'), encoding='utf-8').read()
pdfjs = open(os.path.join(base, 'vendor', 'pdf.min.js'), encoding='utf-8').read()
worker = open(os.path.join(base, 'vendor', 'pdf.worker.min.js'), encoding='utf-8').read()
qgen = open(os.path.join(base, 'src_qgen.js'), encoding='utf-8').read()


def _parse_za_data_from_js(js_text):
    """从内联或外置的 var DATA = {...} 脚本中提取题库 JSON（对象字面量格式）"""
    if 'var DATA = ' not in js_text:
        return None
    after = js_text.split('var DATA = ', 1)[1]
    raw = after.split(';\nvar SYSTEM_PROMPT', 1)[0]
    if raw == after:
        raw = after.split(';\r\nvar SYSTEM_PROMPT', 1)[0]
    raw = raw.strip()
    if raw.endswith(';'):
        raw = raw[:-1]
    return json.loads(raw)


# 动态计算注安专区内置题量（客观题按1题计、案例按小问计），自动同步外层入口副标题题数
za_builtin_cnt = 227
try:
    zdata = None
    za_dir = os.path.join(base, 'za-app')
    ext_files = sorted([f for f in os.listdir(za_dir) if f.startswith('data.') and f.endswith('.js')]) if os.path.isdir(za_dir) else []
    if ext_files:
        zext = open(os.path.join(za_dir, ext_files[0]), encoding='utf-8').read()
        zdata = _parse_za_data_from_js(zext)
    elif os.path.isfile(os.path.join(za_dir, 'index.html')):
        zh = open(os.path.join(za_dir, 'index.html'), encoding='utf-8').read()
        zdata = _parse_za_data_from_js(zh)
    if zdata:
        za_builtin_cnt = sum(len(q['subs']) if q.get('type') == 'case' else 1 for q in zdata.get('questions', []))
        print('注安专区内置题量(我考口径): %d 题' % za_builtin_cnt)
except Exception as e:
    print('读取注安内置题量失败，回退 227:', e)

tpl = tpl.replace('__ZA_BUILTIN_WK_COUNT__', str(za_builtin_cnt))

# worker 以 JSON 字符串安全内联（避免 </script> 截断）
worker_safe = worker.replace('</script', '<\\/script')

# 1. 离线单文件版：完整内嵌所有题库与 PDF/Zip 引擎，防爆手机/断网环境可独立使用
out = tpl.replace('/*__JSZIP__*/', jszip) \
         .replace('/*__PDFJS__*/', pdfjs) \
         .replace('/*__PDFWORKER__*/', worker_safe) \
         .replace('/*__BANK_DATA__*/', bank) \
         .replace('/*__QGEN__*/', qgen)

standalone = os.path.join(base, '我考-智能刷题系统.html')
open(standalone, 'w', encoding='utf-8').write(out)

# 2. Netlify 线上极速版：HTML 壳极小（仅骨架+CSS）；
#    两个主业务 script 块（BANK_DATA+主业务 / src_qgen.js+登录启动）合并为带内容哈希的 assets/app.<hash>.js；
#    PDF/JSZip 库不内联首屏，用户导入资料时按需加载。
deploy_dir = os.path.join(base, 'deploy')
os.makedirs(deploy_dir, exist_ok=True)
assets_dir = os.path.join(deploy_dir, 'assets')
if os.path.isdir(assets_dir):
    shutil.rmtree(assets_dir)
os.makedirs(assets_dir, exist_ok=True)

end_body_pos = out.rfind('</body>')
if end_body_pos < 0:
    raise RuntimeError('未找到 </body>')
m_start = re.search(r'<script[^>]*>\s*const BANK_DATA\s*=', out)
if not m_start:
    raise RuntimeError('未找到 BANK_DATA 起始 script 块')
region_start = m_start.start()
region = out[region_start:end_body_pos]
blocks = list(re.finditer(r'<script[^>]*>([\s\S]*?)</script>', region))
if len(blocks) != 2:
    raise RuntimeError('预期主业务 script 块数量为 2，实际为 %d' % len(blocks))
combined_inner = '\n;\n'.join(b.group(1) for b in blocks)
app_hash = hashlib.sha256(combined_inner.encode('utf-8')).hexdigest()[:10]
app_file = 'app.' + app_hash + '.js'
open(os.path.join(assets_dir, app_file), 'w', encoding='utf-8').write(combined_inner)

shutil.copy2(os.path.join(base, 'vendor', 'jszip.min.js'), os.path.join(assets_dir, 'jszip.min.js'))
shutil.copy2(os.path.join(base, 'vendor', 'pdf.min.js'), os.path.join(assets_dir, 'pdf.min.js'))
shutil.copy2(os.path.join(base, 'vendor', 'pdf.worker.min.js'), os.path.join(assets_dir, 'pdf.worker.min.js'))

deploy_tpl = tpl
deploy_tpl = re.sub(r'<script>\s*/\*__JSZIP__\*/\s*</script>', '', deploy_tpl)
deploy_tpl = re.sub(r'<script>\s*/\*__PDFJS__\*/\s*</script>', '', deploy_tpl)
deploy_tpl = re.sub(r'<script id="pdfWorkerCode"[^>]*>\s*/\*__PDFWORKER__\*/\s*</script>', '', deploy_tpl)

t_end_body = deploy_tpl.rfind('</body>')
t_m_start = re.search(r'<script[^>]*>\s*/\*__BANK_DATA__\*/', deploy_tpl)
if not t_m_start:
    raise RuntimeError('模板未找到 BANK_DATA 占位 script 块')
t_region = deploy_tpl[t_m_start.start():t_end_body]
t_blocks = list(re.finditer(r'<script[^>]*>[\s\S]*?</script>', t_region))
if len(t_blocks) != 2:
    raise RuntimeError('模板主 script 块数量异常: %d' % len(t_blocks))
span_end = t_m_start.start() + t_blocks[-1].end()
deploy_tpl = deploy_tpl[:t_m_start.start()] + '<script src="assets/' + app_file + '"></script>' + deploy_tpl[span_end:]
deploy_tpl = deploy_tpl.replace('</head>', '<link rel="preload" href="assets/' + app_file + '" as="script">\n</head>', 1)

assert deploy_tpl.count('assets/' + app_file) == 2, 'app preload+script tag count mismatch'
assert 'id="pdfWorkerCode"' not in deploy_tpl and '/*__JSZIP__*/' not in deploy_tpl and '/*__PDFJS__*/' not in deploy_tpl
assert '/*__BANK_DATA__*/' not in deploy_tpl and '/*__QGEN__*/' not in deploy_tpl

open(os.path.join(deploy_dir, 'index.html'), 'w', encoding='utf-8').write(deploy_tpl)

# Netlify 原生 _headers：带哈希的静态文件强缓存一年，重新打开零下载
headers_txt = '/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n/za/data*\n  Cache-Control: public, max-age=31536000, immutable\n'
open(os.path.join(deploy_dir, '_headers'), 'w', encoding='utf-8').write(headers_txt)
print('线上瘦身版 index.html: %.1f KB（外链 %s）' % (len(deploy_tpl.encode('utf-8')) / 1024, app_file))

# 复制 PWA 清单、图标与新版 Service Worker 到发布目录
pwa_dir = os.path.join(base, 'pwa')
for name in os.listdir(pwa_dir):
    shutil.copy2(os.path.join(pwa_dir, name), os.path.join(deploy_dir, name))

# 复制 OCR 引擎资源（独立目录、按需加载，不内联进 HTML）
ocr_src = os.path.join(base, 'vendor', 'ocr-assets')
ocr_dst = os.path.join(deploy_dir, 'ocr-assets')
if os.path.isdir(ocr_dst):
    shutil.rmtree(ocr_dst)
shutil.copytree(ocr_src, ocr_dst)

# 单文件离线版旁边同步一份，保证离线 OCR 可用
ocr_standalone = os.path.join(base, 'ocr-assets')
if os.path.isdir(ocr_standalone):
    shutil.rmtree(ocr_standalone)
shutil.copytree(ocr_src, ocr_standalone)

# 注安一穿四专区（/za/ 同源子应用，独立 Service Worker 与离线缓存）
za_src = os.path.join(base, 'za-app')
if os.path.isdir(za_src):
    za_dst = os.path.join(deploy_dir, 'za')
    if os.path.isdir(za_dst):
        shutil.rmtree(za_dst)
    shutil.copytree(za_src, za_dst)
    print('已复制注安专区 za-app -> deploy/za（%d 个文件）' % len(os.listdir(za_dst)))

print('构建完成: deploy/index.html, 大小 %.1f KB' % (os.path.getsize(os.path.join(deploy_dir, 'index.html')) / 1024))
