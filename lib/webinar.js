'use strict'

// ウェビナー録画。専用の窓でページを開き、その窓の映像と音だけを長時間録る。
//
//   窓（toolbar）  renderer/webinar.*      … アドレス欄・録画ボタン。アプリ自身の画面
//   中身（page）   WebContentsView         … 外のサイト。専用の partition で、preload も Node も無し
//   録る係（rec）  renderer/webinar-rec.*  … 見えない窓。取り込んで 2 秒ごとに本体へ渡す
//
// 届いた分はすぐファイルへ足すので、どこで落ちてもそこまでは残る（仕上げは lib/mp4fix.js）。

const { BrowserWindow, WebContentsView, dialog, ipcMain, powerSaveBlocker, session, shell, screen, nativeImage } = require('electron')
const { execFile } = require('child_process')
const { Worker } = require('worker_threads')
const fs = require('fs')
const path = require('path')
const createHide = require('./webinarhide')
const createFill = require('./webinarfill')

const PAGE_PARTITION = 'persist:webinar'   // ログインを次回も覚えておくため persist
const REC_PARTITION = 'webinar-rec'
const TITLE_H = 44
const BAR_H = 56
const TOP_H = TITLE_H + BAR_H              // webinar.css の #titlebar + #bar とそろえる
const PAGE_W = 1280
const PAGE_H = 720

const BITRATES = { standard: 2500000, high: 5000000 }
const STALL_MS = 25000                     // これだけ何も届かなければ、録る係が固まったとみなす
const RESTART_MAX = 5
const BLOCKED_SHOW_MS = 30000              // 「移動を止めました」を出しておく時間
const SYNC_MS = 10000                      // 停電に備えて、この間隔でディスクへ確実に書かせる
const MIN_START_FREE = 3 * 1024 ** 3
const MIN_FREE = 500 * 1024 ** 2

