import type {
  BlockDef,
  BlockInstance,
  GeneratedCodeResult,
  PyFlowProject,
} from '../types/pyflow';
import { buildAllBlockDefs } from './codeGenerator';

export function serializePyFlowProject(project: PyFlowProject): string {
  const payload: PyFlowProject = {
    ...project,
    format: 'pyflow',
    version: 1,
    meta: {
      ...project.meta,
      updatedAt: new Date().toISOString(),
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function parsePyFlowProject(rawJson: string): PyFlowProject {
  const parsed = JSON.parse(rawJson) as Partial<PyFlowProject>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.blocks)) {
    throw new Error('This file does not appear to be a valid .pyflow project.');
  }
  const now = new Date().toISOString();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: parsed.meta?.title || 'Imported Automation',
      description: parsed.meta?.description || '',
      author: parsed.meta?.author || 'PyFlow Workspace',
      pythonVersion: parsed.meta?.pythonVersion || '3.12+',
      createdAt: parsed.meta?.createdAt || now,
      updatedAt: parsed.meta?.updatedAt || now,
    },
    variables: Array.isArray(parsed.variables) ? parsed.variables : [],
    libraries: Array.isArray(parsed.libraries) ? parsed.libraries : [],
    files: Array.isArray(parsed.files) ? parsed.files : [],
    blocks: parsed.blocks,
    stdinText: typeof parsed.stdinText === 'string' ? parsed.stdinText : '',
  };
}

export function slugifyFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'pyflow_script'
  );
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function describeBlockPlain(block: BlockInstance, defMap: Record<string, BlockDef>): string {
  const def = defMap[block.defId];
  if (!def) return `Custom block (${block.defId})`;
  const p = block.params;
  switch (block.defId) {
    case 'if_block': return `Check condition \`${p.condition || 'True'}\``;
    case 'for_each': return `Loop over each \`${p.item || 'item'}\` in \`${p.iterable || 'items'}\``;
    case 'for_range': return `Loop \`${p.item || 'i'}\` from \`${p.start || 0}\` to \`${p.stop || 5}\``;
    case 'while_loop': return `Repeat while \`${p.condition || 'True'}\``;
    case 'var_set': return `Assign \`${p.name || 'var'}\` = \`${p.value || ''}\``;
    case 'var_aug': return `Update \`${p.name || 'var'}\` ${p.op || '+='} \`${p.value || 1}\``;
    case 'var_cast': return `Convert \`${p.value || ''}\` to \`${p.castType || 'str'}\` and store in \`${p.target || 'val'}\``;
    case 'csv_read_dicts': return `Load CSV file \`${p.path || 'data.csv'}\` into \`${p.target || 'rows'}\``;
    case 'csv_write_dicts': return `Write rows from \`${p.rows || 'rows'}\` to CSV \`${p.path || 'output.csv'}\``;
    case 'json_load_file': return `Read JSON file \`${p.path || 'data.json'}\` into \`${p.target || 'data'}\``;
    case 'json_save_file': return `Save \`${p.data || '{}'}\` as JSON file \`${p.path || 'summary.json'}\``;
    case 'file_read': return `Read text file \`${p.path || 'input.txt'}\` into \`${p.target || 'content'}\``;
    case 'file_write': return `Write \`${p.content || ''}\` to text file \`${p.path || 'output.txt'}\``;
    case 're_findall': return `Extract regex matches for \`${p.pattern || ''}\` from \`${p.source || ''}\` into \`${p.target || 'matches'}\``;
    case 'print_stmt': return `Display output \`${p.value || ''}\``;
    case 'input_read': return `Prompt user input ("${p.prompt || ''}") into \`${p.target || 'user_input'}\``;
    case 'func_def': return `Define reusable function \`${p.name || 'fn'}(${p.params || ''})\``;
    case 'class_def': return `Define class \`${p.name || 'Class'}\``;
    case 'try_except': return `Safely execute block, catching \`${p.excType || 'Exception'}\``;
    case 'comment_block': return `Note: ${p.text || ''}`;
    case 'datetime_now': return `Capture current timestamp into \`${p.target || 'timestamp'}\``;
    case 'sqlite_exec': return `Run SQL statement \`${p.sql || ''}\``;
    default:
      if (def.callTemplate) {
        const target = p.target?.trim();
        return `${target ? `Compute \`${target}\` via ` : 'Call '}\`${def.callTemplate.target}(...)\``;
      }
      return def.label;
  }
}

