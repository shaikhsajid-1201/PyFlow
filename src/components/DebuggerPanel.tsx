import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  Lightbulb,
  PanelBottomClose,
  Play,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Terminal,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import type { CodeIssue, CodeIssueQuickFix } from '../core/codeValidator';
import type {
  DebugError,
  DebugLogEntry,
  RuntimeStatus,
  TraceFrame,
  VirtualFile,
} from '../types/pyflow';
import { downloadTextFile } from '../core/exporters';

export type DebugPanelTab = 'console' | 'debugger' | 'checks' | 'files';

interface DebuggerPanelProps {
  activeTab: DebugPanelTab;
  onChangeTab: (tab: DebugPanelTab) => void;
  runtimeStatus: RuntimeStatus;
  runtimeMessage: string;
  logs: DebugLogEntry[];
  onClearLogs: () => void;
  debugError: DebugError | null;
  traceFrames: TraceFrame[];
  traceIndex: number;
  onChangeTraceIndex: (index: number) => void;
  finalLocals: Record<string, string>;
  breakpointLines: number[];
  stdinText: string;
  onChangeStdin: (text: string) => void;
  files: VirtualFile[];
  onUpsertFile: (name: string, content: string) => void;
  onDeleteFile: (id: string) => void;
  onSelectBlock: (blockId: string | null) => void;
  issues?: CodeIssue[];
  onApplyQuickFix?: (fix: CodeIssueQuickFix) => void;
  onCollapse?: () => void;
}

