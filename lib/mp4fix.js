'use strict'

// 録りながら書いた「断片化 MP4」を、その場でふつうの MP4 に仕上げる（ウェビナー録画用）。
//
// 断片化 MP4 は途中で落ちてもそこまで再生できるが、全体の目次が無いので、
// Windows 標準の再生機能では位置の移動ができない。映像の中身は1バイトも動かさず、
// 目次（moov）を末尾に足して、古い断片の見出しを「空き（free）」に変えるだけなので、何GBあってもすぐ終わる。
//
// IMPORTANT: 書く順番を変えない。①目次を free として末尾に足す ②断片の見出しを free にする ③目次を moov にする。
// どこで電源が落ちても、もう一度呼べば続きから仕上がる（②の途中では、断片からは目次を作り直せない）。

const fs = require('fs')

function finalizeMp4(file) {
  const fd = fs.openSync(file, 'r+')
  try { return run(fd) } finally { fs.closeSync(fd) }
}

function run(fd) {
  const read = (pos, n) => {
    const b = Buffer.alloc(n)
    fs.readSync(fd, b, 0, n, pos)
    return b
  }
  let size = fs.fstatSync(fd).size

  const tops = []
  let p = 0
  while (p + 8 <= size) {
    const h = read(p, Math.min(16, size - p))
    let n = h.readUInt32BE(0)
    if (n === 1 && h.length === 16) n = Number(h.readBigUInt64BE(8))
    if (n < 8 || p + n > size) break
    tops.push({ type: h.toString('latin1', 4, 8), pos: p, size: n })
    p += n
  }
  // 書きかけの断片は捨てる
  if (p < size) { fs.ftruncateSync(fd, p); size = p }
  while (tops.length && tops[tops.length - 1].type === 'moof') {
    size = tops.pop().pos
    fs.ftruncateSync(fd, size)
  }

  const last = tops[tops.length - 1]
  const hasFragments = tops.some((t) => t.type === 'moof')
  if (last && last.type === 'moov' && !hasFragments) return { ok: true, already: true }
  // 前回、仕上げの途中で止まっていた（末尾に目次だけは足し終えている）
  if (last && last.type === 'free' && last.size > 16 && read(last.pos + 12, 4).toString('latin1') === 'mvhd') {
    switchOver(fd, tops.slice(0, -1), last.pos)
    return { ok: true, resumed: true }
  }

  const head = tops.find((t) => t.type === 'moov')
  if (!head || !hasFragments) return { ok: false, error: '録画の中身がありません' }

  const index = buildIndex(read, tops, head)
  if (!index) return { ok: false, error: '録画の中身がありません' }
  index.box.write('free', 4, 'latin1')
  fs.writeSync(fd, index.box, 0, index.box.length, size)
  switchOver(fd, tops, size)
  return { ok: true, durationMs: index.durationMs, frames: index.frames }
}

function switchOver(fd, tops, at) {
  fs.fsyncSync(fd)
  for (const t of tops) {
    if (['moof', 'moov', 'mfra', 'sidx'].includes(t.type)) fs.writeSync(fd, Buffer.from('free'), 0, 4, t.pos + 4)
  }
  fs.fsyncSync(fd)
  fs.writeSync(fd, Buffer.from('moov'), 0, 4, at + 4)
  fs.fsyncSync(fd)
}

// ---------------------------------------------------------------- 目次づくり

function children(b) {
  const out = []
  let o = 0
  while (o + 8 <= b.length) {
    const n = b.readUInt32BE(o)
    if (n < 8) break
    out.push({ type: b.toString('latin1', o + 4, o + 8), whole: b.subarray(o, o + n), body: b.subarray(o + 8, o + n) })
    o += n
  }
  return out
}
const get = (list, type) => list.find((x) => x.type === type)

function box(type, ...parts) {
  const body = Buffer.concat(parts)
  const h = Buffer.alloc(8)
  h.writeUInt32BE(body.length + 8)
  h.write(type, 4, 'latin1')
  return Buffer.concat([h, body])
}
const fullBox = (type, ...parts) => box(type, Buffer.alloc(4), ...parts)

