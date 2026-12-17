import {
  CanvasAspectRatio,
  LearningItem,
  NormalizedPoint,
  TracePath,
  TraceStroke,
} from '../types/curriculum';
import {
  aspectRatioToNumber,
  clamp01,
  detectSharpCorners,
  distance,
  polylineLength,
  resamplePolyline,
  reverseStrokePoints,
  simplifyPolyline,
  traceSmoothCurveOnContext,
} from './traceGeometry';

export interface CenterlineOptions {
  /** Alpha threshold 0..255 for glyph foreground detection (default 96) */
  alphaThreshold?: number;
  /** Simplification tolerance in normalized coords (default 0.011) */
  simplifyEpsilon?: number;
  /** Detect sharp corners sharper than this angle in degrees (default 126) */
  cornerAngleDeg?: number;
  /** Auto-detect small compact blobs as dot/nuqta strokes (default true) */
  detectDots?: boolean;
  /** Maximum points per extracted stroke (default 15) */
  maxPointsPerStroke?: number;
}

export interface CenterlineExtractionResult {
  strokes: TraceStroke[];
  dotCount: number;
  bodyCount: number;
  elapsedMs: number;
}

const PREVIEW_COLORS = ['#C86D3B', '#2F5D8C', '#3E7B5E', '#8C5A2B', '#6D4C7D', '#2B7A78'];

/**
 * Renders the exact guide glyph onto an offscreen canvas using the identical
 * layout and font-size clamping math as InteractiveStrokeCanvas so extracted
 * centerlines align pixel-for-pixel with the live studio viewport.
 */
function renderGlyphOffscreen(
  item: LearningItem,
  trace: TracePath,
  aspect: CanvasAspectRatio,
  baseHeight = 280
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const ratio = aspectRatioToNumber(aspect);
  const height = baseHeight;
  const width = Math.round(height * ratio);
  const unit = Math.min(width, height);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { canvas, width, height };

  const text = trace.guideText || item.symbol;
  const scale = trace.guideScale || 1.0;
  const isUrdu = item.language === 'ur';
  const fontFamily =
    trace.fontFamily ||
    item.fontFamilyOverride ||
    (isUrdu
      ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
      : 'Outfit, sans-serif');

  const len = Array.from(text.trim()).length;
  const baseSize = isUrdu
    ? len > 6
      ? unit * 0.28
      : len > 4
      ? unit * 0.31
      : len > 2
      ? unit * 0.35
      : len === 2
      ? unit * 0.39
      : unit * 0.45
    : len > 7
    ? unit * 0.29
    : len > 4
    ? unit * 0.33
    : len > 2
    ? unit * 0.38
    : len === 2
    ? unit * 0.44
    : unit * 0.56;

  let fontSize = Math.round(baseSize * scale);
  ctx.font = `${isUrdu ? '400' : '700'} ${fontSize}px ${fontFamily}`;
  const measured = ctx.measureText(text).width;
  const maxAllowWidth = width * 0.84;
  if (measured > maxAllowWidth && measured > 0) {
    fontSize = Math.max(18, Math.floor(fontSize * (maxAllowWidth / measured)));
    ctx.font = `${isUrdu ? '400' : '700'} ${fontSize}px ${fontFamily}`;
  }

  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = isUrdu ? 'rtl' : 'ltr';
  ctx.fillText(text, width / 2, isUrdu ? height * 0.49 : height * 0.52);

  return { canvas, width, height };
}

/**
 * Zhang-Suen morphological thinning algorithm (in-place on binary Uint8Array grid).
 * Produces a 1-pixel wide, topology-preserving medial axis skeleton.
 */