export const DebuggerPanel: React.FC<DebuggerPanelProps> = ({
  activeTab,
  onChangeTab,
  runtimeStatus,
  runtimeMessage,
  logs,
  onClearLogs,
  debugError,
  traceFrames,
  traceIndex,
  onChangeTraceIndex,
  finalLocals,
  breakpointLines,
  stdinText,
  onChangeStdin,
  files,
  onUpsertFile,
  onDeleteFile,
  onSelectBlock,
  issues = [],
  onApplyQuickFix,
  onCollapse,
}) => {
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [showStdin, setShowStdin] = useState(false);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);

  const currentFrame = traceFrames.length > 0 && traceIndex >= 0 ? traceFrames[traceIndex] : null;
  const activeVars = currentFrame ? currentFrame.locals : finalLocals;
  const varEntries = Object.entries(activeVars);
  const selectedFile = files.find((f) => f.id === selectedFileId) ?? files[0] ?? null;
  const flaggedCount = issues.filter((i) => i.severity === 'error' || i.severity === 'warning').length;
  const errorIssueCount = issues.filter((i) => i.severity === 'error').length;

  const jumpNextBreakpoint = () => {
    if (traceFrames.length === 0 || breakpointLines.length === 0) return;
    const bpSet = new Set(breakpointLines);
    for (let i = traceIndex + 1; i < traceFrames.length; i += 1) {
      if (bpSet.has(traceFrames[i].line)) {
        onChangeTraceIndex(i);
        return;
      }
    }
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    for (const f of fileList) {
      const content = await f.text();
      onUpsertFile(f.name, content);
    }
    e.target.value = '';
  };

  const handleCreateNewFile = () => {
    const name = newFileName.trim();
    if (!name) return;
    onUpsertFile(name, '');
    setNewFileName('');
  };

  const handleCopyLogs = async () => {
    try {
      const text = logs.map((l) => l.text).join('\n');
      await navigator.clipboard.writeText(text);
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const statusTone =
    runtimeStatus === 'error'
      ? 'text-rose-600 dark:text-rose-400'
      : runtimeStatus === 'completed'
        ? 'text-emerald-600 dark:text-emerald-400'
        : runtimeStatus === 'loading' || runtimeStatus === 'running'
          ? 'text-blue-600 dark:text-blue-400'
          : 'text-slate-500 dark:text-slate-400';

  const tabs: Array<{
    id: DebugPanelTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    count?: number;
    countTone?: string;
  }> = [
    { id: 'console', label: 'Console', icon: Terminal },
    {
      id: 'debugger',
      label: 'Debugger',
      icon: Bug,
      count: traceFrames.length > 0 ? traceFrames.length : undefined,
      countTone: 'text-slate-400 dark:text-slate-500',
    },
    {
      id: 'checks',
      label: 'Checks',
      icon: ShieldCheck,
      count: flaggedCount > 0 ? flaggedCount : undefined,
      countTone:
        errorIssueCount > 0
          ? 'text-rose-600 dark:text-rose-400 font-semibold'
          : 'text-amber-600 dark:text-amber-400 font-semibold',
    },
    {
      id: 'files',
      label: 'Files',
      icon: FolderOpen,
      count: files.length > 0 ? files.length : undefined,
      countTone: 'text-slate-400 dark:text-slate-500',
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-slate-900">
      {/* Header: scrollable tab strip + pinned collapse button */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-2 py-1.5 dark:border-slate-800">
        <div
          role="tablist"
          aria-label="Debugger views"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
        >
          {tabs.map(({ id, label, icon: Icon, count, countTone }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onChangeTab(id)}
                className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
                {count !== undefined && (
                  <span className={`font-mono text-[10.5px] tabular-nums ${countTone}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            title="Collapse debugger panel"
            aria-label="Collapse debugger panel"
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 lg:flex"
          >
            <PanelBottomClose className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Tab Body — single scroll owner per view (no double scrollbars!) */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {/* === CONSOLE TAB === */}
        {activeTab === 'console' && (
          <div className="flex h-full min-h-0 flex-col">
            {/* Slim always-visible status + console actions bar */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-1 dark:border-slate-800 dark:bg-slate-950/30">
              <span className={`min-w-0 truncate text-[11px] font-medium ${statusTone}`}>
                {runtimeMessage}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowStdin((v) => !v)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    showStdin
                      ? 'bg-slate-200/80 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {showStdin ? 'Hide stdin' : 'Stdin'}
                </button>
                <button
                  type="button"
                  disabled={logs.length === 0}
                  onClick={handleCopyLogs}
                  title="Copy console output"
                  aria-label="Copy console output"
                  className="rounded p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 disabled:opacity-35 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  {copiedLogs ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={logs.length === 0 && !debugError}
                  onClick={onClearLogs}
                  title="Clear console output"
                  aria-label="Clear console output"
                  className="rounded p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 disabled:opacity-35 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {showStdin && (
              <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Standard input (one line per <span className="font-mono">input()</span> call)
                  <textarea
                    rows={2}
                    value={stdinText}
                    onChange={(e) => onChangeStdin(e.target.value)}
                    placeholder="Type input lines here..."
                    className="mt-1 max-h-24 w-full resize-none rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-[12px] leading-relaxed">
              {logs.length === 0 && !debugError ? (
                <div className="flex h-full min-h-[96px] flex-col items-center justify-center text-center font-sans">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    <Play className="h-3.5 w-3.5" />
                  </div>
                  <p className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                    Ready to run Python
                  </p>
                  <p className="mt-0.5 max-w-[260px] text-[11.5px] text-slate-500 dark:text-slate-400">
                    Click <strong>Run</strong> to execute in WebAssembly and see live output, errors, and trace steps here.
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {logs.map((entry) => (
                    <div
                      key={entry.id}
                      className={`whitespace-pre-wrap break-words ${
                        entry.stream === 'stderr'
                          ? 'text-rose-600 dark:text-rose-400'
                          : entry.stream === 'system'
                            ? 'text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {entry.text}
                    </div>
                  ))}
                  {debugError && (
                    <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 font-sans text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                      <p className="font-semibold">
                        {debugError.type}
                        {debugError.line ? ` (Line ${debugError.line})` : ''}: {debugError.message}
                      </p>
                      <p className="mt-1 text-rose-700 dark:text-rose-300">
                        {debugError.hint}
                      </p>
                      {debugError.blockId && (
                        <button
                          type="button"
                          onClick={() => onSelectBlock(debugError.blockId)}
                          className="mt-2 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700 whitespace-nowrap"
                        >
                          Jump to Error Block
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* === DEBUGGER TAB === */}
        {activeTab === 'debugger' && (
          <div className="flex h-full min-h-0 flex-col">
            {debugError && (
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                <span className="min-w-0 truncate">
                  <strong>{debugError.type}</strong>
                  {debugError.line ? ` (L${debugError.line})` : ''}: {debugError.message}
                </span>
                {debugError.blockId && (
                  <button
                    type="button"
                    onClick={() => onSelectBlock(debugError.blockId)}
                    className="shrink-0 font-medium text-rose-700 underline hover:text-rose-900 dark:text-rose-300 dark:hover:text-white whitespace-nowrap"
                  >
                    Inspect
                  </button>
                )}
              </div>
            )}

            {traceFrames.length > 0 ? (
              <div className="shrink-0 space-y-1.5 border-b border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onChangeTraceIndex(0)}
                      disabled={traceIndex <= 0}
                      title="First step"
                      aria-label="First step"
                      className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <SkipBack className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTraceIndex(Math.max(0, traceIndex - 1))}
                      disabled={traceIndex <= 0}
                      title="Step back"
                      aria-label="Step back"
                      className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="px-1.5 font-mono text-[11px] font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {traceIndex + 1} / {traceFrames.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeTraceIndex(Math.min(traceFrames.length - 1, traceIndex + 1))}
                      disabled={traceIndex >= traceFrames.length - 1}
                      title="Step forward"
                      aria-label="Step forward"
                      className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTraceIndex(traceFrames.length - 1)}
                      disabled={traceIndex >= traceFrames.length - 1}
                      title="Last step"
                      aria-label="Last step"
                      className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex min-w-0 items-center gap-1.5">
                    {breakpointLines.length > 0 && (
                      <button
                        type="button"
                        onClick={jumpNextBreakpoint}
                        className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 whitespace-nowrap shrink-0"
                      >
                        Next BP
                      </button>
                    )}
                    {currentFrame && (
                      <button
                        type="button"
                        disabled={!currentFrame.blockId}
                        onClick={() => currentFrame.blockId && onSelectBlock(currentFrame.blockId)}
                        title={currentFrame.blockId ? 'Jump to this block' : undefined}
                        className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-slate-700 hover:bg-slate-300/70 disabled:cursor-default dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                      >
                        L{currentFrame.line}
                      </button>
                    )}
                  </div>
                </div>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0, traceFrames.length - 1)}
                  value={Math.max(0, traceIndex)}
                  onChange={(e) => onChangeTraceIndex(Number(e.target.value))}
                  className="block h-1.5 w-full cursor-pointer accent-[#2563EB]"
                  aria-label="Execution step scrubber"
                />
              </div>
            ) : (
              <div className="shrink-0 border-b border-slate-100 bg-slate-50/50 px-3 py-2 text-[11.5px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-400">
                Run your script to record step-by-step execution frames and inspect live variables.
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {varEntries.length === 0 ? (
                <div className="flex h-full min-h-[84px] items-center justify-center p-4 text-center text-xs text-slate-400 dark:text-slate-500">
                  No variables captured yet at this step.
                </div>
              ) : (
                <table className="w-full table-fixed border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="w-[38%] border-b border-slate-200 px-3 py-1.5 dark:border-slate-700">
                        Variable
                      </th>
                      <th className="w-[62%] border-b border-slate-200 px-3 py-1.5 dark:border-slate-700">
                        Value
                      </th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {varEntries.map(([k, v]) => (
                      <tr
                        key={k}
                        className="border-b border-slate-100 hover:bg-slate-50/80 dark:border-slate-800/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="break-words px-3 py-1.5 align-top font-medium text-violet-700 dark:text-violet-300">
                          {k}
                        </td>
                        <td className="break-all px-3 py-1.5 align-top text-slate-800 tabular-nums dark:text-slate-200">
                          {v}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* === CHECKS TAB === */}
        {activeTab === 'checks' && (
          <div className="h-full min-h-0 overflow-y-auto p-3">
            {issues.length === 0 ? (
              <div className="flex h-full min-h-[110px] flex-col items-center justify-center text-center">
                <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                <p className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  No issues found — ready to run
                </p>
                <p className="mt-0.5 max-w-xs text-[11.5px] text-slate-500 dark:text-slate-400">
                  Variables, names, quotes, brackets, and output steps all look valid.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {(['error', 'warning', 'suggestion'] as const).map((sev) => {
                  const group = issues.filter((i) => i.severity === sev);
                  if (group.length === 0) return null;
                  const heading =
                    sev === 'error'
                      ? 'Errors'
                      : sev === 'warning'
                        ? 'Warnings'
                        : 'Suggestions';
                  return (
                    <div key={sev} className="space-y-1.5">
                      <div className="flex items-center justify-between px-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <span>{heading}</span>
                        <span className="font-mono tabular-nums">{group.length}</span>
                      </div>
                      {group.map((issue) => {
                        const cardTone =
                          sev === 'error'
                            ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30'
                            : sev === 'warning'
                              ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25'
                              : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40';
                        const Icon =
                          sev === 'error'
                            ? AlertCircle
                            : sev === 'warning'
                              ? AlertTriangle
                              : Lightbulb;
                        const iconTone =
                          sev === 'error'
                            ? 'text-rose-600 dark:text-rose-400'
                            : sev === 'warning'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[#2563EB] dark:text-blue-400';

                        return (
                          <div
                            key={issue.id}
                            className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${cardTone}`}
                          >
                            <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${iconTone}`} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 font-semibold leading-snug text-slate-900 dark:text-slate-100">
                                  {issue.message}
                                </span>
                                {issue.line && (
                                  <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400">
                                    L{issue.line}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11.5px] leading-snug text-slate-600 dark:text-slate-300">
                                {issue.hint}
                              </p>
                              {(issue.blockId || (issue.quickFix && onApplyQuickFix)) && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                  {issue.quickFix && onApplyQuickFix && (
                                    <button
                                      type="button"
                                      onClick={() => onApplyQuickFix(issue.quickFix!)}
                                      className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
                                    >
                                      <Wrench className="h-3 w-3" />
                                      {issue.quickFix.label}
                                    </button>
                                  )}
                                  {issue.blockId && (
                                    <button
                                      type="button"
                                      onClick={() => onSelectBlock(issue.blockId)}
                                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                                    >
                                      Jump to Block
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* === FILES TAB (Stacked vertically so narrow right panes never crush the editor!) === */}
        {activeTab === 'files' && (
          <div className="flex h-full min-h-0 flex-col">
            {/* Compact top toolbar + file list */}
            <div className="flex shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/35">
              <div className="flex items-center gap-1.5 p-2">
                <input
                  type="text"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreateNewFile();
                    }
                  }}
                  placeholder="Add file (e.g. data.csv)"
                  aria-label="New workspace file name"
                  className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11.5px] text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  title="Create file"
                  aria-label="Create file"
                  disabled={!newFileName.trim()}
                  onClick={handleCreateNewFile}
                  className="flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Upload local file"
                  aria-label="Upload local file"
                  onClick={() => fileUploadRef.current?.click()}
                  className="flex shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <input
                  ref={fileUploadRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleUploadFiles}
                />
              </div>

              {files.length > 0 && (
                <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto px-2 pb-2">
                  {files.map((f) => {
                    const isActive = selectedFile?.id === f.id;
                    return (
                      <div
                        key={f.id}
                        className={`group flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                          isActive
                            ? 'border-[#2563EB]/40 bg-blue-50 font-medium text-[#2563EB] dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedFileId(f.id)}
                          className="max-w-[160px] truncate font-mono"
                        >
                          {f.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadTextFile(f.name, f.content)}
                          title={`Download ${f.name}`}
                          aria-label={`Download ${f.name}`}
                          className="text-slate-400 hover:text-slate-800 dark:hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFile(f.id)}
                          title={`Delete ${f.name}`}
                          aria-label={`Delete ${f.name}`}
                          className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Full-width editor area */}
            <div className="min-h-0 flex-1 overflow-hidden">
              {selectedFile ? (
                <textarea
                  value={selectedFile.content}
                  onChange={(e) => onUpsertFile(selectedFile.name, e.target.value)}
                  spellCheck={false}
                  className="h-full w-full resize-none bg-white p-3 font-mono text-[12px] leading-relaxed text-slate-900 focus:outline-none dark:bg-slate-900 dark:text-slate-100"
                  aria-label={`Edit ${selectedFile.name}`}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-4 text-center">
                  <FolderOpen className="h-5 w-5 text-slate-300 dark:text-slate-600" />
                  <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                    No workspace files yet
                  </p>
                  <p className="mt-0.5 max-w-[240px] text-[11px] text-slate-400 dark:text-slate-500">
                    Create or upload input CSV, JSON, or TXT files above to test automation safely.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
