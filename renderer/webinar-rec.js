'use strict'

// ウェビナー録画の「録る係」。画面には出ない。
// 専用の窓の映像と音を取り込み、2 秒ほどごとに本体へ渡す（ためない）。

const W = 1920
const H = 1080
const FPS = 30
const MIMES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2']

let recorder = null
let echo = null          // スピーカーへ流す量（録画には効かない）
let wantQuiet = false
let failed = false

const cv = new OffscreenCanvas(W, H)
const ctx = cv.getContext('2d', { alpha: false })

function fail(err) {
  if (failed) return
  failed = true
  window.api.send('webinarrec:failed', { error: String(err && err.message ? err.message : err) })
}

window.api.on('webinarrec:start', (d) => {
  start(d).then(
    () => window.api.send('webinarrec:started', {}),
    (err) => window.api.send('webinarrec:started', { error: String(err && err.message ? err.message : err) }),
  )
})
window.api.on('webinarrec:stop', () => {
  failed = true   // ここから先の「止まった」は異常ではない
  if (recorder && recorder.state !== 'inactive') recorder.stop()
  else window.api.send('webinarrec:stopped')
})
window.api.on('webinarrec:quiet', (on) => {
  wantQuiet = !!on
  if (echo) echo.gain.value = wantQuiet ? 0 : 1
})

async function start(cfg) {
  wantQuiet = !!cfg.quiet
  // 取り込みの大きさは指定しない。1920x1080 と指定すると、全画面や最大化から戻ったあと絵の右と下が切れる
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: FPS, max: FPS } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  })
  const video = stream.getVideoTracks()[0]
  const audio = stream.getAudioTracks()[0]
  if (!audio) throw new Error('音を取り込めません')
  video.onended = () => fail('映像が途切れた')
  audio.onended = () => fail('音が途切れた')

  const mime = MIMES.find((m) => MediaRecorder.isTypeSupported(m))
  if (!mime) throw new Error('この PC では MP4 で録れません')

  listen(audio)
  recorder = new MediaRecorder(new MediaStream([fixedSize(video), audio]), {
    mimeType: mime, videoBitsPerSecond: cfg.bps, audioBitsPerSecond: 128000,
    videoKeyFrameIntervalDuration: 2000,   // 落ちたときに失う長さと、早送りの止まりやすさがこれで決まる
  })
  let queue = Promise.resolve()
  recorder.ondataavailable = (e) => {
    if (!e.data || !e.data.size) return
    queue = queue.then(async () => {
      const ok = await window.api.invoke('webinarrec:chunk', new Uint8Array(await e.data.arrayBuffer()))
      if (!ok) failed = true
    }).catch(fail)
  }
  recorder.onerror = (e) => fail(e.error || '録画機のエラー')
  recorder.onstop = () => {
    if (!failed) fail('録画機が止まった')
    queue.then(() => window.api.send('webinarrec:stopped'))
  }
  recorder.start(1000)
}

// 映像を必ず同じ大きさの枠に描き直す。
// 録画の途中で絵の大きさが変わる（窓を動かす・最大化する）と、MP4 のそこから先が壊れて再生できなくなるため
function fixedSize(track) {
  const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 2 }).readable.getReader()
  const out = new MediaStreamTrackGenerator({ kind: 'video' })
  const writer = out.writable.getWriter()
  let lastAt = 0
  let lastTs = 0
  let count = 0

  const emit = (ts) => {
    lastTs = ts > lastTs ? ts : lastTs + 1
    lastAt = performance.now()
    const f = new VideoFrame(cv, { timestamp: lastTs })
    writer.write(f).catch(() => f.close())
  }

  ;(async () => {
    for (;;) {
      const { done, value: f } = await reader.read()
      if (done) return
      const w = f.displayWidth
      const h = f.displayHeight
      const k = Math.min(W / w, H / h)
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, H)
      ctx.drawImage(f, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k)
      const ts = f.timestamp
      f.close()
      count++
      emit(ts)
    }
  })().catch(fail)

  // 資料のページのように絵が動かない間はコマが届かない。同じ絵を出し直さないと、ファイルへの書き出しも止まる
  setInterval(() => {
    if (count && performance.now() - lastAt > 250) emit(lastTs + Math.round((performance.now() - lastAt) * 1000))
  }, 100)

  const thumb = () => {
    if (!count) return
    const t = document.createElement('canvas')
    t.width = 470
    t.height = 264
    t.getContext('2d').drawImage(cv, 0, 0, t.width, t.height)
    window.api.send('webinarrec:thumb', t.toDataURL('image/png'))
  }
  setTimeout(thumb, 3000)
  setInterval(thumb, 60000)
  return out
}

// スピーカーへ流す・音が入っているかを測る
function listen(track) {
  const ac = new AudioContext({ latencyHint: 'interactive' })
  const src = ac.createMediaStreamSource(new MediaStream([track]))
  echo = ac.createGain()
  echo.gain.value = wantQuiet ? 0 : 1
  src.connect(echo).connect(ac.destination)
  const meter = ac.createAnalyser()
  meter.fftSize = 32768
  src.connect(meter)
  const b = new Float32Array(meter.fftSize)
  setInterval(() => {
    meter.getFloatTimeDomainData(b)
    let s = 0
    for (const v of b) s += v * v
    const db = 10 * Math.log10(s / b.length + 1e-12)
    window.api.send('webinarrec:level', Math.max(0, Math.min(1, (db + 70) / 60)))   // -70dB 以下は「無音」
  }, 1000)
}
