import Storage from 'expo-sqlite/kv-store'
import { incidents, limit, type Category } from './events'

const key = 'pgmaps.local-diagnostics.v1'
export function readLog() {
  return incidents(Storage.getItemSync(key))
}
export function clearLog() {
  Storage.removeItemSync(key)
}
export function record(category: Category) {
  try {
    Storage.setItemSync(key, JSON.stringify([{ at: Date.now(), category }, ...readLog()].slice(0, limit)))
  } catch {
    // Low storage or unavailable SQLite must not hide the original error.
  }
}
