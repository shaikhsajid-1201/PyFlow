import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Download,
  FileCode2,
  FileUp,
  FolderPlus,
  Layers,
  X,
} from 'lucide-react';
import { CATEGORY_META } from '../core/blockCatalog';
import {
  convertPythonScriptToBlocks,
  deriveTitleFromFilename,
  type PythonImportResult,
} from '../core/pythonToBlocks';
import type { BlockDef } from '../types/pyflow';

export interface ImportPythonPayload {
  result: PythonImportResult;
  title: string;
  description: string;
  tags: string[];
  saveAsTemplate: boolean;
  downloadTemplateFile: boolean;
  mode: 'project' | 'insert' | 'template';
}

interface ImportPythonScriptModalProps {
  isOpen: boolean;
  onClose: () => void;
  defMap: Record<string, BlockDef>;
  activeScopeLabel: string;
  defaultMode?: 'project' | 'template';
  onImport: (payload: ImportPythonPayload) => void;
}

export const ImportPythonScriptModal: React.FC<ImportPythonScriptModalProps> = ({
  isOpen,
  onClose,
  defMap,
  activeScopeLabel,
  defaultMode = 'project',
  onImport,
}) => {
  const [sourceCode, setSourceCode] = useState('');
  const [fileName, setFileName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('python, imported');
  const [groupIntoPhases, setGroupIntoPhases] = useState(true);
  const [saveAsTemplate, setSaveAsTemplate] = useState(defaultMode === 'template');
  const [downloadTpl, setDownloadTpl] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSaveAsTemplate(defaultMode === 'template');
    setErrorMsg(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, defaultMode]);

  const parsed = useMemo(() => {
    if (!sourceCode.trim()) return null;
    try {
      return convertPythonScriptToBlocks(sourceCode, {
        fileName: fileName || undefined,
        groupIntoPhases,
      });
    } catch {
      return null;
    }
  }, [sourceCode, fileName, groupIntoPhases]);

  if (!isOpen) return null;

  const loadFile = async (file: File) => {
    setErrorMsg(null);
    if (!file.name.toLowerCase().endsWith('.py') && !file.type.includes('text') && !file.type.includes('python')) {
      setErrorMsg('Please choose a .py Python script file.');
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setErrorMsg(`"${file.name}" is empty.`);
        return;
      }
      setFileName(file.name);
      setSourceCode(text);
      const preview = convertPythonScriptToBlocks(text, { fileName: file.name, groupIntoPhases });
      setTitle(deriveTitleFromFilename(file.name));
      setDescription(preview.suggestedDescription);
    } catch {
      setErrorMsg(`Could not read "${file.name}".`);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await loadFile(file);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await loadFile(file);
  };

  const handleAction = (mode: 'project' | 'insert' | 'template') => {
    if (!parsed || parsed.blocks.length === 0) {
      setErrorMsg('Upload a .py file or paste Python code with at least one statement.');
      return;
    }
    const cleanTitle = title.trim() || parsed.suggestedTitle;
    const cleanDesc = description.trim() || parsed.suggestedDescription;
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    onImport({
      result: parsed,
      title: cleanTitle,
      description: cleanDesc,
      tags,
      saveAsTemplate: mode === 'template' ? true : saveAsTemplate,
      downloadTemplateFile: downloadTpl,
      mode,
    });
    setSourceCode('');
    setFileName('');
    setTitle('');
    setDescription('');
    setErrorMsg(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Open Python Script (<span className="font-mono">.py</span>) as Blocks
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Convert any local <span className="font-mono">.py</span> file into visual blocks offline. Open it as a project, insert into <span className="font-medium text-slate-700 dark:text-slate-200">{activeScopeLabel}</span>, or save as a reusable template.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import Python script dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-2">
          {/* Left: Upload / Paste Source */}
          <div className="flex min-h-0 flex-col gap-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center transition-colors ${
                isDragOver
                  ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30'
                  : 'border-slate-300 bg-slate-50/70 hover:border-[#2563EB]/60 hover:bg-blue-50/30 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:bg-blue-950/20'
              }`}
            >
              <FileUp className="h-6 w-6 text-slate-400" />
              <p className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                {fileName ? `Loaded: ${fileName}` : 'Drop a .py script here or click to browse'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Runs completely offline in your browser — nothing is uploaded externally.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".py,text/x-python,text/plain"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
                <span>Python source (or paste directly)</span>
                {sourceCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setSourceCode('');
                      setFileName('');
                      setErrorMsg(null);
                    }}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                rows={10}
                value={sourceCode}
                onChange={(e) => {
                  const val = e.target.value;
                  setSourceCode(val);
                  setErrorMsg(null);
                  if (!title && val.trim()) {
                    setTitle('Imported Python Script');
                  }
                }}
                placeholder={`import pandas as pd\n\ndef clean_orders(df):\n    """Keep positive totals."""\n    return df.query("amount > 0")\n\ndf = pd.read_csv("orders.csv")\ncleaned = clean_orders(df)\nprint(len(cleaned))`}
                spellCheck={false}
                className="min-h-[200px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11.5px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Right: Conversion Preview & Template Options */}
          <div className="flex min-h-0 flex-col gap-3">
            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-800/30">
              <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                Name (Project / Template)
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="My Python Automation"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                Description
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What does this script automate?"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>

              <div className="space-y-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={groupIntoPhases}
                    onChange={(e) => setGroupIntoPhases(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#2563EB]"
                  />
                  <span>Organize large scripts into collapsible Phases</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={saveAsTemplate}
                    onChange={(e) => setSaveAsTemplate(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#2563EB]"
                  />
                  <span>Also save to Reusable Templates library</span>
                </label>

                {(saveAsTemplate || defaultMode === 'template') && (
                  <div className="space-y-2 pl-5">
                    <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-slate-600 dark:text-slate-400">
                      <input
                        type="checkbox"
                        checked={downloadTpl}
                        onChange={(e) => setDownloadTpl(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-[#2563EB]"
                      />
                      <Download className="h-3 w-3" />
                      <span>Download local <span className="font-mono">.pyflowtpl</span> file to desktop</span>
                    </label>
                    <input
                      type="text"
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="Tags (comma separated)"
                      aria-label="Template tags"
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Live Block Conversion Preview */}
            <div className="flex min-h-[150px] flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-3 py-2 text-[11px] dark:border-slate-800">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Block Conversion Preview
                </span>
                {parsed && (
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {parsed.stats.totalBlocks} blocks
                    {parsed.stats.phaseCount > 0 ? ` · ${parsed.stats.phaseCount} phases` : ''}
                    {parsed.stats.functionCount > 0 ? ` · ${parsed.stats.functionCount} fn` : ''}
                  </span>
                )}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                {!parsed ? (
                  <div className="flex h-full items-center justify-center p-4 text-center text-xs text-slate-400">
                    Upload or paste a Python script to preview the generated blocks.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {parsed.blocks.slice(0, 40).map((b) => {
                      const def = defMap[b.defId];
                      const isPhase = b.defId === 'flow_phase';
                      const meta = CATEGORY_META[def?.category ?? 'utilities'];
                      const summary = isPhase
                        ? b.params.title || 'Phase'
                        : b.params.name || b.params.target || b.params.condition || b.params.value || '';
                      return (
                        <div
                          key={b.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {isPhase ? (
                              <Layers className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                            ) : (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: meta.accentHex }}
                              />
                            )}
                            <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                              {isPhase ? summary : def?.label ?? b.defId}
                            </span>
                          </div>
                          <span className="max-w-[140px] truncate font-mono text-[10.5px] text-slate-400">
                            {isPhase
                              ? `${b.body?.length ?? 0} items`
                              : summary}
                          </span>
                        </div>
                      );
                    })}
                    {parsed.blocks.length > 40 && (
                      <p className="pt-1 text-center text-[11px] text-slate-400">
                        +{parsed.blocks.length - 40} more top-level blocks
                      </p>
                    )}
                    {parsed.stats.strippedImports.length > 0 && (
                      <p className="mt-2 border-t border-slate-100 pt-2 text-[10.5px] text-slate-400 dark:border-slate-800">
                        Auto-managed imports detected: {parsed.stats.strippedImports.length} (regenerated cleanly by PyFlow).
                      </p>
                    )}
                    {parsed.stats.rawFallbackCount > 0 && (
                      <p className="text-[10.5px] text-slate-400">
                        {parsed.stats.rawFallbackCount} specialized statement{parsed.stats.rawFallbackCount === 1 ? '' : 's'} preserved in Raw Python blocks so no code is lost.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!parsed}
              onClick={() => handleAction('template')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              Save Template Only
            </button>
            <button
              type="button"
              disabled={!parsed}
              onClick={() => handleAction('insert')}
              className="flex items-center gap-1.5 rounded-lg border border-[#2563EB]/40 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-blue-100 disabled:opacity-45 dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70 whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Insert into Canvas
            </button>
            <button
              type="button"
              disabled={!parsed}
              onClick={() => handleAction('project')}
              className="flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-45 whitespace-nowrap"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Open as Project
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
