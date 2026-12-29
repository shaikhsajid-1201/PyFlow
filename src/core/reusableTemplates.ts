import type {
  BlockInstance,
  ReusableTemplate,
  ReusableTemplateKind,
  ReusableTemplatePack,
} from '../types/pyflow';
import { downloadTextFile, slugifyFilename } from './exporters';
import { cloneBlockSubtree, countAllBlocks, createId } from './treeUtils';

const TEMPLATES_STORAGE_KEY = 'pyflow_reusable_templates_v1';

function detectKind(block: BlockInstance): ReusableTemplateKind {
  if (block.defId === 'flow_phase') return 'phase';
  if (block.defId === 'func_def' || block.defId === 'async_func_def' || block.defId === 'class_def') {
    return 'function';
  }
  return 'block';
}

function stripInstanceMetadata(block: BlockInstance): BlockInstance {
  const clean: BlockInstance = {
    ...block,
    params: { ...block.params },
  };
  delete clean.position;
  delete clean.breakpoint;
  if (clean.body) clean.body = clean.body.map(stripInstanceMetadata);
  if (clean.elseBody) clean.elseBody = clean.elseBody.map(stripInstanceMetadata);
  if (clean.exceptBody) clean.exceptBody = clean.exceptBody.map(stripInstanceMetadata);
  if (clean.finallyBody) clean.finallyBody = clean.finallyBody.map(stripInstanceMetadata);
  if (clean.elifBranches) {
    clean.elifBranches = clean.elifBranches.map((br) => ({
      ...br,
      body: br.body.map(stripInstanceMetadata),
    }));
  }
  return clean;
}

function createStarterTemplates(): ReusableTemplate[] {
  const now = new Date().toISOString();
  const csvPhase: BlockInstance = {
    id: createId('tpl'),
    defId: 'flow_phase',
    params: {
      title: 'Load & Validate CSV',
      description: 'Reads a CSV safely and prints row count.',
      color: '#0D9488',
    },
    body: [
      { id: createId('tpl'), defId: 'var_set', params: { name: 'input_path', value: '"sales.csv"' } },
      {
        id: createId('tpl'),
        defId: 'try_except',
        params: { excType: 'FileNotFoundError as err' },
        body: [
          { id: createId('tpl'), defId: 'csv_read_dicts', params: { target: 'rows', path: 'sales.csv' } },
          { id: createId('tpl'), defId: 'print_stmt', params: { value: 'f"Loaded {len(rows)} rows"' } },
        ],
        exceptBody: [
          { id: createId('tpl'), defId: 'var_set', params: { name: 'rows', value: '[]' } },
          { id: createId('tpl'), defId: 'print_stmt', params: { value: 'f"Missing file: {err}"' } },
        ],
        finallyBody: [],
      },
    ],
  };

  const summaryFn: BlockInstance = {
    id: createId('tpl'),
    defId: 'func_def',
    params: {
      name: 'summarize_amounts',
      params: 'rows, column="amount"',
      docstring: 'Computes count, total, and rounded average for a numeric column.',
    },
    body: [
      {
        id: createId('tpl'),
        defId: 'list_comp',
        params: {
          target: 'values',
          expr: 'float(r[column])',
          item: 'r',
          source: 'rows',
          condition: '',
        },
      },
      { id: createId('tpl'), defId: 'math_aggregate', params: { target: 'total', func: 'sum', source: 'values' } },
      { id: createId('tpl'), defId: 'var_set', params: { name: 'avg', value: 'round(total / len(values), 2) if values else 0.0' } },
      {
        id: createId('tpl'),
        defId: 'func_return',
        params: { value: '{"count": len(values), "total": round(total, 2), "average": avg}' },
      },
    ],
  };

  return [
    {
      id: createId('rtpl'),
      name: 'Load & Validate CSV',
      description: 'Reusable phase that reads a CSV inside a try/except guard and prints row counts.',
      kind: 'phase',
      tags: ['csv', 'io', 'phase'],
      block: csvPhase,
      stepCount: countAllBlocks([csvPhase]),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('rtpl'),
      name: 'summarize_amounts()',
      description: 'Reusable helper function that returns count, total, and average for any numeric column.',
      kind: 'function',
      tags: ['math', 'stats', 'function'],
      block: summaryFn,
      stepCount: countAllBlocks([summaryFn]),
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function loadSavedTemplates(): ReusableTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as ReusableTemplate[];
      }
    }
  } catch {
    // Fall back to starter library
  }
  const starters = createStarterTemplates();
  persistSavedTemplates(starters);
  return starters;
}

