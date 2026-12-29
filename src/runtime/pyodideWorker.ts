/// <reference lib="webworker" />
/* eslint-disable no-restricted-globals */

const PYODIDE_VERSION = '0.27.8';
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

interface PyodideLike {
  loadPackage: (pkg: string | string[]) => Promise<void>;
  loadPackagesFromImports?: (code: string) => Promise<void>;
  pyimport: (name: string) => {
    install: (pkg: string | string[]) => Promise<void>;
  };
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (key: string, value: unknown) => void;
    get: (key: string) => unknown;
    delete?: (key: string) => void;
  };
  FS: {
    writeFile: (path: string, data: string, opts?: { encoding?: string }) => void;
    readFile: (path: string, opts?: { encoding?: string }) => string;
    readdir: (path: string) => string[];
    stat: (path: string) => { mode: number };
    isDir: (mode: number) => boolean;
    unlink: (path: string) => void;
  };
  setStdout: (opts: { batched: (msg: string) => void }) => void;
  setStderr: (opts: { batched: (msg: string) => void }) => void;
  version?: string;
}

let pyodide: PyodideLike | null = null;
let loadPromise: Promise<PyodideLike> | null = null;
let micropipLoaded = false;

async function ensurePyodide(): Promise<PyodideLike> {
  if (pyodide) return pyodide;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    self.postMessage({ type: 'status', phase: 'loading', message: 'Loading Python WebAssembly runtime...' });
    const mod = await import(/* @vite-ignore */ `${PYODIDE_BASE}pyodide.mjs`);
    const instance: PyodideLike = await mod.loadPyodide({
      indexURL: PYODIDE_BASE,
    });
    instance.setStdout({
      batched: (text: string) => {
        self.postMessage({ type: 'stdout', text });
      },
    });
    instance.setStderr({
      batched: (text: string) => {
        self.postMessage({ type: 'stderr', text });
      },
    });
    pyodide = instance;
    self.postMessage({
      type: 'ready',
      version: instance.version ?? PYODIDE_VERSION,
    });
    return instance;
  })();

  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
}

const HELPER_RUN_SCRIPT = `
import sys
import io
import json
import traceback
import builtins

_pyflow_trace = []
_pyflow_max_steps = 400
_pyflow_step = 0
_pyflow_filename = "<pyflow_script>"
_pyflow_stdin_lines = list(_pf_stdin_lines)
_pyflow_stdin_idx = 0

def _pf_input(prompt=""):
    global _pyflow_stdin_idx
    if prompt:
        print(prompt, end="", flush=True)
    if _pyflow_stdin_idx < len(_pyflow_stdin_lines):
        val = _pyflow_stdin_lines[_pyflow_stdin_idx]
        _pyflow_stdin_idx += 1
        return val
    return ""

_orig_input = builtins.input
builtins.input = _pf_input

def _safe_repr(val):
    try:
        r = repr(val)
        return r if len(r) <= 140 else r[:137] + "..."
    except Exception:
        return "<unprintable>"

def _tracer(frame, event, arg):
    global _pyflow_step
    if frame.f_code.co_filename != _pyflow_filename:
        return _tracer
    if event == "line" and _pyflow_step < _pyflow_max_steps:
        _pyflow_step += 1
        locs = {}
        for k, v in frame.f_locals.items():
            if k.startswith("_") or callable(v) or hasattr(v, "__file__"):
                continue
            locs[k] = _safe_repr(v)
        _pyflow_trace.append({
            "step": _pyflow_step,
            "line": frame.f_lineno,
            "funcName": frame.f_code.co_name,
            "locals": locs,
        })
    return _tracer

_pf_result = {"ok": True, "trace": [], "finalLocals": {}, "error": None}
_pf_ns = {"__name__": "__main__"}

try:
    _compiled = compile(_pf_user_code, _pyflow_filename, "exec")
    if _pf_enable_trace:
        sys.settrace(_tracer)
    exec(_compiled, _pf_ns)
except SyntaxError as exc:
    _pf_result["ok"] = False
    _pf_result["error"] = {
        "type": type(exc).__name__,
        "message": str(exc.msg),
        "line": exc.lineno,
        "column": exc.offset,
        "traceback": traceback.format_exc(),
    }
except BaseException as exc:
    tb_list = traceback.extract_tb(exc.__traceback__)
    err_line = None
    for fr in reversed(tb_list):
        if fr.filename == _pyflow_filename:
            err_line = fr.lineno
            break
    _pf_result["ok"] = False
    _pf_result["error"] = {
        "type": type(exc).__name__,
        "message": str(exc),
        "line": err_line,
        "column": None,
        "traceback": traceback.format_exc(),
    }
finally:
    sys.settrace(None)
    builtins.input = _orig_input
    final_locs = {}
    for k, v in _pf_ns.items():
        if k.startswith("_") or callable(v) or hasattr(v, "__file__"):
            continue
        final_locs[k] = _safe_repr(v)
    _pf_result["trace"] = _pyflow_trace
    _pf_result["finalLocals"] = final_locs

json.dumps(_pf_result)
`;

