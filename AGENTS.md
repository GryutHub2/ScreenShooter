# ScreenShooter — 変更時の注意

## 作業の締め（Codex・Claude Code 共通）
- IMPORTANT: 直したら毎回、頼まれなくても「README と `docs/manual.md` を直す → 記録（コミット）→ GitHub へ送る（プッシュ）」までを1セットでやる（2026-10-10 ユーザー決定。全体ルールの「プッシュは頼まれたときだけ」の例外）。公開されている手順書は GitHub 上の `docs/manual.md` なので、送るまでで公開分も直る。
- 機能・設定を足したら、同じ記録（コミット）で **README と `docs/manual.md` の両方**を直す。README は使い方に数行＋末尾の変更履歴に新しい世代（V◯◯と日付）を足し、3世代前は `<details>` の中へ1行に縮める。manual は該当の節と末尾「設定」の表。
- 手順書の GIF を撮る・撮り直すときは `.claude/skills/manual-shots/SKILL.md` を読む（Codex もここを読む）。`.agents/skills/` に写しを作らない（片方だけ直って食い違う）。
- 直していて罠に当たったら、このファイルの該当の節に1〜2行足す。

## 全体
- 起動はソース直実行（ショートカットが `node_modules/electron/dist/electron.exe` にこのフォルダを渡す）。ビルド不要。exe 化はしない（このPCは Smart App Control がオン）。
- 社内でチームで使うことも前提にしている（自分のパソコン専用ではない）。人に渡す・会社のパソコンで動く前提で作る。
- IMPORTANT: 自動起動は設定画面のチェックで、スタートアップ フォルダの `ScreenShooter.lnk` を作る・消す（2026-10-03 ユーザー決定。以前の「アプリでは面倒を見ない」から変更）。以前チェック1つで手で置いたショートカットを消す事故があったので、**動かすのはチェックを切り替えて保存したときだけ**（`autoStartChanged`）・**消すのはこのアプリを起動するもの（`launchesThisApp`）だけ**・**状態は設定ファイルに持たずフォルダの中身から毎回決める**。この3つを崩さない。試すときは `SCREENSHOOTER_STARTUP_DIR` に使い捨てフォルダを渡す。
- 自動起動をレジストリの `Run` で実現しない。デスクトップ（explorer）より先に走るので、**トレイ常駐のこのアプリは出てこないことがある**（実際に再起動で起動しなかった）。スタートアップ フォルダの `.lnk` だけを使う。
- ショートカットに渡すフォルダ名には**空白が入る**（`Claude Code`）。`args` は自分で二重引用符で囲む。囲まないと `C:\Users\<ユーザー名>\Claude` を渡したことになって空ウィンドウが出る。
- **単一インスタンス**。直したらトレイの「終了」で終わらせてから起動し直す。起動中のプロセスには反映されず、2つ目を起動しても撮影が始まるだけ。入れ替わったかは `electron.exe` の起動時刻（`Win32_Process` の `CreationDate`）で確かめる。
- IMPORTANT: 編集画面の `close` は図形を書き出すため `preventDefault()` する。**終了の途中で止めると `app.quit()` ごと取り消される**ので、`closed` で `app.isQuitting` なら `app.quit()` をやり直している。消すと「終了」を押しても常駐が残る。
- IMPORTANT: **窓の読み込みは必ず `loadGuarded()` を通す**（`win.loadFile()` を直に呼ばない）。Smart App Control が無署名の `electron.exe` の子プロセスをときどき弾き、**枠だけの真っ白な窓**が残るため。3回まで黙ってやり直し、駄目なら案内を出す。
- IMPORTANT: 画面への初期データは **`loadGuarded()` の `onReady` で渡す**。`once('did-finish-load')` だと読み込み直した2回目に届かず、**立ち直っても中身が空のまま**になる。
- `dialog.showMessageBoxSync` は使わない。押されるまで本体が丸ごと止まり、トレイもホットキーも効かなくなる。
- 「アプリを起動し直す」は `app.relaunch()` + `app.exit(0)`。`spawn` で自前に立て直すと、古い方が終わる前に2つ目が起動して `second-instance` で撮影が始まる（`relaunch` なら競合しないことを実測ずみ）。
- HTML に `style="..."` を書かない。各画面の CSP（`style-src 'self'`）で無効になり、色や太さが消える。CSS 側に `[data-color="..."]` などで持たせる。
- 座標は3種類ある。**CSS px**（オーバーレイ・編集画面の入力）、**画像の実ピクセル**（保存されるもの）、**DIP**（ウィンドウの位置・大きさ）。オーバーレイの換算は `scaleFactor` を使わず「画像サイズ ÷ ウィンドウ幅」の実測比で出す（画面ごとに拡大率が違っても合うため）。
- `desktopCapturer` の `thumbnailSize` は全ソース共通。解像度の違う画面が混ざると片方が引き伸ばされるので、実ピクセル数ごとに分けて呼ぶ（`grabAllDisplays`）。
- 編集画面の図形はすべて画像座標で持ち、描画時に `setTransform` でまとめて拡大する。図形側に倍率を掛けない。
- 例外は影（`shadowBlur` / `shadowOffset`）。**canvas の変換が効かない**ので、`drawText` だけは `getTransform().a` を自分で掛ける。掛けないと拡大表示のときだけ影の大きさが合わない。
- 文字の飾りの一覧は `editor.js` の `DECOS` と `main.js` の `TEXT_DECOS` の2か所にある。増やすなら両方（片方だけだと設定に保存されず、次に開いたとき戻る）。線の種類（`LINE_DASHES`）・四角の角の丸み（`RECT_RADII`）・拡大鏡の倍率（`ZOOM_FACTORS`）・余白の色（`PAD_COLORS`）も同じく2か所。
- 太さの欄（`#widths`）には線の種類・角の丸み・倍率の選択欄も入っている。`reserveOptsWidth()` は四角のとき（線の種類＋角の丸み）を最大として幅を取る。欄を足したら、幅 1230 と 1160 で全部の道具のツールバーが 97px（2段）のままか測る。
- `pointerdown` は**先頭で「置いたものの上か」を見て掴む**（切り抜きだけ素通し）。道具ごとの分岐に描き始めを足しても、図形の上ではそこへ届かない。文字の中身を直すのは `dblclick`。
- 枠のある文字（`box: true`）は、入力中は textarea が、確定後は `wrapLine()` が折り返す。**`#textEdit.box` に余白・縁を付けない**（幅が変わって、入力中と確定後で改行位置がずれる）。
- 描く・書き出す範囲は `state.crop` ではなく **`view()`**（切り抜き範囲＋はみ出した図形の外接）。`state.crop` は「ユーザーが切り抜いた範囲」だけを持つ。書き出し・座標変換で crop を直に使うと、はみ出した文字がまた切れる。
- ドラッグと文字入力のあいだは `freezeView()` で画角を止める。止めないと描いている最中に絵が伸び縮みして、入力欄の位置もずれる。
- 切り抜きのときは、範囲の外に丸ごと出た図形を消す。残すと `view()` がそのぶん広がって**切り抜けない**。
- 手で足した余白（`state.pad` / `meta.pad`）は、切り抜き範囲のまわりに付く**今の絵の px**。`view()` は `padRect()`（切り抜き＋余白）から広げる。大きさを変えたら余白も同じ倍率（`resizeTo`）。余白だけは色で塗る（`paintScene` の先頭で、切り抜き範囲の外側だけ）。
- はみ出しで増えた余白は塗らない（透明）。Screenpresso と同じ見え方にするため、編集画面ではチェック柄が透ける。そのため絵と「絵に属するもの」（ぼかし・スポットの膜・拡大鏡の中身）は `state.crop` で clip して描く。clip しないと、広がった所に切り抜いて捨てた絵が出る（ぼかしの `paintBounds` も crop との重なりだけ）。
- IMPORTANT: **原寸の絵は保存先フォルダの1個だけ。** 撮った瞬間に `addToLibrary()` がそこへ書き、履歴（`library\<id>\`）はサムネイルと `meta.json` しか持たない。履歴に `original.png` / `flat.png` を作り直すと「同じ絵が2箇所にある」に戻る（ユーザーがいちばん嫌がっていた状態）。
- 図形は**画像に焼き込まない**。焼くのは `exportPNG()`（コピーと `_書き込み.png` の書き出し）だけ。元の絵を上書きすると「あとから編集し直せる」が壊れるので、**書き込み版は必ず別名**（`editedPathFor()`）。
- 元の絵のありかを決めるのは `originalPath(meta)` だけ（`meta.file` → 古い履歴の `original.png` の順）。読むのも、履歴からドラッグで渡すのも必ずここを通す。**ユーザーが保存先のファイルを消すと履歴は開けない**。これは承知のうえの仕様なので、保険のコピーを足さない。
- 「名前を付けて保存」は、出す絵が原本と同じとき（書き込みも仕上げも無い＝`needsExport()` が偽）は**コピーではなく `moveFile()` で移動**する。`isEdited()` で判断すると、仕上げだけの絵で原本が動いて仕上げが消える。コピーにするとファイルが増える。別ドライブへは `renameSync` が通らないので、コピー＋削除に落ちる形は残す。
- 履歴の削除（`deleteEntry` / `prune`）で保存先のファイルは消さない。メニューのラベルにも「ファイルは残る」と書いてある。
- Google ドキュメント／スライドは貼った画像の**面積 2,500万ピクセル²が上限**で、超えると縮められる。長辺基準で縮むので、縦長の絵は横方向まで潰れる。スクロール撮影の絵はここに引っかかるので「分割保存」で逃がす（`DOC_MAX_AREA` / `DOC_MAX_ASPECT`）。
- 画面録画は `session.setDisplayMediaRequestHandler` を登録しないと**要求が全部断られる**（`init()` で登録）。録る画面はこちらで決めるので選択ダイアログは出さない。
- 音は `audio: 'loopback'`（パソコンで鳴っている音）。`request.audioRequested` のときだけ付ける。取り込めない環境もあるので、画面側は失敗したら音なしでやり直す。
- 音を入れるときは MIME も音つきのもの（`mp4a` / `opus` 入り）を選ぶ。映像だけの MIME を渡すと音のトラックが黙って捨てられる。
- MP4(H.264) は**縦横が偶数**でないと録れない。切り抜きの大きさは偶数に丸める（`record.js` の `outW`/`outH`）。
- 録画に使う `<video>` と `<canvas>` を `display:none` にしない。映像が流れなくなる。画面の外（`#work`）に置いて隠す。
- 録画の操作バーは `setContentProtection(true)` で録画から外す。撮る範囲の外に置いたうえでの二段構え。外すと操作バー自身が写る。
- GIF の LZW は「コードを出してから桁を増やす」順番でないと、読む側と足並みが崩れて壊れる（`lib/gif.js` の `lzw()`）。
- 減色の中央値分割は、**1色が画素の半分より多いと真ん中が見つからず片方が空の箱になる**（白い背景の画面はまさにこれ）。空の箱は分けられないので色が増えず、パレットが黒のまま残って絵が崩れる。`splitBox()` で必ず両方に1色は入れる。
- GIF の減色のテストは、**1色が半分以上を占める絵**で確かめる。色が散らばった絵だけだと上の壊れ方をすり抜ける。
- GIF の色の組（パレット）は**コマ間で使い回す**。1コマごとに選び直すと、動いていない所まで別の色に振り替わって画面全体がチラチラする（実測でちらつき 1.71 → 0.02）。合わなくなったときだけ組み直す（`REBUILD_ERR`）。
- 色の組を組み直したコマは**絵ぜんぶを書き直す**。変わった所だけだと、古い色のままの所と混ざって継ぎはぎになる。
- 網掛け（ディザ）は**画面の位置で決まる並び（`BAYER`）**を使う。誤差拡散にすると、少し動いただけで網目が全面的にずれて派手にチラつく。
- GIF の画質は**画素ごとの差では測れない**。網掛けは画素単位では悪化して見えるので、ぼかしてから比べる／コマ間のちらつきを測る、の2つで判断する。
- IMPORTANT: GIF の「色が薄い」を**彩度を足して直そうとしない**。色みのある所を重く数える／書き出す色を数%濃くする、の2つを実測付きで入れたが、**見た目はかえって悪くなり、ファイルも増えた**ので戻した（2026-09-10 ユーザー判断）。数値（彩度の比・赤みの落ち）は良くなるのに見た目は悪くなる。判断は必ず実物を見てもらう。
- 録画の確認画面は**出た瞬間に1回だけ**最前面へ上げて、`RECORD_FRONT_MS` 後に外す。Windows は裏で動いているアプリからの `focus()` を無視するので、いったん `alwaysOnTop` にしないと前に出ない。最前面のままにするとじゃまになるので必ず外す。`setSkipTaskbar(false)` は外さない（後ろに回ったときの戻り道）。
- GIF は前のコマと変わらない画素を透明にして書かない。比べる相手は `prev`（**書いた画素だけ更新した絵**）。今のコマを丸ごと `prev` にすると、許容差（`tolerance`）以下の小さな変化が積もっても書き直されず、色がずれたまま残る。色の組を選び直したコマは透明を使わない。
- 「容量優先」（`gifSize: 'small'`、`record.js` の `GIF_SMALL`）は網掛けなし・128 色。手順書の GIF は文字を読ませたいので、撮影の道具（`harness.js`）は `gifSize: 'quality'` を書く。
- `gifMaxWidth` は **0 が「縮めない」**。`settings.gifMaxWidth || 800` のように書くと 0 が既定値に化けて、勝手に縮む。
- 録画も止めた瞬間に保存先へ `meta.videoFile` / `meta.gifFile` として書く。動画と GIF は**同じ名前で拡張子だけ違う**（1回の録画だと分かるようにするため）。`recordingFile()` は古い履歴の `movie.*` にも落ちる。
- 履歴は `meta.kind === 'video'` が録画、無ければ画像。開き方・右クリックメニュー・サムネイルの見た目がここで分かれる。
- 設定画面は、チェックや選択を触った時点で `current` に取り込む（`LIVE`）。キーの欄を押すと `render()` が走って、取り込んでいない入力は元に戻る。
- 連番マーカーは番号を持たず、`stepNumber()` が並び順から毎回数える。番号をデータに持たせると、1つ消したときの振り直しが要る。
- 画面の見た目を測るテストは、実物と同じ `frame: false` でウィンドウを作る。枠付きだとタイトルバーのぶん中身が狭く測れて、通るはずのものが落ちる。窓の位置・大きさは `getBounds()` で測る（画面側の `outerWidth` / `screenX` は見えない縁の左右 7px 込みで合わない）。
- IMPORTANT: 履歴パネルは作った直後に **`fitBounds()`** で指定どおりに合わせ直す。拡大率 150% の画面では作った窓が数px 大きくなり、それを覚えると**開くたびに育つ**（実測 +4px／回）。
- 履歴からのコピー（Ctrl+C・右クリック）は `copyFromLibrary()` だけを通す。書き込み・切り抜きのある絵と、仕上げが「そのまま」以外のときは、見えない編集画面（`exportOnly`）に `exportPNG()` させる。描き方を main 側に真似て書かない。
- 履歴フォルダの削除は `lib/store.js` の `remove()` だけを通す。**ID の形（`20260910-014233-a7f3`）に一致し、かつ `meta.json` を持つフォルダ**しか消さない。ここを緩めると、ユーザーが library に置いた別のフォルダを巻き添えにする。
- 外の画像の取り込みは `importImage()` だけを通す。保存先へコピーしてから履歴に入れ、`meta.source` に取り込み元を残す（同じ絵を何度渡しても増やさないため）。保存先の中にある絵はコピーしない。
- 「送る」は `%APPDATA%\Microsoft\Windows\SendTo\ScreenShooterで開く.lnk` 1個で実現する（レジストリは使わない）。`args` は `"<ROOT>"` だけで、選んだファイルのパスはシェルが後ろに足す。`imagePathsFrom()` が拾う。
- 落とされたファイルの実パスは preload の `filePath()`（`webUtils.getPathForFile`）で取る。Electron 32 で `File.path` が無くなったので、`file.path` は空になる。
- IMPORTANT: 集中モード（枠なし・絵だけ）は**ウィンドウを作り直して**切り替える。Windows は開いたあとのウィンドウから枠だけを外せない。図形・切り抜き・道具は画面側が `carry` に入れて渡す（`editor:focus`）。undo の履歴だけは引き継がない。
- 集中モードの窓は `setAspectRatio()` → `setContentSize()` の順に呼ぶ。逆だと比の補正で中身が 1px 削られ、絵との間に隙間が出る。
- 集中モードの `#canvasWrap` は `overflow: hidden`。スクロールバーが出ると、その幅のぶん狭く測って絵が縮み、縮んだあとは測り直さないので戻らない。
- 集中モードで道具を出すかどうかは、本体の `watchFocusCursor()` がカーソルの実位置で決める。`mouseleave` は `-webkit-app-region: drag`（窓をつかむ所）の上を通ると来ない。
- 編集画面は `page-title-updated` を止めてから `setEditorTitle()` でファイル名をタイトルにする。止めないと `editor.html` の `<title>` に戻され、何枚も並べたときに見分けが付かなくなる。
- 履歴パネルはサムネイルを `file://` で読むので、`library.html` の CSP は `img-src 'self' data: file:` が必要。
- 履歴パネルから外へのドラッグは、画面側で `dragstart` を止めて本体の `startDrag()` でやり直す。止めないと `<img>` の元（小さい `thumb.png`）が渡る。`icon` が空だと Windows で例外になるので、サムネイルが読めないときはドラッグしない。
- 履歴パネルの右クリックメニューは Windows 標準ではなく、パネルの中に描く（`showLibraryMenu` → `library:showMenu`、押した番号が `library:menuPick`）。標準のメニューは文字を大きくできないため。`Menu.popup` に戻さない。項目は Menu のテンプレートの形で足せばよい。
- IMPORTANT: `library:drag` / `library:menu` が渡すのは**選んでいる ID の配列**（1件でも配列）。片方だけ単体 ID に戻すと、複数選択のドラッグ・メニューが黙って1件になる。
- 履歴パネルの選択は `click` ではなく `mousedown` で決める。ドラッグは押した時点で始まるので、`click` を待つと複数まとめてドラッグできない。すでに選んである札を押したときだけ `heldId` で `mouseup` まで待つ（押した瞬間に1枚へ絞ると、まとめて掴めなくなる）。
- IMPORTANT: 履歴パネルの自動引っ込めは**カーソルの実位置**で決める（`cursorOverLibrary`）。`mouseleave` 頼みだと、カーソルが乗ったまま窓を隠したとき通知が来ず「乗っている」で固まり、二度と引っ込まない。
- ドラッグのあいだはカーソルがパネルの外に出るので `libraryDragUntil` で先送りする。先送りは時間切れで必ず元に戻す（出しっぱなしを防ぐため）。
- 履歴パネルを撮影後に出すのは、設定「撮った直後」が「開かずに履歴パネルに並べる」（`afterCapture: 'library'`）のときだけ。編集画面を開くときに出すと二重になる（`captureDone` / `addRecordingToLibrary`）。「同じ範囲で撮り直す」は編集画面から押すので、設定にかかわらず編集画面で開く（`captureRegion(region, { editor: true })`）。設定「自動コピーする」（`quickClipboard`）がオンなら `afterCapture` / `captureClipboard` より優先し、見えない編集画面でコピーして完了の窓（`showCaptureNotice`）を1秒出すだけ（撮り直しは除く）。範囲選択で Ctrl を押しながら確定すると `opts.swap` で編集画面⇔自動コピーを入れ替える（判定は `captureDone` の `opensEditor`）。
- IMPORTANT: 撮った直後は「クリップボードへ → 自動ぼかし → ぼかしたら入れ替え」の順（2026-11-14 ユーザー決定。読み取りは 4K で約 7 秒かかり、待つと貼ったときに前の中身が出るため）。**コピーを自動ぼかしの後ろへ戻さない。** 仕上げも写したカーソルも無い絵は `captureDone` が撮った瞬間に入れ（`putCaptured`）、あるときは編集画面の `afterOpen()` が入れる。編集画面を出さない設定では、見えない編集画面（`runBackgroundEditor`）が同じことをする。描き方を main 側に真似て書かない。
- ぼかしたあとの入れ替えは `app:copyCaptured` の `replace`。**クリップボードがまだ撮った絵のまま（`clipStillCaptured`）のときだけ**入れ替える（そのあいだにユーザーが別のものをコピーしていたら上書きしない）。編集画面を出さない設定でぼかしたときは、`runBackgroundEditor` の終わりで、ぼかした状態の編集画面を出す（`popOnBlur`。撮影から来たときだけ）。
- 見えない編集画面が動いている間に同じ履歴を開くときは、終わるのを待つ（`backgroundJobs`）。待たずに開くと両方が履歴へ書いて、自動ぼかしか手の書き込みのどちらかが消える。
- 時間差のカウントダウンの窓は `focusable: false` ＋ `setIgnoreMouseEvents(true)`。フォーカスを取ると、待っている間に開いておいたメニューが閉じる（時間差で撮る意味がなくなる）。撮る前に壊して 160ms 待つ（写り込まないように）。
- 範囲選択の矢印キーは「十字（押す前）／終点（ドラッグ中）」を絵の実ピクセルで1つずつ動かす。本物のカーソルが動いたら矢印で動かした分は捨てる（`pointFrom`）。マウスを押す・離す瞬間も、カーソルが動いていなければ矢印で動かした位置を使う。
- 履歴パネルの下のボタン列から撮るときは、先に `hideLibraryForCapture()` でパネルを隠す。出したままだと撮る画面に写り込む。
- SVG 要素は `el.hidden = true` が効かない（HTMLElement のプロパティのため）。`toggleAttribute('hidden', …)` で切り替える。
- メニューの `accelerator` は **ASCII しか通らない**。日本語を渡すとログに出るだけで表示は空になるので、「未設定」などはラベル側に書く（`trayItem`）。
- スクロール撮影のあいだだけ `win-rects.ps1 -Serve` を常駐させる（1回目 0.22 秒・2回目以降 4ms）。毎回起動すると十数回ぶんの待ちが積み上がる。終わったら必ず `stopHelper()`。
- スクロール撮影中は `globalShortcut` を全部外して Esc だけ登録し、終わったら `applyHotkeys()` で戻す。戻し忘れるとホットキーが死ぬ。
- ホイールは「カーソルの下の窓」に届く（Windows の "非アクティブ ウィンドウをスクロールする" が既定でオン）。この設定がオフの環境では手前の窓しかスクロールしない。
- IMPORTANT: ホイールを送る前に **`mouse_event` で実際の移動を1つ流し込む**（`MoveCursor`）。`SetCursorPos` だけだと「カーソルの下の窓」の判定が更新されず、**暗幕を閉じた直後は消えた窓を指したままになってホイールがどこにも届かない**。実測で、カーソルが動いていない状態では必ず失敗した。
- スクロールの歩幅は **1目盛りから始めて実測してから広げる**。いきなり大きく送ると重なりが消えて継ぎ目を見失う。見失ったら同じだけ戻して半分の歩幅で再挑戦する。
- 撮る前に `captureStable()` で画面が止まるのを待つ。なめらかスクロールの途中で撮ると、ずれを小さく誤検出し、そのあと歩幅が過大になって破綻する。
- スクロール撮影の経過は `%APPDATA%\ScreenShooter\scroll-log.txt` に残る（毎回上書き）。失敗の原因が「送りすぎ」か「動かない」かはここを見る。
- つなぎ目の検出（`lib/stitch.js`）は、画面の**上下の端を使わない**帯で比べる。上に貼り付いたヘッダー・下に貼り付いたボタンは動かないので、そこを使うと必ず「動いていない」と誤判定する。
- 手がかりが無い（真っ白など）ときは繋がずに止める。当てずっぽうで繋ぐと、ずれた絵が黙って出来上がる。
- 進行状況の窓は撮る範囲に重ならない場所に出す。重なると写り込む。置けないときは出さない。
- ウィンドウ吸い付きは `tools/win-rects.ps1` に聞く。**PowerShell 側を DPI aware にしないと座標が縮んで返る**（`MakeDpiAware`）。スクリーンショットは実ピクセルなので、ここを外すと枠が全部ずれる。
- 吸い付き用のスキャンは自分のプロセスIDのウィンドウを除いている（撮影用の暗幕を掴まないため）。副作用として、このアプリの編集画面・履歴パネル・浮かせた絵には吸い付かない。
- モニタと Electron の画面の対応が取れないとき（大きさが合わない・数が違う）は、`lib/snap.js` が `null` を返して吸い付きを諦める。**推測で対応させない**（違う場所に枠が出るくらいなら機能を切るほうがまし）。
- `settings.json` は **BOM 無し** UTF-8 で書く。BOM が付くと `JSON.parse` が失敗し、黙って既定値に戻る（＝ホットキーが既定に戻って他アプリと衝突する）。
- IMPORTANT: `package.json` の `productName` を変えると userData（`%APPDATA%\<名前>`）も変わり、**設定と履歴が消えたように見える**。旧名「スクショ」からの引っ越しは `lib/migrate.js` が `requestSingleInstanceLock()` より前に1回だけ行う（済んだ印は settings.json の `renamedFrom`。消すと保存先の絵をまた動かす）。また名前を変えるなら、ここも合わせて直す。
- 動作確認の起動は `--user-data-dir` に使い捨てフォルダを渡す（本番の設定を書き換えないため）。
- 検証用の Electron スクリプトでは `app.on('window-all-closed', () => {})` を必ず入れる。入れないと1つ目のウィンドウを閉じた時点でアプリが終了し、次の `loadFile` が `ERR_FAILED` になる。
- `npm install` で Electron 本体が落ちてこないことがある（`node_modules/electron/dist` が空）。そのときは `node node_modules\electron\install.js`。
- 日本語を含む `.ps1` は **BOM 付き UTF-8** で保存する。Windows PowerShell 5.1 は BOM が無いと ANSI として読むため、文字列が壊れて構文エラーになる。

