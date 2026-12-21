// Portable reports, live marks and the on-demand editor for each standalone tool.
export const GRAPH_KIT_REPORT_FILES = [
  'vendor/graph-kit/src/react/ChartEditor.tsx',
  'vendor/graph-kit/src/react/LiveMarks.tsx',
  ...[
    'editor',
    'report',
    'report-browser',
    'report-core',
    'report-data',
    'report-distribution',
    'report-xy',
    'print',
    'analysis',
    'analysis-svg',
    'profile',
  ].map((entry) => `vendor/graph-kit/src/${entry}.ts`),
]
