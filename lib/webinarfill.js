'use strict'

// ウェビナー録画の窓で、本編の動画を見つけて窓いっぱいに広げる。
//
// 映像だけでなく「プレーヤーの入れ物」ごと広げる（再生・音量・スキップなどの操作を残すため）。
// 広げるのは popover（ページのどの部品よりも手前に出る層）。親の transform や overflow に影響されない。
// 埋め込みの中の動画は、外側のページの iframe も順に広げる。

const fs = require('fs')
const crypto = require('crypto')

const KEY = '__screenShooterFill'
const TICK_MS = 1200
const MIN_SHARE = 0.15         // 窓のこの割合より小さい動画は、横の広告などとみなして広げない
const MIN_SHARE_MUTED = 0.25   // 音なしで流れるものは広告が多いので、もう少し厳しく見る

module.exports = function createFill({ file, getPage, isPaused, onChange, onMissing }) {
  // 埋め込みの中の広告が「自分を広げて」と名乗れないよう、合言葉は起動ごとに変える
  const token = crypto.randomUUID()
  let off = null          // オフにしたホスト名
  let timer = null
  let busy = 0            // 動いている回の番号
  let round = 0
  let filled = false

  function load() {
    if (off) return off
    off = new Set()
    try { for (const h of JSON.parse(fs.readFileSync(file(), 'utf8')).off) if (typeof h === 'string') off.add(h) } catch (_) { /* まだ無い */ }
    return off
  }

  const wcNow = () => { const wc = getPage(); return wc && !wc.isDestroyed() ? wc : null }
  function host() { try { return new URL(wcNow().getURL()).hostname } catch (_) { return '' } }
  function isOn() { return !load().has(host()) }
  function frames() { try { return wcNow().mainFrame.framesInSubtree } catch (_) { return [] } }

  // 読み込み中のフレームは返事をしないことがあるので、待ちすぎない
  function run(frame, fn, ...args) {
    const code = '(' + fn + ')(' + args.map((a) => JSON.stringify(a)).join(',') + ')'
    let t
    return Promise.race([
      frame.executeJavaScript(code).catch(() => null),
      new Promise((r) => { t = setTimeout(() => r(null), 2000) }),
    ]).finally(() => clearTimeout(t))
  }

  async function release() {
    round++
    filled = false
    await Promise.all(frames().map((f) => run(f, PAGE_CLEAR, KEY)))
  }

  async function tick(force) {
    if (busy && !force) return
    if (!wcNow() || isPaused() || !isOn()) return
    const my = busy = ++round
    try {
      const list = frames()
      const info = await Promise.all(list.map((f) => run(f, PAGE_LOOK, KEY, token)))
      if (my !== round) return
      if (info.some((i) => i && i.full)) return      // サイト自身の全画面が出ている
      const at = info.findIndex((i) => i && i.cur)
      const cur = at >= 0 ? info[at].cur : null
      // 外側の iframe だけ元に戻されていたら、そこを広げ直す
      if (cur) {
        for (let f = list[at]; f.parent; f = f.parent) {
          const up = list.findIndex((x) => x.frameTreeNodeId === f.parent.frameTreeNodeId)
          if (up >= 0 && info[up] && !info[up].box) await run(f, PAGE_TELL, token)
        }
        if (my !== round) return
      }
      let best = -1
      info.forEach((i, n) => { if (i && i.best && (best < 0 || i.best.area > info[best].best.area)) best = n })
      const b = best >= 0 ? info[best].best : null

      // いま広げている動画が動いているあいだは替えない。止まって、ほぼ同じ大きさの別の動画が動き出したら移る
      if (cur && !force && (cur.playing || !b || !b.playing || b.area < cur.base * 0.5)) return
      const view = info[0] ? info[0].view : 0
      const ok = b && (force || (b.playing && !(b.muted && b.loop) && b.area >= view * (b.muted ? MIN_SHARE_MUTED : MIN_SHARE)))
      if (!ok) {
        if (filled) await release()
        if (force) onMissing()
        return
      }
      await Promise.all(list.map((f) => run(f, PAGE_CLEAR, KEY)))
      if (my !== round) return
      filled = true
      await run(list[best], PAGE_FILL, KEY)
      for (let f = list[best]; f.parent; f = f.parent) await run(f, PAGE_TELL, token)
      if (my !== round) await Promise.all(frames().map((f) => run(f, PAGE_CLEAR, KEY)))
    } catch (_) { /* 途中でページが移った。次の回でやり直す */ } finally { if (busy === my) busy = 0 }
  }

  function toggle() {
    const h = host()
    if (!h) return
    const on = !isOn()
    if (on) off.delete(h); else off.add(h)
    try { fs.writeFileSync(file(), JSON.stringify({ off: [...off] }, null, 2), 'utf8') } catch (err) { console.error('動画を広げる設定を保存できません:', err) }
    onChange()
    // 自分で押したときは、小さい動画や止まっている動画でも広げる
    if (on) tick(true); else release()
  }

  function start() { stop(); timer = setInterval(tick, TICK_MS) }
  function stop() { clearInterval(timer); timer = null; round++; busy = 0; filled = false }

  return { start, stop, toggle, release, isOn }
}

// ==== ここから下は、本体では動かさずページの中へ流し込む。外の変数は使えない ====

