/**
 * Structured, student-friendly physics theory guides for all 24 optical bench experiments.
 * Targeted at HKDSE / A-Level / IB Physics standard with KaTeX-ready equations.
 */

export const THEORY_GUIDES = {
  glassBlock: {
    title: 'Rectangular Glass Block',
    category: 'Geometric Optics',
    summary:
      'Demonstrates Snell’s law of refraction across parallel boundaries, lateral displacement of the emergent beam, Fresnel partial reflection, and chromatic dispersion of white light. These principles govern architectural glazing, optical flats, beam splitters, and anti-reflection camera lens coatings.',
    equations: [
      {
        label: 'Snell’s Law',
        latex: 'n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2',
        note: 'All angles are measured from the surface normal, never from the glass face.'
      },
      {
        label: 'Refractive Index & Speed',
        latex: 'n = \\frac{c}{v} = \\frac{\\lambda_0}{\\lambda}',
        note: 'Frequency stays constant across a boundary; both wave speed and wavelength change.'
      },
      {
        label: 'Lateral Displacement',
        latex: '\\Delta z = d\\,\\frac{\\sin(\\theta_1 - \\theta_2)}{\\cos\\theta_2}',
        note: 'Sideways shift between the incident ray line and the parallel emergent ray for block thickness d.'
      },
      {
        label: 'Cauchy Dispersion',
        latex: 'n(\\lambda) = A + \\frac{B}{\\lambda^2}',
        note: 'Shorter wavelengths (violet) experience a larger refractive index than longer wavelengths (red).'
      },
      {
        label: 'Fresnel Normal Reflectance',
        latex: 'R_0 = \\left(\\frac{n_1 - n_2}{n_1 + n_2}\\right)^2',
        note: 'Fraction of intensity partially reflected at normal incidence (≈ 4% per air–glass face).'
      }
    ],
    concepts: [
      'When light enters an optically denser medium (n₂ > n₁), it slows down and bends toward the normal (θ₂ < θ₁); on exiting into the same surrounding medium, it speeds back up and bends away by the exact same amount.',
      'Because the two opposite faces of a rectangular block are parallel, the angle of incidence at the exit face equals θ₂, forcing the emergent angle to equal θ₁. The emergent ray is therefore strictly parallel to the incident ray, only shifted sideways by the lateral displacement Δz.',
      'A ray hitting at normal incidence (θ₁ = 0°) continues straight through with zero deviation and zero lateral shift, yet its speed and wavelength still change inside the glass—and a small Fresnel reflection still bounces straight back.',
      'In white light, Cauchy dispersion gives each colour a slightly different refractive index n(λ). Violet bends slightly more toward the normal than red inside the block, producing separated parallel colour streaks upon emergence with the smallest spread at small angles and maximum shift at grazing incidence.',
      'Even below the critical angle, every refractive boundary splits energy between a refracted wave and a weak Fresnel-reflected wave. Increasing θ₁ sharply increases the reflectance R until light approaches grazing incidence.'
    ],
    walkthrough: [
      {
        step: 'Baseline Parallel Shift',
        instruction:
          'Set Light Source to Monochromatic, Block refractive index n₂ to 1.50, Surrounding index n₁ to 1.00, Block thickness d to 3.0 cm, and Incident angle θ₁ to 45°. Confirm the emergent ray is parallel to the incident line and note the lateral shift Δz.'
      },
      {
        step: 'Normal Incidence Check',
        instruction:
          'Drag Incident angle θ₁ down to 0°. Verify that θ₂ = 0° and Δz = 0 cm while the Fresnel Reflectance readout remains non-zero (~4%).'
      },
      {
        step: 'Linearise Snell’s Law',
        instruction:
          'Sweep Incident angle θ₁ from 10° to 75° and watch the Snell’s Law graph (sin θ₂ vs sin θ₁). The points form a straight line through the origin with slope n₁ / n₂.'
      },
      {
        step: 'Observe Thickness & Dispersion',
        instruction:
          'Switch Light Source to White Light, keep θ₁ around 65°, and increase Block thickness d from 1.0 cm to 5.0 cm. Watch the lateral Δz and violet–red spread grow proportionally with d.'
      }
    ],
    examTips: [
      'Always measure and draw θ₁ and θ₂ relative to the normal—the most common exam slip is using the angle between the ray and the glass surface (90° − θ).',
      'State clearly that frequency f does NOT change when light enters glass; only speed v and wavelength λ decrease by the factor n.',
      'In a ray-box experiment, explain why you mark widely spaced pins or crosses along each ray: greater separation reduces percentage uncertainty in the angle.',
      'For the emergent ray through a rectangular block, marking schemes expect both "parallel to the incident ray" and "laterally displaced".'
    ]
  },

  semicircularBlock: {
    title: 'Semicircular Glass Block',
    category: 'Geometric Optics',
    summary:
      'Isolates refraction and total internal reflection (TIR) at a single flat glass–air boundary by aiming the beam radially through the centre of a curved wall. This classic bench apparatus is used to determine refractive indices, verify Snell’s law, and accurately measure the critical angle θc.',
    equations: [
      {
        label: 'Snell’s Law (Flat Face)',
        latex: 'n_g \\sin\\theta_{\\text{glass}} = n_0 \\sin\\theta_{\\text{air}}',
        note: 'Applies at the centre of the flat face where the normal is vertical.'
      },
      {
        label: 'Critical Angle Condition',
        latex: '\\sin\\theta_c = \\frac{n_0}{n_g} \\quad (n_g > n_0)',
        note: 'Occurs when light travels from denser to less dense medium and the refracted ray grazes the surface (θ₂ = 90°).'
      },
      {
        label: 'Linear Snell Graph',
        latex: '\\sin\\theta_{\\text{air}} = \\left(\\frac{n_g}{n_0}\\right) \\sin\\theta_{\\text{glass}}',
        note: 'A plot of sin θ_air (y-axis) against sin θ_glass (x-axis) yields a straight line through (0, 0) with slope n_g / n_0.'
      }
    ],
    concepts: [
      'Every radius of a circle meets the circumference at 90°. When a ray is aimed precisely at the flat-face centre, it strikes the curved glass wall along the normal (θ = 0°) and passes straight through with 0° deviation—no bending occurs at the curved boundary.',
      'Because the curved wall introduces no extra refraction, you can read the internal glass angle directly on a circular protractor and study a single flat interface cleanly in either direction.',
      'Total internal reflection (TIR) has two strict requirements: (1) light must travel from an optically denser medium toward a less dense medium (n_g > n_0), and (2) the angle of incidence must exceed the critical angle (θ₁ > θc).',
      'As θ₁ approaches θc from below, the refracted ray swings closer to 90° along the flat face while the weak partial reflection grows brighter. The instant θ₁ exceeds θc, refraction ceases completely and 100% of the energy reflects internally with θ_r = θ₁.',
      'In white light near the critical angle, violet reaches its smaller θc first because n_violet > n_red. Violet undergoes TIR while red still escapes, giving a striking reddish-orange refracted beam and a bluish-tinted reflected ray.'
    ],
    walkthrough: [
      {
        step: 'Set Up Curved → Flat (TIR)',
        instruction:
          'Select Beam Direction: Curved → Flat (TIR), Block index n_g = 1.50, and Surrounding index n₀ = 1.00. Notice the predicted critical angle θc ≈ 41.8°.'
      },
      {
        step: 'Hunt for the Critical Angle',
        instruction:
          'Slowly raise Incident angle θ₁ from 35° to 45° in 1° steps. Watch the refracted ray bend down to skim the flat edge at ~42°, then abruptly vanish into a full 100% internal reflection.'
      },
      {
        step: 'Plot sin θ_air vs sin θ_glass',
        instruction:
          'Click + Point on the graph across several angles between 10° and 40° (or switch to Flat → Curved (Refract) and sweep up to 80°). Confirm a straight line through the origin whose slope equals n_g ≈ 1.50.'
      },
      {
        step: 'Chromatic Critical Separation',
        instruction:
          'Switch Light Source to White Light in Curved → Flat (TIR) mode and set θ₁ near 41°–42°. Observe violet reflecting internally before red.'
      }
    ],
    examTips: [
      'If asked "why use a semicircular block instead of a rectangular one to measure θc?", state: "A ray aimed at the centre meets the curved surface normally (along the radius), so it enters/exits without bending and only refracts at the flat face."',
      'Never forget BOTH conditions for TIR in a 2-mark question: denser → less dense medium AND θ₁ > θc.',
      'Above θc, reflectance is strictly 100%—do not describe a "very faint refracted ray" in glass–air TIR diagrams.',
      'When determining n from a straight-line graph, read carefully which axis holds sin θ_air and which holds sin θ_glass: slope = n only for sin θ_air vs sin θ_glass, otherwise slope = 1/n.'
    ]
  },

  triangularPrism: {
    title: 'Triangular Glass Prism',
    category: 'Geometric Optics',
    summary:
      'Shows how two non-parallel refracting faces bend light permanently by a deviation angle δ and fan white light into a continuous spectrum. Prisms are the heart of spectrometers, binoculars (Porro/roof prisms), and the physics behind atmospheric rainbows.',
    equations: [
      {
        label: 'Prism Geometry',
        latex: 'r_1 + r_2 = A',
        note: 'The two internal refraction angles sum to the prism apex angle A.'
      },
      {
        label: 'Total Deviation Angle',
        latex: '\\delta = i_1 + i_2 - A',
        note: 'Net angular turn between the original incident ray direction and the emergent ray.'
      },
      {
        label: 'Minimum Deviation',
        latex: 'r_1 = r_2 = \\frac{A}{2}, \\quad i_1 = i_2 = \\frac{A + \\delta_{\\min}}{2}',
        note: 'Symmetrical passage through the prism produces the smallest possible deviation δ_min.'
      },
      {
        label: 'Refractive Index from δ_min',
        latex: 'n = \\frac{\\sin\\!\\left(\\frac{A + \\delta_{\\min}}{2}\\right)}{\\sin\\!\\left(\\frac{A}{2}\\right)}',
        note: 'Assumes the prism is surrounded by air (n₀ ≈ 1.00); used in spectrometer lab calibrations.'
      }
    ],
    concepts: [
      'Unlike a rectangular block, a prism’s two faces tilt toward each other at apex angle A. The second refraction bends the ray further toward the base instead of undoing the first bend, leaving a permanent deviation δ.',
      'Deviation δ decreases as i₁ increases until it hits a unique minimum δ_min, then climbs back up. At δ_min the ray passes symmetrically through the prism, travelling parallel to the base of an isosceles prism (r₁ = r₂ = A/2 and i₁ = i₂).',
      'If i₁ becomes too small (or A / n_g too large), the internal angle r₂ = A − r₁ exceeds the critical angle θc at the exit face. The beam then undergoes total internal reflection inside the prism and fails to emerge from the far face.',
      'White light splits into a spectrum because Cauchy dispersion makes n_violet > n_red. Violet refracts more sharply toward the normal on entry AND further away from the normal on exit, so the two bends reinforce each other.',
      'Rainbows form by the exact same dispersion inside spherical raindrops, combined with one internal reflection (primary bow: red on top at ~42°, violet inside at ~40°).'
    ],
    walkthrough: [
      {
        step: 'Classic White-Light Dispersion',
        instruction:
          'Start in Light Source: White Light with Apex angle A = 60°, Prism index n_g = 1.50, and Surrounding index n₀ = 1.00. Confirm red sits at the top (least deviated) and violet at the bottom (most deviated).'
      },
      {
        step: 'Locate Minimum Deviation δ_min',
        instruction:
          'Switch to Monochromatic, set Wavelength λ = 588 nm, and drag Incident angle i₁ slowly from 25° to 75°. Watch the Deviation δ vs i₁ curve reach its minimum near i₁ ≈ 48.6°, where i₁ = i₂.'
      },
      {
        step: 'Trigger Internal TIR',
        instruction:
          'Increase Apex angle A to 75° or Prism index n_g to 1.80, then lower Incident angle i₁. Watch r₂ exceed θc so the beam traps inside the prism via TIR.'
      },
      {
        step: 'Compare Dispersion Spread',
        instruction:
          'Return to White Light with A = 60° and compare n_g = 1.35 against n_g = 2.00. Higher refractive index increases both δ and the angular spread between red and violet.'
      }
    ],
    examTips: [
      'Remember the spectrum order through a prism: "Red bends least, Violet bends most" (R-O-Y-G-B-I-V moving toward the base).',
      'Do NOT confuse prism dispersion with diffraction grating dispersion! In a prism, violet deviates MOST; in a grating (d sin θ = mλ), red deviates MOST.',
      'Be able to state why δ_min corresponds to a symmetric path: by reversibility of light, if i₁ ≠ i₂ produced the unique minimum, swapping incident and emergent rays would give a second angle with the same minimum.',
      'When calculating n from δ_min, verify your calculator is in degree mode and check that n > 1.'
    ]
  },

  opticalFibre: {
    title: 'Optical Fibre & TIR',
    category: 'Geometric Optics',
    summary:
      'Explains how step-index optical fibres trap light along flexible glass strands using repeated total internal reflection at the core–cladding boundary. Optical fibres form the backbone of global internet cables, medical endoscopes, and high-speed data centres.',
    equations: [
      {
        label: 'Core–Cladding Critical Angle',
        latex: '\\sin\\theta_c = \\frac{n_{\\text{clad}}}{n_{\\text{core}}}',
        note: 'Requires n_core > n_clad so light inside the core reflects completely at the wall.'
      },
      {
        label: 'Numerical Aperture (NA)',
        latex: '\\text{NA} = n_0 \\sin\\theta_{\\max} = \\sqrt{n_{\\text{core}}^2 - n_{\\text{clad}}^2}',
        note: 'Measures the light-gathering ability of the fibre; larger NA gives a wider acceptance cone.'
      },
      {
        label: 'Acceptance Angle',
        latex: '\\theta_{\\max} = \\arcsin\\!\\left(\\frac{\\sqrt{n_{\\text{core}}^2 - n_{\\text{clad}}^2}}{n_0}\\right)',
        note: 'Maximum external launch angle θ₀ (from the fibre axis) that still undergoes TIR inside.'
      },
      {
        label: 'Wall Incidence Angle',
        latex: '\\phi_{\\text{wall}} = 90^\\circ - \\theta_{\\text{core}}',
        note: 'Since the wall normal is perpendicular to the fibre axis, smaller launch angles produce larger (safer) wall incidence angles.'
      }
    ],
    concepts: [
      'A step-index fibre consists of a higher-index core (n_core) surrounded by a lower-index cladding (n_clad). Rays entering within the acceptance cone refract into the core at a shallow enough angle that φ_wall > θc, bouncing losslessly down the core by TIR.',
      'The cladding is essential: it protects the core from scratches, dust, or adjacent fibres touching it. Without cladding, contacting dirt or another fibre (similar refractive index) would destroy TIR and leak light out immediately.',
      'Launch angles larger than θ_max refract too steeply into the core, dropping φ_wall below θc. Those leaky rays penetrate into the cladding and escape rapidly instead of guiding.',
      'Macrobending loss occurs when a real fibre is bent too tightly: the curved outer wall tilts toward the travelling ray, reducing the local wall incidence angle φ_wall until it drops below θc and light leaks out at the bend.',
      'Different wavelengths experience slightly different n_core (chromatic/material dispersion), and steep vs shallow rays travel different total path lengths (modal dispersion). Over kilometres, both effects broaden digital light pulses and limit bandwidth.'
    ],
    walkthrough: [
      {
        step: 'Check the Acceptance Cone',
        instruction:
          'Set Source to Monochromatic, Core index n_core = 1.50, Cladding index n_clad = 1.40, and External medium n₀ = 1.00. Note the calculated NA and Acceptance θ_max, then sweep Launch angle θ₀ from 0° past θ_max to watch the guided ray suddenly leak into the cladding.'
      },
      {
        step: 'Verify Wall Angle Relation',
        instruction:
          'Hold θ₀ just below θ_max and then just above it. Watch the Wall Angle readout cross the Critical θc threshold as TIR switches off.'
      },
      {
        step: 'Effect of Core–Cladding Contrast',
        instruction:
          'Raise Cladding index n_clad from 1.25 toward 1.48 while keeping n_core = 1.50. Notice NA shrinks and θ_max narrows dramatically—demonstrating why real telecom fibres (small index difference) have small acceptance cones.'
      },
      {
        step: 'White-Light Dispersion in Core',
        instruction:
          'Switch Light Source to White Light, increase Launch angle θ₀ near θ_max, and reduce Visual core diameter to 1.0 cm. After multiple bounces, see different wavelengths separate slightly because n_core(λ) varies with colour.'
      }
    ],
    examTips: [
      'A fibre ray makes angle θ_core with the axis, so its angle of incidence on the core–cladding wall is 90° − θ_core (NOT θ_core).',
      'Always state two reasons for adding a cladding: (1) ensures a clean, predictable refractive index boundary lower than the core for TIR, and (2) protects the core surface from scratches/dirt and prevents optical crosstalk between bundled fibres.',
      'Explain macrobending loss in one crisp sentence: "Tight bending reduces the angle of incidence at the outer core–cladding boundary to below the critical angle, so light escapes instead of undergoing TIR."',
      'State advantages of optical fibres over copper cables: much higher bandwidth/data rate, far lower signal attenuation over distance, immunity to electromagnetic interference, and lighter weight.'
    ]
  },

  periscope: {
    title: 'Periscope (Double Reflection)',
    category: 'Geometric Optics',
    summary:
      'Uses two parallel plane mirrors inclined at 45° to shift a viewer’s line of sight vertically over obstacles while preserving an upright, non-laterally-inverted image. Found in submarines, armoured vehicles, trench viewers, and optical alignment rigs.',
    equations: [
      {
        label: 'Law of Reflection',
        latex: '\\theta_i = \\theta_r',
        note: 'The incident ray, reflected ray, and surface normal all lie in the same plane.'
      },
      {
        label: 'Single Mirror Deviation',
        latex: '\\delta_1 = 180^\\circ - 2\\theta_i',
        note: 'A 45° mirror (θ_i = 45°) turns a ray by exactly 90°.'
      },
      {
        label: 'Total Deviation (Two Mirrors)',
        latex: '\\delta_{\\text{net}} = 2(\\theta_1 - \\theta_2)',
        note: 'Net angular deviation between incoming and outgoing rays when mirror tilts are θ₁ and θ₂ (0° when parallel).'
      },
      {
        label: 'Mirror Rotation Rule',
        latex: '\\Delta\\delta = 2\\,\\Delta\\theta_m',
        note: 'Rotating a single mirror by Δθ_m swings the reflected ray through twice that angle.'
      }
    ],
    concepts: [
      'A single plane mirror creates a virtual, upright, same-size image that is laterally inverted (left and right swapped). In a periscope, the second parallel mirror reflects that image a second time.',
      'The double reflection cancels out the lateral inversion: two flips restore left to left and right to right, so the observer sees an upright, true-orientation virtual image shifted to eye level.',
      'If the top and bottom mirrors are strictly parallel (θ₁ = θ₂ = 45°), the outgoing ray emerges parallel to the incoming ray (δ_net = 0°) regardless of the vertical spacing between the mirrors.',
      'Tilting either mirror breaks parallelism by (θ₁ − θ₂), deviating the emergent beam by twice the tilt mismatch, 2(θ₁ − θ₂). That same doubling property explains why tiny mirror vibrations make binoculars or telescopes jitter.',
      'High-precision optical periscopes (like those in binoculars or submarines) often replace plane mirrors with 45°–45°–90° right-angle glass prisms using TIR, eliminating ghost reflections and tarnishable metallic coatings.'
    ],
    walkthrough: [
      {
        step: 'Standard 45°–45° Parallel Setup',
        instruction:
          'Set both top and bottom mirrors to 45° facing each other. Trace two rays (top and bottom of the object) through both reflections and verify the emergent rays are parallel to the incoming rays and produce an upright, non-inverted image.'
      },
      {
        step: 'Tilt One Mirror to Test Deviation',
        instruction:
          'Keep the top mirror at 45° and tilt the bottom mirror by 5° (to 50° or 40°). Observe the emergent beam deflect by 10°, confirming δ_net = 2(θ₁ − θ₂).'
      },
      {
        step: 'Check Image Orientation',
        instruction:
          'Follow the top ray (head of the arrow) and bottom ray (tail) independently from object to eye. Notice the top ray stays on top after both bounces—confirming no upside-down inversion.'
      },
      {
        step: 'Compare Spacing vs Image Size',
        instruction:
          'Increase the vertical separation between the two mirrors (if adjustable) and confirm the emergent rays remain parallel and the image stays same-sized (though field of view narrows with tube length).'
      }
    ],
    examTips: [
      'When asked to state the properties of the final image in a simple mirror periscope, write: "virtual, upright, same size, and NOT laterally inverted (double inversion cancels)."',
      'Always include small directional arrows on every ray segment AND a faint dashed normal perpendicular to each mirror surface in exam ray diagrams.',
      'If asked why prisms are preferred over glass-backed plane mirrors in quality periscopes: TIR gives ~100% reflection with no faint double ("ghost") image from the front glass surface and no silvering to tarnish.',
      'For any mirror-rotation numerical problem, remember the reflected ray turns by 2θ when the mirror rotates by θ.'
    ]
  },

  angledMirrors: {
    title: 'Two Angled Plane Mirrors',
    category: 'Geometric Optics',
    summary:
      'Explores multiple virtual images formed when two plane mirrors meet at an angle θ along a shared hinge. Using the method of images, every real object and virtual image lies on a single circle centred at the hinge, alternating between laterally inverted (odd bounces) and unflipped (even bounces)—the principle behind kaleidoscopes, corner retroreflectors, and optical beam-steering cavities.',
    equations: [
      {
        label: 'Image Count (Even 360°/θ or Symmetric)',
        latex: 'N = \\frac{360^\\circ}{\\theta} - 1',
        note: 'Exact whenever 360°/θ is even, or when 360°/θ is odd and the object sits on the angle bisector (symmetric case).'
      },
      {
        label: 'Odd 360°/θ (Asymmetric Object)',
        latex: 'N = \\frac{360^\\circ}{\\theta}',
        note: 'When 360°/θ is odd and the object moves off the bisector, the final pair of images no longer coincide behind the mirrors.'
      },
      {
        label: 'Image Circle (Hinge-Centred)',
        latex: 'r_k = r_{\\text{obj}} = \\text{const}',
        note: 'Every reflection preserves distance from the mirror hinge, placing the object and all virtual images on one circle.'
      },
      {
        label: 'Parity After k Reflections',
        latex: 'P_k = (-1)^k',
        note: 'Odd k gives a laterally inverted (mirrored) image (−1); even k cancels the flips to give an unflipped image (+1).'
      },
      {
        label: 'Two-Bounce Ray Rotation',
        latex: '\\Delta\\psi = 2\\theta',
        note: 'A ray bouncing once off each mirror rotates by 2θ regardless of entry angle (at θ = 90°, it returns 180° backwards).'
      }
    ],
    concepts: [
      'Using the method of images, reflect the object across Mirror 1 to form image I₁, and across Mirror 2 to form image I₂. Each image then acts as a virtual object for the opposite mirror (creating chains 1→2→1… and 2→1→2…) until an image lands in the "dead zone" behind BOTH mirrors and can no longer reflect.',
      'Because every plane-mirror reflection preserves perpendicular distance—and the hinge line lies directly inside both mirror planes—the distance from the hinge stays strictly invariant (r_k = r_obj = const). All real objects and virtual images therefore lie cleanly on a circle centred at the mirror hinge.',
      'When 360°/θ is an even integer (e.g. 90°→3, 60°→5, 45°→7, 30°→11), the final images from the two mirror chains coincide behind the mirrors for every object position, yielding N = 360°/θ − 1.',
      'When 360°/θ is an odd integer (e.g. 72° or 120°), placing the object symmetrically on the angle bisector merges the final images (or lands them on the mirror extensions) to give N = 360°/θ − 1. Shifting the object asymmetrically off the bisector separates them into distinct positions, producing N = 360°/θ images.',
      'Every single reflection reverses handedness once: odd numbers of reflections (1, 3, 5…) produce laterally inverted (mirrored) images, while even numbers of reflections (2, 4, 6…) cancel out the flips and restore an unflipped orientation.',
      'To draw or locate the true multi-bounce ray path from an object to an observer’s eye for a specific virtual image, use back-tracing: draw a straight dashed line from the eye to the chosen virtual image. Where it crosses the last mirror in the chain is the final bounce point; connect that point straight to the preceding image in the chain, repeating back to the real object.'
    ],
    walkthrough: [
      {
        step: 'Check Classic Exact Divisors',
        instruction:
          'Turn on Show Image Circle (r = const) and test Angle Between Mirrors θ = 90°, 60°, 45°, and 30°. Verify all images sit on the circle around the hinge and Images N matches 360°/θ − 1 (3, 5, 7, and 11).'
      },
      {
        step: 'Test Odd 360°/θ: Symmetric vs Asymmetric',
        instruction:
          'Set Angle Between Mirrors θ = 72° (360°/72° = 5, odd) with Object Position Ratio = 0.50 (on the bisector) and confirm Images N = 4. Drag Object Position Ratio off-center (e.g. 0.25) and watch Images N jump to 5 as the final pair separates.'
      },
      {
        step: 'Verify Odd/Even Parity Alternation',
        instruction:
          'Keep θ = 90° and step Trace Rays to Image # through all 3 images. Check the Chain and Parity readouts: single-bounce images (1 and 2) are Inverted, while the double-bounce image (1→2 or 2→1) is Unflipped.'
      },
      {
        step: 'Back-Trace a Multi-Bounce Ray Path',
        instruction:
          'Enable Show Ray Diagram and pick a multi-bounce image (e.g. chain 1→2 or 2→1→2 at θ = 60°). Follow the straight dashed line from the observer eye to the chosen virtual image to see how each intersection locates the real bounce point on the mirrors.'
      }
    ],
    examTips: [
      'Before applying N = 360°/θ − 1 in an exam, ALWAYS check whether 360°/θ is even or odd! If odd, check whether the question says the object lies on the angle bisector (N = 360°/θ − 1) or asymmetrically off the bisector (N = 360°/θ).',
      'Always state why all images lie on a circle: each plane-mirror image is equidistant from the mirror surface, so its distance to the shared hinge remains constant (r = const).',
      'Remember the parity rule: odd number of bounces → laterally inverted (mirror-flipped); even number of bounces → unflipped (true orientation, just like a 90° corner image or a periscope).',
      'To construct an exact two-bounce ray diagram cleanly, work BACKWARD from the eye: draw a straight line from the eye to I₁₂, mark where it cuts the second mirror (bounce 2), then aim from bounce 2 toward I₁ to mark bounce 1 on the first mirror, and finally join bounce 1 back to the real object.'
    ]
  },

  thinLenses: {
    title: 'Thin Lenses',
    category: 'Geometric Optics',
    summary:
      'Models image formation by converging (convex) and diverging (concave) thin lenses using principal rays and the thin-lens equation. Thin-lens optics underpins cameras, eyeglasses, magnifying glasses, and projectors.',
    equations: [
      {
        label: 'Thin Lens Equation',
        latex: '\\frac{1}{f} = \\frac{1}{u} + \\frac{1}{v}',
        note: 'Real-is-positive convention: f > 0 convex, f < 0 concave; v > 0 real image, v < 0 virtual image.'
      },
      {
        label: 'Linear Magnification',
        latex: 'm = -\\frac{v}{u} = \\frac{h_i}{h_o}',
        note: 'Negative m indicates an inverted image (real); positive m indicates an upright image (virtual).'
      },
      {
        label: 'Lens Power',
        latex: 'P = \\frac{1}{f}',
        note: 'Measured in dioptres (D = m⁻¹) when focal length f is in metres.'
      },
      {
        label: 'Linear Verification Form',
        latex: '\\frac{1}{v} = -\\frac{1}{u} + \\frac{1}{f}',
        note: 'Plotting 1/v against 1/u gives a straight line of slope −1 with both intercepts equal to 1/f.'
      }
    ],
    concepts: [
      'In the real-is-positive sign convention, real object distances (u > 0) and real image distances (v > 0) are positive, while virtual images behind the object side have v < 0. A convex lens has f > 0; a concave lens always has f < 0 and can only form a virtual, upright, diminished image for a real object.',
      'For a convex lens, the object region determines the image: u > 2f gives real, inverted, diminished; u = 2f gives real, inverted, same-size (v = 2f); f < u < 2f gives real, inverted, magnified; u < f gives virtual, upright, magnified (magnifying glass).',
      'Viewing the object letter "F" on a plane perpendicular to the optical axis reveals true 180° rotation for real images: not only is top flipped to bottom, left is also flipped to right (a real image is rotated by 180° about the optical axis).',
      'Stopping down (partially covering) the lens aperture does NOT cut off half of the image! Every point on the object radiates rays across the entire lens surface, so remaining open rays still reconstruct the complete image—only with reduced brightness proportional to the open area.',
      'At u = f for a convex lens, refracted rays emerge parallel and never converge (v → ∞). Plotting 1/v vs 1/u cleanly verifies the thin lens law with slope −1 and x-/y-intercepts equal to 1/f.'
    ],
    walkthrough: [
      {
        step: 'Sweep All Convex Image Regimes',
        instruction:
          'Select Lens Type: Convex (f > 0) and Focal length |f| = 5.0 cm. Move Object distance u through 15.0 cm (diminished real), 10.0 cm (2f same-size real), 7.5 cm (magnified real), and 3.0 cm (magnified virtual).'
      },
      {
        step: 'Check the Aperture Myth',
        instruction:
          'Return to u = 12.0 cm (real image on the screen) and lower Lens Aperture from 100% down to 25%. Confirm the entire inverted "F" stays intact while the Brightness readout drops sharply.'
      },
      {
        step: 'Test a Concave Lens',
        instruction:
          'Switch Lens Type to Concave (f < 0) and drag Object distance u across its full range (1–25 cm). Verify the image is always virtual, upright, diminished, and located between the lens and its focal point.'
      },
      {
        step: 'Verify 1/v vs 1/u Linearity',
        instruction:
          'Return to Convex (f > 0) with |f| = 5.0 cm and watch the 1/v vs 1/u graph. Note the straight line with slope −1 crossing both axes at 1/f = 0.20 cm⁻¹.'
      }
    ],
    examTips: [
      'Classic 2-mark exam trap: "If the top half of a convex lens is covered by black card, what happens to the real image?" Answer: The FULL image is still formed, because light from every point of the object still passes through the bottom half—it only becomes DIMMER.',
      'In a ray diagram, draw all three standard rays when possible: (1) parallel → through F, (2) through optical centre → undeviated, (3) through F → parallel. Use solid lines for real rays and dashed lines for virtual back-extensions.',
      'A real image can be captured on a screen; a virtual image cannot be projected onto a screen and can only be viewed by looking through the lens.',
      'Always double-check whether your answer asks for magnification |m| or signed magnification, and clearly state the image’s three properties: nature (real/virtual), orientation (upright/inverted), and size (magnified/same/diminished).'
    ]
  },

  multiLens: {
    title: 'Multi-Lens Optical Systems',
    category: 'Geometric Optics',
    summary:
      'Extends thin-lens optics to two or more coaxial lenses where the image of one lens acts as the object for the next. Multi-lens trains power astronomical telescopes, compound microscopes, camera zoom lenses, and binoculars.',
    equations: [
      {
        label: 'Successive Lens Formula',
        latex: 'u_2 = d - v_1, \\qquad \\frac{1}{f_2} = \\frac{1}{u_2} + \\frac{1}{v_2}',
        note: 'If the first image falls past the second lens (v₁ > d), u₂ is negative—a virtual object.'
      },
      {
        label: 'Total Magnification',
        latex: 'M = M_1 M_2 \\cdots M_k = \\left(-\\frac{v_1}{u_1}\\right)\\left(-\\frac{v_2}{u_2}\\right)\\cdots',
        note: 'Overall sign predicts final orientation: positive = upright, negative = inverted.'
      },
      {
        label: 'Two-Lens Effective Focal Length',
        latex: '\\frac{1}{f_{\\text{eff}}} = \\frac{1}{f_1} + \\frac{1}{f_2} - \\frac{d}{f_1 f_2}',
        note: 'Valid when lens separation d is known; when d = 0 (thin lenses in contact), powers simply add.'
      },
      {
        label: 'Astronomical Telescope (Normal Adjustment)',
        latex: 'd = f_o + f_e, \\qquad M_{\\text{ang}} = \\frac{f_o}{f_e}',
        note: 'Objective and eyepiece focal points coincide so a distant star produces a final image at infinity.'
      }
    ],
    concepts: [
      'Analyse any compound lens train step by step: locate the first image I₁ using lens 1 alone, compute its signed distance u₂ = d − v₁ from lens 2, and treat I₁ as the object for lens 2.',
      'A virtual object occurs when light heading toward I₁ is intercepted by lens 2 before it can converge (v₁ > d). In that case u₂ < 0, and the rays are already converging as they enter lens 2.',
      'Total linear magnification is the product M = M₁M₂(M₃…). Two inversions cancel (M₁ < 0 and M₂ < 0 give M > 0, upright), whereas a single real inversion paired with a virtual magnifier stays inverted.',
      'In a compound microscope, a short-focal-length objective forms a magnified real intermediate image just inside the eyepiece’s focal point; the eyepiece then acts as a magnifying glass to create a hugely magnified, inverted virtual final image.',
      'In a refracting astronomical telescope in normal adjustment (image at infinity for relaxed viewing), the lens separation equals the sum of focal lengths d = f_o + f_e, and the angular magnification is simply f_o / f_e.'
    ],
    walkthrough: [
      {
        step: 'Step Through Two-Lens Imaging',
        instruction:
          'Configure two convex lenses separated by d > f₁ + f₂ with an object outside f₁. Trace how lens 1 creates an inverted real intermediate image I₁, which lens 2 then magnifies into an inverted virtual final image (compound microscope arrangement).'
      },
      {
        step: 'Create a Virtual Object (u₂ < 0)',
        instruction:
          'Move lens 2 closer to lens 1 until the separation d is smaller than v₁. Observe that I₁ lies behind lens 2 (u₂ < 0), yet lens 2 converges those incoming rays even sooner to form a real image.'
      },
      {
        step: 'Check Astronomical Telescope Condition',
        instruction:
          'Set a long-focal-length objective (f₁) and short eyepiece (f₂), then adjust separation to d = f₁ + f₂ with a distant object. Verify the emergent rays exit parallel (final image at infinity) with angular magnification f₁ / f₂.'
      },
      {
        step: 'Verify Total Magnification Product',
        instruction:
          'Multiply the individual stage magnifications M₁ and M₂ (or M₁M₂M₃ for three lenses) and confirm the product matches the final image height ratio h_final / h_o and orientation.'
      }
    ],
    examTips: [
      'Watch the sign of u₂ relentlessly! Whenever the intermediate image falls to the right of the second lens (beyond it along the light path), u₂ MUST be entered as negative (virtual object).',
      'For a refracting telescope in normal adjustment: length of tube = f_o + f_e, and angular magnification = f_o / f_e. To increase magnification, use a longer f_o or shorter f_e.',
      'When two thin lenses touch (d = 0), their powers add directly: P_eff = P₁ + P₂ (so 1/f_eff = 1/f₁ + 1/f₂).',
      'Even if the final image is inverted in a telescope or microscope, explain that optical instruments accept inversion to maximise brightness and sharpness with fewer aberration-prone lenses.'
    ]
  },

  polarisers: {
    title: 'Polarisers & Malus’s Law',
    category: 'Wave & Physical Optics',
    summary:
      'Demonstrates that light is a transverse electromagnetic wave whose electric field oscillates perpendicular to the propagation direction, and verifies Malus’s law across unpolarised, linear, and circularly polarised beams. Polarisation is used in LCD displays, polarised sunglasses, 3D cinema, and stress analysis.',
    equations: [
      {
        label: 'Unpolarised / Circular Input',
        latex: 'I_1 = \\tfrac{1}{2} I_0',
        note: 'An ideal first polariser transmits exactly 50% of unpolarised or circularly polarised light at any angle θ₁.'
      },
      {
        label: 'Malus’s Law',
        latex: 'I = I_1 \\cos^2\\theta',
        note: 'Where θ is the angle between the incoming linear polarisation axis and the analyser’s transmission axis.'
      },
      {
        label: 'Linearly Polarised Source',
        latex: 'I_1 = I_0 \\cos^2(\\theta_1 - \\theta_0)',
        note: 'Because the electric field component parallel to P₁ scales as cos(θ₁ − θ₀), intensity scales as its square.'
      },
      {
        label: '3-Polariser Paradox (0° → 45° → 90°)',
        latex: 'I_{\\text{out}} = \\tfrac{1}{2} I_0 \\cos^2(45^\\circ)\\cos^2(45^\\circ) = \\tfrac{1}{8} I_0 = 12.5\\%',
        note: 'Inserting a 45° middle polariser between crossed polarisers restores transmitted light!'
      }
    ],
    concepts: [
      'Only transverse waves can be polarised! Longitudinal waves (like sound in air) vibrate strictly along the direction of travel and have no perpendicular axis for a polariser to filter.',
      'An ideal polariser transmits the electric field component parallel to its transmission axis (E_∥ = E cos θ) and absorbs the perpendicular component. Since intensity is proportional to amplitude squared (I ∝ E²), transmitted intensity follows Malus’s cos²θ law.',
      'Unpolarised light contains random, equal-amplitude transverse orientations over time, so ⟨cos²θ⟩ = 1/2—meaning I₁ = 0.5 I₀ regardless of how P₁ is rotated. Circularly polarised light rotates smoothly through all angles at constant speed, so it also averages to I₁ = 0.5 I₀.',
      'Crossed polarisers (θ₂ − θ₁ = 90°) block 100% of ideal light because cos²(90°) = 0.',
      'The 3-polariser paradox feels counterintuitive at first: adding a third filter to a completely dark system lets light through! The middle 45° polariser projects the 0° wave onto 45° (passing 50% of I₁), which now possesses a non-zero component along the final 90° analyser (passing another 50%), leaving 0.5 × 0.5 × 0.5 = 12.5% of I₀.'
    ],
    walkthrough: [
      {
        step: 'Compare Unpolarised, Linear & Circular',
        instruction:
          'Hold Polariser 1 (θ₁) at 0° and toggle Light Source between Unpolarised, Circular, and Linear (with Source Angle θ₀ = 60°). Verify I₁ stays fixed at 50% for Unpolarised and Circular as you rotate θ₁, while Linear drops to I₀ cos²(60°) = 25%.'
      },
      {
        step: 'Verify Malus’s Law & Crossed Extinction',
        instruction:
          'Set Light Source to Unpolarised, Polariser 1 (θ₁) to 0°, and sweep Analyser (θ₂) from 0° to 180°. Confirm I_out peaks at 50% (0° and 180°), hits 25% at 45°, and drops completely to 0% at 90°.'
      },
      {
        step: 'Trigger the 3-Polariser Paradox',
        instruction:
          'Keep θ₁ = 0° and Analyser (θ₂) = 90° so the screen is completely dark (0%). Toggle Insert 3rd Middle Polariser ON and set Middle Polariser (θ_mid) = 45°. Watch the output magically jump back to 12.5% of I₀!'
      },
      {
        step: 'Maximise Middle Polariser Transmission',
        instruction:
          'With the 3rd polariser ON and crossed outer filters (0° and 90°), sweep θ_mid from 0° to 90° and verify output follows sin²(2θ_mid)/8, peaking at θ_mid = 45° and vanishing at 0° and 90°.'
      }
    ],
    examTips: [
      'If an exam asks "what property of light is proved by polarisation?", answer: "Light is a transverse wave."',
      'Always check whether the first filter receives unpolarised light (apply × 1/2 once) OR already polarised light (apply cos²θ directly). Forgetting the initial 1/2 factor is the #1 calculation mistake.',
      'For the 3-polariser problem, calculate stage by stage using the angle difference between ADJACENT filters: (θ_mid − θ₁) then (θ₂ − θ_mid). Never plug (θ₂ − θ₁) into the second cosine.',
      'State clearly why sunglasses reduce glare: horizontally reflected light off water/roads is partially horizontally polarised, so vertically oriented polarising lenses absorb most of it.'
    ]
  },

  singleSlit: {
    title: 'Single Slit Diffraction',
    category: 'Wave & Physical Optics',
    summary:
      'Reveals how waves passing through a single narrow aperture spread out via Huygens’ principle and interfere with themselves to form a bright wide central band flanked by dimmer fringes—or an Airy disk for a circular hole. This sets the fundamental diffraction limit of every telescope, microscope, and camera lens.',
    equations: [
      {
        label: 'Rectangular Slit Minima',
        latex: 'a \\sin\\theta = m\\lambda \\qquad (m = \\pm 1, \\pm 2, \\pm 3, \\dots)',
        note: 'Warning: m = 0 is the bright central MAXIMUM, not a minimum!'
      },
      {
        label: 'Central Maximum Width',
        latex: 'W_0 \\approx \\frac{2\\lambda D}{a}',
        note: 'Small-angle approximation (D ≫ a). Exactly twice as wide as every side fringe (λD / a).'
      },
      {
        label: 'Intensity Profile',
        latex: 'I(\\theta) = I_0 \\left(\\frac{\\sin\\beta}{\\beta}\\right)^2, \\qquad \\beta = \\frac{\\pi a \\sin\\theta}{\\lambda}',
        note: 'The first secondary maximum sits at only ~4.7% of the central peak intensity.'
      },
      {
        label: 'Airy Disk & Rayleigh Criterion',
        latex: '\\sin\\theta_1 \\approx \\frac{1.22\\,\\lambda}{d_{\\text{ap}}}',
        note: 'First dark ring radius of a circular aperture of diameter d_ap; defines the minimum resolvable angular separation between two stars.'
      }
    ],
    concepts: [
      'By Huygens’ principle, every tiny point across the slit acts as a coherent secondary wavelet source. At angles where a sin θ = mλ, the slit divides cleanly into 2m equal zones that pair up with exactly λ/2 path difference and cancel completely (destructive interference).',
      'The central maximum (m = 0) collects wavelets nearly in phase across the entire slit width, so it is vastly brighter and spans from θ = −λ/a to +λ/a—making it twice as wide as every adjacent secondary fringe.',
      'Narrowing the slit width a (or increasing wavelength λ) spreads the diffraction pattern wider because θ_1 ≈ λ/a. That is why sound waves (long λ) diffract noticeably around doorways while visible light (tiny λ) casts sharp shadows.',
      'For a circular aperture of diameter d_ap, the same self-interference creates concentric rings around a bright central spot called the Airy disk, with its first dark ring slightly wider at sin θ₁ ≈ 1.22 λ / d_ap.',
      'By the Rayleigh criterion, two distant point sources (e.g., binary stars) are just resolved when the central maximum of one star’s Airy disk falls directly on the first dark ring of the other—explaining why astronomers build huge telescope mirrors (large d_ap).'
    ],
    walkthrough: [
      {
        step: 'Check Central Width vs Side Fringes',
        instruction:
          'Select Aperture Shape: Rectangular Slit, Light Source: Monochromatic, Slit Width a = 0.10 mm, Wavelength λ = 550 nm, and Screen Distance D = 1.50 m. Verify the Central Width matches 2λD/a ≈ 1.65 cm and is twice the spacing of the side dark bands.'
      },
      {
        step: 'Test Inverse Width Scaling',
        instruction:
          'Halve Slit Width a from 0.10 mm to 0.05 mm. Observe the entire pattern double in width as diffraction grows stronger.'
      },
      {
        step: 'Compare Wavelength Dependence',
        instruction:
          'Switch Light Source to White Light. Notice the central maximum stays pure white (all wavelengths peak at θ = 0°), while the edges fan into coloured fringes with red further out than violet.'
      },
      {
        step: 'Switch to Circular Airy Disk',
        instruction:
          'Select Aperture Shape: Circular (Airy) in Monochromatic mode. Compare the circular first dark ring radius (1.22 λ/d_ap) to the rectangular slit minimum (1.00 λ/a) at the same numeric diameter.'
      }
    ],
    examTips: [
      'A classic trap: in single-slit diffraction, a sin θ = mλ locates DARK fringes (minima), whereas in double-slit/grating, d sin θ = mλ locates BRIGHT fringes (maxima)!',
      'Never include m = 0 in the single-slit minima formula—m = 0 is the bright central peak.',
      'Be ready to state the ratio: central maximum width = 2 × side fringe width (2λD/a vs λD/a).',
      'When explaining telescope resolving power, cite the Rayleigh criterion θ ≈ 1.22 λ / d_ap: larger aperture d_ap or shorter wavelength λ gives a smaller θ and sharper resolution.'
    ]
  },

  doubleSlit: {
    title: 'Young’s Double Slit Interference',
    category: 'Wave & Physical Optics',
    summary:
      'Demonstrates the wave nature of light through constructive and destructive superposition of two coherent wavefronts separated by distance d. Young’s experiment historically proved light behaves as a wave and provides a direct method to measure optical wavelengths.',
    equations: [
      {
        label: 'Path Difference',
        latex: '\\Delta s = d\\sin\\theta',
        note: 'Constructive (bright) when Δs = mλ; destructive (dark) when Δs = (m + ½)λ.'
      },
      {
        label: 'Fringe Spacing',
        latex: '\\Delta y = \\frac{\\lambda D}{d}',
        note: 'Valid for small angles (D ≫ d, y ≪ D); equally spaced bright and dark bands.'
      },
      {
        label: 'Two-Beam Superposition',
        latex: 'I = I_1 + I_2 + 2\\sqrt{I_1 I_2}\\cos\\Delta\\phi',
        note: 'If sources are incoherent, Δφ fluctuates randomly so ⟨cos Δφ⟩ = 0 and fringes vanish completely.'
      },
      {
        label: 'Modulated Double-Slit Intensity',
        latex: 'I(\\theta) = 4 I_0 \\cos^2\\!\\left(\\frac{\\pi d \\sin\\theta}{\\lambda}\\right)\\left(\\frac{\\sin\\beta}{\\beta}\\right)^2',
        note: 'Rapid double-slit cosine fringes sit inside the slower single-slit diffraction envelope.'
      }
    ],
    concepts: [
      'Constructive interference occurs wherever waves from the two slits arrive in phase (path difference Δs = mλ), creating bright fringes; destructive interference occurs wherever they arrive in antiphase (Δs = (m + 1/2)λ), creating dark fringes.',
      'Stable fringes strictly require COHERENT sources—meaning identical frequency and a constant phase difference Δφ. If two separate light bulbs are used, Δφ scrambles randomly millions of times per second, averaging the interference cross-term 2√(I₁I₂)cos Δφ to zero and leaving only a uniform blur (I₁ + I₂).',
      'Because each slit has a finite width a, the bright interference fringes are modulated by a single-slit diffraction envelope. Whenever a double-slit bright order (d sin θ = mλ) coincides with a single-slit minimum (a sin θ = pλ), that order disappears—a "missing order" occurring at m = p(d/a) whenever d/a is an integer.',
      'Doubling the screen distance D doubles Δy, halving the slit separation d doubles Δy, and increasing wavelength λ increases Δy linearly (red fringes are spaced wider than violet fringes).',
      'With white light, the central m = 0 fringe is bright white because path difference is zero for every colour simultaneously. Flanking fringes show violet closest to the centre and red further out, quickly blurring together after a few orders.'
    ],
    walkthrough: [
      {
        step: 'Check Fringe Spacing Law',
        instruction:
          'Set Light Source to Monochromatic, Wavelength λ = 550 nm, Slit Separation d = 0.25 mm, Slit Width a = 0.04 mm, and Screen Distance D = 1.50 m. Double D to 3.00 m and confirm Δy doubles.'
      },
      {
        step: 'Spot Missing Orders',
        instruction:
          'Toggle Show Diffraction Envelope ON, then set Slit Separation d = 0.20 mm and Slit Width a = 0.05 mm (so d/a = 4). Look at the Intensity Profile I(y) and confirm the m = ±4 (and ±8) bright peaks are wiped out by the envelope zeros!'
      },
      {
        step: 'Verify Wavelength Scaling',
        instruction:
          'Keep d = 0.20 mm and D = 1.50 m, then drag Wavelength λ from 420 nm (violet) up to 680 nm (red). Watch the fringe separation expand steadily across the screen.'
      },
      {
        step: 'Observe White-Light Fringes',
        instruction:
          'Switch Light Source to White Light. Verify the m = 0 central fringe is crisp white, flanked immediately by a dark band and then rainbow-edged fringes (violet inside, red outside).'
      }
    ],
    examTips: [
      'Always define "coherent sources" precisely: "Same frequency (wavelength) and a constant phase difference." Do NOT just write "same phase" unless specifically describing in-phase sources.',
      'Explain why two independent lamps cannot produce Young’s fringes: their emissions are incoherent (random phase jumps), so the interference cross-term 2√(I₁I₂)cos Δφ averages to zero over time.',
      'Remember Δy = λD/d applies ONLY for small angles (sin θ ≈ tan θ ≈ y/D). For wide angles, always fall back to d sin θ = mλ.',
      'Missing-order shortcut: divide d / a. If d/a = 3, orders m = ±3, ±6, ±9… are missing.'
    ]
  },

  multipleSlits: {
    title: 'Multiple Slits Interference',
    category: 'Wave & Physical Optics',
    summary:
      'Bridges the gap between Young’s double slit (N = 2) and a diffraction grating (N ≫ 100), showing how adding more equally spaced coherent slits keeps principal maxima in the exact same positions while dramatically sharpening and brightening them.',
    equations: [
      {
        label: 'Principal Maxima Positions',
        latex: 'd\\sin\\theta_m = m\\lambda \\qquad (m = 0, \\pm 1, \\pm 2, \\dots)',
        note: 'Positions depend ONLY on d and λ—completely independent of the slit count N!'
      },
      {
        label: 'N-Slit Interference Factor',
        latex: 'I(\\theta) = I_{\\text{slit}}(\\theta)\\left[\\frac{\\sin(N\\beta)}{N\\sin\\beta}\\right]^2, \\qquad \\beta = \\frac{\\pi d \\sin\\theta}{\\lambda}',
        note: 'Peak intensity of each principal maximum scales as N², normalised here to I / I₀ = 1.'
      },
      {
        label: 'Number of Subsidiary Maxima',
        latex: 'N_{\\text{sub}} = N - 2',
        note: 'Number of weak minor bumps tucked between any two consecutive principal maxima.'
      },
      {
        label: 'Principal Peak Half-Width',
        latex: '\\Delta\\theta_{\\text{peak}} \\propto \\frac{\\lambda}{N d}',
        note: 'Increasing N makes every principal maximum sharper by 1/N, dramatically improving spectral resolution.'
      }
    ],
    concepts: [
      'Moving from N = 2 to N = 3, 4, 5… leaves the exact location of every principal bright fringe unchanged because constructive interference across all N slits still requires adjacent slits to differ in path by an integer multiple mλ.',
      'However, deviating even slightly from mλ causes the N phasors to fan out into a closed polygon and cancel much sooner. That makes each principal maximum razor-narrow (angular width ∝ 1/N) while concentrating huge peak power (∝ N²) into those sharp spikes.',
      'Between every consecutive pair of principal maxima, there are (N − 1) dark minima and (N − 2) weak subsidiary maxima. At N = 2 there are 0 subsidiary maxima; at N = 4 there are 2 weak bumps; by N = 20 they practically flatten into darkness.',
      'Because the single-slit diffraction envelope still multiplies the entire N-slit factor, missing orders occur at the exact same integer ratios d/a as in Young’s double slit.',
      'This exact sharpening progression explains why a real diffraction grating with thousands of slits per centimetre produces crisp, hairline spectral lines separated by wide dark gaps.'
    ],
    walkthrough: [
      {
        step: 'Count Subsidiary Maxima',
        instruction:
          'Set Light Source to Monochromatic, Slit separation d = 0.20 mm, Slit width a = 0.03 mm, Wavelength λ = 550 nm, and Screen distance D = 1.50 m. Step Slit count N through 2, 3, 4, 5, and 6—verify the number of minor bumps between principal peaks is always N − 2.'
      },
      {
        step: 'Verify Fixed Spacing & Sharpening',
        instruction:
          'Drag Slit count N smoothly from 2 up to 20. Confirm the Principal Δy readout stays rock steady while the Half-Width shrinks rapidly (∝ 1/N) and the gaps go pitch black.'
      },
      {
        step: 'Check the Diffraction Envelope',
        instruction:
          'Toggle Show Diffraction Envelope ON at N = 8, set d = 0.20 mm and a = 0.05 mm (d/a = 4). Notice the m = ±4 principal spikes vanish right at the envelope zero.'
      },
      {
        step: 'Watch Spectral Lines Emerge',
        instruction:
          'Switch Light Source to White Light and drag N from 2 up to 20. Watch fuzzy overlapping double-slit colour bands condense into crisp, grating-like rainbow spectra.'
      }
    ],
    examTips: [
      'A classic comparison question asks what changes when N increases at constant d and λ: (1) principal maxima STAY at the same positions, (2) become MUCH sharper/narrower (∝ 1/N), (3) become MUCH brighter (∝ N²), and (4) (N − 2) weak subsidiary maxima appear between them (becoming negligible at large N).',
      'Be quick with the formula N_sub = N − 2 and N_min = N − 1 between adjacent principal orders.',
      'Remember that the slit separation d (distance between adjacent centres), NOT total illuminated width, determines where the orders fall.'
    ]
  },

  diffractionGrating: {
    title: 'Diffraction Grating',
    category: 'Wave & Physical Optics',
    summary:
      'Uses hundreds of parallel slits per millimetre to disperse light into razor-sharp, widely separated spectral orders according to d sin θ = mλ. Diffraction gratings are essential tools in spectroscopy, astronomy (identifying elements in stars), lasers, and fibre-optic wavelength multiplexing.',
    equations: [
      {
        label: 'Grating Equation',
        latex: 'd\\sin\\theta_m = m\\lambda \\qquad (m = 0, \\pm 1, \\pm 2, \\dots)',
        note: 'Exact at ALL angles—do NOT apply the small-angle approximation unless explicitly justified.'
      },
      {
        label: 'Grating Spacing',
        latex: 'd = \\frac{1}{N_{\\text{lines}}}',
        note: 'Convert lines/mm to metres! E.g. 500 lines/mm = 5.0 × 10⁵ lines/m → d = 2.0 × 10⁻⁶ m.'
      },
      {
        label: 'Maximum Visible Order',
        latex: 'm_{\\max} = \\left\\lfloor \\frac{d}{\\lambda} \\right\\rfloor',
        note: 'Since |sin θ| ≤ 1, round d/λ strictly DOWN to the nearest integer. Total bright spots = 2m_max + 1.'
      },
      {
        label: 'Linear Calibration Graph',
        latex: '\\sin\\theta_m = \\left(\\frac{\\lambda}{d}\\right) m',
        note: 'Plotting sin θ_m against order m gives a straight line through the origin with slope λ / d.'
      }
    ],
    concepts: [
      'A diffraction grating contains hundreds of slits per millimetre, making d tiny (~1–5 μm) and bending light through large, easily measurable angles θ_m with extreme brightness and precision.',
      'Because |sin θ_m| cannot exceed 1, only a finite number of orders fit within −90° < θ < +90°. Always floor d/λ down to the nearest integer m_max (never round up!), and remember the central m = 0 spot plus ±1…±m_max gives 2m_max + 1 total bright maxima.',
      'In white light, m = 0 is a single sharp white maximum (zero path difference for all colours). Higher orders fan into vivid continuous spectra with VIOLET closest to the centre and RED farthest out—the exact opposite angular order from a glass prism!',
      'Because sin θ_m ∝ mλ, higher-order spectra grow much wider and eventually overlap. Specifically, the red end of m = 2 (2 × 700 nm = 1400 nm) overlaps with the violet end of m = 3 (3 × 380 nm = 1140 nm) because 2λ_red > 3λ_violet.',
      'Measuring θ_m on both left and right sides of the central order and taking the average eliminates zero-error misalignment of the grating normal.'
    ],
    walkthrough: [
      {
        step: 'Calculate d and Max Order',
        instruction:
          'Set Light Source to Monochromatic, Grating Density to 500 lines/mm (so d = 2.00 μm), Wavelength λ = 550 nm, and Screen Distance D = 1.00 m. Compute d/λ = 3.64 → m_max = 3 (7 total bright spots) and check the Max Order readout.'
      },
      {
        step: 'Verify sin θ_m vs Order m',
        instruction:
          'Look at the sin θ_m vs Order m graph and confirm the points lie strictly on a straight line through (0, 0) with slope λ/d = 0.275. Raise Grating Density to 800 lines/mm and watch the slope steepen as m_max drops to 2.'
      },
      {
        step: 'Compare First-Order White Spectra',
        instruction:
          'Switch Light Source to White Light at 400 lines/mm. Notice m = 0 is pure white, and each higher order displays violet inside and red outside—opposite to a triangular prism.'
      },
      {
        step: 'Observe m = 2 / m = 3 Spectral Overlap',
        instruction:
          'Lower Grating Density to 300 lines/mm in White Light mode and inspect the outer side of the screen. Watch the blue/violet edge of the m = 3 spectrum collide with and overlap the red edge of the m = 2 spectrum!'
      }
    ],
    examTips: [
      'Unit conversion trap! Always convert lines/mm to lines/m (× 1000) before taking d = 1/N_lines, and convert λ from nm to m (× 10⁻⁹).',
      'Always round d/λ DOWN (floor) when finding m_max. Even d/λ = 3.99 only gives m_max = 3, because m = 4 would require sin θ > 1.',
      'Remember the two-sided count: "maximum order is m = 3" means 3 on each side PLUS central m = 0 = 7 bright maxima in total (2m_max + 1).',
      'Contrast prism vs grating in white light: a grating deviates RED most (d sin θ = mλ) and yields multiple symmetric spectra with a pure white central line; a prism deviates VIOLET most (Cauchy dispersion) and forms only a single spectrum.'
    ]
  },

  rainbow: {
    title: 'Rainbows & Droplet Dispersion',
    category: 'Geometric Optics',
    summary:
      'Explains how sunlight refracts into spherical raindrops, disperses by wavelength, undergoes internal reflection, and concentrates along Descartes caustic angles to form the primary rainbow (≈ 42.4°), the fainter reversed secondary rainbow (≈ 50.4°), and Alexander’s dark band in between.',
    equations: [
      {
        label: 'Primary Rainbow Angle (1 Reflection)',
        latex: '\\phi_1 = 4r - 2i \\qquad (n \\sin r = \\sin i)',
        note: 'Viewing angle measured from the antisolar point; reaches a Descartes maximum near 42.4° for red (n ≈ 1.331) and 40.5° for violet (n ≈ 1.344).'
      },
      {
        label: 'Primary Caustic (Descartes) Condition',
        latex: '\\cos i_1 = \\sqrt{\\frac{n^2 - 1}{3}}',
        note: 'At dφ₁/di = 0, outgoing rays crowd tightly around the peak angle (~59.5° incidence for red), producing intense sky brightness.'
      },
      {
        label: 'Secondary Rainbow Angle (2 Reflections)',
        latex: '\\phi_2 = 180^\\circ + 2i - 6r',
        note: 'Reaches a Descartes minimum near 50.4° for red and 53.8° for violet—reversing the colour order compared with the primary bow.'
      },
      {
        label: 'Secondary Caustic Condition',
        latex: '\\cos i_2 = \\sqrt{\\frac{n^2 - 1}{8}}',
        note: 'Occurs at grazing incidence (~71.9° for red). The second partial reflection and wider spread make the secondary bow noticeably dimmer.'
      }
    ],
    concepts: [
      'A primary rainbow forms when sunlight enters a spherical raindrop, refracts and disperses, reflects once off the back wall, and refracts back out toward the observer. Rays crowd densely around the maximum viewing angle φ₁ = 4r − 2i (Descartes caustic), lighting up the bow sharply near 42.4° for red and 40.5° for violet—so red sits on the OUTER rim and violet on the INNER rim.',
      'A secondary rainbow comes from rays that bounce TWICE inside the raindrop before exiting. Their viewing angle φ₂ = 180° + 2i − 6r hits a minimum instead of a maximum: red sits on the INNER edge (~50.4°) and violet on the OUTER edge (~53.8°), reversing the spectrum relative to the primary bow.',
      'The secondary bow is markedly dimmer for two reasons: each internal bounce is a partial Fresnel reflection (losing energy to transmitted light out the back of the drop), and the secondary spectrum spreads over a wider angular band (~3.4° vs ~1.9°).',
      'Between roughly 42° and 50° lies Alexander’s dark band. Neither primary rays (φ₁ ≤ 42.4°) nor secondary rays (φ₂ ≥ 50.4°) concentrate into this gap, making the sky clearly darker between the two bows than inside the primary bow or outside the secondary bow.',
      'Rainbows are centred on the antisolar point (directly opposite the Sun from your eye), so they are actually full circles in free air—the ground usually cuts off the lower arc unless viewed from an aircraft or mountain peak.'
    ],
    walkthrough: [
      {
        step: 'Trace the Primary Descartes Ray',
        instruction:
          'Start with the primary (1 internal reflection) ray mode and sweep the incident angle i (or impact parameter) from 0° to 90°. Watch the exit viewing angle φ₁ climb to a peak near 42.4° (at i ≈ 59.5° for red) before turning back downward.'
      },
      {
        step: 'Compare Red vs Violet Rim Order',
        instruction:
          'Switch to white light or toggle between red (n ≈ 1.331) and violet (n ≈ 1.344). Confirm the primary bow peaks at a larger angle for red (~42.4°) than violet (~40.5°), placing red on the outer/upper rim.'
      },
      {
        step: 'Inspect the Secondary Rainbow',
        instruction:
          'Enable the secondary (2 internal reflections) ray path. Observe the viewing angle φ₂ reach a minimum near 50.4° for red and 53.8° for violet—confirming both the reversed colour order (red inner, violet outer) and lower intensity.'
      },
      {
        step: 'Locate Alexander’s Dark Band',
        instruction:
          'Inspect the angular intensity / sky-arc view between 42° and 50°. Note the sharp drop in scattered light inside Alexander’s dark band compared with the brighter regions inside the primary bow and beyond the secondary bow.'
      }
    ],
    examTips: [
      'Common misconception: the internal bounce inside a raindrop is NOT total internal reflection (TIR)! For a ray entering a sphere from air, the internal angle r is always smaller than the critical angle θc (~48.8°), so it undergoes partial Fresnel reflection while much of the light escapes.',
      'Memorise the exact colour ordering: Primary (~40°–42°) = Red OUTER, Violet INNER; Secondary (~50°–54°) = Red INNER, Violet OUTER.',
      'Always state that rainbows are seen with the Sun BEHIND the observer, centred on the antisolar point.',
      'To explain Alexander’s dark band (42°–50°), write: "Primary rays only emerge at angles ≤ 42.4° and secondary rays only at angles ≥ 50.4°, leaving no concentrated rainbow light in the gap between them."'
    ]
  },

  mirage: {
    title: 'Atmospheric Mirage & Graded-Index Refraction',
    category: 'Geometric Optics',
    summary:
      'Models continuous ray bending in stratified air whose refractive index n(y) changes smoothly with height due to vertical temperature gradients. Explains inferior mirages ("water puddles" on hot asphalt and desert sand) as well as superior mirages (looming or floating ships over cold seas).',
    equations: [
      {
        label: 'Continuous Snell’s Law (Stratified Air)',
        latex: 'n(y) \\cos\\alpha(y) = n_0 \\cos\\alpha_0 = \\text{const}',
        note: 'Where α(y) is the ray’s elevation angle measured from the horizontal (α = 90° − θ from vertical normal).'
      },
      {
        label: 'Local Ray Curvature',
        latex: '\\frac{1}{R} = \\frac{\\cos\\alpha}{n}\\left|\\frac{dn}{dy}\\right|',
        note: 'Rays always bend continuously toward higher refractive index—that is, toward cooler, denser air.'
      },
      {
        label: 'Turning Point (Vertex) Condition',
        latex: '\\cos\\alpha_0 = \\frac{n_{\\text{turn}}}{n_0}',
        note: 'At the turning height the ray travels horizontally (α = 0°) before curving back toward the cooler layer.'
      },
      {
        label: 'Air Index & Temperature Link',
        latex: 'n - 1 \\propto \\rho \\propto \\frac{1}{T}',
        note: 'At constant atmospheric pressure, hotter air is less dense and has a slightly lower refractive index (differences ~10⁻⁴).'
      }
    ],
    concepts: [
      'A mirage does NOT come from a sharp reflecting surface—it arises from continuous refraction through thin horizontal layers of air at different temperatures. In every layer, Snell’s law keeps n(y) cos α(y) constant, curving the light ray smoothly toward higher n (cooler, denser air).',
      'In an inferior mirage (hot road or desert sand below), the ground strongly heats the lowest air layer so n increases with height (dn/dy > 0). Downward rays from the sky or a distant tree curve UPWARD, pass a horizontal turning point, and enter the observer’s eye from below—creating an inverted virtual image beneath the horizon that resembles shimmering water.',
      'In a superior mirage (cold sea or ice sheet below warm air aloft—a temperature inversion), n decreases with height (dn/dy < 0). Rays heading slightly upward curve DOWNWARD toward the cold surface air and reach the observer from a steeper angle above the horizon, producing an elevated, floating virtual image of distant ships or coastlines.',
      'Because air’s refractive index varies only slightly (~1.00029 at 0 °C vs ~1.00024 at 50 °C), mirages require very shallow, grazing viewing angles over long horizontal distances to accumulate visible bending.',
      'In both cases the eye assumes light travels in straight lines. Extending the arriving tangent ray straight backward reveals the virtual mirage image—inverted below the object for inferior mirages, and elevated above the horizon for superior mirages.'
    ],
    walkthrough: [
      {
        step: 'Observe an Inferior Mirage',
        instruction:
          'Select the Inferior Mirage (hot road / desert) mode where air temperature decreases upward (n increases with height). Trace a ray heading downward from the sky or object and watch it curve smoothly upward to reach the observer’s eye from below.'
      },
      {
        step: 'Trace the Inverted Virtual Image',
        instruction:
          'Compare the actual curved ray path with the dashed straight line-of-sight extension from the eye. Confirm the virtual image appears inverted below the horizon on the hot surface—explaining the "puddle" illusion on sunny asphalt.'
      },
      {
        step: 'Switch to a Superior Mirage',
        instruction:
          'Switch to the Superior Mirage (cold sea / temperature inversion) mode where n decreases with height. Watch rays bend downward toward the cold lower layer so the observer’s back-projected line of sight lifts the virtual image high above the horizon.'
      },
      {
        step: 'Test Gradient Strength & Grazing Angle',
        instruction:
          'Increase the temperature gradient magnitude (stronger |dn/dy|) and try steeper vs shallower launch angles. Verify that stronger gradients curve rays more tightly (smaller radius R), while steep angles pass straight through without reaching a turning point.'
      }
    ],
    examTips: [
      'Never describe a mirage as "reflection off a pool of water" or "reflection from a hot layer" without stating the real mechanism: continuous refraction in a refractive-index gradient (sometimes casually likened to TIR only at the turning point, though refraction is strictly continuous).',
      'Quick memory rule: "Light always bends toward the COOLER (denser, higher-n) air." Hot road below → cooler air above → bends UP (inferior mirage). Cold sea below → cooler air below → bends DOWN (superior mirage).',
      'Remember both images are VIRTUAL: the asphalt "puddle" is actually refracted blue sky light seen below the horizon.',
      'When writing Snell’s law for horizontal atmospheric layers, clearly define whether your angle is from the vertical normal (n sin θ = const) or from the horizontal (n cos α = const).'
    ]
  },

  fishWater: {
    title: 'Real & Apparent Depth & Snell’s Window',
    category: 'Geometric Optics',
    summary:
      'Explores two dramatic consequences of Snell’s law at a flat water–air boundary: looking down from air makes a submerged fish appear shallower than its real depth (and even shallower at steep oblique angles), while looking up from the fish compresses the entire 180° sky into a bright circular Snell’s window bounded by total internal reflection.',
    equations: [
      {
        label: 'Snell’s Law (Water–Air Interface)',
        latex: 'n_w \\sin\\theta_{\\text{water}} = n_a \\sin\\theta_{\\text{air}}',
        note: 'With n_w ≈ 1.33 and n_a ≈ 1.00, emerging rays always bend away from the normal (θ_air > θ_water).'
      },
      {
        label: 'Near-Normal Apparent Depth',
        latex: 'd\' \\approx \\frac{d}{n} \\qquad (\\theta_{\\text{air}} \\approx 0^\\circ)',
        note: 'Valid only for paraxial viewing nearly straight down; in water (n ≈ 1.33), a fish looks roughly 3/4 as deep as it truly is.'
      },
      {
        label: 'Exact Oblique Apparent Depth',
        latex: 'd\' = d\\,\\frac{\\cos^3\\theta_{\\text{air}}}{n\\,\\cos^3\\theta_{\\text{water}}}',
        note: 'Tangential virtual image depth for a narrow eye bundle: drops well below d / n at steep oblique angles and approaches 0 near grazing.'
      },
      {
        label: 'Snell’s Window Critical Angle',
        latex: '\\theta_c = \\arcsin\\!\\left(\\frac{1}{n}\\right) \\approx 48.8^\\circ',
        note: 'Half-angle of the bright overhead sky cone in water (n = 1.33); rays beyond θ_c undergo total internal reflection.'
      }
    ],
    concepts: [
      'When light travels upward from a submerged fish into air (optically denser to less dense medium), it speeds up and refracts AWAY from the normal (θ_air > θ_water). Tracing those diverging rays straight backward into the water makes them intersect at a virtual image located closer to the surface than the real fish.',
      'Near normal incidence (looking almost straight down), small-angle approximations (sin θ ≈ tan θ) simplify the geometry to d′ ≈ d / n. Thus n = d / d′ gives a classic laboratory method to measure refractive index using a travelling microscope or pin parallax.',
      'At steep oblique viewing angles, the small-angle approximation fails completely! Refraction bends the emerging rays sharply away from the normal, lifting the tangential virtual image to d′ = d cos³θ_air / (n cos³θ_water)—dramatically shallower than d / n and shifted horizontally toward the viewer.',
      'Reversing the viewpoint to look UP from underwater reveals Snell’s window: rays from the entire 180° hemisphere of sky and shoreline refract into water inside a bright cone of half-angle θc = arcsin(1/n) ≈ 48.8° (full angular width ≈ 97.5°).',
      'Outside Snell’s window (θ_water > θc), upward rays from underwater strike the water–air surface beyond the critical angle and undergo 100% total internal reflection—making the surrounding ceiling of water act like a silvery mirror reflecting the seabed and underwater life.'
    ],
    walkthrough: [
      {
        step: 'Check Near-Normal Apparent Depth',
        instruction:
          'View the fish from almost directly overhead (small θ_air ≈ 0°–10°) with water index n = 1.33. Verify the emerging rays bend slightly away from the normal and that the apparent depth readout matches d′ ≈ d / n (about 75% of real depth d).'
      },
      {
        step: 'Compare Steep Oblique Viewing',
        instruction:
          'Increase the viewing angle θ_air toward 50°–75° (or move the observer lower toward the horizon). Observe the virtual image rise noticeably closer to the surface—falling well below d / n—confirming d′ = d cos³θ_air / (n cos³θ_water).'
      },
      {
        step: 'Switch to the Fish’s Upward View',
        instruction:
          'Switch perspective to look upward from underwater toward the surface (Snell’s window mode). Verify that rays arriving from near-horizon angles in air (θ_air → 90°) enter water at the critical angle θc = arcsin(1/n) ≈ 48.8°.'
      },
      {
        step: 'Test TIR Outside Snell’s Window',
        instruction:
          'Sweep an underwater ray past θc ≈ 48.8° (or change refractive index n). Notice rays inside θc transmit into the air sky cone, while rays outside θc undergo 100% total internal reflection back into the water.'
      }
    ],
    examTips: [
      'When drawing ray diagrams for apparent depth, ALWAYS draw at least TWO diverging rays from the fish bending AWAY from the normal at the water surface, then extend both refracted rays straight back as DASHED lines to meet at the shallower virtual image I.',
      'Explain why a spear fisher must aim BELOW where the fish appears to be: refraction makes the apparent image shallower (and lifted above the true line of sight to the fish).',
      'State clearly that d′ = d / n (so n = real depth / apparent depth) is valid ONLY when viewing nearly vertically from above; oblique viewing yields a significantly smaller apparent depth.',
      'For Snell’s window questions, include both regions: (1) inside θ_water < θc (~48.8° in water), the whole sky above is compressed into a bright circle; (2) outside θ_water > θc, light undergoes total internal reflection and reflects the underwater scene.'
    ]
  },

  eyeDefects: {
    title: 'Eye Defects & Corrective Lenses',
    category: 'Geometric Optics',
    summary:
      'Models how the human eye focuses distant and near objects onto the retina through accommodation, quantifies lens strength in dioptres (P = 1/f), and shows how corrective lenses fix four classic eye defects: myopia (short-sightedness), hypermetropia (long-sightedness), presbyopia, and astigmatism.',
    equations: [
      {
        label: 'Optical Power (Dioptres)',
        latex: 'P = \\frac{1}{f} \\qquad (\\text{1 D} = 1\\,\\text{m}^{-1})',
        note: 'Focal length f MUST be in metres. Convex (converging) lenses have P > 0; concave (diverging) lenses have P < 0.'
      },
      {
        label: 'Thin Lenses in Contact (Eye + Spectacles)',
        latex: 'P_{\\text{total}} = P_{\\text{eye}} + P_{\\text{lens}} = \\frac{1}{f_{\\text{eye}}} + \\frac{1}{f_{\\text{lens}}}',
        note: 'A corrective lens placed close to the eye adds its optical power to bring the combined focal point onto the retina.'
      },
      {
        label: 'Myopia Correction (Far Point to Infinity)',
        latex: 'P_{\\text{myopia}} = \\frac{1}{f} = -\\frac{1}{d_{\\text{far}}}',
        note: 'A concave lens (f = −d_far) turns distant parallel rays (u → ∞) into virtual rays appearing to come from the eye’s far point d_far (in m).'
      },
      {
        label: 'Hypermetropia / Presbyopia Correction',
        latex: '\\frac{1}{f} = \\frac{1}{D} + \\frac{1}{-d_{\\text{near}}} = \\frac{1}{0.25} - \\frac{1}{d_{\\text{near}}}',
        note: 'With normal near point D = 0.25 m and receded near point d_near > 0.25 m, a convex reading lens forms a virtual image at v = −d_near.'
      }
    ],
    concepts: [
      'Accommodation keeps retinal images sharp across distances: for distant objects (u → ∞), ciliary muscles relax so the crystalline lens becomes thinner and weaker (longer f). For near objects, ciliary muscles contract to thicken the lens, shortening f and increasing optical power P = 1/f.',
      'Optical power is measured in dioptres (D = m⁻¹) with focal length f converted to metres. Placing a spectacle lens close to the eye effectively adds powers directly (P_total ≈ P_eye + P_lens): positive power (+) increases convergence, while negative power (−) adds divergence.',
      'Myopia (short-sightedness) happens when the eyeball is too long or the crystalline lens/cornea is too strong. Parallel rays from distant objects converge IN FRONT of the retina, producing a blurred image. It is corrected with a concave (diverging) lens (f < 0, P < 0) that diverges incoming rays slightly so they focus backward onto the retina.',
      'Hypermetropia (long-sightedness) occurs when the eyeball is too short or the lens is too weak, so rays focus BEHIND the retina. Presbyopia is age-related loss of accommodation as the crystalline lens stiffens, pushing the near point further away. Both are corrected with a convex (converging) lens (f > 0, P > 0), such as reading glasses for presbyopia, to pull the focus forward onto the retina.',
      'Astigmatism is caused by an unevenly curved cornea (different curvatures, and thus different optical powers, along perpendicular meridians). Light fails to meet at a single point and instead forms TWO separate focal lines at different depths. It is corrected with a cylindrical lens aligned to equalize power across both meridians so the two focal lines merge onto the retina.'
    ],
    walkthrough: [
      {
        step: 'Observe Normal Accommodation & Optical Power',
        instruction:
          'Start with a normal eye and compare a distant object against a near object. Notice how the crystalline lens thickens (shorter f, higher optical power P = 1/f in dioptres) for near vision so rays remain sharply focused on the retina.'
      },
      {
        step: 'Diagnose & Correct Myopia (Short-Sightedness)',
        instruction:
          'Select Myopia and confirm that parallel rays from infinity converge in front of the retina. Insert a concave (diverging) lens (f < 0, P < 0) and tune its focal length until the focus shifts backward sharply onto the retina.'
      },
      {
        step: 'Compare Hypermetropia & Presbyopia',
        instruction:
          'Switch to Hypermetropia (eyeball too short / lens too weak) and then Presbyopia (stiffened lens unable to thicken for near objects). Add a convex (converging) lens (f > 0, P > 0) and verify that positive power pulls the focal point forward from behind the retina onto the retinal surface.'
      },
      {
        step: 'Inspect Astigmatism & Cylindrical Correction',
        instruction:
          'Switch to Astigmatism to see uneven corneal curvature split incoming light into two separate focal lines instead of one point. Apply a cylindrical corrective lens so both perpendicular meridians share the same focal depth on the retina.'
      }
    ],
    examTips: [
      'Always convert focal length f from cm to METRES before calculating optical power P = 1/f in dioptres (D). For example, f = −50 cm = −0.50 m gives P = −2.0 D (never −0.02 D).',
      'Memorise the sign and defect pairs: Myopia (focus IN FRONT of retina) → concave / diverging lens (f < 0, P < 0). Hypermetropia & Presbyopia (focus BEHIND retina) → convex / converging lens (f > 0, P > 0). Astigmatism (two focal lines) → cylindrical lens.',
      'Check whether an exam problem gives a spectacle-to-eye gap (e.g. 2 cm). If so, subtract that gap from the far point or near point distance to get the lens-to-virtual-image distance |v|.',
      'Distinguish hypermetropia from presbyopia clearly in explanations: hypermetropia stems from a short eyeball or weak lens, whereas presbyopia stems from a stiffened crystalline lens losing accommodation with age.'
    ]
  },

  thinFilm: {
    title: 'Thin Film Interference',
    category: 'Wave & Physical Optics',
    summary:
      'Explains the vivid iridescent colours of soap bubbles and oil slicks, as well as how ultra-thin anti-reflection (AR) coatings eliminate glare on camera lenses and spectacles. Interference arises between light reflected from the top and bottom surfaces of a thin film, combining the optical path difference with reflection phase reversals.',
    equations: [
      {
        label: 'Optical Path Difference (OPD)',
        latex: '\\text{OPD} = 2 n_2 t \\cos\\theta_2',
        note: 'Extra optical path travelled inside a film of thickness t and refractive index n₂; θ₂ is the refracted angle inside the film (n₁ sin θ₁ = n₂ sin θ₂).'
      },
      {
        label: 'Reflection Phase Shift',
        latex: '\\Delta\\phi_r = \\begin{cases} \\pi\\;(\\lambda/2), & n_{\\text{low}} \\to n_{\\text{high}} \\\\ 0, & n_{\\text{high}} \\to n_{\\text{low}} \\end{cases}',
        note: 'A half-wavelength (π rad) phase reversal occurs ONLY when light reflects off an optically denser medium (n_low → n_high).'
      },
      {
        label: '1 Phase Shift (Soap Film / Oil on Water)',
        latex: '2 n_2 t \\cos\\theta_2 = \\begin{cases} (m + \\tfrac{1}{2})\\lambda & \\text{(bright / constructive)} \\\\ m\\lambda & \\text{(dark / destructive)} \\end{cases}',
        note: 'Applies when n₁ < n₂ > n₃ (or n₁ > n₂ < n₃), giving 1 net π reversal (m = 0, 1, 2, …; λ is vacuum wavelength).'
      },
      {
        label: '2 (or 0) Phase Shifts (AR Coating: MgF₂ on Glass)',
        latex: '2 n_2 t \\cos\\theta_2 = \\begin{cases} m\\lambda & \\text{(bright / constructive)} \\\\ (m + \\tfrac{1}{2})\\lambda & \\text{(dark / destructive)} \\end{cases}',
        note: 'Applies when n₁ < n₂ < n₃ (both interfaces shift by π) or n₁ > n₂ > n₃ (neither shifts), giving 0 net phase shift.'
      },
      {
        label: 'Quarter-Wave AR Coating Thickness',
        latex: 't_{\\text{AR}} = \\frac{\\lambda_0}{4 n_2} \\quad (\\theta_2 = 0^\\circ,\\; n_2 \\approx \\sqrt{n_1 n_3})',
        note: 'Minimum thickness giving destructive cancellation at normal incidence (for green λ₀ = 550 nm in MgF₂, n₂ = 1.38 → t ≈ 100 nm).'
      }
    ],
    concepts: [
      'A ray hitting a thin film splits into two coherent beams: ray 1 reflects at the top boundary (n₁ → n₂), while ray 2 refracts into the film, reflects at the bottom boundary (n₂ → n₃), and exits parallel to ray 1. Because n₂ is already folded into OPD = 2 n₂ t cosθ₂, always compare OPD against the vacuum wavelength λ₀.',
      'Phase reversal on reflection depends strictly on the index step at each interface: light reflecting off a higher-index medium (n_low → n_high) suffers a π (λ/2) phase flip—just like a wave reflecting at a fixed rope end. Reflecting off a lower-index medium (n_high → n_low) has 0 phase shift, like a free rope end.',
      'Both a soap film in air (n₁ = 1.00 < n₂ ≈ 1.33 > n₃ = 1.00) and oil on water (n₁ = 1.00 < n₂ ≈ 1.48 > n₃ = 1.33) undergo exactly 1 phase shift (top flips by π, bottom shifts by 0). As thickness t → 0, OPD → 0, leaving only that single π shift—so the film turns completely DARK (destructive)!',
      'An anti-reflection lens coating such as MgF₂ on glass has monotonically rising indices (n₁ = 1.00 < n₂ ≈ 1.38 < n₃ ≈ 1.52). Both the top and bottom reflections undergo a π reversal, so the 2 phase shifts cancel to 0 net shift. Making the film a quarter-wave thick (t = λ₀ / 4n₂) adds OPD = λ₀ / 2, producing destructive cancellation of the reflected wave and boosting transmission.',
      'In white light, a single thickness t cancels some colours and reinforces others, creating iridescence. Tilting the viewing angle raises θ₁ (and θ₂), lowering cosθ₂ and shrinking OPD = 2 n₂ t cosθ₂—which shifts reflected colours toward shorter wavelengths (blue shift). At equal-amplitude condition n₂ = √(n₁ n₃), cancellation at the design wavelength reaches zero reflectance.'
    ],
    walkthrough: [
      {
        step: 'Test the Ultra-Thin Soap Film (t → 0)',
        instruction:
          'Select the Soap Film preset (n₁ = 1.00, n₂ ≈ 1.33, n₃ = 1.00) and drag Film Thickness t toward 0 nm. Confirm there is 1 phase shift (π) and that the film looks dark/destructive—explaining the black band at the top of a draining soap film.'
      },
      {
        step: 'Compare Oil on Water',
        instruction:
          'Switch Film Preset to Oil / Water (n₁ = 1.00, n₂ ≈ 1.48, n₃ = 1.33). Verify that the net reflection phase shift is still π (only the top air→oil interface reverses phase) and sweep t to watch constructive/destructive bands shift with n₂.'
      },
      {
        step: 'Design a Quarter-Wave AR Coating',
        instruction:
          'Select AR Coating (MgF₂ on glass: n₁ = 1.00, n₂ ≈ 1.38, n₃ ≈ 1.52). Confirm 2 phase shifts cancel to 0 net shift, then set t to λ/4n₂ (~100 nm for 550 nm green). Inspect the R vs λ graph to see reflectance dip near zero in the green, leaving a faint purplish tint.'
      },
      {
        step: 'Observe Angle-Dependent Colour Shift',
        instruction:
          'With a ~300–400 nm Soap Film or Oil / Water film, increase the incident angle θ₁ from 0° toward 70°. Watch OPD = 2 n₂ t cosθ₂ decrease and the peaks on the R vs λ curve shift toward shorter (bluer) wavelengths.'
      }
    ],
    examTips: [
      'Always count phase reversals FIRST by checking BOTH boundaries: compare n₁ vs n₂ (top) and n₂ vs n₃ (bottom). Write "1 phase shift" for soap/oil-on-water and "2 phase shifts (net 0)" for MgF₂ on glass before picking the formula.',
      'Use vacuum wavelength λ₀—NOT λ/n₂—with 2 n₂ t cosθ₂, because the factor n₂ already converts geometric path into optical path! Mixing both is the #1 thin-film exam error.',
      'Be ready to explain why an ultra-thin soap film (t ≪ λ) appears black: OPD ≈ 0, yet the top air→soap reflection flips by π while the bottom soap→air reflection has 0 shift, giving destructive interference.',
      'For AR coatings, note that t = λ₀ / (4n₂) cancels ONLY one design wavelength completely at normal incidence (usually mid-spectrum green ≈ 550 nm), which is why real coated camera lenses reflect a faint magenta/purple sheen.'
    ]
  },

  curvedMirrors: {
    title: 'Curved Mirrors (Spherical & Parabolic)',
    category: 'Geometric Optics',
    summary:
      'Compares concave (converging) and convex (diverging) curved mirrors using principal ray tracing, the mirror equation, and exact spherical-versus-parabolic surface geometry. Explains why spherical mirrors suffer from spherical aberration on wide beams while parabolic mirrors bring every parallel ray to a razor-sharp focus—the backbone of reflecting telescopes, headlamps, makeup mirrors, and wide-angle safety mirrors.',
    equations: [
      {
        label: 'Mirror Equation',
        latex: '\\frac{1}{f} = \\frac{1}{u} + \\frac{1}{v}',
        note: 'Real-is-positive convention: f > 0 concave, f < 0 convex; v > 0 real image in front of mirror, v < 0 virtual image behind mirror.'
      },
      {
        label: 'Focal Length & Radius of Curvature',
        latex: 'f = \\frac{R}{2}',
        note: 'Exact in the paraxial limit (rays close to the optical axis); C sits at distance R = 2f from pole P.'
      },
      {
        label: 'Linear Magnification',
        latex: 'm = -\\frac{v}{u} = \\frac{h_i}{h_o}',
        note: 'Negative m means an inverted real image; positive m means an upright virtual image.'
      },
      {
        label: 'Linear Verification Form',
        latex: '\\frac{1}{v} = -\\frac{1}{u} + \\frac{1}{f}',
        note: 'Plotting 1/v against 1/u gives a straight line of slope −1 with both intercepts equal to 1/f.'
      },
      {
        label: 'Parabolic Surface Profile (Zero Aberration)',
        latex: 'x = -\\frac{y^2}{4f}',
        note: 'Matches a sphere of radius R = 2f near the pole, while flattening gently toward the rim so ALL parallel rays converge strictly at F.'
      }
    ],
    concepts: [
      'In the real-is-positive sign convention for mirrors, a concave (converging) mirror has positive focal length (f > 0, R = 2f > 0), whereas a convex (diverging) mirror has negative focal length (f < 0). Unlike a lens, a mirror’s REAL image (v > 0, inverted) forms on the SAME (front) side as the object, while a VIRTUAL image (v < 0, upright) lies BEHIND the reflecting surface.',
      'For a concave mirror, object distance u governs the image regime: u > 2f (beyond C) gives real, inverted, diminished; u = 2f (at C) gives real, inverted, same-size (v = 2f); f < u < 2f gives real, inverted, magnified; u = f launches a parallel beam (image at infinity, used in searchlights); and u < f forms a virtual, upright, magnified image (makeup/shaving/dentist mirror).',
      'For any real object (u > 0), a convex mirror (f < 0) always diverges reflected rays, exclusively producing a virtual, upright, diminished image tucked between the pole P and the virtual focus F. That diminished image packs a much wider field of view, making convex mirrors ideal for car wing mirrors, blind-corner road mirrors, and shop surveillance.',
      'Spherical aberration arises because a spherical arc of radius R = 2|f| only obeys f = R/2 for paraxial rays close to the optical axis. Wide outer (marginal) parallel rays strike the steeply curved rim and reflect across the axis CLOSER to the mirror than F (producing longitudinal aberration Δf > 0 and a blurred caustic).',
      'A parabolic dish (x = −y² / 4f) bends slightly less sharply near its edges than a sphere of the same focal length. By exact reflection geometry, EVERY ray parallel to the axis—no matter how far out from the centre—converges cleanly to the single focal point F (Δf = 0), eliminating on-axis spherical aberration in astronomical telescopes, solar concentrators, and satellite dishes.'
    ],
    walkthrough: [
      {
        step: 'Sweep All Concave Image Regimes',
        instruction:
          'Select Mirror Type: Concave (f > 0) with Focal length |f| = 4.5 cm (so C = 2f = 9.0 cm). Drag Object distance u across 14.0 cm (diminished real), 9.0 cm (same-size real at C), 6.5 cm (magnified real), 4.5 cm (parallel beam at ∞), and 2.5 cm (magnified upright virtual).'
      },
      {
        step: 'Verify Convex Wide-Field Imaging',
        instruction:
          'Switch Mirror Type to Convex (f < 0) and sweep Object distance u from 1.0 cm to 22.0 cm. Confirm the Image Type stays Virtual, Upright, Diminished throughout, with the virtual image always trapped between pole P and F (|v| < |f|).'
      },
      {
        step: 'Compare Spherical vs Parabolic Aberration',
        instruction:
          'Return to Concave (f > 0) and enable Show Wide Parallel Aberration Beam. With Mirror Profile set to Spherical (Aberration), observe the outer red marginal rays crossing closer to the mirror than F (Δf > 0); then switch to Parabolic (Exact) and watch every ray snap to the exact focal point F (Δf = 0).'
      },
      {
        step: 'Check the 1/v vs 1/u and v vs u Graphs',
        instruction:
          'Inspect the 1/v vs 1/u tab to verify the straight line of slope −1 crossing both axes at 1/f. Switch to the v vs u tab to see the rectangular hyperbola with vertical and horizontal asymptotes at u = f and v = f.'
      }
    ],
    examTips: [
      'Avoid the #1 shape-name mix-up: for MIRRORS, CONCAVE is converging (f > 0) and CONVEX is diverging (f < 0)—the exact opposite shape words from thin lenses! Anchor your memory to "converging = +f, diverging = −f".',
      'Remember where real vs virtual images sit for a mirror: real images (v > 0) form IN FRONT of the mirror and can be projected onto a screen; virtual images (v < 0) form BEHIND the mirror and cannot be caught on a screen.',
      'Use any two of the standard mirror principal rays in diagrams: (1) parallel to axis → reflects through F; (2) through F → reflects parallel; (3) through C (2f) → strikes normally and reflects straight back along itself; (4) to pole P → reflects symmetrically (θ_i = θ_r).',
      'When explaining why reflecting telescopes, car headlamps, or satellite dishes use parabolic rather than spherical mirrors, state explicitly: "A parabolic mirror focuses all parallel rays—including outer marginal rays—to a single exact focal point, eliminating spherical aberration."'
    ]
  },

  tirPrisms: {
    title: '45° TIR Prisms & Retroreflectors',
    category: 'Geometric Optics',
    summary:
      'Explores how 45°–90°–45° glass prisms harness lossless total internal reflection (TIR) to fold light through 90° (periscopes) or 180° (binocular Porro prisms), how 90° corner reflectors return any tilted beam strictly back toward its source, and why TIR prisms outperform thick back-silvered mirrors by eliminating ghost reflections and metallic losses.',
    equations: [
      {
        label: 'Critical Angle (Glass–Air Interface)',
        latex: '\\sin\\theta_c = \\frac{n_0}{n_g}',
        note: 'For crown glass (n_g = 1.52) in air (n₀ = 1.00), θ_c ≈ 41.1°, safely below the 45° internal incidence angle.'
      },
      {
        label: 'Minimum Refractive Index for 45° TIR',
        latex: '\\theta_c \\le 45^\\circ \\implies n_g \\ge \\frac{n_0}{\\sin 45^\\circ} = \\sqrt{2} \\approx 1.414',
        note: 'Below n_g = √2 ≈ 1.414, TIR fails abruptly at a 45° face and most light leaks out by refraction.'
      },
      {
        label: '90° Corner Retroreflection',
        latex: '\\delta_{\\text{total}} = 2\\theta_1 + 2\\theta_2 = 180^\\circ',
        note: 'Because θ₁ + θ₂ = 90° on orthogonal faces, the outgoing ray always returns antiparallel (0° return deviation) regardless of tilt.'
      },
      {
        label: 'Front-Surface Ghost Reflectance',
        latex: 'R_0 = \\left(\\frac{n_g - 1}{n_g + 1}\\right)^2 \\approx 4\\%',
        note: 'A thick silvered glass mirror reflects ~4% off its front air–glass surface before the main ~90% back-silvered bounce, producing faint offset ghost images.'
      }
    ],
    concepts: [
      'A 45°–90°–45° right-angled isosceles glass prism acts like a 100% lossless mirror when light enters perpendicular to a face (0° entry refraction) and hits an interior glass–air face at 45°. Because crown glass (n_g ≈ 1.52) has θc = arcsin(1/1.52) ≈ 41.1° < 45°, the beam undergoes complete Total Internal Reflection with zero metallic absorption.',
      'To sustain TIR at 45° in air (n₀ = 1.00), the glass index must satisfy n_g ≥ 1 / sin 45° = √2 ≈ 1.414. Dropping n_g even slightly below 1.414 pushes θc above 45°, triggering a dramatic Fresnel cliff where reflectance plunges from 100% to a few percent and the beam escapes through the hypotenuse.',
      'Orienting the same 45°–90°–45° prism two ways produces two classic optical components: entering a short leg gives ONE 45° TIR bounce off the hypotenuse to turn light by 90° (prism periscopes); entering the hypotenuse gives TWO 45° TIR bounces off the two perpendicular legs to turn light by 180° (Porro prisms in binoculars, which fold tube length and erect the image).',
      'Two mutually perpendicular reflecting surfaces (a 90° corner reflector, or a 3D corner-cube prism with three orthogonal faces) always return an incoming ray strictly 180° back parallel to itself regardless of entry tilt angle, because the two incidence angles satisfy θ₁ + θ₂ = 90° and produce total deviation 2(θ₁ + θ₂) = 180°. This powers bicycle reflectors, road cat’s-eyes, and lunar laser-ranging reflectors.',
      'Precision optical instruments prefer TIR prisms over thick back-silvered glass mirrors for three reasons: (1) strict 100% reflection at the TIR face vs ~90%–94% for silver/aluminium coatings; (2) ZERO offset double ("ghost") images from front-face Fresnel reflection and multiple internal bounces; and (3) no delicate metal coating to peel, scratch, or tarnish.'
    ],
    walkthrough: [
      {
        step: 'Test the n_g = √2 TIR Cliff',
        instruction:
          'Select Optical Configuration: 90° Periscope at Prism Index n_g = 1.52 and confirm Critical θc = 41.1° and Reflectance = 100% TIR. Slowly lower Prism Index n_g below 1.414 and watch TIR abruptly collapse as the beam leaks out through the hypotenuse—matching the vertical cliff on the Reflectance vs n_g graph.'
      },
      {
        step: 'Trace the 180° Binocular Porro Prism',
        instruction:
          'Switch Optical Configuration to 180° Porro with n_g = 1.52. Observe the beam entering perpendicularly through the hypotenuse, bouncing twice at 45° off the two perpendicular legs, and exiting 180° backwards along a parallel displaced track.'
      },
      {
        step: 'Verify Tilt-Invariant Retroreflection',
        instruction:
          'Select Optical Configuration: Retroreflector and sweep Beam Tilt Angle across −30° to +30°. Verify that the Return Dev readout stays locked at 0.0°—the reflected ray always travels straight back toward the emitter regardless of angle.'
      },
      {
        step: 'Compare Ghost Mirror vs TIR Prism',
        instruction:
          'Switch to Ghost vs TIR to inspect a thick back-silvered plane mirror side-by-side with a 45° TIR prism. Spot the faint front-surface ghost ray and secondary internal ghosts hitting the mirror’s screen, contrasted with the single crisp 100% TIR spot from the prism.'
      }
    ],
    examTips: [
      'Memorise the exact threshold for 45° glass prisms in air: n_min = 1 / sin 45° = √2 ≈ 1.414. Always check whether the question places the prism in air (n₀ = 1.00) or underwater (n₀ = 1.33, where crown glass n = 1.52 FAILS TIR because θc ≈ 61° > 45°!).',
      'For the classic 3-mark exam question "Why are 45° TIR prisms preferred over back-silvered plane mirrors in periscopes and binoculars?", list all three points: (1) ~100% reflection by TIR vs ~90% for silvering (brighter image); (2) no faint double/ghost images from the front glass surface; (3) no silvering to tarnish or peel off.',
      'In a Porro prism diagram, show the beam entering perpendicularly through the HYPOTENUSE (not a short leg) and undergoing TWO 45° reflections off the perpendicular legs to reverse direction by 180°.',
      'Be ready to prove in two lines why a 90° corner reflector returns rays parallel to the incoming beam: if the first angle of incidence is α, the second is 90° − α, so the total turn is (180° − 2α) + (180° − 2(90° − α)) = 180°.'
    ]
  },

  brewsterGlare: {
    title: 'Brewster’s Angle & Polaroid Glare',
    category: 'Wave & Physical Optics',
    summary:
      'Demonstrates polarisation by reflection at a flat dielectric interface such as water, glass, or a wet road. At Brewster’s polarising angle (tan θ_B = n₂ / n₁), the reflected and refracted rays meet at 90°, forcing p-polarised reflection to zero so the reflected glare becomes 100% horizontally polarised—allowing vertically oriented Polaroid sunglasses to eliminate blinding glare completely.',
    equations: [
      {
        label: 'Brewster’s Law (Polarising Angle)',
        latex: '\\tan\\theta_B = \\frac{n_2}{n_1}',
        note: 'Gives θ_B ≈ 53.1° for air–water (n₂ = 1.33) and θ_B ≈ 56.7° for air–glass (n₂ = 1.52).'
      },
      {
        label: 'Orthogonal Ray Condition',
        latex: '\\theta_B + \\theta_2 = 90^\\circ',
        note: 'At Brewster’s angle, the reflected ray and refracted ray are strictly perpendicular to each other.'
      },
      {
        label: 'Fresnel Reflectances (s- and p-Polarisations)',
        latex: 'R_s = \\left(\\frac{\\sin(\\theta_1 - \\theta_2)}{\\sin(\\theta_1 + \\theta_2)}\\right)^2, \\qquad R_p = \\left(\\frac{\\tan(\\theta_1 - \\theta_2)}{\\tan(\\theta_1 + \\theta_2)}\\right)^2',
        note: 'When θ₁ + θ₂ = 90°, tan(θ₁ + θ₂) → ∞, forcing vertical p-polarised reflectance R_p strictly to 0%.'
      },
      {
        label: 'Degree of Polarisation & Glare Transmission',
        latex: '\\text{DoP} = \\frac{|R_s - R_p|}{R_s + R_p}, \\qquad I_{\\text{glare}}(\\phi) = I_s \\sin^2\\phi + I_p \\cos^2\\phi',
        note: 'With Polaroid transmission axis φ measured from vertical: φ = 0° blocks horizontal s-glare completely at θ_B.'
      }
    ],
    concepts: [
      'Unpolarised sunlight striking a flat horizontal surface (lake, car bonnet, wet asphalt) can be decomposed into two orthogonal electric-field components: s-polarisation (vibrating HORIZONTALLY, parallel to the surface) and p-polarisation (vibrating inside the vertical plane of incidence).',
      'At Brewster’s angle θ_B = arctan(n₂ / n₁), Snell’s law ensures that θ_B + θ₂ = 90°—meaning the reflected ray and the refracted ray stand at a perfect right angle to each other.',
      'Microscopically, reflected light is emitted by oscillating electrons in the surface driven by the refracted wave. Because a transverse oscillating dipole cannot radiate electromagnetic waves along its own axis of oscillation, the p-polarised dipoles (pointing straight along the reflected ray when θ_B + θ₂ = 90°) emit ZERO reflected light (R_p = 0%).',
      'At θ₁ = θ_B, the reflected glare is therefore 100% linearly polarised in the horizontal (s) plane (DoP = 100%). Crucially, the REFRACTED beam entering the water or glass is NOT 100% polarised—it is only PARTIALLY polarised because it transmits 100% of the p-light alongside ~92% of the s-light!',
      'Polaroid sunglasses have a VERTICAL transmission axis (φ = 0°) so they absorb horizontally polarised glare from horizontal roads and water while transmitting vertically polarised light from the scenery. Rotating the sunglasses 90° aligns them horizontally (φ = 90°) and lets the blinding glare straight through.'
    ],
    walkthrough: [
      {
        step: 'Hit Brewster’s Angle on Water',
        instruction:
          'Set Surface Index n₂ = 1.33 (water) and adjust Incident Sunlight Angle θ₁ to 53° (matching Brewster θ_B = 53.1°). Verify R_p (Vert) drops to 0.0%, Degree Pol. hits 100%, and the reflected and refracted rays form an exact 90° angle.'
      },
      {
        step: 'Block Glare with Polaroid Sunglasses',
        instruction:
          'Keep θ₁ = 53° and toggle Wear Polaroid Sunglasses ON. Sweep Polaroid Transmission Axis φ from 0° (Vertical) to 90° (Horizontal) and watch Glare Passed climb from 0.0% to 100% on both the Sunglasses Glare View and the Glare vs φ graph.'
      },
      {
        step: 'Compare Water, Glass & Diamond',
        instruction:
          'Raise Surface Index n₂ from 1.33 (water) to 1.52 (glass, θ_B = 56.7°) and 2.42 (diamond, θ_B = 67.5°). Watch the zero-reflectance dip of the cyan R_p curve march rightward on the R_s & R_p vs θ₁ graph while R_s never drops to zero.'
      },
      {
        step: 'Test Partial Polarisation Away from θ_B',
        instruction:
          'Move Incident Sunlight Angle θ₁ away from θ_B (e.g., 25° or 75°) with n₂ = 1.33 and vertical Polaroids (φ = 0°). Notice R_p is now non-zero, Degree Pol. drops below 100%, and a small fraction of vertical glare still passes through.'
      }
    ],
    examTips: [
      'Be able to derive tan θ_B = n₂ / n₁ in two clean steps: start from θ_B + θ₂ = 90° ⇒ sin θ₂ = cos θ_B, substitute into Snell’s law n₁ sin θ_B = n₂ sin θ₂ = n₂ cos θ_B, and divide by n₁ cos θ_B.',
      'Frequent exam trap: "At Brewster’s angle, is the refracted light completely polarised?" Answer: NO—only the REFLECTED beam is 100% linearly polarised (parallel to the surface); the refracted beam is only partially polarised because most s-light still enters the second medium.',
      'Match surface orientation to Polaroid orientation carefully: glare off a HORIZONTAL lake or road is horizontally polarised → sunglasses need a VERTICAL transmission axis to block it (whereas glare off a vertical glass storefront is vertically polarised).',
      'Always state that at θ₁ = θ_B, the angle between the reflected ray and refracted ray is 90°—this is often used to find θ₂ = 90° − θ_B directly without inverse sine.'
    ]
  },

  rayleighResolution: {
    title: 'Rayleigh Criterion & Resolution',
    category: 'Wave & Physical Optics',
    summary:
      'Models how diffraction through a circular aperture spreads each distant point source into an Airy disk and limits an optical instrument’s ability to distinguish close binary stars or oncoming car headlights. Quantifies the Rayleigh resolution limit (θ_R = 1.22 λ / d), the 26.5% central intensity dip, and why larger apertures or shorter wavelengths sharpen angular resolution.',
    equations: [
      {
        label: 'Rayleigh Criterion (Circular Aperture)',
        latex: '\\theta_R \\approx \\frac{1.22\\,\\lambda}{d}',
        note: 'Minimum resolvable angular separation (in radians!) for circular aperture diameter d and wavelength λ.'
      },
      {
        label: 'Resolving Condition',
        latex: '\\theta \\ge \\theta_R = \\frac{1.22\\,\\lambda}{d}',
        note: 'Two point sources are resolved when their angular separation θ equals or exceeds the Airy disk radius θ_R.'
      },
      {
        label: 'Linear Separation & Maximum Resolving Distance',
        latex: '\\theta \\approx \\frac{s}{L} \\implies L_{\\max} = \\frac{s\\,d}{1.22\\,\\lambda}',
        note: 'For two headlights or markings separated by distance s, they just separate into two points at range L_max.'
      },
      {
        label: 'Airy Disk Intensity Profile',
        latex: 'I(\\alpha) = I_0 \\left(\\frac{2 J_1(x)}{x}\\right)^2, \\qquad x = \\frac{\\pi d \\sin\\alpha}{\\lambda}',
        note: 'J₁ is the first-order Bessel function; its first zero at x = 3.8317 yields sin α₁ = 1.22 λ / d.'
      }
    ],
    concepts: [
      'Even a mathematically perfect lens or telescope mirror free of all geometric aberrations cannot focus a distant star to a pinpoint: waves diffracting through its circular aperture of diameter d form a bright central Airy disk surrounded by faint concentric rings, with the first dark ring at sin θ_R = 1.22 λ / d.',
      'When two distant incoherent point sources separated by angle θ are imaged together, their overlapping Airy patterns add in intensity (I_total = I₁ + I₂). If θ is much smaller than θ_R, the two central peaks fuse into a single smooth hump and cannot be distinguished (unresolved).',
      'Rayleigh’s criterion defines the standard boundary of resolution: two equal point sources are JUST RESOLVED when the central maximum of one Airy disk falls directly on the first dark minimum of the other (θ = θ_R ≈ 1.22 λ / d). At this exact threshold, the summed intensity curve dips by ~26.5% at the midpoint (I_center / I_max ≈ 73.5%).',
      'Because θ_R = 1.22 λ / d, BETTER resolving power means a SMALLER minimum angle θ_R. Resolution is sharpened in two fundamental ways: (1) increasing the aperture diameter d (the main reason astronomical observatories and radio interferometers are built enormous), or (2) decreasing the wavelength λ (why ultraviolet lithography and electron microscopes resolve far tinier features than visible light).',
      'For two car headlights separated by s ≈ 1.4 m at range L, their angular separation is θ ≈ s / L. Far away, θ < θ_R so the eye’s pupil merges them into one bright lamp; once the car drives inside L_max = s d / (1.22 λ), the single glow cleanly splits into two distinct headlights.'
    ],
    walkthrough: [
      {
        step: 'Inspect the Exact Rayleigh Threshold',
        instruction:
          'Choose Scene Preset: Car Headlights (d = 2.0 mm, λ = 550 nm → Rayleigh θ_R = 0.336 mrad). Set Source Angular Separation θ to 0.34 mrad so Ratio θ / θ_R ≈ 1.00× and confirm Status reads Just Resolved (Rayleigh) with Central Dip ≈ 26.5% on the Intensity I(α) graph.'
      },
      {
        step: 'Compare Unresolved vs Well Resolved',
        instruction:
          'Lower Source Angular Separation θ to 0.20 mrad and observe the two Airy disks merge into a single peak (Central Dip = 0%, Unresolved). Then raise θ past 0.50 mrad to watch a deep central valley open between two distinct bright spots.'
      },
      {
        step: 'Sharpen Resolution by Widening Aperture d',
        instruction:
          'Hold θ = 0.25 mrad unresolved at d = 2.0 mm, then slide Circular Aperture Diameter d upward toward 4.0 mm. Watch Rayleigh θ_R halve on the θ_R vs Aperture d graph as the merged blob cleanly separates into two pinpoint sources.'
      },
      {
        step: 'Test Wavelength Dependence (Blue vs Red)',
        instruction:
          'Select Scene Preset: Binary Stars (or set θ right near θ_R) and sweep Wavelength λ from 680 nm (red) down to 420 nm (violet/blue). Notice shorter wavelengths shrink the Airy disks and lower θ_R, resolving closer stars through the exact same aperture.'
      }
    ],
    examTips: [
      'Critical unit trap! θ_R = 1.22 λ / d gives the angle in RADIANS, NOT degrees. Convert λ from nm (× 10⁻⁹ m) and d from mm (× 10⁻³ m) before dividing; multiply by 1000 only if the question asks for milliradians (mrad).',
      'Never confuse "larger θ_R" with "better resolution": BETTER resolution means being able to separate SMALLER angles, so it requires a SMALLER θ_R (larger d or shorter λ).',
      'Memorise the standard full-mark definition of Rayleigh’s criterion: "Two point sources are just resolved when the central maximum of one diffraction pattern coincides with the first minimum (first dark ring) of the other."',
      'Remember why radio telescopes must be hundreds of metres wide (or linked into km-scale arrays) to match a modest optical telescope’s resolution: radio wavelengths λ are ~10⁵–10⁶ times longer than visible light, so d must scale up enormously to keep λ / d small.'
    ]
  },

  colourScattering: {
    title: 'Colour Mixing & Rayleigh Scattering',
    category: 'Atmospheric & Everyday Optics',
    summary:
      'Combines the atmospheric wave physics behind blue skies and fiery red sunsets (Rayleigh scattering, I ∝ 1/λ⁴) with everyday additive RGB colour mixing, selective reflection by opaque surfaces, and subtractive absorption by colour filters.',
    equations: [
      {
        label: 'Rayleigh Scattering Law',
        latex: 'I_{\\text{scat}}(\\lambda) \\propto \\frac{1}{\\lambda^4}',
        note: 'Applies when scattering particles (N₂ / O₂ gas molecules, ~0.3 nm) are much smaller than the light wavelength λ.'
      },
      {
        label: 'Blue-to-Red Scattering Ratio',
        latex: '\\frac{I_{\\text{blue}}}{I_{\\text{red}}} = \\left(\\frac{\\lambda_{\\text{red}}}{\\lambda_{\\text{blue}}}\\right)^4 = \\left(\\frac{650}{450}\\right)^4 \\approx 4.35',
        note: 'Air molecules scatter 450 nm blue light more than 4 times as strongly as 650 nm red light.'
      },
      {
        label: 'Beer–Lambert Atmospheric Transmittance',
        latex: 'T(\\lambda) = \\exp\\!\\left[-\\tau_0\\left(\\frac{\\lambda_0}{\\lambda}\\right)^4 L\\right]',
        note: 'Along a long sunset path L (in air masses, AM), short wavelengths decay exponentially faster than long red wavelengths.'
      },
      {
        label: 'RGB Selective Reflection & Filter Law',
        latex: '\\mathbf{C}_{\\text{seen}} = \\mathbf{L}_{\\text{light}} \\odot \\mathbf{O}_{\\text{obj}} \\odot \\mathbf{F}_{\\text{filter}}',
        note: 'Element-wise multiplication of [R, G, B] channels: a colour survives only if emitted by the light, reflected by the object, AND transmitted by the filter.'
      }
    ],
    concepts: [
      'Rayleigh scattering occurs when light strikes particles much smaller than its wavelength—such as atmospheric nitrogen and oxygen molecules (~0.3 nm ≪ 400–700 nm). Scattered intensity varies steeply as 1 / λ⁴, so blue light (450 nm) is scattered roughly 4.35× more strongly than red light (650 nm).',
      'During the day, looking away from the Sun means seeing sunlight scattered sideways by air molecules into your eye. Because short blue wavelengths scatter far more strongly than long red ones, the daytime sky glows blue (violet scatters even more, but sunlight has less violet and human cone cells are far less sensitive to violet than blue).',
      'Near sunrise and sunset, sunlight slices obliquely through a much thicker layer of atmosphere (L ≈ 8–10 AM vs 1.0 AM overhead at noon). By exponential Beer–Lambert attenuation T(λ), most blue and green light is scattered out along the long journey, leaving predominantly long-wavelength orange and red light in the direct beam.',
      'Additive colour mixing adds coloured light beams together using the three primary colours Red, Green, and Blue (RGB): R + G = Yellow, G + B = Cyan, R + B = Magenta, and R + G + B = White. Displays, stage spotlights, and human retinal cones all operate on additive RGB mixing.',
      'Opaque objects and colour filters work by selective reflection and subtractive absorption (C_seen = L ⊙ O ⊙ F): a yellow banana reflects R + G and absorbs B; a red apple reflects only R; a cyan filter transmits G + B and blocks R. Whenever no RGB channel survives all three stages—such as a red apple viewed through a cyan filter or lit solely by blue light—zero light reaches the eye and the object appears strictly BLACK.'
    ],
    walkthrough: [
      {
        step: 'Trace Noon Blue Sky to Fiery Red Sunset',
        instruction:
          'Select Experiment Mode: Rayleigh Sky & Sunset and start at Atmospheric Path = 1.0 AM (Noon). Check Blue / Red Scat. ≈ 4.35× and T (450 nm Blue) vs T (650 nm Red), then drag Atmospheric Path up to 9.0 AM to watch blue transmittance collapse on the T vs Path L graph as the horizon Sun turns deep red.'
      },
      {
        step: 'Compare Scattering vs Transmittance Curves',
        instruction:
          'At Path Depth L = 4.5 AM, inspect the Rayleigh vs λ graph. Confirm that the blue (450/λ)⁴ scattering curve plunges sharply toward longer wavelengths while the orange transmittance curve T(λ) climbs steeply toward the red end.'
      },
      {
        step: 'Verify Additive RGB Spotlight Mixing',
        instruction:
          'Switch Experiment Mode to RGB & Filters with 3D Object Colour: White and Colour Filter: None. Toggle pairs of Red (R), Green (G), and Blue (B) spotlights to verify R + G = Yellow, G + B = Cyan, R + B = Magenta, and all three = White.'
      },
      {
        step: 'Test Subtractive Filter Blackout',
        instruction:
          'Turn all three RGB spotlights ON (white light), select 3D Object Colour: Red (Red Apple), and switch Colour Filter to Cyan. Read the Channel Multiplication table ([1,1,1] × [1,0,0] × [0,1,1] = [0,0,0]) and confirm the red apple turns completely Black!'
      }
    ],
    examTips: [
      'Distinguish Rayleigh scattering (air molecules ≪ λ, strong 1/λ⁴ preference → blue sky & red sunset) from Mie scattering (cloud water droplets ≥ λ, scatters all visible wavelengths roughly equally → white clouds and mist).',
      'For full marks on "Why is the setting Sun red?", state BOTH factors: (1) sunlight travels a much longer distance through the atmosphere at low elevation, and (2) short-wavelength blue light is scattered out much more strongly (∝ 1/λ⁴), leaving long-wavelength red/orange light to reach the eye directly.',
      'Solve every coloured-light / coloured-object / filter exam question reliably with [R, G, B] triples: White = [1,1,1], Yellow = [1,1,0], Cyan = [0,1,1], Magenta = [1,0,1], Red = [1,0,0], Green = [0,1,0], Blue = [0,0,1]. Multiply Light × Object × Filter channel by channel—[0,0,0] means BLACK!',
      'Never say a red object "turns blue light into red light"—objects cannot create wavelengths absent from the illuminating light; they only reflect or absorb what arrives.'
    ]
  },

  rippleTank: {
    title: 'Ripple Tank (2D Wavefronts)',
    category: 'Wave & Physical Optics',
    summary:
      'Visualises animated 2D water wavefronts in a classic ripple tank to demonstrate the universal wave phenomena of refraction (deep to shallow water), reflection off a plane barrier, and Huygens–Fresnel diffraction through a barrier gap—providing a direct macroscopic analogy for light waves.',
    equations: [
      {
        label: 'Wave Equation',
        latex: 'v = f\\lambda',
        note: 'Wave speed v equals frequency f times wavelength λ; frequency f is fixed solely by the vibrating dipper/paddle.'
      },
      {
        label: 'Deep-to-Shallow Refraction (Constant f)',
        latex: 'n = \\frac{v_1}{v_2} = \\frac{\\lambda_1}{\\lambda_2} = \\frac{\\sin\\theta_1}{\\sin\\theta_2}',
        note: 'Entering shallower water reduces speed v₂ and shrinks wavelength λ₂ = λ₁ / n while bending the wave toward the normal.'
      },
      {
        label: 'Law of Wavefront Reflection',
        latex: '\\theta_i = \\theta_r \\qquad (\\lambda_{\\text{ref}} = \\lambda_1,\\; v_{\\text{ref}} = v_1)',
        note: 'At a plane barrier in uniform-depth water, reflection preserves frequency, speed, and wavelength completely.'
      },
      {
        label: 'Gap Diffraction Spreading (Huygens’ Principle)',
        latex: '\\sin\\theta \\approx \\frac{\\lambda}{a} \\qquad (a \\le \\lambda)',
        note: 'Spreading grows widest (semicircular ripples) when gap width a is comparable to or smaller than wavelength λ.'
      }
    ],
    concepts: [
      'A wavefront is a continuous line joining neighbouring points oscillating in phase (such as wave crests). The distance between adjacent wavefronts equals one wavelength λ, and the ray showing wave travel direction is always drawn strictly PERPENDICULAR (90°) to the wavefronts.',
      'When straight water waves cross from deep water over a submerged shelf into shallower water, wave speed decreases (v₂ < v₁) while frequency f stays strictly CONSTANT because it is dictated only by the vibrating paddle. From v = fλ, wavelength shrinks proportionally (λ₂ = λ₁ / n), visibly crowding the crests closer together.',
      'If wavefronts meet the shallow boundary at an oblique angle θ₁, the end entering shallow water first slows down while the deep-water end races ahead. This swings the wavefront around so the travel direction bends TOWARD the normal (θ₂ < θ₁), obeying Snell’s law sin θ₁ / sin θ₂ = v₁ / v₂ = λ₁ / λ₂ = n—the exact wave explanation of optical refraction!',
      'When wavefronts strike a rigid straight barrier in uniform deep water, they bounce off at an equal angle (θ_r = θ_i). Because water depth does not change, wave speed v, frequency f, and wavelength λ all remain completely unchanged after reflection.',
      'By Huygens’ principle, every point inside a barrier gap acts as a secondary circular wavelet source. When gap width a is comparable to or smaller than λ (a ≤ λ), emerging wavefronts curve into wide semicircular arcs; when a ≫ λ, wavefronts pass mostly straight with slight edge curving. Crucially, diffraction changes wave direction and shape—NEVER frequency f, speed v, or wavelength λ.'
    ],
    walkthrough: [
      {
        step: 'Measure Deep-to-Shallow Refraction',
        instruction:
          'Select Ripple Tank Mode: Refraction (Deep→Shallow) with Wave Frequency f = 2.0 Hz, Refractive Ratio n = v₁/v₂ = 1.65, and Boundary / Barrier Angle = 30°. Toggle Freeze Wavefronts ON to compare the wider crests λ₁ in deep water against compressed crests λ₂ = λ₁ / n over the shallow shelf, and inspect the sin θ₂ vs sin θ₁ graph.'
      },
      {
        step: 'Check Constant Frequency & λ = v / f',
        instruction:
          'Unfreeze and sweep Wave Frequency f from 1.0 Hz to 4.0 Hz while holding n = 1.65. Verify both λ₁ and λ₂ shrink inversely with f, yet the ratio λ₂ / λ₁ stays pinned at 1 / n on the λ₂ / λ₁ vs n graph.'
      },
      {
        step: 'Verify Wavefront Reflection',
        instruction:
          'Switch Ripple Tank Mode to Reflection and vary Boundary / Barrier Angle from 10° to 50°. Confirm θ₂ (θᵣ) always equals θ₁ (θᵢ) and λ (Reflected) remains strictly identical to λ₁ (Deep).'
      },
      {
        step: 'Compare Narrow vs Wide Gap Diffraction',
        instruction:
          'Switch to Gap Diffraction at f = 2.0 Hz (λ₁ = 1.80 cm). Slide Barrier Gap Width a from 4.5 cm (a / λ = 2.5, nearly straight beam) down to 0.8 cm (a / λ < 1, strong semicircular wavelets), and verify the trend on the Spread θ vs a/λ graph.'
      }
    ],
    examTips: [
      'Unbreakable refraction rule: crossing from deep to shallow water (or air to glass) NEVER changes frequency f! State explicitly: "f stays constant; v decreases, so λ = v / f decreases proportionally."',
      'Watch angle definitions on wavefront diagrams: the angle between a wavefront and the boundary equals the angle between the ray and the normal! Always sketch perpendicular rays to double-check which way the wavefront bends.',
      'Be ready to list TWO ways to make gap diffraction more pronounced: (1) make the gap width a narrower, OR (2) increase wavelength λ by LOWERING the paddle frequency f (students often mistakenly write "increase f"!).',
      'Always state that neither reflection nor diffraction changes wave speed v, frequency f, or wavelength λ (assuming uniform water depth)—only refraction across a depth change alters v and λ.'
    ]
  }
};