const HELPER_INTROSPECT_SCRIPT = `
import importlib
import inspect
import json

_mod = importlib.import_module(_pf_mod_name)
_symbols = []
_seen = set()

for _name in sorted(dir(_mod)):
    if _name.startswith("_"):
        continue
    if len(_symbols) >= 48:
        break
    try:
        _obj = getattr(_mod, _name)
    except Exception:
        continue
    if inspect.isroutine(_obj):
        try:
            _sig = inspect.signature(_obj)
            _args = []
            for _pname, _param in _sig.parameters.items():
                if _pname in ("self", "cls"):
                    continue
                _default = None
                if _param.default is not inspect.Parameter.empty:
                    try:
                        _default = repr(_param.default)
                    except Exception:
                        _default = "None"
                _args.append({
                    "name": _pname,
                    "defaultValue": _default,
                    "kind": str(_param.kind),
                })
            _sig_str = f"{_name}{_sig}"
        except Exception:
            _args = [{"name": "arg", "defaultValue": None, "kind": "POSITIONAL_OR_KEYWORD"}]
            _sig_str = f"{_name}(*args)"
        _doc = (inspect.getdoc(_obj) or "").split("\\n")[0][:160]
        _symbols.append({
            "kind": "function",
            "name": _name,
            "args": _args[:6],
            "docstring": _doc,
            "signature": _sig_str,
        })
        _seen.add(_name)
    elif inspect.isclass(_obj) and getattr(_obj, "__module__", "").startswith(_pf_mod_name.split(".")[0]):
        try:
            _sig = inspect.signature(_obj)
            _args = []
            for _pname, _param in _sig.parameters.items():
                if _pname == "self":
                    continue
                _default = None
                if _param.default is not inspect.Parameter.empty:
                    try:
                        _default = repr(_param.default)
                    except Exception:
                        _default = "None"
                _args.append({"name": _pname, "defaultValue": _default})
            _sig_str = f"{_name}{_sig}"
        except Exception:
            _args = []
            _sig_str = f"{_name}()"
        _doc = (inspect.getdoc(_obj) or "").split("\\n")[0][:160]
        _symbols.append({
            "kind": "class",
            "name": _name,
            "args": _args[:6],
            "docstring": _doc,
            "signature": _sig_str,
        })
    elif isinstance(_obj, (int, float, str, bool)) and _name.isupper():
        _symbols.append({
            "kind": "constant",
            "name": _name,
            "args": [],
            "docstring": f"Constant value: {repr(_obj)[:80]}",
            "signature": _name,
        })

_mod_doc = (inspect.getdoc(_mod) or f"Python module '{_pf_mod_name}'").split("\\n")[0][:180]
json.dumps({"name": _pf_mod_name, "description": _mod_doc, "symbols": _symbols})
`;

