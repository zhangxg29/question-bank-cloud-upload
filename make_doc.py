# -*- coding: utf-8 -*-
import os
from docx import Document
from docx.shared import Pt, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn

doc = Document()

# 页面设置 A4 上下左右 2.5cm
sec = doc.sections[0]
sec.page_width = Cm(21.0)
sec.page_height = Cm(29.7)
sec.top_margin = Cm(2.5)
sec.bottom_margin = Cm(2.5)
sec.left_margin = Cm(2.5)
sec.right_margin = Cm(2.5)

# 正文默认样式
normal = doc.styles['Normal']
normal.font.name = 'Times New Roman'
normal.font.size = Pt(12)
normal._element.rPr.rFonts.set(qn('w:eastAsia'), '宋体')

def set_run(run, cn='宋体', en='Times New Roman', size=12, bold=False, color=None):
    run.font.name = en
    run._element.rPr.rFonts.set(qn('w:eastAsia'), cn)
    run.font.size = Pt(size)
    run.font.bold = bold
    if color:
        from docx.shared import RGBColor
        run.font.color.rgb = RGBColor.from_string(color)

def title(text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(18)
    r = p.add_run(text)
    set_run(r, cn='黑体', size=18, bold=True)
    return p

def h1(text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(6)
    r = p.add_run(text)
    set_run(r, cn='黑体', size=16, bold=True)
    return p

def body(text, indent=True):
    p = doc.add_paragraph()
    p.paragraph_format.line_spacing = 1.5
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    if indent:
        p.paragraph_format.first_line_indent = Pt(24)
    r = p.add_run(text)
    set_run(r, cn='宋体', size=12)
    return p

def bullet(label, text):
    p = doc.add_paragraph()
    p.paragraph_format.line_spacing = 1.5
    p.paragraph_format.left_indent = Pt(24)
    p.paragraph_format.space_after = Pt(0)
    if label:
        r1 = p.add_run(label)
        set_run(r1, cn='宋体', size=12, bold=True)
    r2 = p.add_run(text)
    set_run(r2, cn='宋体', size=12)
    return p

# ===== 正文 =====
title('智能刷题系统使用说明')

h1('一、系统简介')
body('本系统为天然气输气工技能鉴定专用在线刷题与模拟考试工具，收录理论题库三千余道，涵盖公共基础知识及初级、中级、高级、技师、高级技师五个等级，并附实操项目卡片。系统支持手机、平板、电脑等多种设备通过浏览器访问，做题进度与考试成绩自动云端保存。')

h1('二、访问方式')
bullet('网站地址：', 'https://bright-arithmetic-87887a.netlify.app/')
body('在手机、平板或电脑浏览器中输入上述网址即可打开，建议收藏以备日常练习。', indent=True)

h1('三、登录与数据同步')
body('打开系统后，在登录框输入本人姓名作为昵称（部门内保持唯一），点击进入即可。首次登录自动建立账号，此后在任意设备输入同一昵称，均可续接此前的做题进度、错题本与收藏内容，无需重复练习。')

h1('四、主要功能')
bullet('1. 等级选择：', '按初级、中级、高级、技师、高级技师分别练习，各等级题库均包含公共基础部分。')
bullet('2. 章节刷题：', '可按章节、题型筛选题目；支持答题模式与背题模式，顺序练习、随机练习、错题重练和收藏练习。')
bullet('3. 模拟考试：', '系统自动组卷，单选、判断、多选按比例搭配，带倒计时与答题卡，交卷后即时出分。')
bullet('4. 错题与收藏：', '答错题目自动进入错题本，可随时收藏重点题目，便于考前集中复习。')
bullet('5. 实操项目：', '提供各等级实操项目卡片，用于操作流程与要点记忆。')

h1('五、管理员账号')
body('管理员可查看部门全体人员的注册情况、做题数量、正确率及历次考试成绩。登录方式如下：')
bullet('登录昵称：', '滨州管道')
bullet('管理员密码：', '123')
body('在登录框输入上述昵称后，页面会弹出密码输入框，填写密码进入管理面板即可查看全员数据；退出管理后恢复普通使用状态。')

h1('六、注意事项')
bullet('1. ', '昵称请使用本人真实姓名或固定称呼，避免与他人重复，以免进度混淆。')
bullet('2. ', '做题与交卷时请保持网络连接正常，确保成绩与进度成功上传。')
bullet('3. ', '本系统题库以输气工技能鉴定理论与实操内容为准，仅供部门内部练习使用。')

out = os.path.join(r'E:\桌面', '智能刷题系统使用说明.docx')
doc.save(out)
print('已保存:', out)
