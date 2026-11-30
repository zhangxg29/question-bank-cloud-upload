# -*- coding: utf-8 -*-
import os, json
base = os.path.dirname(os.path.abspath(__file__))
tpl = open(os.path.join(base, 'app-template.html'), encoding='utf-8').read()
bank = open(os.path.join(base, 'bank-data.js'), encoding='utf-8').read()
jszip = open(os.path.join(base, 'vendor', 'jszip.min.js'), encoding='utf-8').read()
pdfjs = open(os.path.join(base, 'vendor', 'pdf.min.js'), encoding='utf-8').read()
worker = open(os.path.join(base, 'vendor', 'pdf.worker.min.js'), encoding='utf-8').read()
qgen = open(os.path.join(base, 'src_qgen.js'), encoding='utf-8').read()

# worker 以 JSON 字符串安全内联（避免 </script> 截断）
worker_safe = worker.replace('</script', '<\\/script')

out = tpl.replace('/*__JSZIP__*/', jszip) \
         .replace('/*__PDFJS__*/', pdfjs) \
         .replace('/*__PDFWORKER__*/', worker_safe) \
         .replace('/*__BANK_DATA__*/', bank) \
         .replace('/*__QGEN__*/', qgen)

# 单文件离线版
standalone = os.path.join(base, '我考-智能刷题系统.html')
open(standalone, 'w', encoding='utf-8').write(out)

# Netlify 发布目录
deploy_dir = os.path.join(base, 'deploy')
os.makedirs(deploy_dir, exist_ok=True)
open(os.path.join(deploy_dir, 'index.html'), 'w', encoding='utf-8').write(out)

# 复制 PWA 清单与图标到发布目录
import shutil
pwa_dir = os.path.join(base, 'pwa')
for name in os.listdir(pwa_dir):
    shutil.copy2(os.path.join(pwa_dir, name), os.path.join(deploy_dir, name))

# 复制 OCR 引擎资源（独立目录、按需加载，不内联进 HTML）
ocr_src = os.path.join(base, 'vendor', 'ocr-assets')
ocr_dst = os.path.join(deploy_dir, 'ocr-assets')
if os.path.isdir(ocr_dst): shutil.rmtree(ocr_dst)
shutil.copytree(ocr_src, ocr_dst)

# 单文件离线版旁边同步一份，保证离线 OCR 可用
ocr_standalone = os.path.join(base, 'ocr-assets')
if os.path.isdir(ocr_standalone): shutil.rmtree(ocr_standalone)
shutil.copytree(ocr_src, ocr_standalone)

print('构建完成: deploy/index.html, 大小 %.1f KB' % (os.path.getsize(os.path.join(deploy_dir, 'index.html')) / 1024))
