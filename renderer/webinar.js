'use strict'

// ウェビナー録画の窓の上の帯。サイトそのものは本体がこの下に重ねて出している。

const $ = (id) => document.getElementById(id)
const urlEl = $('url')
const bars = [...document.querySelectorAll('#level i')]
let state = { phase: 'idle' }
let lastUrl = ''

const SILENT_WARN_SEC = 30

function clock(ms) {
  const s = Math.floor(ms / 1000)
  const p = (n) => String(n).padStart(2, '0')
  return Math.floor(s / 3600) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60)
}

function sizeLabel(b) {
  return b < 1024 ** 3 ? Math.round(b / 1024 ** 2) + ' MB' : (b / 1024 ** 3).toFixed(2) + ' GB'
}

function headline(s) {
  if (s.notice) return [s.notice, true]
  if (s.phase === 'starting') return ['録画の準備をしています…', false]
  if (s.phase === 'saving') return ['保存しています…', false]
  if (s.phase === 'rec' && s.silentSec >= SILENT_WARN_SEC) {
    return ['音が ' + s.silentSec + ' 秒入っていません。ページの音量と再生を確かめてください', true]
  }
  if (s.phase === 'idle' && s.lastFile) return ['保存しました： ' + s.lastFile, false]
  return [s.title || 'ウェビナー録画', false]
}

window.api.on('webinar:state', (s) => {
  state = s
  const [text, warn] = headline(s)
  $('title').textContent = text
  $('title').classList.toggle('notice', warn)

  if (s.url !== lastUrl) { lastUrl = s.url; if (document.activeElement !== urlEl) urlEl.value = s.url }
  $('back').disabled = !s.canBack
  $('quiet').textContent = s.quiet ? 'スピーカー：オフ' : 'スピーカー：オン'
  $('quiet').classList.toggle('off', s.quiet)

  const rec = s.phase === 'rec'
  $('stat').hidden = !rec
  $('record').textContent = rec ? '止めて保存' : s.phase === 'idle' ? '録画する' : 'お待ちください'
  $('record').classList.toggle('rec', rec)
  $('record').disabled = !(rec || (s.phase === 'idle' && s.url))
  if (rec) {
    $('time').textContent = clock(s.ms)
    $('size').textContent = sizeLabel(s.bytes)
    bars.forEach((b, i) => b.classList.toggle('on', s.level * bars.length > i))
  }
  $('folder').title = s.dir ? '録画の保存先を開く（' + s.dir + '）' : '録画の保存先を開く'
})

$('bar').addEventListener('submit', (e) => {
  e.preventDefault()
  window.api.send('webinar:go', urlEl.value)
  urlEl.blur()
})
urlEl.addEventListener('focus', () => urlEl.select())
$('back').addEventListener('click', () => window.api.send('webinar:nav', 'back'))
$('reload').addEventListener('click', () => window.api.send('webinar:nav', 'reload'))
$('quiet').addEventListener('click', () => window.api.send('webinar:quiet', !state.quiet))
$('record').addEventListener('click', () => window.api.send('webinar:record'))
$('folder').addEventListener('click', () => window.api.send('webinar:folder'))
