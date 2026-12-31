/** Quiet, throttle-dependent single-cylinder engine. Generated only after
 * the player asks for sound. The local film keeps its own sound in Replay. */
export function motor() {
  const audio = new AudioContext()
  const revs = audio.createOscillator()
  const pulse = audio.createOscillator()
  const tone = audio.createBiquadFilter()
  const volume = audio.createGain()
  const noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const rattle = audio.createBufferSource()
  rattle.buffer = noise
  rattle.loop = true
  const wind = audio.createBiquadFilter()
  wind.type = 'lowpass'
  wind.frequency.value = 560
  revs.type = 'sawtooth'
  pulse.type = 'triangle'
  const chop = audio.createGain()
  pulse.connect(chop.gain)
  chop.gain.value = 1
  tone.Q.value = 0.63
  tone.type = 'lowpass'
  revs.connect(tone).connect(chop)
  rattle.connect(wind).connect(chop)
  chop.connect(volume).connect(audio.destination)
  volume.gain.value = 0
  revs.start()
  pulse.start()
  rattle.start()
  return {
    update(running: boolean, speed: number, low: boolean, throttle: boolean) {
      const now = audio.currentTime
      const rate = 17.6 + speed * (low ? 4.2 : 2.42) + (throttle ? 5.9 : 0) + 0.52 * Math.sin(now * 7)
      revs.frequency.setTargetAtTime(rate * 2.76, now, 0.076)
      pulse.frequency.setTargetAtTime(rate, now, 0.063)
      tone.frequency.setTargetAtTime(170 + rate * 5, now, 0.082)
      wind.frequency.setTargetAtTime(300 + speed * 82, now, 0.1)
      volume.gain.setTargetAtTime(running ? (throttle ? 0.094 : 0.066) : 0, now, 0.105)
    },
    resume: () => {
      if (audio.state === 'suspended') void audio.resume().catch(() => {})
    },
    dispose: () => {
      void audio.close().catch(() => {})
    },
  }
}