module.exports = function createWebinar(deps) {
  const { app, RENDERER, PRELOAD, ASSETS, loadGuarded, uniquePath, showError, addToLibrary, getSettings, saveSettings } = deps

  let win = null
  let page = null
  let rec = null
  let phase = 'idle'          // idle → starting → rec → saving → idle
  let file = null             // { fd, path, bytes, startedAt, size }
  let recordStart = 0
  let bytesBefore = 0         // 録る係を立て直したとき、前のファイルに書いた分
  let restarts = 0
  let lastChunkAt = 0
  let timer = null
  let blocker = null
  let quiet = false           // 自分の耳にだけ流さない（録画には入る）
  let level = 0
  let silentSince = 0
  let notice = ''
  let lastFile = null
  let thumb = null
  let finishing = null
  let onStopped = null
  let asking = false
  let trusted = new Set()     // 移動してよいサイト（自分で開いた・「移動する」を押した先）
  let userMove = false        // いまの読み込みは、ユーザーが帯から始めたもの
  let blocked = null          // 止めた移動 { url, host }
  let blockedTimer = null

  const hide = createHide({
    file: () => path.join(app.getPath('userData'), 'webinar-hide.json'),
    getPage: () => (page ? page.webContents : null),
    onChange: () => pushState(),
  })
  const fill = createFill({
    file: () => path.join(app.getPath('userData'), 'webinar-fill.json'),
    getPage: () => (page ? page.webContents : null),
    isPaused: () => hide.isPicking(),      // 選んでいるあいだは、ページ全体が見えるように戻しておく
    onChange: () => pushState(),
    onMissing: () => { notice = 'このページでは動画が見つかりませんでした'; pushState() },
  })

  // ---------------------------------------------------------------- 状態を窓へ

  function isRecording() { return phase !== 'idle' }

  function pushState() {
    if (!win || win.isDestroyed()) return
    const wc = page && !page.webContents.isDestroyed() ? page.webContents : null
    win.webContents.send('webinar:state', {
      phase,
      ms: phase === 'rec' ? Date.now() - recordStart : 0,
      bytes: bytesBefore + (file ? file.bytes : 0),
      level,
      silentSec: phase === 'rec' && silentSince ? Math.floor((Date.now() - silentSince) / 1000) : 0,
      url: wc ? wc.getURL() : '',
      title: wc ? wc.getTitle() : '',
      canBack: !!(wc && wc.navigationHistory.canGoBack()),
      loading: !!(wc && wc.isLoading()),
      quiet,
      picking: hide.isPicking(),
      fill: fill.isOn(),
      hidden: hide.count(),
      dir: getSettings().webinarDir || '',
      notice,
      blocked,
      lastFile: lastFile ? path.basename(lastFile) : '',
    })
  }

  function setPhase(p) { phase = p; applyMute(); pushState() }

  // 録っていないときだけ、ページごと消音にする。録画中は録る係の側で消す（ページを消音にすると録画の音まで消えるおそれがある）
  function applyMute() {
    if (page && !page.webContents.isDestroyed()) page.webContents.setAudioMuted(quiet && phase === 'idle')
  }

  // ---------------------------------------------------------------- 保存先

  // 数GBになるので、最初の1回だけ「いちばん空いている内蔵ドライブ」を選ぶ。
  // Google ドライブなどの仮想ドライブも「固定ディスク」と名乗るので、NTFS / ReFS に絞る
  function ensureDir() {
    if (getSettings().webinarDir) return Promise.resolve()
    const fallback = path.join(app.getPath('videos'), 'ウェビナー録画')
    return new Promise((resolve) => {
      const ps = "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Where-Object { $_.FileSystem -in 'NTFS','ReFS' }"
        + ' | Sort-Object FreeSpace -Descending | Select-Object -First 1 -ExpandProperty DeviceID'
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
        const id = String(out || '').trim()
        const system = String(process.env.SystemDrive || 'C:').toUpperCase()
        const dir = !err && /^[A-Z]:$/.test(id) && id !== system ? path.join(id + '\\', 'ウェビナー録画') : fallback
        if (!getSettings().webinarDir) saveSettings({ webinarDir: dir })
        resolve()
      })
    })
  }

  function freeBytes(dir) {
    try { const s = fs.statfsSync(dir); return s.bavail * s.bsize } catch (_) { return Infinity }
  }

  // ---------------------------------------------------------------- 窓

  function pageSession() {
    const ses = session.fromPartition(PAGE_PARTITION)
    if (ses.webinarReady) return ses
    ses.webinarReady = true
    // 外のサイトなので、許すのは全画面とコピーだけ（カメラ・マイク・通知・他のアプリの起動などは断る）。
    // IMPORTANT: ここに setDisplayMediaRequestHandler を付けない。付けるとサイト側から画面を取り込めてしまう
    const allowed = ['fullscreen', 'clipboard-sanitized-write']
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.includes(permission)))
    ses.setPermissionCheckHandler((_wc, permission) => allowed.includes(permission))
    return ses
  }

  const isWeb = (u) => /^https?:\/\//i.test(String(u || ''))

  function pagePreferences() {
    return {
      session: pageSession(), sandbox: true, contextIsolation: true, nodeIntegration: false,
      backgroundThrottling: false,
      // サイトの「全画面」は窓の中いっぱいに広げるだけにする（窓ごと大きさが変わると録画の絵も変わるため）
      disableHtmlFullscreenWindowResize: true,
    }
  }

  // サイトの単位。example.co.jp のような形だけ 3 つ、ほかは末尾 2 つの名前で見る
  function siteOf(u) {
    let h = ''
    try { h = new URL(u).hostname.toLowerCase() } catch (_) { return '' }
    if (/^[\d.]+$/.test(h) || h.includes(':')) return h
    const p = h.split('.')
    const three = p.length > 2 && p[p.length - 1].length === 2 && /^(co|or|ne|ac|go|gr|ed|lg|ad|com|net|org|edu|gov)$/.test(p[p.length - 2])
    return p.slice(three ? -3 : -2).join('.')
  }

  function setBlocked(b) {
    clearTimeout(blockedTimer)
    blocked = b
    if (b) blockedTimer = setTimeout(() => setBlocked(null), BLOCKED_SHOW_MS)
    pushState()
  }

  // 広告などが勝手に別のサイトへ飛ばすと、そこで録画の中身が変わってしまう。知らないサイトへは行かせず、知らせるだけにする
  function mayGo(url) {
    if (trusted.has(siteOf(url))) return true
    if (isWeb(url)) setBlocked({ url, host: new URL(url).hostname })
    return false
  }

  // ユーザーが帯から始めた移動。途中の転送（短縮URLなど）も、行き着いた先も認める
  function userGo(url) {
    userMove = true
    setBlocked(null)
    trusted.add(siteOf(url))
    page.webContents.loadURL(url).catch(() => {})
  }

  function gatePage(wc) {
    wc.on('will-navigate', (e) => {
      if (e.isMainFrame === false) return
      userMove = false
      if (!mayGo(e.url)) e.preventDefault()
    })
    wc.on('will-redirect', (e) => { if (e.isMainFrame && !userMove && !mayGo(e.url)) e.preventDefault() })
    wc.on('did-navigate', (_e, url) => {
      userMove = false
      if (isWeb(url)) trusted.add(siteOf(url))
      if (blocked) setBlocked(null)
    })
  }

  // main は録画の窓の中身。ログイン用の小窓（録画されない）は、サイトをまたぐのがふつうなので移動を止めない
  function guardPage(wc, main) {
    if (main) gatePage(wc)
    wc.on('will-navigate', (e) => { if (!isWeb(e.url)) e.preventDefault() })
    wc.setWindowOpenHandler((d) => {
      if (!isWeb(d.url) && d.url !== 'about:blank') return { action: 'deny' }
      // 新しいタブは同じ窓で開く（別の窓で再生が始まると、録画に入らないため）。
      // 大きさを指定した小窓はログインに使われるので、そのまま開かせる
      if (d.disposition !== 'new-window') {
        if (isWeb(d.url) && (!main || mayGo(d.url))) {
          if (main) userMove = false
          wc.loadURL(d.url).catch(() => {})
        }
        return { action: 'deny' }
      }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: 'この窓は録画されません', icon: path.join(ASSETS, 'app.ico'), autoHideMenuBar: true,
          webPreferences: pagePreferences(),
        },
      }
    })
    wc.on('did-create-window', (child) => {
      child.setMenu(null)
      child.on('page-title-updated', (e, t) => { e.preventDefault(); child.setTitle('この窓は録画されません — ' + t) })
      guardPage(child.webContents)
    })
  }

  function layout() {
    if (!win || win.isDestroyed() || !page) return
    const [w, h] = win.getContentSize()
    if (w > 0 && h > TOP_H) page.setBounds({ x: 0, y: TOP_H, width: w, height: h - TOP_H })
  }

  async function open() {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.show(); win.focus()
      return
    }
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    win = new BrowserWindow({
      width: Math.min(PAGE_W, area.width), height: Math.min(PAGE_H + TOP_H, area.height), useContentSize: true,
      minWidth: 1000, minHeight: 500,
      show: false, backgroundColor: '#23262b', title: 'ScreenShooter — ウェビナー録画',
      icon: path.join(ASSETS, 'app.ico'),
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#1f2227', symbolColor: '#e8eaed', height: TITLE_H },
      webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    })
    win.setMenu(null)
    page = new WebContentsView({ webPreferences: pagePreferences() })
    page.setBackgroundColor('#23262b')
    win.contentView.addChildView(page)
    layout()
    trusted = new Set()
    userMove = false
    guardPage(page.webContents, true)
    hide.watch(page.webContents)
    fill.start()
    applyMute()
    for (const ev of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading']) {
      page.webContents.on(ev, pushState)
    }
    page.webContents.on('did-fail-load', (_e, code, desc, _u, main) => {
      if (!main || code === -3) return
      notice = 'ページを開けませんでした（' + desc + '）'
      pushState()
    })
    page.webContents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) notice = '' })
    page.webContents.on('render-process-gone', (_e, d) => {
      if (!d || d.reason === 'clean-exit') return
      notice = 'ページが落ちたので読み込み直しました。再生ボタンを押し直してください'
      setTimeout(() => { if (page && !page.webContents.isDestroyed()) page.webContents.reload() }, 1000)
    })
    win.on('resize', layout)
    win.on('close', (e) => {
      if (!isRecording()) return
      e.preventDefault()
      askStop(false)
    })
    win.on('closed', () => {
      hide.stop()
      fill.stop()
      clearTimeout(blockedTimer)
      blocked = null
      const wc = page && page.webContents
      page = null
      win = null
      if (wc && !wc.isDestroyed()) wc.close()
    })
    win.once('ready-to-show', () => { if (win) { win.show(); win.focus() } })
    loadGuarded(win, path.join(RENDERER, 'webinar.html'), 'ウェビナー録画の窓', {
      onGiveUp: () => { if (win && !win.isDestroyed() && !isRecording()) win.destroy() },
      onReady: pushState,
    })
    await ensureDir()
    pushState()
  }

  // 録画中に窓を閉じる・アプリを終わらせようとしたとき。黙って終わると、続きが録れていないことに気づけない
  async function askStop(quit) {
    if (asking) return
    asking = true
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show() }
    const r = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
      type: 'question', title: 'ScreenShooter', message: 'ウェビナーを録画中です',
      detail: '止めると、ここまでの録画を保存してから' + (quit ? '終了します。' : '窓を閉じます。'),
      buttons: ['録画を続ける', '止めて保存する'], defaultId: 0, cancelId: 0, noLink: true,
    })
    asking = false
    if (r.response !== 1) { app.isQuitting = false; return }
    await stop()
    if (win && !win.isDestroyed()) win.destroy()
    if (quit) { app.isQuitting = true; app.quit() }
  }

  // ---------------------------------------------------------------- 録る

  function openFile() {
    const dir = getSettings().webinarDir
    fs.mkdirSync(dir, { recursive: true })
    const d = new Date()
    const p = (n) => String(n).padStart(2, '0')
    const base = 'ウェビナー_' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
      + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds())
    const target = uniquePath(dir, base, '.録画中.mp4')
    file = { fd: fs.openSync(target, 'wx'), path: target, bytes: 0, startedAt: Date.now() }
    // 落ちたときに、次の起動で仕上げる相手を覚えておく（フォルダを探し回って他の動画に触らないように）
    fs.writeFileSync(activeFile(), JSON.stringify({ path: target, startedAt: file.startedAt }), 'utf8')
  }

  function activeFile() { return path.join(app.getPath('userData'), 'webinar-active.json') }
  function clearActive() { try { fs.rmSync(activeFile(), { force: true }) } catch (_) {} }

  async function start() {
    if (phase !== 'idle' || !page) return
    if (!isWeb(page.webContents.getURL())) { notice = '先に、ウェビナーのページを開いてください'; pushState(); return }
    notice = ''
    lastFile = null
    restarts = 0
    bytesBefore = 0
    thumb = null
    setPhase('starting')
    try {
      await ensureDir()
      fs.mkdirSync(getSettings().webinarDir, { recursive: true })
      const free = freeBytes(getSettings().webinarDir)
      if (free < MIN_START_FREE) throw new Error('保存先の空きが足りません（残り ' + (free / 1024 ** 3).toFixed(1) + ' GB）')
      await startRecorder()
    } catch (err) {
      await finish()
      notice = '録画を始められませんでした（' + (err && err.message ? err.message : err) + '）'
      pushState()
      return
    }
    recordStart = Date.now()
    silentSince = 0
    // 画面が消えた状態で録れるかは環境しだいなので、パソコンのスリープだけでなく画面も消させない
    blocker = powerSaveBlocker.start('prevent-display-sleep')
    timer = setInterval(watch, 1000)
    setPhase('rec')
  }

  function startRecorder() {
    openFile()
    const ses = session.fromPartition(REC_PARTITION)
    ses.setDisplayMediaRequestHandler((_req, cb) => {
      if (!page || page.webContents.isDestroyed()) { cb({}); return }
      const frame = page.webContents.mainFrame
      // 音をスピーカーへ流すのは録る係がやる（enableLocalEcho だと、録画の途中で消したり出したりできない）
      cb({ video: frame, audio: frame, enableLocalEcho: false })
    })
    return new Promise((resolve, reject) => {
      const w = new BrowserWindow({
        show: false, width: 400, height: 300, title: 'ScreenShooter — 録画中',
        webPreferences: {
          preload: PRELOAD, contextIsolation: true, nodeIntegration: false, session: ses,
          backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
        },
      })
      rec = w
      const t = setTimeout(() => reject(new Error('録画の準備が終わりません')), 40000)
      w.webinarStarted = (err) => { clearTimeout(t); if (err) reject(new Error(err)); else { lastChunkAt = Date.now(); resolve() } }
      w.on('close', (e) => { if (phase === 'rec' || phase === 'saving') e.preventDefault() })
      w.webContents.on('render-process-gone', (_e, d) => {
        if (d && d.reason !== 'clean-exit' && w === rec && phase === 'rec') restart('録る係が落ちた')
      })
      loadGuarded(w, path.join(RENDERER, 'webinar-rec.html'), '録画の準備', {
        once: true, quiet: true,
        onGiveUp: () => { if (phase === 'starting') w.webinarStarted('録る係を起動できません') },
        onReady: () => w.webContents.send('webinarrec:start', {
          bps: BITRATES[getSettings().webinarQuality] || BITRATES.standard, quiet,
        }),
      })
    })
  }

  function killRecorder() {
    const w = rec
    rec = null
    if (w && !w.isDestroyed()) w.destroy()
  }

  // 録る係だけが落ちた・固まったときは、そこまでを仕上げて、すぐ次のファイルで録り続ける
  let restarting = false
  async function restart(why) {
    if (restarting || phase !== 'rec') return
    restarting = true
    console.error('ウェビナー録画を立て直す:', why)
    killRecorder()
    if (file) bytesBefore += file.bytes
    const old = closeFile()
    try {
      if (++restarts > RESTART_MAX) throw new Error('何度も止まりました')
      await startRecorder()
      notice = '録画が一度止まったので、ファイルを分けて続けています'
      if (old) finishFile(old, false)
    } catch (err) {
      restarting = false
      if (old) await finishFile(old, false)
      await stop()
      showError('ウェビナーの録画が止まりました', String(err && err.message ? err.message : err) + '\n\nここまでの録画は残っています。')
      return
    }
    restarting = false
    pushState()
  }

  let ticks = 0
  function watch() {
    if (phase !== 'rec') return
    ticks++
    const s = getSettings()
    if (!restarting && Date.now() - lastChunkAt > STALL_MS) restart('何も届かない')
    if (ticks % 30 === 0 && freeBytes(s.webinarDir) < MIN_FREE) {
      stopWith('保存先の空きがなくなったので、録画を止めて保存しました')
      return
    }
    const hours = Number(s.webinarMaxHours) || 5
    if (Date.now() - recordStart >= hours * 3600000) { stopWith(hours + '時間たったので、録画を止めて保存しました'); return }
    if (file && ticks % (SYNC_MS / 1000) === 0) fs.fsync(file.fd, () => {})
    pushState()
  }

  async function stopWith(text) {
    await stop()
    notice = text
    pushState()
  }

  function closeFile() {
    const f = file
    file = null
    if (!f) return null
    try { fs.fsyncSync(f.fd) } catch (_) {}
    try { fs.closeSync(f.fd) } catch (_) {}
    return f
  }

  function stop() {
    if (finishing) return finishing
    if (phase === 'idle') return Promise.resolve()
    finishing = finish().finally(() => { finishing = null })
    return finishing
  }

  async function finish() {
    clearInterval(timer)
    setPhase('saving')
    if (rec && !rec.isDestroyed() && !rec.webContents.isCrashed()) {
      await new Promise((resolve) => {
        onStopped = resolve
        rec.webContents.send('webinarrec:stop')
        setTimeout(resolve, 10000)
      })
      onStopped = null
    }
    killRecorder()
    const f = closeFile()
    if (f) await finishFile(f, true)
    if (blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null }
    level = 0
    setPhase('idle')
  }

  // ---------------------------------------------------------------- 仕上げ

  function finalize(p) {
    return new Promise((resolve) => {
      let w
      try { w = new Worker(path.join(__dirname, 'mp4fix.js'), { workerData: { finalize: p } }) } catch (err) {
        resolve({ ok: false, error: String(err) })
        return
      }
      w.once('message', resolve)
      w.once('error', (err) => resolve({ ok: false, error: String(err) }))
      w.once('exit', () => resolve({ ok: false, error: '途中で終わりました' }))
    })
  }

  async function finishFile(f, last) {
    if (!f.bytes) {
      // 中身が1バイトも無いものだけは消す（自分がいま作った空のファイル）
      try { if (fs.statSync(f.path).size === 0) fs.rmSync(f.path) } catch (_) {}
      if (last) clearActive()
      return null
    }
    const r = await finalize(f.path)
    let done = f.path
    if (r.ok) {
      const dir = path.dirname(f.path)
      const to = uniquePath(dir, path.basename(f.path).replace(/\.録画中(-\d+)?\.mp4$/, ''), '.mp4')
      // 再生中などで名前を変えられないときは、そのままの名前で残す（中身は仕上がっている）
      try { fs.renameSync(f.path, to); done = to } catch (_) {}
    } else {
      notice = '仕上げに失敗しました。ファイルは残っています（位置の移動ができないことがあります）'
      console.error('ウェビナー録画の仕上げに失敗:', f.path, r.error)
    }
    lastFile = done
    addToLibrary({
      file: done, createdAt: f.startedAt, width: 1920, height: 1080,
      durationMs: r.durationMs || 0, thumb: thumb ? nativeImage.createFromDataURL(thumb) : null,
    })
    if (last) clearActive()
    return done
  }

  // 前回、録画の途中で落ちていたら、残ったファイルを仕上げる。起動時に1回呼ぶ
  async function recover() {
    let a
    try { a = JSON.parse(fs.readFileSync(activeFile(), 'utf8')) } catch (_) { return }
    let bytes = 0
    try { bytes = fs.statSync(a.path).size } catch (_) { return }   // 外付けなどで今は見えないだけかもしれないので、印は残す
    const done = await finishFile({ path: a.path, bytes, startedAt: a.startedAt || Date.now() }, true)
    notice = ''
    if (done) {
      dialog.showMessageBox({
        type: 'info', title: 'ScreenShooter', message: '前回とちゅうで止まったウェビナーの録画を保存しました',
        detail: done, buttons: ['OK', 'フォルダを開く'], defaultId: 0, cancelId: 0, noLink: true,
      }).then((r) => { if (r.response === 1) shell.showItemInFolder(done) })
    }
  }

  // ---------------------------------------------------------------- 画面からの用件

  const fromBar = (e) => win && !win.isDestroyed() && e.sender === win.webContents
  const fromRec = (e) => rec && !rec.isDestroyed() && e.sender === rec.webContents

  ipcMain.on('webinar:go', (e, text) => {
    if (!fromBar(e) || !page) return
    let u = String(text || '').trim()
    if (!u) return
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u) || /^[\w.-]+:\d+/.test(u)) u = 'https://' + u
    if (!isWeb(u)) { notice = 'http:// か https:// で始まるアドレスを入れてください'; pushState(); return }
    userGo(u)
  })
  ipcMain.on('webinar:nav', (e, what) => {
    if (!fromBar(e) || !page) return
    // 押した瞬間に別の移動が止められて入れ替わっていたら、見えていた先とは違うので進めない
    if (what && what.allow) { if (blocked && blocked.url === what.allow) userGo(blocked.url); return }
    userMove = true
    if (what === 'back') page.webContents.navigationHistory.goBack()
    if (what === 'reload') page.webContents.reload()
  })
  ipcMain.on('webinar:record', (e) => { if (fromBar(e)) { if (phase === 'idle') start(); else if (phase === 'rec') stop() } })
  ipcMain.on('webinar:quiet', (e, on) => {
    if (!fromBar(e)) return
    quiet = !!on
    if (rec && !rec.isDestroyed()) rec.webContents.send('webinarrec:quiet', quiet)
    applyMute()
    pushState()
  })
  ipcMain.on('webinar:hide', (e, what) => {
    if (!fromBar(e) || !page) return
    if (what === 'start') { fill.release().then(() => hide.start()); page.webContents.focus() }
    if (what === 'stop') hide.stop()
    if (what === 'undo') hide.undo(false)
    if (what === 'undoAll') hide.undo(true)
  })
  ipcMain.on('webinar:fill', (e) => { if (fromBar(e) && page) { notice = ''; fill.toggle() } })
  ipcMain.on('webinar:folder', (e) => {
    if (!fromBar(e)) return
    if (lastFile && fs.existsSync(lastFile)) { shell.showItemInFolder(lastFile); return }
    const dir = getSettings().webinarDir
    if (!dir) return
    try { fs.mkdirSync(dir, { recursive: true }) } catch (_) {}
    shell.openPath(dir)
  })

  ipcMain.on('webinarrec:started', (e, d) => { if (fromRec(e) && rec.webinarStarted) rec.webinarStarted(d && d.error) })
  ipcMain.on('webinarrec:failed', (e, d) => { if (fromRec(e)) restart(d && d.error) })
  ipcMain.on('webinarrec:stopped', (e) => { if (fromRec(e) && onStopped) onStopped() })
  ipcMain.on('webinarrec:level', (e, v) => {
    if (!fromRec(e)) return
    level = Number(v) || 0
    if (level > 0) silentSince = 0
    else if (!silentSince) silentSince = Date.now()
  })
  ipcMain.on('webinarrec:thumb', (e, u) => { if (fromRec(e) && typeof u === 'string') thumb = u })
  ipcMain.handle('webinarrec:chunk', (e, u8) => {
    if (!fromRec(e) || !file) return false
    try {
      // writeSync は一部しか書けないことがある（空き不足など）ので、書けた分だけ進める
      const b = Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength)
      let at = 0
      while (at < b.length) at += fs.writeSync(file.fd, b, at, b.length - at)
      file.bytes += b.length
      lastChunkAt = Date.now()
      return true
    } catch (err) {
      const text = String(err && err.message ? err.message : err)
      stopWith('ファイルに書けなくなったので、録画を止めました')
        .then(() => showError('ウェビナーの録画が止まりました', '保存先に書けなくなりました。ここまでの録画は残っています。\n' + text))
      return false
    }
  })

  app.on('before-quit', (e) => {
    if (!isRecording()) return
    e.preventDefault()
    app.isQuitting = false
    askStop(true)
  })

  return { open, stop, isRecording, recover }
}
