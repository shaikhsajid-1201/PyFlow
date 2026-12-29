export type BlockCategory =
  | 'flow'
  | 'variables'
  | 'data'
  | 'text'
  | 'math'
  | 'pandas'
  | 'numpy'
  | 'functions'
  | 'files'
  | 'errors'
  | 'utilities'
  | 'library';

export type ParamKind =
  | 'string'
  | 'number'
  | 'boolean'
  | 'expr'
  | 'variable'
  | 'select'
  | 'multiline'
  | 'name';

export interface BlockParamDef {
  key: string;
  label: string;
  kind: ParamKind;
  defaultValue: string;
  placeholder?: string;
  options?: Array<{ label: string; value: string }>;
  optional?: boolean;
  help?: string;
}

export interface ModuleImportRef {
  module: string;
  alias?: string;
  symbol?: string;
}

export interface BlockDef {
  id: string;
  label: string;
  category: BlockCategory;
  kind: 'statement' | 'container';
  description: string;
  params: BlockParamDef[];
  hasElse?: boolean;
  hasElif?: boolean;
  hasExcept?: boolean;
  hasFinally?: boolean;
  moduleImport?: ModuleImportRef | ModuleImportRef[];
  libraryId?: string;
  isCustom?: boolean;
  signature?: string;
  docstring?: string;
  returnsValue?: boolean;
  /** Template metadata for dynamically generated library blocks */
  callTemplate?: {
    target: string; // e.g., "json.dumps" or "math.sqrt"
    argKeys: string[];
    kwargKeys?: string[];
    isClass?: boolean;
    assignToKey?: string;
    isConstant?: boolean;
    constantExpr?: string;
  };
  /** Visual summary formatter for compact display */
  summary?: (params: Record<string, string>) => string;
}

export interface ElifBranch {
  id: string;
  condition: string;
  body: BlockInstance[];
}

export interface BlockInstance {
  id: string;
  defId: string;
  params: Record<string, string>;
  body?: BlockInstance[];
  elifBranches?: ElifBranch[];
  elseBody?: BlockInstance[];
  exceptBody?: BlockInstance[];
  finallyBody?: BlockInstance[];
  breakpoint?: boolean;
  disabled?: boolean;
  collapsed?: boolean;
  note?: string;
  position?: { x: number; y: number };
}

export interface LibraryRecord {
  id: string;
  name: string;
  source: 'stdlib' | 'file' | 'paste' | 'micropip';
  pipPackage?: string;
  description: string;
  rawCode?: string;
  enabled: boolean;
  blocks: BlockDef[];
  addedAt: string;
}

export interface VirtualFile {
  id: string;
  name: string;
  content: string;
  updatedAt: string;
}

export interface ProjectMeta {
  title: string;
  description: string;
  author: string;
  pythonVersion: string;
  createdAt: string;
  updatedAt: string;
}

export interface PyFlowProject {
  format: 'pyflow';
  version: 1;
  meta: ProjectMeta;
  variables: string[];
  libraries: LibraryRecord[];
  files: VirtualFile[];
  blocks: BlockInstance[];
  stdinText: string;
}

export interface CodeLineMapping {
  line: number;
  blockId: string | null;
  text: string;
}

export interface GeneratedCodeResult {
  code: string;
  lines: CodeLineMapping[];
  imports: string[];
  blockLineRanges: Record<string, { start: number; end: number }>;
  usedModules: string[];
  usedPipPackages: string[];
}

export interface DebugLogEntry {
  id: string;
  stream: 'stdout' | 'stderr' | 'system' | 'input';
  text: string;
  timestamp: string;
}

export interface TraceFrame {
  step: number;
  line: number;
  blockId: string | null;
  funcName: string;
  locals: Record<string, string>;
}

export interface DebugError {
  type: string;
  message: string;
  line: number | null;
  column: number | null;
  blockId: string | null;
  traceback: string;
  hint: string;
}

export type RuntimeStatus =
  | 'idle'
  | 'loading'
  | 'running'
  | 'paused'
  | 'completed'
  | 'error'
  | 'stopped';

export interface ParsedSymbol {
  kind: 'function' | 'class' | 'method' | 'constant';
  name: string;
  className?: string;
  args: Array<{ name: string; defaultValue?: string; kind?: string }>;
  docstring: string;
  signature: string;
  returnType?: string;
}

export type ReusableTemplateKind = 'phase' | 'function' | 'block';

export interface ReusableTemplate {
  id: string;
  name: string;
  description: string;
  kind: ReusableTemplateKind;
  tags: string[];
  block: BlockInstance;
  stepCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReusableTemplatePack {
  format: 'pyflowtpl';
  version: 1;
  exportedAt: string;
  templates: ReusableTemplate[];
}

export type PaletteDragPayload =
  | { source: 'palette'; defId: string }
  | { source: 'canvas'; blockId: string }
  | { source: 'template'; templateId: string };

export type DropSlotTarget = {
  containerId: string | null; // null = root
  slot: 'root' | 'body' | 'elseBody' | 'exceptBody' | 'finallyBody' | 'elif';
  elifId?: string;
  index: number;
};

export interface CategoryMeta {
  id: BlockCategory;
  label: string;
  description: string;
  /** Accessible dot/stripe/tint classes for category recognition */
  accentHex: string;
  softBgLight: string;
  softBgDark: string;
  textLight: string;
  textDark: string;
  borderLight: string;
  borderDark: string;
}
