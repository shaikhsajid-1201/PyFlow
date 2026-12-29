import type { BlockDef, BlockInstance, GeneratedCodeResult, VirtualFile } from '../types/pyflow';

export type InferredVarType =
  | 'dataframe'
  | 'array'
  | 'list'
  | 'dict'
  | 'set'
  | 'number'
  | 'string'
  | 'boolean'
  | 'function'
  | 'any';

export interface InferredVariable {
  name: string;
  type: InferredVarType;
  definedByBlockId: string;
  definedByDefId: string;
  order: number;
}

export type IssueSeverity = 'error' | 'warning' | 'suggestion';

export interface CodeIssueQuickFix {
  label: string;
  kind: 'replace_param' | 'add_block';
  blockId?: string;
  paramKey?: string;
  newValue?: string;
  addDefId?: string;
  addParams?: Record<string, string>;
}

export interface CodeIssue {
  id: string;
  severity: IssueSeverity;
  code: string;
  message: string;
  hint: string;
  blockId: string | null;
  line: number | null;
  quickFix?: CodeIssueQuickFix;
}

export interface NextBlockPrediction {
  id: string;
  defId: string;
  label: string;
  reason: string;
  params: Record<string, string>;
}

const PY_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
  'try', 'while', 'with', 'yield', 'match', 'case',
]);

const PY_BUILTINS = new Set([
  'abs', 'all', 'any', 'bool', 'bytes', 'chr', 'dict', 'dir', 'divmod', 'enumerate',
  'eval', 'filter', 'float', 'format', 'frozenset', 'getattr', 'hasattr', 'hash', 'hex',
  'id', 'input', 'int', 'isinstance', 'issubclass', 'iter', 'len', 'list', 'map', 'max',
  'min', 'next', 'object', 'open', 'ord', 'pow', 'print', 'range', 'repr', 'reversed',
  'round', 'set', 'setattr', 'slice', 'sorted', 'str', 'sum', 'super', 'tuple', 'type',
  'zip', 'Exception', 'ValueError', 'TypeError', 'KeyError', 'IndexError',
  'ZeroDivisionError', 'FileNotFoundError', 'RuntimeError',
  'pd', 'np', 're', 'json', 'csv', 'math', 'random', 'time', 'datetime', 'Path', 'Counter',
  'hashlib', 'sqlite3', 'err', 'e', 'self', 'cls',
]);

