import { describe, expect, it } from 'vitest'
import { nextRequest, searchStac, StacSearchError, type StacItem } from './search'

const item = (id: string): StacItem => ({ id, properties: { datetime: '2024-07-13T00:00:00Z' }, assets: {} })

/** A fetch that answers from `pages` in order and records each request. */
function pagedFetch(pages: unknown[]) {
  const calls: { url: string; method: string; body: unknown }[] = []
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null })
    const page = pages[calls.length - 1]
    return page instanceof Response ? page : Response.json(page)
  }
  return { calls, fetch }
}

describe('STAC item search', () => {
  it('follows a pgstac POST next link with the body it carries', async () => {
    const body = { collections: ['c'], bbox: [-123, 53, -122, 54] as [number, number, number, number], limit: 2 }
    const { calls, fetch } = pagedFetch([
      {
        features: [item('a'), item('b')],
        links: [{ rel: 'next', method: 'POST', href: 'https://api.test/search', body: { ...body, token: 'next:c:b' } }],
      },
      { features: [item('c')], links: [{ rel: 'self', href: 'https://api.test/search' }] },
    ])
    const result = await searchStac('https://api.test/', body, { fetch })
    expect(result).toMatchObject({ pages: 2, truncated: false })
    expect(result.items.map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(calls[0]).toEqual({ url: 'https://api.test/search', method: 'POST', body })
    expect(calls[1].body).toEqual({ ...body, token: 'next:c:b' })
  })

  it('follows a GET next link and merges a partial POST body when asked', () => {
    const previous = { url: 'https://api.test/search', body: { collections: ['c'], limit: 5 } }
    expect(nextRequest({ links: [{ rel: 'next', href: 'https://api.test/search?token=x' }] }, previous)).toEqual({
      url: 'https://api.test/search?token=x',
      body: null,
    })
    expect(
      nextRequest(
        { links: [{ rel: 'next', method: 'POST', href: previous.url, merge: true, body: { token: 't' } }] },
        previous,
      ),
    ).toEqual({ url: previous.url, body: { collections: ['c'], limit: 5, token: 't' } })
    expect(nextRequest({ links: [{ rel: 'self', href: previous.url }] }, previous)).toBeNull()
    expect(nextRequest({ links: [{ rel: 'next', href: 'javascript:alert(1)' }] }, previous)).toBeNull()
  })

  it('stops at maxItems and says the list was cut', async () => {
    const next = { rel: 'next', href: 'https://api.test/search?page=2' }
    const { calls, fetch } = pagedFetch([
      { features: [item('a'), item('b')], links: [next] },
      { features: [item('c'), item('d')], links: [next] },
      { features: [item('e')], links: [] },
    ])
    const result = await searchStac('https://api.test', { collections: ['c'] }, { fetch, maxItems: 3 })
    expect(result.items.map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(result.truncated).toBe(true)
    expect(calls).toHaveLength(2)
  })

  it('stops at maxPages', async () => {
    const next = { rel: 'next', href: 'https://api.test/search?page=n' }
    const { fetch } = pagedFetch(Array.from({ length: 5 }, (_, i) => ({ features: [item(String(i))], links: [next] })))
    const result = await searchStac('https://api.test', { collections: ['c'] }, { fetch, maxPages: 2 })
    expect(result).toMatchObject({ pages: 2, truncated: true })
  })

  it('fails with the status, and on an answer without features', async () => {
    const refused = pagedFetch([new Response('no', { status: 502 })])
    await expect(searchStac('https://api.test', { collections: ['c'] }, refused)).rejects.toThrow(
      new StacSearchError('The STAC search answered 502.', 502),
    )
    const odd = pagedFetch([{ type: 'Feature' }])
    await expect(searchStac('https://api.test', { collections: ['c'] }, odd)).rejects.toThrow(/unreadable/)
  })

  it('drops features that are not items', async () => {
    const { fetch } = pagedFetch([{ features: [item('a'), { id: 3 }, null, { id: 'x', properties: {} }], links: [] }])
    const result = await searchStac('https://api.test', { collections: ['c'] }, { fetch })
    expect(result.items.map((i) => i.id)).toEqual(['a'])
  })
})
