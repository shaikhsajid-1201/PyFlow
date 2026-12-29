import type { BlockInstance, PyFlowProject } from '../types/pyflow';
import { createId } from './treeUtils';

function blk(
  defId: string,
  params: Record<string, string>,
  extra?: Partial<Omit<BlockInstance, 'id' | 'defId' | 'params'>>
): BlockInstance {
  return {
    id: createId('tpl'),
    defId,
    params,
    ...extra,
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

export function createSalesReportTemplate(): PyFlowProject {
  const ts = nowIso();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: 'CSV Sales Report Summarizer',
      description: 'Reads sales.csv, totals revenue by region, prints a clean summary, and saves summary.json.',
      author: 'PyFlow Workspace',
      pythonVersion: '3.12+',
      createdAt: ts,
      updatedAt: ts,
    },
    variables: ['rows', 'region_totals', 'grand_total', 'row', 'region', 'amount', 'current', 'report'],
    libraries: [],
    stdinText: '',
    files: [
      {
        id: createId('file'),
        name: 'sales.csv',
        updatedAt: ts,
        content: [
          'date,region,product,amount',
          '2026-12-01,North,Widget Pro,420.50',
          '2026-12-02,South,Sensor Kit,195.00',
          '2026-12-03,North,Cable Pack,84.25',
          '2026-12-04,West,Widget Pro,610.00',
          '2026-12-05,South,Display Unit,340.75',
          '2026-12-06,East,Sensor Kit,275.00',
          '2026-12-07,West,Cable Pack,112.40',
        ].join('\n'),
      },
    ],
    blocks: [
      blk('comment_block', { text: '1. Load sales transactions from CSV' }),
      blk('csv_read_dicts', { target: 'rows', path: 'sales.csv' }),
      blk('dict_create', { name: 'region_totals', value: '{}' }),
      blk('var_set', { name: 'grand_total', value: '0.0' }),
      blk('comment_block', { text: '2. Aggregate revenue for each region' }),
      blk('for_each', { item: 'row', iterable: 'rows' }, {
        body: [
          blk('var_set', { name: 'region', value: 'row["region"]' }),
          blk('var_cast', { target: 'amount', castType: 'float', value: 'row["amount"]' }),
          blk('dict_get', { target: 'current', dictName: 'region_totals', key: 'region', fallback: '0.0' }),
          blk('dict_set', { dictName: 'region_totals', key: 'region', value: 'round(current + amount, 2)' }),
          blk('var_aug', { name: 'grand_total', op: '+=', value: 'amount' }),
        ],
      }),
      blk('math_round', { target: 'grand_total', value: 'grand_total', digits: '2' }),
      blk('datetime_now', { target: 'generated_at', format: '%Y-%m-%d %H:%M:%S' }),
      blk('var_set', {
        name: 'report',
        value: '{"generated_at": generated_at, "row_count": len(rows), "grand_total": grand_total, "by_region": region_totals}',
      }),
      blk('json_save_file', { path: 'summary.json', data: 'report' }),
      blk('str_fstring', { target: 'headline', template: 'Processed {len(rows)} orders · Grand Total: ${grand_total}' }),
      blk('print_stmt', { value: 'headline' }),
      blk('print_stmt', { value: 'f"By region: {region_totals}"' }),
      blk('print_stmt', { value: '"Saved summary.json to workspace files."' }),
    ],
  };
}

