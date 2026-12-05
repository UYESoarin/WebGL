# -*- coding: utf-8 -*-
# 依赖: python-pptx pillow (可选 openpyxl 输出 xlsx)；网络下载改用标准库 urllib，无需 requests
# 运行: python build_ppt.py
# 产物: ThreeJS_Immersive_Scene_PPT.pptx + ThreeJS_PPT_Assets/ + Image_Source_List.csv(.xlsx)
import os, csv, io, sys, urllib.request, urllib.error
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.ns import qn

BASE = "https://image.qwenlm.ai/public_source/a0592f71-0aee-4ce0-8b8d-2a8cf2f624af/"
# (文件名, 子目录, URL, 主题, 来源站, 授权, 使用页, 用途, 核查状态)
ASSETS = [
 ("IMG-02_Ocean_GodRays_01.png","IMG-02_Ocean",BASE+"1e0b86b9f-60c8-47bf-84e9-1582023367572507.png","水下阳光光束与海床","Unsplash","Unsplash License 免费可商用","P2,P9","海洋场景参考","建议署名作者"),
 ("IMG-02_Ocean_GodRays_02.png","IMG-02_Ocean",BASE+"3e0b86b9f-60c8-47bf-84e9-1582023367574592.png","深海光束","StockCake","免费,需核对页面条款","P8","水下光束氛围参考","需核查"),
 ("IMG-02_Ocean_FishSchool_01.png","IMG-02_Ocean",BASE+"4e0b86b9f-60c8-47bf-84e9-1582023367573369.png","珊瑚礁鱼群","Unsplash","Unsplash License","P10","鱼群行为参考","建议署名作者"),
 ("IMG-02_Ocean_CoralReef_01.png","IMG-02_Ocean",BASE+"1e0b86b9f-60c8-47bf-84e9-1582023367571746.png","珊瑚与气泡","StockCake","免费,需核对条款","P9","礁区氛围参考","需核查"),
 ("IMG-03_Nature_RiverValley_01.png","IMG-03_Nature",BASE+"4e0b86b9f-60c8-47bf-84e9-1582023367579906.png","河谷航拍","Pexels","Pexels License 免费可商用","P11","河谷地形参考","可直接使用"),
 ("IMG-03_Nature_GrassField_01.png","IMG-03_Nature",BASE+"6e0b86b9f-60c8-47bf-84e9-1582023367578053.png","草甸山坡","Pexels","Pexels License","P12","草场参考","可直接使用"),
 ("IMG-03_Nature_GreenHills_01.png","IMG-03_Nature",BASE+"2e0b86b9f-60c8-47bf-84e9-1582023367578672.png","绿丘蓝天","Unsplash","Unsplash License","P12","植被参考","建议署名作者"),
 ("IMG-03_Nature_Clouds_01.png","IMG-03_Nature",BASE+"4e0b86b9f-60c8-47bf-84e9-1582023367576632.png","云海山峰","Unsplash","Unsplash License","P13","云团大气参考","建议署名作者"),
 ("IMG-04_City_Skyline_01.png","IMG-04_City",BASE+"7e0b86b9f-60c8-47bf-84e9-1582023367575058.png","夜景城市天际线","Unsplash","Unsplash License","P14","城市布局参考","建议署名作者"),
 ("IMG-04_City_NeonRain_01.png","IMG-04_City",BASE+"0e0b86b9f-60c8-47bf-84e9-1582023367577296.png","雨夜霓虹街道","Pexels","Pexels License","P15","湿路霓虹参考","可直接使用"),
 ("IMG-04_City_FuturisticBridge_01.png","IMG-04_City",BASE+"2e0b86b9f-60c8-47bf-84e9-1582023367579751.png","未来城市夜景","Pexels","Pexels License","P16","科技氛围参考","可直接使用"),
 ("IMG-05_Space_BlackHole_01.png","IMG-05_Space",BASE+"3e0b86b9f-60c8-47bf-84e9-1582023367576143.png","黑洞吸积盘科学可视化","SciTechDaily","科学新闻配图,需核查授权","P1,P17","黑洞视觉目标参考","必须核查"),
 ("IMG-05_Space_LensingDiagram_01.png","IMG-05_Space",BASE+"4e0b86b9f-60c8-47bf-84e9-1582023367571979.png","引力透镜偏折示意","NASA","公有领域","P18","透镜原理示意","可直接使用"),
 ("IMG-05_Space_Nebula_01.png","IMG-05_Space",BASE+"0e0b86b9f-60c8-47bf-84e9-1582023367579332.png","星云星空","Pixabay","Pixabay License 免费","P19","星空背景参考","可直接使用"),
 ("IMG-06_Tech_WireframeTerrain_01.png","IMG-06_Tech",BASE+"4e0b86b9f-60c8-47bf-84e9-1582023367571505.png","线框地形网格","Magnific","免费,需核对条款","P3,P20","程序化几何示意","需核查"),
 ("IMG-06_Tech_FlockingModel_01.png","IMG-06_Tech",BASE+"1e0b86b9f-60c8-47bf-84e9-1582023367572893.png","群体行为模型对比","Springer","学术图片,需引用","P21","Boids原理示意","需引用出处"),
]
BG   = RGBColor(0x0A,0x0F,0x1E); PANEL=RGBColor(0x12,0x1B,0x31)
CYAN = RGBColor(0x22,0xD3,0xEE); PURPLE=RGBColor(0x8B,0x5C,0xF6)
TXT  = RGBColor(0xE6,0xED,0xF7); MUTED=RGBColor(0x93,0xA4,0xC0)
WARN = RGBColor(0xF5,0x9E,0x0B); OK=RGBColor(0x34,0xD3,0x99)
FONT="Microsoft YaHei"; W,H=13.333,7.5