function collectWorkflowLines(
  blocks: BlockInstance[],
  defMap: Record<string, BlockDef>,
  depth = 0
): string[] {
  const out: string[] = [];
  const prefix = '  '.repeat(depth);
  let idx = 1;
  for (const block of blocks) {
    if (block.disabled) continue;
    const label = depth === 0 ? `${idx}.` : '-';
    out.push(`${prefix}${label} ${describeBlockPlain(block, defMap)}`);
    idx += 1;
    if (block.body && block.body.length > 0) {
      out.push(...collectWorkflowLines(block.body, defMap, depth + 1));
    }
    if (block.elifBranches && block.elifBranches.length > 0) {
      for (const br of block.elifBranches) {
        out.push(`${prefix}  - Else if \`${br.condition}\`:`);
        out.push(...collectWorkflowLines(br.body, defMap, depth + 2));
      }
    }
    if (block.elseBody && block.elseBody.length > 0) {
      out.push(`${prefix}  - Otherwise:`);
      out.push(...collectWorkflowLines(block.elseBody, defMap, depth + 2));
    }
    if (block.exceptBody && block.exceptBody.length > 0) {
      out.push(`${prefix}  - On error:`);
      out.push(...collectWorkflowLines(block.exceptBody, defMap, depth + 2));
    }
    if (block.finallyBody && block.finallyBody.length > 0) {
      out.push(`${prefix}  - Finally:`);
      out.push(...collectWorkflowLines(block.finallyBody, defMap, depth + 2));
    }
  }
  return out;
}

export function generateHowToRunMarkdown(
  project: PyFlowProject,
  generated: GeneratedCodeResult
): string {
  const slug = slugifyFilename(project.meta.title);
  const scriptFile = `${slug}.py`;
  const hasPip = generated.usedPipPackages.length > 0;
  const pipCmd = hasPip ? `pip install ${generated.usedPipPackages.join(' ')}` : '';
  const hasFiles = project.files.length > 0;
  const hasStdin = project.stdinText.trim().length > 0;

  const sections: string[] = [
    `# How to Run: ${project.meta.title}`,
    '',
    `> ${project.meta.description || 'Python automation script exported from PyFlow.'}`,
    '',
    '## 1. Prerequisites',
    '',
    `- **Python Version**: ${project.meta.pythonVersion || '3.12+'} (check with \`python --version\` or \`python3 --version\`)`,
    hasPip
      ? `- **External Packages**: \`${generated.usedPipPackages.join('`, `')}\``
      : '- **External Packages**: None required — uses Python standard library only.',
    hasFiles
      ? `- **Input Files**: Place the required workspace file(s) in the same folder as \`${scriptFile}\`.`
      : '- **Input Files**: No external input files bundled.',
    '',
    '## 2. Project Setup',
    '',
    'Create a clean working folder and place the exported script inside it:',
    '',
    '```bash',
    `mkdir ${slug}_automation`,
    `cd ${slug}_automation`,
    `# Move ${scriptFile} into this folder`,
    '```',
    '',
    '*(Recommended)* Create and activate a virtual environment:',
    '',
    '```bash',
    '# macOS / Linux',
    'python3 -m venv .venv',
    'source .venv/bin/activate',
    '',
    '# Windows (PowerShell)',
    'python -m venv .venv',
    '.venv\\Scripts\\Activate.ps1',
    '```',
    '',
  ];

  if (hasPip) {
    sections.push(
      '## 3. Install Required Packages',
      '',
      '```bash',
      pipCmd,
      '```',
      ''
    );
  } else {
    sections.push(
      '## 3. Install Dependencies',
      '',
      'No third-party `pip` packages are required for this script.',
      ''
    );
  }

  if (hasFiles) {
    sections.push('## 4. Prepare Input Files', '');
    sections.push('Ensure the following files exist next to the script before running:', '');
    for (const f of project.files) {
      sections.push(`- \`${f.name}\` (${f.content.split('\n').length} lines)`);
    }
    sections.push('');
  }

  sections.push(
    `## ${hasFiles ? '5' : '4'}. Run the Automation`,
    '',
    '```bash',
    `python3 ${scriptFile}`,
    '```',
    '',
    hasStdin
      ? 'When prompted, provide standard input values (one per line as configured in PyFlow).'
      : 'Console output will appear directly in your terminal, and any generated files will be saved in the same folder.',
    '',
    `## ${hasFiles ? '6' : '5'}. Troubleshooting`,
    '',
    '- **`python3: command not found`**: Try running `python ' + scriptFile + '` on Windows or reinstall Python with "Add to PATH" checked.',
    '- **`FileNotFoundError`**: Confirm you are running the command from the same folder containing the input files.',
    hasPip
      ? `- **\`ModuleNotFoundError\`**: Confirm your virtual environment is active and re-run \`${pipCmd}\`.`
      : '- **Need to modify the flow?**: Re-open the `.pyflow` project file inside PyFlow to visually edit blocks and re-export.',
    '',
    `---`,
    `*Generated by PyFlow on ${new Date().toLocaleDateString()}.*`,
  );

  return sections.join('\n');
}

