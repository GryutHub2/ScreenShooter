'use strict'

// ウェビナー録画の窓で「不要な所を消す」。クリックした所を覚え、次に開いたときも消しておく。
//
// 外のサイトに preload（アプリの機能）は渡さない。必要な命令を本体から各フレームへ流し込み、
// 選んだ所の「住所」（CSS セレクター）だけを戻り値で受け取る。
// 覚える場所は、フレームのホスト名ごと（埋め込みプレーヤーは別のサイトとして覚える）。

const fs = require('fs')
const { webFrameMain } = require('electron')

const KEY = '__screenShooterPick'
const RULE_MAX = 200   // 1サイトで覚える数

module.exports = function createHide({ file, getPage, onChange }) {
  let rules = null       // { ホスト名: [{ sel, at }] }
  let picking = false
  let round = 0          // 終わったあとに届いた古い返事を捨てるための番号

  function load() {
    if (rules) return rules
    rules = {}
    try {
      const d = JSON.parse(fs.readFileSync(file(), 'utf8'))
      for (const h of Object.keys(d)) if (Array.isArray(d[h])) rules[h] = d[h].filter((r) => r && validSelector(r.sel))
    } catch (_) { /* まだ無い */ }
    return rules
  }
  function save() {
    try { fs.writeFileSync(file(), JSON.stringify(rules, null, 2), 'utf8') } catch (err) { console.error('消した所を保存できません:', err) }
  }

  // サイトから返ってくる値なので、決まりの外へはみ出す文字（括弧など）は受け取らない
  function validSelector(s) { return typeof s === 'string' && s.length > 0 && s.length < 600 && !/[{}<;]|\/\*|@/.test(s) }

  function hostOf(frame) {
    for (let f = frame; f; f = f.parent) {
      for (const u of [f.url, f.origin]) {
        try { const h = new URL(u).hostname; if (h) return h } catch (_) {}
      }
    }
    return ''
  }

  function frames() {
    const wc = getPage()
    if (!wc || wc.isDestroyed()) return []
    try { return wc.mainFrame.framesInSubtree } catch (_) { return [] }
  }
  const run = (frame, fn, ...args) => frame.executeJavaScript('(' + fn + ')(' + args.map((a) => JSON.stringify(a)).join(',') + ')')

  // ---------------------------------------------------------------- 消す

  function apply(frame) {
    const list = load()[hostOf(frame)] || []
    return run(frame, PAGE_APPLY, KEY + 'Css', list.map((r) => r.sel)).catch(() => {})
  }
  function applyAll() { return Promise.all(frames().map(apply)) }

  // いま開いているページで効いている数
  function hosts() { return [...new Set(frames().map(hostOf))].filter(Boolean) }
  function count() { return hosts().reduce((n, h) => n + (load()[h] || []).length, 0) }

  function undo(all) {
    const hs = hosts().filter((h) => (load()[h] || []).length)
    if (all) hs.forEach((h) => { delete rules[h] })
    else {
      const h = hs.sort((a, b) => rules[b][rules[b].length - 1].at - rules[a][rules[a].length - 1].at)[0]
      if (h) { rules[h].pop(); if (!rules[h].length) delete rules[h] }
    }
    save()
    applyAll()
    onChange()
  }

  // ---------------------------------------------------------------- 選ぶ

  async function start() {
    if (picking) return
    picking = true
    const my = ++round
    onChange()
    await arm(my, frames())
  }

  function stop() {
    if (!picking) return
    picking = false
    round++
    for (const f of frames()) run(f, PAGE_STOP, KEY).catch(() => {})
    onChange()
  }

  async function arm(my, list) {
    await Promise.all(list.map((f) => run(f, PAGE_PICK, KEY).catch(() => {})))
    if (my !== round) return
    await protectMain()
    if (my !== round) { for (const f of list) run(f, PAGE_STOP, KEY).catch(() => {}); return }
    for (const f of list) listen(my, f)
  }

  // いちばん大きい映像を本編とみなし、それを含む所（埋め込みの枠ごと）は消せないようにする
  async function protectMain() {
    const list = frames()
    const sizes = await Promise.all(list.map((f) => run(f, PAGE_MEDIA, KEY).catch(() => 0)))
    let best = -1
    sizes.forEach((s, i) => { if (s > 0 && (best < 0 || s > sizes[best])) best = i })
    const chain = []
    for (let f = best < 0 ? null : list[best]; f; f = f.parent) chain.push(f)
    // 前の回の印を消してから、本編のあるフレームだけに付け直す
    await Promise.all(list.map((f) => run(f, PAGE_GUARD, KEY, best >= 0 && f === list[best]).catch(() => {})))
    for (const f of chain) if (f.parent) await run(f, PAGE_TELL, KEY).catch(() => {})
  }

  async function listen(my, frame) {
    while (my === round) {
      let sel
      try { sel = await run(frame, PAGE_NEXT, KEY) } catch (_) { return }   // ページが移った
      if (my !== round || !sel) return
      const h = hostOf(frame)
      if (!h || !validSelector(sel)) continue
      const list = load()[h] || (rules[h] = [])
      if (!list.some((r) => r.sel === sel)) list.push({ sel, at: Date.now() })
      if (list.length > RULE_MAX) list.shift()
      save()
      await apply(frame)
      onChange()
    }
  }

  // ---------------------------------------------------------------- 読み込みのたびに当て直す

  function watch(wc) {
    const at = (pid, rid) => { try { return webFrameMain.fromId(pid, rid) } catch (_) { return null } }
    wc.on('did-frame-navigate', (_e, _u, _c, _t, _m, pid, rid) => { const f = at(pid, rid); if (f) apply(f) })
    wc.on('did-frame-finish-load', (_e, _m, pid, rid) => {
      const f = at(pid, rid)
      if (!f) return
      apply(f)
      if (picking) arm(round, [f])
      onChange()
    })
    wc.on('before-input-event', (e, input) => {
      if (picking && input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); stop() }
    })
  }

  return { start, stop, undo, watch, count, isPicking: () => picking }
}

