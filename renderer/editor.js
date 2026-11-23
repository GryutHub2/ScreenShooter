'use strict'

const cv = document.getElementById('cv')
const ctx = cv.getContext('2d')
const wrap = document.getElementById('canvasWrap')
const textEdit = document.getElementById('textEdit')
const toastEl = document.getElementById('toast')
const toastMsg = document.getElementById('toastMsg')
const toastAction = document.getElementById('toastAction')

const ZOOM_STEPS = [0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4]
const WIDTHS = [2, 4, 7, 12, 20]
// 蛍光ペンの太さ。ふつうの太さ（最大 20px）では画面の文字の高さに届かないので、専用の段階を持つ
const MARKER_WIDTHS = [12, 18, 24, 32, 44]
const FONT_SIZES = [9, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 80, 96]
// 文字の飾り。値は図形（`deco`）にそのまま入るので、増やすときは main.js の TEXT_DECOS も直す
const DECOS = ['auto', 'white', 'black', 'shadow', 'white-shadow', 'none']
// フチの厚み。文字の大きさに対する比で持つ（大きい字にすると太さも一緒に育つ）
const HALOS = [
  { v: 0.05, label: 'フチ 細い' },
  { v: 0.09, label: 'フチ ふつう' },
  { v: 0.16, label: 'フチ 太い' },
  { v: 0.26, label: 'フチ 極太' },
  { v: 0.40, label: 'フチ ベタ塗り' },
]
const HALO_DEFAULT = 0.09
// 書き出しの仕上げ。値は設定にそのまま入るので、増やすときは main.js の EXPORT_FINISHES も直す
const FINISHES = ['none', 'border', 'round', 'shadow', 'backdrop']
const FINISH_LABELS = { none: 'そのまま', border: '黒い縁取り', round: '角を丸める', shadow: '影つき', backdrop: '背景つき' }
// 線の種類。値は図形（`dash`）と設定（lineDash）にそのまま入るので、増やすときは main.js の LINE_DASHES も直す
const LINE_DASHES = ['solid', 'dash', 'dot']
const DASH_TYPES = new Set(['rect', 'ellipse', 'line', 'arrow', 'brace'])
// 四角の角の丸み（px）。main.js の RECT_RADII と同じ
const RECT_RADII = [0, 6, 12, 20]
// 拡大鏡の倍率。main.js の ZOOM_FACTORS と同じ
const ZOOM_FACTORS = [1.5, 2, 2.5, 3, 4]
// 文字の書体。値は図形（`face`）と設定（textFace）に入るので、増やすときは main.js の TEXT_FACES も直す。
// 会社のパソコンにも入っている Windows 標準の書体だけを使う（無い書体は別の書体に化けて、幅が変わり折り返しがずれるため）
const TEXT_FACES = {
  gothic: { label: 'ゴシック（游ゴシック）', css: '"Yu Gothic UI", "Meiryo", system-ui, sans-serif' },
  meiryo: { label: 'メイリオ', css: '"Meiryo", "Yu Gothic UI", sans-serif' },
  ud: { label: 'UD ゴシック（読みやすい）', css: '"BIZ UDPGothic", "Yu Gothic UI", sans-serif' },
  mincho: { label: '明朝（游明朝）', css: '"Yu Mincho", "MS PMincho", serif' },
  arial: { label: 'Arial（英数字）', css: 'Arial, "Yu Gothic UI", sans-serif' },
}
const TEXT_ALIGNS = ['left', 'center', 'right']

// 段階を増減したとき、前回の値がボタンに無いと「どれも選ばれていない」状態になるので近い段階に寄せる
function nearest(list, v) {
  return list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), list[0])
}

const state = {
  img: null,
  imgW: 0,
  imgH: 0,
  crop: { x: 0, y: 0, w: 0, h: 0 },
  shapes: [],
  selectedId: null,
  tool: 'rect',
  color: '#e8453c',
  lineWidth: 4,
  markerWidth: 24,
  // 蛍光ペンは色も別に持つ。ほかの道具と共通だと既定の赤で引かれてしまう
  markerColor: '#f5b400',
  fontSize: 28,
  deco: 'auto',
  halo: HALO_DEFAULT,
  lineDash: 'solid',  // 四角・丸・直線・矢印の線の種類（LINE_DASHES）
  rectRadius: 0,      // 四角の角の丸み（RECT_RADII）
  zoomK: 2,           // 新しく置く拡大鏡の倍率（ZOOM_FACTORS）
  // 文字の書式（新しく置く文字の）。図形には face / bold / italic / underline / align として入る
  textFace: 'gothic',
  textBold: true,
  textItalic: false,
  textUnderline: false,
  textAlign: 'left',
  zoom: 1,
  fit: true,
  undo: [],
  redo: [],
  savedPath: null,
  dirty: false,
  copied: false,
  libraryId: null,
  finish: 'none', // 書き出しの仕上げ（FINISHES）。絵の中身ではなく書き出し方の設定なので undo には入れない
  focus: false,   // 集中モード（枠も道具も出さず、絵だけを出す）
  dataUrl: '',    // 元の絵。集中モードの出入りで窓を作り直すとき本体へ返す
  orig: null,     // 撮ったときの絵（大きさを変えるときは毎回ここから作り直す）
  scale: 1,       // 撮ったときの絵に対する今の大きさ。img・図形・切り抜きはすべてこの大きさの座標
  cuts: [],       // 省略で抜いた横の帯（撮ったときの絵の座標 [{ y1, y2 }]）。img はこれを抜いてつないだ絵
  pad: null,      // 手で足した余白 { t, r, b, l, color }（今の絵の px）。切り抜き範囲のまわりに付き、color で塗る
}

let nextId = 1
let pending = null       // 描いている最中の図形
let pendingCrop = null   // 切り抜き中の枠
let pendingCut = null    // 省略する帯を選んでいる最中（{ y1, y2 }）
let region = null        // 選択の道具で囲んだ範囲（{ x1, y1, x2, y2 }）。Ctrl+C でここを画像として控える
let drag = null
let editingShape = null  // 文字を入力中の図形
let editingIsNew = false
let toastTimer = null
let presets = []         // 書き方のお気に入り4つ（editor:init で本体から届く）

// ---------------------------------------------------------------- 基本の道具

function byId(id) { return state.shapes.find((s) => s.id === id) || null }

// 図形がどの道具で描かれたものか。吹き出しは中身が文字（type: 'text'）なので、道具の名前に読み替える
function kindOf(s) { return s.type === 'text' && s.bubble ? 'bubble' : s.type }

function norm(s) {
  const x = Math.min(s.x1, s.x2)
  const y = Math.min(s.y1, s.y2)
  return { x, y, w: Math.abs(s.x2 - s.x1), h: Math.abs(s.y2 - s.y1) }
}

function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return 0.3
  const n = parseInt(m[1], 16)
  return 0.2126 * ((n >> 16 & 255) / 255) + 0.7152 * ((n >> 8 & 255) / 255) + 0.0722 * ((n & 255) / 255)
}

// 大きさ・省略も元に戻せるよう一緒に積む（図形の座標は絵の大きさ・抜いた帯とセットでないと意味を持たないため）
function snapshot() {
  return JSON.stringify({ shapes: state.shapes, crop: state.crop, scale: state.scale, cuts: state.cuts, pad: state.pad })
}

function beginChange() { return snapshot() }

// 変化が無ければ履歴に積まない（クリックしただけで「元に戻す」が増えないようにするため）
function commitChange(before) {
  if (before === snapshot()) return
  state.undo.push(before)
  if (state.undo.length > 80) state.undo.shift()
  state.redo.length = 0
  state.dirty = true
  scheduleLibrarySync()
  updateUi()
}

function restore(snap) {
  const o = JSON.parse(snap)
  const cuts = o.cuts || []
  if ((o.scale || 1) !== state.scale || JSON.stringify(cuts) !== JSON.stringify(state.cuts)) useImage(o.scale || 1, cuts)
  state.shapes = o.shapes
  state.crop = o.crop
  state.pad = o.pad || null
  state.selectedId = null
  for (const s of state.shapes) if (s.id >= nextId) nextId = s.id + 1
}

function undo() {
  if (!state.undo.length) return
  cancelText()
  const cur = snapshot()
  restore(state.undo.pop())
  state.redo.push(cur)
  state.dirty = true
  scheduleLibrarySync()
  layout(); draw(); updateUi()
}

function redo() {
  if (!state.redo.length) return
  cancelText()
  const cur = snapshot()
  restore(state.redo.pop())
  state.undo.push(cur)
  state.dirty = true
  scheduleLibrarySync()
  layout(); draw(); updateUi()
}

// ---------------------------------------------------------------- 描画

const blurTmp = document.createElement('canvas')

function drawShape(g, s, list) {
  // 入力中の文字は入力欄が代わりに見せる。吹き出しだけは、枠を打っている文字に合わせて描き続ける
  const editing = s.type === 'text' && editingShape && editingShape.id === s.id
  if (editing && !s.bubble) return
  g.save()
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.strokeStyle = s.color
  g.fillStyle = s.color
  g.lineWidth = s.width
  if (DASH_TYPES.has(s.type)) g.setLineDash(dashPattern(s))

  if (s.type === 'rect') {
    const r = norm(s)
    const rad = Math.min(s.radius || 0, r.w / 2, r.h / 2)
    if (rad > 0) { g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, rad); g.stroke() }
    else g.strokeRect(r.x, r.y, r.w, r.h)
  } else if (s.type === 'ellipse') {
    const r = norm(s)
    g.beginPath()
    g.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
    g.stroke()
  } else if (s.type === 'marker') {
    drawMarker(g, s)
  } else if (s.type === 'line') {
    g.beginPath(); g.moveTo(s.x1, s.y1); g.lineTo(s.x2, s.y2); g.stroke()
  } else if (s.type === 'arrow') {
    drawArrow(g, s)
  } else if (s.type === 'pen') {
    drawPen(g, s)
  } else if (s.type === 'step') {
    drawStep(g, s)
  } else if (s.type === 'blur') {
    drawBlur(g, s)
  } else if (s.type === 'text') {
    if (!s.bubble) drawText(g, s)
    else if (editing) drawBubble(g, Object.assign({}, s, { text: textEdit.value }), false)
    else drawBubble(g, s, true)
  } else if (s.type === 'zoom') {
    drawZoom(g, s, list || state.shapes)
  } else if (s.type === 'brace') {
    drawBrace(g, s)
  } else if (s.type === 'image') {
    const im = imageOf(s.src)
    const r = norm(s)
    if (im.complete && im.naturalWidth) g.drawImage(im, r.x, r.y, r.w, r.h)
  }
  // スポットライト（spot）は1つずつは描かない。paintScene がまとめて暗幕を塗る
  g.restore()
}

// 画像の図形（写したカーソルなど）の絵。読み込みは非同期なので、読めたら描き直す
const imageCache = new Map()
function imageOf(src) {
  let im = imageCache.get(src)
  if (!im) {
    im = new Image()
    im.onload = () => { if (state.img) draw() }
    im.src = src
    imageCache.set(src, im)
  }
  return im
}
// 書き出す前に、画像の図形が全部読めるまで待つ（見えない編集画面は読み込みの前に書き出してしまうため）
function imagesReady() {
  const list = state.shapes.filter((s) => s.type === 'image').map((s) => imageOf(s.src))
  return Promise.all(list.map((im) => (im.complete ? Promise.resolve()
    : new Promise((r) => { im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }) }))))
}

// 中かっこ。引いた向きの先にとがった所が来る（範囲 → 説明、の順に引けば説明の側を指す）。
// 縦長に引けば縦の ｛、横長に引けば横の ︷
function drawBrace(g, s) {
  const r = norm(s)
  const vertical = r.h >= r.w
  g.beginPath()
  if (vertical) {
    const back = s.x2 >= s.x1 ? r.x : r.x + r.w
    const tip = s.x2 >= s.x1 ? r.x + r.w : r.x
    const mid = (back + tip) / 2
    const c = Math.min(r.w / 2 + 1, r.h / 4)
    const y0 = r.y, y1 = r.y + r.h, ym = r.y + r.h / 2
    g.moveTo(back, y0)
    g.quadraticCurveTo(mid, y0, mid, y0 + c)
    g.lineTo(mid, ym - c)
    g.quadraticCurveTo(mid, ym, tip, ym)
    g.quadraticCurveTo(mid, ym, mid, ym + c)
    g.lineTo(mid, y1 - c)
    g.quadraticCurveTo(mid, y1, back, y1)
  } else {
    const back = s.y2 >= s.y1 ? r.y : r.y + r.h
    const tip = s.y2 >= s.y1 ? r.y + r.h : r.y
    const mid = (back + tip) / 2
    const c = Math.min(r.h / 2 + 1, r.w / 4)
    const x0 = r.x, x1 = r.x + r.w, xm = r.x + r.w / 2
    g.moveTo(x0, back)
    g.quadraticCurveTo(x0, mid, x0 + c, mid)
    g.lineTo(xm - c, mid)
    g.quadraticCurveTo(xm, mid, xm, tip)
    g.quadraticCurveTo(xm, mid, xm + c, mid)
    g.lineTo(x1 - c, mid)
    g.quadraticCurveTo(x1, mid, x1, back)
  }
  g.stroke()
}

// 破線・点線の間隔は線の太さに比例させる（太い線で細かい破線にすると、つぶれて実線に見えるため）。
// 点線は長さ 0 の線を丸い端（lineCap: round）で描いて点にする
function dashPattern(s) {
  const w = Math.max(1, s.width || 1)
  if (s.dash === 'dash') return [w * 3, w * 2]
  if (s.dash === 'dot') return [0, w * 2]
  return []
}

// 番号は持たずに、置いた順から毎回数える。
// こうしておくと途中の1つを消したときに、残りが自動で詰まって振り直される。
function stepNumber(s) {
  let n = 0
  for (const x of state.shapes) {
    if (x.type !== 'step') continue
    n++
    if (x.id === s.id) return n
  }
  return n + 1   // まだ配列に入っていない＝いま描いているもの
}

function stepRadius(fontSize) { return Math.max(9, (fontSize || 28) * 0.75) }

function drawStep(g, s) {
  const r = norm(s)
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const rx = Math.max(4, r.w / 2)
  const ry = Math.max(4, r.h / 2)

  g.beginPath()
  g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  g.fillStyle = s.color
  g.fill()
  // 同系色の背景でも輪郭が分かるように白い縁を付ける
  g.strokeStyle = 'rgba(255,255,255,.95)'
  g.lineWidth = Math.max(2, Math.min(rx, ry) * 0.14)
  g.stroke()

  const label = String(stepNumber(s))
  const size = Math.min(rx, ry) * (label.length >= 2 ? 1.05 : 1.3)
  g.font = '700 ' + size + 'px "Yu Gothic UI", "Meiryo", system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = luminance(s.color) > 0.62 ? '#1b1b1b' : '#ffffff'
  g.fillText(label, cx, cy + size * 0.04)
}

function drawPen(g, s) {
  if (penPath(g, s)) g.stroke()
}

// 拾った点をそのまま結ぶとカクカクするので、点と点の中点をつなぐ曲線にして滑らかにする
function penPath(g, s) {
  const p = s.points || []
  if (!p.length) return false
  g.beginPath()
  g.moveTo(p[0].x, p[0].y)
  if (p.length < 3) {
    g.lineTo(p[p.length - 1].x, p[p.length - 1].y)
  } else {
    for (let i = 1; i < p.length - 1; i++) {
      g.quadraticCurveTo(p[i].x, p[i].y, (p[i].x + p[i + 1].x) / 2, (p[i].y + p[i + 1].y) / 2)
    }
    g.lineTo(p[p.length - 1].x, p[p.length - 1].y)
  }
  return true
}

const MARKER_ALPHA = { multiply: 0.55, normal: 0.4 }

// 蛍光ペン。1本の線を1回で塗るので、自分と重なった所が二重に濃くならない。
// 明るい地は乗算で下の文字をくっきり残す。暗い地で乗算にすると色が沈んで見えなくなるので、ふつうの半透明にする
function drawMarker(g, s) {
  const blend = s.blend === 'multiply' ? 'multiply' : 'normal'
  g.globalAlpha = MARKER_ALPHA[blend]
  if (blend === 'multiply') g.globalCompositeOperation = 'multiply'
  g.lineCap = 'butt'
  if (penPath(g, s)) g.stroke()
}

const blendTmp = document.createElement('canvas')

// 蛍光ペンの混ぜ方は、描いた時点で下の絵の明るさを測って図形に持たせる（開くたびに測り直すとぶれるため）
function markerBlend(b) {
  const x = Math.max(0, Math.floor(b.x))
  const y = Math.max(0, Math.floor(b.y))
  const w = Math.min(state.imgW, Math.ceil(b.x + b.w)) - x
  const h = Math.min(state.imgH, Math.ceil(b.y + b.h)) - y
  if (!state.img || w < 1 || h < 1) return 'normal'
  const tw = Math.max(1, Math.min(64, w))
  const th = Math.max(1, Math.min(64, h))
  blendTmp.width = tw
  blendTmp.height = th
  const t = blendTmp.getContext('2d', { willReadFrequently: true })
  t.clearRect(0, 0, tw, th)
  t.drawImage(state.img, x, y, w, h, 0, 0, tw, th)
  let sum = 0
  let n = 0
  try {
    const d = t.getImageData(0, 0, tw, th).data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) continue
      sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255
      n++
    }
  } catch (_) {
    return 'normal'
  }
  return n && sum / n > 0.5 ? 'multiply' : 'normal'
}

function r1(v) { return Math.round(v * 10) / 10 }

// 点を全部拾うと履歴のデータが膨らむので、一定距離動いたときだけ足す
function addPenPoint(s, p) {
  const last = s.points[s.points.length - 1]
  if (Math.hypot(p.x - last.x, p.y - last.y) < Math.max(1, 1.5 / state.zoom)) return
  s.points.push({ x: r1(p.x), y: r1(p.y) })
  s.x1 = Math.min(s.x1, p.x); s.y1 = Math.min(s.y1, p.y)
  s.x2 = Math.max(s.x2, p.x); s.y2 = Math.max(s.y2, p.y)
}

function drawArrow(g, s) {
  const dx = s.x2 - s.x1
  const dy = s.y2 - s.y1
  const len = Math.hypot(dx, dy)
  if (len < 0.5) return
  const head = Math.max(s.width * 3.6, 9)
  const ux = dx / len
  const uy = dy / len
  // 線は矢じりの手前で止める（太い線の先端が矢じりからはみ出さないようにするため）
  g.beginPath()
  g.moveTo(s.x1, s.y1)
  g.lineTo(s.x2 - ux * head * 0.85, s.y2 - uy * head * 0.85)
  g.stroke()
  g.setLineDash([])   // 矢じりは破線にしない
  const px = -uy
  const py = ux
  const hw = head * 0.52
  g.beginPath()
  g.moveTo(s.x2, s.y2)
  g.lineTo(s.x2 - ux * head + px * hw, s.y2 - uy * head + py * hw)
  g.lineTo(s.x2 - ux * head - px * hw, s.y2 - uy * head - py * hw)
  g.closePath()
  g.fill()
}

// ぼかしは絵の一部なので、切り抜き範囲の外には描かない（捨てた所がモザイクで戻ってくるため）。
// モザイクの目は枠全体から作る（切り抜きで目の並びが変わらないように）ので、塗るときだけ clip する
function drawBlur(g, s) {
  const r = norm(s)
  const x = Math.max(0, r.x)
  const y = Math.max(0, r.y)
  const w = Math.min(state.imgW, r.x + r.w) - x
  const h = Math.min(state.imgH, r.y + r.h) - y
  if (w < 2 || h < 2) return
  const c = state.crop
  g.beginPath()
  g.rect(c.x, c.y, c.w, c.h)
  g.clip()

  // 太さの段階に合わせてモザイクの粗さも変える。
  // 細かすぎると文字が読めてしまうので、いちばん細い段階でも 8px は確保する
  const block = Math.max(8, Math.round(s.width * 2.6))
  const tw = Math.max(1, Math.round(w / block))
  const th = Math.max(1, Math.round(h / block))
  blurTmp.width = tw
  blurTmp.height = th
  const t = blurTmp.getContext('2d')
  t.imageSmoothingEnabled = true
  t.imageSmoothingQuality = 'high'
  t.clearRect(0, 0, tw, th)
  t.drawImage(state.img, x, y, w, h, 0, 0, tw, th)

  g.imageSmoothingEnabled = false
  g.drawImage(blurTmp, 0, 0, tw, th, x, y, w, h)
  g.imageSmoothingEnabled = true
}

// ---------------------------------------------------------------- スポットライト・拡大鏡

// まわりを暗くする濃さ。spot ごとに変えると1枚の暗幕で表せないので固定にしている
const SPOT_DIM = 0.5

const spotLayer = document.createElement('canvas')

// 暗幕は別の canvas に「切り抜き範囲を塗る → spot の四角と蛍光ペンの線を抜く」で作ってから重ねる。
// 蛍光ペンの下まで暗くすると、乗算の蛍光ペンは暗さを掛け算で受け継いで暗幕の下にあるように見えるので、線の所は抜く
// （抜いた所はスポットが無いときと同じ見え方になる）。抜くのは不透明で1回ずつなので、重なった所も二重に暗くならない。
// はみ出した透明の部分は塗らない
function paintSpots(g, list) {
  const spots = list.filter((s) => s.type === 'spot')
  if (!spots.length) return
  const L = spotLayer
  if (L.width !== g.canvas.width || L.height !== g.canvas.height) {
    L.width = g.canvas.width
    L.height = g.canvas.height
  }
  const t = L.getContext('2d')
  t.setTransform(1, 0, 0, 1, 0, 0)
  t.globalCompositeOperation = 'source-over'
  t.clearRect(0, 0, L.width, L.height)
  t.setTransform(g.getTransform())
  const c = state.crop
  t.fillStyle = 'rgba(0,0,0,' + SPOT_DIM + ')'
  t.fillRect(c.x, c.y, c.w, c.h)
  t.globalCompositeOperation = 'destination-out'
  t.fillStyle = '#000'
  t.strokeStyle = '#000'
  for (const s of spots) {
    const r = norm(s)
    t.fillRect(r.x, r.y, r.w, r.h)
  }
  t.lineCap = 'butt'
  t.lineJoin = 'round'
  for (const s of list) {
    if (s.type !== 'marker') continue
    t.lineWidth = s.width
    if (penPath(t, s)) t.stroke()
  }
  g.save()
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.drawImage(L, 0, 0)
  g.restore()
}

// 拡大鏡は「元の枠（x1..y2）」と「のぞき窓（中心 cx,cy・半径 r）」を持つ。
// 倍率は持たず、のぞき窓の直径 ÷ 元の枠の対角線で毎回決める（枠の中身が丸に全部収まる大きさ）。
// こうしておくと、どちらかのハンドルで大きさを変えるだけで倍率も変わる
function zoomScale(s) {
  const f = norm(s)
  return (2 * s.r) / Math.max(1, Math.hypot(f.w, f.h))
}

// のぞき窓の影の大きさ（画像の px）。見積もりは paintBounds でも使う
function zoomShadow(s) {
  return { blur: Math.max(4, s.r * 0.08), dy: Math.max(2, s.r * 0.03) }
}

const zoomTmp = document.createElement('canvas')

