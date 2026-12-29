export type TokenKind =
  | 'keyword'
  | 'builtin'
  | 'string'
  | 'number'
  | 'comment'
  | 'operator'
  | 'func'
  | 'plain';

export interface HighlightToken {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
  'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for',
  'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'match', 'case',
  'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with',
  'yield',
]);

const BUILTINS = new Set([
  'abs', 'all', 'any', 'bool', 'dict', 'enumerate', 'filter', 'float', 'input',
  'int', 'isinstance', 'len', 'list', 'map', 'max', 'min', 'open', 'print',
  'range', 'reversed', 'round', 'set', 'sorted', 'str', 'sum', 'tuple', 'type',
  'zip', 'ValueError', 'TypeError', 'KeyError', 'IndexError', 'ZeroDivisionError',
  'FileNotFoundError', 'Exception', 'RuntimeError',
]);

export function tokenizePythonLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Comments
    if (ch === '#') {
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }

    // String prefixes (f, r, b, u)
    if (
      (ch === 'f' || ch === 'r' || ch === 'b' || ch === 'u' || ch === 'F' || ch === 'R') &&
      (line[i + 1] === '"' || line[i + 1] === "'")
    ) {
      const start = i;
      i += 1;
      const quote = line[i];
      const triple = line.slice(i, i + 3) === quote.repeat(3);
      i += triple ? 3 : 1;
      while (i < line.length) {
        if (line[i] === '\\' && i + 1 < line.length) {
          i += 2;
          continue;
        }
        if (triple && line.slice(i, i + 3) === quote.repeat(3)) {
          i += 3;
          break;
        }
        if (!triple && line[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      tokens.push({ kind: 'string', text: line.slice(start, i) });
      continue;
    }

    // Regular strings
    if (ch === '"' || ch === "'") {
      const start = i;
      const quote = ch;
      const triple = line.slice(i, i + 3) === quote.repeat(3);
      i += triple ? 3 : 1;
      while (i < line.length) {
        if (line[i] === '\\' && i + 1 < line.length) {
          i += 2;
          continue;
        }
        if (triple && line.slice(i, i + 3) === quote.repeat(3)) {
          i += 3;
          break;
        }
        if (!triple && line[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      tokens.push({ kind: 'string', text: line.slice(start, i) });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < line.length && /[0-9._eE+-]/.test(line[i])) {
        if ((line[i] === '+' || line[i] === '-') && line[i - 1] !== 'e' && line[i - 1] !== 'E') break;
        i += 1;
      }
      tokens.push({ kind: 'number', text: line.slice(start, i) });
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < line.length && /[A-Za-z0-9_]/.test(line[i])) {
        i += 1;
      }
      const word = line.slice(start, i);
      if (KEYWORDS.has(word)) {
        tokens.push({ kind: 'keyword', text: word });
      } else if (BUILTINS.has(word)) {
        tokens.push({ kind: 'builtin', text: word });
      } else if (line[i] === '(') {
        tokens.push({ kind: 'func', text: word });
      } else {
        tokens.push({ kind: 'plain', text: word });
      }
      continue;
    }

    // Operators / punctuation
    if (/[=+\-*/%<>!&|^~:]/.test(ch)) {
      tokens.push({ kind: 'operator', text: ch });
      i += 1;
      continue;
    }

    // Plain whitespace/punctuation
    const start = i;
    while (i < line.length && !/[#"'0-9A-Za-z_=+\-*/%<>!&|^~:]/.test(line[i])) {
      i += 1;
    }
    if (i === start) i += 1;
    tokens.push({ kind: 'plain', text: line.slice(start, i) });
  }

  return tokens;
}

export function tokenClass(kind: TokenKind): string {
  switch (kind) {
    case 'keyword':
      return 'text-blue-700 dark:text-blue-400 font-medium';
    case 'builtin':
      return 'text-indigo-700 dark:text-indigo-300';
    case 'func':
      return 'text-violet-700 dark:text-violet-300';
    case 'string':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'number':
      return 'text-amber-700 dark:text-amber-400';
    case 'comment':
      return 'text-slate-400 dark:text-slate-500 italic';
    case 'operator':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-800 dark:text-slate-200';
  }
}
