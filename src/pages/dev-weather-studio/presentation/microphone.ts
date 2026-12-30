export function microphoneAvailable() {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
}

// Called only by the explicit "Record with microphone" action. Nothing is
// opened to populate settings or when starting a silent video.
export async function requestMicrophone() {
  if (!microphoneAvailable()) throw new Error('Microphone access requires a supported browser and a secure connection.')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
  } catch (reason) {
    if (reason instanceof Error && (reason.name === 'NotAllowedError' || reason.name === 'SecurityError')) {
      throw new Error('Microphone access was denied. Record silently or allow microphone access and try again.')
    }
    throw new Error('The microphone is unavailable. Check your input device or record silently.')
  }
  const [track] = stream.getAudioTracks()
  for (const other of stream.getTracks()) if (other !== track) other.stop()
  if (!track || track.readyState !== 'live') {
    track?.stop()
    throw new Error('No active microphone was found. Check your input device or record silently.')
  }
  return track
}
