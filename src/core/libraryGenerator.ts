import type {
  BlockDef,
  BlockParamDef,
  LibraryRecord,
  ParsedSymbol,
} from '../types/pyflow';
import { createId } from './treeUtils';

export interface StdlibPreset {
  moduleName: string;
  title: string;
  description: string;
  symbols: ParsedSymbol[];
}

export const STDLIB_PRESETS: StdlibPreset[] = [
  {
    moduleName: 'math',
    title: 'math',
    description: 'Mathematical functions, trigonometry, logarithms, and constants.',
    symbols: [
      { kind: 'function', name: 'sqrt', args: [{ name: 'x' }], docstring: 'Return the square root of x.', signature: 'sqrt(x)' },
      { kind: 'function', name: 'ceil', args: [{ name: 'x' }], docstring: 'Return the ceiling of x as an Integral.', signature: 'ceil(x)' },
      { kind: 'function', name: 'floor', args: [{ name: 'x' }], docstring: 'Return the floor of x as an Integral.', signature: 'floor(x)' },
      { kind: 'function', name: 'pow', args: [{ name: 'x' }, { name: 'y' }], docstring: 'Return x raised to the power y.', signature: 'pow(x, y)' },
      { kind: 'function', name: 'log', args: [{ name: 'x' }, { name: 'base', defaultValue: 'math.e' }], docstring: 'Return the logarithm of x to the given base.', signature: 'log(x, base=math.e)' },
      { kind: 'constant', name: 'pi', args: [], docstring: 'Ratio of circumference to diameter (3.14159...).', signature: 'pi' },
    ],
  },
  {
    moduleName: 'os',
    title: 'os',
    description: 'Operating system paths, environment variables, and directory controls.',
    symbols: [
      { kind: 'function', name: 'getcwd', args: [], docstring: 'Return a string representing the current working directory.', signature: 'getcwd()' },
      { kind: 'function', name: 'listdir', args: [{ name: 'path', defaultValue: '"."' }], docstring: 'Return a list of names of entries in the directory.', signature: 'listdir(path=".")' },
      { kind: 'function', name: 'makedirs', args: [{ name: 'name' }, { name: 'exist_ok', defaultValue: 'True' }], docstring: 'Create directories recursively.', signature: 'makedirs(name, exist_ok=True)' },
      { kind: 'function', name: 'getenv', args: [{ name: 'key' }, { name: 'default', defaultValue: '""' }], docstring: 'Return an environment variable if it exists.', signature: 'getenv(key, default="")' },
      { kind: 'function', name: 'remove', args: [{ name: 'path' }], docstring: 'Remove (delete) the file path.', signature: 'remove(path)' },
    ],
  },
  {
    moduleName: 'json',
    title: 'json',
    description: 'Parse JSON strings into Python dicts and serialize Python objects to JSON.',
    symbols: [
      { kind: 'function', name: 'loads', args: [{ name: 's' }], docstring: 'Deserialize a JSON string into a Python object.', signature: 'loads(s)' },
      { kind: 'function', name: 'dumps', args: [{ name: 'obj' }, { name: 'indent', defaultValue: '2' }], docstring: 'Serialize a Python object to a JSON string.', signature: 'dumps(obj, indent=2)' },
    ],
  },
  {
    moduleName: 'hashlib',
    title: 'hashlib',
    description: 'Cryptographic hashes including SHA-256 and MD5 checksums.',
    symbols: [
      { kind: 'function', name: 'sha256', args: [{ name: 'data' }], docstring: 'Create a SHA-256 hash object from bytes (e.g. b"hello").', signature: 'sha256(data)' },
      { kind: 'function', name: 'md5', args: [{ name: 'data' }], docstring: 'Create an MD5 hash object from bytes.', signature: 'md5(data)' },
    ],
  },
  {
    moduleName: 'base64',
    title: 'base64',
    description: 'Encode and decode Base64 text payloads safely.',
    symbols: [
      { kind: 'function', name: 'b64encode', args: [{ name: 's' }], docstring: 'Encode bytes-like object using Base64.', signature: 'b64encode(s)' },
      { kind: 'function', name: 'b64decode', args: [{ name: 's' }], docstring: 'Decode Base64 encoded bytes.', signature: 'b64decode(s)' },
    ],
  },
  {
    moduleName: 'urllib.parse',
    title: 'urllib.parse',
    description: 'Parse, quote, and build URLs and query strings.',
    symbols: [
      { kind: 'function', name: 'urlparse', args: [{ name: 'urlstring' }], docstring: 'Parse a URL into 6 components.', signature: 'urlparse(urlstring)' },
      { kind: 'function', name: 'quote', args: [{ name: 'string' }], docstring: 'URL-encode special characters in a string.', signature: 'quote(string)' },
      { kind: 'function', name: 'urlencode', args: [{ name: 'query' }], docstring: 'Encode a dict of parameters into a query string.', signature: 'urlencode(query)' },
      { kind: 'function', name: 'parse_qs', args: [{ name: 'qs' }], docstring: 'Parse a query string into a dictionary of lists.', signature: 'parse_qs(qs)' },
    ],
  },
  {
    moduleName: 'textwrap',
    title: 'textwrap',
    description: 'Wrap, fill, dedent, and shorten text blocks cleanly.',
    symbols: [
      { kind: 'function', name: 'fill', args: [{ name: 'text' }, { name: 'width', defaultValue: '70' }], docstring: 'Wrap a single paragraph in text, returning a string.', signature: 'fill(text, width=70)' },
      { kind: 'function', name: 'shorten', args: [{ name: 'text' }, { name: 'width', defaultValue: '50' }], docstring: 'Collapse and truncate text to fit width.', signature: 'shorten(text, width=50)' },
      { kind: 'function', name: 'dedent', args: [{ name: 'text' }], docstring: 'Remove common leading whitespace from every line.', signature: 'dedent(text)' },
    ],
  },
  {
    moduleName: 'statistics',
    title: 'statistics',
    description: 'Mean, median, mode, variance, and standard deviation.',
    symbols: [
      { kind: 'function', name: 'mean', args: [{ name: 'data' }], docstring: 'Return the arithmetic mean of numeric data.', signature: 'mean(data)' },
      { kind: 'function', name: 'median', args: [{ name: 'data' }], docstring: 'Return the median (middle value) of numeric data.', signature: 'median(data)' },
      { kind: 'function', name: 'stdev', args: [{ name: 'data' }], docstring: 'Return the sample standard deviation.', signature: 'stdev(data)' },
      { kind: 'function', name: 'mode', args: [{ name: 'data' }], docstring: 'Return the most common data point.', signature: 'mode(data)' },
    ],
  },
  {
    moduleName: 'itertools',
    title: 'itertools',
    description: 'Fast iterators for combinations, permutations, and batching.',
    symbols: [
      { kind: 'function', name: 'chain', args: [{ name: 'iterable_a' }, { name: 'iterable_b' }], docstring: 'Chain multiple iterables into a single sequence.', signature: 'chain(*iterables)' },
      { kind: 'function', name: 'combinations', args: [{ name: 'iterable' }, { name: 'r' }], docstring: 'Return r-length combinations from iterable.', signature: 'combinations(iterable, r)' },
      { kind: 'function', name: 'islice', args: [{ name: 'iterable' }, { name: 'stop' }], docstring: 'Slice an iterator without converting to a list.', signature: 'islice(iterable, stop)' },
    ],
  },
  {
    moduleName: 'shutil',
    title: 'shutil',
    description: 'High-level file copying, moving, archiving, and disk usage.',
    symbols: [
      { kind: 'function', name: 'copy', args: [{ name: 'src' }, { name: 'dst' }], docstring: 'Copy file src to destination dst.', signature: 'copy(src, dst)' },
      { kind: 'function', name: 'move', args: [{ name: 'src' }, { name: 'dst' }], docstring: 'Move a file or directory to another location.', signature: 'move(src, dst)' },
      { kind: 'function', name: 'make_archive', args: [{ name: 'base_name' }, { name: 'format' }, { name: 'root_dir', defaultValue: '"."' }], docstring: 'Create a zip or tar archive from a directory.', signature: 'make_archive(base_name, format, root_dir=".")' },
    ],
  },
];