def dl():
    for name,sub,url,*_ in ASSETS:
        d=os.path.join("ThreeJS_PPT_Assets",sub); os.makedirs(d,exist_ok=True)
        p=os.path.join(d,name)
        if os.path.exists(p) and os.path.getsize(p)>10240: continue
        try:
            req=urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"})
            with urllib.request.urlopen(req,timeout=20) as r:
                data=r.read()
            open(p,"wb").write(data); print("OK ",p,len(data))
        except Exception as e:
            print("FAIL",p,type(e).__name__,e)

def img_path(name):
    for n,sub,*_ in ASSETS:
        if n==name:
            p=os.path.join("ThreeJS_PPT_ASSETS".lower() if False else "ThreeJS_PPT_Assets",sub,n)
            return p if os.path.exists(p) else None
    return None

def _ea(run):
    rPr=run._r.get_or_add_rPr()
    for tag in ("a:latin","a:ea"):
        e=rPr.find(qn(tag))
        if e is None:
            e=rPr.makeelement(qn(tag),{}); rPr.append(e)
        e.set("typeface",FONT)

def txt(shape_or_tb,items,size=14,color=TXT,space=6,align=PP_ALIGN.LEFT,anchor=MSO_ANCHOR.TOP):
    tf=shape_or_tb.text_frame if hasattr(shape_or_tb,'text_frame') else shape_or_tb
    tf.word_wrap=True; tf.vertical_anchor=anchor
    first=True
    for it in items:
        t,bold,col = it if isinstance(it,tuple) else (it,False,color)
        p=tf.paragraphs[0] if first else tf.add_paragraph(); first=False
        p.alignment=align; p.space_after=Pt(space)
        r=p.add_run(); r.text=t
        r.font.size=Pt(size); r.font.bold=bold; r.font.color.rgb=col; _ea(r)
    return tf

def box(s,x,y,w,h,fill=PANEL,line=None,lw=0.75,radius=0.06):
    sp=s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,Inches(x),Inches(y),Inches(w),Inches(h))
    sp.adjustments[0]=radius; sp.fill.solid(); sp.fill.fore_color.rgb=fill
    if line: sp.line.color.rgb=line; sp.line.width=Pt(lw)
    else: sp.line.fill.background()
    sp.shadow.inherit=False; return sp

def rect(s,x,y,w,h,fill):
    sp=s.shapes.add_shape(MSO_SHAPE.RECTANGLE,Inches(x),Inches(y),Inches(w),Inches(h))
    sp.fill.solid(); sp.fill.fore_color.rgb=fill; sp.line.fill.background(); sp.shadow.inherit=False; return sp

def pic_cover(s,path,x,y,w,h):
    try:
        from PIL import Image; iw,ih=Image.open(path).size
    except Exception: iw,ih=16,9
    ar_i,ar_b=iw/ih,w/h
    pic=s.shapes.add_picture(path,Inches(x),Inches(y),Inches(w),Inches(h))
    if ar_i>ar_b: c=1-ar_b/ar_i; pic.crop_left=c/2; pic.crop_right=c/2
    else: c=1-ar_i/ar_b; pic.crop_top=c/2; pic.crop_bottom=c/2
    return pic

def photo(s,key,x,y,w,h,caption=None):
    p=img_path(key) if key else None
    if p:
        pic_cover(s,p,x,y,w,h)
        if caption:
            cb=box(s,x,y+h-0.34,w,0.34,fill=RGBColor(0x05,0x08,0x10))
            txt(cb,[(caption+"  ·  参考素材,非项目运行截图",False,MUTED)],9,anchor=MSO_ANCHOR.MIDDLE)
    else:
        b=box(s,x,y,w,h,fill=PANEL,line=CYAN)
        txt(b,[(f"【图片占位】{key}",True,CYAN),("素材下载失败,请手动放入 ThreeJS_PPT_Assets/",False,MUTED)],12,anchor=MSO_ANCHOR.MIDDLE,align=PP_ALIGN.CENTER)

def header(s,i,n,kicker,title):
    rect(s,0,0,W,0.06,CYAN)
    t=box(s,0.6,0.34,11.2,0.3,fill=BG); txt(t,[(kicker,True,CYAN)],12)
    tb=s.shapes.add_textbox(Inches(0.6),Inches(0.62),Inches(11.6),Inches(0.75))
    txt(tb,[(title,True,TXT)],27)
    f=box(s,0.6,7.08,12.1,0.3,fill=BG)
    txt(f,[("Three.js 沉浸式多主题场景渲染系统 · 课程汇报        %d / %d"%(i+1,n),False,MUTED)],9)

