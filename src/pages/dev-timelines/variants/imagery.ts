import { clamp, mix, nearest, spread } from '../kit'
import { MONTHS, dayNumber, isoRoll, niceDate, partsOf } from '../dates'
import { Variant, playChip, type Chip, type Readout, type Scene } from './base'

/** A date held this long is asked for, so a scrub past it is not, ms. */
const ASK_AFTER_MS = 140
/** Play shows each picture at least this long, ms. */
const PLAY_HOLD_MS = 900

export interface Release {
  id: string
  date: string
  /** This release changed the picture at the map's centre. */
  changes: boolean
}
export interface Photo {
  /** The release it first came with. */
  release: string
  date: string
  detail: string
}
/** What the map and the feed know, handed in as it changes. */
export interface ImageryState {
  releases: readonly Release[]
  /** False until the feed has said which releases change this place. */
  checked: boolean
  photos: readonly Photo[] | null
  photosFailed: boolean
  /** The release on the map, and those it has already drawn here. */
  shown: string | null
  ready: ReadonlySet<string>
  capture: string
  problem: string
  askForPhotos: () => void
}
export const NO_IMAGERY: ImageryState = {
  releases: [],
  checked: false,
  photos: null,
  photosFailed: false,
  shown: null,
  ready: new Set(),
  capture: '',
  problem: '',
  askForPhotos: () => {},
}

abstract class ImageryVariant extends Variant {
  protected state = NO_IMAGERY
  /** The release asked for: it follows the chosen one after a short pause. */
  protected asked: string | null = null
  private wait = 0

  feed(state: ImageryState) {
    if (state === this.state) return
    const fresh = state.releases !== this.state.releases || state.photos !== this.state.photos
    this.state = state
    if (fresh && state.releases.length) {
      this.arrange()
      if (this.k.width) this.layout()
    }
  }
  /** The lists changed: keep the chosen date. */
  protected abstract arrange(): void
  protected abstract get chosen(): string | null

  protected changed() {
    this.wait = 0
  }
  protected ask(dt: number) {
    this.wait += dt
    const { chosen } = this
    if (chosen && (this.wait > ASK_AFTER_MS || this.state.ready.has(chosen) || !this.asked)) this.asked = chosen
  }
  scene(): Scene {
    return { kind: 'release', id: this.asked }
  }
  protected get empty(): Readout {
    return {
      title: this.state.problem || 'Loading the release dates',
      detail: this.state.problem ? 'The map keeps its street view.' : 'From Esri’s Wayback archive.',
      now: 0,
      max: 0,
    }
  }
  protected drawEmpty() {
    this.k.text(this.empty.title, this.k.width / 2, this.k.height / 2, 14, 0.8, undefined, 500)
  }
}

type List = 'releases' | 'changes' | 'photos'
interface Mark {
  release: string
  date: string
  tall: boolean
}

/** A track that shows what is ready: the map keeps the last picture until the next has arrived. */
export class LoadedTrack extends ImageryVariant {
  private list: List = 'changes'
  private marks: Mark[] = []
  private xs: number[] = []
  private x0 = 0
  private span = 1
  private index = 0
  private markX = 0
  private playing = false
  private held = 0
  private turn = 0

