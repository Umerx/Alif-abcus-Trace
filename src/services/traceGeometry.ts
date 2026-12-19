import {
  CanvasAspectMode,
  CanvasAspectRatio,
  LearningItem,
  NormalizedPoint,
  StrokeWidthPreset,
  TraceCurveMode,
  TracePath,
  TraceStroke,
} from '../types/curriculum';

export interface CanvasPoint {
  x: number;
  y: number;
  corner?: boolean;
}

export interface StrokeVisualMetrics {
  runwayOuterWidth: number;
  runwayInnerWidth: number;
  completedInkWidth: number;
  corridorInkWidth: number;
  freehandInkWidth: number;
  dashedGuideWidth: number;
  demoRibbonWidth: number;
  puckRadius: number;
  dotRadius: number;
  completedDotRadius: number;
  upcomingDotRadius: number;
  authorStrokeWidth: number;
  vertexDotRadius: number;
}

export interface CameraViewport {
  zoom: number; // 0.5..6.0
  panX: number; // normalized offset from center (0 = centered)
  panY: number; // normalized offset from center (0 = centered)
}

export const MIN_CANVAS_ZOOM = 0.5;
export const MAX_CANVAS_ZOOM = 6.0;

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function clamp01(val: number): number {
  return Math.max(0, Math.min(1, Number(val.toFixed(4))));
}

export function getAutoCanvasAspect(
  item: Pick<LearningItem, 'moduleType' | 'symbol'>
): CanvasAspectRatio {
  if (item.moduleType !== 'word') return '1:1';
  const charCount = Array.from((item.symbol ?? '').trim()).length;
  return charCount > 6 ? '16:9' : '4:3';
}

export function normalizeCanvasAspect(
  aspect?: CanvasAspectRatio | CanvasAspectMode | string
): CanvasAspectRatio | undefined {
  if (aspect === '1:1' || aspect === '4:3' || aspect === '16:9') return aspect;
  if (aspect === 'square') return '1:1';
  if (aspect === 'wide') return '16:9';
  return undefined;
}

export function toLegacyCanvasAspect(
  aspect?: CanvasAspectRatio | CanvasAspectMode
): CanvasAspectMode {
  const norm = normalizeCanvasAspect(aspect);
  return norm === '4:3' || norm === '16:9' ? 'wide' : 'square';
}

export function resolveCanvasAspect(
  item: Pick<LearningItem, 'moduleType' | 'symbol'>,
  trace?: Pick<TracePath, 'canvasAspect'>
): CanvasAspectRatio {
  return normalizeCanvasAspect(trace?.canvasAspect) ?? getAutoCanvasAspect(item);
}

export function aspectRatioToNumber(aspect: CanvasAspectRatio | CanvasAspectMode): number {
  const norm = normalizeCanvasAspect(aspect) ?? '1:1';
  switch (norm) {
    case '4:3':
      return 4 / 3;
    case '16:9':
      return 16 / 9;
    default:
      return 1;
  }
}

export const HANDWRITING_BASELINES = [0.2, 0.5, 0.72, 0.85] as const;

export interface GuideTextLayout {
  fontSize: number;
  fontString: string;
  centerX: number;
  centerY: number;
  direction: 'rtl' | 'ltr';
}

/**
 * Single source of truth for sizing and placing the background ghost glyph/word
 * across both Parent Trace Studio and Child Tracing Mode so authored strokes
 * never drift visually between modes or screen sizes.
 */
export function resolveGuideTextLayout(
  ctx: CanvasRenderingContext2D,
  params: {
    text: string;
    isUrdu: boolean;
    width: number;
    height: number;
    fontFamily: string;
    guideScale?: number;
  }
): GuideTextLayout {
  const { text, isUrdu, width, height, fontFamily } = params;
  const scale = params.guideScale && params.guideScale > 0 ? params.guideScale : 1.0;
  const unit = Math.min(width, height);
  const len = Array.from((text ?? '').trim()).length;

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

  const fontWeight = isUrdu ? '400' : '700';
  let fontSize = Math.max(12, Math.round(baseSize * scale));
  let fontString = `${fontWeight} ${fontSize}px ${fontFamily}`;

  ctx.save();
  ctx.font = fontString;
  const measured = ctx.measureText(text).width;
  ctx.restore();

  const maxAllowWidth = width * 0.84;
  if (measured > maxAllowWidth && measured > 0) {
    fontSize = Math.max(12, Math.floor(fontSize * (maxAllowWidth / measured)));
    fontString = `${fontWeight} ${fontSize}px ${fontFamily}`;
  }

  return {
    fontSize,
    fontString,
    centerX: width / 2,
    centerY: isUrdu ? height * 0.5 : height * 0.52,
    direction: isUrdu ? 'rtl' : 'ltr',
  };
}

export function getStrokeVisualMetrics(
  width: number,
  height: number,
  preset: StrokeWidthPreset = 'medium',
  strokeWidthRatioOverride?: number
): StrokeVisualMetrics {
  const base = Math.min(width, height);
  const overrideScale =
    typeof strokeWidthRatioOverride === 'number' && strokeWidthRatioOverride > 0
      ? clamp(strokeWidthRatioOverride / 0.052, 0.72, 1.55)
      : 1;
  const s = (ratio: number, minPx = 2) => Math.max(minPx, base * ratio * overrideScale);

  if (preset === 'thin') {
    return {
      runwayOuterWidth: s(0.056, 4),
      runwayInnerWidth: s(0.04, 3),
      completedInkWidth: s(0.032, 2.5),
      corridorInkWidth: s(0.025, 2),
      freehandInkWidth: s(0.026, 2),
      dashedGuideWidth: Math.max(1.5, base * 0.0034),
      demoRibbonWidth: s(0.026, 2),
      puckRadius: Math.max(6, base * 0.034),
      dotRadius: Math.max(5, base * 0.033),
      completedDotRadius: Math.max(4, base * 0.026),
      upcomingDotRadius: Math.max(3.5, base * 0.021),
      authorStrokeWidth: s(0.011, 2),
      vertexDotRadius: Math.max(2.5, base * 0.006),
    };
  }
  if (preset === 'bold') {
    return {
      runwayOuterWidth: s(0.094, 5),
      runwayInnerWidth: s(0.07, 4),
      completedInkWidth: s(0.058, 3.5),
      corridorInkWidth: s(0.046, 3),
      freehandInkWidth: s(0.046, 3),
      dashedGuideWidth: Math.max(1.8, base * 0.0046),
      demoRibbonWidth: s(0.044, 3),
      puckRadius: Math.max(7, base * 0.048),
      dotRadius: Math.max(6, base * 0.044),
      completedDotRadius: Math.max(5, base * 0.036),
      upcomingDotRadius: Math.max(4, base * 0.028),
      authorStrokeWidth: s(0.018, 2.5),
      vertexDotRadius: Math.max(3, base * 0.0075),
    };
  }
  return {
    runwayOuterWidth: s(0.074, 4.5),
    runwayInnerWidth: s(0.054, 3.5),
    completedInkWidth: s(0.044, 3),
    corridorInkWidth: s(0.035, 2.5),
    freehandInkWidth: s(0.035, 2.5),
    dashedGuideWidth: Math.max(1.5, base * 0.004),
    demoRibbonWidth: s(0.034, 2.5),
    puckRadius: Math.max(6.5, base * 0.042),
    dotRadius: Math.max(5.5, base * 0.038),
    completedDotRadius: Math.max(4.5, base * 0.031),
    upcomingDotRadius: Math.max(4, base * 0.024),
    authorStrokeWidth: s(0.014, 2),
    vertexDotRadius: Math.max(2.75, base * 0.0068),
  };
}

