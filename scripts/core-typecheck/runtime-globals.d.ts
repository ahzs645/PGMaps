// The runtime globals a core file may use: names that Node, Hermes (React Native) and browsers all
// provide. Only the core type check (tsconfig.core.json) reads this file; the application's build
// keeps the DOM lib's own, fuller declarations, so nothing here is seen twice.
//
// The shapes are cut down from TypeScript's lib.dom.d.ts to what the three runtimes share. Add a
// member only when every one of them has it. Never declare a name a phone's Hermes lacks
// (WebAssembly, MessageChannel, caches, OffscreenCanvas, createImageBitmap, Worker, Blob,
// structuredClone, DOMException, CompressionStream, setImmediate …): a file that needs one takes
// it as a parameter or stays on the exceptions list (scripts/core-typecheck/exceptions.json).

/* eslint-disable no-var */

interface Console {
  debug(...data: unknown[]): void
  error(...data: unknown[]): void
  info(...data: unknown[]): void
  log(...data: unknown[]): void
  warn(...data: unknown[]): void
}
declare var console: Console

// Timers. The handle is a number, as the DOM lib types it, because that is what the application's
// own build checks these files against.
declare function setTimeout(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number
declare function clearTimeout(id: number | undefined): void
declare function setInterval(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): number
declare function clearInterval(id: number | undefined): void
declare function queueMicrotask(callback: () => void): void

interface Performance {
  now(): number
}
declare var performance: Performance

// Base64 (Hermes has had both since React Native 0.74).
declare function atob(data: string): string
declare function btoa(data: string): string

interface TextEncoder {
  readonly encoding: string
  encode(input?: string): Uint8Array<ArrayBuffer>
}
declare var TextEncoder: {
  prototype: TextEncoder
  new (): TextEncoder
}

interface URLSearchParams {
  append(name: string, value: string): void
  delete(name: string): void
  get(name: string): string | null
  getAll(name: string): string[]
  has(name: string): boolean
  set(name: string, value: string): void
  forEach(callbackfn: (value: string, key: string, parent: URLSearchParams) => void): void
  toString(): string
  [Symbol.iterator](): IterableIterator<[string, string]>
  entries(): IterableIterator<[string, string]>
  keys(): IterableIterator<string>
  values(): IterableIterator<string>
}
declare var URLSearchParams: {
  prototype: URLSearchParams
  new (init?: string[][] | Record<string, string> | string | URLSearchParams): URLSearchParams
}

interface URL {
  hash: string
  host: string
  hostname: string
  href: string
  readonly origin: string
  password: string
  pathname: string
  port: string
  protocol: string
  search: string
  readonly searchParams: URLSearchParams
  username: string
  toString(): string
  toJSON(): string
}
declare var URL: {
  prototype: URL
  new (url: string | URL, base?: string | URL): URL
}

interface AbortSignal {
  readonly aborted: boolean
  readonly reason: any
  throwIfAborted(): void
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void
  removeEventListener(type: 'abort', listener: () => void): void
}
declare var AbortSignal: {
  prototype: AbortSignal
}
interface AbortController {
  readonly signal: AbortSignal
  abort(reason?: any): void
}
declare var AbortController: {
  prototype: AbortController
  new (): AbortController
}

type HeadersInit = [string, string][] | Record<string, string> | Headers
interface Headers {
  append(name: string, value: string): void
  delete(name: string): void
  get(name: string): string | null
  has(name: string): boolean
  set(name: string, value: string): void
  forEach(callbackfn: (value: string, key: string, parent: Headers) => void): void
}
declare var Headers: {
  prototype: Headers
  new (init?: HeadersInit): Headers
}

interface RequestInit {
  body?: string | ArrayBuffer | ArrayBufferView | URLSearchParams | null
  credentials?: 'include' | 'omit' | 'same-origin'
  headers?: HeadersInit
  method?: string
  signal?: AbortSignal | null
}
interface Response {
  readonly headers: Headers
  readonly ok: boolean
  readonly status: number
  readonly statusText: string
  readonly url: string
  arrayBuffer(): Promise<ArrayBuffer>
  json(): Promise<any>
  text(): Promise<string>
}
declare function fetch(input: string | URL, init?: RequestInit): Promise<Response>