  protected get chosen() {
    return this.marks[this.index]?.release ?? null
  }
  protected arrange() {
    const keep = this.marks[this.index]?.release ?? null
    const { releases, photos, checked } = this.state
    const local = releases.filter((release) => release.changes)
    if (this.list === 'photos' && photos)
      this.marks = photos.map(({ release, date }) => ({ release, date, tall: true }))
    else
      this.marks = (this.list !== 'releases' && checked && local.length ? local : releases).map(
        ({ id, date, changes }) => ({
          release: id,
          date,
          tall: changes,
        }),
      )
    this.index = this.indexOf(keep)
    this.changed()
  }
  /** The mark showing what this release shows: itself, or the last change before it. */
  private indexOf(release: string | null) {
    const exact = this.marks.findIndex((mark) => mark.release === release)
    if (exact >= 0) return exact
    const date = this.state.releases.find((entry) => entry.id === release)?.date
    if (!date) return this.marks.length - 1
    let best = 0
    const dateOf = (mark: Mark) => this.state.releases.find((entry) => entry.id === mark.release)?.date ?? ''
    this.marks.forEach((mark, i) => {
      if (dateOf(mark) <= date) best = i
    })
    return best
  }
  private choose(list: List) {
    this.playing = false
    this.list = list
    if (list === 'photos') this.state.askForPhotos()
    this.arrange()
    this.layout()
  }
  override layout() {
    if (!this.marks.length) return
    const { width } = this.k
    this.span = Math.min(width - 48, 1100)
    this.x0 = (width - this.span) / 2
    this.xs = spread(
      this.marks.map((mark) => this.xOf(mark.date)),
      width < 600 ? 16 : 22,
      this.x0,
      this.x0 + this.span,
    )
    this.markX = this.xs[this.index]
  }
  private xOf(date: string) {
    const [a, b] = [dayNumber(this.marks[0].date), dayNumber(this.marks[this.marks.length - 1].date)]
    return this.x0 + ((dayNumber(date) - a) / (b - a || 1)) * this.span
  }
  private set(index: number) {
    const next = clamp(index, 0, this.marks.length - 1)
    if (next === this.index) return
    this.index = next
    this.held = 0
    this.changed()
    this.k.click(this.marks[next].tall ? 'month' : 'line')
  }
  override down() {
    this.playing = false
    this.drag()
  }
  override drag() {
    if (this.xs.length) this.set(nearest(this.xs, this.k.pointer.x))
  }
  step(by: number) {
    this.playing = false
    this.set(this.index + by)
  }
  jump(by: number) {
    this.step(by * 5)
  }
  end(side: number) {
    this.step(side * this.marks.length)
  }
  override toggle() {
    this.playing = !this.playing
    if (this.playing && this.index === this.marks.length - 1) this.set(0)
  }
  override chips(): Chip[] {
    const { releases, checked, photos, photosFailed } = this.state
    if (!releases.length) return []
    const changes = releases.filter((release) => release.changes).length
    const waiting = this.list === 'photos' && !photos && !photosFailed
    return [
      playChip(this.playing, () => this.toggle()),
      { label: `All ${releases.length} releases`, on: this.list === 'releases', press: () => this.choose('releases') },
      {
        label: checked ? `${changes} that change here` : 'Checking this spot',
        on: this.list === 'changes',
        press: () => this.choose('changes'),
      },
      {
        label: photos
          ? `${photos.length} photos`
          : waiting
            ? 'Reading photo dates'
            : photosFailed
              ? 'Photo dates unavailable'
              : 'Photos only',
        on: this.list === 'photos',
        press: () => this.choose('photos'),
      },
    ]
  }
  readout(): Readout {
    const mark = this.marks[this.index]
    if (!mark) return this.empty
    const shown = this.state.releases.find((release) => release.id === this.state.shown)
    const late = shown && shown.id !== mark.release
    const photo = this.list === 'photos' && this.state.photos ? this.state.photos[this.index] : null
    return {
      title: niceDate(mark.date),
      detail: late
        ? `Loading. The map keeps ${niceDate(shown.date)} until this one is ready.`
        : photo
          ? `The day this photo was taken. ${photo.detail}`
          : `Release date. ${this.state.capture}`,
      now: this.index,
      max: this.marks.length - 1,
    }
  }

  frame(dt: number) {
    if (!this.marks.length || !this.xs.length) return this.drawEmpty()
    this.ask(dt)
    const { k, marks } = this
    const { palette, width, pointer, height } = k
    const y = k.fit(height * 0.48, 54)
    const { shown, ready } = this.state
    const arrived = shown === marks[this.index].release
    if (arrived) this.held += dt
    if (this.playing && arrived && this.held > PLAY_HOLD_MS) {
      if (this.index < marks.length - 1) this.set(this.index + 1)
      else this.playing = false
    }
    this.markX = k.damp(this.markX, this.xs[this.index], 38, dt)
    k.bar(this.x0 + this.span / 2, y, this.span + 14, 2, 0.2)
    const thick = marks.length > 40 ? 2.4 : 4
    marks.forEach((mark, i) => {
      const x = this.xs[i]
      const h = (mark.tall ? 18 : 9) + 9 * Math.exp(-(((x - this.markX) / 16) ** 2))
      k.bar(x, y, thick, h, ready.has(mark.release) ? 1 : 0.36)
    })
    const [first, last] = [partsOf(marks[0].date).year, partsOf(marks[marks.length - 1].date).year]
    const every = Math.max(1, Math.ceil(40 / (this.span / (last - first + 1))))
    for (let year = first + 1; year <= last; year += every) {
      const x = this.xOf(`${year}-01-01`)
      if (x < this.x0 + 16 || x > this.x0 + this.span - 12) continue
      k.bar(x, y + 22, 1.5, 5, 0.4)
      k.text(year, x, y + 37, 13, 0.7, undefined, 500)
    }
    if (pointer.over && !pointer.down && !pointer.touch) {
      const i = nearest(this.xs, pointer.x)
      if (i !== this.index && Math.abs(this.xs[i] - this.markX) > 80)
        k.text(niceDate(marks[i].date), clamp(this.xs[i], 50, width - 50), y - 34, 13, 0.85, undefined, 500)
    }
    if (!arrived && shown) {
      const from = this.xs[this.indexOf(shown)]
      k.line(from, y + 58, this.markX, y + 58, { alpha: 0.6 })
      k.bar(from, y + 58, 9, 9, 1)
      if (k.compact) {
        const side = from > this.markX && from < width - 90 ? 1 : from > 90 ? -1 : 1
        k.text('On the map', from + side * 11, y + 58, 13, 0.9, undefined, 500, side > 0 ? 'left' : 'right')
      } else k.text('On the map', clamp(from, 42, width - 42), y + 76, 13, 0.9, undefined, 500)
      this.turn += dt * 0.006
      k.box(this.markX - 9, y + 49, 18, 18, 9, palette.paper)
      k.ring(this.markX, y + 58, 8, palette.raisedMore, 3)
      k.ring(this.markX, y + 58, 8, palette.hot, 3, 1, k.calm ? -1.57 : this.turn, 1.9)
    }
    k.bar(this.markX, y, 4, 40, 1, palette.hot)
    k.roll(this.index, isoRoll(marks[this.index].date), clamp(this.markX, 66, width - 66), y - 42, 1, dt)
  }
}