function splitTopLevelArgs(argStr: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < argStr.length; i += 1) {
    const ch = argStr[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < argStr.length) {
        current += argStr[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      current += ch;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseArgsList(rawArgs: string): Array<{ name: string; defaultValue?: string }> {
  const cleaned = rawArgs.replace(/#.*$/gm, '').trim();
  if (!cleaned) return [];
  const rawParts = splitTopLevelArgs(cleaned);
  const result: Array<{ name: string; defaultValue?: string }> = [];

  for (const part of rawParts) {
    if (part === '*' || part === '/' || part === 'self' || part === 'cls') continue;
    // Strip type annotation outside quotes/defaults
    let eqIdx = -1;
    let depth = 0;
    for (let i = 0; i < part.length; i += 1) {
      const ch = part[i];
      if (ch === '(' || ch === '[' || ch === '{') depth += 1;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (ch === '=' && depth === 0) {
        eqIdx = i;
        break;
      }
    }
    const lhs = eqIdx >= 0 ? part.slice(0, eqIdx).trim() : part.trim();
    const defaultValue = eqIdx >= 0 ? part.slice(eqIdx + 1).trim() : undefined;
    const colonIdx = lhs.indexOf(':');
    const name = (colonIdx >= 0 ? lhs.slice(0, colonIdx) : lhs).replace(/^\*{1,2}/, '').trim();
    if (!name || name === 'self' || name === 'cls') continue;
    result.push({ name, defaultValue });
  }
  return result;
}

function extractLeadingDocstring(lines: string[], startIndex: number): string {
  for (let i = startIndex; i < Math.min(startIndex + 4, lines.length); i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^("""|''')([\s\S]*)/);
    if (m) {
      const q = m[1];
      const rest = m[2];
      const endIdx = rest.indexOf(q);
      if (endIdx >= 0) {
        return rest.slice(0, endIdx).trim().split('\n')[0].slice(0, 160);
      }
      return rest.trim().split('\n')[0].slice(0, 160);
    }
    break;
  }
  return '';
}

/**
 * Offline-instant pure JS Python signature parser so uploaded .py files and pasted code
 * immediately generate blocks even before Pyodide WebAssembly finishes loading.
 */
export function parsePythonSourceFallback(source: string): ParsedSymbol[] {
  const lines = source.split(/\r?\n/);
  const symbols: ParsedSymbol[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;

    // Top-level def
    const fnMatch = line.match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/);
    if (fnMatch) {
      const name = fnMatch[1];
      if (!name.startsWith('_')) {
        const args = parseArgsList(fnMatch[2]);
        const doc = extractLeadingDocstring(lines, i + 1);
        const sigArgs = args.map((a) => (a.defaultValue ? `${a.name}=${a.defaultValue}` : a.name)).join(', ');
        symbols.push({
          kind: 'function',
          name,
          args: args.slice(0, 8),
          docstring: doc,
          signature: `${name}(${sigArgs})`,
        });
      }
      continue;
    }

    // Top-level class
    const clsMatch = line.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (clsMatch) {
      const name = clsMatch[1];
      if (!name.startsWith('_')) {
        const doc = extractLeadingDocstring(lines, i + 1);
        let initArgs: Array<{ name: string; defaultValue?: string }> = [];
        for (let j = i + 1; j < lines.length; j += 1) {
          if (lines[j].trim() && !/^\s+/.test(lines[j])) break;
          const initMatch = lines[j].match(/^\s+def\s+__init__\s*\(([^)]*)\)/);
          if (initMatch) {
            initArgs = parseArgsList(initMatch[1]);
            break;
          }
        }
        const sigArgs = initArgs.map((a) => (a.defaultValue ? `${a.name}=${a.defaultValue}` : a.name)).join(', ');
        symbols.push({
          kind: 'class',
          name,
          args: initArgs.slice(0, 6),
          docstring: doc,
          signature: `${name}(${sigArgs})`,
        });
      }
      continue;
    }

    // Top-level uppercase constants
    const constMatch = line.match(/^([A-Z][A-Z0-9_]{1,})\s*=\s*(.+)$/);
    if (constMatch) {
      symbols.push({
        kind: 'constant',
        name: constMatch[1],
        args: [],
        docstring: `Constant: ${constMatch[2].trim().slice(0, 80)}`,
        signature: constMatch[1],
      });
    }
  }

  return symbols;
}

export function sanitizeModuleName(raw: string): string {
  return raw
    .replace(/\.py$/i, '')
    .replace(/[^A-Za-z0-9_.]/g, '_')
    .replace(/^_+|_+$/g, '') || 'custom_module';
}

export function symbolsToLibraryRecord(opts: {
  name: string;
  source: 'stdlib' | 'file' | 'paste' | 'micropip';
  description?: string;
  pipPackage?: string;
  rawCode?: string;
  symbols: ParsedSymbol[];
}): LibraryRecord {
  const cleanName = sanitizeModuleName(opts.name);
  const libId = createId('lib');
  const isInline = opts.source === 'file' || opts.source === 'paste';

  const blocks: BlockDef[] = opts.symbols.map((sym) => {
    const targetPrefix = isInline ? '' : `${cleanName}.`;
    const fullTarget = `${targetPrefix}${sym.name}`;

    if (sym.kind === 'constant') {
      const def: BlockDef = {
        id: createId(`blkdef_${cleanName}`),
        label: `${cleanName}.${sym.name}`,
        category: 'library',
        kind: 'statement',
        description: sym.docstring || `Read constant ${fullTarget}`,
        libraryId: libId,
        isCustom: true,
        signature: sym.signature,
        docstring: sym.docstring,
        moduleImport: isInline ? undefined : { module: cleanName },
        params: [
          {
            key: 'target',
            label: 'Save to',
            kind: 'variable',
            defaultValue: sym.name.toLowerCase(),
          },
        ],
        callTemplate: {
          target: fullTarget,
          argKeys: [],
          assignToKey: 'target',
          isConstant: true,
          constantExpr: fullTarget,
        },
      };
      return def;
    }

    const argParams: BlockParamDef[] = sym.args.map((arg, idx) => ({
      key: `arg_${idx}_${arg.name}`,
      label: arg.name,
      kind: 'expr',
      defaultValue: arg.defaultValue ?? '',
      optional: arg.defaultValue !== undefined && arg.defaultValue !== null,
      placeholder: arg.defaultValue ? `default: ${arg.defaultValue}` : 'expression',
    }));

    const params: BlockParamDef[] = [
      {
        key: 'target',
        label: 'Save to (opt.)',
        kind: 'variable',
        defaultValue: sym.kind === 'class' ? sym.name.toLowerCase() : 'result',
        optional: true,
        placeholder: 'leave blank to skip',
      },
      ...argParams,
    ];

    const argKeys = argParams.filter((p) => !p.optional).map((p) => p.key);
    const kwargKeys: string[] = [];
    // Keep positional syntax clean by putting all args in argKeys in order
    const allArgKeys = argParams.map((p) => p.key);

    return {
      id: createId(`blkdef_${cleanName}`),
      label: isInline ? sym.name : `${cleanName}.${sym.name}`,
      category: 'library',
      kind: 'statement',
      description: sym.docstring || `Call ${sym.signature}`,
      libraryId: libId,
      isCustom: true,
      signature: sym.signature,
      docstring: sym.docstring,
      moduleImport: isInline ? undefined : { module: cleanName },
      params,
      callTemplate: {
        target: fullTarget,
        argKeys: allArgKeys.length > 0 ? allArgKeys : argKeys,
        kwargKeys,
        isClass: sym.kind === 'class',
        assignToKey: 'target',
      },
    };
  });

  return {
    id: libId,
    name: cleanName,
    source: opts.source,
    pipPackage: opts.pipPackage,
    description: opts.description || `${opts.symbols.length} blocks generated from ${cleanName}.`,
    rawCode: opts.rawCode,
    enabled: true,
    blocks,
    addedAt: new Date().toISOString(),
  };
}