### ウェビナー録画（`lib/webinar.js`）
- IMPORTANT: 外のサイトを開く `persist:webinar` の session に `setDisplayMediaRequestHandler` を付けない・preload を渡さない。付けるとサイト側から画面を取り込める。取り込みを許すのは録る係の `webinar-rec` だけ。
- 映像は必ず `fixedSize()` で 1920×1080 の枠に描き直してから録る。録画中に絵の大きさが変わると、そこから先の MP4 が壊れる。
- `getDisplayMedia` に大きさ（width / height）を指定しない。指定すると、全画面・最大化から戻ったあと絵の右と下が切れる（実測）。
- 絵が動かないページではコマが届かないので、`fixedSize()` が同じ絵を出し直している。消すとファイルへの書き出しも止まる。
- 録画中にページ側を `setAudioMuted(true)` にしない（スピーカーだけ消すのは録る係の `echo`）。`enableLocalEcho` は途中で切り替えられないので使わない。
- IMPORTANT: `lib/mp4fix.js` の書く順番（目次を free で足す → 断片を free に → 目次を moov に）を変えない。途中で落ちたあと、続きから仕上げられなくなる。
- ウェビナーの窓の中身の移動は `gatePage()` / `mayGo()` を通す。`window.open` や `loadURL` は `will-navigate` が来ないので、足すときは自分で通す（素通しにすると広告が録画の中身を入れ替える）。帯からの移動は `userGo()`。
- 「動画拡大」（`lib/webinarfill.js`）も同じく `PAGE_` の関数をサイトの中で動かす。広げるのは映像だけでなくプレーヤーの入れ物（映像だけにすると、再生や広告スキップのボタンが隠れる）。サイトが元の大きさに戻すことがあるので、毎回大きさを測って広げ直している。
- 「不要な所を消す」（`lib/webinarhide.js`）の `PAGE_` で始まる関数は、文字にしてサイトの中で動かす。外の変数や関数を使うと動かない。返ってくる値はサイトが作れるので、`validSelector()` を必ず通す。
- その動作確認でクリックを送るときは `sendInputEvent` でなく CDP の `Input.dispatchMouseEvent` を使う（前者は別サイトの埋め込みの中へ届かない）。
- 復旧は `webinar-active.json` に書いた1個だけを相手にする。フォルダの中の MP4 を探して仕上げない（ユーザーの別の動画に触るため）。
- 録画中の「終了」は `before-quit` で止めて確認を出す。続けるを選んだら `app.isQuitting` を必ず false に戻す（戻さないと、あとで編集画面を閉じたときにアプリごと終わる）。
- 動作確認で本物の `main.js` を動かすときは `app.setPath('appData', 使い捨て)` も渡す。`applySendTo()` が、設定オフのとき本物の「送る」のショートカットを消すため。

