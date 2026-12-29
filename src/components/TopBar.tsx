import React, { useEffect, useRef, useState } from 'react';
import {
  Blocks,
  Bug,
  ChevronDown,
  Download,
  FileCode2,
  FilePlus2,
  FileUp,
  FolderOpen,
  Layers,
  LayoutTemplate,
  Moon,
  Play,
  Save,
  Share2,
  Square,
  Sun,
  X,
} from 'lucide-react';
import type { RuntimeStatus } from '../types/pyflow';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface TopBarProps {
  projectTitle: string;
  onChangeTitle: (title: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  runtimeStatus: RuntimeStatus;
  onRun: () => void;
  onStop: () => void;
  onNewProject: () => void;
  onOpenTemplates: () => void;
  onOpenLibraries: () => void;
  onOpenReusableTemplates: () => void;
  onOpenExport: () => void;
  onSavePyFlow: () => void;
  onImportPyFlow: () => void;
  onImportPythonScript: () => void;
  codeOpen: boolean;
  debugOpen: boolean;
  onToggleCode: () => void;
  onToggleDebug: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectTitle,
  onChangeTitle,
  theme,
  onToggleTheme,
  runtimeStatus,
  onRun,
  onStop,
  onNewProject,
  onOpenTemplates,
  onOpenLibraries,
  onOpenReusableTemplates,
  onOpenExport,
  onSavePyFlow,
  onImportPyFlow,
  onImportPythonScript,
  codeOpen,
  debugOpen,
  onToggleCode,
  onToggleDebug,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const isBusy = runtimeStatus === 'loading' || runtimeStatus === 'running';

  useEffect(() => {
    if (!fileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFileMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fileMenuOpen]);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
        {/* Zone 1: Brand Wordmark + Editable Project Name */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <img
              src="/icon.svg"
              alt="PyFlow logo"
              className="h-7 w-7 rounded-md"
              width={28}
              height={28}
            />
            <span className="whitespace-nowrap shrink-0 text-[17px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
              PyFlow
            </span>
          </div>
          <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-700 sm:block" aria-hidden="true" />
          <input
            type="text"
            aria-label="Project title"
            value={projectTitle}
            onChange={(e) => onChangeTitle(e.target.value)}
            className="hidden min-w-0 max-w-[180px] rounded-md bg-transparent px-2 py-1 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus:bg-slate-100 focus:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:focus:bg-slate-800 dark:focus:text-slate-100 sm:block xl:max-w-[230px]"
          />
        </div>

        {/* Zone 2: Streamlined Workspace Actions */}
        <nav className="hidden items-center gap-1 md:flex" aria-label="Workspace actions">
          <div className="relative" ref={fileMenuRef}>
            <button
              type="button"
              onClick={() => setFileMenuOpen((v) => !v)}
              aria-expanded={fileMenuOpen}
              aria-haspopup="menu"
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                fileMenuOpen
                  ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              File
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>

            {fileMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full z-50 mt-1.5 w-48 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onNewProject();
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FilePlus2 className="h-4 w-4 text-slate-400" />
                  New Project
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onOpenTemplates();
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <LayoutTemplate className="h-4 w-4 text-slate-400" />
                  Templates
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onImportPythonScript();
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileUp className="h-4 w-4 text-slate-400" />
                  Import .py Script
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onImportPyFlow();
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FolderOpen className="h-4 w-4 text-slate-400" />
                  Open .pyflow
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onSavePyFlow();
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Save className="h-4 w-4 text-slate-400" />
                  Save .pyflow
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenLibraries}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <Blocks className="h-3.5 w-3.5" />
            Libraries
          </button>
          <button
            type="button"
            onClick={onOpenReusableTemplates}
            title="Manage local reusable templates & functions (.pyflowtpl)"
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <Layers className="h-3.5 w-3.5" />
            Reusable
          </button>
          <button
            type="button"
            onClick={onOpenExport}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <Share2 className="h-3.5 w-3.5" />
            Export
          </button>
        </nav>

        {/* Zone 3: Panel toggles, Theme, Install & Run */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Desktop collapsible panel toggles */}
          <div className="hidden items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 lg:flex">
            <button
              type="button"
              onClick={onToggleCode}
              title={codeOpen ? 'Collapse Code panel' : 'Show Code panel'}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                codeOpen
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Code
            </button>
            <button
              type="button"
              onClick={onToggleDebug}
              title={debugOpen ? 'Collapse Debug panel' : 'Show Debug panel'}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                debugOpen
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Bug className="h-3.5 w-3.5" />
              Debug
            </button>
          </div>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="hidden items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 xl:flex whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Install
            </button>
          )}
          {!isInstalled && !isInstallable && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="hidden items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:flex whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Install
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {isBusy ? (
            <button
              type="button"
              onClick={onStop}
              className="flex h-8 items-center gap-1.5 rounded-md bg-rose-600 px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-rose-700 whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={onRun}
              className="flex h-8 items-center gap-1.5 rounded-md bg-[#2563EB] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Run
            </button>
          )}
        </div>
      </header>

      {/* Mobile secondary action strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900 md:hidden">
        <button
          type="button"
          onClick={onNewProject}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          New
        </button>
        <button
          type="button"
          onClick={onOpenTemplates}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Templates
        </button>
        <button
          type="button"
          onClick={onOpenLibraries}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Libraries
        </button>
        <button
          type="button"
          onClick={onOpenReusableTemplates}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Reusable
        </button>
        <button
          type="button"
          onClick={onImportPythonScript}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Import .py
        </button>
        <button
          type="button"
          onClick={onImportPyFlow}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Open
        </button>
        <button
          type="button"
          onClick={onSavePyFlow}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Save
        </button>
        <button
          type="button"
          onClick={onOpenExport}
          className="rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          Export
        </button>
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Install PyFlow on iOS
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              1. Tap the <strong>Share</strong> icon in Safari.<br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-lg bg-[#2563EB] py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
