# -*- coding: utf-8 -*-
"""
解析输气工理论题库 Word -> 结构化 JSON
支持: 单选 / 多选 / 判断
"""
import docx, os, re, json, sys

SRC = r'C:\Users\HP\Doubao\chats\2026-11-05\new-chat-1\题库原始\理论\理论'
OUT = r'C:\Users\HP\Doubao\chats\2026-11-05\new-chat-1\bank.json'

# 等级映射（文件名 -> level）
LEVEL_MAP = {
    '输气工通用基础知识.docx': ('common', '公共基础'),
    '初级理论题目.docx':       ('junior', '初级'),
    '中级理论题目.docx':       ('middle', '中级'),
    '高级理论题目.docx':       ('senior', '高级'),
    '技师理论题目.docx':       ('technician', '技师'),
    '高级技师理论题目.docx':   ('senior_tech', '高级技师'),
}

q_re   = re.compile(r'^\s*(\d+)、\s*@?\[T\]([A-Z]{2}\d{3})\s+\d+\s+(\d+)\s+(\d+)\s*$')
sec_re = re.compile(r'^\s*([A-Z]{2}\d{3})\s*(.*?)[（(]共\s*\d+\s*题[)）]\s*$')
opt_re = re.compile(r'^([A-E])[、．\.]\s*(.+)$')
ans_re = re.compile(r'^\s*\[D\](.+?)\[D/\]\s*$')
fix_re = re.compile(r'^正确答案[：:]\s*(.+)$')

def parse_doc(path, level_code, level_name):
    doc = docx.Document(path)
    paras = [p.text.strip() for p in doc.paragraphs]
    questions = []
    cur_sec_code = ''
    cur_sec_name = ''
    cur = None  # 当前题
    state = 'idle'  # idle / stem / options / wait_ans

    def flush():
        nonlocal cur
        if cur and cur.get('answer'):
            questions.append(cur)
        cur = None

    for raw in paras:
        s = raw.strip()
        if not s:
            continue
        # 章节标题
        m_sec = sec_re.match(s)
        if m_sec:
            flush()
            cur_sec_code = m_sec.group(1)
            cur_sec_name = m_sec.group(2).strip()
            state = 'idle'
            continue
        # 题号
        m_q = q_re.match(s)
        if m_q:
            flush()
            qno, sec_code, qtype, diff = m_q.groups()
            # 题型: 1=单选 2=判断 3=多选
            type_map = {'1': 'single', '2': 'judge', '3': 'multiple'}
            cur = {
                'sec_code': sec_code,
                'sec_name': cur_sec_name,
                'level': level_code,
                'level_name': level_name,
                'kind': 'theory',
                'type': type_map.get(qtype, 'single'),
                'difficulty': int(diff),
                'stem': '',
                'options': [],   # [{'k':'A','t':'..'}]
                'answer': '',
                'fix': '',       # 判断题纠错说明
            }
            state = 'stem'
            continue
        if cur is None:
            continue
        # 题干 / 选项 / 答案
        if state in ('stem', 'options'):
            m_opt = opt_re.match(s)
            if m_opt:
                cur['options'].append({'k': m_opt.group(1), 't': m_opt.group(2).strip()})
                state = 'options'
                continue
            if s == '[T/]':
                state = 'wait_ans'
                continue
            m_fix = fix_re.match(s)
            if m_fix:
                cur['fix'] = m_fix.group(1).strip()
                continue
            # 普通文本 = 题干
            cur['stem'] += ('\n' if cur['stem'] else '') + s
            continue
        if state == 'wait_ans':
            m_ans = ans_re.match(s)
            if m_ans:
                a = m_ans.group(1).strip()
                cur['answer'] = a
                state = 'idle'
                continue
            m_fix = fix_re.match(s)
            if m_fix:
                cur['fix'] = m_fix.group(1).strip()
                continue
    flush()
    return questions

all_q = []
stats = {}
for fname, (lvl, lname) in LEVEL_MAP.items():
    p = os.path.join(SRC, fname)
    if not os.path.exists(p):
        print(f"[跳过] {fname} 不存在")
        continue
    qs = parse_doc(p, lvl, lname)
    by_type = {}
    for q in qs:
        by_type[q['type']] = by_type.get(q['type'], 0) + 1
    stats[lname] = {'total': len(qs), **by_type}
    all_q.extend(qs)
    print(f"{lname}: {len(qs)}题  分布={by_type}")

# 给每题分配唯一ID
for i, q in enumerate(all_q, 1):
    q['id'] = f"Q{i:05d}"

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump({'meta': {'job': '输气工', 'total': len(all_q)}, 'questions': all_q}, f, ensure_ascii=False, indent=1)

print(f"\n合计: {len(all_q)} 题 -> {OUT}")
print(f"\n抽样前3题:")
for q in all_q[:3]:
    print(json.dumps(q, ensure_ascii=False, indent=2))
