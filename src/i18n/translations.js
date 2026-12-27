/**
 * Trilingual i18n layer for the 3D High School Physics Optics Lab.
 * Languages: 'en' (English), 'zh-Hant' (繁體中文), 'zh-Hans' (简体中文).
 */

const STORAGE_KEY = 'optics-lab-lang';
const VALID_LANGS = new Set(['en', 'zh-Hant', 'zh-Hans']);
const listeners = new Set();

let currentLang = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && VALID_LANGS.has(saved)) return saved;
  } catch {}
  return 'en';
})();

// Expose on window for lightweight access inside helpers without circular imports
window.__opticsLang = currentLang;

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  if (!VALID_LANGS.has(lang) || lang === currentLang) return;
  currentLang = lang;
  window.__opticsLang = lang;
  document.documentElement.lang = lang === 'zh-Hant' ? 'zh-Hant' : lang === 'zh-Hans' ? 'zh-Hans' : 'en';
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {}
  for (const cb of listeners) cb(lang);
}

export function onLangChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Exact phrase translation map: english -> [繁體中文, 简体中文]
 */
const DICT = {
  // ─── App Shell & Chrome ───────────────────────────────────────────
  'OPTICS LAB': ['光學實驗室', '光学实验室'],
  '3D Lab View': ['3D 實驗視角', '3D 实验视角'],
  '2D Schematic': ['2D 平面光路', '2D 平面光路'],
  '2D Schematic (Top-Down)': ['2D 平面光路（俯視）', '2D 平面光路（俯视）'],
  '2D Schematic (Side View)': ['2D 平面光路（側視）', '2D 平面光路（侧视）'],
  'Top-Down': ['俯視', '俯视'],
  'Side View': ['側視', '侧视'],
  'Theory & Guide': ['原理與導覽', '原理与导览'],
  'Theory & Walkthrough': ['原理與操作導覽', '原理与操作导览'],
  'T/F Quiz': ['是非題測驗', '是非题测验'],
  'Concept Check (T/F)': ['概念檢查（是非題）', '概念检查（是非题）'],
  'True': ['正確 (T)', '正确 (T)'],
  'False': ['錯誤 (F)', '错误 (F)'],
  'Correct!': ['答對了！', '答对了！'],
  'Not quite.': ['再想想！', '再想想！'],
  'Reset Quiz': ['重設測驗', '重置测验'],
  'Verify each statement directly in the simulator before checking.': [
    '先在模擬器中操作驗證，再點選判斷對錯。',
    '先在模拟器中操作验证，再点选判断对错。',
  ],
  'Lab Graph': ['實驗圖表', '实验图表'],
  'Bench: -10 to +10 cm': ['光具座：-10 至 +10 cm', '光具座：-10 至 +10 cm'],
  'Experiments': ['實驗列表', '实验列表'],
  'Geometric Optics': ['幾何光學', '几何光学'],
  'Atmospheric & Everyday Optics': ['大氣與生活光學', '大气与生活光学'],
  'Wave & Physical Optics': ['波動與物理光學', '波动与物理光学'],
  'Drag': ['拖曳', '拖动'],
  'Orbit': ['旋轉', '旋转'],
  'Scroll': ['滾輪', '滚轮'],
  'Zoom': ['縮放', '缩放'],
  '2D/3D': ['2D/3D', '2D/3D'],
  'Graph': ['圖表', '图表'],
  'Theory': ['原理', '原理'],
  'Parameters': ['參數控制', '参数控制'],
  'Reset Defaults': ['重設預設值', '重置默认值'],
  'Quick View': ['快速視角', '快速视角'],
  '3D Perspective': ['3D 透視', '3D 透视'],
  'Recenter': ['置中視角', '居中视角'],
  'Governing Equation': ['核心物理公式', '核心物理公式'],
  '3D Lab Perspective · Orbit Active': ['3D 實驗透視 · 可自由旋轉', '3D 实验透视 · 可自由旋转'],
  '2D Orthographic · Top-Down Ray Diagram': ['2D 正交投影 · 俯視光路圖', '2D 正交投影 · 俯视光路图'],
  '2D Orthographic · Side View Ray Diagram': ['2D 正交投影 · 側視光路圖', '2D 正交投影 · 侧视光路图'],
  '+ Point': ['+ 記錄點', '+ 记录点'],
  'Clear': ['清除', '清除'],
  'Key Equations': ['核心公式', '核心公式'],
  'Theory & Physical Intuition': ['物理原理與概念推導', '物理原理与概念推导'],
  'Interactive Walkthrough': ['互動實驗步驟導覽', '互动实验步骤导览'],
  'Exam Tips & Common Pitfalls': ['考試重點與常見錯誤', '考试重点与常见错误'],
  'Image View': ['成像預覽', '成像预览'],
  'Eyepiece View': ['目鏡視野', '目镜视野'],
  "Eyepiece 'F' View": ['目鏡「F」成像視野', '目镜“F”成像视野'],
  "Projected 'F' Image": ['「F」投影成像預覽', '“F”投影成像预览'],
  'Loading optical bench…': ['載入光學實驗台中…', '加载光学实验台中…'],
  'Choose experiment theory guide': ['選擇實驗原理導覽', '选择实验原理导览'],
  'Language': ['語言', '语言'],

  // ─── Experiment Titles & Short Titles ─────────────────────────────
  'Rectangular Glass Block': ['長方形玻璃磚', '长方形玻璃砖'],
  'Glass Block': ['玻璃磚', '玻璃砖'],
  'Semicircular Glass Block': ['半圓形玻璃磚', '半圆形玻璃砖'],
  'Semicircular Block': ['半圓玻璃磚', '半圆玻璃砖'],
  'Triangular Glass Prism': ['三稜鏡色散', '三棱镜色散'],
  'Glass Prism': ['三稜鏡', '三棱镜'],
  'Optical Fibre & TIR': ['光纖與全內反射', '光纤与全内反射'],
  'Optical Fibre': ['光纖通訊', '光纤通信'],
  'Periscope (Rotatable Mirrors)': ['潛望鏡（可旋轉平面鏡）', '潜望镜（可旋转平面镜）'],
  'Periscope': ['潛望鏡', '潜望镜'],
  'Two Angled Plane Mirrors': ['雙夾角平面鏡成像', '双夹角平面镜成像'],
  'Angled Mirrors': ['夾角平面鏡', '夹角平面镜'],
  'Angle Between Mirrors θ': ['兩鏡夾角 θ', '两镜夹角 θ'],
  'Try 90° (3), 72° (4), 60° (5), 45° (7), 30° (11)': ['可試 90° (3)、72° (4)、60° (5)、45° (7)、30° (11)', '可试 90° (3)、72° (4)、60° (5)、45° (7)、30° (11)'],
  'Object Position Ratio': ['物體位置比例', '物体位置比例'],
  '0.50 = bisector (symmetric) · Move off-center to test odd 360°/θ!': ['0.50 = 角平分線（對稱）· 移離中心可觀察奇數 360°/θ！', '0.50 = 角平分线（对称）· 移离中心可观察奇数 360°/θ！'],
  'Observer Position Ratio': ['觀察者位置比例', '观察者位置比例'],
  'Show Image Circle (r = const)': ['顯示等距像圓 (r = 常數)', '显示等距像圆 (r = 常数)'],
  'Show Ray Diagram': ['顯示光路圖', '显示光路图'],
  'Trace exact multi-bounce light path from Object → Mirrors → Eye': ['追蹤從物體經多次反射至眼睛的真實光路', '追踪从物体经多次反射至眼睛的真实光路'],
  'Trace Rays to Image #': ['追蹤至第 # 個虛像', '追踪至第 # 个虚像'],
  'Angle θ': ['夾角 θ', '夹角 θ'],
  'Images N': ['像數 N', '像数 N'],
  'Selected': ['選取虛像', '选取虚像'],
  'Chain': ['反射次序', '反射次序'],
  'Parity': ['左右性', '左右性'],
  'Inverted': ['左右反轉', '左右反转'],
  'Unflipped': ['未反轉', '未反转'],
  'Image Count N vs Mirror Angle θ': ['成像數目 N 對兩鏡夾角 θ', '成像数目 N 对两镜夹角 θ'],
  'Mirror Chain': ['反射鏡次序', '反射镜次序'],
  'Thin Lenses': ['薄透鏡成像', '薄透镜成像'],
  'Multi-Lens System': ['多透鏡光學系統', '多透镜光学系统'],
  'Multi-Lens': ['多透鏡系統', '多透镜系统'],
  "Polarisers & Malus's Law": ['偏振片與馬呂斯定律', '偏振片与马吕斯定律'],
  'Polarisers': ['偏振片', '偏振片'],
  'Thin Film Interference': ['薄膜干涉', '薄膜干涉'],
  'Thin Film': ['薄膜干涉', '薄膜干涉'],
  'Film Preset': ['薄膜預設', '薄膜预设'],
  'Soap Film': ['肥皂膜', '肥皂膜'],
  'Oil / Water': ['油膜 / 水', '油膜 / 水'],
  'AR Coating': ['抗反射鍍膜', '抗反射镀膜'],
  'Film Thickness t': ['薄膜厚度 t', '薄膜厚度 t'],
  'Film Index n₂': ['薄膜折射率 n₂', '薄膜折射率 n₂'],
  'Substrate Index n₃': ['基底折射率 n₃', '基底折射率 n₃'],
  'Top Medium n₁': ['上方介質 n₁', '上方介质 n₁'],
  'Soap ≈ 1.33 · MgF₂ ≈ 1.38 · Oil ≈ 1.48': ['肥皂膜 ≈ 1.33 · MgF₂ ≈ 1.38 · 油膜 ≈ 1.48', '肥皂膜 ≈ 1.33 · MgF₂ ≈ 1.38 · 油膜 ≈ 1.48'],
  'Air = 1.00 · Water = 1.33 · Glass = 1.52': ['空氣 = 1.00 · 水 = 1.33 · 玻璃 = 1.52', '空气 = 1.00 · 水 = 1.33 · 玻璃 = 1.52'],
  'OPD': ['光程差', '光程差'],
  'Net Shift': ['淨相位差', '净相位差'],
  'λ/4n₂ (AR)': ['¼ 波長膜厚', '¼ 波长膜厚'],
  'Constructive (Bright)': ['建設性干涉（亮）', '相长干涉（亮）'],
  'Destructive (Dark)': ['破壞性干涉（暗）', '相消干涉（暗）'],
  'Iridescent Film': ['虹彩薄膜干涉', '虹彩薄膜干涉'],
  'R vs λ': ['反射率 R 對 λ', '反射率 R 对 λ'],
  'R vs t': ['反射率 R 對 t', '反射率 R 对 t'],
  'Single Slit Diffraction': ['單縫繞射', '单缝衍射'],
  'Single Slit': ['單縫繞射', '单缝衍射'],
  "Young's Double Slit": ['楊氏雙縫干涉', '杨氏双缝干涉'],
  'Double Slit': ['雙縫干涉', '双缝干涉'],
  'Multiple Slits Interference': ['多縫干涉', '多缝干涉'],
  'Multiple Slits': ['多縫干涉', '多缝干涉'],
  'Diffraction Grating': ['繞射光柵', '衍射光栅'],
  'Grating': ['繞射光柵', '衍射光栅'],
  'Primary & Secondary Rainbow': ['主虹與副虹（霓）', '主虹与副虹（霓）'],
  'Rainbow': ['主虹與副虹', '主虹与副虹'],
  'Mirage (Inferior & Superior)': ['海市蜃樓（下現與上現）', '海市蜃楼（下现与上现）'],
  'Mirage': ['海市蜃樓', '海市蜃楼'],
  'Apparent Depth (Fish in Water)': ['視深與實深（水中魚）', '视深与实深（水中鱼）'],
  'Fish in Water': ['水中魚成像', '水中鱼成像'],
  'Eye Defects & Corrective Lenses': ['視力缺陷與矯正透鏡', '视力缺陷与矫正透镜'],
  'Eye Defects': ['視力缺陷矯正', '视力缺陷矫正'],
  'Eye Condition': ['視力狀況', '视力状况'],
  'Normal': ['正常視力', '正常视力'],
  'Myopia': ['近視', '近视'],
  'Hypermetropia': ['遠視', '远视'],
  'Presbyopia': ['老花眼', '老花眼'],
  'Astigmatism': ['散光', '散光'],
  'Object Distance': ['物距模式', '物距模式'],
  'Distant (∞)': ['遠物 (∞)', '远物 (∞)'],
  'Near (25 cm)': ['近物 (25 cm)', '近物 (25 cm)'],
  'Eyeball Length L': ['眼球長度 L', '眼球长度 L'],
  'Normal ≈ 24.0 mm · Too long → Myopia · Too short → Hypermetropia': ['正常 ≈ 24.0 mm · 過長→近視 · 過短→遠視', '正常 ≈ 24.0 mm · 过长→近视 · 过短→远视'],
  'Corrective Lens': ['矯正透鏡', '矫正透镜'],
  'None': ['無', '无'],
  'Concave (−)': ['凹透鏡 (−)', '凹透镜 (−)'],
  'Convex (+)': ['凸透鏡 (+)', '凸透镜 (+)'],
  'Lens Focal Length |f|': ['鏡片焦距 |f|', '镜片焦距 |f|'],
  'Power P = ±100 / |f| dioptres (D)': ['屈光度 P = ±100 / |f| (D)', '屈光度 P = ±100 / |f| (D)'],
  'Condition': ['視力狀態', '视力状态'],
  'Eyeball L': ['眼球長 L', '眼球长 L'],
  'Lens P': ['鏡片度數', '镜片度数'],
  'Focus v': ['聚焦距離 v', '聚焦距离 v'],
  'Blur Spot': ['模糊光斑', '模糊光斑'],
  'Ideal Lens': ['理想矯正鏡', '理想矫正镜'],
  'Sharp Focus!': ['清晰成像於視網膜！', '清晰成像于视网膜！'],
  'Focus In Front (Myopia)': ['焦點落於視網膜前（近視）', '焦点落于视网膜前（近视）'],
  'Focus Behind (Hypermetropia)': ['焦點落於視網膜後（遠視）', '焦点落于视网膜后（远视）'],
  'Astigmatism (2 Focal Lines)': ['散光（兩條焦線）', '散光（两条焦线）'],
  'Retina Image': ['視網膜成像', '视网膜成像'],
  'Retina': ['視網膜', '视网膜'],
  'Eye Lens': ['晶狀體', '晶状体'],
  'Cornea': ['角膜', '角膜'],
  'Optic Nerve': ['視神經', '视神经'],
  'Blur Diameter (mm)': ['模糊斑直徑 (mm)', '模糊斑直径 (mm)'],
  'Spectacle Lens Power P (D)': ['矯正鏡片屈光度 P (D)', '矫正镜片屈光度 P (D)'],
  'Retina Blur vs Lens Power P': ['視網膜模糊斑對鏡片度數 P', '视网膜模糊斑对镜片度数 P'],

  // ─── Rainbow, Mirage & Fish in Water ──────────────────────────────
  'Rainbow Order': ['彩虹級次', '彩虹级次'],
  'Scene View': ['場景視角', '场景视角'],
  '3D Arch & Cone': ['3D 彩虹弧與光錐', '3D 彩虹弧与光锥'],
  'Two-Droplet': ['雙水滴成像原理', '双水滴成像原理'],
  'Single Droplet': ['單水滴光路', '单水滴光路'],
  'Sun Altitude': ['太陽仰角', '太阳仰角'],
  'Higher Sun lowers the anti-solar point and rainbow arch': ['太陽越高，反日點越低，彩虹弧也隨之降低', '太阳越高，反日点越低，彩虹弧也随之降低'],
  'Show Secondary Bow': ['顯示副虹（霓）', '显示副虹（霓）'],
  'Reversed color order (red inner, violet outer) & Alexander dark band': ['顏色反轉（內紅外紫）及亞歷山大暗帶', '颜色反转（内红外紫）及亚历山大暗带'],
  'Show Cone Rays': ['顯示光錐光線', '显示光锥光线'],
  'Anti-solar Axis': ['反日軸', '反日轴'],
  'Primary Bow': ['主虹', '主虹'],
  'Secondary Bow': ['副虹', '副虹'],
  'Upper Droplet': ['上方水滴', '上方水滴'],
  'Lower Droplet': ['下方水滴', '下方水滴'],
  'Perceived Spectrum': ['視覺感知光譜', '视觉感知光谱'],
  'Observer': ['觀察者', '观察者'],
  'Sun': ['太陽', '太阳'],
  'Sunlight Rays': ['平行太陽光', '平行太阳光'],
  'Primary (1×)': ['主虹 (1 次反射)', '主虹 (1 次反射)'],
  'Secondary (2×)': ['副虹 (2 次反射)', '副虹 (2 次反射)'],
  'Both': ['同時顯示', '同时显示'],
  'Impact Parameter b': ['撞擊參數 b', '撞击参数 b'],
  '0 = center · ≈0.86 primary Descartes peak · ≈0.95 secondary': ['0 = 球心 · ≈0.86 主虹極大 · ≈0.95 副虹極小', '0 = 球心 · ≈0.86 主虹极大 · ≈0.95 副虹极小'],
  'Droplet Index n': ['水滴折射率 n', '水滴折射率 n'],
  'Water ≈ 1.333': ['水 ≈ 1.333', '水 ≈ 1.333'],
  'Impact b': ['撞擊參數 b', '撞击参数 b'],
  'φ₁ (Primary)': ['φ₁（主虹角）', 'φ₁（主虹角）'],
  'φ₂ (Secondary)': ['φ₂（副虹角）', 'φ₂（副虹角）'],
  'Max φ₁ (Red)': ['最大 φ₁（紅光）', '最大 φ₁（红光）'],
  'Min φ₂ (Red)': ['最小 φ₂（紅光）', '最小 φ₂（红光）'],
  'Descartes Caustic Peak!': ['笛卡爾焦散極值！', '笛卡尔焦散极值！'],
  'Tracing Rays': ['光線追蹤中', '光线追踪中'],
  'Mirage Type': ['海市蜃樓類型', '海市蜃楼类型'],
  'Inferior (Hot Road)': ['下現蜃景（炙熱路面）', '下现蜃景（炙热路面）'],
  'Superior (Cold Sea)': ['上現蜃景（冰冷海面）', '上现蜃景（冰冷海面）'],
  'Ray Angle from Horizontal': ['光線與水平夾角 α', '光线与水平夹角 α'],
  'Inferior: aim slightly downward · Superior: aim slightly upward': ['下現：略向下射 · 上現：略向上射', '下现：略向下射 · 上现：略向上射'],
  'Temp Gradient ΔT': ['溫差梯度 ΔT', '温差梯度 ΔT'],
  'Stronger ΔT increases refractive index curvature': ['溫差越大，折射率梯度與光線彎曲越明顯', '温差越大，折射率梯度与光线弯曲越明显'],
  'Eye Height h_eye': ['觀察者眼高 h_eye', '观察者眼高 h_eye'],
  'Show Virtual Image Extension': ['顯示虛像反向延長線', '显示虚像反向延长线'],
  'Straight dashed line of sight from observer eye': ['從眼睛出發的直線視線虛線', '从眼睛出发的直线视线虚线'],
  'Eye Height': ['眼高', '眼高'],
  'Launch α': ['發射角 α', '发射角 α'],
  'Turns (TIR)?': ['連續折返？', '连续折返？'],
  'Apparent Image': ['表觀虛像', '表观虚像'],
  'Mirage Formed!': ['形成海市蜃樓！', '形成海市蜃楼！'],
  'Hits Ground': ['射向地面吸收', '射向地面吸收'],
  'Escapes Sky': ['射向天空', '射向天空'],
  'Viewing Direction': ['觀察方向', '观察方向'],
  'Air → Fish (Apparent Depth)': ['空氣 → 水中魚（視深）', '空气 → 水中鱼（视深）'],
  'Fish → Air (Snell Window)': ['魚 → 天空（斯涅爾窗）', '鱼 → 天空（斯涅耳窗）'],
  'Real Depth d': ['實際深度 d', '实际深度 d'],
  'Viewing Angle θ': ['觀察角 θ', '观察角 θ'],
  'Near 0° obeys d′ ≈ d/n · Larger angles shift fish shallower!': ['近法線符合 d′ ≈ d/n · 大角度斜看魚顯得更淺！', '近法线符合 d′ ≈ d/n · 大角度斜看鱼显得更浅！'],
  'Liquid Index n': ['液體折射率 n', '液体折射率 n'],
  'Water ≈ 1.33 · Glycerol ≈ 1.47': ['水 ≈ 1.33 · 甘油 ≈ 1.47', '水 ≈ 1.33 · 甘油 ≈ 1.47'],
  'Show 2nd Ray & Depth Guides': ['顯示第二光線與深度標尺', '显示第二光线与深度标尺'],
  'Display narrow ray pair locating exact virtual image intersection': ['顯示窄光束雙線交點以確定精確虛像位置', '显示窄光束双线交点以确定精确虚像位置'],
  'Real d': ['實深 d', '实深 d'],
  'Apparent d′': ['視深 d′', '视深 d′'],
  'Paraxial d/n': ['近軸 d/n', '近轴 d/n'],
  'Shift Δx': ['橫移 Δx', '横移 Δx'],
  'θ_water': ['水中角 θ_w', '水中角 θ_w'],
  'θ_air': ['空氣角 θ_a', '空气角 θ_a'],
  'd′ vs d': ['視深 d′ 對實深 d', '视深 d′ 对实深 d'],
  'd′ vs θ_air': ['視深 d′ 對觀察角 θ_a', '视深 d′ 对观察角 θ_a'],
  'Overview (0°–95°)': ['總覽 (0°–95°)', '总览 (0°–95°)'],
  'Caustic Zoom (34°–64°)': ['焦散放大 (34°–64°)', '焦散放大 (34°–64°)'],

  // ─── Common Controls & Options ────────────────────────────────────
  'Light Source': ['光源類型', '光源类型'],
  'Monochromatic': ['單色光', '单色光'],
  'White Light': ['白光', '白光'],
  'Wavelength λ': ['波長 λ', '波长 λ'],
  'Screen Distance D': ['屏幕距離 D', '屏幕距离 D'],
  'Screen distance D': ['屏幕距離 D', '屏幕距离 D'],
  'Beam Direction': ['光束方向', '光束方向'],
  'Curved → Flat (TIR)': ['曲面 → 平面（全內反射）', '曲面 → 平面（全内反射）'],
  'Flat → Curved (Refract)': ['平面 → 曲面（折射）', '平面 → 曲面（折射）'],
  'Source Coherence': ['光源相干性', '光源相干性'],
  'Coherent': ['相干光源', '相干光源'],
  'Incoherent': ['非相干光源', '非相干光源'],
  'Aperture Shape': ['孔徑形狀', '孔径形状'],
  'Rectangular Slit': ['長方形狹縫', '长方形狭缝'],
  'Circular (Airy)': ['圓形小孔（艾里斑）', '圆形小孔（艾里斑）'],
  'Show Diffraction Envelope': ['顯示繞射包絡線', '显示衍射包络线'],
  'Overlay single-slit sinc²(α) envelope curve': ['疊加單縫 sinc²(α) 繞射包絡曲線', '叠加单缝 sinc²(α) 衍射包络曲线'],
  'Single-slit sinc²(α) modulating envelope': ['單縫 sinc²(α) 調制包絡線', '单缝 sinc²(α) 调制包络线'],

  // ─── Glass Block ──────────────────────────────────────────────────
  'Incident angle θ₁': ['入射角 θ₁', '入射角 θ₁'],
  'Block refractive index n₂': ['玻璃磚折射率 n₂', '玻璃砖折射率 n₂'],
  'Surrounding index n₁': ['周圍介質折射率 n₁', '周围介质折射率 n₁'],
  'Block thickness d': ['玻璃磚厚度 d', '玻璃砖厚度 d'],
  'Crown glass ≈ 1.52 · Flint ≈ 1.65 · Diamond ≈ 2.42': ['冕玻璃 ≈ 1.52 · 火石玻璃 ≈ 1.65 · 鑽石 ≈ 2.42', '冕玻璃 ≈ 1.52 · 火石玻璃 ≈ 1.65 · 钻石 ≈ 2.42'],
  'Air = 1.00 · Water ≈ 1.33 · Set n₁ > n₂ for TIR': ['空氣 = 1.00 · 水 ≈ 1.33 · 設 n₁ > n₂ 可觀察全內反射', '空气 = 1.00 · 水 ≈ 1.33 · 设 n₁ > n₂ 可观察全内反射'],
  'Critical θc': ['臨界角 θc', '临界角 θc'],
  'Reflectance R': ['反射率 R', '反射率 R'],
  'Lateral Δz': ['側移 Δz', '侧移 Δz'],
  'V–R Spread': ['紫–紅擴散', '紫–红扩散'],
  'TIR ACTIVE': ['全內反射', '全内反射'],
  'Side-Wall TIR': ['側面全內反射', '侧面全内反射'],
  'Spectral TIR': ['部分光譜全內反射', '部分光谱全内反射'],
  'Straight (n₁ = n₂)': ['直線穿過 (n₁ = n₂)', '直线穿过 (n₁ = n₂)'],
  'Refracting': ['折射中', '折射中'],
  'Dispersing': ['色散中', '色散中'],
  'Snell’s Law: sin θ₂ vs sin θ₁': ['斯涅爾定律：sin θ₂ 對 sin θ₁', '斯涅耳定律：sin θ₂ 对 sin θ₁'],
  'Fresnel Reflectance R vs θ₁': ['菲涅爾反射率 R 對 θ₁', '菲涅耳反射率 R 对 θ₁'],
  'Reflectance R vs θ₁': ['反射率 R 對 θ₁', '反射率 R 对 θ₁'],
  'Reflectance R (%)': ['反射率 R (%)', '反射率 R (%)'],
  'Incident angle θ₁ (°)': ['入射角 θ₁ (°)', '入射角 θ₁ (°)'],

  // ─── Semicircular Block ───────────────────────────────────────────
  'Block index n_g': ['玻璃磚折射率 n_g', '玻璃砖折射率 n_g'],
  'Surrounding index n₀': ['周圍介質折射率 n₀', '周围介质折射率 n₀'],
  'Air = 1.00 · Water ≈ 1.33 · Glycerol ≈ 1.47': ['空氣 = 1.00 · 水 ≈ 1.33 · 甘油 ≈ 1.47', '空气 = 1.00 · 水 ≈ 1.33 · 甘油 ≈ 1.47'],
  'Crown ≈ 1.52 · Flint ≈ 1.65 · Diamond ≈ 2.42': ['冕玻璃 ≈ 1.52 · 火石玻璃 ≈ 1.65 · 鑽石 ≈ 2.42', '冕玻璃 ≈ 1.52 · 火石玻璃 ≈ 1.65 · 钻石 ≈ 2.42'],
  'Critical Angle': ['臨界角', '临界角'],
  'Snell\'s Law Linear Verification': ['斯涅爾定律線性驗證圖', '斯涅耳定律线性验证图'],
  'Refraction Angle vs Incident Angle': ['折射角對入射角曲線', '折射角对入射角曲线'],
  'Refracted angle θ₂ (°)': ['折射角 θ₂ (°)', '折射角 θ₂ (°)'],
  'X = sin θ_glass, Y = sin θ_air · Click + Point to record': ['X = sin θ_玻璃, Y = sin θ_空氣 · 按「+ 記錄點」記錄數據', 'X = sin θ_玻璃, Y = sin θ_空气 · 按“+ 记录点”记录数据'],
  'Source': ['光源', '光源'],

  // ─── Triangular Prism ─────────────────────────────────────────────
  'Apex angle A': ['頂角 A', '顶角 A'],
  'Incident angle i₁': ['入射角 i₁', '入射角 i₁'],
  'Prism index n_g': ['稜鏡折射率 n_g', '棱镜折射率 n_g'],
  'Surrounding index n_0': ['周圍介質折射率 n₀', '周围介质折射率 n₀'],
  'Apex A': ['頂角 A', '顶角 A'],
  'Deviation δ': ['偏向角 δ', '偏向角 δ'],
  'Min δ_min': ['最小偏向角 δ_min', '最小偏向角 δ_min'],
  'Angular Spread': ['色散角寬', '色散角宽'],
  'Near Min Deviation!': ['接近最小偏向角！', '接近最小偏向角！'],
  'TIR at Exit Face': ['出射面全內反射', '出射面全内反射'],
  'Dispersion Spectrum': ['色散光譜', '色散光谱'],
  'Deviation Angle δ vs Incident Angle i₁': ['偏向角 δ 對入射角 i₁ 曲線', '偏向角 δ 对入射角 i₁ 曲线'],
  'Deviation δ (°)': ['偏向角 δ (°)', '偏向角 δ (°)'],

  // ─── Optical Fibre ────────────────────────────────────────────────
  'Launch angle θ₀': ['入射發射角 θ₀', '入射发射角 θ₀'],
  'Core index n_core': ['纖芯折射率 n_core', '纤芯折射率 n_core'],
  'Core refractive index n_core': ['纖芯折射率 n_core', '纤芯折射率 n_core'],
  'Cladding index n_clad': ['包層折射率 n_clad', '包层折射率 n_clad'],
  'External medium n₀': ['外部介質 n₀', '外部介质 n₀'],
  'Visual core diameter': ['纖芯直徑（示意）', '纤芯直径（示意）'],
  'Fibre Bend Angle': ['光纖彎曲角度', '光纤弯曲角度'],
  'Curve the fibre to demonstrate macrobending TIR loss': ['彎曲光纖以觀察宏彎全內反射損耗', '弯曲光纤以观察宏弯全内反射损耗'],
  'Silica core ≈ 1.46–1.54 · High-index glass ≈ 1.65+': ['石英纖芯 ≈ 1.46–1.54 · 高折射率玻璃 ≈ 1.65+', '石英纤芯 ≈ 1.46–1.54 · 高折射率玻璃 ≈ 1.65+'],
  'Must satisfy n_core > n_clad for TIR guidance': ['須滿足 n_core > n_clad 才能產生全內反射導光', '须满足 n_core > n_clad 才能产生全内反射导光'],
  'Air = 1.00 · Water = 1.33': ['空氣 = 1.00 · 水 = 1.33', '空气 = 1.00 · 水 = 1.33'],
  'Acceptance θ_max': ['最大接收角 θ_max', '最大接收角 θ_max'],
  'Bend R': ['彎曲半徑 R', '弯曲半径 R'],
  'Bounces': ['反射次數', '反射次数'],
  'Min Wall θ': ['最小壁面角', '最小壁面角'],
  'Wall Angle': ['壁面入射角', '壁面入射角'],
  'TIR GUIDED': ['全內反射導光', '全内反射导光'],
  'CLADDING LEAK': ['包層漏光', '包层漏光'],
  'MACROBEND LEAK': ['宏彎漏光', '宏弯漏光'],
  'INVALID (n_core ≤ n_clad)': ['無效 (n_core ≤ n_clad)', '无效 (n_core ≤ n_clad)'],
  'Guided Transmission vs Launch Angle θ₀': ['導光穿透率對入射角 θ₀', '导光透过率对入射角 θ₀'],
  'Acceptance Angle θ_max vs Core Index n_core': ['接收角 θ_max 對纖芯折射率', '接收角 θ_max 对纤芯折射率'],
  'Min Wall Incidence θ_min vs Bend Angle': ['最小壁面入射角對彎曲角', '最小壁面入射角对弯曲角'],
  'Transmission (%)': ['穿透率 (%)', '透过率 (%)'],
  'Launch angle θ₀ (°)': ['發射角 θ₀ (°)', '发射角 θ₀ (°)'],
  'Acceptance angle θ_max (°)': ['接收角 θ_max (°)', '接收角 θ_max (°)'],
  'Fibre bend angle (°)': ['光纖彎曲角 (°)', '光纤弯曲角 (°)'],
  'Min wall angle θ_min (°)': ['最小壁面角 θ_min (°)', '最小壁面角 θ_min (°)'],
  'T vs θ₀': ['穿透率 T 對 θ₀', '透过率 T 对 θ₀'],
  'θ_max vs n_core': ['θ_max 對 n_core', 'θ_max 对 n_core'],
  'Bend Loss': ['彎曲損耗', '弯曲损耗'],

  // ─── Periscope ────────────────────────────────────────────────────
  'Upper Mirror 1 angle θ₁': ['上鏡 1 傾角 θ₁', '上镜 1 倾角 θ₁'],
  'Lower Mirror 2 angle θ₂': ['下鏡 2 傾角 θ₂', '下镜 2 倾角 θ₂'],
  'Periscope Shape': ['潛望鏡結構', '潜望镜结构'],
  'C-Shaped (Inverted)': ['C 型（倒立像）', 'C 型（倒立像）'],
  'Z-Shaped (Upright)': ['Z 型（正立像）', 'Z 型（正立像）'],
  'Mirror 1 Tilt θ₁': ['上鏡 1 傾角 θ₁', '上镜 1 倾角 θ₁'],
  'Mirror 2 Tilt θ₂': ['下鏡 2 傾角 θ₂', '下镜 2 倾角 θ₂'],
  'Mirror 2 Swivel φ₂': ['下鏡 2 水平旋轉 φ₂', '下镜 2 水平旋转 φ₂'],
  '−45° = C-shaped (inverted) · +45° = Z-shaped (upright)': ['−45° = C 型（倒立像）· +45° = Z 型（正立像）', '−45° = C 型（倒立像）· +45° = Z 型（正立像）'],
  'Rotate lower mirror horizontally in 3D around Y-axis': ['繞垂直 Y 軸 3D 水平旋轉下鏡', '绕垂直 Y 轴 3D 水平旋转下镜'],
  'Show Surface Normals': ['顯示法線', '显示法线'],
  'Show Top & Bottom Rays (Red / Blue)': ['顯示上下光線（紅 / 藍）', '显示上下光线（红 / 蓝）'],
  'Show Left & Right Rays (Green / Amber)': ['顯示左右光線（綠 / 橙）', '显示左右光线（绿 / 橙）'],
  'Show Virtual Images (I₁ & I₂)': ['顯示 3D 虛像 (I₁ 與 I₂)', '显示 3D 虚像 (I₁ 与 I₂)'],
  'Show intermediate image I₁ behind M₁ and final image I₂ behind M₂ with dashed extensions': [
    '顯示上鏡後的中間像 I₁ 與下鏡後的最終像 I₂ 及虛線延長線',
    '显示上镜后的中间像 I₁ 与下镜后的最终像 I₂ 及虚线延长线',
  ],
  'I₁ (behind M₁)': ['I₁（M₁ 後中間像）', 'I₁（M₁ 后中间像）'],
  'I₂ (final image)': ['I₂（M₂ 後最終像）', 'I₂（M₂ 后最终像）'],
  '180° Rotated · C-Shape': ['旋轉 180° · C 型', '旋转 180° · C 型'],
  'Upright · Z-Shape': ['正立 · Z 型', '正立 · Z 型'],
  'Observer Eye': ['觀察者眼睛', '观察者眼睛'],
  'C-Shaped (Inverted F)': ['C 型（倒立 F 像）', 'C 型（倒立 F 像）'],
  'Z-Shaped (Upright F)': ['Z 型（正立 F 像）', 'Z 型（正立 F 像）'],
  'Vertical Dev': ['垂直偏角', '垂直偏角'],
  'Rays Hit': ['命中狀態', '命中状态'],
  'Ray vertical offset Δy': ['入射光線垂直偏移 Δy', '入射光线垂直偏移 Δy'],
  'Show Surface Normals & Angles': ['顯示法線與角度標記', '显示法线与角度标记'],
  'Display dashed normals and θᵢ = θᵣ markers at both mirrors': ['於兩面平面鏡顯示虛線法線與 θᵢ = θᵣ 標記', '于两面平面镜显示虚线法线与 θᵢ = θᵣ 标记'],
  'Tilt of the upper plane mirror from horizontal (45° = standard periscope)': ['上鏡與水平面的夾角（45° 為標準潛望鏡）', '上镜与水平面的夹角（45° 为标准潜望镜）'],
  'Parallel to Mirror 1 when θ₂ = θ₁ (gives Δθ_out = 0°)': ['當 θ₂ = θ₁ 時與上鏡平行（Δθ_out = 0°）', '当 θ₂ = θ₁ 时与上镜平行（Δθ_out = 0°）'],
  'Shifts the incoming ray vertically relative to Mirror 1 center': ['相對於上鏡中心垂直平移入射光線', '相对于上镜中心垂直平移入射光线'],
  'Mirror 1 θ₁': ['上鏡 θ₁', '上镜 θ₁'],
  'Mirror 2 θ₂': ['下鏡 θ₂', '下镜 θ₂'],
  'Incidence θᵢ₁': ['入射角 θᵢ₁', '入射角 θᵢ₁'],
  'Incidence θᵢ₂': ['入射角 θᵢ₂', '入射角 θᵢ₂'],
  'Exit Dev Δθ': ['出射偏轉 Δθ', '出射偏转 Δθ'],
  'Image': ['成像', '成像'],
  'Parallel Output (Upright)': ['平行出射（正立像）', '平行出射（正立像）'],
  'Deflected Ray': ['出射光線已偏折', '出射光线已偏折'],
  'Missed Mirror 1': ['未擊中上鏡 1', '未击中上镜 1'],
  'Missed Mirror 2': ['未擊中下鏡 2', '未击中下镜 2'],
  'Exit Deviation Δθ vs Mirror 2 Angle θ₂': ['出射偏轉角 Δθ 對下鏡角 θ₂', '出射偏转角 Δθ 对下镜角 θ₂'],
  'Mirror 2 Angle θ₂ (°)': ['下鏡角度 θ₂ (°)', '下镜角度 θ₂ (°)'],
  'Exit Angle Δθ (°)': ['出射偏轉 Δθ (°)', '出射偏转 Δθ (°)'],
  'Parallel (Δθ = 0°)': ['平行 (Δθ = 0°)', '平行 (Δθ = 0°)'],
  'OBJECT': ['物體', '物体'],
  'Upright': ['正立', '正立'],
  'Missed': ['未擊中', '未击中'],

  // ─── Thin Lenses ──────────────────────────────────────────────────
  'Lens Type': ['透鏡類型', '透镜类型'],
  'Convex (f > 0)': ['凸透鏡 (f > 0)', '凸透镜 (f > 0)'],
  'Concave (f < 0)': ['凹透鏡 (f < 0)', '凹透镜 (f < 0)'],
  'Focal length |f|': ['焦距大小 |f|', '焦距大小 |f|'],
  'Object distance u': ['物距 u', '物距 u'],
  'Object height h₀': ['物高 h₀', '物高 h₀'],
  'Lens Aperture': ['透鏡光圈孔徑', '透镜光圈孔径'],
  'Aperture': ['光圈', '光圈'],
  'Brightness': ['亮度', '亮度'],
  'Image Type': ['成像性質', '成像性质'],
  'Real': ['實像', '实像'],
  'Virtual': ['虛像', '虚像'],
  'At ∞': ['於無限遠', '于无限远'],
  'Real, Inverted, Diminished (u > 2f)': ['倒立縮小實像 (u > 2f)', '倒立缩小实像 (u > 2f)'],
  'Real, Inverted, Same Size (u = 2f)': ['倒立等大實像 (u = 2f)', '倒立等大实像 (u = 2f)'],
  'Real, Inverted, Magnified (f < u < 2f)': ['倒立放大實像 (f < u < 2f)', '倒立放大实像 (f < u < 2f)'],
  'Virtual, Upright, Magnified (u < f)': ['正立放大虛像 (u < f)', '正立放大虚像 (u < f)'],
  'Virtual, Upright, Diminished (Diverging)': ['正立縮小虛像（發散）', '正立缩小虚像（发散）'],
  'Image at Infinity (u = f)': ['成像於無限遠 (u = f)', '成像于无限远 (u = f)'],
  '1/v vs 1/u (Linear Verification)': ['1/v 對 1/u（線性驗證圖）', '1/v 对 1/u（线性验证图）'],
  'v vs u (Hyperbolic Lens Curve)': ['v 對 u（雙曲線成像圖）', 'v 对 u（双曲线成像图）'],
  'Object distance u (cm)': ['物距 u (cm)', '物距 u (cm)'],
  'Image distance v (cm)': ['像距 v (cm)', '像距 v (cm)'],

  // ─── Multi-Lens System ────────────────────────────────────────────
  'System Preset': ['光學系統預設', '光学系统预设'],
  'Custom': ['自訂', '自定义'],
  'Telescope': ['天文望遠鏡', '天文望远镜'],
  'Microscope': ['複式顯微鏡', '复式显微镜'],
  'Galilean': ['伽利略望遠鏡', '伽利略望远镜'],
  'Number of Lenses': ['透鏡數量', '透镜数量'],
  '2 Lenses': ['2 片透鏡', '2 片透镜'],
  '3 Lenses': ['3 片透鏡', '3 片透镜'],
  'Lens 1 focal length f₁': ['透鏡 1 焦距 f₁', '透镜 1 焦距 f₁'],
  'Lens 2 focal length f₂': ['透鏡 2 焦距 f₂', '透镜 2 焦距 f₂'],
  'Lens 3 focal length f₃': ['透鏡 3 焦距 f₃', '透镜 3 焦距 f₃'],
  'Separation d₁₂': ['間距 d₁₂', '间距 d₁₂'],
  'Separation d₂₃': ['間距 d₂₃', '间距 d₂₃'],
  'Object distance u₁': ['物距 u₁', '物距 u₁'],
  'Object height h_o': ['物高 h_o', '物高 h_o'],
  'Final Image': ['最終成像', '最终成像'],
  'Afocal (Telescope)': ['無焦系統（望遠鏡）', '无焦系统（望远镜）'],
  'Virtual Object u₂<0': ['虛物 u₂ < 0', '虚物 u₂ < 0'],
  'Real Final': ['最終實像', '最终实像'],
  'Virtual Final': ['最終虛像', '最终虚像'],
  'Step-by-Step Lens Imaging': ['逐級透鏡成像數據表', '逐级透镜成像数据表'],
  'Lens': ['透鏡', '透镜'],
  '|M_total| vs Lens Separation d₁₂': ['總放大率 |M| 對透鏡間距 d₁₂', '总放大率 |M| 对透镜间距 d₁₂'],
  'Lens separation d₁₂ (cm)': ['透鏡間距 d₁₂ (cm)', '透镜间距 d₁₂ (cm)'],

  // ─── Polarisers ───────────────────────────────────────────────────
  'Unpolarised': ['非偏振光', '非偏振光'],
  'Linear': ['線偏振光', '线偏振光'],
  'Circular': ['圓偏振光', '圆偏振光'],
  'Source Angle θ₀': ['光源偏振角 θ₀', '光源偏振角 θ₀'],
  'Polariser 1 (θ₁)': ['起偏器 P₁ (θ₁)', '起偏器 P₁ (θ₁)'],
  'Number of Polarisers': ['偏振片數量', '偏振片数量'],
  '2 Polarisers': ['2 片偏振片', '2 片偏振片'],
  '3 Polarisers (Add Middle)': ['3 片（加入中間片）', '3 片（加入中间片）'],
  'Switch to 3 Polarisers to demonstrate the 3-polariser paradox (0° → 45° → 90° = 12.5%)': [
    '切換至 3 片偏振片以示範三偏振片悖論（0° → 45° → 90° = 12.5%）',
    '切换至 3 片偏振片以示范三偏振片悖论（0° → 45° → 90° = 12.5%）',
  ],
  'Insert 3rd Middle Polariser': ['插入第三片中間偏振片', '插入第三片中间偏振片'],
  'Demonstrates the 3-polariser paradox (e.g. 0° → 45° → 90°)': ['示範三偏振片悖論（例：0° → 45° → 90°）', '示范三偏振片悖论（例：0° → 45° → 90°）'],
  'Middle Polariser (θ_mid)': ['中間偏振片 (θ_mid)', '中间偏振片 (θ_mid)'],
  'Middle Polariser 2 (θ_mid)': ['中間偏振片 2 (θ_mid)', '中间偏振片 2 (θ_mid)'],
  'Analyser (θ₂)': ['檢偏器 (θ₂)', '检偏器 (θ₂)'],
  'Analyser / Polariser 3 (θ₂)': ['檢偏器 / 偏振片 3 (θ₂)', '检偏器 / 偏振片 3 (θ₂)'],
  'Analyser Angle θ₂ (°)': ['檢偏器角度 θ₂ (°)', '检偏器角度 θ₂ (°)'],
  'I₀ (Source)': ['I₀（光源）', 'I₀（光源）'],
  'I₁ (after P₁)': ['I₁（經 P₁ 後）', 'I₁（经 P₁ 后）'],
  'I_out (Screen)': ['I_out（屏幕）', 'I_out（屏幕）'],
  '3-Filter Paradox': ['三偏振片悖論', '三偏振片悖论'],
  'Extinction (Blocked)': ['消光（完全阻擋）', '消光（完全阻挡）'],
  'Blocked at P₁': ['於 P₁ 處消光', '于 P₁ 处消光'],
  'Transmitting': ['透射中', '透射中'],
  "Malus's Law Curve": ['馬呂斯定律曲線', '马吕斯定律曲线'],

  // ─── Single Slit, Double Slit, Multiple Slits, Grating ────────────
  'Airy Disk (1.22λ/D)': ['艾里斑 (1.22λ/D)', '艾里斑 (1.22λ/D)'],
  'Central Width': ['中央亮紋寬度', '中央亮纹宽度'],
  'Slit Width a / Dia d_ap': ['縫寬 a / 孔徑 d_ap', '缝宽 a / 孔径 d_ap'],
  'Slit Separation d': ['狹縫間距 d', '狭缝间距 d'],
  'Slit separation d': ['狹縫間距 d', '狭缝间距 d'],
  'Slit Width a': ['狹縫寬度 a', '狭缝宽度 a'],
  'Slit width a': ['狹縫寬度 a', '狭缝宽度 a'],
  'Slit count N': ['狹縫數目 N', '狭缝数目 N'],
  'Slits N': ['狹縫數 N', '狭缝数 N'],
  'Subsidiary (N-2)': ['次級亮紋 (N-2)', '次级亮纹 (N-2)'],
  'Principal Δy': ['主極大間距 Δy', '主极大间距 Δy'],
  'Half-Width': ['半寬', '半宽'],
  'Sharp Maxima': ['尖銳主極大', '尖锐主极大'],
  'Central Max': ['中央亮紋', '中央亮纹'],
  'd / a ratio': ['d / a 比值', 'd / a 比值'],
  'Envelope On': ['包絡線已開啟', '包络线已开启'],
  'Ideal Double Slit': ['理想雙縫干涉', '理想双缝干涉'],
  'Incoherent — No Fringes': ['非相干 — 無干涉條紋', '非相干 — 无干涉条纹'],
  'Incoherent sources add intensities (no interference cross-term)': ['非相干光源強度直接相加（無干涉交叉項）', '非相干光源强度直接相加（无干涉交叉项）'],
  'Fringe Spacing Δy vs D': ['條紋間距 Δy 對屏幕距離 D', '条纹间距 Δy 对屏幕距离 D'],
  'Fringe Spacing Δy (mm)': ['條紋間距 Δy (mm)', '条纹间距 Δy (mm)'],
  'Screen Distance D (m)': ['屏幕距離 D (m)', '屏幕距离 D (m)'],
  'Screen Position y (mm)': ['屏幕位置 y (mm)', '屏幕位置 y (mm)'],
  'Normalized Intensity I / I₀': ['歸一化光強 I / I₀', '归一化光强 I / I₀'],
  'Intensity I / I₀ vs Position y': ['光強 I / I₀ 對位置 y', '光强 I / I₀ 对位置 y'],
  'Grating Density': ['光柵刻線密度', '光栅刻线密度'],
  'Higher density increases angular dispersion (smaller d).': ['刻線密度越高，光柵常數 d 越小，角角色散越大。', '刻线密度越高，光栅常数 d 越小，角色散越大。'],
  'Grating d': ['光柵常數 d', '光栅常数 d'],
  'Density': ['刻線密度', '刻线密度'],
  'Max Order': ['最高級數', '最高级数'],
  'Continuous Spectrum': ['連續光譜', '连续光谱'],
  'Order m': ['級數 m', '级数 m'],
  'Angle θₘ': ['角度 θₘ', '角度 θₘ'],
  'Screen?': ['落於屏幕？', '落于屏幕？'],
  'On Screen': ['屏幕內', '屏幕内'],
  'Off Screen': ['超出屏幕', '超出屏幕'],
  'Violet 380 nm': ['紫光 380 nm', '紫光 380 nm'],
  'Green 550 nm': ['綠光 550 nm', '绿光 550 nm'],
  'Red 700 nm': ['紅光 700 nm', '红光 700 nm'],
  'Diffraction Order m': ['繞射級數 m', '衍射级数 m'],
  'sin θₘ vs Order m': ['sin θₘ 對級數 m', 'sin θₘ 对级数 m'],
  'sin θₘ vs Order m (Dispersion)': ['sin θₘ 對級數 m（色散）', 'sin θₘ 对级数 m（色散）'],
  '+90° limit (sin θ = +1)': ['+90° 極限 (sin θ = +1)', '+90° 极限 (sin θ = +1)'],
  '−90° limit (sin θ = −1)': ['−90° 極限 (sin θ = −1)', '−90° 极限 (sin θ = −1)'],
  'White Light (25 λ)': ['白光 (25 波長)', '白光 (25 波长)'],

  // ─── Common 3D Sprite Labels ──────────────────────────────────────
  'Laser': ['雷射光源', '激光光源'],
  'Screen': ['屏幕', '屏幕'],
  'Screen (D)': ['屏幕 (D)', '屏幕 (D)'],
  'Object F': ['物體 F', '物体 F'],
  'Real Image': ['實像', '实像'],
  'Virtual Image': ['虛像', '虚像'],
  'Real Image F': ['實像 F', '实像 F'],
  'Virtual Image F': ['虛像 F', '虚像 F'],
  'Image at ∞': ['成像於 ∞', '成像于 ∞'],
  'Double Slit (d, a)': ['雙縫片 (d, a)', '双缝片 (d, a)'],
  'Grating (d)': ['光柵 (d)', '光栅 (d)'],
  'Eyepiece': ['目鏡', '目镜'],
  'Mirror 1': ['平面鏡 1', '平面镜 1'],
  'Mirror 2': ['平面鏡 2', '平面镜 2'],
  'Guided Exit': ['全反射導出', '全反射导出'],
  'Leakage!': ['漏光！', '漏光！'],
  'Macrobend Leak!': ['宏彎漏光！', '宏弯漏光！'],
  'Source (I₀)': ['光源 (I₀)', '光源 (I₀)'],
  'Unpolarised (I₀)': ['非偏振光 (I₀)', '非偏振光 (I₀)'],
  'Circular (I₀)': ['圓偏振光 (I₀)', '圆偏振光 (I₀)'],
  'Analyser': ['檢偏器', '检偏器'],
  'Object (F)': ['物體 (F)', '物体 (F)'],
  'Eyepiece / Eye': ['目鏡 / 眼睛', '目镜 / 眼睛'],
  'UPRIGHT · CENTERED': ['正立 · 置中', '正立 · 居中'],
  'Upright · Parallel': ['正立 · 平行', '正立 · 平行'],
  'Obj F': ['物體 F', '物体 F'],
  'Real · 180°': ['實像 · 180°', '实像 · 180°'],
  'Emergent ray is parallel to the incident ray, shifted laterally by Δz = d·sin(θ₁−θ₂)/cosθ₂.': [
    '出射光線與入射光線平行，產生側移 Δz = d·sin(θ₁−θ₂)/cosθ₂。',
    '出射光线与入射光线平行，产生侧移 Δz = d·sin(θ₁−θ₂)/cosθ₂。',
  ],
  'Only rays passing inside the open aperture transmit. Even if a principal ray is blocked by the iris/mount, aperture-edge rays still form the full (dimmer) F-image.': [
    '僅穿過開放光圈孔徑的光線才能透過透鏡；即使某條主光線被光圈擋住，其餘邊緣光線仍能形成完整但較暗的「F」像。',
    '仅穿过开放光圈孔径的光线才能透过透镜；即使某条主光线被光圈挡住，其余边缘光线仍能形成完整但较暗的“F”像。',
  ],
  'Because θ₁ = θ₂, the mirrors are parallel and Δθ_out = 2(θ₁ − θ₂) = 0°. The emergent beam is parallel to the incident beam and the image is upright.': [
    '因 θ₁ = θ₂，兩面平面鏡平行，故 Δθ_out = 2(θ₁ − θ₂) = 0°；出射光線與入射光線平行且成像正立。',
    '因 θ₁ = θ₂，两面平面镜平行，故 Δθ_out = 2(θ₁ − θ₂) = 0°；出射光线与入射光线平行且成像正立。',
  ],
  'Two reflections preserve upright orientation (not inverted or flipped).': [
    '兩次反射使左右與上下反轉互相抵消，保持正立像。',
    '两次反射使左右与上下反转互相抵消，保持正立像。',
  ],
};