### 編集の道具（丸・蛍光ペン・スポット・拡大鏡）
- IMPORTANT: 絵と図形を描くのは `paintScene()` だけ（画面・コピー・保存・サムネイル・分割保存が全部通る）。個別の所に描き方を足すと、どれか1つだけ重なり順が違う絵になる。蛍光ペンなど下の段の図形は `UNDER_TYPES` に入れる。
- `pen` と `marker` は同じ `points` の持ち方。`type === 'pen'` で分けている所を足すときは `marker` も含める（漏れると拡大縮小で線だけ置いていかれる）。
- 蛍光ペンの混ぜ方（`blend`）は描いた時点で測って図形に保存する（開くたびに測るとぶれる）。色は共通の `color` と別の `markerColor`（既定は黄）で持ち、色の欄は `colorKey()` を通す。
- スポットの暗くする膜は `paintSpots()` が別 canvas で作り、スポットの四角と蛍光ペンの線を型抜きしてから重ねる（抜かないと乗算の蛍光ペンが暗さを受け継いで沈む）。スポットの `paintBounds()` は null なので、切り抜きの消す判定は `norm()` で見る。
- 拡大鏡ののぞき窓は `drawZoom()` の小さな canvas（絵＋ぼかし、crop で clip）から取る。`state.img` から直に拡大すると、ぼかした文字が読めてしまう。
- 拡大鏡の `cx`/`cy`/`r` は `x1..y2` と別に持つ。動かす処理は `moveShape()`（丸ごと）か `moveDragged()`（片方だけ）を通す。
- `placeLens()` は `paintBounds` と同じ見積もり（丸＋フチの半分＋影）で収まるかを見て、収まらなければ半径を7割まで縮める。片方だけ変えると、端に置いたとき画角が数px広がる。
- 吹き出しは `type: 'text'` に `bubble: true` としっぽの先（`tx`/`ty`）を足したもの。`x1..y2` は**中の文字の範囲**で、枠は余白ぶん外に描く（入力欄と折り返しを文字と共通にするため）。座標を動かす・掛ける処理を足すときは `tx`/`ty` も含める（`moveShape` / `scaleShape`）。道具の名前が要る所は `type` ではなく `kindOf()` を使う。
- 図形を絵や切り抜きの端に合わせて自動で置くときは、線の太さの半分だけ内側に寄せる（`shapeBounds()` が `width/2` 外まで数えるため。`clipToCrop` / `addShapesFromMain`）。