export function clampPanOffset(
  pan: { x: number; y: number },
  zoom: number
): { x: number; y: number } {
  // Generous pan bounds at 400%-600% magnification so Urdu nuqta & edges stay reachable
  const maxPan = zoom > 1 ? Math.min(0.85, 0.52 - 0.12 / zoom + 0.34) : 0.25;
  return {
    x: Number(clamp(pan.x, -maxPan, maxPan).toFixed(4)),
    y: Number(clamp(pan.y, -maxPan, maxPan).toFixed(4)),
  };
}

export function normalizePoint(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  viewport: CameraViewport = { zoom: 1, panX: 0, panY: 0 }
): NormalizedPoint {
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const z = Math.max(0.25, viewport.zoom);
  const x = (sx - w / 2) / (z * w) + 0.5 + viewport.panX;
  const y = (sy - h / 2) / (z * h) + 0.5 + viewport.panY;
  return { x: clamp01(x), y: clamp01(y) };
}

export function worldToScreenPoint(
  pt: NormalizedPoint,
  width: number,
  height: number,
  viewport: CameraViewport = { zoom: 1, panX: 0, panY: 0 }
): CanvasPoint {
  return {
    x: width / 2 + (pt.x - 0.5 - viewport.panX) * width * viewport.zoom,
    y: height / 2 + (pt.y - 0.5 - viewport.panY) * height * viewport.zoom,
    corner: pt.corner,
  };
}

export function denormalizePoint(
  pt: NormalizedPoint,
  width: number,
  height: number
): CanvasPoint {
  return {
    x: pt.x * width,
    y: pt.y * height,
    corner: pt.corner,
  };
}

export function distance(a: NormalizedPoint, b: NormalizedPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function polylineLength(points: NormalizedPoint[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance(points[i - 1], points[i]);
  }
  return total;
}

/**
 * Splits a stroke's vertices into continuous smooth sub-chains separated at any
 * interior vertex marked with `corner: true`. Each sub-chain begins and ends on
 * an endpoint or sharp corner, guaranteeing crisp cusp bends without rounding
 * or overshoot across sharp angles (e.g., V, L, 7, د, ک, Nastaliq hooks).
 */
export function splitSmoothSubchains(points: CanvasPoint[]): CanvasPoint[][] {
  if (points.length <= 2) return [points];
  const chains: CanvasPoint[][] = [];
  let current: CanvasPoint[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    current.push(pt);
    const isInterior = i > 0 && i < points.length - 1;
    if (isInterior && pt.corner) {
      chains.push(current);
      current = [pt];
    }
  }
  if (current.length > 0) {
    chains.push(current);
  }
  return chains;
}

/**
 * Draws a piece-wise smooth Catmull-Rom curve through normalized vertices on a
 * CanvasRenderingContext2D, honoring sharp-bend cusp vertices (`corner: true`)
 * so a single stroke can execute sharp turns cleanly without splitting.
 */
export function traceSmoothCurveOnContext(
  ctx: CanvasRenderingContext2D,
  points: NormalizedPoint[],
  width: number,
  height: number,
  tension = 0.5
): void {
  if (points.length === 0) return;
  const pts = points.map((p) => denormalizePoint(p, width, height));
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);

  if (pts.length === 1) {
    ctx.lineTo(pts[0].x, pts[0].y);
    return;
  }

  const subchains = splitSmoothSubchains(pts);
  for (const chain of subchains) {
    if (chain.length < 2) continue;
    if (chain.length === 2) {
      ctx.lineTo(chain[1].x, chain[1].y);
      continue;
    }

    for (let i = 0; i < chain.length - 1; i++) {
      const p0 = i === 0 ? chain[0] : chain[i - 1];
      const p1 = chain[i];
      const p2 = chain[i + 1];
      const p3 = i + 2 < chain.length ? chain[i + 2] : p2;

      const cp1x = p1.x + ((p2.x - p0.x) / 6) * tension * 2;
      const cp1y = p1.y + ((p2.y - p0.y) / 6) * tension * 2;
      const cp2x = p2.x - ((p3.x - p1.x) / 6) * tension * 2;
      const cp2y = p2.y - ((p3.y - p1.y) / 6) * tension * 2;

      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
    }
  }
}

/**
 * Resamples a polyline into evenly spaced points along arc length.
 * Preserves sharp corners (`corner: true`) on the closest resampled vertices.
 */
export function resamplePolyline(
  points: NormalizedPoint[],
  count: number
): NormalizedPoint[] {
  if (points.length === 0) return [];
  if (points.length === 1 || count <= 1) return [{ x: points[0].x, y: points[0].y }];

  const totalLen = polylineLength(points);
  if (totalLen < 0.0001) return [{ x: points[0].x, y: points[0].y }];

  const cornerPositions: Array<{ frac: number; pt: NormalizedPoint }> = [];
  let walk = 0;
  for (let i = 1; i < points.length; i++) {
    walk += distance(points[i - 1], points[i]);
    if (i < points.length - 1 && points[i].corner) {
      cornerPositions.push({ frac: walk / totalLen, pt: points[i] });
    }
  }

  const result: NormalizedPoint[] = [{ x: points[0].x, y: points[0].y }];
  const step = totalLen / (count - 1);
  let accumulated = 0;
  let segStart = points[0];
  let idx = 1;

  while (idx < points.length && result.length < count) {
    const segEnd = points[idx];
    const segLen = distance(segStart, segEnd);
    if (accumulated + segLen >= step) {
      const ratio = (step - accumulated) / Math.max(segLen, 1e-6);
      const nx = segStart.x + (segEnd.x - segStart.x) * ratio;
      const ny = segStart.y + (segEnd.y - segStart.y) * ratio;
      const nextPt: NormalizedPoint = { x: clamp01(nx), y: clamp01(ny) };
      result.push(nextPt);
      segStart = nextPt;
      accumulated = 0;
    } else {
      accumulated += segLen;
      segStart = segEnd;
      idx++;
    }
  }

  while (result.length < count) {
    const last = points[points.length - 1];
    result.push({ x: last.x, y: last.y });
  }

  // Re-anchor preserved sharp corners onto the nearest interior resampled vertex
  for (const c of cornerPositions) {
    const targetIdx = Math.max(1, Math.min(count - 2, Math.round(c.frac * (count - 1))));
    result[targetIdx] = { x: c.pt.x, y: c.pt.y, corner: true };
  }

  return result;
}

/**
 * Automatically detects sharp bends along a polyline where the interior angle
 * between adjacent segments is sharper than `maxCornerAngleDeg` (default 125°).
 */