function zhangSuenThin(grid: Uint8Array, w: number, h: number): void {
  const toRemove = new Uint8Array(w * h);
  let changed = true;
  let iter = 0;
  const maxIter = 80;

  while (changed && iter < maxIter) {
    changed = false;
    iter++;

    for (let step = 0; step < 2; step++) {
      let removeCount = 0;
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const idx = row + x;
          if (grid[idx] === 0) continue;

          // 8-neighbors clockwise starting from North (p2..p9)
          const p2 = grid[idx - w];
          const p3 = grid[idx - w + 1];
          const p4 = grid[idx + 1];
          const p5 = grid[idx + w + 1];
          const p6 = grid[idx + w];
          const p7 = grid[idx + w - 1];
          const p8 = grid[idx - 1];
          const p9 = grid[idx - w - 1];

          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;

          // Count 0->1 transitions around clockwise ring
          let A = 0;
          if (p2 === 0 && p3 === 1) A++;
          if (p3 === 0 && p4 === 1) A++;
          if (p4 === 0 && p5 === 1) A++;
          if (p5 === 0 && p6 === 1) A++;
          if (p6 === 0 && p7 === 1) A++;
          if (p7 === 0 && p8 === 1) A++;
          if (p8 === 0 && p9 === 1) A++;
          if (p9 === 0 && p2 === 1) A++;
          if (A !== 1) continue;

          if (step === 0) {
            if (p2 * p4 * p6 !== 0) continue;
            if (p4 * p6 * p8 !== 0) continue;
          } else {
            if (p2 * p4 * p8 !== 0) continue;
            if (p2 * p6 * p8 !== 0) continue;
          }

          toRemove[idx] = 1;
          removeCount++;
        }
      }

      if (removeCount > 0) {
        changed = true;
        for (let i = 0; i < grid.length; i++) {
          if (toRemove[i]) {
            grid[i] = 0;
            toRemove[i] = 0;
          }
        }
      }
    }
  }
}

const DX8 = [0, 1, 1, 1, 0, -1, -1, -1];
const DY8 = [-1, -1, 0, 1, 1, 1, 0, -1];

function getNeighbors(grid: Uint8Array, w: number, h: number, idx: number): number[] {
  const x = idx % w;
  const y = (idx - x) / w;
  const res: number[] = [];
  for (let d = 0; d < 8; d++) {
    const nx = x + DX8[d];
    const ny = y + DY8[d];
    if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
      const nIdx = ny * w + nx;
      if (grid[nIdx]) res.push(nIdx);
    }
  }
  return res;
}

/**
 * Prunes tiny terminal spurs (<= maxSpurLen px) branching off junctions to avoid
 * noisy micro-ticks on thick serif or Nastaliq pen ends.
 */
function pruneShortSpurs(grid: Uint8Array, w: number, h: number, maxSpurLen = 6): void {
  for (let pass = 0; pass < 2; pass++) {
    const endpoints: number[] = [];
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] && getNeighbors(grid, w, h, i).length === 1) {
        endpoints.push(i);
      }
    }

    for (const ep of endpoints) {
      if (!grid[ep]) continue;
      const trail: number[] = [ep];
      let prev = -1;
      let curr = ep;
      let hitJunction = false;

      for (let step = 0; step < maxSpurLen; step++) {
        const nbrs = getNeighbors(grid, w, h, curr).filter((n) => n !== prev);
        if (nbrs.length === 0) break;
        if (nbrs.length >= 2) {
          hitJunction = true;
          break;
        }
        prev = curr;
        curr = nbrs[0];
        if (getNeighbors(grid, w, h, curr).length >= 3) {
          hitJunction = true;
          break;
        }
        trail.push(curr);
      }

      if (hitJunction && trail.length <= maxSpurLen) {
        for (const p of trail) {
          grid[p] = 0;
        }
      }
    }
  }
}

/**
 * Traces continuous single-line pixel chains out of a thinned skeleton grid.
 * Prefers straight/collinear continuation through T/X intersections so strokes
 * remain natural single-line paths instead of breaking at every crossing.
 */
