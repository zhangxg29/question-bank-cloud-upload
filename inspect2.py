import docx, os, re
from collections import Counter

d = r'C:\Users\HP\Doubao\chats\2026-11-05\new-chat-1\题库原始\理论\理论'

# 匹配题号行: 1、@[T]BA001 5 1 3  或  1、[T]BA001 5 1 3
q_re = re.compile(r'^\s*(\d+)、\s*@?\[T\]([A-Z]{2}\d{3})\s+(\d+)\s+(\d+)\s+(\d+)')
# 章节标题: BA001 xxx(共N题)  或  AA002xxx(共5题)
sec_re = re.compile(r'^\s*([A-Z]{2}\d{3})\s*(.*?)[（(]共\s*(\d+)\s*题[)）]')
# 答案行
ans_re = re.compile(r'^\s*\[D\](.+?)\[D/\]\s*$')

for fname in sorted(os.listdir(d)):
    if not fname.endswith('.docx'): continue
    p = os.path.join(d, fname)
    print(f"\n========== {fname} ==========")
    try:
        doc = docx.Document(p)
    except Exception as e:
        print("  打不开:", e); continue
    paras = [pa.text for pa in doc.paragraphs]
    secs = []
    qs = []
    cur_sec = None
    cur_opts = []
    cur_ans = None
    cur_stem = []
    state = 0  # 0=空, 1=题干收集, 2=选项收集, 3=等答案
    for t in paras:
        s = t.strip()
        if not s: continue
        m_sec = sec_re.match(s)
        if m_sec:
            if cur_sec: secs.append((cur_sec[0], cur_sec[1], cur_sec[2]))
            cur_sec = (m_sec.group(1), m_sec.group(2), int(m_sec.group(3)))
            state=0; continue
        m_q = q_re.match(s)
        if m_q:
            # 存上一题
            if state>=2 and cur_ans is not None:
                qs.append((cur_sec[0] if cur_sec else '??', m_q.group(2), int(m_q.group(4)), cur_ans))
            cur_sec_code = m_q.group(2)[:2]
            cur_opts=[]; cur_stem=[]; cur_ans=None
            state=1
            continue
        if state==1:
            # 选项行?
            if re.match(r'^[A-E][、．\.]', s):
                state=2; cur_opts.append(s); continue
            # [T/] 题干结束
            if s=='[T/]':
                state=2; continue
            cur_stem.append(s); continue
        if state==2:
            if re.match(r'^[A-E][、．\.]', s):
                cur_opts.append(s); continue
            if s=='[T/]': continue
            m_ans = ans_re.match(s)
            if m_ans:
                cur_ans = m_ans.group(1).strip()
                state=0
                continue
    print(f"  章节数: {len(secs)}, 解析到题目数: {len(qs)}")
    pref = Counter(s[0][:2] for s in secs)
    print(f"  章节前缀分布: {dict(pref)}")
    # 题型 = qs里第三个字段
    type_c = Counter(q[2] for q in qs)
    diff_c = Counter()
    # 重新按 (章前缀, 题型) 统计
    print(f"  题型分布(1=单选/2=判断/3=多选): {dict(type_c)}")
    # 答案样本
    ans_sample = Counter(q[3][:3] for q in qs[:200])
    print(f"  答案样本(前200题): {dict(list(ans_sample.items())[:10])}")