def newslide(prs): return prs.slides.add_slide(prs.slide_layouts[6])

def bgfull(s): rect(s,0,0,W,H,BG)

# ---------- 各版式 ----------
def cover(prs,sp,n=25):
    s=newslide(prs); bgfull(s)
    photo(s,sp["img"],6.1,0,7.233,7.5)
    rect(s,6.1,0,0.06,7.5,CYAN)
    t=box(s,0.7,1.5,5.2,0.4,fill=BG); txt(t,[("课程综合实验 · 实时三维渲染 · 2026-12",True,CYAN)],13)
    tb=s.shapes.add_textbox(Inches(0.7),Inches(2.0),Inches(5.3),Inches(2.2))
    txt(tb,[(sp["title"],True,TXT),(" ",False,TXT)],36)
    tb2=s.shapes.add_textbox(Inches(0.7),Inches(3.9),Inches(5.3),Inches(0.6))
    txt(tb2,[(sp["sub"],False,MUTED)],16)
    x=0.7
    for tag in sp["tags"]:
        w=0.42+0.135*len(tag)
        b=box(s,x,4.7,w,0.42,fill=PANEL,line=CYAN); txt(b,[(tag,True,CYAN)],11,anchor=MSO_ANCHOR.MIDDLE,align=PP_ALIGN.CENTER); x+=w+0.18
    tb3=s.shapes.add_textbox(Inches(0.7),Inches(5.6),Inches(5.2),Inches(1.2))
    txt(tb3,[(sp["note"],False,MUTED)],11,space=4)