// のぞき窓の中身は state.img から直に取らない。ぼかした所が拡大で読めてしまうので、
// 拡大元の範囲だけの小さな canvas に「絵＋ぼかし」を描いてから拡大する（原寸の作業用 canvas は作らない）。
// 切り抜きで捨てた所も写さない
function drawZoom(g, s, list) {
  const f = norm(s)
  const fcx = f.x + f.w / 2
  const fcy = f.y + f.h / 2
  const k = zoomScale(s)
  const side = Math.hypot(f.w, f.h)
  const sx = fcx - side / 2
  const sy = fcy - side / 2
  const tw = Math.max(1, Math.ceil(side))
  zoomTmp.width = tw
  zoomTmp.height = tw
  const t = zoomTmp.getContext('2d')
  t.clearRect(0, 0, tw, tw)
  t.setTransform(1, 0, 0, 1, -sx, -sy)
  const c = state.crop
  t.save()
  t.beginPath()
  t.rect(c.x, c.y, c.w, c.h)
  t.clip()
  if (state.img) t.drawImage(state.img, 0, 0)
  for (const b of list) if (b.type === 'blur') drawShape(t, b)
  t.restore()

  // 元の枠と、のぞき窓へ向かう線。線は丸の中心まで引き、丸で上から隠す
  g.strokeRect(f.x, f.y, f.w, f.h)
  const dx = s.cx - fcx
  const dy = s.cy - fcy
  const inside = Math.abs(dx) <= f.w / 2 && Math.abs(dy) <= f.h / 2
  if (!inside && Math.hypot(dx, dy) > s.r) {
    const tt = Math.min(dx ? (f.w / 2) / Math.abs(dx) : Infinity, dy ? (f.h / 2) / Math.abs(dy) : Infinity)
    g.beginPath()
    g.moveTo(fcx + dx * tt, fcy + dy * tt)
    g.lineTo(s.cx, s.cy)
    g.stroke()
  }

  // 影のぼかし幅とずれは canvas の変換（拡大表示）が効かないので、drawText と同じく倍率を自分で掛ける
  const sc = g.getTransform ? (g.getTransform().a || 1) : 1
  const sh = zoomShadow(s)
  g.save()
  g.beginPath()
  g.arc(s.cx, s.cy, s.r, 0, Math.PI * 2)
  g.shadowColor = 'rgba(0,0,0,.45)'
  g.shadowBlur = sh.blur * sc
  g.shadowOffsetY = sh.dy * sc
  g.fillStyle = '#ffffff'
  g.fill()
  g.restore()

  g.save()
  g.beginPath()
  g.arc(s.cx, s.cy, s.r, 0, Math.PI * 2)
  g.clip()
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(zoomTmp, 0, 0, tw, tw, s.cx - s.r, s.cy - s.r, tw * k, tw * k)
  g.restore()

  g.beginPath()
  g.arc(s.cx, s.cy, s.r, 0, Math.PI * 2)
  g.lineWidth = Math.max(2, s.width)
  g.stroke()
}

// 枠を取り終えたとき（描いている最中も）、のぞき窓を枠の横に置く。
// 右 → 左 → 下 → 上 の順に、切り抜き範囲に収まる所を探す。どこにも収まらなければ右に出す（画角が広がる）。
// 「収まる」はフチの太さの半分と影まで込みで見る（paintBounds と同じ見積もり。丸だけで見ると端に寄せたとき画角が数px広がる）。
// 狭い範囲や太いフチで収まらないときは、丸を元の7割まで小さくして収まる所を探す（画角を広げるよりましなため）。
// それでも置けないほど狭いときだけ、元の大きさで丸だけが収まる所を探す
function placeLens(s) {
  const f = norm(s)
  const c = state.crop
  const diag = Math.hypot(f.w, f.h)
  // 既定は2倍。大きな枠でも丸が絵より大きくならないように抑える。
  // 半径は 0.1px 単位（あとで丸めて外へ 0.05px 出ると、それだけで画角が 1px 広がるため）なので、10倍した整数で数える
  // 倍率は「直径 ÷ 枠の対角線」なので、半径は対角線 × 倍率 ÷ 2（既定の2倍なら対角線と同じ）
  const want = diag * (state.zoomK || 2) / 2
  const r0 = Math.floor(Math.max(12, Math.min(want, Math.max(40, 0.45 * Math.min(c.w, c.h) * (state.zoomK || 2) / 2))) * 10)
  const rMin = Math.min(r0, Math.max(120, Math.ceil(r0 * 0.7)))
  // 中心の丸め（0.05px）で外へ出ないよう、少しだけ余分に空ける
  const outerOf = (r) => {
    const sh = zoomShadow({ r })
    return r + Math.max(2, s.width || 0) / 2 + sh.blur + sh.dy + 0.1
  }
  const fcx = f.x + f.w / 2
  const fcy = f.y + f.h / 2
  const find = (r, m) => {
    const gap = Math.max(12, r * 0.3)
    const clampY = (y) => Math.max(c.y + m, Math.min(c.y + c.h - m, y))
    const clampX = (x) => Math.max(c.x + m, Math.min(c.x + c.w - m, x))
    const tries = [
      { x: f.x + f.w + gap + r, y: clampY(fcy) },
      { x: f.x - gap - r, y: clampY(fcy) },
      { x: clampX(fcx), y: f.y + f.h + gap + r },
      { x: clampX(fcx), y: f.y - gap - r },
    ]
    const fits = (p) => p.x - m >= c.x && p.x + m <= c.x + c.w && p.y - m >= c.y && p.y + m <= c.y + c.h
    return tries.find(fits)
  }
  let r = r0 / 10
  let pick = null
  for (let t = r0; t >= rMin && !pick; t--) {
    pick = find(t / 10, outerOf(t / 10))
    if (pick) r = t / 10
  }
  if (!pick) {
    r = r0 / 10
    pick = find(r, r) || { x: f.x + f.w + Math.max(12, r * 0.3) + r, y: fcy }
  }
  s.cx = r1(pick.x)
  s.cy = r1(pick.y)
  s.r = r
}

// 拡大鏡のどこを押したか。のぞき窓は上に描いてあるので先に見る。丸は中まで当たり、元の枠は枠線の近くだけ
function zoomPart(s, p, tol) {
  if (Math.hypot(p.x - s.cx, p.y - s.cy) <= s.r + tol / 2) return 'lens'
  const r = norm(s)
  const outer = p.x >= r.x - tol && p.x <= r.x + r.w + tol && p.y >= r.y - tol && p.y <= r.y + r.h + tol
  const inner = p.x > r.x + tol && p.x < r.x + r.w - tol && p.y > r.y + tol && p.y < r.y + r.h - tol
  return outer && !inner ? 'frame' : null
}

// 書式の無い（前からある）文字は、游ゴシックの太字・左寄せ
function faceCss(s) { return (TEXT_FACES[s.face] || TEXT_FACES.gothic).css }
function textFont(s, px) {
  return (s.italic ? 'italic ' : '') + (s.bold === false ? '400 ' : '600 ') + (px || s.fontSize) + 'px ' + faceCss(s)
}

// 行の書き出し位置。中央・右寄せは、その行の幅を測って枠（枠の無い文字はいちばん長い行）の中で寄せる
function lineX(g, s, t, line) {
  const al = s.align || 'left'
  if (al === 'left') return t.x
  const width = s.box ? t.w : t.wmax
  const lw = g.measureText(line).width
  return al === 'center' ? t.x + (width - lw) / 2 : t.x + width - lw
}

const WHITE_HALO = 'rgba(255,255,255,.92)'
const BLACK_HALO = 'rgba(25,25,25,.85)'

// 「おまかせ」は文字の色と反対の縁取りを付ける（背景がごちゃついていても読めるように）
function haloColor(s) {
  const deco = s.deco || 'auto'
  if (deco === 'auto') return luminance(s.color) > 0.62 ? BLACK_HALO : WHITE_HALO
  if (deco === 'white' || deco === 'white-shadow') return WHITE_HALO
  if (deco === 'black') return BLACK_HALO
  return null   // 影だけ・飾りなし
}

// 行頭に来てはいけない字（句読点・閉じかっこ・小さい仮名など）。入力欄の折り返しと同じく、前の字ごと次の行へ送る
const NO_LINE_START = /^[、。，．,.)\]）」』】〕〉》！？!?ー・：；:;ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々ゝゞ〜～]/

// 1行を幅 maxW で折り返す。入力欄（textarea の pre-wrap）と同じ位置で折れるよう、
// 英数字の単語は途中で切らず、空白は行末にぶら下げる。1語で幅を超えるときだけ字の途中で切る
function wrapLine(g, line, maxW) {
  const queue = line.match(/[A-Za-z0-9_@#$%&*+=/\\'’".,:;!?()\[\]-]+|\s+|./gu) || []
  const out = []
  let toks = []
  const fits = (arr) => g.measureText(arr.join('').replace(/\s+$/, '')).width <= maxW
  while (queue.length) {
    const t = queue.shift()
    if (/^\s+$/.test(t)) { toks.push(t); continue }
    if (t.length > 1 && g.measureText(t).width > maxW) {
      // 長すぎる単語。いまの行に何かあれば先に改行してから、字ごとに分けて流し込む
      if (toks.length && !fits(toks.concat(t))) { out.push(toks.join('').replace(/\s+$/, '')); toks = [] }
      queue.unshift(...Array.from(t))
      continue
    }
    if (!toks.length || fits(toks.concat(t))) { toks.push(t); continue }
    let carry = []
    if (NO_LINE_START.test(t) && toks.length > 1 && !/^\s+$/.test(toks[toks.length - 1])) carry = [toks.pop()]
    out.push(toks.join('').replace(/\s+$/, ''))
    toks = carry.concat(t)
  }
  out.push(toks.join('').replace(/\s+$/, ''))
  return out
}

// 文字の並び。ドラッグで枠を作って置いた文字（box）は、枠の幅で折り返す。
// クリックだけで置いた文字は枠が無く、改行した所でだけ折れる
function textLayout(s) {
  const lh = s.fontSize * 1.28
  const raw = String(s.text || '').split('\n')
  if (!s.box) return { x: s.x1, y: s.y1, lh, lines: raw }
  const r = norm(s)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.font = textFont(s)
  const maxW = Math.max(r.w, s.fontSize)
  const lines = []
  for (const l of raw) lines.push(...wrapLine(ctx, l, maxW))
  ctx.restore()
  return { x: r.x, y: r.y, w: r.w, h: r.h, lh, lines }
}

// 枠より文字が長くなったら、枠を下へ伸ばして中に収める（選んだときの枠と字がずれないように）
function fitTextBox(s) {
  if (!s || s.type !== 'text' || !s.box) return
  const t = textLayout(s)
  const need = t.lh * Math.max(1, t.lines.length)
  s.x1 = t.x; s.y1 = t.y
  s.x2 = t.x + Math.max(t.w, s.fontSize)
  s.y2 = t.y + Math.max(t.h, need)
}

function drawText(g, s) {
  const t = textLayout(s)
  const lines = t.lines
  g.font = textFont(s)
  g.textBaseline = 'top'
  g.lineJoin = 'round'
  g.miterLimit = 2
  const lh = s.fontSize * 1.28
  const halo = haloColor(s)
  const shadow = (s.deco || 'auto') === 'shadow' || s.deco === 'white-shadow'
  // 縁取りは文字の輪郭線の中央に乗る。太くするぶんは外へも内へも広がるが、
  // このあと文字を上から塗るので、文字自体は潰れずにまわりだけ埋まっていく
  const stroke = Math.max(2, s.fontSize * (s.halo || HALO_DEFAULT))
  // 影のぼかし幅とずれは canvas の変換（拡大表示）が効かないので、ここだけ自分で倍率を掛ける
  const sc = g.getTransform ? (g.getTransform().a || 1) : 1
  if (!s.box && (s.align || 'left') !== 'left') t.wmax = Math.max(0, ...lines.map((l) => g.measureText(l).width))
  for (let i = 0; i < lines.length; i++) {
    const y = t.y + i * lh
    const lx = lineX(g, s, t, lines[i])
    if (shadow) {
      g.save()
      g.shadowColor = 'rgba(0,0,0,.55)'
      g.shadowBlur = Math.max(2, s.fontSize * 0.18) * sc
      g.shadowOffsetX = Math.max(1, s.fontSize * 0.05) * sc
      g.shadowOffsetY = Math.max(1, s.fontSize * 0.08) * sc
      // 影を落とすためだけに一度描く。縁取りがあるならその形で落とすと輪郭がはっきりする
      if (halo) { g.strokeStyle = halo; g.lineWidth = stroke; g.strokeText(lines[i], lx, y) }
      else { g.fillStyle = s.color; g.fillText(lines[i], lx, y) }
      g.restore()
    }
    if (halo) {
      g.strokeStyle = halo
      g.lineWidth = stroke
      g.strokeText(lines[i], lx, y)
    }
    g.fillStyle = s.color
    g.fillText(lines[i], lx, y)
    // 下線は字と同じ色で、字の下端のすぐ下に引く
    if (s.underline && lines[i]) {
      const uw = g.measureText(lines[i]).width
      const th = Math.max(1, s.fontSize * 0.07)
      g.fillRect(lx, y + s.fontSize * 1.1, uw, th)
    }
  }
}

function textBounds(s) {
  if (s.box) {
    const t = textLayout(s)
    return { x: t.x, y: t.y, w: Math.max(t.w, 1), h: Math.max(t.h, t.lh * Math.max(1, t.lines.length)) }
  }
  const lines = String(s.text || '').split('\n')
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.font = textFont(s)
  let w = 0
  for (const l of lines) w = Math.max(w, ctx.measureText(l).width)
  ctx.restore()
  const lh = s.fontSize * 1.28
  return { x: s.x1, y: s.y1, w: Math.max(w, s.fontSize * 0.6), h: lh * Math.max(1, lines.length) }
}

// ---------------------------------------------------------------- 吹き出し
//
// 吹き出しは文字（type: 'text'）に bubble: true と、しっぽの先（tx, ty）を足したもの。
// x1..y2 は中の文字の範囲のまま（入力欄の位置・折り返しを文字と共通にするため）で、枠はその外へ余白ぶん広げて描く

// 白など明るい色を選んだときは、白い地に白い枠で消えるので、暗い地に白い字にする
function bubbleColors(s) {
  return luminance(s.color) > 0.85
    ? { line: s.color, fill: '#2a2a2a', ink: '#ffffff' }
    : { line: s.color, fill: '#ffffff', ink: '#1b1b1b' }
}

// 枠・しっぽの形。しっぽは三角で、付け根は「枠の内側で、先にいちばん近い所」に置く。
// 付け根が角の丸みにかからないよう内へ寄せておくと、どの向きに出しても枠の辺からまっすぐ生える
function bubbleGeom(s) {
  const t = textBounds(s)
  const px = Math.max(6, s.fontSize * 0.55)
  const py = Math.max(4, s.fontSize * 0.4)
  const body = { x: t.x - px, y: t.y - py, w: t.w + px * 2, h: t.h + py * 2 }
  const radius = Math.min(s.fontSize * 0.7, body.w / 2, body.h / 2)
  const bw = Math.max(2, s.fontSize * 0.08)
  const geo = { body, radius, bw, pad: { x: px, y: py }, tail: null }
  if (typeof s.tx !== 'number' || typeof s.ty !== 'number') return geo
  const tip = { x: s.tx, y: s.ty }
  // 先が枠の中にあるときは、しっぽを出さない
  if (tip.x > body.x && tip.x < body.x + body.w && tip.y > body.y && tip.y < body.y + body.h) return geo
  const hw = Math.min(s.fontSize * 0.5, body.w / 4, body.h / 3)
  const ix = Math.min(body.w / 2, hw + radius * 0.5 + bw)
  const iy = Math.min(body.h / 2, hw + radius * 0.5 + bw)
  const bc = {
    x: Math.max(body.x + ix, Math.min(body.x + body.w - ix, tip.x)),
    y: Math.max(body.y + iy, Math.min(body.y + body.h - iy, tip.y)),
  }
  const len = Math.hypot(tip.x - bc.x, tip.y - bc.y)
  if (len < 1) return geo
  const nx = -(tip.y - bc.y) / len
  const ny = (tip.x - bc.x) / len
  geo.tail = { tip, bc, hw, b1: { x: bc.x + nx * hw, y: bc.y + ny * hw }, b2: { x: bc.x - nx * hw, y: bc.y - ny * hw } }
  return geo
}

// 枠としっぽは別々の形のまま重ねる。先に両方を倍の太さでなぞってから両方を塗ると、
// 内側半分の線が塗りで隠れて、外側だけが1本につながった縁取りとして残る（付け根に線が入らない）
function drawBubble(g, s, withText) {
  const geo = bubbleGeom(s)
  const col = bubbleColors(s)
  const b = geo.body
  const body = () => { g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, geo.radius) }
  const tail = () => {
    const t = geo.tail
    g.beginPath(); g.moveTo(t.b1.x, t.b1.y); g.lineTo(t.tip.x, t.tip.y); g.lineTo(t.b2.x, t.b2.y); g.closePath()
  }
  g.lineJoin = 'round'
  g.lineWidth = geo.bw * 2
  g.strokeStyle = col.line
  body(); g.stroke()
  if (geo.tail) { tail(); g.stroke() }
  g.fillStyle = col.fill
  body(); g.fill()
  if (geo.tail) { tail(); g.fill() }
  if (withText) drawText(g, Object.assign({}, s, { color: col.ink, deco: 'none' }))
}

function bubbleBounds(s) {
  const geo = bubbleGeom(s)
  const t = geo.tail
  return t ? unionRect(geo.body, { x: t.tip.x, y: t.tip.y, w: 0, h: 0 }) : geo.body
}

function hitBubble(s, p) {
  const geo = bubbleGeom(s)
  const b = geo.body
  if (p.x >= b.x - 3 && p.x <= b.x + b.w + 3 && p.y >= b.y - 3 && p.y <= b.y + b.h + 3) return true
  const t = geo.tail
  return !!t && distToSegment(p, t.bc.x, t.bc.y, t.tip.x, t.tip.y) <= Math.max(6 / state.zoom, t.hw * 0.6)
}

// 置いたばかりの吹き出しのしっぽ。枠の左寄りから下へ出す。下に場所が無ければ上へ
function defaultTail(s) {
  const b = bubbleGeom(Object.assign({}, s, { tx: undefined, ty: undefined })).body
  const c = state.crop
  const gap = s.fontSize * 1.4
  s.tx = r1(b.x + Math.min(b.w * 0.3, s.fontSize * 2.5))
  s.ty = r1(b.y + b.h + gap <= c.y + c.h || b.y - gap < c.y ? b.y + b.h + gap : b.y - gap)
}

function unionRect(a, b) {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

function shapeBounds(s) {
  if (s.type === 'text') return s.bubble ? bubbleBounds(s) : textBounds(s)
  const r = norm(s)
  const pad = (s.type === 'line' || s.type === 'arrow') ? s.width : s.width / 2
  const b = { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 }
  // 拡大鏡は元の枠とのぞき窓の両方を囲む
  if (s.type === 'zoom') {
    const rr = s.r + Math.max(2, s.width) / 2
    return unionRect(b, { x: s.cx - rr, y: s.cy - rr, w: rr * 2, h: rr * 2 })
  }
  return b
}

// 実際に色が乗る範囲。文字はフチと影が字より外にはみ出すので、そのぶんを足す。
// スポットライトは切り抜き範囲の中しか塗らないので、画角を広げない（null）。
// ぼかしも切り抜き範囲の中にしか描かないので、範囲と重なる所だけ（重ならなければ null）
function paintBounds(s) {
  if (s.type === 'spot') return null
  const b = shapeBounds(s)
  if (s.type === 'blur') {
    const c = state.crop
    const x1 = Math.max(b.x, c.x), y1 = Math.max(b.y, c.y)
    const x2 = Math.min(b.x + b.w, c.x + c.w), y2 = Math.min(b.y + b.h, c.y + c.h)
    return x2 > x1 && y2 > y1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null
  }
  if (s.type === 'zoom') {
    const sh = zoomShadow(s)
    const rr = s.r + Math.max(2, s.width) / 2 + sh.blur + sh.dy
    return unionRect(b, { x: s.cx - rr, y: s.cy - rr, w: rr * 2, h: rr * 2 })
  }
  if (s.type !== 'text') return b
  // 吹き出しの縁は枠の外へ線の太さぶん出る（しっぽの先は丸めた角のぶんも少し）
  if (s.bubble) {
    const m = bubbleGeom(s).bw + 1
    return { x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 }
  }
  const halo =Math.max(2, s.fontSize * (s.halo || HALO_DEFAULT)) / 2
  const deco = s.deco || 'auto'
  const shadow = (deco === 'shadow' || deco === 'white-shadow') ? s.fontSize * 0.26 : 0
  const m = Math.max(halo, shadow)
  return { x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 }
}

// 表示と保存に使う範囲。切り抜いた範囲に、外へはみ出した書き込みのぶんを足して広げる。
// 足したところは塗らないので透明のまま（編集画面ではチェック柄が透けて見える）。
// ドラッグや文字入力の途中で伸び縮みすると画面が落ち着かないので、そのあいだは frozenView で固定する。
let frozenView = null

function view() {
  if (frozenView) return frozenView
  const c = padRect()
  let x1 = c.x, y1 = c.y, x2 = c.x + c.w, y2 = c.y + c.h
  for (const s of state.shapes) {
    const b = paintBounds(s)
    if (!b) continue
    if (b.x < x1) x1 = b.x
    if (b.y < y1) y1 = b.y
    if (b.x + b.w > x2) x2 = b.x + b.w
    if (b.y + b.h > y2) y2 = b.y + b.h
  }
  x1 = Math.floor(x1); y1 = Math.floor(y1)
  return { x: x1, y: y1, w: Math.max(1, Math.ceil(x2 - x1)), h: Math.max(1, Math.ceil(y2 - y1)) }
}

function freezeView() { frozenView = view() }
function unfreezeView() { frozenView = null }

// 切り抜き範囲に、手で足した余白を付けた四角。余白が無ければ切り抜き範囲そのもの
function padRect() {
  const c = state.crop
  const p = state.pad
  if (!p) return c
  return { x: c.x - p.l, y: c.y - p.t, w: c.w + p.l + p.r, h: c.h + p.t + p.b }
}

// 余白を検査する（履歴から来た値・ダイアログの値）。全部 0 なら余白なし
const PAD_COLORS = ['#ffffff', '#000000', 'transparent']
function cleanPad(p) {
  if (!p || typeof p !== 'object') return null
  const n = (v) => Math.max(0, Math.min(4000, Math.round(Number(v) || 0)))
  const out = { t: n(p.t), r: n(p.r), b: n(p.b), l: n(p.l), color: PAD_COLORS.includes(p.color) ? p.color : '#ffffff' }
  return out.t || out.r || out.b || out.l ? out : null
}

// 画角がはみ出しぶんで広がっているか（ステータスバーの表示に使う）。手で足した余白は「はみ出し」に数えない
function isWidened() {
  const v = view()
  const c = padRect()
  return v.w > c.w || v.h > c.h
}

function boxHandles(r) {
  return [
    { id: 'nw', x: r.x, y: r.y },
    { id: 'n', x: r.x + r.w / 2, y: r.y },
    { id: 'ne', x: r.x + r.w, y: r.y },
    { id: 'e', x: r.x + r.w, y: r.y + r.h / 2 },
    { id: 'se', x: r.x + r.w, y: r.y + r.h },
    { id: 's', x: r.x + r.w / 2, y: r.y + r.h },
    { id: 'sw', x: r.x, y: r.y + r.h },
    { id: 'w', x: r.x, y: r.y + r.h / 2 },
  ]
}

function handlesFor(s) {
  // 吹き出しは、しっぽの先と（枠のあるものは）枠の角。角は文字の範囲ではなく、見えている枠の角に出す
  if (s.type === 'text' && s.bubble) {
    const tail = typeof s.tx === 'number' ? [{ id: 'tail', x: s.tx, y: s.ty }] : []
    return s.box ? tail.concat(boxHandles(bubbleGeom(s).body)) : tail
  }
  // 枠のある文字は、枠の大きさ（＝折り返す幅）を四角と同じハンドルで変えられる
  if (s.type === 'text' && !s.box) return []
  if (s.type === 'line' || s.type === 'arrow') {
    return [{ id: 'p1', x: s.x1, y: s.y1 }, { id: 'p2', x: s.x2, y: s.y2 }]
  }
  const r = norm(s)
  // 鉛筆・蛍光ペンを真横（真縦）に引くと枠の高さ（幅）がほぼ 0 になり、8つのハンドルが線の上に重なる。
  // そのままだと線の真ん中が上下の辺のハンドルに当たって動かせないので、潰れた向きのハンドルは出さない
  if (s.type === 'pen' || s.type === 'marker') {
    const min = 28 / state.zoom
    const flatH = r.h < min
    const flatW = r.w < min
    if (flatH || flatW) {
      const hs = []
      if (!flatW) hs.push({ id: 'e', x: r.x + r.w, y: r.y + r.h / 2 }, { id: 'w', x: r.x, y: r.y + r.h / 2 })
      if (!flatH) hs.push({ id: 'n', x: r.x + r.w / 2, y: r.y }, { id: 's', x: r.x + r.w / 2, y: r.y + r.h })
      return hs
    }
  }
  // 拡大鏡は元の枠の8つに、のぞき窓の右下（大きさ＝倍率を変える所）を1つ足す
  const lens = s.type === 'zoom'
    ? [{ id: 'r', x: s.cx + s.r * Math.SQRT1_2, y: s.cy + s.r * Math.SQRT1_2 }]
    : []
  return lens.concat(boxHandles(r))
}

function drawHandles(g, s) {
  const z = state.zoom
  g.save()
  g.lineWidth = 1 / z
  // 拡大鏡は元の枠とのぞき窓を別々に囲む（両方を囲む大きな四角だと、どこが掴めるのか分からないため）
  const outline = () => {
    if (s.type !== 'zoom') {
      // 吹き出しは枠だけを囲む（しっぽの先には四角が出るので、先まで囲むとどこが掴めるのか分かりにくい）
      const b = s.type === 'text' && s.bubble ? bubbleGeom(s).body : shapeBounds(s)
      g.strokeRect(b.x - 2 / z, b.y - 2 / z, b.w + 4 / z, b.h + 4 / z)
      return
    }
    const f = norm(s)
    const pad = s.width / 2 + 2 / z
    g.strokeRect(f.x - pad, f.y - pad, f.w + pad * 2, f.h + pad * 2)
    g.beginPath()
    g.arc(s.cx, s.cy, s.r + Math.max(2, s.width) / 2 + 2 / z, 0, Math.PI * 2)
    g.stroke()
  }
  g.strokeStyle = 'rgba(0,0,0,.7)'
  outline()
  g.setLineDash([4 / z, 3 / z])
  g.strokeStyle = 'rgba(255,255,255,.95)'
  outline()
  g.setLineDash([])
  // 蛍光ペンを持っているあいだの蛍光ペンは掴めない（押すと次の線になる）ので、ハンドルの四角は出さない
  if (!grabbable(s)) { g.restore(); return }
  const hs = 4.5 / z
  for (const p of handlesFor(s)) {
    g.fillStyle = '#fff'
    g.strokeStyle = '#1b1b1b'
    g.fillRect(p.x - hs, p.y - hs, hs * 2, hs * 2)
    g.strokeRect(p.x - hs, p.y - hs, hs * 2, hs * 2)
  }
  g.restore()
}

// 文字の枠をドラッグで取っているあいだの薄い点線（Screenpresso と同じ見え方）
function drawTextBoxGuide(g, s) {
  const r = norm(s)
  const z = state.zoom
  g.save()
  g.lineWidth = 1 / z
  g.strokeStyle = 'rgba(0,0,0,.45)'
  g.strokeRect(r.x, r.y, r.w, r.h)
  g.setLineDash([3 / z, 3 / z])
  g.strokeStyle = 'rgba(255,255,255,.9)'
  g.strokeRect(r.x, r.y, r.w, r.h)
  g.restore()
}

// 省略する帯。絵の横幅いっぱいを赤く塗り、上下の境目に点線を引く（ここが抜けて、上下がつながる）
function drawCutOverlay(g, c) {
  const y1 = Math.min(c.y1, c.y2)
  const y2 = Math.max(c.y1, c.y2)
  const v = view()
  const z = state.zoom
  g.save()
  g.fillStyle = 'rgba(232,69,60,.28)'
  g.fillRect(v.x, y1, v.w, y2 - y1)
  g.lineWidth = 1.5 / z
  g.setLineDash([6 / z, 4 / z])
  g.strokeStyle = '#e8453c'
  g.beginPath()
  g.moveTo(v.x, y1); g.lineTo(v.x + v.w, y1)
  g.moveTo(v.x, y2); g.lineTo(v.x + v.w, y2)
  g.stroke()
  g.restore()
}

function drawCropOverlay(g, c) {
  const r = norm({ x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2 })
  const z = state.zoom
  g.save()
  g.fillStyle = 'rgba(0,0,0,.45)'
  // 選んだ範囲の外側だけを暗くする（2つの四角を evenodd で塗って内側に穴をあける）
  const v = view()
  g.beginPath()
  g.rect(v.x, v.y, v.w, v.h)
  g.rect(r.x, r.y, r.w, r.h)
  g.fill('evenodd')
  g.strokeStyle = '#fff'
  g.lineWidth = 1 / z
  g.strokeRect(r.x, r.y, r.w, r.h)
  g.restore()
}

// コピーする範囲。白黒の点線にして、明るい絵でも暗い絵でも見えるようにする
function drawRegionOverlay(g, c) {
  const r = norm(c)
  const z = state.zoom
  g.save()
  g.lineWidth = 1.5 / z
  g.strokeStyle = '#000'
  g.strokeRect(r.x, r.y, r.w, r.h)
  g.setLineDash([5 / z, 5 / z])
  g.strokeStyle = '#fff'
  g.strokeRect(r.x, r.y, r.w, r.h)
  g.restore()
}

// 下の段に回す図形（見た目がほかの図形より下になるもの）
const UNDER_TYPES = new Set(['marker', 'spot', 'zoom'])

// 絵と図形を描く。画面・コピー・保存・サムネイル・分割保存はすべてここを通す（1か所だけ重なり順が違う、を防ぐため）。
// 重ねる順は「絵 → ぼかし → 暗幕（スポットライト） → のぞき窓（拡大鏡） → 蛍光ペン → その他の図形」。
// 下の段に回す図形が無い絵は、これまでどおり置いた順に描く（ぼかしを後から置くと矢印の上にかかる、という今までの絵の見た目を変えないため）
// 絵は切り抜き範囲の中だけに描く。画角が広がっても、切り抜いて捨てた所は透明のまま（出てくると切り抜いた意味がない）
function paintScene(g, extra) {
  // 手で足した余白は、切り抜き範囲の外側だけを塗る（透明な絵の下まで塗ると、絵の見え方が変わるため）
  const p = state.pad
  if (p && p.color !== 'transparent') {
    const o = padRect()
    const c = state.crop
    g.save()
    g.beginPath()
    g.rect(o.x, o.y, o.w, o.h)
    g.rect(c.x, c.y, c.w, c.h)
    g.fillStyle = p.color
    g.fill('evenodd')
    g.restore()
  }
  if (state.img) {
    const c = state.crop
    g.save()
    g.beginPath()
    g.rect(c.x, c.y, c.w, c.h)
    g.clip()
    g.drawImage(state.img, 0, 0)
    g.restore()
  }
  const list = extra ? state.shapes.concat(extra) : state.shapes
  if (!list.some((s) => UNDER_TYPES.has(s.type))) {
    for (const s of list) drawShape(g, s, list)
    return
  }
  for (const s of list) if (s.type === 'blur') drawShape(g, s, list)
  paintSpots(g, list)
  for (const s of list) if (s.type === 'zoom') drawShape(g, s, list)
  for (const s of list) if (s.type === 'marker') drawShape(g, s, list)
  for (const s of list) if (s.type !== 'blur' && !UNDER_TYPES.has(s.type)) drawShape(g, s, list)
}

// スポットライトは枠線を描かないので、スポットライトの道具を持っているあいだは置いた範囲を点線で見せる
function drawSpotGuides(g) {
  for (const s of state.shapes) if (s.type === 'spot') drawTextBoxGuide(g, s)
}

function draw() {
  const dpr = window.devicePixelRatio || 1
  const v = view()
  const vw = Math.max(1, Math.round(v.w * state.zoom))
  const vh = Math.max(1, Math.round(v.h * state.zoom))
  cv.style.width = vw + 'px'
  cv.style.height = vh + 'px'
  const bw = Math.round(vw * dpr)
  const bh = Math.round(vh * dpr)
  if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh }

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, cv.width, cv.height)
  const k = state.zoom * dpr
  ctx.setTransform(k, 0, 0, k, -v.x * k, -v.y * k)
  ctx.imageSmoothingQuality = 'high'

  // 描いている最中の図形も同じ重なり順に入れる（離した瞬間に上下が入れ替わらないように）
  // 置いたばかりで入力中の吹き出しは、まだ shapes に入っていないので枠だけここで足す
  paintScene(ctx, pending && pending.type !== 'text' ? pending
    : editingShape && editingIsNew && editingShape.bubble ? editingShape : null)
  if (pending && pending.type === 'text') drawTextBoxGuide(ctx, pending)
  if (state.tool === 'spot') drawSpotGuides(ctx)
  const sel = byId(state.selectedId)
  if (sel && !pending && !pendingCrop && !pendingCut) drawHandles(ctx, sel)
  if (pendingCrop) drawCropOverlay(ctx, pendingCrop)
  if (pendingCut) drawCutOverlay(ctx, pendingCut)
  if (region) drawRegionOverlay(ctx, region)
  drawSnapGuides(ctx)
  drawBlurFlash(ctx, k)
  syncHand(false)
}

