const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const source = fs.readFileSync('src/components/v3d-player.vue', 'utf8')
function loading(info, enabled = true, status = 3) {
  const begin = source.indexOf('const isLoading = computed(')
  const end = source.indexOf('\nconst isError', begin)
  return vm.runInNewContext(source.slice(begin, end) + '\nisLoading', {
    computed: callback => callback(), self: { status, lastOptions: { prebufferLoading: enabled } },
    bufferInfo: { value: info }
  })
}
test('first frame keeps startup visible until actual buffered playback', () => {
  const info = { targetSeconds: 5, aheadSeconds: 2.1, hasPlayed: false }
  assert.equal(loading(info), true)
  assert.equal(loading({ ...info, hasPlayed: true }), false)
  assert.equal(loading(info, false), false)
})
test('errors, ended streams and disabled buffering release startup', () => {
  for (const info of [{ targetSeconds: 0 }, { targetSeconds: 5, failed: true }, { targetSeconds: 5, ended: true }]) {
    assert.equal(loading(info), false)
  }
  assert.equal(loading({ targetSeconds: 5 }, true, 4), false)
})
