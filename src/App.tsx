/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bug, FileCode2, WifiOff } from 'lucide-react';
import { BlockCanvas, type ScopeBreadcrumb } from './components/BlockCanvas';
import { BlockPalette } from './components/BlockPalette';
import { CodePreview } from './components/CodePreview';
import { DebuggerPanel, type DebugPanelTab } from './components/DebuggerPanel';
import { ExportModal } from './components/ExportModal';
import {
  ImportPythonScriptModal,
  type ImportPythonPayload,
} from './components/ImportPythonScriptModal';
import { LibraryImporterModal } from './components/LibraryImporterModal';
import { NewProjectModal } from './components/NewProjectModal';
import { ReusableTemplatesModal } from './components/ReusableTemplatesModal';
import { SaveTemplateModal } from './components/SaveTemplateModal';
import { TemplatesModal } from './components/TemplatesModal';
import { TopBar } from './components/TopBar';
import { buildAllBlockDefs, generatePythonCode } from './core/codeGenerator';
import {
  collectInferredVariables,
  smartPopulateParams,
  validatePipeline,
  type CodeIssueQuickFix,
} from './core/codeValidator';
import {
  downloadTextFile,
  parsePyFlowProject,
  serializePyFlowProject,
  slugifyFilename,
} from './core/exporters';
import {
  createBlankReusableTemplate,
  createTemplateFromBlock,
  downloadTemplateFile,
  instantiateTemplate,
  loadSavedTemplates,
  persistSavedTemplates,
} from './core/reusableTemplates';
import { createReusableTemplateFromScript } from './core/pythonToBlocks';
import { createPhasedEtlTemplate } from './core/templates';
import {
  cloneBlockSubtree,
  collectDeclaredVariables,
  createBlockInstance,
  createId,
  findAncestorChain,
  findBlockById,
  findBreakpointLines,
  insertBlockAtTarget,
  moveBlockToTarget,
  removeBlockById,
  updateBlockById,
} from './core/treeUtils';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { buildBeginnerErrorHint, pyRuntime } from './runtime/pyRuntimeClient';
import type {
  BlockDef,
  BlockInstance,
  DebugError,
  DebugLogEntry,
  DropSlotTarget,
  LibraryRecord,
  PaletteDragPayload,
  PyFlowProject,
  ReusableTemplate,
  RuntimeStatus,
  TraceFrame,
} from './types/pyflow';

const STORAGE_KEY = 'pyflow_active_project_v1';
const THEME_KEY = 'pyflow_theme_v1';

function loadInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage error
  }
  return 'light'; // Confirmed default: Light mode with dark toggle
}

function loadInitialProject(): PyFlowProject {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return parsePyFlowProject(raw);
    }
  } catch {
    // Ignore invalid draft and load starter template
  }
  return createPhasedEtlTemplate();
}

function moveSibling(blocks: BlockInstance[], targetId: string, dir: 'up' | 'down'): BlockInstance[] {
  const idx = blocks.findIndex((b) => b.id === targetId);
  if (idx !== -1) {
    const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= blocks.length) return blocks;
    const copy = [...blocks];
    [copy[idx], copy[swapIdx]] = [copy[swapIdx], copy[idx]];
    return copy;
  }

  let changed = false;
  const next = blocks.map((b) => {
    const updated = { ...b };
    if (b.body) {
      const r = moveSibling(b.body, targetId, dir);
      if (r !== b.body) {
        updated.body = r;
        changed = true;
      }
    }
    if (b.elseBody) {
      const r = moveSibling(b.elseBody, targetId, dir);
      if (r !== b.elseBody) {
        updated.elseBody = r;
        changed = true;
      }
    }
    if (b.exceptBody) {
      const r = moveSibling(b.exceptBody, targetId, dir);
      if (r !== b.exceptBody) {
        updated.exceptBody = r;
        changed = true;
      }
    }
    if (b.finallyBody) {
      const r = moveSibling(b.finallyBody, targetId, dir);
      if (r !== b.finallyBody) {
        updated.finallyBody = r;
        changed = true;
      }
    }
    if (b.elifBranches) {
      const newBranches = b.elifBranches.map((br) => {
        const r = moveSibling(br.body, targetId, dir);
        if (r !== br.body) {
          changed = true;
          return { ...br, body: r };
        }
        return br;
      });
      if (changed) updated.elifBranches = newBranches;
    }
    return changed ? updated : b;
  });
  return changed ? next : blocks;
}

function duplicateInPlace(blocks: BlockInstance[], targetId: string): BlockInstance[] {
  const idx = blocks.findIndex((b) => b.id === targetId);
  if (idx !== -1) {
    const copy = [...blocks];
    copy.splice(idx + 1, 0, cloneBlockSubtree(blocks[idx]));
    return copy;
  }
  return blocks.map((b) => ({
    ...b,
    body: b.body ? duplicateInPlace(b.body, targetId) : b.body,
    elseBody: b.elseBody ? duplicateInPlace(b.elseBody, targetId) : b.elseBody,
    exceptBody: b.exceptBody ? duplicateInPlace(b.exceptBody, targetId) : b.exceptBody,
    finallyBody: b.finallyBody ? duplicateInPlace(b.finallyBody, targetId) : b.finallyBody,
    elifBranches: b.elifBranches?.map((br) => ({
      ...br,
      body: duplicateInPlace(br.body, targetId),
    })),
  }));
}