// 自動で置いたぼかしの場所を、しばらく黄色い枠で点滅させる（どこがぼかされたか分かるように）。
// 画面に描くだけで paintScene には入れない（保存・コピーの絵に枠が写らないように）
const BLUR_FLASH_MS = 3000
const BLUR_FLASH_PERIOD = 1000
let blurFlash = null   // { ids: Set, start }

function flashBlurs(ids) {
  if (!ids.length) return
  blurFlash = { ids: new Set(ids), start: performance.now() }
  let last = 0
  const tick = (now) => {
    if (!blurFlash) return
    if (now - blurFlash.start >= BLUR_FLASH_MS) { blurFlash = null; draw(); return }
    // 大きい絵は1回の描き直しが重いので、点滅は 1秒に25回ほどで足りる
    if (now - last >= 40) { last = now; draw() }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

function drawBlurFlash(g, k) {
  if (!blurFlash) return
  const t = performance.now() - blurFlash.start
  if (t >= BLUR_FLASH_MS) return
  // ゆっくり明るくなって暗くなるのを繰り返し、最後の 0.5 秒で消えていく
  const pulse = 0.5 - 0.5 * Math.cos((t / BLUR_FLASH_PERIOD) * Math.PI * 2)
  const fade = Math.min(1, (BLUR_FLASH_MS - t) / 500)
  const a = (0.35 + 0.65 * pulse) * fade
  const lw = 3 / k   // 拡大率に関係なく画面で 3px
  g.save()
  for (const s of state.shapes) {
    if (s.type !== 'blur' || !blurFlash.ids.has(s.id)) continue
    const r = norm(s)
    const p = lw * 2
    g.globalAlpha = a
    // 白い所でも見えるよう、黄色の外に細い暗い縁を付ける
    g.lineWidth = lw * 2
    g.strokeStyle = 'rgba(0,0,0,0.55)'
    g.strokeRect(r.x - p, r.y - p, r.w + p * 2, r.h + p * 2)
    g.lineWidth = lw
    g.strokeStyle = '#ffd400'
    g.strokeRect(r.x - p, r.y - p, r.w + p * 2, r.h + p * 2)
    g.globalAlpha = a * 0.18
    g.fillStyle = '#ffd400'
    g.fillRect(r.x - p, r.y - p, r.w + p * 2, r.h + p * 2)
  }
  g.restore()
}

// 保存・コピー用の素の絵（仕上げなし）。ツールの枠やハンドルは含めない
function exportCanvas() {
  const v = view()
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(v.w))
  c.height = Math.max(1, Math.round(v.h))
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.setTransform(1, 0, 0, 1, -v.x, -v.y)
  paintScene(g)
  return c
}

// 保存・コピーの出口はここ1つ（コピー・_書き込み.png・名前を付けて保存・履歴からの Ctrl+C）。
// 仕上げはここで包むだけで、元の絵にも図形のデータにも入れない
function exportPNG() {
  return finishedCanvas().toDataURL('image/png')
}

function finishedCanvas() {
  const c = exportCanvas()
  if (state.finish === 'none') return c
  const out = wrapFinish(c, state.finish)
  c.width = 1     // 包んだあとの素の絵は要らない（大きい絵のときのため）
  c.height = 1
  return out
}

// 仕上げの寸法。余白・角の丸み・影は絵の大きさに比例させる（小さい絵に大きな余白、を避けるため）。
// 影が余白からはみ出して切れないよう、ぼかしは余白の半分弱に収める
function finishLayout(w, h, style) {
  const pad = Math.round(Math.min(160, Math.max(28, Math.max(w, h) * (style === 'backdrop' ? 0.07 : 0.04))))
  return {
    pad,
    radius: Math.round(Math.min(18, Math.max(6, Math.min(w, h) * 0.02))),
    blur: Math.round(pad * 0.45),
    offY: Math.round(pad * 0.12),
  }
}

// 仕上げで包む。背景 → 影つきの角丸の札 → その札の形で切り抜いた絵、の順に描く。
// 絵に直接影を付けると、はみ出した文字で広がった透明な所が素通しになり、影が札でなく文字の形に落ちるため。
// 貼り先によっては透明が黒くなるので、影つき・背景つきは必ず不透明にする（影つきの背景は白）
function wrapFinish(src, style) {
  const w = src.width
  const h = src.height
  if (style === 'border') return withBorder(src)
  if (style === 'round') return withRoundCorners(src)
  const m = finishLayout(w, h, style)
  const c = document.createElement('canvas')
  c.width = w + m.pad * 2
  c.height = h + m.pad * 2
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  if (style === 'backdrop') {
    const gr = g.createLinearGradient(0, 0, c.width, c.height)
    gr.addColorStop(0, '#e6ecf5')
    gr.addColorStop(1, '#c2cde0')
    g.fillStyle = gr
  } else {
    g.fillStyle = '#ffffff'
  }
  g.fillRect(0, 0, c.width, c.height)
  const card = () => {
    g.beginPath()
    g.roundRect(m.pad, m.pad, w, h, m.radius)
  }
  g.save()
  g.shadowColor = style === 'backdrop' ? 'rgba(20,30,50,.34)' : 'rgba(0,0,0,.28)'
  g.shadowBlur = m.blur
  g.shadowOffsetY = m.offY
  g.fillStyle = '#ffffff'
  card()
  g.fill()
  g.restore()
  g.save()
  card()
  g.clip()
  g.drawImage(src, m.pad, m.pad)
  g.restore()
  return c
}

// 黒い縁取り。余白は付けず、絵の外周に線を足すだけ（白くない所に貼っても白い帯が出ないように）
const BORDER_PX = 2
function withBorder(src) {
  const c = document.createElement('canvas')
  c.width = src.width + BORDER_PX * 2
  c.height = src.height + BORDER_PX * 2
  const g = c.getContext('2d')
  g.fillStyle = '#000000'
  g.fillRect(0, 0, c.width, c.height)
  g.clearRect(BORDER_PX, BORDER_PX, src.width, src.height)
  g.drawImage(src, BORDER_PX, BORDER_PX)
  return c
}

// 角を丸める。余白も影も付けず、絵の四隅を丸く切り落として細い灰色の縁を引く（Screenpresso の「角の丸いふち」）。
// 切り落とした角は透明（白い所に貼ると白く、暗い所では暗く見えて、どちらでも角だけが浮かない）
function withRoundCorners(src) {
  const w = src.width
  const h = src.height
  const rad = Math.round(Math.min(24, Math.max(8, Math.min(w, h) * 0.03)))
  const line = Math.max(1, Math.round(Math.min(w, h) / 600))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  g.beginPath()
  g.roundRect(0, 0, w, h, rad)
  g.save()
  g.clip()
  g.drawImage(src, 0, 0)
  g.restore()
  g.beginPath()
  g.roundRect(line / 2, line / 2, w - line, h - line, rad - line / 2)
  g.strokeStyle = 'rgba(0,0,0,.28)'
  g.lineWidth = line
  g.stroke()
  return c
}

// 仕上げを付けたときの見え方。白いページに貼ったつもりで、書き出す絵そのものを窓いっぱいに出す
const finishPreview = document.getElementById('finishPreview')
function showFinishPreview() {
  commitText()
  const box = document.getElementById('finishPreviewBox')
  box.textContent = ''
  const c = finishedCanvas()
  box.appendChild(c)
  document.getElementById('finishPreviewCap').textContent = '仕上げ：' + FINISH_LABELS[state.finish]
    + '（' + c.width + ' × ' + c.height + ' px）・クリックか Esc で閉じる'
  finishPreview.hidden = false
}
function hideFinishPreview() {
  if (finishPreview.hidden) return false
  finishPreview.hidden = true
  document.getElementById('finishPreviewBox').textContent = ''
  return true
}
finishPreview.addEventListener('click', hideFinishPreview)

// 履歴一覧に出す小さい絵（書き込み後の見た目）
function exportThumb() {
  // 一覧の表示は最大 240px まで大きくできるので、その倍の大きさで作っておく
  const v = view()
  const k = Math.min(1, 264 / v.h, 700 / v.w)
  const w = Math.max(1, Math.round(v.w * k))
  const h = Math.max(1, Math.round(v.h * k))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.setTransform(k, 0, 0, k, -v.x * k, -v.y * k)
  paintScene(g)
  return c.toDataURL('image/png')
}

// ---------------------------------------------------------------- 分割して保存
//
// Google ドキュメントなどは、貼り付けた画像の「面積」に上限があり（2500万ピクセル²）、
// さらに長辺を基準に縮めるため、縦長すぎる絵は横方向まで巻き添えで潰れて文字が読めなくなる。
// 1枚ずつが「ふつうの縦横比」になるように切り分けると、そのまま貼れる。

const DOC_MAX_AREA = 24000000     // 1枚あたりの面積の目安（上限 2500万より少し内側）
const DOC_MAX_ASPECT = 1.2        // 1枚あたり「横 : 縦」がこれを超えないようにする

function isTallImage() {
  const v = view()
  return v.h > v.w * DOC_MAX_ASPECT * 1.25
}

function splitPieces() {
  const v = view()
  const W = Math.round(v.w)
  const H = Math.round(v.h)
  const limit = Math.max(200, Math.min(Math.round(W * DOC_MAX_ASPECT), Math.floor(DOC_MAX_AREA / Math.max(1, W))))
  const n = Math.max(2, Math.ceil(H / limit))
  const h = Math.ceil(H / n)
  const out = []
  for (let y = 0; y < H; y += h) out.push({ y, h: Math.min(h, H - y) })
  return out
}

function exportPiece(piece) {
  const v = view()
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(v.w))
  c.height = Math.max(1, Math.round(piece.h))
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.setTransform(1, 0, 0, 1, -v.x, -(v.y + piece.y))
  paintScene(g)
  const url = c.toDataURL('image/png')
  c.width = 1     // 大きい絵を何枚も作るので、使い終わったら手放す
  c.height = 1
  return url
}

// 分割保存には仕上げを付けない（1枚の札が途中で切れて、つないで貼ると継ぎ目に余白と影が挟まるため）
async function doSplitSave() {
  commitText()
  flushLibrary()
  const pieces = splitPieces()
  let group = null
  let last = null
  for (let i = 0; i < pieces.length; i++) {
    toast('分割して保存中… ' + (i + 1) + ' / ' + pieces.length)
    const r = await window.api.invoke('app:savePiece', {
      dataUrl: exportPiece(pieces[i]),
      index: i + 1,
      total: pieces.length,
      group,
    })
    if (!r || !r.ok) { toast('分割保存に失敗しました： ' + ((r && r.error) || '')); return }
    group = r.group
    last = r.path
  }
  toast(pieces.length + '枚に分けて保存しました' + (state.finish !== 'none' ? '（分割では仕上げは付けません）' : ''), last)
}

// ---------------------------------------------------------------- 履歴への自動保存
//
// 書き込んだ図形は「焼かずに」履歴へ送る。保存を押さなくても、あとから開き直して動かし直せる。

let syncTimer = null

function isCropped() {
  return state.crop.x !== 0 || state.crop.y !== 0
    || state.crop.w !== state.imgW || state.crop.h !== state.imgH
}

function scheduleLibrarySync() {
  if (!state.libraryId) return
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => flushLibrary(), 700)
}

// 図形は画像に焼かず、位置データだけを履歴へ送る。
// 元の絵は保存先フォルダに1個あるだけなので、次に開いたときもここから並べ直せる。
function flushLibrary() {
  if (!state.libraryId) return
  clearTimeout(syncTimer)
  try {
    window.api.send('library:updateShapes', {
      id: state.libraryId,
      shapes: state.shapes,
      crop: state.crop,
      scale: state.scale,
      cuts: state.cuts,
      pad: state.pad,
      thumbDataUrl: exportThumb(),
    })
  } catch (err) {
    console.error('履歴への保存に失敗:', err)
  }
}

// 今見えている絵が、撮った時のままかどうか。
// 違うときだけ「_書き込み.png」を別に出す（同じ絵を2個作らないため）
function isEdited() {
  return state.shapes.length > 0 || isCropped() || state.scale !== 1 || state.cuts.length > 0 || !!state.pad
}

// 書き出す絵が元の絵と違うか。仕上げだけでも違う絵になるので、原本を動かさず「_書き込み.png」を別に出す
function needsExport() {
  return isEdited() || state.finish !== 'none'
}

// ---------------------------------------------------------------- 絵の大きさを変える
//
// 今の絵は「撮ったときの絵（state.orig）× state.scale」。変えるたびに撮ったときの絵から作り直すので、
// 50% → 75% → 100% と何度変えても劣化が積み重ならない。縮め方は resample.js（Lanczos）。
// canvas の drawImage で縮めると文字がにじむので使わない。
// 図形・切り抜きは今の大きさの座標で持ち、大きさを変えたら同じ倍率を掛け直す（書き込みは描き直すのでにじまない）

