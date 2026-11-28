import docx, os, sys
d = r'C:\Users\HP\Doubao\chats\2026-11-05\new-chat-1\题库原始\理论\理论'

def dump(name, n=80):
    p = os.path.join(d, name)
    print(f"\n========== {name} ==========")
    doc = docx.Document(p)
    for i, para in enumerate(doc.paragraphs[:n]):
        t = para.text.strip()
        if t:
            print(f"[{i}] {t[:120]}")

dump('初级理论题目.docx', 100)
dump('输气工通用基础知识.docx', 80)
dump('高级技师理论题目.docx', 60)
dump('中级实操.docx', 40)
