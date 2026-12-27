# 3D Optics Lab — High School Physics

An interactive, static-hostable 3D High School Physics Optics Laboratory built with vanilla HTML, CSS, and Three.js ES Modules (no build step or backend required).

## Features
- **18 Interactive Experiments** grouped across **Geometric Optics**, **Atmospheric & Everyday Optics**, and **Wave & Physical Optics**:
  - Glass Block, Semicircular Block, Triangular Glass Prism, Optical Fibre (with bending & macrobending loss), Periscope (C/Z shapes, 3D swivel & virtual images `I₁`, `I₂`), Two Angled Plane Mirrors (`N = 360°/θ − 1`), Thin Lenses (`F` object parallel to lens & aperture brightness preview), Multi-Lens System (Telescope / Microscope / Galilean / 3-lens)
  - Primary & Secondary Rainbow (3D Arch & Cone, Two-Droplet, Single Droplet), Mirage (Inferior & Superior), Apparent Depth (Fish in Water & Snell's Window), Eye Defects & Corrective Lenses (Normal, Myopia, Hypermetropia, Presbyopia, Astigmatism)
  - Polarisers & Malus's Law (Unpolarised / Linear / Circular + 3-filter paradox), Thin Film Interference, Single Slit (Rectangular & Circular Airy Disk), Young's Double Slit (Coherent / Incoherent & White Light), Multiple Slits, Diffraction Grating (complete maxima angle table)
- **3D Lab Perspective & 2D Orthographic Schematic** views (`V` shortcut)
- **Manual numeric input** for every parameter
- **Interactive Lab Graphs & Data Recording** (`G` shortcut)
- **Theory & Walkthrough Guides + 72 True/False Concept Check Questions** (`T` / `Q` shortcuts)
- **Trilingual UI:** English (`EN`), Traditional Chinese (`繁體中文`), and Simplified Chinese (`简体中文`)

## Local Development
Serve with any static HTTP server:
```bash
python3 -m http.server 8000
```
Then open `http://localhost:8000/`.
