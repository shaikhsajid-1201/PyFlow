import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Flag,
  FolderOpen,
  Grid3X3,
  Layers,
  LayoutGrid,
  Minus,
  MoreHorizontal,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { CATEGORY_META } from '../core/blockCatalog';
import type { InferredVariable, InferredVarType, NextBlockPrediction } from '../core/codeValidator';
import { countAllBlocks } from '../core/treeUtils';
import type {
  BlockDef,
  BlockInstance,
  DebugError,
  DropSlotTarget,
  PaletteDragPayload,
} from '../types/pyflow';

export interface ScopeBreadcrumb {
  id: string | null;
  label: string;
  kind: 'root' | 'phase' | 'function';
}

interface BlockCanvasProps {
  blocks: BlockInstance[];
  defMap: Record<string, BlockDef>;
  variables: string[];
  inferredVariables?: InferredVariable[];
  nextPredictions?: NextBlockPrediction[];
  warningBlockIds?: Set<string>;
  fileCount: number;
  generatedLineCount: number;
  selectedBlockId: string | null;
  hoveredBlockId: string | null;
  activeDebugBlockId: string | null;
  debugError: DebugError | null;
  errorScopeIds: Set<string>;
  blockLineRanges: Record<string, { start: number; end: number }>;
  isDraggingAny: boolean;
  canvasResetKey?: string;
  activeScopeId: string | null;
  scopeBreadcrumbs: ScopeBreadcrumb[];
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectBlock: (id: string | null) => void;
  onHoverBlock: (id: string | null) => void;
  onEnterScope: (blockId: string) => void;
  onNavigateScope: (scopeId: string | null) => void;
  onAddPhase: () => void;
  onSaveAsTemplate: (blockId: string) => void;
  onDropBlock: (payload: PaletteDragPayload, target: DropSlotTarget, position?: { x: number; y: number }) => void;
  onMovePosition: (blockId: string, pos: { x: number; y: number }) => void;
  onAutoLayout: (positions: Record<string, { x: number; y: number }>) => void;
  onToggleCollapse: (blockId: string) => void;
  onSetAllCollapsed: (collapsed: boolean) => void;
  onUpdateParam: (blockId: string, key: string, value: string) => void;
  onToggleBreakpoint: (blockId: string) => void;
  onToggleDisabled: (blockId: string) => void;
  onDuplicate: (blockId: string) => void;
  onDelete: (blockId: string) => void;
  onMoveStep: (blockId: string, dir: 'up' | 'down') => void;
  onAddElif: (blockId: string) => void;
  onUpdateElifCondition: (blockId: string, elifId: string, condition: string) => void;
  onRemoveElif: (blockId: string, elifId: string) => void;
  onStartCanvasDrag: (blockId: string) => void;
  onEndDrag: () => void;
  onOpenTemplates: () => void;
  onRun: () => void;
  onAcceptPrediction?: (pred: NextBlockPrediction) => void;
}

const NODE_W = 248;
const NODE_COLLAPSED_W = 216;
const START_KEY = '__pyflow_start__';
const END_KEY = '__pyflow_end__';
const GRID_STEP = 20;

const VAR_TYPE_LABELS: Record<InferredVarType, string> = {
  dataframe: 'df',
  array: 'arr',
  list: 'list',
  dict: 'dict',
  set: 'set',
  number: 'num',
  string: 'str',
  boolean: 'bool',
  function: 'fn',
  any: 'var',
};

function snapVal(v: number, enabled: boolean): number {
  return enabled ? Math.round(v / GRID_STEP) * GRID_STEP : Math.round(v);
}

function summarizeBlock(block: BlockInstance, def: BlockDef | undefined): string {
  if (!def) return block.defId;
  const p = block.params;
  const innerCount =
    (block.body?.length ?? 0) +
    (block.elseBody?.length ?? 0) +
    (block.exceptBody?.length ?? 0) +
    (block.finallyBody?.length ?? 0) +
    (block.elifBranches?.reduce((acc, br) => acc + br.body.length, 0) ?? 0);

  if (def.kind === 'container') {
    const cond = p.condition || p.iterable || p.name || p.excType || p.subject || '';
    const innerLabel = `${innerCount} ${innerCount === 1 ? 'step' : 'steps'}`;
    return cond ? `${cond} · ${innerLabel}` : innerLabel;
  }

  const values = def.params
    .map((param) => (p[param.key] ?? '').trim())
    .filter(Boolean);
  if (values.length === 0) return def.description;
  const joined = values.slice(0, 2).join(' → ');
  return joined.length > 34 ? `${joined.slice(0, 32)}…` : joined;
}

function computeAutoLayout(
  blocks: BlockInstance[],
  defMap: Record<string, BlockDef>,
  cols = 4
): {
  start: { x: number; y: number };
  end: { x: number; y: number };
  positions: Record<string, { x: number; y: number }>;
} {
  const start = { x: 40, y: 120 };
  const positions: Record<string, { x: number; y: number }> = {};

  let cursorX = 280;
  let cursorY = 60;
  let rowMaxH = 150;
  let colIdx = 0;

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    const def = defMap[b.defId];
    const isContainer = def?.kind === 'container' && !b.collapsed;
    const estW = isContainer ? 340 : b.collapsed ? NODE_COLLAPSED_W : NODE_W;
    const estH = isContainer ? 280 : b.collapsed ? 74 : 150;

    if (colIdx >= cols && i > 0) {
      cursorX = 280;
      cursorY += rowMaxH + 64;
      rowMaxH = estH;
      colIdx = 0;
    }

    positions[b.id] = { x: cursorX, y: cursorY };
    cursorX += estW + 64;
    rowMaxH = Math.max(rowMaxH, estH);
    colIdx += 1;
  }

  const end = {
    x: blocks.length === 0 ? 340 : cursorX,
    y: cursorY + 20,
  };

  return { start, end, positions };
}

interface WireSegment {
  id: string;
  fromKey: string;
  toKey: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  active: boolean;
  isError: boolean;
}

interface NodeDragState {
  key: string; // block id, START_KEY, or END_KEY
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  moved: boolean;
}

