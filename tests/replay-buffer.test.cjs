const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

function harness(seconds = 3, debug = false, autoplay = true) {
  let tick
  let userPaused = false
  let snapshot
  let calls = 0
  let rejectPlay = false
  const events = new Map()
  const video = {
    currentTime: 0, ended: false, playbackRate: 1, paused: true,
    ranges: [],
    get buffered() {
      const ranges = this.ranges
      return { length: ranges.length, start: i => ranges[i][0], end: i => ranges[i][1] }
    },
    addEventListener(name, fn) { events.set(name, fn) },
    removeEventListener(name) { events.delete(name) },
    pause() { this.paused = true }
  }
  const context = {
    console: { debug() {}, warn() {} }, Date, Number, Promise,
    setInterval(fn) { tick = fn; return 1 },
    clearInterval() { tick = null }
  }
  const source = require('typescript').transpile(fs.readFileSync(require.resolve('../src/utils/replay-buffer.ts'), 'utf8'), { module: require('typescript').ModuleKind.ESNext })
  const api = vm.runInNewContext(source.replace(/export function /g, 'function ') +
    '\n;({ bufferedAhead, flvConfig, createReplayBuffer })', context)
  const controller = api.createReplayBuffer(video, {
    seconds, debug, autoplay,
    isUserPaused: () => userPaused,
    onUpdate(info) { snapshot = info },
    play() {
      calls++
      if (rejectPlay) return Promise.reject(new Error('blocked'))
      video.paused = false
      return Promise.resolve()
    }
  })
  return { api, video, controller, events,
    tick: () => tick && tick(),
    fire: name => events.get(name) && events.get(name)(),
    pause: value => { userPaused = value },
    reject: value => { rejectPlay = value },
    get calls() { return calls }, get snapshot() { return snapshot },
    get timer() { return tick }
  }
}
const settle = () => new Promise(resolve => setImmediate(resolve))

test('premature playing at 2.1 seconds cannot finish a five-second startup buffer', async () => {
  const h = harness(5)
  h.video.ranges = [[0, 2.1]]
  h.video.paused = false
  h.fire('playing')
  assert.equal(h.snapshot.waiting, true)
  assert.equal(h.snapshot.hasPlayed, false)
  assert.equal(h.video.paused, true)
  assert.equal(h.calls, 0)

  h.video.ranges = [[0, 4.9]]
  h.fire('progress')
  assert.equal(h.calls, 0)
  h.video.ranges = [[0, 5]]
  h.fire('progress')
  await settle()
  assert.equal(h.calls, 1)
  assert.equal(h.snapshot.hasPlayed, false)
  h.fire('playing')
  assert.equal(h.snapshot.waiting, false)
  assert.equal(h.snapshot.hasPlayed, true)
  h.controller.destroy()
})

test('a late playing event after a manual pause cannot complete startup', () => {
  const h = harness(5)
  h.controller.requestPause()
  h.video.ranges = [[0, 3]]
  h.video.paused = false
  h.fire('playing')
  assert.equal(h.snapshot.hasPlayed, false)
  assert.equal(h.video.paused, true)
  assert.equal(h.calls, 0)
  h.controller.destroy()
})

test('autoplay false waits for a play request even with enough media', async () => {
  const h = harness(3, false, false)
  h.video.ranges = [[0, 5]]
  h.tick()
  h.controller.loadingComplete()
  assert.equal(h.calls, 0)
  h.controller.requestPlay()
  await settle()
  assert.equal(h.calls, 1)
  h.controller.destroy()
})

test('manual play before readiness waits for the target', async () => {
  const h = harness(3, false, false)
  h.video.ranges = [[0, 1]]
  h.controller.requestPlay()
  assert.equal(h.calls, 0)
  h.video.ranges = [[0, 4]]
  h.tick()
  await settle()
  assert.equal(h.calls, 1)
  h.controller.destroy()
})

test('pause cancels pending playback intent until an explicit resume', async () => {
  const h = harness()
  h.controller.requestPause()
  h.video.ranges = [[0, 5]]
  h.tick()
  assert.equal(h.calls, 0)
  h.controller.requestPlay()
  await settle()
  assert.equal(h.calls, 1)
  h.controller.requestPause()
  h.fire('waiting')
  h.tick()
  assert.equal(h.calls, 1)
  h.controller.destroy()
})

