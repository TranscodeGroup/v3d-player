import type { V3dPlayerOptions } from '../../d.ts'

export interface BufferInfo {
  currentTime: number
  aheadSeconds: number
  targetSeconds: number
  waiting: boolean
  userPaused: boolean
  hasPlayed: boolean
  failed: boolean
  ended: boolean
  playbackRate: number
}
interface BufferOptions {
  seconds?: number
  debug?: boolean
  observe?: () => boolean
  autoplay?: boolean
  isUserPaused: () => boolean
  onUpdate: (info: BufferInfo) => void
  play: () => Promise<void> | void
  onPlayIntent?: () => void
}

/**
 * Return only the continuous media available at the current position, in seconds.
 */
export function bufferedAhead(video: HTMLMediaElement) {
  for (let i = 0; i < video.buffered.length; i++) {
    if (
      video.currentTime >= video.buffered.start(i) &&
      video.currentTime <= video.buffered.end(i)
    ) {
      return video.buffered.end(i) - video.currentTime
    }
  }
  return 0
}

export function prebufferDuration(value: unknown) {
  const seconds = Number(value)
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0
}

/**
 * Preserve existing FLV defaults unless the caller opts into prebuffering.
 * Explicit mpegtsConfig settings take precedence, except for the stream mode.
 */
export function flvConfig(option: V3dPlayerOptions) {
  const prebuffer = prebufferDuration(option.prebufferSeconds) > 0
  return Object.assign(
    {
      enableStashBuffer: false,
      fixAudioTimestampGap: false,
      liveBufferLatencyChasing: false,
      liveBufferLatencyChasingOnPaused: false,
      liveSync: false
    },
    prebuffer
      ? {
          autoCleanupSourceBuffer: true,
          autoCleanupMaxBackwardDuration: 30,
          autoCleanupMinBackwardDuration: 10
        }
      : {},
    option.mpegtsConfig,
    { isLive: option.isLive }
  )
}

/**
 * Gate playback using the browser media buffer. No media bytes are stored here.
 * The caller owns the player's user-pause state and loading lifecycle.
 */
export function createReplayBuffer(
  video: HTMLMediaElement,
  options: BufferOptions
) {
  const target = prebufferDuration(options.seconds)
  if (!target && !options.debug && !options.observe) return null

  const listeners: Array<[string, EventListener]> = []
  const state = {
    // Seconds of continuous media required to start or recover playback.
    target,
    // Buffer readiness alone must not override autoplay or a manual pause.
    wantsPlay: options.autoplay === true,
    // Automatic buffering is distinct from the caller's manual pause state.
    waiting: target > 0,
    // Once true, automatic buffering need not show the central overlay again.
    hasPlayed: false,
    // True only after the loader explicitly reports completion.
    complete: false,
    // A rejected play request requires another user play gesture.
    failed: false
  }
  let destroyed = false
  let releasing = false
  let pendingPlay = false
  let lastLog = 0
  const listen = (event: string, callback: EventListener) => {
    video.addEventListener(event, callback)
    listeners.push([event, callback])
  }
  const update = () => {
    if (destroyed || (!target && !options.debug && !options.observe?.())) return
    const snapshot = {
      currentTime: video.currentTime,
      aheadSeconds: bufferedAhead(video),
      targetSeconds: target,
      waiting: state.waiting,
      userPaused: options.isUserPaused(),
      hasPlayed: state.hasPlayed,
      failed: state.failed,
      ended: video.ended,
      playbackRate: video.playbackRate
    }
    options.onUpdate(snapshot)
    const now = Date.now()
    if (options.debug && now - lastLog >= 1000) {
      lastLog = now
      console.debug('[REPLAY_BUFFER]', snapshot)
    }
    if (
      !state.waiting ||
      !state.wantsPlay ||
      state.failed ||
      pendingPlay ||
      snapshot.userPaused ||
      video.seeking ||
      video.ended
    ) {
      return
    }
    // A stream may begin after zero; align once rather than counting a gap.
    if (
      video.currentTime === 0 &&
      video.buffered.length &&
      video.buffered.start(0) > 0
    ) {
      video.currentTime = video.buffered.start(0)
      return
    }
    if (
      snapshot.aheadSeconds < target &&
      !(state.complete && snapshot.aheadSeconds > 0)
    ) {
      return
    }
    state.waiting = false
    pendingPlay = true
    releasing = true
    let request
    try {
      request = options.play()
    } catch (error) {
      request = Promise.reject(error)
    } finally {
      releasing = false
    }
    Promise.resolve(request)
      .catch(error => {
        if (destroyed) return
        state.failed = true
        state.waiting = true
        console.warn('[REPLAY_BUFFER] play failed', error)
      })
      .finally(() => {
        pendingPlay = false
        if (!destroyed) update()
      })
  }
  const wait = () => {
    if (!target || options.isUserPaused() || video.ended || state.failed) return
    state.waiting = true
    video.pause()
    update()
  }
  listen('waiting', wait)
  listen('seeking', () => {
    if (!target) return
    state.failed = false
    wait()
  })
  listen('play', () => {
    if (releasing) return
    state.wantsPlay = true
    if (options.onPlayIntent) options.onPlayIntent()
    if (state.failed) state.failed = false
    if (state.waiting && !options.isUserPaused()) video.pause()
    update()
  })
  listen('playing', () => {
    // A queued native event must not bypass the buffer gate or a manual pause.
    if (
      target &&
      (state.waiting ||
        !state.wantsPlay ||
        options.isUserPaused() ||
        state.failed)
    ) {
      video.pause()
      update()
      return
    }
    state.hasPlayed = true
    update()
  })
  listen('progress', update)
  listen('canplay', update)
  listen('seeked', update)
  listen('ended', update)
  const timer = setInterval(update, 250)
  update()
  return {
    state,
    requestPlay() {
      state.wantsPlay = true
      state.failed = false
      if (!target) return options.play()
      state.waiting = true
      update()
    },
    requestPause() {
      state.wantsPlay = false
      video.pause()
      update()
    },
    loadingComplete() {
      state.complete = true
      update()
    },
    destroy() {
      destroyed = true
      clearInterval(timer)
      listeners.forEach(([event, callback]) => {
        video.removeEventListener(event, callback)
      })
    }
  }
}