interface PanDragState {
  startClientX: number;
  startClientY: number;
  origPanX: number;
  origPanY: number;
}

export const BlockCanvas: React.FC<BlockCanvasProps> = ({
  blocks,
  defMap,
  variables,
  inferredVariables = [],
  nextPredictions = [],
  warningBlockIds,
  fileCount,
  generatedLineCount,
  selectedBlockId,
  hoveredBlockId,
  activeDebugBlockId,
  debugError,
  errorScopeIds,
  blockLineRanges,
  isDraggingAny,
  canvasResetKey,
  activeScopeId,
  scopeBreadcrumbs,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectBlock,
  onHoverBlock,
  onEnterScope,
  onNavigateScope,
  onAddPhase,
  onSaveAsTemplate,
  onDropBlock,
  onMovePosition,
  onAutoLayout,
  onToggleCollapse,
  onSetAllCollapsed,
  onUpdateParam,
  onToggleBreakpoint,
  onToggleDisabled,
  onDuplicate,
  onDelete,
  onMoveStep,
  onAddElif,
  onUpdateElifCondition,
  onRemoveElif,
  onStartCanvasDrag,
  onEndDrag,
  onOpenTemplates,
  onRun,
  onAcceptPrediction,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const nodeElsRef = useRef<Map<string, HTMLDivElement>>(new Map());

  const [zoom, setZoom] = useState(0.95);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [focusedParam, setFocusedParam] = useState<{ blockId: string; key: string } | null>(null);
  const [showPredictions, setShowPredictions] = useState(true);
  const [subDropKey, setSubDropKey] = useState<string | null>(null);
  const [canvasDropActive, setCanvasDropActive] = useState(false);

  const pickerVars: InferredVariable[] = useMemo(() => {
    if (inferredVariables.length > 0) return inferredVariables;
    return variables.map((v, i) => ({
      name: v,
      type: 'any' as const,
      definedByBlockId: '',
      definedByDefId: '',
      order: variables.length - i,
    }));
  }, [inferredVariables, variables]);

  // Local positions for Start/End nodes and live 60fps drag preview
  const [startPos, setStartPos] = useState<{ x: number; y: number }>({ x: 40, y: 110 });
  const [endPos, setEndPos] = useState<{ x: number; y: number } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ key: string; x: number; y: number } | null>(null);

  const nodeDragRef = useRef<NodeDragState | null>(null);
  const panDragRef = useRef<PanDragState | null>(null);
  const dragPreviewRef = useRef<{ key: string; x: number; y: number } | null>(null);
  const [nodeSizes, setNodeSizes] = useState<Record<string, { w: number; h: number }>>({});

  useEffect(() => {
    setStartPos({ x: 40, y: 110 });
    setEndPos(null);
    setPan({ x: 0, y: 0 });
    setOpenMenuId(null);
  }, [canvasResetKey, activeScopeId]);

  const totalNodes = useMemo(() => countAllBlocks(blocks), [blocks]);
  const allCollapsed = blocks.length > 0 && blocks.every((b) => Boolean(b.collapsed));

  // Default computed positions for blocks that don't yet have stored coordinates
  const autoLayout = useMemo(() => computeAutoLayout(blocks, defMap, 3), [blocks, defMap]);

  const getNodePos = useCallback(
    (block: BlockInstance): { x: number; y: number } => {
      if (dragPreview?.key === block.id) {
        return { x: dragPreview.x, y: dragPreview.y };
      }
      if (block.position) return block.position;
      return autoLayout.positions[block.id] ?? { x: 280, y: 80 };
    },
    [dragPreview, autoLayout.positions]
  );

  const resolvedStartPos = useMemo(() => {
    if (dragPreview?.key === START_KEY) return { x: dragPreview.x, y: dragPreview.y };
    return startPos;
  }, [dragPreview, startPos]);

  const resolvedEndPos = useMemo(() => {
    if (dragPreview?.key === END_KEY) return { x: dragPreview.x, y: dragPreview.y };
    if (endPos) return endPos;
    return autoLayout.end;
  }, [dragPreview, endPos, autoLayout.end]);

  // Measure rendered node dimensions for razor-accurate bezier wire endpoints
  const measureAllNodes = useCallback(() => {
    const next: Record<string, { w: number; h: number }> = {};
    nodeElsRef.current.forEach((el, key) => {
      next[key] = { w: el.offsetWidth, h: el.offsetHeight };
    });
    setNodeSizes(next);
  }, []);

  useLayoutEffect(() => {
    measureAllNodes();
  }, [blocks, measureAllNodes, openMenuId, debugError]);

  useEffect(() => {
    const onWinResize = () => measureAllNodes();
    window.addEventListener('resize', onWinResize);
    return () => window.removeEventListener('resize', onWinResize);
  }, [measureAllNodes]);

  // Pointer handlers for smooth 2D node dragging & canvas panning
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (nodeDragRef.current) {
        const d = nodeDragRef.current;
        const dx = (e.clientX - d.startClientX) / zoom;
        const dy = (e.clientY - d.startClientY) / zoom;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) d.moved = true;
        const nx = snapVal(Math.max(-200, d.origX + dx), snapToGrid);
        const ny = snapVal(Math.max(-100, d.origY + dy), snapToGrid);
        const nextPreview = { key: d.key, x: nx, y: ny };
        dragPreviewRef.current = nextPreview;
        setDragPreview(nextPreview);
        return;
      }
      if (panDragRef.current) {
        const p = panDragRef.current;
        setPan({
          x: p.origPanX + (e.clientX - p.startClientX),
          y: p.origPanY + (e.clientY - p.startClientY),
        });
      }
    };

    const onPointerUp = () => {
      if (nodeDragRef.current) {
        const d = nodeDragRef.current;
        const prev = dragPreviewRef.current;
        nodeDragRef.current = null;
        dragPreviewRef.current = null;
        setDragPreview(null);
        if (prev && prev.key === d.key && d.moved) {
          if (d.key === START_KEY) {
            setStartPos({ x: prev.x, y: prev.y });
          } else if (d.key === END_KEY) {
            setEndPos({ x: prev.x, y: prev.y });
          } else {
            onMovePosition(d.key, { x: prev.x, y: prev.y });
          }
        }
      }
      if (panDragRef.current) {
        panDragRef.current = null;
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [zoom, snapToGrid, onMovePosition]);

  const startNodeDrag = (e: React.PointerEvent, key: string, origX: number, origY: number) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement | null;
    if (el?.closest('button, input, textarea, select, [data-no-drag]')) return;
    e.stopPropagation();
    setOpenMenuId(null);
    nodeDragRef.current = {
      key,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX,
      origY,
      moved: false,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setOpenMenuId(null);
    onSelectBlock(null);
    panDragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
  };

  // Compute dynamic SVG bezier connector wires across the pipeline sequence
  const wires: WireSegment[] = useMemo(() => {
    const out: WireSegment[] = [];
    const chainKeys = [START_KEY, ...blocks.map((b) => b.id), END_KEY];

    const getPosByKey = (key: string) => {
      if (key === START_KEY) return resolvedStartPos;
      if (key === END_KEY) return resolvedEndPos;
      const b = blocks.find((item) => item.id === key);
      return b ? getNodePos(b) : { x: 0, y: 0 };
    };

    const getSizeByKey = (key: string) => {
      if (nodeSizes[key]) return nodeSizes[key];
      if (key === START_KEY) return { w: 164, h: 86 };
      if (key === END_KEY) return { w: 164, h: 92 };
      const b = blocks.find((item) => item.id === key);
      return { w: b?.collapsed ? NODE_COLLAPSED_W : NODE_W, h: b?.collapsed ? 68 : 132 };
    };

    for (let i = 0; i < chainKeys.length - 1; i += 1) {
      const fromKey = chainKeys[i];
      const toKey = chainKeys[i + 1];
      const p1 = getPosByKey(fromKey);
      const s1 = getSizeByKey(fromKey);
      const p2 = getPosByKey(toKey);
      const s2 = getSizeByKey(toKey);

      const x1 = p1.x + s1.w;
      const y1 = p1.y + Math.min(34, s1.h / 2);
      const x2 = p2.x;
      const y2 = p2.y + Math.min(34, s2.h / 2);

      const active =
        selectedBlockId === fromKey ||
        selectedBlockId === toKey ||
        hoveredBlockId === fromKey ||
        hoveredBlockId === toKey ||
        activeDebugBlockId === toKey;
      const isError = debugError?.blockId === toKey;

      out.push({ id: `${fromKey}->${toKey}`, fromKey, toKey, x1, y1, x2, y2, active, isError });
    }
    return out;
  }, [
    blocks,
    resolvedStartPos,
    resolvedEndPos,
    nodeSizes,
    getNodePos,
    selectedBlockId,
    hoveredBlockId,
    activeDebugBlockId,
    debugError,
  ]);

  const handleAutoArrange = () => {
    const layout = computeAutoLayout(blocks, defMap, 3);
    setStartPos(layout.start);
    setEndPos(layout.end);
    setPan({ x: 0, y: 0 });
    setZoom(0.95);
    onAutoLayout(layout.positions);
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setCanvasDropActive(false);
    const raw = e.dataTransfer.getData('application/x-pyflow-block');
    if (!raw || !viewportRef.current) return;
    try {
      const payload = JSON.parse(raw) as PaletteDragPayload;
      if (payload.source === 'palette' || payload.source === 'template') {
        const rect = viewportRef.current.getBoundingClientRect();
        const x = snapVal((e.clientX - rect.left - pan.x) / zoom - NODE_W / 2, snapToGrid);
        const y = snapVal((e.clientY - rect.top - pan.y) / zoom - 32, snapToGrid);
        const target: DropSlotTarget = activeScopeId
          ? { containerId: activeScopeId, slot: 'body', index: blocks.length }
          : { containerId: null, slot: 'root', index: blocks.length };
        onDropBlock(payload, target, { x, y });
      }
    } catch {
      // Ignore bad payload
    }
    onEndDrag();
  };

  const handleSubDrop = (e: React.DragEvent, target: DropSlotTarget) => {
    e.preventDefault();
    e.stopPropagation();
    setSubDropKey(null);
    const raw = e.dataTransfer.getData('application/x-pyflow-block');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as PaletteDragPayload;
      onDropBlock(payload, target);
    } catch {
      // Ignore bad payload
    }
    onEndDrag();
  };

  const renderParamFields = (block: BlockInstance, def: BlockDef) => {
    if (def.params.length === 0) return null;
    return (
      <div className="space-y-2 px-3 py-2.5">
        {def.params.map((p) => {
          const val = block.params[p.key] ?? '';
          if (p.kind === 'multiline') {
            return (
              <label key={p.key} className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {p.label}
                </span>
                <textarea
                  rows={Math.min(6, Math.max(2, val.split('\n').length))}
                  value={val}
                  onChange={(e) => onUpdateParam(block.id, p.key, e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder={p.placeholder}
                  spellCheck={false}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100"
                />
              </label>
            );
          }

          if (p.kind === 'select') {
            return (
              <label key={p.key} className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {p.label}
                </span>
                <select
                  value={val}
                  onChange={(e) => onUpdateParam(block.id, p.key, e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  className="min-w-0 max-w-[155px] flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {(p.options ?? []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            );
          }

          const isMono =
            p.kind === 'expr' ||
            p.kind === 'variable' ||
            p.kind === 'name' ||
            p.kind === 'number';
          const supportsPicker = p.kind === 'variable' || p.kind === 'expr';
          const isFocused = focusedParam?.blockId === block.id && focusedParam?.key === p.key;
          const query = val.trim().toLowerCase();
          const suggestions =
            supportsPicker && isFocused
              ? pickerVars
                  .filter((v) => v.definedByBlockId !== block.id)
                  .filter((v) => !query || p.kind === 'expr' || v.name.toLowerCase().includes(query))
                  .slice(0, 6)
              : [];

          return (
            <label key={p.key} className="relative flex items-center justify-between gap-2">
              <span className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {p.label}
              </span>
              <div className="relative min-w-0 flex-1">
                <input
                  type="text"
                  value={val}
                  onChange={(e) => onUpdateParam(block.id, p.key, e.target.value)}
                  onFocus={() => {
                    if (supportsPicker) setFocusedParam({ blockId: block.id, key: p.key });
                  }}
                  onBlur={() => {
                    setFocusedParam((cur) =>
                      cur && cur.blockId === block.id && cur.key === p.key ? null : cur
                    );
                  }}
                  onClick={(e) => e.stopPropagation()}
                  placeholder={p.placeholder ?? (p.optional ? 'optional' : '')}
                  spellCheck={!isMono}
                  className={`w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 ${
                    isMono ? 'font-mono' : ''
                  }`}
                />
                {suggestions.length > 0 && (
                  <div
                    data-no-drag="true"
                    className="absolute left-0 right-0 top-full z-50 mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800"
                  >
                    {suggestions.map((sv) => (
                      <button
                        key={sv.name}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (p.kind === 'expr' && val.trim() && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(val.trim())) {
                            onUpdateParam(block.id, p.key, `${val}${sv.name}`);
                          } else {
                            onUpdateParam(block.id, p.key, sv.name);
                          }
                          setFocusedParam(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 px-2.5 py-1 text-left font-mono text-[11px] text-slate-800 hover:bg-blue-50 hover:text-[#2563EB] dark:text-slate-100 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
                      >
                        <span className="truncate">{sv.name}</span>
                        <span className="shrink-0 font-sans text-[10px] text-slate-400">
                          {VAR_TYPE_LABELS[sv.type]}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </label>
          );
        })}
      </div>
    );
  };

  const renderNodeMenu = (block: BlockInstance) => {
    if (openMenuId !== block.id) return null;
    return (
      <div
        data-no-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute right-2 top-9 z-50 w-44 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800"
      >
        <button
          type="button"
          onClick={() => {
            onToggleBreakpoint(block.id);
            setOpenMenuId(null);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Circle className={`h-3 w-3 ${block.breakpoint ? 'fill-rose-600 text-rose-600' : 'text-slate-400'}`} />
          {block.breakpoint ? 'Remove breakpoint' : 'Set breakpoint'}
        </button>
        <button
          type="button"
          onClick={() => {
            onMoveStep(block.id, 'up');
            setOpenMenuId(null);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <ArrowLeft className="h-3 w-3 text-slate-400" />
          Move earlier in flow
        </button>
        <button
          type="button"
          onClick={() => {
            onMoveStep(block.id, 'down');
            setOpenMenuId(null);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <ArrowRight className="h-3 w-3 text-slate-400" />
          Move later in flow
        </button>
        <button
          type="button"
          onClick={() => {
            onToggleDisabled(block.id);
            setOpenMenuId(null);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {block.disabled ? <Eye className="h-3 w-3 text-slate-400" /> : <EyeOff className="h-3 w-3 text-slate-400" />}
          {block.disabled ? 'Enable node' : 'Bypass node'}
        </button>
        <button
          type="button"
          onClick={() => {
            onDuplicate(block.id);
            setOpenMenuId(null);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Copy className="h-3 w-3 text-slate-400" />
          Duplicate
        </button>
        <button
          type="button"
          onClick={() => {
            onSaveAsTemplate(block.id);
            setOpenMenuId(null);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-[#2563EB] hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
        >
          <BookmarkPlus className="h-3 w-3" />
          Save as Template
        </button>
        <div className="my-1 h-px bg-slate-100 dark:bg-slate-700" />
        <button
          type="button"
          onClick={() => {
            onDelete(block.id);
            setOpenMenuId(null);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
        >
          <Trash2 className="h-3 w-3" />
          Delete node
        </button>
      </div>
    );
  };

  /** Compact collapsible sub-blocks rendered inside container nodes */
  const renderSubList = (
    list: BlockInstance[],
    containerId: string,
    slot: DropSlotTarget['slot'],
    elifId?: string
  ) => {
    const dzKey = `${containerId}:${slot}:${elifId ?? ''}`;
    const isOver = subDropKey === dzKey;
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (subDropKey !== dzKey) setSubDropKey(dzKey);
        }}
        onDragLeave={() => {
          if (subDropKey === dzKey) setSubDropKey(null);
        }}
        onDrop={(e) => handleSubDrop(e, { containerId, slot, elifId, index: list.length })}
        className={`space-y-1.5 rounded-lg border p-1.5 transition-colors ${
          isOver
            ? 'border-dashed border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30'
            : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/40'
        }`}
      >
        {list.length === 0 ? (
          <div className="py-2 text-center text-[11px] text-slate-400">
            Drop steps here
          </div>
        ) : (
          list.map((child, idx) => {
            const cdef = defMap[child.defId];
            const cmeta = CATEGORY_META[cdef?.category ?? 'utilities'];
            const isChildErr = debugError?.blockId === child.id;
            const isChildDbg = activeDebugBlockId === child.id;
            const isChildSel = selectedBlockId === child.id;
            return (
              <div
                key={child.id}
                draggable
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.setData(
                    'application/x-pyflow-block',
                    JSON.stringify({ source: 'canvas', blockId: child.id })
                  );
                  onStartCanvasDrag(child.id);
                }}
                onDragEnd={onEndDrag}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBlock(child.id);
                }}
                className={`relative rounded-lg border bg-white dark:bg-slate-900 ${
                  isChildErr
                    ? 'border-rose-500 ring-1 ring-rose-500/30'
                    : isChildDbg
                      ? 'border-[#2563EB] ring-1 ring-[#2563EB]/30'
                      : isChildSel
                        ? 'border-[#2563EB]/75'
                        : 'border-slate-200 dark:border-slate-800'
                } ${child.disabled ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                  <div className="flex min-w-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCollapse(child.id);
                      }}
                      className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label={child.collapsed ? 'Expand inner step' : 'Collapse inner step'}
                    >
                      {child.collapsed ? (
                        <ChevronRight className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: cmeta.accentHex }}
                    />
                    <span className="truncate text-[11.5px] font-medium text-slate-800 dark:text-slate-100">
                      {idx + 1}. {cdef?.label ?? child.defId}
                    </span>
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuId((cur) => (cur === child.id ? null : child.id));
                    }}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                    aria-label="Step actions"
                  >
                    <MoreHorizontal className="h-3 w-3" />
                  </button>
                </div>
                {renderNodeMenu(child)}
                {!child.collapsed && cdef && (
                  <div className="border-t border-slate-100 dark:border-slate-800">
                    {renderParamFields(child, cdef)}
                    {cdef.kind === 'container' && (
                      <div className="px-2 pb-2">
                        {renderSubList(child.body ?? [], child.id, 'body')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    );
  };

  return (
    <section className="pf-canvas-grid relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">

      {/* Drill-down Breadcrumb Bar (visible when inside a Phase or Function) */}
      {scopeBreadcrumbs.length > 1 && (
        <div className="z-30 flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                const parent = scopeBreadcrumbs[scopeBreadcrumbs.length - 2];
                onNavigateScope(parent?.id ?? null);
              }}
              className="flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <ArrowLeft className="h-3 w-3" />
              Back
            </button>
            <nav className="ml-1 flex min-w-0 items-center gap-1" aria-label="Pipeline breadcrumbs">
              {scopeBreadcrumbs.map((crumb, i) => {
                const isLast = i === scopeBreadcrumbs.length - 1;
                return (
                  <React.Fragment key={crumb.id ?? 'root'}>
                    {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                    <button
                      type="button"
                      onClick={() => !isLast && onNavigateScope(crumb.id)}
                      className={`truncate rounded px-1.5 py-0.5 text-xs ${
                        isLast
                          ? 'cursor-default font-semibold text-slate-900 dark:text-slate-100'
                          : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                      }`}
                    >
                      {crumb.label}
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>
          </div>
          <span className="hidden shrink-0 text-[11px] text-slate-400 sm:inline">
            Editing inside scope · {blocks.length} {blocks.length === 1 ? 'node' : 'nodes'}
          </span>
        </div>
      )}

      {/* Interactive infinite 2D node viewport */}
      <div
        ref={viewportRef}
        onPointerDown={handleCanvasPointerDown}
        onDragOver={(e) => {
          e.preventDefault();
          if (!canvasDropActive) setCanvasDropActive(true);
        }}
        onDragLeave={() => setCanvasDropActive(false)}
        onDrop={handleCanvasDrop}
        className={`relative h-full w-full flex-1 overflow-hidden ${
          panDragRef.current ? 'cursor-grabbing' : 'cursor-grab'
        } ${canvasDropActive ? 'ring-2 ring-inset ring-[#2563EB]/40' : ''}`}
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="absolute inset-0 h-[2400px] w-[4200px]"
        >
          {/* Live SVG Bezier Connector Layer */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="pf-arrow-muted"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 1 1 L 9 5 L 1 9 z" fill="#94A3B8" />
              </marker>
              <marker
                id="pf-arrow-active"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 1 1 L 9 5 L 1 9 z" fill="#2563EB" />
              </marker>
              <marker
                id="pf-arrow-error"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 1 1 L 9 5 L 1 9 z" fill="#DC2626" />
              </marker>
            </defs>

            {wires.map((w) => {
              const dx = Math.max(48, Math.abs(w.x2 - w.x1) * 0.45);
              const d = `M ${w.x1} ${w.y1} C ${w.x1 + dx} ${w.y1}, ${w.x2 - dx} ${w.y2}, ${w.x2} ${w.y2}`;
              const stroke = w.isError ? '#DC2626' : w.active ? '#2563EB' : '#94A3B8';
              const marker = w.isError
                ? 'url(#pf-arrow-error)'
                : w.active
                  ? 'url(#pf-arrow-active)'
                  : 'url(#pf-arrow-muted)';
              return (
                <path
                  key={w.id}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={w.active || w.isError ? 2.2 : 1.7}
                  strokeOpacity={w.active || w.isError ? 0.95 : 0.65}
                  markerEnd={marker}
                />
              );
            })}
          </svg>

          {/* Start / Trigger Node (freely movable) */}
          <div
            ref={(el) => {
              if (el) nodeElsRef.current.set(START_KEY, el);
              else nodeElsRef.current.delete(START_KEY);
            }}
            style={{ left: resolvedStartPos.x, top: resolvedStartPos.y }}
            onPointerDown={(e) => startNodeDrag(e, START_KEY, resolvedStartPos.x, resolvedStartPos.y)}
            onClick={(e) => e.stopPropagation()}
            className="absolute w-[164px] cursor-grab select-none rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900"
          >
            <span className="pointer-events-none absolute -right-1.5 top-7 h-3 w-3 rounded-full border-2 border-white bg-emerald-600 dark:border-slate-900" />
            <div className="flex items-center gap-2 rounded-t-[11px] border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
              <Play className="h-3.5 w-3.5 fill-emerald-600 text-emerald-600 dark:fill-emerald-400 dark:text-emerald-400" />
              <div className="min-w-0">
                <div className="truncate text-[12.5px] font-semibold leading-none text-slate-900 dark:text-slate-100">
                  {activeScopeId ? scopeBreadcrumbs[scopeBreadcrumbs.length - 1]?.label ?? 'Entry' : 'Start'}
                </div>
                <div className="mt-1 text-[10.5px] text-slate-500 tabular-nums dark:text-slate-400">
                  {activeScopeId
                    ? `${blocks.length} ${blocks.length === 1 ? 'step' : 'steps'} inside`
                    : `${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${totalNodes} nodes`}
                </div>
              </div>
            </div>
            <div className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
              {activeScopeId
                ? scopeBreadcrumbs[scopeBreadcrumbs.length - 1]?.kind === 'function'
                  ? 'Function / Class body'
                  : 'Phase entry point'
                : 'Drag any node freely'}
            </div>
          </div>

          {/* Pipeline Nodes (Phases, Functions, and Blocks) */}
          {blocks.map((block, idx) => {
            const def = defMap[block.defId];
            const isPhase = block.defId === 'flow_phase';
            const isDrillableScope =
              isPhase ||
              block.defId === 'func_def' ||
              block.defId === 'async_func_def' ||
              block.defId === 'class_def';
            const meta = CATEGORY_META[def?.category ?? 'utilities'];
            const accentColor = isPhase ? block.params.color || '#2563EB' : meta.accentHex;
            const pos = getNodePos(block);
            const isContainer = def?.kind === 'container';
            const isCollapsed = Boolean(block.collapsed);
            const isSelected = selectedBlockId === block.id;
            const isHovered = hoveredBlockId === block.id;
            const isDebugActive = activeDebugBlockId === block.id;
            const isErrorBlock = debugError?.blockId === block.id;
            const hasNestedError = !isErrorBlock && errorScopeIds.has(block.id);
            const hasWarning = Boolean(warningBlockIds?.has(block.id));
            const range = blockLineRanges[block.id];

            const borderClass =
              isErrorBlock || hasNestedError
                ? 'border-rose-500 ring-2 ring-rose-500/20'
                : isDebugActive
                  ? 'border-[#2563EB] ring-2 ring-[#2563EB]/25'
                  : isSelected
                    ? 'border-[#2563EB]'
                    : hasWarning
                      ? 'border-amber-400/90 dark:border-amber-500/70'
                      : isHovered
                        ? 'border-slate-300 dark:border-slate-600'
                        : 'border-slate-200 dark:border-slate-800';

            // Sleek dedicated Stage Card for Phase blocks (keeps 1000+ line scripts compact!)
            if (isPhase) {
              const phaseChildren = block.body ?? [];
              const phaseStepTotal = countAllBlocks(phaseChildren);
              const fnCount = phaseChildren.filter(
                (c) => c.defId === 'func_def' || c.defId === 'async_func_def'
              ).length;
              const phaseTitle = block.params.title?.trim() || 'Untitled Phase';
              const phaseNote = block.params.description?.trim();

              return (
                <div
                  key={block.id}
                  ref={(el) => {
                    if (el) nodeElsRef.current.set(block.id, el);
                    else nodeElsRef.current.delete(block.id);
                  }}
                  style={{ left: pos.x, top: pos.y }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectBlock(block.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onEnterScope(block.id);
                  }}
                  onMouseEnter={() => onHoverBlock(block.id)}
                  onMouseLeave={() => onHoverBlock(null)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={(e) => handleSubDrop(e, { containerId: block.id, slot: 'body', index: phaseChildren.length })}
                  className={`absolute w-[276px] rounded-xl border bg-white shadow-[0_2px_6px_rgba(15,23,42,0.06)] transition-shadow dark:bg-slate-900 ${borderClass} ${
                    openMenuId === block.id
                      ? 'z-50'
                      : dragPreview?.key === block.id
                        ? 'z-30 shadow-xl'
                        : isSelected
                          ? 'z-20'
                          : 'z-10'
                  } ${block.disabled ? 'opacity-55' : ''}`}
                >
                  {/* Ports */}
                  <span className="pointer-events-none absolute -left-1.5 top-8 h-3 w-3 rounded-full border-2 border-white bg-slate-300 dark:border-slate-900 dark:bg-slate-600" />
                  <span
                    className="pointer-events-none absolute -right-1.5 top-8 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900"
                    style={{ backgroundColor: hasNestedError || isErrorBlock ? '#DC2626' : accentColor }}
                  />

                  {/* Phase Header (drag handle) */}
                  <div
                    onPointerDown={(e) => startNodeDrag(e, block.id, pos.x, pos.y)}
                    className="flex cursor-grab select-none items-start justify-between gap-2 rounded-t-[11px] border-b border-slate-100 px-3 py-2.5 active:cursor-grabbing dark:border-slate-800"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <Layers
                        className="mt-0.5 h-4 w-4 shrink-0"
                        style={{ color: accentColor }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold leading-tight text-slate-900 dark:text-slate-100">
                          {phaseTitle}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-slate-500 tabular-nums dark:text-slate-400">
                          Phase {String(idx + 1).padStart(2, '0')} · {phaseStepTotal}{' '}
                          {phaseStepTotal === 1 ? 'step' : 'steps'}
                          {fnCount > 0 ? ` · ${fnCount} fn` : ''}
                          {range && !block.disabled ? ` · L${range.start}–${range.end}` : ''}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId((cur) => (cur === block.id ? null : block.id));
                      }}
                      aria-label="Phase actions"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {renderNodeMenu(block)}

                  {hasNestedError && (
                    <div className="flex items-center gap-1.5 border-b border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Error inside this phase — open to inspect
                    </div>
                  )}

                  {/* Compact Summary Body (never grows tall!) */}
                  {!isCollapsed && (
                    <div className="space-y-2 px-3 py-2.5">
                      {isSelected ? (
                        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2 dark:border-slate-700 dark:bg-slate-800/60" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={block.params.title ?? ''}
                            onChange={(e) => onUpdateParam(block.id, 'title', e.target.value)}
                            placeholder="Phase title"
                            aria-label="Phase title"
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11.5px] font-semibold text-slate-900 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <input
                            type="text"
                            value={block.params.description ?? ''}
                            onChange={(e) => onUpdateParam(block.id, 'description', e.target.value)}
                            placeholder="Short description (optional)"
                            aria-label="Phase description"
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          />
                          <div className="flex items-center gap-1.5 pt-0.5">
                            {['#2563EB', '#4F46E5', '#0D9488', '#059669', '#D97706', '#E11D48', '#475569'].map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => onUpdateParam(block.id, 'color', hex)}
                                aria-label={`Set phase color ${hex}`}
                                className={`h-3.5 w-3.5 rounded-full transition-transform ${
                                  accentColor === hex ? 'scale-125 ring-2 ring-slate-400 ring-offset-1 dark:ring-offset-slate-800' : 'opacity-75 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </div>
                      ) : (
                        phaseNote && (
                          <p className="line-clamp-2 text-[11.5px] leading-snug text-slate-500 dark:text-slate-400">
                            {phaseNote}
                          </p>
                        )
                      )}

                      {phaseChildren.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 px-2.5 py-2 text-center text-[11px] text-slate-400 dark:border-slate-700">
                          Drop blocks here or open phase
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {phaseChildren.slice(0, 3).map((child) => {
                            const cdef = defMap[child.defId];
                            const cmeta = CATEGORY_META[cdef?.category ?? 'utilities'];
                            return (
                              <div
                                key={child.id}
                                className="flex items-center gap-2 rounded-md bg-slate-50 px-2 py-1 text-[11px] text-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                              >
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: cmeta.accentHex }}
                                />
                                <span className="truncate font-medium">
                                  {child.defId === 'flow_phase'
                                    ? child.params.title || 'Sub-Phase'
                                    : cdef?.label ?? child.defId}
                                </span>
                                <span className="ml-auto truncate font-mono text-[10px] text-slate-400">
                                  {child.params.name || child.params.target || child.params.title || ''}
                                </span>
                              </div>
                            );
                          })}
                          {phaseChildren.length > 3 && (
                            <p className="pl-2 text-[10.5px] text-slate-400">
                              +{phaseChildren.length - 3} more inside
                            </p>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnterScope(block.id);
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-[11.5px] font-semibold text-slate-800 transition-colors hover:border-[#2563EB] hover:bg-blue-50 hover:text-[#2563EB] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-blue-500 dark:hover:bg-blue-950/40 dark:hover:text-blue-300"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Open Phase
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            const widthClass = isCollapsed
              ? 'w-[216px]'
              : isContainer
                ? 'w-[336px]'
                : 'w-[248px]';

            return (
              <div
                key={block.id}
                ref={(el) => {
                  if (el) nodeElsRef.current.set(block.id, el);
                  else nodeElsRef.current.delete(block.id);
                }}
                style={{ left: pos.x, top: pos.y }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBlock(block.id);
                }}
                onMouseEnter={() => onHoverBlock(block.id)}
                onMouseLeave={() => onHoverBlock(null)}
                className={`absolute rounded-xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)] transition-shadow dark:bg-slate-900 ${borderClass} ${widthClass} ${
                  openMenuId === block.id || focusedParam?.blockId === block.id
                    ? 'z-50'
                    : dragPreview?.key === block.id
                      ? 'z-30 shadow-xl'
                      : isSelected
                        ? 'z-20'
                        : 'z-10'
                } ${block.disabled ? 'opacity-55' : ''}`}
              >
                {/* Left Input Port */}
                <span className="pointer-events-none absolute -left-1.5 top-7 h-3 w-3 rounded-full border-2 border-white bg-slate-300 dark:border-slate-900 dark:bg-slate-600" />
                {/* Right Output Port */}
                <span
                  className="pointer-events-none absolute -right-1.5 top-7 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900"
                  style={{ backgroundColor: isErrorBlock || hasNestedError ? '#DC2626' : accentColor }}
                />

                {/* Clean, Calm Node Header (Drag handle!) */}
                <div
                  onPointerDown={(e) => startNodeDrag(e, block.id, pos.x, pos.y)}
                  className={`flex cursor-grab select-none items-center justify-between gap-1.5 px-2.5 py-2 active:cursor-grabbing ${
                    isCollapsed
                      ? 'rounded-xl'
                      : 'rounded-t-[11px] border-b border-slate-100 dark:border-slate-800'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCollapse(block.id);
                      }}
                      title={isCollapsed ? 'Expand node' : 'Collapse node'}
                      aria-label={isCollapsed ? 'Expand node' : 'Collapse node'}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: block.breakpoint ? '#DC2626' : accentColor }}
                      title={block.breakpoint ? 'Breakpoint active' : meta.label}
                    />

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-semibold leading-tight text-slate-900 dark:text-slate-100">
                          {def ? def.label : block.defId}
                        </span>
                      </div>
                      <div className="truncate text-[10.5px] text-slate-500 tabular-nums dark:text-slate-400">
                        {String(idx + 1).padStart(2, '0')} ·{' '}
                        {isCollapsed
                          ? summarizeBlock(block, def)
                          : range && !block.disabled
                            ? `Line ${range.start}${range.end > range.start ? `–${range.end}` : ''}`
                            : meta.label}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {isDrillableScope && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnterScope(block.id);
                        }}
                        title="Open inside full canvas"
                        className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-[#2563EB] hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                      >
                        Open
                      </button>
                    )}
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId((cur) => (cur === block.id ? null : block.id));
                      }}
                      aria-label="Node actions"
                      title="Node actions"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {renderNodeMenu(block)}

                {/* Inline Error Alert (always visible even when collapsed) */}
                {isErrorBlock && debugError && (
                  <div className="flex items-start gap-1.5 border-t border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {debugError.type}: {debugError.message}
                      </p>
                      <p className="mt-0.5 text-rose-700 dark:text-rose-300">{debugError.hint}</p>
                    </div>
                  </div>
                )}

                {/* Expanded Node Body */}
                {!isCollapsed && def && (
                  <>
                    {renderParamFields(block, def)}

                    {isContainer && (
                      <div className="space-y-2.5 border-t border-slate-100 px-3 py-2.5 dark:border-slate-800">
                        <div>
                          <div className="mb-1 flex items-center justify-between">
                            <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                              {block.defId === 'if_block'
                                ? 'Then'
                                : block.defId === 'try_except'
                                  ? 'Try'
                                  : 'Steps inside'}
                            </span>
                            {block.defId === 'if_block' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAddElif(block.id);
                                }}
                                className="flex items-center gap-0.5 text-[10.5px] font-medium text-[#2563EB] hover:underline"
                              >
                                <Plus className="h-3 w-3" />
                                elif
                              </button>
                            )}
                          </div>
                          {renderSubList(block.body ?? [], block.id, 'body')}
                        </div>

                        {block.elifBranches?.map((br) => (
                          <div key={br.id}>
                            <div className="mb-1 flex items-center justify-between gap-2">
                              <input
                                type="text"
                                value={br.condition}
                                onChange={(e) => onUpdateElifCondition(block.id, br.id, e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                placeholder="elif condition"
                                className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-900 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveElif(block.id, br.id);
                                }}
                                className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                                title="Remove elif"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                            {renderSubList(br.body, block.id, 'elif', br.id)}
                          </div>
                        ))}

                        {def.hasElse && (
                          <div>
                            <span className="mb-1 block text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                              Else
                            </span>
                            {renderSubList(block.elseBody ?? [], block.id, 'elseBody')}
                          </div>
                        )}

                        {def.hasExcept && (
                          <div>
                            <span className="mb-1 block text-[10.5px] font-semibold text-rose-600 dark:text-rose-400">
                              Except
                            </span>
                            {renderSubList(block.exceptBody ?? [], block.id, 'exceptBody')}
                          </div>
                        )}

                        {def.hasFinally && (
                          <div>
                            <span className="mb-1 block text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                              Finally
                            </span>
                            {renderSubList(block.finallyBody ?? [], block.id, 'finallyBody')}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}

          {/* Empty state guidance card right between Start and End */}
          {blocks.length === 0 && (
            <div
              style={{ left: 260, top: 88 }}
              onClick={(e) => e.stopPropagation()}
              className="absolute w-[290px] rounded-2xl border border-dashed border-slate-300 bg-white/95 p-5 text-center dark:border-slate-700 dark:bg-slate-900/90"
            >
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Drag a node anywhere here
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Drop Python, Pandas, or NumPy nodes onto the canvas, or load a starter pipeline.
              </p>
              <button
                type="button"
                onClick={onOpenTemplates}
                className="mt-3 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Browse Templates
              </button>
            </div>
          )}

          {/* End / Output Node (freely movable) */}
          <div
            ref={(el) => {
              if (el) nodeElsRef.current.set(END_KEY, el);
              else nodeElsRef.current.delete(END_KEY);
            }}
            style={{ left: resolvedEndPos.x, top: resolvedEndPos.y }}
            onPointerDown={(e) => startNodeDrag(e, END_KEY, resolvedEndPos.x, resolvedEndPos.y)}
            onClick={(e) => e.stopPropagation()}
            className="absolute w-[164px] cursor-grab select-none rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.06)] active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900"
          >
            <span className="pointer-events-none absolute -left-1.5 top-7 h-3 w-3 rounded-full border-2 border-white bg-slate-400 dark:border-slate-900" />
            <div className="flex items-center gap-2 rounded-t-[11px] border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
              <Flag className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
              <div>
                <div className="text-[12.5px] font-semibold leading-none text-slate-900 dark:text-slate-100">
                  Output
                </div>
                <div className="mt-1 text-[10.5px] text-slate-500 tabular-nums dark:text-slate-400">
                  {generatedLineCount} lines
                </div>
              </div>
            </div>
            <div className="p-2">
              <button
                type="button"
                onClick={onRun}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                <Play className="h-3 w-3 fill-current" />
                Run Flow
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Floating Next-Step Prediction Bar */}
      {showPredictions && onAcceptPrediction && nextPredictions.length > 0 && (
        <div
          className="pointer-events-auto absolute bottom-[60px] left-4 flex max-w-[calc(100%-2rem)] items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/95"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Sparkles className="h-3 w-3 text-[#2563EB] dark:text-blue-400" />
            Next
          </span>
          {nextPredictions.slice(0, 3).map((pred) => (
            <button
              key={pred.id}
              type="button"
              title={pred.reason}
              onClick={() => onAcceptPrediction(pred)}
              className="flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-[#2563EB]/50 hover:bg-blue-50 hover:text-[#2563EB] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-blue-500/60 dark:hover:bg-blue-950/40 dark:hover:text-blue-300 whitespace-nowrap"
            >
              <Plus className="h-3 w-3 opacity-70" />
              {pred.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowPredictions(false)}
            title="Hide next step suggestions"
            aria-label="Hide next step suggestions"
            className="ml-0.5 shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Floating Canvas Toolbar (Clean, calm, zero-slop controls) */}
      <div
        className="pointer-events-auto absolute bottom-4 left-4 flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/95"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
          aria-label="Zoom out"
          title="Zoom out"
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="w-10 text-center font-mono text-[11px] font-medium tabular-nums text-slate-700 dark:text-slate-200">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
          aria-label="Zoom in"
          title="Zoom in"
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(0.95);
            setPan({ x: 0, y: 0 });
          }}
          aria-label="Reset view"
          title="Reset pan and zoom"
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={() => setSnapToGrid((v) => !v)}
          title={snapToGrid ? 'Snap to grid: On' : 'Snap to grid: Off'}
          aria-label="Toggle snap to grid"
          className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
            snapToGrid
              ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
              : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
          }`}
        >
          <Grid3X3 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Snap</span>
        </button>

        <button
          type="button"
          onClick={handleAutoArrange}
          title="Auto-arrange pipeline nodes horizontally"
          className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Arrange</span>
        </button>

        <button
          type="button"
          onClick={() => onSetAllCollapsed(!allCollapsed)}
          title={allCollapsed ? 'Expand all blocks' : 'Collapse all blocks'}
          className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          {allCollapsed ? (
            <>
              <ChevronsUpDown className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Expand All</span>
            </>
          ) : (
            <>
              <ChevronsDownUp className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Collapse All</span>
            </>
          )}
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={onAddPhase}
          title="Add a new empty Phase to organize blocks"
          className="flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Phase
        </button>
        {!showPredictions && onAcceptPrediction && (
          <button
            type="button"
            onClick={() => setShowPredictions(true)}
            title="Show next step suggestions"
            aria-label="Show next step suggestions"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Subtle hint while dragging from palette */}
      {isDraggingAny && (
        <div className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 rounded-lg border border-blue-200 bg-blue-50/95 px-3 py-1.5 text-xs font-medium text-blue-800 shadow-sm dark:border-blue-800 dark:bg-blue-950/90 dark:text-blue-200">
          Drop anywhere on the canvas to place this node
        </div>
      )}
    </section>
  );
};
