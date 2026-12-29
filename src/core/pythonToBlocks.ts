import type { BlockInstance, ReusableTemplate } from '../types/pyflow';
import { countAllBlocks, createId } from './treeUtils';
import { createTemplateFromBlock } from './reusableTemplates';

export interface PythonImportStats {
  lineCount: number;
  totalBlocks: number;
  phaseCount: number;
  functionCount: number;
  classCount: number;
  rawFallbackCount: number;
  strippedImports: string[];
}

export interface PythonImportResult {
  blocks: BlockInstance[];
  suggestedTitle: string;
  suggestedDescription: string;
  stats: PythonImportStats;
}

export interface PythonImportOptions {
  fileName?: string;
  groupIntoPhases?: boolean;
}

const AUTO_MANAGED_IMPORTS = new Set([
  'pandas',
  'numpy',
  'csv',
  'json',
  're',
  'math',
  'random',
  'time',
  'datetime',
  'pathlib',
  'collections',
  'hashlib',
  'sqlite3',
]);

const PHASE_COLORS = [
  '#2563EB',
  '#4F46E5',
  '#0D9488',
  '#059669',
  '#D97706',
  '#E11D48',
  '#475569',
];

const VALID_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

interface RawStatement {
  indent: number;
  lines: string[]; // First line + continuation lines (trimmed of outer newline)
  rawText: string;
}

function makeBlock(
  defId: string,
  params: Record<string, string>,
  extras?: Partial<Pick<BlockInstance, 'body' | 'elseBody' | 'exceptBody' | 'finallyBody' | 'elifBranches' | 'collapsed'>>
): BlockInstance {
  return {
    id: createId('blk'),
    defId,
    params,
    ...extras,
  };
}

function getIndent(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === ' ') count += 1;
    else if (ch === '\t') count += 4;
    else break;
  }
  return count;
}

/**
 * Counts unclosed brackets/parens/braces and tracks triple-quoted string state
 * so multi-line Python statements stay grouped cleanly.
 */
function updateParseState(
  line: string,
  state: { depth: number; tripleQuote: string | null }
): void {
  let i = 0;
  let singleQuote: string | null = null;
  while (i < line.length) {
    const ch = line[i];
    const next3 = line.slice(i, i + 3);

    if (state.tripleQuote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (next3 === state.tripleQuote) {
        state.tripleQuote = null;
        i += 3;
        continue;
      }
      i += 1;
      continue;
    }

    if (singleQuote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === singleQuote) singleQuote = null;
      i += 1;
      continue;
    }

    if (ch === '#') break; // rest of line is comment
    if (next3 === '"""' || next3 === "'''") {
      state.tripleQuote = next3;
      i += 3;
      continue;
    }
    if (ch === '"' || ch === "'") {
      singleQuote = ch;
      i += 1;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') state.depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') state.depth = Math.max(0, state.depth - 1);
    i += 1;
  }
}

/**
 * Groups physical source lines into logical statements respecting indentation,
 * multi-line brackets, backslash continuations, and triple-quoted strings.
 */
