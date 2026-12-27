/**
 * High-resolution HTML5 Canvas Lab Graph component for High School Physics experiments.
 * Supports:
 *  - Continuous theoretical curves & dashed asymptote/critical lines
 *  - Live current-state marker dot & crosshair
 *  - Interactive "Record Point" lab data table plotting
 *  - Optional secondary data table (e.g. ALL diffraction grating maxima angles!)
 *  - Optional tab switch between multiple graph modes (e.g. 1/v vs 1/u and v vs u)
 */
import { translateText } from '../i18n/translations.js';

export function createLabGraph(elements) {
  const {
    drawer,
    canvas,
    titleEl,
    subtitleEl,
    modeSelectEl,
    tableWrapEl,
    recordBtn,
    clearBtn,
    toggleBtn,
  } = elements;

  const ctx = canvas.getContext('2d');
  let isOpen = false;
  let currentSpec = null;
  let activeModeIndex = 0;
  const recordedPointsByExp = new Map(); // key -> Array<{ x, y, label }>
  let currentExpKey = '';

  function getRecorded() {
    const key = `${currentExpKey}:${activeModeIndex}`;
    if (!recordedPointsByExp.has(key)) recordedPointsByExp.set(key, []);
    return recordedPointsByExp.get(key);
  }

  function setOpen(open) {
    isOpen = Boolean(open);
    drawer.hidden = !isOpen;
    if (toggleBtn) toggleBtn.classList.toggle('active', isOpen);
    if (isOpen && currentSpec) render();
  }

  function toggle() {
    setOpen(!isOpen);
  }

  function setExperiment(expKey) {
    currentExpKey = expKey;
    activeModeIndex = 0;
  }

  function update(spec) {
    currentSpec = spec;
    if (!spec) {
      drawer.hidden = true;
      return;
    }

    // Support either single graph spec or { modes: [spec0, spec1, ...], table: {...} }
    const modes = Array.isArray(spec.modes) ? spec.modes : [spec];
    if (activeModeIndex >= modes.length) activeModeIndex = 0;

    if (modeSelectEl) {
      if (modes.length > 1) {
        modeSelectEl.hidden = false;
        modeSelectEl.innerHTML = '';
        modes.forEach((m, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `graph-mode-btn${idx === activeModeIndex ? ' active' : ''}`;
          btn.textContent = translateText(m.tabLabel || m.title || `Graph ${idx + 1}`);
          btn.addEventListener('click', () => {
            activeModeIndex = idx;
            update(currentSpec);
          });
          modeSelectEl.appendChild(btn);
        });
      } else {
        modeSelectEl.hidden = true;
      }
    }

    const active = modes[activeModeIndex];
    if (titleEl) titleEl.textContent = translateText(active.title || 'Lab Graph');
    if (subtitleEl) subtitleEl.textContent = translateText(active.subtitle || '');

    // Optional record-point visibility
    if (recordBtn) recordBtn.hidden = !active.currentPoint;
    if (clearBtn) {
      const pts = getRecorded();
      clearBtn.hidden = pts.length === 0;
    }

    // Optional structured data table (e.g. all grating maxima angles)
    if (tableWrapEl) {
      const tbl = active.table || spec.table;
      if (tbl && Array.isArray(tbl.rows) && tbl.rows.length > 0) {
        tableWrapEl.hidden = false;
        let html = '';
        if (tbl.title) html += `<div class="graph-table-title">${translateText(tbl.title)}</div>`;
        html += '<table class="graph-table"><thead><tr>';
        for (const h of tbl.headers) html += `<th>${translateText(h)}</th>`;
        html += '</tr></thead><tbody>';
        for (const row of tbl.rows) {
          html += '<tr>';
          for (const cell of row) {
            if (cell && typeof cell === 'object') {
              html += `<td class="${cell.tone || ''}">${translateText(String(cell.text))}</td>`;
            } else {
              html += `<td>${translateText(String(cell))}</td>`;
            }
          }
          html += '</tr>';
        }
        html += '</tbody></table>';
        tableWrapEl.innerHTML = html;
      } else {
        tableWrapEl.hidden = true;
        tableWrapEl.innerHTML = '';
      }
    }

    if (isOpen) render();
  }

  function render() {
    if (!currentSpec || !canvas) return;
    const modes = Array.isArray(currentSpec.modes) ? currentSpec.modes : [currentSpec];
    const spec = modes[activeModeIndex];
    if (!spec) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width || 330);
    const cssH = Math.max(150, rect.height || 185);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = '#070c16';
    ctx.fillRect(0, 0, cssW, cssH);

    const pad = { top: 16, right: 16, bottom: 32, left: 44 };
    const pw = cssW - pad.left - pad.right;
    const ph = cssH - pad.top - pad.bottom;

    const xMin = spec.xMin ?? 0;
    const xMax = spec.xMax ?? 1;
    const yMin = spec.yMin ?? 0;
    const yMax = spec.yMax ?? 1;
    const xSpan = xMax - xMin || 1;
    const ySpan = yMax - yMin || 1;

    const toPxX = (x) => pad.left + ((x - xMin) / xSpan) * pw;
    const toPxY = (y) => pad.top + ph - ((y - yMin) / ySpan) * ph;

    // Subtle graph paper grid
    const xTicks = spec.xTicks ?? 5;
    const yTicks = spec.yTicks ?? 4;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.font = "10px 'JetBrains Mono', monospace";
    ctx.fillStyle = '#64748b';

    // Vertical grid & X tick labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= xTicks; i += 1) {
      const val = xMin + (i / xTicks) * xSpan;
      const px = toPxX(val);
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + ph);
      ctx.stroke();
      const fmt = spec.formatX ? spec.formatX(val) : Math.abs(val) >= 10 ? val.toFixed(0) : val.toFixed(2);
      ctx.fillText(fmt, px, pad.top + ph + 4);
    }

    // Horizontal grid & Y tick labels
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= yTicks; i += 1) {
      const val = yMin + (i / yTicks) * ySpan;
      const py = toPxY(val);
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + pw, py);
      ctx.stroke();
      const fmt = spec.formatY ? spec.formatY(val) : Math.abs(val) >= 10 ? val.toFixed(0) : val.toFixed(2);
      ctx.fillText(fmt, pad.left - 5, py);
    }

    // Zero axes highlighted if within bounds
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 1.2;
    if (yMin <= 0 && yMax >= 0) {
      const y0 = toPxY(0);
      ctx.beginPath();
      ctx.moveTo(pad.left, y0);
      ctx.lineTo(pad.left + pw, y0);
      ctx.stroke();
    }
    if (xMin <= 0 && xMax >= 0) {
      const x0 = toPxX(0);
      ctx.beginPath();
      ctx.moveTo(x0, pad.top);
      ctx.lineTo(x0, pad.top + ph);
      ctx.stroke();
    }

    // Plot area border
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    // Clip to plot area for curves/markers
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, pw, ph);
    ctx.clip();

    // Vertical/horizontal guide lines (e.g. critical angle, acceptance angle, asymptotes)
    if (Array.isArray(spec.guides)) {
      for (const g of spec.guides) {
        ctx.save();
        ctx.strokeStyle = g.color || 'rgba(251, 191, 36, 0.7)';
        ctx.lineWidth = g.width || 1.2;
        ctx.setLineDash(g.dash || [4, 3]);
        ctx.beginPath();
        if (g.x !== undefined && Number.isFinite(g.x)) {
          const px = toPxX(g.x);
          ctx.moveTo(px, pad.top);
          ctx.lineTo(px, pad.top + ph);
          ctx.stroke();
          if (g.label) {
            ctx.setLineDash([]);
            ctx.fillStyle = g.color || '#fcd34d';
            ctx.font = "600 9.5px 'JetBrains Mono', sans-serif";
            ctx.textAlign = px > pad.left + pw * 0.68 ? 'right' : 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(translateText(g.label), px + (px > pad.left + pw * 0.68 ? -4 : 4), pad.top + 3);
          }
        } else if (g.y !== undefined && Number.isFinite(g.y)) {
          const py = toPxY(g.y);
          ctx.moveTo(pad.left, py);
          ctx.lineTo(pad.left + pw, py);
          ctx.stroke();
          if (g.label) {
            ctx.setLineDash([]);
            ctx.fillStyle = g.color || '#fcd34d';
            ctx.font = "600 9.5px 'JetBrains Mono', sans-serif";
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(translateText(g.label), pad.left + 4, py - 2);
          }
        }
        ctx.restore();
      }
    }

    // Curves
    if (Array.isArray(spec.series)) {
      for (const s of spec.series) {
        if (!s.points || s.points.length < 2) continue;
        ctx.save();
        ctx.strokeStyle = s.color || '#38bdf8';
        ctx.lineWidth = s.width || 1.8;
        if (s.dash) ctx.setLineDash(s.dash);
        ctx.beginPath();
        let started = false;
        let prevY = 0;
        for (const pt of s.points) {
          if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
            started = false;
            continue;
          }
          const px = toPxX(pt.x);
          const py = toPxY(pt.y);
          if (!started || (s.breakOnJump && Math.abs(pt.y - prevY) > s.breakOnJump)) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
          prevY = pt.y;
        }
        ctx.stroke();

        // Optional translucent fill under curve
        if (s.fill) {
          ctx.lineTo(toPxX(s.points[s.points.length - 1].x), toPxY(Math.max(yMin, 0)));
          ctx.lineTo(toPxX(s.points[0].x), toPxY(Math.max(yMin, 0)));
          ctx.closePath();
          ctx.fillStyle = s.fill;
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Discrete marker series (e.g. grating orders)
    if (Array.isArray(spec.scatter)) {
      for (const pt of spec.scatter) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
        const px = toPxX(pt.x);
        const py = toPxY(pt.y);
        ctx.fillStyle = pt.color || '#38bdf8';
        ctx.beginPath();
        ctx.arc(px, py, pt.r || 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#070c16';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Recorded lab data points (student clicks "Record Point")
    const recorded = getRecorded();
    for (const pt of recorded) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
      const px = toPxX(pt.x);
      const py = toPxY(pt.y);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px - 4, py - 4);
      ctx.lineTo(px + 4, py + 4);
      ctx.moveTo(px + 4, py - 4);
      ctx.lineTo(px - 4, py + 4);
      ctx.stroke();
    }

    // Current live point + subtle crosshair
    if (spec.currentPoint && Number.isFinite(spec.currentPoint.x) && Number.isFinite(spec.currentPoint.y)) {
      const cp = spec.currentPoint;
      const px = toPxX(cp.x);
      const py = toPxY(cp.y);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + ph);
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + pw, py);
      ctx.stroke();
      ctx.restore();

      // Halo + bright core
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath();
      ctx.arc(px, py, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = cp.color || '#f8fafc';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#070c16';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    ctx.restore();

    // Axis titles
    ctx.fillStyle = '#cbd5e1';
    ctx.font = "600 10px 'Inter', 'Noto Sans TC', 'Noto Sans SC', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    if (spec.xLabel) ctx.fillText(translateText(spec.xLabel), pad.left + pw / 2, cssH - 2);

    ctx.save();
    ctx.translate(11, pad.top + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    if (spec.yLabel) ctx.fillText(translateText(spec.yLabel), 0, -2);
    ctx.restore();

    // Slope/info annotation badge inside top-left if provided
    if (spec.badgeText) {
      const bText = translateText(spec.badgeText);
      ctx.font = "600 9.5px 'JetBrains Mono', sans-serif";
      const tw = ctx.measureText(bText).width;
      const bx = pad.left + 6;
      const by = pad.top + 5;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 10, 16, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(bText, bx + 5, by + 8.5);
    }
  }

  if (recordBtn) {
    recordBtn.addEventListener('click', () => {
      if (!currentSpec) return;
      const modes = Array.isArray(currentSpec.modes) ? currentSpec.modes : [currentSpec];
      const active = modes[activeModeIndex];
      if (!active || !active.currentPoint) return;
      const cp = active.currentPoint;
      if (!Number.isFinite(cp.x) || !Number.isFinite(cp.y)) return;
      getRecorded().push({ x: cp.x, y: cp.y });
      if (clearBtn) clearBtn.hidden = false;
      render();
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      getRecorded().length = 0;
      clearBtn.hidden = true;
      render();
    });
  }

  return {
    setOpen,
    toggle,
    isOpen: () => isOpen,
    setExperiment,
    update,
    render,
  };
}
