# -*- coding: utf-8 -*-
import os
# 以脚本所在目录为基准，兼容 Windows 本地与 Netlify 云端(Linux)
base = os.path.dirname(os.path.abspath(__file__))
tpl = open(os.path.join(base, 'app-template.html'), encoding='utf-8').read()
bank = open(os.path.join(base, 'bank-data.js'), encoding='utf-8').read()
out = tpl.replace('/*__BANK_DATA__*/', bank)

# 单文件离线版
standalone = os.path.join(base, '我考-智能刷题系统.html')
open(standalone, 'w', encoding='utf-8').write(out)

# Netlify 发布目录
deploy_dir = os.path.join(base, 'deploy')
os.makedirs(deploy_dir, exist_ok=True)
open(os.path.join(deploy_dir, 'index.html'), 'w', encoding='utf-8').write(out)

print('构建完成: deploy/index.html, 大小 %.1f KB' % (os.path.getsize(os.path.join(deploy_dir, 'index.html')) / 1024))