/**
 * Dynamic regex translation patterns for strings containing numbers/variables.
 */
const PATTERNS = [
  [/^(\d+)-Slit Plate$/, (m) => [`${m[1]} 縫板`, `${m[1]} 缝板`]],
  [/^N = (\d+) Slits$/, (m) => [`N = ${m[1]} 狹縫`, `N = ${m[1]} 狭缝`]],
  [/^Brightness:\s*(.+)$/, (m) => [`亮度：${m[1]}`, `亮度：${m[1]}`]],
  [/^Core \(n_core = ([^)]+)\)$/, (m) => [`纖芯 (n = ${m[1]})`, `纤芯 (n = ${m[1]})`]],
  [/^Cladding \(n_clad = ([^)]+)\)$/, (m) => [`包層 (n = ${m[1]})`, `包层 (n = ${m[1]})`]],
  [/^Acceptance Cone \(([^)]+)\)$/, (m) => [`接收錐角 (${m[1]})`, `接收锥角 (${m[1]})`]],
  [/^Medium n₁ = (.+)$/, (m) => [`介質 n₁ = ${m[1]}`, `介质 n₁ = ${m[1]}`]],
  [/^Linear θ₀ = (\d+)°$/, (m) => [`線偏振 θ₀ = ${m[1]}°`, `线偏振 θ₀ = ${m[1]}°`]],
  [/^I_?out \/ I₀ = (.+)$/, (m) => [`I_out / I₀ = ${m[1]}`, `I_out / I₀ = ${m[1]}`]],
  [/^1st Min (.+)$/, (m) => [`第一暗紋 ${m[1]}`, `第一暗纹 ${m[1]}`]],
  [/^Slope = (.+)$/, (m) => [`斜率 = ${m[1]}`, `斜率 = ${m[1]}`]],
  [/^m = ±(\d+) \((.+)\)$/, (m) => [`m = ±${m[1]} (${m[2]})`, `m = ±${m[1]} (${m[2]})`]],
  [/^Missing order active.*$/, (m) => [`出現缺級現象（d/a 接近整數）`, `出现缺级现象（d/a 接近整数）`]],
  [/^Spectral overlap:/, () => [`光譜重疊：`, `光谱重叠：`]],
  [/^180° inverted \(screen\)/, () => [`180° 倒立（屏幕實像）`, `180° 倒立（屏幕实像）`]],
  [/^180° inverted on screen · Brightness:\s*(.+)$/, (m) => [`屏幕倒立實像 180° · 亮度：${m[1]}`, `屏幕倒立实像 180° · 亮度：${m[1]}`]],
  [/^Upright virtual/, () => [`正立虛像`, `正立虚像`]],
  [/^All Visible Order Angles \((.+)\)$/, (m) => [`所有可見級數角度 (${m[1]})`, `所有可见级数角度 (${m[1]})`]],
  [/^All Valid Order Angles \((.+)\)$/, (m) => [`所有有效級數角度 (${m[1]})`, `所有有效级数角度 (${m[1]})`]],
  [/^Δθ = 2\(θ₁ − θ₂\) at fixed θ₁ = ([^·]+)· Exact slope = (.+)$/, (m) => [`固定 θ₁ = ${m[1].trim()} 時 Δθ = 2(θ₁ − θ₂) · 理論斜率 = ${m[2]}`, `固定 θ₁ = ${m[1].trim()} 时 Δθ = 2(θ₁ − θ₂) · 理论斜率 = ${m[2]}`]],
  [/^slope = ([^|]+)\|\s*θ₁ = (.+)$/, (m) => [`斜率 = ${m[1].trim()} | θ₁ = ${m[2]}`, `斜率 = ${m[1].trim()} | θ₁ = ${m[2]}`]],
  [/^slope = (.+)$/, (m) => [`斜率 = ${m[1]}`, `斜率 = ${m[1]}`]],
  [/^Maxima θ:\s*(.+)$/, (m) => [`各級亮紋角 θ：${m[1]}`, `各级亮纹角 θ：${m[1]}`]],
];