function u32(list) {
  const b = Buffer.alloc(list.length * 4)
  for (let i = 0; i < list.length; i++) b.writeUInt32BE(list[i] >>> 0, i * 4)
  return b
}

// 同じ値の連なりを [個数, 値, …] にまとめる
function runs(list) {
  const r = []
  for (const x of list) {
    if (r.length && r[r.length - 1] === x) r[r.length - 2]++
    else r.push(1, x)
  }
  return u32(r)
}

// 版（version）が 1 のときは長さの欄が 64 ビット
function setDuration(whole, v0, v1, value) {
  if (whole[8]) whole.writeBigUInt64BE(BigInt(value), v1)
  else whole.writeUInt32BE(value >>> 0, v0)
}

function readTracks(moovKids) {
  return moovKids.filter((x) => x.type === 'trak').map((x) => {
    const kids = children(x.body)
    const tkhd = get(kids, 'tkhd')
    const mdia = children(get(kids, 'mdia').body)
    const mdhd = get(mdia, 'mdhd')
    return {
      tkhd, mdia, mdhd,
      id: tkhd.body.readUInt32BE(tkhd.body[0] ? 20 : 12),
      scale: mdhd.body.readUInt32BE(mdhd.body[0] ? 20 : 12),
      kind: get(mdia, 'hdlr').body.toString('latin1', 8, 12),
      dur: [], size: [], shift: [], key: [], chunks: [], start: null, end: 0,
    }
  })
}

// 断片1つぶんの「1コマごとの長さ・大きさ・置き場所」を読み足す
function readFragment(tracks, defaults, moof, pos) {
  for (const traf of children(moof)) {
    if (traf.type !== 'traf') continue
    const kids = children(traf.body)
    const h = get(kids, 'tfhd').body
    const flags = h.readUInt32BE(0) & 0xffffff
    const t = tracks.find((x) => x.id === h.readUInt32BE(4))
    if (!t) continue
    const d = { ...defaults[t.id] }
    let o = 8
    let base = pos
    if (flags & 0x1) { base = Number(h.readBigUInt64BE(o)); o += 8 }
    if (flags & 0x2) o += 4
    if (flags & 0x8) { d.dur = h.readUInt32BE(o); o += 4 }
    if (flags & 0x10) { d.size = h.readUInt32BE(o); o += 4 }
    if (flags & 0x20) d.flags = h.readUInt32BE(o)

    const td = get(kids, 'tfdt').body
    const at = td[0] ? Number(td.readBigUInt64BE(4)) : td.readUInt32BE(4)
    if (t.start === null) { t.start = at; t.end = at }
    // 断片のあいだのすき間は、直前のコマを延ばして埋める（埋めないと後ろが全部前にずれる）
    if (at !== t.end && t.dur.length) {
      const n = t.dur.length - 1
      const fixed = Math.max(0, t.dur[n] + at - t.end)
      t.end += fixed - t.dur[n]
      t.dur[n] = fixed
    }

    let offset = base
    for (const run of kids) {
      if (run.type !== 'trun') continue
      const b = run.body
      const f = b.readUInt32BE(0) & 0xffffff
      const count = b.readUInt32BE(4)
      let q = 8
      let first = null
      if (f & 0x1) { offset = base + b.readInt32BE(q); q += 4 }
      if (f & 0x4) { first = b.readUInt32BE(q); q += 4 }
      t.chunks.push([offset, count])
      for (let i = 0; i < count; i++) {
        let dur = d.dur
        let size = d.size
        let fl = i === 0 && first !== null ? first : d.flags
        let shift = 0
        if (f & 0x100) { dur = b.readUInt32BE(q); q += 4 }
        if (f & 0x200) { size = b.readUInt32BE(q); q += 4 }
        if (f & 0x400) { fl = b.readUInt32BE(q); q += 4 }
        if (f & 0x800) { shift = b.readInt32BE(q); q += 4 }
        t.dur.push(dur); t.size.push(size); t.shift.push(shift); t.key.push(!(fl & 0x10000))
        t.end += dur
        offset += size
      }
    }
  }
}