export function detectSharpCorners(
  points: NormalizedPoint[],
  maxCornerAngleDeg = 125
): NormalizedPoint[] {
  if (points.length < 3) return points.map((p) => ({ x: p.x, y: p.y }));
  const cosThreshold = Math.cos((maxCornerAngleDeg * Math.PI) / 180);

  return points.map((pt, i) => {
    if (i === 0 || i === points.length - 1) {
      return { x: pt.x, y: pt.y };
    }
    const prev = points[i - 1];
    const next = points[i + 1];
    const v1x = prev.x - pt.x;
    const v1y = prev.y - pt.y;
    const v2x = next.x - pt.x;
    const v2y = next.y - pt.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 0.004 || len2 < 0.004) {
      return pt.corner ? { x: pt.x, y: pt.y, corner: true } : { x: pt.x, y: pt.y };
    }
    const dot = (v1x * v2x + v1y * v2y) / (len1 * len2);
    // Larger dot product = smaller interior angle (e.g. 90° -> dot=0, 60° -> dot=0.5, 180° -> dot=-1)
    const isSharp = dot > cosThreshold;
    return isSharp || pt.corner ? { x: pt.x, y: pt.y, corner: true } : { x: pt.x, y: pt.y };
  });
}

/**
 * Ramer-Douglas-Peucker simplification to keep recorded trace JSON compact and clean.
 */
export function simplifyPolyline(
  points: NormalizedPoint[],
  epsilon = 0.008
): NormalizedPoint[] {
  if (points.length <= 2) return points;

  const first = points[0];
  const last = points[points.length - 1];
  let maxDist = 0;
  let maxIdx = 0;

  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolyline(points.slice(0, maxIdx + 1), epsilon);
    const right = simplifyPolyline(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

export function perpendicularDistance(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const mag = Math.hypot(dx, dy);
  if (mag < 1e-6) return distance(p, a);
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (mag * mag)));
  const proj = { x: a.x + u * dx, y: a.y + u * dy };
  return distance(p, proj);
}

export function projectPointOnSegment(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint
): { point: NormalizedPoint; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const magSq = dx * dx + dy * dy;
  if (magSq < 1e-8) {
    return { point: { x: a.x, y: a.y }, dist: distance(p, a) };
  }
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / magSq));
  const proj = { x: clamp01(a.x + u * dx), y: clamp01(a.y + u * dy) };
  return { point: proj, dist: distance(p, proj) };
}

/**
 * Reverses a stroke's point order while keeping interior corner flags intact.
 */
export function reverseStrokePoints(stroke: TraceStroke): TraceStroke {
  if (stroke.isDot || stroke.points.length <= 1) return stroke;
  const reversed = [...stroke.points].reverse().map((p, idx, arr) => {
    const isInterior = idx > 0 && idx < arr.length - 1;
    return isInterior && p.corner ? { x: p.x, y: p.y, corner: true } : { x: p.x, y: p.y };
  });
  return { ...stroke, points: reversed };
}

/**
 * Splits a stroke into two sequential strokes at interior vertex `splitPointIdx`.
 */
export function splitStrokeAtVertex(
  stroke: TraceStroke,
  splitPointIdx: number
): [TraceStroke, TraceStroke] | null {
  if (stroke.isDot || stroke.points.length < 3) return null;
  if (splitPointIdx <= 0 || splitPointIdx >= stroke.points.length - 1) return null;

  const firstPts = stroke.points.slice(0, splitPointIdx + 1).map((p, i, arr) =>
    i > 0 && i < arr.length - 1 && p.corner ? { x: p.x, y: p.y, corner: true } : { x: p.x, y: p.y }
  );
  const secondPts = stroke.points.slice(splitPointIdx).map((p, i, arr) =>
    i > 0 && i < arr.length - 1 && p.corner ? { x: p.x, y: p.y, corner: true } : { x: p.x, y: p.y }
  );

  const s1: TraceStroke = {
    ...stroke,
    points: firstPts,
  };
  const s2: TraceStroke = {
    id: `${stroke.id}-split-${Date.now().toString(36).slice(-4)}`,
    strokeIndex: stroke.strokeIndex + 1,
    points: secondPts,
    directionHint: stroke.directionHint ? `${stroke.directionHint} (part 2)` : undefined,
    isDot: false,
  };
  return [s1, s2];
}

/**
 * Joins two non-dot strokes into one continuous stroke, marking the junction
 * as a sharp corner if they meet cleanly or when `sharpJoin` is true.
 */
export function joinTwoStrokes(
  first: TraceStroke,
  second: TraceStroke,
  sharpJoin = true
): TraceStroke | null {
  if (first.isDot || second.isDot) return null;
  if (first.points.length === 0 || second.points.length === 0) return null;

  const aPts = first.points.map((p) => ({ ...p }));
  const bPts = second.points.map((p) => ({ ...p }));
  const endA = aPts[aPts.length - 1];
  const startB = bPts[0];

  let merged: NormalizedPoint[];
  if (distance(endA, startB) < 0.018) {
    const junction: NormalizedPoint = {
      x: clamp01((endA.x + startB.x) / 2),
      y: clamp01((endA.y + startB.y) / 2),
      ...(sharpJoin ? { corner: true } : {}),
    };
    merged = [...aPts.slice(0, -1), junction, ...bPts.slice(1)];
  } else {
    const endAMarked: NormalizedPoint = sharpJoin ? { ...endA, corner: true } : { x: endA.x, y: endA.y };
    const startBMarked: NormalizedPoint = sharpJoin ? { ...startB, corner: true } : { x: startB.x, y: startB.y };
    merged = [...aPts.slice(0, -1), endAMarked, startBMarked, ...bPts.slice(1)];
  }

  // Strip corner flag from outer endpoints
  merged = merged.map((p, idx, arr) =>
    idx > 0 && idx < arr.length - 1 && p.corner ? { x: p.x, y: p.y, corner: true } : { x: p.x, y: p.y }
  );

  return {
    ...first,
    points: merged,
    isDot: false,
  };
}

/**
 * Magnetic snap helper for dragged anchor vertices: snaps to horizontal
 * handwriting baselines (cap, mid, base, descender), vertical center, or
 * endpoints of other strokes within `snapThresholdPx` screen pixels.
 */
export interface SnapGuideResult {
  point: NormalizedPoint;
  snapX?: number;
  snapY?: number;
}

const HORIZONTAL_GUIDES: readonly number[] = HANDWRITING_BASELINES;
const VERTICAL_GUIDES = [0.5];