export function createLogExtractorTemplate(): PyFlowProject {
  const ts = nowIso();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: 'Log Error Extractor',
      description: 'Scans app.log for ERROR entries with regex, counts occurrences, and writes error_report.txt.',
      author: 'PyFlow Workspace',
      pythonVersion: '3.12+',
      createdAt: ts,
      updatedAt: ts,
    },
    variables: ['log_text', 'errors', 'count', 'report_body'],
    libraries: [],
    stdinText: '',
    files: [
      {
        id: createId('file'),
        name: 'app.log',
        updatedAt: ts,
        content: [
          '2026-12-10 08:12:01 INFO Server started on port 8080',
          '2026-12-10 08:14:22 WARN Disk usage crossed 75%',
          '2026-12-10 08:15:09 ERROR Database timeout connecting to primary replica',
          '2026-12-10 08:15:11 INFO Retrying connection...',
          '2026-12-10 08:16:40 ERROR Failed to send webhook notification (HTTP 503)',
          '2026-12-10 08:19:02 ERROR Database timeout connecting to primary replica',
          '2026-12-10 08:21:15 INFO Health check recovered',
        ].join('\n'),
      },
    ],
    blocks: [
      blk('try_except', { excType: 'FileNotFoundError as err' }, {
        body: [
          blk('file_read', { target: 'log_text', path: 'app.log' }),
          blk('re_findall', { target: 'errors', pattern: 'r".*ERROR.*"', source: 'log_text' }),
          blk('data_len', { target: 'count', source: 'errors' }),
          blk('if_block', { condition: 'count > 0' }, {
            body: [
              blk('str_join', { target: 'report_body', sep: '"\\n"', source: 'errors' }),
              blk('file_write', { path: 'error_report.txt', content: 'report_body' }),
              blk('str_fstring', { target: 'summary', template: 'Found {count} error lines -> saved to error_report.txt' }),
              blk('print_stmt', { value: 'summary' }),
            ],
            elifBranches: [],
            elseBody: [
              blk('print_stmt', { value: '"No errors detected in app.log."' }),
            ],
          }),
        ],
        exceptBody: [
          blk('print_stmt', { value: 'f"Missing log file: {err}"' }),
        ],
        finallyBody: [],
      }),
    ],
  };
}

export function createTextCleanupTemplate(): PyFlowProject {
  const ts = nowIso();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: 'Batch Contact Cleanup',
      description: 'Cleans messy names, removes duplicate emails, sorts alphabetically, and outputs a clean list.',
      author: 'PyFlow Workspace',
      pythonVersion: '3.12+',
      createdAt: ts,
      updatedAt: ts,
    },
    variables: ['raw_names', 'cleaned', 'unique_names', 'ordered'],
    libraries: [],
    stdinText: '',
    files: [],
    blocks: [
      blk('list_create', {
        name: 'raw_names',
        elements: '["  alice smith ", "BOB JONES", "alice smith", "  Carol  Lee", "bob jones  "]',
      }),
      blk('list_comp', {
        target: 'cleaned',
        expr: '" ".join(name.split()).title()',
        item: 'name',
        source: 'raw_names',
        condition: '',
      }),
      blk('set_create', { target: 'unique_names', source: 'cleaned' }),
      blk('list_sort', { target: 'ordered', source: 'unique_names', keyExpr: '', reverse: 'False' }),
      blk('str_fstring', { target: 'header', template: 'Cleaned {len(raw_names)} rows down to {len(ordered)} unique contacts:' }),
      blk('print_stmt', { value: 'header' }),
      blk('for_each', { item: 'person', iterable: 'ordered' }, {
        body: [
          blk('print_stmt', { value: 'f" - {person}"' }),
        ],
      }),
    ],
  };
}

export function createSqliteTemplate(): PyFlowProject {
  const ts = nowIso();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: 'SQLite Tasks Automation',
      description: 'Creates a local SQLite database table, seeds tasks, queries pending items, and prints results.',
      author: 'PyFlow Workspace',
      pythonVersion: '3.12+',
      createdAt: ts,
      updatedAt: ts,
    },
    variables: ['conn', 'pending'],
    libraries: [],
    stdinText: '',
    files: [],
    blocks: [
      blk('raw_python', { code: 'import sqlite3\nconn = sqlite3.connect(":memory:")' }),
      blk('sqlite_exec', {
        target: '',
        conn: 'conn',
        sql: 'CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT, status TEXT)',
      }),
      blk('sqlite_exec', {
        target: '',
        conn: 'conn',
        sql: "INSERT INTO tasks (title, status) VALUES ('Export monthly CSV', 'open'), ('Verify backups', 'done'), ('Send weekly digest', 'open')",
      }),
      blk('sqlite_exec', {
        target: 'pending',
        conn: 'conn',
        sql: "SELECT id, title FROM tasks WHERE status = 'open'",
      }),
      blk('print_stmt', { value: '"Open tasks:"' }),
      blk('for_each', { item: 'row', iterable: 'pending' }, {
        body: [
          blk('print_stmt', { value: 'f"  #{row[0]} — {row[1]}"' }),
        ],
      }),
      blk('raw_python', { code: 'conn.close()' }),
    ],
  };
}

export function createBlankProject(): PyFlowProject {
  const ts = nowIso();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: 'Untitled Automation',
      description: 'Custom visual Python automation script built with PyFlow.',
      author: 'PyFlow Workspace',
      pythonVersion: '3.12+',
      createdAt: ts,
      updatedAt: ts,
    },
    variables: ['result'],
    libraries: [],
    stdinText: '',
    files: [],
    blocks: [
      blk('print_stmt', { value: '"Hello from PyFlow!"' }),
    ],
  };
}