export function persistSavedTemplates(templates: ReusableTemplate[]): void {
  try {
    localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // Ignore quota errors
  }
}

export function createTemplateFromBlock(
  sourceBlock: BlockInstance,
  meta: { name: string; description: string; tags: string[] }
): ReusableTemplate {
  const now = new Date().toISOString();
  const cleanBlock = stripInstanceMetadata(cloneBlockSubtree(sourceBlock));
  return {
    id: createId('rtpl'),
    name: meta.name.trim() || sourceBlock.params.title || sourceBlock.params.name || sourceBlock.defId,
    description: meta.description.trim(),
    kind: detectKind(cleanBlock),
    tags: meta.tags.map((t) => t.trim()).filter(Boolean),
    block: cleanBlock,
    stepCount: countAllBlocks([cleanBlock]),
    createdAt: now,
    updatedAt: now,
  };
}

export function createBlankReusableTemplate(kind: 'phase' | 'function'): ReusableTemplate {
  const now = new Date().toISOString();
  const block: BlockInstance =
    kind === 'phase'
      ? {
          id: createId('tpl'),
          defId: 'flow_phase',
          params: {
            title: 'Reusable Phase',
            description: 'Describe what this automation phase does.',
            color: '#4F46E5',
          },
          body: [],
        }
      : {
          id: createId('tpl'),
          defId: 'func_def',
          params: {
            name: 'my_helper',
            params: 'data',
            docstring: 'Reusable helper function.',
          },
          body: [
            { id: createId('tpl'), defId: 'func_return', params: { value: 'data' } },
          ],
        };

  return {
    id: createId('rtpl'),
    name: kind === 'phase' ? 'Reusable Phase' : 'my_helper()',
    description:
      kind === 'phase'
        ? 'Blank phase ready to be filled and dropped into any project.'
        : 'Blank helper function template.',
    kind,
    tags: [kind],
    block,
    stepCount: countAllBlocks([block]),
    createdAt: now,
    updatedAt: now,
  };
}

export function instantiateTemplate(template: ReusableTemplate): BlockInstance {
  const cloned = cloneBlockSubtree(template.block);
  delete cloned.position;
  return cloned;
}

export function serializeTemplatePack(templates: ReusableTemplate[]): string {
  const pack: ReusableTemplatePack = {
    format: 'pyflowtpl',
    version: 1,
    exportedAt: new Date().toISOString(),
    templates,
  };
  return JSON.stringify(pack, null, 2);
}

export function parseTemplatePack(raw: string): ReusableTemplate[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('This .pyflowtpl file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid .pyflowtpl file format.');
  }

  const obj = parsed as Partial<ReusableTemplatePack> & Partial<ReusableTemplate>;
  let items: unknown[] | null = null;
  if (obj.format === 'pyflowtpl' && Array.isArray(obj.templates)) {
    items = obj.templates;
  } else if (obj.block && typeof obj.name === 'string') {
    items = [obj];
  }

  if (!items || items.length === 0) {
    throw new Error('No reusable templates found in this .pyflowtpl file.');
  }

  const now = new Date().toISOString();
  const imported: ReusableTemplate[] = [];
  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Partial<ReusableTemplate>;
    if (!item.block || typeof item.block !== 'object' || typeof item.block.defId !== 'string') {
      continue;
    }
    const cleanBlock = stripInstanceMetadata(cloneBlockSubtree(item.block as BlockInstance));
    imported.push({
      id: createId('rtpl'),
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : cleanBlock.defId,
      description: typeof item.description === 'string' ? item.description : '',
      kind:
        item.kind === 'phase' || item.kind === 'function' || item.kind === 'block'
          ? item.kind
          : detectKind(cleanBlock),
      tags: Array.isArray(item.tags)
        ? item.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [],
      block: cleanBlock,
      stepCount: countAllBlocks([cleanBlock]),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : now,
      updatedAt: now,
    });
  }

  if (imported.length === 0) {
    throw new Error('The .pyflowtpl file contained no valid block definitions.');
  }
  return imported;
}

export function downloadTemplateFile(template: ReusableTemplate): void {
  const filename = `${slugifyFilename(template.name)}.pyflowtpl`;
  downloadTextFile(filename, serializeTemplatePack([template]), 'application/json;charset=utf-8');
}

export function downloadTemplatePackFile(templates: ReusableTemplate[], packName = 'pyflow-templates'): void {
  const filename = `${slugifyFilename(packName)}.pyflowtpl`;
  downloadTextFile(filename, serializeTemplatePack(templates), 'application/json;charset=utf-8');
}