const SCALE_MIN = 0.02
const SCALE_MAX = 8
const SCALED_MAX_SIDE = 16384          // canvas が作れる大きさの手前
const SCALED_MAX_AREA = 100000000
let origPixels = null                  // 撮ったときの絵の画素（何度も読むので1回だけ取る）
const scaledCache = new Map()          // 元に戻す・やり直すで行き来したとき作り直さないよう、少しだけ覚える

function validScale(s) { return Number.isFinite(s) && s >= SCALE_MIN && s <= SCALE_MAX }

function scaledSize(s) {
  return {
    w: Math.max(1, Math.round(state.orig.naturalWidth * s)),
    h: Math.max(1, Math.round(state.orig.naturalHeight * s)),
  }
}

function scaledImage(s) {
  if (s === 1) return state.orig
  if (scaledCache.has(s)) return scaledCache.get(s)
  const W = state.orig.naturalWidth
  const H = state.orig.naturalHeight
  if (!origPixels) {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    const g = c.getContext('2d')
    g.drawImage(state.orig, 0, 0)
    origPixels = g.getImageData(0, 0, W, H).data
  }
  const z = scaledSize(s)
  const px = window.Resample.resample(origPixels, W, H, s, z.w, z.h)
  const c = document.createElement('canvas')
  c.width = z.w
  c.height = z.h
  c.getContext('2d').putImageData(new ImageData(px, z.w, z.h), 0, 0)
  if (scaledCache.size >= 3) scaledCache.delete(scaledCache.keys().next().value)
  scaledCache.set(s, c)
  return c
}

// 絵だけを差し替える（図形は動かさない）。元に戻す・開き直しでは図形がすでにその大きさ・その省略の座標なのでこちら
function useImage(s, cuts) {
  const base = scaledImage(s)
  state.scale = s
  state.cuts = cuts || []
  const z = scaledSize(s)
  state.img = state.cuts.length ? cutImage(base, state.cuts, s, z) : base
  state.imgW = z.w
  state.imgH = state.cuts.length ? state.img.height : z.h
}

// 掛け直すたびに 600.0000000000001 のような端数がたまるので、見た目に出ない桁で丸める
function r6(v) { return Math.round(v * 1e6) / 1e6 }

// 図形の縦の位置を持つ項目。省略で詰めるとき・大きさを変えるときに、横の位置とは別の換算を通す
const Y_KEYS = ['y1', 'y2', 'cy', 'ty']

// mapY は縦の位置の換算（省略があると、縦は帯の抜け具合で倍率どおりにならないため）。無ければ横と同じ k 倍
function scaleShape(s, k, mapY) {
  for (const key of ['x1', 'x2', 'cx', 'r', 'tx', 'width', 'fontSize', 'radius']) {
    if (typeof s[key] === 'number') s[key] = r6(s[key] * k)
  }
  const fy = mapY || ((v) => v * k)
  for (const key of Y_KEYS) if (typeof s[key] === 'number') s[key] = r6(fy(s[key]))
  if (s.points) for (const p of s.points) { p.x = r6(p.x * k); p.y = r6(fy(p.y)) }
}

// ---------------------------------------------------------------- 省略（横の帯を抜いて、ギザギザでつなぐ）
//
// 抜いた帯は撮ったときの絵の座標で state.cuts に持ち（重ならないよう上から順にまとめる）、
// 今の絵は「撮ったときの絵 → 大きさ → 帯を抜いてつなぎ目を描く」で毎回作り直す。原本のファイルには触れない。
// 図形・切り抜きは大きさのときと同じく今の絵の座標で持ち、帯を抜いたらその下を詰める

// つなぎ目の寸法（今の絵の px）。大きさに比例させる（大きさを変えたとき、図形と同じ割合で伸び縮みさせるため）
function seamDims(s) {
  const amp = Math.max(2, Math.round(5 * s))     // ギザギザの山の高さ
  const mid = Math.max(2, Math.round(6 * s))     // 上下の切れ端のあいだに空ける白
  return { amp, gap: amp * 2 + mid, period: Math.max(6, Math.round(14 * s)), line: Math.max(1, s) }
}

// 帯を抜いたあとの並び。segs は残る部分（大きさを変えた絵の y で sy1..sy2、今の絵では cy から）。
// 2つ目からは前につなぎ目（gap）が入る。いちばん上・下を抜いたときはつなぎ目を作らない（切り抜きと同じ）
function cutLayout(cuts, s, H) {
  const d = seamDims(s)
  const keep = []
  let y = 0
  for (const c of cuts) {
    const a = Math.max(0, Math.min(H, Math.round(c.y1 * s)))
    const b = Math.max(0, Math.min(H, Math.round(c.y2 * s)))
    if (a > y) keep.push([y, a])
    y = Math.max(y, b)
  }
  if (y < H) keep.push([y, H])
  let cy = 0
  const segs = keep.map(([sy1, sy2], i) => {
    if (i) cy += d.gap
    const g = { sy1, sy2, cy }
    cy += sy2 - sy1
    return g
  })
  return { s, segs, h: cy, d }
}

function cutNow() { return cutLayout(state.cuts, state.scale, scaledSize(state.scale).h) }

// 撮ったときの y → 今の y。抜いた帯の中は、つなぎ目の真ん中に寄せる。絵の外（はみ出した図形）はそのまま延ばす
function origToCur(L, y) {
  const sy = y * L.s
  const g = L.segs
  if (!g.length) return 0
  if (sy <= g[0].sy1) return g[0].cy + (sy - g[0].sy1)
  for (let i = 0; i < g.length; i++) {
    if (sy <= g[i].sy2) return g[i].cy + (sy - g[i].sy1)
    if (i + 1 < g.length && sy < g[i + 1].sy1) return g[i + 1].cy - L.d.gap / 2
  }
  const e = g[g.length - 1]
  return e.cy + (sy - e.sy1)
}

// 今の y → 撮ったときの y。つなぎ目の上は、抜いた帯の上端（end のときは下端）に当てる
function curToOrig(L, y, end) {
  const g = L.segs
  if (!g.length) return y / L.s
  if (y <= g[0].cy) return (g[0].sy1 + y - g[0].cy) / L.s
  for (let i = 0; i < g.length; i++) {
    const bottom = g[i].cy + g[i].sy2 - g[i].sy1
    if (y <= bottom) return (g[i].sy1 + y - g[i].cy) / L.s
    if (i + 1 < g.length && y < g[i + 1].cy) return (end ? g[i + 1].sy1 : g[i].sy2) / L.s
  }
  const e = g[g.length - 1]
  return (e.sy1 + y - e.cy) / L.s
}

// 撮ったときの座標の四角（自動ぼかし・違いの赤枠）を今の座標へ。帯の中に丸ごと入るものは高さ 0 になる
function origRectToCur(b) {
  const L = cutNow()
  const y1 = origToCur(L, b.y)
  const y2 = origToCur(L, b.y + b.h)
  return { x: b.x * state.scale, y: y1, w: b.w * state.scale, h: y2 - y1 }
}

// 履歴から来た帯を検査する。壊れた値で絵が作れなくなるより、省略なしで開くほうがよい
function cleanCuts(list) {
  if (!Array.isArray(list)) return []
  return mergeCuts(list.filter((c) => c && Number.isFinite(c.y1) && Number.isFinite(c.y2) && c.y2 > c.y1 && c.y2 > 0))
}

const cutCache = new Map()

// 帯を抜いてつないだ絵。つなぎ目は白い隙間で、上下の切れ端の縁をギザギザに破いたように描く。
// 破れた縁の山は、抜いて捨てる側の絵から取る（残した絵の端を山で隠さないため）
function cutImage(src, cuts, s, z) {
  const key = s + ':' + JSON.stringify(cuts)
  if (cutCache.has(key)) return cutCache.get(key)
  const W = z.w
  const H = z.h
  const L = cutLayout(cuts, s, H)
  const d = L.d
  const c = document.createElement('canvas')
  c.width = W
  c.height = Math.max(1, L.h)
  const g = c.getContext('2d')
  // 三角の波。dir=1 で下へ、-1 で上へ山が出る
  const zig = (y0, dir) => {
    const pts = []
    for (let x = 0, i = 0; x < W + d.period / 2; x += d.period / 2, i++) pts.push([Math.min(x, W), y0 + (i % 2 ? dir * d.amp : 0)])
    return pts
  }
  L.segs.forEach((sg, i) => {
    g.drawImage(src, 0, sg.sy1, W, sg.sy2 - sg.sy1, 0, sg.cy, W, sg.sy2 - sg.sy1)
    if (!i) return
    const up = L.segs[i - 1]
    const top = up.cy + up.sy2 - up.sy1     // つなぎ目の上端
    const bot = sg.cy                       // つなぎ目の下端
    g.fillStyle = '#ffffff'
    g.fillRect(0, top, W, bot - top)
    const a = zig(top, 1)
    const b = zig(bot, -1)
    // 縁から山の先までを、捨てる側の絵で埋める
    const tear = (pts, edge, srcY, dstY) => {
      g.save()
      g.beginPath()
      g.moveTo(0, edge)
      for (const p of pts) g.lineTo(p[0], p[1])
      g.lineTo(W, edge)
      g.closePath()
      g.clip()
      const sy = Math.max(0, Math.min(H - d.amp, srcY))
      g.drawImage(src, 0, sy, W, d.amp, 0, dstY, W, d.amp)
      g.restore()
    }
    tear(a, top, up.sy2, top)
    tear(b, bot, sg.sy1 - d.amp, bot - d.amp)
    g.strokeStyle = 'rgba(0,0,0,.35)'
    g.lineWidth = d.line
    g.lineJoin = 'miter'
    for (const pts of [a, b]) {
      g.beginPath()
      pts.forEach((p, j) => (j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
      g.stroke()
    }
  })
  if (cutCache.size >= 3) cutCache.delete(cutCache.keys().next().value)
  cutCache.set(key, c)
  return c
}

// 重なる・接する帯をまとめる
function mergeCuts(list) {
  const out = []
  for (const c of list.slice().sort((p, q) => p.y1 - q.y1)) {
    const last = out[out.length - 1]
    if (last && c.y1 <= last.y2 + 1e-6) last.y2 = Math.max(last.y2, c.y2)
    else out.push({ y1: c.y1, y2: c.y2 })
  }
  return out
}

// 今の絵の a..b（縦）を抜く。1回の変更なので Ctrl+Z で戻せる。
// 帯の中に丸ごと入っている図形は消し、それ以外は縦の位置を新しい並びへ換算する（帯をまたぐ枠は縮む）
function applyCut(a, b) {
  a = Math.max(0, Math.round(a))
  b = Math.min(state.imgH, Math.round(b))
  if (b - a < 4) return
  const L0 = cutNow()
  const cuts = mergeCuts(state.cuts.concat([{ y1: r6(curToOrig(L0, a, false)), y2: r6(curToOrig(L0, b, true)) }]))
  const L1 = cutLayout(cuts, state.scale, scaledSize(state.scale).h)
  if (L1.h < 8) { toast('絵がほとんど無くなるので省略できません'); return }
  commitText()
  const before = beginChange()
  const full = !isCropped()
  const c = state.crop
  const fy = (y) => origToCur(L1, curToOrig(L0, y, false))
  state.shapes = state.shapes.filter((sh) => {
    const r = (sh.type === 'spot' || sh.type === 'blur') ? norm(sh) : shapeBounds(sh)
    return !(r.y >= a && r.y + r.h <= b)
  })
  for (const sh of state.shapes) {
    // 番号は丸のまま（中心だけ動かす）。上下を別々に詰めると、帯をまたいだときに潰れるため
    if (sh.type === 'step') {
      const cy = (sh.y1 + sh.y2) / 2
      const n = fy(cy) - cy
      sh.y1 += n; sh.y2 += n
      continue
    }
    scaleShape(sh, 1, fy)
    fitTextBox(sh)
  }
  if (!byId(state.selectedId)) state.selectedId = null
  useImage(state.scale, cuts)
  if (full) {
    state.crop = { x: 0, y: 0, w: state.imgW, h: state.imgH }
  } else {
    const y1 = Math.max(0, Math.round(fy(c.y)))
    const y2 = Math.min(state.imgH, Math.round(fy(c.y + c.h)))
    state.crop = { x: c.x, y: y1, w: c.w, h: Math.max(1, y2 - y1) }
  }
  // 倍率とスクロール位置はそのまま（全体に合わせ直すと、絵が短くなったぶん拡大されて見ていた所がずれる）
  state.fit = false
  const top = wrap.scrollTop
  commitChange(before)
  layout()
  draw()
  wrap.scrollTop = top
  // 抜けたことは絵で分かるので、お知らせは出さない（下の真ん中に出るお知らせが、続けて帯を選ぶドラッグを横取りするため）
}

// 絵・図形・切り抜きをまとめて s 倍（撮ったとき基準）にする。1回の変更なので Ctrl+Z で戻せる
function resizeTo(s) {
  if (!state.orig || s === state.scale) return
  commitText()
  const before = beginChange()
  const k = s / state.scale
  const c = state.crop
  const full = !isCropped()
  // 省略があると、つなぎ目の高さの丸めで縦は k 倍ちょうどにならないので、撮ったときの座標を通して換算する
  const L0 = cutNow()
  const L1 = cutLayout(state.cuts, s, scaledSize(s).h)
  const fy = state.cuts.length ? (y) => origToCur(L1, curToOrig(L0, y, false)) : null
  useImage(s, state.cuts)
  for (const sh of state.shapes) { scaleShape(sh, k, fy); fitTextBox(sh) }
  if (state.pad) {
    const p = state.pad
    state.pad = cleanPad({ t: p.t * k, r: p.r * k, b: p.b * k, l: p.l * k, color: p.color })
  }
  if (full) {
    state.crop = { x: 0, y: 0, w: state.imgW, h: state.imgH }
  } else {
    // 切り抜き範囲は整数に丸める（半端だと縁が半透明の 1px になる）。はみ出したら内へ寄せる
    const cy1 = fy ? fy(c.y) : c.y * k
    const cy2 = fy ? fy(c.y + c.h) : (c.y + c.h) * k
    const w = Math.max(1, Math.min(state.imgW, Math.round(c.w * k)))
    const h = Math.max(1, Math.min(state.imgH, Math.round(cy2 - cy1)))
    state.crop = {
      x: Math.max(0, Math.min(state.imgW - w, Math.round(c.x * k))),
      y: Math.max(0, Math.min(state.imgH - h, Math.round(cy1))),
      w, h,
    }
  }
  commitChange(before)
  layout()
  draw()
  updateUi()
}

function pctText(s) { return (Math.round(s * 1000) / 10) + '%' }

// ---- 大きさを変えるダイアログ
// ％は撮ったときの大きさに対する割合（何度押しても同じ大きさになる）。幅・高さは出来上がりの大きさ。
// 縦横の比はいつも保つ（崩すと文字がゆがむだけなので、比を崩す指定は置かない）

const rzDlg = document.getElementById('resizeDlg')
const rzEls = {
  pct: document.getElementById('rzPct'),
  width: document.getElementById('rzWidth'),
  height: document.getElementById('rzHeight'),
}
let rzMode = 'pct'
let rzLast = null      // 前回 OK したときの値（editor:init で本体から届く）

function rzView() {
  const v = view()
  return { w: Math.round(v.w), h: Math.round(v.h) }
}

// 撮ったときの大きさでの出来上がり範囲。切り抜きもはみ出しも無ければ元の絵の大きさそのもの。
// 今の大きさ（四捨五入ずみ）から逆算すると倍率が 2 から 1.997 のようにずれ、整数倍の拡大にならないため
function rzBase() {
  if (!isCropped() && !isWidened() && !state.cuts.length && !state.pad) return { w: state.orig.naturalWidth, h: state.orig.naturalHeight }
  const v = view()
  return { w: v.w / state.scale, h: v.h / state.scale }
}

// 入力から「撮ったとき基準の倍率」と出来上がりの大きさを出す
function rzTarget(mode) {
  const b = rzBase()
  const n = Number(rzEls[mode].value)
  let s = NaN
  if (mode === 'pct') s = n / 100
  else if (mode === 'width') s = n / b.w
  else s = n / b.h
  if (!(n > 0) || !Number.isFinite(s)) return { err: '数字を入れてください' }
  const out = { s, w: Math.max(1, Math.round(b.w * s)), h: Math.max(1, Math.round(b.h * s)) }
  if (s < SCALE_MIN) return Object.assign(out, { err: '小さすぎます' })
  const z = scaledSize(s)
  if (s > SCALE_MAX || z.w > SCALED_MAX_SIDE || z.h > SCALED_MAX_SIDE || z.w * z.h > SCALED_MAX_AREA) {
    return Object.assign(out, { err: '大きすぎます（1辺 ' + SCALED_MAX_SIDE + 'px まで）' })
  }
  return out
}

function rzRefresh() {
  for (const m of Object.keys(rzEls)) {
    rzDlg.querySelector('input[name="rzMode"][value="' + m + '"]').checked = m === rzMode
  }
  const p = rzTarget('pct')
  const w = rzTarget('width')
  const h = rzTarget('height')
  document.getElementById('rzPctOut').textContent = p.err ? '' : '→ ' + p.w + ' × ' + p.h + ' px'
  document.getElementById('rzWidthOut').textContent = w.err ? 'px' : 'px × ' + w.h
  document.getElementById('rzHeightOut').textContent = h.err ? 'px' : 'px（幅 ' + h.w + '）'
  const t = rzTarget(rzMode)
  const ok = !t.err
  document.getElementById('rzOk').disabled = !ok
  const res = document.getElementById('rzResult')
  res.textContent = ok ? t.w + ' × ' + t.h + ' px（撮ったときの ' + pctText(t.s) + '）' : t.err
  res.classList.toggle('err', !ok)
  let hint = ''
  if (ok) {
    const whole = Math.abs(t.s - Math.round(t.s)) < 1e-9
    if (Math.abs(t.s - 1) < 1e-9) hint = '撮ったときの大きさそのままです。'
    else if (t.s > 1 && whole) hint = '整数倍の拡大なので、点をそのまま大きくします（にじみません）。'
    else if (t.s > 1) hint = '半端な倍率の拡大は少しにじみます。200%・300% のような整数倍にすると、にじまずくっきり拡大できます。'
    else hint = '文字がにじみにくい方式（Lanczos）で縮めます。元の字が小さい画面は、縮めたぶん字も小さくなって読みにくくなります。'
  }
  document.getElementById('rzHint').textContent = hint
}

function openResize() {
  if (!state.orig) return
  commitText()
  hideFinishPreview()
  const v = rzView()
  const b = rzBase()
  const base = { w: Math.round(b.w), h: Math.round(b.h) }
  document.getElementById('rzNow').textContent = v.w + ' × ' + v.h + ' px'
    + (state.scale !== 1 ? '（撮ったとき ' + base.w + ' × ' + base.h + ' px の ' + pctText(state.scale) + '）' : '')
  const last = rzLast || {}
  rzMode = ['pct', 'width', 'height'].includes(last.mode) ? last.mode : 'pct'
  rzEls.pct.value = String(last.pct > 0 ? last.pct : 50)
  rzEls.width.value = String(last.width > 0 ? last.width : v.w)
  rzEls.height.value = String(last.height > 0 ? last.height : v.h)
  document.getElementById('rzReset').disabled = state.scale === 1
  fillPadInputs()
  rzDlg.hidden = false
  rzRefresh()
  rzEls[rzMode].focus()
  rzEls[rzMode].select()
}

function closeResize() {
  if (rzDlg.hidden) return false
  rzDlg.hidden = true
  return true
}

function rzApply() {
  const t = rzTarget(rzMode)
  if (t.err) return
  rzLast = {
    mode: rzMode,
    pct: Number(rzEls.pct.value) || 50,
    width: Math.round(Number(rzEls.width.value)) || 0,
    height: Math.round(Number(rzEls.height.value)) || 0,
  }
  window.api.send('app:setDefaults', { resize: rzLast })
  closeResize()
  resizeTo(t.s)
  const v = rzView()
  toast('サイズを ' + v.w + ' × ' + v.h + ' px にしました（Ctrl+Z で戻せます）')
}

for (const m of Object.keys(rzEls)) {
  rzEls[m].addEventListener('input', () => { rzMode = m; rzRefresh() })
  rzEls[m].addEventListener('focus', () => { if (rzMode !== m) { rzMode = m; rzRefresh() } })
}
rzDlg.querySelectorAll('input[name="rzMode"]').forEach((r) => {
  r.addEventListener('change', () => { rzMode = r.value; rzRefresh(); rzEls[rzMode].focus(); rzEls[rzMode].select() })
})
rzDlg.querySelectorAll('.rzChip').forEach((b) => {
  b.addEventListener('click', () => { rzEls.pct.value = b.dataset.pct; rzMode = 'pct'; rzRefresh() })
})
document.getElementById('rzOk').addEventListener('click', rzApply)
document.getElementById('rzCancel').addEventListener('click', closeResize)
document.getElementById('rzReset').addEventListener('click', () => {
  closeResize()
  resizeTo(1)
  toast('撮ったときの大きさに戻しました（Ctrl+Z で戻せます）')
})
// 暗い所（ダイアログの外）を押したら閉じる
rzDlg.addEventListener('mousedown', (e) => { if (e.target === rzDlg) closeResize() })

// ---- 余白（同じダイアログの下半分）。余白は今の絵の px で持ち、大きさを変えると一緒に伸び縮みする
const padEls = { t: document.getElementById('padT'), r: document.getElementById('padR'), b: document.getElementById('padB'), l: document.getElementById('padL') }
const padColorEl = document.getElementById('padColor')
let padLast = null   // 前回付けた余白（editor:init で本体から届く）。次に開いたとき最初に入れるだけ

function fillPadInputs() {
  const p = state.pad || padLast || { t: 0, r: 0, b: 0, l: 0, color: '#ffffff' }
  for (const k of Object.keys(padEls)) padEls[k].value = String(Math.round(p[k] || 0))
  padColorEl.value = PAD_COLORS.includes(p.color) ? p.color : '#ffffff'
  document.getElementById('padClear').disabled = !state.pad
}

function applyPad(pad) {
  commitText()
  const before = beginChange()
  state.pad = pad
  commitChange(before)
  closeResize()
  layout()
  draw()
  updateUi()
}

document.getElementById('padApply').addEventListener('click', () => {
  const p = cleanPad({ t: padEls.t.value, r: padEls.r.value, b: padEls.b.value, l: padEls.l.value, color: padColorEl.value })
  if (!p) { toast('余白の幅を入れてください（px）'); return }
  padLast = p
  window.api.send('app:setDefaults', { pad: p })
  applyPad(p)
  toast('まわりに余白を足しました（Ctrl+Z で戻せます）')
})
document.getElementById('padClear').addEventListener('click', () => {
  applyPad(null)
  toast('余白を外しました（Ctrl+Z で戻せます）')
})
document.getElementById('padSame').addEventListener('click', () => {
  for (const k of ['r', 'b', 'l']) padEls[k].value = padEls.t.value
})

// ---------------------------------------------------------------- 表示倍率

function layout() {
  if (state.fit) {
    // 集中モードは余白を取らない（窓いっぱいに絵を出すため）
    const pad = state.focus ? 0 : 40
    const availW = wrap.clientWidth - pad
    const availH = wrap.clientHeight - pad
    const v = view()
    const z = Math.min(availW / v.w, availH / v.h)
    // ふつうは等倍まで。集中モードだけは、窓の大きさの丸め誤差ぶん（数%）まで伸ばして隙間をなくす
    const max = state.focus ? 1.02 : 1
    state.zoom = (isFinite(z) && z > 0) ? Math.min(max, z) : 1
  }
  updateUi()
}

function setZoom(z, fit) {
  state.fit = !!fit
  state.zoom = Math.max(0.05, Math.min(8, z))
  cancelText()
  layout()
  draw()
  syncHand(true)
}

// ---------------------------------------------------------------- つかんで動かす

// 絵が窓からはみ出して（スクロールバーが出て）いるか
function canPan() {
  return wrap.scrollWidth > wrap.clientWidth + 1 || wrap.scrollHeight > wrap.clientHeight + 1
}

// 「つかむ」は、はみ出しているときだけ押せる。
// 倍率を変えてはみ出したら自動で持ち替え、収まったら元の道具に戻す。
// 描いている途中に画角が広がっても持ち替えないよう、自動の持ち替えは倍率・窓の大きさが変わったときだけ
const handBtn = document.querySelector('.tool[data-tool="hand"]')
let handBackTool = 'rect'
function syncHand(zoomed) {
  const ok = canPan()
  handBtn.disabled = !ok
  if (!ok && state.tool === 'hand') setTool(handBackTool)
  else if (ok && zoomed && state.tool !== 'hand') setTool('hand')
}

let pan = null
// 絵の上でも余白でも掴めるよう、窓（wrap）側で先に受けて、道具の処理（cv 側）へは渡さない
wrap.addEventListener('pointerdown', (e) => {
  if (state.tool !== 'hand' || e.button !== 0) return
  // スクロールバーの上を押したときは、ふつうにスクロールバーを動かす
  const r = wrap.getBoundingClientRect()
  if (e.clientX - r.left - wrap.clientLeft >= wrap.clientWidth) return
  if (e.clientY - r.top - wrap.clientTop >= wrap.clientHeight) return
  e.preventDefault()
  e.stopPropagation()
  if (editingShape) commitText()
  pan = { x: e.clientX, y: e.clientY, sl: wrap.scrollLeft, st: wrap.scrollTop }
  try { wrap.setPointerCapture(e.pointerId) } catch (_) {}
  wrap.classList.add('panning')
}, true)
wrap.addEventListener('pointermove', (e) => {
  if (!pan) return
  wrap.scrollLeft = pan.sl - (e.clientX - pan.x)
  wrap.scrollTop = pan.st - (e.clientY - pan.y)
})
function endPan() {
  pan = null
  wrap.classList.remove('panning')
}
wrap.addEventListener('pointerup', endPan)
wrap.addEventListener('pointercancel', endPan)

function zoomStep(dir) {
  const cur = state.zoom
  if (dir > 0) {
    for (const z of ZOOM_STEPS) if (z > cur + 0.001) return setZoom(z, false)
    return setZoom(8, false)
  }
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < cur - 0.001) return setZoom(ZOOM_STEPS[i], false)
  return setZoom(0.05, false)
}

// ---------------------------------------------------------------- 集中モード

// 枠も道具も出さず絵だけにする。どこかのページに貼ったときの見え方を確かめるためのもの。
// 窓の枠は開いたあとから外せないので、本体側に同じ中身の窓を作り直してもらう
function toggleFocus() {
  if (!state.dataUrl) return
  cancelText()
  flushLibrary()
  const v = view()
  window.api.send('editor:focus', {
    on: !state.focus,
    dataUrl: state.dataUrl,
    viewW: Math.round(v.w),
    viewH: Math.round(v.h),
    // 履歴に書いていない今の状態も一緒に渡す（作り直しで消えないように）
    carry: {
      shapes: state.shapes,
      crop: state.crop,
      scale: state.scale,
      cuts: state.cuts,
      pad: state.pad,
      lineDash: state.lineDash,
      rectRadius: state.rectRadius,
      zoomK: state.zoomK,
      // 集中モードははみ出さない（つかめない）ので、つかむ前の道具を渡す
      tool: state.tool === 'hand' ? handBackTool : state.tool,
      color: state.color,
      markerColor: state.markerColor,
      lineWidth: state.lineWidth,
      markerWidth: state.markerWidth,
      fontSize: state.fontSize,
      deco: state.deco,
      halo: state.halo,
      finish: state.finish,
      savedPath: state.savedPath,
      copied: state.copied,
      // 自動ぼかしの読み取り中なら、作り直した窓でやり直す（今の窓の結果は窓ごと捨てられるため）
      findPrivate: privScanning,
      privNotice: privNoticeEl.hidden ? '' : privNoticeMsg.textContent,
    },
  })
}

let lastAspect = 0

// 切り抜くと絵の比が変わるので、窓の形も追わせる。
// 描いている最中（画角を止めているあいだ）は送らない。窓が伸び縮みして描きにくくなるため
function syncAspect() {
  if (!state.focus || frozenView) return
  const v = view()
  const a = v.w / v.h
  if (!isFinite(a) || a <= 0 || Math.abs(a - lastAspect) < 0.002) return
  lastAspect = a
  window.api.send('editor:aspect', { w: Math.round(v.w), h: Math.round(v.h) })
}

// ---------------------------------------------------------------- 当たり判定

function toImg(e) {
  const r = cv.getBoundingClientRect()
  const v = view()
  return {
    x: v.x + (e.clientX - r.left) / state.zoom,
    y: v.y + (e.clientY - r.top) / state.zoom,
  }
}

function distToSegment(p, x1, y1, x2, y2) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(p.x - x1, p.y - y1)
  let t = ((p.x - x1) * dx + (p.y - y1) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy))
}