export function createPandasNumpyTemplate(): PyFlowProject {
  const ts = nowIso();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: 'Pandas & NumPy Sales Pipeline',
      description: 'Loads sales.csv into a Pandas DataFrame, computes tax with NumPy stats, groups by region, and saves regional_summary.csv.',
      author: 'PyFlow Workspace',
      pythonVersion: '3.12+',
      createdAt: ts,
      updatedAt: ts,
    },
    variables: ['df', 'amounts', 'avg_order', 'grouped', 'sorted_df'],
    libraries: [],
    stdinText: '',
    files: [
      {
        id: createId('file'),
        name: 'sales.csv',
        updatedAt: ts,
        content: [
          'date,region,product,amount',
          '2026-12-01,North,Widget Pro,420.50',
          '2026-12-02,South,Sensor Kit,195.00',
          '2026-12-03,North,Cable Pack,84.25',
          '2026-12-04,West,Widget Pro,610.00',
          '2026-12-05,South,Display Unit,340.75',
          '2026-12-06,East,Sensor Kit,275.00',
          '2026-12-07,West,Cable Pack,112.40',
        ].join('\n'),
      },
    ],
    blocks: [
      blk('pd_read_csv', { target: 'df', path: 'sales.csv' }),
      blk('pd_clean', { target: 'df', df: 'df', op: 'dropna', fillVal: '0' }),
      blk('pd_add_col', { df: 'df', col: 'with_tax', expr: '(df["amount"] * 1.08).round(2)' }),
      blk('np_array', { target: 'amounts', data: 'df["amount"].to_numpy()' }),
      blk('np_stats', { target: 'avg_order', func: 'np.mean', arr: 'amounts' }),
      blk('pd_groupby', { target: 'grouped', df: 'df', byCol: 'region', valCol: 'with_tax', agg: 'sum' }),
      blk('pd_sort_values', { target: 'sorted_df', df: 'grouped.reset_index()', byCol: 'with_tax', ascending: 'False' }),
      blk('pd_to_csv', { df: 'sorted_df', path: 'regional_summary.csv', index: 'False' }),
      blk('print_stmt', { value: 'f"Average order (NumPy): ${avg_order:.2f}"' }),
      blk('print_stmt', { value: 'sorted_df.to_string(index=False)' }),
    ],
  };
}