// ==== ここから下は、本体では動かさずページの中へ流し込む。外の変数は使えない ====

// adoptedStyleSheets は、サイト側の決まり（CSP）で <style> が禁じられていても効く
function PAGE_APPLY(key, list) {
  let sheet = window[key]
  if (!sheet || !document.adoptedStyleSheets.includes(sheet)) {
    sheet = new CSSStyleSheet()
    Object.defineProperty(window, key, { value: sheet, configurable: true })
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  }
  while (sheet.cssRules.length) sheet.deleteRule(0)
  for (const s of list) { try { sheet.insertRule(s + '{display:none!important}', sheet.cssRules.length) } catch (_) {} }
}

function PAGE_PICK(key) {
  if (window[key]) return
  const p = { queue: [], wait: null, guard: new Set(), inner: new Set(), target: null, path: [], depth: 0 }
  Object.defineProperty(window, key, { value: p, configurable: true })

  const box = document.createElement('div')
  box.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;display:none'
  document.documentElement.appendChild(box)

  // 埋め込みの枠の上では、親のページにマウスの動きが届かない。本編以外の枠は素通しにして、枠ごと選べるようにする
  p.through = () => {
    for (const f of document.querySelectorAll('iframe')) {
      const main = p.inner.has(f)
      if (!main && !('ssPe' in f)) { f.ssPe = f.style.pointerEvents; f.style.setProperty('pointer-events', 'none', 'important') }
      if (main && 'ssPe' in f) { f.style.pointerEvents = f.ssPe; delete f.ssPe }
    }
  }

  const area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height }
  const blocked = (el) => p.guard.has(el) || el === document.body || el === document.documentElement

  // ほぼ同じ大きさの入れ物なら、外側を選ぶ（中の文字だけ消えて枠が残るのを防ぐ）
  const pathFrom = (el) => {
    const list = []
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (blocked(e)) break
      const last = list[list.length - 1]
      if (last && area(e) <= area(last) * 1.15) list[list.length - 1] = e
      else list.push(e)
    }
    return list
  }

  const show = () => {
    const el = p.path[p.depth] || p.target
    if (!el) { box.style.display = 'none'; return }
    const r = el.getBoundingClientRect()
    const ok = !!p.path[p.depth]
    Object.assign(box.style, {
      display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
      border: '3px solid ' + (ok ? '#e8453c' : '#9aa0a8'), background: ok ? 'rgba(232,69,60,.25)' : 'transparent',
    })
  }

  const at = (e) => {
    for (const f of document.querySelectorAll('iframe')) {
      if (!('ssPe' in f)) continue
      const r = f.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) continue
      // 枠の手前に別のものが重なっていたら、そちらを選ぶ
      const top = document.elementFromPoint(e.clientX, e.clientY)
      if (!top || top.contains(f)) return f
    }
    return e.target instanceof Element ? e.target : null
  }

  const move = (e) => {
    const el = at(e)
    if (el === p.target) return
    p.target = el
    // ホイールで広げたあとは、その中で指す物が変わっても選び直さない（マウスの下で表示が変わるサイトがあるため）
    const wide = p.depth > 0 ? p.path[p.depth] : null
    if (wide && el && wide.isConnected && wide.contains(el)) { show(); return }
    p.path = el ? pathFrom(el) : []
    p.depth = 0
    show()
  }
  const wheel = (e) => {
    e.preventDefault(); e.stopImmediatePropagation()
    p.depth = Math.max(0, Math.min(p.path.length - 1, p.depth + (e.deltaY < 0 ? 1 : -1)))
    show()
  }
  const swallow = (e) => { e.preventDefault(); e.stopImmediatePropagation() }
  const down = (e) => {
    swallow(e)
    if (e.button !== 0) return
    move(e)
    const el = p.path[p.depth]
    if (!el) return
    const s = address(el)
    p.target = null; p.path = []; p.depth = 0; show()
    if (!s) return
    if (p.wait) { const w = p.wait; p.wait = null; w(s) } else p.queue.push(s)
  }
  const leave = () => { p.target = null; p.path = []; p.depth = 0; show() }

  // 次に開いたときも同じ所を指せるよう、名前（id・class）を優先し、無ければ並び順で示す
  function address(el) {
    const esc = CSS.escape
    const one = (s) => { try { return document.querySelectorAll(s).length === 1 } catch (_) { return false } }
    // 数字と英字の混ざった長い名前は、動画ごと・更新ごとに変わる番号とみなして使わない
    const steady = (n) => !/\d{4}/.test(n) && !n.split(/[-_]/).some((x) => x.length >= 7 && /\d/.test(x) && /[a-z]/i.test(x))
    const named = (e) => {
      if (e.id && steady(e.id) && one('#' + esc(e.id))) return '#' + esc(e.id)
      const tag = e.localName
      const cls = [...e.classList].filter((c) => steady(c) && !/(^|-)(active|open|hover|focus|show|visible|selected)$/i.test(c))
      for (const c of cls) if (one(tag + '.' + esc(c))) return tag + '.' + esc(c)
      const all = tag + cls.map((c) => '.' + esc(c)).join('')
      return cls.length > 1 && one(all) ? all : ''
    }
    let tail = ''
    let s = ''
    for (let e = el; e; e = e.parentElement) {
      const n = e === document.body ? 'body' : named(e)
      if (n) { s = n + tail; break }
      const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.localName === e.localName) : [e]
      tail = '>' + esc(e.localName) + ':nth-of-type(' + (same.indexOf(e) + 1) + ')' + tail
    }
    if (!s || !one(s)) return ''
    // 同じサイトの別のページで、同じ名前の所に本編が入っていても消さない
    return el.matches('video') || el.querySelector('video') ? s : s + ':not(:has(video))'
  }

  const message = (e) => {
    if (!e.data || e.data[key] !== 1) return
    for (const f of document.querySelectorAll('iframe')) {
      if (f.contentWindow !== e.source) continue
      p.inner.add(f)
      for (let x = f; x; x = x.parentElement) p.guard.add(x)
    }
    p.through()
    e.stopImmediatePropagation()
  }

  const on = [
    ['pointermove', move], ['pointerdown', down], ['wheel', wheel],
    ['pointerup', swallow], ['mousedown', swallow], ['mouseup', swallow], ['click', swallow], ['dblclick', swallow],
    ['auxclick', swallow], ['contextmenu', swallow],
  ]
  for (const [n, f] of on) window.addEventListener(n, f, { capture: true, passive: false })
  document.documentElement.addEventListener('pointerleave', leave)
  window.addEventListener('message', message, true)
  p.through()

  p.stop = () => {
    for (const [n, f] of on) window.removeEventListener(n, f, { capture: true })
    document.documentElement.removeEventListener('pointerleave', leave)
    window.removeEventListener('message', message, true)
    for (const f of document.querySelectorAll('iframe')) if ('ssPe' in f) { f.style.pointerEvents = f.ssPe; delete f.ssPe }
    box.remove()
    delete window[key]
    if (p.wait) p.wait('')
  }
}

// このフレームでいちばん大きい映像（canvas で描く配信も含む）の面積
function PAGE_MEDIA(key) {
  const p = window[key]
  if (!p) return 0
  p.media = null
  let best = 0
  const look = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) look(el.shadowRoot)
      if (el.localName !== 'video' && el.localName !== 'canvas') continue
      const r = el.getBoundingClientRect()
      const a = r.width * r.height
      if (el.localName === 'canvas' && a < 60000) continue
      if (a > best) { best = a; p.media = el }
    }
  }
  look(document)
  return best
}

function PAGE_GUARD(key, main) {
  const p = window[key]
  if (!p) return
  p.guard.clear()
  p.inner.clear()
  if (main) for (let e = p.media; e; e = e.parentNode || e.host) p.guard.add(e)
  p.through()
}

function PAGE_TELL(key) { window.parent.postMessage({ [key]: 1 }, '*') }

function PAGE_NEXT(key) {
  const p = window[key]
  if (!p) return ''
  if (p.queue.length) return p.queue.shift()
  return new Promise((resolve) => { p.wait = resolve })
}

function PAGE_STOP(key) { if (window[key]) window[key].stop() }
