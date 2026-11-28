# -*- coding: utf-8 -*-
"""把 bank.json + practical.json 合并成 bank-data.js，并做数据清洗"""
import json, os, re
base = r'C:\Users\HP\Doubao\chats\2026-11-05\new-chat-1'
bank = json.load(open(os.path.join(base, 'bank.json'), encoding='utf-8'))
prac = json.load(open(os.path.join(base, 'practical.json'), encoding='utf-8'))

fixed = 0
no_opt = 0
for q in bank['questions']:
    # 1) answer 是 √/× 但 type 不是 judge 的，强制改为判断题
    if q['answer'] in ('√','×') and q['type'] != 'judge':
        q['type'] = 'judge'
        q['options'] = []
        fixed += 1
    # 2) 单选/多选但选项为空或选项数异常
    if q['type'] in ('single','multiple'):
        valid = [o for o in q['options'] if o['t'].strip()]
        if len(valid) < 2:
            q['no_options'] = True
            no_opt += 1

print(f"修复判断题误判: {fixed} 题")
print(f"选项缺失(将在UI提示): {no_opt} 题")

job = {
    'name': '输气工',
    'theory': bank['questions'],
    'practical': prac['items'],
}
data = {
    'version': '1.1',
    'jobs': [job],
    'levels': [
        {'code':'common','name':'公共基础','shared':True},
        {'code':'junior','name':'初级'},
        {'code':'middle','name':'中级'},
        {'code':'senior','name':'高级'},
        {'code':'technician','name':'技师'},
        {'code':'senior_tech','name':'高级技师'},
    ],
    'levelOrder': ['common','junior','middle','senior','technician','senior_tech'],
}
out = os.path.join(base, 'bank-data.js')
with open(out, 'w', encoding='utf-8') as f:
    f.write('const BANK_DATA = ')
    json.dump(data, f, ensure_ascii=False, separators=(',',':'))
    f.write(';')
print('总题数:', len(job['theory']), ' 实操项目:', len(job['practical']))
print('文件大小: %.1f KB' % (os.path.getsize(out)/1024))