export function createPhasedEtlTemplate(): PyFlowProject {
  const ts = nowIso();
  return {
    format: 'pyflow',
    version: 1,
    meta: {
      title: 'Multi-Phase ETL Pipeline',
      description: 'Large-script friendly workflow organized into 4 drill-down Phases: Config, Helper Functions, Transform, and Export.',
      author: 'PyFlow Workspace',
      pythonVersion: '3.12+',
      createdAt: ts,
      updatedAt: ts,
    },
    variables: ['INPUT_FILE', 'OUTPUT_FILE', 'TAX_RATE', 'rows', 'region_totals', 'summary'],
    libraries: [],
    stdinText: '',
    files: [
      {
        id: createId('file'),
        name: 'sales.csv',
        updatedAt: ts,
        content: [
          'date,region,product,amount',
          '2026-12-01,North,Widget Pro,420.50',
          '2026-12-02,South,Sensor Kit,195.00',
          '2026-12-03,North,Cable Pack,84.25',
          '2026-12-04,West,Widget Pro,610.00',
          '2026-12-05,South,Display Unit,340.75',
          '2026-12-06,East,Sensor Kit,275.00',
          '2026-12-07,West,Cable Pack,112.40',
        ].join('\n'),
      },
    ],
    blocks: [
      blk(
        'flow_phase',
        {
          title: '1. Config & Paths',
          description: 'Define file paths, rates, and run settings.',
          color: '#475569',
        },
        {
          body: [
            blk('var_set', { name: 'INPUT_FILE', value: '"sales.csv"' }),
            blk('var_set', { name: 'OUTPUT_FILE', value: '"etl_report.json"' }),
            blk('var_set', { name: 'TAX_RATE', value: '0.08' }),
            blk('datetime_now', { target: 'run_timestamp', format: '%Y-%m-%d %H:%M:%S' }),
          ],
        }
      ),
      blk(
        'flow_phase',
        {
          title: '2. Helper Functions',
          description: 'Reusable business logic isolated in its own phase.',
          color: '#4F46E5',
        },
        {
          body: [
            blk(
              'func_def',
              {
                name: 'apply_tax',
                params: 'amount, rate=TAX_RATE',
                docstring: 'Adds tax and rounds to two decimal places.',
              },
              {
                body: [
                  blk('math_round', { target: 'gross', value: 'amount * (1 + rate)', digits: '2' }),
                  blk('func_return', { value: 'gross' }),
                ],
              }
            ),
          ],
        }
      ),
      blk(
        'flow_phase',
        {
          title: '3. Load & Transform',
          description: 'Read CSV rows and compute regional totals.',
          color: '#0D9488',
        },
        {
          body: [
            blk('csv_read_dicts', { target: 'rows', path: 'sales.csv' }),
            blk('dict_create', { name: 'region_totals', value: '{}' }),
            blk(
              'for_each',
              { item: 'row', iterable: 'rows' },
              {
                body: [
                  blk('var_set', { name: 'region', value: 'row["region"]' }),
                  blk('var_cast', { target: 'raw_amt', castType: 'float', value: 'row["amount"]' }),
                  blk('func_call', { target: 'gross_amt', funcName: 'apply_tax', args: 'raw_amt' }),
                  blk('dict_get', { target: 'prev_val', dictName: 'region_totals', key: 'region', fallback: '0.0' }),
                  blk('dict_set', { dictName: 'region_totals', key: 'region', value: 'round(prev_val + gross_amt, 2)' }),
                ],
              }
            ),
          ],
        }
      ),
      blk(
        'flow_phase',
        {
          title: '4. Export & Summary',
          description: 'Save JSON output and print run metrics.',
          color: '#059669',
        },
        {
          body: [
            blk('var_set', {
              name: 'summary',
              value: '{"generated_at": run_timestamp, "rows": len(rows), "totals_with_tax": region_totals}',
            }),
            blk('json_save_file', { path: 'etl_report.json', data: 'summary' }),
            blk('str_fstring', { target: 'msg', template: 'ETL complete: {len(rows)} rows processed -> etl_report.json' }),
            blk('print_stmt', { value: 'msg' }),
            blk('print_stmt', { value: 'f"Regional totals (incl. tax): {region_totals}"' }),
          ],
        }
      ),
    ],
  };
}

export interface ProjectTemplateInfo {
  id: string;
  title: string;
  description: string;
  tags: string;
  create: () => PyFlowProject;
}

export const PROJECT_TEMPLATES: ProjectTemplateInfo[] = [
  {
    id: 'phased-etl',
    title: 'Multi-Phase ETL Pipeline',
    description: 'Large-script architecture organized into 4 drill-down Phases (Config, Functions, Transform, Export).',
    tags: 'phases · functions · csv',
    create: createPhasedEtlTemplate,
  },
  {
    id: 'pandas-numpy',
    title: 'Pandas & NumPy Sales Pipeline',
    description: 'Load CSV into a DataFrame, compute vectorized stats with NumPy, group by region, and export CSV.',
    tags: 'pandas · numpy · csv',
    create: createPandasNumpyTemplate,
  },
  {
    id: 'sales-csv',
    title: 'CSV Sales Report Summarizer',
    description: 'Aggregate revenue by region from a CSV file and export summary.json.',
    tags: 'csv · json · files',
    create: createSalesReportTemplate,
  },
  {
    id: 'log-extractor',
    title: 'Log Error Extractor',
    description: 'Parse server logs with regex inside a try/except block and save matches.',
    tags: 're · pathlib · errors',
    create: createLogExtractorTemplate,
  },
  {
    id: 'text-cleanup',
    title: 'Batch Contact Cleanup',
    description: 'Normalize whitespace and casing, deduplicate with sets, and sort cleanly.',
    tags: 'lists · sets · strings',
    create: createTextCleanupTemplate,
  },
  {
    id: 'sqlite-tasks',
    title: 'SQLite Tasks Automation',
    description: 'Create an in-memory SQLite table, insert rows, and query open tasks.',
    tags: 'sqlite3 · loops',
    create: createSqliteTemplate,
  },
  {
    id: 'blank',
    title: 'Blank Pipeline',
    description: 'Start from an empty horizontal automation pipeline.',
    tags: 'starter',
    create: createBlankProject,
  },
];