function tokenizeStatements(source: string): RawStatement[] {
  const physical = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out: RawStatement[] = [];
  let i = 0;

  while (i < physical.length) {
    const line = physical[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const indent = getIndent(line);
    const lines: string[] = [line];
    const state = { depth: 0, tripleQuote: null as string | null };
    updateParseState(line, state);

    let continues =
      state.depth > 0 ||
      state.tripleQuote !== null ||
      (trimmed.endsWith('\\') && !trimmed.startsWith('#'));

    while (continues && i + 1 < physical.length) {
      i += 1;
      const nextLine = physical[i];
      lines.push(nextLine);
      updateParseState(nextLine, state);
      const nextTrim = nextLine.trim();
      continues =
        state.depth > 0 ||
        state.tripleQuote !== null ||
        (nextTrim.endsWith('\\') && !nextTrim.startsWith('#'));
    }

    out.push({
      indent,
      lines,
      rawText: lines.map((l) => l.slice(Math.min(indent, getIndent(l)))).join('\n'),
    });
    i += 1;
  }

  return out;
}

function unquotePyString(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"""') && s.endsWith('"""')) || (s.startsWith("'''") && s.endsWith("'''"))) {
    return s.slice(3, -3).trim();
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }
  return s;
}

function isQuotedLiteral(s: string): boolean {
  const t = s.trim();
  return (
    (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) ||
    (t.length >= 2 && t.startsWith("'") && t.endsWith("'"))
  );
}

/** Splits top-level comma-separated arguments respecting nested parens/brackets/quotes. */
function splitTopLevelArgs(argStr: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < argStr.length; i += 1) {
    const ch = argStr[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < argStr.length) {
        cur += argStr[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      cur += ch;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseKwargs(args: string[]): { positional: string[]; named: Record<string, string> } {
  const positional: string[] = [];
  const named: Record<string, string> = {};
  for (const a of args) {
    // Only split on '=' at top level (avoid '==', '!=', '<=', '>=')
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=([^=].*)$/.exec(a);
    if (m) named[m[1]] = m[2].trim();
    else positional.push(a);
  }
  return { positional, named };
}

function stripOuterParens(expr: string): string {
  const s = expr.trim();
  if (!s.startsWith('(') || !s.endsWith(')')) return s;
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0 && i < s.length - 1) return s;
    }
  }
  return s.slice(1, -1).trim();
}

function extractImportRootModule(stmt: string): string | null {
  const s = stmt.trim();
  let m = /^import\s+([A-Za-z_][A-Za-z0-9_.]*)(?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?$/.exec(s);
  if (m) return m[1].split('.')[0];
  m = /^from\s+([A-Za-z_][A-Za-z0-9_.]*)\s+import\s+.+$/.exec(s);
  if (m) return m[1].split('.')[0];
  return null;
}

function detectSectionHeader(commentText: string): string | null {
  const t = commentText.trim();
  const phaseMatch = /^(?:={2,}|-{2,})\s*(?:Phase\s*:\s*|Step\s*\d*\s*[:.-]\s*)?(.+?)\s*(?:={2,}|-{2,})$/i.exec(t);
  if (phaseMatch && phaseMatch[1].trim().length >= 2) {
    return phaseMatch[1].trim();
  }
  const stepMatch = /^(?:Phase|Stage|Section|Step)\s+\d+\s*[:.-]\s*(.+)$/i.exec(t);
  if (stepMatch && stepMatch[1].trim().length >= 2) {
    return t;
  }
  return null;
}

function extractLeadingDocstring(stmts: RawStatement[], startIdx: number): { doc: string; consumed: number } {
  if (startIdx >= stmts.length) return { doc: '', consumed: 0 };
  const s = stmts[startIdx].rawText.trim();
  if (
    (s.startsWith('"""') && s.endsWith('"""') && s.length >= 6) ||
    (s.startsWith("'''") && s.endsWith("'''") && s.length >= 6)
  ) {
    return { doc: s.slice(3, -3).trim(), consumed: 1 };
  }
  return { doc: '', consumed: 0 };
}

function collectIndentedChildRange(
  stmts: RawStatement[],
  afterIdx: number,
  parentIndent: number
): { children: RawStatement[]; nextIdx: number } {
  const children: RawStatement[] = [];
  let j = afterIdx;
  while (j < stmts.length && stmts[j].indent > parentIndent) {
    children.push(stmts[j]);
    j += 1;
  }
  return { children, nextIdx: j };
}

function parseAssignmentRhs(target: string, rhs: string, ctx: ParseContext): BlockInstance | null {
  const r = rhs.trim();

  // f-string assignment
  if (/^f["']/.test(r) && !r.includes('\n')) {
    const inner = r.slice(1);
    if (isQuotedLiteral(inner)) {
      return makeBlock('str_fstring', { target, template: unquotePyString(inner) });
    }
  }

  // Lambda assignment
  const lambdaMatch = /^lambda\s*([^:]*):\s*(.+)$/.exec(r);
  if (lambdaMatch) {
    return makeBlock('lambda_assign', {
      target,
      params: lambdaMatch[1].trim() || 'x',
      body: lambdaMatch[2].trim(),
    });
  }

  // Pandas expressions
  let m = /^pd\.read_csv\((.+)\)$/.exec(r);
  if (m && isQuotedLiteral(m[1])) {
    return makeBlock('pd_read_csv', { target, path: unquotePyString(m[1]) });
  }
  m = /^pd\.read_json\((.+)\)$/.exec(r);
  if (m && isQuotedLiteral(m[1])) {
    return makeBlock('pd_read_json', { target, path: unquotePyString(m[1]) });
  }
  m = /^pd\.DataFrame\(([\s\S]+)\)$/.exec(r);
  if (m) {
    return makeBlock('pd_dataframe', { target, data: m[1].trim() });
  }
  m = /^pd\.merge\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const { positional, named } = parseKwargs(splitTopLevelArgs(m[1]));
    if (positional.length >= 2) {
      return makeBlock('pd_merge', {
        target,
        left: positional[0],
        right: positional[1],
        on: named.on ? unquotePyString(named.on) : 'id',
        how: named.how ? unquotePyString(named.how) : 'inner',
      });
    }
  }
  m = /^(.+)\.query\((.+)\)$/.exec(r);
  if (m && isQuotedLiteral(m[2])) {
    return makeBlock('pd_filter', {
      target,
      df: stripOuterParens(m[1]),
      expr: unquotePyString(m[2]),
    });
  }
  m = /^(.+)\.groupby\(([^)]+)\)\[([^\]]+)\]\.(sum|mean|count|min|max|median)\(\)$/.exec(r);
  if (m) {
    return makeBlock('pd_groupby', {
      target,
      df: stripOuterParens(m[1]),
      byCol: unquotePyString(m[2]),
      valCol: unquotePyString(m[3]),
      agg: m[4],
    });
  }
  m = /^(.+)\.sort_values\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const { positional, named } = parseKwargs(splitTopLevelArgs(m[2]));
    const byCol = named.by ?? positional[0];
    if (byCol && isQuotedLiteral(byCol)) {
      return makeBlock('pd_sort_values', {
        target,
        df: stripOuterParens(m[1]),
        byCol: unquotePyString(byCol),
        ascending: named.ascending === 'True' ? 'True' : 'False',
      });
    }
  }
  m = /^(.+)\.(dropna|drop_duplicates|fillna|reset_index)\(([^)]*)\)$/.exec(r);
  if (m) {
    const op = m[2];
    const arg = m[3].trim();
    if ((op === 'dropna' || op === 'drop_duplicates') && !arg) {
      return makeBlock('pd_clean', { target, df: stripOuterParens(m[1]), op, fillVal: '0' });
    }
    if (op === 'fillna' && arg && !arg.includes('=')) {
      return makeBlock('pd_clean', { target, df: stripOuterParens(m[1]), op: 'fillna', fillVal: arg });
    }
    if (op === 'reset_index' && arg === 'drop=True') {
      return makeBlock('pd_clean', { target, df: stripOuterParens(m[1]), op: 'reset_index', fillVal: '0' });
    }
  }

  // NumPy expressions
  m = /^np\.array\(([\s\S]+)\)$/.exec(r);
  if (m) {
    return makeBlock('np_array', { target, data: m[1].trim() });
  }
  m = /^(np\.(?:arange|linspace|zeros|ones))\(([\s\S]+)\)$/.exec(r);
  if (m) {
    return makeBlock('np_generate', { target, func: m[1], args: m[2].trim() });
  }
  m = /^(np\.(?:mean|median|sum|std|min|max))\(([^,]+)\)$/.exec(r);
  if (m) {
    return makeBlock('np_stats', { target, func: m[1], arr: m[2].trim() });
  }
  m = /^np\.where\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const args = splitTopLevelArgs(m[1]);
    if (args.length === 3) {
      return makeBlock('np_where', { target, condition: args[0], trueVal: args[1], falseVal: args[2] });
    }
  }
  m = /^np\.dot\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const args = splitTopLevelArgs(m[1]);
    if (args.length === 2) {
      return makeBlock('np_dot', { target, a: args[0], b: args[1] });
    }
  }

  // Regex
  m = /^re\.findall\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const args = splitTopLevelArgs(m[1]);
    if (args.length === 2) {
      return makeBlock('re_findall', { target, pattern: args[0], source: args[1] });
    }
  }
  m = /^re\.sub\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const args = splitTopLevelArgs(m[1]);
    if (args.length === 3) {
      return makeBlock('re_sub', { target, pattern: args[0], repl: args[1], source: args[2] });
    }
  }

  // Random
  m = /^random\.randint\(([^,]+),\s*([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('random_int', { target, low: m[1].trim(), high: m[2].trim() });
  }
  m = /^random\.choice\(([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('random_choice', { target, source: m[1].trim() });
  }

  // Built-in helpers
  m = /^input\((.*)\)$/.exec(r);
  if (m) {
    const prompt = m[1].trim();
    return makeBlock('input_read', { target, prompt: isQuotedLiteral(prompt) ? unquotePyString(prompt) : prompt });
  }
  m = /^len\(([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('data_len', { target, source: m[1].trim() });
  }
  m = /^set\(([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('set_create', { target, source: m[1].trim() });
  }
  m = /^round\(([^,]+),\s*([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('math_round', { target, value: m[1].trim(), digits: m[2].trim() });
  }
  m = /^(sum|min|max)\(([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('math_aggregate', { target, func: m[1], source: m[2].trim() });
  }
  m = /^sorted\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const { positional, named } = parseKwargs(splitTopLevelArgs(m[1]));
    if (positional.length === 1) {
      return makeBlock('list_sort', {
        target,
        source: positional[0],
        keyExpr: named.key ?? '',
        reverse: named.reverse === 'True' ? 'True' : 'False',
      });
    }
  }
  m = /^isinstance\(([^,]+),\s*([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('builtin_isinstance', { target, value: m[1].trim(), cls: m[2].trim() });
  }
  m = /^dict\(Counter\(([^)]+)\)\)$/.exec(r);
  if (m) {
    return makeBlock('counter_build', { target, source: m[1].trim() });
  }
  m = /^Path\(([^)]+)\)\.read_text\(encoding=["']utf-8["']\)$/.exec(r);
  if (m && isQuotedLiteral(m[1])) {
    return makeBlock('file_read', { target, path: unquotePyString(m[1]) });
  }
  m = /^(int|float|str|bool|list|dict)\(([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('var_cast', { target, castType: m[1], value: m[2].trim() });
  }

  // List comprehension
  m = /^\[(.+?)\s+for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.+?)(?:\s+if\s+(.+))?\]$/.exec(r);
  if (m && !r.includes('\n')) {
    return makeBlock('list_comp', {
      target,
      expr: m[1].trim(),
      item: m[2].trim(),
      source: m[3].trim(),
      condition: m[4]?.trim() ?? '',
    });
  }

  // Dict comprehension
  m = /^\{(.+?):(.+?)\s+for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.+)\}$/.exec(r);
  if (m && !r.includes('\n')) {
    return makeBlock('dict_comp', {
      target,
      keyExpr: m[1].trim(),
      valExpr: m[2].trim(),
      item: m[3].trim(),
      source: m[4].trim(),
    });
  }

  // List literal
  if (r.startsWith('[') && r.endsWith(']')) {
    return makeBlock('list_create', { name: target, elements: r });
  }

  // Dict literal
  if (r.startsWith('{') && r.endsWith('}')) {
    return makeBlock('dict_create', { name: target, value: r });
  }

  // Tuple literal
  if (r.startsWith('(') && r.endsWith(')') && splitTopLevelArgs(r.slice(1, -1)).length >= 2) {
    return makeBlock('tuple_create', { name: target, elements: r });
  }

  // String methods
  m = /^(.+)\.(strip|lower|upper|title)\(\)$/.exec(r);
  if (m) {
    return makeBlock('str_transform', { target, source: stripOuterParens(m[1]), method: m[2] });
  }
  m = /^(.+)\.replace\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const args = splitTopLevelArgs(m[2]);
    if (args.length === 2) {
      return makeBlock('str_replace', {
        target,
        source: stripOuterParens(m[1]),
        find: args[0],
        replace: args[1],
      });
    }
  }
  m = /^(.+)\.split\(([^)]*)\)$/.exec(r);
  if (m) {
    return makeBlock('str_split', {
      target,
      source: stripOuterParens(m[1]),
      sep: m[2].trim() || '""',
    });
  }
  m = /^(.+)\.join\(([^)]+)\)$/.exec(r);
  if (m) {
    return makeBlock('str_join', {
      target,
      sep: stripOuterParens(m[1]),
      source: m[2].trim(),
    });
  }

  // Dict .get()
  m = /^([A-Za-z_][A-Za-z0-9_]*)\.get\(([\s\S]+)\)$/.exec(r);
  if (m) {
    const args = splitTopLevelArgs(m[2]);
    if (args.length >= 1 && args.length <= 2) {
      return makeBlock('dict_get', {
        target,
        dictName: m[1],
        key: args[0],
        fallback: args[1] ?? 'None',
      });
    }
  }

  // Simple function call assignment
  m = /^([A-Za-z_][A-Za-z0-9_.]*)\(([\s\S]*)\)$/.exec(r);
  if (m && !r.includes('\n')) {
    const fnName = m[1];
    // Avoid misclassifying arithmetic wrapped in parens
    if (!fnName.startsWith('(')) {
      return makeBlock('func_call', { target, funcName: fnName, args: m[2].trim() });
    }
  }

  // Fallback simple variable assignment (handles numbers, strings, booleans, math expressions)
  void ctx;
  return makeBlock('var_set', { name: target, value: r });
}

interface ParseContext {
  strippedImports: string[];
  functionCount: number;
  classCount: number;
  rawFallbackCount: number;
  keepUnknownImports: boolean;
}

function parseStatementList(stmts: RawStatement[], ctx: ParseContext): BlockInstance[] {
  const result: BlockInstance[] = [];
  let i = 0;

  while (i < stmts.length) {
    const st = stmts[i];
    const text = st.rawText.trim();
    const firstLine = text.split('\n')[0].trim();

    // 1. Comments
    if (firstLine.startsWith('#')) {
      const commentBody = st.lines.map((l) => l.trim().replace(/^#\s?/, '')).join('\n').trim();
      if (commentBody) {
        result.push(makeBlock('comment_block', { text: commentBody }));
      }
      i += 1;
      continue;
    }

    // 2. Top-level imports (auto-managed modules are stripped cleanly because PyFlow emits them!)
    if (/^(?:import|from\s+\S+\s+import)\s+/.test(firstLine) && !text.includes('\n')) {
      const rootMod = extractImportRootModule(text);
      if (rootMod && AUTO_MANAGED_IMPORTS.has(rootMod)) {
        if (!ctx.strippedImports.includes(text)) {
          ctx.strippedImports.push(text);
        }
        i += 1;
        continue;
      }
      if (ctx.keepUnknownImports) {
        ctx.rawFallbackCount += 1;
        result.push(makeBlock('raw_python', { code: text }));
      }
      i += 1;
      continue;
    }

    // 3. Function definition (including async def)
    let m = /^(async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*?)\)\s*(?:->\s*[^:]+)?:\s*$/.exec(text);
    if (m) {
      const isAsync = Boolean(m[1]);
      const fnName = m[2];
      const fnParams = m[3].replace(/\s*\n\s*/g, ' ').trim();
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      const { doc, consumed } = extractLeadingDocstring(children, 0);
      const bodyStmts = consumed > 0 ? children.slice(consumed) : children;
      const body = parseStatementList(bodyStmts, ctx);
      ctx.functionCount += 1;
      result.push(
        makeBlock(
          isAsync ? 'async_func_def' : 'func_def',
          isAsync
            ? { name: fnName, params: fnParams }
            : { name: fnName, params: fnParams, docstring: doc },
          { body }
        )
      );
      i = nextIdx;
      continue;
    }

    // 4. Class definition
    m = /^class\s+([A-Za-z_][A-Za-z0-9_]*)(?:\(([^)]*)\))?\s*:\s*$/.exec(text);
    if (m) {
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      const body = parseStatementList(children, ctx);
      ctx.classCount += 1;
      result.push(
        makeBlock('class_def', { name: m[1], base: m[2]?.trim() ?? '' }, { body })
      );
      i = nextIdx;
      continue;
    }

    // 5. if / elif / else
    m = /^if\s+([\s\S]+):\s*$/.exec(text);
    if (m) {
      const cond = m[1].replace(/\s*\n\s*/g, ' ').trim();
      const first = collectIndentedChildRange(stmts, i + 1, st.indent);
      const body = parseStatementList(first.children, ctx);
      const elifBranches: Array<{ id: string; condition: string; body: BlockInstance[] }> = [];
      let elseBody: BlockInstance[] = [];
      let cursor = first.nextIdx;

      while (cursor < stmts.length && stmts[cursor].indent === st.indent) {
        const nextText = stmts[cursor].rawText.trim();
        const elifM = /^elif\s+([\s\S]+):\s*$/.exec(nextText);
        if (elifM) {
          const br = collectIndentedChildRange(stmts, cursor + 1, st.indent);
          elifBranches.push({
            id: createId('elif'),
            condition: elifM[1].replace(/\s*\n\s*/g, ' ').trim(),
            body: parseStatementList(br.children, ctx),
          });
          cursor = br.nextIdx;
          continue;
        }
        if (/^else\s*:\s*$/.test(nextText)) {
          const el = collectIndentedChildRange(stmts, cursor + 1, st.indent);
          elseBody = parseStatementList(el.children, ctx);
          cursor = el.nextIdx;
          break;
        }
        break;
      }

      result.push(
        makeBlock('if_block', { condition: cond }, { body, elifBranches, elseBody })
      );
      i = cursor;
      continue;
    }

    // 6. for loop (for x in range(...) vs for x in iterable)
    m = /^for\s+([A-Za-z_][A-Za-z0-9_,\s]*)\s+in\s+range\(([^)]+)\)\s*:\s*$/.exec(text);
    if (m) {
      const args = splitTopLevelArgs(m[2]);
      const start = args.length >= 2 ? args[0] : '0';
      const stop = args.length >= 2 ? args[1] : args[0] ?? '10';
      const step = args.length >= 3 ? args[2] : '1';
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      result.push(
        makeBlock(
          'for_range',
          { item: m[1].trim(), start, stop, step },
          { body: parseStatementList(children, ctx) }
        )
      );
      i = nextIdx;
      continue;
    }

    m = /^for\s+([A-Za-z_][A-Za-z0-9_,\s]*)\s+in\s+([\s\S]+):\s*$/.exec(text);
    if (m) {
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      result.push(
        makeBlock(
          'for_each',
          { item: m[1].trim(), iterable: m[2].replace(/\s*\n\s*/g, ' ').trim() },
          { body: parseStatementList(children, ctx) }
        )
      );
      i = nextIdx;
      continue;
    }

    // 7. while loop
    m = /^while\s+([\s\S]+):\s*$/.exec(text);
    if (m) {
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      result.push(
        makeBlock(
          'while_loop',
          { condition: m[1].replace(/\s*\n\s*/g, ' ').trim() },
          { body: parseStatementList(children, ctx) }
        )
      );
      i = nextIdx;
      continue;
    }

    // 8. try / except / finally
    if (/^try\s*:\s*$/.test(text)) {
      const tryBlock = collectIndentedChildRange(stmts, i + 1, st.indent);
      const body = parseStatementList(tryBlock.children, ctx);
      let excType = 'Exception as err';
      let exceptBody: BlockInstance[] = [];
      let hasFirstExcept = false;
      let finallyBody: BlockInstance[] = [];
      let cursor = tryBlock.nextIdx;

      while (cursor < stmts.length && stmts[cursor].indent === st.indent) {
        const nextText = stmts[cursor].rawText.trim();
        const excM = /^except(?:\s+([^:]+))?\s*:\s*$/.exec(nextText);
        if (excM) {
          const ex = collectIndentedChildRange(stmts, cursor + 1, st.indent);
          if (!hasFirstExcept) {
            hasFirstExcept = true;
            excType = excM[1]?.trim() || 'Exception';
            exceptBody = parseStatementList(ex.children, ctx);
          } else {
            // Keep additional except clauses intact as raw Python inside exceptBody
            const extraRaw = [`except${excM[1] ? ` ${excM[1].trim()}` : ''}:`, ...ex.children.map((c) => `    ${c.rawText}`)].join('\n');
            exceptBody.push(makeBlock('raw_python', { code: extraRaw }));
            ctx.rawFallbackCount += 1;
          }
          cursor = ex.nextIdx;
          continue;
        }
        if (/^finally\s*:\s*$/.test(nextText)) {
          const fin = collectIndentedChildRange(stmts, cursor + 1, st.indent);
          finallyBody = parseStatementList(fin.children, ctx);
          cursor = fin.nextIdx;
          continue;
        }
        break;
      }

      result.push(
        makeBlock('try_except', { excType }, { body, exceptBody, finallyBody })
      );
      i = cursor;
      continue;
    }

    // 9. with open(...) as f:
    m = /^with\s+open\(([\s\S]+?)\)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*$/.exec(text);
    if (m) {
      const { positional } = parseKwargs(splitTopLevelArgs(m[1]));
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      result.push(
        makeBlock(
          'file_with_open',
          {
            path: positional[0] ?? '"data.txt"',
            mode: positional[1] ? unquotePyString(positional[1]) : 'r',
            handle: m[2],
          },
          { body: parseStatementList(children, ctx) }
        )
      );
      i = nextIdx;
      continue;
    }

    // Generic with stmt
    m = /^with\s+([\s\S]+?)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?\s*:\s*$/.exec(text);
    if (m) {
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      result.push(
        makeBlock(
          'with_stmt',
          { expr: m[1].trim(), alias: m[2]?.trim() ?? '' },
          { body: parseStatementList(children, ctx) }
        )
      );
      i = nextIdx;
      continue;
    }

    // 10. Decorators — keep attached cleanly as raw Python (never lose code)
    if (firstLine.startsWith('@')) {
      const collected = [text];
      let j = i + 1;
      if (j < stmts.length && /^(?:async\s+)?def\s+|^class\s+/.test(stmts[j].rawText.trim())) {
        const header = stmts[j];
        collected.push(header.rawText);
        const { children, nextIdx } = collectIndentedChildRange(stmts, j + 1, header.indent);
        for (const ch of children) {
          collected.push('    '.repeat(Math.max(1, Math.round((ch.indent - st.indent) / 4))) + ch.rawText.replace(/\n/g, '\n    '));
        }
        j = nextIdx;
      }
      ctx.rawFallbackCount += 1;
      result.push(makeBlock('raw_python', { code: collected.join('\n') }));
      i = j;
      continue;
    }

    // 11. Control keywords
    if (text === 'break') {
      result.push(makeBlock('break_stmt', {}));
      i += 1;
      continue;
    }
    if (text === 'continue') {
      result.push(makeBlock('continue_stmt', {}));
      i += 1;
      continue;
    }
    if (text === 'pass') {
      result.push(makeBlock('pass_stmt', {}));
      i += 1;
      continue;
    }

    // 12. return / yield / raise / assert / del
    m = /^return(?:\s+([\s\S]+))?$/.exec(text);
    if (m) {
      result.push(makeBlock('func_return', { value: m[1]?.trim() ?? 'None' }));
      i += 1;
      continue;
    }
    m = /^yield(?:\s+([\s\S]+))?$/.exec(text);
    if (m) {
      result.push(makeBlock('func_yield', { value: m[1]?.trim() ?? 'None' }));
      i += 1;
      continue;
    }
    m = /^raise\s+([A-Za-z_][A-Za-z0-9_]*)\(([\s\S]*)\)$/.exec(text);
    if (m) {
      result.push(makeBlock('raise_error', { excType: m[1], message: m[2].trim() || '""' }));
      i += 1;
      continue;
    }
    m = /^assert\s+([^,]+)(?:,\s*([\s\S]+))?$/.exec(text);
    if (m) {
      result.push(makeBlock('assert_check', { condition: m[1].trim(), message: m[2]?.trim() || '"Assertion failed"' }));
      i += 1;
      continue;
    }
    m = /^del\s+(.+)$/.exec(text);
    if (m) {
      result.push(makeBlock('var_del', { target: m[1].trim() }));
      i += 1;
      continue;
    }

    // 13. print(...)
    m = /^print\(([\s\S]*)\)$/.exec(text);
    if (m) {
      result.push(makeBlock('print_stmt', { value: m[1].trim() || '""' }));
      i += 1;
      continue;
    }

    // 14. time.sleep(...)
    m = /^time\.sleep\(([^)]+)\)$/.exec(text);
    if (m) {
      result.push(makeBlock('time_sleep', { seconds: m[1].trim() }));
      i += 1;
      continue;
    }

    // 15. Pandas write statements
    m = /^([A-Za-z_][A-Za-z0-9_]*)\.to_csv\(([\s\S]+)\)$/.exec(text);
    if (m) {
      const { positional, named } = parseKwargs(splitTopLevelArgs(m[2]));
      if (positional[0] && isQuotedLiteral(positional[0])) {
        result.push(
          makeBlock('pd_to_csv', {
            df: m[1],
            path: unquotePyString(positional[0]),
            index: named.index === 'True' ? 'True' : 'False',
          })
        );
        i += 1;
        continue;
      }
    }
    m = /^([A-Za-z_][A-Za-z0-9_]*)\.to_json\(([\s\S]+)\)$/.exec(text);
    if (m) {
      const { positional } = parseKwargs(splitTopLevelArgs(m[2]));
      if (positional[0] && isQuotedLiteral(positional[0])) {
        result.push(
          makeBlock('pd_to_json', {
            df: m[1],
            path: unquotePyString(positional[0]),
          })
        );
        i += 1;
        continue;
      }
    }

    // 16. Path(...).write_text(...)
    m = /^Path\(([^)]+)\)\.write_text\(([\s\S]+)\)$/.exec(text);
    if (m && isQuotedLiteral(m[1])) {
      const args = splitTopLevelArgs(m[2]);
      result.push(makeBlock('file_write', { path: unquotePyString(m[1]), content: args[0] ?? '""' }));
      i += 1;
      continue;
    }

    // 17. List append
    m = /^([A-Za-z_][A-Za-z0-9_]*)\.append\(([\s\S]+)\)$/.exec(text);
    if (m) {
      result.push(makeBlock('list_append', { listName: m[1], value: m[2].trim() }));
      i += 1;
      continue;
    }

    // 18. Dict item / DataFrame column assignment: obj[key] = value
    m = /^([A-Za-z_][A-Za-z0-9_]*)\[([^\]]+)\]\s*=\s*([\s\S]+)$/.exec(text);
    if (m && !m[3].startsWith('=')) {
      result.push(makeBlock('dict_set', { dictName: m[1], key: m[2].trim(), value: m[3].trim() }));
      i += 1;
      continue;
    }

    // 19. Augmented assignment (+=, -=, *=, /=, //=, %=)
    m = /^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=|\*=|\/=|\/\/=|%=)\s*([\s\S]+)$/.exec(text);
    if (m) {
      result.push(makeBlock('var_aug', { name: m[1], op: m[2], value: m[3].trim() }));
      i += 1;
      continue;
    }

    // 20. Tuple unpacking assignment: a, b = expr
    m = /^([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)+)\s*=\s*([\s\S]+)$/.exec(text);
    if (m && !m[2].startsWith('=')) {
      result.push(makeBlock('var_unpack', { targets: m[1].trim(), value: m[2].trim() }));
      i += 1;
      continue;
    }

    // 21. Single variable assignment: name = expr
    m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\s*:\s*[^=]+)?\s*=\s*([\s\S]+)$/.exec(text);
    if (m && !m[2].startsWith('=')) {
      const target = m[1];
      const rhs = m[2].trim();
      const parsed = parseAssignmentRhs(target, rhs, ctx);
      if (parsed) {
        result.push(parsed);
        i += 1;
        continue;
      }
    }

    // 22. Standalone function call: foo(a, b)
    m = /^([A-Za-z_][A-Za-z0-9_.]*)\(([\s\S]*)\)$/.exec(text);
    if (m && !text.includes('\n')) {
      result.push(makeBlock('func_call', { target: '', funcName: m[1], args: m[2].trim() }));
      i += 1;
      continue;
    }

    // 23. Unrecognized complex compound block (e.g. match/case, multi-line raw)
    if (text.endsWith(':')) {
      const { children, nextIdx } = collectIndentedChildRange(stmts, i + 1, st.indent);
      const rawLines = [text, ...children.map((c) => '    ' + c.rawText.replace(/\n/g, '\n    '))];
      ctx.rawFallbackCount += 1;
      result.push(makeBlock('raw_python', { code: rawLines.join('\n') }));
      i = nextIdx;
      continue;
    }

    // 24. Final fallback: preserve exact Python line in raw_python block
    ctx.rawFallbackCount += 1;
    result.push(makeBlock('raw_python', { code: text }));
    i += 1;
  }

  return result;
}

function makePhase(title: string, description: string, body: BlockInstance[], idx: number): BlockInstance {
  return makeBlock(
    'flow_phase',
    {
      title,
      description,
      color: PHASE_COLORS[idx % PHASE_COLORS.length],
    },
    { body }
  );
}

/**
 * Organizes converted top-level blocks into clean, navigable Phases so large
 * scripts (including 1000+ lines) stay compact on the visual canvas.
 */
function organizeIntoPhases(blocks: BlockInstance[]): BlockInstance[] {
  // If user script already has explicit section headers (# === Phase: ... ===), group by them!
  const hasExplicitSections = blocks.some(
    (b) => b.defId === 'comment_block' && detectSectionHeader(b.params.text ?? '') !== null
  );

  if (hasExplicitSections) {
    const phases: BlockInstance[] = [];
    let currentTitle = 'Setup & Config';
    let currentBody: BlockInstance[] = [];

    const flush = () => {
      if (currentBody.length > 0) {
        phases.push(makePhase(currentTitle, `${currentBody.length} steps imported`, currentBody, phases.length));
        currentBody = [];
      }
    };

    for (const b of blocks) {
      if (b.defId === 'comment_block') {
        const hdr = detectSectionHeader(b.params.text ?? '');
        if (hdr) {
          flush();
          currentTitle = hdr;
          continue;
        }
      }
      currentBody.push(b);
    }
    flush();
    return phases.length > 0 ? phases : blocks;
  }

  // Only auto-wrap into Phases if script is substantial enough to benefit
  const totalCount = countAllBlocks(blocks);
  const fnOrClassCount = blocks.filter(
    (b) => b.defId === 'func_def' || b.defId === 'async_func_def' || b.defId === 'class_def'
  ).length;

  if (blocks.length <= 10 && totalCount <= 18 && fnOrClassCount < 2) {
    return blocks;
  }

  const setupBlocks: BlockInstance[] = [];
  const defBlocks: BlockInstance[] = [];
  const mainBlocks: BlockInstance[] = [];

  for (const b of blocks) {
    if (b.defId === 'func_def' || b.defId === 'async_func_def' || b.defId === 'class_def') {
      defBlocks.push(b);
    } else if (defBlocks.length === 0 && mainBlocks.length === 0 && (b.defId === 'var_set' || b.defId === 'list_create' || b.defId === 'dict_create' || b.defId === 'raw_python' || b.defId === 'comment_block')) {
      setupBlocks.push(b);
    } else {
      mainBlocks.push(b);
    }
  }

  const phases: BlockInstance[] = [];
  if (setupBlocks.length > 0) {
    phases.push(makePhase('Phase 1: Config & Setup', 'Constants, variables, and imports.', setupBlocks, phases.length));
  }
  if (defBlocks.length > 0) {
    phases.push(
      makePhase(
        `Phase ${phases.length + 1}: Functions & Classes`,
        `${defBlocks.length} reusable ${defBlocks.length === 1 ? 'definition' : 'definitions'}.`,
        defBlocks,
        phases.length
      )
    );
  }
  if (mainBlocks.length > 0) {
    // Chunk very long main sections into 12-block phases for clarity
    if (mainBlocks.length > 18) {
      for (let start = 0; start < mainBlocks.length; start += 12) {
        const chunk = mainBlocks.slice(start, start + 12);
        phases.push(
          makePhase(
            `Phase ${phases.length + 1}: Execution Part ${Math.floor(start / 12) + 1}`,
            `Steps ${start + 1}–${start + chunk.length}`,
            chunk,
            phases.length
          )
        );
      }
    } else {
      phases.push(
        makePhase(
          `Phase ${phases.length + 1}: Main Pipeline`,
          'Core execution flow.',
          mainBlocks,
          phases.length
        )
      );
    }
  }

  return phases.length > 0 ? phases : blocks;
}

export function deriveTitleFromFilename(fileName?: string): string {
  if (!fileName) return 'Imported Python Script';
  const base = fileName.replace(/\.py$/i, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return 'Imported Python Script';
  return base.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Converts a full Python (.py) script into PyFlow visual blocks completely offline.
 */
export function convertPythonScriptToBlocks(
  source: string,
  options: PythonImportOptions = {}
): PythonImportResult {
  const { fileName, groupIntoPhases = true } = options;
  const lineCount = source.split('\n').length;
  const stmts = tokenizeStatements(source);
  const ctx: ParseContext = {
    strippedImports: [],
    functionCount: 0,
    classCount: 0,
    rawFallbackCount: 0,
    keepUnknownImports: true,
  };

  // Extract optional top-level module docstring as project description
  const { doc: moduleDoc, consumed } = extractLeadingDocstring(stmts, 0);
  const bodyStmts = consumed > 0 ? stmts.slice(consumed) : stmts;

  const rawBlocks = parseStatementList(bodyStmts, ctx);
  const finalBlocks = groupIntoPhases ? organizeIntoPhases(rawBlocks) : rawBlocks;
  const phaseCount = finalBlocks.filter((b) => b.defId === 'flow_phase').length;

  return {
    blocks: finalBlocks,
    suggestedTitle: deriveTitleFromFilename(fileName),
    suggestedDescription: moduleDoc || (fileName ? `Imported from ${fileName}` : 'Converted from Python source code.'),
    stats: {
      lineCount,
      totalBlocks: countAllBlocks(finalBlocks),
      phaseCount,
      functionCount: ctx.functionCount,
      classCount: ctx.classCount,
      rawFallbackCount: ctx.rawFallbackCount,
      strippedImports: ctx.strippedImports,
    },
  };
}

/**
 * Wraps converted blocks into a single Phase block so an entire uploaded .py script
 * can be saved directly as a reusable .pyflowtpl template and dropped into other projects.
 */
export function createReusableTemplateFromScript(
  blocks: BlockInstance[],
  meta: { name: string; description: string; tags: string[] }
): ReusableTemplate {
  // If script is already a single Phase or single function/class, save it directly!
  if (
    blocks.length === 1 &&
    (blocks[0].defId === 'flow_phase' ||
      blocks[0].defId === 'func_def' ||
      blocks[0].defId === 'async_func_def' ||
      blocks[0].defId === 'class_def')
  ) {
    return createTemplateFromBlock(blocks[0], meta);
  }

  const wrapperPhase = makePhase(
    meta.name.trim() || 'Imported Script',
    meta.description.trim() || 'Reusable pipeline imported from .py script.',
    blocks,
    0
  );
  return createTemplateFromBlock(wrapperPhase, meta);
}

/** Helper exported for tests or quick validation */
export function isValidPythonIdentifier(name: string): boolean {
  return VALID_IDENT.test(name.trim());
}
