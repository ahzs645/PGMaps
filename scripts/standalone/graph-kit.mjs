// Portable chart code for the shared report writer. The React editor stays outside the tool.
export const GRAPH_KIT_REPORT_FILES = [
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
].map((entry) => `vendor/graph-kit/src/${entry}.ts`)