export function snapPointToGuides(
  rawPt: NormalizedPoint,
  strokes: TraceStroke[],
  activeStrokeIdx: number,
  activePointIdx: number,
  width: number,
  height: number,
  zoom: number,
  snapThresholdPx = 8
): SnapGuideResult {
  const scaleX = Math.max(1, width) * Math.max(0.25, zoom);
  const scaleY = Math.max(1, height) * Math.max(0.25, zoom);

  let bestX = rawPt.x;
  let bestXDist = snapThresholdPx + 1;
  let snapX: number | undefined;

  let bestY = rawPt.y;
  let bestYDist = snapThresholdPx + 1;
  let snapY: number | undefined;

  for (const gx of VERTICAL_GUIDES) {
    const dPx = Math.abs(rawPt.x - gx) * scaleX;
    if (dPx <= snapThresholdPx && dPx < bestXDist) {
      bestX = gx;
      bestXDist = dPx;
      snapX = gx;
    }
  }

  for (const gy of HORIZONTAL_GUIDES) {
    const dPx = Math.abs(rawPt.y - gy) * scaleY;
    if (dPx <= snapThresholdPx && dPx < bestYDist) {
      bestY = gy;
      bestYDist = dPx;
      snapY = gy;
    }
  }

  // Also snap to endpoints of neighboring strokes for crisp joins
  for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
    const pts = strokes[sIdx].points;
    if (pts.length === 0) continue;
    const candidateIndices = pts.length === 1 ? [0] : [0, pts.length - 1];
    for (const pIdx of candidateIndices) {
      if (sIdx === activeStrokeIdx && pIdx === activePointIdx) continue;
      const target = pts[pIdx];
      const dxPx = Math.abs(rawPt.x - target.x) * scaleX;
      const dyPx = Math.abs(rawPt.y - target.y) * scaleY;
      if (dxPx <= snapThresholdPx && dxPx < bestXDist) {
        bestX = target.x;
        bestXDist = dxPx;
        snapX = target.x;
      }
      if (dyPx <= snapThresholdPx && dyPx < bestYDist) {
        bestY = target.y;
        bestYDist = dyPx;
        snapY = target.y;
      }
    }
  }

  return {
    point: {
      x: clamp01(bestX),
      y: clamp01(bestY),
      ...(rawPt.corner ? { corner: true } : {}),
    },
    snapX,
    snapY,
  };
}

/**
 * Urdu Nuqta & Harakat Quick-Stamp presets centered on the current viewport.
 */
export type UrduStampType =
  | 'nuqta-1'
  | 'nuqta-2'
  | 'nuqta-3-up'
  | 'nuqta-3-down'
  | 'toay'
  | 'zabar'
  | 'zer'
  | 'pesh'
  | 'tashdeed'
  | 'madd';

export function createUrduStampStrokes(
  stamp: UrduStampType,
  itemId: string,
  baseStrokeIndex: number,
  center: { x: number; y: number },
  scale = 1
): TraceStroke[] {
  const cx = clamp01(center.x);
  const cy = clamp01(center.y);
  const s = clamp(scale, 0.35, 1.4);
  const uid = `${itemId}-stamp-${Date.now().toString(36).slice(-4)}`;
  const pt = (dx: number, dy: number, corner?: boolean): NormalizedPoint => ({
    x: clamp01(cx + dx * s),
    y: clamp01(cy + dy * s),
    ...(corner ? { corner: true } : {}),
  });

  switch (stamp) {
    case 'nuqta-1':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: true,
          directionHint: 'Single nuqta dot',
          points: [pt(0, 0)],
        },
      ];
    case 'nuqta-2':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: true,
          directionHint: 'Right nuqta dot',
          points: [pt(0.028, 0)],
        },
        {
          id: `${uid}-1`,
          strokeIndex: baseStrokeIndex + 1,
          isDot: true,
          directionHint: 'Left nuqta dot',
          points: [pt(-0.028, 0)],
        },
      ];
    case 'nuqta-3-up':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: true,
          directionHint: 'Top nuqta dot',
          points: [pt(0, -0.026)],
        },
        {
          id: `${uid}-1`,
          strokeIndex: baseStrokeIndex + 1,
          isDot: true,
          directionHint: 'Bottom-right nuqta dot',
          points: [pt(0.028, 0.018)],
        },
        {
          id: `${uid}-2`,
          strokeIndex: baseStrokeIndex + 2,
          isDot: true,
          directionHint: 'Bottom-left nuqta dot',
          points: [pt(-0.028, 0.018)],
        },
      ];
    case 'nuqta-3-down':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: true,
          directionHint: 'Top-right nuqta dot',
          points: [pt(0.028, -0.018)],
        },
        {
          id: `${uid}-1`,
          strokeIndex: baseStrokeIndex + 1,
          isDot: true,
          directionHint: 'Top-left nuqta dot',
          points: [pt(-0.028, -0.018)],
        },
        {
          id: `${uid}-2`,
          strokeIndex: baseStrokeIndex + 2,
          isDot: true,
          directionHint: 'Bottom nuqta dot',
          points: [pt(0, 0.026)],
        },
      ];
    case 'toay':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: false,
          directionHint: 'Small Toay stem down and loop right',
          points: [
            pt(-0.01, -0.055),
            pt(-0.01, 0.025, true),
            pt(0.028, -0.008),
            pt(0.042, 0.022),
            pt(-0.025, 0.032),
          ],
        },
      ];
    case 'zabar':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: false,
          directionHint: 'Zabar diagonal stroke above',
          points: [pt(0.035, -0.018), pt(-0.035, 0.018)],
        },
      ];
    case 'zer':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: false,
          directionHint: 'Zer diagonal stroke below',
          points: [pt(0.035, -0.018), pt(-0.035, 0.018)],
        },
      ];
    case 'pesh':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: false,
          directionHint: 'Pesh small loop and tail',
          points: [
            pt(0.015, -0.01),
            pt(0.0, -0.032),
            pt(-0.02, -0.01),
            pt(0.01, 0.006),
            pt(-0.025, 0.036),
          ],
        },
      ];
    case 'tashdeed':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: false,
          directionHint: 'Tashdeed double-cup mark',
          points: [
            pt(0.045, -0.02),
            pt(0.022, 0.022, true),
            pt(0, -0.015, true),
            pt(-0.022, 0.022, true),
            pt(-0.045, -0.02),
          ],
        },
      ];
    case 'madd':
      return [
        {
          id: `${uid}-0`,
          strokeIndex: baseStrokeIndex,
          isDot: false,
          directionHint: 'Madd gentle wave right to left',
          points: [
            pt(0.075, -0.015),
            pt(0.035, 0.018),
            pt(-0.025, -0.018),
            pt(-0.075, 0.015),
          ],
        },
      ];
  }
}

/**
 * Finds the nearest vertex handle within a constant screen-pixel threshold across all strokes.
 * Prevents hit targets from bloating when zoomed to 200%-600% or stretching on 16:9 boards.
 */
export function findNearestVertexScreen(
  pt: NormalizedPoint,
  strokes: TraceStroke[],
  width: number,
  height: number,
  zoom: number,
  thresholdPx = 20
): { strokeIndex: number; pointIndex: number; distPx: number } | null {
  let best: { strokeIndex: number; pointIndex: number; distPx: number } | null = null;
  const scaleX = Math.max(1, width) * Math.max(0.25, zoom);
  const scaleY = Math.max(1, height) * Math.max(0.25, zoom);
  for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
    const pts = strokes[sIdx].points;
    for (let pIdx = 0; pIdx < pts.length; pIdx++) {
      const distPx = Math.hypot((pt.x - pts[pIdx].x) * scaleX, (pt.y - pts[pIdx].y) * scaleY);
      if (distPx <= thresholdPx && (!best || distPx < best.distPx)) {
        best = { strokeIndex: sIdx, pointIndex: pIdx, distPx };
      }
    }
  }
  return best;
}

