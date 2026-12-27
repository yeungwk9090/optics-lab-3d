# Optical Hardware `.glb` Models

This directory is reserved for custom Blender `.glb` optical hardware models. Out of the box, the lab renders procedural `MeshPhysicalMaterial` fallbacks from `src/assetLoader.js` whenever a `.glb` file is missing or not yet registered.

## Coordinate & Axis Convention

- **Units:** `1 Blender meter = 1 Three.js unit = 1 cm` on the optical bench ruler (`x = -10` to `x = +10`).
- **Up Axis:** `+Y` in glTF/Three.js (Blender's `+Z` up converts automatically on glTF export with **+Y Up** enabled).
- **Bench Axis:** `+X` is the direction of laser propagation along the optical rail.
- **Rail Top Surface:** `y = 0.0` — every mount's feet/base must rest cleanly at `y = 0`.
- **Optical Axis Height:** `y = 2.6` (`OPTICAL_AXIS_Y`) — the center of every laser aperture, lens, polarizer, slit opening, and viewing screen must sit at `y = 2.6`.

## Expected Filenames & Origin Points

| Asset Key | Filename | Origin `(0, 0, 0)` | Approx. Dimensions `(X × Y × Z)` | Notes |
| --- | --- | --- | --- | --- |
| `opticalBench` | `opticalBench.glb` | Center of top rail surface | `21.2 × 1.3 × 2.4` | Top surface strictly at `y = 0`; feet extend downward to `y = -1.3`. |
| `laserSource` | `laserSource.glb` | Base center at rail top | `2.6 × 3.2 × 1.3` | Aperture points toward `+X`, beam center at `( +1.3, 2.6, 0 )`. |
| `glassBlock` | `glassBlock.glb` | Bottom center resting on platform/rail | `2.0 × 2.2 × 4.6` | Scaled dynamically along `X` by thickness `d`; transmissive glass material. |
| `convexLens` | `convexLens.glb` | Base center at rail top | `0.6 × 4.2 × 3.2` | Glass center at `(0, 2.6, 0)`, axis along `X`. |
| `concaveLens` | `concaveLens.glb` | Base center at rail top | `0.6 × 4.2 × 3.2` | Glass center at `(0, 2.6, 0)`, axis along `X`. |
| `polarizerFilter` | `polarizerFilter.glb` | Base center at rail top | `0.55 × 4.2 × 3.2` | Name the rotating inner ring node `polarizerRotor` so code rotates it around `X`. |
| `slitPlate` | `slitPlate.glb` | Base center at rail top | `0.35 × 4.2 × 3.4` | Matte dark metal baffle frame; experiments attach dynamic slit decals at `(0, 2.6, 0)`. |
| `viewingScreen` | `viewingScreen.glb` | Base center at rail top | `0.5 × 4.6 × 5.2` | Screen face normal along `-X`, centered at `(0, 2.6, 0)`. |

## Enabling a New `.glb` Model

1. Export from Blender using **Format: glTF Binary (`.glb`)**, **+Y Up** checked, **Apply Modifiers** checked, and **Materials: Export**.
2. Save the file here matching the filename above (e.g. `models/convexLens.glb`).
3. Add the asset key (e.g. `"convexLens"`) to the `"available"` array in `models/manifest.json`.
   - Even without editing `manifest.json`, calling `loadAsset(name, { forceLoad: true })` will attempt `GLTFLoader` and silently fall back to the procedural mesh on any load error.

## Recommended Blender Export Checklist

- Freeze scale (`Ctrl+A → Apply Scale`) so scale is `(1, 1, 1)`.
- Use `Principled BSDF` for materials (`Transmission Weight = 1.0`, `Roughness = 0.02`, `IOR = 1.52` for glass; `Metallic = 0.85`, `Roughness = 0.35` for dark anodized aluminum).
- Keep triangle count modest (< 15k tris per prop) for instant GitHub Pages loading.