const HELPER_PARSE_AST_SCRIPT = `
import ast
import json

_tree = ast.parse(_pf_source_code)
_symbols = []

for _node in _tree.body:
    if isinstance(_node, ast.FunctionDef):
        _args_spec = _node.args
        _pos = list(_args_spec.args)
        _defaults = [None] * (len(_pos) - len(_args_spec.defaults)) + [ast.unparse(d) for d in _args_spec.defaults]
        _args = []
        for _a, _d in zip(_pos, _defaults):
            _args.append({"name": _a.arg, "defaultValue": _d})
        _doc = (ast.get_docstring(_node) or "").split("\\n")[0][:160]
        _sig_parts = [f"{x['name']}={x['defaultValue']}" if x['defaultValue'] is not None else x['name'] for x in _args]
        _symbols.append({
            "kind": "function",
            "name": _node.name,
            "args": _args[:8],
            "docstring": _doc,
            "signature": f"{_node.name}({', '.join(_sig_parts)})",
        })
    elif isinstance(_node, ast.ClassDef):
        _doc = (ast.get_docstring(_node) or "").split("\\n")[0][:160]
        _init_args = []
        for _sub in _node.body:
            if isinstance(_sub, ast.FunctionDef) and _sub.name == "__init__":
                _pos = [a for a in _sub.args.args if a.arg != "self"]
                _defaults = [None] * (len(_pos) - len(_sub.args.defaults)) + [ast.unparse(d) for d in _sub.args.defaults]
                for _a, _d in zip(_pos, _defaults):
                    _init_args.append({"name": _a.arg, "defaultValue": _d})
        _sig_parts = [f"{x['name']}={x['defaultValue']}" if x['defaultValue'] is not None else x['name'] for x in _init_args]
        _symbols.append({
            "kind": "class",
            "name": _node.name,
            "args": _init_args[:6],
            "docstring": _doc,
            "signature": f"{_node.name}({', '.join(_sig_parts)})",
        })
    elif isinstance(_node, ast.Assign):
        for _tgt in _node.targets:
            if isinstance(_tgt, ast.Name) and _tgt.id.isupper():
                _symbols.append({
                    "kind": "constant",
                    "name": _tgt.id,
                    "args": [],
                    "docstring": f"Constant: {ast.unparse(_node.value)[:80]}",
                    "signature": _tgt.id,
                })

json.dumps({"symbols": _symbols})
`;

