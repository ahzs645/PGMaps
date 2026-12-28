import { requireOptionalNativeModule } from 'expo'

interface FieldPdf {
  /** Left, top, width and height as fractions of the visible page. Page numbers start at 1. */
  render(source: string, output: string, page: number, crop: number[], width: number, height: number): Promise<void>
}

export const fieldPdf = requireOptionalNativeModule<FieldPdf>('PGMapsFieldPdf')
