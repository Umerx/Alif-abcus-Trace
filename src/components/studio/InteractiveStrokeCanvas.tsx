import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  BookCopy,
  Check,
  CheckCircle2,
  CircleDot,
  ClipboardPaste,
  Copy,
  CopyPlus,
  CornerDownRight,
  Crosshair,
  Eraser,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Focus,
  GitMerge,
  Grid3X3,
  Hand,
  Loader2,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  MinusCircle,
  MousePointer,
  Move,
  PenTool,
  Play,
  PlusCircle,
  RotateCcw,
  Scissors,
  Sparkles,
  Spline,
  Stamp,
  Trash2,
  Undo2,
  Volume2,
  Wand2,
  Waves,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CanvasAspectRatio,
  CurriculumProfile,
  LearningItem,
  NormalizedPoint,
  TracePath,
  TraceSaveStatus,
  TraceStroke,
} from '../../types/curriculum';
import {
  advanceCheckpointProgress,
  aspectRatioToNumber,
  buildLineStrokePoints,
  buildSemiArcPoints,
  buildStrokeCheckpoints,
  CameraViewport,
  clamp,
  clamp01,
  clampPanOffset,
  computeStrokesBounds,
  createUrduStampStrokes,
  denormalizePoint,
  distance,
  findNearestStrokeSegmentScreen,
  findNearestVertexScreen,
  flipStrokePointsH,
  flipStrokePointsV,
  getAutoCanvasAspect,
  HANDWRITING_BASELINES,
  isPointNearStroke,
  joinTwoStrokes,
  MAX_CANVAS_ZOOM,
  MIN_CANVAS_ZOOM,
  NormalizedBounds,
  normalizePoint,
  resamplePolyline,
  resolveCanvasAspect,
  resolveGuideTextLayout,
  reverseStrokePoints,
  sampleStrokeAt,
  SemiArcPreset,
  simplifyPolyline,
  smoothAndSimplifyStroke,
  snapPointToGuides,
  splitStrokeAtVertex,
  traceSmoothCurveOnContext,
  transformStrokesPoints,
  UrduStampType,
  worldToScreenPoint,
} from '../../services/traceGeometry';
import {
  assistStrokeOrderWithGemini,
  extractCenterlineStrokes,
} from '../../services/centerlineEngine';
import { audioService } from '../../services/audioService';
import { CopyFromItemPopover, CopyTraceMode } from './CopyFromItemPopover';

export type AuthorToolMode =
  | 'select'
  | 'transform'
  | 'draw'
  | 'line'
  | 'semiArc'
  | 'bezier15'
  | 'dot'
  | 'addPoint'
  | 'eraser'
  | 'pan';

interface Props {
  activeProfile: CurriculumProfile;
  isReadOnly: boolean;
  item: LearningItem;
  trace: TracePath;
  allItems?: LearningItem[];
  traceByItemMap?: Map<string, TracePath>;
  copiedStrokeClipboard?: { sourceItemId: string; stroke: TraceStroke } | null;
  guideOpacity: number;
  stageExpanded?: boolean;
  traceSaveStatus?: TraceSaveStatus;
  onChangeGuideOpacity: (opacity: number) => void;
  onUpdateTrace: (nextTrace: TracePath) => void;
  onCopyStrokeToClipboard?: (sourceItemId: string, stroke: TraceStroke) => void;
  onNotify?: (message: string) => void;
  onCloneBaseSeed: () => void;
}

const STROKE_COLORS = [
  '#C86D3B', // Cedar
  '#2F5D8C', // Slate Cobalt
  '#3E7B5E', // Sage
  '#8C5A2B', // Walnut
  '#6D4C7D', // Plum
  '#2B7A78', // Teal
];

const ASPECT_OPTIONS: Array<{ id: CanvasAspectRatio; label: string }> = [
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '16:9', label: '16:9' },
];

const ZOOM_PRESETS = [1, 2, 4, 6];
const MAX_BEZIER_POINTS = 15;

const URDU_STAMP_PRESETS: Array<{ id: UrduStampType; glyph: string; label: string }> = [
  { id: 'nuqta-1', glyph: '•', label: '1 Nuqta' },
  { id: 'nuqta-2', glyph: '••', label: '2 Nuqta' },
  { id: 'nuqta-3-up', glyph: '∴', label: '3 Nuqta ▲' },
  { id: 'nuqta-3-down', glyph: '∵', label: '3 Nuqta ▼' },
  { id: 'toay', glyph: 'ط', label: 'Small Toay' },
  { id: 'zabar', glyph: 'ـَ', label: 'Zabar' },
  { id: 'zer', glyph: 'ـِ', label: 'Zer' },
  { id: 'pesh', glyph: 'ـُ', label: 'Pesh' },
  { id: 'tashdeed', glyph: 'ـّ', label: 'Tashdeed' },
  { id: 'madd', glyph: 'آ', label: 'Madd' },
];

function getScreenTransformBox(
  bounds: NormalizedBounds,
  width: number,
  height: number,
  vp: CameraViewport
) {
  const tl = worldToScreenPoint({ x: bounds.minX, y: bounds.minY }, width, height, vp);
  const br = worldToScreenPoint({ x: bounds.maxX, y: bounds.maxY }, width, height, vp);
  const pad = 12;
  const left = tl.x - pad;
  const right = br.x + pad;
  const top = tl.y - pad;
  const bottom = br.y + pad;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  return {
    left,
    right,
    top,
    bottom,
    cx,
    cy,
    rotateKnob: { x: cx, y: top - 24 },
    handles: {
      nw: { x: left, y: top },
      n: { x: cx, y: top },
      ne: { x: right, y: top },
      e: { x: right, y: cy },
      se: { x: right, y: bottom },
      s: { x: cx, y: bottom },
      sw: { x: left, y: bottom },
      w: { x: left, y: cy },
    },
  };
}