/**
 * Finds the nearest segment within a constant screen-pixel threshold to insert a point or select a stroke.
 */
export function findNearestStrokeSegmentScreen(
  pt: NormalizedPoint,
  strokes: TraceStroke[],
  width: number,
  height: number,
  zoom: number,
  thresholdPx = 22
): { strokeIndex: number; insertIndex: number; projectedPoint: NormalizedPoint; distPx: number } | null {
  let best: {
    strokeIndex: number;
    insertIndex: number;
    projectedPoint: NormalizedPoint;
    distPx: number;
  } | null = null;
  const scaleX = Math.max(1, width) * Math.max(0.25, zoom);
  const scaleY = Math.max(1, height) * Math.max(0.25, zoom);

  for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
    const stroke = strokes[sIdx];
    if (stroke.isDot || stroke.points.length < 2) continue;
    for (let pIdx = 0; pIdx < stroke.points.length - 1; pIdx++) {
      const a = stroke.points[pIdx];
      const b = stroke.points[pIdx + 1];
      const dx = (b.x - a.x) * scaleX;
      const dy = (b.y - a.y) * scaleY;
      const magSq = dx * dx + dy * dy;
      const px = (pt.x - a.x) * scaleX;
      const py = (pt.y - a.y) * scaleY;
      const u = magSq < 1e-6 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / magSq));
      const projX = clamp01(a.x + u * (b.x - a.x));
      const projY = clamp01(a.y + u * (b.y - a.y));
      const distPx = Math.hypot((pt.x - projX) * scaleX, (pt.y - projY) * scaleY);
      if (distPx <= thresholdPx && (!best || distPx < best.distPx)) {
        best = {
          strokeIndex: sIdx,
          insertIndex: pIdx + 1,
          projectedPoint: { x: projX, y: projY },
          distPx,
        };
      }
    }
  }
  return best;
}

/**
 * Finds the nearest vertex handle within normalized threshold across all strokes.
 */
export function findNearestVertex(
  pt: NormalizedPoint,
  strokes: TraceStroke[],
  threshold = 0.042
): { strokeIndex: number; pointIndex: number; dist: number } | null {
  let best: { strokeIndex: number; pointIndex: number; dist: number } | null = null;
  for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
    const pts = strokes[sIdx].points;
    for (let pIdx = 0; pIdx < pts.length; pIdx++) {
      const d = distance(pt, pts[pIdx]);
      if (d <= threshold && (!best || d < best.dist)) {
        best = { strokeIndex: sIdx, pointIndex: pIdx, dist: d };
      }
    }
  }
  return best;
}

/**
 * Finds the nearest segment across all non-dot strokes to insert a point or select a stroke.
 */
export function findNearestStrokeSegment(
  pt: NormalizedPoint,
  strokes: TraceStroke[],
  threshold = 0.045
): { strokeIndex: number; insertIndex: number; projectedPoint: NormalizedPoint; dist: number } | null {
  let best: {
    strokeIndex: number;
    insertIndex: number;
    projectedPoint: NormalizedPoint;
    dist: number;
  } | null = null;

  for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
    const stroke = strokes[sIdx];
    if (stroke.isDot || stroke.points.length < 2) continue;
    for (let pIdx = 0; pIdx < stroke.points.length - 1; pIdx++) {
      const { point, dist } = projectPointOnSegment(
        pt,
        stroke.points[pIdx],
        stroke.points[pIdx + 1]
      );
      if (dist <= threshold && (!best || dist < best.dist)) {
        best = {
          strokeIndex: sIdx,
          insertIndex: pIdx + 1,
          projectedPoint: point,
          dist,
        };
      }
    }
  }
  return best;
}

/**
 * Evaluates point and tangent angle along a stroke at normalized time t in [0..1].
 */
