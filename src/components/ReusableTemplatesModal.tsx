import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Box,
  Download,
  FileCode2,
  FileUp,
  FolderOpen,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ReusableTemplate, ReusableTemplateKind } from '../types/pyflow';
import {
  downloadTemplateFile,
  downloadTemplatePackFile,
  parseTemplatePack,
} from '../core/reusableTemplates';

interface ReusableTemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  templates: ReusableTemplate[];
  activeScopeLabel: string;
  onInsertTemplate: (tpl: ReusableTemplate) => void;
  onAddTemplates: (tpls: ReusableTemplate[]) => void;
  onCreateBlank: (kind: 'phase' | 'function') => void;
  onUpdateTemplate: (id: string, patch: Partial<Pick<ReusableTemplate, 'name' | 'description' | 'tags'>>) => void;
  onDeleteTemplate: (id: string) => void;
  onImportPythonScript?: () => void;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

export const ReusableTemplatesModal: React.FC<ReusableTemplatesModalProps> = ({
  isOpen,
  onClose,
  templates,
  activeScopeLabel,
  onInsertTemplate,
  onAddTemplates,
  onCreateBlank,
  onUpdateTemplate,
  onDeleteTemplate,
  onImportPythonScript,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | ReusableTemplateKind>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTags, setEditTags] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (kindFilter !== 'all' && t.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [templates, query, kindFilter]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseTemplatePack(text);
      onAddTemplates(imported);
      onNotify(`Imported ${imported.length} reusable ${imported.length === 1 ? 'template' : 'templates'} from ${file.name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to import .pyflowtpl file.', 'err');
    } finally {
      e.target.value = '';
    }
  };

  const startEdit = (tpl: ReusableTemplate) => {
    setEditingId(tpl.id);
    setEditName(tpl.name);
    setEditDesc(tpl.description);
    setEditTags(tpl.tags.join(', '));
  };

  const commitEdit = () => {
    if (!editingId) return;
    if (editName.trim()) {
      onUpdateTemplate(editingId, {
        name: editName.trim(),
        description: editDesc.trim(),
        tags: editTags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
    }
    setEditingId(null);
  };

  const renderKindIcon = (kind: ReusableTemplateKind) => {
    if (kind === 'phase') return <Layers className="h-4 w-4 text-[#2563EB]" />;
    if (kind === 'function') return <FileCode2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />;
    return <Box className="h-4 w-4 text-slate-500" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Reusable Templates & Functions
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Saved locally as <span className="font-mono">.pyflowtpl</span> files. Insert straight into{' '}
              <span className="font-medium text-slate-700 dark:text-slate-200">{activeScopeLabel}</span> or drag from the palette.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Actions Bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="relative flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search saved templates..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as 'all' | ReusableTemplateKind)}
              aria-label="Filter template type"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">All ({templates.length})</option>
              <option value="phase">Phases</option>
              <option value="function">Functions</option>
              <option value="block">Blocks</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={fileRef}
              type="file"
              accept=".pyflowtpl,.json"
              className="hidden"
              onChange={handleImportFile}
            />
            {onImportPythonScript && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onImportPythonScript();
                }}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                <FileUp className="h-3.5 w-3.5" />
                Upload .py
              </button>
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Import .pyflowtpl
            </button>
            <button
              type="button"
              disabled={templates.length === 0}
              onClick={() => {
                downloadTemplatePackFile(templates, 'pyflow-reusable-library');
                onNotify('Exported template pack (.pyflowtpl)');
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export All
            </button>
          </div>
        </div>

        {/* Create Blank Quick Row */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-5 py-2.5 text-xs dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">
            Save any node from the canvas via its <strong>⋯ → Save as Template</strong> menu, or start blank:
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onCreateBlank('phase')}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#2563EB] hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              New Phase
            </button>
            <button
              type="button"
              onClick={() => onCreateBlank('function')}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Function
            </button>
          </div>
        </div>

        {/* Templates List */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 py-12 text-center dark:border-slate-700">
              <Upload className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                No matching reusable templates
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Import a <span className="font-mono">.pyflowtpl</span> file from your desktop or save any node/phase on the canvas.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {filtered.map((tpl) => {
                const isEditing = editingId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                        <textarea
                          rows={2}
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          className="w-full resize-none rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        />
                        <input
                          type="text"
                          value={editTags}
                          onChange={(e) => setEditTags(e.target.value)}
                          placeholder="tags, comma separated"
                          className="w-full rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={commitEdit}
                            className="rounded-md bg-[#2563EB] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              {renderKindIcon(tpl.kind)}
                              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {tpl.name}
                              </h3>
                            </div>
                            <span className="shrink-0 text-[11px] font-mono tabular-nums text-slate-400">
                              {tpl.stepCount} {tpl.stepCount === 1 ? 'step' : 'steps'}
                            </span>
                          </div>
                          {tpl.description && (
                            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                              {tpl.description}
                            </p>
                          )}
                          {tpl.tags.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5 text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                              {tpl.tags.slice(0, 4).map((tag) => (
                                <span key={tag}>#{tag}</span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                downloadTemplateFile(tpl);
                                onNotify(`Exported ${tpl.name}.pyflowtpl`);
                              }}
                              title="Download as .pyflowtpl file"
                              aria-label={`Export ${tpl.name}`}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(tpl)}
                              title="Edit details"
                              aria-label={`Edit ${tpl.name}`}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTemplate(tpl.id)}
                              title="Delete template"
                              aria-label={`Delete ${tpl.name}`}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              onInsertTemplate(tpl);
                              onClose();
                            }}
                            className="flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Insert
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