const VALID_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function inferTypeForBlock(block: BlockInstance): InferredVarType {
  switch (block.defId) {
    case 'pd_read_csv':
    case 'pd_dataframe':
    case 'pd_read_json':
    case 'pd_filter':
    case 'pd_select_cols':
    case 'pd_sort_values':
    case 'pd_clean':
    case 'pd_merge':
      return 'dataframe';
    case 'pd_groupby':
      return 'any';
    case 'np_array':
    case 'np_generate':
    case 'np_transform':
    case 'np_where':
    case 'np_dot':
    case 'np_random':
      return 'array';
    case 'np_stats':
    case 'math_expr':
    case 'math_round':
    case 'math_aggregate':
    case 'math_stdlib_fn':
    case 'random_int':
    case 'data_len':
      return 'number';
    case 'list_create':
    case 'list_sort':
    case 'list_comp':
    case 'list_slice':
    case 'csv_read_dicts':
    case 'str_split':
    case 're_findall':
    case 'path_list_files':
      return 'list';
    case 'dict_create':
    case 'dict_comp':
    case 'counter_build':
    case 'json_load_file':
      return 'dict';
    case 'set_create':
    case 'set_operation':
      return 'set';
    case 'str_fstring':
    case 'str_transform':
    case 'str_replace':
    case 'str_join':
    case 're_sub':
    case 'file_read':
    case 'input_read':
    case 'datetime_now':
    case 'hash_digest':
      return 'string';
    case 'str_check':
    case 'builtin_isinstance':
      return 'boolean';
    case 'func_def':
    case 'async_func_def':
    case 'lambda_assign':
      return 'function';
    case 'var_set': {
      const val = (block.params.value ?? '').trim();
      if (/^["']/.test(val) || /^f["']/.test(val)) return 'string';
      if (/^-?\d+(\.\d+)?$/.test(val)) return 'number';
      if (val === 'True' || val === 'False') return 'boolean';
      if (val.startsWith('[')) return 'list';
      if (val.startsWith('{')) return 'dict';
      return 'any';
    }
    case 'var_cast': {
      const ct = block.params.castType;
      if (ct === 'int' || ct === 'float') return 'number';
      if (ct === 'str') return 'string';
      if (ct === 'bool') return 'boolean';
      if (ct === 'list') return 'list';
      if (ct === 'dict') return 'dict';
      if (ct === 'set') return 'set';
      return 'any';
    }
    default:
      return 'any';
  }
}

export function collectInferredVariables(blocks: BlockInstance[], seedVars: string[] = []): InferredVariable[] {
  const byName = new Map<string, InferredVariable>();
  let order = 0;

  const register = (name: string | undefined, type: InferredVarType, block: BlockInstance) => {
    const clean = name?.trim();
    if (!clean || !VALID_IDENT.test(clean) || PY_KEYWORDS.has(clean)) return;
    order += 1;
    byName.set(clean, {
      name: clean,
      type,
      definedByBlockId: block.id,
      definedByDefId: block.defId,
      order,
    });
  };

  const walk = (list: BlockInstance[]) => {
    for (const b of list) {
      if (b.disabled) continue;
      const t = inferTypeForBlock(b);
      if (b.defId === 'var_unpack') {
        const parts = (b.params.targets ?? '').split(',');
        for (const pt of parts) register(pt, 'any', b);
      } else if (b.defId === 'for_each' || b.defId === 'for_range') {
        register(b.params.item, 'any', b);
      } else if (b.defId === 'func_def' || b.defId === 'async_func_def') {
        register(b.params.name, 'function', b);
        const rawParams = (b.params.params ?? '').split(',');
        for (const rp of rawParams) {
          const pname = rp.split('=')[0]?.split(':')[0]?.replace(/^\*+/, '').trim();
          if (pname) register(pname, 'any', b);
        }
      } else if (b.defId === 'class_def') {
        register(b.params.name, 'function', b);
      } else if (b.defId === 'file_with_open') {
        register(b.params.handle, 'any', b);
      } else if (b.defId === 'with_stmt') {
        register(b.params.alias, 'any', b);
      } else if (b.defId === 'try_except') {
        const m = /\bas\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(b.params.excType ?? '');
        if (m) register(m[1], 'any', b);
      } else if (b.params.target) {
        register(b.params.target, t, b);
      } else if (b.params.name && b.defId !== 'flow_phase') {
        register(b.params.name, t, b);
      }

      if (b.body) walk(b.body);
      if (b.elseBody) walk(b.elseBody);
      if (b.exceptBody) walk(b.exceptBody);
      if (b.finallyBody) walk(b.finallyBody);
      if (b.elifBranches) {
        for (const br of b.elifBranches) walk(br.body);
      }
    }
  };

  walk(blocks);

  for (const v of seedVars) {
    if (!v || !VALID_IDENT.test(v) || byName.has(v)) continue;
    byName.set(v, {
      name: v,
      type: 'any',
      definedByBlockId: '',
      definedByDefId: '',
      order: 0,
    });
  }

  return Array.from(byName.values()).sort((a, b) => b.order - a.order);
}

function editDistance(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  const dp: number[][] = Array.from({ length: la.length + 1 }, () => new Array(lb.length + 1).fill(0));
  for (let i = 0; i <= la.length; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lb.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= la.length; i += 1) {
    for (let j = 1; j <= lb.length; j += 1) {
      const cost = la[i - 1] === lb[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[la.length][lb.length];
}

function findClosestVariable(target: string, candidates: string[]): string | null {
  if (candidates.length === 0) return null;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    if (c === target) continue;
    const dist = editDistance(target, c);
    const maxAllowed = Math.max(2, Math.floor(Math.max(target.length, c.length) * 0.45));
    if (dist <= maxAllowed && dist < bestScore) {
      bestScore = dist;
      best = c;
    }
  }
  return best;
}

function hasUnbalancedDelimiters(expr: string): string | null {
  const stack: string[] = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closers = new Set([')', ']', '}']);
  let inQuote: string | null = null;
  let escaped = false;

  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inQuote) {
      if (ch === '\\') escaped = true;
      else if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (pairs[ch]) {
      stack.push(pairs[ch]);
    } else if (closers.has(ch)) {
      const expected = stack.pop();
      if (expected !== ch) return `Unexpected "${ch}"`;
    }
  }
  if (inQuote) return `Unclosed ${inQuote} quote`;
  if (stack.length > 0) return `Missing closing "${stack[stack.length - 1]}"`;
  return null;
}

function extractRootIdentifiers(expr: string): string[] {
  // Remove quoted strings and comments before scanning identifiers
  const stripped = expr
    .replace(/#.*$/gm, '')
    .replace(/f?"""[\s\S]*?"""/g, '""')
    .replace(/f?'''[\s\S]*?'''/g, "''")
    .replace(/f?"(?:\\.|[^"\\])*"/g, '""')
    .replace(/f?'(?:\\.|[^'\\])*'/g, "''");

  const results = new Set<string>();
  const regex = /(?:^|[^.\w])([A-Za-z_][A-Za-z0-9_]*)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(stripped)) !== null) {
    const ident = m[1];
    if (PY_KEYWORDS.has(ident) || PY_BUILTINS.has(ident)) continue;
    // Skip keyword argument names like foo(bar=1)
    const afterIdx = regex.lastIndex;
    const rest = stripped.slice(afterIdx);
    if (/^\s*=[^=]/.test(rest)) continue;
    results.add(ident);
  }
  return Array.from(results);
}