function hitShape(s, p) {
  // スポットライトは枠線が無いので、太さは当たりの幅に使わない（明るい所と暗い所の境目の近くだけ）
  const tol = s.type === 'spot' ? 7 / state.zoom : Math.max(6 / state.zoom, s.width)
  if (s.type === 'zoom') return !!zoomPart(s, p, tol)
  if (s.type === 'line' || s.type === 'arrow') {
    return distToSegment(p, s.x1, s.y1, s.x2, s.y2) <= tol
  }
  if (s.type === 'ellipse') return nearEllipse(s, p, tol)
  if (s.type === 'pen' || s.type === 'marker') {
    // 蛍光ペンは太いので、見えている線の幅（半分）までを当たりにする
    const t = s.type === 'marker' ? Math.max(6 / state.zoom, s.width / 2) : tol
    const pts = s.points || []
    if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= t
    for (let i = 1; i < pts.length; i++) {
      if (distToSegment(p, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= t) return true
    }
    return false
  }
  if (s.type === 'text') {
    if (s.bubble) return hitBubble(s, p)
    const b = textBounds(s)
    return p.x >= b.x - 3 && p.x <= b.x + b.w + 3 && p.y >= b.y - 3 && p.y <= b.y + b.h + 3
  }
  const r = norm(s)
  const inside = p.x >= r.x - tol && p.x <= r.x + r.w + tol && p.y >= r.y - tol && p.y <= r.y + r.h + tol
  if (!inside) return false
  if (s.type === 'blur' || s.type === 'step' || s.type === 'image' || s.type === 'brace') return true
  // 四角は中が空なので、枠の近くだけを当たりにする（重なった図形を掴み分けられるように）
  const inner = p.x > r.x + tol && p.x < r.x + r.w - tol && p.y > r.y + tol && p.y < r.y + r.h - tol
  return !inner
}

// 丸は中が空なので、輪の近くだけを当たりにする（四角と同じ扱い。中に別のものを描けるように）。
// 中心から点へ向かう線が輪と交わる所までの距離で測る（細長い楕円でも十分な近さで当たる）
function nearEllipse(s, p, tol) {
  const r = norm(s)
  const rx = r.w / 2
  const ry = r.h / 2
  const cx = r.x + rx
  const cy = r.y + ry
  // ほとんど線のような丸は、対角線ではなく長いほうの軸を線として扱う
  if (rx < 1 || ry < 1) {
    return rx < 1
      ? distToSegment(p, cx, r.y, cx, r.y + r.h) <= tol
      : distToSegment(p, r.x, cy, r.x + r.w, cy) <= tol
  }
  const dx = p.x - cx
  const dy = p.y - cy
  const k = Math.hypot(dx / rx, dy / ry)
  if (k < 1e-6) return Math.min(rx, ry) <= tol
  return Math.hypot(dx, dy) * Math.abs(1 - 1 / k) <= tol
}

// 蛍光ペンを持っているあいだは、置いた蛍光ペンを掴まない（隣の行を続けてなぞれるように）
function grabbable(s) {
  return !(state.tool === 'marker' && s.type === 'marker')
}

// 見た目がほかの図形より下にある蛍光ペンは、掴むのも最後に回す（上に見えているほうを先に掴む）。
// forGrab のときは、いまの道具で掴めないものを飛ばす
function hitTest(p, forGrab) {
  for (let i = state.shapes.length - 1; i >= 0; i--) {
    const s = state.shapes[i]
    if (UNDER_TYPES.has(s.type)) continue
    if (hitShape(s, p)) return s
  }
  for (let i = state.shapes.length - 1; i >= 0; i--) {
    const s = state.shapes[i]
    if (!UNDER_TYPES.has(s.type)) continue
    if (forGrab && !grabbable(s)) continue
    if (hitShape(s, p)) return s
  }
  return null
}

function hitHandle(s, p) {
  const tol = 7 / state.zoom
  for (const h of handlesFor(s)) {
    if (Math.abs(p.x - h.x) <= tol && Math.abs(p.y - h.y) <= tol) return h
  }
  return null
}

// 大きさを変える所のカーソル。Windows 標準のサイズ変更の矢印にそろえる
// （十字だと「掴んでいる」感が出ないため。Screenpresso と同じ見え方）
const HANDLE_CURSOR = {
  nw: 'nwse-resize', se: 'nwse-resize',
  ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize',
  e: 'ew-resize', w: 'ew-resize',
  r: 'nwse-resize',
  tail: 'crosshair',
}

function handleCursor(s, h) {
  // 線・矢印の端は向きが決まっていないので、線の傾きに近い矢印を選ぶ
  if (h.id === 'p1' || h.id === 'p2') {
    const a = ((Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180 / Math.PI) + 180) % 180
    if (a < 22.5 || a >= 157.5) return 'ew-resize'
    if (a < 67.5) return 'nwse-resize'
    if (a < 112.5) return 'ns-resize'
    return 'nesw-resize'
  }
  return HANDLE_CURSOR[h.id] || 'move'
}

// 図形を丸ごと動かす（ドラッグ・貼り付け・矢印キー）。拡大鏡ののぞき窓も一緒に動かす
function moveShape(s, dx, dy) {
  s.x1 += dx; s.y1 += dy; s.x2 += dx; s.y2 += dy
  if (s.points) for (const pt of s.points) { pt.x = r1(pt.x + dx); pt.y = r1(pt.y + dy) }
  if (s.type === 'zoom') { s.cx += dx; s.cy += dy }
  if (typeof s.tx === 'number') { s.tx += dx; s.ty += dy }
}

// 拡大鏡はドラッグした所だけを動かす。のぞき窓なら窓だけ、元の枠なら枠だけ（＝拡大する場所が変わる）
function moveDragged(s, part, dx, dy) {
  if (s.type !== 'zoom' || !part) return moveShape(s, dx, dy)
  if (part === 'lens') { s.cx += dx; s.cy += dy; return }
  s.x1 += dx; s.y1 += dy; s.x2 += dx; s.y2 += dy
}

function applyResize(s, handle, p, orig) {
  if (s.type === 'zoom' && handle === 'r') {
    s.r = r1(Math.max(8, Math.hypot(p.x - s.cx, p.y - s.cy)))
    return
  }
  if (s.type === 'line' || s.type === 'arrow') {
    if (handle === 'p1') { s.x1 = p.x; s.y1 = p.y } else { s.x2 = p.x; s.y2 = p.y }
    return
  }
  if (handle === 'tail') { s.tx = r1(p.x); s.ty = r1(p.y); return }
  // 吹き出しの角は見えている枠の角。中の文字の範囲はそこから余白ぶん内側なので、押した所を戻してから当てる
  if (s.type === 'text' && s.bubble) {
    const pad = bubbleGeom(orig).pad
    p = {
      x: p.x + (handle.indexOf('w') >= 0 ? pad.x : handle.indexOf('e') >= 0 ? -pad.x : 0),
      y: p.y + (handle.indexOf('n') >= 0 ? pad.y : handle.indexOf('s') >= 0 ? -pad.y : 0),
    }
  }
  let x1 = Math.min(orig.x1, orig.x2)
  let y1 = Math.min(orig.y1, orig.y2)
  let x2 = Math.max(orig.x1, orig.x2)
  let y2 = Math.max(orig.y1, orig.y2)
  if (handle.indexOf('w') >= 0) x1 = p.x
  if (handle.indexOf('e') >= 0) x2 = p.x
  if (handle.indexOf('n') >= 0) y1 = p.y
  if (handle.indexOf('s') >= 0) y2 = p.y

  // 連番マーカーは丸のままにしたいので、縦横のうち大きいほうにそろえる
  if (s.type === 'step') {
    const d = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))
    if (handle.indexOf('w') >= 0) x1 = x2 - d; else x2 = x1 + d
    if (handle.indexOf('n') >= 0) y1 = y2 - d; else y2 = y1 + d
  }

  // 貼った画像は、角を引いたときだけ縦横比を保つ（辺を引けばその向きだけ伸び縮みする）
  if (s.type === 'image' && handle.length === 2) {
    const o = norm(orig)
    const k = Math.max(4 / Math.min(o.w, o.h), Math.abs(x2 - x1) / o.w, Math.abs(y2 - y1) / o.h)
    if (handle.indexOf('w') >= 0) x1 = x2 - o.w * k; else x2 = x1 + o.w * k
    if (handle.indexOf('n') >= 0) y1 = y2 - o.h * k; else y2 = y1 + o.h * k
  }

  // 鉛筆・蛍光ペンは枠だけ動かしても線は動かないので、元の枠と新しい枠の比で点をまとめて伸ばす
  if ((s.type === 'pen' || s.type === 'marker') && orig.points && orig.points.length) {
    const o = norm(orig)
    const sx = o.w > 0.001 ? (x2 - x1) / o.w : 1
    const sy = o.h > 0.001 ? (y2 - y1) / o.h : 1
    s.points = orig.points.map((pt) => ({
      x: r1(x1 + (pt.x - o.x) * sx),
      y: r1(y1 + (pt.y - o.y) * sy),
    }))
  }
  s.x1 = x1; s.y1 = y1; s.x2 = x2; s.y2 = y2
}

function removeShape(id) {
  const i = state.shapes.findIndex((s) => s.id === id)
  if (i >= 0) state.shapes.splice(i, 1)
  if (state.selectedId === id) state.selectedId = null
}

// ------------------------------------------------ 図形のコピー・貼り付け

// 真上に重ねると増えたことに気づけないので、貼るたびに必ずずらす
const PASTE_GAP = 20

let clipShape = null  // Ctrl+C で控えた図形（画面の外のクリップボードとは別物）
let clipStep = 0      // 続けて貼ったときに階段状にずらすための回数
let clipStamp = null  // 控えた時点のクリップボードの中身の印（Promise）。paste() で外の画像と見分ける

function copyShape() {
  const s = byId(state.selectedId)
  if (!s) return false
  clipShape = JSON.parse(JSON.stringify(s))
  clipStep = 0
  clipStamp = window.api.invoke('editor:clipboardStamp')
  toast('図形をコピーしました（Ctrl+V で貼り付け）')
  return true
}

// 囲んだ範囲を、見えているとおり（絵＋書き込み）に画像の図形として控える。
// 外のアプリにも貼れるよう、Windows のクリップボードにも入れる
function copyRegion() {
  if (!region) return false
  const r = norm(region)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(r.w))
  c.height = Math.max(1, Math.round(r.h))
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.setTransform(1, 0, 0, 1, -r.x, -r.y)
  paintScene(g)
  const src = c.toDataURL('image/png')
  clipShape = { type: 'image', color: '#000000', width: 0, fontSize: 28, src, x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h }
  clipStep = 0
  clipStamp = window.api.invoke('app:copy', src).then(() => window.api.invoke('editor:clipboardStamp'))
  toast('範囲をコピーしました（Ctrl+V で絵の上に貼り付け）')
  return true
}

// Ctrl+V。この画面で控えたあとに外で画像をコピーしていたら、そちらを貼る。
// 見分けは、控えた時点のクリップボードの中身（clipStamp）と今の中身が同じかどうか
async function paste() {
  const stamp = clipShape ? await clipStamp : null
  const res = await window.api.invoke('editor:clipboardImage', stamp)
  if (res && res.dataUrl) return pasteImage(res.dataUrl, res.w, res.h)
  if (pasteShape()) return
  toast('貼り付けるものがありません（範囲を囲んで Ctrl+C するか、画像をコピーしてから）')
}

// 外でコピーした画像は、見えている範囲の真ん中に置く。大きすぎるときは切り抜き範囲に収まるまで縮める
function pasteImage(src, w, h) {
  const c = state.crop
  const k = Math.min(1, (c.w * 0.9) / w, (c.h * 0.9) / h)
  const pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k))
  const x = Math.round(c.x + (c.w - pw) / 2), y = Math.round(c.y + (c.h - ph) / 2)
  const s = { id: nextId++, type: 'image', color: '#000000', width: 0, fontSize: 28, src, x1: x, y1: y, x2: x + pw, y2: y + ph }
  imageOf(src)
  const before = beginChange()
  state.shapes.push(s)
  state.selectedId = s.id
  region = null
  if (state.tool !== 'select') setTool('select')
  commitChange(before)
  updateUi()
  draw()
}

function pasteShape() {
  if (!clipShape) return false
  region = null
  clipStep++
  const s = JSON.parse(JSON.stringify(clipShape))
  s.id = nextId++
  // 切り抜きの外へ出すと view() が広がって余白が増えるので、はみ出す側とは逆へずらす
  const b = shapeBounds(s)
  const c = state.crop
  const d = PASTE_GAP * clipStep
  const dx = (b.x + b.w + d <= c.x + c.w) ? d : -d
  const dy = (b.y + b.h + d <= c.y + c.h) ? d : -d
  moveShape(s, dx, dy)
  const before = beginChange()
  state.shapes.push(s)
  state.selectedId = s.id
  commitChange(before)
  updateUi()
  draw()
  return true
}

// ---------------------------------------------------------------- 文字の入力

function positionTextEditor() {
  if (!editingShape) return
  const r = cv.getBoundingClientRect()
  const wr = wrap.getBoundingClientRect()
  const v = view()
  const t = textLayout(editingShape)
  const left = (r.left - wr.left) + wrap.scrollLeft + (t.x - v.x) * state.zoom
  const top = (r.top - wr.top) + wrap.scrollTop + (t.y - v.y) * state.zoom
  textEdit.style.left = left + 'px'
  textEdit.style.top = top + 'px'
}

// 枠のある文字は、入力欄を枠の大きさに固定する。はみ出した行は欄の中でスクロールして見る
function autoSizeTextEditor() {
  if (editingShape && editingShape.box) {
    const t = textLayout(editingShape)
    textEdit.style.width = (Math.max(t.w, editingShape.fontSize) * state.zoom) + 'px'
    textEdit.style.height = (Math.max(t.h, t.lh) * state.zoom) + 'px'
    return
  }
  textEdit.style.width = '10px'
  textEdit.style.height = '10px'
  textEdit.style.width = Math.min(textEdit.scrollWidth + 10, 1200) + 'px'
  textEdit.style.height = (textEdit.scrollHeight + 4) + 'px'
}

// 入力欄の字の大きさ・色・折り返しを図形に合わせる（開いたときと、入力中に大きさを変えたとき）
function styleTextEditor(s) {
  const px = s.fontSize * state.zoom
  // 吹き出しの字は枠の色ではなく、地に合わせた黒（暗い地なら白）
  const ink = s.bubble ? bubbleColors(s).ink : s.color
  textEdit.style.color = ink
  textEdit.style.font = textFont(s, px)
  textEdit.style.lineHeight = (px * 1.28) + 'px'
  textEdit.style.textAlign = s.align || 'left'
  textEdit.style.textDecoration = s.underline ? 'underline' : 'none'
  // 枠のある文字は白い欄の中で折り返す。白い字だと白地に消えるので、明るい色のときだけ地を暗くする
  textEdit.wrap = s.box ? 'soft' : 'off'
  textEdit.classList.toggle('box', !!s.box)
  textEdit.classList.toggle('dark', !!s.box && luminance(ink) > 0.62)
  textEdit.classList.toggle('bubble', !!s.bubble)
  positionTextEditor()
  autoSizeTextEditor()
}

function openTextEditor(s, isNew) {
  commitText()
  editingShape = s
  editingIsNew = !!isNew
  textEdit.hidden = false
  textEdit.value = s.text || ''
  textEdit.scrollTop = 0
  freezeView()
  styleTextEditor(s)
  draw()
  setTimeout(() => {
    textEdit.focus()
    const n = textEdit.value.length
    textEdit.setSelectionRange(n, n)
  }, 0)
}

function commitText() {
  if (!editingShape) return
  const s = editingShape
  const wasNew = editingIsNew
  const text = textEdit.value.replace(/[\r\n\s]+$/, '')
  editingShape = null
  editingIsNew = false
  textEdit.hidden = true

  const before = beginChange()
  if (!text) {
    if (!wasNew) removeShape(s.id)
  } else {
    s.text = text
    fitTextBox(s)
    if (wasNew && s.bubble) defaultTail(s)
    if (wasNew) state.shapes.push(s)
    state.selectedId = s.id
  }
  commitChange(before)
  unfreezeView()
  draw()
}

function cancelText() {
  if (!editingShape) return
  editingShape = null
  editingIsNew = false
  textEdit.hidden = true
  unfreezeView()
  draw()
}

textEdit.addEventListener('input', () => {
  autoSizeTextEditor()
  // 吹き出しは打った文字に合わせて枠を描き直す。置いたばかりなら、しっぽも伸びた枠の下へ付け直す
  if (editingShape && editingShape.bubble) {
    if (editingIsNew) defaultTail(Object.assign(editingShape, { text: textEdit.value }))
    draw()
  }
})
textEdit.addEventListener('blur', () => { if (editingShape) commitText() })

// ---------------------------------------------------------------- マウス操作

cv.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  const s = hitTest(toImg(e))
  if (!s) return
  const before = beginChange()
  removeShape(s.id)
  commitChange(before)
  draw()
})

cv.addEventListener('pointerdown', canvasDown)

// 絵の外（まわりの余白）から押しても、絵の上と同じように描き始める。座標は toImg() が絵の外まで延ばして出す。
// 以後の動き・離した合図は setPointerCapture で cv に届く
wrap.addEventListener('pointerdown', (e) => {
  if (e.target !== wrap || state.tool === 'hand') return
  const r = wrap.getBoundingClientRect()
  if (e.clientX - r.left - wrap.clientLeft >= wrap.clientWidth) return
  if (e.clientY - r.top - wrap.clientTop >= wrap.clientHeight) return
  canvasDown(e)
})

