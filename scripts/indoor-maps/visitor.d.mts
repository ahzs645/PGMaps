export function pinnedVisitor(): { sha256: string; files: Record<string, Uint8Array> }
export function writeVisitor(destination: (sha256: string) => string): void
