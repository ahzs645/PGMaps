import { clamp, lerpAt, placeOf, type Kit } from '../kit'
import { MONTHS, dayRoll, plural } from '../dates'
import type { YearOfRecords } from '../data'
import { Variant, type Readout, type Scene } from './base'

/** Days before the current one that the map and the ticks keep lit. */
export const TRAIL_DAYS = 28

/** The place in one year of records that the single-mark scrubbers share, so changing scrubber keeps it. */
export class Track {
  position: number
  target: number
  constructor(readonly record: YearOfRecords) {
    this.position = this.target = Math.round((record.items.length - 1) * 0.55)
  }

  get count() {
    return this.record.items.length
  }
  get current() {
    return clamp(Math.round(this.target), 0, this.count - 1)
  }
  /** Settled: the drawn position has reached the chosen one. */
  get still() {
    return this.position === this.target
  }
  go(to: number) {
    this.target = clamp(to, 0, this.count - 1)
  }
  settle() {
    this.target = Math.round(this.target)
  }
  advance(kit: Kit, dt: number) {
    this.position = kit.damp(this.position, this.target, 75, dt)
    if (Math.abs(this.position - this.target) < 0.003) this.position = this.target
  }

  private readonly firsts = () => (this.starts ??= this.record.days.map((day) => day.first))
  private starts: number[] | undefined
  dayToItem(day: number) {
    return lerpAt(this.firsts(), day)
  }
  itemToDay(item: number) {
    return placeOf(this.firsts(), item)
  }
  /** How lit an item is: 1 on the current day, fading over the trail behind it. */
  lit(index: number) {
    const { items } = this.record
    const behind = items[Math.round(clamp(this.position, 0, this.count - 1))].dayOfYear - items[index].dayOfYear
    if (behind < 0) return 0
    return behind === 0 ? 1 : clamp(0.8 * (1 - behind / TRAIL_DAYS), 0, 1)
  }
  litDay(day: number) {
    return this.lit(this.record.days[day].first)
  }
  /** Rolling parts of the date of an item. */
  rollOf(index: number) {
    const item = this.record.items[index]
    return dayRoll(item.month, item.day)
  }
}

/** A scrubber that moves one mark through a year of records. */
export abstract class TrackVariant extends Variant {
  constructor(
    k: Kit,
    protected readonly track: Track,
  ) {
    super(k)
  }
  protected get record() {
    return this.track.record
  }
  override cursor(): string | null {
    return null
  }

  override advance(dt: number) {
    this.track.advance(this.k, dt)
  }
  override pick(index: number) {
    this.moveTo(index)
  }
  step(by: number) {
    this.moveTo(this.track.current + by)
  }
  jump(by: number) {
    const { items } = this.record
    const at = this.track.current
    const first = (month: number) =>
      Math.max(
        0,
        items.findIndex((item) => item.month >= clamp(month, 0, 11)),
      )
    const month = items[at].month
    // Back from the middle of a month goes to its start first.
    this.moveTo(
      by > 0 ? (month === 11 ? items.length - 1 : first(month + 1)) : first(at === first(month) ? month - 1 : month),
    )
  }
  end(side: number) {
    this.moveTo(side < 0 ? 0 : this.track.count - 1)
  }
  protected moveTo(index: number) {
    const { items } = this.record
    const before = this.track.current
    this.track.go(index)
    if (this.track.current !== before)
      this.k.click(items[before].month !== items[this.track.current].month ? 'month' : 'line')
  }

  readout(): Readout {
    const at = this.track.current
    const item = this.record.items[at]
    const day = this.record.days[this.record.dayOf[at]]
    const others = day.count - 1
    const found = item.critical ? plural(item.critical, 'critical violation') : 'No critical violations'
    return {
      title: `${MONTHS[item.month]} ${item.day}, ${this.record.year}`,
      detail: `${item.name.replace(/\.$/, '')}. ${found}.${others ? ` ${others} more that day.` : ''}`,
      now: at + 1,
      max: this.track.count,
    }
  }
  scene(): Scene {
    return { kind: 'inspection', index: this.track.current }
  }
}