export function sampleStrokeAt(
  stroke: TraceStroke,
  t: number
): { point: NormalizedPoint; angle: number } {
  const pts = stroke.points;
  if (pts.length === 0) return { point: { x: 0.5, y: 0.5 }, angle: 0 };
  if (pts.length === 1 || stroke.isDot) {
    return { point: pts[0], angle: 0 };
  }

  const clampedT = Math.max(0, Math.min(1, t));
  const totalLen = polylineLength(pts);
  if (totalLen < 1e-5) {
    return { point: pts[0], angle: 0 };
  }

  const targetDist = totalLen * clampedT;
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const segLen = distance(a, b);
    if (walked + segLen >= targetDist || i === pts.length - 1) {
      const localT = segLen < 1e-6 ? 0 : Math.min(1, (targetDist - walked) / segLen);
      return {
        point: {
          x: a.x + (b.x - a.x) * localT,
          y: a.y + (b.y - a.y) * localT,
        },
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    walked += segLen;
  }

  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  return { point: last, angle: Math.atan2(last.y - prev.y, last.x - prev.x) };
}

/**
 * Builds evenly spaced checkpoints for kid-friendly stroke tracing validation (ages 3-6).
 * Always includes explicit sharp-corner vertices so children must pass through the bend.
 */
export function buildStrokeCheckpoints(stroke: TraceStroke): NormalizedPoint[] {
  if (stroke.isDot || stroke.points.length <= 1) {
    return stroke.points.length > 0 ? [stroke.points[0]] : [];
  }
  const len = polylineLength(stroke.points);
  const checkpointCount = Math.max(4, Math.min(16, Math.round(len * 24)));
  return resamplePolyline(stroke.points, checkpointCount);
}

/**
 * Advances checkpoint index generously so ages 3-6 children succeed smoothly while staying near the path.
 */
export function advanceCheckpointProgress(
  point: NormalizedPoint,
  checkpoints: NormalizedPoint[],
  currentCheckpointIndex: number,
  tolerance = 0.145
): number {
  if (checkpoints.length === 0) return 0;
  let nextIdx = currentCheckpointIndex;
  const maxLookAhead = Math.min(checkpoints.length - 1, nextIdx + 2);
  for (let i = nextIdx; i <= maxLookAhead; i++) {
    if (distance(point, checkpoints[i]) <= tolerance) {
      nextIdx = i + 1;
    }
  }
  return nextIdx;
}

export function isPointNearStroke(
  point: NormalizedPoint,
  stroke: TraceStroke,
  tolerance = 0.17
): boolean {
  if (stroke.points.length === 0) return false;
  if (stroke.isDot || stroke.points.length === 1) {
    return distance(point, stroke.points[0]) <= tolerance;
  }
  for (let i = 1; i < stroke.points.length; i++) {
    if (perpendicularDistance(point, stroke.points[i - 1], stroke.points[i]) <= tolerance) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// SHAPE DRAFTING & EDITING GEOMETRY (LINE, SEMI-ARC, BOUNDS, FLIP, TRANSFORM, SMOOTH)
// ============================================================================

export type SemiArcPreset = 'shallow' | 'semi' | 'deep';

/**
 * Generates a crisp 2-point straight line stroke, optionally snapping to 15° increments
 * in aspect-compensated screen space when `snapAngle` is held (e.g. Shift).
 */
export function buildLineStrokePoints(
  start: NormalizedPoint,
  end: NormalizedPoint,
  snapAngle = false,
  aspectRatio = 1
): NormalizedPoint[] {
  const safeAspect = Math.max(0.25, aspectRatio);
  let targetX = end.x;
  let targetY = end.y;

  if (snapAngle) {
    const dx = (end.x - start.x) * safeAspect;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-5) {
      const rawAngle = Math.atan2(dy, dx);
      const step = Math.PI / 12; // 15 deg increments (hits 0, 45, 90 cleanly)
      const snapped = Math.round(rawAngle / step) * step;
      targetX = start.x + (Math.cos(snapped) * len) / safeAspect;
      targetY = start.y + Math.sin(snapped) * len;
    }
  }

  return [
    { x: clamp01(start.x), y: clamp01(start.y) },
    { x: clamp01(targetX), y: clamp01(targetY) },
  ];
}

/**
 * Generates evenly sampled points along a true circular arc from `start` to `end`.
 * Supports `shallow` (90°), `semi` (180° true semi-circle), and `deep` (240° bowl)
 * in aspect-compensated space so semi-circles stay circular even on 16:9 word boards.
 */
export function buildSemiArcPoints(
  start: NormalizedPoint,
  end: NormalizedPoint,
  options: {
    flip?: boolean;
    preset?: SemiArcPreset;
    aspectRatio?: number;
    numPoints?: number;
  } = {}
): NormalizedPoint[] {
  const safeAspect = Math.max(0.25, options.aspectRatio ?? 1);
  const preset = options.preset ?? 'semi';
  const dir = options.flip ? -1 : 1;

  const ax = start.x * safeAspect;
  const ay = start.y;
  const bx = end.x * safeAspect;
  const by = end.y;

  const dx = bx - ax;
  const dy = by - ay;
  const chordLen = Math.hypot(dx, dy);
  if (chordLen < 0.005) {
    return [
      { x: clamp01(start.x), y: clamp01(start.y) },
      { x: clamp01(end.x), y: clamp01(end.y) },
    ];
  }

  const theta =
    preset === 'shallow' ? Math.PI / 2 : preset === 'deep' ? (4 * Math.PI) / 3 : Math.PI;
  const phi = theta / 2;
  const radius = chordLen / 2 / Math.sin(phi);
  const centerOffset = (chordLen / 2) / Math.tan(phi); // signed distance from chord midpoint along -v

  const ux = dx / chordLen;
  const uy = dy / chordLen;
  // Normal pointing perpendicular to chord, flipped via `dir`
  const vx = -uy * dir;
  const vy = ux * dir;

  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;

  const numPoints =
    options.numPoints ?? (preset === 'shallow' ? 7 : preset === 'deep' ? 11 : 9);
  const startAng = Math.PI / 2 + phi;
  const endAng = Math.PI / 2 - phi;

  const pts: NormalizedPoint[] = [];
  for (let i = 0; i < numPoints; i++) {
    const t = i / (numPoints - 1);
    const ang = startAng + t * (endAng - startAng);
    const u = radius * Math.cos(ang);
    const v = -centerOffset + radius * Math.sin(ang);
    const px = mx + u * ux + v * vx;
    const py = my + u * uy + v * vy;
    pts.push({
      x: clamp01(px / safeAspect),
      y: clamp01(py),
    });
  }
  return pts;
}

export interface NormalizedBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export function computeStrokesBounds(strokes: TraceStroke[]): NormalizedBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const s of strokes) {
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      count++;
    }
  }

  if (count === 0) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function flipStrokePointsH(stroke: TraceStroke, pivotX?: number): TraceStroke {
  const bounds = computeStrokesBounds([stroke]);
  if (!bounds) return stroke;
  const cx = pivotX ?? bounds.cx;
  return {
    ...stroke,
    points: stroke.points.map((p) => ({
      x: clamp01(2 * cx - p.x),
      y: p.y,
      ...(p.corner ? { corner: true } : {}),
    })),
  };
}

export function flipStrokePointsV(stroke: TraceStroke, pivotY?: number): TraceStroke {
  const bounds = computeStrokesBounds([stroke]);
  if (!bounds) return stroke;
  const cy = pivotY ?? bounds.cy;
  return {
    ...stroke,
    points: stroke.points.map((p) => ({
      x: p.x,
      y: clamp01(2 * cy - p.y),
      ...(p.corner ? { corner: true } : {}),
    })),
  };
}

export function transformStrokesPoints(
  strokes: TraceStroke[],
  params: {
    originX: number;
    originY: number;
    translateX?: number;
    translateY?: number;
    scaleX?: number;
    scaleY?: number;
    rotateRad?: number;
    aspectRatio?: number;
  }
): TraceStroke[] {
  const sx = params.scaleX ?? 1;
  const sy = params.scaleY ?? 1;
  const tx = params.translateX ?? 0;
  const ty = params.translateY ?? 0;
  const rot = params.rotateRad ?? 0;
  const aspect = Math.max(0.25, params.aspectRatio ?? 1);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  return strokes.map((stroke) => ({
    ...stroke,
    points: stroke.points.map((p) => {
      // 1. Scale around origin
      let dx = (p.x - params.originX) * sx;
      let dy = (p.y - params.originY) * sy;

      // 2. Rotate in aspect-compensated space so circular shapes don't shear
      if (Math.abs(rot) > 1e-6) {
        const px = dx * aspect;
        const py = dy;
        const rx = px * cosR - py * sinR;
        const ry = px * sinR + py * cosR;
        dx = rx / aspect;
        dy = ry;
      }

      return {
        x: clamp01(params.originX + dx + tx),
        y: clamp01(params.originY + dy + ty),
        ...(p.corner ? { corner: true } : {}),
      };
    }),
  }));
}

/**
 * Smooths jittery freehand strokes via endpoint-pinned Laplacian averaging
 * followed by Ramer-Douglas-Peucker simplification while strictly preserving
 * every sharp bend (`corner: true`) vertex.
 */
export function smoothAndSimplifyStroke(
  stroke: TraceStroke,
  epsilon = 0.011
): TraceStroke {
  if (stroke.isDot || stroke.points.length <= 2) return stroke;

  const canvasPts = stroke.points.map((p) => ({ ...p }));
  const chains = splitSmoothSubchains(canvasPts);
  const out: NormalizedPoint[] = [];

  chains.forEach((chain, chainIdx) => {
    let smoothed = chain.map((p) => ({ x: p.x, y: p.y }));
    if (smoothed.length >= 4) {
      smoothed = smoothed.map((p, i, arr) => {
        if (i === 0 || i === arr.length - 1) return p;
        const prev = arr[i - 1];
        const next = arr[i + 1];
        return {
          x: clamp01(prev.x * 0.25 + p.x * 0.5 + next.x * 0.25),
          y: clamp01(prev.y * 0.25 + p.y * 0.5 + next.y * 0.25),
        };
      });
    }

    const simplified = simplifyPolyline(smoothed, epsilon);
    simplified.forEach((pt, pIdx) => {
      if (chainIdx > 0 && pIdx === 0) return; // avoid duplicating shared corner junction
      const isCornerJunction = chainIdx < chains.length - 1 && pIdx === simplified.length - 1;
      out.push(isCornerJunction ? { x: pt.x, y: pt.y, corner: true } : { x: pt.x, y: pt.y });
    });
  });

  // Ensure endpoints never carry corner flags
  const cleaned = out.map((p, idx, arr) =>
    idx > 0 && idx < arr.length - 1 && p.corner
      ? { x: p.x, y: p.y, corner: true }
      : { x: p.x, y: p.y }
  );

  return {
    ...stroke,
    points: cleaned.length >= 2 ? cleaned : stroke.points,
  };
}

