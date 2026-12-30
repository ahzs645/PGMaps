import { matchLabel } from './core/observations'
import { drylandKey } from '@/lib/trees/dryland'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import type { AtomStore } from '@/lib/state/atomStore'
import {
  changeGear,
  choose,
  freshRun,
  jobStep,
  movieTime,
  practice,
  recover,
  restKeys,
  restoreRun,
  saveRun,
  tick,
  type Keys,
  type Run,
} from './core/drive'
import { clamp, replayAt, stages } from './core/route'
import { FILM_DURATION, FIRST_STOP, stops } from './core/trip'
import { dashboard, type Camera, type Hud, type Panel } from './state/trip'
import { views, type RenderState } from './scene/view'
import type { FilmedFrom } from './scene/filmCamera'
import { motor } from './motor'
import type { Habitat } from './core/habitat'

export const SAVE_KEY = 'pgmaps-michael-trip-v1'
const speeds = [1, 2, 4, 8, 0.5]
const moveKeys: Record<string, keyof Keys> = {
  KeyW: 'forward',
  KeyS: 'brake',
  KeyA: 'left',
  KeyD: 'right',
  ArrowUp: 'forward',
  ArrowDown: 'brake',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

/** A single driver of the scene. Film time, central controls, map picks,
 * touch and keyboard all arrive here, before a frame is published. */
export class TripController {
  private ui = dashboard()
  private drive = this.ui.run
  private keys = restKeys()
  private lastFrame = 0
  private published = 0
  private written = 0
  private dirty = false
  private stamp = ''
  private picture: HTMLVideoElement | null = null
  private url = ''
  private sound?: ReturnType<typeof motor>
  private audioFrame = 0
  private generation = 0
  private store: AtomStore<Hud>
  private active = false
  orbit = 0
  pitch = 0
  revision = 0
  frameKey = ''
  /** The film's own camera at a time, while the two are shown side by side. */
  private filmedFrom?: (time: number) => { pose: FilmedFrom; time: number } | null
  constructor(store: AtomStore<Hud>) {
    this.store = store
    try {
      const saved = localStorage.getItem(SAVE_KEY)
      if (saved) {
        this.drive = this.ui.run = restoreRun(JSON.parse(saved))
        this.ui.time = movieTime(this.drive)
      }
    } catch {
      this.ui.storage = 'The saved trip could not be read. A new trip will be saved after your first action.'
    }
    this.ui.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    this.ui.touch = window.matchMedia('(pointer: coarse)').matches
    const query = new URLSearchParams(location.search)
    const t = Number(query.get('t'))
    if (query.has('t') && Number.isFinite(t)) {
      this.ui.replay = true
      this.ui.time = clamp(t, 0, FILM_DURATION)
    }
    const target = stops.findIndex((s) => s.id === query.get('practice'))
    if (target >= FIRST_STOP && !this.ui.replay) {
      this.ui.run = practice(target, query.get('task') === '1')
      this.ui.practice = true
    }
    this.ui.map = query.get('map') === '1'
    if (drylandKey(query.get('model'))) this.ui.panel = 'scenery'
    if (query.get('view') === 'photos') {
      this.ui.panel = 'photos'
      const shot = this.ui.replay ? undefined : matchLabel(movieTime(this.ui.run), stops[this.ui.run.index].id)
      this.ui.frameAt = shot?.time ?? null
      this.frameKey = query.get('feature') ?? shot?.key ?? ''
    }
    if (query.get('view') === 'photo') this.ui.panel = 'match'
  }

  private publish = () => {
    if (!this.active) return
    const { run } = this.ui
    if (!this.ui.replay) this.ui.time = movieTime(run)
    this.store.set({ ...this.ui, run: { ...run, kit: [...run.kit] } })
    this.revision++
  }
  private save = () => {
    if (!this.dirty) return
    try {
      localStorage.setItem(SAVE_KEY, saveRun(this.drive))
      this.dirty = false
      this.ui.storage = ''
      keepStoragePersistent()
    } catch {
      this.ui.storage = 'Storage is unavailable. This run will last until you close the page.'
    }
  }
  private clear = () => {
    this.keys = restKeys()
    this.ui.cruise = false
    this.lastFrame = 0
  }
  private readTime() {
    const v = this.picture
    if (this.url && v && v.readyState >= 1 && !v.seeking)
      this.ui.time = clamp(this.fromVideo(v.currentTime), 0, FILM_DURATION)
  }
  private pauseClip = () => {
    if (this.ui.playing) this.readTime()
    this.ui.playing = false
    this.generation++
    this.picture?.pause()
  }
  private stop = () => {
    this.clear()
    this.pauseClip()
    this.save()
  }
  private playClip = () => {
    const { time } = this.ui
    if (time >= FILM_DURATION - 0.03 || this.picture?.ended) this.seek(0)
    this.ui.playing = true
    this.lastFrame = 0
    if (this.url && this.picture) {
      const play = ++this.generation
      this.picture.playbackRate = this.ui.rate
      void this.picture.play().catch(() => {
        if (play !== this.generation) return
        this.ui.playing = false
        this.ui.warning = 'Playback was interrupted. Press play to try again.'
        this.publish()
      })
    }
  }
  private fromVideo(t: number) {
    const length = this.picture?.duration
    return this.ui.scaleVideo && length ? (t * FILM_DURATION) / length : t
  }
  private videoSeek() {
    const v = this.picture
    if (!v || !this.url || !Number.isFinite(v.duration)) return
    const t = this.ui.scaleVideo ? (this.ui.time * v.duration) / FILM_DURATION : this.ui.time
    if (Math.abs(v.currentTime - t) > 0.015) v.currentTime = clamp(t, 0, v.duration)
  }
  private unlink() {
    const v = this.picture
    if (v && this.url) {
      v.pause()
      v.removeAttribute('src')
      v.load()
    }
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = ''
    this.ui.video = ''
    this.ui.mediaURL = ''
    this.ui.duration = 0
    this.ui.scaleVideo = false
  }
  private metadata = () => {
    const v = this.picture
    if (!v || !Number.isFinite(v.duration)) return
    this.ui.duration = v.duration
    this.ui.mediaURL = this.url
    const delta = Math.abs(v.duration - FILM_DURATION)
    this.ui.warning = delta > 2 ? 'This file has a different length. Use video settings to fit it to the route.' : ''
    v.muted = !this.ui.sound
    v.playbackRate = this.ui.rate
    this.videoSeek()
    this.publish()
  }
  private videoError = () => {
    if (!this.url) return
    this.pauseClip()
    this.unlink()
    this.ui.warning = 'This browser could not play that file. Try an H.264 MP4. Route replay still works.'
    this.publish()
  }
  private videoEnded = () => {
    if (!this.url) return
    this.ui.playing = false
    this.ui.time = clamp(this.fromVideo(this.picture?.currentTime ?? 0), 0, FILM_DURATION)
    this.publish()
  }
  private externalPause = () => {
    if (this.url && this.picture?.paused && this.ui.playing && !this.picture.ended) {
      this.readTime()
      this.ui.playing = false
      this.publish()
    }
  }

  /** Replay through the film's own camera wherever one is known. */
  lookThrough = (from: typeof this.filmedFrom) => {
    this.filmedFrom = from
    this.revision++
  }

  beforeOpen = () => {
    if (this.ui.playing) {
      this.pauseClip()
      this.publish()
    }
    this.clear()
    this.save()
  }
  attach = (file: File) => {
    this.stop()
    this.unlink()
    this.ui.replay = true
    if (this.ui.panel !== 'photos' && this.ui.panel !== 'match') this.ui.panel = null
    this.ui.warning = ''
    this.ui.video = file.name
    this.url = URL.createObjectURL(file)
    if (this.picture) {
      this.picture.src = this.url
      this.picture.load()
    }
    this.publish()
  }
  detach = () => {
    this.pauseClip()
    this.unlink()
    this.ui.warning = ''
    this.publish()
  }
  fit = () => {
    this.ui.scaleVideo = !this.ui.scaleVideo
    this.ui.warning = ''
    this.videoSeek()
    this.publish()
  }
  dismiss = () => {
    this.ui.warning = ''
    this.publish()
  }
  get filmTime() {
    return this.ui.time
  }
  seekDetail = (time: number, key: string) => {
    if (this.ui.playing) this.pauseClip()
    this.frameKey = key
    this.seek(time)
  }
  reviewing = (time: number, key: string) => {
    // Browsing a frame never seeks the main player. Keep it selected
    // when loading the matching copy of the film or changing panels.
    this.ui.frameAt = time
    this.frameKey = key
  }
  frames = (time?: number, compare = false, key = '') => {
    const { run, replay } = this.ui
    const near =
      time === undefined && !replay && (run.task || run.finished)
        ? matchLabel(this.ui.time, stops[run.index].id)
        : undefined
    const at = time ?? near?.time ?? this.ui.time
    if (key || near) this.frameKey = key || near?.key || ''
    else if (this.ui.frameAt !== at && !replay) this.frameKey = ''
    this.ui.frameAt = at
    this.panel(compare ? 'match' : 'photos')
  }
  panel = (panel: Panel) => {
    if (panel) this.stop()
    if (panel !== 'photos' && panel !== 'match') this.ui.frameAt = null
    this.ui.panel = panel
    this.publish()
  }
  map = (show = !this.ui.map) => {
    this.clear()
    this.save()
    this.ui.map = show
    this.ui.panel = null
    this.ui.frameAt = null
    this.publish()
  }
  seek = (value: number) => {
    if (!Number.isFinite(value)) return
    if (!this.ui.replay) {
      this.clear()
      this.save()
      this.ui.replay = true
      this.resetCamera()
    }
    this.ui.seek++
    this.ui.time = clamp(value, 0, FILM_DURATION)
    this.videoSeek()
    if (this.ui.time >= FILM_DURATION) this.pauseClip()
    this.publish()
  }
  skip = (n: number) => this.seek(this.ui.time + n)
  chapter = (dir: 1 | -1) => {
    const t = this.ui.time
    const cues = dir === 1 ? stages : [...stages].reverse()
    const next = cues.find((s) => (dir > 0 ? s.start > t + 0.1 : s.start < t - 1.5))
    this.seek(next?.start ?? (dir > 0 ? FILM_DURATION : 0))
  }
  play = () => {
    if (this.ui.panel) return
    if (!this.ui.replay) this.seek(this.ui.time)
    if (this.ui.playing) this.pauseClip()
    else this.playClip()
    this.publish()
  }
  rate = () => {
    this.ui.rate = speeds[(speeds.indexOf(this.ui.rate) + 1) % speeds.length]
    if (this.picture && this.url) this.picture.playbackRate = this.ui.rate
    this.publish()
  }
  driveMode = (backToSave = false) => {
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.matches('.ms-range'))
      document.activeElement.blur()
    this.stop()
    this.ui.panel = null
    this.ui.replay = false
    this.ui.map = false
    if (backToSave) {
      this.ui.run = this.drive
      this.ui.practice = false
    }
    this.resetCamera()
    this.publish()
  }
  practice = (index?: number, atStop = false) => {
    const i = index ?? replayAt(this.ui.time).index
    this.stop()
    this.ui.run = practice(Math.max(i, FIRST_STOP), atStop)
    this.ui.practice = true
    this.driveMode()
  }
  restart = () => {
    this.stop()
    this.drive = this.ui.run = freshRun()
    this.ui.practice = false
    this.dirty = true
    this.driveMode(true)
  }
  private action = (apply: (r: Run) => void) => {
    const { run, practice, replay, panel, map } = this.ui
    if (replay || panel || map || run.finished) return
    apply(run)
    if (!practice) {
      this.dirty = true
      this.save()
    }
    this.publish()
  }
  answer = (n = 0) =>
    this.action((run) => {
      if (!run.task) return
      choose(run, n)
      this.clear()
      this.resetCamera()
    })
  gear = () => this.action(changeGear)
  returnToTrack = () =>
    this.action((run) => {
      this.clear()
      recover(run)
      this.resetCamera()
    })
  cruise = () => {
    if (!this.ui.run.on || this.ui.run.task || this.ui.run.finished || this.ui.map || this.ui.panel || this.ui.replay)
      return
    this.ui.cruise = !this.ui.cruise
    this.publish()
  }
  control = (key: keyof Keys, pressed: boolean) => {
    if (pressed && (this.ui.map || this.ui.replay || this.ui.panel || this.ui.run.task)) return
    this.keys[key] = pressed
    if (pressed && key === 'brake' && this.ui.cruise) {
      this.ui.cruise = false
      this.publish()
    }
  }
  resetCamera = () => {
    this.orbit = 0
    this.pitch = 0
    this.revision++
  }
  look = (dx: number, dy: number) => {
    this.orbit -= dx * 0.0068
    this.pitch = clamp(this.pitch + dy * 0.0046, -0.52, 1.14)
    this.revision++
  }
  camera = (cam?: Camera) => {
    this.ui.camera = cam ?? views[(views.indexOf(this.ui.camera) + 1) % views.length]
    this.resetCamera()
    this.publish()
  }
  filmCamera = (on = !this.ui.filmCamera) => {
    this.ui.filmCamera = on
    this.publish()
  }
  habitat = (patch: Partial<Habitat>) => {
    this.ui.habitat = { ...this.ui.habitat, ...patch }
    this.publish()
  }
  motion = () => {
    this.ui.reduceMotion = !this.ui.reduceMotion
    this.publish()
  }
  touch = () => {
    this.ui.touch = !this.ui.touch
    this.publish()
  }
  audio = () => {
    this.ui.sound = !this.ui.sound
    if (this.ui.sound) {
      try {
        this.sound ??= motor()
        this.sound.resume()
      } catch {
        this.ui.warning = 'Engine sound is unavailable in this browser.'
      }
    }
    if (this.picture) this.picture.muted = !this.ui.sound
    this.publish()
  }

  private keyDown = (e: KeyboardEvent) => {
    const { panel, map, replay, run } = this.ui
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || panel) return
    const t = e.target
    const key = e.code
    if (
      t instanceof HTMLElement &&
      ((t.matches('input,textarea,select,[contenteditable],[role=textbox],[role=combobox]') &&
        key !== 'Escape' &&
        !t.matches('input.ms-range')) ||
        (t.closest('button,a') && key === 'Space' && t.matches(':focus-visible')))
    )
      return
    if (key === 'Escape') {
      if (map) this.map(false)
      else this.panel('pause')
      e.preventDefault()
      return
    }
    if (key === 'KeyM' && !e.repeat) {
      this.map()
      return
    }
    if (map && !['Space', 'KeyJ', 'KeyK', 'KeyL', 'KeyP'].includes(key)) return
    if (replay || map) {
      const dir = key === 'ArrowLeft' || key === 'KeyJ' ? -1 : key === 'ArrowRight' || key === 'KeyL' ? 1 : 0
      if (dir) {
        e.preventDefault()
        this.skip(dir * (e.shiftKey ? 30 : 5))
        return
      }
      if (key === 'Space' || key === 'KeyK') {
        e.preventDefault()
        if (!e.repeat) this.play()
        return
      }
    }
    if (key === 'KeyC' && !e.repeat) {
      this.camera()
      return
    }
    if (key === 'KeyP' && !e.repeat) {
      this.frames()
      return
    }
    if (key === 'KeyH' && !e.repeat) {
      this.panel('controls')
      return
    }
    if (key === 'KeyB' && !e.repeat) {
      this.panel('kit')
      return
    }
    if (key === 'KeyV' && !e.repeat) {
      if (replay) this.driveMode()
      else this.seek(this.ui.time)
      return
    }
    if (replay || map) return
    if (moveKeys[key]) {
      e.preventDefault()
      this.control(moveKeys[key], true)
      return
    }
    if (key === 'Space') e.preventDefault()
    if (e.repeat) return
    if (key === 'KeyG') this.gear()
    if (key === 'KeyR') this.returnToTrack()
    if (key === 'KeyF') this.cruise()
    if (run.task) {
      const step = jobStep(run)
      if (!step) return
      if (!step.challenge && step.choices.length === 1 && (key === 'Space' || key === 'KeyE')) this.answer()
      else if (/^(Digit|Numpad)[1-7]$/.test(key)) this.answer(Number(key.slice(-1)) - 1)
    } else if (key === 'Space') this.control('brake', true)
  }
  private keyUp = (e: KeyboardEvent) => {
    if (moveKeys[e.code]) this.control(moveKeys[e.code], false)
    if (e.code === 'Space') this.control('brake', false)
  }
  private blur = () => {
    if (this.ui.replay && document.visibilityState === 'visible') return
    const driving =
      !this.ui.replay &&
      !this.ui.map &&
      !this.ui.panel &&
      !this.ui.run.task &&
      (this.ui.run.speed > 0 || this.ui.cruise)
    this.stop()
    if (driving) this.ui.panel = 'pause'
    this.publish()
  }
  private visibility = () => {
    if (document.hidden) this.blur()
    else this.lastFrame = 0
  }
  mount = (v: HTMLVideoElement) => {
    this.active = true
    this.picture = v
    v.addEventListener('loadedmetadata', this.metadata)
    v.addEventListener('error', this.videoError)
    v.addEventListener('ended', this.videoEnded)
    v.addEventListener('pause', this.externalPause)
    window.addEventListener('keydown', this.keyDown)
    window.addEventListener('keyup', this.keyUp)
    window.addEventListener('blur', this.blur)
    window.addEventListener('pagehide', this.stop)
    document.addEventListener('visibilitychange', this.visibility)
    this.publish()
    return () => {
      this.active = false
      this.stop()
      this.sound?.dispose()
      this.sound = undefined
      this.unlink()
      this.picture = null
      v.removeEventListener('loadedmetadata', this.metadata)
      v.removeEventListener('error', this.videoError)
      v.removeEventListener('ended', this.videoEnded)
      v.removeEventListener('pause', this.externalPause)
      window.removeEventListener('keydown', this.keyDown)
      window.removeEventListener('keyup', this.keyUp)
      window.removeEventListener('blur', this.blur)
      window.removeEventListener('pagehide', this.stop)
      document.removeEventListener('visibilitychange', this.visibility)
    }
  }
  get paused() {
    return !!this.ui.panel || this.ui.map
  }
  get animating() {
    if (this.paused) return false
    if (this.ui.replay) return this.ui.playing
    const { run } = this.ui
    return run.speed > 0.02 || this.keys.forward || this.ui.cruise || run.impact > 0 || run.fire
  }
  get rendering(): RenderState {
    const { run, replay, time, camera, reduceMotion } = this.ui
    const filmed = replay ? this.filmedFrom?.(time) : null
    return {
      run,
      replay: replay ? (filmed?.time ?? time) : null,
      filmed: filmed?.pose,
      settings: { camera, reduceMotion, habitat: this.ui.habitat, pitch: this.pitch, orbit: this.orbit },
    }
  }
  frame = (now: number) => {
    const elapsed = this.lastFrame ? Math.max(0, (now - this.lastFrame) / 1000) : 0
    this.lastFrame = now
    const { run, practice, replay, playing, rate, cruise, sound } = this.ui
    let update = false
    if (replay && playing) {
      if (this.url && this.picture) this.readTime()
      else this.ui.time = Math.min(FILM_DURATION, this.ui.time + rate * elapsed)
      if (this.ui.time >= FILM_DURATION) this.pauseClip()
      update = true
    } else if (!this.paused && !replay) {
      const wasTask = run.task
      const keys = cruise ? { ...this.keys, forward: true } : this.keys
      update = !run.finished && (run.remaining > 0 || (!run.task && (keys.forward || run.speed > 0 || run.cold > 0)))
      if (update) {
        const duration = Math.min(elapsed, 0.65)
        const count = Math.max(1, Math.ceil(duration * 60))
        for (let i = 0; i < count; i++) tick(run, keys, duration / count)
        if (!practice) this.dirty = true
        if (!wasTask && (run.task || run.finished)) {
          this.clear()
          this.resetCamera()
        }
      }
    }
    if (this.sound && now - this.audioFrame > 50) {
      this.sound.update(
        sound && !this.paused && !replay && !run.task && run.on,
        run.speed,
        run.gear === 'L',
        this.keys.forward || cruise,
      )
      this.audioFrame = now
    }
    const stamp = [run.index, run.task, run.finished, run.remaining > 0, playing, run.speed > 0].join('/')
    const changed = stamp !== this.stamp
    if (changed || (update && now - this.published >= (replay ? 1000 / 30 : 80))) {
      this.stamp = stamp
      this.published = now
      if (this.dirty && (changed || now - this.written > 3000)) {
        this.save()
        this.written = now
      }
      this.publish()
    }
  }
}