/**
 * Translate a UI / HUD / Graph / Sprite string to the active language (or explicit lang).
 * Falls back cleanly to the original English string when no translation entry exists.
 */
export function translateText(text, lang = currentLang) {
  if (typeof text !== 'string' || !text) return text;
  if (lang === 'en') return text;

  const idx = lang === 'zh-Hant' ? 0 : 1;
  const direct = DICT[text];
  if (direct) return direct[idx];

  const trimmed = text.trim();
  const directTrim = DICT[trimmed];
  if (directTrim) return directTrim[idx];

  for (const [re, fn] of PATTERNS) {
    const match = trimmed.match(re);
    if (match) {
      const out = fn(match);
      return out[idx];
    }
  }

  // Handle common dynamic description substrings
  if (idx === 0) {
    return trimmed
      .replace(/^Explore /, '探索 ')
      .replace(/^Observe /, '觀察 ')
      .replace(/Refracting/, '折射')
      .replace(/Virtual/, '虛像')
      .replace(/Real/, '實像')
      .replace(/Upright/, '正立')
      .replace(/Inverted/, '倒立')
      .replace(/White Light/, '白光')
      .replace(/Monochromatic/, '單色光');
  }
  return trimmed
    .replace(/^Explore /, '探索 ')
    .replace(/^Observe /, '观察 ')
    .replace(/Refracting/, '折射')
    .replace(/Virtual/, '虚像')
    .replace(/Real/, '实像')
    .replace(/Upright/, '正立')
    .replace(/Inverted/, '倒立')
    .replace(/White Light/, '白光')
    .replace(/Monochromatic/, '单色光');
}

