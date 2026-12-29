import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  PanelRightClose,
} from 'lucide-react';
import type { CodeIssue } from '../core/codeValidator';
import { tokenizePythonLine, tokenClass } from '../core/highlighter';
import type { DebugError, GeneratedCodeResult } from '../types/pyflow';

interface CodePreviewProps {
  generated: GeneratedCodeResult;
  selectedBlockId: string | null;
  hoveredBlockId: string | null;
  activeDebugLine: number | null;
  debugError: DebugError | null;
  breakpointLines: number[];
  issues?: CodeIssue[];
  onOpenChecks?: () => void;
  onSelectBlock: (blockId: string | null) => void;
  onHoverBlock: (blockId: string | null) => void;
  onToggleLineBreakpoint: (blockId: string) => void;
  onCollapse?: () => void;
}

export const CodePreview: React.FC<CodePreviewProps> = ({
  generated,
  selectedBlockId,
  hoveredBlockId,
  activeDebugLine,
  debugError,
  breakpointLines,
  issues = [],
  onOpenChecks,
  onSelectBlock,
  onHoverBlock,
  onToggleLineBreakpoint,
  onCollapse,
}) => {
  const [copied, setCopied] = useState(false);
  const bpSet = new Set(breakpointLines);

  const { errorCount, warningCount, lineSeverity } = useMemo(() => {
    let err = 0;
    let warn = 0;
    const sevMap = new Map<number, 'error' | 'warning'>();
    for (const item of issues) {
      if (item.severity === 'error') err += 1;
      else if (item.severity === 'warning') warn += 1;
      if (item.line && (item.severity === 'error' || item.severity === 'warning')) {
        const cur = sevMap.get(item.line);
        if (item.severity === 'error' || !cur) {
          sevMap.set(item.line, item.severity);
        }
      }
    }
    return { errorCount: err, warningCount: warn, lineSeverity: sevMap };
  }, [issues]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(generated.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure in restricted context
    }
  };

  const hasFlaggedIssues = errorCount > 0 || warningCount > 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-slate-900">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
          <span className="truncate text-[12.5px] font-semibold text-slate-900 dark:text-slate-100">
            Live Python Code
          </span>
          <span className="hidden font-mono text-[11px] tabular-nums text-slate-400 sm:inline">
            {generated.lines.length}L
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onOpenChecks && (
            <button
              type="button"
              onClick={onOpenChecks}
              title="Open code validation checks"
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                errorCount > 0
                  ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                  : warningCount > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'border-emerald-200/80 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-300'
              }`}
            >
              {hasFlaggedIssues ? (
                <>
                  <AlertTriangle className="h-3 w-3" />
                  {errorCount > 0 ? `${errorCount} err` : ''}
                  {errorCount > 0 && warningCount > 0 ? ' · ' : ''}
                  {warningCount > 0 ? `${warningCount} warn` : ''}
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  Valid
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy
              </>
            )}
          </button>
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Collapse code panel"
              aria-label="Collapse code panel"
              className="hidden h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 lg:flex"
            >
              <PanelRightClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {debugError && (
        <div className="flex shrink-0 items-start gap-2 border-b border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="min-w-0">
            <span className="font-semibold">
              {debugError.type}
              {debugError.line ? ` on line ${debugError.line}` : ''}:
            </span>{' '}
            {debugError.message}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto font-mono text-[12.5px] leading-[1.6]">
        <table className="w-full border-collapse">
          <tbody>
            {generated.lines.map((entry) => {
              const isErrorLine = debugError?.line === entry.line;
              const isDebugLine = activeDebugLine === entry.line && !isErrorLine;
              const isSelected = Boolean(entry.blockId && entry.blockId === selectedBlockId);
              const isHovered = Boolean(entry.blockId && entry.blockId === hoveredBlockId);
              const validationSev = lineSeverity.get(entry.line);
              const hasBp = bpSet.has(entry.line);
              const tokens = tokenizePythonLine(entry.text);

              const rowBg = isErrorLine
                ? 'bg-rose-100/80 dark:bg-rose-950/60'
                : isDebugLine
                  ? 'bg-blue-100/70 dark:bg-blue-950/45'
                  : isSelected
                    ? 'bg-blue-50 dark:bg-blue-950/40'
                    : validationSev === 'error'
                      ? 'bg-rose-50/80 dark:bg-rose-950/35'
                      : validationSev === 'warning'
                        ? 'bg-amber-50/70 dark:bg-amber-950/25'
                        : isHovered
                          ? 'bg-slate-50 dark:bg-slate-800/50'
                          : '';

              return (
                <tr
                  key={entry.line}
                  className={`${rowBg} transition-colors ${entry.blockId ? 'cursor-pointer' : ''}`}
                  onClick={() => {
                    if (entry.blockId) onSelectBlock(entry.blockId);
                  }}
                  onMouseEnter={() => {
                    if (entry.blockId) onHoverBlock(entry.blockId);
                  }}
                  onMouseLeave={() => onHoverBlock(null)}
                >
                  <td className="w-12 select-none border-r border-slate-100 px-2 py-0 text-right align-top tabular-nums text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
                    <button
                      type="button"
                      disabled={!entry.blockId}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (entry.blockId) onToggleLineBreakpoint(entry.blockId);
                      }}
                      title={entry.blockId ? 'Toggle breakpoint' : undefined}
                      className="inline-flex w-full items-center justify-end gap-1.5"
                    >
                      {hasBp ? (
                        <span className="h-2 w-2 rounded-full bg-rose-600" aria-label="Breakpoint" />
                      ) : validationSev ? (
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            validationSev === 'error' ? 'bg-rose-500' : 'bg-amber-500'
                          }`}
                          aria-label={validationSev}
                        />
                      ) : null}
                      <span>{entry.line}</span>
                    </button>
                  </td>
                  <td className="whitespace-pre px-3 py-0 align-top">
                    {tokens.length === 0 ? '\u00A0' : tokens.map((tok, idx) => (
                      <span key={idx} className={tokenClass(tok.kind)}>
                        {tok.text}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