/** Years on one row, the open year's releases on another, so nothing is finer than a finger. */
export class OpenYear extends ImageryVariant {
  private index = -1
  private years: number[] = []
  private byYear: number[][] = []
  private xs: number[][] = []
  private x0 = 0
  private span = 1
  private column = 1
  private onYears = false
  private edgeFor = 0
  private rolling = false
  private markX = 0
  private yearX = 0
  private openYear = -1
  private opened = 1

  protected get chosen() {
    return this.state.releases[this.index]?.id ?? null
  }
  protected arrange() {
    const { releases } = this.state
    if (this.index < 0 || this.index >= releases.length) this.index = Math.round((releases.length - 1) * 0.55)
    this.years = [...new Set(releases.map((release) => partsOf(release.date).year))]
    this.byYear = this.years.map((year) =>
      releases.flatMap((release, i) => (partsOf(release.date).year === year ? [i] : [])),
    )
  }
  private get year() {
    return this.years.indexOf(partsOf(this.state.releases[this.index].date).year)
  }
  override get demoY() {
    return this.rows.open
  }
  private get rows() {
    const { height } = this.k
    return { open: this.k.fit(height * 0.44, 53), years: height - this.k.fit(32, 24) }
  }
  override layout() {
    if (!this.byYear.length) return
    const { width } = this.k
    this.span = Math.min(width - 24, 1000)
    this.x0 = (width - this.span) / 2
    this.column = this.span / this.years.length
    const inner = this.span - 68
    this.xs = this.byYear.map((list, j) =>
      spread(
        list.map((i) => {
          const day = dayNumber(this.state.releases[i].date) - dayNumber(`${this.years[j]}-01-01`)
          return this.x0 + 34 + (day / 365) * inner
        }),
        width < 600 ? 15 : 20,
        this.x0 + 30,
        this.x0 + this.span - 30,
      ),
    )
    this.markX = this.homeX()
    this.yearX = this.x0 + (this.year + 0.5) * this.column
  }
  private homeX() {
    const j = this.year
    return this.xs[j][this.byYear[j].indexOf(this.index)]
  }
  private set(index: number) {
    const { releases } = this.state
    if (!releases.length) return
    const next = clamp(index, 0, releases.length - 1)
    if (next === this.index) return
    const before = this.year
    this.index = next
    this.changed()
    this.k.click(this.year !== before || releases[next].changes ? 'month' : 'line')
  }
  /** To another year, near the same day of it. */
  private goYear(to: number) {
    const j = clamp(to, 0, this.years.length - 1)
    if (!this.byYear.length || j === this.year) return
    const { releases } = this.state
    const day = (date: string) => dayNumber(date) - dayNumber(`${date.slice(0, 4)}-01-01`)
    const aim = day(releases[this.index].date)
    this.set(
      this.byYear[j].reduce((a, b) =>
        Math.abs(day(releases[b].date) - aim) < Math.abs(day(releases[a].date) - aim) ? b : a,
      ),
    )
  }
  private follow() {
    if (!this.xs.length) return
    const { x } = this.k.pointer
    if (this.onYears) this.goYear(Math.floor((x - this.x0) / this.column))
    else this.set(this.byYear[this.year][nearest(this.xs[this.year], x)])
  }
  override down() {
    this.onYears = this.k.pointer.y > this.rows.years - 30
    this.edgeFor = 0
    this.follow()
  }
  override drag() {
    this.follow()
  }
  step(by: number) {
    this.set(this.index + by)
  }
  jump(by: number) {
    this.goYear(this.year + by)
  }
  end(side: number) {
    this.set(side < 0 ? 0 : this.state.releases.length - 1)
  }
  private toChange(by: number) {
    const { releases } = this.state
    let i = this.index + by
    while (releases[i] && !releases[i].changes) i += by
    if (releases[i]) this.set(i)
  }
  override chips(): Chip[] {
    if (!this.state.checked) return []
    return [
      { label: '‹ Earlier change', press: () => this.toChange(-1) },
      { label: 'Later change ›', press: () => this.toChange(1) },
    ]
  }
  readout(): Readout {
    const { releases, checked, capture } = this.state
    const release = releases[this.index]
    if (!release) return this.empty
    let from = this.index
    while (from > 0 && !releases[from].changes) from--
    const same = checked && from !== this.index ? `Same picture here as ${niceDate(releases[from].date)}. ` : ''
    const fresh = checked && release.changes ? 'New picture for this spot. ' : ''
    return {
      title: niceDate(release.date),
      detail: `${same || fresh}${capture || `Release ${this.index + 1} of ${releases.length}.`}`,
      now: this.index,
      max: releases.length - 1,
    }
  }

