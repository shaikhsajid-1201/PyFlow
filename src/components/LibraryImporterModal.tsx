import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  DownloadCloud,
  FileUp,
  Loader2,
  Package,
  Trash2,
  X,
} from 'lucide-react';
import {
  STDLIB_PRESETS,
  parsePythonSourceFallback,
  sanitizeModuleName,
  symbolsToLibraryRecord,
} from '../core/libraryGenerator';
import { pyRuntime } from '../runtime/pyRuntimeClient';
import type { LibraryRecord, ParsedSymbol } from '../types/pyflow';

type ImportTab = 'stdlib' | 'file' | 'paste' | 'micropip';

interface LibraryImporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  libraries: LibraryRecord[];
  isOnline: boolean;
  onAddLibrary: (lib: LibraryRecord) => void;
  onToggleLibrary: (libId: string) => void;
  onRemoveLibrary: (libId: string) => void;
}

const SAMPLE_PASTE = `"""Sample helper utilities for order processing."""

TAX_RATE = 0.08

def apply_discount(amount, percent=10):
    """Apply a percentage discount to an order amount."""
    return round(amount * (1 - percent / 100), 2)

def format_currency(amount, symbol="$"):
    """Format a numeric amount as a readable currency string."""
    return f"{symbol}{amount:,.2f}"
`;