self.onmessage = async (event: MessageEvent) => {
  const msg = event.data as {
    id: string;
    type: 'preload' | 'run' | 'introspect' | 'parse_ast' | 'install_package';
    code?: string;
    files?: Array<{ name: string; content: string }>;
    stdinText?: string;
    enableTrace?: boolean;
    moduleName?: string;
    packageName?: string;
    sourceCode?: string;
  };

  try {
    if (msg.type === 'preload') {
      const py = await ensurePyodide();
      self.postMessage({ id: msg.id, type: 'result', ok: true, version: py.version ?? PYODIDE_VERSION });
      return;
    }

    const py = await ensurePyodide();

    if (msg.type === 'run') {
      const cwd = '/home/pyodide';
      const preExisting = new Set<string>();
      try {
        for (const entry of py.FS.readdir(cwd)) {
          if (entry === '.' || entry === '..') continue;
          preExisting.add(entry);
        }
      } catch {
        // Ignore readdir failure on initial setup
      }

      // Sync virtual workspace files into Pyodide FS
      const providedNames = new Set<string>();
      for (const file of msg.files ?? []) {
        const cleanName = file.name.replace(/^\/+/, '');
        if (!cleanName || cleanName.includes('..')) continue;
        providedNames.add(cleanName);
        py.FS.writeFile(`${cwd}/${cleanName}`, file.content, { encoding: 'utf8' });
      }

      const userCode = msg.code ?? '';
      if (py.loadPackagesFromImports && userCode.trim()) {
        try {
          if (/\b(numpy|pandas)\b/.test(userCode)) {
            self.postMessage({ type: 'status', phase: 'loading', message: 'Loading scientific packages (NumPy/Pandas)...' });
          }
          await py.loadPackagesFromImports(userCode);
        } catch {
          // Proceed so Python emits a clear ModuleNotFoundError if offline/unavailable
        }
      }

      py.globals.set('_pf_user_code', userCode);
      py.globals.set('_pf_enable_trace', Boolean(msg.enableTrace));
      py.globals.set('_pf_stdin_lines', (msg.stdinText ?? '').split('\n'));

      const raw = await py.runPythonAsync(HELPER_RUN_SCRIPT);
      const parsed = JSON.parse(String(raw));

      // Read back text files from working directory
      const outputFiles: Array<{ name: string; content: string }> = [];
      try {
        for (const entry of py.FS.readdir(cwd)) {
          if (entry === '.' || entry === '..' || entry.startsWith('.')) continue;
          const fullPath = `${cwd}/${entry}`;
          try {
            const st = py.FS.stat(fullPath);
            if (py.FS.isDir(st.mode)) continue;
            if (providedNames.has(entry) || !preExisting.has(entry)) {
              const content = py.FS.readFile(fullPath, { encoding: 'utf8' });
              if (content.length <= 512_000) {
                outputFiles.push({ name: entry, content });
              }
            }
          } catch {
            // Skip binary/unreadable entries
          }
        }
      } catch {
        // Ignore FS sync errors
      }

      self.postMessage({
        id: msg.id,
        type: 'result',
        ok: parsed.ok,
        trace: parsed.trace ?? [],
        finalLocals: parsed.finalLocals ?? {},
        error: parsed.error ?? null,
        files: outputFiles,
      });
      return;
    }

    if (msg.type === 'introspect') {
      py.globals.set('_pf_mod_name', msg.moduleName ?? '');
      const raw = await py.runPythonAsync(HELPER_INTROSPECT_SCRIPT);
      const parsed = JSON.parse(String(raw));
      self.postMessage({ id: msg.id, type: 'result', ok: true, data: parsed });
      return;
    }

    if (msg.type === 'parse_ast') {
      py.globals.set('_pf_source_code', msg.sourceCode ?? '');
      const raw = await py.runPythonAsync(HELPER_PARSE_AST_SCRIPT);
      const parsed = JSON.parse(String(raw));
      self.postMessage({ id: msg.id, type: 'result', ok: true, data: parsed });
      return;
    }

    if (msg.type === 'install_package') {
      const pkg = (msg.packageName ?? '').trim();
      if (!pkg) {
        self.postMessage({ id: msg.id, type: 'result', ok: false, error: 'Package name is required.' });
        return;
      }
      if (!micropipLoaded) {
        self.postMessage({ type: 'status', phase: 'loading', message: 'Loading micropip installer...' });
        await py.loadPackage('micropip');
        micropipLoaded = true;
      }
      self.postMessage({ type: 'status', phase: 'loading', message: `Installing ${pkg} via micropip...` });
      const micropip = py.pyimport('micropip');
      await micropip.install(pkg);
      const modCandidate = (msg.moduleName ?? pkg.split(/[=<>!~\[]/)[0].replace(/-/g, '_')).trim();
      py.globals.set('_pf_mod_name', modCandidate);
      const raw = await py.runPythonAsync(HELPER_INTROSPECT_SCRIPT);
      const parsed = JSON.parse(String(raw));
      self.postMessage({ id: msg.id, type: 'result', ok: true, data: parsed });
      return;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      id: msg.id,
      type: 'result',
      ok: false,
      error: {
        type: 'RuntimeError',
        message,
        line: null,
        column: null,
        traceback: message,
      },
    });
  }
};
