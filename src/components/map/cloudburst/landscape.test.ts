import { describe, expect, it } from 'vitest'
import { home, neighbourhood } from '@/lib/cloudburst/model'
import { landscapeRequest, pan } from './landscape'

describe('Cloudburst terrain requests', () => {
  it('follows the newest covered centre without starting a new download', () => {
    const request = landscapeRequest(home)
    const next = pan(home, 0.12, -0.08)
    expect(request.follow(pan(home, 0.01, 0))).toBe(true)
    expect(request.follow(next)).toBe(true)
    expect(request.target).toEqual(next)
    expect(request.follow(pan(home, 2, 0))).toBe(false)
    expect(request.follow(neighbourhood)).toBe(false)
    expect(request.target).toEqual(next)
  })
})