function canvasDown(e) {
  if (e.button !== 0) return
  if (editingShape) { commitText(); return }
  const p = toImg(e)
  try { cv.setPointerCapture(e.pointerId) } catch (_) {}
  freezeView()
  region = null

  // すでに置いたものの上なら、どの道具を持っていても掴む（動かす・大きさを変える）。
  // 中身を直したいときはダブルクリック。切り抜き・省略は範囲を取る操作なので、ここは素通しする。
  if (state.tool !== 'crop' && state.tool !== 'cut') {
    const sel = byId(state.selectedId)
    const h = sel && grabbable(sel) ? hitHandle(sel, p) : null
    if (h) {
      drag = { mode: 'resize', id: sel.id, handle: h.id, orig: Object.assign({}, sel), before: beginChange() }
      cv.style.cursor = handleCursor(sel, h)
      return
    }
    const s = hitTest(p, true)
    if (s) {
      state.selectedId = s.id
      // 拡大鏡は、のぞき窓と元の枠のどちらを押したかで動かすものが変わる
      const part = s.type === 'zoom' ? zoomPart(s, p, Math.max(6 / state.zoom, s.width)) : null
      // 動かした量は押した所からの合計で持つ（Shift で引き寄せたとき、ずれが積み重ならないように）
      drag = { mode: 'move', id: s.id, part, sx: p.x, sy: p.y, ox: 0, oy: 0, before: beginChange() }
      updateUi()
      draw()
      return
    }
    // 何も無い所を押したとき。選択の道具なら選択を外し、ドラッグすればコピーする範囲を囲む（endDrag）
    if (state.tool === 'select') {
      state.selectedId = null
      region = { x1: p.x, y1: p.y, x2: p.x, y2: p.y }
      drag = { mode: 'region' }
      updateUi()
      draw()
      return
    }
  }

  // 文字はドラッグで入力する枠を取る。離した時点で入力欄を開く（endDrag）。吹き出しも同じ置き方
  if (state.tool === 'text' || state.tool === 'bubble') {
    pending = {
      id: nextId++, type: 'text', color: state.color, width: state.lineWidth,
      fontSize: state.fontSize, deco: state.deco, halo: state.halo,
      face: state.textFace, bold: state.textBold, italic: state.textItalic, underline: state.textUnderline, align: state.textAlign,
      x1: p.x, y1: p.y, x2: p.x, y2: p.y, text: '',
    }
    if (state.tool === 'bubble') pending.bubble = true
    state.selectedId = null
    drag = { mode: 'draw', cx: p.x, cy: p.y }
    draw()
    return
  }

  if (state.tool === 'crop') {
    pendingCrop = { x1: p.x, y1: p.y, x2: p.x, y2: p.y }
    drag = { mode: 'crop' }
    draw()
    return
  }

  if (state.tool === 'cut') {
    pendingCut = { y1: p.y, y2: p.y }
    state.selectedId = null
    drag = { mode: 'cut' }
    draw()
    return
  }

  pending = {
    id: nextId++, type: state.tool, color: state.tool === 'marker' ? state.markerColor : state.color,
    width: state.tool === 'marker' ? state.markerWidth : state.lineWidth,
    fontSize: state.fontSize, x1: p.x, y1: p.y, x2: p.x, y2: p.y,
  }
  if (DASH_TYPES.has(state.tool) && state.lineDash !== 'solid') pending.dash = state.lineDash
  if (state.tool === 'rect' && state.rectRadius > 0) pending.radius = state.rectRadius
  // 鉛筆・蛍光ペンは x1..x2 を「線を囲む枠」として使い、線そのものは points に持つ
  if (state.tool === 'pen' || state.tool === 'marker') pending.points = [{ x: r1(p.x), y: r1(p.y) }]
  // 描いている最中の見た目用。離したときに線の下全体で測り直す（endDrag）
  if (state.tool === 'marker') {
    const m = state.markerWidth
    pending.blend = markerBlend({ x: p.x - m, y: p.y - m / 2, w: m * 2, h: m })
  }
  // 拡大鏡ののぞき窓は、枠を広げるたびに枠の横へ置き直す（pointermove）
  if (state.tool === 'zoom') placeLens(pending)
  // 連番マーカーは押した場所が中心。そのまま離せば既定の大きさで置ける
  if (state.tool === 'step') {
    const rr = stepRadius(state.fontSize)
    // Shift を押しながら置くと、ほかの図形の中心・端にそろう
    const guides = { px: p.x, py: p.y }
    if (e.shiftKey) {
      const o = snapOffset({ x: p.x - rr, y: p.y - rr, w: rr * 2, h: rr * 2 }, null, null)
      p.x += o.dx; p.y += o.dy
      guides.guideX = o.gx; guides.guideY = o.gy
    }
    state.selectedId = null
    drag = Object.assign({ mode: 'draw', cx: p.x, cy: p.y }, guides)
    pending.x1 = p.x - rr; pending.y1 = p.y - rr
    pending.x2 = p.x + rr; pending.y2 = p.y + rr
    draw()
    return
  }
  state.selectedId = null
  drag = { mode: 'draw', cx: p.x, cy: p.y }
  draw()
}

cv.addEventListener('pointermove', (e) => {
  if (state.tool === 'hand') return
  if (!drag) {
    // 置いたものの上では掴めるので、その合図にカーソルを変える（切り抜き・省略は範囲取りなので出さない）
    if (state.tool !== 'crop' && state.tool !== 'cut') {
      const p = toImg(e)
      const sel = byId(state.selectedId)
      const h = sel && grabbable(sel) ? hitHandle(sel, p) : null
      cv.style.cursor = h ? handleCursor(sel, h)
        : hitTest(p, true) ? 'move'
        : (state.tool === 'select' ? 'default' : 'crosshair')
    }
    return
  }
  const p = toImg(e)

  if (drag.mode === 'draw' && pending) {
    if (pending.type === 'marker' && e.shiftKey) {
      // Shift で、押した高さのまま真横に引く（ログの1行をなぞる用）
      const p0 = pending.points[0]
      pending.points = [p0, { x: r1(p.x), y: p0.y }]
      pending.x1 = Math.min(p0.x, p.x); pending.x2 = Math.max(p0.x, p.x)
      pending.y1 = p0.y; pending.y2 = p0.y
    } else if (pending.type === 'pen' || pending.type === 'marker') {
      addPenPoint(pending, p)
    } else if (pending.type === 'step') {
      // 押した場所を中心に、引っ張った距離が半径。クリックの手ぶれ（と Shift で吸い付いたずれ）は
      // ドラッグと見なさず、文字の大きさに合わせた既定の大きさのままにする（数px 動くだけで最小に縮むため）
      if (!drag.sized && Math.hypot(p.x - drag.px, p.y - drag.py) < 6 / state.zoom) return
      drag.sized = true
      const rr = Math.max(9, Math.hypot(p.x - drag.cx, p.y - drag.cy))
      pending.x1 = drag.cx - rr; pending.y1 = drag.cy - rr
      pending.x2 = drag.cx + rr; pending.y2 = drag.cy + rr
    } else {
      pending.x2 = p.x
      pending.y2 = p.y
      if (e.shiftKey) constrain(pending)
      if (pending.type === 'zoom') placeLens(pending)
    }
  } else if (drag.mode === 'crop' && pendingCrop) {
    pendingCrop.x2 = p.x
    pendingCrop.y2 = p.y
  } else if (drag.mode === 'cut' && pendingCut) {
    pendingCut.y2 = p.y
  } else if (drag.mode === 'region' && region) {
    region.x2 = p.x
    region.y2 = p.y
  } else if (drag.mode === 'move') {
    const s = byId(drag.id)
    if (s) {
      let tx = p.x - drag.sx
      let ty = p.y - drag.sy
      drag.guideX = null
      drag.guideY = null
      // Shift を押しているあいだは、ほかの図形の中心・端（と等間隔の位置）へ引き寄せる
      if (e.shiftKey) {
        const b = alignBox(s, drag.part)
        const o = snapOffset({ x: b.x + tx - drag.ox, y: b.y + ty - drag.oy, w: b.w, h: b.h }, s.id, drag.part)
        tx += o.dx; ty += o.dy
        drag.guideX = o.gx; drag.guideY = o.gy
      }
      moveDragged(s, drag.part, tx - drag.ox, ty - drag.oy)
      drag.ox = tx; drag.oy = ty
    }
  } else if (drag.mode === 'resize') {
    const s = byId(drag.id)
    if (s) applyResize(s, drag.handle, p, drag.orig)
  }
  draw()
})

// ---- Shift+ドラッグの引き寄せ
// 見えないグリッドの代わりに、ほかの図形の「左端・中心・右端」「上端・中心・下端」と、
// 縦（横）に並んだ2つと同じ間隔になる位置へ吸い付ける。番号を縦に 1 2 3… と並べる用
const SNAP_PX = 8   // 画面上でこの距離（CSS px）まで近づいたら吸い付く

// そろえる基準の四角。拡大鏡はのぞき窓と元の枠を別々に扱う
function alignBox(s, part) {
  if (s.type === 'zoom' && part === 'lens') return { x: s.cx - s.r, y: s.cy - s.r, w: s.r * 2, h: s.r * 2 }
  if (s.type === 'text') return shapeBounds(s)
  return norm(s)
}

function snapTargets(exceptId) {
  const boxes = []
  for (const o of state.shapes) {
    if (o.id === exceptId) continue
    boxes.push(alignBox(o, null))
    if (o.type === 'zoom') boxes.push(alignBox(o, 'lens'))
  }
  const xs = []   // { v, kind: 'edge' | 'center' }
  const ys = []
  const c = state.crop
  for (const b of boxes.concat([{ x: c.x, y: c.y, w: c.w, h: c.h }])) {
    xs.push({ v: b.x, kind: 'edge' }, { v: b.x + b.w, kind: 'edge' }, { v: b.x + b.w / 2, kind: 'center' })
    ys.push({ v: b.y, kind: 'edge' }, { v: b.y + b.h, kind: 'edge' }, { v: b.y + b.h / 2, kind: 'center' })
  }
  // 等間隔：同じ列（中心の横位置がほぼ同じ）に並んだ2つの間隔を、その先へ延ばした位置
  const tol = SNAP_PX / state.zoom
  for (let i = 0; i < boxes.length; i++) {
    for (let j = 0; j < boxes.length; j++) {
      if (i === j) continue
      const a = boxes[i], b = boxes[j]
      const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2
      if (Math.abs(ax - bx) < tol && Math.abs(ay - by) > tol) ys.push({ v: 2 * ay - by, kind: 'center' })
      if (Math.abs(ay - by) < tol && Math.abs(ax - bx) > tol) xs.push({ v: 2 * ax - bx, kind: 'center' })
    }
  }
  return { xs, ys }
}

// 四角 box をいちばん近い基準へ寄せる量。寄せた基準線の位置（gx/gy）はガイド線の表示に使う
function snapOffset(box, exceptId) {
  const t = snapTargets(exceptId)
  const tol = SNAP_PX / state.zoom
  const pick = (lo, size, list) => {
    // 中心を先に見る。端と同じ近さなら中心にそろえた扱いにする（ガイド線を中心に引くため）
    const mine = [{ v: lo + size / 2, kind: 'center' }, { v: lo, kind: 'edge' }, { v: lo + size, kind: 'edge' }]
    let best = null
    for (const m of mine) {
      for (const g of list) {
        if (g.kind !== m.kind) continue
        const d = g.v - m.v
        if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: g.v }
      }
    }
    return best
  }
  const bx = pick(box.x, box.w, t.xs)
  const by = pick(box.y, box.h, t.ys)
  return { dx: bx ? bx.d : 0, dy: by ? by.d : 0, gx: bx ? bx.at : null, gy: by ? by.at : null }
}

// 吸い付いた基準線。見えている範囲の端から端まで細い線で出す
function drawSnapGuides(g) {
  if (!drag || (drag.guideX == null && drag.guideY == null)) return
  const v = view()
  const z = state.zoom
  g.save()
  g.lineWidth = 1 / z
  g.strokeStyle = '#ff2d9b'
  g.beginPath()
  if (drag.guideX != null) { g.moveTo(drag.guideX, v.y); g.lineTo(drag.guideX, v.y + v.h) }
  if (drag.guideY != null) { g.moveTo(v.x, drag.guideY); g.lineTo(v.x + v.w, drag.guideY) }
  g.stroke()
  g.restore()
}

// Shift を押しながらで、正方形／水平・垂直・斜め45度にそろえる
function constrain(s) {
  const dx = s.x2 - s.x1
  const dy = s.y2 - s.y1
  if (s.type === 'line' || s.type === 'arrow') {
    const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
    const len = Math.hypot(dx, dy)
    s.x2 = s.x1 + Math.cos(a) * len
    s.y2 = s.y1 + Math.sin(a) * len
  } else {
    const d = Math.max(Math.abs(dx), Math.abs(dy))
    s.x2 = s.x1 + Math.sign(dx || 1) * d
    s.y2 = s.y1 + Math.sign(dy || 1) * d
  }
}

function endDrag() {
  unfreezeView()
  if (!drag) return
  const mode = drag.mode
  const before = drag.before
  drag = null

  if (mode === 'draw' && pending && pending.type === 'text') {
    const s = pending
    pending = null
    const r = norm(s)
    // クリックだけ（ほとんど動かしていない）なら枠なし。改行した所でだけ折れる、これまでの置き方
    if (r.w * state.zoom > 8 && r.h * state.zoom > 8) {
      // 画面の外まで引っ張っても、枠は見えている範囲に収める（はみ出すと画角が広がる）。
      // 吹き出しは取った範囲を見えている枠として扱い、中の文字の範囲は余白と縁のぶん内側にする
      const v = view()
      const geo = s.bubble ? bubbleGeom(s) : null
      const mx = geo ? geo.pad.x + geo.bw + 1 : 0
      const my = geo ? geo.pad.y + geo.bw + 1 : 0
      const x1 = Math.max(r.x, v.x) + mx, y1 = Math.max(r.y, v.y) + my
      const x2 = Math.min(r.x + r.w, v.x + v.w) - mx, y2 = Math.min(r.y + r.h, v.y + v.h) - my
      s.box = true
      s.x1 = x1; s.y1 = y1
      s.x2 = Math.max(x2, x1 + s.fontSize)
      s.y2 = Math.max(y2, y1 + s.fontSize * 1.28)
    } else {
      s.x2 = s.x1; s.y2 = s.y1
    }
    if (s.bubble) defaultTail(s)
    updateUi()
    openTextEditor(s, true)
    return
  }

  if (mode === 'draw' && pending) {
    const isLine = pending.type === 'line' || pending.type === 'arrow'
    const ok = pending.type === 'step'
      ? true                              // クリックしただけでも置ける
      : pending.type === 'pen'
        ? pending.points.length >= 2
      // 蛍光ペンは Shift で押しただけでも2点になるので、少しは引いたかも見る
      : pending.type === 'marker'
        ? pending.points.length >= 2 && (pending.x2 - pending.x1) + (pending.y2 - pending.y1) > 2
        : isLine
        ? Math.hypot(pending.x2 - pending.x1, pending.y2 - pending.y1) > 4
        : (Math.abs(pending.x2 - pending.x1) > 4 && Math.abs(pending.y2 - pending.y1) > 4)
    const snap = beginChange()
    if (ok && pending.type === 'marker') pending.blend = markerBlend(shapeBounds(pending))
    if (ok) {
      state.shapes.push(pending)
      state.selectedId = pending.id
    }
    pending = null
    commitChange(snap)
  } else if (mode === 'region' && region) {
    // 見えている範囲（view）の外は描けないので、そこに収める。クリックだけなら範囲を外す
    const r = norm(region)
    const v = view()
    const x1 = Math.max(v.x, Math.round(r.x)), y1 = Math.max(v.y, Math.round(r.y))
    const x2 = Math.min(v.x + v.w, Math.round(r.x + r.w)), y2 = Math.min(v.y + v.h, Math.round(r.y + r.h))
    // 囲んだ直後にトーストは出さない（下の真ん中に出て、続けて囲み直すドラッグを横取りするため）
    region = (x2 - x1) * state.zoom > 4 && (y2 - y1) * state.zoom > 4 ? { x1, y1, x2, y2 } : null
  } else if (mode === 'cut' && pendingCut) {
    const c = pendingCut
    pendingCut = null
    applyCut(Math.min(c.y1, c.y2), Math.max(c.y1, c.y2))
  } else if (mode === 'crop' && pendingCrop) {
    const r = norm({ x1: pendingCrop.x1, y1: pendingCrop.y1, x2: pendingCrop.x2, y2: pendingCrop.y2 })
    pendingCrop = null
    if (r.w > 8 && r.h > 8) {
      const snap = beginChange()
      // 絵の外から取り始めても、絵と重なる所だけにする
      const x = Math.max(0, Math.round(r.x))
      const y = Math.max(0, Math.round(r.y))
      const w = Math.min(state.imgW, Math.round(r.x + r.w)) - x
      const h = Math.min(state.imgH, Math.round(r.y + r.h)) - y
      if (w < 8 || h < 8) { updateUi(); draw(); return }
      state.crop = { x, y, w, h }
      // 切り抜いた外に丸ごと出ている書き込みは消す。残すと画角がそのぶん広がって切り抜けない
      // スポットライトとぼかしは切り抜き範囲で切り詰められる（paintBounds が null になりうる）ので、自分の四角で判定する
      state.shapes = state.shapes.filter((sh) => {
        const b = (sh.type === 'spot' || sh.type === 'blur') ? norm(sh) : paintBounds(sh)
        return !b || (b.x + b.w > x && b.y + b.h > y && b.x < x + w && b.y < y + h)
      })
      if (!byId(state.selectedId)) state.selectedId = null
      state.fit = true
      commitChange(snap)
      layout()
    }
  } else if (before) {
    // 枠を細くして行が増えたら、枠を下へ伸ばして収める
    if (mode === 'resize') fitTextBox(byId(state.selectedId))
    commitChange(before)
  }
  updateUi()
  draw()
}

// 置いたものの中身を直すのはダブルクリック。1回のクリックは掴むほうに使う
cv.addEventListener('dblclick', (e) => {
  if (state.tool === 'hand') return
  const s = hitTest(toImg(e))
  if (s && s.type === 'text') openTextEditor(s, false)
})

cv.addEventListener('pointerup', endDrag)
cv.addEventListener('pointercancel', endDrag)

wrap.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return
  e.preventDefault()
  zoomStep(e.deltaY < 0 ? 1 : -1)
}, { passive: false })

// ---------------------------------------------------------------- ツールバー

function setTool(tool) {
  if (tool === 'hand' && handBtn.disabled) return
  commitText()
  // 「つかむ」から戻るときの行き先。はみ出しが無くなったら自動でここへ戻す
  if (tool === 'hand' && state.tool !== 'hand') handBackTool = state.tool
  state.tool = tool
  if (tool !== 'select' && tool !== 'hand') state.selectedId = null
  if (tool !== 'select') region = null
  cv.classList.toggle('select', tool === 'select')
  wrap.classList.toggle('select', tool === 'select')
  wrap.classList.toggle('hand', tool === 'hand')
  // 「つかむ」の手のカーソルは CSS 側で出す（直に書くとそちらが勝ってしまう）
  cv.style.cursor = tool === 'hand' ? '' : tool === 'select' ? 'default' : tool === 'cut' ? 'row-resize' : 'crosshair'
  updateUi()
  draw()
}

// 選択中の図形があれば、色・太さの変更をその図形にも反映する
function applyStyle(patch) {
  Object.assign(state, patch)
  const s = byId(state.selectedId)
  if (s) {
    const before = beginChange()
    if (patch.color && s.type !== 'marker') s.color = patch.color
    if (patch.markerColor && s.type === 'marker') s.color = patch.markerColor
    if (patch.lineWidth && s.type !== 'text' && s.type !== 'marker') s.width = patch.lineWidth
    if (patch.markerWidth && s.type === 'marker') s.width = patch.markerWidth
    if (patch.fontSize && s.type === 'text') { s.fontSize = patch.fontSize; fitTextBox(s) }
    if (patch.deco && s.type === 'text') s.deco = patch.deco
    if (patch.halo && s.type === 'text') s.halo = patch.halo
    if (s.type === 'text') {
      if (patch.textFace) s.face = patch.textFace
      if (typeof patch.textBold === 'boolean') s.bold = patch.textBold
      if (typeof patch.textItalic === 'boolean') s.italic = patch.textItalic
      if (typeof patch.textUnderline === 'boolean') s.underline = patch.textUnderline
      if (patch.textAlign) s.align = patch.textAlign
      fitTextBox(s)
    }
    if (patch.lineDash && DASH_TYPES.has(s.type)) { if (patch.lineDash === 'solid') delete s.dash; else s.dash = patch.lineDash }
    if (typeof patch.rectRadius === 'number' && s.type === 'rect') { if (patch.rectRadius > 0) s.radius = patch.rectRadius; else delete s.radius }
    // 拡大鏡の倍率は、のぞき窓の中心を動かさずに丸の大きさで変える
    if (patch.zoomK && s.type === 'zoom') {
      const f = norm(s)
      s.r = r1(Math.max(12, Math.hypot(f.w, f.h) * patch.zoomK / 2))
    }
    // マーカーは文字サイズで丸ごと大きさが変わる（中心はそのまま）
    if (patch.fontSize && s.type === 'step') {
      const r0 = norm(s)
      const cx = r0.x + r0.w / 2
      const cy = r0.y + r0.h / 2
      const rr = stepRadius(patch.fontSize)
      s.fontSize = patch.fontSize
      s.x1 = cx - rr; s.y1 = cy - rr; s.x2 = cx + rr; s.y2 = cy + rr
    }
    commitChange(before)
  }
  window.api.send('app:setDefaults', {
    color: state.color, markerColor: state.markerColor, lineWidth: state.lineWidth, markerWidth: state.markerWidth,
    fontSize: state.fontSize, deco: state.deco, halo: state.halo,
    lineDash: state.lineDash, rectRadius: state.rectRadius, zoomK: state.zoomK,
    textFace: state.textFace, textBold: state.textBold, textItalic: state.textItalic,
    textUnderline: state.textUnderline, textAlign: state.textAlign,
  })
  updateUi()
  draw()
}

// Ctrl＋＋／− で、選んでいる図形（無ければ持っている道具）の大きさを1段ずつ変える。
// 文字・吹き出し・番号は文字の大きさ、蛍光ペンは蛍光ペンの太さ、それ以外は線の太さ
function stepSize(dir) {
  const sel = byId(state.selectedId)
  const kind = editingShape ? kindOf(editingShape) : sel ? kindOf(sel) : state.tool
  const step = (list, v) => {
    const i = list.indexOf(nearest(list, v))
    return list[Math.max(0, Math.min(list.length - 1, i + dir))]
  }
  if (kind === 'text' || kind === 'bubble' || kind === 'step') {
    const cur = editingShape ? editingShape.fontSize : sel ? sel.fontSize : state.fontSize
    const next = step(FONT_SIZES, cur)
    if (editingShape) {
      // 入力中は確定前なので「元に戻す」には積まず、入力欄の字の大きさだけ合わせ直す
      editingShape.fontSize = next
      state.fontSize = next
      styleTextEditor(editingShape)
      window.api.send('app:setDefaults', { fontSize: next })
      updateUi()
      draw()
      return
    }
    applyStyle({ fontSize: next })
  } else if (kind === 'marker') {
    applyStyle({ markerWidth: step(MARKER_WIDTHS, sel ? sel.width : state.markerWidth) })
  } else if (kind !== 'spot' && kind !== 'select' && kind !== 'hand' && kind !== 'crop' && kind !== 'cut') {
    applyStyle({ lineWidth: step(WIDTHS, sel ? sel.width : state.lineWidth) })
  }
}