export function generateHighLevelDocMarkdown(
  project: PyFlowProject,
  generated: GeneratedCodeResult
): string {
  const defMap = buildAllBlockDefs(project.libraries);
  const workflowLines = collectWorkflowLines(project.blocks, defMap);
  const enabledLibs = project.libraries.filter((l) => l.enabled);

  const functionsUsed: string[] = [];
  const walkFns = (list: BlockInstance[]) => {
    for (const b of list) {
      if (b.disabled) continue;
      if (b.defId === 'func_def') {
        functionsUsed.push(`- \`${b.params.name || 'function'}(${b.params.params || ''})\`${b.params.docstring ? ` — ${b.params.docstring}` : ''}`);
      } else if (b.defId === 'class_def') {
        functionsUsed.push(`- Class \`${b.params.name || 'Class'}\``);
      }
      if (b.body) walkFns(b.body);
      if (b.elseBody) walkFns(b.elseBody);
      if (b.exceptBody) walkFns(b.exceptBody);
      if (b.finallyBody) walkFns(b.finallyBody);
      b.elifBranches?.forEach((br) => walkFns(br.body));
    }
  };
  walkFns(project.blocks);

  const hasErrorHandling = JSON.stringify(project.blocks).includes('"try_except"');

  const lines: string[] = [
    `# High-Level Script Documentation: ${project.meta.title}`,
    '',
    '## Executive Overview',
    '',
    project.meta.description || 'Automated Python workflow designed visually using PyFlow blocks.',
    '',
    '| Property | Value |',
    '| --- | --- |',
    `| Script File | \`${slugifyFilename(project.meta.title)}.py\` |`,
    `| Project File | \`${slugifyFilename(project.meta.title)}.pyflow\` |`,
    `| Author | ${project.meta.author || 'PyFlow Workspace'} |`,
    `| Target Runtime | Python ${project.meta.pythonVersion || '3.12+'} |`,
    `| Generated Lines | ${generated.lines.length} |`,
    `| Standard Modules | ${generated.usedModules.length ? generated.usedModules.map((m) => `\`${m}\``).join(', ') : 'None (core builtins)'} |`,
    `| External Packages | ${generated.usedPipPackages.length ? generated.usedPipPackages.map((m) => `\`${m}\``).join(', ') : 'None'} |`,
    '',
    '## Automation Workflow',
    '',
    workflowLines.length > 0 ? workflowLines.join('\n') : '_No active blocks on the canvas._',
    '',
    '## Inputs & Workspace Files',
    '',
  ];

  if (project.files.length > 0) {
    for (const f of project.files) {
      lines.push(`- **\`${f.name}\`** — ${f.content.split('\n').length} lines, ${f.content.length} bytes`);
    }
  } else {
    lines.push('- No pre-bundled input files.');
  }

  if (project.stdinText.trim()) {
    lines.push(`- **Standard Input**: Pre-configured (${project.stdinText.trim().split('\n').length} line(s))`);
  }

  lines.push('', '## Dependencies & Imported Libraries', '');
  if (generated.imports.length > 0 || enabledLibs.length > 0) {
    for (const imp of generated.imports) {
      lines.push(`- \`${imp}\``);
    }
    for (const lib of enabledLibs) {
      lines.push(`- **${lib.name}** (${lib.source}) — ${lib.description}`);
    }
  } else {
    lines.push('- Uses only Python built-in functions.');
  }

  if (functionsUsed.length > 0) {
    lines.push('', '## Defined Functions & Classes', '', ...functionsUsed);
  }

  lines.push(
    '',
    '## Reliability & Error Handling',
    '',
    hasErrorHandling
      ? 'This workflow includes structured `try/except` error handling to catch exceptions gracefully and report actionable messages.'
      : 'This workflow runs linearly without explicit `try/except` wrappers. For production scheduling, consider wrapping file I/O or parsing steps in a **Try / Except** block.',
    '',
    '## Maintenance Notes',
    '',
    `- Keep the companion \`.pyflow\` file under version control so non-programmers can inspect or modify steps visually.`,
    `- Generated on ${new Date().toLocaleString()} by PyFlow.`,
  );

  return lines.join('\n');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMd(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

/**
 * Converts PyFlow-generated Markdown into a clean, self-contained printable HTML document
 * ready to open offline in any browser or Print to PDF.
 */
export function markdownToPrintableHtml(title: string, markdown: string): string {
  const lines = markdown.split('\n');
  const htmlParts: string[] = [];
  let inCode = false;
  let codeLang = '';
  let inList = false;
  let listTag: 'ul' | 'ol' = 'ul';
  let inTable = false;

  const closeList = () => {
    if (inList) {
      htmlParts.push(`</${listTag}>`);
      inList = false;
    }
  };

  const closeTable = () => {
    if (inTable) {
      htmlParts.push('</tbody></table>');
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];

    if (raw.startsWith('```')) {
      closeList();
      closeTable();
      if (!inCode) {
        inCode = true;
        codeLang = raw.slice(3).trim();
        htmlParts.push(`<pre><code class="lang-${escapeHtml(codeLang)}">`);
      } else {
        inCode = false;
        htmlParts.push('</code></pre>');
      }
      continue;
    }
    if (inCode) {
      htmlParts.push(`${escapeHtml(raw)}\n`);
      continue;
    }

    const trimmed = raw.trim();
    if (!trimmed) {
      closeList();
      closeTable();
      continue;
    }

    // Horizontal rule
    if (trimmed === '---') {
      closeList();
      closeTable();
      htmlParts.push('<hr />');
      continue;
    }

    // Table row
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      closeList();
      const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
      if (cells.every((c) => /^[-: ]+$/.test(c))) {
        continue;
      }
      if (!inTable) {
        inTable = true;
        htmlParts.push('<table><thead><tr>');
        for (const c of cells) htmlParts.push(`<th>${renderInlineMd(c)}</th>`);
        htmlParts.push('</tr></thead><tbody>');
      } else {
        htmlParts.push('<tr>');
        for (const c of cells) htmlParts.push(`<td>${renderInlineMd(c)}</td>`);
        htmlParts.push('</tr>');
      }
      continue;
    } else {
      closeTable();
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const level = hMatch[1].length;
      htmlParts.push(`<h${level}>${renderInlineMd(hMatch[2])}</h${level}>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      closeList();
      htmlParts.push(`<blockquote>${renderInlineMd(trimmed.slice(1).trim())}</blockquote>`);
      continue;
    }

    // Ordered list
    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (!inList || listTag !== 'ol') {
        closeList();
        inList = true;
        listTag = 'ol';
        htmlParts.push('<ol>');
      }
      htmlParts.push(`<li>${renderInlineMd(olMatch[1])}</li>`);
      continue;
    }

    // Unordered list
    const ulMatch = raw.match(/^\s*[-*]\s+(.+)$/);
    if (ulMatch) {
      if (!inList || listTag !== 'ul') {
        closeList();
        inList = true;
        listTag = 'ul';
        htmlParts.push('<ul>');
      }
      htmlParts.push(`<li>${renderInlineMd(ulMatch[1])}</li>`);
      continue;
    }

    closeList();
    htmlParts.push(`<p>${renderInlineMd(trimmed)}</p>`);
  }

  closeList();
  closeTable();
  if (inCode) htmlParts.push('</code></pre>');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0F172A;
      background: #F8FAFC;
      line-height: 1.65;
      margin: 0;
      padding: 40px 24px;
    }
    .doc {
      max-width: 820px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 48px 52px;
    }
    .toolbar {
      max-width: 820px;
      margin: 0 auto 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 13px;
      color: #64748B;
    }
    .print-btn {
      background: #2563EB;
      color: #fff;
      border: 0;
      padding: 8px 16px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    h1 { font-size: 28px; letter-spacing: -0.02em; margin: 0 0 12px; color: #0F172A; }
    h2 { font-size: 19px; margin: 32px 0 10px; padding-bottom: 6px; border-bottom: 1px solid #E2E8F0; color: #0F172A; }
    h3 { font-size: 15px; margin: 20px 0 8px; color: #1E293B; }
    p, li { font-size: 14.5px; color: #334155; }
    blockquote {
      margin: 12px 0 20px;
      padding: 12px 16px;
      background: #F1F5F9;
      border-radius: 8px;
      color: #334155;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 13px;
      background: #F1F5F9;
      color: #0F172A;
      padding: 2px 6px;
      border-radius: 5px;
    }
    pre {
      background: #0F172A;
      color: #F1F5F9;
      padding: 16px 18px;
      border-radius: 10px;
      overflow-x: auto;
      font-size: 13px;
      line-height: 1.55;
    }
    pre code { background: transparent; color: inherit; padding: 0; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 13.5px;
    }
    th, td {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 1px solid #E2E8F0;
    }
    th { background: #F8FAFC; font-weight: 600; color: #0F172A; }
    ul, ol { padding-left: 22px; }
    li { margin: 5px 0; }
    hr { border: 0; border-top: 1px solid #E2E8F0; margin: 28px 0; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .doc { border: none; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>PyFlow Documentation Export</span>
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <main class="doc">
    ${htmlParts.join('\n')}
  </main>
</body>
</html>`;
}