function PAGE_LOOK(key, token) {
  let p = window[key]
  if (!p) {
    p = { marks: [], box: null, video: null, base: 0, broken: new WeakMap() }
    Object.defineProperty(window, key, { value: p })

    const css = `
      [data-ssfill~="box"]{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;transform:none!important;overflow:hidden!important;background:#000!important;opacity:1!important}
      [data-ssfill~="box"]:not(:popover-open){display:block!important;z-index:2147483647!important}
      :where([data-ssfill~="box"]){color:inherit}
      [data-ssfill~="mid"]{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;transform:none!important}
      [data-ssfill~="video"]{object-fit:contain!important}
      html[data-ssfill~="root"]{overflow:hidden!important}`

    p.all = (tag) => {
      const out = []
      const look = (root, deep) => {
        out.push(...root.querySelectorAll(tag))
        if (deep) for (const el of root.querySelectorAll('*')) if (el.shadowRoot) look(el.shadowRoot, true)
      }
      look(document, false)
      if (!out.length) look(document, true)
      return out
    }
    p.mark = (el, name) => {
      const root = el.getRootNode()
      if (!root.ssFill) {
        root.ssFill = new CSSStyleSheet()
        root.ssFill.replaceSync(css)
      }
      if (!root.adoptedStyleSheets.includes(root.ssFill)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, root.ssFill]
      el.setAttribute('data-ssfill', name)
      p.marks.push(el)
    }
    p.lift = () => {
      if (!p.box || !p.box.isConnected) return
      try {
        if (!p.box.hasAttribute('popover')) { p.box.setAttribute('popover', 'manual'); p.own = true }
        if (!p.box.matches(':popover-open')) p.box.showPopover()
      } catch (_) { /* 使えなければ position:fixed だけで広げる */ }
    }
    p.clear = () => {
      if (!p.box) return
      const b = p.box
      if (p.own) { try { b.hidePopover() } catch (_) {} b.removeAttribute('popover') }
      if (p.controls) p.video.controls = false
      for (const el of p.marks) el.removeAttribute('data-ssfill')
      p.marks = []; p.box = p.video = null; p.own = p.controls = false
      window.dispatchEvent(new Event('resize'))
    }
    p.raise = (box) => {
      p.box = box
      p.mark(document.documentElement, 'root')
      p.lift()
      window.dispatchEvent(new Event('resize'))   // 操作の帯の幅を自分で計算しているプレーヤーのため
    }
    window.addEventListener('message', (e) => {
      if (e.data !== token) return
      e.stopImmediatePropagation()
      const f = p.all('iframe').find((x) => x.contentWindow === e.source)
      if (!f || f === p.box) return
      p.clear()
      p.mark(f, 'box')
      p.raise(f)
    }, true)
  }

  p.lift()
  const playing = (v) => !v.paused && !v.ended && v.readyState >= 2
  const seen = (v) => v.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  // サイトがプレーヤーを組み替えて、広げたはずのものが元の大きさに戻ることがある。そのときは解いて、下で選び直す
  if (p.box) {
    const wide = (el) => {
      const r = el.getBoundingClientRect()
      return Math.abs(r.left) < 3 && Math.abs(r.top) < 3 && r.width > document.documentElement.clientWidth * 0.97 && r.height > innerHeight * 0.97
    }
    if (!p.box.isConnected || !wide(p.box) || (p.video && !wide(p.video))) {
      if (p.video) p.broken.set(p.video, (p.broken.get(p.video) || 0) + 1)
      p.clear()
    }
  }
  let cur = null
  if (p.video) {
    if (p.video.isConnected && !p.video.ended && seen(p.video)) cur = { playing: playing(p.video), base: p.base }
    else p.clear()
  }
  let best = null
  p.next = null
  for (const v of p.all('video')) {
    // 何度広げても戻される動画は、ちらつくだけなので諦める
    if (v === p.video || !seen(v) || p.broken.get(v) > 8) continue
    const r = v.getBoundingClientRect()
    const area = r.width * r.height
    if (area < 10000 || (best && area <= best.area)) continue
    best = { area, playing: playing(v), muted: v.muted || v.volume === 0, loop: v.loop }
    p.next = v
  }
  return { cur, best, box: !!p.box, view: innerWidth * innerHeight, full: !!document.fullscreenElement }
}

function PAGE_FILL(key) {
  const p = window[key]
  const v = p && p.next
  if (!v || !v.isConnected) return
  p.clear()
  const r = v.getBoundingClientRect()
  // 動画とほぼ同じ大きさ（または動画が真ん中にある黒帯つき）の入れ物を、外側へたどる
  let box = v
  for (let e = v.parentElement || v.getRootNode().host; e; e = e.parentElement || e.getRootNode().host) {
    if (e === document.body || e === document.documentElement) break
    const q = e.getBoundingClientRect()
    if (q.width * q.height === 0) continue
    const near = (a, b) => Math.abs(a - b) <= 6
    const same = near(q.left, r.left) && near(q.right, r.right) && near(q.top, r.top) && near(q.bottom, r.bottom)
    const middle = near(r.left - q.left, q.right - r.right) && near(r.top - q.top, q.bottom - r.bottom)
      && r.left >= q.left - 6 && r.top >= q.top - 6 && q.width * q.height <= r.width * r.height * 1.5
    if (!same && !middle) break
    box = e
  }
  p.video = v
  p.base = r.width * r.height
  if (box === v) {
    p.mark(v, 'box video')
    // プレーヤーの操作が付いてこないので、ブラウザ標準の操作を出す
    if (!v.controls) { v.controls = true; p.controls = true }
  } else {
    p.mark(v, 'mid video')
    for (let e = v.parentElement || v.getRootNode().host; e && e !== box; e = e.parentElement || e.getRootNode().host) p.mark(e, 'mid')
    p.mark(box, 'box')
  }
  p.raise(box)
}

function PAGE_TELL(token) { window.parent.postMessage(token, '*') }

function PAGE_CLEAR(key) { if (window[key]) window[key].clear() }
