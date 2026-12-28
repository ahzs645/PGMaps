import type { SaveFileType } from '@/lib/saveFile'
const word = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const reportFormats = {
  xlsx: {
    extension: 'xlsx',
    description: 'Excel workbook',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  embedded: { extension: 'docx', description: 'Word with Excel workbook', mime: word },
  docx: { extension: 'docx', description: 'Word document', mime: word },
  pdf: { extension: 'pdf', description: 'PDF document', mime: 'application/pdf' },
  html: { extension: 'html', description: 'HTML report', mime: 'text/html' },
  csv: { extension: 'csv', description: 'Summary CSV', mime: 'text/csv' },
} satisfies Record<string, SaveFileType>
export type ReportFormat = keyof typeof reportFormats