document.querySelectorAll('.tool').forEach((b) => {
  b.addEventListener('click', () => setTool(b.dataset.tool))
})
// 色の欄は、選んでいる図形（無ければ持っている道具）が蛍光ペンなら蛍光ペンの色を、それ以外は共通の色を変える
function colorKey() {
  const sel = byId(state.selectedId)
  return (sel ? sel.type : state.tool) === 'marker' ? 'markerColor' : 'color'
}
document.querySelectorAll('.sw[data-color]').forEach((b) => {
  b.addEventListener('click', () => applyStyle({ [colorKey()]: b.dataset.color }))
})
document.getElementById('colorPick').addEventListener('input', (e) => {
  applyStyle({ [colorKey()]: e.target.value })
})
document.querySelectorAll('#widths .wd').forEach((b) => {
  b.addEventListener('click', () => applyStyle({ lineWidth: Number(b.dataset.width) }))
})
document.querySelectorAll('#markerWidths .wd').forEach((b) => {
  b.addEventListener('click', () => applyStyle({ markerWidth: Number(b.dataset.width) }))
})
const fontSizeEl = document.getElementById('fontSize')
const fontDecoEl = document.getElementById('fontDeco')
for (const n of FONT_SIZES) {
  const o = document.createElement('option')
  o.value = String(n)
  o.textContent = n + ' px'
  fontSizeEl.appendChild(o)
}
fontSizeEl.addEventListener('change', () => applyStyle({ fontSize: Number(fontSizeEl.value) }))

const lineDashEl = document.getElementById('lineDash')
const rectRadiusEl = document.getElementById('rectRadius')
const zoomKEl = document.getElementById('zoomK')
const DASH_LABELS = { solid: '実線', dash: '破線', dot: '点線' }
function fillPick(el, values, label) {
  for (const v of values) {
    const o = document.createElement('option')
    o.value = String(v)
    o.textContent = label(v)
    el.appendChild(o)
  }
}
fillPick(lineDashEl, LINE_DASHES, (v) => DASH_LABELS[v])
fillPick(rectRadiusEl, RECT_RADII, (v) => (v ? '角丸 ' + v : '角 直角'))
fillPick(zoomKEl, ZOOM_FACTORS, (v) => v + ' 倍')
// 選んだあとプルダウンに残ると、矢印キーで図形を動かすつもりが選択肢が変わるので手放す
lineDashEl.addEventListener('change', () => { applyStyle({ lineDash: lineDashEl.value }); lineDashEl.blur() })
rectRadiusEl.addEventListener('change', () => { applyStyle({ rectRadius: Number(rectRadiusEl.value) }); rectRadiusEl.blur() })
zoomKEl.addEventListener('change', () => { applyStyle({ zoomK: Number(zoomKEl.value) }); zoomKEl.blur() })

// ---- 書式のパネル（書体・太字・斜体・下線・寄せ）。選んでいる文字（無ければ次に置く文字）に当てる
const fmtPanel = document.getElementById('fmtPanel')
const fmtFaceEl = document.getElementById('fmtFace')
for (const [k, v] of Object.entries(TEXT_FACES)) {
  const o = document.createElement('option')
  o.value = k
  o.textContent = v.label
  fmtFaceEl.appendChild(o)
}
// 選んでいる文字（入力中ならその文字）の書式。無ければ次に置く文字の書式
function fmtNow() {
  const s = editingShape || byId(state.selectedId)
  if (s && s.type === 'text') {
    return { face: s.face || 'gothic', bold: s.bold !== false, italic: !!s.italic, underline: !!s.underline, align: s.align || 'left' }
  }
  return { face: state.textFace, bold: state.textBold, italic: state.textItalic, underline: state.textUnderline, align: state.textAlign }
}
function syncFmt() {
  const f = fmtNow()
  fmtFaceEl.value = f.face
  document.getElementById('fmtB').classList.toggle('on', f.bold)
  document.getElementById('fmtI').classList.toggle('on', f.italic)
  document.getElementById('fmtU').classList.toggle('on', f.underline)
  fmtPanel.querySelectorAll('[data-align]').forEach((b) => b.classList.toggle('on', b.dataset.align === f.align))
}
function setFmt(patch) {
  // 入力中の文字は確定前なので「元に戻す」には積まず、入力欄の見た目だけ合わせ直す
  if (editingShape) {
    const s = editingShape
    if (patch.textFace) s.face = patch.textFace
    if (typeof patch.textBold === 'boolean') s.bold = patch.textBold
    if (typeof patch.textItalic === 'boolean') s.italic = patch.textItalic
    if (typeof patch.textUnderline === 'boolean') s.underline = patch.textUnderline
    if (patch.textAlign) s.align = patch.textAlign
    Object.assign(state, patch)
    styleTextEditor(s)
    window.api.send('app:setDefaults', patch)
    syncFmt()
    draw()
    textEdit.focus()
    return
  }
  applyStyle(patch)
  syncFmt()
}
document.getElementById('btnFormat').addEventListener('mousedown', (e) => e.preventDefault())   // 入力中の文字を確定させない
document.getElementById('btnFormat').addEventListener('click', () => {
  if (!fmtPanel.hidden) { fmtPanel.hidden = true; return }
  const r = document.getElementById('btnFormat').getBoundingClientRect()
  fmtPanel.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 420)) + 'px'
  fmtPanel.style.top = (r.bottom + 4) + 'px'
  syncFmt()
  fmtPanel.hidden = false
})
fmtPanel.addEventListener('mousedown', (e) => { if (e.target !== fmtFaceEl) e.preventDefault() })
fmtFaceEl.addEventListener('change', () => { setFmt({ textFace: fmtFaceEl.value }); fmtFaceEl.blur() })
document.getElementById('fmtB').addEventListener('click', () => setFmt({ textBold: !fmtNow().bold }))
document.getElementById('fmtI').addEventListener('click', () => setFmt({ textItalic: !fmtNow().italic }))
document.getElementById('fmtU').addEventListener('click', () => setFmt({ textUnderline: !fmtNow().underline }))
fmtPanel.querySelectorAll('[data-align]').forEach((b) => b.addEventListener('click', () => setFmt({ textAlign: b.dataset.align })))

// ---- 撮り直し・差し替えのメニュー
const replaceMenu = document.getElementById('replaceMenu')
let canRetake = false
function closeMenus(e) {
  if (!fmtPanel.hidden && !fmtPanel.contains(e.target) && e.target.id !== 'btnFormat') fmtPanel.hidden = true
  if (!replaceMenu.hidden && !replaceMenu.contains(e.target) && e.target.id !== 'btnRetake') replaceMenu.hidden = true
}
window.addEventListener('mousedown', closeMenus, true)
replaceMenu.querySelectorAll('button[data-how]').forEach((b) => {
  b.addEventListener('click', () => {
    replaceMenu.hidden = true
    commitText()
    flushLibrary()
    if (b.dataset.how === 'retake') window.api.send('editor:retake')
    else window.api.send('editor:replace', b.dataset.how)
  })
})
fontDecoEl.addEventListener('change', () => applyStyle({ deco: fontDecoEl.value }))

const fontHaloEl = document.getElementById('fontHalo')
for (const h of HALOS) {
  const o = document.createElement('option')
  o.value = String(h.v)
  o.textContent = h.label
  fontHaloEl.appendChild(o)
}
fontHaloEl.addEventListener('change', () => applyStyle({ halo: Number(fontHaloEl.value) }))

// 仕上げは絵ごとではなく「最後に選んだもの」を設定に覚える（資料づくりの間は毎回同じ仕上げで出すため）。
// 選んでも見え方は出さない（毎回出ると邪魔で、白い下地の上では縁や背景の範囲を見誤るため）。
// プルダウンに残ると矢印キーで仕上げが変わってしまうので手放す
const finishEl = document.getElementById('finish')
for (const f of FINISHES) {
  const o = document.createElement('option')
  o.value = f
  o.textContent = '仕上げ：' + FINISH_LABELS[f]
  finishEl.appendChild(o)
}
finishEl.addEventListener('change', () => {
  state.finish = FINISHES.includes(finishEl.value) ? finishEl.value : 'none'
  finishEl.blur()
  window.api.send('app:setDefaults', { finish: state.finish })
  updateUi()
})
document.getElementById('btnFinishView').addEventListener('click', () => showFinishPreview())

// ---------------------------------------------------------------- 書き方のお気に入り

// 登録できる道具。選択・つかむ・切り抜きは書き方を持たないので入れない（main.js の PRESET_TOOLS と同じ）
const PRESET_TOOLS = ['rect', 'ellipse', 'arrow', 'line', 'pen', 'marker', 'text', 'bubble', 'step', 'blur', 'spot', 'zoom', 'brace']
const favBtns = Array.from(document.querySelectorAll('.fav'))

// お気に入りの、その道具で意味のある項目だけを取り出す。
// 全部当てると、文字のお気に入りを押したとき選んでいた矢印の太さまで変わってしまうため
function presetPatch(p) {
  if (p.tool === 'marker') return { markerColor: p.color, markerWidth: nearest(MARKER_WIDTHS, p.lineWidth) }
  if (p.tool === 'spot') return {}
  if (p.tool === 'blur') return { lineWidth: nearest(WIDTHS, p.lineWidth) }
  const patch = { color: p.color }
  if (p.tool === 'text' || p.tool === 'bubble' || p.tool === 'step') patch.fontSize = nearest(FONT_SIZES, p.fontSize)
  else patch.lineWidth = nearest(WIDTHS, p.lineWidth)
  if (p.tool === 'text') {
    patch.deco = DECOS.includes(p.deco) ? p.deco : 'auto'
    patch.halo = nearest(HALOS.map((h) => h.v), p.halo)
  }
  return patch
}

// ボタンの説明（title）。色の名前は色の欄のボタンの title から取る
function describePreset(p) {
  const sw = document.querySelector('.sw[data-color="' + p.color + '"]')
  const color = sw ? sw.title : '好きな色'
  const toolBtn = document.querySelector('.tool[data-tool="' + p.tool + '"] span')
  const tool = toolBtn ? toolBtn.textContent : p.tool
  const q = presetPatch(p)
  if (p.tool === 'text') {
    const deco = Array.from(fontDecoEl.options).find((o) => o.value === q.deco)
    const halo = HALOS.find((h) => h.v === q.halo)
    const hasHalo = q.deco !== 'shadow' && q.deco !== 'none'
    return color + '・文字 ' + q.fontSize + 'px・' + (deco ? deco.textContent : '') + (hasHalo && halo ? '（' + halo.label + '）' : '')
  }
  if (p.tool === 'step') return color + '・番号 ' + q.fontSize + 'px'
  if (p.tool === 'bubble') return color + '・吹き出し 文字 ' + q.fontSize + 'px'
  if (p.tool === 'spot') return 'スポットライト'
  const wBtn = p.tool === 'marker'
    ? document.querySelector('#markerWidths .wd[data-width="' + q.markerWidth + '"]')
    : document.querySelector('#widths .wd[data-width="' + q.lineWidth + '"]')
  const width = wBtn ? wBtn.title.replace('蛍光ペン ', '') : ''
  if (p.tool === 'blur') return 'ぼかし・' + width
  return color + '・' + tool + '・' + width
}

// ボタンの見た目は「その道具の絵を、その色で」。道具の絵はツールバーのものを写して使う
function renderPresets() {
  favBtns.forEach((b, i) => {
    const p = presets[i]
    b.textContent = ''
    b.hidden = !p
    if (!p) return
    const n = document.createElement('b')
    n.textContent = String(i + 1)
    b.appendChild(n)
    const svg = document.querySelector('.tool[data-tool="' + p.tool + '"] svg')
    if (svg) b.appendChild(svg.cloneNode(true))
    b.style.setProperty('--c', p.tool === 'spot' || p.tool === 'blur' ? 'var(--fg)' : p.color)
    b.classList.toggle('halo', p.tool === 'text' && (p.deco === 'white' || p.deco === 'white-shadow'))
    b.classList.toggle('dark', p.tool !== 'spot' && p.tool !== 'blur' && luminance(p.color) < 0.12)
    b.title = (i + 1) + '：' + describePreset(p)
      + '\nクリック（またはキー ' + (i + 1) + '）でこの書き方に持ち替え'
      + '\nCtrl+クリックで、いまの書き方をここに登録'
  })
  syncPresetUi()
}

function setPresets(list) {
  presets = Array.isArray(list)
    ? list.slice(0, 4).map((p) => (p && PRESET_TOOLS.includes(p.tool) && typeof p.color === 'string' ? p : null))
    : []
  renderPresets()
}

// いまの道具と書き方がお気に入りと同じなら、そのボタンを光らせる
function syncPresetUi() {
  favBtns.forEach((b, i) => {
    const p = presets[i]
    const on = !!p && !state.selectedId && p.tool === state.tool
      && Object.entries(presetPatch(p)).every(([k, v]) => String(state[k]).toLowerCase() === String(v).toLowerCase())
    b.classList.toggle('on', on)
  })
}

// 押したら、その道具に持ち替えて書き方を一度に切り替える。
// 図形を選んでいれば applyStyle がその図形にも当てる（入力中の文字は確定させて、選んだ状態にしてから当てる）
function applyPreset(i) {
  const p = presets[i]
  if (!p || drag || pending || pendingCrop || pendingCut) return
  commitText()
  applyStyle(presetPatch(p))
  setTool(p.tool)
}

// いまの書き方。図形を選んでいればその図形の書き方、無ければ持っている道具と今の設定
function currentStyle() {
  const sel = byId(state.selectedId)
  const tool = sel ? kindOf(sel) : state.tool
  if (!PRESET_TOOLS.includes(tool)) return null
  const marker = tool === 'marker'
  const p = {
    tool,
    color: marker ? state.markerColor : state.color,
    lineWidth: marker ? state.markerWidth : state.lineWidth,
    fontSize: state.fontSize,
    deco: state.deco,
    halo: state.halo,
  }
  if (sel) {
    if (sel.color) p.color = sel.color
    if (sel.type !== 'text' && sel.type !== 'step' && sel.width) p.lineWidth = sel.width
    if (sel.fontSize) p.fontSize = sel.fontSize
    if (sel.type === 'text') {
      if (DECOS.includes(sel.deco)) p.deco = sel.deco
      if (Number(sel.halo) > 0) p.halo = Number(sel.halo)
    }
  }
  p.color = String(p.color).toLowerCase()
  return p
}

// 登録は Ctrl+クリック。右クリックは、編集画面では「図形を消す」操作なので使わない（紛らわしいため）
function registerPreset(i) {
  commitText()
  const p = currentStyle()
  if (!p) {
    toast('先に道具（文字・矢印・四角など）を選ぶか、図形を選んでから Ctrl+クリックしてください')
    return
  }
  presets[i] = p
  renderPresets()
  window.api.send('app:setStylePreset', { index: i, preset: p })
  toast('お気に入り ' + (i + 1) + ' に「' + describePreset(p) + '」を登録しました')
}

favBtns.forEach((b, i) => {
  b.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey) registerPreset(i)
    else applyPreset(i)
  })
})

// 別の編集画面で登録し直したとき、こちらの4つもそろえる（古い4つのまま登録して上書きし合わないように）
window.api.on('editor:stylePresets', setPresets)

document.getElementById('btnLibrary').addEventListener('click', () => {
  flushLibrary()
  window.api.send('library:show')
})
// 撮り直しは新しい1枚として開く。書き込みは引き継がないので、この絵のぶんは先に履歴へ流しておく
document.getElementById('btnRetake').addEventListener('click', () => {
  if (!replaceMenu.hidden) { replaceMenu.hidden = true; return }
  // 範囲で撮った絵だけ「同じ範囲」が使える
  replaceMenu.querySelectorAll('[data-how="retake"], [data-how="sameRegion"]').forEach((x) => { x.hidden = !canRetake })
  const r = document.getElementById('btnRetake').getBoundingClientRect()
  replaceMenu.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 350)) + 'px'
  replaceMenu.style.top = (r.bottom + 4) + 'px'
  replaceMenu.hidden = false
})
document.getElementById('btnFocus').addEventListener('click', () => toggleFocus())
// 浮かせるのは見えている絵そのもの（仕上げの余白・影は付けない）。
// 画角の左上も渡すと、本体が撮った位置にぴったり重ねて出す（切り抜き・はみ出しがあってもずれない）
document.getElementById('btnPin').addEventListener('click', () => {
  if (!state.img) return
  commitText()
  flushLibrary()
  const v = view()
  // 位置は撮ったときの絵の座標で渡す（本体は撮った場所に重ねるのに使う。大きさを変えた絵でも左上をそこに合わせる）
  window.api.send('editor:pin', { dataUrl: exportCanvas().toDataURL('image/png'), x: v.x / state.scale, y: curToOrig(cutNow(), v.y, false) })
})
document.getElementById('btnResize').addEventListener('click', () => openResize())
document.getElementById('btnUndo').addEventListener('click', undo)
document.getElementById('btnRedo').addEventListener('click', redo)
document.getElementById('btnCopy').addEventListener('click', () => doCopy())
document.getElementById('btnSave').addEventListener('click', () => doSave(false))
document.getElementById('btnSaveAs').addEventListener('click', () => doSave(true))
document.getElementById('btnSplit').addEventListener('click', () => doSplitSave())
document.getElementById('btnZoomIn').addEventListener('click', () => zoomStep(1))
document.getElementById('btnZoomOut').addEventListener('click', () => zoomStep(-1))
document.getElementById('btnZoom100').addEventListener('click', () => setZoom(1, false))
document.getElementById('btnZoomFit').addEventListener('click', () => setZoom(1, true))

// 太さの欄は、道具や選んだ図形で中身（太さ・蛍光ペンの太さ・文字の大きさ）が入れ替わる。
// 幅が変わるとツールバーの折り返しが変わって絵が上下にずれるので、いちばん広い中身の幅を先に確保しておく
function reserveOptsWidth() {
  const opts = document.getElementById('opts')
  const groups = ['widths', 'markerWidths', 'fonts'].map((id) => document.getElementById(id))
  const keep = groups.map((g) => g.hidden).concat(fontDecoEl.hidden, fontHaloEl.hidden)
  const keepPicks = [lineDashEl.hidden, rectRadiusEl.hidden, zoomKEl.hidden]
  const fmtBtn = document.getElementById('btnFormat')
  const keepFmt = fmtBtn.hidden
  opts.style.minWidth = ''
  fontDecoEl.hidden = false
  fontHaloEl.hidden = false
  fmtBtn.hidden = false
  // 太さの欄でいちばん広くなるのは四角（線の種類＋角の丸み）。倍率はそれより狭いので測らない
  lineDashEl.hidden = false
  rectRadiusEl.hidden = false
  zoomKEl.hidden = true
  let w = 0
  for (const g of groups) {
    for (const x of groups) x.hidden = x !== g
    w = Math.max(w, opts.getBoundingClientRect().width)
  }
  groups.forEach((g, i) => { g.hidden = keep[i] })
  fontDecoEl.hidden = keep[3]
  fontHaloEl.hidden = keep[4]
  ;[lineDashEl.hidden, rectRadiusEl.hidden, zoomKEl.hidden] = keepPicks
  fmtBtn.hidden = keepFmt
  opts.style.minWidth = Math.ceil(w) + 'px'
}

function updateUi() {
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === state.tool))
  const curColor = state[colorKey()]
  document.querySelectorAll('.sw[data-color]').forEach((b) => {
    b.classList.toggle('on', b.dataset.color.toLowerCase() === curColor.toLowerCase())
  })
  const pick = document.getElementById('colorPick')
  if (pick.value.toLowerCase() !== curColor.toLowerCase()) pick.value = curColor
  document.querySelectorAll('#widths .wd').forEach((b) => b.classList.toggle('on', Number(b.dataset.width) === state.lineWidth))
  document.querySelectorAll('#markerWidths .wd').forEach((b) => b.classList.toggle('on', Number(b.dataset.width) === state.markerWidth))
  fontSizeEl.value = String(state.fontSize)
  fontDecoEl.value = state.deco
  fontHaloEl.value = String(state.halo)
  finishEl.value = state.finish
  document.getElementById('btnFinishView').hidden = state.finish === 'none'

  const sel = byId(state.selectedId)
  // 太さ・文字の欄は、選んでいる図形（無ければ持っている道具）に合わせて1種類だけ出す。
  // 2種類同時に出ると reserveOptsWidth() で取った幅を超え、ツールバーの段が増えて絵が下へずれる
  const kind = sel ? kindOf(sel) : state.tool
  // 文字サイズは、文字・吹き出しと連番マーカー（丸の大きさ）で使う
  const textMode = kind === 'text'
  document.getElementById('fonts').hidden = !(textMode || kind === 'bubble' || kind === 'step')
  // 飾りは文字だけのもの。吹き出し（白い地に載る）と連番マーカーのときは出さない
  fontDecoEl.hidden = !textMode
  // フチの太さは、フチが出る飾りを選んでいるときだけ意味がある
  fontHaloEl.hidden = !textMode || state.deco === 'shadow' || state.deco === 'none'
  // 書式は文字と吹き出しのとき（番号は丸の中の数字なので書式を持たない）
  document.getElementById('btnFormat').hidden = !(textMode || kind === 'bubble')
  if (!fmtPanel.hidden) syncFmt()
  // 文字・吹き出しと連番マーカーは線の太さを使わないので出さない（吹き出しの縁は文字の大きさで決まる）。
  // 蛍光ペンは専用の太さを出す。スポットライトの暗さは固定なので、太さも出さない
  document.getElementById('widths').hidden = kind === 'text' || kind === 'bubble' || kind === 'step' || kind === 'marker' || kind === 'spot'
  document.getElementById('markerWidths').hidden = kind !== 'marker'
  // 線の種類は四角・丸・直線・矢印、角の丸みは四角、倍率は拡大鏡のときだけ。選んでいる図形があればその値を出す
  lineDashEl.hidden = !DASH_TYPES.has(kind)
  rectRadiusEl.hidden = kind !== 'rect'
  zoomKEl.hidden = kind !== 'zoom'
  lineDashEl.value = sel && DASH_TYPES.has(sel.type) ? (sel.dash || 'solid') : state.lineDash
  rectRadiusEl.value = String(sel && sel.type === 'rect' ? nearest(RECT_RADII, sel.radius || 0) : state.rectRadius)
  zoomKEl.value = String(sel && sel.type === 'zoom' ? nearest(ZOOM_FACTORS, zoomScale(sel)) : state.zoomK)

  // 縦長のときだけ「分割保存」を出す（ふつうの絵では使わないため）
  const split = document.getElementById('btnSplit')
  const tall = view().w > 0 && isTallImage()
  split.hidden = !tall
  if (tall) split.textContent = '分割保存（' + splitPieces().length + '枚）'

  document.getElementById('btnUndo').disabled = state.undo.length === 0
  document.getElementById('btnRedo').disabled = state.redo.length === 0
  const v = view()
  document.getElementById('stSize').textContent = Math.round(v.w) + ' × ' + Math.round(v.h) + ' px'
    + (isWidened() ? '（はみ出したぶんを足しています）' : '')
  // 倍率はボタンの中に出す（サイズ表示に足すと下の帯が最小幅に収まらない）
  const rb = document.getElementById('btnResize')
  rb.classList.toggle('on', state.scale !== 1)
  rb.textContent = state.scale !== 1 ? 'サイズ ' + pctText(state.scale) : 'サイズ'
  document.getElementById('stZoom').textContent = Math.round(state.zoom * 100) + '%'
  const focusBtn = document.getElementById('btnFocus')
  focusBtn.textContent = state.focus ? '集中を解除' : '集中'
  focusBtn.classList.toggle('primary', state.focus)
  syncPresetUi()
  updateTip()
  syncAspect()
}

