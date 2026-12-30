import type { IncomingMessage, ServerResponse } from 'node:http'

export const PREFIX: string
export function immichDoor(options: {
  address: string
  notes?: string
}): (request: IncomingMessage, response: ServerResponse, parts: string[], query: URLSearchParams) => Promise<void>
export function refuse(request: IncomingMessage, response: ServerResponse, error: unknown): void
