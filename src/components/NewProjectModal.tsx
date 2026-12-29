import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { createBlankProject, createPandasNumpyTemplate, createSalesReportTemplate } from '../core/templates';
import type { PyFlowProject } from '../types/pyflow';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateProject: (project: PyFlowProject) => void;
}

type StarterKind = 'blank' | 'pandas-numpy' | 'csv';

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  onClose,
  onCreateProject,
}) => {
  const [title, setTitle] = useState('New Automation Pipeline');
  const [description, setDescription] = useState('');
  const [starter, setStarter] = useState<StarterKind>('blank');

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const base =
      starter === 'pandas-numpy'
        ? createPandasNumpyTemplate()
        : starter === 'csv'
          ? createSalesReportTemplate()
          : createBlankProject();
    const now = new Date().toISOString();
    onCreateProject({
      ...base,
      meta: {
        ...base.meta,
        title: title.trim() || 'Untitled Pipeline',
        description: description.trim() || base.meta.description,
        createdAt: now,
        updatedAt: now,
      },
    });
    setTitle('New Automation Pipeline');
    setDescription('');
    setStarter('blank');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleCreate}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Create New Project
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Start a clean <span className="font-mono">.pyflow</span> automation pipeline.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new project dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <label className="block space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            Project name
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Monthly Sales Cleaner"
              autoFocus
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            Description (used in exported documentation)
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe what this automation does..."
              className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </label>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Starting setup
            </span>
            <div className="grid grid-cols-1 gap-2">
              {[
                { id: 'blank' as const, label: 'Blank Pipeline', desc: 'Empty flow ready for your own nodes.' },
                { id: 'pandas-numpy' as const, label: 'Pandas & NumPy Starter', desc: 'Pre-wired DataFrame & NumPy analytics pipeline.' },
                { id: 'csv' as const, label: 'Pure Python CSV Summarizer', desc: 'Standard library CSV & JSON automation.' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStarter(opt.id)}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    starter === opt.id
                      ? 'border-[#2563EB] bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/35'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {opt.label}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Create Project
          </button>
        </div>
      </form>
    </div>
  );
};