function traceSkeletonPaths(
  grid: Uint8Array,
  w: number,
  h: number,
  offsetX: number,
  offsetY: number,
  fullW: number,
  fullH: number
): NormalizedPoint[][] {
  const visitedEdges = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  const activePixels: number[] = [];
  const endpoints: number[] = [];
  for (let i = 0; i < grid.length; i++) {
    if (!grid[i]) continue;
    activePixels.push(i);
    const deg = getNeighbors(grid, w, h, i).length;
    if (deg === 1) endpoints.push(i);
  }

  const walkPath = (startIdx: number, firstNext?: number): number[] => {
    const chain: number[] = [startIdx];
    let curr = startIdx;
    let prevDirX = 0;
    let prevDirY = 0;

    if (firstNext !== undefined) {
      visitedEdges.add(edgeKey(curr, firstNext));
      prevDirX = (firstNext % w) - (curr % w);
      prevDirY = Math.floor(firstNext / w) - Math.floor(curr / w);
      curr = firstNext;
      chain.push(curr);
    }

    while (true) {
      const nbrs = getNeighbors(grid, w, h, curr).filter(
        (n) => !visitedEdges.has(edgeKey(curr, n))
      );
      if (nbrs.length === 0) break;

      let chosen = nbrs[0];
      if (nbrs.length > 1 && (prevDirX !== 0 || prevDirY !== 0)) {
        // Choose neighbor most aligned with current travel tangent
        let bestDot = -2;
        const pLen = Math.hypot(prevDirX, prevDirY) || 1;
        for (const n of nbrs) {
          const dx = (n % w) - (curr % w);
          const dy = Math.floor(n / w) - Math.floor(curr / w);
          const dLen = Math.hypot(dx, dy) || 1;
          const dot = (dx * prevDirX + dy * prevDirY) / (pLen * dLen);
          if (dot > bestDot) {
            bestDot = dot;
            chosen = n;
          }
        }
      }

      visitedEdges.add(edgeKey(curr, chosen));
      const newDx = (chosen % w) - (curr % w);
      const newDy = Math.floor(chosen / w) - Math.floor(curr / w);
      // Exponentially smoothed travel tangent for stable junction crossing
      prevDirX = prevDirX * 0.55 + newDx * 0.45;
      prevDirY = prevDirY * 0.55 + newDy * 0.45;
      curr = chosen;
      chain.push(curr);

      // Stop if we closed a loop back onto start
      if (curr === startIdx && chain.length > 3) break;
    }

    return chain;
  };

  const rawChains: number[][] = [];

  // 1. Start from all degree-1 endpoints first
  for (const ep of endpoints) {
    const nbrs = getNeighbors(grid, w, h, ep).filter(
      (n) => !visitedEdges.has(edgeKey(ep, n))
    );
    for (const n of nbrs) {
      if (visitedEdges.has(edgeKey(ep, n))) continue;
      const chain = walkPath(ep, n);
      if (chain.length >= 4) {
        rawChains.push(chain);
      }
    }
  }

  // 2. Pick up any remaining closed loops (O, 0, م, و, etc.) or interior branches
  // Sort active pixels top-to-bottom so loops start near their top apex
  for (const px of activePixels) {
    const nbrs = getNeighbors(grid, w, h, px).filter(
      (n) => !visitedEdges.has(edgeKey(px, n))
    );
    for (const n of nbrs) {
      if (visitedEdges.has(edgeKey(px, n))) continue;
      const chain = walkPath(px, n);
      if (chain.length >= 5) {
        rawChains.push(chain);
      }
    }
  }

  // Convert pixel indices to normalized [0..1] coordinates
  return rawChains.map((chain) =>
    chain.map((idx) => {
      const lx = idx % w;
      const ly = (idx - lx) / w;
      return {
        x: clamp01((offsetX + lx) / fullW),
        y: clamp01((offsetY + ly) / fullH),
      };
    })
  );
}

/**
 * Extracts single-line centerline strokes & dots directly from the rendered
 * English or Urdu Nastaliq glyph in the browser.
 */
