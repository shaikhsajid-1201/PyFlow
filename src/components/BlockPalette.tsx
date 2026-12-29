import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2, Layers, Plus, Search, Upload } from 'lucide-react';
import { CATEGORY_META, CATEGORY_ORDER, CORE_BLOCKS } from '../core/blockCatalog';
import type { BlockCategory, BlockDef, LibraryRecord, ReusableTemplate } from '../types/pyflow';

interface BlockPaletteProps {
  libraries: LibraryRecord[];
  savedTemplates: ReusableTemplate[];
  onQuickAdd: (def: BlockDef) => void;
  onInsertTemplate: (tpl: ReusableTemplate) => void;
  onStartDrag: (id: string) => void;
  onEndDrag: () => void;
  onOpenLibraryImporter: () => void;
  onOpenReusableTemplates: () => void;
}

export const BlockPalette: React.FC<BlockPaletteProps> = ({
  libraries,
  savedTemplates,
  onQuickAdd,
  onInsertTemplate,
  onStartDrag,
  onEndDrag,
  onOpenLibraryImporter,
  onOpenReusableTemplates,
}) => {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<BlockCategory | 'all' | 'saved'>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const customBlocks = useMemo(() => {
    const out: BlockDef[] = [];
    for (const lib of libraries) {
      if (lib.enabled) out.push(...lib.blocks);
    }
    return out;
  }, [libraries]);

  const allBlocks = useMemo(() => [...CORE_BLOCKS, ...customBlocks], [customBlocks]);

  const filteredTemplates = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'saved') return [];
    const q = query.trim().toLowerCase();
    return savedTemplates.filter((t) => {
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [savedTemplates, query, activeCategory]);

  const filteredByCategory = useMemo(() => {
    if (activeCategory === 'saved') return {};
    const q = query.trim().toLowerCase();
    const groups: Partial<Record<BlockCategory, BlockDef[]>> = {};

    for (const def of allBlocks) {
      if (activeCategory !== 'all' && def.category !== activeCategory) continue;
      if (
        q &&
        !def.label.toLowerCase().includes(q) &&
        !def.description.toLowerCase().includes(q) &&
        !(def.signature?.toLowerCase().includes(q)) &&
        !def.category.toLowerCase().includes(q)
      ) {
        continue;
      }
      if (!groups[def.category]) groups[def.category] = [];
      groups[def.category]!.push(def);
    }
    return groups;
  }, [allBlocks, query, activeCategory]);

  const toggleGroup = (cat: string) => {
    setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const visibleCategories = CATEGORY_ORDER.filter((cat) => (filteredByCategory[cat]?.length ?? 0) > 0);

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Header & Search */}
      <div className="shrink-0 space-y-2.5 border-b border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
            Pipeline Nodes
          </h2>
          <button
            type="button"
            onClick={onOpenLibraryImporter}
            className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#2563EB]/40 hover:bg-blue-50 hover:text-[#2563EB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-blue-950/40 dark:hover:text-blue-300 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3 w-3" />
            Import Lib
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search blocks or functions..."
            aria-label="Search blocks"
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:focus:bg-slate-800"
          />
        </div>

        {/* Category Filter Select */}
        <select
          aria-label="Filter blocks by category"
          value={activeCategory}
          onChange={(e) => setActiveCategory(e.target.value as BlockCategory | 'all' | 'saved')}
          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2563EB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:focus:bg-slate-800"
        >
          <option value="all">All Categories ({allBlocks.length + savedTemplates.length})</option>
          <option value="saved">Saved Templates ({savedTemplates.length})</option>
          {CATEGORY_ORDER.filter((c) => c !== 'library' || customBlocks.length > 0).map((cat) => {
            const count = allBlocks.filter((b) => b.category === cat).length;
            return (
              <option key={cat} value={cat}>
                {CATEGORY_META[cat].label} ({count})
              </option>
            );
          })}
        </select>
      </div>

      {/* Block List */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2.5 space-y-2">
        {/* Draggable Saved Reusable Templates Section */}
        {filteredTemplates.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between px-1.5 py-1">
              <button
                type="button"
                onClick={() => toggleGroup('__saved__')}
                className="flex min-w-0 items-center gap-2 text-left"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500" aria-hidden="true" />
                <span className="truncate text-[12px] font-semibold text-slate-700 dark:text-slate-200">
                  Saved Templates
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {filteredTemplates.length}
                </span>
                {collapsed.__saved__ && !query.trim() && activeCategory === 'all' ? (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={onOpenReusableTemplates}
                className="text-[10.5px] font-medium text-[#2563EB] hover:underline whitespace-nowrap"
              >
                Manage
              </button>
            </div>
            {!(Boolean(collapsed.__saved__) && !query.trim() && activeCategory === 'all') && (
              <div className="space-y-1 pl-1">
                {filteredTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'application/x-pyflow-block',
                        JSON.stringify({ source: 'template', templateId: tpl.id })
                      );
                      e.dataTransfer.effectAllowed = 'copy';
                      onStartDrag(tpl.id);
                    }}
                    onDragEnd={onEndDrag}
                    title={tpl.description || tpl.name}
                    className="group flex cursor-grab items-start justify-between gap-2 rounded-lg border border-indigo-200/70 bg-indigo-50/40 px-2.5 py-2 transition-colors hover:border-indigo-300 hover:bg-indigo-50 active:cursor-grabbing dark:border-indigo-900/60 dark:bg-indigo-950/25 dark:hover:border-indigo-800"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {tpl.kind === 'phase' ? (
                          <Layers className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                        ) : (
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                        )}
                        <span className="truncate text-[12.5px] font-medium text-slate-800 dark:text-slate-100">
                          {tpl.name}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {tpl.stepCount} {tpl.stepCount === 1 ? 'step' : 'steps'} · {tpl.description || tpl.kind}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInsertTemplate(tpl);
                      }}
                      aria-label={`Insert template ${tpl.name}`}
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-indigo-500 transition-colors hover:bg-indigo-100 hover:text-indigo-800 dark:hover:bg-indigo-900/60 dark:hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {visibleCategories.length === 0 && filteredTemplates.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              No matching blocks
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Try another keyword or import a Python library.
            </p>
            <button
              type="button"
              onClick={onOpenLibraryImporter}
              className="mt-3 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
            >
              Import Library
            </button>
          </div>
        ) : (
          visibleCategories.map((cat) => {
            const meta = CATEGORY_META[cat];
            const defs = filteredByCategory[cat] ?? [];
            const isClosed = Boolean(collapsed[cat]) && !query.trim() && activeCategory === 'all';
            return (
              <div key={cat} className="space-y-1">
                <button
                  type="button"
                  onClick={() => toggleGroup(cat)}
                  className="flex w-full items-center justify-between rounded-md px-1.5 py-1 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.accentHex }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[12px] font-semibold text-slate-700 dark:text-slate-200">
                      {meta.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-400">
                    <span className="text-[11px] font-mono tabular-nums">{defs.length}</span>
                    {isClosed ? (
                      <ChevronRight className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </div>
                </button>

                {!isClosed && (
                  <div className="space-y-1 pl-1">
                    {defs.map((def) => (
                      <div
                        key={def.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/x-pyflow-block',
                            JSON.stringify({ source: 'palette', defId: def.id })
                          );
                          e.dataTransfer.effectAllowed = 'copy';
                          onStartDrag(def.id);
                        }}
                        onDragEnd={onEndDrag}
                        className="group flex cursor-grab items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 transition-colors hover:border-slate-300 hover:bg-slate-50 active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/70"
                        title={def.description}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[12.5px] font-medium text-slate-800 dark:text-slate-100">
                              {def.label}
                            </span>
                            {def.kind === 'container' && (
                              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                block
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {def.signature ? def.signature : def.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickAdd(def);
                          }}
                          aria-label={`Add ${def.label} block`}
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-white"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Subtle footer CTA for importing libraries */}
      {customBlocks.length === 0 && (
        <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
            <strong>Pandas</strong> &amp; <strong>NumPy</strong> are built in. Save reusable <span className="font-mono">.pyflowtpl</span> templates or click <strong>Import Lib</strong> for custom <span className="font-mono">.py</span> modules.
          </p>
        </div>
      )}
    </aside>
  );
};
