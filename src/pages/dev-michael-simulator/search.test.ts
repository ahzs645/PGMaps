import { describe, expect, it } from 'vitest'
import { choose, jobStep, practice, restoreRun, saveRun, score, tick, restKeys, type Run } from './core/drive'
import { practiceAction } from './core/fieldwork'
import { jobFor, type Item } from './core/jobs'
import { indexOf, stops } from './core/trip'

const resume = (r: Run) => restoreRun(JSON.parse(saveRun(r)))

describe('Looking for parts and supplies', () => {
  it('keeps both inspected locations through reloads and resets the work before fitting each part', () => {
    const found = new Set<Item>()
    for (const [index, stop] of stops.entries()) {
      if (!jobFor(index)) continue
      let r = practice(index, true)
      for (let n = 0; n < 60 && r.index === index; n++) {
        const step = jobStep(r)!
        if (!step.search) {
          choose(r, step.challenge ? practiceAction(r, step.challenge) : step.choices.findIndex((c) => !c.wrong))
          continue
        }
        const item = step.search
        found.add(item)
        expect(step.choices).toHaveLength(3)
        const before = score(r)
        const times = r.finds
        const empty = step.choices.flatMap((c, i) => (c.wrong ? [i] : []))
        expect(empty).toHaveLength(2)
        expect(step.choices[empty[0]].wrong).not.toBe(step.choices[empty[1]].wrong)
        for (const i of empty) {
          const seconds = r.seconds
          choose(r, i)
          expect(r.message).toBe(step.choices[i].wrong)
          expect(r.seconds).toBe(seconds + 4)
          r = resume(r)
          const current = jobStep(r)!
          expect(current.text).not.toBe(step.text)
          expect(current.choices[i].checked).toBe(true)
          const saved = saveRun(r)
          choose(r, i)
          expect(saveRun(r)).toBe(saved)
        }
        expect(jobStep(r)!.choices.filter((c) => c.checked)).toHaveLength(2)
        const correct = step.choices.findIndex((c) => c.give === item)
        choose(r, correct)
        expect(r.kit).toContain(item)
        expect(r.finds).toBe(times + 1)
        expect(score(r)).toBe(before + 35 - 20)
        r = resume(r)
        expect(r.work).toBe(0)
        expect(jobStep(r)!.search).toBeUndefined()
      }
      expect(r.index, stop.id).toBeGreaterThan(index)
    }
    expect(found.size).toBe(15)
  })
  it('rejects a saved search with a hidden find or a nonexistent fourth location', () => {
    const r = practice(indexOf('wheel'), true)
    expect(jobStep(r)!.search).toBe('wheel')
    for (const work of [4, 7, 8]) {
      expect(() => resume({ ...r, work })).toThrow('Invalid task')
    }
  })
  it('keeps the mower’s condition through a dry tank and a refill, including a missing reserve can', () => {
    const r = practice(indexOf('fuel'))
    r.kit = r.kit.filter((i) => i !== 'can')
    r.condition = 91
    r.distance = stops[r.index].approach - 0.01
    tick(r, { ...restKeys(), forward: true }, 0.1)
    expect(r.fuel).toBe(0)
    choose(r, 1)
    expect(jobStep(r)!.search).toBe('can')
    choose(r, 0)
    choose(r, 1)
    expect(r.fuel).toBe(100)
    expect(r.condition).toBe(91)
    expect(r.task).toBe(false)
  })
  it('brings the axe back at Pahrump and clears failed attempts before packing or welding', () => {
    const before = practice(indexOf('rack'), true)
    expect(before.kit).toContain('axe')
    const withoutAxe = { ...before, kit: before.kit.filter((i) => i !== 'axe') }
    expect(jobStep(withoutAxe)!.choices).toHaveLength(2)
    choose(before, 2)
    const r = resume(before)
    expect(jobStep(r)!.choices[2].checked).toBe(true)
    choose(r, 2)
    expect(r.stumbles).toBe(1)
    expect(r.kit).toContain('axe')

    const weld = resume(r)
    choose(weld, 1)
    expect(weld.seconds).toBe(184)
    expect(weld.fuel).toBe(78)
    expect(weld.condition).toBe(100)
    expect(weld.packed).toBe(false)

    choose(r, 0)
    expect(jobStep(r)!.challenge).toBe('pack')
    expect(r.work).toBe(0)
    for (let i = 0; i < 6 && !r.packed; i++) choose(r, practiceAction(r, 'pack'))
    expect(r.seconds).toBe(4)
    expect(r.packed).toBe(true)
    expect(r.kit).toContain('light')
  })
  it('keeps the numbered diagnosis and parts search separate', () => {
    const r = practice(indexOf('chain'), true)
    choose(r, 0)
    expect(jobStep(resume(r))!.choices[0].checked).toBe(true)
    choose(r, 1)
    expect(jobStep(r)!.search).toBe('chain')
    expect(jobStep(r)!.choices.some((c) => c.checked)).toBe(false)
    choose(r, 0)
    expect(r.stumbles).toBe(2)
    choose(r, 1)
    expect(jobStep(r)!.choices.some((c) => c.checked)).toBe(false)
  })
  it('does not count unrelated number keys or a repeated peg as mistakes', () => {
    const r = practice(indexOf('canyon'), true)
    choose(
      r,
      jobStep(r)!.choices.findIndex((c) => !c.wrong),
    )
    const first = practiceAction(r, 'tent')
    choose(r, first)
    choose(r, first)
    choose(r, 6)
    expect(r.pegs).toBe(1)
    expect(r.stumbles).toBe(0)
    choose(r, (first + 1) % 4)
    expect(r.stumbles).toBe(1)
  })
})