export function extractCenterlineStrokes(
  item: LearningItem,
  trace: TracePath,
  aspect: CanvasAspectRatio,
  options: CenterlineOptions = {}
): CenterlineExtractionResult {
  const startedAt = performance.now();
  const alphaThreshold = options.alphaThreshold ?? 96;
  const simplifyEpsilon = options.simplifyEpsilon ?? 0.011;
  const cornerAngleDeg = options.cornerAngleDeg ?? 126;
  const detectDots = options.detectDots ?? true;
  const maxPointsPerStroke = options.maxPointsPerStroke ?? 15;

  const { canvas, width, height } = renderGlyphOffscreen(item, trace, aspect, 280);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { strokes: [], dotCount: 0, bodyCount: 0, elapsedMs: 0 };
  }

  const imgData = ctx.getImageData(0, 0, width, height).data;
  const binary = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    binary[i] = imgData[i * 4 + 3] >= alphaThreshold ? 1 : 0;
  }

  // Connected component labeling (8-connected BFS)
  const visited = new Uint8Array(width * height);
  interface Component {
    pixels: number[];
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    cx: number;
    cy: number;
  }
  const components: Component[] = [];
  const queue = new Int32Array(width * height);

  for (let i = 0; i < width * height; i++) {
    if (!binary[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    const pixels: number[] = [];
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    let sumX = 0;
    let sumY = 0;

    while (head < tail) {
      const curr = queue[head++];
      pixels.push(curr);
      const x = curr % width;
      const y = (curr - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      sumX += x;
      sumY += y;

      for (let d = 0; d < 8; d++) {
        const nx = x + DX8[d];
        const ny = y + DY8[d];
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
          const nIdx = ny * width + nx;
          if (binary[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    if (pixels.length < 8) continue; // Ignore anti-aliasing dust
    components.push({
      pixels,
      minX,
      maxX,
      minY,
      maxY,
      cx: sumX / pixels.length,
      cy: sumY / pixels.length,
    });
  }

  const unit = Math.min(width, height);
  const isUrdu = item.language === 'ur';

  interface DraftStroke {
    isDot: boolean;
    points: NormalizedPoint[];
    sortX: number;
    sortY: number;
  }
  const bodyDrafts: DraftStroke[] = [];
  const dotDrafts: DraftStroke[] = [];

  for (const comp of components) {
    const bw = comp.maxX - comp.minX + 1;
    const bh = comp.maxY - comp.minY + 1;
    const maxDim = Math.max(bw, bh);
    const minDim = Math.max(1, Math.min(bw, bh));
    const fillRatio = comp.pixels.length / (bw * bh);

    // Compact diamond/circle blob -> Urdu nuqta or English i/j dot
    const isCompactDot =
      detectDots &&
      maxDim <= unit * 0.105 &&
      maxDim / minDim <= 2.0 &&
      fillRatio >= 0.36;

    if (isCompactDot) {
      const dotPt: NormalizedPoint = {
        x: clamp01(comp.cx / width),
        y: clamp01(comp.cy / height),
      };
      dotDrafts.push({
        isDot: true,
        points: [dotPt],
        sortX: dotPt.x,
        sortY: dotPt.y,
      });
      continue;
    }

    // Pad tight bounding box by 2px so Zhang-Suen boundary loop stays safe
    const pad = 2;
    const cw = bw + pad * 2;
    const ch = bh + pad * 2;
    const subGrid = new Uint8Array(cw * ch);
    for (const p of comp.pixels) {
      const gx = p % width;
      const gy = (p - gx) / width;
      const lx = gx - comp.minX + pad;
      const ly = gy - comp.minY + pad;
      subGrid[ly * cw + lx] = 1;
    }

    zhangSuenThin(subGrid, cw, ch);
    pruneShortSpurs(subGrid, cw, ch, Math.max(4, Math.round(unit * 0.022)));

    const traced = traceSkeletonPaths(
      subGrid,
      cw,
      ch,
      comp.minX - pad,
      comp.minY - pad,
      width,
      height
    );

    for (const rawPts of traced) {
      if (polylineLength(rawPts) < 0.022) continue;

      let simplified = simplifyPolyline(rawPts, simplifyEpsilon);
      if (simplified.length > maxPointsPerStroke) {
        simplified = resamplePolyline(simplified, maxPointsPerStroke);
      }
      if (simplified.length < 2) continue;

      let withCorners = detectSharpCorners(simplified, cornerAngleDeg);

      // Natural initial direction heuristic:
      // Vertical-dominant strokes go top-to-bottom; horizontal strokes follow script direction (RTL Urdu / LTR English)
      const first = withCorners[0];
      const last = withCorners[withCorners.length - 1];
      const dx = last.x - first.x;
      const dy = last.y - first.y;
      const isMostlyVertical = Math.abs(dy) > Math.abs(dx) * 1.25;
      const shouldReverse = isMostlyVertical
        ? dy < -0.02
        : isUrdu
        ? dx > 0.02
        : dx < -0.02;

      if (shouldReverse) {
        withCorners = reverseStrokePoints({
          id: 'tmp',
          strokeIndex: 0,
          points: withCorners,
        }).points;
      }

      const avgX = withCorners.reduce((s, p) => s + p.x, 0) / withCorners.length;
      const avgY = withCorners.reduce((s, p) => s + p.y, 0) / withCorners.length;
      bodyDrafts.push({
        isDot: false,
        points: withCorners,
        sortX: isUrdu ? Math.max(...withCorners.map((p) => p.x)) : Math.min(...withCorners.map((p) => p.x)),
        sortY: avgY + avgX * 0.001,
      });
    }
  }

  // Reading order sort: Urdu right-to-left (highest X first); English left-to-right, top-to-bottom
  bodyDrafts.sort((a, b) => {
    if (isUrdu) {
      if (Math.abs(b.sortX - a.sortX) > 0.06) return b.sortX - a.sortX;
      return a.sortY - b.sortY;
    }
    if (Math.abs(a.sortX - b.sortX) > 0.08) return a.sortX - b.sortX;
    return a.sortY - b.sortY;
  });

  dotDrafts.sort((a, b) => {
    if (isUrdu) return b.sortX - a.sortX || a.sortY - b.sortY;
    return a.sortX - b.sortX || a.sortY - b.sortY;
  });

  // Merge accidentally split near-touching tiny fragments if > 24 strokes
  const combined = [...bodyDrafts, ...dotDrafts];
  const uidPrefix = `${item.id}-auto-${Date.now().toString(36).slice(-4)}`;

  const strokes: TraceStroke[] = combined.map((draft, idx) => ({
    id: `${uidPrefix}-${idx}`,
    strokeIndex: idx,
    points: draft.points,
    isDot: draft.isDot,
    directionHint: draft.isDot
      ? isUrdu
        ? 'Nuqta dot'
        : 'Dot'
      : inferBasicDirectionHint(draft.points, isUrdu),
  }));

  return {
    strokes,
    dotCount: dotDrafts.length,
    bodyCount: bodyDrafts.length,
    elapsedMs: Math.round(performance.now() - startedAt),
  };
}

function inferBasicDirectionHint(points: NormalizedPoint[], isUrdu: boolean): string {
  if (points.length < 2) return 'Tap dot';
  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const hasCorner = points.some((p, i) => i > 0 && i < points.length - 1 && p.corner);

  if (distance(start, end) < 0.05 && points.length >= 4) {
    return 'Trace closed loop smoothly';
  }
  if (hasCorner) {
    return isUrdu ? 'Follow curve into sharp bend' : 'Draw cleanly through sharp bend';
  }
  if (Math.abs(dy) > Math.abs(dx) * 1.4) {
    return dy >= 0 ? 'Pull down along stroke' : 'Pull upward along stroke';
  }
  if (Math.abs(dx) > Math.abs(dy) * 1.4) {
    return dx < 0 ? 'Sweep right to left' : 'Sweep left to right';
  }
  return dx < 0 ? 'Curve down and left' : 'Curve down and right';
}

/**
 * Renders an annotated snapshot of the glyph + numbered candidate strokes so
 * Gemini can visually inspect exact geometry and return optimal writing order,
 * reversals, sharp corners, and kid-friendly callouts.
 */
function renderAnnotatedCandidatePng(
  item: LearningItem,
  trace: TracePath,
  aspect: CanvasAspectRatio,
  strokes: TraceStroke[]
): string {
  const { canvas, width, height } = renderGlyphOffscreen(item, trace, aspect, 360);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Composite white archival background behind faded glyph
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const octx = out.getContext('2d');
  if (!octx) return '';

  octx.fillStyle = '#FBF9F5';
  octx.fillRect(0, 0, width, height);
  octx.save();
  octx.globalAlpha = 0.25;
  octx.drawImage(canvas, 0, 0);
  octx.restore();

  strokes.forEach((stroke, idx) => {
    const color = PREVIEW_COLORS[idx % PREVIEW_COLORS.length];
    octx.save();
    octx.strokeStyle = color;
    octx.fillStyle = color;
    octx.lineWidth = 4;
    octx.lineCap = 'round';
    octx.lineJoin = 'round';

    if (stroke.isDot || stroke.points.length === 1) {
      const p = stroke.points[0];
      octx.beginPath();
      octx.arc(p.x * width, p.y * height, 8, 0, Math.PI * 2);
      octx.fill();
    } else {
      traceSmoothCurveOnContext(octx, stroke.points, width, height);
      octx.stroke();
    }

    // Draw numbered start badge (0-based originalIndex for unambiguous AI mapping)
    const start = stroke.points[0];
    if (start) {
      const sx = start.x * width;
      const sy = start.y * height;
      octx.beginPath();
      octx.arc(sx, sy, 11, 0, Math.PI * 2);
      octx.fillStyle = color;
      octx.fill();
      octx.lineWidth = 2;
      octx.strokeStyle = '#FFFFFF';
      octx.stroke();
      octx.fillStyle = '#FFFFFF';
      octx.font = 'bold 11px sans-serif';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillText(String(idx), sx, sy + 0.5);
    }
    octx.restore();
  });

  return out.toDataURL('image/png');
}

export interface GeminiStrokeAssistResult {
  strokes: TraceStroke[];
  notes?: string;
}

/**
 * Calls server-side `/api/gemini/stroke-assist` (gemini-4-hydrogen) to order
 * extracted strokes pedagogically, flip backwards directions, flag sharp corners,
 * and generate child-friendly step callouts.
 */
export async function assistStrokeOrderWithGemini(
  item: LearningItem,
  trace: TracePath,
  aspect: CanvasAspectRatio,
  candidateStrokes: TraceStroke[]
): Promise<GeminiStrokeAssistResult> {
  if (candidateStrokes.length === 0) {
    throw new Error('Generate or draw at least one stroke before running AI Stroke-Order Assist.');
  }

  const imageBase64 = renderAnnotatedCandidatePng(item, trace, aspect, candidateStrokes);

  const response = await fetch('/api/gemini/stroke-assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageBase64,
      symbol: trace.guideText || item.symbol,
      label: item.label,
      language: item.language,
      moduleType: item.moduleType,
      strokes: candidateStrokes.map((s, idx) => ({
        index: idx,
        isDot: Boolean(s.isDot) || s.points.length === 1,
        start: s.points[0],
        end: s.points[s.points.length - 1],
        points: s.points,
      })),
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof payload.error === 'string'
        ? payload.error
        : `Stroke-order assist failed (${response.status}).`
    );
  }

  const orderedSpec = Array.isArray(payload.orderedStrokes)
    ? (payload.orderedStrokes as Array<{
        originalIndex: number;
        reverse?: boolean;
        isDot?: boolean;
        directionHint?: string;
        cornerPointIndices?: number[];
      }>)
    : [];

  const usedIndices = new Set<number>();
  const finalStrokes: TraceStroke[] = [];

  for (const spec of orderedSpec) {
    const idx = spec.originalIndex;
    if (
      typeof idx !== 'number' ||
      idx < 0 ||
      idx >= candidateStrokes.length ||
      usedIndices.has(idx)
    ) {
      continue;
    }
    usedIndices.add(idx);

    let stroke = {
      ...candidateStrokes[idx],
      points: candidateStrokes[idx].points.map((p) => ({ ...p })),
    };

    if (spec.reverse && !stroke.isDot && stroke.points.length > 1) {
      stroke = reverseStrokePoints(stroke);
    }

    if (Array.isArray(spec.cornerPointIndices) && stroke.points.length >= 3) {
      const cornerSet = new Set(spec.cornerPointIndices);
      stroke.points = stroke.points.map((p, pIdx) => {
        const isInterior = pIdx > 0 && pIdx < stroke.points.length - 1;
        if (isInterior && (cornerSet.has(pIdx) || p.corner)) {
          return { x: p.x, y: p.y, corner: true };
        }
        return { x: p.x, y: p.y };
      });
    }

    finalStrokes.push({
      ...stroke,
      strokeIndex: finalStrokes.length,
      isDot: Boolean(spec.isDot) || stroke.points.length === 1,
      directionHint:
        typeof spec.directionHint === 'string' && spec.directionHint.trim()
          ? spec.directionHint.trim()
          : stroke.directionHint,
    });
  }

  // Append any stroke index Gemini omitted so geometry is never silently lost
  for (let i = 0; i < candidateStrokes.length; i++) {
    if (!usedIndices.has(i)) {
      finalStrokes.push({
        ...candidateStrokes[i],
        strokeIndex: finalStrokes.length,
      });
    }
  }

  return {
    strokes: finalStrokes,
    notes: typeof payload.notes === 'string' ? payload.notes : undefined,
  };
}