### 編集画面の並び
- ツールバーは窓の最小幅（`EDITOR_MIN_W` 1230）で2段（97px）。1段目は道具18個（`.tool` 55px）と色の欄で、あと約 14px しか余らない。道具を1つ足すと色の欄が2段目へ押し出され、玉突きで3段（135px）になる。道具を足したら幅 1230 で全部の道具のときの高さを測る。`main.js` の `openEditor` は既定幅と、この段数＋自作タイトルバーに合わせた `CHROME` で窓の高さを出す。`.tool` の幅や文字を大きくしたら段数を測り直して両方を直す（ずれると絵が下へずれる）。太さ・文字の欄（`#opts`）は同時に1種類だけ出す（`reserveOptsWidth()`）。
- 下の帯は最小幅（`main.js` の `EDITOR_MIN_W` 1230。仕上げ＋「見る」＋「サイズ 77.1%」で実測 1203）で1行。倍率はサイズ表示ではなく「サイズ」ボタンの中に出す（表示側に足すとはみ出す）。物を足したら最小幅で右端の倍率が見えるか測り直す。縮めてよいのは案内（`#stTip`）だけで、ボタンは `flex: 0 0 auto; white-space: nowrap`（縮めると「自..」と潰れる）。集中モードの帯だけは折り返す（窓が 140px まで細くなるため）。
- 編集画面の窓の大きさ（`openEditor`）は、絵の実ピクセルをそのまま CSS px として見積もる。拡大率で割ると 150% の画面で小さな絵まで縮む。集中モードの `focusSize` だけは拡大率で割る。
- `position: fixed; left: 50%; transform` で置いたお知らせは、幅が窓の半分までしか伸びない（`max-width: 92vw` が効かない）。細い窓では width を明示する（`#privNotice`）。トースト（z-index 16）は赤枠のお知らせ（15）より上。
- 編集画面のタイトルバーは自作（`#titlebar`）。Windows 標準のは文字を大きくできないため `titleBarStyle: 'hidden'` ＋ `titleBarOverlay` で隠し、最小化・最大化・閉じるだけ Windows に描かせている。高さは `EDITOR_TITLE_H` と CSS の2か所、右端 150px はそのボタン用に空ける。タイトル文字は `setEditorTitle()` が `editor:title` で送る。
- 仕上げの確認画面（`#finishPreviewBox`）の絵は absolute で置く。grid/flex の行に戻すと `max-height: 100%` が効かず、縦長の絵が下にはみ出す。
- 設定画面の `body` は `height: 100%` にしない（`min-height`）。固定すると最後の節が下の帯の裏に隠れる。