function buildIndex(read, tops, head) {
  const kids = children(read(head.pos + 8, head.size - 8))
  const defaults = {}
  for (const x of children(get(kids, 'mvex').body)) {
    if (x.type !== 'trex') continue
    defaults[x.body.readUInt32BE(4)] = {
      dur: x.body.readUInt32BE(12), size: x.body.readUInt32BE(16), flags: x.body.readUInt32BE(20),
    }
  }
  const all = readTracks(kids)
  for (const t of tops) {
    if (t.type === 'moof') readFragment(all, defaults, read(t.pos + 8, t.size - 8), t.pos)
  }
  const tracks = all.filter((t) => t.size.length)
  if (!tracks.length) return null

  const mvhd = Buffer.from(get(kids, 'mvhd').whole)
  const scale = mvhd.readUInt32BE(8 + (mvhd[8] ? 20 : 12))
  const zero = Math.min(...tracks.map((t) => t.start / t.scale))
  let longest = 0

  const traks = tracks.map((t) => {
    const length = t.end - t.start
    const delay = Math.round((t.start / t.scale - zero) * scale)
    const total = Math.round(length / t.scale * scale) + delay
    longest = Math.max(longest, total)
    const tkhd = Buffer.from(t.tkhd.whole)
    setDuration(tkhd, 28, 36, total)
    const mdhd = Buffer.from(t.mdhd.whole)
    setDuration(mdhd, 24, 32, length)
    // 片方だけ遅れて始まるとき、頭に空白を入れて映像と音をそろえる
    const edits = delay > 0
      ? [box('edts', fullBox('elst', u32([2, delay, 0xffffffff, 0x10000, total - delay, 0, 0x10000])))]
      : []
    const minf = children(get(t.mdia, 'minf').body)
    return box('trak', tkhd, ...edits, box('mdia', mdhd,
      ...t.mdia.filter((x) => x.type !== 'mdhd' && x.type !== 'minf').map((x) => x.whole),
      box('minf', ...minf.filter((x) => x.type !== 'stbl').map((x) => x.whole),
        sampleTable(t, get(children(get(minf, 'stbl').body), 'stsd').whole))))
  })

  setDuration(mvhd, 24, 32, longest)
  const video = tracks.find((t) => t.kind === 'vide')
  return {
    box: box('moov', mvhd, ...traks),
    durationMs: Math.round(longest / scale * 1000),
    frames: video ? video.size.length : 0,
  }
}

function sampleTable(t, stsd) {
  const time = runs(t.dur)
  const parts = [stsd, fullBox('stts', u32([time.length / 8]), time)]
  if (t.shift.some((x) => x)) {
    const s = runs(t.shift)
    parts.push(fullBox('ctts', u32([s.length / 8]), s))
  }
  if (t.kind === 'vide') {
    const keys = []
    t.key.forEach((k, i) => { if (k) keys.push(i + 1) })
    parts.push(fullBox('stss', u32([keys.length]), u32(keys)))
  }
  const groups = []
  let prev = -1
  t.chunks.forEach(([, n], i) => { if (n !== prev) { groups.push(i + 1, n, 1); prev = n } })
  const offsets = Buffer.alloc(t.chunks.length * 8)
  t.chunks.forEach(([at], i) => offsets.writeBigUInt64BE(BigInt(at), i * 8))
  parts.push(
    fullBox('stsc', u32([groups.length / 3]), u32(groups)),
    fullBox('stsz', u32([0, t.size.length]), u32(t.size)),
    fullBox('co64', u32([t.chunks.length]), offsets),
  )
  return box('stbl', ...parts)
}

module.exports = { finalizeMp4 }

// 数時間ぶんだと断片が数千あり、読む間アプリが固まるので、別の作業員（Worker）として呼ばれる
const { isMainThread, parentPort, workerData } = require('worker_threads')
if (!isMainThread && workerData && workerData.finalize) {
  let r
  try { r = finalizeMp4(workerData.finalize) } catch (err) { r = { ok: false, error: String(err && err.message ? err.message : err) } }
  parentPort.postMessage(r)
}