export const LibraryImporterModal: React.FC<LibraryImporterModalProps> = ({
  isOpen,
  onClose,
  libraries,
  isOnline,
  onAddLibrary,
  onToggleLibrary,
  onRemoveLibrary,
}) => {
  const [tab, setTab] = useState<ImportTab>('stdlib');
  const [customModName, setCustomModName] = useState('');
  const [pipName, setPipName] = useState('');
  const [pipImportName, setPipImportName] = useState('');
  const [pasteName, setPasteName] = useState('order_helpers');
  const [pasteCode, setPasteCode] = useState(SAMPLE_PASTE);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const livePasteSymbols: ParsedSymbol[] = useMemo(
    () => parsePythonSourceFallback(pasteCode),
    [pasteCode]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const existingNames = new Set(libraries.map((l) => l.name));

  const handleAddPreset = (moduleName: string) => {
    const preset = STDLIB_PRESETS.find((p) => p.moduleName === moduleName);
    if (!preset) return;
    const lib = symbolsToLibraryRecord({
      name: preset.moduleName,
      source: 'stdlib',
      description: preset.description,
      symbols: preset.symbols,
    });
    onAddLibrary(lib);
    setFeedback({
      kind: 'ok',
      text: `Added ${lib.blocks.length} blocks from standard module "${lib.name}".`,
    });
  };

  const handleInspectLiveModule = async () => {
    const mod = customModName.trim();
    if (!mod) return;
    setBusy(true);
    setFeedback(null);
    try {
      const info = await pyRuntime.introspectModule(mod);
      if (!info.symbols.length) {
        setFeedback({ kind: 'err', text: `No public functions or classes found in "${mod}".` });
      } else {
        const lib = symbolsToLibraryRecord({
          name: info.name,
          source: 'stdlib',
          description: info.description,
          symbols: info.symbols,
        });
        onAddLibrary(lib);
        setCustomModName('');
        setFeedback({
          kind: 'ok',
          text: `Inspected "${info.name}" via WebAssembly and generated ${lib.blocks.length} blocks.`,
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : `Could not inspect "${mod}".`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setBusy(true);
    setFeedback(null);
    try {
      let totalBlocks = 0;
      for (const file of files) {
        const source = await file.text();
        let symbols = parsePythonSourceFallback(source);
        // Upgrade via real Python ast if runtime is already warm
        if (pyRuntime.isReady) {
          try {
            const astSyms = await pyRuntime.parseSourceWithAst(source);
            if (astSyms.length > 0) symbols = astSyms;
          } catch {
            // Fall back to instant JS parser
          }
        }
        if (symbols.length === 0) {
          setFeedback({
            kind: 'err',
            text: `No top-level functions, classes, or UPPERCASE constants detected in ${file.name}.`,
          });
          continue;
        }
        const lib = symbolsToLibraryRecord({
          name: sanitizeModuleName(file.name),
          source: 'file',
          description: `Uploaded from ${file.name}`,
          rawCode: source,
          symbols,
        });
        onAddLibrary(lib);
        totalBlocks += lib.blocks.length;
      }
      if (totalBlocks > 0) {
        setFeedback({
          kind: 'ok',
          text: `Generated ${totalBlocks} reusable block${totalBlocks === 1 ? '' : 's'} from ${files.length} file${files.length === 1 ? '' : 's'}.`,
        });
      }
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleGenerateFromPaste = async () => {
    if (!pasteCode.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      let symbols = livePasteSymbols;
      if (pyRuntime.isReady) {
        try {
          const astSyms = await pyRuntime.parseSourceWithAst(pasteCode);
          if (astSyms.length > 0) symbols = astSyms;
        } catch {
          // Use JS parser fallback
        }
      }
      if (symbols.length === 0) {
        setFeedback({
          kind: 'err',
          text: 'No public functions, classes, or UPPERCASE constants found. Check your Python code.',
        });
        return;
      }
      const lib = symbolsToLibraryRecord({
        name: sanitizeModuleName(pasteName || 'custom_helpers'),
        source: 'paste',
        description: 'Extracted from pasted Python code',
        rawCode: pasteCode,
        symbols,
      });
      onAddLibrary(lib);
      setFeedback({
        kind: 'ok',
        text: `Generated ${lib.blocks.length} block${lib.blocks.length === 1 ? '' : 's'} from "${lib.name}".`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleInstallMicropip = async () => {
    const pkg = pipName.trim();
    if (!pkg) return;
    setBusy(true);
    setFeedback(null);
    try {
      const info = await pyRuntime.installPackage(pkg, pipImportName.trim() || undefined);
      const lib = symbolsToLibraryRecord({
        name: info.name,
        source: 'micropip',
        pipPackage: pkg,
        description: info.description,
        symbols: info.symbols,
      });
      onAddLibrary(lib);
      setPipName('');
      setPipImportName('');
      setFeedback({
        kind: 'ok',
        text: `Installed "${pkg}" via micropip and generated ${lib.blocks.length} blocks.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : `Failed to install "${pkg}".`,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Import Libraries & Generate Blocks
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Automatically convert Python modules, .py files, pasted snippets, or PyPI packages into drag-and-drop blocks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close library importer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Method Tabs */}
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 px-5 py-2 dark:border-slate-800">
          {[
            { id: 'stdlib' as const, label: 'Built-in & Pyodide', icon: Package },
            { id: 'file' as const, label: 'Upload .py File', icon: FileUp },
            { id: 'paste' as const, label: 'Paste Python Code', icon: Code2 },
            { id: 'micropip' as const, label: 'Install via micropip', icon: DownloadCloud },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setFeedback(null);
              }}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-5">
          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                feedback.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {tab === 'stdlib' && (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={customModName}
                  onChange={(e) => setCustomModName(e.target.value)}
                  placeholder="Inspect any Python module (e.g. calendar, difflib, heapq)"
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={busy || !customModName.trim()}
                  onClick={handleInspectLiveModule}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Inspect via WebAssembly
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {STDLIB_PRESETS.map((preset) => {
                  const added = existingNames.has(preset.moduleName);
                  return (
                    <div
                      key={preset.moduleName}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {preset.title}
                          </span>
                          <span className="text-[11px] tabular-nums text-slate-400">
                            · {preset.symbols.length} blocks
                          </span>
                        </div>
                        <p className="mt-1 text-[11.5px] leading-snug text-slate-500 dark:text-slate-400">
                          {preset.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddPreset(preset.moduleName)}
                        disabled={added}
                        className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          added
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        {added ? (
                          <span className="inline-flex items-center gap-1">
                            <Check className="h-3 w-3" />
                            Added
                          </span>
                        ) : (
                          'Add Blocks'
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'file' && (
            <div className="space-y-4">
              <div
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center transition-colors hover:border-[#2563EB] hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:bg-blue-950/20"
              >
                <FileUp className="h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-100">
                  Choose one or more Python (<span className="font-mono">.py</span>) files
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  PyFlow extracts top-level functions, classes, default parameters, constants, and docstrings into palette blocks and bundles the helper source inside your exported script.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  {busy ? 'Parsing...' : 'Select .py Files'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".py,text/x-python,text/plain"
                  multiple
                  className="hidden"
                  onChange={handleFileUpload}
                />
              </div>
            </div>
          )}

          {tab === 'paste' && (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  Group name
                  <input
                    type="text"
                    value={pasteName}
                    onChange={(e) => setPasteName(e.target.value)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>
                <span className="text-xs text-slate-500 tabular-nums sm:ml-auto">
                  {livePasteSymbols.length} symbol{livePasteSymbols.length === 1 ? '' : 's'} detected
                </span>
              </div>

              <textarea
                rows={9}
                value={pasteCode}
                onChange={(e) => setPasteCode(e.target.value)}
                spellCheck={false}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100"
              />

              {livePasteSymbols.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Blocks to be generated:
                  </p>
                  <div className="mt-1.5 space-y-1 font-mono text-[11.5px] text-slate-700 dark:text-slate-300">
                    {livePasteSymbols.map((s) => (
                      <div key={s.name} className="flex items-center justify-between gap-2">
                        <span className="truncate">{s.signature}</span>
                        <span className="font-sans text-[11px] text-slate-400">{s.kind}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy || livePasteSymbols.length === 0}
                  onClick={handleGenerateFromPaste}
                  className="flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Generate Blocks
                </button>
              </div>
            </div>
          )}

          {tab === 'micropip' && (
            <div className="space-y-4">
              {!isOnline && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                  You appear to be offline. Connect to the internet to install new PyPI packages with <span className="font-mono">micropip</span>. Built-in presets and <span className="font-mono">.py</span> file imports continue to work offline.
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                  PyPI Package Name
                  <input
                    type="text"
                    value={pipName}
                    onChange={(e) => setPipName(e.target.value)}
                    placeholder="e.g. tabulate, humanize, pytz"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>
                <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                  Import Module Name (optional)
                  <input
                    type="text"
                    value={pipImportName}
                    onChange={(e) => setPipImportName(e.target.value)}
                    placeholder="Leave blank if same as package"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  Works with pure-Python wheels supported by Pyodide. Installed packages are automatically added to your How-to-Run guide.
                </p>
                <button
                  type="button"
                  disabled={busy || !pipName.trim() || !isOnline}
                  onClick={handleInstallMicropip}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Install & Generate
                </button>
              </div>
            </div>
          )}

          {/* Active Imported Libraries */}
          {libraries.length > 0 && (
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Imported Libraries in Project ({libraries.length})
              </h3>
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {libraries.map((lib) => (
                  <div
                    key={lib.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {lib.name}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          · {lib.source} · {lib.blocks.length} blocks
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleLibrary(lib.id)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                          lib.enabled
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {lib.enabled ? 'Enabled' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveLibrary(lib.id)}
                        title="Remove library"
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