export const InteractiveStrokeCanvas: React.FC<Props> = ({
  activeProfile,
  isReadOnly,
  item,
  trace,
  allItems = [],
  traceByItemMap,
  copiedStrokeClipboard = null,
  guideOpacity,
  stageExpanded = false,
  traceSaveStatus,
  onChangeGuideOpacity,
  onUpdateTrace,
  onCopyStrokeToClipboard,
  onNotify,
  onCloneBaseSeed,
}) => {
  const [testAsChild, setTestAsChild] = useState(false);
  const [childUseFitView, setChildUseFitView] = useState(true);

  const effectiveStrokeWidth =
    trace.strokeWidth ?? activeProfile.defaultStrokeWidth ?? 0.052;
  const effectiveHitTolerance =
    trace.hitTolerance ?? activeProfile.defaultHitTolerance ?? 0.155;

  // Aspect & camera viewport state (50%..600%)
  const autoAspect = useMemo(() => getAutoCanvasAspect(item), [item.moduleType, item.symbol]);
  const [sessionAspectOverride, setSessionAspectOverride] = useState<CanvasAspectRatio | undefined>(
    undefined
  );
  const activeAspect: CanvasAspectRatio = isReadOnly
    ? sessionAspectOverride ?? resolveCanvasAspect(item, trace)
    : resolveCanvasAspect(item, trace);
  const aspectNumber = useMemo(() => aspectRatioToNumber(activeAspect), [activeAspect]);

  const [camera, setCamera] = useState<CameraViewport>({
    zoom: clamp(trace.previewZoom ?? 1, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM),
    panX: trace.previewPan?.x ?? 0,
    panY: trace.previewPan?.y ?? 0,
  });
  const cameraRef = useRef<CameraViewport>(camera);
  cameraRef.current = camera;

  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const spaceHeldRef = useRef(false);
  const panPersistTimerRef = useRef<number | null>(null);

  // Authoring tool state
  const [authorTool, setAuthorTool] = useState<AuthorToolMode>('select');
  const [showGrid, setShowGrid] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [activeSnapLines, setActiveSnapLines] = useState<{ x?: number; y?: number } | null>(null);
  const [stampPopoverOpen, setStampPopoverOpen] = useState(false);
  const [copyFromOpen, setCopyFromOpen] = useState(false);

  // Line & Semi-Arc drafting state
  const [lineDraft, setLineDraft] = useState<{
    start: NormalizedPoint;
    end: NormalizedPoint;
    shiftSnap: boolean;
  } | null>(null);
  const [semiArcDraft, setSemiArcDraft] = useState<{
    start: NormalizedPoint;
    end: NormalizedPoint;
  } | null>(null);
  const [semiArcFlip, setSemiArcFlip] = useState(false);
  const semiArcFlipRef = useRef(false);
  semiArcFlipRef.current = semiArcFlip;
  const [semiArcPreset, setSemiArcPreset] = useState<SemiArcPreset>('semi');

  // 15-Point Bezier draft state
  const [bezierDraftPoints, setBezierDraftPoints] = useState<NormalizedPoint[]>([]);
  const [bezierHoverPt, setBezierHoverPt] = useState<NormalizedPoint | null>(null);

  // Direct Eraser hover & sweep state
  const [eraserHover, setEraserHover] = useState<
    | { kind: 'vertex'; strokeIndex: number; pointIndex: number }
    | { kind: 'stroke'; strokeIndex: number }
    | null
  >(null);
  const eraserSweepRef = useRef<{
    active: boolean;
    beforeSnapshot: TraceStroke[];
    latestStrokes: TraceStroke[];
    erasedCount: number;
  } | null>(null);

  // Transform Box state (Move, Scale, Rotate)
  const [transformScope, setTransformScope] = useState<'selected' | 'all'>('selected');
  const [transformReadout, setTransformReadout] = useState<string | null>(null);
  const transformDragRef = useRef<{
    active: boolean;
    mode: 'move' | 'rotate' | 'scale';
    handle?: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
    startWorldPt: NormalizedPoint;
    origin: { x: number; y: number };
    initialBounds: NormalizedBounds;
    startRotateAngle: number;
    targetIndices: number[];
    beforeSnapshot: TraceStroke[];
    latestStrokes: TraceStroke[];
  } | null>(null);

  // Centerline Auto-Tracer & Gemini Stroke-Order Assist state
  const [autoTraceNotice, setAutoTraceNotice] = useState<string | null>(null);
  const [autoTraceError, setAutoTraceError] = useState<string | null>(null);
  const [isAiOrdering, setIsAiOrdering] = useState(false);

  const [selectedStrokeIdx, setSelectedStrokeIdx] = useState<number | null>(
    trace.strokes.length > 0 ? 0 : null
  );
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);
  const [hoverTarget, setHoverTarget] = useState<{
    strokeIndex: number;
    pointIndex: number;
  } | null>(null);

  const [undoStack, setUndoStack] = useState<TraceStroke[][]>([]);
  const [liveDrawPoints, setLiveDrawPoints] = useState<NormalizedPoint[]>([]);
  const [isRecordingStroke, setIsRecordingStroke] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    strokeIndex: number;
    pointIndex: number;
    beforeSnapshot: TraceStroke[];
    latestStrokes: TraceStroke[];
  } | null>(null);
  const panDragRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const [isPanDragging, setIsPanDragging] = useState(false);
  const [dragPreviewStrokes, setDragPreviewStrokes] = useState<TraceStroke[] | null>(null);

  // Child Preview state
  const [childFreeDraw, setChildFreeDraw] = useState(false);
  const [childStrokeIdx, setChildStrokeIdx] = useState(0);
  const [childCompleted, setChildCompleted] = useState(false);
  const [childUserStrokes, setChildUserStrokes] = useState<NormalizedPoint[][]>([]);
  const [childLiveStroke, setChildLiveStroke] = useState<NormalizedPoint[]>([]);
  const [childCheckpointIdx, setChildCheckpointIdx] = useState(0);
  const [childIsDrawing, setChildIsDrawing] = useState(false);
  const [childNudgeMessage, setChildNudgeMessage] = useState<string | null>(null);
  const [isDemoPlaying, setIsDemoPlaying] = useState(false);

  const demoRef = useRef<{ active: boolean; strokeIdx: number; t: number }>({
    active: false,
    strokeIdx: 0,
    t: 0,
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const artboardRef = useRef<HTMLDivElement | null>(null);

  const orderedStrokes = useMemo(() => {
    const base = dragPreviewStrokes ?? trace.strokes;
    return [...base].sort((a, b) => a.strokeIndex - b.strokeIndex);
  }, [dragPreviewStrokes, trace.strokes]);

  const persistCameraToTrace = useCallback(
    (nextCam: CameraViewport) => {
      if (isReadOnly) return;
      const roundedZoom = Number(clamp(nextCam.zoom, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM).toFixed(2));
      const clampedPan = clampPanOffset({ x: nextCam.panX, y: nextCam.panY }, roundedZoom);
      const isDefault =
        Math.abs(roundedZoom - 1) < 0.01 &&
        Math.abs(clampedPan.x) < 0.002 &&
        Math.abs(clampedPan.y) < 0.002;
      onUpdateTrace({
        ...trace,
        previewZoom: isDefault ? undefined : roundedZoom,
        previewPan: isDefault ? undefined : clampedPan,
        updatedAt: new Date().toISOString(),
      });
    },
    [isReadOnly, trace, onUpdateTrace]
  );

  const updateCamera = useCallback(
    (nextCam: CameraViewport, immediatePersist = false) => {
      const clampedZoom = Number(clamp(nextCam.zoom, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM).toFixed(2));
      const clampedPan = clampPanOffset({ x: nextCam.panX, y: nextCam.panY }, clampedZoom);
      const resolved: CameraViewport = {
        zoom: clampedZoom,
        panX: clampedPan.x,
        panY: clampedPan.y,
      };
      setCamera(resolved);
      cameraRef.current = resolved;

      if (isReadOnly) return;
      if (panPersistTimerRef.current !== null) {
        window.clearTimeout(panPersistTimerRef.current);
        panPersistTimerRef.current = null;
      }
      if (immediatePersist) {
        persistCameraToTrace(resolved);
      } else {
        panPersistTimerRef.current = window.setTimeout(() => {
          panPersistTimerRef.current = null;
          persistCameraToTrace(resolved);
        }, 260);
      }
    },
    [isReadOnly, persistCameraToTrace]
  );

  useEffect(() => {
    return () => {
      if (panPersistTimerRef.current !== null) {
        window.clearTimeout(panPersistTimerRef.current);
      }
    };
  }, []);

  // Reset per-item editing state & hydrate saved framing when item/profile changes
  useEffect(() => {
    setUndoStack([]);
    setLiveDrawPoints([]);
    setIsRecordingStroke(false);
    setLineDraft(null);
    setSemiArcDraft(null);
    setBezierDraftPoints([]);
    setBezierHoverPt(null);
    setEraserHover(null);
    eraserSweepRef.current = null;
    transformDragRef.current = null;
    setTransformReadout(null);
    setActiveSnapLines(null);
    setStampPopoverOpen(false);
    setCopyFromOpen(false);
    setAutoTraceNotice(null);
    setAutoTraceError(null);
    setSelectedStrokeIdx(trace.strokes.length > 0 ? 0 : null);
    setSelectedPointIdx(null);
    setDragPreviewStrokes(null);
    dragStateRef.current = null;
    panDragRef.current = null;
    setIsPanDragging(false);
    setSessionAspectOverride(undefined);
    setChildUseFitView(false);

    const hydrated: CameraViewport = {
      zoom: clamp(trace.previewZoom ?? 1, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM),
      panX: trace.previewPan?.x ?? 0,
      panY: trace.previewPan?.y ?? 0,
    };
    setCamera(hydrated);
    cameraRef.current = hydrated;

    setChildStrokeIdx(0);
    setChildCompleted(false);
    setChildUserStrokes([]);
    setChildLiveStroke([]);
    setChildCheckpointIdx(0);
    setChildIsDrawing(false);
    setChildNudgeMessage(null);
    demoRef.current = { active: false, strokeIdx: 0, t: 0 };
    setIsDemoPlaying(false);
  }, [item.id, activeProfile.id]);

  // Sync camera if raw JSON edit updates previewZoom/previewPan externally
  useEffect(() => {
    const targetZ = clamp(trace.previewZoom ?? 1, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM);
    const targetX = trace.previewPan?.x ?? 0;
    const targetY = trace.previewPan?.y ?? 0;
    if (
      panPersistTimerRef.current === null &&
      !panDragRef.current?.active &&
      (Math.abs(targetZ - cameraRef.current.zoom) > 0.02 ||
        Math.abs(targetX - cameraRef.current.panX) > 0.01 ||
        Math.abs(targetY - cameraRef.current.panY) > 0.01)
    ) {
      const next = { zoom: targetZ, panX: targetX, panY: targetY };
      setCamera(next);
      cameraRef.current = next;
    }
  }, [trace.previewZoom, trace.previewPan?.x, trace.previewPan?.y]);

  useEffect(() => {
    if (orderedStrokes.length === 0) {
      setSelectedStrokeIdx(null);
      setSelectedPointIdx(null);
    } else if (selectedStrokeIdx === null || selectedStrokeIdx >= orderedStrokes.length) {
      setSelectedStrokeIdx(orderedStrokes.length - 1);
      setSelectedPointIdx(null);
    }
  }, [orderedStrokes.length, selectedStrokeIdx]);

  const activeViewport: CameraViewport = useMemo(() => {
    if (testAsChild) {
      return childUseFitView ? { zoom: 1, panX: 0, panY: 0 } : camera;
    }
    return camera;
  }, [testAsChild, childUseFitView, camera]);
  const activeViewportRef = useRef<CameraViewport>(activeViewport);
  activeViewportRef.current = activeViewport;

  const commitStrokes = useCallback(
    (nextStrokes: TraceStroke[], pushUndo = true) => {
      if (isReadOnly) return;
      if (pushUndo) {
        setUndoStack((prev) => [...prev.slice(-29), orderedStrokes]);
      }
      onUpdateTrace({
        ...trace,
        strokes: nextStrokes.map((s, idx) => ({ ...s, strokeIndex: idx })),
        updatedAt: new Date().toISOString(),
      });
    },
    [isReadOnly, orderedStrokes, trace, onUpdateTrace]
  );

  const handleUndo = useCallback(() => {
    if (isReadOnly || undoStack.length === 0) return;
    const prevStrokes = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    onUpdateTrace({
      ...trace,
      strokes: prevStrokes.map((s, idx) => ({ ...s, strokeIndex: idx })),
      updatedAt: new Date().toISOString(),
    });
  }, [isReadOnly, undoStack, trace, onUpdateTrace]);

  const finalizeBezierDraft = useCallback(
    (pointsOverride?: NormalizedPoint[]) => {
      const pts = pointsOverride ?? bezierDraftPoints;
      if (isReadOnly || pts.length < 2) {
        setBezierDraftPoints([]);
        setBezierHoverPt(null);
        return;
      }
      // Endpoints never need a corner flag
      const cleaned = pts.map((p, idx, arr) =>
        idx > 0 && idx < arr.length - 1 && p.corner
          ? { x: p.x, y: p.y, corner: true }
          : { x: p.x, y: p.y }
      );
      const newStroke: TraceStroke = {
        id: `${item.id}-bez-${Date.now()}`,
        strokeIndex: orderedStrokes.length,
        points: cleaned,
        directionHint: `Bezier stroke ${orderedStrokes.length + 1} (${cleaned.length} pts)`,
        isDot: false,
      };
      commitStrokes([...orderedStrokes, newStroke]);
      setSelectedStrokeIdx(orderedStrokes.length);
      setSelectedPointIdx(cleaned.length - 1);
      setBezierDraftPoints([]);
      setBezierHoverPt(null);
    },
    [bezierDraftPoints, isReadOnly, item.id, orderedStrokes, commitStrokes]
  );

  // Switch tool cleanly (commits or clears active drafts)
  const selectAuthorTool = useCallback(
    (nextTool: AuthorToolMode) => {
      if (authorTool === 'bezier15' && nextTool !== 'bezier15' && bezierDraftPoints.length > 0) {
        if (bezierDraftPoints.length >= 2) {
          finalizeBezierDraft();
        } else {
          setBezierDraftPoints([]);
          setBezierHoverPt(null);
        }
      }
      if (nextTool !== 'line') setLineDraft(null);
      if (nextTool !== 'semiArc') setSemiArcDraft(null);
      if (nextTool !== 'eraser') setEraserHover(null);
      if (nextTool !== 'transform') setTransformReadout(null);
      setAuthorTool(nextTool);
    },
    [authorTool, bezierDraftPoints, finalizeBezierDraft]
  );

  const handleSelectAspect = (nextAspect: CanvasAspectRatio | 'auto') => {
    if (nextAspect === 'auto') {
      if (isReadOnly) {
        setSessionAspectOverride(undefined);
      } else {
        onUpdateTrace({
          ...trace,
          canvasAspect: undefined,
          updatedAt: new Date().toISOString(),
        });
      }
      return;
    }
    if (isReadOnly) {
      setSessionAspectOverride(nextAspect);
    } else {
      onUpdateTrace({
        ...trace,
        canvasAspect: nextAspect === autoAspect ? undefined : nextAspect,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const handleFit100 = useCallback(() => {
    updateCamera({ zoom: 1, panX: 0, panY: 0 }, true);
  }, [updateCamera]);

  const handleCenterOnSelection = useCallback(() => {
    let targetPts: NormalizedPoint[] = [];
    if (
      selectedStrokeIdx !== null &&
      selectedPointIdx !== null &&
      orderedStrokes[selectedStrokeIdx]?.points[selectedPointIdx]
    ) {
      targetPts = [orderedStrokes[selectedStrokeIdx].points[selectedPointIdx]];
    } else if (selectedStrokeIdx !== null && orderedStrokes[selectedStrokeIdx]?.points.length) {
      targetPts = orderedStrokes[selectedStrokeIdx].points;
    } else {
      targetPts = orderedStrokes.flatMap((s) => s.points);
    }

    if (targetPts.length === 0) {
      updateCamera(
        { zoom: Math.max(cameraRef.current.zoom, item.language === 'ur' ? 2.5 : 1.5), panX: 0, panY: 0 },
        true
      );
      return;
    }

    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const p of targetPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const defaultFocusZoom = item.language === 'ur' ? 2.5 : 1.75;
    const targetZoom = cameraRef.current.zoom <= 1.05 ? defaultFocusZoom : cameraRef.current.zoom;
    updateCamera({ zoom: targetZoom, panX: cx - 0.5, panY: cy - 0.5 }, true);
  }, [selectedStrokeIdx, selectedPointIdx, orderedStrokes, updateCamera, item.language]);

  // Non-passive wheel/trackpad pan + pinch-zoom up to 600%
  useEffect(() => {
    const el = artboardRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (testAsChild) return;
      const cur = cameraRef.current;
      const isPinchOrCtrlZoom = e.ctrlKey || e.metaKey;

      if (isPinchOrCtrlZoom) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        const nextZoom = clamp(cur.zoom * factor, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM);
        if (Math.abs(nextZoom - cur.zoom) < 0.005) return;

        const worldX = (sx - rect.width / 2) / (cur.zoom * rect.width) + 0.5 + cur.panX;
        const worldY = (sy - rect.height / 2) / (cur.zoom * rect.height) + 0.5 + cur.panY;
        const nextPanX = worldX - 0.5 - (sx - rect.width / 2) / (nextZoom * rect.width);
        const nextPanY = worldY - 0.5 - (sy - rect.height / 2) / (nextZoom * rect.height);
        updateCamera({ zoom: nextZoom, panX: nextPanX, panY: nextPanY }, false);
        return;
      }

      if (
        cur.zoom > 1.01 ||
        Math.abs(cur.panX) > 0.005 ||
        Math.abs(cur.panY) > 0.005
      ) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const nextPanX = cur.panX + e.deltaX / (cur.zoom * Math.max(1, rect.width));
        const nextPanY = cur.panY + e.deltaY / (cur.zoom * Math.max(1, rect.height));
        updateCamera({ zoom: cur.zoom, panX: nextPanX, panY: nextPanY }, false);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [testAsChild, updateCamera]);

  // Space-to-pan temporary override
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (testAsChild) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!spaceHeldRef.current) {
          spaceHeldRef.current = true;
          setIsSpaceHeld(true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceHeldRef.current = false;
        setIsSpaceHeld(false);
      }
    };
    const onBlur = () => {
      spaceHeldRef.current = false;
      setIsSpaceHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [testAsChild]);

  const resetChildPreview = useCallback(() => {
    setChildStrokeIdx(0);
    setChildCompleted(false);
    setChildUserStrokes([]);
    setChildLiveStroke([]);
    setChildCheckpointIdx(0);
    setChildIsDrawing(false);
    setChildNudgeMessage(null);
    demoRef.current = { active: false, strokeIdx: 0, t: 0 };
    setIsDemoPlaying(false);
  }, []);

  useEffect(() => {
    if (testAsChild) {
      resetChildPreview();
    } else {
      demoRef.current.active = false;
      setIsDemoPlaying(false);
    }
  }, [testAsChild, childFreeDraw, resetChildPreview]);

  const startDemo = useCallback(() => {
    if (orderedStrokes.length === 0) return;
    demoRef.current = { active: true, strokeIdx: 0, t: 0 };
    setIsDemoPlaying(true);
  }, [orderedStrokes.length]);

  const activeChildStroke = orderedStrokes[childStrokeIdx];
  const activeChildCheckpoints = useMemo(
    () => (activeChildStroke ? buildStrokeCheckpoints(activeChildStroke) : []),
    [activeChildStroke]
  );

  const completeChildStroke = useCallback(() => {
    audioService.playStrokeSuccess(childStrokeIdx);
    setChildLiveStroke([]);
    setChildCheckpointIdx(0);
    setChildIsDrawing(false);
    setChildNudgeMessage(null);

    if (childStrokeIdx + 1 >= orderedStrokes.length) {
      setChildCompleted(true);
      audioService.playCelebration();
      window.setTimeout(() => void audioService.playLearningItem(item), 360);
    } else {
      setChildStrokeIdx((prev) => prev + 1);
    }
  }, [childStrokeIdx, orderedStrokes.length, item]);

  // Toggle sharp bend / corner on an interior vertex
  const toggleCornerAt = useCallback(
    (sIdx: number, pIdx: number) => {
      if (isReadOnly) return;
      const stroke = orderedStrokes[sIdx];
      if (!stroke || stroke.isDot || pIdx <= 0 || pIdx >= stroke.points.length - 1) return;
      const next = orderedStrokes.map((s, idx) => {
        if (idx !== sIdx) return s;
        return {
          ...s,
          points: s.points.map((p, i) =>
            i === pIdx
              ? p.corner
                ? { x: p.x, y: p.y }
                : { x: p.x, y: p.y, corner: true }
              : p
          ),
        };
      });
      commitStrokes(next);
    },
    [isReadOnly, orderedStrokes, commitStrokes]
  );

  // ============================================================================
  // TRACE COPY / PASTE / DUPLICATE / FROM-ITEM ACTIONS
  // ============================================================================
  const handleCopySelectedStroke = useCallback(() => {
    if (selectedStrokeIdx === null) return;
    const stroke = orderedStrokes[selectedStrokeIdx];
    if (!stroke) return;
    onCopyStrokeToClipboard?.(item.id, stroke);
  }, [selectedStrokeIdx, orderedStrokes, item.id, onCopyStrokeToClipboard]);

  const handlePasteStroke = useCallback(() => {
    if (isReadOnly || !copiedStrokeClipboard) return;
    const src = copiedStrokeClipboard.stroke;
    const sameItem = copiedStrokeClipboard.sourceItemId === item.id;
    const offset = sameItem ? 0.025 : 0;
    const pasted: TraceStroke = {
      ...src,
      id: `${item.id}-paste-${Date.now().toString(36)}`,
      strokeIndex: orderedStrokes.length,
      points: src.points.map((p) => ({
        x: clamp01(p.x + offset),
        y: clamp01(p.y + offset),
        ...(p.corner ? { corner: true } : {}),
      })),
    };
    commitStrokes([...orderedStrokes, pasted]);
    setSelectedStrokeIdx(orderedStrokes.length);
    setSelectedPointIdx(0);
    onNotify?.(
      sameItem
        ? 'Pasted copied stroke onto canvas.'
        : `Pasted stroke from ${copiedStrokeClipboard.sourceItemId}.`
    );
  }, [isReadOnly, copiedStrokeClipboard, item.id, orderedStrokes, commitStrokes, onNotify]);

  const handleDuplicateSelectedStroke = useCallback(() => {
    if (isReadOnly || selectedStrokeIdx === null) return;
    const src = orderedStrokes[selectedStrokeIdx];
    if (!src) return;
    const duplicated: TraceStroke = {
      ...src,
      id: `${item.id}-dup-${Date.now().toString(36)}`,
      strokeIndex: selectedStrokeIdx + 1,
      points: src.points.map((p) => ({
        x: clamp01(p.x + 0.025),
        y: clamp01(p.y + 0.025),
        ...(p.corner ? { corner: true } : {}),
      })),
    };
    const next = [
      ...orderedStrokes.slice(0, selectedStrokeIdx + 1),
      duplicated,
      ...orderedStrokes.slice(selectedStrokeIdx + 1),
    ];
    commitStrokes(next);
    setSelectedStrokeIdx(selectedStrokeIdx + 1);
    setSelectedPointIdx(0);
  }, [isReadOnly, selectedStrokeIdx, orderedStrokes, item.id, commitStrokes]);

  const handleCopyFullTraceJson = useCallback(() => {
    const payload = {
      itemId: item.id,
      symbol: item.symbol,
      canvasAspect: activeAspect,
      strokes: orderedStrokes,
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(JSON.stringify(payload, null, 2))
        .then(() => onNotify?.(`Copied ${orderedStrokes.length} strokes as JSON.`))
        .catch(() => onNotify?.('Clipboard permission blocked by browser.'));
    }
  }, [item.id, item.symbol, activeAspect, orderedStrokes, onNotify]);

  const handleApplyCopyFromItem = useCallback(
    ({
      sourceItem,
      sourceTrace,
      mode,
      copyFraming,
    }: {
      sourceItem: LearningItem;
      sourceTrace: TracePath;
      mode: CopyTraceMode;
      copyFraming: boolean;
    }) => {
      if (isReadOnly) return;
      const stamp = Date.now().toString(36);
      const clonedStrokes: TraceStroke[] = [...sourceTrace.strokes]
        .sort((a, b) => a.strokeIndex - b.strokeIndex)
        .map((s, idx) => ({
          ...s,
          id: `${item.id}-cp-${stamp}-${idx}`,
          points: s.points.map((p) =>
            p.corner ? { x: p.x, y: p.y, corner: true } : { x: p.x, y: p.y }
          ),
        }));

      const merged =
        mode === 'append' ? [...orderedStrokes, ...clonedStrokes] : clonedStrokes;
      setUndoStack((prev) => [...prev.slice(-29), orderedStrokes]);

      const nextTrace: TracePath = {
        ...trace,
        strokes: merged.map((s, idx) => ({ ...s, strokeIndex: idx })),
        ...(copyFraming
          ? {
              canvasAspect: sourceTrace.canvasAspect,
              previewZoom: sourceTrace.previewZoom,
              previewPan: sourceTrace.previewPan,
            }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      onUpdateTrace(nextTrace);
      setSelectedStrokeIdx(merged.length > 0 ? (mode === 'append' ? orderedStrokes.length : 0) : null);
      setSelectedPointIdx(0);
      onNotify?.(
        `${mode === 'append' ? 'Appended' : 'Copied'} ${clonedStrokes.length} strokes from "${
          sourceItem.symbol
        }".`
      );
    },
    [isReadOnly, item.id, orderedStrokes, trace, onUpdateTrace, onNotify]
  );

  // Author keyboard shortcuts: Copy/Paste/Duplicate, Undo, Semi-Arc Flip (F), Bezier, Corner (C), Delete, Micro-Nudge
  useEffect(() => {
    if (testAsChild) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      const mod = e.metaKey || e.ctrlKey;
      const keyLower = e.key.toLowerCase();

      // Copy Stroke (allowed even in Read-Only Base Seed!)
      if (mod && keyLower === 'c') {
        const selectionText = window.getSelection()?.toString() ?? '';
        if (!selectionText && selectedStrokeIdx !== null && orderedStrokes[selectedStrokeIdx]) {
          e.preventDefault();
          handleCopySelectedStroke();
        }
        return;
      }

      if (isReadOnly) return;

      if (mod && keyLower === 'v' && copiedStrokeClipboard) {
        e.preventDefault();
        handlePasteStroke();
        return;
      }

      if (mod && keyLower === 'd' && selectedStrokeIdx !== null) {
        e.preventDefault();
        handleDuplicateSelectedStroke();
        return;
      }

      if (mod && keyLower === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Live Flip Semi-Arc side with 'F' (works even mid-drag!)
      if (!mod && keyLower === 'f' && (authorTool === 'semiArc' || semiArcDraft)) {
        e.preventDefault();
        setSemiArcFlip((v) => !v);
        return;
      }

      // Cancel active Line / Semi-Arc draft on Esc
      if (e.key === 'Escape') {
        if (lineDraft) {
          e.preventDefault();
          setLineDraft(null);
          return;
        }
        if (semiArcDraft) {
          e.preventDefault();
          setSemiArcDraft(null);
          return;
        }
      }

      // 15-Point Bezier draft controls
      if (authorTool === 'bezier15' && bezierDraftPoints.length > 0) {
        if (e.key === 'Enter') {
          e.preventDefault();
          finalizeBezierDraft();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setBezierDraftPoints([]);
          setBezierHoverPt(null);
          return;
        }
        if (e.key === 'Backspace') {
          e.preventDefault();
          setBezierDraftPoints((prev) => prev.slice(0, -1));
          return;
        }
        if (keyLower === 'c') {
          e.preventDefault();
          setBezierDraftPoints((prev) =>
            prev.map((p, idx) =>
              idx === prev.length - 1
                ? p.corner
                  ? { x: p.x, y: p.y }
                  : { x: p.x, y: p.y, corner: true }
                : p
            )
          );
          return;
        }
      }

      if (selectedStrokeIdx === null || selectedPointIdx === null) return;
      const stroke = orderedStrokes[selectedStrokeIdx];
      if (!stroke || !stroke.points[selectedPointIdx]) return;

      if (keyLower === 'c') {
        e.preventDefault();
        toggleCornerAt(selectedStrokeIdx, selectedPointIdx);
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (stroke.points.length <= 1) {
          commitStrokes(orderedStrokes.filter((_, i) => i !== selectedStrokeIdx));
        } else {
          const nextPts = stroke.points.filter((_, idx) => idx !== selectedPointIdx);
          const next = orderedStrokes.map((s, idx) =>
            idx === selectedStrokeIdx
              ? { ...s, points: nextPts, isDot: nextPts.length === 1 }
              : s
          );
          commitStrokes(next);
          setSelectedPointIdx(Math.max(0, selectedPointIdx - 1));
        }
        return;
      }

      // Micro-nudge: Shift+Arrow = 0.001 ultra-fine (600% Urdu precision); Arrow = 0.005
      const step = e.shiftKey ? 0.001 : 0.005;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      if (e.key === 'ArrowRight') dx = step;
      if (e.key === 'ArrowUp') dy = -step;
      if (e.key === 'ArrowDown') dy = step;
      if (dx !== 0 || dy !== 0) {
        e.preventDefault();
        const next = orderedStrokes.map((s, sIdx) => {
          if (sIdx !== selectedStrokeIdx) return s;
          return {
            ...s,
            points: s.points.map((p, pIdx) =>
              pIdx === selectedPointIdx
                ? {
                    x: clamp01(p.x + dx),
                    y: clamp01(p.y + dy),
                    ...(p.corner ? { corner: true } : {}),
                  }
                : p
            ),
          };
        });
        commitStrokes(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    testAsChild,
    isReadOnly,
    authorTool,
    bezierDraftPoints,
    lineDraft,
    semiArcDraft,
    finalizeBezierDraft,
    selectedStrokeIdx,
    selectedPointIdx,
    orderedStrokes,
    copiedStrokeClipboard,
    commitStrokes,
    handleUndo,
    toggleCornerAt,
    handleCopySelectedStroke,
    handlePasteStroke,
    handleDuplicateSelectedStroke,
  ]);

  // ============================================================================
  // SINGLE-LINE CENTERLINE AUTO-TRACER & GEMINI STROKE-ORDER ASSIST
  // ============================================================================
  const handleAutoTraceCenterline = useCallback(() => {
    if (isReadOnly) return;
    setAutoTraceError(null);
    try {
      const res = extractCenterlineStrokes(item, trace, activeAspect, {
        maxPointsPerStroke: MAX_BEZIER_POINTS,
      });
      if (res.strokes.length === 0) {
        setAutoTraceError(
          'Could not extract centerline pixels from this glyph. Try increasing Guide scale first.'
        );
        return;
      }
      commitStrokes(res.strokes);
      setSelectedStrokeIdx(0);
      setSelectedPointIdx(0);
      setAutoTraceNotice(
        `Extracted ${res.bodyCount} single-line ${res.bodyCount === 1 ? 'stroke' : 'strokes'}${
          res.dotCount > 0 ? ` + ${res.dotCount} ${res.dotCount === 1 ? 'dot' : 'dots'}` : ''
        } in ${res.elapsedMs}ms.`
      );
    } catch (err) {
      setAutoTraceError(
        err instanceof Error ? err.message : 'Centerline extraction failed unexpectedly.'
      );
    }
  }, [isReadOnly, item, trace, activeAspect, commitStrokes]);

  const handleAiOrderStrokes = useCallback(async () => {
    if (isReadOnly || isAiOrdering) return;
    setAutoTraceError(null);
    let workingStrokes = orderedStrokes;
    // If canvas is empty, extract centerline first automatically before ordering!
    if (workingStrokes.length === 0) {
      const extracted = extractCenterlineStrokes(item, trace, activeAspect, {
        maxPointsPerStroke: MAX_BEZIER_POINTS,
      });
      if (extracted.strokes.length === 0) {
        setAutoTraceError('No strokes found to order. Draw or auto-trace first.');
        return;
      }
      workingStrokes = extracted.strokes;
    }

    setIsAiOrdering(true);
    try {
      const assisted = await assistStrokeOrderWithGemini(item, trace, activeAspect, workingStrokes);
      commitStrokes(assisted.strokes);
      setSelectedStrokeIdx(0);
      setSelectedPointIdx(0);
      setAutoTraceNotice(
        assisted.notes
          ? `Gemini ordered ${assisted.strokes.length} strokes: ${assisted.notes}`
          : `Gemini ordered ${assisted.strokes.length} strokes with direction arrows & callouts.`
      );
    } catch (err) {
      setAutoTraceError(
        err instanceof Error ? err.message : 'Gemini Stroke-Order Assist failed.'
      );
    } finally {
      setIsAiOrdering(false);
    }
  }, [isReadOnly, isAiOrdering, orderedStrokes, item, trace, activeAspect, commitStrokes]);

  // ============================================================================
  // MAIN CANVAS RENDER LOOP
  // ============================================================================
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(240, Math.round(rect.width));
      const height = Math.max(200, Math.round(rect.height));

      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      const vp = activeViewportRef.current;
      const z = vp.zoom;
      const unit = Math.min(width, height);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Apply world camera transform
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(z, z);
      ctx.translate(-(0.5 + vp.panX) * width, -(0.5 + vp.panY) * height);

      // Normalized artboard sheet frame (visible when zoomed out <100% or panned)
      if (z < 0.99 || Math.abs(vp.panX) > 0.005 || Math.abs(vp.panY) > 0.005) {
        ctx.strokeStyle = 'rgba(200, 109, 59, 0.35)';
        ctx.lineWidth = 1.5 / z;
        ctx.setLineDash([6 / z, 4 / z]);
        ctx.strokeRect(0, 0, width, height);
        ctx.setLineDash([]);
      }

      if (showGrid || testAsChild) {
        if (showGrid && !testAsChild) {
          ctx.strokeStyle = 'rgba(110, 98, 86, 0.09)';
          ctx.lineWidth = 1 / z;
          for (let i = 1; i < 10; i++) {
            const x = (width * i) / 10;
            const y = (height * i) / 10;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }
        }

        // Unified handwriting baselines (cap 0.2, mid 0.5, Urdu/Latin baseline 0.72, descender 0.85)
        ctx.strokeStyle = testAsChild
          ? 'rgba(110, 98, 86, 0.16)'
          : 'rgba(47, 93, 140, 0.24)';
        ctx.lineWidth = 1 / z;
        HANDWRITING_BASELINES.forEach((ratio, idx) => {
          ctx.beginPath();
          ctx.setLineDash(idx === 1 ? [6 / z, 6 / z] : []);
          ctx.moveTo(12, height * ratio);
          ctx.lineTo(width - 12, height * ratio);
          ctx.stroke();
        });
        ctx.setLineDash([]);
      }

      // Active magnetic snap alignment hairlines
      if (!testAsChild && activeSnapLines) {
        ctx.save();
        ctx.strokeStyle = '#C86D3B';
        ctx.lineWidth = 1.25 / z;
        ctx.setLineDash([4 / z, 4 / z]);
        if (activeSnapLines.x !== undefined) {
          ctx.beginPath();
          ctx.moveTo(activeSnapLines.x * width, 0);
          ctx.lineTo(activeSnapLines.x * width, height);
          ctx.stroke();
        }
        if (activeSnapLines.y !== undefined) {
          ctx.beginPath();
          ctx.moveTo(0, activeSnapLines.y * height);
          ctx.lineTo(width, activeSnapLines.y * height);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Guide glyph / word scaled cleanly to artboard height & measured width
      const text = trace.guideText || item.symbol;
      const scale = trace.guideScale || 1.0;
      const isUrdu = item.language === 'ur';
      const fontFamily =
        trace.fontFamily ||
        item.fontFamilyOverride ||
        (isUrdu
          ? "'Jameel Noori Nastaliq', 'Noto Nastaliq Urdu', serif"
          : 'Outfit, sans-serif');

      const layout = resolveGuideTextLayout(ctx, {
        text,
        isUrdu,
        width,
        height,
        fontFamily,
        guideScale: scale,
      });

      ctx.save();
      ctx.font = layout.fontString;
      ctx.fillStyle = `rgba(43, 36, 29, ${guideOpacity})`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = layout.direction;
      ctx.fillText(text, layout.centerX, layout.centerY);
      ctx.restore();

      const childStrokePx = Math.max(3, unit * effectiveStrokeWidth);
      const toleranceBandPx = Math.max(6, unit * effectiveHitTolerance * 0.82);

      if (testAsChild) {
        if (!childFreeDraw && orderedStrokes.length > 0) {
          orderedStrokes.forEach((stroke, idx) => {
            const isDone = childCompleted || idx < childStrokeIdx;
            const isCurrent = !childCompleted && idx === childStrokeIdx;

            if (stroke.isDot || stroke.points.length === 1) {
              const pt = denormalizePoint(stroke.points[0], width, height);
              if (isCurrent) {
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, unit * effectiveHitTolerance * 0.55, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(200, 109, 59, 0.1)';
                ctx.fill();
              }
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, unit * (isDone ? 0.036 : 0.032), 0, Math.PI * 2);
              if (isDone) {
                ctx.fillStyle = '#3E7B5E';
                ctx.fill();
              } else {
                ctx.fillStyle = isCurrent
                  ? 'rgba(200, 109, 59, 0.24)'
                  : 'rgba(47, 93, 140, 0.14)';
                ctx.fill();
                ctx.strokeStyle = isCurrent ? '#C86D3B' : 'rgba(47, 93, 140, 0.35)';
                ctx.lineWidth = 2.5 / z;
                ctx.setLineDash([4 / z, 4 / z]);
                ctx.stroke();
                ctx.setLineDash([]);
              }
            } else {
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              if (isDone) {
                traceSmoothCurveOnContext(ctx, stroke.points, width, height);
                ctx.strokeStyle = '#3E7B5E';
                ctx.lineWidth = childStrokePx;
                ctx.stroke();
              } else if (isCurrent) {
                traceSmoothCurveOnContext(ctx, stroke.points, width, height);
                ctx.strokeStyle = childIsDrawing
                  ? 'rgba(62, 123, 94, 0.16)'
                  : 'rgba(47, 93, 140, 0.16)';
                ctx.lineWidth = toleranceBandPx;
                ctx.stroke();

                traceSmoothCurveOnContext(ctx, stroke.points, width, height);
                ctx.strokeStyle = 'rgba(47, 93, 140, 0.72)';
                ctx.lineWidth = 3 / z;
                ctx.setLineDash([8 / z, 8 / z]);
                ctx.stroke();
                ctx.setLineDash([]);
              } else {
                traceSmoothCurveOnContext(ctx, stroke.points, width, height);
                ctx.strokeStyle = 'rgba(110, 98, 86, 0.22)';
                ctx.lineWidth = 3 / z;
                ctx.setLineDash([5 / z, 7 / z]);
                ctx.stroke();
                ctx.setLineDash([]);
              }
            }
          });
        }

        const drawUserInk = (pts: NormalizedPoint[]) => {
          if (pts.length === 0) return;
          ctx.save();
          ctx.strokeStyle = '#2F5D8C';
          ctx.fillStyle = '#2F5D8C';
          ctx.lineWidth = childStrokePx;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (pts.length === 1) {
            const p = denormalizePoint(pts[0], width, height);
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(8, childStrokePx * 0.55), 0, Math.PI * 2);
            ctx.fill();
          } else {
            traceSmoothCurveOnContext(ctx, pts, width, height);
            ctx.stroke();
          }
          ctx.restore();
        };
        childUserStrokes.forEach(drawUserInk);
        if (childLiveStroke.length > 0) drawUserInk(childLiveStroke);

        if (demoRef.current.active && orderedStrokes.length > 0) {
          const dState = demoRef.current;
          const active = orderedStrokes[dState.strokeIdx];
          if (active) {
            dState.t += dt * (active.isDot ? 1.4 : 0.72);
            if (dState.t >= 1.15) {
              if (dState.strokeIdx + 1 < orderedStrokes.length) {
                dState.strokeIdx += 1;
                dState.t = 0;
              } else {
                dState.active = false;
                setIsDemoPlaying(false);
              }
            }
            const clampedT = Math.min(1, dState.t);
            const sample = sampleStrokeAt(active, clampedT);
            const pos = denormalizePoint(sample.point, width, height);

            if (!active.isDot && active.points.length > 1) {
              ctx.beginPath();
              const steps = 28;
              for (let i = 0; i <= steps; i++) {
                const st = (clampedT * i) / steps;
                const sp = denormalizePoint(sampleStrokeAt(active, st).point, width, height);
                if (i === 0) ctx.moveTo(sp.x, sp.y);
                else ctx.lineTo(sp.x, sp.y);
              }
              ctx.strokeStyle = 'rgba(200, 109, 59, 0.58)';
              ctx.lineWidth = Math.max(8, childStrokePx * 0.85);
              ctx.lineCap = 'round';
              ctx.stroke();
            }

            ctx.save();
            ctx.translate(pos.x, pos.y);
            const demoR = 16 / z;
            ctx.beginPath();
            ctx.arc(0, 0, demoR, 0, Math.PI * 2);
            ctx.fillStyle = '#C86D3B';
            ctx.fill();
            ctx.lineWidth = 3 / z;
            ctx.strokeStyle = '#FBF9F5';
            ctx.stroke();
            if (!active.isDot) {
              ctx.rotate(sample.angle);
              ctx.scale(1 / z, 1 / z);
              ctx.beginPath();
              ctx.moveTo(6, 0);
              ctx.lineTo(-4, -5);
              ctx.lineTo(-4, 5);
              ctx.closePath();
              ctx.fillStyle = '#FFFFFF';
              ctx.fill();
            }
            ctx.restore();
          }
        }
      } else {
        // Authoring curve strokes in world space (honoring sharp corners cleanly)
        orderedStrokes.forEach((stroke, sIdx) => {
          const color = STROKE_COLORS[sIdx % STROKE_COLORS.length];
          const isSelectedStroke = selectedStrokeIdx === sIdx;
          if (stroke.points.length === 0) return;

          if (!stroke.isDot && stroke.points.length > 1) {
            if (isSelectedStroke) {
              traceSmoothCurveOnContext(ctx, stroke.points, width, height);
              ctx.strokeStyle = `${color}28`;
              ctx.lineWidth = 16 / z;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.stroke();
            }

            traceSmoothCurveOnContext(ctx, stroke.points, width, height);
            ctx.strokeStyle = color;
            ctx.lineWidth = (isSelectedStroke ? 6.5 : 5) / z;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
        });

        // Live freehand draw preview
        if (liveDrawPoints.length > 0) {
          traceSmoothCurveOnContext(ctx, liveDrawPoints, width, height);
          ctx.strokeStyle = '#2B241D';
          ctx.lineWidth = 6.5 / z;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }

        // Live Line Tool preview
        if (lineDraft) {
          const linePts = buildLineStrokePoints(
            lineDraft.start,
            lineDraft.end,
            lineDraft.shiftSnap,
            aspectNumber
          );
          traceSmoothCurveOnContext(ctx, linePts, width, height);
          ctx.strokeStyle = '#C86D3B';
          ctx.lineWidth = 5.5 / z;
          ctx.lineCap = 'round';
          ctx.setLineDash([8 / z, 5 / z]);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Live Semi-Arc Tool preview (with chord guide + flip direction)
        if (semiArcDraft) {
          const chordStart = denormalizePoint(semiArcDraft.start, width, height);
          const chordEnd = denormalizePoint(semiArcDraft.end, width, height);
          ctx.beginPath();
          ctx.moveTo(chordStart.x, chordStart.y);
          ctx.lineTo(chordEnd.x, chordEnd.y);
          ctx.strokeStyle = 'rgba(110, 98, 86, 0.35)';
          ctx.lineWidth = 1.5 / z;
          ctx.setLineDash([4 / z, 4 / z]);
          ctx.stroke();
          ctx.setLineDash([]);

          const arcPts = buildSemiArcPoints(semiArcDraft.start, semiArcDraft.end, {
            flip: semiArcFlip,
            preset: semiArcPreset,
            aspectRatio: aspectNumber,
          });
          traceSmoothCurveOnContext(ctx, arcPts, width, height);
          ctx.strokeStyle = '#2F5D8C';
          ctx.lineWidth = 5.5 / z;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }

        // Live 15-Point Bezier draft preview
        if (bezierDraftPoints.length > 0) {
          const previewPts = bezierHoverPt
            ? [...bezierDraftPoints, bezierHoverPt]
            : bezierDraftPoints;
          if (previewPts.length >= 2) {
            traceSmoothCurveOnContext(ctx, previewPts, width, height);
            ctx.strokeStyle = '#2F5D8C';
            ctx.lineWidth = 5.5 / z;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.setLineDash([8 / z, 5 / z]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // Direct Eraser stroke hover crimson highlight in world space
        if (authorTool === 'eraser' && eraserHover?.kind === 'stroke') {
          const targetStroke = orderedStrokes[eraserHover.strokeIndex];
          if (targetStroke && !targetStroke.isDot && targetStroke.points.length > 1) {
            traceSmoothCurveOnContext(ctx, targetStroke.points, width, height);
            ctx.strokeStyle = 'rgba(184, 59, 46, 0.42)';
            ctx.lineWidth = 16 / z;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
        }
      }

      // Restore to crisp screen-pixel coordinates for handles, corner diamonds, and arrows
      ctx.restore();

      if (testAsChild) {
        if (!childFreeDraw && orderedStrokes.length > 0) {
          orderedStrokes.forEach((stroke, idx) => {
            const isDone = childCompleted || idx < childStrokeIdx;
            const isCurrent = !childCompleted && idx === childStrokeIdx;
            if (!isDone && stroke.points.length > 0) {
              const start = worldToScreenPoint(stroke.points[0], width, height, vp);
              const r = isCurrent ? 15 : 11;
              ctx.beginPath();
              ctx.arc(start.x, start.y, r, 0, Math.PI * 2);
              ctx.fillStyle = isCurrent ? '#C86D3B' : '#EFE9DC';
              ctx.fill();
              ctx.strokeStyle = isCurrent ? '#FBF9F5' : '#C9BDAA';
              ctx.lineWidth = 2;
              ctx.stroke();

              ctx.fillStyle = isCurrent ? '#FFFFFF' : '#6E6256';
              ctx.font = `700 ${isCurrent ? 12 : 10}px "Outfit", sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(idx + 1), start.x, start.y + 0.5);
            }
          });
        }
      } else {
        orderedStrokes.forEach((stroke, sIdx) => {
          const color = STROKE_COLORS[sIdx % STROKE_COLORS.length];
          const isSelectedStroke = selectedStrokeIdx === sIdx;
          if (stroke.points.length === 0) return;

          if (stroke.isDot || stroke.points.length === 1) {
            const pt = worldToScreenPoint(stroke.points[0], width, height, vp);
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, isSelectedStroke ? 18 : 15, 0, Math.PI * 2);
            ctx.fillStyle = `${color}30`;
            ctx.fill();
            ctx.strokeStyle = color;
            ctx.lineWidth = isSelectedStroke ? 3.5 : 2.5;
            ctx.stroke();
          } else {
            const mid = sampleStrokeAt(stroke, 0.54);
            const mp = worldToScreenPoint(mid.point, width, height, vp);
            ctx.save();
            ctx.translate(mp.x, mp.y);
            ctx.rotate(mid.angle);
            ctx.beginPath();
            ctx.moveTo(8, 0);
            ctx.lineTo(-5, -6);
            ctx.lineTo(-5, 6);
            ctx.closePath();
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.restore();
          }

          stroke.points.forEach((p, pIdx) => {
            const cp = worldToScreenPoint(p, width, height, vp);
            const isSelectedPt = isSelectedStroke && selectedPointIdx === pIdx;
            const isHoveredPt =
              hoverTarget?.strokeIndex === sIdx && hoverTarget?.pointIndex === pIdx;
            const isEraserVertexHit =
              authorTool === 'eraser' &&
              eraserHover?.kind === 'vertex' &&
              eraserHover.strokeIndex === sIdx &&
              eraserHover.pointIndex === pIdx;

            if (pIdx === 0) {
              const radius = isSelectedPt || isHoveredPt || isEraserVertexHit ? 13 : 11;
              if (isSelectedPt || isEraserVertexHit) {
                ctx.beginPath();
                ctx.arc(cp.x, cp.y, radius + 4, 0, Math.PI * 2);
                ctx.strokeStyle = isEraserVertexHit ? '#B83B2E' : '#2B241D';
                ctx.lineWidth = 2;
                ctx.stroke();
              }
              ctx.beginPath();
              ctx.arc(cp.x, cp.y, radius, 0, Math.PI * 2);
              ctx.fillStyle = isEraserVertexHit ? '#B83B2E' : color;
              ctx.fill();
              ctx.strokeStyle = '#FFFFFF';
              ctx.lineWidth = 2;
              ctx.stroke();

              ctx.fillStyle = '#FFFFFF';
              ctx.font = '700 11px "Outfit", sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(sIdx + 1), cp.x, cp.y + 0.5);
            } else if (pIdx === stroke.points.length - 1) {
              const size = isSelectedPt || isHoveredPt || isEraserVertexHit ? 11.5 : 9.5;
              ctx.save();
              ctx.translate(cp.x, cp.y);
              if (isSelectedPt || isEraserVertexHit) {
                ctx.strokeStyle = isEraserVertexHit ? '#B83B2E' : '#2B241D';
                ctx.lineWidth = 2;
                ctx.strokeRect(-size / 2 - 3, -size / 2 - 3, size + 6, size + 6);
              }
              ctx.fillStyle = isEraserVertexHit ? '#B83B2E' : '#FBF9F5';
              ctx.strokeStyle = isEraserVertexHit ? '#B83B2E' : color;
              ctx.lineWidth = 2.5;
              ctx.fillRect(-size / 2, -size / 2, size, size);
              ctx.strokeRect(-size / 2, -size / 2, size, size);
              ctx.restore();
            } else if (p.corner) {
              // Sharp Bend / Cusp Corner Handle -> Crisp Rotated Diamond
              const r = isSelectedPt || isHoveredPt || isEraserVertexHit ? 8 : 6.4;
              ctx.save();
              ctx.translate(cp.x, cp.y);
              ctx.rotate(Math.PI / 4);
              if (isSelectedPt || isEraserVertexHit) {
                ctx.strokeStyle = isEraserVertexHit ? '#B83B2E' : '#2B241D';
                ctx.lineWidth = 2;
                ctx.strokeRect(-r - 2.5, -r - 2.5, (r + 2.5) * 2, (r + 2.5) * 2);
              }
              ctx.fillStyle = isEraserVertexHit ? '#B83B2E' : isSelectedPt ? '#2B241D' : '#C86D3B';
              ctx.strokeStyle = '#FFFFFF';
              ctx.lineWidth = 2;
              ctx.fillRect(-r, -r, r * 2, r * 2);
              ctx.strokeRect(-r, -r, r * 2, r * 2);
              ctx.restore();
            } else {
              // Smooth Curve Interior Handle -> Circle
              const r = isSelectedPt || isHoveredPt || isEraserVertexHit ? 7 : 5.2;
              if (isSelectedPt || isEraserVertexHit) {
                ctx.beginPath();
                ctx.arc(cp.x, cp.y, r + 3.5, 0, Math.PI * 2);
                ctx.strokeStyle = isEraserVertexHit ? '#B83B2E' : '#2B241D';
                ctx.lineWidth = 2;
                ctx.stroke();
              }
              ctx.beginPath();
              ctx.arc(cp.x, cp.y, r, 0, Math.PI * 2);
              ctx.fillStyle = isEraserVertexHit ? '#B83B2E' : isSelectedPt ? color : '#FBF9F5';
              ctx.fill();
              ctx.strokeStyle = isEraserVertexHit ? '#B83B2E' : color;
              ctx.lineWidth = 2;
              ctx.stroke();
            }
          });
        });

        // Screen-space handles for Line Tool draft
        if (lineDraft) {
          const pts = buildLineStrokePoints(
            lineDraft.start,
            lineDraft.end,
            lineDraft.shiftSnap,
            aspectNumber
          );
          const sPt = worldToScreenPoint(pts[0], width, height, vp);
          const ePt = worldToScreenPoint(pts[1], width, height, vp);
          [sPt, ePt].forEach((cp, idx) => {
            ctx.beginPath();
            ctx.arc(cp.x, cp.y, idx === 0 ? 7 : 6, 0, Math.PI * 2);
            ctx.fillStyle = idx === 0 ? '#C86D3B' : '#FBF9F5';
            ctx.fill();
            ctx.strokeStyle = '#C86D3B';
            ctx.lineWidth = 2;
            ctx.stroke();
          });
        }

        // Screen-space handles for Semi-Arc Tool draft
        if (semiArcDraft) {
          const arcPts = buildSemiArcPoints(semiArcDraft.start, semiArcDraft.end, {
            flip: semiArcFlip,
            preset: semiArcPreset,
            aspectRatio: aspectNumber,
          });
          const sPt = worldToScreenPoint(arcPts[0], width, height, vp);
          const mPt = worldToScreenPoint(arcPts[Math.floor(arcPts.length / 2)], width, height, vp);
          const ePt = worldToScreenPoint(arcPts[arcPts.length - 1], width, height, vp);
          [sPt, ePt].forEach((cp, idx) => {
            ctx.beginPath();
            ctx.arc(cp.x, cp.y, idx === 0 ? 7 : 6, 0, Math.PI * 2);
            ctx.fillStyle = idx === 0 ? '#2F5D8C' : '#FBF9F5';
            ctx.fill();
            ctx.strokeStyle = '#2F5D8C';
            ctx.lineWidth = 2;
            ctx.stroke();
          });
          // Bulge peak indicator diamond
          ctx.save();
          ctx.translate(mPt.x, mPt.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#C86D3B';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.8;
          ctx.fillRect(-5, -5, 10, 10);
          ctx.strokeRect(-5, -5, 10, 10);
          ctx.restore();
        }

        // Screen-space Transform Box overlay (Move, Scale 8-handles, Rotate stem)
        if (authorTool === 'transform' && !isReadOnly) {
          const targetList =
            transformScope === 'all'
              ? orderedStrokes
              : selectedStrokeIdx !== null && orderedStrokes[selectedStrokeIdx]
              ? [orderedStrokes[selectedStrokeIdx]]
              : [];
          const bounds = computeStrokesBounds(targetList);
          if (bounds) {
            const box = getScreenTransformBox(bounds, width, height, vp);

            ctx.save();
            // Bounding frame
            ctx.strokeStyle = '#2F5D8C';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
            ctx.setLineDash([]);

            // Rotate stem + circular knob
            ctx.beginPath();
            ctx.moveTo(box.cx, box.top);
            ctx.lineTo(box.rotateKnob.x, box.rotateKnob.y);
            ctx.strokeStyle = '#2F5D8C';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(box.rotateKnob.x, box.rotateKnob.y, 7, 0, Math.PI * 2);
            ctx.fillStyle = '#C86D3B';
            ctx.fill();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2;
            ctx.stroke();

            // 8 square resize handles
            Object.values(box.handles).forEach((hp) => {
              ctx.fillStyle = '#FBF9F5';
              ctx.strokeStyle = '#2F5D8C';
              ctx.lineWidth = 2;
              ctx.fillRect(hp.x - 5, hp.y - 5, 10, 10);
              ctx.strokeRect(hp.x - 5, hp.y - 5, 10, 10);
            });
            ctx.restore();
          }
        }

        // Screen-space handles for 15-Point Bezier draft points
        bezierDraftPoints.forEach((p, idx) => {
          const cp = worldToScreenPoint(p, width, height, vp);
          if (p.corner) {
            ctx.save();
            ctx.translate(cp.x, cp.y);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = '#C86D3B';
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2;
            ctx.fillRect(-6.5, -6.5, 13, 13);
            ctx.strokeRect(-6.5, -6.5, 13, 13);
            ctx.restore();
          } else {
            ctx.beginPath();
            ctx.arc(cp.x, cp.y, idx === 0 ? 10 : 7, 0, Math.PI * 2);
            ctx.fillStyle = idx === 0 ? '#2F5D8C' : '#FBF9F5';
            ctx.fill();
            ctx.strokeStyle = '#2F5D8C';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          ctx.fillStyle = idx === 0 || p.corner ? '#FFFFFF' : '#2B241D';
          ctx.font = '700 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(idx + 1), cp.x, cp.y + 0.5);
        });
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [
    item,
    trace.guideText,
    trace.guideScale,
    trace.fontFamily,
    activeAspect,
    aspectNumber,
    guideOpacity,
    showGrid,
    activeSnapLines,
    testAsChild,
    isReadOnly,
    authorTool,
    transformScope,
    eraserHover,
    lineDraft,
    semiArcDraft,
    semiArcFlip,
    semiArcPreset,
    childFreeDraw,
    childStrokeIdx,
    childCompleted,
    childIsDrawing,
    childUserStrokes,
    childLiveStroke,
    orderedStrokes,
    selectedStrokeIdx,
    selectedPointIdx,
    hoverTarget,
    liveDrawPoints,
    bezierDraftPoints,
    bezierHoverPt,
    effectiveStrokeWidth,
    effectiveHitTolerance,
  ]);

  // ============================================================================
  // ERASER HIT-TEST & TRANSFORM BOX HELPERS
  // ============================================================================
  const findEraserTarget = useCallback(
    (
      pt: NormalizedPoint,
      strokes: TraceStroke[],
      width: number,
      height: number,
      zoom: number,
      allowVertex = true
    ):
      | { kind: 'vertex'; strokeIndex: number; pointIndex: number }
      | { kind: 'stroke'; strokeIndex: number }
      | null => {
      if (allowVertex) {
        const vHit = findNearestVertexScreen(pt, strokes, width, height, zoom, 16);
        if (vHit) {
          const stroke = strokes[vHit.strokeIndex];
          if (stroke && !stroke.isDot && stroke.points.length > 2) {
            return { kind: 'vertex', strokeIndex: vHit.strokeIndex, pointIndex: vHit.pointIndex };
          }
          return { kind: 'stroke', strokeIndex: vHit.strokeIndex };
        }
      }
      const sHit = findNearestStrokeSegmentScreen(pt, strokes, width, height, zoom, 18);
      if (sHit) return { kind: 'stroke', strokeIndex: sHit.strokeIndex };
      return null;
    },
    []
  );

  const applyEraserTarget = (
    strokes: TraceStroke[],
    target:
      | { kind: 'vertex'; strokeIndex: number; pointIndex: number }
      | { kind: 'stroke'; strokeIndex: number }
  ): TraceStroke[] => {
    if (target.kind === 'vertex') {
      return strokes
        .map((s, sIdx) => {
          if (sIdx !== target.strokeIndex) return s;
          const nextPts = s.points.filter((_, pIdx) => pIdx !== target.pointIndex);
          // Strip outer corner flags if an endpoint changed
          const cleaned = nextPts.map((p, idx, arr) =>
            idx > 0 && idx < arr.length - 1 && p.corner
              ? { x: p.x, y: p.y, corner: true }
              : { x: p.x, y: p.y }
          );
          return { ...s, points: cleaned, isDot: cleaned.length === 1 };
        })
        .filter((s) => s.points.length > 0);
    }
    return strokes.filter((_, idx) => idx !== target.strokeIndex);
  };

  // ============================================================================
  // POINTER INTERACTION HANDLERS
  // ============================================================================
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const vp = activeViewportRef.current;

    // Panning in Author Mode (Hand tool, Space-drag, or Middle mouse button)
    if (
      !testAsChild &&
      (authorTool === 'pan' || spaceHeldRef.current || e.button === 1)
    ) {
      e.preventDefault();
      panDragRef.current = {
        active: true,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: cameraRef.current.panX,
        startPanY: cameraRef.current.panY,
      };
      setIsPanDragging(true);
      return;
    }

    const pt = normalizePoint(e.clientX, e.clientY, rect, vp);

    if (testAsChild) {
      if (demoRef.current.active) {
        demoRef.current.active = false;
        setIsDemoPlaying(false);
      }

      if (childFreeDraw || orderedStrokes.length === 0) {
        setChildIsDrawing(true);
        setChildLiveStroke([pt]);
        return;
      }

      if (childCompleted || !activeChildStroke) return;

      if (activeChildStroke.isDot || activeChildStroke.points.length === 1) {
        if (distance(pt, activeChildStroke.points[0]) <= effectiveHitTolerance * 1.15) {
          completeChildStroke();
        } else {
          audioService.playGentleNudge();
          setChildNudgeMessage('Tap closer to the highlighted dot.');
        }
        return;
      }

      if (isPointNearStroke(pt, activeChildStroke, effectiveHitTolerance * 1.15)) {
        setChildIsDrawing(true);
        setChildLiveStroke([pt]);
        setChildNudgeMessage(null);
        const nextCp = advanceCheckpointProgress(
          pt,
          activeChildCheckpoints,
          0,
          effectiveHitTolerance * 1.05
        );
        setChildCheckpointIdx(nextCp);
      } else {
        audioService.playGentleNudge();
        setChildNudgeMessage(`Start near circle ${childStrokeIdx + 1}.`);
      }
      return;
    }

    if (isReadOnly) {
      const vertexHit = findNearestVertexScreen(
        pt,
        orderedStrokes,
        rect.width,
        rect.height,
        vp.zoom,
        20
      );
      if (vertexHit) {
        setSelectedStrokeIdx(vertexHit.strokeIndex);
        setSelectedPointIdx(vertexHit.pointIndex);
      }
      return;
    }

    // Transform Box tool: Rotate knob, 8 scale handles, move inside box, or select stroke
    if (authorTool === 'transform') {
      const targetIndices =
        transformScope === 'all'
          ? orderedStrokes.map((_, i) => i)
          : selectedStrokeIdx !== null && orderedStrokes[selectedStrokeIdx]
          ? [selectedStrokeIdx]
          : [];
      const targetStrokes = targetIndices.map((i) => orderedStrokes[i]);
      const bounds = computeStrokesBounds(targetStrokes);

      if (bounds) {
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const box = getScreenTransformBox(bounds, rect.width, rect.height, vp);

        // 1. Rotate knob
        if (Math.hypot(sx - box.rotateKnob.x, sy - box.rotateKnob.y) <= 13) {
          const startRotateAngle = Math.atan2(sy - box.cy, sx - box.cx);
          transformDragRef.current = {
            active: true,
            mode: 'rotate',
            startWorldPt: pt,
            origin: { x: bounds.cx, y: bounds.cy },
            initialBounds: bounds,
            startRotateAngle,
            targetIndices,
            beforeSnapshot: orderedStrokes,
            latestStrokes: orderedStrokes,
          };
          setTransformReadout('Rotate 0°');
          return;
        }

        // 2. 8 resize handles
        const handleEntries = Object.entries(box.handles) as Array<
          ['nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w', { x: number; y: number }]
        >;
        const hitHandle = handleEntries.find(([, hp]) => Math.hypot(sx - hp.x, sy - hp.y) <= 11);
        if (hitHandle) {
          const hKey = hitHandle[0];
          const originX = hKey.includes('w')
            ? bounds.maxX
            : hKey.includes('e')
            ? bounds.minX
            : bounds.cx;
          const originY = hKey.includes('n')
            ? bounds.maxY
            : hKey.includes('s')
            ? bounds.minY
            : bounds.cy;
          transformDragRef.current = {
            active: true,
            mode: 'scale',
            handle: hKey,
            startWorldPt: pt,
            origin: { x: originX, y: originY },
            initialBounds: bounds,
            startRotateAngle: 0,
            targetIndices,
            beforeSnapshot: orderedStrokes,
            latestStrokes: orderedStrokes,
          };
          setTransformReadout('Scale 100% × 100%');
          return;
        }

        // 3. Inside bounding box -> Move / Translate
        if (sx >= box.left && sx <= box.right && sy >= box.top && sy <= box.bottom) {
          transformDragRef.current = {
            active: true,
            mode: 'move',
            startWorldPt: pt,
            origin: { x: bounds.cx, y: bounds.cy },
            initialBounds: bounds,
            startRotateAngle: 0,
            targetIndices,
            beforeSnapshot: orderedStrokes,
            latestStrokes: orderedStrokes,
          };
          setTransformReadout('Move +0.000, +0.000');
          return;
        }
      }

      // Click outside box -> pick another stroke cleanly
      const segHit = findNearestStrokeSegmentScreen(
        pt,
        orderedStrokes,
        rect.width,
        rect.height,
        vp.zoom,
        22
      );
      if (segHit) {
        setSelectedStrokeIdx(segHit.strokeIndex);
        setSelectedPointIdx(null);
      } else {
        const vHit = findNearestVertexScreen(pt, orderedStrokes, rect.width, rect.height, vp.zoom, 20);
        if (vHit) {
          setSelectedStrokeIdx(vHit.strokeIndex);
          setSelectedPointIdx(null);
        }
      }
      return;
    }

    // Direct Eraser tool (vertex-first on click, stroke sweep on drag)
    if (authorTool === 'eraser') {
      const target = findEraserTarget(pt, orderedStrokes, rect.width, rect.height, vp.zoom, true);
      if (target) {
        const next = applyEraserTarget(orderedStrokes, target);
        eraserSweepRef.current = {
          active: true,
          beforeSnapshot: orderedStrokes,
          latestStrokes: next,
          erasedCount: 1,
        };
        setDragPreviewStrokes(next);
        setEraserHover(null);
      } else {
        eraserSweepRef.current = {
          active: true,
          beforeSnapshot: orderedStrokes,
          latestStrokes: orderedStrokes,
          erasedCount: 0,
        };
      }
      return;
    }

    // Straight Line drafting tool
    if (authorTool === 'line') {
      const snapped =
        snapEnabled && !e.altKey
          ? snapPointToGuides(pt, orderedStrokes, -1, -1, rect.width, rect.height, vp.zoom, 8).point
          : pt;
      setLineDraft({ start: snapped, end: snapped, shiftSnap: e.shiftKey });
      return;
    }

    // Semi-Arc drafting tool
    if (authorTool === 'semiArc') {
      const snapped =
        snapEnabled && !e.altKey
          ? snapPointToGuides(pt, orderedStrokes, -1, -1, rect.width, rect.height, vp.zoom, 8).point
          : pt;
      setSemiArcDraft({ start: snapped, end: snapped });
      return;
    }

    // 15-Point Bezier click-to-place mode
    if (authorTool === 'bezier15') {
      const snapped = snapEnabled
        ? snapPointToGuides(pt, orderedStrokes, -1, -1, rect.width, rect.height, vp.zoom, 8).point
        : pt;
      const placed: NormalizedPoint = e.altKey
        ? { x: snapped.x, y: snapped.y, corner: true }
        : { x: snapped.x, y: snapped.y };
      const nextDraft = [...bezierDraftPoints, placed];
      if (nextDraft.length >= MAX_BEZIER_POINTS) {
        finalizeBezierDraft(nextDraft);
      } else {
        setBezierDraftPoints(nextDraft);
      }
      return;
    }

    if (authorTool === 'dot') {
      const nextStroke: TraceStroke = {
        id: `${item.id}-s-${Date.now()}`,
        strokeIndex: orderedStrokes.length,
        points: [pt],
        directionHint: item.language === 'ur' ? 'نقطہ (Tap dot)' : 'Tap dot',
        isDot: true,
      };
      commitStrokes([...orderedStrokes, nextStroke]);
      setSelectedStrokeIdx(orderedStrokes.length);
      setSelectedPointIdx(0);
      return;
    }

    if (authorTool === 'draw') {
      setIsRecordingStroke(true);
      setLiveDrawPoints([pt]);
      return;
    }

    if (authorTool === 'addPoint') {
      const segHit = findNearestStrokeSegmentScreen(
        pt,
        orderedStrokes,
        rect.width,
        rect.height,
        vp.zoom,
        24
      );
      if (segHit) {
        const next = orderedStrokes.map((s, idx) => {
          if (idx !== segHit.strokeIndex) return s;
          const pts = [...s.points];
          pts.splice(
            segHit.insertIndex,
            0,
            e.altKey ? { ...segHit.projectedPoint, corner: true } : segHit.projectedPoint
          );
          return { ...s, points: pts, isDot: false };
        });
        commitStrokes(next);
        setSelectedStrokeIdx(segHit.strokeIndex);
        setSelectedPointIdx(segHit.insertIndex);
        return;
      }
    }

    const vertexHit = findNearestVertexScreen(
      pt,
      orderedStrokes,
      rect.width,
      rect.height,
      vp.zoom,
      20
    );
    if (vertexHit) {
      setSelectedStrokeIdx(vertexHit.strokeIndex);
      setSelectedPointIdx(vertexHit.pointIndex);
      dragStateRef.current = {
        active: true,
        strokeIndex: vertexHit.strokeIndex,
        pointIndex: vertexHit.pointIndex,
        beforeSnapshot: orderedStrokes,
        latestStrokes: orderedStrokes,
      };
      return;
    }

    const segHit = findNearestStrokeSegmentScreen(
      pt,
      orderedStrokes,
      rect.width,
      rect.height,
      vp.zoom,
      22
    );
    if (segHit) {
      setSelectedStrokeIdx(segHit.strokeIndex);
      setSelectedPointIdx(null);
    } else {
      setSelectedPointIdx(null);
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (testAsChild || isReadOnly) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (authorTool === 'bezier15' && bezierDraftPoints.length >= 2) {
      // Remove duplicate point added by second click of double-click if very close
      const trimmed =
        bezierDraftPoints.length >= 3 &&
        distance(
          bezierDraftPoints[bezierDraftPoints.length - 1],
          bezierDraftPoints[bezierDraftPoints.length - 2]
        ) < 0.015
          ? bezierDraftPoints.slice(0, -1)
          : bezierDraftPoints;
      finalizeBezierDraft(trimmed);
      return;
    }

    // Double-click interior vertex in Edit Anchors mode to toggle Sharp Bend / Smooth Curve!
    if (authorTool === 'select') {
      const rect = canvas.getBoundingClientRect();
      const vp = activeViewportRef.current;
      const pt = normalizePoint(e.clientX, e.clientY, rect, vp);
      const vertexHit = findNearestVertexScreen(
        pt,
        orderedStrokes,
        rect.width,
        rect.height,
        vp.zoom,
        20
      );
      if (vertexHit) {
        toggleCornerAt(vertexHit.strokeIndex, vertexHit.pointIndex);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (panDragRef.current?.active) {
      const dxPx = e.clientX - panDragRef.current.startClientX;
      const dyPx = e.clientY - panDragRef.current.startClientY;
      const z = cameraRef.current.zoom;
      const nextPanX = panDragRef.current.startPanX - dxPx / (z * Math.max(1, rect.width));
      const nextPanY = panDragRef.current.startPanY - dyPx / (z * Math.max(1, rect.height));
      updateCamera({ zoom: z, panX: nextPanX, panY: nextPanY }, false);
      return;
    }

    const vp = activeViewportRef.current;
    const pt = normalizePoint(e.clientX, e.clientY, rect, vp);

    if (testAsChild) {
      if (!childIsDrawing) return;
      if (childFreeDraw || orderedStrokes.length === 0) {
        setChildLiveStroke((prev) => [...prev, pt]);
        return;
      }
      if (!activeChildStroke || childCompleted) return;
      setChildLiveStroke((prev) => [...prev, pt]);
      const nextCp = advanceCheckpointProgress(
        pt,
        activeChildCheckpoints,
        childCheckpointIdx,
        effectiveHitTolerance
      );
      if (nextCp !== childCheckpointIdx) {
        setChildCheckpointIdx(nextCp);
        if (nextCp >= activeChildCheckpoints.length) {
          completeChildStroke();
        }
      }
      return;
    }

    if (isReadOnly) {
      const hit = findNearestVertexScreen(
        pt,
        orderedStrokes,
        rect.width,
        rect.height,
        vp.zoom,
        20
      );
      setHoverTarget(hit ? { strokeIndex: hit.strokeIndex, pointIndex: hit.pointIndex } : null);
      return;
    }

    // Active Transform Box drag (Move / Scale / Rotate)
    if (transformDragRef.current?.active) {
      const td = transformDragRef.current;
      const targetSet = new Set(td.targetIndices);
      const selectedOnly = td.beforeSnapshot.filter((_, idx) => targetSet.has(idx));

      let transformedTargets = selectedOnly;

      if (td.mode === 'move') {
        let tx = pt.x - td.startWorldPt.x;
        let ty = pt.y - td.startWorldPt.y;
        if (e.shiftKey) {
          if (Math.abs(tx * aspectNumber) > Math.abs(ty)) ty = 0;
          else tx = 0;
        }
        transformedTargets = transformStrokesPoints(selectedOnly, {
          originX: td.origin.x,
          originY: td.origin.y,
          translateX: tx,
          translateY: ty,
          aspectRatio: aspectNumber,
        });
        setTransformReadout(
          `Move ${tx >= 0 ? '+' : ''}${tx.toFixed(3)}, ${ty >= 0 ? '+' : ''}${ty.toFixed(3)}`
        );
      } else if (td.mode === 'rotate') {
        const box = getScreenTransformBox(td.initialBounds, rect.width, rect.height, vp);
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const curAng = Math.atan2(sy - box.cy, sx - box.cx);
        let deltaRad = curAng - td.startRotateAngle;
        if (e.shiftKey) {
          const step = Math.PI / 12; // 15° snap
          deltaRad = Math.round(deltaRad / step) * step;
        }
        transformedTargets = transformStrokesPoints(selectedOnly, {
          originX: td.origin.x,
          originY: td.origin.y,
          rotateRad: deltaRad,
          aspectRatio: aspectNumber,
        });
        const deg = Math.round((deltaRad * 180) / Math.PI);
        setTransformReadout(`Rotate ${deg}°`);
      } else if (td.mode === 'scale' && td.handle) {
        const h = td.handle;
        let scaleX = 1;
        let scaleY = 1;

        if (td.initialBounds.width >= 0.008) {
          if (h.includes('e')) {
            scaleX = clamp((pt.x - td.origin.x) / td.initialBounds.width, 0.12, 6);
          } else if (h.includes('w')) {
            scaleX = clamp((td.origin.x - pt.x) / td.initialBounds.width, 0.12, 6);
          }
        }
        if (td.initialBounds.height >= 0.008) {
          if (h.includes('s')) {
            scaleY = clamp((pt.y - td.origin.y) / td.initialBounds.height, 0.12, 6);
          } else if (h.includes('n')) {
            scaleY = clamp((td.origin.y - pt.y) / td.initialBounds.height, 0.12, 6);
          }
        }

        const isCornerHandle = h.length === 2;
        if (e.shiftKey && isCornerHandle) {
          const uniform = Math.max(scaleX, scaleY);
          scaleX = uniform;
          scaleY = uniform;
        }

        transformedTargets = transformStrokesPoints(selectedOnly, {
          originX: td.origin.x,
          originY: td.origin.y,
          scaleX,
          scaleY,
          aspectRatio: aspectNumber,
        });
        setTransformReadout(`Scale ${Math.round(scaleX * 100)}% × ${Math.round(scaleY * 100)}%`);
      }

      let cursor = 0;
      const merged = td.beforeSnapshot.map((s, idx) =>
        targetSet.has(idx) ? transformedTargets[cursor++] : s
      );
      td.latestStrokes = merged;
      setDragPreviewStrokes(merged);
      return;
    }

    // Active Eraser sweep or hover preview
    if (authorTool === 'eraser') {
      if (eraserSweepRef.current?.active) {
        const cur = eraserSweepRef.current.latestStrokes;
        const target = findEraserTarget(pt, cur, rect.width, rect.height, vp.zoom, false);
        if (target) {
          const next = applyEraserTarget(cur, target);
          eraserSweepRef.current.latestStrokes = next;
          eraserSweepRef.current.erasedCount += 1;
          setDragPreviewStrokes(next);
        }
        setEraserHover(null);
      } else {
        const hover = findEraserTarget(
          pt,
          orderedStrokes,
          rect.width,
          rect.height,
          vp.zoom,
          true
        );
        setEraserHover(hover);
      }
      return;
    }

    // Active Line Tool drag preview
    if (lineDraft) {
      let endPt = pt;
      if (snapEnabled && !e.altKey) {
        const snapRes = snapPointToGuides(
          pt,
          orderedStrokes,
          -1,
          -1,
          rect.width,
          rect.height,
          vp.zoom,
          8
        );
        endPt = snapRes.point;
        setActiveSnapLines(
          snapRes.snapX !== undefined || snapRes.snapY !== undefined
            ? { x: snapRes.snapX, y: snapRes.snapY }
            : null
        );
      } else {
        setActiveSnapLines(null);
      }
      setLineDraft({ start: lineDraft.start, end: endPt, shiftSnap: e.shiftKey });
      return;
    }

    // Active Semi-Arc Tool drag preview
    if (semiArcDraft) {
      let endPt = pt;
      if (snapEnabled && !e.altKey) {
        const snapRes = snapPointToGuides(
          pt,
          orderedStrokes,
          -1,
          -1,
          rect.width,
          rect.height,
          vp.zoom,
          8
        );
        endPt = snapRes.point;
        setActiveSnapLines(
          snapRes.snapX !== undefined || snapRes.snapY !== undefined
            ? { x: snapRes.snapX, y: snapRes.snapY }
            : null
        );
      } else {
        setActiveSnapLines(null);
      }
      setSemiArcDraft({ start: semiArcDraft.start, end: endPt });
      return;
    }

    if (authorTool === 'bezier15' && bezierDraftPoints.length > 0) {
      if (snapEnabled) {
        const snapRes = snapPointToGuides(
          pt,
          orderedStrokes,
          -1,
          -1,
          rect.width,
          rect.height,
          vp.zoom,
          8
        );
        setBezierHoverPt(snapRes.point);
        setActiveSnapLines(
          snapRes.snapX !== undefined || snapRes.snapY !== undefined
            ? { x: snapRes.snapX, y: snapRes.snapY }
            : null
        );
      } else {
        setBezierHoverPt(pt);
        setActiveSnapLines(null);
      }
      return;
    }

    if (isRecordingStroke) {
      setLiveDrawPoints((prev) => [...prev, pt]);
      return;
    }

    if (dragStateRef.current?.active) {
      const { strokeIndex, pointIndex, latestStrokes } = dragStateRef.current;
      const existingPt = latestStrokes[strokeIndex]?.points[pointIndex];
      let targetPt: NormalizedPoint = {
        x: pt.x,
        y: pt.y,
        ...(existingPt?.corner ? { corner: true } : {}),
      };

      if (snapEnabled && !e.altKey) {
        const snapRes = snapPointToGuides(
          targetPt,
          latestStrokes,
          strokeIndex,
          pointIndex,
          rect.width,
          rect.height,
          vp.zoom,
          8
        );
        targetPt = snapRes.point;
        setActiveSnapLines(
          snapRes.snapX !== undefined || snapRes.snapY !== undefined
            ? { x: snapRes.snapX, y: snapRes.snapY }
            : null
        );
      } else {
        setActiveSnapLines(null);
      }

      const updated = latestStrokes.map((s, sIdx) => {
        if (sIdx !== strokeIndex) return s;
        return {
          ...s,
          points: s.points.map((p, pIdx) => (pIdx === pointIndex ? targetPt : p)),
        };
      });
      dragStateRef.current.latestStrokes = updated;
      setDragPreviewStrokes(updated);
      return;
    }

    if (authorTool === 'select' || authorTool === 'addPoint') {
      const hit = findNearestVertexScreen(
        pt,
        orderedStrokes,
        rect.width,
        rect.height,
        vp.zoom,
        20
      );
      setHoverTarget(hit ? { strokeIndex: hit.strokeIndex, pointIndex: hit.pointIndex } : null);
    } else {
      setHoverTarget(null);
    }
  };

  const handlePointerUp = () => {
    setActiveSnapLines(null);

    if (panDragRef.current?.active) {
      panDragRef.current = null;
      setIsPanDragging(false);
      persistCameraToTrace(cameraRef.current);
      return;
    }

    if (testAsChild) {
      if (!childIsDrawing) return;
      setChildIsDrawing(false);

      if (childFreeDraw || orderedStrokes.length === 0) {
        if (childLiveStroke.length > 0) {
          setChildUserStrokes((prev) => [...prev, childLiveStroke]);
        }
        setChildLiveStroke([]);
        return;
      }

      if (
        activeChildCheckpoints.length > 0 &&
        childCheckpointIdx >= Math.ceil(activeChildCheckpoints.length * 0.78)
      ) {
        completeChildStroke();
      } else {
        setChildLiveStroke([]);
        setChildCheckpointIdx(0);
      }
      return;
    }

    if (isReadOnly) return;

    if (transformDragRef.current?.active) {
      const { beforeSnapshot, latestStrokes } = transformDragRef.current;
      transformDragRef.current = null;
      setDragPreviewStrokes(null);
      setUndoStack((prev) => [...prev.slice(-29), beforeSnapshot]);
      onUpdateTrace({
        ...trace,
        strokes: latestStrokes.map((s, idx) => ({ ...s, strokeIndex: idx })),
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    if (eraserSweepRef.current?.active) {
      const { beforeSnapshot, latestStrokes, erasedCount } = eraserSweepRef.current;
      eraserSweepRef.current = null;
      setDragPreviewStrokes(null);
      if (erasedCount > 0) {
        setUndoStack((prev) => [...prev.slice(-29), beforeSnapshot]);
        onUpdateTrace({
          ...trace,
          strokes: latestStrokes.map((s, idx) => ({ ...s, strokeIndex: idx })),
          updatedAt: new Date().toISOString(),
        });
      }
      return;
    }

    if (lineDraft) {
      const pts = buildLineStrokePoints(
        lineDraft.start,
        lineDraft.end,
        lineDraft.shiftSnap,
        aspectNumber
      );
      setLineDraft(null);
      if (distance(pts[0], pts[1]) >= 0.008) {
        const newStroke: TraceStroke = {
          id: `${item.id}-line-${Date.now()}`,
          strokeIndex: orderedStrokes.length,
          points: pts,
          directionHint: `Straight stroke ${orderedStrokes.length + 1}`,
          isDot: false,
        };
        commitStrokes([...orderedStrokes, newStroke]);
        setSelectedStrokeIdx(orderedStrokes.length);
        setSelectedPointIdx(1);
      }
      return;
    }

    if (semiArcDraft) {
      const chordDist = distance(semiArcDraft.start, semiArcDraft.end);
      const pts = buildSemiArcPoints(semiArcDraft.start, semiArcDraft.end, {
        flip: semiArcFlipRef.current,
        preset: semiArcPreset,
        aspectRatio: aspectNumber,
      });
      setSemiArcDraft(null);
      if (chordDist >= 0.01) {
        const newStroke: TraceStroke = {
          id: `${item.id}-arc-${Date.now()}`,
          strokeIndex: orderedStrokes.length,
          points: pts,
          directionHint: `Arc stroke ${orderedStrokes.length + 1}`,
          isDot: false,
        };
        commitStrokes([...orderedStrokes, newStroke]);
        setSelectedStrokeIdx(orderedStrokes.length);
        setSelectedPointIdx(Math.floor(pts.length / 2));
      }
      return;
    }

    if (isRecordingStroke) {
      setIsRecordingStroke(false);
      if (liveDrawPoints.length === 0) return;
      const simplified =
        liveDrawPoints.length > 2 ? simplifyPolyline(liveDrawPoints, 0.008) : liveDrawPoints;
      const isSingleDot = simplified.length === 1;
      const newStroke: TraceStroke = {
        id: `${item.id}-s-${Date.now()}`,
        strokeIndex: orderedStrokes.length,
        points: simplified,
        directionHint: isSingleDot ? 'Tap dot' : `Stroke ${orderedStrokes.length + 1}`,
        isDot: isSingleDot,
      };
      commitStrokes([...orderedStrokes, newStroke]);
      setSelectedStrokeIdx(orderedStrokes.length);
      setSelectedPointIdx(0);
      setLiveDrawPoints([]);
      return;
    }

    if (dragStateRef.current?.active) {
      const { beforeSnapshot, latestStrokes } = dragStateRef.current;
      dragStateRef.current = null;
      setDragPreviewStrokes(null);
      setUndoStack((prev) => [...prev.slice(-29), beforeSnapshot]);
      onUpdateTrace({
        ...trace,
        strokes: latestStrokes.map((s, idx) => ({ ...s, strokeIndex: idx })),
        updatedAt: new Date().toISOString(),
      });
    }
  };

  // ============================================================================
  // STROKE EDITING ACTIONS (ADD, DELETE, CORNER, RESAMPLE 15, SPLIT, JOIN, REVERSE, STAMP)
  // ============================================================================
  const handleAddPointToSelected = () => {
    if (isReadOnly) return;
    if (selectedStrokeIdx === null) {
      selectAuthorTool('addPoint');
      return;
    }
    const stroke = orderedStrokes[selectedStrokeIdx];
    if (!stroke || stroke.isDot || stroke.points.length < 2) {
      selectAuthorTool('addPoint');
      return;
    }
    const insertAfter =
      selectedPointIdx !== null && selectedPointIdx < stroke.points.length - 1
        ? selectedPointIdx
        : 0;
    const a = stroke.points[insertAfter];
    const b = stroke.points[insertAfter + 1];
    const mid: NormalizedPoint = {
      x: clamp01((a.x + b.x) / 2),
      y: clamp01((a.y + b.y) / 2),
    };
    const nextPts = [...stroke.points];
    nextPts.splice(insertAfter + 1, 0, mid);
    const next = orderedStrokes.map((s, i) =>
      i === selectedStrokeIdx ? { ...s, points: nextPts } : s
    );
    commitStrokes(next);
    setSelectedPointIdx(insertAfter + 1);
  };

  const handleDeleteSelectedPoint = () => {
    if (isReadOnly || selectedStrokeIdx === null || selectedPointIdx === null) return;
    const stroke = orderedStrokes[selectedStrokeIdx];
    if (!stroke) return;
    if (stroke.points.length <= 1) {
      commitStrokes(orderedStrokes.filter((_, i) => i !== selectedStrokeIdx));
      return;
    }
    const nextPts = stroke.points.filter((_, i) => i !== selectedPointIdx);
    const next = orderedStrokes.map((s, i) =>
      i === selectedStrokeIdx ? { ...s, points: nextPts, isDot: nextPts.length === 1 } : s
    );
    commitStrokes(next);
    setSelectedPointIdx(Math.max(0, selectedPointIdx - 1));
  };

  const handleResampleSelected15 = () => {
    if (isReadOnly || selectedStrokeIdx === null) return;
    const stroke = orderedStrokes[selectedStrokeIdx];
    if (!stroke || stroke.isDot || stroke.points.length < 2) return;
    const resampled = resamplePolyline(stroke.points, MAX_BEZIER_POINTS);
    const next = orderedStrokes.map((s, idx) =>
      idx === selectedStrokeIdx ? { ...s, points: resampled } : s
    );
    commitStrokes(next);
    setSelectedPointIdx(0);
  };

  const handleSplitSelectedStroke = () => {
    if (isReadOnly || selectedStrokeIdx === null || selectedPointIdx === null) return;
    const stroke = orderedStrokes[selectedStrokeIdx];
    if (!stroke) return;
    const pair = splitStrokeAtVertex(stroke, selectedPointIdx);
    if (!pair) return;
    const next = [
      ...orderedStrokes.slice(0, selectedStrokeIdx),
      pair[0],
      pair[1],
      ...orderedStrokes.slice(selectedStrokeIdx + 1),
    ];
    commitStrokes(next);
    setSelectedStrokeIdx(selectedStrokeIdx + 1);
    setSelectedPointIdx(0);
  };

  const handleJoinWithNextStroke = () => {
    if (isReadOnly || selectedStrokeIdx === null) return;
    const first = orderedStrokes[selectedStrokeIdx];
    const second = orderedStrokes[selectedStrokeIdx + 1];
    if (!first || !second) return;
    const joined = joinTwoStrokes(first, second, true);
    if (!joined) return;
    const next = [
      ...orderedStrokes.slice(0, selectedStrokeIdx),
      joined,
      ...orderedStrokes.slice(selectedStrokeIdx + 2),
    ];
    commitStrokes(next);
    setSelectedPointIdx(first.points.length - 1);
  };

  const handleMoveSelectedStroke = (delta: -1 | 1) => {
    if (isReadOnly || selectedStrokeIdx === null) return;
    const target = selectedStrokeIdx + delta;
    if (target < 0 || target >= orderedStrokes.length) return;
    const next = [...orderedStrokes];
    [next[selectedStrokeIdx], next[target]] = [next[target], next[selectedStrokeIdx]];
    commitStrokes(next);
    setSelectedStrokeIdx(target);
  };

  const handleReverseSelectedStroke = () => {
    if (isReadOnly || selectedStrokeIdx === null) return;
    const next = orderedStrokes.map((s, idx) =>
      idx === selectedStrokeIdx ? reverseStrokePoints(s) : s
    );
    commitStrokes(next);
  };

  const handleDeleteSelectedStroke = () => {
    if (isReadOnly || selectedStrokeIdx === null) return;
    commitStrokes(orderedStrokes.filter((_, idx) => idx !== selectedStrokeIdx));
  };

  const handleFlipHorizontal = () => {
    if (isReadOnly) return;
    if (authorTool === 'transform' && transformScope === 'all') {
      const bounds = computeStrokesBounds(orderedStrokes);
      if (!bounds) return;
      commitStrokes(orderedStrokes.map((s) => flipStrokePointsH(s, bounds.cx)));
      return;
    }
    if (selectedStrokeIdx === null || !orderedStrokes[selectedStrokeIdx]) return;
    commitStrokes(
      orderedStrokes.map((s, idx) => (idx === selectedStrokeIdx ? flipStrokePointsH(s) : s))
    );
  };

  const handleFlipVertical = () => {
    if (isReadOnly) return;
    if (authorTool === 'transform' && transformScope === 'all') {
      const bounds = computeStrokesBounds(orderedStrokes);
      if (!bounds) return;
      commitStrokes(orderedStrokes.map((s) => flipStrokePointsV(s, bounds.cy)));
      return;
    }
    if (selectedStrokeIdx === null || !orderedStrokes[selectedStrokeIdx]) return;
    commitStrokes(
      orderedStrokes.map((s, idx) => (idx === selectedStrokeIdx ? flipStrokePointsV(s) : s))
    );
  };

  const handleSmoothSimplifySelected = () => {
    if (isReadOnly || selectedStrokeIdx === null) return;
    const stroke = orderedStrokes[selectedStrokeIdx];
    if (!stroke || stroke.isDot || stroke.points.length <= 2) return;
    const simplified = smoothAndSimplifyStroke(stroke);
    commitStrokes(orderedStrokes.map((s, idx) => (idx === selectedStrokeIdx ? simplified : s)));
    setSelectedPointIdx((prev) =>
      prev !== null ? Math.min(prev, Math.max(0, simplified.points.length - 1)) : 0
    );
  };

  const handleStampUrduPreset = (stamp: UrduStampType) => {
    if (isReadOnly) return;
    const center = {
      x: clamp01(0.5 + camera.panX),
      y: clamp01(0.5 + camera.panY),
    };
    const stampScale = 1 / Math.sqrt(Math.max(1, camera.zoom));
    const added = createUrduStampStrokes(
      stamp,
      item.id,
      orderedStrokes.length,
      center,
      stampScale
    );
    commitStrokes([...orderedStrokes, ...added]);
    setSelectedStrokeIdx(orderedStrokes.length);
    setSelectedPointIdx(0);
    setAuthorTool('select');
    setStampPopoverOpen(false);
  };

  const isUrdu = item.language === 'ur';
  const selectedStroke =
    selectedStrokeIdx !== null ? orderedStrokes[selectedStrokeIdx] : undefined;
  const selectedPoint =
    selectedStroke && selectedPointIdx !== null
      ? selectedStroke.points[selectedPointIdx]
      : undefined;

  const canToggleCorner =
    !isReadOnly &&
    selectedStroke !== undefined &&
    !selectedStroke.isDot &&
    selectedPointIdx !== null &&
    selectedPointIdx > 0 &&
    selectedPointIdx < selectedStroke.points.length - 1;

  const canSplitStroke = canToggleCorner;

  const canJoinNext =
    !isReadOnly &&
    selectedStrokeIdx !== null &&
    selectedStroke !== undefined &&
    !selectedStroke.isDot &&
    selectedStrokeIdx + 1 < orderedStrokes.length &&
    !orderedStrokes[selectedStrokeIdx + 1].isDot;

  const canResample15 =
    !isReadOnly &&
    selectedStroke !== undefined &&
    !selectedStroke.isDot &&
    selectedStroke.points.length >= 2;

  const canFlip =
    !isReadOnly &&
    (authorTool === 'transform' && transformScope === 'all'
      ? orderedStrokes.length > 0
      : selectedStroke !== undefined);

  const canSimplify =
    !isReadOnly &&
    selectedStroke !== undefined &&
    !selectedStroke.isDot &&
    selectedStroke.points.length > 2;

  const isAutoAspectSelected = isReadOnly
    ? sessionAspectOverride === undefined
    : trace.canvasAspect === undefined;

  const artboardDimensions = useMemo(() => {
    if (activeAspect === '16:9') {
      return {
        aspectRatio: '16 / 9',
        maxWidth: stageExpanded ? '960px' : '780px',
      };
    }
    if (activeAspect === '4:3') {
      return {
        aspectRatio: '4 / 3',
        maxWidth: stageExpanded ? '780px' : '660px',
      };
    }
    return {
      aspectRatio: '1 / 1',
      maxWidth: stageExpanded ? '580px' : '500px',
    };
  }, [activeAspect, stageExpanded]);

  const savedZoomPct = Math.round(camera.zoom * 100);
  const hasCustomFraming =
    savedZoomPct !== 100 || Math.abs(camera.panX) > 0.01 || Math.abs(camera.panY) > 0.01;
  const zoomStep = camera.zoom >= 2 ? 0.5 : 0.25;

  return (
    <section
      aria-label="Interactive Stroke Canvas"
      className="flex-1 min-w-0 bg-[#FBF9F5] border border-[#DDD4C1] rounded-2xl p-4 sm:p-5 flex flex-col gap-3"
    >
      {/* Top Bar: Item Identity + Test as Child Preview Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFE9DC]">
        <div className="flex items-center gap-3 min-w-0">
          <div
            dir={isUrdu ? 'rtl' : 'ltr'}
            className={`px-3 py-1 rounded-xl bg-[#EFE9DC] border border-[#DDD4C1] text-[#2B241D] shrink-0 ${
              isUrdu ? 'font-urdu-tight text-2xl leading-[1.9]' : 'font-display text-2xl font-bold'
            }`}
          >
            {item.symbol}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base sm:text-lg font-bold text-[#2B241D] truncate">
                {isUrdu && item.bilingualGloss
                  ? `${item.label} · ${item.bilingualGloss}`
                  : item.label}
              </h1>
              <button
                type="button"
                onClick={() => void audioService.playLearningItem(item)}
                title="Hear pronunciation"
                className="w-8 h-8 rounded-lg bg-[#EFE9DC] hover:bg-[#E6DEC8] text-[#C86D3B] inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6E6256] font-mono tabular-nums truncate">
              {item.id} · {orderedStrokes.length}{' '}
              {orderedStrokes.length === 1 ? 'stroke' : 'strokes'} · {activeAspect} · zoom{' '}
              {savedZoomPct}%
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs font-medium tabular-nums inline-flex items-center gap-1.5 text-[#6E6256]">
            {isReadOnly ? (
              <>
                <Lock className="w-3.5 h-3.5 text-[#2F5D8C] shrink-0" />
                <span>Base Seed · Read-Only</span>
              </>
            ) : traceSaveStatus?.state === 'saving' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2F5D8C] shrink-0" />
                <span className="text-[#2F5D8C]">Saving to shared DB...</span>
              </>
            ) : traceSaveStatus?.state === 'error' ? (
              <span className="text-[#B83B2E] font-semibold">Autosave error · Retry edit</span>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#3E7B5E] shrink-0" />
                <span className="text-[#3E7B5E] font-semibold">
                  Autosaved
                  {traceSaveStatus?.lastSavedAt
                    ? ` ${new Date(traceSaveStatus.lastSavedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span>Synced live with Child Mode</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setTestAsChild((v) => !v)}
            aria-pressed={testAsChild}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              testAsChild
                ? 'bg-[#3E7B5E] text-white border-[#2E624A] shadow-xs'
                : 'bg-[#C86D3B] text-white border-[#B25C2E] hover:bg-[#B25C2E] shadow-xs'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span>{testAsChild ? 'Exit Child Preview (Back to Editor)' : 'Test as Child Preview'}</span>
          </button>
        </div>
      </div>

      {/* Read-Only Base Seed Banner inside Author Mode */}
      {isReadOnly && !testAsChild && (
        <div className="bg-[#2F5D8C]/10 border border-[#2F5D8C]/35 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-[#2B241D]">
            <Lock className="w-3.5 h-3.5 text-[#2F5D8C]" />
            <span>
              Viewing <strong>Base Seed (Read-Only)</strong>. Zoom up to 600%, pan, or test Child
              Preview freely, or clone to edit strokes.
            </span>
          </span>
          <button
            type="button"
            onClick={onCloneBaseSeed}
            className="min-h-[30px] px-2.5 rounded-lg bg-[#2F5D8C] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Copy className="w-3 h-3" />
            <span>Clone to Edit</span>
          </button>
        </div>
      )}

      {/* Mode-Specific Toolbar */}
      {testAsChild ? (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#EFE9DC]/65 border border-[#DDD4C1] rounded-xl p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-[#FBF9F5] border border-[#DDD4C1] rounded-lg">
              <button
                type="button"
                onClick={() => setChildFreeDraw(false)}
                className={`min-h-[34px] px-3 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  !childFreeDraw ? 'bg-[#2B241D] text-[#FBF9F5]' : 'text-[#6E6256]'
                }`}
              >
                Guided Strokes
              </button>
              <button
                type="button"
                onClick={() => setChildFreeDraw(true)}
                className={`min-h-[34px] px-3 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  childFreeDraw ? 'bg-[#2B241D] text-[#FBF9F5]' : 'text-[#6E6256]'
                }`}
              >
                Free Draw
              </button>
            </div>

            <div className="inline-flex items-center p-0.5 bg-[#FBF9F5] border border-[#DDD4C1] rounded-lg">
              <button
                type="button"
                onClick={() => setChildUseFitView(false)}
                className={`min-h-[34px] px-2.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer tabular-nums ${
                  !childUseFitView ? 'bg-[#2F5D8C] text-white' : 'text-[#6E6256]'
                }`}
              >
                Saved Framing ({savedZoomPct}%)
              </button>
              <button
                type="button"
                onClick={() => setChildUseFitView(true)}
                className={`min-h-[34px] px-2.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  childUseFitView ? 'bg-[#2F5D8C] text-white' : 'text-[#6E6256]'
                }`}
              >
                Fit 100%
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={startDemo}
              disabled={orderedStrokes.length === 0 || isDemoPlaying}
              className="min-h-[36px] px-3 rounded-lg bg-[#C86D3B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{isDemoPlaying ? 'Playing Demo...' : 'Watch Demo'}</span>
            </button>
            <button
              type="button"
              onClick={resetChildPreview}
              className="min-h-[36px] px-3 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {childFreeDraw ? <Eraser className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
              <span>Reset</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Tier 1: Compact Draw & Authoring Tools Dock */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#EFE9DC]/65 border border-[#DDD4C1] rounded-xl p-2 relative">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => selectAuthorTool('select')}
                title="Select and drag individual anchor vertices"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  authorTool === 'select'
                    ? 'bg-[#2B241D] text-[#FBF9F5]'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                <span>Anchors</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => selectAuthorTool('transform')}
                title="Transform box: drag to move, resize with 8 handles, or rotate with top knob"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  authorTool === 'transform'
                    ? 'bg-[#2F5D8C] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                <span>Transform</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => selectAuthorTool('draw')}
                title="Freehand stroke recording"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  authorTool === 'draw'
                    ? 'bg-[#C86D3B] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>Freehand</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => selectAuthorTool('line')}
                title="Straight Line tool: drag to place 2 endpoints (hold Shift for 15°/45°/90° snap)"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  authorTool === 'line'
                    ? 'bg-[#C86D3B] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <Minus className="w-3.5 h-3.5 -rotate-45" />
                <span>Line</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => selectAuthorTool('semiArc')}
                title="Semi-Arc tool: drag chord with live circular preview (press F to flip arc side)"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  authorTool === 'semiArc'
                    ? 'bg-[#C86D3B] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  className="w-3.5 h-3.5"
                  aria-hidden="true"
                >
                  <path d="M2.5 11.5 A 5.5 5.5 0 0 1 13.5 11.5" />
                </svg>
                <span>Semi-Arc</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => selectAuthorTool('bezier15')}
                title="Click to place up to 15 Bezier curve points (Alt-click or C for sharp bend)"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 tabular-nums ${
                  authorTool === 'bezier15'
                    ? 'bg-[#2F5D8C] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <Spline className="w-3.5 h-3.5" />
                <span>
                  {authorTool === 'bezier15'
                    ? `15-Pt Bezier (${bezierDraftPoints.length}/15)`
                    : '15-Pt Bezier'}
                </span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => selectAuthorTool('dot')}
                title="Single-tap nuqta / dot placement"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  authorTool === 'dot'
                    ? 'bg-[#C86D3B] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <CircleDot className="w-3.5 h-3.5" />
                <span>Dot</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => {
                  if (authorTool === 'addPoint') handleAddPointToSelected();
                  else selectAuthorTool('addPoint');
                }}
                title="Splice a new vertex along any stroke curve"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  authorTool === 'addPoint'
                    ? 'bg-[#2F5D8C] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>+ Pt</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => selectAuthorTool('eraser')}
                title="Direct Eraser: click a vertex or sweep across strokes to erase"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  authorTool === 'eraser'
                    ? 'bg-[#B83B2E] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#B83B2E]'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Eraser</span>
              </button>

              <button
                type="button"
                onClick={() => selectAuthorTool('pan')}
                title="Drag to pan canvas (or hold Space / middle-drag anytime)"
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  authorTool === 'pan'
                    ? 'bg-[#2F5D8C] text-white'
                    : 'bg-[#FBF9F5] text-[#6E6256] border border-[#DDD4C1] hover:text-[#2B241D]'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span>Hand</span>
              </button>
            </div>

            {/* Right group: Urdu Stamps, Single-Line Auto-Trace & Gemini AI Order */}
            <div className="flex flex-wrap items-center gap-1">
              <div className="relative">
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => setStampPopoverOpen((v) => !v)}
                  title="Stamp Urdu Nuqta dots and Harakat diacritics"
                  className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                    stampPopoverOpen
                      ? 'bg-[#2B241D] text-[#FBF9F5] border-[#2B241D]'
                      : 'bg-[#FBF9F5] text-[#2B241D] border-[#DDD4C1] hover:bg-[#EFE9DC]'
                  }`}
                >
                  <Stamp className="w-3.5 h-3.5 text-[#C86D3B]" />
                  <span>Urdu Stamps</span>
                </button>

                {stampPopoverOpen && !isReadOnly && (
                  <div className="absolute right-0 top-full mt-1.5 z-30 w-72 bg-[#FBF9F5] border border-[#C9BDAA] rounded-xl shadow-md p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-display text-xs font-bold text-[#2B241D]">
                        Nuqta &amp; Harakat Quick-Stamps
                      </span>
                      <button
                        type="button"
                        onClick={() => setStampPopoverOpen(false)}
                        className="text-[#6E6256] hover:text-[#2B241D] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {URDU_STAMP_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleStampUrduPreset(preset.id)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#F7F4EE] hover:bg-[#EFE9DC] border border-[#DDD4C1] text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="text-[11px] font-semibold text-[#2B241D] whitespace-nowrap">
                            {preset.label}
                          </span>
                          <span className="font-urdu-tight text-base text-[#C86D3B] leading-none">
                            {preset.glyph}
                          </span>
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-[#6E6256]">
                      Stamps drop at your current zoomed viewport center for immediate dragging.
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isReadOnly}
                onClick={handleAutoTraceCenterline}
                title="Extract single-line centerline skeleton + dots directly from rendered glyph"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#3E7B5E] hover:bg-[#32644C] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Auto-Trace</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly || isAiOrdering}
                onClick={() => void handleAiOrderStrokes()}
                title="Use Gemini to order strokes, fix arrow directions, mark sharp corners & draft callouts"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#2F5D8C] hover:bg-[#254B72] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                {isAiOrdering ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{isAiOrdering ? 'Ordering...' : 'AI Order'}</span>
              </button>
            </div>
          </div>

          {/* Tier 2: Trace Copy, Geometry Edit Actions & Canvas Helpers */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F7F4EE] border border-[#DDD4C1] rounded-xl px-2 py-1.5">
            {/* Trace Copy & Clipboard */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={selectedStrokeIdx === null}
                onClick={handleCopySelectedStroke}
                title="Copy selected stroke to session clipboard (Ctrl/Cmd+C — works across items and from Base Seed)"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Copy className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>Copy</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly || !copiedStrokeClipboard}
                onClick={handlePasteStroke}
                title={
                  copiedStrokeClipboard
                    ? `Paste copied stroke from ${copiedStrokeClipboard.sourceItemId} (Ctrl/Cmd+V)`
                    : 'Copy a stroke first to paste (Ctrl/Cmd+V)'
                }
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-[#3E7B5E]" />
                <span>Paste</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly || selectedStrokeIdx === null}
                onClick={handleDuplicateSelectedStroke}
                title="Duplicate selected stroke with slight offset (Ctrl/Cmd+D)"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <CopyPlus className="w-3.5 h-3.5 text-[#C86D3B]" />
                <span>Duplicate</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly || allItems.length <= 1}
                onClick={() => setCopyFromOpen(true)}
                title="Copy or append full trace strokes from another letter or word"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <BookCopy className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>From Item</span>
              </button>

              <button
                type="button"
                onClick={handleCopyFullTraceJson}
                title="Copy full trace strokes JSON to system clipboard"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>Copy JSON</span>
              </button>
            </div>

            {/* Geometry Edit Actions */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={!canToggleCorner}
                onClick={() => {
                  if (selectedStrokeIdx !== null && selectedPointIdx !== null) {
                    toggleCornerAt(selectedStrokeIdx, selectedPointIdx);
                  }
                }}
                title="Toggle selected interior point between Sharp Bend (diamond) and Smooth Curve (C)"
                className={`min-h-[30px] px-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  selectedPoint?.corner
                    ? 'bg-[#C86D3B] text-white border-[#B25C2E]'
                    : 'bg-[#FBF9F5] text-[#2B241D] border-[#DDD4C1] hover:bg-[#EFE9DC]'
                }`}
              >
                <CornerDownRight className="w-3.5 h-3.5" />
                <span>{selectedPoint?.corner ? 'Sharp' : 'Corner'}</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly || selectedStrokeIdx === null || selectedPointIdx === null}
                onClick={handleDeleteSelectedPoint}
                title="Delete selected point (Backspace/Delete)"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <MinusCircle className="w-3.5 h-3.5" />
                <span>Del Pt</span>
              </button>

              <button
                type="button"
                disabled={!canFlip}
                onClick={handleFlipHorizontal}
                title="Flip selected stroke (or all strokes in Transform All mode) horizontally"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>Flip H</span>
              </button>

              <button
                type="button"
                disabled={!canFlip}
                onClick={handleFlipVertical}
                title="Flip selected stroke (or all strokes in Transform All mode) vertically"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <FlipVertical2 className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>Flip V</span>
              </button>

              <button
                type="button"
                disabled={!canSimplify}
                onClick={handleSmoothSimplifySelected}
                title="Smooth jittery freehand points and simplify vertices while preserving sharp bends"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Waves className="w-3.5 h-3.5 text-[#3E7B5E]" />
                <span>Simplify</span>
              </button>

              <button
                type="button"
                disabled={!canSplitStroke}
                onClick={handleSplitSelectedStroke}
                title="Split stroke into two at selected interior vertex"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Scissors className="w-3.5 h-3.5 text-[#C86D3B]" />
                <span>Split</span>
              </button>

              <button
                type="button"
                disabled={!canJoinNext}
                onClick={handleJoinWithNextStroke}
                title="Join selected stroke with next stroke (adds sharp bend at junction)"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <GitMerge className="w-3.5 h-3.5 text-[#2F5D8C]" />
                <span>Join Next</span>
              </button>

              <button
                type="button"
                disabled={isReadOnly || selectedStrokeIdx === null}
                onClick={handleReverseSelectedStroke}
                title="Reverse stroke drawing direction"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-[#6E6256]" />
                <span>Reverse</span>
              </button>

              <button
                type="button"
                disabled={!canResample15}
                onClick={handleResampleSelected15}
                title="Resample selected stroke into 15 evenly spaced Bezier vertices"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Spline className="w-3.5 h-3.5 text-[#3E7B5E]" />
                <span>Resample 15</span>
              </button>
            </div>

            {/* Canvas Helpers */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setSnapEnabled((v) => !v)}
                aria-pressed={snapEnabled}
                title="Magnetic snap to handwriting baselines, center axis, and stroke endpoints (Alt bypasses)"
                className={`min-h-[30px] px-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  snapEnabled
                    ? 'bg-[#C86D3B]/12 border-[#C86D3B]/40 text-[#C86D3B]'
                    : 'bg-[#FBF9F5] border-[#DDD4C1] text-[#6E6256]'
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
                <span>Snap</span>
              </button>

              <button
                type="button"
                onClick={() => setShowGrid((v) => !v)}
                aria-pressed={showGrid}
                title="Toggle calligraphy baseline & grid overlay"
                className={`min-h-[30px] px-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  showGrid
                    ? 'bg-[#2F5D8C]/10 border-[#2F5D8C]/40 text-[#2F5D8C]'
                    : 'bg-[#FBF9F5] border-[#DDD4C1] text-[#6E6256]'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />
                <span>Grid</span>
              </button>

              <button
                type="button"
                onClick={handleUndo}
                disabled={isReadOnly || undoStack.length === 0}
                title="Undo last stroke change (Ctrl/Cmd+Z)"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>

              <button
                type="button"
                onClick={() => commitStrokes([])}
                disabled={isReadOnly || orderedStrokes.length === 0}
                title="Clear all strokes on this item"
                className="min-h-[30px] px-2 rounded-lg bg-[#FBF9F5] border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] hover:text-[#B83B2E] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {/* Contextual Sub-Strip: Semi-Arc Curvature & Live Flip */}
          {authorTool === 'semiArc' && !isReadOnly && (
            <div className="bg-[#C86D3B]/10 border border-[#C86D3B]/35 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#2B241D] font-medium">
                <strong>Semi-Arc Tool:</strong> Click and drag chord to draw circular arc. Press{' '}
                <kbd className="font-mono px-1 bg-white rounded border border-[#DDD4C1]">F</kbd>{' '}
                anytime (even while dragging) to flip side.
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSemiArcFlip((v) => !v)}
                  aria-pressed={semiArcFlip}
                  className={`min-h-[28px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                    semiArcFlip
                      ? 'bg-[#C86D3B] text-white border-[#B25C2E]'
                      : 'bg-white text-[#2B241D] border-[#DDD4C1] hover:bg-[#EFE9DC]'
                  }`}
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>Flip Side (F)</span>
                </button>

                <div className="inline-flex items-center p-0.5 bg-[#EFE9DC] border border-[#DDD4C1] rounded-lg">
                  {(
                    [
                      { id: 'shallow', label: 'Gentle 90°' },
                      { id: 'semi', label: 'Semi 180°' },
                      { id: 'deep', label: 'Deep 240°' },
                    ] as Array<{ id: SemiArcPreset; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSemiArcPreset(opt.id)}
                      className={`min-h-[26px] px-2 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                        semiArcPreset === opt.id
                          ? 'bg-[#2B241D] text-[#FBF9F5]'
                          : 'text-[#6E6256] hover:text-[#2B241D]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Contextual Sub-Strip: Transform Box Scope & Live Readout */}
          {authorTool === 'transform' && !isReadOnly && (
            <div className="bg-[#2F5D8C]/10 border border-[#2F5D8C]/35 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#2B241D]">Transform Box:</span>
                <div className="inline-flex items-center p-0.5 bg-[#EFE9DC] border border-[#DDD4C1] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setTransformScope('selected')}
                    className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      transformScope === 'selected'
                        ? 'bg-[#2F5D8C] text-white'
                        : 'text-[#6E6256] hover:text-[#2B241D]'
                    }`}
                  >
                    Selected Stroke
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransformScope('all')}
                    className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      transformScope === 'all'
                        ? 'bg-[#2F5D8C] text-white'
                        : 'text-[#6E6256] hover:text-[#2B241D]'
                    }`}
                  >
                    All Strokes
                  </button>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-[#2F5D8C] font-semibold">
                  {transformReadout ||
                    'Drag box to move · 8 handles to scale · top knob to rotate (Shift constrains)'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canFlip}
                  onClick={handleFlipHorizontal}
                  className="min-h-[28px] px-2 rounded-lg bg-white border border-[#DDD4C1] text-[11px] font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5 text-[#2F5D8C]" />
                  <span>Flip H</span>
                </button>
                <button
                  type="button"
                  disabled={!canFlip}
                  onClick={handleFlipVertical}
                  className="min-h-[28px] px-2 rounded-lg bg-white border border-[#DDD4C1] text-[11px] font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <FlipVertical2 className="w-3.5 h-3.5 text-[#2F5D8C]" />
                  <span>Flip V</span>
                </button>
              </div>
            </div>
          )}

          {/* 15-Point Bezier Active Draft Bar */}
          {authorTool === 'bezier15' && !isReadOnly && (
            <div className="bg-[#2F5D8C]/10 border border-[#2F5D8C]/35 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#2B241D] font-medium tabular-nums">
                <strong>15-Point Bezier Mode:</strong> Click to place points ({bezierDraftPoints.length}
                /15). Hold <kbd className="font-mono px-1 bg-white rounded border border-[#DDD4C1]">Alt</kbd> + click or press{' '}
                <kbd className="font-mono px-1 bg-white rounded border border-[#DDD4C1]">C</kbd> for a sharp bend.
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={bezierDraftPoints.length < 2}
                  onClick={() => finalizeBezierDraft()}
                  className="min-h-[28px] px-2.5 rounded-lg bg-[#3E7B5E] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Finish Stroke ({bezierDraftPoints.length}/15)</span>
                </button>
                <button
                  type="button"
                  disabled={bezierDraftPoints.length === 0}
                  onClick={() => {
                    setBezierDraftPoints([]);
                    setBezierHoverPt(null);
                  }}
                  className="min-h-[28px] px-2.5 rounded-lg bg-white border border-[#DDD4C1] text-xs font-semibold text-[#6E6256] cursor-pointer disabled:opacity-45"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Auto-Trace / Gemini Assist Status Feedback */}
          {autoTraceError && (
            <div className="bg-[#B83B2E]/10 border border-[#B83B2E]/35 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#B83B2E] font-semibold">
              <span>{autoTraceError}</span>
              <button
                type="button"
                onClick={() => setAutoTraceError(null)}
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {autoTraceNotice && !autoTraceError && (
            <div className="bg-[#3E7B5E]/10 border border-[#3E7B5E]/35 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs text-[#3E7B5E] font-semibold">
              <span>{autoTraceNotice}</span>
              <button
                type="button"
                onClick={() => setAutoTraceNotice(null)}
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Dedicated Canvas Aspect + High-Magnification (50% - 600%) Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#F7F4EE] border border-[#DDD4C1] rounded-xl px-3 py-2">
            {/* Aspect Presets */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#6E6256] whitespace-nowrap">
                Canvas:
              </span>
              <div
                role="group"
                aria-label="Canvas aspect ratio"
                className="inline-flex items-center p-0.5 bg-[#EFE9DC] border border-[#DDD4C1] rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => handleSelectAspect('auto')}
                  className={`min-h-[28px] px-2 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                    isAutoAspectSelected
                      ? 'bg-[#2B241D] text-[#FBF9F5]'
                      : 'text-[#6E6256] hover:text-[#2B241D]'
                  }`}
                >
                  Auto ({autoAspect})
                </button>
                {ASPECT_OPTIONS.map((opt) => {
                  const active = !isAutoAspectSelected && activeAspect === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectAspect(opt.id)}
                      className={`min-h-[28px] px-2 rounded-md text-[11px] font-mono font-semibold whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#C86D3B] text-white'
                          : 'text-[#6E6256] hover:text-[#2B241D]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* True Magnification (50% - 600%) + Quick Urdu Detail Presets */}
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    updateCamera(
                      { ...camera, zoom: clamp(camera.zoom - zoomStep, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM) },
                      true
                    )
                  }
                  disabled={camera.zoom <= MIN_CANVAS_ZOOM}
                  title="Zoom out"
                  aria-label="Zoom out"
                  className="w-7 h-7 rounded-md border border-[#DDD4C1] bg-white flex items-center justify-center text-[#2B241D] hover:bg-[#EFE9DC] cursor-pointer disabled:opacity-35"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#2B241D] px-1">
                  <span className="text-[#6E6256]">Zoom</span>
                  <input
                    type="range"
                    aria-label="Canvas magnification up to 600%"
                    min={MIN_CANVAS_ZOOM}
                    max={MAX_CANVAS_ZOOM}
                    step={0.1}
                    value={camera.zoom}
                    onChange={(e) =>
                      updateCamera({ ...camera, zoom: Number(e.target.value) }, false)
                    }
                    className="w-24 accent-[#2F5D8C]"
                  />
                  <span className="font-mono w-11 text-right">{savedZoomPct}%</span>
                </label>

                <button
                  type="button"
                  onClick={() =>
                    updateCamera(
                      { ...camera, zoom: clamp(camera.zoom + zoomStep, MIN_CANVAS_ZOOM, MAX_CANVAS_ZOOM) },
                      true
                    )
                  }
                  disabled={camera.zoom >= MAX_CANVAS_ZOOM}
                  title="Zoom in (up to 600%)"
                  aria-label="Zoom in"
                  className="w-7 h-7 rounded-md border border-[#DDD4C1] bg-white flex items-center justify-center text-[#2B241D] hover:bg-[#EFE9DC] cursor-pointer disabled:opacity-35"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* High-Magnification Quick Presets (especially helpful for Urdu Nastaliq) */}
              <div className="inline-flex items-center p-0.5 bg-[#EFE9DC] border border-[#DDD4C1] rounded-lg">
                {ZOOM_PRESETS.map((zPreset) => {
                  const active = Math.abs(camera.zoom - zPreset) < 0.08;
                  return (
                    <button
                      key={zPreset}
                      type="button"
                      onClick={() => updateCamera({ ...camera, zoom: zPreset }, true)}
                      className={`min-h-[26px] px-1.5 rounded-md text-[10px] font-mono font-semibold whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#2F5D8C] text-white'
                          : 'text-[#6E6256] hover:text-[#2B241D]'
                      }`}
                    >
                      {zPreset * 100}%
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleFit100}
                disabled={!hasCustomFraming}
                title="Reset zoom to 100% and center canvas"
                className="min-h-[28px] px-2 rounded-md border border-[#DDD4C1] bg-white text-[11px] font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-45"
              >
                <Maximize2 className="w-3 h-3 text-[#2F5D8C]" />
                <span>Fit</span>
              </button>

              <button
                type="button"
                onClick={handleCenterOnSelection}
                title="Center viewport on selected stroke or point"
                className="min-h-[28px] px-2 rounded-md border border-[#DDD4C1] bg-white text-[11px] font-semibold text-[#2B241D] hover:bg-[#EFE9DC] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Focus className="w-3 h-3 text-[#C86D3B]" />
                <span>Focus</span>
              </button>
            </div>
          </div>

          {/* Reorder Strokes + Split/Join/Reverse/Resample-15 + Guide Scale & Ink Opacity */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#6E6256]">Strokes:</span>
              {orderedStrokes.length === 0 ? (
                <span className="text-[11px] text-[#6E6256]">None yet</span>
              ) : (
                <>
                  {orderedStrokes.map((s, idx) => {
                    const color = STROKE_COLORS[idx % STROKE_COLORS.length];
                    const active = selectedStrokeIdx === idx;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSelectedStrokeIdx(idx);
                          setSelectedPointIdx(0);
                          selectAuthorTool('select');
                        }}
                        className={`min-w-[26px] h-7 px-2 rounded-md text-xs font-bold font-mono tabular-nums cursor-pointer transition-all border ${
                          active ? 'text-white shadow-2xs scale-105' : 'bg-[#F7F4EE] text-[#2B241D]'
                        }`}
                        style={
                          active
                            ? { backgroundColor: color, borderColor: color }
                            : { borderColor: '#DDD4C1' }
                        }
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                  {selectedStrokeIdx !== null && !isReadOnly && (
                    <div className="inline-flex flex-wrap items-center gap-1 ml-1">
                      <button
                        type="button"
                        onClick={() => handleMoveSelectedStroke(-1)}
                        disabled={selectedStrokeIdx === 0}
                        title="Move stroke earlier"
                        className="w-7 h-7 rounded-md border border-[#DDD4C1] bg-white flex items-center justify-center text-[#6E6256] hover:text-[#2B241D] cursor-pointer disabled:opacity-35"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveSelectedStroke(1)}
                        disabled={selectedStrokeIdx === orderedStrokes.length - 1}
                        title="Move stroke later"
                        className="w-7 h-7 rounded-md border border-[#DDD4C1] bg-white flex items-center justify-center text-[#6E6256] hover:text-[#2B241D] cursor-pointer disabled:opacity-35"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSelectedStroke}
                        title="Delete selected stroke"
                        className="w-7 h-7 rounded-md border border-[#DDD4C1] bg-white flex items-center justify-center text-[#6E6256] hover:text-[#B83B2E] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px] font-semibold text-[#6E6256] tabular-nums">
              <label className="inline-flex items-center gap-1.5">
                <span>Guide {Math.round((trace.guideScale ?? 1) * 100)}%</span>
                <input
                  type="range"
                  disabled={isReadOnly}
                  min={0.5}
                  max={1.35}
                  step={0.05}
                  value={trace.guideScale ?? 1}
                  onChange={(e) =>
                    onUpdateTrace({ ...trace, guideScale: Number(e.target.value) })
                  }
                  className="w-20 accent-[#C86D3B]"
                />
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span>Ink {Math.round(guideOpacity * 100)}%</span>
                <input
                  type="range"
                  min={0.12}
                  max={0.55}
                  step={0.02}
                  value={guideOpacity}
                  onChange={(e) => onChangeGuideOpacity(Number(e.target.value))}
                  className="w-16 accent-[#2F5D8C]"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Aspect-Adaptive Cotton-Paper Artboard */}
      <div
        ref={artboardRef}
        style={artboardDimensions}
        className="relative w-full mx-auto rounded-2xl paper-sheet overflow-hidden transition-[max-width] duration-200"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleCanvasDoubleClick}
          onContextMenu={(e) => {
            if (e.button === 1) e.preventDefault();
          }}
          className={`w-full h-full touch-none block ${
            !testAsChild && isPanDragging
              ? 'cursor-grabbing'
              : !testAsChild && (authorTool === 'pan' || isSpaceHeld)
              ? 'cursor-grab'
              : testAsChild ||
                (!isReadOnly &&
                  (authorTool === 'draw' ||
                    authorTool === 'line' ||
                    authorTool === 'semiArc' ||
                    authorTool === 'dot' ||
                    authorTool === 'bezier15'))
              ? 'cursor-crosshair'
              : !isReadOnly && (authorTool === 'addPoint' || authorTool === 'eraser')
              ? 'cursor-cell'
              : !isReadOnly && authorTool === 'transform'
              ? 'cursor-move'
              : hoverTarget && !isReadOnly
              ? 'cursor-grab'
              : 'cursor-default'
          }`}
        />

        {testAsChild && !childFreeDraw && orderedStrokes.length > 0 && (
          <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-between items-start gap-2">
            <div className="bg-[#FBF9F5]/95 border border-[#DDD4C1] rounded-xl px-3 py-2 text-xs shadow-2xs max-w-[80%]">
              {childCompleted ? (
                <span className="font-semibold text-[#3E7B5E] inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isUrdu ? 'شاباش! مکمل ہو گیا' : 'Well done! All strokes traced.'}</span>
                </span>
              ) : (
                <span className="text-[#2B241D] font-medium inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#C86D3B] shrink-0" />
                  <span>
                    Step {childStrokeIdx + 1}/{orderedStrokes.length}:{' '}
                    {activeChildStroke?.directionHint ||
                      (activeChildStroke?.isDot ? 'Tap the dot' : 'Follow the guide band')}
                  </span>
                </span>
              )}
            </div>
          </div>
        )}

        {testAsChild && childNudgeMessage && !childCompleted && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
            <div className="bg-[#2B241D]/90 text-[#FBF9F5] rounded-lg px-3 py-1.5 text-xs font-medium">
              {childNudgeMessage}
            </div>
          </div>
        )}

        {testAsChild && childCompleted && !childFreeDraw && (
          <div className="absolute inset-x-3 bottom-3 bg-[#FBF9F5]/95 border border-[#3E7B5E] rounded-xl p-3 flex items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-[#3E7B5E] shrink-0" />
              <span className="text-xs font-bold text-[#2B241D]">
                Hit-tolerance &amp; stroke order verified
              </span>
            </div>
            <button
              type="button"
              onClick={resetChildPreview}
              className="min-h-[34px] px-3 rounded-lg bg-[#3E7B5E] text-white text-xs font-semibold cursor-pointer"
            >
              Trace Again
            </button>
          </div>
        )}

        {testAsChild && orderedStrokes.length === 0 && !childFreeDraw && (
          <div className="pointer-events-none absolute inset-x-4 bottom-4 bg-[#FBF9F5]/95 border border-[#B83B2E]/40 rounded-xl p-3 text-center text-xs font-semibold text-[#B83B2E]">
            No strokes authored yet. Exit preview to auto-trace or draw strokes.
          </div>
        )}
      </div>

      {!testAsChild && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6256] pt-1 border-t border-[#EFE9DC]">
          <span className="inline-flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-[#2F5D8C]" />
            {authorTool === 'pan' || isSpaceHeld
              ? 'Drag to pan zoomed canvas. Scroll wheel pans; Ctrl/Pinch zooms up to 600%.'
              : isReadOnly
              ? 'Read-only inspection: select a stroke and press Copy (or Ctrl/Cmd+C), or zoom up to 600%.'
              : authorTool === 'line'
              ? 'Click and drag to draw a straight 2-point stroke (hold Shift for 15°/45°/90° angle snap).'
              : authorTool === 'semiArc'
              ? 'Click and drag chord to draw a circular arc. Press F (even while dragging) to flip arc side.'
              : authorTool === 'eraser'
              ? 'Click a vertex to delete it, or click/sweep across a stroke to erase it.'
              : authorTool === 'transform'
              ? 'Drag inside box to move, 8 handles to scale, or top knob to rotate (hold Shift to constrain).'
              : authorTool === 'bezier15'
              ? 'Click to place up to 15 Bezier vertices. Double-click or Enter to finish; Alt-click or C marks a sharp bend.'
              : authorTool === 'select'
              ? 'Double-click any interior dot (or press C) for Sharp Bend (diamond). Arrows nudge (Shift+Arrows fine).'
              : authorTool === 'addPoint'
              ? 'Click along any stroke curve to splice a new vertex (Alt-click for sharp bend).'
              : authorTool === 'dot'
              ? 'Click anywhere on the canvas to place a single-tap nuqta / dot.'
              : 'Drag freely on the canvas to record a new numbered stroke.'}
          </span>
          <div className="flex items-center gap-3 font-mono tabular-nums text-[#2B241D]">
            {hasCustomFraming && (
              <span className="text-[#2F5D8C]">
                {savedZoomPct}% ({camera.panX >= 0 ? '+' : ''}
                {camera.panX.toFixed(2)}, {camera.panY >= 0 ? '+' : ''}
                {camera.panY.toFixed(2)})
              </span>
            )}
            {selectedPoint && selectedStrokeIdx !== null && selectedPointIdx !== null && (
              <span className="font-medium">
                S{selectedStrokeIdx + 1}·P{selectedPointIdx + 1}
                {selectedPoint.corner ? ' ◆' : ''} ({selectedPoint.x.toFixed(3)},{' '}
                {selectedPoint.y.toFixed(3)})
              </span>
            )}
          </div>
        </div>
      )}

      <CopyFromItemPopover
        open={copyFromOpen && !isReadOnly}
        currentItemId={item.id}
        allItems={allItems}
        traceByItemMap={traceByItemMap ?? new Map<string, TracePath>()}
        onClose={() => setCopyFromOpen(false)}
        onApplyCopy={handleApplyCopyFromItem}
      />
    </section>
  );
};