/**
 * Translate an experiment description cleanly using dedicated dictionary entries.
 */
const EXP_DESC = {
  glassBlock: [
    '探索平行長方形玻璃磚中的斯涅爾定律、側移距離、菲涅爾部分反射、全內反射及白光色散。',
    '探索平行长方形玻璃砖中的斯涅耳定律、侧移距离、菲涅耳部分反射、全内反射及白光色散。',
  ],
  semicircularBlock: [
    '光線沿半徑射入曲面時呈法線入射（零偏折），便於驗證斯涅爾定律並精準量度臨界角 θc。',
    '光线沿半径射入曲面时呈法线入射（零偏折），便于验证斯涅耳定律并精准测量临界角 θc。',
  ],
  triangularPrism: [
    '觀察三稜鏡折射、最小偏向角 δ_min、出射面全內反射及柯西色散形成的連續彩虹光譜。',
    '观察三棱镜折射、最小偏向角 δ_min、出射面全内反射及柯西色散形成的连续彩虹光谱。',
  ],
  opticalFibre: [
    '模擬階躍折射率光纖中的全內反射導光、數值孔徑 NA、接收錐角、色散及彎曲宏彎漏光。',
    '模拟阶跃折射率光纤中的全内反射导光、数值孔径 NA、接收锥角、色散及弯曲宏弯漏光。',
  ],
  periscope: [
    '獨立旋轉兩面平面鏡，觀察反射定律、雙重反射形成的正立像，以及出射偏轉角 Δθ = 2(θ₁ − θ₂)。',
    '独立旋转两面平面镜，观察反射定律、双重反射形成的正立像，以及出射偏转角 Δθ = 2(θ₁ − θ₂)。',
  ],
  angledMirrors: [
    '調整兩面夾角平面鏡 θ（20°–180°），觀察等距像圓上的多個虛像 N = 360°/θ − 1、奇偶反轉，並追蹤任意虛像的真實多反射光路。',
    '调整两面夹角平面镜 θ（20°–180°），观察等距像圆上的多个虚像 N = 360°/θ − 1、奇偶反转，并追踪任意虚像的真实多反射光路。',
  ],
  thinLenses: [
    '將發光「F」物體平行置於透鏡平面，觀察三條主光線、光圈孔徑對亮度的影響及實／虛像預覽。',
    '将发光“F”物体平行置于透镜平面，观察三条主光线、光圈孔径对亮度的影响及实／虚像预览。',
  ],
  multiLens: [
    '組合 2 或 3 片凸／凹透鏡，模擬天文望遠鏡、複式顯微鏡與伽利略望遠鏡的逐級成像與總放大率。',
    '组合 2 或 3 片凸／凹透镜，模拟天文望远镜、复式显微镜与伽利略望远镜的逐级成像与总放大率。',
  ],
  polarisers: [
    '切換非偏振、線偏振及圓偏振光源，觀察 3D 電場振盪、馬呂斯定律與三偏振片悖論。',
    '切换非偏振、线偏振及圆偏振光源，观察 3D 电场振荡、马吕斯定律与三偏振片悖论。',
  ],
  singleSlit: [
    '比較長方形單縫繞射與圓形小孔艾里斑 (1.22λ/D)，觀察單色光與白光繞射條紋。',
    '比较长方形单缝衍射与圆形小孔艾里斑 (1.22λ/D)，观察单色光与白光衍射条纹。',
  ],
  doubleSlit: [
    '觀察楊氏雙縫干涉條紋、單縫繞射包絡線、缺級現象、白光條紋及相干／非相干光源差異。',
    '观察杨氏双缝干涉条纹、单缝衍射包络线、缺级现象、白光条纹及相干／非相干光源差异。',
  ],
  multipleSlits: [
    '觀察增加狹縫數目 N 如何令主極大尖銳化 (∝ 1/N)，並在相鄰主極大之間形成 (N − 2) 條次級亮紋。',
    '观察增加狭缝数目 N 如何令主极大尖锐化 (∝ 1/N)，并在相邻主极大之间形成 (N − 2) 条次级亮纹。',
  ],
  diffractionGrating: [
    '利用光柵方程 d sinθₘ = mλ 觀察各級單色繞射光束、連續白光光譜重疊及完整角度數據表。',
    '利用光栅方程 d sinθₘ = mλ 观察各级单色衍射光束、连续白光光谱重叠及完整角度数据表。',
  ],
  rainbow: [
    '追蹤太陽光在球形水滴內的折射與 1 次／2 次內反射，理解主虹 (42°)、副虹 (51°)、顏色反轉與亞歷山大暗帶。',
    '追踪太阳光在球形水滴内的折射与 1 次／2 次内反射，理解主虹 (42°)、副虹 (51°)、颜色反转与亚历山大暗带。',
  ],
  mirage: [
    '模擬大氣連續折射率梯度 n(y) cosα(y) = 常數，觀察路面下現蜃景（倒立水影）與海面上現蜃景（懸浮船影）。',
    '模拟大气连续折射率梯度 n(y) cosα(y) = 常数，观察路面下现蜃景（倒立水影）与海面上现蜃景（悬浮船影）。',
  ],
  fishWater: [
    '從空氣觀察水中魚的視深 d′ ≈ d/n 與斜視更淺效應，並切換魚眼視角觀察 48.8° 斯涅爾窗與全內反射。',
    '从空气观察水中鱼的视深 d′ ≈ d/n 与斜视更浅效应，并切换鱼眼视角观察 48.8° 斯涅耳窗与全内反射。',
  ],
  eyeDefects: [
    '探討近視、遠視、老花眼與散光的成因，並自由加入不同焦距的凸透鏡或凹透鏡，觀察視網膜清晰度與度數 P = 1/f。',
    '探讨近视、远视、老花眼与散光的成因，并自由加入不同焦距的凸透镜或凹透镜，观察视网膜清晰度与度数 P = 1/f。',
  ],
  thinFilm: [
    '利用精確艾里多光束公式與 π 相位反轉，模擬肥皂泡、水面油膜與鏡頭抗反射鍍膜的建設性／破壞性干涉與虹彩。',
    '利用精确艾里多光束公式与 π 相位反转，模拟肥皂泡、水面油膜与镜头抗反射镀膜的相长／相消干涉与虹彩。',
  ],
};

export function translateExpDesc(expId, fallbackEn, lang = currentLang) {
  if (lang === 'en') return fallbackEn;
  const entry = EXP_DESC[expId];
  if (!entry) return translateText(fallbackEn, lang);
  return lang === 'zh-Hant' ? entry[0] : entry[1];
}
