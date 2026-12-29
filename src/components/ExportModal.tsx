import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  Printer,
  Save,
  X,
} from 'lucide-react';
import {
  downloadTextFile,
  generateHighLevelDocMarkdown,
  generateHowToRunMarkdown,
  markdownToPrintableHtml,
  slugifyFilename,
} from '../core/exporters';
import type { GeneratedCodeResult, PyFlowProject } from '../types/pyflow';

type ExportDeliverable = 'py' | 'how-to-run' | 'high-level-doc';
type DocFormat = 'md' | 'html';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: PyFlowProject;
  generated: GeneratedCodeResult;
  onSavePyFlow: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  project,
  generated,
  onSavePyFlow,
}) => {
  const [deliverable, setDeliverable] = useState<ExportDeliverable>('py');
  const [docFormat, setDocFormat] = useState<DocFormat>('md');
  const [copied, setCopied] = useState(false);

  const slug = useMemo(() => slugifyFilename(project.meta.title), [project.meta.title]);
  const howToRunMd = useMemo(
    () => generateHowToRunMarkdown(project, generated),
    [project, generated]
  );
  const howToRunHtml = useMemo(
    () => markdownToPrintableHtml(`How to Run — ${project.meta.title}`, howToRunMd),
    [project.meta.title, howToRunMd]
  );
  const highLevelMd = useMemo(
    () => generateHighLevelDocMarkdown(project, generated),
    [project, generated]
  );
  const highLevelHtml = useMemo(
    () => markdownToPrintableHtml(`Documentation — ${project.meta.title}`, highLevelMd),
    [project.meta.title, highLevelMd]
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

  const activeContent =
    deliverable === 'py'
      ? generated.code
      : deliverable === 'how-to-run'
        ? docFormat === 'md'
          ? howToRunMd
          : howToRunHtml
        : docFormat === 'md'
          ? highLevelMd
          : highLevelHtml;

  const activeFilename =
    deliverable === 'py'
      ? `${slug}.py`
      : deliverable === 'how-to-run'
        ? `${slug}_how_to_run.${docFormat}`
        : `${slug}_documentation.${docFormat}`;

  const activeMime =
    deliverable === 'py'
      ? 'text/x-python;charset=utf-8'
      : docFormat === 'html'
        ? 'text/html;charset=utf-8'
        : 'text/markdown;charset=utf-8';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadAll = () => {
    const ext = docFormat === 'html' ? 'html' : 'md';
    const mime = docFormat === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8';
    const runContent = docFormat === 'html' ? howToRunHtml : howToRunMd;
    const docsContent = docFormat === 'html' ? highLevelHtml : highLevelMd;
    downloadTextFile(`${slug}.py`, generated.code, 'text/x-python;charset=utf-8');
    setTimeout(() => {
      downloadTextFile(`${slug}_how_to_run.${ext}`, runContent, mime);
    }, 150);
    setTimeout(() => {
      downloadTextFile(`${slug}_documentation.${ext}`, docsContent, mime);
    }, 300);
  };

  const handlePrintHtml = () => {
    const html = deliverable === 'how-to-run' ? howToRunHtml : highLevelHtml;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 1200);
      }, 200);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Export Script & Documentation
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Download your standalone Python script, How-to-Run guide, and High-Level documentation in Markdown or printable HTML.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Deliverable Tabs & Format Selector */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'py' as const, label: 'Python Script (.py)', icon: FileCode2 },
              { id: 'how-to-run' as const, label: 'How to Run', icon: FileText },
              { id: 'high-level-doc' as const, label: 'High-Level Docs', icon: BookOpen },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setDeliverable(id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  deliverable === id
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {deliverable !== 'py' && (
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setDocFormat('md')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  docFormat === 'md'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Markdown (.md)
              </button>
              <button
                type="button"
                onClick={() => setDocFormat('html')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  docFormat === 'html'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Printable HTML
              </button>
            </div>
          )}
        </div>

        {/* Preview Area */}
        <div className="min-h-0 flex-1 overflow-hidden bg-slate-50 dark:bg-slate-950/60">
          {deliverable !== 'py' && docFormat === 'html' ? (
            <iframe
              title="HTML document preview"
              srcDoc={activeContent}
              sandbox="allow-modals"
              className="h-full min-h-[380px] w-full border-0 bg-white"
            />
          ) : (
            <pre className="h-full max-h-[440px] overflow-auto p-5 font-mono text-[12px] leading-relaxed text-slate-800 dark:text-slate-200">
              {activeContent}
            </pre>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSavePyFlow}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              Save .pyflow Project
            </button>
            <button
              type="button"
              onClick={handleDownloadAll}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download All 3 ({docFormat === 'html' ? '.py + .html' : '.py + .md'})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {deliverable !== 'py' && docFormat === 'html' && (
              <button
                type="button"
                onClick={handlePrintHtml}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / PDF
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(activeFilename, activeContent, activeMime)}
              className="flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download {activeFilename}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
