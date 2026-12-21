// The optional single-file build embeds the same local resources as data URLs.
const embedded = document.getElementById('atlas-assets')
const files: Record<string, string> = embedded ? JSON.parse(embedded.textContent!) : {}
export const asset = (name: string) => files[name] ?? name