// ============================================================================
// UNIFIED CENTRIPETAL CATMULL-ROM & ARC-TABLE METHODOLOGY (SHARED WITH KIDS MODE)
// ============================================================================

function deduplicatePoints(points: NormalizedPoint[], minGap = 0.0008): NormalizedPoint[] {
  if (points.length <= 1) return points;
  const out: NormalizedPoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    if (distance(out[out.length - 1], points[i]) >= minGap || i === points.length - 1) {
      out.push(points[i]);
    }
  }
  return out;
}

function vertexAngleDegrees(
  a: NormalizedPoint,
  b: NormalizedPoint,
  c: NormalizedPoint
): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return 180;
  const cosVal = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
  return (Math.acos(cosVal) * 180) / Math.PI;
}

function evaluateCentripetalSpan(
  p0: NormalizedPoint,
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  p3: NormalizedPoint,
  steps: number
): NormalizedPoint[] {
  const alpha = 0.5;
  const dt0 = Math.max(1e-4, Math.pow(distance(p0, p1), alpha));
  const dt1 = Math.max(1e-4, Math.pow(distance(p1, p2), alpha));
  const dt2 = Math.max(1e-4, Math.pow(distance(p2, p3), alpha));

  const t0 = 0;
  const t1 = t0 + dt0;
  const t2 = t1 + dt1;
  const t3 = t2 + dt2;

  const spanPts: NormalizedPoint[] = [];
  for (let s = 1; s <= steps; s++) {
    const t = t1 + ((t2 - t1) * s) / steps;
    const A1x = ((t1 - t) / (t1 - t0)) * p0.x + ((t - t0) / (t1 - t0)) * p1.x;
    const A1y = ((t1 - t) / (t1 - t0)) * p0.y + ((t - t0) / (t1 - t0)) * p1.y;
    const A2x = ((t2 - t) / (t2 - t1)) * p1.x + ((t - t1) / (t2 - t1)) * p2.x;
    const A2y = ((t2 - t) / (t2 - t1)) * p1.y + ((t - t1) / (t2 - t1)) * p2.y;
    const A3x = ((t3 - t) / (t3 - t2)) * p2.x + ((t - t2) / (t3 - t2)) * p3.x;
    const A3y = ((t3 - t) / (t3 - t2)) * p2.y + ((t - t2) / (t3 - t2)) * p3.y;

    const B1x = ((t2 - t) / (t2 - t0)) * A1x + ((t - t0) / (t2 - t0)) * A2x;
    const B1y = ((t2 - t) / (t2 - t0)) * A1y + ((t - t0) / (t2 - t0)) * A2y;
    const B2x = ((t3 - t) / (t3 - t1)) * A2x + ((t - t1) / (t3 - t1)) * A3x;
    const B2y = ((t3 - t) / (t3 - t1)) * A2y + ((t - t1) / (t3 - t1)) * A3y;

    const Cx = ((t2 - t) / (t2 - t1)) * B1x + ((t - t1) / (t2 - t1)) * B2x;
    const Cy = ((t2 - t) / (t2 - t1)) * B1y + ((t - t1) / (t2 - t1)) * B2y;
    spanPts.push({ x: clamp01(Cx), y: clamp01(Cy) });
  }
  return spanPts;
}

/**
 * Evaluates a smooth centripetal Catmull-Rom curve through all control points while
 * preserving crisp cusps at BOTH explicit `pt.corner === true` flags AND sharp angles
 * (< cornerAngleThresholdDeg) so Trace Studio and Kids Mode render identically.
 */
export function evaluateCatmullRomCurve(
  rawPoints: NormalizedPoint[],
  segmentsPerSpan = 8,
  preserveCorners = true,
  cornerAngleThresholdDeg = 115
): NormalizedPoint[] {
  const pts = deduplicatePoints(rawPoints);
  if (pts.length <= 2) return pts;

  const chains: NormalizedPoint[][] = [];
  if (preserveCorners) {
    let currentChain: NormalizedPoint[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      currentChain.push(pts[i]);
      const isExplicitCorner = Boolean(pts[i].corner);
      const angle = vertexAngleDegrees(pts[i - 1], pts[i], pts[i + 1]);
      if (isExplicitCorner || angle < cornerAngleThresholdDeg) {
        chains.push(currentChain);
        currentChain = [pts[i]];
      }
    }
    currentChain.push(pts[pts.length - 1]);
    chains.push(currentChain);
  } else {
    chains.push(pts);
  }

  const output: NormalizedPoint[] = [pts[0]];
  for (const chain of chains) {
    if (chain.length <= 2) {
      for (let i = 1; i < chain.length; i++) {
        output.push(chain[i]);
      }
      continue;
    }

    for (let i = 0; i < chain.length - 1; i++) {
      const p1 = chain[i];
      const p2 = chain[i + 1];
      const p0 =
        i > 0
          ? chain[i - 1]
          : { x: p1.x + (p1.x - p2.x), y: p1.y + (p1.y - p2.y) };
      const p3 =
        i + 2 < chain.length
          ? chain[i + 2]
          : { x: p2.x + (p2.x - p1.x), y: p2.y + (p2.y - p1.y) };
      const span = evaluateCentripetalSpan(p0, p1, p2, p3, segmentsPerSpan);
      output.push(...span);
    }
  }

  return output;
}

export function smoothAndDensifyStrokePoints(
  points: NormalizedPoint[],
  targetSpacing = 0.032,
  maxPoints = 44
): NormalizedPoint[] {
  const clean = deduplicatePoints(points, 0.001);
  if (clean.length <= 2) return clean;

  const chains: NormalizedPoint[][] = [];
  let current: NormalizedPoint[] = [clean[0]];
  for (let i = 1; i < clean.length - 1; i++) {
    current.push(clean[i]);
    if (clean[i].corner || vertexAngleDegrees(clean[i - 1], clean[i], clean[i + 1]) < 115) {
      chains.push(current);
      current = [clean[i]];
    }
  }
  current.push(clean[clean.length - 1]);
  chains.push(current);

  const result: NormalizedPoint[] = [clean[0]];
  for (const chain of chains) {
    if (chain.length <= 2) {
      for (let i = 1; i < chain.length; i++) {
        result.push(chain[i]);
      }
      continue;
    }
    const curvePts = evaluateCatmullRomCurve(chain, 6, false);
    const len = polylineLength(curvePts);
    const targetCount = Math.max(3, Math.min(maxPoints, Math.round(len / targetSpacing) + 1));
    const sampled = resamplePolyline(curvePts, targetCount);
    for (let i = 1; i < sampled.length; i++) {
      result.push(sampled[i]);
    }
  }
  return result;
}