test('disabled by default: no listeners or timer', () => {
  const h = harness(0)
  assert.equal(h.controller, null)
  assert.equal(h.events.size, 0)
  assert.equal(h.timer, undefined)
})
test('starts only with three continuous seconds, not across a gap', async () => {
  const h = harness()
  h.video.currentTime = 1
  h.video.ranges = [[0, 3], [5, 20]]
  h.tick()
  assert.equal(h.calls, 0)
  assert.equal(h.snapshot.aheadSeconds, 2)
  h.video.ranges = [[0, 4.1]]
  h.tick()
  await settle()
  assert.equal(h.calls, 1)
  assert.equal(h.controller.state.waiting, false)
  h.controller.destroy()
})
test('underrun waits again and does not override a manual pause', async () => {
  const h = harness()
  h.video.ranges = [[0, 4]]
  h.tick(); await settle()
  h.fire('playing')
  assert.equal(h.snapshot.hasPlayed, true)
  h.video.currentTime = 4
  h.fire('waiting')
  assert.equal(h.video.paused, true)
  h.pause(true)
  h.video.ranges = [[0, 8]]
  h.tick()
  assert.equal(h.calls, 1)
  h.pause(false)
  h.tick(); await settle()
  assert.equal(h.calls, 2)
  h.controller.destroy()
})
test('seek re-enters buffering and waits for continuous target data', async () => {
  const h = harness()
  h.video.ranges = [[0, 4]]
  h.tick(); await settle()
  h.video.currentTime = 10
  h.video.ranges = [[10, 11]]
  h.fire('seeking')
  assert.equal(h.controller.state.waiting, true)
  assert.equal(h.calls, 1)
  h.video.ranges = [[10, 14]]
  h.fire('seeked'); await settle()
  assert.equal(h.calls, 2)
  h.controller.destroy()
})
test('short final tail plays only after explicit loading completion', async () => {
  const h = harness()
  h.video.ranges = [[0, 1]]
  h.tick()
  assert.equal(h.calls, 0)
  h.controller.loadingComplete(); await settle()
  assert.equal(h.calls, 1)
  h.controller.destroy()
})
test('aligns a stream starting after zero before applying the threshold', async () => {
  const h = harness()
  h.video.ranges = [[0.2, 4]]
  h.tick()
  assert.equal(h.video.currentTime, 0.2)
  assert.equal(h.calls, 0)
  h.tick(); await settle()
  assert.equal(h.calls, 1)
  h.controller.destroy()
})
test('rejected playback waits for a user retry instead of retrying forever', async () => {
  const h = harness()
  h.reject(true)
  h.video.ranges = [[0, 4]]
  h.tick(); await settle()
  assert.equal(h.controller.state.failed, true)
  h.tick()
  assert.equal(h.calls, 1)
  h.reject(false)
  h.fire('play'); await settle()
  assert.equal(h.calls, 2)
  h.controller.destroy()
})
test('destroy removes listeners/timer and ignores a late play rejection', async () => {
  const h = harness()
  h.reject(true)
  h.video.ranges = [[0, 4]]
  h.tick()
  h.controller.destroy()
  await settle()
  assert.equal(h.events.size, 0)
  assert.equal(h.timer, null)
  assert.equal(h.controller.state.failed, false)
})
test('diagnostics alone do not gate playback', () => {
  const h = harness(0, true)
  h.fire('waiting')
  assert.equal(h.controller.state.waiting, false)
  assert.equal(h.calls, 0)
  h.controller.destroy()
})
test('FLV config preserves old defaults, supports explicit independent overrides', () => {
  const h = harness(0)
  const old = h.api.flvConfig({ isLive: true })
  assert.equal(old.liveBufferLatencyChasing, true)
  assert.equal(old.liveSync, true)
  const replay = h.api.flvConfig({ isLive: true, prebufferSeconds: 3 })
  assert.equal(replay.liveBufferLatencyChasing, false)
  assert.equal(replay.autoCleanupMaxBackwardDuration, 30)
  const explicit = h.api.flvConfig({ isLive: false, prebufferSeconds: 3,
    mpegtsConfig: { isLive: true, liveBufferLatencyChasing: true, liveBufferLatencyMaxLatency: 15 } })
  assert.equal(explicit.liveBufferLatencyChasing, true)
  assert.equal(explicit.liveBufferLatencyMaxLatency, 15)
  assert.equal(explicit.isLive, false)
})

test('invalid thresholds opt out consistently', () => {
  for (const seconds of [-1, Infinity, NaN, 'invalid']) {
    const h = harness(seconds)
    assert.equal(h.controller, null)
    assert.equal(h.api.flvConfig({ prebufferSeconds: seconds, isLive: true }).liveSync, true)
  }
})
test('does not resume in the middle of an asynchronous seek', async () => {
  const h = harness()
  h.video.ranges = [[0, 4]]
  h.video.seeking = true
  h.tick()
  assert.equal(h.calls, 0)
  h.video.seeking = false
  h.fire('seeked'); await settle()
  assert.equal(h.calls, 1)
  h.controller.destroy()
})
