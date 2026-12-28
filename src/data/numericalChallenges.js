/**
 * 2 auto-gradable numerical calculation challenges for EACH of the 24 optical bench experiments
 * (48 calculation challenges total).
 *
 * Categories:
 * - Geometric Optics (10): glassBlock, semicircularBlock, triangularPrism, opticalFibre,
 *   periscope, angledMirrors, curvedMirrors, tirPrisms, thinLenses, multiLens
 * - Atmospheric & Everyday Optics (5): rainbow, mirage, fishWater, eyeDefects, colourScattering
 * - Wave & Physical Optics (9): polarisers, brewsterGlare, thinFilm, rippleTank, singleSlit,
 *   rayleighResolution, doubleSlit, multipleSlits, diffractionGrating
 *
 * Locales:
 * - en: English (HKDSE / A-Level / IB Physics)
 * - zh-Hant: 繁體中文（HKDSE／台灣高中物理標準術語）
 * - zh-Hans: 简体中文（高中物理标准术语）
 */

export const NUMERICAL_CHALLENGES = {
  // ═══════════════════════════════════════════════════════════════════════
  // GEOMETRIC OPTICS (10 experiments)
  // ═══════════════════════════════════════════════════════════════════════

  glassBlock: [
    {
      answer: 25.4,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'A monochromatic light ray in air (n₁ = 1.00) strikes a rectangular crown-glass block (n₂ = 1.50) at an incident angle θ₁ = 40.0°. Calculate the angle of refraction θ₂ inside the glass.',
        'zh-Hant': '一束單色光由空氣（n₁ = 1.00）以入射角 θ₁ = 40.0° 射入長方形冕牌玻璃磚（n₂ = 1.50）。求玻璃內的折射角 θ₂。',
        'zh-Hans': '一束单色光由空气（n₁ = 1.00）以入射角 θ₁ = 40.0° 射入矩形冕牌玻璃砖（n₂ = 1.50）。求玻璃内的折射角 θ₂。',
      },
      hint: {
        en: 'Apply Snell’s law: n₁ sin θ₁ = n₂ sin θ₂, so θ₂ = arcsin((n₁ / n₂) sin θ₁).',
        'zh-Hant': '運用斯涅爾定律：n₁ sin θ₁ = n₂ sin θ₂，即 θ₂ = arcsin((n₁ / n₂) sin θ₁)。',
        'zh-Hans': '运用斯涅耳定律：n₁ sin θ₁ = n₂ sin θ₂，即 θ₂ = arcsin((n₁ / n₂) sin θ₁)。',
      },
      solution: {
        en: 'sin θ₂ = (1.00 × sin 40.0°) / 1.50 = 0.6428 / 1.50 = 0.4285 → θ₂ = arcsin(0.4285) ≈ 25.4°.',
        'zh-Hant': 'sin θ₂ = (1.00 × sin 40.0°) / 1.50 = 0.6428 / 1.50 = 0.4285 → θ₂ = arcsin(0.4285) ≈ 25.4°。',
        'zh-Hans': 'sin θ₂ = (1.00 × sin 40.0°) / 1.50 = 0.6428 / 1.50 = 0.4285 → θ₂ = arcsin(0.4285) ≈ 25.4°。',
      },
    },
    {
      answer: 1.32,
      tolerance: 0.05,
      unit: 'cm',
      prompt: {
        en: 'A light ray in air (n₁ = 1.00) enters a parallel-sided glass block (n₂ = 1.50) of thickness d = 4.00 cm at an incident angle θ₁ = 45.0°. Calculate the lateral displacement Δz of the emergent ray.',
        'zh-Hant': '一束光由空氣（n₁ = 1.00）以入射角 θ₁ = 45.0° 射入厚度 d = 4.00 cm 的平行玻璃磚（n₂ = 1.50）。求平行出射光線的側移距離 Δz。',
        'zh-Hans': '一束光由空气（n₁ = 1.00）以入射角 θ₁ = 45.0° 射入厚度 d = 4.00 cm 的平行玻璃砖（n₂ = 1.50）。求平行出射光线的侧移量 Δz。',
      },
      hint: {
        en: 'First find θ₂ using Snell’s law, then substitute into Δz = d sin(θ₁ − θ₂) / cos θ₂.',
        'zh-Hant': '先以斯涅爾定律求出 θ₂，再代入側移公式 Δz = d sin(θ₁ − θ₂) / cos θ₂。',
        'zh-Hans': '先用斯涅耳定律求出 θ₂，再代入侧移公式 Δz = d sin(θ₁ − θ₂) / cos θ₂。',
      },
      solution: {
        en: 'θ₂ = arcsin(sin 45.0° / 1.50) = 28.13°. Then Δz = 4.00 × sin(45.0° − 28.13°) / cos(28.13°) = 4.00 × 0.2903 / 0.8819 ≈ 1.32 cm.',
        'zh-Hant': 'θ₂ = arcsin(sin 45.0° / 1.50) = 28.13°。因此 Δz = 4.00 × sin(45.0° − 28.13°) / cos(28.13°) = 4.00 × 0.2903 / 0.8819 ≈ 1.32 cm。',
        'zh-Hans': 'θ₂ = arcsin(sin 45.0° / 1.50) = 28.13°。因此 Δz = 4.00 × sin(45.0° − 28.13°) / cos(28.13°) = 4.00 × 0.2903 / 0.8819 ≈ 1.32 cm。',
      },
    },
  ],

  semicircularBlock: [
    {
      answer: 38.1,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'Light travels inside a semicircular flint-glass block (n_g = 1.62) and strikes the flat face bordering air (n₀ = 1.00). Calculate the critical angle θc for total internal reflection.',
        'zh-Hant': '光線沿半圓形燧石玻璃磚（n_g = 1.62）內部射向與空氣（n₀ = 1.00）相接的平面介面。求發生全內反射的臨界角 θc。',
        'zh-Hans': '光线沿半圆形火石玻璃砖（n_g = 1.62）内部射向与空气（n₀ = 1.00）相接的平面界面。求发生全内反射的临界角 θc。',
      },
      hint: {
        en: 'At the critical angle, the refracted ray grazes the surface (θ_air = 90°), giving sin θc = n₀ / n_g.',
        'zh-Hant': '臨界角條件為折射光線沿介面掠射（θ_air = 90°），故 sin θc = n₀ / n_g。',
        'zh-Hans': '临界角条件为折射光线沿界面掠射（θ_air = 90°），故 sin θc = n₀ / n_g。',
      },
      solution: {
        en: 'sin θc = 1.00 / 1.62 = 0.6173 → θc = arcsin(0.6173) ≈ 38.1°.',
        'zh-Hant': 'sin θc = 1.00 / 1.62 = 0.6173 → θc = arcsin(0.6173) ≈ 38.1°。',
        'zh-Hans': 'sin θc = 1.00 / 1.62 = 0.6173 → θc = arcsin(0.6173) ≈ 38.1°。',
      },
    },
    {
      answer: 48.6,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'A laser beam enters the curved side of a semicircular glass block (n_g = 1.50) radially and strikes the centre of the flat face at θ_glass = 30.0° toward air (n₀ = 1.00). Calculate the refracted angle θ_air in air.',
        'zh-Hant': '一束雷射光沿半徑垂直射入半圓形玻璃磚（n_g = 1.50）的弧面，並以 θ_glass = 30.0° 射向平面中心進入空氣（n₀ = 1.00）。求空氣中的折射角 θ_air。',
        'zh-Hans': '一束激光沿半径垂直射入半圆形玻璃砖（n_g = 1.50）的弧面，并以 θ_glass = 30.0° 射向平面中心进入空气（n₀ = 1.00）。求空气中的折射角 θ_air。',
      },
      hint: {
        en: 'No bending occurs at the curved entry face; at the flat face apply n_g sin θ_glass = n₀ sin θ_air.',
        'zh-Hant': '光線沿半徑射入弧面時不偏折；在平面介面運用 n_g sin θ_glass = n₀ sin θ_air。',
        'zh-Hans': '光线沿半径射入弧面时不偏折；在平面界面运用 n_g sin θ_glass = n₀ sin θ_air。',
      },
      solution: {
        en: 'sin θ_air = 1.50 × sin 30.0° = 1.50 × 0.500 = 0.750 → θ_air = arcsin(0.750) ≈ 48.6°.',
        'zh-Hant': 'sin θ_air = 1.50 × sin 30.0° = 1.50 × 0.500 = 0.750 → θ_air = arcsin(0.750) ≈ 48.6°。',
        'zh-Hans': 'sin θ_air = 1.50 × sin 30.0° = 1.50 × 0.500 = 0.750 → θ_air = arcsin(0.750) ≈ 48.6°。',
      },
    },
  ],

  triangularPrism: [
    {
      answer: 1.51,
      tolerance: 0.02,
      unit: '',
      prompt: {
        en: 'An equilateral glass prism (apex angle A = 60.0°) in air produces a minimum deviation angle δ_min = 38.0° for yellow light. Calculate the refractive index n of the glass.',
        'zh-Hant': '一個置於空氣中的等邊玻璃三稜鏡（頂角 A = 60.0°）對黃光產生最小偏向角 δ_min = 38.0°。求該玻璃的折射率 n。',
        'zh-Hans': '一个置于空气中的等边玻璃三棱镜（顶角 A = 60.0°）对黄光产生最小偏向角 δ_min = 38.0°。求该玻璃的折射率 n。',
      },
      hint: {
        en: 'Use the minimum-deviation prism formula: n = sin((A + δ_min) / 2) / sin(A / 2).',
        'zh-Hant': '使用最小偏向角折射率公式：n = sin((A + δ_min) / 2) / sin(A / 2)。',
        'zh-Hans': '使用最小偏向角折射率公式：n = sin((A + δ_min) / 2) / sin(A / 2)。',
      },
      solution: {
        en: 'n = sin((60.0° + 38.0°) / 2) / sin(60.0° / 2) = sin(49.0°) / sin(30.0°) = 0.7547 / 0.5000 ≈ 1.51.',
        'zh-Hant': 'n = sin((60.0° + 38.0°) / 2) / sin(60.0° / 2) = sin(49.0°) / sin(30.0°) = 0.7547 / 0.5000 ≈ 1.51。',
        'zh-Hans': 'n = sin((60.0° + 38.0°) / 2) / sin(60.0° / 2) = sin(49.0°) / sin(30.0°) = 0.7547 / 0.5000 ≈ 1.51。',
      },
    },
    {
      answer: 37.4,
      tolerance: 0.4,
      unit: '°',
      prompt: {
        en: 'A monochromatic ray in air strikes one face of an equilateral glass prism (A = 60.0°, n = 1.50) at an incident angle i₁ = 45.0°. Calculate the total deviation angle δ of the emergent ray.',
        'zh-Hant': '一束單色光由空氣以入射角 i₁ = 45.0° 射入等邊玻璃三稜鏡（A = 60.0°，n = 1.50）的一側面。求出射光線的總偏向角 δ。',
        'zh-Hans': '一束单色光由空气以入射角 i₁ = 45.0° 射入等边玻璃三棱镜（A = 60.0°，n = 1.50）的一侧面。求出射光线的总偏向角 δ。',
      },
      hint: {
        en: 'Find r₁ via Snell’s law, then r₂ = A − r₁, then exit angle i₂ via Snell’s law, and finally δ = i₁ + i₂ − A.',
        'zh-Hant': '先以斯涅爾定律求 r₁，由 r₂ = A − r₁ 求第二面入射角，再求折射出射角 i₂，最後計算 δ = i₁ + i₂ − A。',
        'zh-Hans': '先用斯涅耳定律求 r₁，由 r₂ = A − r₁ 得第二面入射角，再求出射角 i₂，最后计算 δ = i₁ + i₂ − A。',
      },
      solution: {
        en: 'r₁ = arcsin(sin 45.0° / 1.50) = 28.13°. r₂ = 60.0° − 28.13° = 31.87°. i₂ = arcsin(1.50 sin 31.87°) = 52.38°. Hence δ = 45.0° + 52.38° − 60.0° ≈ 37.4°.',
        'zh-Hant': 'r₁ = arcsin(sin 45.0° / 1.50) = 28.13°；r₂ = 60.0° − 28.13° = 31.87°；i₂ = arcsin(1.50 sin 31.87°) = 52.38°。故 δ = 45.0° + 52.38° − 60.0° ≈ 37.4°。',
        'zh-Hans': 'r₁ = arcsin(sin 45.0° / 1.50) = 28.13°；r₂ = 60.0° − 28.13° = 31.87°；i₂ = arcsin(1.50 sin 31.87°) = 52.38°。故 δ = 45.0° + 52.38° − 60.0° ≈ 37.4°。',
      },
    },
  ],

  opticalFibre: [
    {
      answer: 0.42,
      tolerance: 0.01,
      unit: '',
      prompt: {
        en: 'A step-index optical fibre has a glass core of refractive index n_core = 1.50 surrounded by cladding of refractive index n_clad = 1.44. Calculate its numerical aperture NA.',
        'zh-Hant': '一條階躍折射率光纖的玻璃纖芯折射率為 n_core = 1.50，包層折射率為 n_clad = 1.44。求該光纖的數值孔徑 NA。',
        'zh-Hans': '一条阶跃折射率光纤的玻璃纤芯折射率为 n_core = 1.50，包层折射率为 n_clad = 1.44。求该光纤的数值孔径 NA。',
      },
      hint: {
        en: 'Use NA = √(n_core² − n_clad²).',
        'zh-Hant': '使用公式 NA = √(n_core² − n_clad²)。',
        'zh-Hans': '使用公式 NA = √(n_core² − n_clad²)。',
      },
      solution: {
        en: 'NA = √(1.50² − 1.44²) = √(2.25 − 2.0736) = √0.1764 = 0.42.',
        'zh-Hant': 'NA = √(1.50² − 1.44²) = √(2.25 − 2.0736) = √0.1764 = 0.42。',
        'zh-Hans': 'NA = √(1.50² − 1.44²) = √(2.25 − 2.0736) = √0.1764 = 0.42。',
      },
    },
    {
      answer: 24.8,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'An optical fibre with core index n_core = 1.50 and cladding index n_clad = 1.44 has its entry face in air (n₀ = 1.00). Calculate the maximum acceptance half-angle θ_max for rays to undergo total internal reflection along the core.',
        'zh-Hant': '一條纖芯折射率 n_core = 1.50、包層折射率 n_clad = 1.44 的光纖端面置於空氣（n₀ = 1.00）中。求光線能沿纖芯發生全內反射的最大接收半角 θ_max。',
        'zh-Hans': '一条纤芯折射率 n_core = 1.50、包层折射率 n_clad = 1.44 的光纤端面置于空气（n₀ = 1.00）中。求光线能沿纤芯发生全内反射的最大接收半角 θ_max。',
      },
      hint: {
        en: 'Apply n₀ sin θ_max = NA = √(n_core² − n_clad²).',
        'zh-Hant': '運用 n₀ sin θ_max = NA = √(n_core² − n_clad²)。',
        'zh-Hans': '运用 n₀ sin θ_max = NA = √(n_core² − n_clad²)。',
      },
      solution: {
        en: 'NA = √(1.50² − 1.44²) = 0.42. In air (n₀ = 1.00), sin θ_max = 0.42 / 1.00 → θ_max = arcsin(0.42) ≈ 24.8°.',
        'zh-Hant': 'NA = √(1.50² − 1.44²) = 0.42。在空氣中（n₀ = 1.00），sin θ_max = 0.42 / 1.00 → θ_max = arcsin(0.42) ≈ 24.8°。',
        'zh-Hans': 'NA = √(1.50² − 1.44²) = 0.42。在空气中（n₀ = 1.00），sin θ_max = 0.42 / 1.00 → θ_max = arcsin(0.42) ≈ 24.8°。',
      },
    },
  ],

  periscope: [
    {
      answer: 12.0,
      tolerance: 0.2,
      unit: '°',
      prompt: {
        en: 'In a two-mirror periscope, the upper mirror is tilted at θ₁ = 51.0° and the lower mirror remains at θ₂ = 45.0° (both measured in the same convention from the horizontal). Calculate the magnitude of the net angular deviation δ_net of the emergent ray from the incoming horizontal direction.',
        'zh-Hant': '在雙鏡潛望鏡中，上平面鏡傾角被調至 θ₁ = 51.0°，下平面鏡保持在 θ₂ = 45.0°（均與水平面同向度量）。求出射光線相對原水平入射方向的總偏折角大小 δ_net。',
        'zh-Hans': '在双镜潜望镜中，上平面镜倾角调至 θ₁ = 51.0°，下平面镜保持在 θ₂ = 45.0°（均与水平面同向度量）。求出射光线相对原水平入射方向的总偏向角大小 δ_net。',
      },
      hint: {
        en: 'By the mirror-rotation rule for two facing mirrors, δ_net = 2|θ₁ − θ₂|.',
        'zh-Hant': '根據雙鏡偏折及轉鏡規則：δ_net = 2|θ₁ − θ₂|。',
        'zh-Hans': '根据双镜偏向及转镜定律：δ_net = 2|θ₁ − θ₂|。',
      },
      solution: {
        en: 'Tilting one mirror by 6.0° relative to the other deviates the beam by twice the mismatch: δ_net = 2 × |51.0° − 45.0°| = 12.0°.',
        'zh-Hant': '兩面鏡子的傾角相差 6.0°，令光束總偏折角為傾角差的兩倍：δ_net = 2 × |51.0° − 45.0°| = 12.0°。',
        'zh-Hans': '两面镜子的倾角相差 6.0°，使光束总偏向角为倾角差的两倍：δ_net = 2 × |51.0° − 45.0°| = 12.0°。',
      },
    },
    {
      answer: 4.0,
      tolerance: 0.05,
      unit: 'm',
      prompt: {
        en: 'An object stands 2.50 m horizontally in front of the upper mirror of a standard 45°–45° periscope. The vertical distance between the centres of the two mirrors is 1.20 m, and the observer’s eye is 0.30 m behind the lower mirror. How far away does the final virtual image appear from the observer’s eye?',
        'zh-Hant': '一物體位於標準 45°–45° 潛望鏡上鏡正前方水平距離 2.50 m 處。上下兩鏡中心的垂直距離為 1.20 m，觀察者眼睛位於下鏡後方 0.30 m。求觀察者所見最終虛像與眼睛之間的表觀距離。',
        'zh-Hans': '一物体位于标准 45°–45° 潜望镜上镜正前方水平距离 2.50 m 处。上下两镜中心的垂直间距为 1.20 m，观察者眼睛位于下镜后方 0.30 m。求观察者所见最终虚像到眼睛的表观距离。',
      },
      hint: {
        en: 'Each plane mirror preserves optical path length, so the apparent distance equals the total ray path from object to upper mirror to lower mirror to eye.',
        'zh-Hant': '每面平面鏡均保持物像等距，因此虛像距離等於光線由物體經上鏡、下鏡到達眼睛的總光程。',
        'zh-Hans': '每面平面镜都保持物像等距，因此虚像距离等于光线由物体经上镜、下镜到达眼睛的总光程。',
      },
      solution: {
        en: 'Total optical path distance = 2.50 m + 1.20 m + 0.30 m = 4.00 m.',
        'zh-Hant': '總光程距離 = 2.50 m + 1.20 m + 0.30 m = 4.00 m。',
        'zh-Hans': '总光程距离 = 2.50 m + 1.20 m + 0.30 m = 4.00 m。',
      },
    },
  ],

  angledMirrors: [
    {
      answer: 9,
      tolerance: 0,
      unit: '',
      prompt: {
        en: 'Two vertical plane mirrors are hinged together at an angle θ = 36.0°, with an object placed anywhere between them. Calculate the total number of virtual images N formed.',
        'zh-Hant': '兩面豎直平面鏡以夾角 θ = 36.0° 鉸接，在兩鏡之間任意放置一物體。求所形成的虛像總數 N。',
        'zh-Hans': '两面竖直平面镜以夹角 θ = 36.0° 铰接，在两镜之间任意放置一物体。求所形成的虚像总数 N。',
      },
      hint: {
        en: 'Check whether 360° / θ is an even integer; if so, N = (360° / θ) − 1 for every object position.',
        'zh-Hant': '先檢查 360° / θ 是否為偶數；若為偶數，不論物體位置如何，像數均為 N = (360° / θ) − 1。',
        'zh-Hans': '先检查 360° / θ 是否为偶数；若为偶数，无论物体位置如何，像数均为 N = (360° / θ) − 1。',
      },
      solution: {
        en: '360° / 36.0° = 10 (even), so the final pair of images overlaps behind the mirrors: N = 10 − 1 = 9 images.',
        'zh-Hant': '360° / 36.0° = 10（偶數），最末一對像於鏡後重合，故 N = 10 − 1 = 9 個像。',
        'zh-Hans': '360° / 36.0° = 10（偶数），最末一对像在镜后重合，故 N = 10 − 1 = 9 个像。',
      },
    },
    {
      answer: 130,
      tolerance: 0.5,
      unit: '°',
      prompt: {
        en: 'Two plane mirrors meet at an angle θ = 65.0°. A light ray lying in the plane perpendicular to the hinge reflects once off Mirror 1 and once off Mirror 2 before exiting. Calculate the total angle Δψ through which the ray’s direction is rotated.',
        'zh-Hant': '兩面平面鏡相交成夾角 θ = 65.0°。一條位於垂直於鏡鉸平面內的光線先後在鏡 1 及鏡 2 各反射一次後射出。求光線傳播方向旋轉的總角度 Δψ。',
        'zh-Hans': '两面平面镜相交成夹角 θ = 65.0°。一条位于垂直于镜铰平面内的光线先后在镜 1 和镜 2 各反射一次后射出。求光线传播方向旋转的总角度 Δψ。',
      },
      hint: {
        en: 'Two successive reflections across mirrors at angle θ rotate any ray by Δψ = 2θ regardless of entry angle.',
        'zh-Hant': '光線先後經夾角為 θ 的兩面鏡反射各一次，總偏轉角必為 Δψ = 2θ，與入射方向無關。',
        'zh-Hans': '光线先后经夹角为 θ 的两面镜各反射一次，总偏转角恒为 Δψ = 2θ，与入射方向无关。',
      },
      solution: {
        en: 'Δψ = 2θ = 2 × 65.0° = 130°.',
        'zh-Hant': 'Δψ = 2θ = 2 × 65.0° = 130°。',
        'zh-Hans': 'Δψ = 2θ = 2 × 65.0° = 130°。',
      },
    },
  ],

  curvedMirrors: [
    {
      answer: 15.0,
      tolerance: 0.2,
      unit: 'cm',
      prompt: {
        en: 'An object is placed u = 30.0 cm in front of a concave spherical mirror whose radius of curvature is R = 20.0 cm. Calculate the distance v of the real image in front of the mirror.',
        'zh-Hant': '一物體置於曲率半徑 R = 20.0 cm 的凹面鏡前方 u = 30.0 cm 處。求所成實像在鏡前的像距 v。',
        'zh-Hans': '一物体置于曲率半径 R = 20.0 cm 的凹面镜前方 u = 30.0 cm 处。求所成实像在镜前的像距 v。',
      },
      hint: {
        en: 'First find the focal length f = R / 2, then apply the mirror equation 1/u + 1/v = 1/f.',
        'zh-Hant': '先由 f = R / 2 求焦距，再運用球面鏡公式 1/u + 1/v = 1/f。',
        'zh-Hans': '先由 f = R / 2 求焦距，再运用球面镜公式 1/u + 1/v = 1/f。',
      },
      solution: {
        en: 'f = R / 2 = 20.0 / 2 = +10.0 cm. Then 1/v = 1/10.0 − 1/30.0 = 2/30.0 = 1/15.0 → v = 15.0 cm in front of the mirror.',
        'zh-Hant': 'f = R / 2 = 20.0 / 2 = +10.0 cm。代入得 1/v = 1/10.0 − 1/30.0 = 2/30.0 = 1/15.0 → v = 15.0 cm（鏡前實像）。',
        'zh-Hans': 'f = R / 2 = 20.0 / 2 = +10.0 cm。代入得 1/v = 1/10.0 − 1/30.0 = 2/30.0 = 1/15.0 → v = 15.0 cm（镜前实像）。',
      },
    },
    {
      answer: 12.0,
      tolerance: 0.2,
      unit: 'cm',
      prompt: {
        en: 'An object stands u = 60.0 cm in front of a convex security mirror of focal length f = −15.0 cm (real-is-positive convention). Calculate the distance |v| of the virtual image behind the mirror.',
        'zh-Hant': '一物體位於焦距 f = −15.0 cm（實正虛負慣例）的凸面安全鏡前方 u = 60.0 cm 處。求虛像在鏡後的距離 |v|。',
        'zh-Hans': '一物体位于焦距 f = −15.0 cm（实正虚负惯例）的凸面安全镜前方 u = 60.0 cm 处。求虚像在镜后的距离 |v|。',
      },
      hint: {
        en: 'Substitute u = +60.0 cm and f = −15.0 cm into 1/u + 1/v = 1/f, then take the positive distance behind the mirror.',
        'zh-Hant': '將 u = +60.0 cm 與 f = −15.0 cm 代入 1/u + 1/v = 1/f，取鏡後距離的絕對值。',
        'zh-Hans': '将 u = +60.0 cm 与 f = −15.0 cm 代入 1/u + 1/v = 1/f，取镜后距离的绝对值。',
      },
      solution: {
        en: '1/v = 1/(−15.0) − 1/60.0 = −4/60.0 − 1/60.0 = −5/60.0 = −1/12.0 → v = −12.0 cm, so the virtual image lies 12.0 cm behind the mirror.',
        'zh-Hant': '1/v = 1/(−15.0) − 1/60.0 = −5/60.0 = −1/12.0 → v = −12.0 cm，即虛像位於鏡後 12.0 cm。',
        'zh-Hans': '1/v = 1/(−15.0) − 1/60.0 = −5/60.0 = −1/12.0 → v = −12.0 cm，即虚像位于镜后 12.0 cm。',
      },
    },
  ],

  tirPrisms: [
    {
      answer: 1.41,
      tolerance: 0.02,
      unit: '',
      prompt: {
        en: 'A right-angled isosceles 45°–90°–45° glass prism in air (n₀ = 1.00) turns a light beam through 90° by total internal reflection at its hypotenuse face (angle of incidence 45.0°). Calculate the minimum refractive index n_min of the glass required for TIR.',
        'zh-Hant': '一個置於空氣（n₀ = 1.00）中的 45°–90°–45° 等腰直角玻璃稜鏡，在斜面以 45.0° 入射角發生全內反射令光束轉向 90°。求該玻璃所需的最小折射率 n_min。',
        'zh-Hans': '一个置于空气（n₀ = 1.00）中的 45°–90°–45° 等腰直角玻璃棱镜，在斜面以 45.0° 入射角发生全内反射使光束转向 90°。求该玻璃所需的最小折射率 n_min。',
      },
      hint: {
        en: 'For TIR at 45.0°, we need θc ≤ 45.0°, so sin 45.0° ≥ n₀ / n_min.',
        'zh-Hant': '在 45.0° 發生全內反射的條件為 θc ≤ 45.0°，即 sin 45.0° ≥ n₀ / n_min。',
        'zh-Hans': '在 45.0° 发生全内反射的条件为 θc ≤ 45.0°，即 sin 45.0° ≥ n₀ / n_min。',
      },
      solution: {
        en: 'n_min = 1.00 / sin 45.0° = √2 ≈ 1.414 → 1.41.',
        'zh-Hant': 'n_min = 1.00 / sin 45.0° = √2 ≈ 1.414 → 1.41。',
        'zh-Hans': 'n_min = 1.00 / sin 45.0° = √2 ≈ 1.414 → 1.41。',
      },
    },
    {
      answer: 52.9,
      tolerance: 0.4,
      unit: '°',
      prompt: {
        en: 'A 45°–90°–45° glass prism (n_g = 1.50) is submerged in water (n_w = 1.33). A ray enters perpendicularly through a short leg and hits the hypotenuse at 45.0°. Since TIR fails in water, calculate the angle of refraction θ_w into the water.',
        'zh-Hant': '將一個 45°–90°–45° 玻璃稜鏡（n_g = 1.50）浸沒於水中（n_w = 1.33）。光線垂直射入一直角邊後以 45.0° 撞擊斜面；由於在水中無法發生全內反射，求光線折射入水中的折射角 θ_w。',
        'zh-Hans': '将一个 45°–90°–45° 玻璃棱镜（n_g = 1.50）浸没于水中（n_w = 1.33）。光线垂直射入一直角边后以 45.0° 射向斜面；由于在水中无法发生全内反射，求光线折射进入水中的折射角 θ_w。',
      },
      hint: {
        en: 'In water, θc = arcsin(1.33 / 1.50) = 62.5° > 45.0°, so apply Snell’s law n_g sin 45.0° = n_w sin θ_w.',
        'zh-Hant': '在水中臨界角升至 θc = arcsin(1.33 / 1.50) = 62.5° > 45.0°，故在斜面直接應用 n_g sin 45.0° = n_w sin θ_w。',
        'zh-Hans': '在水中临界角升至 θc = arcsin(1.33 / 1.50) = 62.5° > 45.0°，故在斜面直接应用 n_g sin 45.0° = n_w sin θ_w。',
      },
      solution: {
        en: 'sin θ_w = (1.50 × sin 45.0°) / 1.33 = 1.0607 / 1.33 = 0.7975 → θ_w = arcsin(0.7975) ≈ 52.9°.',
        'zh-Hant': 'sin θ_w = (1.50 × sin 45.0°) / 1.33 = 1.0607 / 1.33 = 0.7975 → θ_w = arcsin(0.7975) ≈ 52.9°。',
        'zh-Hans': 'sin θ_w = (1.50 × sin 45.0°) / 1.33 = 1.0607 / 1.33 = 0.7975 → θ_w = arcsin(0.7975) ≈ 52.9°。',
      },
    },
  ],

  thinLenses: [
    {
      answer: 37.5,
      tolerance: 0.3,
      unit: 'cm',
      prompt: {
        en: 'An illuminated object is placed u = 25.0 cm in front of a thin converging lens of focal length f = 15.0 cm. Calculate the image distance v from the lens.',
        'zh-Hant': '一發光物體置於焦距 f = 15.0 cm 的薄凸透鏡（會聚透鏡）前方 u = 25.0 cm 處。求像距 v。',
        'zh-Hans': '一发光物体置于焦距 f = 15.0 cm 的薄凸透镜（会聚透镜）前方 u = 25.0 cm 处。求像距 v。',
      },
      hint: {
        en: 'Use the thin lens equation 1/u + 1/v = 1/f and solve for v.',
        'zh-Hant': '運用薄透鏡公式 1/u + 1/v = 1/f 求解 v。',
        'zh-Hans': '运用薄透镜公式 1/u + 1/v = 1/f 求解 v。',
      },
      solution: {
        en: '1/v = 1/15.0 − 1/25.0 = (5 − 3) / 75.0 = 2 / 75.0 → v = 37.5 cm (real, inverted image).',
        'zh-Hant': '1/v = 1/15.0 − 1/25.0 = (5 − 3) / 75.0 = 2 / 75.0 → v = 37.5 cm（倒立實像）。',
        'zh-Hans': '1/v = 1/15.0 − 1/25.0 = (5 − 3) / 75.0 = 2 / 75.0 → v = 37.5 cm（倒立实像）。',
      },
    },
    {
      answer: 2.5,
      tolerance: 0.05,
      unit: '×',
      prompt: {
        en: 'A stamp is placed u = 12.0 cm in front of a thin converging lens of focal length f = 20.0 cm used as a magnifying glass. Calculate the magnitude of the linear magnification M of the virtual image.',
        'zh-Hant': '將郵票置於焦距 f = 20.0 cm 的放大鏡（凸透鏡）前方 u = 12.0 cm 處。求所成正立虛像的線放大率大小 M。',
        'zh-Hans': '将邮票置于焦距 f = 20.0 cm 的放大镜（凸透镜）前方 u = 12.0 cm 处。求所成正立虚像的线放大率大小 M。',
      },
      hint: {
        en: 'Find v from 1/u + 1/v = 1/f (expect v < 0 for a virtual image), then compute M = |v / u|.',
        'zh-Hant': '先由 1/u + 1/v = 1/f 求出像距 v（虛像為負值），再計算 M = |v / u|。',
        'zh-Hans': '先由 1/u + 1/v = 1/f 求出像距 v（虚像为负值），再计算 M = |v / u|。',
      },
      solution: {
        en: '1/v = 1/20.0 − 1/12.0 = (3 − 5) / 60.0 = −1/30.0 → v = −30.0 cm. Therefore M = |v / u| = 30.0 / 12.0 = 2.5×.',
        'zh-Hant': '1/v = 1/20.0 − 1/12.0 = (3 − 5) / 60.0 = −1/30.0 → v = −30.0 cm。因此 M = |v / u| = 30.0 / 12.0 = 2.5×。',
        'zh-Hans': '1/v = 1/20.0 − 1/12.0 = (3 − 5) / 60.0 = −1/30.0 → v = −30.0 cm。因此 M = |v / u| = 30.0 / 12.0 = 2.5×。',
      },
    },
  ],

  multiLens: [
    {
      answer: 20.0,
      tolerance: 0.2,
      unit: 'cm',
      prompt: {
        en: 'Two thin converging lenses of focal lengths f₁ = 15.0 cm and f₂ = 10.0 cm are separated by d = 50.0 cm. An object is placed u₁ = 30.0 cm in front of the first lens. Calculate the distance v₂ of the final image behind the second lens.',
        'zh-Hant': '兩塊薄凸透鏡的焦距分別為 f₁ = 15.0 cm 和 f₂ = 10.0 cm，兩鏡相距 d = 50.0 cm。一物體置於第一塊透鏡前方 u₁ = 30.0 cm 處。求最終像在第二塊透鏡後方的距離 v₂。',
        'zh-Hans': '两块薄凸透镜的焦距分别为 f₁ = 15.0 cm 和 f₂ = 10.0 cm，两镜相距 d = 50.0 cm。一物体置于第一块透镜前方 u₁ = 30.0 cm 处。求最终像在第二块透镜后方的距离 v₂。',
      },
      hint: {
        en: 'Find intermediate image distance v₁ from Lens 1, set u₂ = d − v₁, and apply the thin lens equation to Lens 2.',
        'zh-Hant': '先由透鏡 1 求中間像距 v₁，令 u₂ = d − v₁，再對透鏡 2 套用薄透鏡公式。',
        'zh-Hans': '先由透镜 1 求中间像距 v₁，令 u₂ = d − v₁，再对透镜 2 应用薄透镜公式。',
      },
      solution: {
        en: 'Lens 1: 1/v₁ = 1/15.0 − 1/30.0 = 1/30.0 → v₁ = 30.0 cm. Then u₂ = 50.0 − 30.0 = 20.0 cm. Lens 2: 1/v₂ = 1/10.0 − 1/20.0 = 1/20.0 → v₂ = 20.0 cm.',
        'zh-Hant': '透鏡 1：1/v₁ = 1/15.0 − 1/30.0 = 1/30.0 → v₁ = 30.0 cm。u₂ = 50.0 − 30.0 = 20.0 cm。透鏡 2：1/v₂ = 1/10.0 − 1/20.0 = 1/20.0 → v₂ = 20.0 cm。',
        'zh-Hans': '透镜 1：1/v₁ = 1/15.0 − 1/30.0 = 1/30.0 → v₁ = 30.0 cm。u₂ = 50.0 − 30.0 = 20.0 cm。透镜 2：1/v₂ = 1/10.0 − 1/20.0 = 1/20.0 → v₂ = 20.0 cm。',
      },
    },
    {
      answer: 15.0,
      tolerance: 0.2,
      unit: '×',
      prompt: {
        en: 'An astronomical refracting telescope in normal adjustment has an objective lens of focal length f_o = 90.0 cm and a lens separation (tube length) of d = 96.0 cm. Calculate its angular magnification M_ang.',
        'zh-Hant': '一具處於正常調節狀態的折射式天文望遠鏡，其物鏡焦距為 f_o = 90.0 cm，兩透鏡間距（鏡筒長）為 d = 96.0 cm。求該望遠鏡的角放大率 M_ang。',
        'zh-Hans': '一架处于正常调节状态的折射式天文望远镜，其物镜焦距为 f_o = 90.0 cm，两透镜间距（镜筒长）为 d = 96.0 cm。求该望远镜的角放大率 M_ang。',
      },
      hint: {
        en: 'In normal adjustment, d = f_o + f_e and M_ang = f_o / f_e.',
        'zh-Hant': '正常調節時，鏡距 d = f_o + f_e，且角放大率 M_ang = f_o / f_e。',
        'zh-Hans': '正常调节时，镜距 d = f_o + f_e，且角放大率 M_ang = f_o / f_e。',
      },
      solution: {
        en: 'Eyepiece focal length f_e = d − f_o = 96.0 − 90.0 = 6.0 cm. Therefore M_ang = f_o / f_e = 90.0 / 6.0 = 15.0×.',
        'zh-Hant': '目鏡焦距 f_e = d − f_o = 96.0 − 90.0 = 6.0 cm。因此 M_ang = f_o / f_e = 90.0 / 6.0 = 15.0×。',
        'zh-Hans': '目镜焦距 f_e = d − f_o = 96.0 − 90.0 = 6.0 cm。因此 M_ang = f_o / f_e = 90.0 / 6.0 = 15.0×。',
      },
    },
  ],

  // ═══════════════════════════════════════════════════════════════════════
  // ATMOSPHERIC & EVERYDAY OPTICS (5 experiments)
  // ═══════════════════════════════════════════════════════════════════════

  rainbow: [
    {
      answer: 42.4,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'A ray of red sunlight enters a spherical raindrop (n = 1.331) at the primary Descartes caustic angle i = 59.5° and exits after one internal reflection. Using n sin r = sin i and φ₁ = 4r − 2i, calculate the primary rainbow viewing angle φ₁.',
        'zh-Hant': '一束紅色太陽光以主虹笛卡兒焦散角 i = 59.5° 射入球形雨滴（n = 1.331），經一次內反射後射出。利用 n sin r = sin i 及 φ₁ = 4r − 2i，求主虹的觀測視角 φ₁。',
        'zh-Hans': '一束红色太阳光以主虹笛卡尔焦散角 i = 59.5° 射入球形雨滴（n = 1.331），经一次内反射后射出。利用 n sin r = sin i 及 φ₁ = 4r − 2i，求主虹的观测视角 φ₁。',
      },
      hint: {
        en: 'Compute r = arcsin(sin i / n) first, then evaluate φ₁ = 4r − 2i.',
        'zh-Hant': '先由 r = arcsin(sin i / n) 求出折射角 r，再代入 φ₁ = 4r − 2i。',
        'zh-Hans': '先由 r = arcsin(sin i / n) 求出折射角 r，再代入 φ₁ = 4r − 2i。',
      },
      solution: {
        en: 'sin r = sin(59.5°) / 1.331 = 0.8616 / 1.331 = 0.6474 → r = 40.34°. Then φ₁ = 4(40.34°) − 2(59.5°) = 161.37° − 119.0° ≈ 42.4°.',
        'zh-Hant': 'sin r = sin(59.5°) / 1.331 = 0.8616 / 1.331 = 0.6474 → r = 40.34°。故 φ₁ = 4(40.34°) − 2(59.5°) = 161.37° − 119.0° ≈ 42.4°。',
        'zh-Hans': 'sin r = sin(59.5°) / 1.331 = 0.8616 / 1.331 = 0.6474 → r = 40.34°。故 φ₁ = 4(40.34°) − 2(59.5°) = 161.37° − 119.0° ≈ 42.4°。',
      },
    },
    {
      answer: 50.4,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'For the secondary rainbow (two internal reflections in a raindrop with n = 1.331 for red light), sunlight enters at the secondary caustic angle i₂ = 71.9°. Using n sin r = sin i₂ and φ₂ = 180° + 2i₂ − 6r, calculate the secondary rainbow angle φ₂.',
        'zh-Hant': '形成霓（副虹，雨滴內經兩次內反射）時，紅光（n = 1.331）以副虹焦散角 i₂ = 71.9° 入射。利用 n sin r = sin i₂ 及 φ₂ = 180° + 2i₂ − 6r，求霓的紅光視角 φ₂。',
        'zh-Hans': '形成霓（副虹，雨滴内经两次内反射）时，红光（n = 1.331）以副虹焦散角 i₂ = 71.9° 入射。利用 n sin r = sin i₂ 及 φ₂ = 180° + 2i₂ − 6r，求霓的红光视角 φ₂。',
      },
      hint: {
        en: 'Find r = arcsin(sin 71.9° / 1.331), then substitute into φ₂ = 180° + 2i₂ − 6r.',
        'zh-Hant': '先求 r = arcsin(sin 71.9° / 1.331)，再代入 φ₂ = 180° + 2i₂ − 6r。',
        'zh-Hans': '先求 r = arcsin(sin 71.9° / 1.331)，再代入 φ₂ = 180° + 2i₂ − 6r。',
      },
      solution: {
        en: 'sin r = sin(71.9°) / 1.331 = 0.9505 / 1.331 = 0.7141 → r = 45.57°. Then φ₂ = 180° + 2(71.9°) − 6(45.57°) = 323.8° − 273.4° ≈ 50.4°.',
        'zh-Hant': 'sin r = sin(71.9°) / 1.331 = 0.9505 / 1.331 = 0.7141 → r = 45.57°。故 φ₂ = 180° + 2(71.9°) − 6(45.57°) = 323.8° − 273.4° ≈ 50.4°。',
        'zh-Hans': 'sin r = sin(71.9°) / 1.331 = 0.9505 / 1.331 = 0.7141 → r = 45.57°。故 φ₂ = 180° + 2(71.9°) − 6(45.57°) = 323.8° − 273.4° ≈ 50.4°。',
      },
    },
  ],

  mirage: [
    {
      answer: 0.57,
      tolerance: 0.03,
      unit: '°',
      prompt: {
        en: 'Above a superheated asphalt highway, cooler air at eye level has refractive index n₀ = 1.00028 while the hot layer just above the road has n_turn = 1.00023. Using cos α₀ = n_turn / n₀, calculate the maximum downward grazing angle α₀ (from the horizontal) for a ray to curve upward and form an inferior mirage.',
        'zh-Hant': '在酷熱柏油路面上方，人眼高度較涼空氣的折射率為 n₀ = 1.00028，而貼近路面的熱空氣層折射率為 n_turn = 1.00023。利用轉折點條件 cos α₀ = n_turn / n₀，求光線能向上彎折形成下現蜃景的最大向下掠射角 α₀（與水平面夾角）。',
        'zh-Hans': '在酷热柏油路面上方，人眼高度较凉空气的折射率为 n₀ = 1.00028，而贴近路面的热空气层折射率为 n_turn = 1.00023。利用转折点条件 cos α₀ = n_turn / n₀，求光线能向上弯曲形成下现蜃景的最大向下掠射角 α₀（与水平面夹角）。',
      },
      hint: {
        en: 'Compute α₀ = arccos(1.00023 / 1.00028), or use the small-angle form α₀ ≈ √(2Δn / n₀) in radians and convert to degrees.',
        'zh-Hant': '計算 α₀ = arccos(1.00023 / 1.00028)，或用小角近似 α₀ ≈ √(2Δn / n₀)（弧度）再換算為角度。',
        'zh-Hans': '计算 α₀ = arccos(1.00023 / 1.00028)，或用小角近似 α₀ ≈ √(2Δn / n₀)（弧度）再换算为角度。',
      },
      solution: {
        en: 'cos α₀ = 1.00023 / 1.00028 = 0.999950 → α₀ = arccos(0.999950) = 0.0100 rad ≈ 0.57°.',
        'zh-Hant': 'cos α₀ = 1.00023 / 1.00028 = 0.999950 → α₀ = arccos(0.999950) = 0.0100 rad ≈ 0.57°。',
        'zh-Hans': 'cos α₀ = 1.00023 / 1.00028 = 0.999950 → α₀ = arccos(0.999950) = 0.0100 rad ≈ 0.57°。',
      },
    },
    {
      answer: 50.0,
      tolerance: 1.0,
      unit: 'km',
      prompt: {
        en: 'Near a hot desert floor, the vertical refractive-index gradient is |dn/dy| = 2.0 × 10⁻⁵ m⁻¹ at the horizontal turning point (α = 0°, n ≈ 1.000). Using 1/R = (cos α / n)|dn/dy|, calculate the local radius of curvature R of the light ray in kilometres.',
        'zh-Hant': '在熾熱沙漠表面附近，光線水平轉折點（α = 0°，n ≈ 1.000）處的垂直折射率梯度為 |dn/dy| = 2.0 × 10⁻⁵ m⁻¹。利用 1/R = (cos α / n)|dn/dy|，求該處光線軌跡的局部曲率半徑 R（以 km 表示）。',
        'zh-Hans': '在炽热沙漠表面附近，光线水平转折点（α = 0°，n ≈ 1.000）处的垂直折射率梯度为 |dn/dy| = 2.0 × 10⁻⁵ m⁻¹。利用 1/R = (cos α / n)|dn/dy|，求该处光线轨迹的局部曲率半径 R（以 km 表示）。',
      },
      hint: {
        en: 'At α = 0°, cos α = 1, so R = n / |dn/dy| in metres; divide by 1000 to convert to km.',
        'zh-Hant': '在 α = 0° 處 cos α = 1，故 R = n / |dn/dy|（單位為 m），再除以 1000 換算成 km。',
        'zh-Hans': '在 α = 0° 处 cos α = 1，故 R = n / |dn/dy|（单位为 m），再除以 1000 换算为 km。',
      },
      solution: {
        en: '1/R = (1 / 1.000) × 2.0 × 10⁻⁵ m⁻¹ → R = 5.0 × 10⁴ m = 50.0 km.',
        'zh-Hant': '1/R = (1 / 1.000) × 2.0 × 10⁻⁵ m⁻¹ → R = 5.0 × 10⁴ m = 50.0 km。',
        'zh-Hans': '1/R = (1 / 1.000) × 2.0 × 10⁻⁵ m⁻¹ → R = 5.0 × 10⁴ m = 50.0 km。',
      },
    },
  ],

  fishWater: [
    {
      answer: 1.50,
      tolerance: 0.03,
      unit: 'm',
      prompt: {
        en: 'A fish swims at a real depth d = 2.00 m beneath the calm surface of a clear pond (refractive index n = 1.33). Viewed nearly vertically from air above, calculate the apparent depth d′ of the fish.',
        'zh-Hant': '一條魚在平靜清澈池塘（折射率 n = 1.33）水面下真實深度 d = 2.00 m 處游動。由上方空氣近垂直向下觀看時，求該魚的視深 d′。',
        'zh-Hans': '一条鱼在平静清澈池塘（折射率 n = 1.33）水面下实际深度 d = 2.00 m 处游动。由上方空气近垂直向下观看时，求该鱼的视深 d′。',
      },
      hint: {
        en: 'For near-normal viewing from air into water, d′ = d / n.',
        'zh-Hant': '由空氣近正視觀察水中物體時，視深公式為 d′ = d / n。',
        'zh-Hans': '由空气近正视观察水中物体时，视深公式为 d′ = d / n。',
      },
      solution: {
        en: 'd′ = d / n = 2.00 / 1.33 ≈ 1.50 m.',
        'zh-Hant': 'd′ = d / n = 2.00 / 1.33 ≈ 1.50 m。',
        'zh-Hans': 'd′ = d / n = 2.00 / 1.33 ≈ 1.50 m。',
      },
    },
    {
      answer: 4.56,
      tolerance: 0.08,
      unit: 'm',
      prompt: {
        en: 'A scuba diver looks straight up from a depth d = 4.00 m in calm water (n = 1.33, air n₀ = 1.00). Calculate the radius r of the bright circular Snell’s window on the water surface through which the entire sky above is visible.',
        'zh-Hant': '一名潛水員在平靜水面（n = 1.33，空氣 n₀ = 1.00）下深度 d = 4.00 m 處仰望上方。求水面上可看見整個上方天空的圓形斯涅爾窗半徑 r。',
        'zh-Hans': '一名潜水员在平静水面（n = 1.33，空气 n₀ = 1.00）下深度 d = 4.00 m 处仰望上方。求水面上能看见整个上方天空的圆形斯涅耳窗半径 r。',
      },
      hint: {
        en: 'The rim of Snell’s window is set by the critical angle θc = arcsin(1 / n), giving r = d tan θc.',
        'zh-Hant': '斯涅爾窗邊緣由水—空氣臨界角 θc = arcsin(1 / n) 決定，其半徑為 r = d tan θc。',
        'zh-Hans': '斯涅耳窗边缘由水—空气临界角 θc = arcsin(1 / n) 决定，其半径为 r = d tan θc。',
      },
      solution: {
        en: 'θc = arcsin(1.00 / 1.33) = 48.75°. Thus r = 4.00 × tan(48.75°) = 4.00 × 1.1404 ≈ 4.56 m.',
        'zh-Hant': 'θc = arcsin(1.00 / 1.33) = 48.75°。因此 r = 4.00 × tan(48.75°) = 4.00 × 1.1404 ≈ 4.56 m。',
        'zh-Hans': 'θc = arcsin(1.00 / 1.33) = 48.75°。因此 r = 4.00 × tan(48.75°) = 4.00 × 1.1404 ≈ 4.56 m。',
      },
    },
  ],

  eyeDefects: [
    {
      answer: -2.0,
      tolerance: 0.05,
      unit: 'D',
      prompt: {
        en: 'A short-sighted (myopic) student has a far point of d_far = 50.0 cm (0.50 m) from the eye. Calculate the optical power P of the corrective spectacle lens required to view distant objects clearly (include the sign).',
        'zh-Hant': '一名近視學生的遠點距離眼睛為 d_far = 50.0 cm（0.50 m）。求使其看清無窮遠處物體所需的矯正眼鏡透鏡焦度 P（以屈光度 D 表示，請連同正負號作答）。',
        'zh-Hans': '一名近视学生的远点距离眼睛为 d_far = 50.0 cm（0.50 m）。求使其看清无穷远处物体所需的矫正眼镜透镜焦度 P（以屈光度 D 表示，请带正负号作答）。',
      },
      hint: {
        en: 'The diverging lens must form a virtual image of an object at infinity (u = ∞) at v = −d_far, so P = 1/f = −1 / d_far (in metres).',
        'zh-Hant': '發散透鏡須將無窮遠處（u = ∞）的物體成虛像於 v = −d_far，故 P = 1/f = −1 / d_far（d_far 以 m 代入）。',
        'zh-Hans': '发散透镜须将无穷远处（u = ∞）的物体成虚像于 v = −d_far，故 P = 1/f = −1 / d_far（d_far 以 m 代入）。',
      },
      solution: {
        en: 'd_far = 0.50 m → P = −1 / 0.50 = −2.0 D (a diverging lens of focal length −50 cm).',
        'zh-Hant': 'd_far = 0.50 m → P = −1 / 0.50 = −2.0 D（焦距為 −50 cm 的凹透鏡）。',
        'zh-Hans': 'd_far = 0.50 m → P = −1 / 0.50 = −2.0 D（焦距为 −50 cm 的凹透镜）。',
      },
    },
    {
      answer: 3.0,
      tolerance: 0.05,
      unit: 'D',
      prompt: {
        en: 'A long-sighted (hypermetropic) reader has a recessed near point of d_near = 100 cm (1.00 m). Calculate the optical power P of the reading glasses needed to bring the near point to the normal 25.0 cm (0.25 m).',
        'zh-Hant': '一名遠視讀者的近點退至 d_near = 100 cm（1.00 m）。求將其近點矯正回正常明視距離 25.0 cm（0.25 m）所需的老花／遠視鏡焦度 P（以屈光度 D 表示）。',
        'zh-Hans': '一名远视读者的近点退至 d_near = 100 cm（1.00 m）。求将其近点矫正回正常明视距离 25.0 cm（0.25 m）所需的矫正透镜焦度 P（以屈光度 D 表示）。',
      },
      hint: {
        en: 'Set u = +0.25 m and virtual image v = −1.00 m in P = 1/f = 1/u + 1/v.',
        'zh-Hant': '將 u = +0.25 m 及虛像 v = −1.00 m 代入 P = 1/f = 1/u + 1/v。',
        'zh-Hans': '将 u = +0.25 m 及虚像 v = −1.00 m 代入 P = 1/f = 1/u + 1/v。',
      },
      solution: {
        en: 'P = 1 / 0.25 + 1 / (−1.00) = 4.00 − 1.00 = +3.0 D (a converging lens of focal length +33.3 cm).',
        'zh-Hant': 'P = 1 / 0.25 + 1 / (−1.00) = 4.00 − 1.00 = +3.0 D（焦距為 +33.3 cm 的凸透鏡）。',
        'zh-Hans': 'P = 1 / 0.25 + 1 / (−1.00) = 4.00 − 1.00 = +3.0 D（焦距为 +33.3 cm 的凸透镜）。',
      },
    },
  ],

  colourScattering: [
    {
      answer: 4.35,
      tolerance: 0.08,
      unit: '×',
      prompt: {
        en: 'According to Rayleigh’s scattering law (I_s ∝ 1/λ⁴), how many times more strongly do air molecules scatter blue light (λ_blue = 450 nm) than red light (λ_red = 650 nm)?',
        'zh-Hant': '根據瑞利散射定律（I_s ∝ 1/λ⁴），空氣分子對藍光（λ_blue = 450 nm）的散射強度是紅光（λ_red = 650 nm）的多少倍？',
        'zh-Hans': '根据瑞利散射定律（I_s ∝ 1/λ⁴），空气分子对蓝光（λ_blue = 450 nm）的散射强度是红光（λ_red = 650 nm）的多少倍？',
      },
      hint: {
        en: 'Take the inverse fourth power of the wavelength ratio: I_blue / I_red = (λ_red / λ_blue)⁴.',
        'zh-Hant': '取波長反比的四次方：I_blue / I_red = (λ_red / λ_blue)⁴。',
        'zh-Hans': '取波长反比的四次方：I_blue / I_red = (λ_red / λ_blue)⁴。',
      },
      solution: {
        en: 'I_blue / I_red = (650 / 450)⁴ = (1.4444)⁴ ≈ 4.35×.',
        'zh-Hant': 'I_blue / I_red = (650 / 450)⁴ = (1.4444)⁴ ≈ 4.35×。',
        'zh-Hans': 'I_blue / I_red = (650 / 450)⁴ = (1.4444)⁴ ≈ 4.35×。',
      },
    },
    {
      answer: 30.1,
      tolerance: 0.5,
      unit: '%',
      prompt: {
        en: 'At sunset, sunlight travels a long oblique path through the atmosphere with an optical depth τ = 1.20 for blue light. Using the Beer–Lambert law I = I₀ e^(−τ), calculate the percentage of incident blue light transmitted directly to the observer.',
        'zh-Hant': '日落時太陽光斜穿厚大氣層，藍光對應的光學深度為 τ = 1.20。利用比爾—朗伯定律 I = I₀ e^(−τ)，求直射到達觀察者的藍光強度百分比。',
        'zh-Hans': '日落时太阳光斜穿厚大气层，蓝光对应的光学深度为 τ = 1.20。利用比尔—朗伯定律 I = I₀ e^(−τ)，求直射到达观察者的蓝光强度百分比。',
      },
      hint: {
        en: 'Evaluate the transmittance T = (I / I₀) × 100% = e^(−τ) × 100%.',
        'zh-Hant': '計算透射率百分比 T = (I / I₀) × 100% = e^(−τ) × 100%。',
        'zh-Hans': '计算透射率百分比 T = (I / I₀) × 100% = e^(−τ) × 100%。',
      },
      solution: {
        en: 'T = e^(−1.20) × 100% = 0.3012 × 100% ≈ 30.1%.',
        'zh-Hant': 'T = e^(−1.20) × 100% = 0.3012 × 100% ≈ 30.1%。',
        'zh-Hans': 'T = e^(−1.20) × 100% = 0.3012 × 100% ≈ 30.1%。',
      },
    },
  ],

  // ═══════════════════════════════════════════════════════════════════════
  // WAVE & PHYSICAL OPTICS (9 experiments)
  // ═══════════════════════════════════════════════════════════════════════

  polarisers: [
    {
      answer: 37.5,
      tolerance: 0.3,
      unit: '%',
      prompt: {
        en: 'Unpolarised light of intensity I₀ passes sequentially through two ideal linear polarisers whose transmission axes are angled at θ = 30.0° to each other. What percentage of the initial intensity I₀ emerges from the second polariser?',
        'zh-Hant': '強度為 I₀ 的非偏振光依序穿過兩片理想線性偏振片，兩者透光軸夾角為 θ = 30.0°。求自第二片偏振片射出的光強佔原光強 I₀ 的百分比。',
        'zh-Hans': '光强为 I₀ 的非偏振光依次穿过两片理想线性偏振片，两者透振方向夹角为 θ = 30.0°。求从第二片偏振片射出的光强占原光强 I₀ 的百分比。',
      },
      hint: {
        en: 'The first polariser cuts unpolarised intensity in half (I₁ = 0.5 I₀); then apply Malus’s law I₂ = I₁ cos² θ.',
        'zh-Hant': '第一片偏振片先將非偏振光減半（I₁ = 0.5 I₀），再對第二片套用馬呂斯定律 I₂ = I₁ cos² θ。',
        'zh-Hans': '第一片偏振片先将非偏振光减半（I₁ = 0.5 I₀），再对第二片应用马吕斯定律 I₂ = I₁ cos² θ。',
      },
      solution: {
        en: 'I₁ = 0.5 I₀. I₂ = 0.5 I₀ cos²(30.0°) = 0.5 × (√3 / 2)² I₀ = 0.5 × 0.75 I₀ = 0.375 I₀ = 37.5%.',
        'zh-Hant': 'I₁ = 0.5 I₀；I₂ = 0.5 I₀ cos²(30.0°) = 0.5 × 0.75 I₀ = 0.375 I₀ = 37.5%。',
        'zh-Hans': 'I₁ = 0.5 I₀；I₂ = 0.5 I₀ cos²(30.0°) = 0.5 × 0.75 I₀ = 0.375 I₀ = 37.5%。',
      },
    },
    {
      answer: 9.38,
      tolerance: 0.15,
      unit: '%',
      prompt: {
        en: 'Unpolarised light of intensity I₀ passes through three ideal polarisers with transmission axes set at 0°, 30°, and 90° respectively. What percentage of I₀ is transmitted through the third polariser?',
        'zh-Hant': '強度為 I₀ 的非偏振光依序穿過三片透光軸分別設於 0°、30° 與 90° 的理想偏振片。求透過第三片偏振片的光強佔 I₀ 的百分比。',
        'zh-Hans': '光强为 I₀ 的非偏振光依次穿过三片透振方向分别设于 0°、30° 与 90° 的理想偏振片。求透过第三片偏振片的光强占 I₀ 的百分比。',
      },
      hint: {
        en: 'Apply I₁ = 0.5 I₀, then Malus’s law across each consecutive angle step: Δθ₁₂ = 30° and Δθ₂₃ = 60°.',
        'zh-Hant': '先得 I₁ = 0.5 I₀，再逐級套用馬呂斯定律：相鄰透光軸夾角分別為 Δθ₁₂ = 30° 與 Δθ₂₃ = 60°。',
        'zh-Hans': '先得 I₁ = 0.5 I₀，再逐级应用马吕斯定律：相邻透振方向夹角分别为 Δθ₁₂ = 30° 与 Δθ₂₃ = 60°。',
      },
      solution: {
        en: 'I₃ = 0.5 I₀ cos²(30°) cos²(60°) = 0.5 × 0.75 × 0.25 I₀ = 0.09375 I₀ ≈ 9.38%.',
        'zh-Hant': 'I₃ = 0.5 I₀ cos²(30°) cos²(60°) = 0.5 × 0.75 × 0.25 I₀ = 0.09375 I₀ ≈ 9.38%。',
        'zh-Hans': 'I₃ = 0.5 I₀ cos²(30°) cos²(60°) = 0.5 × 0.75 × 0.25 I₀ = 0.09375 I₀ ≈ 9.38%。',
      },
    },
  ],

  brewsterGlare: [
    {
      answer: 53.1,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'Sunlight in air (n₁ = 1.00) reflects off a calm lake surface (n₂ = 1.33). Calculate Brewster’s polarising angle θ_B at which the reflected glare is 100% linearly polarised parallel to the water surface.',
        'zh-Hant': '空氣（n₁ = 1.00）中的太陽光照射在平靜湖面（n₂ = 1.33）上反射。求令反射眩光成為 100% 水平線偏振光的布魯斯特角（起偏角）θ_B。',
        'zh-Hans': '空气（n₁ = 1.00）中的太阳光照射在平静湖面（n₂ = 1.33）上反射。求使反射眩光成为 100% 水平线偏振光的布鲁斯特角（起偏角）θ_B。',
      },
      hint: {
        en: 'Use Brewster’s law: tan θ_B = n₂ / n₁.',
        'zh-Hant': '運用布魯斯特角公式：tan θ_B = n₂ / n₁。',
        'zh-Hans': '运用布鲁斯特角公式：tan θ_B = n₂ / n₁。',
      },
      solution: {
        en: 'θ_B = arctan(1.33 / 1.00) = arctan(1.33) ≈ 53.1°.',
        'zh-Hant': 'θ_B = arctan(1.33 / 1.00) = arctan(1.33) ≈ 53.1°。',
        'zh-Hans': 'θ_B = arctan(1.33 / 1.00) = arctan(1.33) ≈ 53.1°。',
      },
    },
    {
      answer: 33.3,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'Unpolarised light in air (n₁ = 1.00) strikes a flat glass plate (n₂ = 1.52) at Brewster’s angle so the reflected ray is completely polarised. Calculate the angle of refraction θ_r inside the glass.',
        'zh-Hant': '非偏振光由空氣（n₁ = 1.00）以布魯斯特角射向平板玻璃（n₂ = 1.52），使反射光完全偏振。求玻璃內的折射角 θ_r。',
        'zh-Hans': '非偏振光由空气（n₁ = 1.00）以布鲁斯特角射向平板玻璃（n₂ = 1.52），使反射光完全偏振。求玻璃内的折射角 θ_r。',
      },
      hint: {
        en: 'At Brewster’s angle, the reflected and refracted rays are perpendicular, so θ_B + θ_r = 90° where θ_B = arctan(n₂ / n₁).',
        'zh-Hant': '在布魯斯特角下，反射光線與折射光線互相垂直，故 θ_B + θ_r = 90°，其中 θ_B = arctan(n₂ / n₁)。',
        'zh-Hans': '在布鲁斯特角下，反射光线与折射光线互相垂直，故 θ_B + θ_r = 90°，其中 θ_B = arctan(n₂ / n₁)。',
      },
      solution: {
        en: 'θ_B = arctan(1.52) = 56.66°. Since θ_B + θ_r = 90°, θ_r = 90° − 56.66° ≈ 33.3°.',
        'zh-Hant': 'θ_B = arctan(1.52) = 56.66°。因 θ_B + θ_r = 90°，故 θ_r = 90° − 56.66° ≈ 33.3°。',
        'zh-Hans': 'θ_B = arctan(1.52) = 56.66°。因 θ_B + θ_r = 90°，故 θ_r = 90° − 56.66° ≈ 33.3°。',
      },
    },
  ],

  thinFilm: [
    {
      answer: 99.6,
      tolerance: 0.6,
      unit: 'nm',
      prompt: {
        en: 'A camera lens (n_glass = 1.52) in air (n₀ = 1.00) is coated with an anti-reflection magnesium fluoride (MgF₂) film of refractive index n_film = 1.38. Calculate the minimum film thickness t for destructive interference of green light (λ₀ = 550 nm) at normal incidence.',
        'zh-Hant': '相機鏡頭玻璃（n_glass = 1.52）在空氣（n₀ = 1.00）中鍍上一層折射率 n_film = 1.38 的氟化鎂（MgF₂）抗反射鍍膜。求正入射時令綠光（λ₀ = 550 nm）發生相消干涉的最小膜厚 t。',
        'zh-Hans': '相机镜头玻璃（n_glass = 1.52）在空气（n₀ = 1.00）中镀有一层折射率 n_film = 1.38 的氟化镁（MgF₂）增透膜（抗反射镀膜）。求正入射时使绿光（λ₀ = 550 nm）发生相消干涉的最小膜厚 t。',
      },
      hint: {
        en: 'Both reflections occur from low-to-high index (1.00 → 1.38 → 1.52), giving two π phase shifts (net 0), so quarter-wave destructive thickness is t = λ₀ / (4 n_film).',
        'zh-Hant': '上下介面均由光疏射向光密（1.00 → 1.38 → 1.52），兩次反射均有 π 相位反轉（淨差為 0），故最小相消膜厚為 t = λ₀ / (4 n_film)。',
        'zh-Hans': '上下界面均由光疏射向光密（1.00 → 1.38 → 1.52），两次反射均有 π 相位反转（净差为 0），故最小相消膜厚为 t = λ₀ / (4 n_film)。',
      },
      solution: {
        en: 't = λ₀ / (4 n_film) = 550 / (4 × 1.38) = 550 / 5.52 ≈ 99.6 nm.',
        'zh-Hant': 't = λ₀ / (4 n_film) = 550 / (4 × 1.38) = 550 / 5.52 ≈ 99.6 nm。',
        'zh-Hans': 't = λ₀ / (4 n_film) = 550 / (4 × 1.38) = 550 / 5.52 ≈ 99.6 nm。',
      },
    },
    {
      answer: 225.6,
      tolerance: 1.0,
      unit: 'nm',
      prompt: {
        en: 'A soap film (n = 1.33) suspended in air is illuminated at normal incidence by orange-red light of wavelength λ₀ = 600 nm. Calculate the minimum non-zero thickness t that produces destructive (dark) reflection.',
        'zh-Hant': '一層懸於空氣中的肥皂膜（n = 1.33）受波長 λ₀ = 600 nm 的橙紅光垂直照射。求於反射光中產生相消（暗紋）干涉的最小非零膜厚 t。',
        'zh-Hans': '一层悬于空气中的肥皂膜（n = 1.33）受波长 λ₀ = 600 nm 的橙红光垂直照射。求在反射光中产生相消（暗纹）干涉的最小非零膜厚 t。',
      },
      hint: {
        en: 'Only the top air→soap reflection has a π phase shift (1 net shift), so dark interference requires 2nt = mλ₀; take m = 1 for the minimum non-zero thickness.',
        'zh-Hant': '僅上介面（空氣→肥皂膜）出現 π 相位反轉（淨相位差 1 次），故相消條件為 2nt = mλ₀；取 m = 1 即得最小非零厚度。',
        'zh-Hans': '仅上界面（空气→肥皂膜）出现 π 相位反转（净相位差 1 次），故相消条件为 2nt = mλ₀；取 m = 1 即得最小非零厚度。',
      },
      solution: {
        en: 'For m = 1: t = λ₀ / (2n) = 600 / (2 × 1.33) = 600 / 2.66 ≈ 225.6 nm.',
        'zh-Hant': '取 m = 1：t = λ₀ / (2n) = 600 / (2 × 1.33) = 600 / 2.66 ≈ 225.6 nm。',
        'zh-Hans': '取 m = 1：t = λ₀ / (2n) = 600 / (2 × 1.33) = 600 / 2.66 ≈ 225.6 nm。',
      },
    },
  ],

  rippleTank: [
    {
      answer: 1.60,
      tolerance: 0.03,
      unit: 'cm',
      prompt: {
        en: 'In a ripple tank, plane water waves of frequency f = 10.0 Hz travel in deep water with wavelength λ₁ = 2.40 cm and enter a shallow region where the wave speed drops to v₂ = 16.0 cm/s. Calculate the wavelength λ₂ in the shallow region.',
        'zh-Hant': '在水波槽中，頻率 f = 10.0 Hz 的平面水波在深水區波長為 λ₁ = 2.40 cm，進入淺水區後波速降至 v₂ = 16.0 cm/s。求淺水區的水波波長 λ₂。',
        'zh-Hans': '在水波槽中，频率 f = 10.0 Hz 的平面水波在深水区波长为 λ₁ = 2.40 cm，进入浅水区后波速降至 v₂ = 16.0 cm/s。求浅水区的水波波长 λ₂。',
      },
      hint: {
        en: 'Wave frequency f remains unchanged when crossing into shallow water, so use v₂ = f λ₂.',
        'zh-Hant': '水波跨越深淺水介面時頻率 f 保持不變，直接套用 v₂ = f λ₂。',
        'zh-Hans': '水波跨越深浅水界面时频率 f 保持不变，直接应用 v₂ = f λ₂。',
      },
      solution: {
        en: 'λ₂ = v₂ / f = 16.0 / 10.0 = 1.60 cm.',
        'zh-Hant': 'λ₂ = v₂ / f = 16.0 / 10.0 = 1.60 cm。',
        'zh-Hans': 'λ₂ = v₂ / f = 16.0 / 10.0 = 1.60 cm。',
      },
    },
    {
      answer: 30.0,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'Two coherent in-phase dippers separated by d = 8.0 cm in a ripple tank generate water waves of wavelength λ = 2.0 cm. Calculate the far-field angle θ₂ (from the central perpendicular bisector) of the second-order (m = 2) antinodal line.',
        'zh-Hant': '水波槽中兩個相距 d = 8.0 cm 的同相相干起波器產生波長 λ = 2.0 cm 的水波。求遠場中第二級（m = 2）腹線（相長干涉線）與中垂線之間的夾角 θ₂。',
        'zh-Hans': '水波槽中两个相距 d = 8.0 cm 的同相相干振源产生波长 λ = 2.0 cm 的水波。求远场中第二级（m = 2）腹线（相长干涉线）与中垂线之间的夹角 θ₂。',
      },
      hint: {
        en: 'For in-phase sources, constructive antinodal lines satisfy d sin θ_m = mλ.',
        'zh-Hant': '對於同相相干波源，相長干涉腹線滿足 d sin θ_m = mλ。',
        'zh-Hans': '对于同相相干波源，相长干涉腹线满足 d sin θ_m = mλ。',
      },
      solution: {
        en: 'sin θ₂ = (2 × 2.0) / 8.0 = 4.0 / 8.0 = 0.50 → θ₂ = arcsin(0.50) = 30.0°.',
        'zh-Hant': 'sin θ₂ = (2 × 2.0) / 8.0 = 4.0 / 8.0 = 0.50 → θ₂ = arcsin(0.50) = 30.0°。',
        'zh-Hans': 'sin θ₂ = (2 × 2.0) / 8.0 = 4.0 / 8.0 = 0.50 → θ₂ = arcsin(0.50) = 30.0°。',
      },
    },
  ],

  singleSlit: [
    {
      answer: 3.44,
      tolerance: 0.05,
      unit: '°',
      prompt: {
        en: 'Monochromatic light of wavelength λ = 600 nm illuminates a single narrow slit of width a = 0.010 mm (10.0 μm). Calculate the angular position θ₁ of the first diffraction minimum (m = 1).',
        'zh-Hant': '波長 λ = 600 nm 的單色光照射寬度 a = 0.010 mm（10.0 μm）的單狹縫。求第一級繞射暗紋（m = 1）的角位置 θ₁。',
        'zh-Hans': '波长 λ = 600 nm 的单色光照射宽度 a = 0.010 mm（10.0 μm）的单狭缝。求第一级衍射暗纹（m = 1）的角位置 θ₁。',
      },
      hint: {
        en: 'Single-slit diffraction minima satisfy a sin θ_m = mλ; convert both a and λ to metres.',
        'zh-Hant': '單縫繞射暗紋條件為 a sin θ_m = mλ，計算前先把 a 與 λ 均換算為 m。',
        'zh-Hans': '单缝衍射暗纹条件为 a sin θ_m = mλ，计算前先把 a 与 λ 均换算为 m。',
      },
      solution: {
        en: 'sin θ₁ = λ / a = (600 × 10⁻⁹) / (10.0 × 10⁻⁶) = 0.0600 → θ₁ = arcsin(0.0600) ≈ 3.44°.',
        'zh-Hant': 'sin θ₁ = λ / a = (600 × 10⁻⁹) / (10.0 × 10⁻⁶) = 0.0600 → θ₁ = arcsin(0.0600) ≈ 3.44°。',
        'zh-Hans': 'sin θ₁ = λ / a = (600 × 10⁻⁹) / (10.0 × 10⁻⁶) = 0.0600 → θ₁ = arcsin(0.0600) ≈ 3.44°。',
      },
    },
    {
      answer: 21.3,
      tolerance: 0.3,
      unit: 'mm',
      prompt: {
        en: 'Green laser light (λ = 532 nm) passes through a single slit of width a = 0.10 mm and forms a Fraunhofer diffraction pattern on a screen D = 2.00 m away. Calculate the width W₀ of the central bright maximum (between the two m = ±1 dark fringes).',
        'zh-Hant': '綠光雷射（λ = 532 nm）通過寬度 a = 0.10 mm 的單縫，在距離 D = 2.00 m 的屏幕上形成夫琅禾費繞射圖樣。求中央亮紋的寬度 W₀（兩個 m = ±1 暗紋之間的距離）。',
        'zh-Hans': '绿光激光（λ = 532 nm）通过宽度 a = 0.10 mm 的单缝，在距离 D = 2.00 m 的屏幕上形成夫琅禾费衍射图样。求中央亮纹的宽度 W₀（两个 m = ±1 暗纹之间的距离）。',
      },
      hint: {
        en: 'The central bright maximum spans both sides of the axis, so its full width is W₀ = 2λD / a.',
        'zh-Hant': '中央亮紋橫跨中軸兩側，總寬度為第一暗紋位置距離的兩倍：W₀ = 2λD / a。',
        'zh-Hans': '中央亮纹横跨中轴两侧，总宽度为第一暗纹位置距离的两倍：W₀ = 2λD / a。',
      },
      solution: {
        en: 'W₀ = (2 × 532 × 10⁻⁹ × 2.00) / (0.10 × 10⁻³) = 21.28 × 10⁻³ m ≈ 21.3 mm.',
        'zh-Hant': 'W₀ = (2 × 532 × 10⁻⁹ × 2.00) / (0.10 × 10⁻³) = 21.28 × 10⁻³ m ≈ 21.3 mm。',
        'zh-Hans': 'W₀ = (2 × 532 × 10⁻⁹ × 2.00) / (0.10 × 10⁻³) = 21.28 × 10⁻³ m ≈ 21.3 mm。',
      },
    },
  ],

  rayleighResolution: [
    {
      answer: 0.168,
      tolerance: 0.005,
      unit: 'mrad',
      prompt: {
        en: 'A human eye has a circular pupil of diameter d = 4.0 mm viewing green light of wavelength λ = 550 nm. Using the Rayleigh criterion θ_min = 1.22 λ / d, calculate the diffraction-limited minimum resolvable angle θ_min in milliradians (mrad).',
        'zh-Hant': '人眼的圓形瞳孔直徑為 d = 4.0 mm，觀察波長 λ = 550 nm 的綠光。利用瑞利判據 θ_min = 1.22 λ / d，求繞射極限下的最小可分辨角 θ_min（以毫弧度 mrad 表示）。',
        'zh-Hans': '人眼的圆形瞳孔直径为 d = 4.0 mm，观察波长 λ = 550 nm 的绿光。利用瑞利判据 θ_min = 1.22 λ / d，求衍射极限下的最小可分辨角 θ_min（以毫弧度 mrad 表示）。',
      },
      hint: {
        en: 'Calculate θ_min = 1.22 λ / d in radians first, then multiply by 1000 to express in mrad.',
        'zh-Hant': '先以弧度求出 θ_min = 1.22 λ / d，再乘以 1000 換算成 mrad。',
        'zh-Hans': '先以弧度求出 θ_min = 1.22 λ / d，再乘以 1000 换算为 mrad。',
      },
      solution: {
        en: 'θ_min = (1.22 × 550 × 10⁻⁹) / (4.0 × 10⁻³) = 1.678 × 10⁻⁴ rad ≈ 0.168 mrad.',
        'zh-Hant': 'θ_min = (1.22 × 550 × 10⁻⁹) / (4.0 × 10⁻³) = 1.678 × 10⁻⁴ rad ≈ 0.168 mrad。',
        'zh-Hans': 'θ_min = (1.22 × 550 × 10⁻⁹) / (4.0 × 10⁻³) = 1.678 × 10⁻⁴ rad ≈ 0.168 mrad。',
      },
    },
    {
      answer: 6.26,
      tolerance: 0.12,
      unit: 'km',
      prompt: {
        en: 'Two car headlights separated by s = 1.40 m emit light of wavelength λ = 550 nm. If an observer’s pupil diameter is d = 3.0 mm, calculate the maximum distance L at which the two headlights can just be resolved according to the Rayleigh criterion (in km).',
        'zh-Hant': '汽車兩盞車頭燈相距 s = 1.40 m，發出波長 λ = 550 nm 的光。若觀察者瞳孔直徑為 d = 3.0 mm，根據瑞利判據，求剛好能分辨兩盞車燈的最大距離 L（以 km 表示）。',
        'zh-Hans': '汽车两盏车头灯相距 s = 1.40 m，发出波长 λ = 550 nm 的光。若观察者瞳孔直径为 d = 3.0 mm，根据瑞利判据，求刚好能分辨两盏车灯的最大距离 L（以 km 表示）。',
      },
      hint: {
        en: 'Equate the angular separation s / L to the Rayleigh limit θ_min = 1.22 λ / d, giving L = s d / (1.22 λ).',
        'zh-Hant': '令兩燈張角 s / L 等於瑞利分辨極限 θ_min = 1.22 λ / d，即 L = s d / (1.22 λ)。',
        'zh-Hans': '令两灯张角 s / L 等于瑞利分辨极限 θ_min = 1.22 λ / d，即 L = s d / (1.22 λ)。',
      },
      solution: {
        en: 'θ_min = (1.22 × 550 × 10⁻⁹) / (3.0 × 10⁻³) = 2.237 × 10⁻⁴ rad. Thus L = 1.40 / (2.237 × 10⁻⁴) = 6259 m ≈ 6.26 km.',
        'zh-Hant': 'θ_min = (1.22 × 550 × 10⁻⁹) / (3.0 × 10⁻³) = 2.237 × 10⁻⁴ rad。因此 L = 1.40 / (2.237 × 10⁻⁴) = 6259 m ≈ 6.26 km。',
        'zh-Hans': 'θ_min = (1.22 × 550 × 10⁻⁹) / (3.0 × 10⁻³) = 2.237 × 10⁻⁴ rad。因此 L = 1.40 / (2.237 × 10⁻⁴) = 6259 m ≈ 6.26 km。',
      },
    },
  ],

  doubleSlit: [
    {
      answer: 3.60,
      tolerance: 0.05,
      unit: 'mm',
      prompt: {
        en: 'In a Young’s double-slit experiment in air, laser light of wavelength λ = 600 nm illuminates two slits separated by d = 0.25 mm onto a screen D = 1.50 m away. Calculate the fringe separation Δy between adjacent bright fringes.',
        'zh-Hant': '在空氣中進行楊氏雙縫干涉實驗，波長 λ = 600 nm 的雷射光照射間距 d = 0.25 mm 的雙縫，在距離 D = 1.50 m 的屏幕上形成條紋。求相鄰亮紋的條紋間距 Δy。',
        'zh-Hans': '在空气中进行杨氏双缝干涉实验，波长 λ = 600 nm 的激光照射间距 d = 0.25 mm 的双缝，在距离 D = 1.50 m 的屏幕上形成条纹。求相邻亮纹的条纹间距 Δy。',
      },
      hint: {
        en: 'Use Young’s fringe-spacing formula Δy = λD / d in consistent SI units.',
        'zh-Hant': '統一使用國際單位代入楊氏雙縫條紋間距公式 Δy = λD / d。',
        'zh-Hans': '统一使用国际单位代入杨氏双缝条纹间距公式 Δy = λD / d。',
      },
      solution: {
        en: 'Δy = (600 × 10⁻⁹ × 1.50) / (0.25 × 10⁻³) = 3.60 × 10⁻³ m = 3.60 mm.',
        'zh-Hant': 'Δy = (600 × 10⁻⁹ × 1.50) / (0.25 × 10⁻³) = 3.60 × 10⁻³ m = 3.60 mm。',
        'zh-Hans': 'Δy = (600 × 10⁻⁹ × 1.50) / (0.25 × 10⁻³) = 3.60 × 10⁻³ m = 3.60 mm。',
      },
    },
    {
      answer: 2.71,
      tolerance: 0.05,
      unit: 'mm',
      prompt: {
        en: 'A Young’s double-slit setup (vacuum wavelength λ₀ = 600 nm, slit separation d = 0.25 mm, screen distance D = 1.50 m) is completely submerged in water of refractive index n = 1.33. Calculate the new fringe separation Δy′ in water.',
        'zh-Hant': '將一套楊氏雙縫裝置（真空波長 λ₀ = 600 nm，縫距 d = 0.25 mm，屏距 D = 1.50 m）整個浸沒於折射率 n = 1.33 的水中。求水中新的條紋間距 Δy′。',
        'zh-Hans': '将一套杨氏双缝装置（真空波长 λ₀ = 600 nm，缝距 d = 0.25 mm，屏距 D = 1.50 m）完全浸没于折射率 n = 1.33 的水中。求水中新的条纹间距 Δy′。',
      },
      hint: {
        en: 'In a medium of refractive index n, wavelength shortens to λ_w = λ₀ / n, so Δy′ = λ₀ D / (n d).',
        'zh-Hant': '光在折射率為 n 的介質中波長縮短為 λ_w = λ₀ / n，故 Δy′ = λ₀ D / (n d)。',
        'zh-Hans': '光在折射率为 n 的介质中波长缩短为 λ_w = λ₀ / n，故 Δy′ = λ₀ D / (n d)。',
      },
      solution: {
        en: 'Δy′ = (600 × 10⁻⁹ × 1.50) / (1.33 × 0.25 × 10⁻³) = 3.60 mm / 1.33 ≈ 2.71 mm.',
        'zh-Hant': 'Δy′ = (600 × 10⁻⁹ × 1.50) / (1.33 × 0.25 × 10⁻³) = 3.60 mm / 1.33 ≈ 2.71 mm。',
        'zh-Hans': 'Δy′ = (600 × 10⁻⁹ × 1.50) / (1.33 × 0.25 × 10⁻³) = 3.60 mm / 1.33 ≈ 2.71 mm。',
      },
    },
  ],

  multipleSlits: [
    {
      answer: 5,
      tolerance: 0,
      unit: '',
      prompt: {
        en: 'Monochromatic light passes through an array of N = 7 identical, evenly spaced parallel slits. How many weak secondary (subsidiary) maxima appear between any two consecutive principal maxima?',
        'zh-Hant': '單色光穿過由 N = 7 條相同且等距平行狹縫組成的縫陣。求任意兩條相鄰主極大之間會出現多少條微弱的次級亮紋（次極大）？',
        'zh-Hans': '单色光穿过由 N = 7 条相同且等距平行狭缝组成的缝阵。求任意两条相邻主极大之间会出现多少条微弱的次级亮纹（次极大）？',
      },
      hint: {
        en: 'Between adjacent principal maxima of an N-slit pattern, there are N − 1 minima and N − 2 subsidiary maxima.',
        'zh-Hant': 'N 縫干涉圖樣的兩相鄰主極大之間有 N − 1 個暗點，夾著 N − 2 條次級亮紋。',
        'zh-Hans': 'N 缝干涉图样的两相邻主极大之间有 N − 1 个暗点，夹着 N − 2 条次极大。',
      },
      solution: {
        en: 'N_sub = N − 2 = 7 − 2 = 5 subsidiary maxima.',
        'zh-Hant': 'N_sub = N − 2 = 7 − 2 = 5 條次級亮紋。',
        'zh-Hans': 'N_sub = N − 2 = 7 − 2 = 5 条次极大。',
      },
    },
    {
      answer: 4.0,
      tolerance: 0.08,
      unit: 'mm',
      prompt: {
        en: 'Light of wavelength λ = 500 nm illuminates N = 5 evenly spaced slits (slit separation d = 0.050 mm) projecting onto a screen D = 2.00 m away. Calculate the distance y_zero from the central principal maximum to the very first adjacent dark zero (half-width of the central peak).',
        'zh-Hant': '波長 λ = 500 nm 的光照射 N = 5 條等距狹縫（縫距 d = 0.050 mm），投射在距離 D = 2.00 m 的屏幕上。求中央主極大中心到緊鄰的第一個暗點之間的距離 y_zero（中央主峰半寬）。',
        'zh-Hans': '波长 λ = 500 nm 的光照射 N = 5 条等距狭缝（缝距 d = 0.050 mm），投射在距离 D = 2.00 m 的屏幕上。求中央主极大中心到紧邻的第一个暗点之间的距离 y_zero（中央主峰半宽）。',
      },
      hint: {
        en: 'The first zero of an N-slit array occurs at N d sin θ = λ, so on a distant screen y_zero = λD / (N d).',
        'zh-Hant': 'N 縫陣列的第一暗點滿足 N d sin θ = λ，故在遠處屏幕上 y_zero = λD / (N d)。',
        'zh-Hans': 'N 缝阵列的第一暗点满足 N d sin θ = λ，故在远处屏幕上 y_zero = λD / (N d)。',
      },
      solution: {
        en: 'y_zero = (500 × 10⁻⁹ × 2.00) / (5 × 0.050 × 10⁻³) = 1.00 × 10⁻⁶ / 2.50 × 10⁻⁴ = 4.00 × 10⁻³ m = 4.0 mm.',
        'zh-Hant': 'y_zero = (500 × 10⁻⁹ × 2.00) / (5 × 0.050 × 10⁻³) = 4.00 × 10⁻³ m = 4.0 mm。',
        'zh-Hans': 'y_zero = (500 × 10⁻⁹ × 2.00) / (5 × 0.050 × 10⁻³) = 4.00 × 10⁻³ m = 4.0 mm。',
      },
    },
  ],

  diffractionGrating: [
    {
      answer: 18.6,
      tolerance: 0.3,
      unit: '°',
      prompt: {
        en: 'Green laser light of wavelength λ = 532 nm falls normally on a diffraction grating ruled with 600 lines/mm. Calculate the diffraction angle θ₁ of the first-order (m = 1) principal maximum.',
        'zh-Hant': '波長 λ = 532 nm 的綠光雷射垂直射向每毫米刻有 600 條刻線（600 lines/mm）的繞射光柵。求第一級（m = 1）主極大的繞射角 θ₁。',
        'zh-Hans': '波长 λ = 532 nm 的绿光激光垂直射向每毫米刻有 600 条刻线（600 lines/mm）的衍射光栅。求第一级（m = 1）主极大的衍射角 θ₁。',
      },
      hint: {
        en: 'Find the grating spacing d = 1 / (600 × 10³) m, then apply d sin θ₁ = λ (so θ₁ = arcsin(λ / d)).',
        'zh-Hant': '先求光柵常數 d = 1 / (600 × 10³) m，再代入光柵方程 d sin θ₁ = λ（即 θ₁ = arcsin(λ / d)）。',
        'zh-Hans': '先求光栅常量 d = 1 / (600 × 10³) m，再代入光栅方程 d sin θ₁ = λ（即 θ₁ = arcsin(λ / d)）。',
      },
      solution: {
        en: 'd = 1 / (600 × 10³) = 1.667 × 10⁻⁶ m. sin θ₁ = λ / d = 532 × 10⁻⁹ × 600 × 10³ = 0.3192 → θ₁ = arcsin(0.3192) ≈ 18.6°.',
        'zh-Hant': 'd = 1 / (600 × 10³) = 1.667 × 10⁻⁶ m。sin θ₁ = λ / d = 532 × 10⁻⁹ × 600 × 10³ = 0.3192 → θ₁ = arcsin(0.3192) ≈ 18.6°。',
        'zh-Hans': 'd = 1 / (600 × 10³) = 1.667 × 10⁻⁶ m。sin θ₁ = λ / d = 532 × 10⁻⁹ × 600 × 10³ = 0.3192 → θ₁ = arcsin(0.3192) ≈ 18.6°。',
      },
    },
    {
      answer: 7,
      tolerance: 0,
      unit: '',
      prompt: {
        en: 'Red light of wavelength λ = 650 nm is incident normally on a diffraction grating with 500 lines/mm. Calculate the total number of bright maxima (including the central m = 0 maximum and all orders on both sides) that can be observed.',
        'zh-Hant': '波長 λ = 650 nm 的紅光垂直射向每毫米 500 條刻線（500 lines/mm）的繞射光柵。求總共可觀察到的亮紋（主極大）數目（包括中央 m = 0 及兩側所有級數）。',
        'zh-Hans': '波长 λ = 650 nm 的红光垂直射向每毫米 500 条刻线（500 lines/mm）的衍射光栅。求总共可观察到的亮纹（主极大）数目（包括中央 m = 0 及两侧所有级数）。',
      },
      hint: {
        en: 'Find the highest order m_max = ⌊d / λ⌋ from sin θ ≤ 1, then count total fringes = 2 m_max + 1.',
        'zh-Hant': '由 sin θ ≤ 1 求出最高級數 m_max = ⌊d / λ⌋，再計算總亮紋數 2 m_max + 1。',
        'zh-Hans': '由 sin θ ≤ 1 求出最高级数 m_max = ⌊d / λ⌋，再计算总亮纹数 2 m_max + 1。',
      },
      solution: {
        en: 'd = 1 / (500 × 10³) = 2.00 × 10⁻⁶ m = 2000 nm. m_max = ⌊2000 / 650⌋ = ⌊3.08⌋ = 3. Orders m = 0, ±1, ±2, ±3 give 2(3) + 1 = 7 bright maxima.',
        'zh-Hant': 'd = 1 / (500 × 10³) = 2000 nm。m_max = ⌊2000 / 650⌋ = ⌊3.08⌋ = 3。各級 m = 0, ±1, ±2, ±3 共得 2(3) + 1 = 7 條亮紋。',
        'zh-Hans': 'd = 1 / (500 × 10³) = 2000 nm。m_max = ⌊2000 / 650⌋ = ⌊3.08⌋ = 3。各级 m = 0, ±1, ±2, ±3 共得 2(3) + 1 = 7 条亮纹。',
      },
    },
  ],
};
