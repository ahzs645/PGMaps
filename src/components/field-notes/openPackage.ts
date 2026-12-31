import { loadSqlJs } from '@/lib/browserSqlite'
import { readPackage, type ChooseLayers } from '@/lib/fieldNotes/packageReader'
import type { FieldForm } from '@/lib/fieldNotes/forms'
export async function openPackage(bytes: ArrayBuffer, forms: FieldForm[], choose?: ChooseLayers) {
  const SQL = await loadSqlJs()
  const db = new SQL.Database(new Uint8Array(bytes))
  try {
    return await readPackage(
      async (sql) => {
        const result = db.exec(sql)[0]
        return result ? result.values.map((row) => Object.fromEntries(result.columns.map((c, i) => [c, row[i]]))) : []
      },
      () => crypto.randomUUID(),
      new Date().toISOString(),
      forms,
      choose,
    )
  } finally {
    db.close()
  }
}
