# -*- coding: utf-8 -*-
"""解析实操项目 docx -> 操作项目卡"""
import docx, os, re, json

SRC = r'C:\Users\HP\Doubao\chats\2026-11-05\new-chat-1\题库原始\理论\理论'
OUT = r'C:\Users\HP\Doubao\chats\2026-11-05\new-chat-1\practical.json'

# 文件名 -> (level, level_name, 等级码)
FILES = {
    '初级实操题目.docx': ('junior', '初级', '5'),
    '中级实操.docx':     ('middle', '中级', '4'),
    '高级实操题目.docx': ('senior', '高级', '3'),
}

# 项目标题行: "4 AA001 投用高级孔板阀"  或 "4 AA002收清管器操作"
title_re = re.compile(r'^\s*(\d)\s+([A-Z]{2}\d{3})\s*(.+?)\s*$')

def parse_practical(path, level, level_name):
    doc = docx.Document(path)
    # 把 body 里段落和表格按顺序混排
    from docx.document import Document as _Doc
    from docx.oxml.table import CT_Tbl
    from docx.oxml.text.paragraph import CT_P
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    def iter_block_items(parent):
        for child in parent.element.body.iterchildren():
            if isinstance(child, CT_P):
                yield Paragraph(child, parent)
            elif isinstance(child, CT_Tbl):
                yield Table(child, parent)

    items = []
    cur = None
    section = None  # 'prep' / 'content' / 'time' / 'form' / 'score'
    for block in iter_block_items(doc):
        if isinstance(block, Paragraph):
            s = block.text.strip()
            if not s: continue
            m = title_re.match(s)
            if m and ('一、' not in s and '二、' not in s and '三、' not in s):
                if cur: items.append(cur)
                code = m.group(2)
                cur = {
                    'level': level, 'level_name': level_name,
                    'kind': 'practical',
                    'sec_code': code,
                    'title': m.group(3).strip(),
                    'content': [],   # 考核内容
                    'time': '',      # 考核时间
                    'form': '',      # 考核形式
                    'score_table': [],
                }
                section = None
                continue
            if cur is None: continue
            if s.startswith('一、') or '准备要求' in s:
                section = 'prep'; continue
            if s.startswith('二、') or '考核要求' in s:
                section = 'content'; continue
            if s.startswith('1、考核内容') or s == '考核内容':
                section = 'content'; continue
            if s.startswith('2、考核时间') or s == '考核时间':
                section = 'time'; continue
            if s.startswith('3、考核形式') or s == '考核形式':
                section = 'form'; continue
            if s.startswith('三、') or '配分' in s:
                section = 'score'; continue
            if section == 'content':
                cur['content'].append(s)
            elif section == 'time':
                cur['time'] += (' ' if cur['time'] else '') + s
            elif section == 'form':
                cur['form'] += (' ' if cur['form'] else '') + s
        else:  # Table
            if cur is None or section != 'score': continue
            for row in block.rows:
                cells = [c.text.strip().replace('\n',' ') for c in row.cells]
                if any(cells):
                    cur['score_table'].append(cells)
    if cur: items.append(cur)
    return items

all_items = []
for fname, (lvl, lname, _code) in FILES.items():
    p = os.path.join(SRC, fname)
    if not os.path.exists(p):
        print('跳过', fname); continue
    items = parse_practical(p, lvl, lname)
    print(f"{lname}实操: {len(items)}个项目")
    for it in items[:2]:
        print('  样例:', it['sec_code'], it['title'], '| 考核内容:', ' / '.join(it['content'])[:80])
    all_items.extend(items)

# 分配ID
for i, it in enumerate(all_items, 1):
    it['id'] = f'P{i:03d}'

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump({'items': all_items}, f, ensure_ascii=False, indent=1)
print(f"\n合计实操项目: {len(all_items)} -> {OUT}")
