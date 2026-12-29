import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Download, Layers, X } from 'lucide-react';
import type { BlockInstance } from '../types/pyflow';
import { countAllBlocks } from '../core/treeUtils';

interface SaveTemplateModalProps {
  block: BlockInstance | null;
  blockLabel: string;
  onClose: () => void;
  onSave: (meta: {
    name: string;
    description: string;
    tags: string[];
    downloadFile: boolean;
  }) => void;
}

export const SaveTemplateModal: React.FC<SaveTemplateModalProps> = ({
  block,
  blockLabel,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [downloadFile, setDownloadFile] = useState(true);

  useEffect(() => {
    if (!block) return;
    const defaultName =
      block.defId === 'flow_phase'
        ? block.params.title || 'Reusable Phase'
        : block.defId === 'func_def' || block.defId === 'async_func_def'
          ? `${block.params.name || 'my_function'}()`
          : block.defId === 'class_def'
            ? block.params.name || 'MyClass'
            : blockLabel;
    setName(defaultName);
    setDescription(block.params.description || block.params.docstring || '');
    const defaultTag =
      block.defId === 'flow_phase'
        ? 'phase'
        : block.defId === 'func_def' || block.defId === 'async_func_def' || block.defId === 'class_def'
          ? 'function'
          : 'block';
    setTagsText(defaultTag);
    setDownloadFile(true);
  }, [block, blockLabel]);

  if (!block) return null;

  const stepCount = countAllBlocks([block]);
  const kindLabel =
    block.defId === 'flow_phase'
      ? 'Phase'
      : block.defId === 'func_def' || block.defId === 'async_func_def' || block.defId === 'class_def'
        ? 'Function'
        : 'Block';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    onSave({ name: name.trim(), description: description.trim(), tags, downloadFile });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <BookmarkPlus className="h-4.5 w-4.5 text-[#2563EB]" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Save as Reusable {kindLabel}
              </h2>
              <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                Includes {stepCount} {stepCount === 1 ? 'step' : 'steps'} · Saved to local library
              </p>
            </div>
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

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Template Name
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Load & Clean Sales CSV"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this reusable phase or function do?"
              className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Tags (comma separated)
            </label>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="csv, pandas, cleanup"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
            <input
              type="checkbox"
              checked={downloadFile}
              onChange={(e) => setDownloadFile(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-100">
                <Download className="h-3.5 w-3.5 text-slate-500" />
                Also save <span className="font-mono">.pyflowtpl</span> file to desktop
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Import it anytime in other scripts or share with your team.
              </p>
            </div>
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <Layers className="h-3.5 w-3.5" />
              Save Template
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