/**
 * Real-time client-side Python validator for PyFlow pipelines.
 * Works completely offline and provides plain-English hints plus 1-click quick fixes.
 */
export function validatePipeline(
  blocks: BlockInstance[],
  generated: GeneratedCodeResult,
  files: VirtualFile[],
  defMap: Record<string, BlockDef>
): CodeIssue[] {
  const issues: CodeIssue[] = [];
  const fileNames = new Set(files.map((f) => f.name));
  const definedSoFar = new Set<string>();

  // Pre-register top-level functions/classes so forward calls inside phases don't false-positive
  const preRegisterDefs = (list: BlockInstance[]) => {
    for (const b of list) {
      if (b.disabled) continue;
      if (b.defId === 'func_def' || b.defId === 'async_func_def' || b.defId === 'class_def') {
        const name = b.params.name?.trim();
        if (name && VALID_IDENT.test(name)) definedSoFar.add(name);
      }
      if (b.body) preRegisterDefs(b.body);
      if (b.elseBody) preRegisterDefs(b.elseBody);
      if (b.exceptBody) preRegisterDefs(b.exceptBody);
      if (b.finallyBody) preRegisterDefs(b.finallyBody);
      if (b.elifBranches) b.elifBranches.forEach((br) => preRegisterDefs(br.body));
    }
  };
  preRegisterDefs(blocks);

  const registerLocal = (name: string | undefined, scopeSet: Set<string>) => {
    const clean = name?.trim();
    if (clean && VALID_IDENT.test(clean) && !PY_KEYWORDS.has(clean)) {
      scopeSet.add(clean);
    }
  };

  const getLine = (blockId: string): number | null => {
    return generated.blockLineRanges[blockId]?.start ?? null;
  };

  const walk = (list: BlockInstance[], scopeVars: Set<string>) => {
    for (const b of list) {
      if (b.disabled) continue;
      const def = defMap[b.defId];
      const line = getLine(b.id);
      const p = b.params;

      // 1. Validate target/variable names
      for (const nameKey of ['name', 'target'] as const) {
        if (b.defId === 'flow_phase') continue;
        const val = p[nameKey]?.trim();
        if (!val) continue;
        if (!VALID_IDENT.test(val)) {
          issues.push({
            id: `ident_${b.id}_${nameKey}`,
            severity: 'error',
            code: 'INVALID_NAME',
            message: `"${val}" is not a valid Python variable name.`,
            hint: 'Use letters, numbers, and underscores only (cannot start with a number or contain spaces).',
            blockId: b.id,
            line,
            quickFix: {
              label: `Use "${val.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'value'}"`,
              kind: 'replace_param',
              blockId: b.id,
              paramKey: nameKey,
              newValue: val.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'value',
            },
          });
        } else if (PY_KEYWORDS.has(val)) {
          issues.push({
            id: `kw_${b.id}_${nameKey}`,
            severity: 'error',
            code: 'RESERVED_KEYWORD',
            message: `"${val}" is a reserved Python keyword.`,
            hint: `Rename it to something like "${val}_val" so Python doesn't raise a SyntaxError.`,
            blockId: b.id,
            line,
            quickFix: {
              label: `Rename to "${val}_val"`,
              kind: 'replace_param',
              blockId: b.id,
              paramKey: nameKey,
              newValue: `${val}_val`,
            },
          });
        }
      }

      // 2. Check unbalanced quotes / brackets on expression params
      if (def) {
        for (const paramDef of def.params) {
          if (paramDef.kind !== 'expr' && paramDef.kind !== 'multiline') continue;
          if (b.defId === 'comment_block') continue;
          const val = (p[paramDef.key] ?? '').trim();
          if (!val) continue;
          const delimErr = hasUnbalancedDelimiters(val);
          if (delimErr) {
            issues.push({
              id: `syntax_${b.id}_${paramDef.key}`,
              severity: 'error',
              code: 'SYNTAX_DELIM',
              message: `${delimErr} in ${def.label} (${paramDef.label}).`,
              hint: 'Check that every opening quote, bracket, or parenthesis has a matching closing character.',
              blockId: b.id,
              line,
            });
          }
        }
      }

      // 3. Check undefined variables on key reference params
      const exprKeysToCheck: string[] = [];
      if (b.defId === 'pd_groupby' || b.defId === 'pd_filter' || b.defId === 'pd_select_cols' || b.defId === 'pd_sort_values' || b.defId === 'pd_clean' || b.defId === 'pd_inspect' || b.defId === 'pd_to_csv' || b.defId === 'pd_to_json' || b.defId === 'pd_add_col') {
        exprKeysToCheck.push('df');
      } else if (b.defId === 'np_stats') {
        exprKeysToCheck.push('arr');
      } else if (b.defId === 'for_each') {
        exprKeysToCheck.push('iterable');
      } else if (b.defId === 'json_save_file') {
        exprKeysToCheck.push('data');
      } else if (b.defId === 'csv_write_dicts') {
        exprKeysToCheck.push('rows');
      } else if (b.defId === 'dict_set' || b.defId === 'dict_get') {
        exprKeysToCheck.push('dictName');
      } else if (b.defId === 'list_append' || b.defId === 'list_method') {
        exprKeysToCheck.push('listName');
      } else if (b.defId === 'dict_method') {
        exprKeysToCheck.push('dictName');
      } else if (b.defId === 'var_aug') {
        exprKeysToCheck.push('name');
      } else if (b.defId === 'func_call') {
        const fnName = p.funcName?.trim();
        if (fnName && VALID_IDENT.test(fnName) && !scopeVars.has(fnName) && !PY_BUILTINS.has(fnName) && !fnName.includes('.')) {
          const suggestion = findClosestVariable(fnName, Array.from(scopeVars));
          issues.push({
            id: `undef_fn_${b.id}`,
            severity: 'warning',
            code: 'UNDEFINED_FUNC',
            message: `Function "${fnName}" hasn't been defined in this pipeline yet.`,
            hint: suggestion
              ? `Did you mean "${suggestion}"? Or add a Define Function block above.`
              : 'Add a Define Function block or import a library providing this function.',
            blockId: b.id,
            line,
            quickFix: suggestion
              ? {
                  label: `Use "${suggestion}"`,
                  kind: 'replace_param',
                  blockId: b.id,
                  paramKey: 'funcName',
                  newValue: suggestion,
                }
              : undefined,
          });
        }
      }

      for (const ek of exprKeysToCheck) {
        const rawVal = (p[ek] ?? '').trim();
        if (!rawVal) continue;
        // Skip expressions with obvious literals/calls like df.reset_index() -> check root
        const rootId = rawVal.split(/[.([]/)[0]?.trim();
        if (!rootId || !VALID_IDENT.test(rootId) || PY_KEYWORDS.has(rootId) || PY_BUILTINS.has(rootId)) continue;
        if (!scopeVars.has(rootId)) {
          const suggestion = findClosestVariable(rootId, Array.from(scopeVars));
          issues.push({
            id: `undef_${b.id}_${ek}`,
            severity: 'warning',
            code: 'UNDEFINED_VAR',
            message: `"${rootId}" is used before it is defined.`,
            hint: suggestion
              ? `Did you mean "${suggestion}"?`
              : `Create "${rootId}" earlier in your flow or pick an existing variable.`,
            blockId: b.id,
            line,
            quickFix: suggestion
              ? {
                  label: `Change to "${suggestion}"`,
                  kind: 'replace_param',
                  blockId: b.id,
                  paramKey: ek,
                  newValue: rawVal.replace(new RegExp(`^${rootId}\\b`), suggestion),
                }
              : undefined,
          });
        }
      }

      // Check simple identifier references in print_stmt (skip f-strings & quoted strings)
      if (b.defId === 'print_stmt') {
        const val = (p.value ?? '').trim();
        if (val && VALID_IDENT.test(val) && !PY_KEYWORDS.has(val) && !PY_BUILTINS.has(val) && !scopeVars.has(val)) {
          const suggestion = findClosestVariable(val, Array.from(scopeVars));
          issues.push({
            id: `undef_print_${b.id}`,
            severity: 'warning',
            code: 'UNDEFINED_VAR',
            message: `print(${val}) references an undefined variable "${val}".`,
            hint: suggestion
              ? `Did you mean "${suggestion}"? If you meant text, wrap it in quotes.`
              : 'Wrap literal text in quotes or define this variable earlier.',
            blockId: b.id,
            line,
            quickFix: suggestion
              ? {
                  label: `Print "${suggestion}"`,
                  kind: 'replace_param',
                  blockId: b.id,
                  paramKey: 'value',
                  newValue: suggestion,
                }
              : {
                  label: `Wrap in quotes`,
                  kind: 'replace_param',
                  blockId: b.id,
                  paramKey: 'value',
                  newValue: `"${val}"`,
                },
          });
        }
      }

      // 4. Division by literal zero check
      for (const exprKey of ['expr', 'value'] as const) {
        const v = (p[exprKey] ?? '').trim();
        if (v && /\/\s*0(?:\.0+)?(?:\b|$)/.test(v)) {
          issues.push({
            id: `div0_${b.id}_${exprKey}`,
            severity: 'error',
            code: 'ZERO_DIVISION',
            message: 'Expression divides directly by zero.',
            hint: 'Python will raise ZeroDivisionError at runtime. Replace 0 or guard with an If Condition.',
            blockId: b.id,
            line,
          });
        }
      }

      // 5. Input file existence check (helpful offline sanity check)
      if (
        b.defId === 'csv_read_dicts' ||
        b.defId === 'pd_read_csv' ||
        b.defId === 'pd_read_json' ||
        b.defId === 'json_load_file' ||
        b.defId === 'file_read'
      ) {
        const fname = (p.path ?? '').trim();
        if (fname && !fileNames.has(fname)) {
          issues.push({
            id: `file_missing_${b.id}`,
            severity: 'suggestion',
            code: 'MISSING_FILE',
            message: `Input file "${fname}" is not in Workspace Files yet.`,
            hint: 'Upload or create it in the Files tab before clicking Run so Pyodide can read it.',
            blockId: b.id,
            line,
          });
        }
      }

      // 6. Empty container checks
      if (def?.kind === 'container') {
        const bodyCount = (b.body ?? []).filter((c) => !c.disabled).length;
        if (bodyCount === 0) {
          issues.push({
            id: `empty_${b.id}`,
            severity: 'suggestion',
            code: 'EMPTY_CONTAINER',
            message:
              b.defId === 'flow_phase'
                ? `Phase "${p.title || 'Untitled'}" is currently empty.`
                : `${def.label} has no steps inside yet.`,
            hint:
              b.defId === 'flow_phase'
                ? 'Click Open Phase to drag variables, functions, or logic inside.'
                : 'Drag a step inside so this block performs real work.',
            blockId: b.id,
            line,
          });
        }
      }

      // 7. Register variables declared by this block into active scope
      if (b.defId === 'var_unpack') {
        (p.targets ?? '').split(',').forEach((t) => registerLocal(t, scopeVars));
      } else if (b.defId === 'func_def' || b.defId === 'async_func_def') {
        registerLocal(p.name, scopeVars);
        const fnScope = new Set(scopeVars);
        (p.params ?? '').split(',').forEach((rp) => {
          const pname = rp.split('=')[0]?.split(':')[0]?.replace(/^\*+/, '').trim();
          registerLocal(pname, fnScope);
        });
        if (b.body) walk(b.body, fnScope);
        continue;
      } else if (b.defId === 'for_each' || b.defId === 'for_range') {
        const loopScope = new Set(scopeVars);
        registerLocal(p.item, loopScope);
        if (b.body) walk(b.body, loopScope);
        continue;
      } else if (b.defId === 'file_with_open') {
        const withScope = new Set(scopeVars);
        registerLocal(p.handle, withScope);
        if (b.body) walk(b.body, withScope);
        continue;
      } else if (b.defId === 'with_stmt') {
        const withScope = new Set(scopeVars);
        registerLocal(p.alias, withScope);
        if (b.body) walk(b.body, withScope);
        continue;
      } else if (b.defId === 'try_except') {
        if (b.body) walk(b.body, new Set(scopeVars));
        const excScope = new Set(scopeVars);
        const m = /\bas\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(p.excType ?? '');
        if (m) registerLocal(m[1], excScope);
        if (b.exceptBody) walk(b.exceptBody, excScope);
        if (b.finallyBody) walk(b.finallyBody, new Set(scopeVars));
        continue;
      } else if (b.defId === 'raw_python') {
        const raw = p.code ?? '';
        const assignRegex = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/gm;
        let am: RegExpExecArray | null;
        while ((am = assignRegex.exec(raw)) !== null) registerLocal(am[1], scopeVars);
        const importRegex = /^(?:import|from\s+\S+\s+import)\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
        let im: RegExpExecArray | null;
        while ((im = importRegex.exec(raw)) !== null) registerLocal(im[1], scopeVars);
      } else if (b.params.target) {
        registerLocal(b.params.target, scopeVars);
      } else if (b.params.name && b.defId !== 'flow_phase') {
        registerLocal(b.params.name, scopeVars);
      }

      // Check undefined references inside raw list/if expressions softly
      if (b.defId === 'if_block') {
        const ids = extractRootIdentifiers(p.condition ?? '');
        for (const id of ids) {
          if (!scopeVars.has(id)) {
            const suggestion = findClosestVariable(id, Array.from(scopeVars));
            if (suggestion) {
              issues.push({
                id: `cond_typo_${b.id}_${id}`,
                severity: 'warning',
                code: 'POSSIBLE_TYPO',
                message: `Condition references "${id}" which isn't defined yet.`,
                hint: `Did you mean "${suggestion}"?`,
                blockId: b.id,
                line,
                quickFix: {
                  label: `Replace with "${suggestion}"`,
                  kind: 'replace_param',
                  blockId: b.id,
                  paramKey: 'condition',
                  newValue: (p.condition ?? '').replace(new RegExp(`\\b${id}\\b`, 'g'), suggestion),
                },
              });
            }
          }
        }
      }

      if (b.body) walk(b.body, scopeVars);
      if (b.elifBranches) b.elifBranches.forEach((br) => walk(br.body, scopeVars));
      if (b.elseBody) walk(b.elseBody, scopeVars);
    }
  };

  walk(blocks, definedSoFar);

  // Suggest adding output if pipeline has blocks but no print or file save
  if (blocks.length >= 2) {
    const hasOutput = generated.code.includes('print(') || generated.code.includes('.to_csv(') || generated.code.includes('write_text(') || generated.code.includes('json.dump(') || generated.code.includes('.to_json(');
    if (!hasOutput) {
      issues.push({
        id: 'sug_no_output',
        severity: 'suggestion',
        code: 'NO_OUTPUT',
        message: 'Pipeline has no print or export step yet.',
        hint: 'Add a Print block or Save CSV/JSON block so you can see the automation result when you run it.',
        blockId: null,
        line: null,
        quickFix: {
          label: 'Add Print block',
          kind: 'add_block',
          addDefId: 'print_stmt',
        },
      });
    }
  }

  return issues;
}

/**
 * Automatically fills a newly added block's input parameters with the most recent
 * type-compatible variable from the pipeline (zero extra typing!).
 */
export function smartPopulateParams(
  def: BlockDef,
  existingVars: InferredVariable[],
  baseOverrides?: Partial<Record<string, string>>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of def.params) {
    out[p.key] = baseOverrides?.[p.key] ?? p.defaultValue;
  }

  if (existingVars.length === 0) return out;

  const findLatest = (types: InferredVarType[]) =>
    existingVars.find((v) => types.includes(v.type))?.name ?? existingVars[0]?.name;

  const latestAny = existingVars[0]?.name;
  const latestDf = existingVars.find((v) => v.type === 'dataframe')?.name;
  const latestArr = existingVars.find((v) => v.type === 'array')?.name;
  const latestList = existingVars.find((v) => v.type === 'list')?.name;
  const latestDict = existingVars.find((v) => v.type === 'dict')?.name;
  const latestStr = existingVars.find((v) => v.type === 'string')?.name;
  const latestNum = existingVars.find((v) => v.type === 'number')?.name;
  const latestFn = existingVars.find((v) => v.type === 'function')?.name;

  switch (def.id) {
    case 'print_stmt':
      if (latestAny) out.value = latestAny;
      break;
    case 'for_each':
      out.iterable = latestList ?? latestDict ?? latestStr ?? latestAny;
      break;
    case 'pd_filter':
    case 'pd_select_cols':
    case 'pd_add_col':
    case 'pd_groupby':
    case 'pd_sort_values':
    case 'pd_clean':
    case 'pd_inspect':
    case 'pd_to_csv':
    case 'pd_to_json':
      if (latestDf) out.df = latestDf;
      break;
    case 'np_stats':
      if (latestArr) out.arr = latestArr;
      break;
    case 'np_transform':
      if (latestArr) out.args = latestArr;
      break;
    case 'list_append':
    case 'list_method':
      if (latestList) out.listName = latestList;
      break;
    case 'list_sort':
    case 'list_comp':
    case 'list_slice':
    case 'data_len':
    case 'set_create':
      out.source = latestList ?? latestArr ?? latestAny;
      break;
    case 'dict_set':
    case 'dict_get':
    case 'dict_method':
      if (latestDict) out.dictName = latestDict;
      break;
    case 'json_save_file':
      out.data = latestDict ?? latestList ?? latestAny;
      break;
    case 'csv_write_dicts':
      out.rows = latestList ?? latestAny;
      break;
    case 'str_transform':
    case 'str_replace':
    case 'str_split':
    case 'str_check':
    case 're_findall':
    case 're_sub':
    case 're_search':
      if (latestStr) out.source = latestStr;
      break;
    case 'math_round':
      if (latestNum) out.value = latestNum;
      break;
    case 'math_aggregate':
      out.source = latestList ?? latestArr ?? latestAny;
      break;
    case 'var_aug':
      out.name = latestNum ?? latestAny;
      break;
    case 'func_call':
      if (latestFn) out.funcName = latestFn;
      break;
    case 'str_fstring':
      if (latestAny) out.template = `Result: {${latestAny}}`;
      break;
    default: {
      // Generic fallback for any custom/stdlib param with kind === 'variable'
      for (const p of def.params) {
        if (p.key === 'target' || p.key === 'name') continue;
        if (p.kind === 'variable' && p.defaultValue === 'items' && latestList) {
          out[p.key] = latestList;
        } else if (p.kind === 'variable' && !out[p.key]) {
          const fallbackVar = findLatest(['any']);
          if (fallbackVar) out[p.key] = fallbackVar;
        }
      }
    }
  }

  return out;
}

/**
 * Predicts the top 3 logical next automation blocks based on the current anchor block
 * (selected block or last block in the active scope), pre-filling variable names!
 */
export function predictNextBlocks(
  anchor: BlockInstance | null,
  inferredVars: InferredVariable[],
  defMap: Record<string, BlockDef>
): NextBlockPrediction[] {
  const latestDf = inferredVars.find((v) => v.type === 'dataframe')?.name ?? 'df';
  const latestArr = inferredVars.find((v) => v.type === 'array')?.name ?? 'arr';
  const latestList = inferredVars.find((v) => v.type === 'list')?.name ?? 'rows';
  const latestDict = inferredVars.find((v) => v.type === 'dict')?.name ?? 'summary';
  const latestAny = inferredVars[0]?.name ?? 'result';

  const make = (
    defId: string,
    reason: string,
    params: Record<string, string>,
    customLabel?: string
  ): NextBlockPrediction | null => {
    const def = defMap[defId];
    if (!def) return null;
    return {
      id: `${defId}_${reason}`,
      defId,
      label: customLabel ?? def.label,
      reason,
      params,
    };
  };

  if (!anchor) {
    return [
      make('flow_phase', 'Organize pipeline', { title: 'Phase 1: Config & Data', description: 'Define inputs and paths.', color: '#2563EB' }, 'New Phase'),
      make('pd_read_csv', 'Load tabular data', { target: 'df', path: 'sales.csv' }),
      make('var_set', 'Start with a variable', { name: 'input_path', value: '"data.csv"' }),
    ].filter((x): x is NextBlockPrediction => Boolean(x));
  }

  const outVar = anchor.params.target?.trim() || anchor.params.name?.trim() || latestAny;

  switch (anchor.defId) {
    case 'flow_phase':
      return [
        make('flow_phase', 'Add next stage', { title: 'Next Phase', description: 'Continue the automation pipeline.', color: '#0D9488' }, 'Add Phase'),
        make('print_stmt', 'Log completion', { value: `"Completed ${anchor.params.title || 'phase'}"` }),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'pd_read_csv':
    case 'pd_read_json':
    case 'pd_dataframe':
      return [
        make('pd_clean', 'Remove missing rows', { target: outVar, df: outVar, op: 'dropna', fillVal: '0' }, 'Clean DataFrame'),
        make('pd_filter', 'Filter rows', { target: 'filtered_df', df: outVar, expr: 'amount > 0' }, 'Filter Rows'),
        make('pd_groupby', 'Aggregate by column', { target: 'grouped', df: outVar, byCol: 'region', valCol: 'amount', agg: 'sum' }, 'Group By'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'pd_clean':
    case 'pd_filter':
    case 'pd_add_col':
      return [
        make('pd_groupby', 'Summarize groups', { target: 'grouped', df: outVar, byCol: 'region', valCol: 'amount', agg: 'sum' }, 'Group By'),
        make('np_array', 'Convert for NumPy math', { target: 'values', data: `${outVar}["amount"].to_numpy()` }, 'To NumPy Array'),
        make('pd_to_csv', 'Save cleaned CSV', { df: outVar, path: 'cleaned_output.csv', index: 'False' }, 'Export CSV'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'pd_groupby':
      return [
        make('pd_sort_values', 'Sort results', { target: 'sorted_df', df: `${outVar}.reset_index()`, byCol: anchor.params.valCol || 'amount', ascending: 'False' }, 'Sort Values'),
        make('print_stmt', 'Preview summary', { value: outVar }, 'Print Summary'),
        make('pd_to_csv', 'Save summary CSV', { df: `${outVar}.reset_index()`, path: 'summary.csv', index: 'False' }, 'Export CSV'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'np_array':
    case 'np_generate':
      return [
        make('np_stats', 'Compute average', { target: 'avg_val', func: 'np.mean', arr: outVar }, 'NumPy Mean'),
        make('np_where', 'Flag values', { target: 'flags', condition: `${outVar} > 0`, trueVal: '1', falseVal: '0' }, 'np.where Flag'),
        make('print_stmt', 'Show array', { value: outVar }, 'Print Array'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'csv_read_dicts':
      return [
        make('for_each', 'Process each row', { item: 'row', iterable: outVar }, 'Loop Rows'),
        make('data_len', 'Count rows', { target: 'row_count', source: outVar }, 'Count Rows'),
        make('print_stmt', 'Inspect count', { value: `f"Loaded {len(${outVar})} rows"` }, 'Print Count'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'list_create':
    case 'list_comp':
    case 're_findall':
      return [
        make('for_each', 'Iterate items', { item: 'item', iterable: outVar }, 'For Each'),
        make('list_sort', 'Sort values', { target: 'sorted_items', source: outVar, keyExpr: '', reverse: 'False' }, 'Sort List'),
        make('print_stmt', 'Print list', { value: outVar }, 'Print Output'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'dict_create':
    case 'json_load_file':
      return [
        make('dict_set', 'Add entry', { dictName: outVar, key: '"status"', value: '"ok"' }, 'Set Dict Key'),
        make('json_save_file', 'Save as JSON', { path: 'summary.json', data: outVar }, 'Save JSON'),
        make('print_stmt', 'Print dict', { value: outVar }, 'Print Dict'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    case 'func_def':
    case 'async_func_def':
      return [
        make('func_call', 'Call this function', { target: 'result', funcName: anchor.params.name || 'my_function', args: '' }, `Call ${anchor.params.name || 'fn'}()`),
        make('print_stmt', 'Print result', { value: latestAny }, 'Print Result'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
    default:
      return [
        make('if_block', 'Branch on condition', { condition: `${outVar}` }, 'If Condition'),
        make('print_stmt', 'Display value', { value: outVar }, `Print ${outVar}`),
        make('json_save_file', 'Save output', { path: 'output.json', data: latestDict === 'summary' ? outVar : latestDict }, 'Save JSON'),
      ].filter((x): x is NextBlockPrediction => Boolean(x));
  }
}