- 書体・太字・斜体・下線・寄せは、文字の図形の `face` / `bold` / `italic` / `underline` / `align`。`bold` が無い文字は太字（前からある文字の見た目を変えないため）。書体の一覧は `editor.js` の `TEXT_FACES` と `main.js` の `TEXT_FACES` の2か所。Windows 標準の書体だけを使う（無い書体は別の書体に化けて、幅と折り返しが変わる）。欄を足すと段が増えるので、書式は「書式」ボタンの小さなパネルに入れている。
- 画像の図形（`type: 'image'`、`src` は data URL。写したカーソル）は読み込みが非同期。見えない編集画面の書き出し・撮った直後の処理は `imagesReady()` を待ってから。待たないとカーソルの無い絵が出る。

### お気に入り・仕上げ・並べて1枚に
- お気に入りの道具の一覧は `editor.js` と `main.js` の `PRESET_TOOLS` の2か所。当てる項目は `presetPatch()` で道具ごとに絞る（全部を `applyStyle` に渡すと関係ない太さまで変わる）。
- 仕上げ（黒い縁取り・影つき・背景つき）は `exportPNG()` の中の `wrapFinish()` だけで付ける（分割保存は継ぎ目が出るので付けない）。値の表は `editor.js` の `FINISHES` と `main.js` の `EXPORT_FINISHES` の2か所。
- `nativeImage.toBitmap()` の画素は BGRA で透明度が掛け済み。白い下地に重ねるときは各色に `255 - a` を足す（`pasteOnWhite`）。
- 並べて1枚に（`combineEntries`）は各絵を `renderEdited(img, meta, { finish: 'none' })` で作る（仕上げを外さないと影付きの札が並ぶ）。

