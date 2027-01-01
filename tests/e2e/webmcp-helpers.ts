import type { Page } from '@playwright/test'

export async function installWebMCPTestHost(page: Page) {
  await page.addInitScript(() => {
    type TestTool = {
      name: string
      execute: (input: Record<string, unknown>, options: { signal: AbortSignal }) => Promise<unknown>
    }
    const tools = new Map<string, TestTool>()
    Object.defineProperty(document, 'modelContext', {
      configurable: true,
      value: {
        registerTool: async (tool: TestTool, options?: { signal?: AbortSignal }) => {
          tools.set(tool.name, tool)
          options?.signal?.addEventListener(
            'abort',
            () => {
              if (tools.get(tool.name) === tool) tools.delete(tool.name)
            },
            { once: true },
          )
        },
      },
    })
    Object.assign(window, {
      __webMCPTest: {
        names: () => [...tools.keys()].sort(),
        execute: async (name: string, input: Record<string, unknown>) => {
          const tool = tools.get(name)
          if (!tool) throw new Error(`Tool ${name} is not registered`)
          return tool.execute(input, { signal: new AbortController().signal })
        },
      },
    })
  })
}

export function toolNames(page: Page) {
  return page.evaluate(() =>
    (
      window as typeof window & {
        __webMCPTest: { names: () => string[] }
      }
    ).__webMCPTest.names(),
  )
}

export function executeTool<T>(page: Page, name: string, input: Record<string, unknown>) {
  return page.evaluate(
    ({ name, input }) =>
      (
        window as typeof window & {
          __webMCPTest: {
            execute: (toolName: string, toolInput: Record<string, unknown>) => Promise<unknown>
          }
        }
      ).__webMCPTest.execute(name, input) as Promise<T>,
    { name, input },
  )
}

export function captureRuntimeErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}