function setAllCollapsedRecursive(blocks: BlockInstance[], collapsed: boolean): BlockInstance[] {
  return blocks.map((b) => ({
    ...b,
    collapsed,
    body: b.body ? setAllCollapsedRecursive(b.body, collapsed) : b.body,
    elseBody: b.elseBody ? setAllCollapsedRecursive(b.elseBody, collapsed) : b.elseBody,
    exceptBody: b.exceptBody ? setAllCollapsedRecursive(b.exceptBody, collapsed) : b.exceptBody,
    finallyBody: b.finallyBody ? setAllCollapsedRecursive(b.finallyBody, collapsed) : b.finallyBody,
    elifBranches: b.elifBranches?.map((br) => ({
      ...br,
      body: setAllCollapsedRecursive(br.body, collapsed),
    })),
  }));
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [theme, setTheme] = useState<'light' | 'dark'>(loadInitialTheme);
  const [project, setProject] = useState<PyFlowProject>(loadInitialProject);
  const [undoStack, setUndoStack] = useState<BlockInstance[][]>([]);
  const [redoStack, setRedoStack] = useState<BlockInstance[][]>([]);
  const projectRef = useRef<PyFlowProject>(project);
  const undoStackRef = useRef<BlockInstance[][]>(undoStack);
  const redoStackRef = useRef<BlockInstance[][]>(redoStack);
  projectRef.current = project;
  undoStackRef.current = undoStack;
  redoStackRef.current = redoStack;

  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null);
  const [isDraggingAny, setIsDraggingAny] = useState(false);

  // Drill-down scope (null = top-level Pipeline overview; string = Phase / Function id)
  const [activeScopeId, setActiveScopeId] = useState<string | null>(null);

  // Local reusable templates & functions (.pyflowtpl)
  const [savedTemplates, setSavedTemplates] = useState<ReusableTemplate[]>(loadSavedTemplates);
  const [saveTemplateBlockId, setSaveTemplateBlockId] = useState<string | null>(null);

  // Modals
  const [showNewProject, setShowNewProject] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showLibraries, setShowLibraries] = useState(false);
  const [showReusableTemplates, setShowReusableTemplates] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [importPyMode, setImportPyMode] = useState<'project' | 'template' | null>(null);

  // Mobile segmented tabs
  const [mobileView, setMobileView] = useState<'palette' | 'canvas' | 'code' | 'debug'>('canvas');

  // Desktop collapsible panels & split sizes
  const [codeOpen, setCodeOpen] = useState(true);
  const [debugOpen, setDebugOpen] = useState(true);
  const [rightPaneWidth, setRightPaneWidth] = useState(440);
  const [debugHeightPct, setDebugHeightPct] = useState(42);
  const rightColRef = useRef<HTMLDivElement | null>(null);

  // Debugger & runtime state
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>('idle');
  const [runtimeMessage, setRuntimeMessage] = useState('Ready');
  const [debugTab, setDebugTab] = useState<DebugPanelTab>('console');
  const [logs, setLogs] = useState<DebugLogEntry[]>([]);
  const [debugError, setDebugError] = useState<DebugError | null>(null);
  const [traceFrames, setTraceFrames] = useState<TraceFrame[]>([]);
  const [traceIndex, setTraceIndex] = useState<number>(-1);
  const [finalLocals, setFinalLocals] = useState<Record<string, string>>({});

  // Toast
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const openFileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ text, kind });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 2800);
  }, []);

  // Apply theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  // Persist project draft locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, serializePyFlowProject(project));
    } catch {
      // Ignore quota errors
    }
  }, [project]);

  // Persist local reusable templates library
  useEffect(() => {
    persistSavedTemplates(savedTemplates);
  }, [savedTemplates]);

  const defMap = useMemo(() => buildAllBlockDefs(project.libraries), [project.libraries]);

  const generated = useMemo(
    () => generatePythonCode(project.blocks, project.libraries, project.meta.title),
    [project.blocks, project.libraries, project.meta.title]
  );

  const variables = useMemo(
    () => collectDeclaredVariables(project.blocks, project.variables),
    [project.blocks, project.variables]
  );

  const inferredVariables = useMemo(
    () => collectInferredVariables(project.blocks, project.variables),
    [project.blocks, project.variables]
  );

  const codeIssues = useMemo(
    () => validatePipeline(project.blocks, generated, project.files, defMap),
    [project.blocks, generated, project.files, defMap]
  );

  const warningBlockIds = useMemo(() => {
    const set = new Set<string>();
    for (const issue of codeIssues) {
      if ((issue.severity === 'error' || issue.severity === 'warning') && issue.blockId) {
        set.add(issue.blockId);
        const chain = findAncestorChain(project.blocks, issue.blockId);
        for (const anc of chain) set.add(anc.id);
      }
    }
    return set;
  }, [codeIssues, project.blocks]);

  const breakpointLines = useMemo(
    () => findBreakpointLines(project.blocks, generated.blockLineRanges),
    [project.blocks, generated.blockLineRanges]
  );

  const findBlockIdForLine = useCallback(
    (line: number | null): string | null => {
      if (!line) return null;
      const entry = generated.lines.find((l) => l.line === line);
      if (entry?.blockId) return entry.blockId;
      for (const [id, range] of Object.entries(generated.blockLineRanges)) {
        if (line >= range.start && line <= range.end) return id;
      }
      return null;
    },
    [generated]
  );

  const activeTraceFrame =
    traceFrames.length > 0 && traceIndex >= 0 ? traceFrames[traceIndex] : null;
  const activeDebugLine = activeTraceFrame?.line ?? null;
  const activeDebugBlockId = activeTraceFrame?.blockId ?? null;

  const commitBlocks = useCallback((updater: (prev: BlockInstance[]) => BlockInstance[]) => {
    const prev = projectRef.current;
    const nextBlocks = updater(prev.blocks);
    if (nextBlocks === prev.blocks) return;
    setUndoStack((u) => [...u.slice(-39), prev.blocks]);
    setRedoStack([]);
    setProject((curr) => ({
      ...curr,
      meta: { ...curr.meta, updatedAt: new Date().toISOString() },
      blocks: nextBlocks,
    }));
  }, []);

  const handleUndo = useCallback(() => {
    const prevUndo = undoStackRef.current;
    if (prevUndo.length === 0) return;
    const previous = prevUndo[prevUndo.length - 1];
    const currentBlocks = projectRef.current.blocks;
    setUndoStack(prevUndo.slice(0, -1));
    setRedoStack((r) => [...r.slice(-39), currentBlocks]);
    setProject((proj) => ({ ...proj, blocks: previous }));
  }, []);

  const handleRedo = useCallback(() => {
    const prevRedo = redoStackRef.current;
    if (prevRedo.length === 0) return;
    const restored = prevRedo[prevRedo.length - 1];
    const currentBlocks = projectRef.current.blocks;
    setRedoStack(prevRedo.slice(0, -1));
    setUndoStack((u) => [...u.slice(-39), currentBlocks]);
    setProject((proj) => ({ ...proj, blocks: restored }));
  }, []);

  // Keyboard shortcuts for Undo / Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (isEditing) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedBlockId &&
        !showNewProject &&
        !showTemplates &&
        !showLibraries &&
        !showReusableTemplates &&
        !showExport &&
        !importPyMode &&
        !saveTemplateBlockId
      ) {
        e.preventDefault();
        commitBlocks((prev) => removeBlockById(prev, selectedBlockId).blocks);
        setSelectedBlockId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    selectedBlockId,
    commitBlocks,
    showNewProject,
    showTemplates,
    showLibraries,
    showReusableTemplates,
    showExport,
    importPyMode,
    saveTemplateBlockId,
  ]);

  // Append stdout/stderr log helper
  const appendLog = useCallback((stream: DebugLogEntry['stream'], text: string) => {
    setLogs((prev) => [
      ...prev,
      {
        id: createId('log'),
        stream,
        text,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
  }, []);

  // Run script inside Pyodide WebAssembly Worker
  const handleRun = useCallback(async () => {
    setDebugError(null);
    setTraceFrames([]);
    setTraceIndex(-1);
    setFinalLocals({});
    setLogs([]);
    setDebugTab('console');
    setDebugOpen(true);
    setMobileView((v) => (v === 'canvas' || v === 'palette' ? 'debug' : v));
    setRuntimeStatus(pyRuntime.isReady ? 'running' : 'loading');
    setRuntimeMessage(pyRuntime.isReady ? 'Running...' : 'Loading Python WASM...');

    pyRuntime.setListeners({
      onStatus: (phase, message) => {
        setRuntimeStatus(phase === 'loading' ? 'loading' : 'running');
        setRuntimeMessage(message);
        if (phase === 'loading') {
          appendLog('system', message);
        }
      },
      onStdout: (text) => appendLog('stdout', text),
      onStderr: (text) => appendLog('stderr', text),
    });

    try {
      const startedAt = performance.now();
      const result = await pyRuntime.runScript(
        generated.code,
        project.files,
        project.stdinText,
        true
      );
      const elapsedMs = Math.round(performance.now() - startedAt);

      // Sync created/updated virtual files back to state
      if (result.files.length > 0) {
        setProject((prev) => {
          const map = new Map(prev.files.map((f) => [f.name, f]));
          const ts = new Date().toISOString();
          for (const outFile of result.files) {
            const existing = map.get(outFile.name);
            map.set(outFile.name, {
              id: existing?.id ?? createId('file'),
              name: outFile.name,
              content: outFile.content,
              updatedAt: ts,
            });
          }
          return { ...prev, files: Array.from(map.values()) };
        });
      }

      const mappedTrace: TraceFrame[] = result.trace.map((frame) => ({
        ...frame,
        blockId: findBlockIdForLine(frame.line),
      }));
      setTraceFrames(mappedTrace);
      setFinalLocals(result.finalLocals);

      if (result.ok) {
        setRuntimeStatus('completed');
        setRuntimeMessage(`Finished in ${elapsedMs}ms`);
        appendLog('system', `Execution completed in ${elapsedMs}ms.`);
        if (breakpointLines.length > 0 && mappedTrace.length > 0) {
          const bpSet = new Set(breakpointLines);
          const firstBp = mappedTrace.findIndex((f) => bpSet.has(f.line));
          if (firstBp !== -1) {
            setTraceIndex(firstBp);
            setDebugTab('debugger');
          }
        }
      } else if (result.error) {
        const blockId = findBlockIdForLine(result.error.line);
        const errObj: DebugError = {
          type: result.error.type,
          message: result.error.message,
          line: result.error.line,
          column: result.error.column,
          blockId,
          traceback: result.error.traceback,
          hint: buildBeginnerErrorHint(result.error.type, result.error.message),
        };
        setDebugError(errObj);
        setRuntimeStatus('error');
        setRuntimeMessage(`${errObj.type}${errObj.line ? ` · L${errObj.line}` : ''}`);
        if (blockId) setSelectedBlockId(blockId);
        if (mappedTrace.length > 0) setTraceIndex(mappedTrace.length - 1);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('stopped by user')) {
        setRuntimeStatus('stopped');
        setRuntimeMessage('Stopped');
        appendLog('system', 'Execution stopped.');
      } else {
        setRuntimeStatus('error');
        setRuntimeMessage('Runtime error');
        setDebugError({
          type: 'RuntimeError',
          message: msg,
          line: null,
          column: null,
          blockId: null,
          traceback: msg,
          hint: buildBeginnerErrorHint('RuntimeError', msg),
        });
      }
    }
  }, [generated.code, project.files, project.stdinText, findBlockIdForLine, appendLog, breakpointLines]);

  const handleStop = useCallback(() => {
    pyRuntime.terminate();
    setRuntimeStatus('stopped');
    setRuntimeMessage('Stopped');
  }, []);

  // Block operations (scope-aware so drill-down into Phases/Functions works seamlessly)
  const handleQuickAdd = useCallback(
    (def: BlockDef, paramOverrides?: Record<string, string>) => {
      const smartParams = smartPopulateParams(def, inferredVariables, paramOverrides);
      const inst = createBlockInstance(def, smartParams);
      if (activeScopeId && findBlockById(projectRef.current.blocks, activeScopeId)) {
        commitBlocks((prev) =>
          updateBlockById(prev, activeScopeId, (container) => ({
            ...container,
            body: [...(container.body ?? []), inst],
          }))
        );
      } else {
        commitBlocks((prev) => [...prev, inst]);
      }
      setSelectedBlockId(inst.id);
      setMobileView('canvas');
    },
    [commitBlocks, activeScopeId, inferredVariables]
  );

  const handleJumpToBlock = useCallback((blockId: string | null) => {
    if (!blockId) return;
    const chain = findAncestorChain(projectRef.current.blocks, blockId);
    if (chain.length > 1) {
      // Drill into nearest drillable ancestor (phase/function/class) so the block is visible
      const drillable = [...chain]
        .slice(0, -1)
        .reverse()
        .find(
          (b) =>
            b.defId === 'flow_phase' ||
            b.defId === 'func_def' ||
            b.defId === 'async_func_def' ||
            b.defId === 'class_def'
        );
      setActiveScopeId(drillable ? drillable.id : null);
    } else {
      setActiveScopeId(null);
    }
    setSelectedBlockId(blockId);
    setMobileView('canvas');
  }, []);

  const handleApplyQuickFix = useCallback(
    (fix: CodeIssueQuickFix) => {
      if (fix.kind === 'replace_param' && fix.blockId && fix.paramKey !== undefined && fix.newValue !== undefined) {
        commitBlocks((prev) =>
          updateBlockById(prev, fix.blockId!, (b) => ({
            ...b,
            params: { ...b.params, [fix.paramKey!]: fix.newValue! },
          }))
        );
        handleJumpToBlock(fix.blockId);
        showToast(`Applied fix: ${fix.label}`);
      } else if (fix.kind === 'add_block' && fix.addDefId) {
        const def = defMap[fix.addDefId];
        if (def) {
          handleQuickAdd(def, fix.addParams);
          showToast(`Added ${def.label}`);
        }
      }
    },
    [commitBlocks, defMap, handleJumpToBlock, handleQuickAdd, showToast]
  );

  const handleAddPhase = useCallback(() => {
    const phaseDef = defMap['flow_phase'];
    if (!phaseDef) return;
    const containerBlocks = activeScopeId
      ? findBlockById(projectRef.current.blocks, activeScopeId)?.body ?? []
      : projectRef.current.blocks;
    const existingPhases = containerBlocks.filter((b) => b.defId === 'flow_phase').length;
    const colors = ['#2563EB', '#4F46E5', '#0D9488', '#059669', '#D97706', '#E11D48', '#475569'];
    const inst = createBlockInstance(phaseDef, {
      title: `Phase ${existingPhases + 1}`,
      description: 'Add variables, functions, or steps inside.',
      color: colors[existingPhases % colors.length],
    });
    if (activeScopeId && findBlockById(projectRef.current.blocks, activeScopeId)) {
      commitBlocks((prev) =>
        updateBlockById(prev, activeScopeId, (container) => ({
          ...container,
          body: [...(container.body ?? []), inst],
        }))
      );
    } else {
      commitBlocks((prev) => [...prev, inst]);
    }
    setSelectedBlockId(inst.id);
    showToast(`Added "${inst.params.title}"`);
  }, [defMap, activeScopeId, commitBlocks, showToast]);

  const handleInsertTemplate = useCallback(
    (tpl: ReusableTemplate, target?: DropSlotTarget, position?: { x: number; y: number }) => {
      const inst = instantiateTemplate(tpl);
      if (position) inst.position = position;
      if (target) {
        commitBlocks((prev) => insertBlockAtTarget(prev, inst, target));
      } else if (activeScopeId && findBlockById(projectRef.current.blocks, activeScopeId)) {
        commitBlocks((prev) =>
          updateBlockById(prev, activeScopeId, (container) => ({
            ...container,
            body: [...(container.body ?? []), inst],
          }))
        );
      } else {
        commitBlocks((prev) => [...prev, inst]);
      }
      setSelectedBlockId(inst.id);
      setMobileView('canvas');
      showToast(`Inserted "${tpl.name}"`);
    },
    [commitBlocks, activeScopeId, showToast]
  );

  const handleDropBlock = useCallback(
    (payload: PaletteDragPayload, target: DropSlotTarget, position?: { x: number; y: number }) => {
      if (payload.source === 'palette') {
        const def = defMap[payload.defId];
        if (!def) return;
        const smartParams = smartPopulateParams(def, inferredVariables);
        const inst = createBlockInstance(def, smartParams);
        if (position) inst.position = position;
        commitBlocks((prev) => insertBlockAtTarget(prev, inst, target));
        setSelectedBlockId(inst.id);
      } else if (payload.source === 'template') {
        const tpl = savedTemplates.find((t) => t.id === payload.templateId);
        if (!tpl) return;
        handleInsertTemplate(tpl, target, position);
      } else {
        commitBlocks((prev) => moveBlockToTarget(prev, payload.blockId, target));
      }
    },
    [defMap, inferredVariables, savedTemplates, commitBlocks, handleInsertTemplate]
  );

  const handleMovePosition = useCallback((blockId: string, position: { x: number; y: number }) => {
    setProject((prev) => ({
      ...prev,
      meta: { ...prev.meta, updatedAt: new Date().toISOString() },
      blocks: updateBlockById(prev.blocks, blockId, (b) => ({
        ...b,
        position,
      })),
    }));
  }, []);

  const handleAutoLayout = useCallback(
    (positions: Record<string, { x: number; y: number }>) => {
      commitBlocks((prev) => {
        if (activeScopeId && findBlockById(prev, activeScopeId)) {
          return updateBlockById(prev, activeScopeId, (container) => ({
            ...container,
            body: (container.body ?? []).map((b) =>
              positions[b.id] ? { ...b, position: positions[b.id] } : b
            ),
          }));
        }
        return prev.map((b) => (positions[b.id] ? { ...b, position: positions[b.id] } : b));
      });
    },
    [commitBlocks, activeScopeId]
  );

  const handleToggleCollapse = useCallback((blockId: string) => {
    setProject((prev) => ({
      ...prev,
      blocks: updateBlockById(prev.blocks, blockId, (b) => ({
        ...b,
        collapsed: !b.collapsed,
      })),
    }));
  }, []);

  const handleSetAllCollapsed = useCallback((collapsed: boolean) => {
    setProject((prev) => ({
      ...prev,
      blocks: setAllCollapsedRecursive(prev.blocks, collapsed),
    }));
  }, []);

  // Reusable templates CRUD
  const handleSaveTemplateFromModal = useCallback(
    (meta: { name: string; description: string; tags: string[]; downloadFile: boolean }) => {
      if (!saveTemplateBlockId) return;
      const source = findBlockById(projectRef.current.blocks, saveTemplateBlockId);
      if (!source) return;
      const created = createTemplateFromBlock(source, meta);
      setSavedTemplates((prev) => [created, ...prev]);
      if (meta.downloadFile) {
        downloadTemplateFile(created);
        showToast(`Saved "${created.name}" & downloaded .pyflowtpl`);
      } else {
        showToast(`Saved "${created.name}" to local library`);
      }
    },
    [saveTemplateBlockId, showToast]
  );

  const handleAddTemplates = useCallback((tpls: ReusableTemplate[]) => {
    setSavedTemplates((prev) => [...tpls, ...prev]);
  }, []);

  const handleCreateBlankTemplate = useCallback(
    (kind: 'phase' | 'function') => {
      const tpl = createBlankReusableTemplate(kind);
      setSavedTemplates((prev) => [tpl, ...prev]);
      showToast(`Created blank ${kind} template`);
    },
    [showToast]
  );

  const handleUpdateTemplate = useCallback(
    (id: string, patch: Partial<Pick<ReusableTemplate, 'name' | 'description' | 'tags'>>) => {
      setSavedTemplates((prev) =>
        prev.map((t) =>
          t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t
        )
      );
    },
    []
  );

  const handleDeleteTemplate = useCallback(
    (id: string) => {
      setSavedTemplates((prev) => prev.filter((t) => t.id !== id));
      showToast('Removed template from local library');
    },
    [showToast]
  );

  const handleUpdateParam = useCallback(
    (blockId: string, key: string, value: string) => {
      commitBlocks((prev) =>
        updateBlockById(prev, blockId, (b) => ({
          ...b,
          params: { ...b.params, [key]: value },
        }))
      );
    },
    [commitBlocks]
  );

  const handleToggleBreakpoint = useCallback(
    (blockId: string) => {
      setProject((prev) => ({
        ...prev,
        blocks: updateBlockById(prev.blocks, blockId, (b) => ({
          ...b,
          breakpoint: !b.breakpoint,
        })),
      }));
    },
    []
  );

  const handleToggleDisabled = useCallback(
    (blockId: string) => {
      commitBlocks((prev) =>
        updateBlockById(prev, blockId, (b) => ({
          ...b,
          disabled: !b.disabled,
        }))
      );
    },
    [commitBlocks]
  );

  const handleDuplicate = useCallback(
    (blockId: string) => {
      commitBlocks((prev) => duplicateInPlace(prev, blockId));
    },
    [commitBlocks]
  );

  const handleDelete = useCallback(
    (blockId: string) => {
      commitBlocks((prev) => removeBlockById(prev, blockId).blocks);
      if (selectedBlockId === blockId) setSelectedBlockId(null);
      if (debugError?.blockId === blockId) setDebugError(null);
    },
    [commitBlocks, selectedBlockId, debugError]
  );

  const handleMoveStep = useCallback(
    (blockId: string, dir: 'up' | 'down') => {
      commitBlocks((prev) => moveSibling(prev, blockId, dir));
    },
    [commitBlocks]
  );

  const handleAddElif = useCallback(
    (blockId: string) => {
      commitBlocks((prev) =>
        updateBlockById(prev, blockId, (b) => ({
          ...b,
          elifBranches: [
            ...(b.elifBranches ?? []),
            { id: createId('elif'), condition: 'x == 0', body: [] },
          ],
        }))
      );
    },
    [commitBlocks]
  );

  const handleUpdateElifCondition = useCallback(
    (blockId: string, elifId: string, condition: string) => {
      commitBlocks((prev) =>
        updateBlockById(prev, blockId, (b) => ({
          ...b,
          elifBranches: (b.elifBranches ?? []).map((br) =>
            br.id === elifId ? { ...br, condition } : br
          ),
        }))
      );
    },
    [commitBlocks]
  );

  const handleRemoveElif = useCallback(
    (blockId: string, elifId: string) => {
      commitBlocks((prev) =>
        updateBlockById(prev, blockId, (b) => ({
          ...b,
          elifBranches: (b.elifBranches ?? []).filter((br) => br.id !== elifId),
        }))
      );
    },
    [commitBlocks]
  );

  // Library management
  const handleAddLibrary = useCallback(
    (lib: LibraryRecord) => {
      setProject((prev) => ({
        ...prev,
        libraries: [...prev.libraries, lib],
      }));
      showToast(`Added ${lib.blocks.length} blocks from ${lib.name}`);
    },
    [showToast]
  );

  const handleToggleLibrary = useCallback((libId: string) => {
    setProject((prev) => ({
      ...prev,
      libraries: prev.libraries.map((l) =>
        l.id === libId ? { ...l, enabled: !l.enabled } : l
      ),
    }));
  }, []);

  const handleRemoveLibrary = useCallback((libId: string) => {
    setProject((prev) => ({
      ...prev,
      libraries: prev.libraries.filter((l) => l.id !== libId),
    }));
  }, []);

  // Virtual files management
  const handleUpsertFile = useCallback((name: string, content: string) => {
    const clean = name.trim();
    if (!clean) return;
    setProject((prev) => {
      const idx = prev.files.findIndex((f) => f.name === clean);
      const ts = new Date().toISOString();
      if (idx >= 0) {
        const copy = [...prev.files];
        copy[idx] = { ...copy[idx], content, updatedAt: ts };
        return { ...prev, files: copy };
      }
      return {
        ...prev,
        files: [...prev.files, { id: createId('file'), name: clean, content, updatedAt: ts }],
      };
    });
  }, []);

  const handleDeleteFile = useCallback((fileId: string) => {
    setProject((prev) => ({
      ...prev,
      files: prev.files.filter((f) => f.id !== fileId),
    }));
  }, []);

  // .pyflow Save / Import
  const handleSavePyFlow = useCallback(() => {
    const slug = slugifyFilename(project.meta.title);
    const content = serializePyFlowProject(project);
    downloadTextFile(`${slug}.pyflow`, content, 'application/json;charset=utf-8');
    showToast(`Saved ${slug}.pyflow`);
  }, [project, showToast]);

  const handleOpenPyFlowFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const loaded = parsePyFlowProject(text);
        setProject(loaded);
        setUndoStack([]);
        setRedoStack([]);
        setActiveScopeId(null);
        setSelectedBlockId(null);
        setDebugError(null);
        setTraceFrames([]);
        setTraceIndex(-1);
        setFinalLocals({});
        setLogs([]);
        showToast(`Opened "${loaded.meta.title}"`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Failed to open .pyflow file.',
          'err'
        );
      } finally {
        e.target.value = '';
      }
    },
    [showToast]
  );

  const handleImportPythonScript = useCallback(
    (payload: ImportPythonPayload) => {
      const { result, title, description, tags, saveAsTemplate, downloadTemplateFile: dlTpl, mode } = payload;

      // Optionally persist as a reusable .pyflowtpl template (always when mode === 'template')
      if (saveAsTemplate || mode === 'template') {
        const tpl = createReusableTemplateFromScript(result.blocks, {
          name: title,
          description,
          tags,
        });
        setSavedTemplates((prev) => [tpl, ...prev]);
        if (dlTpl) {
          downloadTemplateFile(tpl);
        }
        if (mode === 'template') {
          showToast(
            dlTpl
              ? `Saved "${tpl.name}" & downloaded .pyflowtpl`
              : `Saved "${tpl.name}" to Reusable Templates`
          );
          return;
        }
      }

      if (mode === 'project') {
        const now = new Date().toISOString();
        const nextProject: PyFlowProject = {
          format: 'pyflow',
          version: 1,
          meta: {
            title,
            description,
            author: projectRef.current.meta.author || 'PyFlow User',
            pythonVersion: '3.11+',
            createdAt: now,
            updatedAt: now,
          },
          variables: [],
          libraries: projectRef.current.libraries,
          files: projectRef.current.files,
          blocks: result.blocks,
          stdinText: '',
        };
        setProject(nextProject);
        setUndoStack([]);
        setRedoStack([]);
        setActiveScopeId(null);
        setSelectedBlockId(null);
        setDebugError(null);
        setTraceFrames([]);
        setTraceIndex(-1);
        setFinalLocals({});
        setLogs([]);
        setRuntimeStatus('idle');
        setRuntimeMessage('Ready');
        setMobileView('canvas');
        showToast(
          saveAsTemplate
            ? `Opened "${title}" (${result.stats.totalBlocks} blocks) & saved template`
            : `Opened "${title}" (${result.stats.totalBlocks} blocks)`
        );
      } else {
        // Insert into current canvas scope (wrapped as a Phase if multiple blocks)
        const insertBlocks: BlockInstance[] =
          result.blocks.length === 1
            ? result.blocks
            : [
                {
                  id: createId('blk'),
                  defId: 'flow_phase',
                  params: {
                    title,
                    description,
                    color: '#4F46E5',
                  },
                  body: result.blocks,
                },
              ];
        if (activeScopeId && findBlockById(projectRef.current.blocks, activeScopeId)) {
          commitBlocks((prev) =>
            updateBlockById(prev, activeScopeId, (container) => ({
              ...container,
              body: [...(container.body ?? []), ...insertBlocks],
            }))
          );
        } else {
          commitBlocks((prev) => [...prev, ...insertBlocks]);
        }
        setSelectedBlockId(insertBlocks[0]?.id ?? null);
        setMobileView('canvas');
        showToast(
          saveAsTemplate
            ? `Inserted "${title}" & saved reusable template`
            : `Inserted "${title}" into canvas`
        );
      }
    },
    [activeScopeId, commitBlocks, showToast]
  );

  const handleSelectTemplate = useCallback(
    (nextProject: PyFlowProject) => {
      setProject(nextProject);
      setUndoStack([]);
      setRedoStack([]);
      setActiveScopeId(null);
      setSelectedBlockId(null);
      setDebugError(null);
      setTraceFrames([]);
      setTraceIndex(-1);
      setFinalLocals({});
      setLogs([]);
      setRuntimeStatus('idle');
      setRuntimeMessage('Ready');
      showToast(`Loaded "${nextProject.meta.title}"`);
    },
    [showToast]
  );

  // Horizontal drag resize for right pane
  const startHorizontalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = rightPaneWidth;
    const onMove = (ev: MouseEvent) => {
      const delta = startX - ev.clientX;
      setRightPaneWidth(Math.min(680, Math.max(340, startWidth + delta)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Vertical drag resize between Code Preview and Debugger Panel
  const startVerticalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = rightColRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const relY = ev.clientY - rect.top;
      const pctFromBottom = ((rect.height - relY) / rect.height) * 100;
      setDebugHeightPct(Math.min(72, Math.max(22, pctFromBottom)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const selectedBlockExists = selectedBlockId ? Boolean(findBlockById(project.blocks, selectedBlockId)) : false;

  // Derive visible blocks and breadcrumbs for drill-down Phase / Function scope
  const { visibleBlocks, scopeBreadcrumbs, validScopeId } = useMemo(() => {
    const rootCrumb: ScopeBreadcrumb = { id: null, label: 'Pipeline', kind: 'root' };
    if (!activeScopeId) {
      return { visibleBlocks: project.blocks, scopeBreadcrumbs: [rootCrumb], validScopeId: null };
    }
    const chain = findAncestorChain(project.blocks, activeScopeId);
    if (chain.length === 0) {
      return { visibleBlocks: project.blocks, scopeBreadcrumbs: [rootCrumb], validScopeId: null };
    }
    const target = chain[chain.length - 1];
    const crumbs: ScopeBreadcrumb[] = [
      rootCrumb,
      ...chain.map((blk): ScopeBreadcrumb => {
        if (blk.defId === 'flow_phase') {
          return { id: blk.id, label: blk.params.title?.trim() || 'Phase', kind: 'phase' };
        }
        if (blk.defId === 'func_def' || blk.defId === 'async_func_def') {
          return { id: blk.id, label: `${blk.params.name?.trim() || 'fn'}()`, kind: 'function' };
        }
        return { id: blk.id, label: blk.params.name?.trim() || blk.defId, kind: 'function' };
      }),
    ];
    return {
      visibleBlocks: target.body ?? [],
      scopeBreadcrumbs: crumbs,
      validScopeId: target.id,
    };
  }, [project.blocks, activeScopeId]);

  const errorScopeIds = useMemo(() => {
    const set = new Set<string>();
    if (!debugError?.blockId) return set;
    const chain = findAncestorChain(project.blocks, debugError.blockId);
    for (const blk of chain) {
      if (blk.id !== debugError.blockId) set.add(blk.id);
    }
    return set;
  }, [project.blocks, debugError?.blockId]);

  const saveTemplateTargetBlock = saveTemplateBlockId
    ? findBlockById(project.blocks, saveTemplateBlockId)
    : null;
  const saveTemplateTargetLabel = saveTemplateTargetBlock
    ? defMap[saveTemplateTargetBlock.defId]?.label ?? saveTemplateTargetBlock.defId
    : '';
  const activeScopeLabel = scopeBreadcrumbs[scopeBreadcrumbs.length - 1]?.label ?? 'Pipeline';

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F8FAFC] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F1F5F9]">
      <TopBar
        projectTitle={project.meta.title}
        onChangeTitle={(title) =>
          setProject((prev) => ({
            ...prev,
            meta: { ...prev.meta, title },
          }))
        }
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        runtimeStatus={runtimeStatus}
        onRun={handleRun}
        onStop={handleStop}
        onNewProject={() => setShowNewProject(true)}
        onOpenTemplates={() => setShowTemplates(true)}
        onOpenLibraries={() => setShowLibraries(true)}
        onOpenReusableTemplates={() => setShowReusableTemplates(true)}
        onOpenExport={() => setShowExport(true)}
        onSavePyFlow={handleSavePyFlow}
        onImportPyFlow={() => openFileInputRef.current?.click()}
        onImportPythonScript={() => setImportPyMode('project')}
        codeOpen={codeOpen}
        debugOpen={debugOpen}
        onToggleCode={() => setCodeOpen((v) => !v)}
        onToggleDebug={() => setDebugOpen((v) => !v)}
      />

      {/* Hidden .pyflow file picker */}
      <input
        ref={openFileInputRef}
        type="file"
        accept=".pyflow,.json"
        className="hidden"
        onChange={handleOpenPyFlowFile}
      />

      {/* Mobile View Switcher */}
      <div className="flex shrink-0 border-b border-slate-200 bg-white px-2 py-1 dark:border-slate-800 dark:bg-slate-900 lg:hidden">
        {(
          [
            { id: 'palette', label: 'Blocks' },
            { id: 'canvas', label: 'Canvas' },
            { id: 'code', label: 'Code' },
            { id: 'debug', label: 'Debug' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileView(tab.id)}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
              mobileView === tab.id
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main 3-Pane IDE Workspace */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left: Block Palette */}
        <div
          className={`h-full min-h-0 w-full shrink-0 lg:block lg:w-[272px] ${
            mobileView === 'palette' ? 'block' : 'hidden'
          }`}
        >
          <BlockPalette
            libraries={project.libraries}
            savedTemplates={savedTemplates}
            onQuickAdd={handleQuickAdd}
            onInsertTemplate={(tpl) => handleInsertTemplate(tpl)}
            onStartDrag={() => setIsDraggingAny(true)}
            onEndDrag={() => setIsDraggingAny(false)}
            onOpenLibraryImporter={() => setShowLibraries(true)}
            onOpenReusableTemplates={() => setShowReusableTemplates(true)}
          />
        </div>

        {/* Center: Visual Block Canvas */}
        <div
          className={`h-full min-h-0 min-w-0 flex-1 lg:flex ${
            mobileView === 'canvas' ? 'flex' : 'hidden'
          }`}
        >
          <BlockCanvas
            blocks={visibleBlocks}
            defMap={defMap}
            variables={variables}
            inferredVariables={inferredVariables}
            warningBlockIds={warningBlockIds}
            fileCount={project.files.length}
            generatedLineCount={generated.lines.length}
            selectedBlockId={selectedBlockExists ? selectedBlockId : null}
            hoveredBlockId={hoveredBlockId}
            activeDebugBlockId={activeDebugBlockId}
            debugError={debugError}
            errorScopeIds={errorScopeIds}
            blockLineRanges={generated.blockLineRanges}
            isDraggingAny={isDraggingAny}
            canvasResetKey={project.meta.createdAt}
            activeScopeId={validScopeId}
            scopeBreadcrumbs={scopeBreadcrumbs}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onSelectBlock={setSelectedBlockId}
            onHoverBlock={setHoveredBlockId}
            onEnterScope={(id) => {
              setActiveScopeId(id);
              setSelectedBlockId(null);
            }}
            onNavigateScope={(id) => {
              setActiveScopeId(id);
              setSelectedBlockId(null);
            }}
            onAddPhase={handleAddPhase}
            onSaveAsTemplate={(id) => setSaveTemplateBlockId(id)}
            onDropBlock={handleDropBlock}
            onMovePosition={handleMovePosition}
            onAutoLayout={handleAutoLayout}
            onToggleCollapse={handleToggleCollapse}
            onSetAllCollapsed={handleSetAllCollapsed}
            onUpdateParam={handleUpdateParam}
            onToggleBreakpoint={handleToggleBreakpoint}
            onToggleDisabled={handleToggleDisabled}
            onDuplicate={handleDuplicate}
            onDelete={handleDelete}
            onMoveStep={handleMoveStep}
            onAddElif={handleAddElif}
            onUpdateElifCondition={handleUpdateElifCondition}
            onRemoveElif={handleRemoveElif}
            onStartCanvasDrag={() => setIsDraggingAny(true)}
            onEndDrag={() => setIsDraggingAny(false)}
            onOpenTemplates={() => setShowTemplates(true)}
            onRun={handleRun}
          />
        </div>

        {/* Desktop horizontal resize handle (only when right side panel is open) */}
        {(codeOpen || debugOpen) && (
          <div
            onMouseDown={startHorizontalResize}
            className="hidden w-1 shrink-0 cursor-col-resize bg-slate-200 transition-colors hover:bg-[#2563EB] dark:bg-slate-800 dark:hover:bg-[#3B82F6] lg:block"
            title="Drag to resize panel"
            aria-hidden="true"
          />
        )}

        {/* Right: Collapsible Code Preview + Debugger Split */}
        <div
          ref={rightColRef}
          style={{ ['--pf-right-w' as string]: `${rightPaneWidth}px` }}
          className={`flex h-full min-h-0 w-full flex-col lg:shrink-0 ${
            codeOpen || debugOpen ? 'lg:flex lg:w-[var(--pf-right-w)]' : 'lg:hidden'
          } ${mobileView === 'code' || mobileView === 'debug' ? 'flex' : 'hidden'}`}
        >
          {/* Code Preview */}
          <div
            style={{
              ['--pf-code-h' as string]: debugOpen ? `${100 - debugHeightPct}%` : '100%',
            }}
            className={`min-h-0 overflow-hidden ${
              codeOpen ? 'lg:block lg:h-[var(--pf-code-h)] lg:flex-none' : 'lg:hidden'
            } ${mobileView === 'debug' ? 'hidden' : 'flex-1'}`}
          >
            <CodePreview
              generated={generated}
              selectedBlockId={selectedBlockExists ? selectedBlockId : null}
              hoveredBlockId={hoveredBlockId}
              activeDebugLine={activeDebugLine}
              debugError={debugError}
              breakpointLines={breakpointLines}
              issues={codeIssues}
              onOpenChecks={() => {
                setDebugOpen(true);
                setDebugTab('checks');
                setMobileView('debug');
              }}
              onSelectBlock={(id) => handleJumpToBlock(id)}
              onHoverBlock={setHoveredBlockId}
              onToggleLineBreakpoint={handleToggleBreakpoint}
              onCollapse={() => setCodeOpen(false)}
            />
          </div>

          {/* Desktop vertical resize handle (only when both are expanded) */}
          {codeOpen && debugOpen && (
            <div
              onMouseDown={startVerticalResize}
              className="hidden h-1 shrink-0 cursor-row-resize bg-slate-200 transition-colors hover:bg-[#2563EB] dark:bg-slate-800 dark:hover:bg-[#3B82F6] lg:block"
              title="Drag to resize debugger panel"
              aria-hidden="true"
            />
          )}

          {/* Debugger Panel */}
          <div
            style={{
              ['--pf-dbg-h' as string]: codeOpen ? `${debugHeightPct}%` : '100%',
            }}
            className={`min-h-0 overflow-hidden ${
              debugOpen ? 'lg:block lg:h-[var(--pf-dbg-h)] lg:flex-none' : 'lg:hidden'
            } ${mobileView === 'code' ? 'hidden' : 'flex-1'}`}
          >
            <DebuggerPanel
              activeTab={debugTab}
              onChangeTab={setDebugTab}
              runtimeStatus={runtimeStatus}
              runtimeMessage={runtimeMessage}
              logs={logs}
              onClearLogs={() => {
                setLogs([]);
                setDebugError(null);
              }}
              debugError={debugError}
              traceFrames={traceFrames}
              traceIndex={traceIndex}
              onChangeTraceIndex={(idx) => {
                setTraceIndex(idx);
                const fr = traceFrames[idx];
                if (fr?.blockId) setSelectedBlockId(fr.blockId);
              }}
              finalLocals={finalLocals}
              breakpointLines={breakpointLines}
              stdinText={project.stdinText}
              onChangeStdin={(text) =>
                setProject((prev) => ({ ...prev, stdinText: text }))
              }
              files={project.files}
              onUpsertFile={handleUpsertFile}
              onDeleteFile={handleDeleteFile}
              onSelectBlock={handleJumpToBlock}
              issues={codeIssues}
              onApplyQuickFix={handleApplyQuickFix}
              onCollapse={() => setDebugOpen(false)}
            />
          </div>
        </div>

        {/* Right edge reopen rail when either panel is collapsed on desktop */}
        {(!codeOpen || !debugOpen) && (
          <div className="hidden w-10 shrink-0 flex-col items-center gap-2 border-l border-slate-200 bg-white py-3 dark:border-slate-800 dark:bg-slate-900 lg:flex">
            {!codeOpen && (
              <button
                type="button"
                onClick={() => setCodeOpen(true)}
                title="Expand Live Python Code"
                aria-label="Expand Live Python Code"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:border-[#2563EB] hover:bg-blue-50 hover:text-[#2563EB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-blue-950/40"
              >
                <FileCode2 className="h-4 w-4" />
              </button>
            )}
            {!debugOpen && (
              <button
                type="button"
                onClick={() => setDebugOpen(true)}
                title="Expand Console & Debugger"
                aria-label="Expand Console & Debugger"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:border-[#2563EB] hover:bg-blue-50 hover:text-[#2563EB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-blue-950/40"
              >
                <Bug className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </main>

      {/* Modals */}
      <NewProjectModal
        isOpen={showNewProject}
        onClose={() => setShowNewProject(false)}
        onCreateProject={handleSelectTemplate}
      />
      <TemplatesModal
        isOpen={showTemplates}
        onClose={() => setShowTemplates(false)}
        onSelectTemplate={handleSelectTemplate}
      />
      <LibraryImporterModal
        isOpen={showLibraries}
        onClose={() => setShowLibraries(false)}
        libraries={project.libraries}
        isOnline={isOnline}
        onAddLibrary={handleAddLibrary}
        onToggleLibrary={handleToggleLibrary}
        onRemoveLibrary={handleRemoveLibrary}
      />
      <ReusableTemplatesModal
        isOpen={showReusableTemplates}
        onClose={() => setShowReusableTemplates(false)}
        templates={savedTemplates}
        activeScopeLabel={activeScopeLabel}
        onInsertTemplate={(tpl) => handleInsertTemplate(tpl)}
        onAddTemplates={handleAddTemplates}
        onCreateBlank={handleCreateBlankTemplate}
        onUpdateTemplate={handleUpdateTemplate}
        onDeleteTemplate={handleDeleteTemplate}
        onImportPythonScript={() => setImportPyMode('template')}
        onNotify={showToast}
      />
      <ImportPythonScriptModal
        isOpen={importPyMode !== null}
        defaultMode={importPyMode ?? 'project'}
        onClose={() => setImportPyMode(null)}
        defMap={defMap}
        activeScopeLabel={activeScopeLabel}
        onImport={handleImportPythonScript}
      />
      <SaveTemplateModal
        block={saveTemplateTargetBlock}
        blockLabel={saveTemplateTargetLabel}
        onClose={() => setSaveTemplateBlockId(null)}
        onSave={handleSaveTemplateFromModal}
      />
      <ExportModal
        isOpen={showExport}
        onClose={() => setShowExport(false)}
        project={project}
        generated={generated}
        onSavePyFlow={handleSavePyFlow}
      />

      {/* Offline indicator */}
      {!isOnline && (
        <div className="fixed left-1/2 top-16 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50/95 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-sm backdrop-blur dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-200">
          <WifiOff className="h-3.5 w-3.5" />
          Offline Mode — local workspace and cached runtime active
        </div>
      )}

      {/* Toast feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 rounded-lg border px-3.5 py-2 text-xs font-medium shadow-sm ${
            toast.kind === 'err'
              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200'
              : 'border-slate-200 bg-slate-900 text-white dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