def bullets(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    lw=sp.get("leftw",6.4)
    tb=s.shapes.add_textbox(Inches(0.6),Inches(1.55),Inches(lw),Inches(5.3))
    items=[]
    for head,body in sp["items"]:
        items.append(("▍ "+head,True,CYAN)); items.append((body,False,TXT))
    txt(tb,items,13,space=7)
    if sp.get("img"): photo(s,sp["img"],0.6+lw+0.25,1.55,W-(0.85+lw),5.3,sp.get("imgcap"))

def cards(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    cols=sp.get("cols",2); cw=(12.1-(cols-1)*0.25)/cols; ch=sp.get("ch",2.55); y0=1.55
    for j,(t,body) in enumerate(sp["cards"]):
        r,c=divmod(j,cols); x=0.6+c*(cw+0.25); y=y0+r*(ch+0.25)
        b=box(s,x,y,cw,ch); rect(s,x,y,0.05,ch,PURPLE)
        tf=b.text_frame; txt(tf,[(t,True,CYAN),(body,False,TXT)],12,space=5)
    if sp.get("img"): photo(s,sp["img"],0.6+cols*(cw+0.25)+0.1,1.55,W-(0.8+cols*(cw+0.25)),ch*len(sp['cards'])/cols+0.25,sp.get("imgcap"))

def bigimg(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    photo(s,sp["img"],0.6,1.5,7.6,5.35,sp.get("imgcap"))
    tb=s.shapes.add_textbox(Inches(8.45),Inches(1.55),Inches(4.3),Inches(5.3))
    items=[]
    for head,body in sp["items"]:
        items.append(("▍ "+head,True,CYAN)); items.append((body,False,TXT))
    txt(tb,items,12,space=6)

def table(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    rows=sp["rows"]; nr,nc=len(rows),len(rows[0])
    tw=sp.get("tw",12.1); gt=s.shapes.add_table(nr,nc,Inches(0.6),Inches(1.55),Inches(tw),Inches(0.42*nr)).table
    for c in range(nc): gt.columns[c].width=Emu(int(Inches(tw)*sp["w"][c]))
    for r in range(nr):
        for c in range(nc):
            cell=gt.cell(r,c); cell.fill.solid()
            cell.fill.fore_color.rgb=RGBColor(0x18,0x24,0x3E) if r==0 else (PANEL if r%2 else RGBColor(0x0E,0x16,0x28))
            cell.vertical_anchor=MSO_ANCHOR.MIDDLE
            col=CYAN if r==0 else TXT
            txt(cell,[(str(rows[r][c]),r==0,col)],11,space=0)
    if sp.get("note"):
        b=box(s,0.6,1.6+0.44*nr,12.1,0.5,fill=RGBColor(0x2A,0x1E,0x08),line=WARN)
        txt(b,[("⚠ "+sp["note"],True,WARN)],11,anchor=MSO_ANCHOR.MIDDLE)

def flow(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    steps=sp["steps"]; n_=len(steps); gap=0.22; cw=(12.1-(n_-1)*gap)/n_
    for j,(t,body) in enumerate(steps):
        x=0.6+j*(cw+gap); b=box(s,x,1.6,cw,1.55); rect(s,x,1.6,cw,0.05,CYAN)
        txt(b,[("%d"%(j+1),True,PURPLE),(t,True,CYAN),(body,False,TXT)],10.5,space=2)
    if sp.get("items"):
        tb=s.shapes.add_textbox(Inches(0.6),Inches(3.4),Inches(12.1),Inches(3.4))
        items=[]
        for head,body in sp["items"]:
            items.append(("▍ "+head,True,CYAN)); items.append((body,False,TXT))
        txt(tb,items,12,space=6)
    if sp.get("img"): photo(s,sp["img"],8.9,3.4,3.8,3.35,sp.get("imgcap"))

def layers(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    y=1.6
    for name,body,col in sp["layers"]:
        b=box(s,0.6,y,6.9,1.18); rect(s,0.6,y,0.07,1.18,RGBColor.from_string(col))
        txt(b,[(name,True,RGBColor.from_string(col)),(body,False,TXT)],12,space=3)
        y+=1.32
    tb=s.shapes.add_textbox(Inches(7.8),Inches(1.6),Inches(4.9),Inches(5.2))
    items=[]
    for head,body in sp["items"]:
        items.append(("▍ "+head,True,CYAN)); items.append((body,False,TXT))
    txt(tb,items,12,space=6)

def shots(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    labels=sp["labels"]; cols=3; cw=(12.1-0.5)/cols; ch=2.35
    for j,t in enumerate(labels):
        r,c=divmod(j,cols); x=0.6+c*(cw+0.25); y=1.6+r*(ch+0.25)
        b=box(s,x,y,cw,ch,fill=RGBColor(0x0E,0x16,0x28),line=WARN)
        txt(b,[("【待替换】",True,WARN),(t,True,TXT),("占位框:运行 npm run dev 后截取实际画面",False,MUTED)],12,anchor=MSO_ANCHOR.MIDDLE,align=PP_ALIGN.CENTER)
    nb=box(s,0.6,6.35,12.1,0.5,fill=RGBColor(0x2A,0x1E,0x08),line=WARN)
    txt(nb,[("真实性说明:README 4.2 明确要求以工程包实际运行截图替换占位;本页不使用任何网络图片冒充项目成果。",True,WARN)],11,anchor=MSO_ANCHOR.MIDDLE)

def refs(prs,sp,i=0,n=25):
    s=newslide(prs); bgfull(s); header(s,i,n,sp["kicker"],sp["title"])
    tb=s.shapes.add_textbox(Inches(0.6),Inches(1.5),Inches(12.1),Inches(5.4))
    txt(tb,[(t,False,TXT) for t in sp["items"]],11.5,space=5)

# ---------- 幻灯片内容 ----------
def build():
    prs=Presentation(); prs.slide_width=Inches(W); prs.slide_height=Inches(H)
    N=25; i=0
    cover(prs,dict(img="IMG-05_Space_BlackHole_01.png",
        title="Three.js 沉浸式\n多主题场景渲染系统",
        sub="Immersive Multi-Scene Rendering System",
        tags=["WebGL 2.0","Three.js","React Three Fiber","GLSL","TypeScript"],
        note="基于浏览器实时渲染的海洋 · 自然 · 城市 · 黑洞四类主题场景\n课程综合实验汇报 | 深色科技风 · 程序化几何 · 着色器编程")); i+=1
    bullets(prs,dict(kicker="01 项目概述",title="项目简介",img="IMG-02_Ocean_GodRays_01.png",imgcap="水下光照参考",items=[
      ("项目是什么","基于 Three.js + WebGL 的多主题三维场景展示与实时渲染项目,以组件化工程组织四个可交互场景。"),
      ("为什么多主题","海洋/自然/城市/黑洞分别对应水体着色、地形植被、程序化城市与全屏光线积分四类图形学命题。"),
      ("实践方向","程序化几何、GLSL 着色器、PBR 材质与光照、实例化与粒子、后处理、交互与性能控制。"),
      ("预期效果","浏览器内可漫游、可调参、可切换画质的实时场景;非商业产品,定位为图形学工程实践。"),
      ("定位说明","README 明确:部分效果为视觉近似,占位资产尚未替换正式美术资源。")]),i); i+=1
    flow(prs,dict(kicker="01 项目概述",title="背景与意义:从 WebGL 到本项目",steps=[
      ("WebGL 2.0","浏览器 GPU 图形接口,实时三维绘制基础"),
      ("Three.js 0.187","封装场景图/几何/材质/相机/光照/渲染状态"),
      ("React Three Fiber","Three.js 对象映射为 React 组件,场景可组件化管理"),
      ("本项目","程序化几何 + GLSL + 实例化/后处理,四主题实时场景")],
      items=[("技术意义","把图形学原理转化为可执行的渲染逻辑,理解 CPU 参数、场景对象与 GPU uniform 的数据关系。"),
             ("工程意义","在浏览器 GPU/内存受限条件下,为效果需求选择合适的图形学方法与性能预算。")],
      img="IMG-06_Tech_WireframeTerrain_01.png",imgcap="程序化网格示意"),i); i+=1
    cards(prs,dict(kicker="01 项目概述",title="项目目标与整体规划",cols=2,ch=2.3,cards=[
      ("海洋 · 浅海与礁区","海床起伏、焦散光纹、水下光束、Gerstner 波动水面、鱼群、珊瑚海草与悬浮颗粒"),
      ("自然 · 山地河谷草甸","河道距离场塑形、山地地形、草场实例化、树冠叶片、岩石河水与云团"),
      ("城市 · 未来雨夜街区","程序化路网与建筑、窗格自发光、湿地平面反射、路面涟漪、交通与雨、全息路径"),
      ("黑洞 · 非旋转视觉模拟","逐像素光线积分、引力透镜、吸积盘、光子环、多普勒增亮与程序化星空")]))
    s=prs.slides[-1]; b=box(s,0.6,6.35,12.1,0.62,fill=PANEL,line=CYAN)
    txt(b,[("统一系统:场景注册表 + 单一共享 Canvas + 轨道相机 + 参数面板 + 画质档位 + 快捷键 + 性能探针(已实现)",True,CYAN)],12,anchor=MSO_ANCHOR.MIDDLE,align=PP_ALIGN.CENTER); i+=1
    layers(prs,dict(kicker="02 系统设计",title="系统整体架构(依据实际工程分层)",layers=[
      ("app 层 · 应用调度","路由、场景注册(sceneRegistry)、场景运行状态","22D3EE"),
      ("engine 层 · 公共渲染","唯一 Canvas、相机控制、灯光、展台、后处理、噪声、资源管线、性能探针","8B5CF6"),
      ("scenes 层 · 场景内容","underwater / nature / city / space 四个互不依赖的场景模块","34D399"),
      ("types 层 · 契约","场景运行参数与组件接口定义(TypeScript)","F59E0B")],
      items=[("共享视口","四场景共用一个 R3F Canvas 与一套相机控制;切换时替换场景组件而非重建渲染器,统一管理画质/后处理/性能指标。"),
             ("依赖方向","场景不直接依赖其他场景,公共能力由 engine 统一提供,减少重复实现。"),
             ("底座设计","海床/山地/城市采用带地形剖面的展示底座;黑洞场景用全屏着色器,不使用底座。")]),i); i+=1
    table(prs,dict(kicker="02 系统设计",title="技术选型(版本以工程 package.json 为准)",
      w=[0.24,0.14,0.62],rows=[
      ["技术 / 库","版本","在本项目中的作用"],
      ["WebGL 2.0 / GLSL ES 3.00","浏览器","底层图形接口;自定义材质与后处理使用 GLSL"],
      ["Three.js","0.187.0","场景图、几何、材质、光照、渲染与资源加载"],
      ["React / React DOM","19.1.10","界面组件、页面结构与状态更新"],
      ["@react-three/fiber","9.8.2","Three.js 场景组件化,提供 Canvas 与 useFrame"],
      ["@react-three/drei","10.7.9","常用辅助组件(Reflector 等)"],
      ["postprocessing","6.39.6","Bloom、景深、调色、暗角、SMAA 后处理"],
      ["Zustand","5.1.0","场景状态、参数与画质设置"],
      ["TypeScript","7.0.2","静态类型,约束组件与场景配置"],
      ["Vite","8.3.8","开发服务器、热更新与生产构建"]],
      note="未使用 Blender/Maya 等 DCC 工具:几何与主要材质由代码生成;public/assets 中 3 个 GLB 与 2 张贴图为占位资源,非正式美术资产。")); i+=1
    flow(prs,dict(kicker="02 系统设计",title="场景管理与交互设计(已实现)",steps=[
      ("选择场景","首页卡片/方向键,路由保存标识"),
      ("查找加载","sceneRegistry 元数据 + 动态 import"),
      ("建立视口","SceneViewport 唯一 Canvas,DPR/画质"),
      ("装配内容","Scene.tsx 读配置生成地形与效果"),
      ("渲染更新","useFrame 更新时间与 uniform"),
      ("观测交互","参数面板/性能显示/返回/视角复位")],
      items=[("相机控制","左键旋转 · 滚轮缩放 · 中/右键平移 · R 复位(轨道相机 CameraController)"),
             ("界面交互","D 开关参数面板 · Q/按钮切换低中高画质 · 回车进入场景"),
             ("资源管线","manifest 统一资产 ID;加载失败记录警告并回退程序化内容(避免单资源缺失拖垮场景)")]),i); i+=1
    # 海洋 3 页
    bigimg(prs,dict(kicker="03 核心场景 · 海洋",title="海底世界:场景总览与构成",img="IMG-02_Ocean_GodRays_02.png",imgcap="水下光束氛围参考",items=[
      ("主题","浅海与礁区:海床起伏 + 焦散 + 光束 + 波动水面 + 鱼群 + 珊瑚海草 + 悬浮颗粒"),
      ("实现方式","程序化几何 + 标准材质补丁(onBeforeCompile 注入焦散) + Gerstner 水面 Shader"),
      ("设计顺序","先主体轮廓与明暗层次,再叠加粒子、光束等动态细节,避免特效互相竞争"),
      ("当前边界","焦散为噪声亮脊线近似,非光线追踪精确纹理;光束屏幕空间采样受遮挡与视角影响")]),i); i+=1
    cards(prs,dict(kicker="03 核心场景 · 海洋",title="水下光照与水面:原理与近似",cols=3,ch=3.1,cards=[
      ("焦散 Caustics","水面折射聚光→海床亮斑。实现:噪声亮脊线注入海床标准材质,按表面朝向与距离衰减。边界:非光线追踪。"),
      ("水下光束","悬浮颗粒散射使光路可见。实现:LightShafts 软边透明平面;高画质启用 GodRays 深度纹理屏幕空间采样。"),
      ("海面 Gerstner","9 组不同方向/波长 Gerstner 波叠加顶点位移 + 噪声相位扰动;菲涅尔 F=F0+(1-F0)(1-N·V)^5 使掠射角反射增强。边界:不含完整水下折射追踪。")]),i); i+=1
    bullets(prs,dict(kicker="03 核心场景 · 海洋",title="鱼群行为:Boids 局部规则 + 实例化",img="IMG-02_Ocean_FishSchool_01.png",imgcap="鱼群参考",items=[
      ("三条局部规则","分离 Separation 避碰 · 对齐 Alignment 速度趋同 · 聚合 Cohesion 向邻域中心靠拢"),
      ("合成加速度","a = ws·S + wa·A + wc·C,叠加目标引导与边界约束,防止鱼群脱离展示区域"),
      ("工程实现","fishSchooling.ts 管理 FishFlock;school / orbit / wave 三种模式;三类程序化鱼体用 InstancedMesh 分组批量绘制"),
      ("动画与边界","摆尾通过顶点阶段动画完成;鱼体为程序化占位造型,无骨骼动画;粒子(气泡/海雪)以视觉表现为主,未模拟湍流")]),i); i+=1
    # 自然 3 页
    bigimg(prs,dict(kicker="03 核心场景 · 自然",title="自然地貌:河谷塑形与地形",img="IMG-03_Nature_RiverValley_01.png",imgcap="河谷参考",items=[
      ("主题","山地河谷与草甸:河槽下切 + 坡面 + 山体起伏 + 噪声细节"),
      ("核心方法","点到河道路径最短距离 d(p,Γ)=min|p-Γ(s)|;随距离平滑衰减构造下切权重,再叠加山体与噪声"),
      ("工程实现","nature/terrain.ts 提供 riverDistance / sampleHeight 查询,驱动地形、植被分布与河水位置"),
      ("当前边界","属于基于路径距离的地形塑形,不是完整地质侵蚀/泥沙搬运模拟;生态合理性依赖分布规则与人工调参")]),i); i+=1
    cards(prs,dict(kicker="03 核心场景 · 自然",title="植被:实例化草场与树冠近似",cols=2,ch=2.6,cards=[
      ("草场 InstancedMesh","共享一份细长草叶几何,实例矩阵控制位置/旋转/缩放;基础 26000 株,随 density 参数缩放。风动在顶点 Shader 按高度计算:根部稳定、顶部摆动,避免 CPU 逐顶点更新。"),
      ("实例化的真实代价","只减少 Draw Call 与对象管理开销;顶点处理、片元着色、阴影与屏幕覆盖成本仍然存在,高密度时不可忽视。"),
      ("树冠叶片卡片","叶片卡片近似叶簇,附加 aBall 球面方向属性供 Shader 计算色阶/逆光/风动,使整团树冠受光连续。"),
      ("边界说明","叶片不是传统 Billboard;球面法线是光照近似,非真实叶片法线;未使用真实地理数据。")]),i); i+=1
    cards(prs,dict(kicker="03 核心场景 · 自然",title="天空与大气:云团、雾与河水",cols=3,ch=3.0,cards=[
      ("云团 CloudVolumes","多个几何团块组合外形 + Shader 边缘噪声侵蚀与受光变化,获得体积感。边界:非密度场 Ray Marching,内部散射为简化。"),
      ("雾与大气透视","指数平方雾 f=1-exp(-(σd)²) 控制空间层次。经验:自定义 ShaderMaterial 不自动参与场景雾,需显式处理,否则出现远近不一致。"),
      ("河水与分布","水面沿河道生成;Trees/Rocks/MeadowFlora/GrassField 按高度、坡度、河岸距离筛选分布,构成局部生态关系。")]),i); i+=1
    # 城市 3 页
    bigimg(prs,dict(kicker="03 核心场景 · 城市",title="未来城市:程序化路网与建筑",img="IMG-04_City_Skyline_01.png",imgcap="城市夜景参考",items=[
      ("主题","未来雨夜街区:道路秩序 + 建筑体量 + 人造光源"),
      ("布局数据","roadPlan.ts 提供道路/街区/建筑布局数据,CityGreybox 据此生成路面与建筑体块,参数即可改变排列关系"),
      ("窗格与自发光","cityMaterials.ts 在标准材质注入立面局部坐标→窗户分布与亮灯状态;自发光峰值受控。边界:室内深度是着色器近似,非真实室内几何"),
      ("当前边界","建筑以少量参数化类型为主,尚非完整模块化建筑资产库")]),i); i+=1
    cards(prs,dict(kicker="03 核心场景 · 城市",title="雨夜湿路:反射、涟漪与降雨",cols=3,ch=3.1,cards=[
      ("湿地反射","镜像相机按地面平面再渲染一次→纹理→混合进路面,按湿度/水洼遮罩控制。成本:额外 Pass;非通用 SSR。经验:建立反射排除列表,剔除贴地加法层,修复反射碎斑。"),
      ("雨滴涟漪","w(d,t)=sin(24d-2πt)·exp(-3.6d):正弦成环、指数衰减;取空间梯度扰动路面法线。边界:不改几何、不求解浅水波动方程。"),
      ("降雨","CityRain 在相机周围有限雨盒内循环雨丝,Shader 驱动;配合地面水迹。边界:无雨滴碰撞与水量物理累积。")]),i); i+=1
    bullets(prs,dict(kicker="03 核心场景 · 城市",title="城市性能与亮度控制",img="IMG-04_City_FuturisticBridge_01.png",imgcap="科技氛围参考",items=[
      ("主要成本来源","建筑分组、灯光层、反射 Pass 与雨;原报告阶段记录约 162 Draw Call / 2.4 万三角形(需复测)"),
      ("优化手段","按画质档位调整 DPR/粒子数/后处理;建筑与窗格共享材质与几何;反射 Pass 排除无关对象"),
      ("过曝教训","多个自发光层叠加超过 Bloom 阈值致大面积泛白→限制局部 emissive 峰值与覆盖范围,区分核心亮部与环境反射,而非整体降曝光"),
      ("参考对照","MOTHLIGHT // Vesper-9:雨夜城市、立面窗格、湿街反射与交通,对照建筑密度、道路留白与亮度控制")]),i); i+=1
    # 黑洞 3 页
    bigimg(prs,dict(kicker="03 核心场景 · 宇宙",title="黑洞:为什么用全屏着色器",img="IMG-05_Space_BlackHole_01.png",imgcap="黑洞科学可视化参考",items=[
      ("问题","引力透镜使光线轨迹随观察方向弯曲,普通三维模型无法直接表达"),
      ("方案","全屏片元 Shader:对每个像素构造观察光线,沿近似轨迹数值积分(blackHole.ts)"),
      ("模型边界","非旋转史瓦西时空近似;未求解 Kerr 完整方程,非辐射转移/流体吸积模拟;电影级研究针对旋转黑洞,与本项目模型不同"),
      ("成本特征","GPU 负担来自每像素积分步数与盘面采样,而非三角形数量(阶段记录约 12 Draw Call / 2 三角形,需复测)")]),i); i+=1
    cards(prs,dict(kicker="03 核心场景 · 宇宙",title="光线轨迹积分与多重图像",cols=3,ch=3.0,cards=[
      ("引力偏折","h=r×v 为守恒角动量;加速度项 a=-1.5·rs·|h|²·r/|r|⁵;速度 Verlet 积分(较显式欧拉更稳定),步长随位置自适应,黑洞附近采样更细。"),
      ("视界与逃逸","进入视界附近捕获区→射线被吸收;达到逃逸条件→采样程序化星空确定像素颜色;步数上限兜底。"),
      ("吸积盘多图像","检测轨迹跨越赤道盘面并插值求交,累积颜色与透射率;光线多次穿盘→远侧盘面弯曲成像的视觉结构。")]),i); i+=1
    bullets(prs,dict(kicker="03 核心场景 · 宇宙",title="盘面明暗:多普勒增亮与光子环",img="IMG-05_Space_Nebula_01.png",imgcap="星空背景参考",items=[
      ("差速旋转","盘内角速度随半径变化;温度渐变由内向外"),
      ("多普勒因子","D=[γ(1-βcosθ)]⁻¹,简化亮度按 D³ 调整→迎向观察者一侧更亮"),
      ("光子环","临界影响参数附近增强,形成黑洞周围高亮环状结构"),
      ("星空","逃逸射线采样程序化星空(哈希星点),无外部贴图依赖"),
      ("再次声明","以上为实时视觉演示近似,不是严格物理仿真;答辩时应如实区分")]),i); i+=1
    # 技术 2 页
    cards(prs,dict(kicker="04 技术实现",title="Shader 与图形渲染:三种介入层级",cols=3,ch=3.0,cards=[
      ("标准材质","常规表面与 PBR 光照(Cook-Torrance fr≈DGF/4(N·L)(N·V)):地面/石块/建筑基础材质,复用引擎光照与阴影。"),
      ("ShaderMaterial","完全自定义顶点/片元:黑洞全屏着色器、部分草叶与云团。注意:雾、阴影接收、色调映射需自行处理。"),
      ("onBeforeCompile","标准材质注入局部效果:海床焦散、道路材质补丁。注意:检查注入锚点与 customProgramCacheKey,避免旧程序被缓存复用。")]),i); i+=1
    table(prs,dict(kicker="04 技术实现",title="性能优化手段与阶段数据",
      w=[0.2,0.32,0.28,0.2],rows=[
      ["场景","主要成本来源","阶段记录 Draw Call / 三角形","数据状态"],
      ["海洋","海床、粒子、光束、屏幕空间体积光","约 120 / 约 24 万","需按当前工程包复测"],
      ["自然","草地实例、树冠叶片、地形","约 50 / 约 41 万","需按当前工程包复测"],
      ["城市","建筑分组、灯光层、反射 Pass、雨","约 162 / 约 2.4 万","需按当前工程包复测"],
      ["黑洞","全屏片元积分与盘面采样","约 12 / 约 2","需按当前工程包复测"]],
      note="手段:InstancedMesh · Points 共享 BufferGeometry · Shader 顶点动画 · 画质档位(DPR/粒子/后处理/步数) · 资源缓存与降级。实例化≠零成本;黑洞成本不体现在三角形数。正式结论需固定浏览器/分辨率/DPR/画质/相机位复测。")); i+=1
    shots(prs,dict(kicker="05 成果展示",title="项目运行效果(待替换实机截图)",labels=[
      "首页 · 场景选择","海洋场景","自然场景","城市场景","黑洞场景","参数面板/画质切换"])); i+=1
    table(prs,dict(kicker="05 总结",title="完成度、不足与后续方向",
      w=[0.16,0.42,0.42],rows=[
      ["维度","当前完成","主要不足"],
      ["功能与工程","场景进入/漫游/调参/画质切换/资源回退已实现","跨设备兼容与自动化视觉测试不足"],
      ["图形技术","PBR/阴影/噪声/法线扰动/后处理/实例化/全屏 Shader","部分效果为视觉近似,物理精度有限"],
      ["场景设计","主题元素齐全,环境特征可辨认","构图、生态分布、模型比例仍需精修"],
      ["资产质量","GLB/纹理加载管线已建立","占位资产未替换,细节与材质层次有限"],
      ["性能","实例化/画质档/性能探针","缺固定环境帧时间数据与低端设备测试"]],
      note="后续:① 优先完善场景组织与视觉中心 ② 引入正式模型与 PBR 贴图 ③ 建立固定性能测试环境 ④ 补充 Shader 编译与跨浏览器回归测试。心得:功能组件完成≠画面质量达标;近似实现≠物理模拟。")); i+=1
    refs(prs,dict(kicker="05 总结",title="参考资料",items=[
      "[1] Reynolds C.W. Flocks, Herds, and Schools: A Distributed Behavioral Model. SIGGRAPH, 1987.",
      "[2] Schlick C. An Inexpensive BRDF Model for Physically-based Rendering. CGF, 1994.",
      "[3] Perlin K. An Image Synthesizer. SIGGRAPH, 1985.",
      "[4] Three.js 文档:InstancedMesh / ShaderMaterial / MeshStandardMaterial / FogExp2 — threejs.org/docs",
      "[5] React Three Fiber 文档:Hooks / useFrame — r3f.docs.pmnd.rs",
      "[6] hahaliu1029/fable5.2demo:Tidebell 与 MOTHLIGHT // Vesper-9(水下与雨夜城市对照)",
      "[7] Blendi. Painted Valley(绘画风格地形/植被组织参考)",
      "[8] Petalwake(户外地形/河流/植被/运动效果参考)",
      "[9] andrefigueira/gargantua:Three.js 实时史瓦西黑洞 ray-marched 示例",
      "[10] James O. et al. Gravitational Lensing by Spinning Black Holes… Class. Quantum Grav., 2015.",
      "致谢:课程指导教师;开源社区(Three.js / R3F / postprocessing);智能体作为开发辅助工具参与实现,不计入课程组员。"])); i+=1
    refs(prs,dict(kicker="附录",title="图片素材与授权清单(摘要)",items=[
      "完整清单见随附 Image_Source_List.csv / .xlsx,字段:素材编号/名称/原始链接/来源/作者/授权/页码/用途/核查状态。",
      "IMG-01 项目实景:README 4.2 明确需以工程包实际运行截图替换,本次未提供,已用占位框并标注。",
      "IMG-02/03/04/05 场景参考:Unsplash / Pexels / Pixabay(免费可商用,建议署名);SciTechDaily 需核查授权。",
      "IMG-05 引力透镜示意图:NASA,公有领域。IMG-06 Springer 学术图需引用出处;Magnific/StockCake 需核对页面条款。",
      "所有外部图均标注为参考素材,不用于冒充项目运行成果;提交前请逐条点击原始链接复核授权。"])); i+=1
    prs.save("ThreeJS_Immersive_Scene_PPT.pptx")
    print("已生成 ThreeJS_Immersive_Scene_PPT.pptx(%d 页)"%len(prs.slides._sldIdLst))

def write_source_list():
    hdr=["素材编号","文件名","图片主题","原始链接","来源网站","作者","授权信息","PPT页码","使用目的","核查状态"]
    rows=[]
    for name,sub,url,theme,site,lic,page,use,check in ASSETS:
        rows.append([name.split("_")[0],name,theme,url,site,"待回原站核对",lic,page,use,check])
    rows.insert(1,["IMG-01","IMG-01_Project_Screenshot_待替换.png","项目实机截图(首页/四场景/面板)","需本地运行 npm run dev 截取","本工程","负责人","项目自有","P22","成果展示","待补:README 4.2 要求替换"])
    with open("Image_Source_List.csv","w",newline="",encoding="utf-8-sig") as f:
        w=csv.writer(f); w.writerow(hdr); w.writerows(rows)
    try:
        from openpyxl import Workbook
        wb=Workbook(); ws=wb.active; ws.title="图片来源清单"
        for r in [hdr]+rows: ws.append(r)
        wb.save("Image_Source_List.xlsx"); print("已生成 Image_Source_List.xlsx")
    except Exception as e:
        print("openpyxl 不可用,仅输出 CSV:",e)

if __name__=="__main__":
    dl(); build(); write_source_list()
    print("完成。PDF 预览可执行: soffice --headless --convert-to pdf ThreeJS_Immersive_Scene_PPT.pptx")