### 同じ範囲・浮かせる・違いに赤枠
- 「前回と同じ範囲」は `regionDisplay()` で画面の番号・位置・拡大率・取り込んだ絵の大きさがすべて一致したときだけ使う。合わなければ範囲選択に落とす（推測で撮らない）。
- 撮り直し（`editor:retake`）は窓を隠してから `captureRegion()` を await し、終わってから戻す。await を外すと隠した窓が写り込む。
- IMPORTANT: 浮かせた絵（`openPin`）は**撮影・録画に写る**（2026-09-26 ユーザー決定。録画ソフトにも映す）。`setContentProtection` を付けない。スクロール撮影のあいだだけ `hidePinsForScroll()` で隠す（ホイールがピンに吸われるため）。
- 浮かせた絵の窓は `resizable: true` ＋ `will-resize` の `preventDefault()` で作り、大きさ・位置は `baseW/baseH × scale` から毎回出して `fitContentBounds()`（中身基準）で合わせる。`resizable: false` や `fitBounds()`（外枠基準）だと 150% の画面で中身が 1〜2 DIP 足りず絵が縮む。
- 暗幕（screen-saver 段）を壊すと、浮かせた絵（floating 段）が最前面から外れる。暗幕を閉じたら `raisePins()` で付け直す（`closeOverlays` とスクロール撮影の後片付け）。
- 浮かせた絵の縁のドラッグも Windows に任せず、`startPinResize()` で本体がカーソルを読んで `scale` を出す（任せると縦横比が崩れ、150% の画面で窓が育つ）。IMPORTANT: 外周（150% で左・上 約4 DIP、右・下 1px）は Windows が横取りして画面側に押した知らせが来ない。`will-resize` を合図に自前へ切り替え、`WM_EXITSIZEMOVE` で終える形を消すと、そこを掴んだとき何も起きなくなる。
- 浮かせた絵の移動に `-webkit-app-region: drag` を使わない（右クリック・ホイールが届かない）。押している間は本体が `getCursorScreenPoint` を読み、押した瞬間の中身の大きさごと `setContentBounds` で動かす（`setPosition` だけだと 150% の画面で呼ぶたびに窓が育つ）。
- 浮かせた絵をホイールで大きくした瞬間、広がった右・下が1コマ黒くなる（描画が追いつくまで GPU 側が黒で埋める）。`backgroundColor` では消えない。`transparent` は影が消えて 150% の画面で幅が 1 縮む、`disable-direct-composition` は透明な窓が映らなくなるので、どちらも採らない（2026-09-28 ユーザー判断：そのままにする）。
- 見えない編集画面の `editor:exported` は `{ dataUrl, x, y }`（画角の左上）を返す。文字列だけに戻すと、書き込み入りの絵を浮かせたとき位置がずれる。
- 違いの赤枠は `editor:addShapes`（または editor:init の `addShapes`）で編集画面に足させる。main で meta.shapes に直接書くと、開いている窓の次の書き戻しで消え、Ctrl+Z でも消せない。
- `lib/diff.js` で枠を減らすときは、距離を広げず `coarsen()` でマスを粗くする（縦長の絵で止まる）。カーソルとして捨てる大きさは縦（`caretW`/`caretH`）と横（`thin`/`thinLong`）で別（縦のカーソルは 150% の画面で 64px になる）。