// 「保存」を押すと何が起きるかを、その時の状態に合わせて出す
function updateTip() {
  const tip = document.getElementById('stTip')
  if (!state.savedPath) { tip.textContent = '保存先に書き出せませんでした（「保存」でやり直せます）'; return }
  const what = (state.shapes.length || isCropped()) ? '書き込み'
    : state.cuts.length ? '省略'
    : state.scale !== 1 ? 'サイズ変更'
    : state.pad ? '余白' : '仕上げ（' + FINISH_LABELS[state.finish] + '）'
  tip.textContent = needsExport()
    ? what + 'は「保存」で ' + baseNameOf(state.savedPath) + '_書き込み.png として別に出ます（元の絵はそのまま）'
    : '保存済み： ' + fileNameOf(state.savedPath)
}

// ---------------------------------------------------------------- 保存・コピー

function toast(msg, filePath) {
  toastMsg.textContent = msg
  toastAction.hidden = !filePath
  toastAction.onclick = filePath ? () => window.api.send('app:reveal', filePath) : null
  toastEl.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toastEl.hidden = true }, 4200)
}

async function doCopy() {
  commitText()
  const r = await window.api.invoke('app:copy', exportPNG())
  if (r && r.ok) {
    state.copied = true
    toast('クリップボードにコピーしました' + (state.finish !== 'none' ? '（' + FINISH_LABELS[state.finish] + '）' : ''))
  } else {
    toast('コピーに失敗しました')
  }
}

// 撮った時点でもう保存されている。ここでやるのは
//   書き込みがあるとき … 焼いた絵を「_書き込み.png」として別に出す（元の絵はそのまま）
//   名前を付けるとき   … 元の絵をその名前へ動かす（増やさない）
// 済んだらそのまま閉じる。失敗・名前のダイアログをやめたときは、やり直せるように閉じない。
// 保存できたときは、本体が Ctrl+C と同じ絵をクリップボードにも入れている（r.copied）。
async function doSave(saveAs) {
  commitText()
  flushLibrary()
  const r = await window.api.invoke('app:save', {
    dataUrl: exportPNG(),
    saveAs: !!saveAs,
    // 仕上げだけのときも「書き込みあり」として扱う。元の絵と違う絵なので、原本を動かさず別名で出す
    edited: needsExport(),
    libraryId: state.libraryId,
  })
  if (!r || r.canceled) return
  if (!r.ok) { toast('保存に失敗しました： ' + (r.error || '')); return }

  state.dirty = false
  if (r.moved) state.savedPath = r.path
  // 保存は済んでいるので、コピーだけ失敗したときは閉じずに知らせる（閉じるとお知らせが見えない）。押し直せばよい
  if (!r.copied) { toast('保存はできましたが、クリップボードへのコピーに失敗しました'); return }
  // 書き込みが無いときは撮った時のファイルがそのまま残っているので、閉じるだけでよい
  requestClose()
}

function fileNameOf(p) {
  return String(p || '').split(/[\\/]/).pop()
}

// 拡張子を外したファイル名
function baseNameOf(p) {
  return fileNameOf(p).replace(/\.[^.]+$/, '')
}

// ---------------------------------------------------------------- キーボード

// Ctrl と一緒に押した ＋／− の向き。キーの位置で見る（日本語配列の ＋ は「;」の位置で、Shift の有無で文字が変わるため）
function sizeKeyDir(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return 0
  if (e.code === 'Semicolon' || e.code === 'Equal' || e.code === 'NumpadAdd') return 1
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') return -1
  return 0
}

window.addEventListener('keydown', (e) => {
  const sizeDir = sizeKeyDir(e)
  if (sizeDir && rzDlg.hidden) { e.preventDefault(); stepSize(sizeDir); return }
  if (e.target === textEdit) {
    if (e.key === 'Escape') { e.preventDefault(); cancelText() }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitText() }
    return
  }

  // 大きさのダイアログを出している間は、道具の持ち替えなどのキーを効かせない（数字を打つとき「V」などで道具が変わるため）
  if (!rzDlg.hidden) {
    if (e.key === 'Escape') { e.preventDefault(); closeResize() }
    // 余白の欄で Enter を押したときは余白を付ける（大きさを変えるのではなく）
    else if (e.key === 'Enter' && e.target && e.target.closest && e.target.closest('#padBox')) { e.preventDefault(); document.getElementById('padApply').click() }
    else if (e.key === 'Enter') { e.preventDefault(); rzApply() }
    return
  }

  const mod = e.ctrlKey || e.metaKey

  if (mod && e.altKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); doSave(true); return }
  if (mod && !e.altKey) {
    const k = e.key.toLowerCase()
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return }
    if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); return }
    if (k === 'c') { e.preventDefault(); if (!copyShape() && !copyRegion()) doCopy(); return }
    if (k === 'v') { e.preventDefault(); paste(); return }
    if (k === 's') { e.preventDefault(); doSave(false); return }
    if (k === '0') { e.preventDefault(); setZoom(1, false); return }
    if (k === '9') { e.preventDefault(); setZoom(1, true); return }
    return
  }
  if (e.altKey) return

  // 数字キー 1〜4 は書き方のお気に入り。プルダウンにいるときは、そちらの項目選びに譲る
  if (/^[1-4]$/.test(e.key)) {
    if (e.target && (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT')) return
    e.preventDefault()
    applyPreset(Number(e.key) - 1)
    return
  }

  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (!state.selectedId) return
    e.preventDefault()
    const before = beginChange()
    removeShape(state.selectedId)
    commitChange(before)
    updateUi()
    draw()
    return
  }

  if (e.key === 'Escape') {
    e.preventDefault()
    if (hideFinishPreview()) return
    if (region) { region = null; draw() }
    else if (state.selectedId) { state.selectedId = null; updateUi(); draw() }
    else if (state.focus) toggleFocus()
    else requestClose()
    return
  }

  if (e.key.startsWith('Arrow') && state.selectedId) {
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    const s = byId(state.selectedId)
    const before = beginChange()
    if (e.key === 'ArrowLeft') moveShape(s, -step, 0)
    if (e.key === 'ArrowRight') moveShape(s, step, 0)
    if (e.key === 'ArrowUp') moveShape(s, 0, -step)
    if (e.key === 'ArrowDown') moveShape(s, 0, step)
    commitChange(before)
    draw()
    return
  }

  if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleFocus(); return }

  const tools = {
    v: 'select', h: 'hand', r: 'rect', e: 'ellipse', a: 'arrow', l: 'line', p: 'pen', m: 'marker',
    t: 'text', u: 'bubble', n: 'step', b: 'blur', s: 'spot', z: 'zoom', c: 'crop', x: 'cut', k: 'brace',
  }
  const t = tools[e.key.toLowerCase()]
  if (t) { e.preventDefault(); setTool(t) }
})

// ---------------------------------------------------------------- 終了

// 閉じる前に、まだ送っていない書き込みを履歴へ流し込む。
// 履歴に必ず残るので「保存しますか？」は聞かない。
function requestClose() {
  try {
    commitText()
    flushLibrary()
  } catch (err) {
    console.error(err)   // 何かあっても閉じられなくなるほうが困るので、そのまま閉じる
  }
  window.api.send('app:closeWindow')
}

window.addEventListener('resize', () => {
  if (editingShape) positionTextEditor()
  layout()
  draw()
})

// ---------------------------------------------------------------- 起動

window.api.on('editor:title', (t) => {
  document.getElementById('titleText').textContent = String(t || '')
})

window.api.on('editor:init', (d) => {
  state.color = d.color || state.color
  state.markerColor = d.markerColor || state.markerColor
  state.lineWidth = nearest(WIDTHS, d.lineWidth || state.lineWidth)
  state.markerWidth = nearest(MARKER_WIDTHS, d.markerWidth || state.markerWidth)
  state.fontSize = nearest(FONT_SIZES, d.fontSize || state.fontSize)
  state.deco = DECOS.includes(d.deco) ? d.deco : state.deco
  state.halo = nearest(HALOS.map((h) => h.v), Number(d.halo) || state.halo)
  state.finish = FINISHES.includes(d.finish) ? d.finish : 'none'
  state.lineDash = LINE_DASHES.includes(d.lineDash) ? d.lineDash : 'solid'
  state.rectRadius = RECT_RADII.includes(d.rectRadius) ? d.rectRadius : 0
  state.zoomK = ZOOM_FACTORS.includes(d.zoomK) ? d.zoomK : 2
  setPresets(d.stylePresets)
  rzLast = d.resizeLast || null
  padLast = cleanPad(d.padLast)
  state.libraryId = d.libraryId || null
  state.savedPath = d.savedPath || null
  state.focus = !!d.focus
  state.dataUrl = d.dataUrl || ''
  document.body.classList.toggle('focus', state.focus)
  // 撮り直しは範囲選択で撮った絵だけ（全画面・スクロール撮影・取り込んだ絵は範囲を覚えていない）。
  // 差し替えは履歴にある絵ならどれでもできるので、ボタンは履歴の絵なら出す
  canRetake = !!d.canRetake
  document.getElementById('btnRetake').hidden = !d.libraryId || !!d.background || !!d.exportOnly
  if (TEXT_FACES[d.textFace]) state.textFace = d.textFace
  if (typeof d.textBold === 'boolean') state.textBold = d.textBold
  if (typeof d.textItalic === 'boolean') state.textItalic = d.textItalic
  if (typeof d.textUnderline === 'boolean') state.textUnderline = d.textUnderline
  if (TEXT_ALIGNS.includes(d.textAlign)) state.textAlign = d.textAlign

  // 集中モードの出入りで窓を作り直したときは、履歴より新しい「画面側の今の状態」で上書きする
  const carry = d.carry || null
  if (carry) {
    if (carry.color) state.color = carry.color
    if (carry.markerColor) state.markerColor = carry.markerColor
    if (carry.lineWidth) state.lineWidth = nearest(WIDTHS, carry.lineWidth)
    if (carry.markerWidth) state.markerWidth = nearest(MARKER_WIDTHS, carry.markerWidth)
    if (carry.fontSize) state.fontSize = nearest(FONT_SIZES, carry.fontSize)
    if (DECOS.includes(carry.deco)) state.deco = carry.deco
    if (Number(carry.halo) > 0) state.halo = nearest(HALOS.map((h) => h.v), Number(carry.halo))
    if (FINISHES.includes(carry.finish)) state.finish = carry.finish
    if (LINE_DASHES.includes(carry.lineDash)) state.lineDash = carry.lineDash
    if (RECT_RADII.includes(carry.rectRadius)) state.rectRadius = carry.rectRadius
    if (ZOOM_FACTORS.includes(carry.zoomK)) state.zoomK = carry.zoomK
    if (carry.savedPath) state.savedPath = carry.savedPath
    state.copied = !!carry.copied
  }
  document.getElementById('colorPick').value = state.color

  const img = new Image()
  img.onload = () => {
    state.orig = img
    origPixels = null
    scaledCache.clear()
    cutCache.clear()
    // 大きさを変えた・省略した絵は、図形も切り抜きもその絵の座標なので、先に絵を同じ形にしておく。
    // 集中モードの出入りでは、履歴より新しい carry のほうを使う
    const want = carry && typeof carry.scale === 'number' ? carry.scale : Number(d.scale)
    const cuts = cleanCuts(carry && Array.isArray(carry.cuts) ? carry.cuts : d.cuts)
    try { useImage(validScale(want) ? want : 1, cuts) } catch (err) { console.error('絵を作り直せませんでした:', err); useImage(1, []) }
    state.crop = { x: 0, y: 0, w: state.imgW, h: state.imgH }

    // 履歴から開き直したときは、前に描いた図形をそのまま復活させる（焼き込んでいないので動かせる）。
    // 集中モードの出入りでは、履歴より新しい carry のほうを使う（図形を全部消した直後も合わせるため）
    const from = (carry && Array.isArray(carry.shapes)) ? carry : d
    if (Array.isArray(from.shapes) && from.shapes.length) {
      state.shapes = from.shapes
      for (const s of state.shapes) if (s.id >= nextId) nextId = s.id + 1
    }
    if (from.crop && from.crop.w > 0 && from.crop.h > 0) state.crop = from.crop
    state.pad = cleanPad(from.pad)

    // 履歴パネルの Ctrl+C 用の見えない窓。Ctrl+C と同じ exportPNG() で書き出して返すだけ（窓は本体が捨てる）
    // 画角の左上（元の絵の座標）も返す。浮かせるとき、撮った位置にぴったり重ねるのに使う
    if (d.exportOnly) {
      Promise.all([document.fonts.ready, imagesReady()]).then(() => {
        const v = view()
        window.api.send('editor:exported', { dataUrl: exportPNG(), x: v.x / state.scale, y: curToOrig(cutNow(), v.y, false) })
      })
      return
    }

    setTool((carry && carry.tool) || 'rect')
    reserveOptsWidth()
    layout()
    draw()
    if (d.addShapes) addShapesFromMain(d.addShapes)
    if (carry && carry.privNotice) showPrivNotice(carry.privNotice)
    else if (d.privNotice) {
      showPrivNotice(d.privNotice)
      // 見えない窓でぼかしてから出した編集画面。撮ったばかりの絵なので、ぼかしは全部自動で置いたもの
      flashBlurs(state.shapes.filter((s) => s.type === 'blur').map((s) => s.id))
    }
    if (d.replaced) toast('下の絵を差し替えました（書き込みはそのまま。前の絵は保存先に残っています）')
    afterOpen(d, carry)
    // プルダウンの幅は字の形が読み込まれてから決まるので、そろったら測り直す
    document.fonts.ready.then(() => { reserveOptsWidth(); layout(); draw() })
  }
  img.src = d.dataUrl
})

// 開いたあとに裏で続けること。撮った直後は「クリップボードへ → 自動ぼかし → ぼかしたら入れ替え」の順。
// 自動ぼかしの読み取りは大きい絵だと数秒かかるので、コピーはそれを待たない（待つと、貼ったときに前の中身が出る）。
// ぼかす所があったときだけ、クリップボードがまだその絵のままなら、ぼかした絵に入れ替える。
// background は、撮った直後に編集画面を出さない設定のときの見えない窓。済んだら履歴へ書いて本体に知らせる
async function afterOpen(d, carry) {
  try {
    await imagesReady()
    const mode = !carry && (d.copyMode === 'image' || d.copyMode === 'imagePath') ? d.copyMode : ''
    let auto = false   // 撮った直後のコピーが入ったか
    if (mode && d.copied) {
      // 仕上げも図形も無い絵は、本体が撮った瞬間に入れてある
      auto = state.copied = true
      if (!d.background) toast(copiedMsg(mode))
    } else if (mode) {
      auto = await copyAfterCapture(mode, !!d.background)
    }
    let blurred = 0
    if (d.autoBlur || (carry && carry.findPrivate)) blurred = await findPrivate(false)
    if (blurred > 0 && auto) {
      const r = await window.api.invoke('app:copyCaptured', { dataUrl: exportPNG(), path: state.savedPath, mode, replace: true })
      if (r && r.ok) showPrivNotice(privMsg(blurred) + '（クリップボードの絵も、ぼかした絵に入れ替えました。入れ替える前に貼った絵には、ぼかしが入っていません）')
    }
    if (d.background) {
      flushLibrary()
      window.api.send('editor:backgroundDone', { blurred, notice: privNoticeEl.hidden ? '' : privNoticeMsg.textContent })
    }
  } catch (err) {
    console.error('撮った直後の処理に失敗:', err)
    if (d.background) window.api.send('editor:backgroundDone', { blurred: 0, error: String(err) })
  }
}

// 描いている・打っている最中でないときまで待つ（whenIdle の Promise 版）
function idle() { return new Promise((resolve) => whenIdle(resolve)) }

function copiedMsg(mode) { return '撮った絵をクリップボードに入れました' + (mode === 'imagePath' ? '（ファイルの場所も）' : '') }

// 入れたら true
async function copyAfterCapture(mode, quiet) {
  await idle()
  // 自分で先にコピーしていたら、それを上書きしない
  if (state.copied) return false
  const r = await window.api.invoke('app:copyCaptured', { dataUrl: exportPNG(), path: state.savedPath, mode })
  if (!r || !r.ok) return false
  state.copied = true
  if (!quiet) toast(copiedMsg(mode))
  return true
}

// 道具を出すかどうかは本体側がカーソルの実位置で決めて送ってくる。
// 画面側の mouseleave は、窓の枠ぎわや「つかんで動かす」領域の上を通ると取りこぼす
window.api.on('editor:ui', (on) => {
  document.body.classList.toggle('ui', !!on)
})

window.api.on('editor:requestClose', requestClose)
window.api.on('editor:toast', (msg) => toast(String(msg || '')))

// 本体が見つけた「違い」の四角を足す（履歴の「違いに赤枠を付ける」）。
// 1回の変更として積むので Ctrl+Z でまとめて消せ、commitChange が履歴とサムネイルにも書き戻す。
// 切り抜きの外に出るぶんは内側に詰める（外に出た図形は画角を広げて「切り抜けない」に戻るため）。
// 線は太さの半分だけ座標の外へ出る（shapeBounds）ので、そのぶん内へ寄せて線の外側を端に合わせる
function addShapesFromMain(d) {
  if (!d || !Array.isArray(d.shapes) || !state.img) return
  commitText()
  const c = state.crop
  const before = beginChange()
  let added = 0
  // 本体が見つける違いは撮ったときの絵の座標。大きさを変えた・省略した絵なら今の座標に直す（線の太さはそのまま）
  for (const s0 of d.shapes) {
    const r = origRectToCur(norm(s0))
    const s = Object.assign({}, s0, { x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h })
    const half = (s.width || 0) / 2
    const x1 = Math.max(Math.min(s.x1, s.x2), c.x + half)
    const y1 = Math.max(Math.min(s.y1, s.y2), c.y + half)
    const x2 = Math.min(Math.max(s.x1, s.x2), c.x + c.w - half)
    const y2 = Math.min(Math.max(s.y1, s.y2), c.y + c.h - half)
    if (x2 - x1 < 4 || y2 - y1 < 4) continue
    state.shapes.push(Object.assign({}, s, { id: nextId++, x1, y1, x2, y2 }))
    added++
  }
  state.selectedId = null
  commitChange(before)
  updateUi()
  draw()
  toast(added ? added + ' か所に枠を付けました（ふつうの四角なので、消す・動かす・色を変えるができます）'
    : '違いは切り抜いた範囲の外だけでした')
}

window.api.on('editor:addShapes', addShapesFromMain)

// ---------------------------------------------------------------- 個人情報の自動ぼかし

const privNoticeEl = document.getElementById('privNotice')
const privNoticeMsg = document.getElementById('privNoticeMsg')
const btnAutoBlur = document.getElementById('btnAutoBlur')
// 自動で置くぼかしの太さ。既定の太さ4（約10pxのモザイク）だと小さい字は形が残るので、粗い段階を使う
const AUTO_BLUR_WIDTH = 12
let privScanning = false

function privMsg(n) { return '個人情報・APIキーらしきものを' + n + 'か所見つけてぼかしました。見落としが必ずあるので、必ず自分の目でも確認してください。' }

function showPrivNotice(msg) {
  privNoticeMsg.textContent = msg
  privNoticeEl.hidden = false
}
document.getElementById('privNoticeClose').addEventListener('click', () => { privNoticeEl.hidden = true })

// 描いている・文字を打っている最中に図形を足すと、その操作の「元に戻す」やドラッグの途中の状態と混ざるので、終わるまで待つ
function whenIdle(fn) {
  if (drag || pending || pendingCrop || pendingCut || editingShape) { setTimeout(() => whenIdle(fn), 250); return }
  fn()
}

// 文字を読むのは本体（Windows の文字読み取り）。読んでいる間も編集は続けられる。
// manual はボタンから押したとき。自動のときは、失敗しても見つからなくても何も出さない。
// 読んでいる間のボタンの文字は「自動ぼかし」より短くする（長くすると下の帯が1行に収まらず、右端の倍率が窓の外に出る）
// 置いたぼかしの数を返す（撮った直後の処理が、置き終わるまで待ってからコピーするため）
async function findPrivate(manual) {
  if (privScanning || !state.img) return 0
  if (!state.libraryId) { if (manual) toast('この絵は読み取れません'); return 0 }
  privScanning = true
  btnAutoBlur.disabled = true
  btnAutoBlur.textContent = '確認中…'
  let r = null
  try { r = await window.api.invoke('editor:findPrivate') } catch (_) { r = null }
  privScanning = false
  btnAutoBlur.disabled = false
  btnAutoBlur.textContent = '自動ぼかし'
  if (!r || !Array.isArray(r.boxes)) { if (manual) toast('文字を読み取れませんでした'); return 0 }
  await idle()
  return placePrivateBlurs(r.boxes, manual)
}

// 見つかった四角にぼかしを置く。ふつうのぼかし（blur）なので、動かす・消す・Ctrl+Z 1回でまとめて戻すができる。
// 読んでいる間に切り抜いたときは、今の切り抜き範囲の中だけに置く（外に出すと画角が広がって切り抜けなくなるため）。
// すでにぼかしてある所には重ねない（手で置いたぼかしや、前に自動で置いたものを増やさないため）
function placePrivateBlurs(boxes, manual) {
  if (!state.img) return 0
  const c = state.crop
  const blurs = state.shapes.filter((sh) => sh.type === 'blur').map(norm)
  const before = beginChange()
  let added = 0
  const placed = []
  // 読み取りは保存先の元の絵で行うので、四角は撮ったときの座標。大きさを変えた・省略した絵なら今の座標に直す
  // （抜いた帯の中の文字は高さ 0 になり、下で飛ばされる）
  for (const b0 of boxes) {
    const b = origRectToCur(b0)
    const x1 = Math.max(b.x, c.x), y1 = Math.max(b.y, c.y)
    const x2 = Math.min(b.x + b.w, c.x + c.w), y2 = Math.min(b.y + b.h, c.y + c.h)
    if (x2 - x1 < 4 || y2 - y1 < 4) continue
    const area = (x2 - x1) * (y2 - y1)
    let covered = 0
    for (const r of blurs) {
      const ow = Math.min(x2, r.x + r.w) - Math.max(x1, r.x)
      const oh = Math.min(y2, r.y + r.h) - Math.max(y1, r.y)
      if (ow > 0 && oh > 0) covered += ow * oh
    }
    if (covered >= area * 0.8) continue
    const s = {
      id: nextId++, type: 'blur', color: state.color, width: AUTO_BLUR_WIDTH, fontSize: state.fontSize,
      x1, y1, x2, y2,
    }
    state.shapes.push(s)
    blurs.push(norm(s))
    placed.push(s.id)
    added++
  }
  if (!added) {
    if (manual) toast('新しく見つかったものはありませんでした（見落としはあるので、自分の目でも確認してください）')
    return 0
  }
  commitChange(before)
  updateUi()
  draw()
  flashBlurs(placed)
  // 読み終わる前にコピーしていたら、クリップボードの絵にはぼかしが入っていない
  showPrivNotice(privMsg(added)
    + (state.copied ? '（ぼかす前にコピーした絵にはぼかしが入っていません。もう一度コピーしてください）' : ''))
  return added
}

btnAutoBlur.addEventListener('click', () => findPrivate(true))
