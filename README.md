<p align="center">
  <a href="https://www.npmjs.org/package/v3d-player">
    <img src="https://img.shields.io/npm/v/v3d-player.svg">
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-yellow.svg">
  </a>
</p>

# v3d-player
Html5 Video Player: vue3 + typescript + dplayer-lite

**[Dplayer Docs](https://dplayer.diygod.dev/)**

## Supports

- Streaming formats
  - [HLS](https://github.com/video-dev/hls.js)
  - [FLV](https://github.com/xqq/mpegts.js)
  - MP4

- Media formats
  - AVC(H.264)
  - HEVC(H.265)
  - AAC
  - MP3

## Installation

``` bash
npm i v3d-player
```

or

``` bash
npm i v3d-player mpegts.js hls.js
```

## Usage

This is a vue 3.x component that can only be used in vue 3.x

### ES Modules

Install v3d-player via npm and `import` the plugin as you would any other module.
You will also need to import the stylesheet in some way.

``` js
<template>
  <div class="demo-player">
    <v3d-player
      ref="playerRef"
      :options="options"
    />
  </div>
</template>

<script lang="ts" setup>
import { reactive } from 'vue'
import V3dPlayer from 'v3d-player'
import 'v3d-player/dist/style.css'

const options = reactive({
  autoplay: true,
  muted: true,
  screenshot: true,
  preventClickToggle: true,
  theme: '#FF3366',
  volume: 0.9,
  src: '//d2zihajmogu5jn.cloudfront.net/bipbop-advanced/gear3/prog_index.m3u8'
})
</script>

</script>
<style>
.demo-player {
  margin: 0 auto;
  margin-top: 50px;
  width: 640px;
  height: 480px;
}
</style>
```

## Methods

### pause()
  pause video

### play()
  play video

### close()
  close video

### seek(time: number)
  seek to specified time

### snapshot()
  video capture. format: .png

### speed(rate: number)
  set video speed

### toggle()
  toggle between play and pause

### volume(percentage: number, nonotice: boolean)

  get video volume

  ``` js
    let value = playerRef.value?.volume()
  ```

  set video volume

  ``` js
    playerRef.value?.volume(0.5, true)
  ```

## Events

### Example

``` js
<v3d-player
  @canplay="handleCanPlay"
  @loadstart="handleLoadStart"
/>

const handleCanPlay = () => {
  // console.log('canplay')
}

const handleLoadStart = () => {
  // console.log('loadstart')
}
```

### Event List

- Video events

  - abort
  - canplay
  - canplaythrough
  - durationchange
  - emptied
  - ended
  - error
  - loadeddata
  - loadedmetadata
  - loadstart
  - mozaudioavailable
  - pause
  - play
  - playing
  - progress
  - ratechange
  - seeked
  - seeking
  - stalled
  - suspend
  - timeupdate
  - volumechange
  - waiting

- Player events

  - screenshot
  - contextmenu_show
  - contextmenu_hide
  - notice_show
  - notice_hide
  - quality_start
  - quality_end
  - destroy
  - resize
  - fullscreen
  - fullscreen_cancel
  - webfullscreen
  - webfullscreen_cancel

- 事件流触发的顺序：

1. onloadstart
2. ondurationchange
3. onloadedmetadata
4. onloadeddata
5. onprogress
6. oncanplay
7. oncanplaythrough


## Project

setup

``` bash
npm i
```

dev

``` bash
npm run dev
```

build

``` bash
npm run build
```

### FLV 预缓冲

`play()` 新增以下可选参数（重新播放生效）：

- `prebufferSeconds`：预缓冲秒数，默认 0 关闭。按当前位置连续可播放时长计算，首次播放、卡顿和跳转后等待达标。
- `prebufferLoading`：默认 false。启用后，首次缓冲完成并真正开始播放才隐藏启动页；后续缓冲不会重新显示启动页。
- `bufferDebug`：默认 false。显示缓存时长，并每秒输出 `[REPLAY_BUFFER]` 日志。
- `isLive`：默认 true。录像 FLV 可设为 false。
- `mpegtsConfig`：底层 mpegts.js 配置；可覆盖追帧等设置，流类型仍由 `isLive` 决定。

预缓冲开启时，默认关闭自动追帧和倍速追赶，避免提前消耗缓存。手工暂停不会自动恢复；文件明确下载完成后允许播放不足目标时长的尾段。MP4 / HLS 保持原有播放流程。

```js
player.play({
  src: 'https://example.com/live.flv',
  autoplay: true,
  prebufferSeconds: 5,
  prebufferLoading: true,
  bufferDebug: true
})
```

回归检查：`node --test tests/*.test.cjs`。