### 撮り直し・差し替え・カーソル・文字の読み取り・色
- 範囲選択の使い方は `CAPTURE_MODES`（region / scroll / record / ocr / color / replace）。color は点を押すだけで範囲を取らない。replace は撮る前に編集画面を隠し、やめたら `overlay:cancel` で戻す（戻さないと編集画面が消えたままになる）。
- 下の絵の差し替え（`replaceBaseImage`）は、新しい絵を保存先へ新しいファイルとして書き、`meta.file` を付け替えて編集画面を開き直す。前のファイルは消さず `meta.previousFiles` に残す。大きさが違う絵にしたら切り抜き・省略は外す（座標が合わなくなるため）。図形・大きさ・余白は残す。
- カーソルは desktopCapturer の絵に写らないので、撮り始めた瞬間に `tools/cursor.ps1`（黒地と白地に描いて透明度を出す）で形を聞き、画像の図形として置く。位置は Electron の DIP のカーソル位置を「絵の大きさ ÷ 画面の幅」で換算する。範囲選択では M キーで写す・写さないを切り替える（`data.cursor`）。
- 文字の読み取り（`runOcr`）は自動ぼかしと同じ `tools/ocr.ps1` を1回だけ動かす。一時ファイルは読み終えたら消す。文章への並べ直しは `lib/ocrtext.js`（いちばん多く読めた1回だけ使い、タイルの重なりで二重になった行は捨てる）。

