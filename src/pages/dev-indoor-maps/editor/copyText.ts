import { writeClipboardText } from '@pgmaps/geo-toolkit/ui/clipboard-text'

/** Copies something and says so, or why it could not. */
export async function copyText(text: string): Promise<{ text: string; error?: boolean }> {
  try {
    await writeClipboardText(text)
    return { text: 'Copied ' + text }
  } catch {
    return { text: 'The browser did not allow copying. The position is ' + text, error: true }
  }
}
