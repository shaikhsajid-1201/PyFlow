import type {
  BlockDef,
  BlockInstance,
  CodeLineMapping,
  GeneratedCodeResult,
  LibraryRecord,
  ModuleImportRef,
} from '../types/pyflow';
import { getCoreBlockMap } from './blockCatalog';

const CORE_MAP = getCoreBlockMap();

function pyQuote(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
  return `"${escaped}"`;
}

function pyFString(value: string): string {
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
  return `f"${escaped}"`;
}

export function buildAllBlockDefs(libraries: LibraryRecord[]): Record<string, BlockDef> {
  const map: Record<string, BlockDef> = { ...CORE_MAP };
  for (const lib of libraries) {
    if (!lib.enabled) continue;
    for (const def of lib.blocks) {
      map[def.id] = def;
    }
  }
  return map;
}

function collectImportString(ref: ModuleImportRef): string {
  if (ref.symbol) {
    return ref.alias
      ? `from ${ref.module} import ${ref.symbol} as ${ref.alias}`
      : `from ${ref.module} import ${ref.symbol}`;
  }
  return ref.alias ? `import ${ref.module} as ${ref.alias}` : `import ${ref.module}`;
}

export function generatePythonCode(
  blocks: BlockInstance[],
  libraries: LibraryRecord[],
  metaTitle?: string
): GeneratedCodeResult {
  const defMap = buildAllBlockDefs(libraries);
  const libMap = new Map<string, LibraryRecord>();
  for (const lib of libraries) {
    libMap.set(lib.id, lib);
  }

  const importSet = new Set<string>();
  const usedModuleSet = new Set<string>();
  const usedPipSet = new Set<string>();
  const usedInlineLibIds = new Set<string>();

  const registerImport = (ref: ModuleImportRef | ModuleImportRef[] | undefined) => {
    if (!ref) return;
    const refs = Array.isArray(ref) ? ref : [ref];
    for (const r of refs) {
      importSet.add(collectImportString(r));
      const rootMod = r.module.split('.')[0];
      usedModuleSet.add(rootMod);
      if (rootMod === 'pandas' || rootMod === 'numpy') {
        usedPipSet.add(rootMod);
      }
    }
  };

  // Emit body lines first (with blockId tags), then prepend imports & helpers
  const bodyEntries: Array<{ text: string; blockId: string | null }> = [];
  const rawRanges: Record<string, { start: number; end: number }> = {};

  const pushLine = (text: string, blockId: string | null) => {
    const idx = bodyEntries.length;
    bodyEntries.push({ text, blockId });
    if (blockId) {
      const existing = rawRanges[blockId];
      if (!existing) {
        rawRanges[blockId] = { start: idx, end: idx };
      } else {
        existing.end = idx;
      }
    }
  };

  const emitBlockList = (list: BlockInstance[], indentLevel: number) => {
    const pad = '    '.repeat(indentLevel);
    const activeBlocks = list.filter((b) => !b.disabled);
    if (activeBlocks.length === 0) {
      pushLine(`${pad}pass`, null);
      return;
    }

    for (const block of activeBlocks) {
      const def = defMap[block.defId];
      if (!def) {
        pushLine(`${pad}# Unknown block: ${block.defId}`, block.id);
        continue;
      }

      if (block.note?.trim()) {
        pushLine(`${pad}# ${block.note.trim()}`, block.id);
      }

      // Register imports and library origins
      if (def.libraryId) {
        const lib = libMap.get(def.libraryId);
        if (lib) {
          if (lib.source === 'micropip' && lib.pipPackage) {
            usedPipSet.add(lib.pipPackage);
          }
          if ((lib.source === 'file' || lib.source === 'paste') && lib.rawCode?.trim()) {
            usedInlineLibIds.add(lib.id);
          } else {
            registerImport(def.moduleImport);
          }
        }
      } else {
        registerImport(def.moduleImport);
      }

      const p = block.params;

      // Custom dynamically generated library block
      if (def.callTemplate) {
        const tpl = def.callTemplate;
        if (tpl.isConstant && tpl.constantExpr) {
          const target = (p.target || 'val').trim();
          pushLine(`${pad}${target} = ${tpl.constantExpr}`, block.id);
          continue;
        }
        const args = tpl.argKeys
          .map((k) => (p[k] ?? '').trim())
          .filter((v) => v !== '');
        const kwArgs = (tpl.kwargKeys ?? [])
          .filter((k) => (p[k] ?? '').trim() !== '')
          .map((k) => `${k}=${(p[k] ?? '').trim()}`);
        const callExpr = `${tpl.target}(${[...args, ...kwArgs].join(', ')})`;
        const assignTarget = tpl.assignToKey ? (p[tpl.assignToKey] ?? '').trim() : '';
        if (assignTarget) {
          pushLine(`${pad}${assignTarget} = ${callExpr}`, block.id);
        } else {
          pushLine(`${pad}${callExpr}`, block.id);
        }
        continue;
      }

      switch (block.defId) {
        // Flow
        case 'flow_phase': {
          const title = p.title?.trim() || 'Phase';
          const desc = p.description?.trim();
          const startIdx = bodyEntries.length;
          pushLine(`${pad}# === Phase: ${title} ===`, block.id);
          if (desc) {
            pushLine(`${pad}# ${desc}`, block.id);
          }
          const children = block.body ?? [];
          if (children.filter((c) => !c.disabled).length > 0) {
            emitBlockList(children, indentLevel);
          } else {
            pushLine(`${pad}# (Empty phase — open to add steps)`, block.id);
          }
          pushLine('', null);
          const endIdx = Math.max(startIdx, bodyEntries.length - 2);
          rawRanges[block.id] = { start: startIdx, end: endIdx };
          break;
        }
        case 'if_block': {
          pushLine(`${pad}if ${p.condition?.trim() || 'True'}:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          for (const br of block.elifBranches ?? []) {
            pushLine(`${pad}elif ${br.condition?.trim() || 'False'}:`, block.id);
            emitBlockList(br.body, indentLevel + 1);
          }
          if (block.elseBody && block.elseBody.length > 0) {
            pushLine(`${pad}else:`, block.id);
            emitBlockList(block.elseBody, indentLevel + 1);
          }
          break;
        }
        case 'for_each': {
          const item = p.item?.trim() || 'item';
          const iter = p.iterable?.trim() || '[]';
          pushLine(`${pad}for ${item} in ${iter}:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }
        case 'for_range': {
          const item = p.item?.trim() || 'i';
          const start = p.start?.trim() || '0';
          const stop = p.stop?.trim() || '5';
          const step = p.step?.trim();
          const args = step && step !== '1' ? `${start}, ${stop}, ${step}` : `${start}, ${stop}`;
          pushLine(`${pad}for ${item} in range(${args}):`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }
        case 'while_loop': {
          pushLine(`${pad}while ${p.condition?.trim() || 'False'}:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }
        case 'break_stmt':
          pushLine(`${pad}break`, block.id);
          break;
        case 'continue_stmt':
          pushLine(`${pad}continue`, block.id);
          break;
        case 'pass_stmt':
          pushLine(`${pad}pass`, block.id);
          break;

        // Variables
        case 'var_set':
          pushLine(`${pad}${p.name?.trim() || 'result'} = ${p.value?.trim() || 'None'}`, block.id);
          break;
        case 'var_aug':
          pushLine(`${pad}${p.name?.trim() || 'total'} ${p.op || '+='} ${p.value?.trim() || '1'}`, block.id);
          break;
        case 'var_cast':
          pushLine(`${pad}${p.target?.trim() || 'val'} = ${p.castType || 'str'}(${p.value?.trim() || '""'})`, block.id);
          break;
        case 'var_unpack':
          pushLine(`${pad}${p.targets?.trim() || 'a, b'} = ${p.value?.trim() || '(0, 0)'}`, block.id);
          break;

        // Data structures
        case 'list_create':
          pushLine(`${pad}${p.name?.trim() || 'items'} = ${p.elements?.trim() || '[]'}`, block.id);
          break;
        case 'list_append':
          pushLine(`${pad}${p.listName?.trim() || 'items'}.append(${p.value?.trim() || 'None'})`, block.id);
          break;
        case 'list_sort': {
          const extra: string[] = [];
          if (p.keyExpr?.trim()) extra.push(`key=${p.keyExpr.trim()}`);
          if (p.reverse === 'True') extra.push('reverse=True');
          const tail = extra.length ? `, ${extra.join(', ')}` : '';
          pushLine(`${pad}${p.target?.trim() || 'sorted_items'} = sorted(${p.source?.trim() || '[]'}${tail})`, block.id);
          break;
        }
        case 'list_comp': {
          const cond = p.condition?.trim() ? ` if ${p.condition.trim()}` : '';
          pushLine(
            `${pad}${p.target?.trim() || 'filtered'} = [${p.expr?.trim() || 'x'} for ${p.item?.trim() || 'x'} in ${p.source?.trim() || '[]'}${cond}]`,
            block.id
          );
          break;
        }
        case 'dict_create':
          pushLine(`${pad}${p.name?.trim() || 'summary'} = ${p.value?.trim() || '{}'}`, block.id);
          break;
        case 'dict_set':
          pushLine(`${pad}${p.dictName?.trim() || 'summary'}[${p.key?.trim() || '"key"'}] = ${p.value?.trim() || 'None'}`, block.id);
          break;
        case 'dict_get':
          pushLine(
            `${pad}${p.target?.trim() || 'val'} = ${p.dictName?.trim() || '{}'}.get(${p.key?.trim() || '"key"'}, ${p.fallback?.trim() || 'None'})`,
            block.id
          );
          break;
        case 'data_len':
          pushLine(`${pad}${p.target?.trim() || 'count'} = len(${p.source?.trim() || '[]'})`, block.id);
          break;
        case 'set_create':
          pushLine(`${pad}${p.target?.trim() || 'unique_items'} = set(${p.source?.trim() || '[]'})`, block.id);
          break;

        // Text & Regex
        case 'str_fstring':
          pushLine(`${pad}${p.target?.trim() || 'message'} = ${pyFString(p.template ?? '')}`, block.id);
          break;
        case 'str_transform':
          pushLine(`${pad}${p.target?.trim() || 'clean_text'} = (${p.source?.trim() || '""'}).${p.method || 'strip'}()`, block.id);
          break;
        case 'str_replace':
          pushLine(
            `${pad}${p.target?.trim() || 'updated_text'} = (${p.source?.trim() || '""'}).replace(${p.find?.trim() || '""'}, ${p.replace?.trim() || '""'})`,
            block.id
          );
          break;
        case 'str_split':
          pushLine(
            `${pad}${p.target?.trim() || 'parts'} = (${p.source?.trim() || '""'}).split(${p.sep?.trim() || '","'})`,
            block.id
          );
          break;
        case 'str_join':
          pushLine(
            `${pad}${p.target?.trim() || 'joined'} = (${p.sep?.trim() || '", "'}).join(${p.source?.trim() || '[]'})`,
            block.id
          );
          break;
        case 're_findall':
          pushLine(
            `${pad}${p.target?.trim() || 'matches'} = re.findall(${p.pattern?.trim() || 'r".+"'}, ${p.source?.trim() || '""'})`,
            block.id
          );
          break;
        case 're_sub':
          pushLine(
            `${pad}${p.target?.trim() || 'cleaned'} = re.sub(${p.pattern?.trim() || 'r"\\s+"'}, ${p.repl?.trim() || '" "'}, ${p.source?.trim() || '""'})`,
            block.id
          );
          break;

        // Math & Random
        case 'math_expr':
          pushLine(`${pad}${p.target?.trim() || 'calc'} = ${p.expr?.trim() || '0'}`, block.id);
          break;
        case 'math_round':
          pushLine(`${pad}${p.target?.trim() || 'rounded'} = round(${p.value?.trim() || '0'}, ${p.digits?.trim() || '2'})`, block.id);
          break;
        case 'math_aggregate':
          pushLine(`${pad}${p.target?.trim() || 'metric'} = ${p.func || 'sum'}(${p.source?.trim() || '[]'})`, block.id);
          break;
        case 'random_int':
          pushLine(`${pad}${p.target?.trim() || 'rand_num'} = random.randint(${p.low?.trim() || '1'}, ${p.high?.trim() || '100'})`, block.id);
          break;
        case 'random_choice':
          pushLine(`${pad}${p.target?.trim() || 'picked'} = random.choice(${p.source?.trim() || '[]'})`, block.id);
          break;

        // Functions & Classes
        case 'func_def': {
          const fname = p.name?.trim() || 'my_function';
          const fparams = p.params?.trim() || '';
          pushLine(`${pad}def ${fname}(${fparams}):`, block.id);
          if (p.docstring?.trim()) {
            pushLine(`${pad}    """${p.docstring.trim().replace(/"""/g, '\\"\\"\\"')}"""`, block.id);
          }
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }
        case 'func_return':
          pushLine(`${pad}return ${p.value?.trim() || 'None'}`, block.id);
          break;
        case 'func_call': {
          const call = `${p.funcName?.trim() || 'func'}(${p.args?.trim() || ''})`;
          if (p.target?.trim()) {
            pushLine(`${pad}${p.target.trim()} = ${call}`, block.id);
          } else {
            pushLine(`${pad}${call}`, block.id);
          }
          break;
        }
        case 'class_def': {
          const cname = p.name?.trim() || 'Record';
          const base = p.base?.trim() ? `(${p.base.trim()})` : '';
          pushLine(`${pad}class ${cname}${base}:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }

        // Files & I/O
        case 'print_stmt':
          pushLine(`${pad}print(${p.value?.trim() || '""'})`, block.id);
          break;
        case 'input_read':
          pushLine(`${pad}${p.target?.trim() || 'user_input'} = input(${pyQuote(p.prompt ?? '')})`, block.id);
          break;
        case 'file_read':
          pushLine(`${pad}${p.target?.trim() || 'content'} = Path(${pyQuote(p.path ?? 'input.txt')}).read_text(encoding="utf-8")`, block.id);
          break;
        case 'file_write':
          pushLine(`${pad}Path(${pyQuote(p.path ?? 'output.txt')}).write_text(str(${p.content?.trim() || '""'}), encoding="utf-8")`, block.id);
          break;
        case 'file_with_open': {
          const handle = p.handle?.trim() || 'f';
          pushLine(`${pad}with open(${p.path?.trim() || '"data.txt"'}, ${pyQuote(p.mode || 'r')}, encoding="utf-8") as ${handle}:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }
        case 'csv_read_dicts': {
          const target = p.target?.trim() || 'rows';
          pushLine(`${pad}with open(${pyQuote(p.path ?? 'data.csv')}, "r", encoding="utf-8", newline="") as _csv_f:`, block.id);
          pushLine(`${pad}    ${target} = list(csv.DictReader(_csv_f))`, block.id);
          break;
        }
        case 'csv_write_dicts': {
          const rowsExpr = p.rows?.trim() || 'rows';
          pushLine(`${pad}with open(${pyQuote(p.path ?? 'output.csv')}, "w", encoding="utf-8", newline="") as _csv_out:`, block.id);
          pushLine(`${pad}    _fieldnames = list(${rowsExpr}[0].keys()) if ${rowsExpr} else []`, block.id);
          pushLine(`${pad}    _writer = csv.DictWriter(_csv_out, fieldnames=_fieldnames)`, block.id);
          pushLine(`${pad}    _writer.writeheader()`, block.id);
          pushLine(`${pad}    _writer.writerows(${rowsExpr})`, block.id);
          break;
        }
        case 'json_load_file':
          pushLine(`${pad}with open(${pyQuote(p.path ?? 'data.json')}, "r", encoding="utf-8") as _json_f:`, block.id);
          pushLine(`${pad}    ${p.target?.trim() || 'data'} = json.load(_json_f)`, block.id);
          break;
        case 'json_save_file':
          pushLine(`${pad}with open(${pyQuote(p.path ?? 'summary.json')}, "w", encoding="utf-8") as _json_out:`, block.id);
          pushLine(`${pad}    json.dump(${p.data?.trim() || '{}'}, _json_out, indent=2)`, block.id);
          break;
        case 'path_list_files':
          pushLine(
            `${pad}${p.target?.trim() || 'files'} = sorted(str(p) for p in Path(${pyQuote(p.folder ?? '.')}).glob(${pyQuote(p.pattern ?? '*')}))`,
            block.id
          );
          break;

        // Errors & Notes
        case 'try_except': {
          pushLine(`${pad}try:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          pushLine(`${pad}except ${p.excType?.trim() || 'Exception as err'}:`, block.id);
          emitBlockList(block.exceptBody ?? [], indentLevel + 1);
          if (block.finallyBody && block.finallyBody.length > 0) {
            pushLine(`${pad}finally:`, block.id);
            emitBlockList(block.finallyBody, indentLevel + 1);
          }
          break;
        }
        case 'raise_error':
          pushLine(`${pad}raise ${p.excType?.trim() || 'ValueError'}(${p.message?.trim() || '""'})`, block.id);
          break;
        case 'assert_check':
          pushLine(`${pad}assert ${p.condition?.trim() || 'True'}, ${p.message?.trim() || '"Assertion failed"'}`, block.id);
          break;
        case 'comment_block': {
          const lines = (p.text ?? '').split('\n');
          for (const line of lines) {
            pushLine(`${pad}# ${line}`, block.id);
          }
          break;
        }
        case 'raw_python': {
          const lines = (p.code ?? 'pass').split('\n');
          for (const line of lines) {
            pushLine(`${pad}${line}`, block.id);
          }
          break;
        }

        // Utilities
        case 'datetime_now':
          pushLine(
            `${pad}${p.target?.trim() || 'timestamp'} = datetime.now().strftime(${pyQuote(p.format || '%Y-%m-%d %H:%M:%S')})`,
            block.id
          );
          break;
        case 'time_sleep':
          pushLine(`${pad}time.sleep(${p.seconds?.trim() || '0.5'})`, block.id);
          break;
        case 'counter_build':
          pushLine(`${pad}${p.target?.trim() || 'counts'} = dict(Counter(${p.source?.trim() || '[]'}))`, block.id);
          break;
        case 'sqlite_exec': {
          const target = p.target?.trim();
          const conn = p.conn?.trim() || 'conn';
          const sql = pyQuote(p.sql ?? 'SELECT 1');
          if (target) {
            pushLine(`${pad}${target} = ${conn}.execute(${sql}).fetchall()`, block.id);
          } else {
            pushLine(`${pad}${conn}.execute(${sql})`, block.id);
          }
          break;
        }

        case 'match_case': {
          pushLine(`${pad}match ${p.subject?.trim() || 'value'}:`, block.id);
          pushLine(`${pad}    case ${p.pattern?.trim() || '_'}:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 2);
          break;
        }
        case 'ternary_expr':
          pushLine(
            `${pad}${p.target?.trim() || 'label'} = ${p.trueVal?.trim() || 'True'} if ${p.condition?.trim() || 'True'} else ${p.falseVal?.trim() || 'False'}`,
            block.id
          );
          break;
        case 'with_stmt': {
          const alias = p.alias?.trim() ? ` as ${p.alias.trim()}` : '';
          pushLine(`${pad}with ${p.expr?.trim() || 'context'}${alias}:`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }
        case 'builtin_check':
          pushLine(`${pad}${p.target?.trim() || 'info'} = ${p.func || 'type'}(${p.value?.trim() || 'None'})`, block.id);
          break;
        case 'builtin_isinstance':
          pushLine(
            `${pad}${p.target?.trim() || 'is_valid'} = isinstance(${p.value?.trim() || 'item'}, ${p.cls?.trim() || 'object'})`,
            block.id
          );
          break;
        case 'var_del':
          pushLine(`${pad}del ${p.target?.trim() || 'temp_var'}`, block.id);
          break;
        case 'tuple_create':
          pushLine(`${pad}${p.name?.trim() || 'coords'} = ${p.elements?.trim() || '()'}`, block.id);
          break;
        case 'list_method': {
          const ln = p.listName?.trim() || 'items';
          const m = p.method || 'append';
          const noArg = m === 'reverse' || m === 'clear' || m === 'copy';
          const call = `${ln}.${m}(${noArg ? '' : p.args?.trim() || ''})`;
          if (p.target?.trim()) {
            pushLine(`${pad}${p.target.trim()} = ${call}`, block.id);
          } else {
            pushLine(`${pad}${call}`, block.id);
          }
          break;
        }
        case 'list_slice': {
          const s = p.start?.trim() || '';
          const e = p.stop?.trim() || '';
          const st = p.step?.trim() ? `:${p.step.trim()}` : '';
          pushLine(`${pad}${p.target?.trim() || 'subset'} = (${p.source?.trim() || '[]'})[${s}:${e}${st}]`, block.id);
          break;
        }
        case 'dict_comp':
          pushLine(
            `${pad}${p.target?.trim() || 'lookup'} = {${p.keyExpr?.trim() || 'k'}: ${p.valExpr?.trim() || 'v'} for ${p.item?.trim() || 'item'} in ${p.source?.trim() || '[]'}}`,
            block.id
          );
          break;
        case 'dict_method': {
          const dn = p.dictName?.trim() || 'summary';
          const m = p.method || 'items';
          const wrapList = m === 'keys' || m === 'values' || m === 'items';
          const call = wrapList ? `list(${dn}.${m}())` : `${dn}.${m}(${m === 'clear' || m === 'copy' ? '' : p.args?.trim() || ''})`;
          if (p.target?.trim()) {
            pushLine(`${pad}${p.target.trim()} = ${call}`, block.id);
          } else {
            pushLine(`${pad}${call}`, block.id);
          }
          break;
        }
        case 'set_operation':
          pushLine(
            `${pad}${p.target?.trim() || 'combined'} = (${p.setA?.trim() || 'set()'}).${p.op || 'union'}(${p.setB?.trim() || 'set()'})`,
            block.id
          );
          break;
        case 'iter_helper': {
          const fn = p.func || 'len';
          const args = p.args?.trim() || 'items';
          const needsList = fn === 'enumerate' || fn === 'reversed' || fn === 'zip' || fn === 'map' || fn === 'filter';
          const expr = needsList ? `list(${fn}(${args}))` : `${fn}(${args})`;
          pushLine(`${pad}${p.target?.trim() || 'result'} = ${expr}`, block.id);
          break;
        }
        case 'str_check':
          pushLine(
            `${pad}${p.target?.trim() || 'found'} = (${p.source?.trim() || '""'}).${p.method || 'startswith'}(${p.arg?.trim() || '""'})`,
            block.id
          );
          break;
        case 're_search':
          pushLine(
            `${pad}${p.target?.trim() || 'match'} = ${p.func || 're.search'}(${p.pattern?.trim() || 'r".+"'}, ${p.source?.trim() || '""'})`,
            block.id
          );
          break;
        case 'math_stdlib_fn':
          pushLine(
            `${pad}${p.target?.trim() || 'val'} = ${p.func || 'math.sqrt'}(${p.args?.trim() || '0'})`,
            block.id
          );
          break;
        case 'async_func_def': {
          const fname = p.name?.trim() || 'fetch_task';
          pushLine(`${pad}async def ${fname}(${p.params?.trim() || ''}):`, block.id);
          emitBlockList(block.body ?? [], indentLevel + 1);
          break;
        }
        case 'func_yield':
          pushLine(`${pad}yield ${p.value?.trim() || 'None'}`, block.id);
          break;
        case 'lambda_assign':
          pushLine(
            `${pad}${p.target?.trim() || 'fn'} = lambda ${p.params?.trim() || 'x'}: ${p.body?.trim() || 'x'}`,
            block.id
          );
          break;
        case 'hash_digest':
          pushLine(
            `${pad}${p.target?.trim() || 'digest'} = hashlib.${p.algo || 'sha256'}(str(${p.text?.trim() || '""'}).encode("utf-8")).hexdigest()`,
            block.id
          );
          break;

        // Pandas
        case 'pd_read_csv':
          pushLine(`${pad}${p.target?.trim() || 'df'} = pd.read_csv(${pyQuote(p.path || 'data.csv')})`, block.id);
          break;
        case 'pd_to_csv':
          pushLine(
            `${pad}${p.df?.trim() || 'df'}.to_csv(${pyQuote(p.path || 'output.csv')}, index=${p.index || 'False'})`,
            block.id
          );
          break;
        case 'pd_dataframe':
          pushLine(`${pad}${p.target?.trim() || 'df'} = pd.DataFrame(${p.data?.trim() || '{}'})`, block.id);
          break;
        case 'pd_read_json':
          pushLine(`${pad}${p.target?.trim() || 'df'} = pd.read_json(${pyQuote(p.path || 'data.json')})`, block.id);
          break;
        case 'pd_to_json':
          pushLine(
            `${pad}${p.df?.trim() || 'df'}.to_json(${pyQuote(p.path || 'report.json')}, orient="records", indent=2)`,
            block.id
          );
          break;
        case 'pd_filter':
          pushLine(
            `${pad}${p.target?.trim() || 'filtered_df'} = (${p.df?.trim() || 'df'}).query(${pyQuote(p.expr || 'amount > 0')})`,
            block.id
          );
          break;
        case 'pd_select_cols':
          pushLine(
            `${pad}${p.target?.trim() || 'subset_df'} = (${p.df?.trim() || 'df'})[${p.cols?.trim() || '[]'}]`,
            block.id
          );
          break;
        case 'pd_add_col':
          pushLine(
            `${pad}${p.df?.trim() || 'df'}[${pyQuote(p.col || 'new_col')}] = ${p.expr?.trim() || '0'}`,
            block.id
          );
          break;
        case 'pd_groupby':
          pushLine(
            `${pad}${p.target?.trim() || 'grouped'} = (${p.df?.trim() || 'df'}).groupby(${pyQuote(p.byCol || 'group')})[${pyQuote(p.valCol || 'value')}].${p.agg || 'sum'}()`,
            block.id
          );
          break;
        case 'pd_sort_values':
          pushLine(
            `${pad}${p.target?.trim() || 'sorted_df'} = (${p.df?.trim() || 'df'}).sort_values(by=${pyQuote(p.byCol || 'value')}, ascending=${p.ascending || 'False'})`,
            block.id
          );
          break;
        case 'pd_clean': {
          const dfExpr = p.df?.trim() || 'df';
          const op = p.op || 'dropna';
          const target = p.target?.trim() || 'clean_df';
          if (op === 'fillna') {
            pushLine(`${pad}${target} = (${dfExpr}).fillna(${p.fillVal?.trim() || '0'})`, block.id);
          } else if (op === 'reset_index') {
            pushLine(`${pad}${target} = (${dfExpr}).reset_index(drop=True)`, block.id);
          } else {
            pushLine(`${pad}${target} = (${dfExpr}).${op}()`, block.id);
          }
          break;
        }
        case 'pd_merge':
          pushLine(
            `${pad}${p.target?.trim() || 'merged_df'} = pd.merge(${p.left?.trim() || 'df_left'}, ${p.right?.trim() || 'df_right'}, on=${pyQuote(p.on || 'id')}, how=${pyQuote(p.how || 'inner')})`,
            block.id
          );
          break;
        case 'pd_inspect': {
          const dfExpr = p.df?.trim() || 'df';
          const op = p.op || 'head';
          const target = p.target?.trim() || 'preview';
          if (op === 'head' || op === 'tail') {
            pushLine(`${pad}${target} = (${dfExpr}).${op}(5)`, block.id);
          } else if (op === 'describe') {
            pushLine(`${pad}${target} = (${dfExpr}).describe()`, block.id);
          } else if (op === 'shape') {
            pushLine(`${pad}${target} = (${dfExpr}).shape`, block.id);
          } else {
            pushLine(`${pad}${target} = list((${dfExpr}).columns)`, block.id);
          }
          break;
        }

        // NumPy
        case 'np_array':
          pushLine(`${pad}${p.target?.trim() || 'arr'} = np.array(${p.data?.trim() || '[]'})`, block.id);
          break;
        case 'np_generate':
          pushLine(`${pad}${p.target?.trim() || 'arr'} = ${p.func || 'np.arange'}(${p.args?.trim() || '10'})`, block.id);
          break;
        case 'np_stats':
          pushLine(`${pad}${p.target?.trim() || 'stat'} = ${p.func || 'np.mean'}(${p.arr?.trim() || 'arr'})`, block.id);
          break;
        case 'np_transform':
          pushLine(`${pad}${p.target?.trim() || 'out_arr'} = np.${p.func || 'round'}(${p.args?.trim() || 'arr'})`, block.id);
          break;
        case 'np_where':
          pushLine(
            `${pad}${p.target?.trim() || 'flags'} = np.where(${p.condition?.trim() || 'arr > 0'}, ${p.trueVal?.trim() || '1'}, ${p.falseVal?.trim() || '0'})`,
            block.id
          );
          break;
        case 'np_dot':
          pushLine(
            `${pad}${p.target?.trim() || 'product'} = np.dot(${p.a?.trim() || 'arr_a'}, ${p.b?.trim() || 'arr_b'})`,
            block.id
          );
          break;
        case 'np_random':
          pushLine(
            `${pad}${p.target?.trim() || 'samples'} = ${p.dist || 'np.random.normal'}(${p.args?.trim() || '0, 1, 5'})`,
            block.id
          );
          break;

        default:
          pushLine(`${pad}# Unsupported block: ${block.defId}`, block.id);
      }
    }
  };

  if (blocks.length > 0) {
    emitBlockList(blocks, 0);
  }

  // Assemble header + imports + optional inline helper modules + body
  const headerLines: Array<{ text: string; blockId: string | null }> = [];
  if (metaTitle?.trim()) {
    headerLines.push({ text: `# ${metaTitle.trim()}`, blockId: null });
    headerLines.push({ text: '# Generated with PyFlow', blockId: null });
    headerLines.push({ text: '', blockId: null });
  }

  const sortedImports = Array.from(importSet).sort((a, b) => {
    const aFrom = a.startsWith('from ') ? 1 : 0;
    const bFrom = b.startsWith('from ') ? 1 : 0;
    if (aFrom !== bFrom) return aFrom - bFrom;
    return a.localeCompare(b);
  });

  if (sortedImports.length > 0) {
    for (const imp of sortedImports) {
      headerLines.push({ text: imp, blockId: null });
    }
    headerLines.push({ text: '', blockId: null });
  }

  // Inline custom uploaded/pasted Python helper modules so script stays standalone
  for (const libId of usedInlineLibIds) {
    const lib = libMap.get(libId);
    if (!lib?.rawCode?.trim()) continue;
    headerLines.push({ text: `# --- Imported module: ${lib.name} ---`, blockId: null });
    for (const line of lib.rawCode.trimEnd().split('\n')) {
      headerLines.push({ text: line, blockId: null });
    }
    headerLines.push({ text: '', blockId: null });
  }

  const offset = headerLines.length;
  const allEntries =
    bodyEntries.length > 0
      ? [...headerLines, ...bodyEntries]
      : [...headerLines, { text: '# Drag blocks onto the canvas to generate Python code', blockId: null }];

  const lines: CodeLineMapping[] = allEntries.map((entry, idx) => ({
    line: idx + 1,
    blockId: entry.blockId,
    text: entry.text,
  }));

  const blockLineRanges: Record<string, { start: number; end: number }> = {};
  for (const [blockId, range] of Object.entries(rawRanges)) {
    blockLineRanges[blockId] = {
      start: range.start + offset + 1,
      end: range.end + offset + 1,
    };
  }

  return {
    code: lines.map((l) => l.text).join('\n'),
    lines,
    imports: sortedImports,
    blockLineRanges,
    usedModules: Array.from(usedModuleSet).sort(),
    usedPipPackages: Array.from(usedPipSet).sort(),
  };
}