### 個人情報の自動ぼかし
- IMPORTANT: `tools/ocr.ps1` は撮影ごとに1回起動して終わる。常駐させるなら win-rects の helper とは別にする（スクロール撮影の後片付けで一緒に止まる）。
- ocr.ps1 の変数は大文字小文字を区別しない（`$w` と `$W` が同じになる）。`GetFileFromPathAsync` は `/` 区切りを黙って受け付けないので、`GetFullPath` で直してから渡す。
- 検出（`lib/pii.js`）は日本語・英語エンジン × 1倍・2倍の結果を別々に調べて、位置でまとめる。片方だけだと `\` が `*` に化ける所などで見落とす。
- 登録語の `/…/`（正規表現）の読み方は `lib/pii.js` の `patternOf()` と `settings.js` の `showBadPatterns()` の2か所。片方だけ直すと「警告が出ないのに効かない」になる。
- 録画中の自動ぼかし（`recordBlurScan`）は `RECORD_BLUR_MS` ごとに録る範囲を取り込んで読み、四角（録る範囲の実ピクセル）を録画の画面へ送る。画面側は届いた四角を少し広げてモザイクをかけ続ける（動画も GIF も同じ canvas から作るので両方に入る）。1回目は録り始める前に、範囲を選んだ時点の絵で読む。
- 検出に Presidio（Python の PII 検出）を足さない（2026-09-28 ユーザー判断：日本語の名前・住所の精度が低く、重さと Smart App Control の手間に見合わない）。手順書にも見送りの理由を書いてある。
- 自動で置いたぼかしの点滅枠（`flashBlurs` / `drawBlurFlash`）は `draw()` だけで描く。`paintScene` に入れるとコピー・保存の絵に黄色い枠が写る。
- ぼかしは画面側（`placePrivateBlurs`）が置く時点の `state.crop` で切り詰め、既存のぼかしで8割覆われた所は飛ばす。本体側で切り詰めると、読み取り中に切り抜いたとき画角が広がる。

### チームで渡す・翻訳・録画の一時停止
- 書き込み版（_書き込み.png）には、PNG のおまけの欄（チャンク `ssEd`）に元の絵と図形を入れる（`lib/pngmeta.js`、設定 `embedEdits`）。取り込み（`importImage`）で見つけたら元の絵を保存先へ書き出して図形ごと履歴に入れる。**保存先の中にある書き込み版は対象にしない**（元の絵がもう保存先にあり、同じ絵が2つになるため）。
- 翻訳は設定 `claudeTranslate` がオンのときだけ。`lib/claude.js` がこのパソコンの claude.exe（ストア版の置き場と PATH）を `--no-session-persistence --safe-mode --tools ""` 付き・Haiku で呼ぶ。API キーは使わない。送るのは文字だけ。
- 録画の一時停止は、録画機を止め、絵の描き直しと GIF のコマ足しも止める。経過時間と長さは `elapsed()`（止めていた時間を引く）で数える。再開の瞬間に `lastGifAt` を今にしないと、GIF のそのコマが止めていた時間ぶん長く表示される。
- 名前を変える（`renameEntry`）は保存先のファイルの名前を変える。書き込み版と、録画の動画・GIF も同じ名前にそろえる。拡張子は変えない。1つでも先に同じ名前があれば何も動かさない。

### 省略（横の帯を抜く）
- IMPORTANT: 抜いた帯は `state.cuts`（`meta.cuts`）に**撮ったときの座標**で持ち、`state.img` は `useImage()` が「縮める → 帯を抜いてつなぎ目を描く」で毎回作る。図形・切り抜きは**抜いたあとの座標**（座標の換算は下のサイズ変更と共通の関数を通す）。
- つなぎ目の寸法（`seamDims`）は大きさに比例させている。大きさを変えたときの図形の縦の位置は、`resizeTo` が撮ったときの座標を通して出し直す（k 倍だけだと丸めの差で数 px ずれる）。
- 帯を抜いたあとにトーストを出さない。下の真ん中に出るトーストが、続けて帯を選ぶドラッグを横取りする。

### サイズ変更
- IMPORTANT: サイズを変えた絵は `state.img` が縮めた canvas で、**図形・切り抜き・`meta.shapes`/`meta.crop` はすべて今の大きさの座標**（`meta.scale` が倍率）。撮ったときの座標で来るもの（自動ぼかしの四角・違いの赤枠）は `origRectToCur()` を、撮ったときの座標で返すもの（浮かせる位置・`editor:exported` の x,y）は x を `state.scale` で割り y を `curToOrig(cutNow(), …)` で戻す。`* state.scale` だけで換算すると、省略したつなぎ目より下で位置がずれる。
- 縮めるのは `resample.js`（Lanczos）だけ。`drawImage` で縮めると文字がにじむ。毎回 `state.orig` から作り直すので、縮めた絵をさらに縮めない。
- 大きさと省略の帯は undo の snapshot に入っている（`restore()` が絵も差し替える）。図形だけ戻すと座標と絵の大きさが食い違う。

## コードに無い識別子

| 名前 | 値 |
|---|---|
| 設定ファイル | `%APPDATA%\ScreenShooter\settings.json` |
| 撮影履歴 | `%APPDATA%\ScreenShooter\library\<id>\`（`thumb.png` / `meta.json` のみ。原寸の絵は持たない） |
| 録画の履歴 | 同じ場所に `thumb.png` / `meta.json` のみ。動画と GIF は保存先フォルダ |
| 保存先（既定） | `%USERPROFILE%\Pictures\ScreenShooter`。撮った瞬間にここへ入る |
| 既定のホットキー | `Ctrl+Shift+S`（範囲選択） |
| 自動起動 | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\ScreenShooter.lnk`（`shell:startup` で開ける）。設定画面のチェックで作る・消す。旧名の `スクショ.lnk` もこのアプリを起動するものなら「オン」と数え、オフで消す |
| 「送る」メニュー | `%APPDATA%\Microsoft\Windows\SendTo\ScreenShooterで開く.lnk`（`shell:sendto` で開ける。設定でオンにしたときだけ作る） |
| Windows がブロックした記録 | イベントログ `Microsoft-Windows-CodeIntegrity/Operational`（Id 3077 がブロック。ポリシー名 `VerifiedAndReputableDesktop` = Smart App Control） |
| ウェビナー録画の保存先 | 設定の `webinarDir`（このPCは `E:\ウェビナー録画`）。録画中のファイルは `….録画中.mp4` |
| ウェビナーの窓で消した所 | `%APPDATA%\ScreenShooter\webinar-hide.json`（ホスト名ごと） |
| 動画拡大をオフにしたサイト | `%APPDATA%\ScreenShooter\webinar-fill.json` |
| 録画中の印 | `%APPDATA%\ScreenShooter\webinar-active.json`（次の起動で仕上げる相手。終わると消える） |
| スクロール撮影の記録 | `%APPDATA%\ScreenShooter\scroll-log.txt`（毎回上書き） |
| 失敗時に残る2枚 | `%APPDATA%\ScreenShooter\scroll-debug\`（1-スクロール前.png / 2-スクロール後.png） |
