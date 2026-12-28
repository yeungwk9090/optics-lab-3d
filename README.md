# 3D Optics Lab — High School Physics

An interactive, static-hostable 3D High School Physics Optics Laboratory built with vanilla HTML, CSS, and Three.js ES Modules (no build step or backend required).

**Live Demo:** https://yeungwk9090.github.io/optics-lab-3d/

## Features
- **24 Interactive Experiments** grouped across **Geometric Optics (10)**, **Atmospheric & Everyday Optics (5)**, and **Wave & Physical Optics (9)**:
  - **Geometric Optics:**
    1. Rectangular Glass Block (white/monochromatic light, multiple internal reflections `T₁/T₂/T₃`, live λ/n wavefront crests)
    2. Semicircular Glass Block (Snell's Law, TIR, white dispersion, off-center alignment error simulation)
    3. Triangular Glass Prism (Cauchy dispersion, Snap to Minimum Deviation `δ_min`, Newton's 2nd recombining prism)
    4. Optical Fibre (step-index & parabolic GRIN profiles, bending loss, modal dispersion pulse race)
    5. Periscope (C/Z shapes, 3D mirror swivel, 45° TIR prisms vs ghosted mirrors, opaque obstacle wall, virtual images `I₁`/`I₂` & Observer Eye view)
    6. Two Angled Plane Mirrors (asymmetric 3D human figure with vertical rotation & direct 3D drag, parallel `θ = 0°` infinity tunnel, kaleidoscope observer view)
    7. Curved Mirrors & Spherical Aberration (concave/convex spherical vs parabolic mirrors, wide parallel beam aberration, draggable `F` object)
    8. 45° TIR Prisms & Retroreflectors (90° periscope, 180° Porro, corner-cube retroreflector, mirror ghosting vs TIR)
    9. Thin Lenses (`F` object parallel to lens, aperture brightness preview, movable frosted viewing screen with live blur, half-covered lens blocker card, direct 3D drag)
    10. Multi-Lens System (Astronomical, Galilean, Terrestrial 3-lens erecting telescope, Microscope, angular magnification `M_ang = −f₁/f₂`)
  - **Atmospheric & Everyday Optics:**
    11. Primary & Secondary Rainbow (3D Arch & Cone, Two-Droplet, Single Droplet, 360° Airplane View, Polaroid filter tangential polarisation)
    12. Mirage — Inferior & Superior (continuous thermal gradient & 5-layer discrete refraction slabs with step-by-step TIR)
    13. Apparent Depth — Fish in Water & Snell's Window (enhanced underwater visuals + Spear vs. Laser aim / Reversibility of Light)
    14. Eye Defects & Corrective Lenses (Normal, Myopia, Hypermetropia, Presbyopia, Astigmatism + Far/Near point pins & virtual spectacle image alignment)
    15. Colour Mixing & Rayleigh Scattering (Rayleigh sky & sunset `I ∝ 1/λ⁴`, additive RGB spotlights, subtractive CMY object & filters)
  - **Wave & Physical Optics:**
    16. Polarisers & Malus's Law (default 2 polarisers + optional 3rd polariser, Unpolarised/Linear/Circular sources, λ/4 Quarter-Wave Plate & photoelastic stress plastic)
    17. Brewster's Angle & Polaroid Glare (exact Fresnel `R_s`/`R_p`, 90° reflected–refracted marker, rotatable 3D Polaroid sunglasses & split Bare-Eye vs Polaroid view)
    18. Thin Film Interference (parallel oil/soap slab, vertical gravity-drained soap wedge, Newton's Rings)
    19. Ripple Tank — 2D GPU Wavefronts (refraction `v = fλ`, law of reflection, Huygens gap diffraction, freeze & wavelength calipers)
    20. Single Slit Diffraction (Rectangular slit, Circular Airy Disk, Thin Hair / Wire Babinet's Principle micrometer)
    21. Rayleigh Criterion & Optical Resolution (Car Headlights / Binary Stars, adjustable circular iris, two incoherent Airy disks & 73.5% dip criterion)
    22. Young's Double Slit (Coherent / Incoherent & White Light, adjustable surrounding medium refractive index `n` with `λ_n = λ₀/n`, draggable Screen Probe `P` & Wave Superposition inset)
    23. Multiple Slits (`N = 2–20`, draggable Screen Probe `P` & live Phasor Vector Addition Polygon)
    24. Diffraction Grating (Monochromatic, White Light, NIST Atomic Emission Lamps for H / Na / Hg / Ne, complete maxima angle table & spectrometer barcode strip)
- **Website-Wide Platform Tools:**
  - **Sidebar Quick Search** across English, Traditional Chinese, Simplified Chinese titles & formulas
  - **Bright Classroom Projector Theme** (`Dark Lab` ↔ `Projector` toggle)
  - **Shareable Classroom Deep Links** (URL hash sync + one-click `Share Link` button)
  - **Interactive Lab Graphs** with data recording, automatic **OLS Linear Regression (`y = mx + c`, `R²`)**, **Export CSV**, and **Save PNG**
  - **Direct 3D Raycast Drag Handles** on draggable objects, viewing screens, and interference probes
  - **Theory & Walkthrough Guides (24) + True/False Concept Checks (96) + Auto-Gradable Numerical Calculation Challenges (48)** (`T` / `Q` / `C` shortcuts)
  - **3D Lab Perspective & 2D Orthographic Schematic** views (`V` shortcut)
  - **Trilingual UI:** English (`EN`), Traditional Chinese (`繁體中文`), and Simplified Chinese (`简体中文`)

## Local Development
Serve with any static HTTP server:
```bash
python3 -m http.server 8000
```
Then open `http://localhost:8000/`.