export interface StrokeArcTable {
  samples: NormalizedPoint[];
  angles: number[];
  totalLength: number;
  isDot: boolean;
}

export function buildStrokeArcTable(
  stroke: TraceStroke,
  curveMode: TraceCurveMode = 'catmull-rom'
): StrokeArcTable {
  if (stroke.points.length === 0) {
    return {
      samples: [{ x: 0.5, y: 0.5 }],
      angles: [0],
      totalLength: 0,
      isDot: true,
    };
  }
  if (stroke.isDot || stroke.points.length === 1) {
    return {
      samples: [stroke.points[0]],
      angles: [0],
      totalLength: 0,
      isDot: true,
    };
  }

  const baseCurve =
    curveMode === 'catmull-rom' && stroke.points.length >= 3
      ? evaluateCatmullRomCurve(stroke.points, 8, true)
      : stroke.points;

  const totalLength = polylineLength(baseCurve);
  if (totalLength < 1e-4) {
    return {
      samples: [stroke.points[0]],
      angles: [0],
      totalLength: 0,
      isDot: true,
    };
  }

  const sampleCount = Math.max(60, Math.min(180, Math.round(totalLength * 220)));
  const samples = resamplePolyline(baseCurve, sampleCount);
  const angles: number[] = new Array(samples.length).fill(0);

  for (let i = 0; i < samples.length; i++) {
    const prevIdx = Math.max(0, i - 2);
    const nextIdx = Math.min(samples.length - 1, i + 2);
    const a = samples[prevIdx];
    const b = samples[nextIdx];
    if (distance(a, b) > 1e-5) {
      angles[i] = Math.atan2(b.y - a.y, b.x - a.x);
    } else if (i > 0) {
      angles[i] = angles[i - 1];
    }
  }

  return {
    samples,
    angles,
    totalLength,
    isDot: false,
  };
}

export function sampleArcTableAt(
  table: StrokeArcTable,
  t: number
): { point: NormalizedPoint; angle: number } {
  if (table.samples.length === 0) {
    return { point: { x: 0.5, y: 0.5 }, angle: 0 };
  }
  if (table.isDot || table.samples.length === 1) {
    return { point: table.samples[0], angle: 0 };
  }

  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (table.samples.length - 1);
  const idx = Math.floor(scaled);
  const nextIdx = Math.min(table.samples.length - 1, idx + 1);
  const frac = scaled - idx;

  const p0 = table.samples[idx];
  const p1 = table.samples[nextIdx];
  const point = {
    x: p0.x + (p1.x - p0.x) * frac,
    y: p0.y + (p1.y - p0.y) * frac,
  };

  const a0 = table.angles[idx];
  const a1 = table.angles[nextIdx];
  let delta = a1 - a0;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;

  return {
    point,
    angle: a0 + delta * frac,
  };
}

export function sliceArcTable(
  table: StrokeArcTable,
  startT: number,
  endT: number
): NormalizedPoint[] {
  if (table.samples.length === 0) return [];
  if (table.isDot || table.samples.length === 1) return [table.samples[0]];

  const sT = Math.max(0, Math.min(1, startT));
  const eT = Math.max(sT, Math.min(1, endT));
  if (eT - sT < 1e-4) {
    return [sampleArcTableAt(table, sT).point];
  }

  const maxIdx = table.samples.length - 1;
  const startIdx = Math.ceil(sT * maxIdx);
  const endIdx = Math.floor(eT * maxIdx);

  const out: NormalizedPoint[] = [sampleArcTableAt(table, sT).point];
  for (let i = startIdx; i <= endIdx; i++) {
    out.push(table.samples[i]);
  }
  out.push(sampleArcTableAt(table, eT).point);
  return out;
}

export interface ForwardProjectionResult {
  nextT: number;
  distanceToTrack: number;
  onTrack: boolean;
  advanced: boolean;
}

export function projectForwardOnArcTable(
  point: NormalizedPoint,
  table: StrokeArcTable,
  currentT: number,
  options?: {
    maxLookAhead?: number;
    maxDistance?: number;
    backSlack?: number;
  }
): ForwardProjectionResult {
  if (table.isDot || table.samples.length <= 1) {
    const d = table.samples.length > 0 ? distance(point, table.samples[0]) : 1;
    const maxDist = options?.maxDistance ?? 0.2;
    const onTrack = d <= maxDist;
    return {
      nextT: onTrack ? 1 : currentT,
      distanceToTrack: d,
      onTrack,
      advanced: onTrack && currentT < 1,
    };
  }

  const maxLookAhead = options?.maxLookAhead ?? 0.22;
  const maxDistance = options?.maxDistance ?? 0.19;
  const backSlack = options?.backSlack ?? 0.04;

  const maxIdx = table.samples.length - 1;
  const windowStartT = Math.max(0, currentT - backSlack);
  const windowEndT = Math.min(1, currentT + maxLookAhead);
  const startIdx = Math.max(0, Math.floor(windowStartT * maxIdx));
  const endIdx = Math.min(maxIdx, Math.ceil(windowEndT * maxIdx));

  let bestDist = Infinity;
  let bestT = currentT;

  for (let i = startIdx; i <= endIdx; i++) {
    const d = distance(point, table.samples[i]);
    const candidateT = i / maxIdx;
    if (d < bestDist - 0.0005 || (Math.abs(d - bestDist) <= 0.0005 && candidateT > bestT)) {
      bestDist = d;
      bestT = candidateT;
    }
  }

  const bestIdx = Math.round(bestT * maxIdx);
  const refineNeighbors = [bestIdx - 1, bestIdx];
  for (const segStartIdx of refineNeighbors) {
    if (segStartIdx < startIdx || segStartIdx >= endIdx) continue;
    const a = table.samples[segStartIdx];
    const b = table.samples[segStartIdx + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const magSq = dx * dx + dy * dy;
    if (magSq < 1e-8) continue;
    const u = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / magSq));
    const proj = { x: a.x + u * dx, y: a.y + u * dy };
    const d = distance(point, proj);
    const refinedT = (segStartIdx + u) / maxIdx;
    if (d < bestDist) {
      bestDist = d;
      bestT = refinedT;
    }
  }

  const onTrack = bestDist <= maxDistance;
  if (!onTrack) {
    return {
      nextT: currentT,
      distanceToTrack: bestDist,
      onTrack: false,
      advanced: false,
    };
  }

  const monotonicT = Math.max(currentT, Math.min(1, bestT));
  return {
    nextT: monotonicT,
    distanceToTrack: bestDist,
    onTrack: true,
    advanced: monotonicT > currentT + 0.002,
  };
}

export function getStrokeFinishThreshold(table: StrokeArcTable): number {
  if (table.isDot) return 0.5;
  return table.totalLength < 0.28 ? 0.86 : 0.9;
}