  frame(dt: number) {
    const { releases } = this.state
    if (!releases.length || !this.xs.length) return this.drawEmpty()
    this.ask(dt)
    const { k, x0, span, column } = this
    const { palette, pointer, width, g } = k
    const { open: y, years: base } = this.rows
    // Held at either end, the open year rolls into the next.
    const side = pointer.down && !this.onYears ? (pointer.x > x0 + span - 22 ? 1 : pointer.x < x0 + 22 ? -1 : 0) : 0
    this.edgeFor = side ? this.edgeFor + dt : 0
    if (!side) this.rolling = false
    else if (this.edgeFor > (this.rolling ? 420 : 300)) {
      this.edgeFor = 0
      this.rolling = true
      const next = this.byYear[this.year + side]
      if (next) this.set(side > 0 ? next[0] : next[next.length - 1])
    }
    const j = this.year
    this.yearX = k.damp(this.yearX, x0 + (j + 0.5) * column, 70, dt)
    if (this.openYear !== j) {
      this.openYear = j
      this.markX = this.homeX()
      this.opened = 0
    }
    this.markX = k.damp(this.markX, this.homeX(), 35, dt)
    this.opened = k.damp(this.opened, 1, 90, dt)

    // The open year fans out of its place on the row below.
    g.globalAlpha = 1
    g.fillStyle = palette.raised
    g.beginPath()
    g.moveTo(x0, y + 22)
    g.lineTo(x0 + span, y + 22)
    g.lineTo(this.yearX + column / 2, base - 18)
    g.lineTo(this.yearX - column / 2, base - 18)
    g.fill()
    k.box(x0, y - 24, span, 48, 10, palette.raised)
    k.box(this.yearX - column / 2, base - 22, column, 44, Math.min(8, column / 4), palette.raisedMore)
    const month = (span - 68) / 12
    for (let m = 0; m < 12; m++)
      k.text(
        month > 26 ? MONTHS[m] : MONTHS[m][0],
        x0 + 34 + (m + 0.5) * month,
        y + 35,
        13,
        0.75 * this.opened,
        undefined,
        500,
      )
    this.byYear[j].forEach((i, n) => {
      const own = i === this.index
      const { changes } = releases[i]
      k.bar(
        mix(this.yearX, this.xs[j][n], this.opened),
        y,
        own ? 4 : 3,
        own ? 38 : changes ? 30 : 14,
        own || changes ? 1 : 0.5,
        own ? palette.hot : palette.ink,
      )
    })
    if (j > 0) k.text('‹', x0 + 12, y, 20, 0.8)
    if (j < this.years.length - 1) k.text('›', x0 + span - 12, y, 20, 0.8)
    this.years.forEach((year, i) => {
      const x = x0 + (i + 0.5) * column
      const own = i === j
      k.text(
        column > 38 ? year : `’${String(year).slice(2)}`,
        x,
        base + 9,
        13,
        own ? 1 : 0.75,
        own ? palette.hot : palette.ink,
        own ? 600 : 500,
      )
      for (const r of this.byYear[i]) {
        const day = dayNumber(releases[r].date) - dayNumber(`${year}-01-01`)
        k.bar(
          x - column * 0.36 + (day / 365) * column * 0.72,
          base - 9,
          1.4,
          releases[r].changes ? 11 : 5,
          releases[r].changes ? 1 : 0.45,
        )
      }
    })
    k.roll(this.index, isoRoll(releases[this.index].date), clamp(this.markX, 66, width - 66), y - 41, 1, dt)
  }
}
