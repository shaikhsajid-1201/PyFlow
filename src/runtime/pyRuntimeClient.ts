import type { ParsedSymbol, TraceFrame, VirtualFile } from '../types/pyflow';

export interface RawWorkerError {
  type: string;
  message: string;
  line: number | null;
  column: number | null;
  traceback: string;
}

export interface RunExecutionResult {
  ok: boolean;
  trace: Array<Omit<TraceFrame, 'blockId'>>;
  finalLocals: Record<string, string>;
  error: RawWorkerError | null;
  files: Array<{ name: string; content: string }>;
}

export interface IntrospectResult {
  name: string;
  description: string;
  symbols: ParsedSymbol[];
}

export function buildBeginnerErrorHint(errorType: string, message: string): string {
  const lower = message.toLowerCase();
  if (errorType === 'NameError') {
    const match = message.match(/'([^']+)'/);
    const name = match ? match[1] : 'a variable or function';
    return `Python could not find "${name}". Make sure a variable block defines it above this line, check spelling, or import its library.`;
  }
  if (errorType === 'SyntaxError' || errorType === 'IndentationError') {
    return 'There is a syntax issue in an expression or custom Python block. Check quotes, parentheses, colons, and indentation.';
  }
  if (errorType === 'TypeError') {
    if (lower.includes('unsupported operand')) {
      return 'You tried to combine incompatible types (like text and a number). Use a "Convert Type" block to cast values first.';
    }
    if (lower.includes('missing') && lower.includes('argument')) {
      return 'A function call is missing a required input parameter. Fill in the empty socket on that block.';
    }
    return 'An operation received the wrong data type. Inspect the variable values in the Debugger tab right before this line.';
  }
  if (errorType === 'ZeroDivisionError') {
    return 'Your formula divided by zero. Add an "If Condition" block checking that the divisor != 0 before dividing.';
  }
  if (errorType === 'KeyError') {
    return `Dictionary key ${message} was not found. Use "Get Dict Key" with a default fallback value to stay safe.`;
  }
  if (errorType === 'IndexError') {
    return 'You accessed a list index outside its length. Check len(items) before indexing.';
  }
  if (errorType === 'FileNotFoundError') {
    return 'The requested file is not in the Workspace Files panel. Create or upload it in the Files tab before running.';
  }
  if (errorType === 'ValueError') {
    return 'A value had the right type but an invalid format (for example, converting non-numeric text with float() or int()).';
  }
  if (errorType === 'ModuleNotFoundError') {
    return 'This library is not yet loaded in the browser sandbox. Install it via Libraries → micropip when online, or run the exported .py locally.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Pyodide could not download from the CDN while offline. Connect once to cache the WebAssembly runtime for offline use.';
  }
  return 'Check the highlighted block inputs and inspect the variable state just before this step in the Debugger tab.';
}

type PendingEntry = {
  resolve: (val: Record<string, unknown>) => void;
  reject: (err: Error) => void;
};

export interface RuntimeListeners {
  onStatus?: (phase: 'loading' | 'ready', message: string) => void;
  onStdout?: (text: string) => void;
  onStderr?: (text: string) => void;
}

class PyRuntimeClient {
  private worker: Worker | null = null;
  private pending = new Map<string, PendingEntry>();
  private reqCounter = 0;
  private listeners: RuntimeListeners = {};
  public isReady = false;
  public pythonVersion = '3.12';

  setListeners(listeners: RuntimeListeners) {
    this.listeners = listeners;
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./pyodideWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as Record<string, unknown>;
      if (data.type === 'status') {
        this.listeners.onStatus?.('loading', String(data.message ?? 'Loading runtime...'));
        return;
      }
      if (data.type === 'ready') {
        this.isReady = true;
        this.pythonVersion = String(data.version ?? '3.12');
        this.listeners.onStatus?.('ready', `Python ${this.pythonVersion} ready`);
        return;
      }
      if (data.type === 'stdout') {
        this.listeners.onStdout?.(String(data.text ?? ''));
        return;
      }
      if (data.type === 'stderr') {
        this.listeners.onStderr?.(String(data.text ?? ''));
        return;
      }
      if (data.type === 'result' && typeof data.id === 'string') {
        const entry = this.pending.get(data.id);
        if (entry) {
          this.pending.delete(data.id);
          entry.resolve(data);
        }
      }
    };
    worker.onerror = (err) => {
      const message = err.message || 'WebAssembly worker encountered an error.';
      for (const entry of this.pending.values()) {
        entry.reject(new Error(message));
      }
      this.pending.clear();
      this.terminate();
    };
    this.worker = worker;
    return worker;
  }

  private send(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const worker = this.getWorker();
    this.reqCounter += 1;
    const id = `req_${this.reqCounter}_${Date.now().toString(36)}`;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id });
    });
  }

  terminate() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.isReady = false;
    for (const entry of this.pending.values()) {
      entry.reject(new Error('Execution stopped by user.'));
    }
    this.pending.clear();
  }

  async runScript(
    code: string,
    files: VirtualFile[],
    stdinText: string,
    enableTrace: boolean
  ): Promise<RunExecutionResult> {
    const res = await this.send({
      type: 'run',
      code,
      enableTrace,
      stdinText,
      files: files.map((f) => ({ name: f.name, content: f.content })),
    });
    return {
      ok: Boolean(res.ok),
      trace: (res.trace as Array<Omit<TraceFrame, 'blockId'>>) ?? [],
      finalLocals: (res.finalLocals as Record<string, string>) ?? {},
      error: (res.error as RawWorkerError | null) ?? null,
      files: (res.files as Array<{ name: string; content: string }>) ?? [],
    };
  }

  async introspectModule(moduleName: string): Promise<IntrospectResult> {
    const res = await this.send({
      type: 'introspect',
      moduleName,
    });
    if (!res.ok) {
      const errObj = res.error as RawWorkerError | string | undefined;
      throw new Error(typeof errObj === 'string' ? errObj : errObj?.message ?? `Could not inspect ${moduleName}`);
    }
    return res.data as IntrospectResult;
  }

  async parseSourceWithAst(sourceCode: string): Promise<ParsedSymbol[]> {
    const res = await this.send({
      type: 'parse_ast',
      sourceCode,
    });
    if (!res.ok) {
      const errObj = res.error as RawWorkerError | string | undefined;
      throw new Error(typeof errObj === 'string' ? errObj : errObj?.message ?? 'Could not parse Python source.');
    }
    const data = res.data as { symbols: ParsedSymbol[] };
    return data.symbols ?? [];
  }

  async installPackage(packageName: string, moduleName?: string): Promise<IntrospectResult> {
    const res = await this.send({
      type: 'install_package',
      packageName,
      moduleName,
    });
    if (!res.ok) {
      const errObj = res.error as RawWorkerError | string | undefined;
      throw new Error(typeof errObj === 'string' ? errObj : errObj?.message ?? `Failed to install ${packageName}`);
    }
    return res.data as IntrospectResult;
  }
}

export const pyRuntime = new PyRuntimeClient();
