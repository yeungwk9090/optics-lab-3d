/**
 * 4 concise, simulator-verifiable True/False concept-check questions
 * for each of the 24 optical bench experiments (96 questions total).
 *
 * Locales:
 * - en: English (HKDSE / A-Level / IB Physics)
 * - zh-Hant: 繁體中文（HKDSE／台灣高中物理標準術語）
 * - zh-Hans: 简体中文（高中物理标准术语）
 */

export const CONCEPT_QUIZZES = {
  glassBlock: [
    {
      answer: false,
      q: {
        en: 'A light ray entering a glass block along the normal (θ₁ = 0°) still bends inside the glass.',
        'zh-Hant': '光線沿法線垂直射入玻璃磚（θ₁ = 0°）時，仍會在玻璃內發生偏折。',
        'zh-Hans': '光线沿法线垂直射入玻璃砖（θ₁ = 0°）时，仍会在玻璃内发生偏折。',
      },
      verify: {
        en: 'Try: Set Incident angle θ₁ to 0° and check θ₂ and the ray path.',
        'zh-Hant': '試試：把「入射角 θ₁」調至 0°，觀察 θ₂ 與光線路徑。',
        'zh-Hans': '试试：把“入射角 θ₁”调至 0°，观察 θ₂ 与光线路径。',
      },
      explain: {
        en: 'By Snell’s law (n₁ sin 0° = n₂ sin θ₂), θ₂ is always 0°. The ray slows down and partially reflects, but travels straight through without bending.',
        'zh-Hant': '根據斯涅爾定律（n₁ sin 0° = n₂ sin θ₂），θ₂ 必為 0°。光速減慢且出現約 4% 部分反射，但方向不偏折。',
        'zh-Hans': '根据斯涅耳定律（n₁ sin 0° = n₂ sin θ₂），θ₂ 必为 0°。光速减慢并产生约 4% 部分反射，但传播方向不偏折。',
      },
    },
    {
      answer: true,
      q: {
        en: 'When the surrounding medium is the same on both sides, the emergent ray is parallel to the incident ray.',
        'zh-Hant': '當玻璃磚兩側的周圍介質相同時，出射光線必定與入射光線平行。',
        'zh-Hans': '当玻璃砖两侧的周围介质相同时，出射光线必定与入射光线平行。',
      },
      verify: {
        en: 'Try: Vary θ₁ (0°–80°) and n₂ (1.0–2.42) and compare the entry and exit angles.',
        'zh-Hant': '試試：改變 θ₁（0°–80°）及 n₂（1.0–2.42），比較入射與出射光線方向。',
        'zh-Hans': '试试：改变 θ₁（0°–80°）及 n₂（1.0–2.42），比较入射与出射光线方向。',
      },
      explain: {
        en: 'Parallel faces apply Snell’s law in reverse at exit, so the ray bends back to the exact original angle θ₁, only shifted sideways by Δz.',
        'zh-Hant': '平行介面令出射時發生逆向折射，光線重新偏折回原本的 θ₁，只產生橫向側移 Δz。',
        'zh-Hans': '平行界面使光线在出射时发生逆向折射，重新回到原来的 θ₁，仅产生横向侧移 Δz。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Increasing the block thickness d increases the lateral shift Δz without changing the refraction angle θ₂.',
        'zh-Hant': '增加玻璃磚厚度 d 會增大側移距離 Δz，但不會改變折射角 θ₂。',
        'zh-Hans': '增加玻璃砖厚度 d 会增大侧移量 Δz，但不会改变折射角 θ₂。',
      },
      verify: {
        en: 'Try: Keep θ₁ = 45° and slide Block thickness d from 1.0 cm to 5.0 cm.',
        'zh-Hant': '試試：保持 θ₁ = 45°，將「玻璃磚厚度 d」由 1.0 cm 滑至 5.0 cm。',
        'zh-Hans': '试试：保持 θ₁ = 45°，将“玻璃砖厚度 d”从 1.0 cm 滑至 5.0 cm。',
      },
      explain: {
        en: 'θ₂ depends only on θ₁, n₁, and n₂, while lateral shift Δz = d sin(θ₁ − θ₂) / cos θ₂ scales linearly with d.',
        'zh-Hant': 'θ₂ 只取決於 θ₁、n₁ 與 n₂；而側移 Δz = d sin(θ₁ − θ₂) / cos θ₂ 與厚度 d 成正比。',
        'zh-Hans': 'θ₂ 只取决于 θ₁、n₁ 和 n₂；而侧移量 Δz = d sin(θ₁ − θ₂) / cos θ₂ 与厚度 d 成正比。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Even when surrounding index n₁ equals block index n₂, the ray still bends slightly and shifts sideways.',
        'zh-Hant': '即使周圍介質折射率 n₁ 等於玻璃磚折射率 n₂，光線仍會輕微偏折並出現側移。',
        'zh-Hans': '即使周围介质折射率 n₁ 等于玻璃砖折射率 n₂，光线仍会轻微偏折并出现侧移。',
      },
      verify: {
        en: 'Try: Set n₁ = 1.50 and n₂ = 1.50 with θ₁ = 50°, then read Δz and Reflectance R.',
        'zh-Hant': '試試：把 n₁ 與 n₂ 都設為 1.50（θ₁ = 50°），查看 Δz 與反射率 R。',
        'zh-Hans': '试试：把 n₁ 与 n₂ 都设为 1.50（θ₁ = 50°），查看 Δz 与反射率 R。',
      },
      explain: {
        en: 'With matched refractive indices there is no optical boundary: θ₂ = θ₁, Δz = 0, and reflectance R drops to 0% (index matching makes glass disappear).',
        'zh-Hant': '折射率相等時沒有光學介面：θ₂ = θ₁、Δz = 0，反射率 R 亦降至 0%（折射率匹配會令玻璃「隱形」）。',
        'zh-Hans': '折射率相等时不存在光学界面：θ₂ = θ₁、Δz = 0，反射率 R 也降至 0%（折射率匹配会让玻璃“隐形”）。',
      },
    },
  ],

  semicircularBlock: [
    {
      answer: true,
      q: {
        en: 'In Curved → Flat mode, light enters the curved surface along the radius normal and does not bend there.',
        'zh-Hant': '在「曲面 → 平面」模式下，光線沿半徑法線射入曲面，在曲面處不會偏折。',
        'zh-Hans': '在“曲面 → 平面”模式下，光线沿半径法线射入曲面，在曲面处不会偏折。',
      },
      verify: {
        en: 'Try: Select Curved → Flat (TIR) and sweep Incident angle θ₁ across 0°–85°.',
        'zh-Hant': '試試：選擇「曲面 → 平面（全內反射）」，掃動入射角 θ₁（0°–85°）。',
        'zh-Hans': '试试：选择“曲面 → 平面（全内反射）”，拖动入射角 θ₁（0°–85°）。',
      },
      explain: {
        en: 'Every ray aimed at the circle’s centre meets the curved surface at 0° to the normal, letting you isolate refraction and TIR purely at the flat face.',
        'zh-Hant': '射向圓心的光線永遠垂直曲面（入射角 0°），因此折射與全內反射完全只在平面處發生。',
        'zh-Hans': '射向圆心的光线始终垂直曲面（入射角为 0°），因此折射与全内反射只会在平面处发生。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Increasing the glass refractive index n_g raises the critical angle θc for glass-to-air TIR.',
        'zh-Hant': '增大玻璃折射率 n_g 會提高玻璃射向空氣時的臨界角 θc。',
        'zh-Hans': '增大玻璃折射率 n_g 会提高玻璃射向空气时的临界角 θc。',
      },
      verify: {
        en: 'Try: In Curved → Flat mode, raise Block index n_g from 1.52 toward 2.42 (diamond) and watch θc.',
        'zh-Hant': '試試：在「曲面 → 平面」模式，將「玻璃磚折射率 n_g」由 1.52 調高至 2.42，留意 θc 變化。',
        'zh-Hans': '试试：在“曲面 → 平面”模式下，将“玻璃砖折射率 n_g”从 1.52 调高至 2.42，观察 θc 变化。',
      },
      explain: {
        en: 'Since sin θc = n₀ / n_g, a higher n_g produces a smaller critical angle — diamond (n ≈ 2.42) has θc ≈ 24°, making it sparkle via TIR.',
        'zh-Hant': '由於 sin θc = n₀ / n_g，n_g 越大，臨界角越小——鑽石（n ≈ 2.42）的 θc 約為 24°，因而特別閃亮。',
        'zh-Hans': '由于 sin θc = n₀ / n_g，n_g 越大，临界角越小——钻石（n ≈ 2.42）的 θc 约为 24°，因此格外璀璨。',
      },
    },
    {
      answer: false,
      q: {
        en: 'In Flat → Curved mode (air into glass), increasing θ₁ past 45° causes total internal reflection at the flat face.',
        'zh-Hant': '在「平面 → 曲面」模式（空氣射入玻璃）下，把 θ₁ 調大超過 45° 會在平面處產生全內反射。',
        'zh-Hans': '在“平面 → 曲面”模式（空气射入玻璃）下，将 θ₁ 调大超过 45° 会在平面处发生全内反射。',
      },
      verify: {
        en: 'Try: Switch to Flat → Curved (Refract) and drag θ₁ all the way to 85°.',
        'zh-Hant': '試試：切換至「平面 → 曲面（折射）」，把 θ₁ 拉到最大 85°。',
        'zh-Hans': '试试：切换至“平面 → 曲面（折射）”，把 θ₁ 拉到最大 85°。',
      },
      explain: {
        en: 'TIR only occurs when light travels from an optically denser medium to a rarer one (n₁ > n₂). Entering glass from air (n₀ < n_g) always produces a refracted ray.',
        'zh-Hant': '全內反射只會在光從光密介質射向光疏介質（n₁ > n₂）時發生；由空氣進入玻璃（n₀ < n_g）必定仍有折射光。',
        'zh-Hans': '全内反射只会在光从光密介质射向光疏介质（n₁ > n₂）时发生；由空气射入玻璃（n₀ < n_g）必定仍有折射光。',
      },
    },
    {
      answer: true,
      q: {
        en: 'For white light near θc in Curved → Flat mode, violet undergoes TIR at a slightly smaller angle than red.',
        'zh-Hant': '在「曲面 → 平面」模式使用白光時，接近臨界角的紫光會比紅光更早發生全內反射。',
        'zh-Hans': '在“曲面 → 平面”模式下使用白光时，接近临界角的紫光会比红光更早发生全内反射。',
      },
      verify: {
        en: 'Try: Set Curved → Flat + White Light, then slowly raise θ₁ through θc (around 40°–43°).',
        'zh-Hant': '試試：選擇「曲面 → 平面」與「白光」，慢慢將 θ₁ 調過 θc（約 40°–43°）。',
        'zh-Hans': '试试：选择“曲面 → 平面”与“白光”，慢慢将 θ₁ 调过 θc（约 40°–43°）。',
      },
      explain: {
        en: 'Because glass has a higher refractive index for violet than red (dispersion), θc = arcsin(n₀ / n(λ)) is smaller for violet, so violet reflects totally first.',
        'zh-Hant': '玻璃對紫光的折射率大於紅光（色散），故紫光的臨界角較小，會先於紅光達成全內反射。',
        'zh-Hans': '玻璃对紫光的折射率大于红光（色散），因此紫光的临界角较小，会先于红光发生全内反射。',
      },
    },
  ],

  triangularPrism: [
    {
      answer: false,
      q: {
        en: 'When white light passes through a glass prism, red light bends (deviates) more than violet light.',
        'zh-Hant': '白光穿過玻璃三稜鏡時，紅光的偏折（偏向角）比紫光更大。',
        'zh-Hans': '白光穿过玻璃三棱镜时，红光的偏折（偏向角）比紫光更大。',
      },
      verify: {
        en: 'Try: Select White Light and compare the exit direction of the red and violet rays.',
        'zh-Hant': '試試：選擇「白光」，比較紅光與紫光射出稜鏡後的偏折角度。',
        'zh-Hans': '试试：选择“白光”，比较红光与紫光射出棱镜后的偏折角度。',
      },
      explain: {
        en: 'Shorter-wavelength violet sees a higher refractive index n in glass than red, so violet bends more sharply towards the prism base.',
        'zh-Hant': '波長較短的紫光在玻璃中折射率較大，因此偏折得比紅光更厲害（更偏向稜鏡底邊）。',
        'zh-Hans': '波长较短的紫光在玻璃中的折射率较大，因此比红光偏折得更明显（更偏向棱镜底边）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Sweeping incident angle i₁ reveals a single minimum deviation δ_min when the ray travels symmetrically inside the prism.',
        'zh-Hant': '改變入射角 i₁ 時，當光線在稜鏡內對稱通過（i₁ = i₂），偏向角 δ 會出現單一最小值 δ_min。',
        'zh-Hans': '改变入射角 i₁ 时，当光线在棱镜内对称通过（i₁ = i₂），偏向角 δ 会出现单一最小值 δ_min。',
      },
      verify: {
        en: 'Try: Slowly sweep Incident angle i₁ from 15° to 80° and watch δ reach δ_min on the graph.',
        'zh-Hant': '試試：慢慢掃動「入射角 i₁」（15°–80°），觀察圖表上的 δ 降到 δ_min 後再回升。',
        'zh-Hans': '试试：慢慢拖动“入射角 i₁”（15°–80°），观察图表上的 δ 降到 δ_min 后再回升。',
      },
      explain: {
        en: 'By symmetry, total deviation δ = i₁ + i₂ − A reaches its unique minimum when i₁ = i₂ (and the internal ray runs parallel to the base of an isosceles prism).',
        'zh-Hant': '根據對稱性，總偏向角 δ = i₁ + i₂ − A 在 i₁ = i₂（等腰稜鏡內光線平行底邊）時取得唯一最小值。',
        'zh-Hans': '由对称性可知，总偏向角 δ = i₁ + i₂ − A 在 i₁ = i₂（等腰棱镜内光线平行底边）时取得唯一最小值。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Raising the surrounding index n₀ closer to the prism index n_g produces wider colour dispersion.',
        'zh-Hant': '把周圍介質折射率 n₀ 調高至接近稜鏡折射率 n_g，會令色散變得更寬。',
        'zh-Hans': '把周围介质折射率 n₀ 调高至接近棱镜折射率 n_g，会使色散变得更宽。',
      },
      verify: {
        en: 'Try: Raise Surrounding index n₀ from 1.00 (air) to 1.48 and check Angular Spread.',
        'zh-Hant': '試試：把「周圍介質 n₀」由 1.00（空氣）調高至 1.48，觀察色散角寬變化。',
        'zh-Hans': '试试：把“周围介质 n₀”从 1.00（空气）调高至 1.48，观察角展宽变化。',
      },
      explain: {
        en: 'Bending depends on the ratio n_g / n₀. Reducing the index contrast weakens refraction at both faces, shrinking both deviation and angular spread.',
        'zh-Hant': '折射強弱取決於 n_g / n₀。折射率差值變小時，兩個面的偏折都減弱，偏向角與色散同時縮小。',
        'zh-Hans': '折射强弱取决于 n_g / n₀。折射率差值变小时，两个界面的偏折都减弱，偏向角和色散同时缩小。',
      },
    },
    {
      answer: true,
      q: {
        en: 'A larger apex angle A or higher prism index n_g increases the angular spread of the spectrum.',
        'zh-Hant': '增大頂角 A 或提高稜鏡折射率 n_g，都會令光譜的色散角寬變大。',
        'zh-Hans': '增大顶角 A 或提高棱镜折射率 n_g，都会使光谱的角展宽变大。',
      },
      verify: {
        en: 'Try: Increase Apex angle A from 45° to 70° or Prism index n_g toward 2.0 and read Angular Spread.',
        'zh-Hant': '試試：把「頂角 A」由 45° 增至 70° 或提高 n_g，查看「色散角寬」讀數。',
        'zh-Hans': '试试：把“顶角 A”从 45° 增至 70° 或提高 n_g，查看“角展宽”读数。',
      },
      explain: {
        en: 'A steeper prism wedge and stronger optical density amplify the difference in refraction angle between red and violet across both faces.',
        'zh-Hant': '較大的頂角與較高的折射率都會放大紅光與紫光在兩個介面上的折射角差異。',
        'zh-Hans': '较大的顶角与较高的折射率都会放大红光与紫光在两个界面上的折射角差异。',
      },
    },
  ],

  opticalFibre: [
    {
      answer: true,
      q: {
        en: 'Bending an optical fibre too sharply can cause light to leak out even when launched inside the acceptance cone.',
        'zh-Hant': '把光纖彎曲得過急時，即使入射角在接收角內，光線仍可能從側壁洩漏。',
        'zh-Hans': '把光纤弯曲得过急时，即使入射角在接收角内，光线仍可能从侧壁泄漏。',
      },
      verify: {
        en: 'Try: Keep θ₀ small (e.g. 15°), then increase Fibre Bend Angle toward 85°.',
        'zh-Hant': '試試：將 θ₀ 保持在較小值（例如 15°），然後把「光纖彎曲角」拉至 85°。',
        'zh-Hans': '试试：将 θ₀ 保持在较小值（例如 15°），然后把“光纤弯曲角”拉至 85°。',
      },
      explain: {
        en: 'Tight curvature decreases the ray’s angle of incidence against the outer wall below the critical angle θc, breaking TIR (macrobending loss).',
        'zh-Hant': '急劇彎曲會令光線在外側管壁的入射角跌破臨界角 θc，破壞全內反射（巨彎損耗）。',
        'zh-Hans': '急剧弯曲会使光线在外侧管壁的入射角低于临界角 θc，破坏全内反射（宏弯损耗）。',
      },
    },
    {
      answer: false,
      q: {
        en: 'An optical fibre can still guide light by total internal reflection when n_core is lower than n_clad.',
        'zh-Hant': '當纖芯折射率 n_core 小於包層折射率 n_clad 時，光纖仍能靠全內反射導光。',
        'zh-Hans': '当纤芯折射率 n_core 小于包层折射率 n_clad 时，光纤仍能靠全内反射导光。',
      },
      verify: {
        en: 'Try: Set Core index n_core below Cladding index n_clad (e.g. 1.45 and 1.55) and observe the beam.',
        'zh-Hant': '試試：把 n_core 設得比 n_clad 低（例如 1.45 與 1.55），觀察光束變化。',
        'zh-Hans': '试试：把 n_core 设得比 n_clad 低（例如 1.45 与 1.55），观察光束变化。',
      },
      explain: {
        en: 'Guiding by TIR requires n_core > n_clad so light hits a lower-index boundary. If n_core ≤ n_clad, NA = 0 and no ray can be guided.',
        'zh-Hant': '全內反射導光必須滿足 n_core > n_clad；若 n_core ≤ n_clad，數值孔徑 NA = 0，光線無法被束縛。',
        'zh-Hans': '全内反射导光必须满足 n_core > n_clad；若 n_core ≤ n_clad，数值孔径 NA = 0，光线无法被约束。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Replacing air (n₀ = 1.00) with water (n₀ = 1.33) outside the fibre entrance reduces its maximum acceptance angle θ_max.',
        'zh-Hant': '把光纖入口外的介質由空氣（n₀ = 1.00）換成水（n₀ = 1.33），會令最大接收角 θ_max 變小。',
        'zh-Hans': '把光纤入口外的介质由空气（n₀ = 1.00）换成水（n₀ = 1.33），会使最大接收角 θ_max 变小。',
      },
      verify: {
        en: 'Try: Slide External medium n₀ from 1.00 to 1.33 and compare Acceptance θ_max and NA.',
        'zh-Hant': '試試：把「外部介質 n₀」由 1.00 調至 1.33，比較「接收角 θ_max」與 NA。',
        'zh-Hans': '试试：把“外部介质 n₀”从 1.00 调至 1.33，比较“接收角 θ_max”与 NA。',
      },
      explain: {
        en: 'Numerical aperture NA = √(n_core² − n_clad²) stays unchanged, but sin θ_max = NA / n₀ decreases when n₀ increases.',
        'zh-Hant': '數值孔徑 NA = √(n_core² − n_clad²) 保持不變，但 sin θ_max = NA / n₀ 會隨 n₀ 增大而減小。',
        'zh-Hans': '数值孔径 NA = √(n_core² − n_clad²) 保持不变，但 sin θ_max = NA / n₀ 会随 n₀ 增大而减小。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Launching a ray at an angle larger than θ_max still keeps the ray trapped inside the fibre core.',
        'zh-Hant': '即使入射角 θ₀ 大於最大接收角 θ_max，光線仍會被困在纖芯內前進。',
        'zh-Hans': '即使入射角 θ₀ 大于最大接收角 θ_max，光线仍会被困在纤芯内传播。',
      },
      verify: {
        en: 'Try: Keep Bend Angle = 0° and raise Launch angle θ₀ past Acceptance θ_max.',
        'zh-Hant': '試試：保持彎曲角為 0°，將「入射角 θ₀」拉至超過接收角 θ_max。',
        'zh-Hans': '试试：保持弯曲角为 0°，将“发射角 θ₀”拉至超过接收角 θ_max。',
      },
      explain: {
        en: 'When θ₀ > θ_max, the ray strikes the core–cladding wall at an angle smaller than θc, so TIR fails and light leaks into the cladding.',
        'zh-Hant': '當 θ₀ > θ_max 時，光線撞擊纖芯—包層介面的角度小於臨界角 θc，全內反射失效，光線洩漏出去。',
        'zh-Hans': '当 θ₀ > θ_max 时，光线撞击纤芯—包层界面的角度小于临界角 θc，全内反射失效，光线泄漏出去。',
      },
    },
  ],

  periscope: [
    {
      answer: false,
      q: {
        en: 'A standard periscope with two 45° plane mirrors produces a laterally inverted (mirror-flipped) image.',
        'zh-Hant': '配備兩塊 45° 平面鏡的標準潛望鏡，會產生左右倒置的像。',
        'zh-Hans': '配备两块 45° 平面镜的标准潜望镜，会产生左右倒置的像。',
      },
      verify: {
        en: 'Try: Keep θ₁ = 45° and θ₂ = 45° and check the emergent “F” image orientation.',
        'zh-Hant': '試試：保持 θ₁ = 45° 與 θ₂ = 45°，查看出射「F」像的方向。',
        'zh-Hans': '试试：保持 θ₁ = 45° 与 θ₂ = 45°，查看出射“F”像的方向。',
      },
      explain: {
        en: 'Each mirror flips the image once, so two reflections cancel the inversion — the viewer sees an upright, non-inverted virtual image.',
        'zh-Hant': '每塊平面鏡翻轉一次，兩次反射互相抵消，因此觀察者看到的是正立、不左右倒置的虛像。',
        'zh-Hans': '每块平面镜翻转一次，两次反射互相抵消，因此观察者看到的是正立、不左右倒置的虚像。',
      },
    },
    {
      answer: true,
      q: {
        en: 'As long as both mirrors stay parallel (θ₁ = θ₂), the exit ray remains parallel to the incoming ray (Δθ = 0°).',
        'zh-Hant': '只要兩塊平面鏡保持平行（θ₁ = θ₂），出射光線就與入射光線保持平行（Δθ = 0°）。',
        'zh-Hans': '只要两块平面镜保持平行（θ₁ = θ₂），出射光线就与入射光线保持平行（Δθ = 0°）。',
      },
      verify: {
        en: 'Try: Set both θ₁ and θ₂ to 35°, then both to 55°, and check Exit Dev Δθ.',
        'zh-Hant': '試試：將 θ₁ 與 θ₂ 同時設為 35°，再同時設為 55°，觀察出射偏角 Δθ。',
        'zh-Hans': '试试：将 θ₁ 与 θ₂ 同时设为 35°，再同时设为 55°，观察出射偏角 Δθ。',
      },
      explain: {
        en: 'Exit deviation is Δθ = 2(θ₁ − θ₂). Whenever θ₁ = θ₂, the two reflections rotate the ray by equal and opposite angles, giving Δθ = 0°.',
        'zh-Hant': '出射偏角為 Δθ = 2(θ₁ − θ₂)。只要 θ₁ = θ₂，兩次反射的偏轉角大小相等、方向相反，故 Δθ = 0°。',
        'zh-Hans': '出射偏角为 Δθ = 2(θ₁ − θ₂)。只要 θ₁ = θ₂，两次反射的偏转角大小相等、方向相反，故 Δθ = 0°。',
      },
    },
    {
      answer: false,
      q: {
        en: 'If you keep Mirror 1 at 45° and tilt Mirror 2 by 5° (to 50°), the exit ray deflects by 5°.',
        'zh-Hant': '保持鏡 1 在 45° 而把鏡 2 轉動 5°（至 50°），出射光線只會偏轉 5°。',
        'zh-Hans': '保持镜 1 在 45° 而把镜 2 转动 5°（至 50°），出射光线只会偏转 5°。',
      },
      verify: {
        en: 'Try: Set θ₁ = 45° and θ₂ = 50°, then read Exit Dev Δθ.',
        'zh-Hant': '試試：把 θ₁ 設為 45°、θ₂ 設為 50°，讀取「出射偏角 Δθ」。',
        'zh-Hans': '试试：把 θ₁ 设为 45°、θ₂ 设为 50°，读取“出射偏角 Δθ”。',
      },
      explain: {
        en: 'Rotating a mirror by α rotates the reflected ray by 2α. Thus a 5° tilt causes a 10° exit deviation (|Δθ| = 2|θ₁ − θ₂| = 10°).',
        'zh-Hant': '平面鏡轉動 α 時，反射光線會轉動 2α。因此鏡面傾轉 5° 會造成 10° 的出射偏折（|Δθ| = 10°）。',
        'zh-Hans': '平面镜转动 α 时，反射光线会转动 2α。因此镜面倾转 5° 会造成 10° 的出射偏转（|Δθ| = 10°）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Shifting the incoming ray vertically (Δy) moves where it hits the mirrors, without changing the exit angle when θ₁ = θ₂.',
        'zh-Hant': '當兩鏡平行（θ₁ = θ₂）時，上下平移入射光線（Δy）會改變落點，但不會改變出射光線角度。',
        'zh-Hans': '当两镜平行（θ₁ = θ₂）时，上下平移入射光线（Δy）会改变落点，但不会改变出射光线角度。',
      },
      verify: {
        en: 'Try: Keep θ₁ = θ₂ = 45° and drag Ray vertical offset Δy from −0.8 cm to +0.8 cm.',
        'zh-Hant': '試試：保持 θ₁ = θ₂ = 45°，將「光線垂直偏移 Δy」由 −0.8 cm 滑至 +0.8 cm。',
        'zh-Hans': '试试：保持 θ₁ = θ₂ = 45°，将“光线垂直偏移 Δy”从 −0.8 cm 滑至 +0.8 cm。',
      },
      explain: {
        en: 'The surface normal of a flat mirror is identical everywhere, so incidence angles θᵢ₁ and θᵢ₂ (and exit deviation Δθ) stay unchanged when the ray shifts parallel to itself.',
        'zh-Hant': '平面鏡各處的法線方向完全相同，因此平行移動入射光線不會改變入射角 θᵢ₁、θᵢ₂ 及出射偏角 Δθ。',
        'zh-Hans': '平面镜各处的法线方向完全相同，因此平行移动入射光线不会改变入射角 θᵢ₁、θᵢ₂ 及出射偏角 Δθ。',
      },
    },
  ],

  angledMirrors: [
    {
      answer: false,
      q: {
        en: 'Two plane mirrors hinged at θ = 60° form 6 virtual images of an object placed between them.',
        'zh-Hant': '兩面夾角為 θ = 60° 的平面鏡，會對鏡間物體形成 6 個虛像。',
        'zh-Hans': '两面夹角为 θ = 60° 的平面镜，会对镜间物体形成 6 个虚像。',
      },
      verify: {
        en: 'Try: Set Angle Between Mirrors θ to 60° and read Images N.',
        'zh-Hant': '試試：把「兩鏡夾角 θ」設為 60°，讀取「像數 N」。',
        'zh-Hans': '试试：把“两镜夹角 θ”设为 60°，读取“像数 N”。',
      },
      explain: {
        en: 'Since 360°/60° = 6 is even, the final pair of images coincide behind the mirrors, giving N = 360°/60° − 1 = 5 virtual images (the 6th position on the circle holds the real object).',
        'zh-Hant': '由於 360°/60° = 6 為偶數，最末一對虛像會在鏡後重合，故成像數為 N = 360°/60° − 1 = 5（圓上第 6 個位置是實物本身）。',
        'zh-Hans': '由于 360°/60° = 6 为偶数，最后一对虚像会在镜后重合，故像数为 N = 360°/60° − 1 = 5（圆上第 6 个位置是实物本身）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'All virtual images formed by two angled plane mirrors lie on a circle centred at the mirror hinge with the same radius as the object.',
        'zh-Hant': '雙夾角平面鏡所形成的所有虛像，均位於以鏡鉸為圓心、半徑等於物距的同一個圓周上。',
        'zh-Hans': '双夹角平面镜所形成的所有虚像，均位于以镜铰为圆心、半径等于物距的同一个圆周上。',
      },
      verify: {
        en: 'Try: Enable Show Image Circle (r = const) and sweep Angle Between Mirrors θ from 30° to 120°.',
        'zh-Hant': '試試：開啟「顯示等距像圓 (r = 常數)」，把「兩鏡夾角 θ」由 30° 掃描至 120°。',
        'zh-Hans': '试试：开启“显示等距像圆 (r = 常数)”，把“两镜夹角 θ”从 30° 扫至 120°。',
      },
      explain: {
        en: 'Every plane-mirror reflection preserves perpendicular distance from the mirror plane; since the hinge belongs to both mirrors, every image keeps r_k = r_obj = const.',
        'zh-Hant': '每次平面鏡反射都保持到鏡面的垂直距離相等；由於鏡鉸同時位於兩鏡面上，每個虛像都保持 r_k = r_obj = 常數。',
        'zh-Hans': '每次平面镜反射都保持到镜面的垂直距离相等；由于镜铰同时位于两镜面上，每个虚像都保持 r_k = r_obj = 常数。',
      },
    },
    {
      answer: true,
      q: {
        en: 'A virtual image formed after an even number of reflections (such as mirror chain 1→2 or 2→1) is unflipped rather than laterally inverted.',
        'zh-Hant': '經過偶數次反射（例如反射次序 1→2 或 2→1）形成的虛像不會左右反轉（呈未反轉方向）。',
        'zh-Hans': '经过偶数次反射（例如反射次序 1→2 或 2→1）形成的虚像不会左右反转（呈未反转方向）。',
      },
      verify: {
        en: 'Try: Set θ = 90° and step Trace Rays to Image # through each image while reading Chain and Parity.',
        'zh-Hant': '試試：設 θ = 90°，逐一調整「追蹤至第 # 個虛像」，查看「反射次序」與「左右性」。',
        'zh-Hans': '试试：设 θ = 90°，逐一调整“追踪至第 # 个虚像”，查看“反射次序”与“左右性”。',
      },
      explain: {
        en: 'Each reflection reverses handedness once (P_k = (−1)^k): odd bounces yield laterally inverted images, whereas even bounces cancel out the flips and leave the image unflipped.',
        'zh-Hant': '每次反射會翻轉左右性一次（P_k = (−1)^k）：奇數次反射呈左右反轉，偶數次反射則互相抵消，呈未反轉。',
        'zh-Hans': '每次反射会翻转左右性一次（P_k = (−1)^k）：奇数次反射呈左右反转，偶数次反射则相互抵消，呈未反转。',
      },
    },
    {
      answer: false,
      q: {
        en: 'When 360°/θ is an odd integer (such as θ = 72°), moving the object off the angle bisector keeps the image count strictly equal to 360°/θ − 1.',
        'zh-Hant': '當 360°/θ 為奇數整數（例如 θ = 72°）時，將物體移離角平分線仍會維持像數 N = 360°/θ − 1。',
        'zh-Hans': '当 360°/θ 为奇数整数（例如 θ = 72°）时，将物体移离角平分线仍会维持像数 N = 360°/θ − 1。',
      },
      verify: {
        en: 'Try: Set θ = 72° and drag Object Position Ratio from 0.50 (bisector) to 0.25 while watching Images N.',
        'zh-Hant': '試試：把 θ 設為 72°，將「物體位置比例」由 0.50（角平分線）拖至 0.25，觀察「像數 N」。',
        'zh-Hans': '试试：把 θ 设为 72°，将“物体位置比例”从 0.50（角平分线）拖至 0.25，观察“像数 N”。',
      },
      explain: {
        en: 'For odd 360°/θ, symmetry on the bisector (0.50) gives N = 360°/θ − 1 = 4, but shifting off-center separates the final pair of images so N rises to 360°/θ = 5.',
        'zh-Hant': '當 360°/θ 為奇數時，位於角平分線（0.50）會得 N = 360°/θ − 1 = 4；一旦移離中心，最末一對像便會分離，使像數增至 N = 360°/θ = 5。',
        'zh-Hans': '当 360°/θ 为奇数时，位于角平分线（0.50）会得 N = 360°/θ − 1 = 4；一旦移离中心，最后一对像便会分离，使像数增至 N = 360°/θ = 5。',
      },
    },
  ],

  thinLenses: [
    {
      answer: false,
      q: {
        en: 'Covering half of a convex lens (reducing Lens Aperture to 50%) cuts off half of the image.',
        'zh-Hant': '遮住凸透鏡的一半（把「透鏡光圈」降至 50%），會令成像消失一半。',
        'zh-Hans': '遮住凸透镜的一半（把“透镜孔径”降至 50%），会使成像消失一半。',
      },
      verify: {
        en: 'Try: Form a real image with a convex lens, then lower Lens Aperture from 100% to 50% or 25%.',
        'zh-Hant': '試試：用凸透鏡成實像，再把「透鏡光圈」從 100% 調低至 50% 或 25%。',
        'zh-Hans': '试试：用凸透镜成实像，再把“透镜孔径”从 100% 调低至 50% 或 25%。',
      },
      explain: {
        en: 'Every point on the object sends light through every open part of the lens. Shrinking the aperture keeps the complete image intact — it only becomes dimmer.',
        'zh-Hant': '物體每一點的光線都會穿過透鏡所有開放區域，因此縮小光圈仍會形成完整圖像，只是亮度變暗。',
        'zh-Hans': '物体每一点的光线都会穿过透镜所有开放区域，因此缩小孔径仍能形成完整图像，只是亮度变暗。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Placing an object closer than one focal length (u < f) in front of a convex lens produces an upright, magnified virtual image.',
        'zh-Hant': '當物體置於凸透鏡一倍焦距內（u < f）時，會形成正立、放大的虛像。',
        'zh-Hans': '当物体置于凸透镜一倍焦距内（u < f）时，会形成正立、放大的虚像。',
      },
      verify: {
        en: 'Try: Select Convex (f > 0), set |f| = 5 cm and drag Object distance u to 3 cm.',
        'zh-Hant': '試試：選「凸透鏡」，設 |f| = 5 cm，再把物距 u 調至 3 cm。',
        'zh-Hans': '试试：选“凸透镜”，设 |f| = 5 cm，再把物距 u 调至 3 cm。',
      },
      explain: {
        en: 'With u < f, refracted rays diverge on the far side and trace back to a larger, upright virtual image on the same side as the object (magnifying glass).',
        'zh-Hant': 'u < f 時，出射光線發散，反向延長後在物體同側形成放大的正立虛像，這就是放大鏡原理。',
        'zh-Hans': 'u < f 时，出射光线发散，反向延长后在物体同侧形成放大的正立虚像，这就是放大镜原理。',
      },
    },
    {
      answer: false,
      q: {
        en: 'A single concave (diverging) lens can form a real, inverted image if you place the object far beyond 2f.',
        'zh-Hant': '只要把物體放在二倍焦距以外，單一凹透鏡（發散透鏡）亦能成倒立實像。',
        'zh-Hans': '只要把物体放在二倍焦距以外，单一凹透镜（发散透镜）也能成倒立实像。',
      },
      verify: {
        en: 'Try: Select Concave (f < 0) and sweep u from 1 cm all the way to 25 cm.',
        'zh-Hant': '試試：選「凹透鏡」，將物距 u 由 1 cm 拉到最遠 25 cm。',
        'zh-Hans': '试试：选“凹透镜”，将物距 u 从 1 cm 拉到最远 25 cm。',
      },
      explain: {
        en: 'For any real object (u > 0), a diverging lens always produces a virtual, upright, diminished image on the same side as the object (v < 0).',
        'zh-Hant': '對於任何實物（u > 0），凹透鏡永遠只能在物體同側形成正立、縮小的虛像（v < 0）。',
        'zh-Hans': '对于任何实物（u > 0），凹透镜永远只能在物体同侧形成正立、缩小的虚像（v < 0）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'For a convex lens at u = 2f, the real inverted image forms at v = 2f with the same size as the object (|M| = 1).',
        'zh-Hant': '凸透鏡物距 u = 2f 時，會在 v = 2f 處形成與物體等大的倒立實像（|M| = 1）。',
        'zh-Hans': '凸透镜物距 u = 2f 时，会在 v = 2f 处形成与物体等大的倒立实像（|M| = 1）。',
      },
      verify: {
        en: 'Try: Select Convex, set |f| = 5.0 cm and u = 10.0 cm, then check v and M.',
        'zh-Hant': '試試：選「凸透鏡」，設 |f| = 5.0 cm 及 u = 10.0 cm，查看 v 與放大率 M。',
        'zh-Hans': '试试：选“凸透镜”，设 |f| = 5.0 cm 与 u = 10.0 cm，查看 v 和放大率 M。',
      },
      explain: {
        en: 'By 1/f = 1/u + 1/v, putting u = 2f yields 1/v = 1/(2f), so v = 2f and M = −v/u = −1 (inverted, same height).',
        'zh-Hant': '由 1/f = 1/u + 1/v 代入 u = 2f 得 v = 2f，故放大率 M = −v/u = −1（倒立等大）。',
        'zh-Hans': '由 1/f = 1/u + 1/v 代入 u = 2f 得 v = 2f，故放大率 M = −v/u = −1（倒立等大）。',
      },
    },
  ],

  multiLens: [
    {
      answer: false,
      q: {
        en: 'In the Keplerian Telescope preset (d₁₂ = f₁ + f₂), the final image seen by the eye is upright and real.',
        'zh-Hant': '在開普勒望遠鏡預設（d₁₂ = f₁ + f₂）下，眼睛看到的最終像是正立的實像。',
        'zh-Hans': '在开普勒望远镜预设（d₁₂ = f₁ + f₂）下，眼睛看到的最终像是正立的实像。',
      },
      verify: {
        en: 'Try: Click the Telescope preset and check the ray exit direction and Final Image readout.',
        'zh-Hant': '試試：點擊「望遠鏡」預設，查看出射光線方向與「最終像」讀數。',
        'zh-Hans': '试试：点击“望远镜”预设，查看出射光线方向与“最终像”读数。',
      },
      explain: {
        en: 'With d₁₂ = f₁ + f₂, the system is afocal: parallel light emerges from the eyepiece forming an inverted image at infinity (realised by astronomical telescopes).',
        'zh-Hant': 'd₁₂ = f₁ + f₂ 為無焦系統，光線平行射出，形成倒立且位於無窮遠的像（天文望遠鏡便是如此）。',
        'zh-Hans': 'd₁₂ = f₁ + f₂ 为无焦系统，光线平行射出，形成倒立且位于无穷远的像（天文望远镜即是如此）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'A Galilean telescope (convex objective + concave eyepiece) gives an upright view in a shorter tube than a Keplerian telescope.',
        'zh-Hant': '伽利略望遠鏡（凸物鏡＋凹目鏡）鏡筒較短，而且能看到正立的像。',
        'zh-Hans': '伽利略望远镜（凸物镜＋凹目镜）镜筒较短，而且能看到正立的像。',
      },
      verify: {
        en: 'Try: Compare the Galilean preset (f₂ < 0, d₁₂ = 3.5 cm) against the Telescope preset (f₂ > 0, d₁₂ = 9.0 cm).',
        'zh-Hant': '試試：比較「伽利略」預設（f₂ < 0，d₁₂ = 3.5 cm）與「望遠鏡」預設（f₂ > 0，d₁₂ = 9.0 cm）。',
        'zh-Hans': '试试：比较“伽利略”预设（f₂ < 0，d₁₂ = 3.5 cm）与“望远镜”预设（f₂ > 0，d₁₂ = 9.0 cm）。',
      },
      explain: {
        en: 'Because f₂ is negative, d₁₂ = f₁ + f₂ = f₁ − |f₂| is much shorter, and the diverging eyepiece intercepts rays before they cross, keeping the image upright.',
        'zh-Hant': '因為 f₂ 為負，鏡距 d₁₂ = f₁ − |f₂| 大幅縮短；凹目鏡在光線交叉前便截住它，因此成正立像。',
        'zh-Hans': '因为 f₂ 为负，镜距 d₁₂ = f₁ − |f₂| 大幅缩短；凹目镜在光线交叉前将其拦截，因此成正立像。',
      },
    },
    {
      answer: true,
      q: {
        en: 'In a compound microscope, the objective lens forms a real, magnified intermediate image inside the eyepiece’s focal length.',
        'zh-Hant': '在複式顯微鏡中，物鏡先在目鏡焦距內形成放大的實像，再由目鏡作二次放大。',
        'zh-Hans': '在复式显微镜中，物镜先在目镜焦距内形成放大的实像，再由目镜作二次放大。',
      },
      verify: {
        en: 'Try: Select the Microscope preset and inspect the Step-by-Step Lens Imaging table.',
        'zh-Hant': '試試：選擇「顯微鏡」預設，查看「逐鏡成像」數據表中的 L1 與 L2。',
        'zh-Hans': '试试：选择“显微镜”预设，查看“逐镜成像”数据表中的 L1 与 L2。',
      },
      explain: {
        en: 'The object sits just outside f₁ so L1 creates a magnified real image inside f₂; L2 then works like a magnifying glass to form an even larger inverted virtual image.',
        'zh-Hant': '物體位於 f₁ 稍外處，L1 成放大實像於 f₂ 內；L2 再充當放大鏡，形成進一步放大的倒立虛像。',
        'zh-Hans': '物体位于 f₁ 稍外处，L1 成放大实像于 f₂ 内；L2 再充当放大镜，形成进一步放大的倒立虚像。',
      },
    },
    {
      answer: false,
      q: {
        en: 'If Lens 1 aims converging rays past Lens 2 (giving u₂ < 0), the thin-lens equation can no longer predict the final image.',
        'zh-Hant': '若第一塊透鏡欲成的像落在第二塊透鏡之後（導致 u₂ < 0），薄透鏡公式便不再適用。',
        'zh-Hans': '若第一块透镜欲成的像落在第二块透镜之后（导致 u₂ < 0），薄透镜公式便不再适用。',
      },
      verify: {
        en: 'Try: Switch to Galilean preset (or shorten d₁₂ so L1’s image passes behind L2) and check u₂ in the table.',
        'zh-Hant': '試試：切至「伽利略」預設（或縮短 d₁₂ 使 L1 的像位於 L2 之後），查看表格中的 u₂。',
        'zh-Hans': '试试：切至“伽利略”预设（或缩短 d₁₂ 使 L1 的像位于 L2 之后），查看表格中的 u₂。',
      },
      explain: {
        en: 'The thin-lens equation still works identically — the first image simply acts as a virtual object for Lens 2, represented by a negative object distance u₂ < 0.',
        'zh-Hant': '薄透鏡公式完全適用！第一像只不過成為第二透鏡的「虛物」，在公式中代入負物距 u₂ < 0 即可。',
        'zh-Hans': '薄透镜公式依然完全适用！第一像只是成为第二透镜的“虚物”，在公式中代入负物距 u₂ < 0 即可。',
      },
    },
  ],

  polarisers: [
    {
      answer: true,
      q: {
        en: 'Inserting a 45° middle polariser between crossed 0° and 90° polarisers lets 12.5% of an unpolarised beam through.',
        'zh-Hant': '在相互垂直（0° 與 90°）的兩片偏振片之間插入一片 45° 偏振片，非偏振光會有 12.5% 透過。',
        'zh-Hans': '在相互垂直（0° 与 90°）的两片偏振片之间插入一片 45° 偏振片，非偏振光会有 12.5% 透过。',
      },
      verify: {
        en: 'Try: Set Unpolarised, θ₁ = 0°, Analyser θ₂ = 90°, then toggle Insert 3rd Middle Polariser at 45°.',
        'zh-Hant': '試試：選「非偏振光」，設 θ₁ = 0°、檢偏器 θ₂ = 90°，再開啟「插入第三片中間偏振片」（45°）。',
        'zh-Hans': '试试：选“非偏振光”，设 θ₁ = 0°、检偏器 θ₂ = 90°，再开启“插入第三片中间偏振片”（45°）。',
      },
      explain: {
        en: 'P₁ transmits 50%; the 45° middle polariser projects that onto 45° (50% × cos²45° = 25%); the 90° analyser projects again (25% × cos²45° = 12.5%).',
        'zh-Hant': 'P₁ 透過 50%；45° 中間片再透過 cos²45° = 1/2（餘 25%）；90° 檢偏器再乘 cos²45° = 1/2，最終剩 12.5%。',
        'zh-Hans': 'P₁ 透过 50%；45° 中间片再透过 cos²45° = 1/2（剩 25%）；90° 检偏器再乘 cos²45° = 1/2，最终剩 12.5%。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Circularly polarised light gives 100% intensity if you align Polariser 1 to the right angle θ₁.',
        'zh-Hant': '只要把第一片偏振片 θ₁ 轉到正確角度，圓偏振光便能 100% 透過。',
        'zh-Hans': '只要把第一片偏振片 θ₁ 转到正确角度，圆偏振光就能 100% 透过。',
      },
      verify: {
        en: 'Try: Select Circular light source, rotate Polariser 1 (θ₁) from 0° to 180°, and watch I₁.',
        'zh-Hant': '試試：選擇「圓偏振光」，將 θ₁ 由 0° 轉至 180°，觀察 I₁ 讀數。',
        'zh-Hans': '试试：选择“圆偏振光”，将 θ₁ 从 0° 转至 180°，观察 I₁ 读数。',
      },
      explain: {
        en: 'Its electric-field vector rotates uniformly through all angles, so every linear polariser transmits the time-averaged cos² value of exactly 50%.',
        'zh-Hant': '圓偏振光的電場方向均勻旋轉一周，因此任何角度的線偏振片都只會透過平均值 50% 的光強。',
        'zh-Hans': '圆偏振光的电场方向均匀旋转一周，因此任意角度的线偏振片都只会透过平均值 50% 的光强。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Rotating Polariser 1 (θ₁) does not change the intensity I₁ immediately after it when the source is unpolarised.',
        'zh-Hant': '入射光為非偏振光時，單獨轉動第一片偏振片 θ₁ 不會改變其後的光強 I₁。',
        'zh-Hans': '入射光为非偏振光时，单独转动第一片偏振片 θ₁ 不会改变其后的光强 I₁。',
      },
      verify: {
        en: 'Try: Choose Unpolarised and sweep Polariser 1 (θ₁) while checking I₁ (after P₁).',
        'zh-Hant': '試試：選「非偏振光」，轉動偏振片 1（θ₁），留意 I₁（P₁ 後）是否變化。',
        'zh-Hans': '试试：选“非偏振光”，转动偏振片 1（θ₁），留意 I₁（P₁ 后）是否变化。',
      },
      explain: {
        en: 'Unpolarised light has random, isotropic oscillation directions, so any single ideal polariser always lets through exactly half (50%) of its intensity.',
        'zh-Hant': '非偏振光在各方向的振動均等分佈，因此任何方向的理想偏振片都會固定透過一半（50%）的光強。',
        'zh-Hans': '非偏振光在各方向的振动均等分布，因此任意方向的理想偏振片都会固定透过一半（50%）的光强。',
      },
    },
    {
      answer: false,
      q: {
        en: 'By Malus’s law, linearly polarised light at 0° hitting a polariser at 45° drops to 25% intensity.',
        'zh-Hant': '根據馬呂斯定律，0° 的線偏振光射向 45° 的偏振片時，光強會降至 25%。',
        'zh-Hans': '根据马吕斯定律，0° 的线偏振光射向 45° 的偏振片时，光强会降至 25%。',
      },
      verify: {
        en: 'Try: Select Linear light (Source Angle θ₀ = 0°), set θ₁ = 45°, and read I₁.',
        'zh-Hant': '試試：選「線偏振光」（θ₀ = 0°），設 θ₁ = 45°，查看 I₁。',
        'zh-Hans': '试试：选“线偏振光”（θ₀ = 0°），设 θ₁ = 45°，查看 I₁。',
      },
      explain: {
        en: 'Intensity scales as cos²θ, not cos⁴θ: I₁ = I₀ cos²(45°) = I₀ (1/√2)² = 0.50 I₀ (50%).',
        'zh-Hant': '光強隨 cos²θ 變化：I₁ = I₀ cos²(45°) = I₀ (1/√2)² = 0.50 I₀（即 50%）。',
        'zh-Hans': '光强按 cos²θ 变化：I₁ = I₀ cos²(45°) = I₀ (1/√2)² = 0.50 I₀（即 50%）。',
      },
    },
  ],

  singleSlit: [
    {
      answer: false,
      q: {
        en: 'Making a single slit narrower (decreasing a) makes the central bright band narrower on the screen.',
        'zh-Hant': '把單縫變窄（減小縫寬 a），屏幕上的中央亮紋也會隨之變窄。',
        'zh-Hans': '把单缝变窄（减小缝宽 a），屏幕上的中央亮纹也会随之变窄。',
      },
      verify: {
        en: 'Try: Keep Rectangular Slit and lower Slit Width a from 0.20 mm down to 0.04 mm.',
        'zh-Hant': '試試：在「矩形單縫」模式，把縫寬 a 由 0.20 mm 減至 0.04 mm。',
        'zh-Hans': '试试：在“矩形单缝”模式下，把缝宽 a 从 0.20 mm 减至 0.04 mm。',
      },
      explain: {
        en: 'Diffraction spreads more strongly through a tighter gap: central width w = 2λD / a is inversely proportional to a, so narrowing the slit widens the pattern.',
        'zh-Hant': '狹縫越窄繞射越明顯：中央亮紋寬度 w = 2λD / a 與縫寬 a 成反比，故縫窄反而紋寬。',
        'zh-Hans': '狭缝越窄衍射越明显：中央亮纹宽度 w = 2λD / a 与缝宽 a 成反比，故缝窄反而纹宽。',
      },
    },
    {
      answer: true,
      q: {
        en: 'A circular aperture produces concentric Airy rings whose first dark ring sits farther out (by factor 1.22) than a slit of the same width.',
        'zh-Hant': '圓孔繞射會形成同心艾里環，其第一暗環位置比同寬度單縫遠 1.22 倍。',
        'zh-Hans': '圆孔衍射会形成同心艾里斑与亮环，其第一暗环位置比同宽度单缝远 1.22 倍。',
      },
      verify: {
        en: 'Try: Switch Aperture Shape between Rectangular Slit and Circular (Airy) at fixed a and λ, then compare θ₁.',
        'zh-Hant': '試試：固定 a 與 λ，切換「矩形單縫」與「圓孔（艾里斑）」，比較第一暗環角 θ₁。',
        'zh-Hans': '试试：固定 a 与 λ，切换“矩形单缝”与“圆孔（艾里斑）”，比较第一暗环角 θ₁。',
      },
      explain: {
        en: 'For a rectangular slit sin θ₁ = λ / a, while circular symmetry shifts the first zero of the Bessel pattern to sin θ₁ ≈ 1.22 λ / d_ap (Rayleigh criterion).',
        'zh-Hant': '單縫滿足 sin θ₁ = λ / a，而圓孔的貝索函數第一零點位於 sin θ₁ ≈ 1.22 λ / d_ap（瑞利判據）。',
        'zh-Hans': '单缝满足 sin θ₁ = λ / a，而圆孔的贝塞尔函数第一零点位于 sin θ₁ ≈ 1.22 λ / d_ap（瑞利判据）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'With white light, the centre of the single-slit pattern stays white while red fringes stretch farther out than violet.',
        'zh-Hant': '使用白光時，單縫繞射中央保持白色，兩側則是紅光比紫光展得更遠。',
        'zh-Hans': '使用白光时，单缝衍射中央保持白色，两侧则是红光比紫光展得更远。',
      },
      verify: {
        en: 'Try: Switch Light Source to White Light and inspect the colour order beside the central maximum.',
        'zh-Hant': '試試：把光源切至「白光」，觀察中央亮紋兩側的顏色排列順序。',
        'zh-Hans': '试试：把光源切至“白光”，观察中央亮纹两侧的颜色排列顺序。',
      },
      explain: {
        en: 'At θ = 0° every wavelength interferes constructively (white). Away from centre, θ ∝ λ, so longer-wavelength red diffracts farther than violet.',
        'zh-Hant': '在 θ = 0° 處所有波長均相長干涉呈白色；偏離中央後 θ ∝ λ，故波長較長的紅光偏折更遠。',
        'zh-Hans': '在 θ = 0° 处所有波长均相长干涉呈白色；偏离中央后 θ ∝ λ，故波长较长的红光衍射得更远。',
      },
    },
    {
      answer: false,
      q: {
        en: 'In single-slit diffraction, the central bright maximum is the same width as each adjacent side bright maximum.',
        'zh-Hant': '單縫繞射的中央亮紋與相鄰兩側亮紋的寬度相同。',
        'zh-Hans': '单缝衍射的中央亮纹与相邻两侧亮纹的宽度相同。',
      },
      verify: {
        en: 'Try: Use Monochromatic light and inspect the spacing of minima on the I(y) graph.',
        'zh-Hant': '試試：使用單色光，觀察 I(y) 強度圖上各個暗紋的位置間距。',
        'zh-Hans': '试试：使用单色光，观察 I(y) 强度图上各个暗纹的位置间距。',
      },
      explain: {
        en: 'Dark minima occur at m = ±1, ±2, ±3… (no m = 0 minimum). The central maximum spans from m = −1 to m = +1, making it twice as wide as each side band.',
        'zh-Hant': '暗紋位於 m = ±1、±2、±3…（沒有 m = 0 暗紋），中央亮紋跨越 m = −1 至 +1，寬度是側亮紋的兩倍。',
        'zh-Hans': '暗纹位于 m = ±1、±2、±3…（没有 m = 0 暗纹），中央亮纹跨越 m = −1 至 +1，宽度是侧亮纹的两倍。',
      },
    },
  ],

  doubleSlit: [
    {
      answer: false,
      q: {
        en: 'Two incoherent slits (with randomly fluctuating phase difference) still form bright and dark Young’s fringes.',
        'zh-Hant': '兩條不相干的雙縫（相位差隨機變化）仍會在屏幕上形成明暗相間的干涉條紋。',
        'zh-Hans': '两条不相干的双缝（相位差随机变化）仍会在屏幕上形成明暗相间的干涉条纹。',
      },
      verify: {
        en: 'Try: Toggle Source Coherence from Coherent to Incoherent and check the screen and graph.',
        'zh-Hant': '試試：把「光源相干性」由「相干」切換至「不相干」，查看屏幕與光強圖。',
        'zh-Hans': '试试：把“光源相干性”由“相干”切换至“不相干”，查看屏幕与光强图。',
      },
      explain: {
        en: 'Observable fringes require a constant phase difference. With incoherent sources the cross-term averages to zero, leaving a smooth sum I₁ + I₂ with no fringes.',
        'zh-Hant': '穩定的干涉條紋需要固定相位差。不相干光源的交叉干涉項平均為零，只剩下平滑疊加的 I₁ + I₂。',
        'zh-Hans': '稳定的干涉条纹需要固定相位差。不相干光源的交叉干涉项平均为零，只剩下平滑叠加的 I₁ + I₂。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Increasing the slit separation d packs the interference fringes closer together (smaller Δy).',
        'zh-Hant': '增大雙縫間距 d 會令干涉條紋變得更密（條紋間距 Δy 變小）。',
        'zh-Hans': '增大双缝间距 d 会使干涉条纹变得更密（条纹间距 Δy 变小）。',
      },
      verify: {
        en: 'Try: Increase Slit Separation d from 0.10 mm to 0.40 mm and watch the fringes compress.',
        'zh-Hant': '試試：將「雙縫間距 d」由 0.10 mm 調大至 0.40 mm，觀察條紋間距變化。',
        'zh-Hans': '试试：将“双缝间距 d”从 0.10 mm 调大至 0.40 mm，观察条纹间距变化。',
      },
      explain: {
        en: 'By Young’s formula Δy = λD / d, fringe spacing is inversely proportional to slit separation d.',
        'zh-Hant': '根據楊氏雙縫公式 Δy = λD / d，條紋間距 Δy 與雙縫間距 d 成反比。',
        'zh-Hans': '根据杨氏双缝公式 Δy = λD / d，条纹间距 Δy 与双缝间距 d 成反比。',
      },
    },
    {
      answer: false,
      q: {
        en: 'With white light in Young’s double slit, red fringes are spaced closer together than violet fringes.',
        'zh-Hant': '楊氏雙縫使用白光時，紅光條紋會比紫光條紋排得更密。',
        'zh-Hans': '杨氏双缝使用白光时，红光条纹会比紫光条纹排得更密。',
      },
      verify: {
        en: 'Try: Select White Light + Coherent and look at the inner vs outer edge of the first coloured fringe.',
        'zh-Hant': '試試：選擇「白光」與「相干」，觀察第一級彩色條紋內側與外側的顏色。',
        'zh-Hans': '试试：选择“白光”与“相干”，观察第一级彩色条纹内侧与外侧的颜色。',
      },
      explain: {
        en: 'Because Δy = λD / d, longer-wavelength red has wider fringe spacing than violet, so violet sits on the inside and red on the outside.',
        'zh-Hant': '由於 Δy = λD / d，波長較長的紅光條紋間距更大，因此每級彩紋皆是紫光在內、紅光在外。',
        'zh-Hans': '由于 Δy = λD / d，波长较长的红光条纹间距更大，因此每级彩纹都是紫光在内、红光在外。',
      },
    },
    {
      answer: true,
      q: {
        en: 'When d / a is a small integer (such as d = 3a), certain interference maxima disappear as “missing orders”.',
        'zh-Hant': '當 d / a 為小整數（例如 d = 3a）時，某些干涉亮紋會因為落在單縫繞射暗紋處而消失（「缺級」）。',
        'zh-Hans': '当 d / a 为小整数（例如 d = 3a）时，某些干涉亮纹会因为落在单缝衍射暗纹处而消失（“缺级”）。',
      },
      verify: {
        en: 'Try: Turn on Show Diffraction Envelope, set d = 0.15 mm and a = 0.05 mm (d/a = 3), and look at m = ±3.',
        'zh-Hant': '試試：開啟「顯示繞射包絡線」，設 d = 0.15 mm、a = 0.05 mm（d/a = 3），觀察 m = ±3 處。',
        'zh-Hans': '试试：开启“显示衍射包络线”，设 d = 0.15 mm、a = 0.05 mm（d/a = 3），观察 m = ±3 处。',
      },
      explain: {
        en: 'The double-slit pattern is multiplied by the single-slit sinc² envelope. Whenever m = k(d / a) is an integer, the envelope hits zero and suppresses that bright fringe.',
        'zh-Hant': '雙縫干涉受單縫 sinc² 包絡線調製；當 m = k(d / a) 為整數時，包絡線剛好為零，該級亮紋因而消失。',
        'zh-Hans': '双缝干涉受单缝 sinc² 包络线调制；当 m = k(d / a) 为整数时，包络线刚好为零，该级亮纹因而消失。',
      },
    },
  ],

  multipleSlits: [
    {
      answer: false,
      q: {
        en: 'Increasing the slit count N (keeping d and λ fixed) shifts the positions of the principal maxima.',
        'zh-Hant': '在 d 與 λ 不變下增加狹縫數目 N，會移動主極大值的位置。',
        'zh-Hans': '在 d 与 λ 不变时增加狭缝数目 N，会移动主极大值的位置。',
      },
      verify: {
        en: 'Try: Keep d, a, and λ fixed and drag Slit count N from 2 up to 12.',
        'zh-Hant': '試試：固定 d、a、λ，把「狹縫數 N」由 2 拉高至 12，觀察各主峰橫座標。',
        'zh-Hans': '试试：固定 d、a、λ，把“狭缝数 N”从 2 拉高至 12，观察各主峰横坐标。',
      },
      explain: {
        en: 'Principal maxima stay pinned at d sin θ = mλ regardless of N. Increasing N only makes them much sharper and brighter.',
        'zh-Hant': '主極大值位置由 d sin θ = mλ 決定，與 N 無關；增加 N 只會令主峰更尖銳、更明亮。',
        'zh-Hans': '主极大值位置由 d sin θ = mλ 决定，与 N 无关；增加 N 只会使主峰更尖锐、更明亮。',
      },
    },
    {
      answer: true,
      q: {
        en: 'With N slits, there are exactly N − 2 faint subsidiary maxima between any two adjacent principal maxima.',
        'zh-Hant': '使用 N 條狹縫時，相鄰兩個主極大值之間剛好會出現 N − 2 個微弱的次極大值。',
        'zh-Hans': '使用 N 条狭缝时，相邻两个主极大值之间刚好会出现 N − 2 个微弱的次极大值。',
      },
      verify: {
        en: 'Try: Set N = 4, then N = 5, and count the small bumps between m = 0 and m = 1 on the graph.',
        'zh-Hant': '試試：依次設 N = 4 及 N = 5，數一下圖表上 m = 0 與 m = 1 之間的小波峰數目。',
        'zh-Hans': '试试：依次设 N = 4 与 N = 5，数一下图表上 m = 0 与 m = 1 之间的小波峰数量。',
      },
      explain: {
        en: 'There are N − 1 dark minima dividing the gap between consecutive principal maxima, leaving exactly N − 2 weak secondary peaks in between.',
        'zh-Hant': '兩主峰之間共有 N − 1 個暗紋分隔，因此剛好夾著 N − 2 個微弱次極大值。',
        'zh-Hans': '两主峰之间共有 N − 1 个暗纹分隔，因此刚好夹着 N − 2 个微弱次极大值。',
      },
    },
    {
      answer: true,
      q: {
        en: 'As N grows, the principal maxima become both taller (I_peak ∝ N²) and narrower (half-width ∝ 1/N).',
        'zh-Hant': '隨著狹縫數 N 增加，主極大值會同時變得更亮（∝ N²）且更窄（半寬 ∝ 1/N）。',
        'zh-Hans': '随着狭缝数 N 增加，主极大值会同时变得更亮（∝ N²）且更窄（半宽 ∝ 1/N）。',
      },
      verify: {
        en: 'Try: Compare the I₀ and Half-Width readouts at N = 2 versus N = 10.',
        'zh-Hant': '試試：比較 N = 2 與 N = 10 時的「I₀」與「半寬」讀數。',
        'zh-Hans': '试试：比较 N = 2 与 N = 10 时的“I₀”与“半宽”读数。',
      },
      explain: {
        en: 'All N amplitudes add constructively at principal maxima (giving N² intensity), while even a slight angle shift makes distant slits cancel rapidly.',
        'zh-Hant': '主極大處 N 道波振幅同相疊加，光強正比於 N²；只要角度稍偏，各縫相位迅速抵消，故峰寬縮小。',
        'zh-Hans': '主极大处 N 列波振幅同相叠加，光强正比于 N²；只要角度稍偏，各缝相位迅速抵消，故峰宽缩小。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Changing the individual slit width a (while keeping d and N fixed) changes the spacing Δy between principal maxima.',
        'zh-Hant': '保持 d 與 N 不變，改變單條狹縫寬度 a 會改變主極大值之間的間距 Δy。',
        'zh-Hans': '保持 d 与 N 不变，改变单条狭缝宽度 a 会改变主极大值之间的间距 Δy。',
      },
      verify: {
        en: 'Try: Turn on Show Diffraction Envelope and vary Slit width a from 0.01 mm to 0.08 mm while reading Δy.',
        'zh-Hant': '試試：開啟「顯示繞射包絡線」，把縫寬 a 由 0.01 mm 調至 0.08 mm，觀察 Δy 讀數。',
        'zh-Hans': '试试：开启“显示衍射包络线”，把缝宽 a 从 0.01 mm 调至 0.08 mm，观察 Δy 读数。',
      },
      explain: {
        en: 'Peak spacing Δy ≈ λD / d depends only on centre-to-centre separation d. Changing a only widens or narrows the modulating sinc² envelope.',
        'zh-Hant': '主峰間距 Δy ≈ λD / d 只取決於縫距 d；改變 a 只會影響外部的單縫繞射包絡線寬度。',
        'zh-Hans': '主峰间距 Δy ≈ λD / d 只取决于缝距 d；改变 a 只会影响外部的单缝衍射包络线宽度。',
      },
    },
  ],

  diffractionGrating: [
    {
      answer: true,
      q: {
        en: 'Increasing the grating density (more lines/mm) decreases the line spacing d and spreads the diffraction orders farther apart.',
        'zh-Hant': '提高光柵密度（增加 lines/mm）會減小柵距 d，並令各級繞射亮紋張得更開。',
        'zh-Hans': '提高光栅密度（增加 lines/mm）会减小光栅常数 d，并使各级衍射亮纹张得更开。',
      },
      verify: {
        en: 'Try: Raise Grating Density from 200 to 600 lines/mm and watch Grating d and θ₁.',
        'zh-Hant': '試試：將「光柵密度」由 200 調高至 600 lines/mm，觀察柵距 d 與一級繞射角 θ₁。',
        'zh-Hans': '试试：将“光栅密度”从 200 调高至 600 lines/mm，观察 d 与一级衍射角 θ₁。',
      },
      explain: {
        en: 'Since d = 1 mm / (lines/mm) and sin θ = mλ / d, denser lines yield smaller d and larger angular separation θ.',
        'zh-Hant': '由於 d = 1 mm / (線數/mm) 且 sin θ = mλ / d，線條越密則 d 越小，繞射角 θ 越大。',
        'zh-Hans': '由于 d = 1 mm / (线数/mm) 且 sin θ = mλ / d，刻线越密则 d 越小，衍射角 θ 越大。',
      },
    },
    {
      answer: false,
      q: {
        en: 'In a white-light grating spectrum, violet light bends farther from the centre than red light (just like a glass prism).',
        'zh-Hant': '白光穿過繞射光柵後，紫光會比紅光偏離中央更遠（與玻璃三稜鏡相同）。',
        'zh-Hans': '白光穿过衍射光栅后，紫光会比红光偏离中央更远（与玻璃三棱镜相同）。',
      },
      verify: {
        en: 'Try: Select White Light and inspect the colour order of the first-order (m = ±1) spectra.',
        'zh-Hant': '試試：選擇「白光」，查看第一級（m = ±1）光譜的顏色排列。',
        'zh-Hans': '试试：选择“白光”，查看第一级（m = ±1）光谱的颜色排列。',
      },
      explain: {
        en: 'Opposite to a prism! From d sin θ = mλ, longer-wavelength red gives a larger angle θ than violet, so violet sits closer to the centre.',
        'zh-Hant': '與三稜鏡相反！由 d sin θ = mλ 可知，波長較長的紅光繞射角較大，故紫光靠近中央、紅光在最外側。',
        'zh-Hans': '与三棱镜相反！由 d sin θ = mλ 可知，波长较长的红光衍射角较大，故紫光靠近中央、红光在最外侧。',
      },
    },
    {
      answer: true,
      q: {
        en: 'A diffraction grating can only produce a finite number of orders up to m_max = ⌊d / λ⌋.',
        'zh-Hant': '繞射光柵只會產生有限個繞射級次，最高級次為 m_max = ⌊d / λ⌋。',
        'zh-Hans': '衍射光栅只会产生有限个衍射级次，最高级次为 m_max = ⌊d / λ⌋。',
      },
      verify: {
        en: 'Try: Keep λ fixed and raise Grating Density up to 800 lines/mm while checking Max Order.',
        'zh-Hant': '試試：固定 λ，將「光柵密度」調高至 800 lines/mm，觀察「最高級次」讀數減少。',
        'zh-Hans': '试试：固定 λ，将“光栅密度”调高至 800 lines/mm，观察“最高级次”读数减少。',
      },
      explain: {
        en: 'Because |sin θ| cannot exceed 1, mλ / d ≤ 1 sets a hard geometric ceiling m_max = ⌊d / λ⌋ beyond which rays would exceed ±90°.',
        'zh-Hant': '由於 |sin θ| 不可能大於 1，故 mλ / d ≤ 1 限制了最高整數級次 m_max = ⌊d / λ⌋（無法超過 ±90°）。',
        'zh-Hans': '由于 |sin θ| 不可能大于 1，故 mλ / d ≤ 1 限制了最高整数级次 m_max = ⌊d / λ⌋（无法超过 ±90°）。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Even at the central maximum (m = 0), white light disperses into a rainbow spectrum.',
        'zh-Hant': '即使在中央主極大（m = 0）處，白光也會色散成彩虹光譜。',
        'zh-Hans': '即使在中央主极大（m = 0）处，白光也会色散成彩虹光谱。',
      },
      verify: {
        en: 'Try: Select White Light and inspect the colour of the bright line right at θ = 0° (m = 0).',
        'zh-Hant': '試試：選擇「白光」，觀察屏幕正中央 θ = 0°（m = 0）亮線的顏色。',
        'zh-Hans': '试试：选择“白光”，观察屏幕正中央 θ = 0°（m = 0）亮线的颜色。',
      },
      explain: {
        en: 'At m = 0 (θ = 0°), the path difference is zero for every wavelength simultaneously, so all colours overlap constructively to form a sharp white line.',
        'zh-Hant': '在 m = 0（θ = 0°）處，所有波長的光程差皆為零，全數相長干涉疊加成一條銳利的白光亮線。',
        'zh-Hans': '在 m = 0（θ = 0°）处，所有波长的光程差均为零，全部相长干涉叠加成一条锐利的白光亮线。',
      },
    },
  ],

  rainbow: [
    {
      answer: false,
      q: {
        en: 'In a primary rainbow, violet sits on the outer edge and red sits on the inner edge.',
        'zh-Hant': '在主虹中，紫光位於外側邊緣，而紅光位於內側邊緣。',
        'zh-Hans': '在主虹中，紫光位于外侧边缘，而红光位于内侧边缘。',
      },
      verify: {
        en: 'Try: Compare the primary rainbow angle φ₁ for red (n ≈ 1.331) and violet (n ≈ 1.344).',
        'zh-Hant': '試試：比較紅光（n ≈ 1.331）與紫光（n ≈ 1.344）的主虹視角 φ₁。',
        'zh-Hans': '试试：比较红光（n ≈ 1.331）与紫光（n ≈ 1.344）的主虹视角 φ₁。',
      },
      explain: {
        en: 'The primary caustic peaks at φ₁ ≈ 42.4° for red and ≈ 40.5° for violet, so red appears on the outer (upper) rim and violet on the inner rim.',
        'zh-Hant': '主虹焦散角在紅光約 42.4° 處達峰值，紫光約 40.5°，因此紅光位於外側（上方），紫光位於內側。',
        'zh-Hans': '主虹焦散角在红光约 42.4° 处达峰值，紫光约 40.5°，因此红光位于外侧（上方），紫光位于内侧。',
      },
    },
    {
      answer: true,
      q: {
        en: 'The secondary rainbow has reversed colours (red inner, violet outer) and is dimmer than the primary rainbow.',
        'zh-Hant': '副虹（霓）的色彩次序反轉（內紅外紫），且亮度比主虹暗。',
        'zh-Hans': '副虹（霓）的颜色顺序反转（内红外紫），且亮度比主虹暗。',
      },
      verify: {
        en: 'Try: Enable the secondary (2 internal reflections) ray path and compare its angles and brightness with the primary bow.',
        'zh-Hant': '試試：開啟副虹（2 次內反射）光路，比較其視角範圍及亮度與主虹的差異。',
        'zh-Hans': '试试：开启副虹（2 次内反射）光路，比较其视角范围和亮度与主虹的差异。',
      },
      explain: {
        en: 'Two internal reflections give a minimum viewing angle φ₂ = 180° + 2i − 6r (red ≈ 50.4°, violet ≈ 53.8°), reversing the order while losing energy on the extra bounce and wider spread.',
        'zh-Hant': '兩次內反射使視角 φ₂ = 180° + 2i − 6r 呈現極小值（紅約 50.4°、紫約 53.8°），色序反轉且因多一次反射與色散較寬而變暗。',
        'zh-Hans': '两次内反射使视角 φ₂ = 180° + 2i − 6r 出现极小值（红约 50.4°、紫约 53.8°），色序反转且因多一次反射与色散较宽而变暗。',
      },
    },
    {
      answer: false,
      q: {
        en: 'The internal bounce inside a spherical raindrop that forms a rainbow is total internal reflection (TIR).',
        'zh-Hant': '在球形雨滴內形成彩虹的那次內反射屬於全內反射（TIR）。',
        'zh-Hans': '在球形雨滴内形成彩虹的那次内反射属于全内反射（TIR）。',
      },
      verify: {
        en: 'Try: Check the internal refraction angle r inside the raindrop against water’s critical angle θc ≈ 48.8°.',
        'zh-Hant': '試試：將雨滴內的折射角 r 與水的臨界角 θc ≈ 48.8° 作比較。',
        'zh-Hans': '试试：将雨滴内的折射角 r 与水的临界角 θc ≈ 48.8° 作对比。',
      },
      explain: {
        en: 'For light entering a sphere from air, the internal incidence angle r is always less than θc (≈ 40.4° at the primary red peak), so it undergoes partial Fresnel reflection—much light leaks out the back.',
        'zh-Hant': '光由空氣進入球形水滴後，內部入射角 r 永遠小於臨界角 θc（主虹紅光峰值處僅約 40.4°），故屬於部分菲涅爾反射，並非全內反射。',
        'zh-Hans': '光由空气进入球形水滴后，内部入射角 r 始终小于临界角 θc（主虹红光峰值处仅约 40.4°），故属于部分菲涅耳反射，并非全内反射。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Alexander’s dark band appears between roughly 42° and 50° because neither the primary nor the secondary rainbow concentrates light into that gap.',
        'zh-Hant': '亞歷山大暗帶出現於約 42° 至 50° 之間，因為主虹與副虹都不會把光線匯聚至此區間。',
        'zh-Hans': '亚历山大暗带出现在约 42° 至 50° 之间，因为主虹与副虹都不会将光线汇聚到该区间。',
      },
      verify: {
        en: 'Try: Sweep the incident angle i for both 1-reflection and 2-reflection rays and inspect the gap between φ₁ max and φ₂ min.',
        'zh-Hant': '試試：同時掃描 1 次與 2 次內反射光線的入射角 i，觀察 φ₁ 最大值與 φ₂ 最小值之間的空隙。',
        'zh-Hans': '试试：同时扫描 1 次与 2 次内反射光线的入射角 i，观察 φ₁ 最大值与 φ₂ 最小值之间的空隙。',
      },
      explain: {
        en: 'Primary rays satisfy φ₁ ≤ 42.4° and secondary rays satisfy φ₂ ≥ 50.4°, leaving no caustic-concentrated rainbow light inside 42°–50°.',
        'zh-Hant': '主虹光線只出現在 φ₁ ≤ 42.4°，副虹只出現在 φ₂ ≥ 50.4°，故 42°–50° 之間明顯缺乏匯聚光而較暗。',
        'zh-Hans': '主虹光线只出现在 φ₁ ≤ 42.4°，副虹只出现在 φ₂ ≥ 50.4°，故 42°–50° 之间明显缺乏汇聚光而较暗。',
      },
    },
  ],

  mirage: [
    {
      answer: true,
      q: {
        en: 'In an inferior mirage above a hot road, refractive index n increases with height so downward rays curve upward.',
        'zh-Hant': '在炎熱路面上方的下蜃景中，折射率 n 隨高度增加，令向下的光線向上彎曲。',
        'zh-Hans': '在炎热路面上方的下蜃景中，折射率 n 随高度增大，使向下的光线向上弯曲。',
      },
      verify: {
        en: 'Try: Select Inferior Mirage and follow a ray travelling downward toward the heated road layer.',
        'zh-Hant': '試試：選擇「下蜃景」模式，追蹤一條射向受熱路面的光線如何轉向。',
        'zh-Hans': '试试：选择“下蜃景”模式，追踪一条射向受热路面的光线如何转向。',
      },
      explain: {
        en: 'Hot air right above the asphalt is less dense (lower n) than cooler air aloft. Rays bend continuously toward higher n (upward), creating an inverted virtual image below the horizon.',
        'zh-Hant': '緊貼柏油路的熱空氣密度較低（n 較小），光線會持續彎向折射率較高（較冷）的上方空氣，於地平線下形成倒立虛像。',
        'zh-Hans': '紧贴柏油路的热空气密度较低（n 较小），光线会持续弯向折射率较高（较冷）的上方空气，在地平线下方形成倒立虚像。',
      },
    },
    {
      answer: false,
      q: {
        en: 'In a superior mirage over a cold sea with warm air aloft, light rays curve upward toward the warmer air.',
        'zh-Hant': '在下方寒冷海面、上方暖空氣的上蜃景中，光線會向上彎向較暖的空氣。',
        'zh-Hans': '在下方寒冷海面、上方暖空气的上蜃景中，光线会向上弯向较暖的空气。',
      },
      verify: {
        en: 'Try: Switch to Superior Mirage and inspect the curvature of rays leaving a distant ship.',
        'zh-Hant': '試試：切換至「上蜃景」模式，觀察來自遠方船隻的光線彎曲方向。',
        'zh-Hans': '试试：切换至“上蜃景”模式，观察来自远处船只的光线弯曲方向。',
      },
      explain: {
        en: 'Light always bends toward higher refractive index (cooler, denser air). With cold air below, n decreases with height, so rays curve downward and lift the virtual image above the horizon.',
        'zh-Hant': '光線永遠彎向折射率較高（較冷、較密）的空氣。底層較冷時 n 隨高度減少，光線會向下彎曲，將虛像抬高至地平線上方。',
        'zh-Hans': '光线始终弯向折射率较高（较冷、较密）的空气。底层较冷时 n 随高度减小，光线会向下弯曲，将虚像抬高至地平线上方。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Through horizontally stratified air where index n(y) varies smoothly with height, n(y) cos α(y) stays constant along a ray.',
        'zh-Hant': '在折射率 n(y) 隨高度平滑變化的水平分層大氣中，光線沿途保持 n(y) cos α(y) 為常數。',
        'zh-Hans': '在折射率 n(y) 随高度平滑变化的水平分层大气中，光线沿途保持 n(y) cos α(y) 为常数。',
      },
      verify: {
        en: 'Try: Trace the ray angle α(y) from horizontal across the lowest and highest layers in either mirage mode.',
        'zh-Hant': '試試：在任一蜃景模式下，對比光線於最低層與最高層的水平仰角 α(y) 及 n(y)。',
        'zh-Hans': '试试：在任一蜃景模式下，对比光线在最低层与最高层的水平仰角 α(y) 与 n(y)。',
      },
      explain: {
        en: 'Snell’s law in terms of elevation angle α = 90° − θ gives n(y) sin θ(y) = n(y) cos α(y) = const, predicting the exact ray curvature and turning height (where α = 0°).',
        'zh-Hant': '以水平仰角 α = 90° − θ 寫出斯涅爾定律即得 n(y) sin θ(y) = n(y) cos α(y) = 常數，可直接求出轉折高度（α = 0°）。',
        'zh-Hans': '用水平仰角 α = 90° − θ 改写斯涅耳定律即得 n(y) sin θ(y) = n(y) cos α(y) = 常数，可直接求出转折高度（α = 0°）。',
      },
    },
    {
      answer: false,
      q: {
        en: 'The shimmering "water puddle" seen in an inferior mirage on a sunny road is a real image projected onto the asphalt.',
        'zh-Hant': '炎熱路面上看到的「積水」下蜃景，是投影在柏油路表面上的實像。',
        'zh-Hans': '炎热路面上看到的“积水”下蜃景，是投影在柏油路表面上的实像。',
      },
      verify: {
        en: 'Try: Look at the dashed straight-line extension from the observer’s eye back beneath the hot road.',
        'zh-Hant': '試試：觀察從觀察者眼睛沿虛線向後延長至熱路面下方的像點位置。',
        'zh-Hans': '试试：观察从观察者眼睛沿虚线向后延长至热路面下方的像点位置。',
      },
      explain: {
        en: 'It is a virtual image formed by continuous refraction of sky light: the rays never actually converge on the road surface, only appearing to come from beneath it when traced straight back.',
        'zh-Hant': '那是天空光線連續折射所形成的虛像：光線並未真正匯聚於路面上，只是人眼沿直線反向回溯時看似源自路面下方。',
        'zh-Hans': '那是天空光线连续折射所形成的虚像：光线并未真正汇聚在路面上，只是人眼沿直线反向追溯时看似来自路面下方。',
      },
    },
  ],

  fishWater: [
    {
      answer: true,
      q: {
        en: 'Rays travelling upward from a submerged fish refract away from the normal upon entering air, making the fish appear shallower.',
        'zh-Hant': '由水中魚發出的光線射入空氣時會偏離法線折射，令魚看起來比實際更淺。',
        'zh-Hans': '由水中鱼发出的光线射入空气时会偏离法线折射，使鱼看起来比实际更浅。',
      },
      verify: {
        en: 'Try: Observe the refracted rays leaving the water surface and follow their dashed extensions back to the virtual image.',
        'zh-Hant': '試試：觀察離開水面的折射光線，沿其虛線反向延長線找出虛像深度。',
        'zh-Hans': '试试：观察离开水面的折射光线，沿其虚线反向延长线找出虚像深度。',
      },
      explain: {
        en: 'Because n_air < n_water, θ_air > θ_water. Tracing those more-divergent rays straight back into water places the virtual image closer to the surface than the real fish.',
        'zh-Hant': '由於 n_air < n_water，故 θ_air > θ_water；將較發散的折射光直線反向延長回水中，所得虛像位置比真魚更接近水面。',
        'zh-Hans': '由于 n_air < n_water，故 θ_air > θ_water；将更发散的折射光直线反向延长回水中，所得虚像位置比真鱼更接近水面。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Viewing a submerged fish at a steep oblique angle makes it appear deeper than d / n.',
        'zh-Hant': '以陡峭斜角觀察水中的魚，會令魚的視深大於 d / n（看起來更深）。',
        'zh-Hans': '以陡峭斜角观察水中的鱼，会使鱼的视深大于 d / n（看起来更深）。',
      },
      verify: {
        en: 'Try: Raise the air viewing angle θ_air from near 0° toward 65° and compare apparent depth d′ with d / n.',
        'zh-Hant': '試試：把空氣中的觀察角 θ_air 從接近 0° 提高至 65°，比較視深 d′ 與 d / n。',
        'zh-Hans': '试试：把空气中的观察角 θ_air 从接近 0° 提高至 65°，比较视深 d′ 与 d / n。',
      },
      explain: {
        en: 'Oblique viewing lifts the apparent depth dramatically: d′ = d cos³θ_air / (n cos³θ_water) drops well below d / n and approaches the surface as θ_air → 90°.',
        'zh-Hant': '斜視會令虛像大幅上浮：d′ = d cos³θ_air / (n cos³θ_water) 遠小於 d / n，當 θ_air → 90° 時更趨近於水面。',
        'zh-Hans': '斜视会使虚像大幅上浮：d′ = d cos³θ_air / (n cos³θ_water) 远小于 d / n，当 θ_air → 90° 时更趋近于水面。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Looking upward from underwater (n = 1.33), the entire 180° sky fits inside a bright Snell’s window of half-angle θc ≈ 48.8°.',
        'zh-Hant': '從水底（n = 1.33）向上望時，整個 180° 天空會被壓縮於半角 θc ≈ 48.8° 的明亮斯涅爾窗內。',
        'zh-Hans': '从水底（n = 1.33）向上看时，整个 180° 天空会被压缩在半角 θc ≈ 48.8° 的明亮斯涅尔窗内。',
      },
      verify: {
        en: 'Try: Switch to the fish’s upward view (Snell’s window) and sweep an underwater ray across θc ≈ 48.8°.',
        'zh-Hant': '試試：切換至魚的仰視視角（斯涅爾窗），把水下光線掃過臨界角 θc ≈ 48.8°。',
        'zh-Hans': '试试：切换至鱼的仰视视角（斯涅尔窗），把水下光线扫过临界角 θc ≈ 48.8°。',
      },
      explain: {
        en: 'Grazing sky rays (θ_air → 90°) refract to θc = arcsin(1/n) ≈ 48.8° inside water. Beyond θc, upward light undergoes total internal reflection and mirrors the underwater scene.',
        'zh-Hant': '來自地平線的空氣光線（θ_air → 90°）折射入水後正好位於 θc = arcsin(1/n) ≈ 48.8°；超過 θc 便會發生全內反射映照水下景物。',
        'zh-Hans': '来自地平线的空气光线（θ_air → 90°）折射入水后恰好位于 θc = arcsin(1/n) ≈ 48.8°；超过 θc 便会发生全内反射映照水下景物。',
      },
    },
    {
      answer: false,
      q: {
        en: 'The simple formula d′ = d / n gives the exact apparent depth of a fish at all viewing angles up to 85°.',
        'zh-Hant': '簡化公式 d′ = d / n 在直至 85° 的所有觀察角度下都能精確給出魚的視深。',
        'zh-Hans': '简化公式 d′ = d / n 在直至 85° 的所有观察角度下都能精确给出鱼的视深。',
      },
      verify: {
        en: 'Try: Compare the d′ readout against d / n at θ_air = 5° versus θ_air = 70°.',
        'zh-Hant': '試試：對比 θ_air = 5° 與 θ_air = 70° 時「視深 d′」讀數與 d / n 的差異。',
        'zh-Hans': '试试：对比 θ_air = 5° 与 θ_air = 70° 时“视深 d′”读数与 d / n 的差异。',
      },
      explain: {
        en: 'd′ = d / n holds only near normal incidence (small-angle approximation). At large oblique angles, exact refraction makes the fish look much shallower than d / n.',
        'zh-Hant': 'd′ = d / n 僅適用於近垂直俯視（小角度近似）；在大斜視角下，精確折射會令魚顯得比 d / n 淺得多。',
        'zh-Hans': 'd′ = d / n 仅适用于近垂直俯视（小角近似）；在大斜视角下，精确折射会使鱼显得比 d / n 浅得多。',
      },
    },
  ],

  eyeDefects: [
    {
      answer: false,
      q: {
        en: 'Short-sightedness (myopia) occurs when rays focus behind the retina and is corrected with a convex (converging) lens.',
        'zh-Hant': '近視發生於光線聚焦在視網膜後方，並須以凸透鏡（會聚透鏡）矯正。',
        'zh-Hans': '近视发生在光线聚焦于视网膜后方，并须用凸透镜（会聚透镜）矫正。',
      },
      verify: {
        en: 'Try: Select Myopia, check where parallel rays focus relative to the retina, and compare adding a concave vs convex lens.',
        'zh-Hant': '試試：選擇「近視」，觀察平行光線相對視網膜的聚焦位置，並比較加入凹透鏡與凸透鏡的效果。',
        'zh-Hans': '试试：选择“近视”，观察平行光线相对于视网膜的聚焦位置，并比较加入凹透镜与凸透镜的效果。',
      },
      explain: {
        en: 'In myopia, the eyeball is too long or the eye lens is too strong, so distant rays focus in front of the retina. A concave (diverging) lens with negative power (P < 0) shifts the focus back onto the retina.',
        'zh-Hant': '近視是由於眼球過長或晶狀體過強，令遠處光線聚焦於視網膜前方；須用負度數（P < 0）的凹透鏡（發散透鏡）把焦點後移至視網膜上。',
        'zh-Hans': '近视是由于眼球过长或晶状体过强，使远处光线聚焦在视网膜前方；须用负度数（P < 0）的凹透镜（发散透镜）将焦点后移到视网膜上。',
      },
    },
    {
      answer: true,
      q: {
        en: 'When viewing a near object, ciliary muscles thicken the crystalline lens to increase its optical power (P = 1/f), measured in dioptres (D = m⁻¹).',
        'zh-Hant': '觀看近物時，睫狀肌會令晶狀體變厚，從而提高其度數 P = 1/f（單位：屈光度 D = m⁻¹）。',
        'zh-Hans': '观看近物时，睫状肌会使晶状体变厚，从而增大其度数 P = 1/f（单位：屈光度 D = m⁻¹）。',
      },
      verify: {
        en: 'Try: Move an object closer to a normal eye and compare the crystalline lens curvature, focal length f, and optical power P = 1/f.',
        'zh-Hant': '試試：把物體移近正常眼睛，比較晶狀體弧度、焦距 f 與度數 P = 1/f 的變化。',
        'zh-Hans': '试试：把物体移近正常眼睛，比较晶状体曲率、焦距 f 与度数 P = 1/f 的变化。',
      },
      explain: {
        en: 'Near objects emit more divergent rays that require stronger refraction. Thickening the lens shortens its focal length f (in metres) and raises its optical power P = 1/f.',
        'zh-Hant': '近物發出的光線較發散，需要更強的折射力；晶狀體變厚會縮短焦距 f（以米計），令度數 P = 1/f 增大。',
        'zh-Hans': '近物发出的光线更发散，需要更强的折射力；晶状体变厚会缩短焦距 f（以米计），使度数 P = 1/f 增大。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Astigmatism arises from an unevenly curved cornea that forms two separate focal lines and is corrected with a cylindrical lens.',
        'zh-Hant': '散光是由於角膜弧度不均，令光線形成兩條分離的焦線，並須以柱面透鏡矯正。',
        'zh-Hans': '散光是由于角膜曲率不均，使光线形成两条分离的焦线，并须用柱面透镜矫正。',
      },
      verify: {
        en: 'Try: Switch to Astigmatism, compare the horizontal and vertical focal positions, and insert a cylindrical corrective lens.',
        'zh-Hant': '試試：切換至「散光」，比較水平與鉛直方向兩個焦點位置，並加入柱面矯正透鏡。',
        'zh-Hans': '试试：切换至“散光”，比较水平与竖直方向两个焦点位置，并加入柱面矫正透镜。',
      },
      explain: {
        en: 'Different curvatures along perpendicular meridians give different optical powers, creating two focal lines at different depths. A cylindrical lens adjusts power in only one meridian to merge both lines on the retina.',
        'zh-Hant': '互相垂直的子午線曲率不同會產生不同度數，形成深度各異的兩條焦線；柱面透鏡只調整單一方向的度數，使兩條焦線重合，並落在視網膜上。',
        'zh-Hans': '相互垂直的子午线曲率不同会产生不同度数，形成深度各异的两条焦线；柱面透镜只调整单一方向的度数，使两条焦线重合并落在视网膜上。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Presbyopia (age-related loss of accommodation) and hypermetropia are corrected with a concave (diverging) lens to push the focus further behind the retina.',
        'zh-Hant': '老花眼（隨年齡退化導致調節力下降）與遠視均須以凹透鏡（發散透鏡）矯正，把焦點進一步推向視網膜後方。',
        'zh-Hans': '老花眼（随年龄退化导致调节力下降）与远视均须用凹透镜（发散透镜）矫正，将焦点进一步推向视网膜后方。',
      },
      verify: {
        en: 'Try: Select Hypermetropia or Presbyopia and test a convex lens (P > 0) versus a concave lens (P < 0) on the retinal image.',
        'zh-Hant': '試試：選擇「遠視」或「老花眼」，比較凸透鏡（P > 0）與凹透鏡（P < 0）對視網膜成像清晰度的影響。',
        'zh-Hans': '试试：选择“远视”或“老花眼”，比较凸透镜（P > 0）与凹透镜（P < 0）对视网膜成像清晰度的影响。',
      },
      explain: {
        en: 'Both defects leave rays from near objects converging behind the retina. A convex (converging) lens (P > 0, e.g., reading glasses for presbyopia) adds converging power to pull the focus forward onto the retina.',
        'zh-Hant': '兩者都會令近物光線聚焦於視網膜後方；須使用正度數（P > 0）的凸透鏡（會聚透鏡，如老花眼鏡）增加會聚力，將焦點前移至視網膜上。',
        'zh-Hans': '两者都会使近物光线聚焦在视网膜后方；须使用正度数（P > 0）的凸透镜（会聚透镜，如老花眼镜）增加会聚力，将焦点前移到视网膜上。',
      },
    },
  ],

  thinFilm: [
    {
      answer: false,
      q: {
        en: 'A very thin soap film in air (t → 0) appears bright because the two reflected waves have almost zero optical path difference.',
        'zh-Hant': '空氣中的極薄肥皂膜（t → 0）會呈現明亮，因為兩束反射光的光程差幾乎為零。',
        'zh-Hans': '空气中的超薄肥皂膜（t → 0）会呈现明亮，因为两束反射光的光程差几乎为零。',
      },
      verify: {
        en: 'Try: Select Soap Film and drag Film Thickness t toward 0 nm, then check the reflected brightness and Net Shift.',
        'zh-Hant': '試試：選擇「肥皂膜」，將「薄膜厚度 t」拖向 0 nm，查看反射亮度與「淨相位差」。',
        'zh-Hans': '试试：选择“肥皂膜”，将“薄膜厚度 t”拖向 0 nm，查看反射亮度与“净相位差”。',
      },
      explain: {
        en: 'In air (n₁ < n₂ > n₃), only the top air→soap reflection flips by π (λ/2). As t → 0, OPD → 0, leaving that single π shift—so the waves cancel and the film looks dark.',
        'zh-Hant': '在空氣中（n₁ < n₂ > n₃），只有上表面（空氣 → 肥皂）發生 π（λ/2）相位反轉。當 t → 0 時 OPD → 0，只剩下單次 π 反轉，兩光相消令薄膜呈暗黑色。',
        'zh-Hans': '在空气中（n₁ < n₂ > n₃），只有上表面（空气 → 肥皂）发生 π（λ/2）相位反转。当 t → 0 时 OPD → 0，只剩下单次 π 反转，两光相消使薄膜呈暗黑色。',
      },
    },
    {
      answer: true,
      q: {
        en: 'For an anti-reflection MgF₂ coating on glass (n₁ < n₂ < n₃), both reflections undergo a π phase reversal, so the minimum destructive thickness at normal incidence is t = λ₀ / (4n₂).',
        'zh-Hant': '對於玻璃上的氟化鎂（MgF₂）抗反射鍍膜（n₁ < n₂ < n₃），上下兩次反射皆發生 π 相位反轉，因此正入射時相消的最小厚度為 t = λ₀ / (4n₂)。',
        'zh-Hans': '对于玻璃上的氟化镁（MgF₂）抗反射镀膜（n₁ < n₂ < n₃），上下两次反射都发生 π 相位反转，因此正入射时相消的最小厚度为 t = λ₀ / (4n₂)。',
      },
      verify: {
        en: 'Try: Select AR Coating, set t to λ/4n₂ (~100 nm for 550 nm green), and inspect the R vs λ curve.',
        'zh-Hant': '試試：選擇「抗反射鍍膜」，將 t 設為「¼ 波長膜厚」（對 550 nm 綠光約 100 nm），查看「反射率 R 對 λ」曲線。',
        'zh-Hans': '试试：选择“抗反射镀膜”，将 t 设为“¼ 波长膜厚”（对 550 nm 绿光约 100 nm），查看“反射率 R 对 λ”曲线。',
      },
      explain: {
        en: 'The two π reversals cancel to 0 net reflection shift. Adding OPD = 2n₂t = λ₀/2 at t = λ₀ / (4n₂) puts the two reflected waves half a wavelength apart for destructive cancellation.',
        'zh-Hant': '兩次 π 反轉互相抵消成淨相位差 0；當 t = λ₀ / (4n₂) 時，OPD = 2n₂t = λ₀/2，令兩束反射光相差半波長而破壞性相消。',
        'zh-Hans': '两次 π 反转互相抵消为净相位差 0；当 t = λ₀ / (4n₂) 时，OPD = 2n₂t = λ₀/2，使两束反射光相差半波长而相消。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Oil on water (n₁ = 1.00 < n₂ ≈ 1.48 > n₃ = 1.33) has only one π reflection phase shift, so it follows the same interference condition as a soap film in air.',
        'zh-Hant': '水面油膜（n₁ = 1.00 < n₂ ≈ 1.48 > n₃ = 1.33）只有一次 π 反射相位反轉，因此干涉條件與空氣中的肥皂膜相同。',
        'zh-Hans': '水面油膜（n₁ = 1.00 < n₂ ≈ 1.48 > n₃ = 1.33）只有一次 π 反射相位反转，因此干涉条件与空气中的肥皂膜相同。',
      },
      verify: {
        en: 'Try: Toggle between Soap Film and Oil / Water presets and compare the Net Shift readout at both settings.',
        'zh-Hant': '試試：在「肥皂膜」與「油膜 / 水」預設之間切換，比較兩者的「淨相位差」讀數。',
        'zh-Hans': '试试：在“肥皂膜”与“油膜 / 水”预设之间切换，比较两者的“净相位差”读数。',
      },
      explain: {
        en: 'The top air→oil boundary (n_low → n_high) shifts by π, whereas the bottom oil→water boundary (n_high → n_low) shifts by 0—giving 1 net shift, identical to a soap film in air.',
        'zh-Hant': '上表面空氣 → 油（n_low → n_high）有 π 反轉，而下表面油 → 水（n_high → n_low）相位差為 0，故淨相位差為 1 次 π，與肥皂膜相同。',
        'zh-Hans': '上表面空气 → 油（n_low → n_high）有 π 反转，而下表面油 → 水（n_high → n_low）相位差为 0，故净相位差为 1 次 π，与肥皂膜相同。',
      },
    },
    {
      answer: false,
      q: {
        en: 'When light reflects at a boundary from glass (n = 1.52) toward a lower-index medium like air (n = 1.00), the reflected wave undergoes a π (λ/2) phase reversal.',
        'zh-Hant': '當光線在由玻璃（n = 1.52）射向較低折射率介質如空氣（n = 1.00）的介面反射時，反射波會發生 π（λ/2）相位反轉。',
        'zh-Hans': '当光线在由玻璃（n = 1.52）射向较低折射率介质如空气（n = 1.00）的界面反射时，反射波会发生 π（λ/2）相位反转。',
      },
      verify: {
        en: 'Try: Compare Net Shift for Soap Film (n₂ > n₃) versus AR Coating (n₂ < n₃) with n₁ = 1.00.',
        'zh-Hant': '試試：在 n₁ = 1.00 下比較「肥皂膜」（n₂ > n₃）與「抗反射鍍膜」（n₂ < n₃）的「淨相位差」。',
        'zh-Hans': '试试：在 n₁ = 1.00 下比较“肥皂膜”（n₂ > n₃）与“抗反射镀膜”（n₂ < n₃）的“净相位差”。',
      },
      explain: {
        en: 'A π phase reversal occurs only for n_low → n_high reflection. Reflecting off a lower-index medium (n_high → n_low) produces 0 phase shift, like a wave hitting a free end.',
        'zh-Hant': '只有 n_low → n_high 反射才會產生 π 相位反轉；射向較低折射率介質（n_high → n_low）反射時相位差為 0，如同繩波遇自由端。',
        'zh-Hans': '只有 n_low → n_high 反射才会产生 π 相位反转；射向较低折射率介质（n_high → n_low）反射时相位差为 0，如同绳波遇自由端。',
      },
    },
  ],

  curvedMirrors: [
    {
      answer: false,
      q: {
        en: 'A spherical concave mirror focuses all parallel rays—including outer marginal rays far from the optical axis—to a single exact focal point F.',
        'zh-Hant': '球面凹面鏡能將所有平行光線（包括遠離主光軸的外側邊緣光線）精準匯聚至同一個焦點 F。',
        'zh-Hans': '球面凹面镜能将所有平行光线（包括远离主光轴的外侧边缘光线）精准汇聚至同一个焦点 F。',
      },
      verify: {
        en: 'Try: Select Concave (f > 0) + Spherical (Aberration), turn ON Show Wide Parallel Aberration Beam, and check Aberration Δf.',
        'zh-Hant': '試試：選擇「凹面鏡 (f > 0)」與「球面（有像差）」，開啟「顯示寬平行光像差光束」並查看「像差 Δf」。',
        'zh-Hans': '试试：选择“凹面镜 (f > 0)”与“球面（有像差）”，开启“显示宽平行光像差光束”并查看“像差 Δf”。',
      },
      explain: {
        en: 'Outer marginal rays on a spherical mirror cross the axis closer to the mirror than F (spherical aberration, Δf > 0). Only a parabolic mirror focuses every parallel ray to a single exact point F.',
        'zh-Hant': '球面鏡外側邊緣光線會在比 F 更靠近鏡面處交於主軸（球面像差，Δf > 0）；唯有拋物面鏡才能將所有平行光線精準聚於一點 F。',
        'zh-Hans': '球面镜外侧边缘光线会在比 F 更靠近镜面处交于主轴（球面像差，Δf > 0）；唯有抛物面镜才能将所有平行光线精准聚于一点 F。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Placing an object closer than one focal length (u < f) in front of a concave mirror produces an upright, magnified virtual image behind the mirror.',
        'zh-Hant': '將物體置於凹面鏡一倍焦距以內（u < f）時，會在鏡後形成正立、放大的虛像。',
        'zh-Hans': '将物体置于凹面镜一倍焦距以内（u < f）时，会在镜后形成正立、放大的虚像。',
      },
      verify: {
        en: 'Try: Choose Concave (f > 0), set |f| = 4.5 cm and Object distance u = 2.5 cm, then check v, M, and Image Type.',
        'zh-Hant': '試試：選「凹面鏡 (f > 0)」，設 |f| = 4.5 cm 及「物距 u」= 2.5 cm，查看 v、M 與「像的性質」。',
        'zh-Hans': '试试：选“凹面镜 (f > 0)”，设 |f| = 4.5 cm 及“物距 u”= 2.5 cm，查看 v、M 与“像的性质”。',
      },
      explain: {
        en: 'With u < f, reflected rays diverge on the front side and extend backward to a magnified upright virtual image behind the mirror (v < 0, M > +1)—the principle of makeup and dentist mirrors.',
        'zh-Hant': '當 u < f 時，反射光線發散，反向延長後在鏡後交會成正立放大虛像（v < 0、M > +1），即化妝鏡與牙醫鏡原理。',
        'zh-Hans': '当 u < f 时，反射光线发散，反向延长后在镜后交汇成正立放大虚像（v < 0、M > +1），即化妆镜与牙科口镜原理。',
      },
    },
    {
      answer: true,
      q: {
        en: 'For any real object in front of a convex mirror (f < 0), the image is always virtual, upright, and diminished.',
        'zh-Hant': '對於凸面鏡（f < 0）前方的任何實物，其成像永遠都是正立、縮小的虛像。',
        'zh-Hans': '对于凸面镜（f < 0）前方的任何实物，其成像永远都是正立、缩小的虚像。',
      },
      verify: {
        en: 'Try: Switch Mirror Type to Convex (f < 0) and sweep Object distance u across 1.0–22.0 cm while checking Image Type and M.',
        'zh-Hant': '試試：將「鏡面類型」切換至「凸面鏡 (f < 0)」，在 1.0–22.0 cm 掃動「物距 u」，留意「像的性質」與 M。',
        'zh-Hans': '试试：将“镜面类型”切换至“凸面镜 (f < 0)”，在 1.0–22.0 cm 拖动“物距 u”，观察“像的性质”与 M。',
      },
      explain: {
        en: 'Because f < 0 and u > 0, 1/v = 1/f − 1/u is strictly negative and |v| < |f|, trapping a diminished upright virtual image behind the mirror for a wide field of view.',
        'zh-Hant': '因 f < 0 且 u > 0，故 1/v = 1/f − 1/u 恆為負且 |v| < |f|，永遠在鏡後形成正立縮小虛像並提供廣闊視野。',
        'zh-Hans': '因 f < 0 且 u > 0，故 1/v = 1/f − 1/u 恒为负且 |v| < |f|，永远在镜后形成正立缩小虚像并提供广阔视野。',
      },
    },
    {
      answer: false,
      q: {
        en: 'A concave mirror with radius of curvature R = 10.0 cm has focal length f = 20.0 cm and forms a same-size real image at u = 40.0 cm.',
        'zh-Hant': '曲率半徑為 R = 10.0 cm 的凹面鏡焦距為 f = 20.0 cm，並於 u = 40.0 cm 處成等大實像。',
        'zh-Hans': '曲率半径为 R = 10.0 cm 的凹面镜焦距为 f = 20.0 cm，并在 u = 40.0 cm 处成等大实像。',
      },
      verify: {
        en: 'Try: Select Concave (f > 0), set |f| = 5.0 cm, read R = 2f = 10.0 cm, and check M at u = 10.0 cm.',
        'zh-Hant': '試試：選擇「凹面鏡 (f > 0)」，設 |f| = 5.0 cm，讀取 R = 2f = 10.0 cm，再檢查 u = 10.0 cm 的放大率 M。',
        'zh-Hans': '试试：选择“凹面镜 (f > 0)”，设 |f| = 5.0 cm，读取 R = 2f = 10.0 cm，再检查 u = 10.0 cm 时的放大率 M。',
      },
      explain: {
        en: 'Focal length is HALF the radius of curvature (f = R / 2 = 5.0 cm, not 2R), so the same-size real image forms at C where u = R = 2f = 10.0 cm.',
        'zh-Hant': '焦距等於曲率半徑的一半（f = R / 2 = 5.0 cm，而非 2R），因此等大實像形成於曲率中心 C（u = R = 2f = 10.0 cm）。',
        'zh-Hans': '焦距等于曲率半径的一半（f = R / 2 = 5.0 cm，而非 2R），因此等大实像形成于曲率中心 C（u = R = 2f = 10.0 cm）。',
      },
    },
  ],

  tirPrisms: [
    {
      answer: true,
      q: {
        en: 'A 45°–90°–45° glass prism in air must have refractive index n_g ≥ √2 ≈ 1.414 to reflect a normally entering beam by total internal reflection.',
        'zh-Hant': '置於空氣中的 45°–90°–45° 玻璃稜鏡，其折射率必須滿足 n_g ≥ √2 ≈ 1.414，才能令垂直入射的光束發生全內反射。',
        'zh-Hans': '置于空气中的 45°–90°–45° 玻璃棱镜，其折射率必须满足 n_g ≥ √2 ≈ 1.414，才能使垂直入射的光束发生全内反射。',
      },
      verify: {
        en: 'Try: In 90° Periscope mode, drag Prism Index n_g down past 1.41 and watch Critical θc and Reflectance.',
        'zh-Hant': '試試：在「90° 潛望鏡」模式中，將「稜鏡折射率 n_g」往下調過 1.41，觀察「臨界角 θc」與「反射率」。',
        'zh-Hans': '试试：在“90° 潜望镜”模式下，将“棱镜折射率 n_g”向下调过 1.41，观察“临界角 θc”与“反射率”。',
      },
      explain: {
        en: 'For TIR at 45° internal incidence, θc ≤ 45° requires sin 45° ≥ 1 / n_g, giving n_g ≥ 1 / sin 45° = √2 ≈ 1.414. Crown glass (n ≈ 1.52) passes easily with θc ≈ 41.1°.',
        'zh-Hant': '在 45° 內部入射角發生全內反射須滿足 θc ≤ 45°，即 n_g ≥ 1 / sin 45° = √2 ≈ 1.414；冕牌玻璃（n ≈ 1.52，θc ≈ 41.1°）輕鬆達標。',
        'zh-Hans': '在 45° 内部入射角发生全内反射须满足 θc ≤ 45°，即 n_g ≥ 1 / sin 45° = √2 ≈ 1.414；冕牌玻璃（n ≈ 1.52，θc ≈ 41.1°）轻松达标。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Tilting an incoming laser beam by 20° causes a 90° corner retroreflector to send the return beam off at 40° away from the incoming direction.',
        'zh-Hant': '將入射雷射光束傾斜 20° 時，90° 角反射器會把折返光束偏離來光方向 40°。',
        'zh-Hans': '将入射激光光束倾斜 20° 时，90° 角反射器会把折返光束偏离来光方向 40°。',
      },
      verify: {
        en: 'Try: Select Retroreflector, set Beam Tilt Angle to ±20°, and read Return Dev.',
        'zh-Hant': '試試：選擇「角反射器」，將「光束傾角」調至 ±20°，查看「回返偏角」。',
        'zh-Hans': '试试：选择“角反射器”，将“光束倾角”调至 ±20°，查看“回返偏角”。',
      },
      explain: {
        en: 'Two perpendicular reflecting faces always satisfy θ₁ + θ₂ = 90°, turning the beam through a fixed 180° (Return Dev = 0.0°) regardless of tilt angle.',
        'zh-Hant': '兩塊互相垂直的反射面恆滿足 θ₁ + θ₂ = 90°，不論入射傾角為何皆固定轉向 180°（回返偏角恆為 0.0°）。',
        'zh-Hans': '两块互相垂直的反射面恒满足 θ₁ + θ₂ = 90°，无论入射倾角为何均固定转向 180°（回返偏角恒为 0.0°）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Unlike a thick back-silvered glass mirror, a 45° TIR prism gives 100% reflection at its hypotenuse without producing offset ghost images.',
        'zh-Hant': '與厚背銀玻璃平面鏡不同，45° 全內反射稜鏡在斜面可達 100% 反射，且不會產生錯位的重影（鬼影）。',
        'zh-Hans': '与厚背银玻璃平面镜不同，45° 全内反射棱镜在斜面可达 100% 反射，且不会产生错位的重影（鬼影）。',
      },
      verify: {
        en: 'Try: Switch Optical Configuration to Ghost vs TIR and compare the spots on the left (mirror) and right (prism) screens.',
        'zh-Hant': '試試：將「光學配置」切換至「重影鏡 vs TIR」，比較左側（平面鏡）與右側（稜鏡）屏幕上的光點。',
        'zh-Hans': '试试：将“光学配置”切换至“重影镜 vs TIR”，对比左侧（平面镜）与右侧（棱镜）屏幕上的光点。',
      },
      explain: {
        en: 'A thick silvered mirror reflects ~4% off its front glass face plus multiple internal ghosts alongside the ~90% silver bounce, whereas TIR at the prism hypotenuse yields a single lossless reflected beam.',
        'zh-Hant': '厚背銀鏡除了背面約 90% 主反射外，前玻璃面亦會先反射約 4% 並形成多重重影；全內反射稜鏡則在斜面產生單一無損耗反射束。',
        'zh-Hans': '厚背银镜除了背面约 90% 主反射外，前玻璃面也会先反射约 4% 并形成多重重影；全内反射棱镜则在斜面产生单一无损耗反射束。',
      },
    },
    {
      answer: false,
      q: {
        en: 'In a 180° Porro prism used in binoculars, light enters through a short leg and undergoes only one internal reflection.',
        'zh-Hant': '雙筒望遠鏡所使用的 180° 保羅稜鏡，光線是從短直角邊進入並只經歷一次內反射。',
        'zh-Hans': '双筒望远镜所使用的 180° 保罗棱镜，光线是从短直角边进入并只经历一次内反射。',
      },
      verify: {
        en: 'Try: Select 180° Porro and trace which face the beam enters and how many 45° TIR bounces occur inside.',
        'zh-Hant': '試試：選擇「180° 保羅稜鏡」，觀察光束由哪個面垂直射入以及在稜鏡內部經歷幾次 45° 全內反射。',
        'zh-Hans': '试试：选择“180° 保罗棱镜”，观察光束从哪个面垂直射入以及在棱镜内部经历几次 45° 全内反射。',
      },
      explain: {
        en: 'In a 180° Porro prism, light enters normally through the HYPOTENUSE and reflects TWICE by TIR off the two perpendicular short legs (90° + 90° = 180°).',
        'zh-Hant': '在 180° 保羅稜鏡中，光線是垂直射入「斜面」，再在兩條互相垂直的直角邊連續發生兩次 45° 全內反射（90° + 90° = 180°）。',
        'zh-Hans': '在 180° 保罗棱镜中，光线是垂直射入“斜面”，再在两条互相垂直的直角边连续发生两次 45° 全内反射（90° + 90° = 180°）。',
      },
    },
  ],

  brewsterGlare: [
    {
      answer: true,
      q: {
        en: 'At Brewster’s angle (tan θ_B = n₂ / n₁), the reflected ray and the refracted ray meet at exactly 90° and vertical p-polarised reflection drops to 0%.',
        'zh-Hant': '當入射角等於布魯斯特角（tan θ_B = n₂ / n₁）時，反射光與折射光恰好互相垂直（90°），且 p 偏振反射率降至 0%。',
        'zh-Hans': '当入射角等于布鲁斯特角（tan θ_B = n₂ / n₁）时，反射光与折射光恰好相互垂直（90°），且 p 偏振反射率降至 0%。',
      },
      verify: {
        en: 'Try: Set Surface Index n₂ = 1.33 and Incident Sunlight Angle θ₁ = 53°, then check R_p (Vert) and the angle between reflected and refracted rays.',
        'zh-Hant': '試試：設「反射面折射率 n₂」= 1.33 及「入射陽光角 θ₁」= 53°，查看 R_p（鉛直）與反射／折射光夾角。',
        'zh-Hans': '试试：设“反射面折射率 n₂”= 1.33 及“入射阳光角 θ₁”= 53°，查看 R_p（竖直）与反射／折射光夹角。',
      },
      explain: {
        en: 'When θ_B + θ₂ = 90°, tan(θ_B + θ₂) → ∞ so Fresnel reflectance R_p = 0; oscillating p-dipoles cannot radiate along the reflected ray direction.',
        'zh-Hant': '當 θ_B + θ₂ = 90° 時，tan(θ_B + θ₂) → ∞ 令菲涅爾反射率 R_p = 0，因 p 偶極子無法沿反射方向輻射橫波。',
        'zh-Hans': '当 θ_B + θ₂ = 90° 时，tan(θ_B + θ₂) → ∞ 使菲涅耳反射率 R_p = 0，因 p 偶极子无法沿反射方向辐射横波。',
      },
    },
    {
      answer: false,
      q: {
        en: 'To block reflected glare off a flat horizontal lake or road, Polaroid sunglasses must have a horizontal transmission axis (φ = 90°).',
        'zh-Hant': '要阻隔平坦水平湖面或路面的反射眩光，偏振太陽眼鏡必須採用水平透振軸（φ = 90°）。',
        'zh-Hans': '要阻隔平坦水平湖面或路面的反射眩光，偏振太阳镜必须采用水平透振轴（φ = 90°）。',
      },
      verify: {
        en: 'Try: Turn ON Wear Polaroid Sunglasses at θ₁ = 53° and compare Glare Passed at φ = 0° (Vertical) versus φ = 90° (Horizontal).',
        'zh-Hant': '試試：在 θ₁ = 53° 下開啟「配戴偏振太陽眼鏡」，比較 φ = 0°（鉛直）與 φ = 90°（水平）時的「透過眩光」。',
        'zh-Hans': '试试：在 θ₁ = 53° 下开启“佩戴偏振太阳镜”，比较 φ = 0°（竖直）与 φ = 90°（水平）时的“透过眩光”。',
      },
      explain: {
        en: 'Glare reflected from horizontal surfaces is predominantly horizontally polarised (s-polarised), so sunglasses require a VERTICAL transmission axis (φ = 0°) to absorb it.',
        'zh-Hant': '水平表面反射的眩光主要為水平偏振（s 偏振），故太陽眼鏡必須使用「鉛直（垂直）透振軸」（φ = 0°）才能加以阻隔。',
        'zh-Hans': '水平表面反射的眩光主要为水平偏振（s 偏振），故太阳镜必须使用“竖直透振轴”（φ = 0°）才能加以阻隔。',
      },
    },
    {
      answer: false,
      q: {
        en: 'At Brewster’s angle, both the reflected ray and the refracted ray are 100% linearly polarised.',
        'zh-Hant': '在布魯斯特角下，反射光線與折射光線兩者皆為 100% 線偏振光。',
        'zh-Hans': '在布鲁斯特角下，反射光线与折射光线两者皆为 100% 线偏振光。',
      },
      verify: {
        en: 'Try: Set n₂ = 1.33 and θ₁ = 53° and check R_s (Horiz) (~8%): since ~92% of horizontal s-light still refracts alongside 100% of p-light, the refracted beam is only partially polarised.',
        'zh-Hant': '試試：設 n₂ = 1.33 與 θ₁ = 53° 並查看 R_s（水平，約 8%）：由於仍有約 92% 水平 s 光隨 100% p 光折射進入水中，折射光只是部分偏振。',
        'zh-Hans': '试试：设 n₂ = 1.33 与 θ₁ = 53° 并查看 R_s（水平，约 8%）：由于仍有约 92% 水平 s 光随 100% p 光折射进入水中，折射光只是部分偏振。',
      },
      explain: {
        en: 'Only the reflected ray is 100% polarised (pure horizontal s). The refracted ray carries all p-light plus most of the s-light, so it is always only partially polarised.',
        'zh-Hant': '只有反射光是 100% 線偏振（純水平 s 偏振）；折射光同時帶有全部 p 光與絕大部分 s 光，因此始終只是部分偏振光。',
        'zh-Hans': '只有反射光是 100% 线偏振（纯水平 s 偏振）；折射光同时带有全部 p 光与绝大部分 s 光，因此始终只是部分偏振光。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Increasing the reflecting surface refractive index n₂ (from water 1.33 to glass 1.52) shifts Brewster’s angle θ_B to a larger angle.',
        'zh-Hant': '提高反射面的折射率 n₂（由水 1.33 增至玻璃 1.52），會令布魯斯特角 θ_B 移向較大角度。',
        'zh-Hans': '提高反射面的折射率 n₂（从水 1.33 增至玻璃 1.52），会使布鲁斯特角 θ_B 移向较大角度。',
      },
      verify: {
        en: 'Try: Raise Surface Index n₂ from 1.33 to 1.52 (and 2.42) and watch Brewster θ_B and the R_p dip on the R_s & R_p vs θ₁ graph.',
        'zh-Hant': '試試：將「反射面折射率 n₂」由 1.33 調高至 1.52（及 2.42），留意「布魯斯特角 θ_B」與圖表上 R_p 谷底的右移。',
        'zh-Hans': '试试：将“反射面折射率 n₂”从 1.33 调高至 1.52（及 2.42），留意“布鲁斯特角 θ_B”与图像上 R_p 谷底的右移。',
      },
      explain: {
        en: 'Because θ_B = arctan(n₂ / n₁) increases monotonically with n₂, water gives 53.1°, crown glass gives 56.7°, and diamond (2.42) reaches 67.5°.',
        'zh-Hant': '由於 θ_B = arctan(n₂ / n₁) 隨 n₂ 單調遞增，水為 53.1°、冕牌玻璃為 56.7°、鑽石（2.42）更達 67.5°。',
        'zh-Hans': '由于 θ_B = arctan(n₂ / n₁) 随 n₂ 单调递增，水为 53.1°、冕牌玻璃为 56.7°、钻石（2.42）更达 67.5°。',
      },
    },
  ],

  rayleighResolution: [
    {
      answer: false,
      q: {
        en: 'Making a circular aperture diameter d smaller improves angular resolution by reducing the Rayleigh limit θ_R.',
        'zh-Hant': '縮小圓形孔徑直徑 d 會減小瑞利極限角 θ_R，從而提高光學解像度。',
        'zh-Hans': '缩小圆形孔径直径 d 会减小瑞利极限角 θ_R，从而提高光学分辨率。',
      },
      verify: {
        en: 'Try: Hold θ = 0.28 mrad and λ = 550 nm, then compare Rayleigh θ_R and Status at d = 1.0 mm versus d = 4.0 mm.',
        'zh-Hant': '試試：固定 θ = 0.28 mrad 與 λ = 550 nm，比較 d = 1.0 mm 與 d = 4.0 mm 時的「瑞利角 θ_R」與「狀態」。',
        'zh-Hans': '试试：固定 θ = 0.28 mrad 与 λ = 550 nm，比较 d = 1.0 mm 与 d = 4.0 mm 时的“瑞利角 θ_R”与“状态”。',
      },
      explain: {
        en: 'Because θ_R = 1.22 λ / d is inversely proportional to d, a SMALLER aperture increases diffraction and worsens resolution; a LARGER aperture shrinks θ_R and resolves closer sources.',
        'zh-Hant': '由於 θ_R = 1.22 λ / d 與孔徑 d 成反比，縮小孔徑會加劇繞射、令解像力變差；增大孔徑才會縮小 θ_R 並分辨更近的光源。',
        'zh-Hans': '由于 θ_R = 1.22 λ / d 与孔径 d 成反比，缩小孔径会加剧衍射、使分辨率变差；增大孔径才会缩小 θ_R 并分辨更近的光源。',
      },
    },
    {
      answer: true,
      q: {
        en: 'At the exact Rayleigh criterion (θ = θ_R = 1.22 λ / d), the central maximum of one Airy disk falls on the first dark ring of the other, leaving an ~26.5% central dip.',
        'zh-Hant': '在精準瑞利判據處（θ = θ_R = 1.22 λ / d），一個艾里斑的中央極大剛好落在另一個的第一暗環上，中央出現約 26.5% 的光強凹陷。',
        'zh-Hans': '在精准瑞利判据处（θ = θ_R = 1.22 λ / d），一个艾里斑的中央极大刚好落在另一个的第一暗环上，中央出现约 26.5% 的光强凹陷。',
      },
      verify: {
        en: 'Try: Set d = 2.0 mm, λ = 550 nm, and θ = 0.34 mrad (Ratio θ / θ_R ≈ 1.00×), then read Central Dip and inspect Intensity I(α).',
        'zh-Hant': '試試：設 d = 2.0 mm、λ = 550 nm 及 θ = 0.34 mrad（比值 θ / θ_R ≈ 1.00×），讀取「中央凹陷」並觀察「光強 I(α)」圖表。',
        'zh-Hans': '试试：设 d = 2.0 mm、λ = 550 nm 及 θ = 0.34 mrad（比值 θ / θ_R ≈ 1.00×），读取“中央凹陷”并观察“光强 I(α)”图像。',
      },
      explain: {
        en: 'Adding two incoherent Airy patterns spaced by θ_R produces a clear ~26.5% intensity valley at the midpoint (I_center ≈ 73.5% of peak), marking the threshold of just-resolved vision.',
        'zh-Hant': '兩個不相干艾里斑相距 θ_R 疊加時，正中央會形成約 26.5% 的清晰凹谷（I_center 約為峰值的 73.5%），即剛好可分辨的界線。',
        'zh-Hans': '两个不相干艾里斑相距 θ_R 叠加时，正中央会形成约 26.5% 的清晰凹谷（I_center 约为峰值的 73.5%），即刚好可分辨的界线。',
      },
    },
    {
      answer: false,
      q: {
        en: 'Observing binary stars in red light (680 nm) instead of blue light (440 nm) through the same aperture gives sharper angular resolution.',
        'zh-Hant': '透過同一孔徑觀測雙星時，使用紅光（680 nm）比使用藍光（440 nm）能獲得更銳利的角解像度。',
        'zh-Hans': '透过同一孔径观测双星时，使用红光（680 nm）比使用蓝光（440 nm）能获得更锐利的角分辨率。',
      },
      verify: {
        en: 'Try: Set d = 2.5 mm and θ = 0.25 mrad, then sweep Wavelength λ from 440 nm up to 680 nm while watching Status.',
        'zh-Hant': '試試：設 d = 2.5 mm 與 θ = 0.25 mrad，把「波長 λ」由 440 nm 調高至 680 nm，觀察「狀態」變化。',
        'zh-Hans': '试试：设 d = 2.5 mm 与 θ = 0.25 mrad，将“波长 λ”从 440 nm 调高至 680 nm，观察“状态”变化。',
      },
      explain: {
        en: 'Since θ_R = 1.22 λ / d scales directly with λ, shorter-wavelength blue light forms tighter Airy disks and resolves closer stars than longer-wavelength red light.',
        'zh-Hant': '因 θ_R = 1.22 λ / d 與波長 λ 成正比，波長較短的藍光繞射較弱、艾里斑較小，解像度優於長波長紅光。',
        'zh-Hans': '因 θ_R = 1.22 λ / d 与波长 λ 成正比，波长较短的蓝光衍射较弱、艾里斑较小，分辨率优于长波长红光。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Two distant car headlights separated by s can be resolved as two distinct lamps only once the car approaches within L_max = s d / (1.22 λ).',
        'zh-Hant': '相距 s 的兩盞遠方汽車頭燈，唯有當汽車駛近至距離小於 L_max = s d / (1.22 λ) 時，才能被分辨為兩盞獨立車燈。',
        'zh-Hans': '相距 s 的两盏远方汽车头灯，唯有当汽车驶近至距离小于 L_max = s d / (1.22 λ) 时，才能被分辨为两盏独立车灯。',
      },
      verify: {
        en: 'Try: Choose Car Headlights and increase Source Angular Separation θ (shorter distance L) from 0.20 mrad past θ_R.',
        'zh-Hant': '試試：選擇「汽車頭燈」，將「光源角距 θ」（代表距離 L 縮短）由 0.20 mrad 調大至超過 θ_R。',
        'zh-Hans': '试试：选择“汽车头灯”，将“光源角距 θ”（代表距离 L 缩短）从 0.20 mrad 调大至超过 θ_R。',
      },
      explain: {
        en: 'The headlights subtend angle θ ≈ s / L. Resolving them requires s / L ≥ 1.22 λ / d, which rearranges to L ≤ s d / (1.22 λ).',
        'zh-Hant': '車燈張角為 θ ≈ s / L，須滿足 s / L ≥ 1.22 λ / d 方可分辨，移項即得 L ≤ s d / (1.22 λ)。',
        'zh-Hans': '车灯张角为 θ ≈ s / L，须满足 s / L ≥ 1.22 λ / d 方可分辨，移项即得 L ≤ s d / (1.22 λ)。',
      },
    },
  ],

  colourScattering: [
    {
      answer: false,
      q: {
        en: 'Air molecules scatter red light (650 nm) more strongly than blue light (450 nm) according to Rayleigh’s law.',
        'zh-Hant': '根據瑞利散射定律，空氣分子對紅光（650 nm）的散射強度大於藍光（450 nm）。',
        'zh-Hans': '根据瑞利散射定律，空气分子对红光（650 nm）的散射强度大于蓝光（450 nm）。',
      },
      verify: {
        en: 'Try: In Rayleigh Sky & Sunset mode, inspect the Blue / Red Scat. readout and the Rayleigh vs λ graph.',
        'zh-Hant': '試試：在「瑞利藍天與日落」模式下，查看「藍／紅散射比」讀數與「瑞利散射對 λ」圖表。',
        'zh-Hans': '试试：在“瑞利蓝天与日落”模式下，查看“蓝／红散射比”读数与“瑞利散射对 λ”图像。',
      },
      explain: {
        en: 'Rayleigh scattering obeys I ∝ 1 / λ⁴, so shorter-wavelength blue light (450 nm) scatters (650/450)⁴ ≈ 4.35× more strongly than red light (650 nm), making the daytime sky blue.',
        'zh-Hant': '瑞利散射遵從 I ∝ 1 / λ⁴，故短波長藍光（450 nm）的散射強度約為紅光（650 nm）的 (650/450)⁴ ≈ 4.35 倍，這正是藍天的成因。',
        'zh-Hans': '瑞利散射遵循 I ∝ 1 / λ⁴，故短波长蓝光（450 nm）的散射强度约为红光（650 nm）的 (650/450)⁴ ≈ 4.35 倍，这正是蓝天的成因。',
      },
    },
    {
      answer: true,
      q: {
        en: 'At sunset, sunlight passes through a much longer atmospheric path so blue light is heavily scattered away, leaving predominantly red and orange light in the direct beam.',
        'zh-Hant': '日落時太陽光須穿越長得多的大氣光程，藍光沿途大部分被散射掉，使直射入眼的光以紅橙色為主。',
        'zh-Hans': '日落时太阳光须穿越长得多的大气光程，蓝光沿途大部分被散射掉，使直射入眼的光以红橙色为主。',
      },
      verify: {
        en: 'Try: Slide Atmospheric Path (Noon→Sunset) from 1.0 AM to 9.0 AM and compare T (450 nm Blue) against T (650 nm Red).',
        'zh-Hant': '試試：將「大氣光程（正午→日落）」由 1.0 AM 拉高至 9.0 AM，對比 T（450 nm 藍光）與 T（650 nm 紅光）。',
        'zh-Hans': '试试：将“大气光程（正午→日落）”从 1.0 AM 拉高至 9.0 AM，对比 T（450 nm 蓝光）与 T（650 nm 红光）。',
      },
      explain: {
        en: 'Exponential Beer–Lambert attenuation T(λ) = exp(−τ(λ) L) strips away short blue wavelengths far faster than red as path depth L grows, turning the horizon Sun fiery red.',
        'zh-Hant': '比爾—朗伯指數衰減 T(λ) = exp(−τ(λ) L) 隨光程 L 增加使短波藍光遠快於紅光衰減，令地平線太陽呈現赤紅。',
        'zh-Hans': '比尔—朗伯指数衰减 T(λ) = exp(−τ(λ) L) 随光程 L 增大使短波蓝光远快于红光衰减，使地平线太阳呈现赤红。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Under white light (R + G + B), viewing a red apple (reflects R only) through a cyan filter (passes G + B only) makes the apple appear black.',
        'zh-Hant': '在白光（R + G + B）照射下，透過青色濾色片（只透過 G + B）觀看紅蘋果（只反射 R），紅蘋果會看起來呈黑色。',
        'zh-Hans': '在白光（R + G + B）照射下，透过青色滤色片（只透过 G + B）观看红苹果（只反射 R），红苹果会看起来呈黑色。',
      },
      verify: {
        en: 'Try: Switch to RGB & Filters with all three spotlights ON, choose 3D Object Colour: Red and Colour Filter: Cyan, and check Perceived.',
        'zh-Hant': '試試：切至「RGB 與濾色片」並開啟三盞射燈，選「3D 物體顏色：紅」與「濾色片：青」，查看「視覺顏色」。',
        'zh-Hans': '试试：切至“RGB 与滤色片”并开启三盏射灯，选“3D 物体颜色：红”与“滤色片：青”，查看“视觉颜色”。',
      },
      explain: {
        en: 'Channel multiplication gives [1,1,1] ⊙ [1,0,0] ⊙ [0,1,1] = [0,0,0]: the apple reflects only red, which the cyan filter completely absorbs, leaving zero light (black).',
        'zh-Hant': '逐通道相乘得 [1,1,1] ⊙ [1,0,0] ⊙ [0,1,1] = [0,0,0]：紅蘋果只反射紅光，而青色濾色片完全阻隔紅光，故無光抵眼（呈黑色）。',
        'zh-Hans': '逐通道相乘得 [1,1,1] ⊙ [1,0,0] ⊙ [0,1,1] = [0,0,0]：红苹果只反射红光，而青色滤色片完全阻隔红光，故无光抵眼（呈黑色）。',
      },
    },
    {
      answer: false,
      q: {
        en: 'A yellow object illuminated purely by blue light (B) appears green because yellow and blue mix to make green.',
        'zh-Hant': '僅以純藍光（B）照射黃色物體時，該物體會呈現綠色，因為黃加藍會混合出綠色。',
        'zh-Hans': '仅用纯蓝光（B）照射黄色物体时，该物体会呈现绿色，因为黄加蓝会混合出绿色。',
      },
      verify: {
        en: 'Try: In RGB & Filters mode, turn ON only Blue Spotlight (B) with 3D Object Colour: Yellow and Colour Filter: None, then read Perceived.',
        'zh-Hant': '試試：在「RGB 與濾色片」模式下，只開啟「藍光射燈 (B)」，選「3D 物體顏色：黃」與「濾色片：無」，讀取「視覺顏色」。',
        'zh-Hans': '试试：在“RGB 与滤色片”模式下，只开启“蓝光射灯 (B)”，选“3D 物体颜色：黄”与“滤色片：无”，读取“视觉颜色”。',
      },
      explain: {
        en: 'A yellow object reflects only Red + Green ([1,1,0]) and absorbs Blue. Under pure blue light ([0,0,1]), [0,0,1] ⊙ [1,1,0] = [0,0,0]—it absorbs all arriving light and looks black!',
        'zh-Hant': '黃色物體只反射紅光與綠光（[1,1,0]）並吸收藍光；在純藍光（[0,0,1]）下，[0,0,1] ⊙ [1,1,0] = [0,0,0]，藍光全被吸收而呈黑色！',
        'zh-Hans': '黄色物体只反射红光与绿光（[1,1,0]）并吸收蓝光；在纯蓝光（[0,0,1]）下，[0,0,1] ⊙ [1,1,0] = [0,0,0]，蓝光全被吸收而呈黑色！',
      },
    },
  ],

  rippleTank: [
    {
      answer: false,
      q: {
        en: 'When plane water waves travel from deep water into shallow water in a ripple tank, their frequency f decreases along with their wave speed v.',
        'zh-Hant': '水波槽中的平面水波由深水區進入淺水區時，頻率 f 會隨波速 v 一起減小。',
        'zh-Hans': '水波槽中的平面水波由深水区进入浅水区时，频率 f 会随波速 v 一起减小。',
      },
      verify: {
        en: 'Try: Select Refraction (Deep→Shallow), raise Refractive Ratio n = v₁/v₂ from 1.00 to 2.20, and watch Freq f, λ₁, and λ₂.',
        'zh-Hant': '試試：選擇「折射（深→淺）」，把「折射波速比 n = v₁/v₂」由 1.00 調高至 2.20，觀察「頻率 f」、λ₁ 與 λ₂。',
        'zh-Hans': '试试：选择“折射（深→浅）”，把“折射波速比 n = v₁/v₂”从 1.00 调高至 2.20，观察“频率 f”、λ₁ 与 λ₂。',
      },
      explain: {
        en: 'Wave frequency f is set solely by the vibrating paddle and never changes across a boundary; only wave speed v and wavelength λ decrease proportionally (λ₂ = λ₁ / n).',
        'zh-Hant': '波頻率 f 完全由振動起波器決定，跨過介面時絕不改變；只有波速 v 與波長 λ 按比例減小（λ₂ = λ₁ / n）。',
        'zh-Hans': '波频率 f 完全由振动起波器决定，跨过界面时绝不改变；只有波速 v 与波长 λ 按比例减小（λ₂ = λ₁ / n）。',
      },
    },
    {
      answer: true,
      q: {
        en: 'Crossing obliquely from deep water into shallow water packs wavefronts closer together (λ₂ < λ₁) and bends the wave direction toward the normal (θ₂ < θ₁).',
        'zh-Hant': '水波斜向由深水區進入淺水區時，波前排列變密（λ₂ < λ₁），且波傳播方向會偏向法線（θ₂ < θ₁）。',
        'zh-Hans': '水波斜向由深水区进入浅水区时，波前排列变密（λ₂ < λ₁），且波传播方向会偏向法线（θ₂ < θ₁）。',
      },
      verify: {
        en: 'Try: In Refraction (Deep→Shallow) mode with n = 1.80 and Boundary / Barrier Angle = 35°, toggle Freeze Wavefronts and compare λ₁, λ₂, θ₁, and θ₂.',
        'zh-Hant': '試試：在「折射（深→淺）」模式設 n = 1.80 與「邊界／障礙角」= 35°，開啟「凍結波前」並比較 λ₁、λ₂、θ₁ 與 θ₂。',
        'zh-Hans': '试试：在“折射（深→浅）”模式设 n = 1.80 与“边界／障碍角”= 35°，开启“冻结波前”并比较 λ₁、λ₂、θ₁ 与 θ₂。',
      },
      explain: {
        en: 'Slower speed in shallow water shortens wavelength to λ₂ = λ₁ / n and pivots the wavefront so sin θ₂ = (sin θ₁) / n < sin θ₁, bending the ray toward the normal.',
        'zh-Hant': '淺水波速減慢令波長縮短至 λ₂ = λ₁ / n 並使波前偏轉，滿足 sin θ₂ = (sin θ₁) / n < sin θ₁，即射線偏向法線。',
        'zh-Hans': '浅水波速减慢使波长缩短至 λ₂ = λ₁ / n 并令波前偏转，满足 sin θ₂ = (sin θ₁) / n < sin θ₁，即射线偏向法线。',
      },
    },
    {
      answer: true,
      q: {
        en: 'In gap diffraction, narrowing the barrier gap width a toward the wavelength λ (or lowering frequency f) produces wider semicircular wave spreading.',
        'zh-Hant': '在狹縫繞射中，將障礙狹縫寬度 a 收窄至接近波長 λ（或降低頻率 f），會產生更寬闊的半圓形波展開。',
        'zh-Hans': '在狭缝衍射中，将障碍狭缝宽度 a 收窄至接近波长 λ（或降低频率 f），会产生更宽阔的半圆形波展开。',
      },
      verify: {
        en: 'Try: Switch to Gap Diffraction, lower Barrier Gap Width a toward 1.0 cm (and test lower Wave Frequency f), and read Ratio a / λ and Spread ±θ.',
        'zh-Hant': '試試：切換至「狹縫繞射」，將「障礙狹縫寬度 a」收窄至 1.0 cm（亦可降低「波頻率 f」），查看「縫寬波長比 a / λ」與「展開角 ±θ」。',
        'zh-Hans': '试试：切换至“狭缝衍射”，将“障碍狭缝宽度 a”收窄至 1.0 cm（也可降低“波频率 f”），查看“缝宽波长比 a / λ”与“展开角 ±θ”。',
      },
      explain: {
        en: 'Diffraction spreading strengthens as a / λ shrinks: either a narrower gap a or a longer wavelength λ (from lower frequency f = v / λ) yields wide Huygens circular wavelets.',
        'zh-Hant': '繞射展開程度隨 a / λ 變小而增強：收窄縫寬 a 或降低頻率 f 以增大波長 λ，皆會令惠更斯圓形子波大幅展開。',
        'zh-Hans': '衍射展开程度随 a / λ 变小而增强：收窄缝宽 a 或降低频率 f 以增大波长 λ，均会使惠更斯圆形子波大幅展开。',
      },
    },
    {
      answer: false,
      q: {
        en: 'After straight water waves reflect off a flat barrier in uniform deep water, their wavelength λ becomes shorter than the incident wavelength.',
        'zh-Hant': '在均勻深水區中，平面水波遇平面障礙物反射後，反射波的波長 λ 會比入射波長縮短。',
        'zh-Hans': '在均匀深水区中，平面水波遇平面障碍物反射后，反射波的波长 λ 会比入射波长缩短。',
      },
      verify: {
        en: 'Try: Select Reflection mode, sweep Boundary / Barrier Angle from 10° to 50°, and compare λ₁ (Deep) with λ (Reflected).',
        'zh-Hant': '試試：選擇「反射」模式，將「邊界／障礙角」由 10° 掃至 50°，比較「λ₁（深水）」與「λ（反射波）」。',
        'zh-Hans': '试试：选择“反射”模式，将“边界／障碍角”从 10° 扫至 50°，比较“λ₁（深水）”与“λ（反射波）”。',
      },
      explain: {
        en: 'Reflection in uniform water depth changes neither wave speed v nor frequency f, so the reflected wavelength stays strictly equal to λ₁ (with θ_r = θ_i).',
        'zh-Hant': '在均勻水深中反射不會改變波速 v 或頻率 f，因此反射波長與入射波長 λ₁ 完全相等（且滿足 θ_r = θ_i）。',
        'zh-Hans': '在均匀水深中反射不会改变波速 v 或频率 f，因此反射波长与入射波长 λ₁ 完全相等（且满足 θ_r = θ_i）。',
      },
    },
  ],
};
