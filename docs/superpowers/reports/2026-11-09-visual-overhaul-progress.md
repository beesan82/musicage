# MUSICAGE 見た目の大改修 進捗（2026-11-09）

設計は `docs/superpowers/specs/2026-11-09-visual-overhaul-design.md`（コンセプト「灯下の一枚刷り」、Fable 著）。作業ブランチは `feat/visual-overhaul`（`master` の `c2e33bb` から）。各段階の終わりに `npm test -- --watchman=false` と `npm run typecheck` を相棒が実行し、結果をここに残す。

## ベースライン（着手前）

- typecheck 通過。
- テスト全体: 424 件中 423 件通過。`useBurnInDrift.test.tsx` の 1 件が 5000ms タイムアウトで落ちたが、単独再実行で通過（AGENTS.md 既知の「まれに 1 件落ちる」フレーク。Fable 実行と CPU を取り合っていたことも一因とみる）。

## 設計（コミット 84a6670）

- Fable が設計書（593 行）を作成。相棒の診断 6 点はすべて実コードで裏が取れた。主な追加発見: 背景の質感は 8bit で 1〜2 階調しかなく識別不能、今の画面で最大の輝度変化は全面の拍リフト（+15 階調）。
- 現行設計書へ 2026-11-09 改定の注記 3 点（palette.light、§6 の焦点 uniform と暗い基調の数値定義、§7 のクローム導出）を追記。
- 段階は A 色システム → B 面と灯 → C 墨の身体と焦点 → D オーナメント → E idle の刷り物化 → F クロームの統一 → G 実機所見の数値調整（G は実機所見後）。

## 段階 A: 色システム

- 新規 `src/direction/palettes.ts`（8 つの色の家族、辞書による決定的な選択 `paletteFamilyFor`、`lightHexFor`、`contrastRatio`、逆引き `paletteFamilyKeyFor`）と `src/direction/hash.ts`（fnv1a の切り出し。ruleBasedDirector と palettes の循環 import 回避）。
- `Palette.light?` を追加し、`validateDirection` で検証。
- `directSongByRules` は家族の palette / texture を返すようになった（DEFAULT 固定を廃止）。
- フィクスチャは kohaku（琥珀）家族に。PAL ピル（`fixture-palette`）で 8 家族を巡回できる。
- 検証: typecheck 通過。関連 7 スイート 105 件全通過（palettes / ruleBasedDirector / validateDirection / fixture 3 件 / useStageSource）。

### 実機で確認すること（段階 A）

- 3 曲で背景・文字・accent の色味が 3 通りに分かれる。
- PAL ピルで 8 家族を回し、文字が読めない家族が無い（特に sumi の赤、コントラスト比 約 3.9:1）。
- フィクスチャが琥珀色・質感 paper で見える。

## 段階 B: 面と灯

- プレリュード（`textureShader.ts`）に uniform `iFocus` / `iLight` / `iLamp` と `lampPool` / `lampStrength` / `surface` / `frame` / `beatLift` を追加し、旧 `vignette` と全面の拍リフト（`iPulse * iConfidence * 0.06`）を削除。定数は `SURFACE_CONSTANTS` からテンプレートで埋め込む。
- 4 シェーダを `surface × 素材 → beatLift → frame → dropDip` に書き換え。素材は乗算（float3 の灰色）で、calm / lively と `energyBlend` は維持。paper に簾の目（6px）、void は鋭い灯 `voidSurface`（`pow(pool, 1.6)`、base 0.09、`VOID_LAMP` in `void.ts`）。
- 新規 `surfaceModel.ts`（TS の双子と UI スレッドの追従関数 `lampTarget` / `followToward`）。
- `TextureBackground` に `focus` / `silence` props。1 つのフレームコールバック（`useCallback` で固定）で `iLamp`（τ 800ms）・`iFocus`（τ 600ms）・`iBackground` / `iLight`（τ 400ms）を追従。reducedMotion では iLamp 0.3 固定、焦点と色は即時。
- `useBeatSharedValues.silence`（1 = 無音、初期 1）を `useStageSource` が毎フレーム書く。`LyricStage` が `focusTarget` を持ち、主役の行の bounds 中心（uv）、無ければ (0.5, 0.42) を、値が変わるときだけ書く。

### 判断（段階 B）

1. **定数の変更（設計の初期値から）。** `LAMP_RADIUS` 0.75 → **1.0**、`LAMP_BASE` 0.07 → **0.08**、`LAMP_GAIN` 0.05 → **0.0375**。`FRAME_DARK` 0.45、`PULSE_LIFT` 0.02 は据え置き。理由: 半径 0.75 の灯は 9:19.5 の画面の約 23% しか覆わず（frame 込みの灯の平均重み ≈ 0.23）、中心 ≤ 42/255 を守る範囲（LAMP_BASE + LAMP_GAIN ≤ 約 0.126）では、灯が面平均に足せるのは 5 階調前後。地の寄与（地 × frame 平均 0.94 ≈ 11〜13）と足しても全家族が 16〜18 止まりで、18〜22 に入らない。LAMP_BASE / LAMP_GAIN だけでは不可能なので半径も動かした。半径 1.0 で灯の平均重み ≈ 0.36、見積りは面平均 18.6（midori）〜21.4（ai）、中心（iLamp=1）≤ 40、四隅 ≤ 8.4、拍リフト ≤ 4.84、中心での相対 ≤ 14.6%（iLamp=0 で判定）。目標値は変えていない。
2. **「8bit の値」の測り方。** テストは R・G・B の平均（ImageMagick `%[mean]` と同じ、設計 §5 D1）で判定する。拍リフトの最大だけは最も明るいチャンネルで判定（厳しい側）。
3. **void の帯域。** void の素材は「なし」（設計 §3b.2）なので iLow を読まなくなった。音への反応は灯の開き（iLamp）と拍リフトだけ。lively の傾きは乗算 ±0.03（中心から画面幅の半分で）。
4. **scan の平均。** 指定の式 `1 − dark·(0.18 + 0.12·iMid)` は半分の行が暗いので素材平均 0.85〜0.91。scan の画面平均は他の 3 種より約 1 割低くなる。段階 G で見る。
5. **lampPool の共有。** surface と beatLift がそれぞれ `lampPool(uv)` を呼ぶ（関数の形を設計に合わせた）。length 1 回 + smoothstep 1 回の重複で、コンパイラの共通部分式除去にも期待できる。

### 実機で確認すること（段階 B）

- スクショ 4 点（設計 §5 D1）: 灯の中心 30〜42、四隅 7〜12、全体平均 18〜22。テストの数値は手計算の見積りで、実機の測定はまだ。
- 4 質感がスクショで識別できる（紙の繊維と簾の目、粒、漆の艶、走査線）。
- 灯が主役の行に寄り、行の交代で約 0.6 秒かけて滑る。無音で灯が絞られる（約 0.8 秒）。
- 拍で灯の中だけがわずかに脈打ち、全面が光らない（160 BPM 以上の曲で）。
- PAL ピルで家族を変えると、背景色が約 1 秒で移る（瞬間の切り替えにならない）。
- fps 55 以上（paper のクロスフェード中を含む）。10 分放置で発熱が気にならない。

### 段階Bの検証（相棒、2026-11-09）

- typecheck 通過。関連11スイート258件全通過。
- 追従テスト1件が当初落ちたが、切り分けの結果プロダクトの不具合ではなかった。Reanimatedのjest用フレームレジストリは、fake timers下で2つ目のマウントに対してループを再開しない（1つ目のマウントでは灯・焦点とも設計どおり収束することを実測：iLamp 0.64997、iFocus y 0.69999）。対策として「on the frame loop」の2テストを1マウントのライフサイクルに統合した。
- SURFACE_CONSTANTSの初期値からの変更（LAMP_RADIUS 0.75→1.0、LAMP_BASE 0.07→0.08、LAMP_GAIN 0.05→0.0375）は、9:19.5の画面で平均18〜22と中心≤42を両立させるための再配分として妥当と判断し承認。根拠はtextureShader.tsのコメントとsurfaceModel.test.tsの目標テストに残っている。

## 段階 C: 墨の身体と焦点

- **墨の身体（§3c.1）。** `GlyphLayer` に任意の `body?: GlyphBody | null`（`{ ink, accent }`、どちらも `SharedValue<string[]>`）を追加。各グリフの `<Text>` の子に `LinearGradient`（start = `(x, y − 0.88·sizePx)`、end = `(x, y + 0.12·sizePx)`、グリフ座標）を置く。色は `LyricStage` が `inkNow` / `accentNow` の隣で 1 回ずつ `useDerivedValue` する（`surgeColors.ts` の `inkBody` = `[mix(inkNow, light, 0.12), mix(inkNow, background, 0.10)]`、`accentBody` = `[mix(accentNow, accentHigh, 0.3), accentNow]`）。`light` は `lightHexFor(palette)`、`accentHigh` は `surgeHighHex(palette)`。
- **接地影（§3c.2）。** 主役の行の `GlyphLayer` を `Group layer={<Paint><Shadow dx=0 dy=2 blur=3 color=rgba(background, 0.6)/></Paint>}` で包む（testID `line-shadow`）。前後行・退場中の行・caption・グロー・idle には付けていない。`rgbaOf(hex, alpha)` を `palettes.ts` に追加。
- **版面の共有。** `TOP_RESERVED` / `BOTTOM_RESERVED` / `CAPTION_GAP` を `idleComposition.ts` から `layout.ts` に移し、`printArea(viewport, captionAscent)`（left / right / top / bottom / captionBaseline）として公開。`composeIdle` はこれを使うように置き換えただけで、数値は同一（idle のテストは無変更）。
- **前後行（§3c.3 後半）。** 隅固定の `contextGlyphs` を `contextLine` に置き換え。gothic xs・横組みで、主役の行の `layout.bounds` 相対に置き、版面にクランプする。
  - 横組み: 前の行は bounds の上 28px（ブロックの下端 = bounds.y − 28）・右端を bounds の右端に揃える。次の行は bounds の下 28px・左端を bounds の左端に揃える。
  - 縦組み: 前の行は列ブロックの右（左端 = bounds 右端 + 28）で上端を列ブロックの上端に、次の行は列ブロックの左（右端 = bounds.x − 28）で下端を列ブロックの下端に揃える。どちらもその側の余白幅で折り返す。
  - クランプ: x は左余白を優先、y は下端（caption 行と操作列の上）を優先。右下の前後行が操作列の裏に入る既知の欠陥は、このクランプで起きなくなる（テスト「context lines stay inside the print area」）。
  - 見え方: 不透明度 0.35 → **0.5**、色 `contextInk` = `mix(inkNow, light, 0.3)`（平塗り、グラデーションなし）、accent の 10×2px の罫（前の行は最終行の末尾の右 6px、次の行は先頭行の頭の左 6px。罫の幅と隙間もブロック幅に含めて揃える）。xl の行では従来どおり出さない。

### 判断（段階 C）

1. **強調文字の色の移行をグラデーションでも保つ。** シェーダは塗りの RGB を置き換える（`color` は不透明度だけが効く）ので、共有グラデーションだけでは「強調文字が行の進みに沿って順に accent になる」移行が消える。強調で移行中のグリフだけ `MigratingBody`（2 色を ink の身体から accent の身体へ補間する `useDerivedValue`）をマウントする。普通の文字と、移行しない（行末不明の）強調文字は共有の配列をそのまま使う。グリフごとに導出するのは強調文字（1 行に数個）だけ。`color` の導出は従来どおり残している（不透明度と既存テストのため）。
2. **身体を付ける範囲。** 主役の行・退場中の行・idle（本体と差し替え文字）・drop で散る idle にはグラデーションを付けた（同じ文字が交代の瞬間に色味を変えないように）。前後行と caption（トレース中もそれ以降の静止テキストも）は平塗り。前後行は §3c.3 の「半影に沈む」色を優先した。
3. **太字の縁取りの双子にも同じグラデーション。** 塗りと縁で上下の明暗がずれないように。移行中の強調文字が太字の行にある場合は `MigratingBody` が 2 つマウントされる（同じ要素を 2 つの Text に渡すため）。
4. **`printArea` の引数。** 設計は `printArea(viewport)` だが、下の予約帯は caption 行の上端（caption の書体の ascent）で決まるので、`captionAscent` を 2 つ目の引数で受ける。idle と前後行はどちらも gothic xs なので同じ値になる。
5. **`layoutLine` は版面に移していない。** §3d の「`layoutLine` も版面を使う」は段階 D の範囲とし、主役の行の位置は変えていない。このため縦組みの主役の行は従来どおり `insetTop + 24` から始まり、ワードマーク行に掛かりうる。その右に置く前の行は版面の上端（`insetTop + 28 + 24`）にクランプされるので、列ブロックの上端より少し下がる。
6. **縦組みで横に入らないとき。** 側の余白が xs 2 文字 + 罫の分（約 51px）に満たないとき（xl の 2 列が左右余白に届く場合）は、横組みと同じ上・下の配置にしてクランプする。主役の列ブロックに重なりうるが、xl の行では前後行を出さないので、実際には l の 2 列などの限られた場合だけ。
7. **罫は前後行の Group の中。** 不透明度 0.5 は罫にも掛かる。

### 描画ノード・レイヤーへの影響

- `skText`（テストで数える対象）は変わらない。グラデーションは各 `skText` の子の `skLinearGradient`（シェーダ、描画命令ではない）として 1 つずつ入る。太字の行は塗りと縁の両方に 1 つずつ。
- 主役の行が出ている間だけ、オフスクリーンのレイヤーが 1 枚増える（`skLayer` > `skPaint` > `skDropShadowImageFilter` と `skGroup`）。グリフ単位の影は作っていない。退場中の行・idle にはレイヤーなし。
- 前後行ごとに `skRect`（罫）が 1 つ増える（最大 2）。これは新しい描画命令。
- UI スレッドの導出は、舞台全体で 3 つ増える（`inkBody`、`accentBody`、`contextInk`）に加え、移行中の強調文字ごとに 1 つ（太字の行は 2 つ）。毎フレームの React 再レンダーはない。

### 実機で確認すること（段階 C）

- 文字の上がわずかに明るく下が沈んで見え、メタリックに見えない（見えたら段階 G で 0.08 / 0.06 に）。暗い家族（sumi など）で読みにくくならない。
- 強調文字が行の進みに沿って順に accent に移り、移ったあと上端が accentHigh 寄りに明るい。
- 灯に照らされた面の上でだけ、主役の行の下に影が見える。黒地では見えない。交代の瞬間に退場する行が影なしで薄れ「浮く」。
- fps 55 以上（影のレイヤーとグラデーション込み。長い行・太字の行・paper のクロスフェード中）。割れたら §3c.2 の代替（ぼかしなしの双子）へ。
- 前後行: 横組みでは主役の行のすぐ上（右揃え）とすぐ下（左揃え）、縦組みでは列ブロックの右上と左下に出る。ワードマーク・操作列・caption 行と重ならない（特に右下が操作列の裏に入らないこと）。罫が accent で見え、前後行が 0.5 で半影に沈んで見える。
- 縦組みの主役の行の上端がワードマーク行に掛かっていないか（判断 5。段階 D で直す予定）。

### 段階Cの検証（相棒、2026-11-09）

- typecheck 通過。typesetting＋direction の10スイート205件全通過。
- §3cからの判断6点はいずれも妥当と判断し承認。特に判断1（強調の移行中グリフだけ専用グラデーション）は段階2の「強調の移り」を残すために必要。判断4（縦組み主役行の上端がワードマーク行に掛かる）は段階Dで layoutLine を printArea へ移す際に解消する申し送りとして記録。

## 段階 D: オーナメントと構図

- **刷られた印（§3d の表）。** `Ornaments.tsx` の 6 種を書き換え（語彙は増やしていない）。色は `LyricStage` の `inkNow` / `accentNow`（surge に追従する shared value）を `ink` / `accent` props で受け、行の `accent` を `accentLine` で受ける。
  - `rule`: 3px、両端を 12px 延長。accent 行は accent（不透明度 1）、他は ink 0.7。横組みは行の下 8px、縦組みは列ブロックの右 8px（従来どおり）。
  - `frame`: Group の不透明度 0.6 の中に、bounds の外 8px の 1.5px（`ornament-frame-inner`）と、さらに外 4px の 0.5px（`ornament-frame-outer`）。
  - `circle`: accent 0.7、1.5px、半径 0.6·h（判断 3 の上限つき）。
  - `grid`: ink 1px、不透明度 0.10。範囲は版面（従来はワードマーク行と操作列に掛かっていた）。
  - `numeral`: gothic s、accent、版面の右上（従来は `insetTop + 24` でワードマーク行に掛かっていた）。数字の下 4px に 24×2px の ink 罫（`ornament-numeral-rule`、右揃え）。
  - `none`: 変更なし。testID `ornament-*` は維持。
- **版面への統一（段階 C 判断 5 の申し送り）。** `layoutLine` に 5 つ目の引数 `area: PrintArea` を追加し、横組みの垂直センタリング・縦組みの上端・折り返し幅・列の中心・行頭をこの領域から取る。`LyricStage` は `printArea(viewport, gothic xs の ascent)` を 1 回 `useMemo` し、行ごとに `lineArea(area, direction, gothic s の metrics)`（版面からオーナメントの占める分を引いた領域）を作って、`layoutLine` と `contextLine` の両方に渡す。`contextLine` は内部で `printArea` を呼ばなくなった。`composeIdle` は従来どおり同じ `printArea` を使う（変更なし）。縦組みの主役の行は版面の上端（`insetTop + 28 + 24`）から始まり、ワードマーク行に掛からなくなった。
- **テスト。**
  - `layout.test.ts`: 全呼び出しに版面を渡し、数値を版面基準に更新（上端 83 → 111、使える高さ 703 → 約 517.6。縦 m の 1 列 22 → 16 文字、「1 段下げ」の例を 50 → 40 文字、xs の 200 文字は 5 → 7 列）。新規「版面の中に収まる、狭い領域では左端・中心・折り返しがその領域に従う」。
  - `GlyphLayer.test.tsx`: `layoutLine` に版面の引数を足しただけ。
  - `LyricStage.test.tsx`: 行のレイアウトをステージと同じ手順で作る `stageLayout`（版面 − オーナメントの分）を足し、焦点と前後行のテストの `layoutLine` 呼び出し 3 か所をこれに置き換え。「draws each line ornament」を §3d の 7 テストの describe に置き換え（rule / frame / circle / grid / numeral / none の太さ・色・不透明度・延長・二重罫、全オーナメント × 縦横で「主役の行・前後行とその罫・オーナメントがすべて版面の中」、idle のグリフも同じ版面の中）。

### 判断（段階 D）

1. **オーナメントの分を主役の行の領域から引く（§3d に無い仕組み）。** §3d は「両端 12px 延ばす」「bounds の外 8px + 4px」と「すべて版面に収める」を同時に求めるが、横組みの行は版面の左端から始まるので、そのままでは rule の左端と frame の左辺が版面の外（左余白）に出る。クランプすると frame の左辺が文字に接して崩れるので、代わりに `ornamentReach` が返す分（rule: 横組みは左右 12・下 9.5、縦組みは上下 12・右 9.5／frame: 四方 12.25／numeral: 数字と罫の高さ + 12 を上に）だけ領域を狭めて行を組む。結果として rule / frame の横組みの行は左端が 24 → 36px に、numeral の行は版面の上端から約 41px 下がる。前後行も同じ狭めた領域にクランプする（numeral と前の行が右上で重ならないように）。
2. **numeral の位置を版面の右上に。** 従来の `insetTop + 24` はワードマーク行の中。「版面の外に何も描かない」に合わせて版面の上端・右端に置いた。
3. **circle の半径に上限。** 「半径は変えない（0.6·h）」だが、縦組みの行は h が列の高さなので、従来から円が画面より大きくなり版面の外に出ていた。0.6·h を基本とし、版面の最も近い辺に接する半径（線幅の半分を引く）を上限にした。横組みの行では上限に掛からず、半径は従来どおり。縦組みの行ではほぼ常に上限（列ブロックの上下端に近い円）になる。実機で見て、縦組みに circle を出さない方が良ければ段階 G で決める。
4. **grid は線幅の半分だけ内側に。** 版面の外周の線が 0.5px はみ出さないように。
5. **numeral の罫の色と配置。** 「24×2px の ink 罫」の不透明度は指定が無いので 1（ink そのもの）。数字に合わせて右揃え、数字のディセントの下 4px。
6. **rule の ink 0.7 は図形の不透明度で。** 色は `inkNow`（surge に追従）、不透明度は Skia の paint の `opacity`。frame も同様に Group の 0.6。
7. **縦組みの 1 列が短くなる。** 版面は従来の「インセット + 24px」より上下に狭い（390×844・インセット 59/34 で 703 → 約 518px）。縦 m の 1 列は 22 → 16 文字になり、長い行は 1 段小さくなりやすい。§3d の規則どおりの帰結だが、見え方は実機で確かめる。

### 描画ノード・レイヤーへの影響

- frame は Rect 1 → 2、numeral は Rect（罫）が 1 増える。他は同数。レイヤー（offscreen）は増えない。
- オーナメントの色は既存の `inkNow` / `accentNow` を使うので、UI スレッドの導出は増えない。毎フレームの React 再レンダーはない。

### 実機で確認すること（段階 D）

- rule / numeral のある行で印が見える（rule は太く、両端がはみ出す。accent 行は特色）。frame が二重罫に見える。
- grid が灯の外で沈み、うるさくない。
- 縦組みの主役の行がワードマーク行に掛からない（段階 C 判断 5 の解消）。numeral・前後行・circle も含め、ワードマーク・操作列・caption 行に何も掛からない。
- 縦組みの 1 列が短くなった影響（判断 7）: 長い行が小さくなりすぎないか。
- 縦組みで circle が出た行の見え方（判断 3）。
- rule / frame の横組みの行が 12px 右に寄って見えるのが気にならないか（判断 1）。

### 段階Dの検証（相棒、2026-11-09）

- typecheck 通過。typesetting の7スイート155件全通過（版面に収まることの全組み合わせテスト含む）。
- 判断5点は妥当と判断し承認。特に判断1（オーナメントの張り出し分だけ行の領域を狭める）は「はみ出しの刷り物らしさ」と「版面の外に描かない」の両立として筋が通っている。
- 実機で見るべき副作用として記録：版面が上下に狭くなり、縦組み m の1列は22文字→16文字に減る。長い縦組み行が小さくなりすぎないかは実機所見で判断する。

## 段階 E: idle の刷り物化

構造化（PR #6）の規則（基線 4 本・列 3 本・段 3 つ・エポック・1 小節 1 文字の差し替え・無音凍結・回転なし）は変えず、書体・色・影・焦点だけを足した。`composeIdle` の位置・大きさ・文字・index の決め方は不変（既存の構造テストは無変更）。

- **`PlacedGlyph` の任意フィールド（`layout.ts`）。** `face?: 'primary' | 'secondary'`、`accent?: boolean`、`alpha?: number`（`phaseOffset` と同じ流儀で、idle だけが付ける）。
- **`composeIdle`（`idleComposition.ts`）。** 錨（xl）は `face: 'primary'`、相方（l / m）は `'secondary'`。エポックの accent の錨は `pick('accentRow', 4)` の行の錨。差し替え済みの最新の 1 文字（index ≥ 1000 のスロット）も `accent: true`（次の差し替えでそのスロットの印が外れ、新しいスロットに移る）。accent でない m 段は `alpha: 0.75`。
- **書体の決定 `idleFaces(direction)`（`idleComposition.ts`、純関数）。** 返り値は `{ primary, secondary, anchorWeight }`。
  - 未認識（`direction === null`）: `mincho-old` / `gothic` / regular（`UNRECOGNIZED_IDLE_FACES`）。
  - 認識済み: **数え方** = `direction.lines`（曲の全行の `LineDirection`。空行に当たるエントリも含む）の `font` を 1 行 1 票で数える。最多が主書体。**同数のときは、曲の中で先に（若い行番号で）現れた書体**を上にする（出現順の Map と安定ソート）。副書体はその次の書体（同じ規則）、1 種しか無ければ `gothic`。万一 3 種以上あっても上位 2 つだけを使うので、idle に出る書体は常に 2 つ以内。
  - 主書体が `gothic` なら錨は bold、他は regular。`direction.lines` が空なら未認識と同じ。
- **`GlyphLayer`。** グリフの `accent` が真なら、層の `accent` / 強調に関係なく accentNow（色）と accent の身体（グラデーション）で描く（移行なし、静的）。`alpha` は動きの不透明度に掛ける（`useDerivedValue` の依存に足しただけで、毎フレームの React 再レンダーはない）。
- **`LyricStage`。**
  - idle のグリフを face ごとに 2 つの `GlyphLayer`（主書体 / 副書体）に分け、差し替え文字の層は自分の face の書体で描く。3 層とも 1 つの `Group layer`（`Shadow` dy 2 / blur 3 / `rgba(background, 0.6)`、testID `idle-shadow`）で包む。caption と罫には掛けない。
  - 灯の中心: 主役の行が無いとき、accent の錨（`face === 'primary' && accent`）の中心（主書体の advance の半分、ascent と descent の中点）を uv で `focusTarget` に書く。錨が無い（書体の読み込み前）ときは従来どおり `IDLE_FOCUS` (0.5, 0.42)。書くのは値が変わるとき（エポックの交代、accent の錨そのものが差し替わったとき）だけ。
  - caption: 副書体 xs、ink 0.6（従来どおり）。上に accent（`accentNow`）の 12×2px の罫（testID `idle-caption-rule`）を、罫の下端が caption の字面の上端（ascent）から 6px 上になるよう、caption の左端に置く。位置は従来どおり。drop 直後の trace 中も副書体。
  - drop で散る idle グリフは、発火時点の書体（`Drop.idleFaces`）のまま散る（新しい曲の書体に一瞬切り替わらないように）。影は付けない（退場中の行と同じ）。

### 判断（段階 E）

1. **`composeIdle` に `faces` 引数を足していない（§3e の実装メモからの逸脱）。** §3e は `faces: { primary; secondary }` を 1 引数足すとするが、`composeIdle` が書体を使う場面は「基線と版面を測る」ことだけで、ここは版面（ステージと共有の `printArea`、gothic xs 基準）と同じ計量で測り続けたい（曲が認識されて書体が変わっても行が動かない。PR #6 の「caption 行は曲が無くても確保して、認識で行を動かさない」と同じ考え）。そのため `composeIdle` は face の役割（primary / secondary）だけを付け、役割 → `FontKey` の解決は `LyricStage` が `idleFaces()` で行う。副作用として、錨の基線は gothic の ascent で決まるので、主書体の ascent が gothic と大きく違う書体（brush、gothic-heavy）では錨の字面が版面の上端・下端からわずかにずれうる（数字・記号の字面は ascent より十分小さいので版面の外に出る見込みは低い）。実機で確認する。
2. **`alpha` フィールドを足した（§3e は `face` と `accent` の 2 つ）。** 「相方の m 段は ink 0.75」をグリフ単位で表すため。face ごとの層の中に m 段と l 段が混ざるので、層の不透明度では表せない。値（0.75）は `composeIdle` が持ち、`GlyphLayer` は掛けるだけ。
3. **accent をグリフ単位で `GlyphLayer` が解釈する。** §3e は `GlyphLayer` を触るファイルに挙げていないが、accent の錨と ink の相方が同じ face の層に入るため、層の `accent`（強調文字の移行）とは別に、グリフ単位の静的な accent を足した。差し替え文字が m 段のとき、accent なので 0.75 は掛けない（「他は ink。相方の m 段は ink 0.75」を ink の文字にだけ掛かると読んだ）。
4. **差し替え文字が accent の錨と同じスロットのとき**は accent の文字が 1 つだけになる（その小節は錨が差し替え文字を兼ねる）。それ以外は accent の文字は 2 つ（錨と差し替え文字）。小節 0（エポックの頭）は差し替えが無いので錨 1 つだけ。
5. **caption の罫の位置。** 「上に 12×2px」の隙間は前後行の罫（§3c.3、6px）に合わせて 6px、左端揃え。caption の上端と idle の行の間には版面の余白 24px があるので、罫はその中に収まる（テストで確認）。
6. **グラデーション（段階 C 判断 2）との整合。** idle の本体・差し替え文字は従来どおり身体のグラデーションを持つ。accent の文字は accent の身体（`[mix(accentNow, accentHigh, 0.3), accentNow]`）、ink の文字は ink の身体。m 段の 0.75 はグループの不透明度で掛かり、シェーダ（色の置き換え）と干渉しない。caption は従来どおり平塗り（ink、不透明度 0.6）。矛盾なし。
7. **idle の書体の切り替わり。** 認識（drop）の瞬間に idle の書体が新しい曲の主・副書体に変わる。散る側は旧書体のまま散り、新しい idle は散ったあと rise で出るので、同じ文字が書体だけ変わる瞬間は見えない見込み。

### 描画ノード・レイヤーへの影響

- `skText` の数は変わらない（idle 5〜9 文字、caption 1）。idle の層は 2 → 3（主 / 副 / 差し替え。React の層が 1 つ増えるだけで、描画命令は増えない）。
- オフスクリーンのレイヤーが idle 中に 1 枚増える（`idle-shadow`）。bounds は idle の 4 行 × 3 列なので版面のほぼ全体（§6.2 の見積りどおり全画面規模のオフスクリーン + ぼかし）。主役の行と idle は同時に出ないので、同時に存在する影のレイヤーは常に 1 枚。
- caption の罫 `Rect` が 1 つ増える（caption がある時だけ）。
- UI スレッドの導出は増えない（色は既存の `inkNow` / `accentNow` / 身体を使い、`alpha` は既存の不透明度の導出に掛けるだけ）。

### テスト（書いたもの。未実行）

- `idleComposition.test.ts`: 錨は primary・相方は secondary、エポックに accent の錨がちょうど 1 つでエポック内は同じ行、accent の行がエポックで変わる、差し替え文字は accent で accent は 1〜2 文字、m 段の ink は alpha 0.75（他は無し）。`idleFaces`: 未認識、最多、同数は先の行、1 種なら gothic、gothic 主書体は bold、空の lines、3 種でも 2 つまで。既存の構造テストは無変更。
- `GlyphLayer.test.tsx`: accent のグリフは accent の層でなくても accentNow と accent の身体、`alpha` が動きの不透明度に掛かる。
- `LyricStage.test.tsx`: 「idle の焦点は画面中心やや上」を「accent の錨の中心」に置き換え、エポックが変わると焦点が動く、書体の読み込み前は `IDLE_FOCUS`。「idle に影なし（段階 E で足す）」を「idle の全グリフを包む影が 1 つ、caption と罫は外」に置き換え。新規 describe「the idle print」: 未認識は mincho-old + gothic、認識済みは曲の主・副書体、gothic 主書体は錨が bold、すべて 2 書体以内、accent は錨と差し替え文字、caption は xs・0.6・12×2 の accent の罫（位置と版面の余白内）、曲が無ければ罫なし。書体の判定は `useStageTypefaces` と `createStageFont` を書体名つきのモックに差し替えて行う。
- 書いていないもの: drop で散る idle が旧書体のまま散ること（`Drop.idleFaces`）。

### 実機で確認すること（段階 E）

- 静かな部屋で idle が「刷り物」に見える（錨が明朝または曲の主書体、1 つが特色、相方は小さく副書体、m 段が少し沈む）。
- 灯が accent の錨に当たり、16 秒ごとに別の行へ滑る。それが「動いている背景」に見えない。錨が強すぎれば `TIERS` を落とす。
- 差し替わる文字が特色で現れ、次の差し替えまで特色のまま。特色が 2 文字になる小節がうるさくないか。
- caption の上の特色の罫が見え、caption 行・操作列と重ならない。
- idle の影: 灯の当たる面でだけ文字の下に影が見える。**fps 55 以上**（idle の影は全画面規模のオフスクリーン。§6.2）。割れたら idle だけ双子方式か影なしに退避。
- 主書体が brush / gothic-heavy の曲で、錨の字面が版面（ワードマーク行・caption 行）に掛からない（判断 1）。
- 曲の認識（drop）で idle が散るとき、書体が一瞬切り替わって見えない（判断 7）。

### 段階Eの検証（相棒、2026-11-09）

- typecheck 通過。typesetting の7スイート176件全通過（書き換えた2件＝「idleの灯は錨」「idleの影」含む）。
- 判断7点は妥当と判断し承認。判断1（composeIdle は寸法を gothic で測り続け、役割だけ付ける）は、認識の瞬間に行が動かないための措置として妥当。副作用（brush 主書体の曲で錨の字面がわずかにずれる可能性）は実機確認項目として記録済み。
- 「最も多い書体」の数え方（1行1票、同数は先出優先、副書体は2番目・1種のみなら gothic）は決定的で再現可能。承認。

## 段階 F: クロームの統一

前提: `expo-font ~57.0.4` は所有者が直接依存に追加済み（`package.json`、`app.json` の config plugin）。ネイティブモジュールなので Development Build は再ビルドが要る。

- **色（`src/theme/chrome.ts`、新規）。** `chromeTheme(palette, fonts?)` が §3f.2 の式どおり ink / inkMuted（ink→地 0.45）/ border（ink→地 0.65）/ accent / surface（地→ink 0.06）/ scrim（地 0.6）/ pressed（accent 0.18）を導出する。`mixHex` は段階 A の `palettes.ts` のものを使い、`withAlpha` は既存の `rgbaOf` の別名として置いた（同じ関数を 2 つ作らない）。`DEFAULT_CHROME_THEME`（`DEFAULT_PALETTE` 由来、フォント無し）と、書体の解決 `chromeFont(theme, 'regular' | 'bold')`（読み込み済みなら `fontFamily` だけ、未読込なら `fontWeight` 400 / 700 のシステム書体）も同じファイル。
- **書体（`src/theme/chromeFonts.ts`、新規）。** `useChromeFonts()` が `expo-font` の `useFonts` で `ZenKakuGothicNew-Regular` / `-Bold`（同梱済みの 2 ファイル。書体数は増えない）を読み込み、未読込・失敗時は `{}`、読み込み後は 2 つの名前を返す（`loaded` だけに依存する `useMemo` で、状態が変わるときだけ新しいオブジェクト）。`App.tsx` が呼び、`MusicageApp` に `chromeFonts` prop で渡す。待たない（スプラッシュで止めない）。
- **`MusicageApp`。** `stage.source.direction?.palette ?? DEFAULT_PALETTE` の background / ink / accent と `chromeFonts` を依存に `chromeTheme` を `useMemo` し、`RecognitionControls` / `ListeningControls` / `SettingsSheet` / `FixtureControl` に `theme` で渡す。ワードマークは gothic bold 12pt・字間 5・ink 0.85（位置・行の余白は不変）。状態は 6px の点（`StatusDot`）＋状態語 gothic regular 10pt・字間 2.5・inkMuted。点は idle が中抜き（1px の accent の輪）、listening が塗り、MATCHING / LYRICS が塗り＋外周 1px の輪（1px の隙間を空けた 10px の輪）。輪の箱は常に 10px なので、状態が変わっても状態語は動かない。アニメーションは無い。
- **`ChromeButton`（`src/components/ChromeButton.tsx`、新規）。** 最小高さ 48、角丸 14、枠 1px border（`primary` は accent）、地 scrim、押下で地 pressed、無効 0.4。文字 gothic bold 12pt・字間 1.5・ink 0.9。`RecognitionControls` の 2 つ（曲を読み取る＝primary、設定）、`ListeningControls` のマイク、`SettingsSheet` の閉じるをこれに置き換え、3 ファイルにあったボタンのスタイルの重複を消した。testID `recognize-button` / `settings-button` / `microphone-button` / `settings-close` を足した（既存の testID・アクセシビリティラベルは不変）。
- **文（エラー・案内）。** gothic regular 13pt・行送り 20・inkMuted・最大幅は現状（認識 300、マイク 280）。
- **`SettingsSheet`。** 幕 scrim、地 surface、上辺だけ 1px border、角丸 16。見出し gothic bold 15pt・字間 2・ink、ラベル gothic regular 14pt・ink、説明 gothic regular 12pt・inkMuted。`Switch` は `trackColor={{ true: accent, false: border }}`、`thumbColor={ink}`。
- **`FixtureControl`（開発のみ）。** 色だけ: 枠 border（再生中は inkMuted）、地 scrim、文字 inkMuted（再生中は ink）。書体はシステムのまま。
- 予約帯（ワードマーク行 28、操作列 130）、ボタンの高さ 48、操作列の gap 16 は変えていない。
- **独自色の除去の確認。** `src`・`App.tsx` を旧色（`#F4F0E6` `#A9AAA4` `#D8D0BA` `#171B1A` `#F7F2E5` `#C8C6B8` `#D8D4CA`、`rgba(17, 21, 20` `rgba(226, 219, 198` `rgba(169, 170, 164` `rgba(16, 17, 18` `rgba(244, 240, 230` `rgba(0, 0, 0, 0.5`）で grep して 0 件。クロームの 7 ファイル（`MusicageApp` / `ChromeButton` / `RecognitionControls` / `ListeningControls` / `SettingsSheet` / `FixtureControl` / `chrome.ts`）に `#RRGGBB` / `rgba(` の直書きは 0 件（`chrome.ts` のコメント 1 行だけ）。残る色の直書きは `transparent`（状態の輪の非表示）だけ。ルートの `backgroundColor: DEFAULT_PALETTE.background` は舞台の地で、クロームではないので据え置き。

### 判断（段階 F）

1. **フォントは `theme` に載せた（§3f.2 の `chromeTheme(palette)` から引数を 1 つ足した）。** `chromeTheme(palette, fonts = {})` が `fonts` を `ChromeTheme.fonts` に入れて返す。各部品は `theme` 1 つで色と書体を受け取れ、`useMemo` の依存（色 3 つと `chromeFonts`）で、パレットが変わるときとフォントの読み込みが終わるとき（起動時に 1 回）だけ作り直される。色の式は §3f.2 のまま。
2. **`useFonts` は `App.tsx` で呼び、`MusicageApp` に prop で渡す（§3f.1 のとおりルート）。** `MusicageApp` の中で呼ばないことで、`MusicageApp.test.tsx`（既存 521 行）が `expo-font` の非同期の読み込みに巻き込まれない。`jest-expo` は `ExpoFontLoader` のネイティブモジュールをモックしているが、`useFonts` のフックを直接使うテストは `chromeFonts.test.tsx` だけで、そこでは `expo-font` を `jest.mock` して `[loaded, error]` を返させている。`jest/` に共通のモックは足していない。
3. **useMemo の依存はパレットのオブジェクトではなく色の文字列。** `stage.source` は useStageSource の `useMemo` で作り直されることがあるため、オブジェクトの同一性に頼らず background / ink / accent の値で比べる（`accentHigh` / `light` はクロームで使わない）。
4. **MIC OFF / MIC ERROR / マイク準備中の点は中抜き（idle と同じ）。** §3f.3 は idle / listening / matching / lyrics の 4 つだけを決めている。耳が動いていない状態はすべて「休んでいる」側に寄せた。色は accent のまま（エラーで色を変えると状態語の他に意味を足すことになるので足さない）。
5. **ボタンは `minHeight: 48`（§3f.3 は「高さ 48」）。** 現状と同じ `minHeight` にして、文字サイズ設定で文字が大きくなったときに切れないようにした。通常の 12pt では 48 ちょうど。
6. **ボタンの文字の ink 0.9・ワードマークの ink 0.85 は `rgba` の色で掛けた（`opacity` ではない）。** 文字だけを薄くし、枠や地に影響させないため。
7. **シートの幕は scrim（地 0.6）。** 旧 `rgba(0, 0, 0, 0.5)` も独自色とみなして置き換えた（§3f.2 のコメント「モーダルの幕」どおり）。
8. **`ListeningControls` のマイクボタンも地 scrim になった。** 旧は地なし（枠だけ）だった。§3f.3 の「3 つのボタンのスタイル重複をこの部品に寄せる」に従い、全ボタン同じ地にした。
9. **FIX ピルの地は scrim（旧 0.35 → 0.6）。** 開発のみ・実機判定の対象外なので、新しい色を足さず theme の値をそのまま使った。

### テスト（書いたもの。未実行）

- 新規 `src/theme/__tests__/chrome.test.ts`: §3f.2 の式どおり（DEFAULT_PALETTE で値を固定）、既定テーマ、フォント名の受け渡し、8 家族で ink/surface ≥ 10:1・inkMuted/地 ≥ 4.5:1・border が地より明るく ink と inkMuted より暗い、`chromeFont` の未読込 / 読込済み。
- 新規 `src/theme/__tests__/chromeFonts.test.tsx`（`expo-font` をモック）: 2 書体を要求する、未読込は `{}`、読み込み後に 2 つの名前、失敗は `{}`、状態が同じなら同じオブジェクト。
- 新規 `src/components/__tests__/ChromeButton.test.tsx`: 高さ・角丸・枠・地・文字の色と大きさ、primary の枠は accent、無効は 0.4 で押せない、theme 省略で既定、読み込み済みは gothic bold。
- `RecognitionControls.test.tsx` / `ListeningControls.test.tsx` / `SettingsSheet.test.tsx`: theme から色が来る（主ボタンは accent、設定は border、文は inkMuted、シートの地・上辺・角丸・見出し・ラベル・説明、Switch の iOS ホスト props `onTintColor` / `tintColor` / `thumbTintColor`）、theme 省略で `DEFAULT_PALETTE` 由来・システム書体。既存のテストは無変更。
- `MusicageApp.test.tsx`（新規 describe「MusicageApp chrome (stage F)」）: 状態の点（idle 中抜き / listening 塗り / matching 輪つき）、ワードマークと状態語が既定パレットから、フィクスチャ開始でフィクスチャのパレットへ、PAL ピルで次の家族へ色が変わる、`chromeFonts` を渡すと gothic に差し替わる。

### 実機で確認すること（段階 F）

- **再ビルドが要る**（`expo-font` はネイティブモジュール）。古い Development Build のままでは `useFonts` がネイティブを見つけられない。
- 画面全体が 1 つの刷り物に見える（ワードマーク・状態・ボタン・設定が舞台の墨と特色で刷られている）。8 家族（PAL ピル）でボタンの枠・状態語が読める。
- 起動直後にシステム書体から ZenKakuGothicNew に差し替わる瞬間が気にならない（気になれば `SplashScreen` で待つ）。差し替えでワードマーク行・操作列の高さが変わって舞台が動かない。
- 状態の点: idle 中抜き / LISTENING 塗り / MATCHING・LYRICS 輪つき が 6px で見分けられ、点滅しない。
- 主ボタン（曲を読み取る）の accent の枠が強すぎない（sumi の赤で特に）。押下の色（accent 0.18）が見える。
- 設定シート: 地が緑がかった黒でなく、曲の地に近い色。Switch の on が accent、off の溝が border で見える（iOS の off の溝は `tintColor` が枠線にしか効かない場合がある。見えにくければ `ios_backgroundColor` を足す）。
- 曲が変わったとき（認識のドロップ）クロームの色が即時に切り替わり、ちらつきに見えない。

### 段階Fの検証（相棒、2026-11-09）

- typecheck 通過。app＋components＋theme の9スイート112件全通過（SettingsSheet の Switch props の確認含む）。
- 旧クローム独自色の grep 0件を報告で確認。判断6点は妥当と判断し承認（minHeight 48、MIC系の点は中抜き、など）。
- expo-font（~57.0.4）の依存追加と app.json の config plugin は相棒が実施し、このコミットに含めた。実機の書体反映には再ビルド（TestFlight）が必要。

## 全体検証（相棒、2026-11-09）

- 段階A〜Fの実装と検証が完了。コミット：84a6670（設計）/ 8c49e5e（A）/ 5245758（B）/ cbadcc7（C）/ 686f8b7（D）/ c13a8ae（E）/ 0444d43（F）。
- 全体テスト：50スイート632件全通過（着手前ベースライン424件から+208件）。typecheck 通過。
- 段階G（実機所見による数値調整）は未着手で、TestFlight配信後の本人の所見待ち。調整候補は設計書§3各所とGの節に列挙済み（グラデーション振幅、灯の定数、縦組み16文字/列の是非、idleの影のfps、主ボタンのaccent枠の強さ等）。

## 実機所見対応: 歌詞なしでも音楽に反応する舞台（2026-11-09、ブランチ `fix/no-lyrics-visual`）

所見: 曲は認識できたのに LRCLIB に同期歌詞が無い曲では舞台が idle のままで、曲名が caption に出るだけ。音楽が鳴っているのに「何も起きていない」ように見えた。あわせて LRCLIB の `/api/get` が表記ゆれで外れる場合の取りこぼしも直す。設計書 §7 に 2026-11-09 改定として「銘板」の項を足した（AGENTS.md の「変えるときは設計書を直してから」）。

### 判断

1. **3 つ目の舞台ソース `unsynced`（銘板）。** `LyricResult` が `plain` / `instrumental` / `lyrics_unavailable` で track が確定しているとき、`StageSource` は `{ kind: 'unsynced', track, direction, reason, dropAtMs }`。idle には落とさない。`not_recognized` と結果なしは従来どおり idle。`UnsyncedKind` と `isUnsyncedKind` は `src/recognition/types.ts`。
2. **銘板の組版（`src/typesetting/nameplate.ts`、純関数 `composeNameplate`）。** 版面の中を上から: 曲名の領域 → 24px → アーティストの accent 罫 12×2 と 6px 下にアーティスト行 → 20px → バンドメーターの高さ 36px（版面の下端に立つ）。caption 行に注記。
   - 曲名 = 主役の行として `layoutLine`（xl、idle の主書体 `faces.primary` とそのウェイト、`rise`、`hold: pulse`、オーナメント none）。かな・漢字を 1 字でも含めば縦組み（置物自身の書き方）、ラテンだけなら横組み。縦組みは領域の中で上下中央に寄せる。長い曲名は `layoutLine` の既存規則で 1 段ずつ下がる。接地影・墨の身体・灯の焦点は主役の行と同じ経路（`LineScene` を流用）。
   - アーティスト = s（版面幅に入らなければ xs）、副書体、平塗り（caption と同じ）、Group 不透明度 0.6、accent の 12×2 罫。曲名と同時に現れる（同じ着地で `fade`）。
   - 注記 = caption 行、gothic xs、ink 0.6。文言は `recognitionCopy.ts` の `unsyncedNote(kind)`: `lyrics_unavailable`「歌詞が見つかりませんでした」、`plain`「時刻つきの歌詞が見つかりませんでした」、`instrumental`「歌のない曲として登録されています」。「同期歌詞」というラベルは出さない（製品の決まり）。
3. **バンドメーター（`bandMeter.ts` + `BandMeter.tsx`）は刷られた目盛りで、光らない。** 24 本の 2px 罫、無音で 3px、全開で 36px × 罫ごとの形係数（0.72〜1 の決定的ハッシュ。平らなブロックにしない）。左端が低域、中央が中域、右端が高域で、その間は線形に混ぜる。色は `inkNow`（surge 追従の墨）、不透明度 0.7（rule オーナメントと同じ）。
   - 駆動は `beatValues.low / mid / high`（`useBeatSharedValues` が attack 20ms / release 150ms で平滑化済み）を、1 つの `useFrameCallback`（UI スレッド）で τ = 120ms（拍パルスの減衰と同じ）の一次追従、各罫は `useDerivedValue` で矩形を導出。**React の毎フレーム再レンダーは無い**。無音では包絡が 0 に落ちて基線の目盛りだけ残る。reducedMotion ではフレームコールバックを止めて基線に固定。
   - アンチゴール: 動くのは罫の高さだけで、全面の輝度は変えない。拍にも音量にも文字の大きさは直接追従させない（曲名の `pulse` は他の行と同じ規則）。語・音節の擬似同期は無い。
4. **ドロップは歌詞なしの曲でも発火する。** `useStageSource` の発火条件を `timedTrackId` から `namedTrackId`（結果のある track の trackId）に変えた。同じ trackId の再認識・再解決（plain → lyrics_unavailable など）では発火しない。`unsynced` ソースは drop の effect がその track を見た次のレンダーから出す（新しい state `confirmedTrackId`）。その前の 1 レンダーは track つきの idle で、舞台はそこから散る idle グリフを取る（同期曲の「最初の行は 1 レンダー後に乗る」と同じ形）。フィクスチャ再生中は銘板を出さない（最初の tick 待ちの間も idle）。
5. **`LyricStage` の行の識別を index から key に。** `LineScene.key`（`line:<index>` / `title:<artist>/<title>`）で drop の対象行と退場の判定を行う。銘板の曲名は index `TITLE_INDEX = -3`（seed 用）。銘板の開始時刻は `performance.now()`（舞台時計と同じ基準）を key が変わったときに取る。銘板 → idle（曲を見失った）では曲名が退場レイヤーに残り、`rise` の退場（320ms）で消える。アーティスト・メーター・注記は即時に消える（退場なし）。
6. **行が無くても曲の方向を作る。** `directSongByRules([], seed)` で家族（palette / texture）を決めるので、歌詞なしの曲でも地の色・クロームが曲ごとに変わる。行の direction が無いので idle の書体規則は未認識と同じ（`mincho-old` / `gothic`）になり、銘板もその書体。plain の本文を方向決めの材料に使うかは据え置き（後述）。
7. **LRCLIB フォールバック（`lrclibClient.ts`）。** `/api/get` が 404 なら `/api/search?track_name=&artist_name=`（アルバム名も長さも送らない。送るものは従来と同じ 2 つの名前だけ）。候補の選び方 `pickSearchCandidate`:
   - track に `durationMs` があれば、長さの差が **3 秒以内**で最寄りの 1 件。範囲内に無ければ null（同名の別録音に同期すると偽同期になる）。長さの無い候補は数えない。
   - 無ければ、正規化した曲名とアーティストが両方一致する候補。正規化 `normalizeName` = NFKC → 小文字 → 括弧の後置詞（`(Remastered)` など。全体が括弧なら残す）除去 → 空白・句読点・記号を除去。字種の翻字はしない。
   - 同点は synced > plain > instrumental > 検索順。歌詞も instrumental 印も無い候補は数えない。
   - ShazamKit の `SHMediaItem` は長さを返さないので、**今は名前一致の経路だけが動く**。`durationMs` は `NativeRecognitionEvent` → `EarRecognition` → `Track` に配線だけした（Swift は未送信、`Track.durationMs` は報告が無ければフィールド自体を付けない）。
   - 検索でも見つからなければ従来どおり `lyrics_unavailable`。エラーの意味（aborted / http / malformed / network / rate_limited）は `/api/get` と同じ。
8. **plain 歌詞（時刻なしテキスト）の本文表示は今回スコープ外。** 新しい銘板モードで受け（注記は「時刻つきの歌詞が見つかりませんでした」）、本文は出さない。出すなら設計書で「行を追わない」表示（例: 連・段落単位で拍に乗せずに流す）を決めてから。

### 特徴量ストリームの確認（認識完了後も舞台へ流れ続けるか）

コードで追った経路と結論: **止まる経路は無く、直すものは無い。**

- Swift（`ExpoMusicageEarModule.swift`）: `analysisMixer.installTap` のクロージャは、`matchSink.current()` が nil でも毎バッファ `analyzer.push` を呼び、`onFeatures` を送る。照合の終了 `endMatch()` は `matchSink` を nil にし `SHSession` を捨てるだけで、tap も engine も止めない。tap と engine を止めるのは `stopListening()`（マイク停止・OnDestroy）だけ。
- JS モジュール（`modules/expo-musicage-ear/src/index.ts`）: `addFeaturesListener` は `onFeatures` を常時購読。認識イベントとは独立。
- `useNativeEar`: `statusRef === 'listening'` の間だけ `emitter.emit`。status を変えるのは start / stop / `audio_setup_failed` / `interrupted` / AppState の非アクティブ化で、認識の完了・失敗・キャンセルは関係しない。
- `useEarRecognition`: マイクの状態に触れない。`cancel()` は `recognizer.cancelMatch()`（Swift では `endMatch`）だけ。
- `useStageSource`: 購読 effect の依存は `[beatValues, earStream, status]`。`result` が変わっても再購読・解除しない。`beatValues.write`（low / mid / high の包絡、pulse など）と `surge` / `silence` は毎フレーム書く。
- `LyricStage` → `BandMeter`: `beatValues.low / mid / high` を UI スレッドで直接読む。
- テスト: `useStageSource.test.tsx`「the band values keep flowing to the shared values while the nameplate is on stage」で、unsynced ソースのまま耳フレームが shared value に届くことを確認（書いたが未実行）。
- 実機で追加確認が要るのは、ShazamKit の照合中〜直後に `analyzer.push` の処理落ちが無いか（tap のスレッドで `matchStreamingBuffer` と FFT が同居する）。Swift は変えていない。

### 変更ファイル

- 変更: `modules/expo-musicage-ear/src/types.ts`（`durationMs`）、`modules/expo-musicage-ear/src/mapNative.ts`、`src/recognition/types.ts`（`durationMs`、`UnsyncedKind`、`isUnsyncedKind`）、`src/recognition/lrclibClient.ts`（search フォールバック）、`src/recognition/recognitionCopy.ts`（注記 3 種、`unsyncedNote`）、`src/app/useStageSource.ts`（`unsynced` ソース、`confirmedTrackId`、drop の条件）、`src/typesetting/LyricStage.tsx`（`unsynced` の描画、行の key 化）、`docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（§7 の改定）、本ファイル。
- 新規: `src/typesetting/nameplate.ts`、`src/typesetting/bandMeter.ts`、`src/typesetting/BandMeter.tsx`。
- テスト（書いたもの。**未実行**。実行は呼び出し側）: 新規 `src/typesetting/__tests__/bandMeter.test.ts`、`src/typesetting/__tests__/nameplate.test.ts`、`src/recognition/__tests__/recognitionCopy.test.ts`。更新 `src/app/__tests__/useStageSource.test.tsx`（「plain は idle」を「plain / instrumental / lyrics_unavailable は銘板、結果なしは idle」に置き換え、drop の発火・非発火、最初のレンダーが idle、フィクスチャ優先、特徴量の継続）、`src/typesetting/__tests__/LyricStage.test.tsx`（新 describe「the nameplate」: 曲名が影の下の主役の行、アーティスト、注記 3 種、メーター 24 本の位置・色・基線高さ、reducedMotion、版面内、灯の焦点、歌詞なしでも drop で idle が散り曲名が落ちる、銘板 → idle の退場）、`src/recognition/__tests__/lrclibClient.test.ts`（404 → search、URL の中身、候補選択の全規則、normalizeName）、`src/recognition/__tests__/types.test.ts`、`modules/expo-musicage-ear/src/__tests__/mapNative.test.ts`、`src/app/MusicageApp.test.tsx`（「plain は idle caption」を銘板と注記に置き換え）。
- 既存テストで仕様が変わったもの: `useStageSource.test.tsx`「a plain-lyrics result or no result is an idle source」と `MusicageApp.test.tsx`「passes a plain-lyrics result as an idle caption only」を新仕様に書き換えた。`lrclibClient.test.ts`「maps LRCLIB 404 to no record」は 404 が 2 回（get と search）になる前提に更新。実在の歌詞・曲名は使っていない。

### 描画ノード・レイヤーへの影響

- 銘板中: 主役の行（曲名）は同期曲と同じ（接地影のオフスクリーン 1 枚、グラデーション）。追加は `skRect` 24 本（メーター）+ 1 本（アーティストの罫）、アーティストの `skText`（平塗り）、注記の `skText` 1 つ。オフスクリーンは増えない。
- UI スレッドの導出: メーターのフレームコールバック 1 つ + 罫ごとの `useDerivedValue` 24 個（矩形）。毎フレームの React 再レンダーは無い。

### 実機で確認すること（歌詞なしの舞台）

- 同期歌詞の無い曲（インストゥルメンタルを含む）を認識させたとき、idle ではなく曲名が大きく出て、アーティストが小さく、足元のメーターが音に合わせて動く。注記が caption 行に 1 行で読める。
- メーターが「光っている」ように見えない（細い墨の罫の高さだけが動く）。ベースで左、ボーカル帯域で中央、シンバル・歯擦音で右が立つ。無音（針を上げる）で 1 秒以内に基線に落ちて止まる。
- 認識の瞬間に idle グリフが散って曲名が拍頭に落ちる（同期曲と同じドロップ）。同じ曲をもう一度読み取っても再発火しない。
- 曲名が縦組み（日本語）/ 横組み（英語）で版面に収まり、ワードマーク・操作列・caption 行に掛からない。長い曲名が小さくなりすぎないか。
- 曲が変わると地の色とクロームも変わる（行が無くても家族が決まる）。
- 歌詞ありの曲 → 歌詞なしの曲、歌詞なし → 歌詞あり、歌詞なし → 見失い（idle）で、交代が崩れない（曲名の退場、メーター・注記の消え方）。
- fps 55 以上（メーター 24 本 + 曲名の影の同時描画）。
- LRCLIB: 以前「歌詞なし」だった曲のうち、表記ゆれ（括弧の後置詞、全角）で外れていたものが検索フォールバックで同期歌詞に変わるか。逆に同名の別録音を拾って同期がずれる曲が無いか（長さが取れないので名前一致だけで選んでいる。ずれる例があれば `/api/search` の結果の `duration` と ShazamKit の照合位置から長さを推定する案を検討）。

### 据え置き・申し送り

- plain 歌詞の本文表示（判断 8）。
- 歌詞なしの曲の書体は未認識と同じ 2 書体（判断 6）。plain のテキストや曲名から書体・家族を選ぶかは、本文表示の設計と一緒に決める。
- `durationMs` の供給元が無い（ShazamKit は長さを返さない）。Apple Music のカタログ照会や検索結果の長さの推定は別件。
- 以上はすべて **未検証**（テスト・typecheck 未実行、実機未確認）。
- 検証結果（2026-11-09、呼び出し側で実行）: `npm test -- --watchman=false` は 53 スイート・690 件全通過、`npm run typecheck` も通過。

## 段階 H: idle 時計化（§3e 差し替え、2026-11-09）

### 経緯（所有者判断）

段階 A〜F の実機確認で、所有者が idle 画面（数字と記号のタイポグラフィ・ポスター。PR #6 + 段階 E）を「バグってるようにしか見えない。謎の UI」と却下した。意味のないダミー文字が浮いていることが根本の原因と判断し、**idle は時計にする**と所有者が決めた。視覚改修設計 §3e（idle の刷り物化）はこの範囲で差し替え。設計書 2 つに改定の注記を足した（`2026-10-18-lyric-typography-object-design.md` の「歌詞が無いとき」、`2026-11-09-visual-overhaul-design.md` §3e の冒頭）。

### 実装

- **`composeClock(now, viewport, track, measure, timeMeasure)`（`idleComposition.ts`、`composeIdle` を置き換え）。** `measure` は gothic（秒・日付・caption・版面）、`timeMeasure` は mincho-old（時刻）。戻り値は `IdleComposition`（glyphs + caption）に `focus?: { x, y }`（px、HH:MM の箱の中心）を足したもの。
  - 時刻行 `HH:MM`（24 時間、ゼロ詰め）: mincho-old、`face: 'primary'`、index 100〜104。
  - 秒 `:SS`: gothic、時刻の 0.32 倍、alpha 0.55、時刻と同じベースライン、時刻行の直後。`face: 'secondary'`、index 200〜202。
  - 大きさ: 「HH:MM:SS」の幅が版面幅の 94% になる大きさを、基準 100px での実測から比例で求め、`[CLOCK_MIN_PX 48, CLOCK_MAX_PX 168]` に収める。
  - 数字は**最も広い数字の幅のセル**に中央揃えで置く（手組みの等幅数字）。プロポーショナルな数字でも、数字が変わったとき隣が動かず、行全体が左右に揺れない。行の中央揃えもこのセル幅の合計で行うので、大きさ・位置は時刻によらず一定。
  - ベースライン: 版面の上から 38%。ただし時刻の字面の上端が版面の上端より上に出ないよう下げる。
  - 日付行 `M月D日（曜）`（曜日は漢字 1 字、括弧は全角）: gothic、`viewport.width × 0.066`（s = 0.06 よりやや大きめ）、alpha 0.75、自分の幅で水平中央。ベースラインは時刻のベースライン + 時刻の大きさ × 0.55 + 28px（版面の下端を超えるなら上げる）。**曜日の漢字だけ `accent: true`**。index 0〜（1 日の中では不変）。
  - caption は従来どおり `captionText(track)`（版面の左端、caption 行、xs。track が無ければ null。時計の位置は track の有無で変わらない）。
- **`LyricStage`。**
  - 時刻の state `clockNow`。`showIdle` の間だけ `useLayoutEffect` が秒の境目（+15ms の余裕）ごとに `setTimeout` を張り直し、**秒が実際に変わったときだけ** state を更新する（早く発火したタイマーは同じ Date を返すので React は再レンダーしない）。React の再レンダーは時計のために毎秒 1 回まで。layout effect なので、idle が出た最初のフレームから現在時刻になる。
  - `composeIdle(epoch, bar, …)` を `composeClock(clockNow, …)` に替え、idle の合成から bar / epoch への依存を外した。無音でも止まらない。
  - 書体: 時刻は `CLOCK_TIME_FACE`（mincho-old）、秒・日付・caption・caption の trace・散る idle は `CLOCK_TEXT_FACE`（gothic）で固定。曲の主・副書体（`idleFaces`）は銘板だけが使う（銘板のアーティスト用に `plateSecondary` を分けた）。
  - 灯の焦点: `idle.focus` があればそれ（uv に換算）、無ければ従来の「primary かつ accent のグリフ」の中心（時計では該当なし）、それも無ければ `IDLE_FOCUS`。時計の焦点は秒・分で動かないので、焦点の書き込みは idle に入ったとき（とビューポートの変化）だけ。
  - 影（`idle-shadow`、face 別 2 層を 1 枚の接地影で包む）、ドロップ時の散り（`idleExit`）、caption と 12×2 の罫、caption の trace、グラデーションの身体は従来どおり。

### 判断

1. **時計の滞留は `still`（ポスターは `breathe`）。** `breathe` はグリフごとに原点まわりで拡縮するので、数字の並びが互いにずれて揺れて見え、「バグに見える」所見を繰り返すおそれがある。壁時計は揺らさない。音への応答は灯・地・テクスチャ（拍・帯域・サビ）が受け持つ。
2. **登場の `rise` は idle に入るたび 1 回。** 時刻を `idleStartedAtRef`（`showIdle` が偽 → 真になったレンダーの `performance.now()`。初回は `nowMonotonicMs`）から上げる。ドロップ後は従来どおり `max(idle 開始, 散り終わり)`。毎秒の更新はこの値を変えず、グリフの key（index）も変わらないので、`AnimatedGlyph` は再マウントされず、動きの導出の依存も変わらない（entrance は再生されない）。
3. **毎秒の更新が entrance・ドリフトを壊さない方法。** (a) 時刻は `LyricStage` の中の state で、`nowMonotonicMs` や舞台時計 `time` の錨には触れない（錨の effect は `nowMonotonicMs` にだけ依存）。(b) idle の層の `lineStartedAtMs` は idle の開始時刻の ref で、毎秒変わらない。(c) グリフの index は行ごとの固定帯なので key が安定し、文字だけ差し替わる。(d) 主役の行・退場・ドロップの計算は `scene` / `scheduled` / `dropAtMs` にだけ依存し、時計の state を見ない。(e) 焼き付きドリフトは `MusicageApp` のドリフト View（舞台全体を包む）で、`LyricStage` の再レンダーと独立。
4. **秒の更新は `setInterval(1000)` ではなく秒の境目に合わせた `setTimeout`。** `setInterval` は位相がずれ、表示が最大 1 秒遅れたり秒が飛んだりする。
5. **大きさの下限 48px は「実測が壊れたとき」の保険。** 実フォントでは 390pt 幅で fit がおよそ 110〜125px の見込み（ZenOldMincho の数字幅を 0.5〜0.55em と仮定。この環境ではフォントの実測をしていない）。依頼の目安 120〜160px より小さく出る可能性がある。下限を 120 にすると、数字の広い書体・狭い画面で版面からはみ出すので、fit（版面幅の 94%）を優先した。実機で小さすぎれば `TIME_WIDTH` か秒の比率（0.32）を調整する。
6. **書体は時計と caption で 2 書体（mincho-old + gothic）に固定。** 曲が認識されていても idle 画面の書体は 2 つまで（caption を曲の副書体にすると 3 書体になる）。散る idle も同じ書体なので、`Drop.idleFaces` は不要になり外した。
7. **日付行の幅は日によって変わる（中央揃え）。** 1 日 1 回なので許容。秒・分では動かない。

### ポスター前提の仕組み: 外したもの・残したもの

- **外した**: `composeIdle` 本体、`COLUMNS` / `ROWS` / `TIERS` / `MIN_COMPANIONS` / `MAX_COMPANIONS` / `ZIGZAG` / `MIN_ROW_PITCH` / `MUTED_ALPHA`、`fnv1a`、`Cell`、`IDLE_EPOCH_BARS`（参照が `LyricStage` だけだった）。`LyricStage` の epoch / barInEpoch、bar と epoch の開始時刻の ref、差し替えグリフ（index ≥ 1000）の専用層 `idle-swap`、`Drop.idleFaces` と `idleFacesShownRef`、散る idle 用の書体ゲッター 2 つ、`DEFAULT_IDLE_GLYPHS` の import。
- **残した**: `IdleTrack`、`IdleComposition`（`focus` を追加）、`captionText`、`IdleFaces` / `idleFaces` / `UNRECOGNIZED_IDLE_FACES`（銘板とそのテストが使う）、`splitByFace`（face 別 2 層）、`idle-shadow`、`idleKey`（ドロップ後の再マウント）と `idleRiseAtMs`、`idleExit`（散り）、caption の trace、灯の accent 錨のフォールバック。`PlacedGlyph` の `face` / `accent` / `alpha` / `phaseOffset` フィールドと `GlyphLayer` の解釈（時計が `face` / `accent` / `alpha` を使う。`phaseOffset` は今は誰も付けないが、`motion` の入力として残した）。
- **触っていない**: director 側の `DEFAULT_IDLE_GLYPHS` と `SongDirection.idleGlyphs`（演出 JSON の契約・検証・フィクスチャ）。idle の描画では使わなくなった。

### 変更ファイル

- 変更: `src/typesetting/idleComposition.ts`、`src/typesetting/LyricStage.tsx`、`src/typesetting/layout.ts`（`PlacedGlyph` のコメントだけ）、`docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`、`docs/superpowers/specs/2026-11-09-visual-overhaul-design.md`、本ファイル。
- テスト（書いたもの。**未実行**）: `src/typesetting/__tests__/idleComposition.test.ts` を時計用に書き換え（固定の Date で: 文字列とゼロ詰め・24 時間・年末年始、index の帯、秒・分の変化でセルの中心・ベースライン・大きさ・焦点が不変、94% 幅と中央、上限・下限、ベースライン 38% と日付の間隔、日付の中央と大きさ、版面内、焦点 = HH:MM の中心、face / accent / alpha、caption。`idleFaces` のテストは無変更）。`src/typesetting/__tests__/LyricStage.test.tsx`（「空行・未スケジュールで idle」を時計の文字列で確認、「bar で組み替わる」を削除し新 describe「the idle clock keeps wall time」: 秒の境目で同じ key のまま数字だけ変わる・コロンは変わらない・bar と無音に依存しない・合成は 5 秒で 4〜5 回まで・行が出ている間は 0 回・entrance の起点が毎秒の更新で変わらない。焦点のテストを「HH:MM の中心」「時計が進んでも灯は動かない」に置き換え。「the idle print」を「the idle clock」にして、書体は曲によらず mincho-old + gothic、accent は曜日の 1 字だけ、に置き換え。影・caption・罫・ドロップの散りと trace のテストは無変更）。時刻は `jest.setSystemTime` で固定（日曜 2026-11-08 09:05:07.500、ローカル時刻）。

### 描画ノード・レイヤーへの影響

- idle の `skText` は 5〜9 → 16 前後（日付 7〜10 + 時刻 5 + 秒 3）。層は 3 → 2（差し替え層が無くなった）。オフスクリーンは従来どおり `idle-shadow` の 1 枚（範囲は時計の 2 行に縮む）。
- UI スレッドの導出は増えない（滞留が `still` になり、むしろ毎フレームの計算は軽くなる）。JS は毎秒 1 回の合成と再レンダー。

### 実機で確認すること（段階 H）

- idle が「時計」として一目で読める。時刻の大きさ（見込み 110〜125px）が足りるか、版面からはみ出さないか。ZenOldMincho の数字とコロンの見え方。
- 秒が毎秒変わるだけで、コロンや他の数字がちらつかない・揺れない。分が変わるとき時刻行が左右に動かない。
- 日付の曜日 1 字だけが特色で、うるさくない。日付の 0.75・秒の 0.55 が読める。
- 灯が時刻に当たって止まっている（秒で動かない）。無音でも時計は進み、灯だけが絞られる。
- 曲の認識（ドロップ）で時計が散って最初の行が落ちる。曲が終わって idle に戻ると時計が rise で出る。空行（間奏）のたびに時計が出入りして、うるさくないか。
- 長時間の常時表示で焼き付き回避のドリフトが従来どおり効いている。毎秒の再レンダーで fps が落ちない・電池の減りが目立たない。
- 日付が変わる瞬間（0:00）に日付行が正しく切り替わる。

### 統合検証（相棒、2026-11-09、段階H＋銘板）

- リモートの feat/visual-overhaul に別スレッドの銘板スナップショット（1b336df）が入ったため、ローカルで銘板（4d8dcc8）→段階H（4f1012d）の順に積み直して統合した。リモートの LyricStage.tsx は銘板コミットと blob 一致を確認済みで、今回の push は時計側の差分8ファイルのみ。
- 統合ツリー全体検証：テスト 686 件全通過、typecheck 通過。

## 改善サイクル（2026-11-09 夜、ブランチ `fix/nameplate-polish`）

所有者の指示「クロードを使って改善を回して」による 1 サイクル。土台は `feat/visual-overhaul` の先端 06d5044（大改修 A〜F＋銘板＋段階 H・時計）。実機所見はまだ無く、コードを読んでの堅牢化が中心。設計判断は設計書 §7 に「（2026-11-09 夜 改定）」として足した。

### 着手前の現状判定（コードを読んだ結果）

| 項目 | 判定 | 根拠 |
|---|---|---|
| 1a 長い曲名・アーティスト名 | **直す** | 曲名は `layoutLine` が xs まで下げ、xs では列（行）数に上限が無い。縦組みは左へ、横組みは上下へ版面からはみ出しうる（xs で約 160 字超、横組みは曲名の領域の高さを超えた時点で、アーティストと罫に重なる）。アーティストは s → xs の 1 段だけで、xs でも幅を超えれば右へはみ出す。字面の高さは先頭 1 字の計量だけで測っていた（かなとラテン混在で罫・メーターとの間隔がずれうる）。 |
| 1b メーターの輝度規律 | **直す（一部は満たしていた）** | 色（`inkNow`）と不透明度（0.7 の定数）は固定で、高さは `clamp01` で上限が効いていた。ただし帯域値が NaN だと `clamp01` が NaN を返し、追従器（`followToward`）が NaN に固着して罫が消える。±Infinity も追従器を壊す。フレーム落ち（長い dt）で一気に目標へ跳ぶ。1 フレームの変化量を時定数と結びつけて検証するテストが無かった。 |
| 1c 無音時の基線・曲名の静止 | **直す** | メーターは帯域の包絡だけを見ており、無音判定（`silence`）を見ていない。環境雑音で帯域値が残ると基線に落ちない。曲名の `pulse` 滞留は、拍パルスこそ減衰して 0 になるが、拍エンジンは無音中も拍の格子（`nextBeatAtMs` / `periodMs`）を保つため、予測拍頭の前の引き戻し（anticipation、最大 2%）が拍ごとに続き、「呼吸」が止まらなかった。 |
| 1d 遷移 | **直す（3 件）** | (i) 予定なしに去る行（曲の差し替え・見失い）の退場は `nowMonotonicMs`（最後の行替えの時刻。数秒前のことがある）から計っていたため、退場が描かれる前に終わっていた（銘板の曲名だけは `performance.now()` で正しかった）。(ii) 同期あり／銘板 → 新しい曲 では、結果の確定までの 1 レンダーだけ idle（時計）が出て、次のレンダーのドロップがそれを「散らす idle」として拍頭まで不透明度 1 で保持していた（曲と曲の間に時計が最大 1 秒ちらつく）。(iii) ドロップで入った曲名（行）が idle を挟んで同じ key で戻ると、再びドロップの対象になっていた。あわせて、銘板には無音で idle に譲る規則が無かった（同期歌詞の行は 4 秒で idle に落ちる）。 |
| 2 前後行と予約帯 | **既に満たしている（閉じる）** | 前後行は段階 C で `contextLine` が版面（`printArea`）にクランプするようになり、段階 D で主役の行と同じ `lineArea(printArea(...))` を受け取る。下端のクランプが上端より優先（`top = min(max(top, area.top), area.bottom − blockHeight)`）なので、何行に折り返しても caption 行と操作列の帯に入らない。idle の時計（`composeClock` → `printArea`）と銘板（`LyricStage` の `area` = `printArea`）も同じ関数・同じ定数（`TOP_RESERVED` / `BOTTOM_RESERVED` / `CAPTION_GAP`、`layout.ts`）を使う。既存テスト「context lines stay inside the print area」と §3d の全オーナメント × 縦横のテストが根拠。今回は回帰の歯止めとして、横組みの主役の行の下に何行にも折り返す次の行を置くテストを 1 件足しただけで、コードは変えていない。 |
| 3a 歌詞なしの再取得 | **直す** | `useEarRecognition` は「同じ trackId の timestamped」だけ LRCLIB を省いていた。歌詞なし・テキストのみ・インストゥルメンタルの曲は、自動再認識（音が戻るたびに発火）のたびに `/api/get` → 404 → `/api/search` の 2 リクエストを繰り返していた。同期ありの曲も、別の曲を挟んで戻ると再取得していた。 |
| 3b 長さの違う同名候補 | **検索は満たしていた／完全一致は直す** | `/api/search` の候補選び（`pickSearchCandidate`）は長さが分かれば 3 秒以内だけを数え、テスト済みだった。一方 `/api/get` の完全一致は長さを見ずに採っていたので、同じ名前・アルバムの別の長さの記録をそのまま使う経路が残っていた（今は ShazamKit が長さを返さないので実害は無いが、`durationMs` が配線済みのため）。 |

### 判断

1. **長い曲名は s で止めて「…」で切る。** 曲名は xl → l → m → s、2 列（2 行）まで（主役の行と同じ段の下げ方）。s で 2 列に入らない、または曲名の領域（版面の上端〜アーティストの罫の 24px 上）からはみ出すときは、入る最長の先頭（末尾の空白は落とす）に「…」を付ける（二分探索）。xs まで下げないのは、xs が caption・注記の大きさで、曲名が注記と同じ格になってしまうため。縦組み／横組みは切る前の曲名全体で決める（切った結果ラテンだけが残っても縦のまま）。縦組みの「…」は `ROTATED_IN_VERTICAL` で 90° 回るので縦の三点になる。`Nameplate.title.text` に実際に刷る文字列を持たせた（舞台の key は元の曲名のまま）。
2. **アーティストは 1 行、s → xs → 「…」。** 2 行にはしない（銘板の縦の帯の配分を変えないため）。字面の上下は行の全文字の計量の最小 ascent・最大 descent で取る。
3. **メーターの式を純関数に出した。** `meterTarget(band, silence)`（無音なら 0、非数は 0、+∞ は 1、他は 0..1 にクランプ）と `meterFollow(current, target, dt)`（τ 120ms の一次遅れ、dt は 0〜`METER_MAX_DT_MS` = 50ms に打ち切り、非数の現在値は 0 から）。`BandMeter` のフレームコールバックはこれを呼ぶだけ。1 フレーム（60fps）の最大移動量 `METER_FRAME_STEP_PX` = 33 × (1 − e^(−16.7/120)) ≈ 4.28px を定数として公開し、テストで τ と結びつけた。毎フレーム 0 と 1 を交互に入れる入力では、定常の揺れが約 2.3px（中央付近を漂う）。
4. **無音中は拍駆動の滞留を止める（主役の行すべて）。** `MotionInput.silent?`（任意。未設定は従来どおり）を足し、`GlyphLayer` と `GlowLayer` が `beat.silence.value >= 0.5` を渡す。`pulse`・`shake`・`breathe` は恒等に、`drift`（拍ではなく時間で動く）は対象外。同期歌詞の行にも効く（無音 4 秒で idle に落ちるまでの間、行が拍頭の前に縮み続けない）。`silence` は拍エンジンの 500ms の保持の後に立つので、無音に入って約 0.5 秒で静止する。引き戻しの最中（拍の最後の 15%）に立つと最大 2% の縮みが 1 フレームで戻る（無音の判定が拍頭の直前に重なったときだけ。気になれば段階 G で減衰を足す）。
5. **銘板は無音 4 秒で idle に譲る。** `useStageSource` に `roomQuiet`（無音が `SILENCE_REARM_MS` 続いた）を state で持たせ、耳の購読が端でだけ切り替える（毎フレームの再レンダーは無い）。銘板の条件に `!roomQuiet` を足した。音が戻れば同じ曲の銘板が `rise` で戻り、ドロップは再発火しない（`namedTrackId` は変わらない）。マイクを止めたときは `roomQuiet` を下ろす（同期歌詞の行と同じく、耳が無ければ無音の規則は働かない）。同期歌詞の行の無音規則（スケジューラの tick 内）には触れていない。
6. **退場は予定が無ければ「今」から。** `exiting.startedAtMs = scheduled?.startedAtMs ?? performance.now()`（曲名だけの特例をやめて一般化）。
7. **1 レンダーだけの idle は散らさない。** ドロップの発火時、直前の idle が「上がりきっている」（idle が他の表示の後に出た時刻、または前のドロップの `idleRiseAtMs` から `ENTRANCE_DURATION_MS.rise` = 420ms 以上たっている）ときだけ散らす。起動時から出ている idle は上がりきったものとみなす（`idleCameOnAtRef` の初期値 −∞）。上がりきる前の idle は散らさずに差し替える（実際には曲と曲の間の数 ms しか出ていない）。
8. **ドロップの対象は 1 回きり。** 舞台が対象の行・曲名から idle に移ったら `drop.lineKey` を `DROP_LINE_DONE` にする（従来は別の行に移ったときだけ）。
9. **LRCLIB の答えのキャッシュ（`src/recognition/lyricsCache.ts`）。** `trackId` → 記録 または null（無い）。`useEarRecognition` のフックごとに 1 つ（= アプリの起動中だけ）、メモリのみ、最大 64 曲（最も前に使ったものから忘れる）。取得失敗・中断は覚えない（次の認識で再取得し、`lyrics_failed` の再試行の意味を保つ）。ヒットしたら `resolveLyrics` を今回の照合の錨で回し、`resolving_lyrics` を経ずに idle の結果にする。空の trackId は覚えない。
10. **完全一致にも長さの規則。** 曲の長さが分かり、`/api/get` の記録の `duration` が 3 秒より離れていれば、検索に回す（検索は従来の規則で長さの近いものだけを採る。無ければ歌詞なし）。記録に長さが無ければ採る（反する情報が無い）。長さは比べるだけで送らない（製品の決まりの「LRCLIB に送るのは曲名・アーティスト・アルバム名だけ」を保つ）。

### 変更ファイル

- 変更: `src/typesetting/nameplate.ts`（曲名・アーティストの収め方、`NAMEPLATE_TITLE_MIN_SIZE` / `NAMEPLATE_ELLIPSIS`、`title.text` / `artist.text`）、`src/typesetting/bandMeter.ts`（`meterTarget` / `meterFollow` / `METER_MAX_DT_MS` / `METER_FRAME_STEP_PX`、`clamp01` の非数対策）、`src/typesetting/BandMeter.tsx`（無音で目標 0、`meterFollow`）、`src/typesetting/motion.ts`（`MotionInput.silent?`）、`src/typesetting/GlyphLayer.tsx`・`src/typesetting/GlowLayer.tsx`（`silent` を渡す）、`src/typesetting/LyricStage.tsx`（退場の開始、1 レンダーの idle を散らさない、ドロップ対象の 1 回きり）、`src/app/useStageSource.ts`（`roomQuiet`）、`src/recognition/useEarRecognition.ts`（キャッシュ）、`src/recognition/lrclibClient.ts`（完全一致の長さ照合、`knownDurationMs`）、`docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（改定履歴と §7）、本ファイル。
- 新規: `src/recognition/lyricsCache.ts`。
- テスト（書いたもの。**未実行**。実行は呼び出し側）:
  - 新規 `src/recognition/__tests__/lyricsCache.test.ts`（記録・null・未問い合わせの区別、上書き、上限と LRU、既定 64、空の trackId、インスタンスごとに独立）。
  - `src/typesetting/__tests__/nameplate.test.ts`: 新 describe「fitting a long title」（短い曲名は xl のまま、縦 34 字は s で全文、縦 60 字は 33 字＋「…」で s・2 列、横 120 字も同様、かな＋ラテン混在は縦で領域内、縦横それぞれ 1〜120 字の全長で s 以上・2 列以内・領域内・アーティストが右端を越えない、iPhone SE 相当の画面でも同じ）、アーティストの「…」切り（末尾の空白を残さない）、混在アーティストの最深 descent。既存「artist too wide drops to xs」は 40 字の例が新規則では切られるため、xs で収まる 16 字の例に差し替え、40 字の例は「切られる」テストに移した。
  - `src/typesetting/__tests__/bandMeter.test.ts`: 極端・非数の値でも基線〜上限、`meterTarget`（クランプ・無音で 0）、`meterFollow`（不透明度の上限、1 フレームの移動量 = `METER_FRAME_STEP_PX` で全行程の 15% 未満、ストロボ入力の揺れ 3px 未満、1 秒のフレーム落ちでも 50ms 分だけ、非数からの回復、無音で約 0.6 秒以内に基線 0.5px 以内）。
  - `src/typesetting/__tests__/motion.test.ts`: 新 describe「a silent room」（pulse の引き戻しも持ち上げも無い、1 拍のどこでも恒等、breathe・shake も恒等で drift は動く、false は従来どおり、登場・退場は影響なし）。
  - `src/typesetting/__tests__/LyricStage.test.tsx`: 新 describe「transitions: synced ⇄ nameplate ⇄ idle clock ⇄ lost」（予定なしの退場が「今」から、同期あり → 1 レンダーの idle → 別の曲の銘板で時計を散らさず曲名がドロップ、銘板 → 別の曲の同期行で曲名が退場し行がドロップ、ドロップ済みの銘板 → 無音の idle → 同じ銘板が rise で戻る、起動時からの時計は散る、行の後に出て上がりきった時計は散る、銘板 → 見失いで caption なし）、新 describe「silence on stage」（`silence` 1 で曲名の滞留に `silent: true`、音があれば false）、前後行の describe に「何行にも折り返す次の行が予約帯に入らない」。
  - `src/app/__tests__/useStageSource.test.tsx`: 銘板が無音 3.5 秒では残り、4 秒超で track つきの idle、音が戻ると同じ dropAtMs の銘板に戻る／マイクを止めても銘板は消えない。
  - `src/recognition/__tests__/useEarRecognition.test.tsx`: 新 describe「the session cache」（歌詞なしの曲を 3 回認識しても LRCLIB は 1 回、インストゥルメンタル・テキストのみも覚える、同期ありの曲が別の曲を挟んで戻ると記憶から錨を付け直す、失敗・中断は覚えない、新しいマウントでは再取得）。
  - `src/recognition/__tests__/lrclibClient.test.ts`: 完全一致の長さ照合（離れていれば検索、検索にも無ければ null、範囲内は検索しない、長さの無い記録は採る、長さ不明なら従来どおり、URL に duration を入れない）、検索で長さの離れた同名の同期記録より範囲内のテキストのみの記録を採る。
- 既存テストで前提が変わったもの: `nameplate.test.ts` の「artist too wide」（上記）。他の既存テストは変えていない（ドロップのテストは起動時からの idle なので散る判定は変わらない）。実在の歌詞・曲名は使っていない。

### 検証で落ちた 1 件の判定と修正（改善サイクル 2026-11-09 夜）

呼び出し側の実行で 740/741、typecheck 通過。落ちたのは `LyricStage.test.tsx` の「nameplate (dropped) → idle in a quiet room → the same nameplate again: it rises, the drop is not replayed」。同じ銘板へ戻した直後に `exit-idle-glyph-*` が 16 件（最初のドロップの時点の時計「23:48」と日付）残っていた。

- **判定: 本番コードの誤り（テストは正しい）。** 時間を進めれば消える「退場の途中」ではなく、ドロップの演出の再生だった。`dropAtMs` が 10_000 → null（無音の idle）→ 10_000 と戻ると、ドロップの演出を始める effect（依存は `dropAtMs`）が再び走る。`dropRef` は同じ fireAtMs なので計算し直されず、最初の発火時に捕まえた idle のグリフ（20 秒前の時計）で `setDropPlay({ idleExit, captionTracing: true })` をやり直していた。判断 8 で曲名のドロップ入場は 1 回きりにしたが、演出の側（散る idle・caption の描き込み）は 1 回きりになっていなかった。
- **実機での見え方:** 再生された散りは `lineStartedAtMs = drop.headMs`（約 20 秒前）から計るので、退場はとうに終わった扱いで不透明度 0 になり、目にはほぼ見えない。それでも古い時計の 16 グリフが 1 拍ほど描画ノードとして載り、タイマーも張り直される。また、無音の idle に移った時点で演出のタイマーが片付けられていれば（idle への移行が散りの最中なら）、`dropPlay` が残ったままになる経路もあった。状態として誤りなので本番側で直した。
- **修正（`src/typesetting/LyricStage.tsx`、ドロップの演出の effect）:** 演出を始める前に `drop.lineKey === DROP_LINE_DONE`（舞台が対象の行・曲名から一度離れた＝ドロップは済んだ）なら再生せず、その fireAtMs の `dropPlay` が残っていれば null にして終える。初回の発火では `lineKey` は null か対象の key なので従来どおり再生する（StrictMode の effect の二重実行でも、`lineKey` はレンダーで決まるので判定は変わらない）。
- **テスト:** 変更なし（アサーションも弱めていない）。設計書 §7 の「遷移」に「戻ったときはドロップの演出も再生しない」を 1 文足した。修正後のテストは**未実行**（実行は呼び出し側）。

### 描画ノード・レイヤーへの影響

- 描画ノード・オフスクリーンのレイヤーは増えない。UI スレッドの導出も増えない（メーターのフレームコールバックが `silence` を 1 つ多く読み、グリフの動きの導出が `silence` を 1 つ多く読むだけ）。
- React の再レンダーは、無音が 4 秒続いたとき・音が戻ったときに 1 回ずつ増えるだけ（`roomQuiet` の端）。

### 実機で確認すること（改善サイクル 2026-11-09 夜）

- 長い曲名（日本語 35 字以上、英語 30 字以上）の歌詞なしの曲で、曲名が s で 2 列（2 行）に収まり「…」で終わる。ワードマーク・アーティスト・メーター・操作列に掛からない。縦組みの「…」が縦の三点に見える。実フォントのラテン（プロポーショナル）で、横組みの切り方が不自然でないか（語の途中で切れる。気になれば語境界で切る規則を検討）。
- 長いアーティスト名が 1 行に収まり、xs でも入らなければ「…」で終わる。
- メーターがどの曲でも「光って」見えない。キックの立ち上がりで罫が跳ねず、約 0.1 秒で伸びる。アプリをバックグラウンドから戻した直後に罫が一気に伸びない。
- 針を上げると、約 0.5 秒で曲名の拍の縮みが止まり、約 1 秒でメーターが基線に落ち、約 4 秒で時計（曲名の caption つき）に替わる。針を戻すと銘板が下から上がって戻り、ドロップ（時計が散る演出）は起きない。自動再認識が走っても画面が変わらない。
- 同期歌詞の曲でも、無音に入ると行の拍の縮みが止まる（4 秒で時計に落ちるまでの間）。曲の途中の静かな箇所（ブレイク）で行が「止まって」見えることが気にならないか。
- 歌詞ありの曲 → 歌詞なしの曲（またはその逆）に替わるとき、前の行（曲名）が退場し、曲と曲の間に時計がちらつかない。新しい曲名・行が拍頭に落ちる。
- 曲が見失われたとき（認識なし）、前の行・曲名が一瞬で消えずに退場し、その下から時計が上がる。
- 歌詞なしの曲を何度か再認識させても、2 回目以降は歌詞の取得待ちの状態をほとんど経ずにすぐ戻る（LRCLIB に行かない）。機内モードで一度失敗した曲は、通信が戻った後の再認識で取り直せる。

### 据え置き・申し送り

- 横組みの曲名の切り方は文字単位（`layoutLine` の折り返しと同じ）。語境界で切る・折り返すかは実機の見え方で決める。
- 無音の判定が拍の引き戻しの途中で立つと、最大 2% の縮みが 1 フレームで戻る（判断 4）。
- クロームの予約帯の数値（`layout.ts` の `TOP_RESERVED` / `BOTTOM_RESERVED`）は `MusicageApp` のスタイルの数値（paddingTop 12、paddingBottom 18、ボタン 48、gap 16）の写しで、同じ定数を import しているわけではない。今回は項目 2 の範囲外として触れていない（ずれればテスト「a next line of many rows…」の `controlsTop` の式と合わせて直す）。
- 以上すべて **未検証**（テスト・typecheck 未実行、実機未確認）。
- 検証結果（改善サイクル、2026-11-09 夜、呼び出し側で実行）: 初回は LyricStage の遷移テスト1件が失敗（ドロップ演出の再生という本番バグと判定され LyricStage.tsx を修正、テストは不変）。修正後の再実行で `npm test -- --watchman=false` は 54 スイート・741 件全通過、`npm run typecheck` も通過。

## plain 歌詞の行を追わない表示（2026-11-10、ブランチ `fix/plain-lyrics-sheet`）

所有者の指示「次へ」。銘板の判断 8 で据え置いた「plain 歌詞（LRCLIB に時刻なしのテキストだけがある曲）の本文表示」に着手した。土台は `c758cae`（大改修＋銘板＋時計＋改善サイクル）。設計判断は先に設計書 §7 に「歌詞カード（2026-11-10 改定）」として書いた（改定履歴にも 1 項）。

### 判断

1. **表示の形は「歌詞カード」: 小さい見出し＋本文のページ＋メーター。** 依頼の推奨（本文を複数行のブロックとして静かに組み、長ければ拍と無関係な一定間隔でページ送り、現在行の強調なし）をそのまま採り、次の 3 点を足した。
   - **ノンブル（`2 / 3`）を caption 行の右に。** ページ送りが「曲の進み」ではなく「刷り物の何枚目か」であることを見せる。ページが 1 枚なら出さない。
   - **巡回する。** 最後のページの次は 1 ページ目。曲の終わりに向かって進むものではないことがはっきりする。
   - **間隔は固定（16 秒）で、本文の量・曲の長さ・テンポから計算しない。** 量に比例させると偶然曲の進みと揃い、同期しているように見えうるため。ページは 1.2 秒で消えてから次が 1.2 秒で現れる（重ねない）。
   採らなかった代案（設計書に理由つき）: 全文を 1 枚に縮める（読めない）、ゆっくりスクロール（流れる送りは同期に見えやすい）、量や長さで間隔を決める、拍頭で替える（禁止）。
2. **本文は音楽に一切反応させない。** 色は曲のパレットの `ink` の文字列そのもの（surge に追従する `inkNow` を使わない）、グリフごとの動き（`GlyphLayer` / `glyphTransform`）を通さず静的な Skia `Text`、接地影・墨の身体（グラデーション）なし、強調なし。動くのはページのグループの不透明度だけで、その導出（`PlainBody` の `useDerivedValue`）が読むのは舞台時計 `time` と固定のページ時刻だけ（`plainPageIndex` / `plainPageOpacity`）。ページ番号は JS のタイマーがページの境（不透明度 0 の瞬間）で切り替え、タイマーが遅れても旧ページは不透明度 0 のまま（時計が示すページと描いているページが違えば 0）。React の再レンダーはページ送りごとに 1 回。音楽に反応するのは従来どおり地・灯・質感とバンドメーター。
3. **見出しは小さく静か。** 曲名は主書体 s の 1 行（`still`。銘板の曲名のような `pulse` はしない）、アーティストは副書体 xs の 1 行（どちらも入らなければ「…」。銘板の `fitRow` を流用）、その下に accent の 12×2 の罫で本文と区切る。ここでの主役は本文なので、銘板の大きな曲名は使わない。
4. **組版の規則（`src/typesetting/plainSheet.ts`、純関数）。**
   - `plainParagraphs`: 改行で分け、各行を trim、行内の連続空白を 1 つに。空行（空白だけの行、全角空白を含む）は段落区切りで、何行続いても 1 つ。刷れる文字が無ければ空配列（→ 銘板のまま）。
   - 縦横は本文全体に `titleOrientation`（かな・漢字が 1 字でもあれば縦）。縦組みは右の列から左へ、字の置き方は `layoutLine` と同じ関数（`layout.ts` に `verticalOrigin` として切り出し、`layoutLine` もこれを使うように置き換え。挙動は不変）。
   - 本文は s・主書体 regular で全ページ同じ。行（列）送り sizePx × 1.7。
   - `wrapPlainLine`: 折り返した 2 行目以降は 1 字下げ。ラテン文字・数字の語は割らない（1 行より長い語だけ字で割る）。行頭禁則（、。，．」』）！？ー… など）は前の行の最後の語（字）を追い出す。
   - `paginatePlain`: 段落の間に 1 行（列）の空き。段落は丸ごと入るなら分けず、入らなければ次のページから。1 ページより長い段落は行の境、1 ページより長い 1 行は折り返しの境で分ける。ページの頭・末尾が空きになることはない。
5. **入り方: ドロップは見出しの曲名だけ。** 新しい曲の確定では時計が拍頭で散り、見出しの曲名が落ちる（銘板と同じ。曲の確定の表現であって本文の同期の主張ではない）。アーティストは曲名と同じ着地で `fade`。本文はドロップに加わらず、歌詞カードが出てから 1.5 秒後（壁時計。ドロップの最長待ち 1 秒＋散り 0.42 秒より長い）に 1 ページ目がフェードで現れる。
6. **遷移。** 見出しの曲名は主役の行（`LineScene`）として既存の経路に乗せた。key は `plain:<artist>/<title>` で、銘板（`title:…`）と別の舞台とした。同じ曲の再解決で plain ⇄ 歌詞なしが替わると、曲名は退場して相手の曲名が `rise` で入り、ドロップは再発火しない（`namedTrackId` 不変、ドロップの対象は 1 回きり）。本文は退場のとき、その時の不透明度から 0.4 秒（固定、拍で詰めない）で消える（`plain-page-leaving`）。アーティスト・罫・メーター・注記・ノンブルは銘板と同じく即時に消える。無音 4 秒で idle に譲り、音で戻る（曲名は `rise`、本文は 1 ページ目から同じ遅れで）。フィクスチャ優先・1 レンダーだけの idle を散らさない規則も銘板と共有（`useStageSource` の条件を 1 つの `if` にまとめた）。
7. **注記。** `RECOGNITION_COPY.lyrics_plain_sheet`「同期情報のない歌詞です」を追加（テスト id `plain-note`）。本文が空白だけの plain は従来どおり銘板で「時刻つきの歌詞が見つかりませんでした」。
8. **書体と演出。** plain の本文は `directSongByRules` の材料に使わない（行を追わない本文に行ごとの演出を当てない。パレット・質感は従来どおり曲の seed から）。書体は未認識と同じ mincho-old（曲名・本文）と gothic（アーティスト・注記・ノンブル）の 2 書体。
9. **灯** は本文の全ページを合わせた範囲の中心に置き、ページ送りで動かさない（見出しには寄せない）。
10. **reduced motion** では本文はフェードなしで出て、ページは境で差し替わり、退場のフェードも無い。

### 変更ファイル

- 変更: `docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（改定履歴、§7 の銘板の項の改め、「歌詞カード」の項）、`src/app/useStageSource.ts`（`plain` ソース）、`src/typesetting/LyricStage.tsx`（`StageSource` の `plain`、歌詞カードの組版・描画・ページのタイマー・本文の退場・灯）、`src/typesetting/layout.ts`（`verticalOrigin` の切り出し）、`src/typesetting/nameplate.ts`（`rowGlyphs` / `rowWidth` / `fitRow` を export）、`src/recognition/recognitionCopy.ts`（`lyrics_plain_sheet`）、本ファイル。
- 新規: `src/typesetting/plainSheet.ts`、`src/typesetting/PlainBody.tsx`。
- テスト（書いたもの。**未実行**。実行は呼び出し側）:
  - 新規 `src/typesetting/__tests__/plainSheet.test.ts`: `plainParagraphs`（空行の連続・全角空白・CR/CRLF・空白だけ・1 行）、`wrapPlainLine`（1 字下げ、語を割らない、長い語、行頭禁則、1 トークンの行）、`paginatePlain`（段落の同居と空き、次ページへの送り、長い段落・長い 1 行の分割、折り返しの行をまたがせない、全容量で全行が順に 1 回ずつ・頭が空きでない）、`composePlainSheet`（null の条件、見出しの寸法と順序、長い曲名・アーティストの「…」、メーターと注記、横組みの行送りと左端、折り返しの字下げ、縦組みの列位置・空き列・回転、1 行で 1 ページ・ノンブルなし、縦横の長文で全ページが本文の領域と左右の余白内・ノンブルの文言と右揃え・注記と重ならない・全文字が 1 回ずつ、空行だらけ、本文の範囲、決定的）、ページ時刻（`plainPageIndex` / `plainPageOpacity` / `plainNextTurnInMs`）。
  - `src/typesetting/__tests__/LyricStage.test.tsx`: 新 describe「the lyric sheet」10 件（見出し・アーティスト・罫・本文・メーター・注記のスモーク、本文はパレットの ink の平塗りで影・グラデーション・グリフの動きなし（surge 1 でも）、本文の遅れと 1 ページの常駐、16 秒ごとの巡回とノンブル（拍の格子があっても）、灯が本文の中心でページ送りで動かない、ドロップは見出しだけで本文は拍頭で出ていない、歌詞カード → 銘板、歌詞カード → 無音の時計 → 同じ歌詞カード（ドロップ再生なし）、同期行 → 1 レンダーの時計 → 別の曲の歌詞カード、歌詞カード → 1 レンダーの時計 → 別の曲の同期行、reduced motion）。
  - `src/app/__tests__/useStageSource.test.tsx`: 新 describe「the lyric sheet」7 件（plain ソースの中身、結果の届いたレンダーは track つきの idle、plain ⇄ 歌詞なしでドロップ再発火なし、同期曲 → 別の曲の plain でドロップ、無音で idle に譲り音で戻る、フィクスチャ優先、surge の accent 行にならない）。
  - `src/app/MusicageApp.test.tsx`: 「plain は銘板」を「plain は歌詞カード（`plain-note` と `plain-page`）」に書き換え、「空白だけの plain は銘板」を追加。
  - `src/recognition/__tests__/recognitionCopy.test.ts`: 新しい注記の文言と、同期を主張しないこと。
- 既存テストで前提が変わったもの: `useStageSource.test.tsx` の銘板の describe で使う `plain` の結果を「刷れる文字の無い plain」（空白と全角空白だけ）に変えた（刷れる plain は歌詞カードになったため）。同じ describe の「別の歌詞なしの曲は自分のドロップ」の相手を plain から `lyrics_unavailable` に変えた。`MusicageApp.test.tsx` の「plain は銘板」は上記のとおり書き換え。`LyricStage.test.tsx` の銘板のテストは `unsynced` ソースを直接渡しているので無変更。テストの本文はすべてこのために書いた架空の文（または生成した「第0連の0行目です」の類）で、実在の歌詞・曲名は使っていない。

### 描画ノード・レイヤーへの影響

- 歌詞カード中: 見出しの曲名は主役の行と同じ（接地影のオフスクリーン 1 枚、グラデーション）。アーティストの `skText` 1 行分、罫 `skRect` 1、メーター `skRect` 24、注記・ノンブルの `skText` 各 1。本文は横組みなら 1 行 1 つ、縦組みなら 1 字 1 つの静的な `skText`（1 ページ最大で横 10 行・縦 9 列 × 16 字ほど）。本文には UI スレッドの導出がグループの不透明度 1 つだけ（グリフごとの導出は無い）。オフスクリーンは増えない。
- 退場中は本文の旧ページがもう 1 組（0.4 秒）。

### 実機で確認すること（plain 歌詞の歌詞カード）

- plain 歌詞しか無い曲を認識させると、時計が散って小さな曲名が落ち、約 1.5 秒後に本文が静かに現れる。本文が拍・音量で一切動かない・光らない・色が変わらない（地・灯・メーターは動く）。
- 「同期情報のない歌詞です」が caption 行に読め、ページが複数ならノンブルが右下に出る（注記と重ならない、操作列に掛からない）。
- 16 秒ごとのページ送り（1.2 秒で消えて 1.2 秒で現れる）が「曲に合わせている」ように見えないか。間が長すぎ・短すぎないか（実際に読み切れるか）。巡回が気にならないか。
- 縦組みの本文（日本語の歌詞）: 列の右から左への順、英単語の回転、句読点の位置、1 字下げ、行頭禁則が自然か。s（約 23pt）・行送り 1.7 が読める大きさか。横組み（英語の歌詞）で語が割れていないか。
- 長い歌詞・空行の多い歌詞・1 行だけの歌詞で崩れない。灯が本文の中央に当たり、ページ送りで動かない。
- 遷移: 時計 → 歌詞カード（ドロップ）、歌詞カード → 無音 4 秒で時計 → 音で歌詞カード（ドロップなし、1 ページ目から）、歌詞カード ⇄ 同期歌詞の曲、歌詞カード ⇄ 銘板（同じ曲の再解決）で、曲名の退場・本文のフェードアウトが崩れない。
- fps 55 以上（縦組みの本文 1 ページは静的な `skText` が百数十個。ページ送りの瞬間に引っかからないか）。

### 据え置き・申し送り

- 本文の大きさ（s）と行送り（1.7）、ページ間隔（16 秒）、本文の遅れ（1.5 秒）、フェード（1.2 秒）は実機の見え方で調整する（定数は `plainSheet.ts` の先頭）。
- 縦組みの判定は「かな・漢字が 1 字でもあれば縦」（曲名と同じ流儀）。英語の多い日本語の歌詞で縦が読みにくければ、比率による判定を検討する。
- 行頭禁則は小さな文字集合だけ（拗音・促音の小書きは対象外）。行末禁則（「『（ が行末に残る）は扱っていない。
- 横組みの本文は 1 行を 1 つの `Text` で描くので、実フォントのカーニングで測った幅（字ごとの advance の和）とわずかに違いうる（右端の余白 24px の内側に収まる範囲の差の見込み）。
- 以上すべて **未検証**（テスト・typecheck 未実行、実機未確認）。

### 歌詞カードのテストの書き直し（2026-11-10、同ブランチ）

呼び出し側の実行で 781/792。落ちた 11 件はすべて `src/typesetting/__tests__/LyricStage.test.tsx`（歌詞カード 9 件と、巻き添えの「silence on stage」2 件）。相棒の切り分け（根因 1: 1 テスト内の多重マウント、根因 2: fake timers を大きく進めたときの `registerFrameCallback` の TypeError、根因 3: `performance.now` の spy を手動で戻しているので、途中で落ちると戻らない）を出発点に、歌詞カードの describe を書き直した。**本番コードは変えていない。**

#### Reanimated の jest 実装を読んで分かったこと（テストの前提）

- **舞台時計 `time` はフレームでしか進まない。** `LyricStage` の `time` は `useFrameCallback` だけが書く（reducedMotion のときは anchor の effect が書く）。本文の不透明度（`PlainBody` の `useDerivedValue`）はこの時計で決まるので、rerender で `nowMonotonicMs` を進めても、フレームが回らなければ本文の不透明度は変わらない。旧テストがマウントし直して時刻を表していたのはこのため。
- **フレームのレジストリはテストをまたいで残り、前のテストのコールバックが「動作中」のまま残る。** RNTL の自動 cleanup（ルートの afterEach のうち先に登録されたもの。jest-circus は同じ階層の afterEach を宣言順に回す）は fake timers のうちにアンマウントするので、`unregisterFrameCallback` は fake の `setTimeout(0)` に積まれ、次の `jest.useRealTimers()` で捨てられる。`global._frameCallbackRegistry.activeFrameCallbacks` に前のテストの id が残る。レジストリは「動作中が 1 つになったとき」しかループを始めないので、タイマーを一度でも進めたテストより後のテストでは、フレームのループが二度と始まらない（段階 B の検証メモ「2 つ目のマウントでループを再開しない」と同じ現象）。
- **根因 2 の TypeError。** レジストリ本体（`global._frameCallbackRegistry`）は、`useFrameCallback.ts` の読み込み時に **実タイマー**の `setTimeout(0)` で用意される。jest-circus はマイクロタスクだけでテストを進めるので、単独実行（`-t`）ではこの実タイマーが一度も回らないうちに fake timers を進めることがあり、登録が未定義のレジストリに向かって落ちる。
- 派生値（`useDerivedValue`）は、入力の shared value が書かれると jest では同期に再計算される。依存（ページ送りで変わる `timing`）が変わったときの mapper の再起動は `setTimeout(0)` に積まれる。

#### やったこと（`src/typesetting/__tests__/LyricStage.test.tsx` の歌詞カードの describe だけ）

1. **1 マウント＋rerender に統一。** 各テストは舞台を 1 回だけマウントし、時刻の経過は fake timers を 1 秒刻みで進めて（`pass` / `passTo`）表す。`performance.now()` は describe の `beforeEach` で spy し、fake の `Date.now()` に追従させる（START = 10 000 から）。rerender するときの `nowMonotonicMs` はその時点の `performance.now()`。1 時間後の確認だけは、`performance.now()` を 1 時間跳ばして rerender する（アプリが長い休止のあと再描画するのと同じ形。舞台時計は新しい anchor に乗る）。
2. **`performance.now` の spy は describe の `afterEach` で必ず戻す**（ルートの `useRealTimers` より先に回る）。テストの途中で落ちても後ろの describe に漏れない（根因 3）。
3. **フレームのループを確実に回す。** describe の `beforeAll` で実タイマーを 1 回回して、レジストリの用意を済ませる（根因 2）。`beforeEach` で `global._frameCallbackRegistry` の `activeFrameCallbacks` を空にし、`nextCallId` を進め、`previousFrameTimestamp` を null にする（前のテストの残骸を外す）。これでこのテストの舞台のコールバックが最初の動作中になり、fake の requestAnimationFrame（16ms）でループが回る。後ろの describe の状態は従来と同じ（このテストの残骸も同じように残る）。
4. `pass` の最後に 0ms の flush を入れ、ページ送りで再起動した mapper が走ってから値を読む。
5. **アサーションは弱めていない。** 旧テストの主張はすべて残し、時計が実際に進むようになったので次を足した。
   - 本文の出現: シートの開始で 0、`PLAIN_BODY_DELAY_MS` の 100ms 前でも 0、フェードの途中は 0 と 1 の間、フェード後は 1。1 時間後も 1 ページのまま・ノンブルなし。
   - 16 秒のページ送り: ページの途中は 1、境の 200ms 前は同じページのまま薄れている途中、境の 200ms 後は次のページで現れている途中（ノンブル 2 / 3）、3 / 3 から 1 / 3 へ巡回。拍の格子（500ms）が信頼されていても境は 16 秒ごと。
   - ドロップ: 拍頭（START + 300）とその後の散り（START + 1000）でも本文は 0、シートの開始から遅れとフェードの後に 1（本文はドロップに加わらない）。
   - 本文の平塗り: surge 1・拍ごとのパルスの中でフレームを回したあとも、パレットの ink の平塗りで影・グラデーションなし、グリフの動きは見出しの 2 行（各 4 字、`still`）だけ。
   - 歌詞カード → 銘板: 本文の退場フェードが `PLAIN_EXIT_MS` の半ばで 0 と 1 の間。
   - 無音で時計 → 同じ歌詞カード: 本文が 1 ページ目から、同じ遅れ（戻った時刻 + `PLAIN_BODY_DELAY_MS`）で現れる。
   - 長いテスト（ページ巡回、灯、無音から戻る）は 50 秒前後の fake 時間でフレームを回すので、タイムアウトを 30 秒にした（段階 H の時計のテストと同じ）。
6. 「silence on stage」の 2 件は変更なし（巻き添えの原因だった spy の戻し漏れを 2. で塞いだ）。

#### 判断（相棒・所有者の確認がほしいもの）

- **テストが Reanimated の jest 用の内部状態（`global._frameCallbackRegistry`）を直接リセットしている。** 公開 API ではないので、Reanimated を上げたときに壊れうる（壊れたら `beforeEach` が「registry was not prepared」で止まるか、本文の不透明度のテストが 0 のまま落ちる）。代わりの案は (a) このファイル全体で `useFrameCallback` を jest.mock して、テストからフレームを明示的に進める（ファイル内の他の 100 件以上の前提が変わる）、(b) ルートの afterEach で RNTL の cleanup の後に fake timers を流す（全テストの後片付けが変わる）。今回は歌詞カードの describe の中に閉じる方を選んだ。ファイル全体の対策にするかは判断を仰ぐ。
- モック環境で担保できずに外した主張は無い。

#### 検証

- **未検証。** この環境ではエージェントのシェルからの `npm test` / `npm run typecheck` が承認待ちで止まるため実行していない（呼び出し側で実行が必要）。落ちたらまず疑うところ: (1) 本文の不透明度のテストが 0 のまま → フレームのループが回っていない（`beforeEach` のレジストリのリセットが効いていない）。(2) ページ送り直後の `toBeGreaterThan(0)` → mapper の再起動が読む前に走っていない（`pass` の最後の flush）。(3) 長いテストのタイムアウト。

#### 実機で確認すること（歌詞カード、今回の追記）

- 本文が拍・音量・surge で一切動かない（大きさ・位置・色・明るさ）。動くのは地・灯・質感・メーターだけ。
- 16 秒のページ送り（1.2 秒で消えて 1.2 秒で現れる）が曲に合わせているように見えない。拍頭やサビの頭と偶然重なっても「同期した」と感じないか。
- 縦組みの本文: 右から左への列の順、英単語の回転、句読点の位置、1 字下げ、行頭禁則、s（約 23pt）・行送り 1.7 の読みやすさ。
- ノンブル（`2 / 3`）と注記「同期情報のない歌詞です」が caption 行で重ならない。長い注記・狭い画面（iPhone SE 相当）でも重ならず、操作列に掛からない。
- 遷移: 時計 → 歌詞カード（ドロップ、本文は 1.5 秒後）、歌詞カード → 無音 4 秒で時計 → 音で歌詞カード（ドロップなし、1 ページ目から）、歌詞カード ⇄ 同期歌詞の曲、歌詞カード ⇄ 銘板で、曲名の退場・本文のフェードアウトが崩れない。
- fps 55 以上（縦組みの本文 1 ページは静的な `skText` が百数十個。ページ送りの瞬間・退場のフェード中に引っかからない）。

## 歌詞カードを全文一枚に（2026-11-11、ブランチ `fix/plain-sheet-full`、c04435d の上）

### 経緯（所有者指示）

所有者の実機所見と指示（そのまま）: 「同期情報のない歌やったら、せめて勝手に送らんと。全部を見えるようにしてよ」。これを受け、2026-11-10 版の固定 16 秒ページ送り（巡回・ノンブルつき）を廃止し、歌詞の全文を常に一枚の刷り物として全部見せる方式に作り替えた。2026-11-10 版で「全文を 1 枚に縮めて収める」を採らなかった判断（長い歌詞は読めない大きさになる）は、所有者指示により覆した。設計書 §7 の歌詞カードの項を改訂し（改定履歴 2026-11-11）、不採用の理由と覆した理由の両方を残した。

### 設計の変更（設計書 §7、2026-11-11 改定）

- 本文は全文を一度に描く。ページ・ページ送り・巡回・ノンブルは無い。本文は出現（シートが現れてから 1.5 秒後に 1.2 秒のフェード）と退場（0.4 秒のフェード）以外、時間で何も変わらない。本文の欠落（途中で切る・省く・描かない）と勝手な送りは禁止。
- **収納規則**（`plainSheet.ts` の `fitPlainBody`、純関数）。全文が入った最初のものを採る:
  1. 1 段のまま、文字サイズの段階 `PLAIN_SIZE_STEPS` を大きい順に: 0.06（= s）×行送り 1.7 → 0.053×1.65 → 0.047×1.6 → 0.041×1.55 → 0.036×1.5 → 0.032×1.45（下限）。
  2. 下限で段組み: 縦組みは段を上下に、横組みは左右に、2 段・3 段…（段の行・列の長さは 8 字以上 `PLAIN_MIN_TIER_EM`、段間 1.5 字 `PLAIN_TIER_GAP`）。段数ごとに、段落を段の境で割らない詰め方を先に、入らなければ段落の途中で段を替える流し込みを試す（`fillTiers`）。
  3. 最終手段: 下限の行送りのまま大きさを 0.9 倍ずつ下げ、各大きさで 1 段…最大段を試す。安全装置（60 回）に達しても全文をその大きさで組む（欠落なし）。
- 段落（空行）区切り・折り返し・1 字下げ・行頭禁則・縦横の判定は従来どおり。見出し・メーター・注記「同期情報のない歌詞です」も従来どおり。本文は音楽に一切反応しない（パレットの ink 一色、拍連動なし）。灯は本文全体の中心で、動かない。

### 判断

- **段組みは下限でだけ使う。** 所有者の指示の順（まず文字を段階的に下げ、それでも入らなければ段組み）に従った。大きい文字のまま段組みにすると 1 段の行が短くなり折り返しが増えて読みにくいので、下限に達してからにした。下限 0.032（390pt 幅で約 12.5pt）は仮置き。実機の距離で読めるかで調整する。
- **最終手段は「さらに小さく」。** 指示にあった例（下限で段数を最大まで増やす）は 2. で行い、それでも入らない極端に長い歌詞（数百行や、改行の無い数千字の 1 行）は欠落も送りも禁止なので、大きさを下げ続けるしかない。読めない大きさになりうるが、全文表示を仕様として優先した。
- **組みの計算は JS スレッドで 1 回だけ**（テキスト・画面・書体が変わったときの `useMemo`）。段階×段数の試行で折り返しを何度も計算するが、普通の歌詞（数十行）では軽い。数千字の 1 行のような端ケースでも 1 回の組みで済む。
- 2026-11-10 版の `paginatePlain` は `fillTiers`（段落を保つ／流し込むの 2 方式）に、`plainPageIndex` / `plainPageOpacity` / `plainNextTurnInMs` / `PLAIN_PAGE_MS` / `PLAIN_PAGE_FADE_MS` / `PLAIN_BODY_SIZE` / `PLAIN_LEADING` は `plainBodyOpacity` / `PLAIN_BODY_FADE_MS` / `PLAIN_SIZE_STEPS` に置き換えた。`PlainSheet` から `folios` と `body.pages` を外し、`body` に `runs`・`step`・`tiers`・`leading` を持たせた。
- 舞台の testID を `plain-page` / `plain-page-leaving` から `plain-body` / `plain-body-leaving` に改めた（`plain-folio` は廃止）。

### 変更ファイル

- `src/typesetting/plainSheet.ts`（収納規則 `fitPlainBody`、`fillTiers`、`plainBodyOpacity`、定数。ページ関連を削除）
- `src/typesetting/PlainBody.tsx`（ページ概念を捨て、全文の runs を 1 つのボディとして描く。不透明度は出現・退場のフェードだけ）
- `src/typesetting/LyricStage.tsx`（ページ送りのタイマー `plainPage` state・tick の layout effect・`PAGE_TICK_SLACK_MS`・ノンブル描画を撤去。出現の遅れと 0.4 秒の退場は維持）
- `src/typesetting/__tests__/plainSheet.test.ts`（ページ・ページ送りのテストを廃止し、`fillTiers`・`fitPlainBody`（段階・段組み・流し込み・最終手段・空行だらけ・1 行だけ・極端に長い 1 行・高さ 0 の領域）・`plainBodyOpacity` に置き換え）
- `src/typesetting/__tests__/LyricStage.test.tsx`（歌詞カードの describe: ページ送り・ノンブルのテストを廃止し、全ランの同時描画、長い歌詞でサイズ段階が下がること、時間が経っても何も変わらないこと、出現・退場、銘板 → 歌詞カードの遷移を追加。1 マウント＋rerender、`performance.now` の spy を describe の afterEach で戻す形は維持）
- `src/app/MusicageApp.test.tsx`（testID の改名に追従）
- `docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（改定履歴、§7 歌詞カード）
- `docs/superpowers/reports/2026-11-09-visual-overhaul-progress.md`（この節）

### 描画ノード・レイヤーへの影響

- 本文の `skText` の数が「1 ページ分」から「全文」になった。縦組みは 1 字 1 ノードなので、60 行 × 12 字の歌詞で 700 前後。どれも静的（動くのは `Group` の不透明度だけ）だが、実機の fps を要確認。重ければ、本文を 1 回だけ `Picture`（記録した描画）にまとめる案がある（今回は入れていない）。
- ページ送りによる React の再レンダー（16 秒ごと）は無くなった。

### 実機で確認すること（歌詞カード 全文一枚）

- plain 歌詞しか無い曲で、全文が一枚に全部見え、何秒待っても勝手に替わらない（ページ送り・ノンブルが出ない）。
- 普通の長さの日本語の歌詞（30〜60 行）でどの段階・段数になり、その大きさが置物の距離から読めるか。下限（約 12.5pt）と行送りが妥当か。段組み（上段・下段）の読む順が自然か、段間が狭すぎないか。
- 英語の歌詞（横組み）で、段組み（左段・右段）が自然か、語が割れていないか。
- 極端に長い歌詞（最終手段で下限より小さくなるもの）が、欠けずに全部出ているか。小ささが許容できるか。
- 空行の多い歌詞・1 行だけの歌詞で崩れない。本文が罫とメーターの間に収まり、左右の余白（24px）を越えない。
- 本文が拍・音量・surge で一切動かない・光らない・色が変わらない。灯が本文全体の中心に当たり、動かない。
- 遷移: 時計 → 歌詞カード（ドロップ、本文は 1.5 秒後に全文が現れる）、歌詞カード → 無音 4 秒で時計 → 音で歌詞カード、歌詞カード ⇄ 同期歌詞の曲、歌詞カード ⇄ 銘板で、曲名の退場・本文の 0.4 秒のフェードアウトが崩れない。
- fps 55 以上（全文の静的な `skText` が数百個。出現・退場のフェード中も）。

### 据え置き・申し送り

- サイズ段階・下限・行送り・段の下限（8 字）・段間（1.5 字）・縮小率（0.9）は実機の見え方で調整する（定数は `plainSheet.ts` の先頭）。
- 本文が少ないとき、本文は従来どおり領域の上（縦組みは右上）から組み、領域の中央には寄せない。余白の多い見え方が気になれば検討する。
- 横組みの本文は 1 行を 1 つの `Text` で描くので、実フォントのカーニングで測った幅とわずかに違いうる（2026-11-10 版から変わらず）。
- **未検証**: この環境ではエージェントのシェルからのテスト・typecheck を実行していない（呼び出し側で実行が必要）。実機も未確認。

## 時計の曜日・時計のメーター・歌詞の出方（2026-11-11 夕、ブランチ `feat/stage-patterns`、686e99d の上）

### A. 時計の日付行で曜日が括弧に重なる（バグ修正）

**所有者の所見**: 実機のスクリーンショットで、アイドル時計の日付行「11月11日（水）」の赤い曜日字が前後の括弧に重なってはみ出している。

**原因**: 舞台の字の測り方（`LyricStage.tsx` の `measureWith`）が、字送りに `SkFont.measureText(char).width` を使っていた。react-native-skia の `measureText` は送り幅ではなく**字面（インク）の外接矩形**を返す（`node_modules/@shopify/react-native-skia/cpp/api/JsiSkFont.h` の `measureText` は `SkFont::measureText` の bounds だけを返し、送り幅の戻り値を捨てている）。全角括弧「（」「）」の字面は 1 字の枠の片側に寄った細い線なので、字送りが 0.3 字ほどに縮み、曜日が「（」の字面に、「）」が曜日に食い込んでいた。`composeClock` の組み方（幅の合計で中央寄せし、字送りずつ並べる）自体は正しく、入力の実寸がずれていた。

**修正**: 字送りを送り幅（`getGlyphIDs` → `getGlyphWidths` の合計）で測る `advanceMeasure`（新規 `src/typesetting/fontMeasure.ts`）にし、`measureWith` をそれに置き換えた。`measureWith` は時計だけでなく歌詞の行・前後行・銘板・歌詞カードの組版すべてで使っているので、**舞台の字送り全体が実寸になる**（横組みの行・前後行・銘板のアーティスト・歌詞カードの字送りが少し広がる。縦組みの直立字の左右中央寄せも送り幅基準になる）。jest の Skia モック（`jest/setupSkia.js`、`LyricStage.test.tsx` のタグ付きフォント）に `getGlyphIDs` / `getGlyphWidths` を足した（幅は従来どおり 1 字 = sizePx なので既存テストの数値は変わらない）。

**判断**: 装飾 `numeral` の右寄せ（`Ornaments.tsx` の `numeralFont.measureText(text).width`）は字面の幅のままにした（右端を字面で揃える用途で、重なりの問題は無い）。

**テスト**（`idleComposition.test.ts`）: 字面と送り幅が違う架空のフォント（括弧は 1 字枠の片側に細い字面、漢字は枠の大半、数字は送りより細い）を `advanceMeasure` に通して `composeClock` を組み、日〜土の 7 曜日すべてで日付行の隣り合う字の字面が重ならないこと、括弧と曜日の隙間が 0.1〜0.5 字で前後対称なことを確かめる。あわせて、字面の幅で測る旧方式では曜日が「（」に食い込むことを確かめ、テストが不具合を検出できることを示す。

### B. アイドル時計にもサウンドメーター

**所有者の所見**: 「サウンドビジュアライザ機能なかったっけ？」。バンドメーターは銘板と歌詞カードにしか出ず、時計のまま聴いている間は音への反応が見えなかった。

**変更**: `composeClock` が `meter`（印刷エリアの足元、全幅、高さの上限 `METER_MAX_HEIGHT`。銘板・歌詞カードと同じ位置）を返し、`LyricStage` が時計のブロック内に `BandMeter` を置く（testID は `idle-band-rule-*`。`BandMeter` に `testIDPrefix` を足した）。無音時の基線・減速表示時の静止・色（surge 込みの ink）・不透明度 0.7・1 フレームの変化量の上限は `BandMeter` 自体の挙動なので、銘板・歌詞カードと同じになる。日付行の足は「メーターの最大高さ＋20px（`CLOCK_METER_GAP`、銘板の `METER_GAP` と同じ）」より上に収める（背の低い画面でだけ効くクランプ。通常の画面では日付の位置は変わらない）。メーターは時計の一部なので、ドロップで曲の舞台に移ると時計と同時に外れる（散る時計の字の退場レイヤーにメーターは含めない）。銘板・歌詞カードでは同じ場所にそれぞれのメーターが出るので、見た目は途切れずに続く。設計書 §5 に追記した。

**テスト**: `idleComposition.test.ts`（メーターの位置と寸法、通常の画面と背の低い画面で日付がメーターの最大高さ＋間隔より上にあること、通常の画面では日付の位置が変わらないこと）、`LyricStage.test.tsx`（時計に 24 本・基線・ink 0.7・別のメーターは無い、日付がメーターの上に収まる、減速表示で静止、時計 → 同期歌詞のドロップで時計のメーターが消え戻らない、時計 → 銘板のドロップでメーターが銘板の 1 列だけになる）。

### C. 歌詞の出方のパターンを広げる

**所有者の所見**: 「歌詞の出方にパターンが全然なさすぎて面白みがない」。

**設計（先に設計書 §4・§5 を改定、改定履歴 2026-11-11 夕）**:
- 入り方の語彙に `print`（一文字ずつ版を押すように 1.12 倍から等倍へ収まりつつ刷り上がる。字ごと 70ms、行全体の広がりは 900ms まで）、`gather`（字ごとに決まった方向へ 90px 離れた位置から、回転なしで一斉にスプリングで寄る、700ms）、`slide`（左 56px から行き過ぎない減速で順に滑り込む。字ごと 30ms、広がり 600ms まで）を足した。退場は `print` → 末尾から消える（trace）、`gather` → 散る（scatter）、`slide` → 右へ 48px 滑り去る（新しい退場）。字ごとの遅れは固定で行の歌唱時間に合わせないので、擬似的な音節同期にはならない。
- 行の置き場所 `placement`（`center` と四隅、省略時は従来の置き方）を語彙に足した。`layoutLine` が組み上がった塊を、装飾の分を除いた印刷エリアの中で丸ごと動かす（はみ出さない）。前後の行・装飾・灯は塊の外接矩形に追従する。
- ルールベースの選択規則（`directSongByRules` を書き直し）:
  - 反復行（同じ本文が 2 回以上）は全出現で `accent: true`（従来どおり）。**再登場（2 回目以降）を格上げ**: 大きさ 1 段上（`xl` は予算内だけ）、装飾は本文から決まる「その行の印」（`frame` か `circle`、同じ本文なら毎回同じ）、滞留 `pulse`、置き場所 `center`、強調文字を最大 3 文字（最初・中ほど・最後の漢字）に、入り方は「決め」（`drop` / `gather` / `print`）から。
  - `xl` の予算（曲中 3 行）は、反復の塊の先頭（構造的な山）の再登場 → ほかの再登場 → 短い行の順に配る。
  - 大小の対比: 普通の行が直前の表示行と同じ大きさなら 1 段ずらす（上げられれば上、`xl` には上げず、`s` より下げない）。
  - 縦横: 英字主体と 20 字超は横（従来どおり）、それ以外は縦。ただし直前 2 行が縦なら 14 字以内の行は横にして 3 行連続を避ける。
  - 同じ出方を続けない: 入り方は直前 2 行と同じものを選ばない。滞留・置き場所は直前の行と変える（再登場の `pulse` / `center` を除く）。候補は本文の性格（感嘆・長い・英字・漢字）から先に並べ、その後ろに語彙全体を seed と行番号のハッシュで回した順。20 字超の行は `scatter` / `gather` を使わない。
  - すべて本文・並び・seed（`アーティスト/曲名`）から決まり、乱数・音量・拍を使わない（決定的）。音量→字の大きさの直結はしていない。
- 検証器（`validateDirection.ts`）は新しい入り方と任意の `placement` を受け付ける（Claude API の出力にも使える）。

**判断**:
- 「似た組み合わせを避ける」は、入り方の直近 2 行の不一致・滞留と置き場所の直前との不一致・大きさの対比・縦の 3 連続回避の組み合わせで実現し、（入り方, 大きさ, 向き）の組を直接比べる規則は置かなかった。入り方が 3 行の窓で必ず違うので、組としても 3 行連続で同じにはならない。
- 再登場の格上げで `xl` が足りないとき（予算切れ）は大きさは据え置き、装飾・滞留・置き場所・強調で格上げする。「再登場は初出以上の大きさ」は保証する（初出が短い行の `xl` を取るのは、`xl` に組める再登場がすべて `xl` を取った後だけなので）。
- 円の装飾は塊の中心から印刷エリアの端までに半径が制限されるので、四隅に寄せた行には小さくなる。ルールベースでは円は再登場（中央）にだけ付くので問題にならない。Claude API の演出が隅の行に円を付けた場合は小さな円になる（不具合ではないが見え方は実機で確認）。
- 開発用フィクスチャ（`fixtureSong.ts`）の演出は変えていない（新しい入り方は含まない）。フィクスチャで新しい入り方を見たい場合は別途足す。
- 既存の舞台テストのうち、前後行・装飾の幾何を従来の置き方で測るもの（`LyricStage.test.tsx` の該当 describe の `withLines`）は `placement: undefined` を明示した。置き場所そのものは `layout.test.ts` で確かめる。

**テスト**: `ruleBasedDirector.test.ts`（架空の 2 番＋サビの曲で: 決定性、入り方が 3 行の窓で重複しない・1 種が 1/3 を超えない、本文の性格からの入り方（漢字 3 行で print/trace/fade、感嘆 3 行で drop/cut/slide、英字 3 行で slide/cut/rise）、長い行は scatter/gather なし、滞留・置き場所が直前と変わる、普通の行の大小対比、縦の 3 連続回避と縦横の混在、再登場の格上げ（大きさ ≥・印の装飾・pulse・中央・強調 ≥・決めの入り方）とサビ 2 番の頭が初出より大きいこと、検証器を通ること。既存のテストはそのまま通る想定）、`motion.test.ts`（print / gather / slide の動き・終わりが恒等・広がりの上限・不透明度が 0〜1 を出ない・退場・減速表示で恒等・1 拍以内の退場）、`layout.test.ts`（置き場所なしは従来と同一、各置き場所で塊が丸ごと動き、印刷エリア内で名前どおりの辺・中央に付く）、`validateDirection.test.ts`（新しい入り方、`placement` の任意・不正値の拒否）。

### 変更ファイル

- `src/typesetting/fontMeasure.ts`（新規。`advanceMeasure`）
- `src/typesetting/LyricStage.tsx`（`measureWith` を送り幅に、時計のメーター）
- `src/typesetting/idleComposition.ts`（`meter`、日付のメーター回避クランプ、`CLOCK_METER_GAP`）
- `src/typesetting/BandMeter.tsx`（`testIDPrefix`）
- `src/typesetting/motion.ts`（print / gather / slide、slide の退場）
- `src/typesetting/layout.ts`（`placement` の適用 `placeBlock`）
- `src/direction/types.ts`（`Entrance` に 3 種、`Placement`、`LineDirection.placement?`）
- `src/direction/validateDirection.ts`（新しい入り方と `placement`）
- `src/direction/ruleBasedDirector.ts`（選択規則の書き直し）
- `jest/setupSkia.js`（フォントモックに送り幅）
- テスト: `src/typesetting/__tests__/idleComposition.test.ts`、`src/typesetting/__tests__/LyricStage.test.tsx`、`src/typesetting/__tests__/motion.test.ts`、`src/typesetting/__tests__/layout.test.ts`、`src/direction/__tests__/ruleBasedDirector.test.ts`、`src/direction/__tests__/validateDirection.test.ts`
- `docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（改定履歴、§4 語彙・ルールベース、§5 入り方・時計のメーター）
- `docs/superpowers/reports/2026-11-09-visual-overhaul-progress.md`（この節）

### 実機で確認すること（時計の曜日・時計のメーター・歌詞の出方）

- 時計の日付行「M月D日（曜）」で、曜日（赤）が括弧に重ならず、括弧との間隔が自然。日〜土の全曜日（日付を待つか端末の日付を変えて）。
- 送り幅で測るようになったことで、横組みの歌詞行・前後行・銘板のアーティスト・歌詞カードの字間が不自然に広がっていない（特に英字・括弧・句読点）。時計の時刻の桁が詰まり過ぎ・空き過ぎでない。縦組みの直立字が列の中央に立っている。
- 時計のまま音楽を流すと足元のメーターが反応し、無音で基線に伏せる。日付・caption・操作列と重ならない。iPhone SE 相当の背の低い画面でも日付がメーターに掛からない。
- 時計 → 同期歌詞の曲（ドロップ）で時計のメーターが残らない。時計 → 銘板・歌詞カードでメーターが 1 列のまま途切れずに続く（二重にならない）。
- 歌詞の入り方 `print`（刷り上がり）・`gather`（寄せ集め）・`slide`（滑り込み）が、縦組み・横組みの両方で崩れない。長い行の `print` / `slide` が間延びしない。退場（slide は右へ）が次の行と喧嘩しない。
- 行の置き場所（四隅・中央）で、前後行・装飾（rule / frame）・灯が行に追従し、ワードマーク・caption・操作列に掛からない。
- 同期歌詞の曲で、出方が単調でなく、それでいて置物としてうるさくない。サビの再登場（中央・枠か円・pulse・大きく）が「決め」として効いている。拍頭で全面が光る・点滅する見え方が無い。
- fps 55 以上（gather / print の行の入り、メーターつきの時計）。

### 据え置き・申し送り

- 新しい入り方の数値（print 70ms・900ms・1.12 倍、gather 90px・700ms、slide 30ms・600ms・56px）、縦の 3 連続回避の 14 字、対比の上限は実機の見え方で調整する（定数は `motion.ts` と `ruleBasedDirector.ts` の先頭）。
- フェーズ 3（Claude API の演出）のシステムプロンプトには、新しい語彙と「同じ出方を続けない」「再登場の格上げ」を書き足す必要がある（未実装のため今回は設計書の語彙だけ）。
- **未検証**: この環境ではエージェントのシェルからのテスト・typecheck を実行していない（呼び出し側で実行が必要）。実機も未確認。

### ビルド14の検証で落ちた 7 件の判定と修正（2026-11-11）

相棒の検証: typecheck 通過、830 件中 823 件通過。落ちたのは `LyricStage.test.tsx` 2 件（「context lines stay inside the print area…」「the line, its context lines and its ornament stay inside the print area, for every ornament」）、`motion.test.ts` 4 件（print の字ごと 70ms、print の広がり 900ms、slide の行き過ぎなし・30ms・600ms、full ink を超えない）、ほか 1 件（実行条件で揺れる。下記）。

**判定: 6 件とも本番の不具合で、原因は 1 つ。** `motion.ts` の `staggerMs`（worklet）が、ファイル内で**後ろに**宣言した worklet `cappedStagger` を呼んでいた。react-native-worklets 0.10 の Babel プラグイン（`babel-preset-expo` が jest でも自動で入れる）は、`'worklet'` の関数宣言を `const staggerMs = (factory)({ cappedStagger, … })` に書き換え、呼ぶ関数を**定義の時点の値で**取り込む。関数宣言の巻き上げはこの変換で失われるので、`staggerMs` が取り込む `cappedStagger` はまだ初期化されておらず、print と slide の字ごとの遅れを計算した時点で落ちる（JS スレッドでも UI スレッドでも同じ）。実機でも print / slide の行が出た瞬間に同じ例外になっていたはず。
- motion の 4 件: どれも print または slide の遅れを通る（`glyphTransform` / `entranceDurationMs`）。gather は `staggerMs` を通らないので、gather だけのテスト・退場・減速表示・1 拍以内の退場のテストは通っていた。この切り分けと結果が合う。
- LyricStage の 2 件: どちらも中の行が 25 字の「窓のむこうに朝を数えているまだ名前のない歌をひとつ」。20 字超の行の入り方の候補は `slide` / `print` / `fade` の順（`ruleBasedDirector.ts`）なので、主役の行の動きの導出（`GlyphLayer` の `useDerivedValue` → `glyphTransform`）が描画中に落ちていた。短い行のテストは別の入り方になるので落ちない。**組版の不具合ではない**: `contextLine` は塊を `area` に左右・上下でクランプしており（下端を優先）、送り幅で測って広がった塊にも、`placement` で動いた主役の行にも効く。テストの期待は変えていない。
- テストの前提はどれも設計書 §5 と一致しており（print: 字ごと 70ms・広がり 900ms まで・1.12 倍から等倍、slide: 行き過ぎなし・30ms・600ms まで、不透明度 0〜1）、変更前の式もこの数値どおりだった（手で追って確認: print の 5 字は 4×70+160 = 440ms、60 字は 900/59 ms ずつ、slide は easeOut で単調に 0 へ）。テストは変えていない。

**修正**: `motion.ts` で `cappedStagger` を `staggerMs` の前に移した（中身は無変更）。worklet は呼ぶ worklet より後ろに置く必要があることをその関数のコメントに残した。ほかの worklet の並びも確かめた（`glyphTransform` / `exitTransform` / `entranceDurationMs` が呼ぶ `easeOut` / `clamp01` / `spring` / `hashSigned` / `anticipation` / `staggerMs` などはすべて呼ぶ側より前）。今回触ったほかのファイル（`BandMeter.tsx` / `fontMeasure.ts` / `idleComposition.ts` / `layout.ts`）には、後ろの worklet を呼ぶ worklet は無い。

**残りの 1 件**: 2 スイートだけの実行では出ず、どのテストかの記録も無いので、この環境では特定できていない。同じ原因（print / slide の行を描く別スイート）なら今回の修正で消える。消えなければ、AGENTS.md 既知のタイムアウトのフレーク（`useBurnInDrift.test.tsx` の 5000ms）を疑い、テスト名を記録して単独で再実行する。

**未検証**: エージェントのシェルはブロックされているので、修正後のテストは実行していない。呼び出し側で `npm test -- --watchman=false` と `npm run typecheck` を実行して結果を記録する。

## ビルド 15: 音の見え方のパターンと歌詞部品の第一陣（仕様化、2026-11-16、ブランチ `feat/stage-patterns`、a840174 の上）

### 経緯

- 所有者がビジュアライザのモックを承認した（罫バー強化版・波形の線・波紋・点描グリッド・縦罫のカーテン・円環スペクトラム・音の景色）。音の景色の初版は「景色感がない」として却下され、地平へ高速で駆け抜ける版に作り直したものが承認された。
- JIZURA（852wa、MIT License）の表現部品 1,715 件を棚卸しした調査書 `docs/jizura-parts-survey.md` ができた（候補 477 件、推奨トップ 10、構成作法 11 項目）。
- 今回は**仕様化だけ**で、実装はしていない。設計書に §9 を新設し（改定履歴 2026-11-16、アンチゴールの例外にビジュアライザの局所の拍の閃光を追加、§4 の語彙から §9 への参照）、この節に実装の分割案を置く。

### 仕様化した範囲（設計書 §9）

- **§9.1 音の見え方のパターン。** 現行のバンドメーターを `bars` として存続させ、`bars-bold` / `wave`（足元型）、`ripple` / `stipple` / `curtain` / `ring` / `landscape`（背面型）を足す。曼荼羅は候補として名前だけ。選び方は、確定後に無音でない 8 秒（最長 20 秒）の音響特徴（テンポ・エネルギー・低中高のバランス・拍の安定度）を量子化して表に当て、候補が複数なら seed で 1 つに決める。`trackId` ごとに覚え、キーだけを保存するので、再認識しても同じ。時計とパターンが決まるまでは `bars`。反応の強さ `VIZ_GAIN` はモックの尺度で 1.15（現行は約 0.45 相当）。輝度の規律（線と点だけ、不透明度の上限、画面平均への寄与の上限、拍の閃光は要素に局所化し画面の 10% 以下、無音・減速表示で静止）。
- **§9.2 歌詞部品の第一陣。** 掛け軸（登場）、校正で削る（退場）、呼吸（保持。既存の `breathe` に字間の呼吸を足す）、風鈴（保持）、奥付（装飾）、青海波（装飾）、字間収束・拡張（登場）、ルビ振り（レイアウト。実読みがある行だけ）、縦罫に畳む（退場）、拍で呼吸（カメラ）。それぞれに狙う体験・動き・場面・アンチゴールとの境界を書いた。`LineDirection` に `exit?` / `ruby?` / `camera?` を足す。出典は JIZURA で、再実装であってコードの複写ではないことと、将来 `THIRD_PARTY_NOTICES` に載せる前提を明記した。
- **§9.3 ディレクター規則の拡張。** セクション（空行で区切る。反復の塊は 1 セクション、空行が無ければ 8 行ごと）ごとのパレット（入り方 3・退場 2・滞留 1・装飾 2・置き場所 3・カメラ 1）、強い動きはキメ行に温存、繰り返し行の `repeatMode`（`promote` 格上げ / `replay` 完全再現）、新奇性の減衰と適合ゲート、足し算の上限、微細組版（かなの字送り詰め・助詞の縮小・行頭字の拡大・欧文の拡大と境界の間隔）。調査書の作法の番号との対応表つき。作法 5・6・10・11 は今回は取り込まない（記録のみ）。

### 判断（仕様化、所有者の確認がほしいもの。設計書 §9.4 と同じ）

1. **同期歌詞の舞台にもビジュアライザを出す。** 依頼の「認識後にその曲のパターンへ」を、銘板・歌詞カードだけでなく同期歌詞の舞台にも当てた。歌詞を主役に保つため、背面型は不透明度 0.6 倍にし、主役の行の外接矩形から 16px 外までは描かない。
2. **歌詞カードでは背面型を出さない。** 全文一枚の本文の後ろに線画が動くと読みにくく、行を追わない約束（フェイク同期の禁止）とも紛らわしい。曲のパターンが背面型なら `bars-bold` に置き換える。
3. **足元型の高さは据え置き。** `METER_MAX_HEIGHT`（36px）のまま。時計の日付・銘板のアーティスト行・歌詞カードの本文の領域が動かないようにした。強化版の強さは 48 本・ピークの刻み・`VIZ_GAIN` で出す。
4. **`VIZ_GAIN` 1.15 は時計の `bars` にも掛ける。** 「時計は穏やか」は、パターンを `bars` にすることと拍の閃光を使わないことで表した。時計だけ弱くしたければ、時計用の係数を分ける。
5. **再認識で同じパターンにするために、キーを端末に保存する。** 実機の音響特徴は聴くたびに揺れ、閾値の近くの曲は段が変わりうる。セッション内のメモだけだとアプリの再起動で変わるので、演出のキャッシュと同じ保存先に**パターンのキーだけ**を保存する（特徴量の値・音声は保存しない。製品の決まりの「音声を端末の外に送らない」にも触れない）。
6. **拍の閃光の扱い。** 設計書のアンチゴールの「点滅」の定義（1 秒に 2 回以上・振幅 20% 超）だと、120 BPM 以上の拍の閃光は形式上「点滅」に当たる。そこで、§5 の拍頭のグローと同じ例外として、要素に局所化（画面の 10% 以下）し、画面平均への寄与を +2/255 以下に抑える条件で認めると設計書に明記した。
7. **セクションの入り方の上限は 3。** JIZURA は 2 だが、ビルド 14 の「直前 2 行と同じ入り方は選ばない」（所有者の所見「出方にパターンが無い」への対応）をパレットの中で満たすため 3 にした。滞留は JIZURA どおりセクションで 1 つに揃え、ビルド 14 の「滞留は直前と変える」はセクションの境で効かせる。
8. **音の景色の数値は目安。** 視差の比（1 : 2.5 : 6）、最低速度（等高線が地平から下端まで 3 秒以内）、キックの加速（+60%・400ms）は、モックの見え方をもとにした初期値。実装時にモックの式があれば、そちらを優先する。
9. **ルビはフェーズ 3 まで実質出ない。** ルールベースには読みの辞書が無く、推測した読みを刷るのは嘘になるので付けない。部品と検証器は 15c で作っておく。

### 決定（2026-11-16、所有者承認。設計書 §9.4 を「決定済み」に更新）

上の判断のうち次の 4 点を、所有者（佐事）が承認した。実装（15a）はこれに従う。
1. **同期歌詞の舞台にもビジュアライザを出す。** 背面型は不透明度 0.6 倍、主役の行の外接矩形から 16px 外までは描かない。足元型は従来の位置（版面の足元の帯）。（判断 1）
2. **`VIZ_GAIN` 1.15 は時計の `bars` にも掛ける。**（判断 4）
3. **歌詞カードでは背面型を出さず `bars-bold` にする**（曲のパターンにかかわらず固定）。（判断 2）
4. **選ばれたパターンのキーだけを端末に保存する。**（判断 5）

判断 3・6〜9 は未確認のまま、仕様化した内容を実装の前提にする。

### 実装の分割案

各段階で、失敗するテストを先に書いてから実装する（AGENTS.md）。段階の終わりに相棒が `npm test -- --watchman=false` と `npm run typecheck` を回して、結果をここに残す。作業ブランチは `master` の最新から `feat/build15-patterns` を切ることを提案する（`feat/stage-patterns` はビルド 14 の PR 用に残す）。

- **15a ビジュアライザの基盤と選択規則**
  - パターンの型と舞台への差し込み口（`VisualizerKey`、足元型 / 背面型、1 舞台 1 パターン、`bars` からのクロスフェード）。現行の `BandMeter` を `bars` として載せ替えるだけで、見た目は変えない。
  - 音響特徴の観測窓と量子化、対応表、seed による割り振り（純関数。合成した特徴量の列でテストする）。`trackId` ごとのメモと、キーの保存。
  - `VIZ_GAIN`（モックの写像を移す）と輝度の規律の共通部品（追従器、50ms 打ち切り、クランプ、画面平均への寄与の見積り）。
  - 舞台ごとの出し方（時計 `bars`、銘板、歌詞カードは足元型だけ、同期歌詞の舞台は 0.6 倍と切り抜き）。
  - 触る見込みのファイル: 新規 `src/visualizer/`（選択・特徴量・共通の規律）、`src/typesetting/bandMeter.ts` / `BandMeter.tsx`、`LyricStage.tsx`、`idleComposition.ts` / `nameplate.ts` / `plainSheet.ts`（足元帯の受け渡しだけ）、演出のキャッシュ。
- **15b パターン各論**
  - `bars-bold` → `wave` → `ripple` → `stipple` → `curtain` → `ring` → `landscape` の順（足元型から。景色は最も重いので最後）。各パターンに、帯域・拍・無音・減速表示・クランプ・局所の閃光（範囲と寄与の上限）・版面に収まることのテストを書く。
  - `landscape` は「静止した風景画にしない」をテストで縛る（音がある間の最低速度、キックで加速、無音で 1.5 秒で停止）。
  - 描画ノードの数と fps の見積りを、パターンごとにこのファイルに残す。
- **15c 歌詞部品の第一陣**
  - 語彙の追加: `types.ts`（`Entrance` / `Hold` / `Ornament` の追加、`exit?` / `ruby?` / `camera?`、`SongDirection.repeatMode?`）、`validateDirection.ts`（新しい値、ルビの範囲と読みの検証）。
  - 動き: `motion.ts`（`kakejiku` / `track-in` / `track-out` の登場、`proof-delete` / `condense` の退場、`breathe` の字間、`furin`）。worklet は呼ぶ側より前に置く（ビルド 14 の落とし穴）。
  - 図形: `Ornaments.tsx`（`colophon` / `seigaiha`）、掛け軸の巻棒・校正の斜線・縦罫・吊り糸、ルビの組版（`layout.ts`）、カメラ（`LyricStage.tsx` の文字レイヤーの拡大）。
  - 出典コメント（JIZURA の部品名）を各実装の先頭に。
  - ルールベースへの組み込みは 15d。15c の時点では開発用フィクスチャの演出で全部品を見られるようにする（フィクスチャは架空の歌詞のまま）。
- **15d ディレクター規則の拡張**
  - `ruleBasedDirector.ts`: セクション分け、パレット、キメ行と強い動きの温存、`repeatMode`、適合ゲート、新奇性の減衰、相性表、重みによる決定的な選択、足し算の上限。ビルド 14 のテストのうち、規則が変わるもの（滞留を直前と変える）は、設計書 §9.3 に合わせて書き換える（変える理由をここに記録する）。
  - `layout.ts`: 微細組版（同期歌詞の主役の行と前後行だけ）。既存の版面に収まることのテストは通したままにする。
  - フェーズ 3 のシステムプロンプトへの申し送り（新しい語彙、セクションのパレット、キメ行、`repeatMode`、ルビは確かな読みだけ）。

### 実機で確認すること（ビルド 15）

- **15a**: 時計のメーターが 1.15 で、うるさすぎず、反応が見える。曲の確定から 8〜20 秒で曲のパターンへ 1 回だけ滑らかに移る。同じ曲をかけ直す・アプリを再起動しても同じパターンになる。違う性格の曲（速い・遅い・低域の強い・高域の明るい）で、パターンが分かれる。
- **15b**: 各パターンで全面が光らない（160 BPM 以上の曲で、拍の閃光が局所に留まる）。背面型の下で歌詞・銘板が読める（同期歌詞の舞台の 0.6 倍と切り抜きが効いている）。**音の景色が「駆け抜けている」と感じられる**（静かな曲でも止まって見えない、キックで前へ押される、無音で減速して止まる）。fps 55 以上、10 分放置で発熱が気にならない（特に `landscape` と `stipple`）。
- **15c**: 掛け軸が縦組みで格よく下りる。校正の斜線・縦罫に畳むが 1 拍以内に収まり、次の行と喧嘩しない。風鈴の揺れが小さく、`shake` に見えない。奥付・青海波が版面の隅に収まり、前後行・ワードマーク・caption と重ならない。字間収束・拡張で塊が版面からはみ出さない。拍で呼吸が「揺れ」や酔いに感じない。
- **15d**: 1 つのパートの中で出方が揃って見え、パートが替わると変わる。キメ行（サビ頭・感嘆の行）だけが強く動く。`replay` の曲で、再登場が初回と同じ見せ方で「戻ってきた」と感じる。微細組版で、かなが詰まり助詞が小さくなった行が自然に読める（誤判定で小さくなった字が目立たない）。

### 据え置き・申し送り

- 曼荼羅は候補の名前だけ。第二陣で検討する。
- 調査書の次点（原稿用紙、襖渡し、網点、かな小組み、柱とノンブル）と、作法 5・6・10・11 は今回の範囲外。
- `THIRD_PARTY_NOTICES` の追加は、配布の形（TestFlight にするか）が決まったときに行う。それまでは各実装ファイルの出典コメントで出典を残す。
- 拍で呼吸（カメラ）と焼き付き回避のドリフトの重ね方は 15c で実測して決める。
- **未検証**: 文書だけの変更で、テスト・typecheck は実行していない（コードの変更は無い）。モックの実物はリポジトリに無く、§9.1 の数値は依頼文とモックの説明からの初期値。

### 変更ファイル

- `docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（改定履歴 2026-11-16、アンチゴールの例外、§4 から §9 への参照、§9 新設）
- `docs/superpowers/reports/2026-11-09-visual-overhaul-progress.md`（この節）
- 調査書 `docs/jizura-parts-survey.md` は未追跡のまま（作ったのは別の作業。コミットに含めるかは所有者が決める）

## ビルド 15a: ビジュアライザの基盤と選択規則（2026-11-16、ブランチ `feat/stage-patterns`、bb01265 の上）

実行環境の再起動で途中まで（`src/visualizer/` の 6 ファイル、`BandMeter.tsx` / `bandMeter.ts` / `LyricStage.tsx` の変更）で止まっていた作業を引き継いで完成させた。既にあったものは作り直さず、残り（アプリへの配線、テスト、文書）を足した。ブランチは分割案の `feat/build15-patterns` ではなく、作業ツリーのある `feat/stage-patterns` のまま（切り直すかは相棒・所有者が決める）。

### 実施内容

- **パターンの基盤**（`src/visualizer/patterns.ts`、`registry.tsx`、`StageVisualizer.tsx`）: キー 8 種（`bars` / `bars-bold` / `wave` / `ripple` / `stipple` / `curtain` / `ring` / `landscape`）と足元型・背面型の別。舞台ごとの出し分けは純関数 `planStageVisualizer`（時計 = `bars`、銘板 = 曲のパターン、歌詞カード = `bars-bold` 固定、同期歌詞 = 曲のパターンで、背面型なら不透明度 0.6 倍と主役の行の 16px 外までの切り抜き `clearance`）。レンダラは `PATTERN_RENDERERS` に 1 パターン 1 項目（輝度の最悪値 `budget` つき）で登録し、項目の無いパターンは `bars` で描く。15b は項目を足すだけで差し替わる（`LyricStage.test.tsx` で、背面型を登録すると同期歌詞の舞台で 0.6 倍・切り抜きつきで渡ることを確かめている）。今回描けるのは `bars`（従来のバンドメーターそのまま）と `bars-bold`（48 本、各罫の頭に 2px の刻みが 600ms で落ちる、キックで低域側 1/3 の刻みだけが accent に灯る）。`bars` から曲のパターンへは 1.2 秒のクロスフェード（減速表示では即時に入れ替え）。
- **舞台への差し込み**（`LyricStage.tsx`）: 舞台ごとに 1 つの `StageVisualizer` を文字のキャンバスの最初（質感の上、字の下）に置き、舞台の種類で key を分けた（舞台が替わればそのまま退く）。銘板・歌詞カード・時計にあった `BandMeter` の直書きを外した。testID の接頭辞は従来どおり（時計 `idle-band-rule`、銘板・歌詞カード `band-rule`）で、同期歌詞は `line-band-rule`。`StageSource` の synced / unsynced / plain に任意の `pattern` を足した。
- **選択規則**（`selectPattern.ts`）: 確定後の観測窓（無音でない 8 秒、確定から最長 20 秒。フレーム間は 100ms で打ち切り）で、テンポ（中央値）・テンポのばらつき（中央絶対偏差 / 中央値）・テンポのある時間の割合・拍の信頼度・エネルギー・低中高を時間で重みづけて平均し、粗い段（テンポ 3 段＋不明、エネルギー 3 段、バランス 3 段、安定度 3 段）に量子化して §9.1 の表に上から当てる。候補が複数なら seed（`アーティスト/曲名` の fnv1a）で 1 つ。純関数で、同じ特徴量列と seed なら必ず同じ。
- **永続化**（`patternStore.ts`）: `trackId → キー` だけを文書ディレクトリの `musicage-patterns.json` に保存（`{ "patterns": { … } }`。書き出し・読み込みの両方で既知のキー以外を捨てる）。セッション内のメモ（`PatternBook`、最大 256 曲、古いものから忘れる）が保存済みのキーを起動時に 1 回読み、読み込み前に決まった曲は自分の選択を優先し、保存済みのキーも失わない。保存の失敗はセッションの記憶を壊さない。
- **アプリへの配線**（`useStageSource.ts`、`MusicageApp.tsx`）: 確定した曲（新しい `trackId`、またはフィクスチャの開始）ごとに観測を始め、耳のフレームを観測器に渡す（耳の購読の中、再レンダーは決まった 1 回だけ）。ブックに覚えている曲は観測を待たずにそのキー。保存済みのキーの読み込みが観測中に終わったら、そこで見つかった曲は観測をやめてそのキーにする。アプリは端末のブック（`devicePatternBook()`）を渡す。フィクスチャの選択はセッションの間だけ覚え、端末には保存しない。
- **`VIZ_GAIN`**（`discipline.ts`、`bandMeter.ts`）: モックの「反応」の尺度で 1.15。従来の写像（帯域値をそのまま）を 0.45 とし、帯域値 × 1.15 / 0.45（約 2.56 倍）を 0〜1 にクランプ（飽和）。`meterTarget` の既定がこれになり、時計の `bars` を含む全舞台に掛かる。写像の式はモックの実物がリポジトリに無いので線形＋飽和にした（モックの式が分かれば差し替える）。
- **輝度の規律**（`discipline.ts`）: 各レンダラが最悪の場合（全要素が最大・最大不透明度）のインク面積 × 不透明度と、閃光の面積・増分を `budget` で申告し、`lightBudgetOf` が画面平均への寄与（白インク・黒地の上限見積り、1/255 単位）と閃光の画面比に直して、常時 +3/255・閃光 +2/255・閃光の面積 10% の上限と照らす。テストが登録済みの全レンダラを iPhone SE（375×667）と 390×844 で検査するので、15b のパターンも登録した時点で縛られる。

### 判断

- **キーの名前.** 依頼文の一覧の `dots` は、設計書 §9.1 の `stipple`（点描グリッド）のこととして、設計書どおり `stipple` にした。
- **保存先.** 設計書の「演出のキャッシュと同じ保存先」は、演出を端末に保存していない（LRCLIB の答えのキャッシュはセッション内だけ）ので、設定ファイルと同じ文書ディレクトリの別ファイルにした。設計書 §9.1 の該当文に注記した。
- **同期歌詞の舞台の足元型.** 版面の足元の帯（`area.bottom`、時計・銘板と同じ位置）に置いた。主役の行・前後行の組版は変えていないので、置き場所が下の隅の行や下に寄った前後行とメーターが重なりうる（実機で確認。重なるなら 15b で行の領域から足元帯を除くか、足元型も切り抜く）。
- **空の行の間.** 同期歌詞の舞台で行の無い間は舞台が時計（idle）になるので、そのとき出るのは時計の `bars`。曲のパターンは次の行で戻る（舞台の種類が替わるのでクロスフェードはしない）。
- **テストの書き換え（既存 2 件、仕様変更による）.** `bandMeter.test.ts` の「帯域値をそのまま 0〜1 にクランプ」（`meterTarget(0.4, 0) ≈ 0.4`）は `VIZ_GAIN` で前提が変わったので、基準の係数 0.45 で従来の値になること・既定で約 2.56 倍になることを確かめる形に書き換えた。`LyricStage.test.tsx` の歌詞カードの「メーターが 24 本」は、決定 3 で `bars-bold` 固定になったので 48 本（`METER_BOLD_RULE_COUNT`）にした。
- **足元型の全体の明るさ.** `bars-bold` の最悪値は 390×844 で +2.0/255、375×667 で +2.6/255（上限 3）。初代 SE（320×568）では +3.6/255 になり上限を超える（対象外の画面として扱った。対象に入れるなら本数を画面幅で減らす）。

### 変更ファイル（15a）

- 新規 `src/visualizer/patterns.ts`、`selectPattern.ts`、`patternStore.ts`、`discipline.ts`、`registry.tsx`、`StageVisualizer.tsx`
- `src/typesetting/bandMeter.ts`（`VIZ_GAIN`、`bars-bold` の刻み・キック・最悪値）、`src/typesetting/BandMeter.tsx`（`variant` / `accent` / `gain`）、`src/typesetting/LyricStage.tsx`（舞台ごとの `StageVisualizer`、`StageSource.pattern`）
- `src/app/useStageSource.ts`（観測と選択、ブック）、`src/app/MusicageApp.tsx`（端末のブック）
- テスト: 新規 `src/visualizer/__tests__/selectPattern.test.ts`（量子化・表・決定性・seed・観測窓・無音・打ち切り・同じ列で同じ結果）、`patterns.test.ts`（出し分け・フォールバック・切り抜き・クロスフェード）、`discipline.test.ts`（ゲイン・輝度の上限を全レンダラで）、`patternStore.test.ts`（キーだけ・不正値を捨てる・再起動で同じ・読み込み前の選択・失敗に強い・上限）。既存に追記: `src/typesetting/__tests__/bandMeter.test.ts`（ゲイン、`bars-bold`）、`src/typesetting/__tests__/LyricStage.test.tsx`（舞台ごとの出し分け・ゲイン・クロスフェード・背面型の 0.6 倍と切り抜き、歌詞カードの本数）、`src/app/__tests__/useStageSource.test.tsx`（8 秒まで `bars`・1 回だけ決まる・キーだけ保存・再認識と再起動で同じ・別の曲で戻る・無音では決めない）
- `docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（改定履歴、§9.1 の保存先、§9.4 を決定済みに）
- `docs/superpowers/reports/2026-11-09-visual-overhaul-progress.md`（決定、この節）

### 実機で確認すること（15a、上の「ビルド 15」の 15a に追加）

- 同期歌詞の舞台で足元のメーターが、下の隅に置かれた行・前後行・caption と重ならない。
- 歌詞カードの `bars-bold`（48 本・刻み・キックの accent）が本文の読みを邪魔しない。キックの accent が点滅に見えない。
- 時計・銘板のメーターが 1.15 で振り切れっぱなしにならない（大きな音量で常に天井に張り付くなら写像を飽和の手前で寝かせる曲線に替える）。
- 曲の確定から 8〜20 秒で `bars` → 曲のパターンへ 1.2 秒で 1 回だけ移る（今は描けるのが `bars` / `bars-bold` だけなので、見える変化は `bars-bold` が選ばれた曲だけ）。同じ曲の再認識・アプリの再起動で同じ。

### 据え置き・申し送り

- 15b でレンダラを足すときは `PATTERN_RENDERERS` に項目（`Component` と `budget`）を足す。背面型は `clearance` と `opacityScale` を受け取り、`clearOfLine` で切り抜く。`discipline.test.ts` が登録済みの全パターンの輝度を検査する。
- 観測の閾値（テンポ 130 / 90、エネルギー 0.05 / 0.12、低域 45%・高域 38%、信頼度 0.55 / 0.3、ばらつき 0.03 / 0.08）は初期値。実機の特徴量の分布を見て調整する（定数は `selectPattern.ts` の先頭）。
- **未検証**: エージェントのシェルはテスト・typecheck の実行がブロックされているので、`npm test -- --watchman=false` と `npm run typecheck` は実行していない（呼び出し側で実行して結果をここに残す）。実機・EAS ビルドも未確認。

### 15a の検証で落ちた歌詞カード（§7）の describe の判定と修正（2026-11-16）

相棒の検証: typecheck 通過、900 件中 896 件通過（単独実行では 7 件落ち）。落ちたのは `LyricStage.test.tsx` の歌詞カードの describe だけで、どれも時間を進めるテスト（長文が時間で変わらない、認識のドロップ、シート ⇄ 銘板、無音をはさむ戻り、同期行 ⇄ シート）。実行時間が 6〜31 秒で、件数が実行ごとに 4 件と 7 件のあいだで揺れた。

**判定: 本番の無駄による負荷増のタイムアウト。遷移や本文の不具合ではない。** 期待の値が仕様変更でずれたのでもない（24 本→48 本はすでに書き換え済みで、本数を見るテストは通っている）。
- `bars-bold` のフレームコールバックは、刻みの高さを毎フレーム**新しい配列**にして `peaks.value` に書いていた。Reanimated 4 の `valueSetter` が同じ値の書き込みを読み飛ばすのはプリミティブだけ（`_value === value`）。配列は毎回別物なので、48 個の `PeakTick` の `useDerivedValue` が毎フレームすべて走り直していた。刻みが全部 0 で止まっている無音の部屋でも同じで、実機でも UI スレッドで毎秒 60 回、48 の mapper と 48 要素の配列の確保が無駄に起きていた。`bars` の 24 本は追従値（`lowNow` など）が変わらなければ何も走らないので、従来は止まった部屋がほぼ無料だった。
- このテスト群の拍の値は帯域 0・pulse 0 なので、本来なら罫も刻みも動かない。それでも jest のフレームループ（1 act で約 60 フレーム）が 1 フレームごとに 48 の mapper を回していたので、10〜33 秒を進めるテストが既定の 5 秒（長文の 2 件は 30 秒）を超えていた。件数が揺れるのは、マシンの負荷次第で時間切れの境目をまたぐため。他の describe は進める時間が短いか、`bars-bold` を出さないので落ちなかった。

**修正**（本番、`BandMeter.tsx`）: 刻みのどれかが動いたフレームでだけ新しい配列を作って書くようにした。動かない間は書き込みが無く、刻みの mapper は 1 つも走らない。キックの `flash` はプリミティブなので、もともと同じ値の書き込みは読み飛ばされる。刻みの動き（跳ね上がり・600ms の落下）は変えていない。テストの期待・タイムアウト・待ち方は変えていない。

**未検証**: 修正後のテストと typecheck は実行していない（エージェントのシェルはブロックされている）。呼び出し側で `npx jest src/typesetting/__tests__/LyricStage.test.tsx --watchman=false` を実行し、歌詞カードの describe が 5 秒・30 秒の枠に十分収まるかを記録する。まだ重い場合は、次に疑うのは `StageVisualizer` の `incoming` / `outgoing`（舞台の時計で毎フレーム走る。クロスフェードの無い間は定数で足りる）。

**結果（相棒の再実行）**: `LyricStage.test.tsx` の失敗は 7 件 → 2 件。残りはどちらも 5 秒のタイムアウトで、どちらも歌詞カードに 10 秒いる遷移のテスト（「シート → 銘板（同じ曲の再解決）」と「長文のシート → 1 回の idle → 別の曲の同期行」、`passTo(START + 10_000)` を含む）。

### 残り 2 件のタイムアウトの判定と修正（2026-11-16、2 回目）

**判定: 前回と同じく、本番の毎フレームの無駄による負荷増。遷移や表示の不具合は見つからなかった。** 2 件はどちらも歌詞カードの舞台で 10 秒（約 625 フレーム）を進めるので、歌詞カードで毎フレーム残っている仕事がそのまま効く。読んで確かめたこと:
- Reanimated の jest 実行時は、共有値の書き込みのたびに mapper の実行がその場で走り、`useDerivedValue` の入力はワークレットが**捕まえた**共有値すべて（その分岐で読むかどうかに関係ない）。同じ値の書き込みはプリミティブなら読み飛ばされる。
- **`StageVisualizer` の `incoming` / `outgoing`**: どちらも `time` を捕まえていたので、クロスフェードの無い舞台（歌詞カードは常に `bars-bold` 固定なので一度もクロスフェードしない）でも毎フレーム 2 つの mapper が走っていた。クロスフェードが終わった後も `sinceMs` が残るので、銘板・同期歌詞の舞台でも曲の終わりまで毎フレーム走り続けていた（実機の UI スレッドでも同じ）。
- **`bars-bold` のフレームコールバック**: 前回の修正で書き込みは止まったが、48 本の刻みの計算（帯域の補間と落下の追従、共有値の読み 3×48 回）は静かな部屋でも毎フレーム回っていた。
- **キックの不透明度**: 低域側 16 本の刻みがそれぞれ同じ `METER_OPACITY × flash` を `useDerivedValue` で持っていた（キックのたびに同じ計算が 16 回）。
- 調べて問題が無かったもの: 帯域の追従値（拍の値が 0 なので書き込みは無い）、本文 `PlainBody` の不透明度（mapper 1 つ、フェードの後も走るが 1 つだけ）、jest のフレームループの二重起動（`activeFrameCallbacks` が 0 になるたびに `nextCallId` が進むので起きない）、Skia のモック（`Canvas` は `View` で、共有値の購読は無い）。

**修正**（本番のみ。テストの期待・タイムアウト・待ち方は変えていない）:
- `StageVisualizer.tsx`: クロスフェードの間だけ `time` を捕まえ、それ以外は動かない共有値（`still`）を捕まえる。クロスフェード終了のタイマー（1.2 秒＋80ms）で、出ていくパターンを外すのと一緒に `sinceMs` も null に戻す（その時点で `crossfadeIn` は 1 なので見た目は変わらない）。クロスフェードの無い舞台・減速表示・クロスフェード後は、2 つの不透明度が 1 回計算されるだけになる。
- `BandMeter.tsx`: 追従値が動かず、全部の刻みが自分の罫の到達点に乗っている（`peaksSettled`）間は、48 本の刻みの計算を飛ばす。落ち着いたと見なすのは時間の経ったフレーム（dt > 0）で刻みが 1 つも動かなかったときだけ（dt = 0 の最初のフレームでは到達点より上の刻みも動かないので、それを落ち着いたと見なすと刻みが止まる）。dt > 0 で動かなかった刻みは到達点ちょうどにあり、追従値が動かない限り次のフレームも同じ値になるので、飛ばしても結果は変わらない。減速表示に入るときは刻みと一緒に解除する。キックの不透明度は `BandMeter` で 1 つだけ導出し、灯る刻みで共有する。刻みの動き（跳ね上がり・600ms の落下）とキックの見え方は変えていない。

**未検証**: 修正後のテストと typecheck は実行していない（エージェントのシェルはブロックされている）。呼び出し側で `npx jest src/typesetting/__tests__/LyricStage.test.tsx --watchman=false` と `npm run typecheck` を実行して結果をここに残す。まだ 2 件が 5 秒を超える場合、次に疑うのは (1) 歌詞カードの見出しの字（`GlyphLayer`、着地後の `still` でも毎フレーム `glyphTransform` を計算する。ビルド 15 より前からある）と (2) jest の後片付けで止まらずに残る前のテストの mapper（`mappers` に溜まり、mapper の開始のたびに全体の並べ替えが走る。テスト側の事情で本番には無い）。どちらもビルド 15 で増えたものではないので、直すかは測ってから決める。

**結果（相棒の再実行、3 回目の依頼時点）**: 残りは 5 秒のタイムアウトが 1〜3 件で、実行ごとに揺れる（直近は「長文のシート → 1 回の idle → 別の曲の同期行」が 5291ms）。ビルド 14 では全通過だったので、15a で増えた毎フレームの仕事に、前からある仕事が重なって境目をまたいでいる。

### 境目に残るタイムアウトの判定と修正（2026-11-16、3 回目）

**判定: 前回の申し送り (1) が本命。本番の毎フレームの無駄で、表示や遷移の不具合ではない。** 歌詞カードの舞台で fake time を進める間、時間に応じて何も変わらないのに毎フレーム走っていた導出:
- **`GlyphLayer` の字ごとの動き**: `motion` のワークレットが `time` と拍の共有値 7 つ（`low` は音があれば毎フレーム書かれる）を捕まえていたので、`hold: 'still'` で着地し終えた字（歌詞カードの見出し `rise`/`still`、アーティスト `fade`/`still`、時計、銘板のアーティスト、前後行、caption）も毎フレーム `glyphTransform` を計算していた。結果が毎回**新しいオブジェクト**なので、字ごとの `transform` と `opacity` の導出も毎フレーム走り直していた（字ごとに 3 つ）。減速表示でも、時計は止まるが拍の共有値の書き込みで同じことが起きていた。
- **`GlyphLayer` の字ごとの色と縁取り**: `color` は移行の分岐でしか `time` を読まないのに、全部の字で `time` を捕まえていた。`strokeWidth` も太い行でない字（`return 0`）まで `time` / `lastOnsetAtMs` / `low` / `confidence` を捕まえていた。どちらも全部の字で毎フレーム 2 つ。
- **`PlainBody` の本文の不透明度**: フェードイン（1.2 秒）の後はずっと 1 なのに、シートが出ている間ずっと毎フレーム走っていた（mapper 1 つ）。
- 調べて問題が無かったもの: `GlowLayer`（強調の字だけで、歌詞カードの見出しには強調が無い）、`Ornament`（歌詞カードは `none`）、`TextureBackground`（シェーダの `iTime` は本当に動く質感なので止めない）、退場中の本文（`PLAIN_EXIT_MS` の後に外される）。

**修正**（本番のみ。テストの期待・タイムアウト・待ち方は変えていない）:
- `motion.ts`: 止まった字の姿 `SETTLED_TRANSFORM`（恒等）を定数にした。`motion.test.ts` に、全部の入り方・周期 0/500/1300・先取り 0/200・字数 1/5/14・全部の字で、`entranceDone` 以後の `still` と減速表示（退場でない）の `glyphTransform` がこれと一致することを足した（期待の変更ではなく追加）。
- `GlyphLayer.tsx`: 層ごとに `useSettled` を 1 つ持つ。退場でない層は、減速表示なら最初から、`hold: 'still'` なら入りが終わった時点（`entranceDurationMs` をその時の周期で計り、時計が届いていなければタイマーを掛け直す）から「止まった」とみなし、字の `motion` は何も捕まえずに `SETTLED_TRANSFORM` を返す（書き込みも 1 回きりで、`transform` / `opacity` も走らない）。入りの錨・種類・字数が変われば時計を追い直す。`color` は移行する強調の字だけが `time` を捕まえ、`strokeWidth` は太い行の字だけが時計と拍を捕まえる。他の保持（`pulse` / `shake` / `breathe` / `drift`）と退場は今までどおり毎フレーム。
- `PlainBody.tsx`: 表示中の本文は、フェードインが終わったら（同じくタイマーで確かめて）時計を捕まえずに 1 を返す。

見た目は変わらない: 止まったと見なすのは `glyphTransform` / `plainBodyOpacity` の結果がすでに定数になった後だけ。1 つだけ理屈の上の違いがある: `scatter` の入りで `still` の層は、止まった後に拍の周期が伸びると、今までは字ずらしが伸びて着地済みの字が入りを一瞬やり直していた（不具合寄りの挙動）。今はそのまま止まっている。歌詞カード・時計・銘板・前後行・caption は `scatter` を使わないので、これが起き得るのはディレクターが `scatter` と `still` を組んだ同期行だけ。

**未検証**: 修正後のテストと typecheck は実行していない（エージェントのシェルはブロックされている）。呼び出し側で `npx jest src/typesetting/__tests__/LyricStage.test.tsx src/typesetting/__tests__/GlyphLayer.test.tsx src/typesetting/__tests__/motion.test.ts --watchman=false`、`npm test -- --watchman=false`、`npm run typecheck` を実行して結果をここに残す。まだ境目で落ちるなら、残る候補は申し送り (2)（jest の後片付けで残る前のテストの mapper。テスト側の事情）で、本番の無駄としてはもう歌詞カードの舞台に毎フレームの導出は残っていない（時計、帯域の追従、`TextureBackground` の質感だけ）。

### シボ評定（ビルド 15a）への対応: 数値の尺度の修正（2026-11-23、佐事承認 2026-11-22）

シボ（擬似佐事レビュー）の評定で、ビジュアライザの写像と選択規則の数値が耳の値の尺度と合っていないと指摘され、佐事が修正を承認した。12/01 の初回 TestFlight ビルドの前に直す分。評定の原文（`musicage-review/shibo-build15a-review.md`）はこの作業環境から読めなかったので、依頼文の要約と設計書 §9 を根拠にした。

**耳の値の尺度（確認したこと）.** `EarAnalyzer.swift` は hop の RMS と 3 帯域の RMS を dBFS にし、床 −72・天井 −12 で 0〜1 に線形化して平方根を取る（`meterFeatureProcessor.ts` の `dbToEnergy` と同じ）。拍エンジンの `energy` はこの値の 400ms 追従。無音判定 `SILENCE_RMS = 0.018` は約 −72.0 dBFS で、床とほぼ同じ。録音は `AVAudioSession` の `.measurement`（自動ゲインなし）なので、dBFS は部屋の音量に素直に従う。平方根のせいで、音楽の範囲（−60〜−36 dBFS）は 0.45〜0.77 に詰まっている。

**期待する水準（見積り、実測なし）.** iPhone 内蔵マイクの計測モードは 94 dB SPL がおよそ −30 dBFS 前後（機種で ±6 dB 程度）という前提で、静かな部屋は床（−72）より下で 0、居間の音量の音楽は全体で −60〜−44 dBFS、低域・中域はその数 dB 下、2 kHz より上の高域は中域より 8〜15 dB 下と見た。この前提を `src/audio/earLevel.ts` の先頭に書き、実機の値は 4. の開発用表示で読む。

1. **写像を範囲の引き伸ばしに**（`discipline.ts` の `vizReading`、新規 `src/audio/earLevel.ts`）
   - 旧: 帯域値 × 2.56 を 1 で切る。2.56 × 値 = 1 は値 0.39 で、−62.8 dBFS。無音判定から約 9 dB で振り切れ、普通の音量では天井に張り付く。
   - 新: 帯域値を dBFS に戻し（`earLevelDb`）、`VIZ_FLOOR_DB` −68 を基線、−68 + `VIZ_SPAN_DB` 30 = −38 dBFS を最大の到達として dB に線形。1 dB で行程の 1/30（罫で約 1.1px）。
   - 数値の根拠: 床 −68 は無音判定の 4 dB 上で、無音に近い部屋の雑音では罫が立たない。上端 −38 は大きめの音量の帯域の水準で、居間の音量（帯域 −62〜−47）は行程の 20〜70% を動く。低域のキックの +8 dB は行程の約 27%。強さは、帯域 −50 dBFS での 1 dB あたりの振れが旧メーター（値そのまま）の約 2.4 倍で、モックの 1.15 / 0.45 ≈ 2.6 倍の狙いに近い。
   - 係数の意味: `vizGainScale` は `係数 / VIZ_GAIN`（1.15 で 1）にし、他の係数は床からの dB の傾きを比例で変える。`VIZ_GAIN_REFERENCE`（0.45）は旧写像の再現にしか使っていなかったので外した。
   - 適用範囲: `meterTarget` が `vizReading` を通すので、時計の `bars`、銘板の曲のパターン、歌詞カードの `bars-bold`、同期歌詞の舞台の足元型のすべてに同じ写像が効く。`bars-bold` のキックの灯り（低域の到達 0.5 で全灯）も新しい尺度で読む（行程の半分 = 帯域 −53 dBFS）。
   - 輝度規律: 最大の到達・本数・不透明度は変えていないので、各レンダラの最悪値（`budget`）も変わらず、上限（常時 +3/255、閃光 +2/255・10%）はそのまま守られる。
2. **選択規則の閾値を dBFS で再校正**（`selectPattern.ts`）
   - エネルギー: 旧 0.05 / 0.12（約 −71.9 / −71.1 dBFS、音があればほぼ「高い」）→ 新 `ENERGY_LOW_DB` −58 未満が低い、`ENERGY_HIGH_DB` −46 以上が高い。控えめな音量・静かな曲が低い、居間の音量が中、鳴らし込んだ音量が高い、に当たる。
   - 帯域バランス: 旧は 0〜1 の値の比（低域 45%・高域 38%）で、平方根で 1/3 前後に寄るため ripple にほぼ届かず stipple もまれだった（例: 低域 −46・中域 −51・高域 −63 dBFS は低域が 5 dB 強いのに比は 0.40 で「均等」）。新は中域との dB の差で、`LOW_LEADS_DB` 低域 − 中域 ≥ +3 dB で低域優勢、`HIGH_LEADS_DB` 高域 − 中域 ≥ −7 dB で高域優勢（高域はふつう中域より 8〜15 dB 低いので、明るい音作りのときだけ当たる）。
   - テンポ（130 / 90）と拍の安定度（信頼度 0.55 / 0.3、ばらつき 0.03 / 0.08）は尺度の問題が無いので据え置き。
   - 到達可能性: `selectPattern.test.ts` に、現実的な範囲の格子（テンポ 80/110/140、エネルギー −62/−52/−42 dBFS、均等・低域寄り・明るいの 3 つの帯域、安定・中・不安定）で、§9.1 の表の 6 行がどれも最初に当たる行になり、8 つのパターンがどれも何かの種で選ばれ、各段（エネルギー・バランス・安定度・テンポ）の全部の値に届くことを確かめるテストを足した。
3. **保存に規則の版番号**（`selectPattern.ts` の `PATTERN_RULES_VERSION`、`patternStore.ts`）
   - ファイルは `{ "version": 2, "patterns": { trackId: キー } }`。15a は版 1 とみなし（版の無いファイルも同じ）、今の版と違うファイルは「覚えていない」として読み、その曲は観測し直す。次に選んだときに今の版で書き直すので、古い規則のキーは残らない。特徴量の値は従来どおり保存しない。
   - 版番号は、曲のパターンが変わりうる規則の変更（閾値・段・表）のたびに上げる（定数の説明に書いた）。
   - 設計書 §9.4 決定 4 の文言を版番号つきに改め、改訂日（2026-11-23）と根拠（シボ評定・佐事の 2026-11-22 承認）を §9.4 に残した。§9.1 の保存の文と改定履歴も更新した。
4. **観測の要約の開発用表示**（新規 `src/visualizer/patternReading.ts`、`useStageSource.ts`、`SettingsSheet.tsx`、`MusicageApp.tsx`）
   - 設定シートの一番下に「開発用：音の見え方の選択」を足した。1 行目がキー・規則の版・出どころ（観測 / 記憶から）、続けてテンポ（中央値・ばらつき・拍のある割合）、エネルギー（値と dBFS）、帯域（低・中・高の dBFS と中域との差）、拍の安定度を、それぞれ段の判定つきで出す。曲が決まる前は待ちの 1 行だけ。
   - 舞台には何も足していない。TestFlight は `__DEV__` が偽なので、フィクスチャの列（開発ビルドだけ）ではなく設定シートに置いた。製品として要らなくなったらフェーズ 4 で外すか `__DEV__` に閉じる。
   - 要約は観測器が持つ値（`observer.summary()`）をセッション内の state に置くだけで、ファイルには書かない。保存済みのキーで決まった曲（再起動後など）は観測値が無いので「記憶から」と出る。
   - フィクスチャの選択も要約ごとセッション内で覚える（端末には保存しない点は従来どおり）。

**既存の振る舞い.** 切替は 1 回だけ、再認識・再起動で同じパターン、別の曲で `bars` に戻る、無音では決めない、のテストは期待を変えていない（保存内容の比較だけ版番号つきに更新）。

**テストの書き換え（仕様変更による）.**
- `discipline.test.ts`: 「0.45 で旧写像そのまま」「既定で 2.56 倍」を、dBFS の窓（−68 で 0、−53 で 0.5、−38 で 1）、無音判定と床のすぐ上は基線、普通の音楽が天井に張り付かない（15a の写像が −62.8 dBFS で振り切れていたことも確認）、−50 dBFS での傾きが旧メーターの 2.2〜2.7 倍、係数で傾きが比例すること、に替えた。
- `bandMeter.test.ts`: `meterTarget` の期待を新しい写像に合わせた。
- `selectPattern.test.ts`: 合成の要約・フレームを dBFS で書く形にし（`earLevelFromDb`）、閾値の境目と 15a の指摘の再現（0.12 は低い、低域が 5 dB 強い曲が「低域優勢」）、到達可能性を足した。
- `patternStore.test.ts`: ファイルの形に版番号を足し、版違い・版なしのファイルが空として読まれること、15a のファイルの曲を観測し直して今の版で書き直すことを足した。
- `useStageSource.test.tsx`: 保存内容の比較に版番号を足し、開発用表示の値（観測中は null、決まったら要約・キー・版、再起動後は要約なし）を確かめるテストを足した。
- `SettingsSheet.test.tsx`: 表示の有無と行の中身のテストを足した。

**変更ファイル（事後修正）.**
- 新規 `src/audio/earLevel.ts`、`src/visualizer/patternReading.ts`
- `src/audio/meterFeatureProcessor.ts`（床・天井を `earLevel.ts` から）、`src/visualizer/discipline.ts`、`src/visualizer/selectPattern.ts`、`src/visualizer/patternStore.ts`、`src/typesetting/bandMeter.ts`（説明のみ）、`src/app/useStageSource.ts`、`src/app/MusicageApp.tsx`、`src/components/SettingsSheet.tsx`
- テスト: `src/visualizer/__tests__/discipline.test.ts`、`selectPattern.test.ts`、`patternStore.test.ts`、`src/typesetting/__tests__/bandMeter.test.ts`、`src/app/__tests__/useStageSource.test.tsx`、`src/components/__tests__/SettingsSheet.test.tsx`
- `docs/superpowers/specs/2026-10-18-lyric-typography-object-design.md`（改定履歴、§9.1 の写像・量子化の尺度・保存、§9.4 決定 4 の改訂）、この節

**実機で確認すること（事後修正）.**
- 設定シートの開発用表示で、普段の音量の曲のエネルギーと帯域の dBFS が見積り（全体 −60〜−44、高域が中域より 8〜15 dB 下）に入っているか。外れていれば、耳の尺度（床 −72・天井 −12）は変えずに、`VIZ_FLOOR_DB` / `VIZ_SPAN_DB` と `ENERGY_*_DB` を実測に合わせてずらす（規則を変えたら `PATTERN_RULES_VERSION` を上げる）。
- 時計・銘板・歌詞カードのメーターが、普段の音量で行程の中ほどを動き、キックで目に見えて跳ね、大きな音でも天井に張り付きっぱなしにならない。静かな部屋で基線に伏せる。
- 高域の帯域が中域より大きく低い曲では、メーターの右端があまり動かない可能性がある（写像は全帯域共通にしたため）。気になるなら帯域ごとの補正を別に検討する。
- 違う性格の曲（速く大きい・低音の強い・明るい・リズムの緩い・遅く静か）で、表の別の行に分かれる。

**未検証**: エージェントのシェルはブロックされているので、`npm test -- --watchman=false` と `npm run typecheck` は実行していない（呼び出し側で実行して結果をここに残す）。数値の根拠のうちマイクの水準は見積りで、実機で測っていない。

## 自動追従・一時的な操作層・途中からの同期（2026-12-02、ブランチ `feat/auto-follow-sync`、63e4e68 の上、佐事の指示）

仕様は設計書 §10（今回新設）。§1「曲の切り替わり」と §7 の操作列の記述は §10 が上書きする。

### 実施内容

1. **曲が替わったら自動で追従する（§10.1）**
   - `src/recognition/songShift.ts`（新規、純関数）: 耳の特徴量（低域 − 中域、高域 − 中域、全体の音量の dB）が、曲のこれまでの平均から持続的にずれたかを見る。無音は数えない。
   - `src/recognition/songFollow.ts`（新規、純関数）: いつ ShazamKit に聞き直すかを決める。従来の確かな合図（`autoRecognition.ts`、無変更）を中で使い、推測の合図（短い切れ目、歌詞の後の切れ目、音の変化、歌詞の後も続く音）を足した。推測は確定から 20 秒は出さず、30 秒から倍々で 8 分まで間隔を空ける。
   - `src/sync/lineScheduler.ts`: `isPastLastLine`（最終行の開始から 8 秒）。
   - `src/app/useStageSource.ts`: `afterLyrics` と `shiftCount` を返す。`src/app/MusicageApp.tsx`: 従来のトリガーを追従器に差し替え。
   - 舞台は判定では替わらない。照合中・歌詞の取得中も `useEarRecognition` が前の結果を持ち続け、別の `trackId` の結果が確定したときにだけ替わる（この部分は従来のままで、変更していない）。
2. **操作は舞台をタップしたときだけ出す。マイク停止ボタンは削除（§10.2）**
   - `src/app/useTransientControls.ts`（新規）: 隠れている → タップで出る → 最後に触ってから 5 秒で薄れて消える。設定シートが開いている間は消えない。
   - `ListeningControls`: 聴いている間は何も描かない。耳が動いていないときだけ、理由の 1 行と復帰のボタンを出す。
   - `Ear` の `stop` を無くした（`useNativeEar` / `useEar`）。バックグラウンド・エラー・割り込み・アンマウントでの内部停止は残した。Expo Go 用の `useMicrophoneAnalysis` 自身の `stop` も残っている（アプリからは見えない）。
3. **曲の途中からの同期（§10.3）**
   - 確かめた結果、耳モジュールはフェーズ 2 から `predictedCurrentMatchOffset`（照合に使った音の現在位置）を、その瞬間の単調時計と対にして JS に送っていた。JS は「照合位置 +（今 − 照合した時刻）」で位置を進めるので、照合後の経過（歌詞の取得時間など）は織り込み済み。**Swift は変更していない。**
   - 足したのは、途中開始と取り直しの位置計算のテスト（`lyricClock` / `lineScheduler`）と、「再同期」（同期歌詞の曲があるとき、操作層の主ボタンの名前が「再同期」になる。することは同じ照合で、同じ曲なら同期時計を取り直す）。

### 判断

- 音の変化は「曲が替わった」とは扱わず、聞き直す理由にだけ使う（同じ曲の中の展開でも起きるため）。
- 「再同期」は別のボタンを足さず、主ボタンの名前にした（同じ働きのボタンを 2 つ並べない）。
- ワードマークと右上の状態は常駐のまま。足元の操作列の帯も空けたまま（組版の寸法を変えていない）。どちらも §10.4 で所有者の判断待ち。
- 新しい曲の確定は照合 1 回。推測の聞き直しの失敗は、手動の失敗と同じ 1 行が操作層に残る（§10.1 の限界に記載）。

### 限界（できないこと）

- 無音を挟まず音の性格も似た曲へ替わると、歌詞の後の合図まで気づかない。同期歌詞の無い曲では切れ目と音の変化だけが頼り。
- 再生速度が原曲と違うと位置は少しずつずれる。`frequencySkew` は読んでおらず、補正していない。ずれたら「再同期」か、推測の聞き直しで取り直す。
- `predictedCurrentMatchOffset` が有限でないときだけ `matchOffset` に落ち、その場合は照合に使った音の長さの分だけ遅れる。実機で起きるかは未確認。
- 閾値（切れ目 0.5〜4 秒、変化 6 dB / 12 dB・6 秒、間隔 30 秒〜8 分）はどれも実測していない見積り。

### 既存テストの更新と理由

| ファイル | 変更 | 理由 |
| --- | --- | --- |
| `src/app/MusicageApp.test.tsx` | 操作列に触るテストを、舞台をタップして出してから操作する形に。「タップで隠す・戻す」のテストを §10.2 の describe（6 件）に置き換え。「マイクの操作がある」を「停止が無い」に | 起動直後から操作列が見える前提が §10.2 で変わった |
| `src/components/__tests__/ListeningControls.test.tsx` | 「聴いている間は停止ボタン」を「聴いている間・要求中は何も描かない」に | 停止ボタンの削除 |
| `src/audio/__tests__/useNativeEar.test.tsx` | `stop` のテストを「`stop` が無い」に。「手で止めた耳は前面に戻っても再開しない」を「聴いていなかった耳は再開しない」に | `Ear.stop` の削除 |
| `src/components/__tests__/SettingsSheet.test.tsx` | 自動読み取りの説明文 | 文言を「曲が替わったときや、無音のあとに音が戻ったとき」に変えた |

`RecognitionControls` / `useStageSource` / `lineScheduler` / `lyricClock` のテストは追加だけ。`autoRecognition.test.ts` は無変更。テストの歌詞・曲名はすべて架空。

### 変更ファイル

- 新規: `src/recognition/songFollow.ts`、`src/recognition/songShift.ts`、`src/app/useTransientControls.ts`、`src/recognition/__tests__/songFollow.test.ts`、`src/recognition/__tests__/songShift.test.ts`、`src/app/__tests__/useTransientControls.test.tsx`
- 変更: `src/app/MusicageApp.tsx`、`src/app/useStageSource.ts`、`src/audio/useEar.ts`、`src/audio/useNativeEar.ts`、`src/components/ListeningControls.tsx`、`src/components/RecognitionControls.tsx`、`src/components/SettingsSheet.tsx`、`src/sync/lineScheduler.ts`、`src/typesetting/layout.ts`（コメントのみ）、上の表のテスト 4 本、`src/components/__tests__/RecognitionControls.test.tsx`、`src/app/__tests__/useStageSource.test.tsx`、`src/sync/__tests__/lineScheduler.test.ts`、`src/sync/__tests__/lyricClock.test.ts`、`README.md`、設計書（§10、改定履歴、§1・§7 の注記）、この節
- `docs/15b-design-fable.md` は今回の作業の物ではない（未追跡のまま触っていない。ステージしない）。

### 実機で確認すること

- アルバムを続けてかけ、曲が替わってから新しい曲の歌詞に替わるまでの時間。替わるまで前の曲の表示が崩れないこと。
- 1 曲を通して、推測の聞き直しが何回起きるか（右上が `MATCHING` になる回数）。静かな曲・休符の多い曲で増えすぎないか。聞き直しで行が目に見えて跳ばないか。
- 針を上げて無音 4 秒で時計に戻り、次の曲で読み取り直す従来の挙動が変わっていないこと。
- 起動直後に操作列が出ていないこと。タップで出て約 5 秒で消える、出ている間のタップですぐ消える、設定シートを開いている間は消えない。
- マイクを拒否した状態で、タップした操作層に理由と「マイクをもう一度試す」が出ること。通話の割り込みの後も同じ。
- 曲の途中（1 分以上進んだ所）で読み取り、最初に出る行がそのとき歌われている行であること。±0.5 秒に収まるか。
- 「再同期」を押して、同じ曲のまま行が合わせ直され、ドロップが再発火しないこと。
- 推測の聞き直しが失敗した後、操作層に失敗の 1 行が残っているのが気になるか。

**未検証**: エージェントのシェルはブロックされているので、`npm test -- --watchman=false` と `npm run typecheck` は実行していない。Swift は変更していないので、JS だけの変更として既存の Development Build に `npm start` で載る見込み（未確認）。

## ビルド 15b 第1段: 土台・`wave`・`ripple`・`landscape` の骨組み・切り抜き（2026-12-04、ブランチ `feat/15b-patterns`、ca88797 の上）

設計書 §9.4 決定 5・6 と §9.5 の 1〜4 を実装した。実装の細部は未追跡の `docs/15b-design-fable.md`（設計案）の推奨案に沿っている。5（実機での fps と見た目の確認）はまだ。

### 実施内容

1. **土台（§9.5 の 1、決定 5）**
   - `StageVisualizer` の key を舞台の種類（`viz-clock` / `viz-synced` …）から曲（`viz-song:アーティスト/曲名`、曲が無ければ `viz-none`）に替えた。曲が替わらない限り同じ部品が生き続ける。
   - パターンの状態（波の履歴、輪の表、景色の進み・速度）は `src/visualizer/patternState.ts` の `usePatternState` が `StageVisualizer` の中で持ち、描画部品に `state` として渡す。描画部品が作り直されても状態は続く。
   - 舞台の種類 `interlude`（同期歌詞の曲の間奏・空行・最初の行の前）を足した。背面型の曲は版面に背面型を残し、時計を出さない。足元型の曲（とパターンが決まる前の `bars`）は時計を出し、足元は曲のパターンのまま。
   - `useStageSource` が、空の行が「曲が続いている」中か（最終行の 15 秒後でも、無音 4 秒でもない）を `interlude` として舞台に渡す。無音 4 秒・最終行の 15 秒後は従来どおり時計と `bars`。
   - クロスフェードは「同じ舞台の上で曲のパターンが決まったとき」だけにした。舞台の種類が替わるときは即時に入れ替える（15a の規則と同じ見え方）。
2. **`wave`（足元型）**: 帯域の合成（低 0.5・中 0.3・高 0.2）の包絡 1 本と残像 2 本。64 標本・48ms ごと（約 3.1 秒）。標本間の差は 12px まで。無音では基線に伏せて止まる。
3. **`ripple`（背面型）**: キック（拍エンジンのオンセット + 低域の読み 0.25 以上 + 不応期 180ms）ごとに、灯の中心（同期歌詞の舞台では主役の行の中心）から輪が生まれ、1.6 秒で消える。同時 4 本、5 本目は最も古い輪の枠を使う。速さは生まれたときのエネルギーで 60〜140px/s に決めて固定。生まれたての輪に accent の閃光（360ms まで）。無音では生まず、生きている輪は最後まで広がって消える。減速表示では灯に静止した輪 2 本（0.2）。
4. **`landscape` の骨組み（速度だけ）**: 地平線、消失点からの放射線 9 本（静止）、地平で生まれて手前へ流れる等高線 7 本（透視で間隔が開く）。速度はエネルギーに追従（τ300ms、通過 3 秒〜0.7 秒）、キックで +60%（400ms で減衰）、音がある間は最低速度を割らない、無音で約 1.5 秒で止まる。稜線と岩影はまだ描かない（稜線の横の流れの比 1 : 2.5 : 6 は関数だけ用意した）。
5. **切り抜き（決定 6）**: `src/visualizer/cutout.ts` と `LineCutout.tsx`。既定は E3 + M3（オフスクリーン 1 枚の上に、ぼかした角丸矩形を `dstOut` で描いて抜く。去る行の穴は退場と一緒に中心へ閉じ、来る行の穴は登場と一緒に開く）。`cutout.ts` の定数 `LINE_CUTOUT_EDGE` を `'hard'` にすると E2 + M1（反転した角丸のクリップ、レイヤーなし、穴は即時に移る）。ぼかしは切り抜きの外側 12px（`CUTOUT_FEATHER_PX`）で、内側（行の外接矩形 + 16px）は 98% 以上抜ける。

### 判断

- 毎フレーム共有値に書くのは数値だけ。配列を書くのは、波の標本を送るとき（48ms ごと）と輪が生まれるときだけ。輪・等高線・穴は `Circle` / `Rect` / `RoundedRect` の数値の props で描く。例外は `wave` の横すべりと伏せる動きの `transform`（要素 2 つの配列を、動いている間だけ毎フレーム導出する）。無音で落ち着いた後は何も書かない。
- 切り抜きのレイヤーは `layer` に要素ではなく真偽値を渡す。要素を渡すと Skia が別の節点で包み、レイヤーの付け外しでパターンが作り直されるため。
- 無音の `ripple` は、新しい輪を生まず、生きている輪を寿命まで進める（設計案の未決 2 の推奨）。減速表示の `ripple` は静止した輪 2 本（未決 3 の推奨）。
- 間奏の背面型は同期歌詞の舞台と同じ 0.6 倍のまま（空行のたびに明るさが跳ばないように）。
- 景色が止まったと見なす速度は 0.03 通過/秒（33 秒で 1 通過）。0.01 では最高速から 1.5 秒で止まらなかった。

### 既存テストの更新と理由

| ファイル | 変更 | 理由 |
| --- | --- | --- |
| `src/visualizer/__tests__/patterns.test.ts` | 「bars と bars-bold 以外は bars に落ちる」を、`wave` / `ripple` / `landscape` も描ける形に。落ちる確認は `stipple` / `curtain` / `ring` で残した。`interlude` の節を追加 | 3 つのレンダラを登録した |
| `src/typesetting/__tests__/LyricStage.test.tsx` | `afterEach` の `delete renderers.ripple` を、本物の `ripple` を戻す形に。決定 5・6 と曲ごとの key のテストを追加 | 15a のままだと本物の `ripple` を消してしまう |
| `src/app/MusicageApp.test.tsx` | フィクスチャの最初の行の前は `interlude: true`、行の上と最終行の 15 秒後は `false` を確かめる行を追加 | `interlude` の追加 |

### 変更ファイル

- 新規: `src/visualizer/follow.ts`、`src/visualizer/patternState.ts`、`src/visualizer/cutout.ts`、`src/visualizer/LineCutout.tsx`、`src/visualizer/patterns/wave.ts`、`WavePattern.tsx`、`ripple.ts`、`RipplePattern.tsx`、`landscape.ts`、`LandscapePattern.tsx`、テスト `src/visualizer/__tests__/follow.test.ts`、`cutout.test.ts`、`src/visualizer/patterns/__tests__/wave.test.ts`、`ripple.test.ts`、`landscape.test.ts`、`PatternRenderers.test.tsx`
- 変更: `src/visualizer/registry.tsx`、`StageVisualizer.tsx`、`patterns.ts`、`src/typesetting/LyricStage.tsx`、`src/app/useStageSource.ts`、上の表のテスト 3 本、この節

### 実機で確認すること（15b 第1段）

- **fps**（55 以上か）: `landscape` と `ripple` を同期歌詞の舞台で、切り抜き E3（既定）のとき。割れたら `LINE_CUTOUT_EDGE` を `'hard'` にして同じ曲で測り直す。10 分の発熱も見る。パターンを強制する手段はまだ無いので、当たる曲を探す必要がある（設計案の未決 1）。
- `landscape`: 「前へ駆け抜けている」と感じるか。静かな曲（3 秒で 1 通過）が遅すぎないか、キックの加速が分かるか。
- `ripple`: 輪が行の周りからにじむように出てくるか。閃光が点滅に見えないか。
- 切り抜き: ぼかしの幅 12px が足りるか。行替わりで穴が閉じて開く動きが目障りでないか。
- `wave`: 下に寄った行・前後行と重ならないか（15a からの持ち越し）。横すべりがなめらかか。
- 間奏・空行: 背面型が残り時計が出ないこと、足元型では時計が出て足元が曲のパターンのままであること。無音 4 秒で時計と `bars` に戻ること。
- Skia にプレーンなオブジェクトで渡した矩形（`clip` に `{ x, y, width, height }`、反転クリップに `{ rect, rx, ry }`）が実機で効くか。jest のモックでは描画は確かめられない。

**未検証**: `npm test -- --watchman=false` と `npm run typecheck` は実行していない（呼び出し側が実行する）。Swift と依存の変更は無い。

## 銘板の強化（2026-12-05、ブランチ `feat/nameplate-boost`）

所有者の実機所見「帯メーターがすごい薄いし、ワンパターンで面白くない」への対応。仕様は設計書 §9.6（新設）。

### 分かったこと

- 銘板は 15a の時点で曲のパターンを出す作りになっていた（`planStageVisualizer('nameplate', …)`）。「ワンパターン」に見える原因は選択の仕組みが掛かっていないことではなく、(a) どの舞台でも同じ薄い見た目で描くこと、(b) `stipple`・`curtain`・`ring` にレンダラが無く `bars` に落ちること（選択規則の表 6 行のうち 4 行がこの 3 つのどれかを候補に持つ）だった。

### やったこと

1. **描く強さの段 `VisualizerPresence`（`standard` / `plate`）** を `discipline.ts` に足した。`planStageVisualizer` が銘板のときだけ `plate` を返し、`StageVisualizer` がレンダラに渡す。変わるのは見た目だけで、パターンの状態・追従は同じ。
2. **銘板の見た目**: 足元の帯 36 → 56px（`PLATE_METER_MAX_HEIGHT`）。`bars` は罫 4px・0.85、`bars-bold` は罫 2px のまま刻み 3px・0.85、`wave` は線 3 / 2 / 2px・0.85 / 0.4 / 0.22、`ripple` は輪 2px・0.6、`landscape` は線 2px・等高線 0.14〜0.6。各パターンに `…Look(presence)` を置き、純関数は省略時に従来の値になる引数を足した。
3. **銘板の上限**: 不透明度 足元型 0.85・背面型 0.6、常時の寄与 +6/255（`PLATE_STEADY_LIGHT_MAX_255`）。拍の閃光の上限（+2/255、10%）は共通のまま。レジストリの各レンダラに `plateBudget` を足し、テストで 375 × 667 と 390 × 844 の両方について判定する。
4. **代役 `NAMEPLATE_STAND_IN`**: 銘板に限り、レンダラの無い `ring` → `ripple`、`curtain` → `wave`、`stipple` → `bars-bold`。保存するキーと選択規則の版番号は変えない。
5. **銘板の組版**: `composeNameplate` のメーターの高さを `PLATE_METER_MAX_HEIGHT` にした。曲名の領域が 20px 低くなる。

### 判断

- 帯の高さは 64px ではなく 56px にした。64px だと、390 × 844 で縦組みの曲名が s のとき 1 列 17 字から 16 字に減り、長い曲名の収まり（既存テストの 34 字・33 字＋「…」）が変わるため。56px なら変わらない（領域の高さ約 398px、17 字で 397.8px）。
- `bars-bold` の罫は太くしなかった。48 本を 4px にすると 375 × 667 で常時 +9.3/255 になり、銘板の上限も超える。
- `VIZ_GAIN` は変えていない。振れ幅は帯の高さ（行程 33 → 53px）で広げた。
- 代役は銘板だけ。同期歌詞の舞台・間奏は従来どおり `bars` に落とす。

### 既存テストの更新と理由

| ファイル | 変更 | 理由 |
| --- | --- | --- |
| `src/typesetting/__tests__/nameplate.test.ts` | メーターの高さの期待値を `PLATE_METER_MAX_HEIGHT` に。帯が高くなっても曲名が欠けず xl のままであることのテストを追加 | 銘板の帯を 56px にした |
| `src/typesetting/__tests__/LyricStage.test.tsx` | 銘板のメーターの期待値を「2px・0.7」から「4px・0.85」に。「レンダラの無いパターンは `bars`」を「代役（`curtain` → `wave`）」に。`plate` / `standard` の出し分けのテストを追加 | §9.6 |
| `src/visualizer/__tests__/patterns.test.ts` | 銘板の `curtain` の期待値を `bars` から `wave` に。§9.6 の節を追加 | 代役 |
| `src/visualizer/patterns/__tests__/PatternRenderers.test.tsx` | `plate` のときの `wave` / `ripple` / `landscape` の描画のテストを追加 | §9.6 |

### 変更ファイル

- 新規: `src/visualizer/__tests__/platePresence.test.ts`
- 変更: `src/visualizer/discipline.ts`、`patterns.ts`、`registry.tsx`、`StageVisualizer.tsx`、`src/visualizer/patterns/wave.ts`、`WavePattern.tsx`、`ripple.ts`、`RipplePattern.tsx`、`landscape.ts`、`LandscapePattern.tsx`、`src/typesetting/bandMeter.ts`、`BandMeter.tsx`、`nameplate.ts`、上の表のテスト 4 本、設計書（改定履歴、§7、§9.1、§9.4、§9.6）、この節

### 実機で確認すること（銘板の強化）

- 銘板の罫バーが「薄い」と感じなくなったか。逆にうるさくないか（とくに `bars-bold` と `landscape`）。
- 背面型（`ripple`・`landscape`）が曲名の後ろを通るとき、曲名が読みにくくならないか。
- 曲によって銘板の見え方が変わるか。設定画面の開発用表示でキーを見て、`ring` の曲が波紋、`curtain` の曲が波形、`stipple` の曲が罫バー強化版になっているか。
- パターンが決まる前の `bars` から曲のパターンへのクロスフェード（1.2 秒）が、太くなった罫でも目障りでないか。
- 銘板 ⇄ 時計（無音 4 秒）の切り替わりで、罫の太さと高さが変わるのが気にならないか。
- 長い曲名・短い曲名の位置（曲名の領域が 20px 低くなった）。
- fps（55 以上か）: 銘板で `landscape`、`ripple`。

**未検証**: `npm test -- --watchman=false` と `npm run typecheck` は実行していない（この環境ではシェルの実行が承認待ちで止まる。呼び出し側が実行する）。Swift と依存の変更は無い。

## ビルド 15b 第2段: `bars-bold` の仕上げ・`ring`・`landscape` の稜線と岩影・立涌（2026-12-05、ブランチ `feat/15b-stage2`、b537212 の上）

設計書 §9.5 の 6（残り）。設計書は §9.1・§9.4・§9.5・§9.6 を「2026-12-05 第2段 改定」として直した。

### 実施内容

1. **`bars-bold` の仕上げ**（`src/typesetting/bandMeter.ts`、`BandMeter.tsx`）: 刻みを 300ms 保持してから落とす（`meterPeaksFrame`。刻みの表は「刻み 48 個 + 保持時間 48 個」）。刻みを罫より左右 1px 広い笠にした（`meterPeakWidth` / `meterPeakX`）。見分けの根拠は `meterPeakClearance` が数値で出す（9 dB の下がりで、保持なしは最大約 0.6px、保持ありは最大約 9px・3px 以上が約 380ms）。
2. **`ring`**（`src/visualizer/patterns/ring.ts`、`RingPattern.tsx`）: 版面の短辺の 0.34 倍の半径の円周に 64 本。下が低域、上が高域、左右対称。罫は外へ伸びる（3px〜短辺の 0.13 倍）。拍で半径が 2% まで呼吸する（拍の信頼度 0.5 未満は比例して弱める）。閃光なし。`Points` 1 つ。
3. **`landscape` の稜線と岩影**（`landscape.ts`、`LandscapePattern.tsx`）: 稜線 3 層（視差 1 : 2.5 : 6、隠線は幾何）、岩影の枠 3 つ（進みに縛る）。景色全体を版面でクリップする。`Points` が 6 つ増えた（稜線 3、岩 3）。
4. **立涌 `tatewaku`**（`tatewaku.ts`、`TatewakuPattern.tsx`）: `curtain` の代わり。波打つ縦線 6 本、0.45。キー `curtain` を `tatewaku` に置き換え、選択規則の版番号を 3 にした。`Points` 6 つ。
5. **状態と登録**: `patternState.ts` に `ring` と `tatewaku` の状態（すべてプリミティブ）、`registry.tsx` に 2 項目。銘板の代役は `stipple` → `bars-bold` だけになった。

### 判断

- **検討書を読めなかった.** `~/workspace/projects/musicage-review/effects-study.md` は、この実行環境では読み取りが許可されず開けなかった。15b に関する結論は、依頼文と設計書（§9.1、§9.4、§9.5）に書かれている範囲で従った。立涌の形（検討書 §6）は参照できていないので、本数・波の高さ・振れ幅・音との対応は実装者の初期値。検討書と違う所があれば直す。
- **立涌を 6 本にした理由.** 版面の高さいっぱいの線は総延長が長い。0.45 で描いて +3/255 に収まるのは 6 本まで（7 本だと 375 × 667 で約 3.3/255）。銘板は 2px・0.45（0.6 だと約 7.5/255 で銘板の上限を超える）。
- **立涌の無音の姿.** まっすぐな罫には戻さず、狭い文様（列の幅の 0.1 倍の振れ）で止める。文様であることが立涌の中身なので。
- **`landscape` の最悪値の数え方を改めた.** 等高線を「7 本とも全幅・最大の不透明度」と数える前のやり方のままだと、稜線と岩影を足した銘板の値が +6/255 を超える。等高線は奥行きに等間隔なので、地平から k 本目は k/7 より手前に来ない。この作りに沿って上限を出すようにした（岩影も同じ）。申告が実際に描く量を下回らないことは、進みを細かく動かして比べるテストで確かめる。
- **岩影はどれも左右の辺から出ていく.** 下端まで来て消える岩が無いように、行き先を版面の辺の外に置いた。岩が辺をまたぐ間は、クリップで欠けながら出ていく。
- **「キックで岩を 1 つ」は入れていない**（設計書は「出てよい」）。出る頻度は速度に比例している。
- **`ring`・`tatewaku`・`landscape` の継ぎ目.** `Points` は線分を 1 本ずつ描くので、半透明の線に丸い端を使うと継ぎ目が濃くなる。立涌と稜線は端を丸めていない。岩影だけ角があるので丸めた。実機で見る。
- **`bars-bold` の保持時間 300ms、笠の張り出し 1px** は初期値。

### 既存テストの更新と理由

| ファイル | 変更 | 理由 |
| --- | --- | --- |
| `src/visualizer/__tests__/patterns.test.ts` | キーの一覧の `curtain` を `tatewaku` に。「描けないのは `stipple`・`curtain`・`ring`」を「`stipple` だけ」に。代役の表を `stipple` → `bars-bold` だけに。銘板で見える種類を 5 から 7 に。同期歌詞の舞台の `ring` の期待値を `bars` から `ring` に | `ring` と `tatewaku` にレンダラができ、`curtain` を外した |
| `src/visualizer/__tests__/selectPattern.test.ts` | 表の `curtain` を `tatewaku` に。`curtain` がどの行にも無いことのテストを追加 | 選択規則の表の置き換え |
| `src/visualizer/__tests__/patternStore.test.ts` | 版番号の期待値を 2 から 3 に。例に使っていた `curtain` を `tatewaku` に。保存されていた `curtain` が読み込みで捨てられるテストを追加 | 規則の版を上げた。`curtain` はキーでなくなった |
| `src/visualizer/__tests__/discipline.test.ts` | 登録数の下限を 2 から 7 に。閃光を持つのが `bars-bold` と `ripple` だけであることのテストを追加 | 登録が増えた |
| `src/typesetting/__tests__/LyricStage.test.tsx` | 銘板の代役のテストを `curtain` → `wave` から `stipple` → `bars-bold` に。`ring` が `ripple` で描かれる期待を外し、`tatewaku` と `ring` が自分のレンダラで描かれるテストを追加 | 代役が `stipple` だけになった |
| `src/visualizer/patterns/__tests__/landscape.test.ts` | 稜線・岩影・最悪値のテストを追加（既存のテストは変えていない） | 第2段 |
| `src/visualizer/patterns/__tests__/PatternRenderers.test.tsx` | `ring`・`tatewaku`、`landscape` の稜線・岩影・クリップのテストを追加 | 第2段 |
| `src/typesetting/__tests__/bandMeter.test.ts` | 刻みの保持・笠・見分けの数値のテストを追加（既存のテストは変えていない） | 第2段 |

### 変更ファイル

- 新規: `src/visualizer/patterns/ring.ts`、`RingPattern.tsx`、`tatewaku.ts`、`TatewakuPattern.tsx`、`src/visualizer/patterns/__tests__/ring.test.ts`、`tatewaku.test.ts`
- 変更: `src/typesetting/bandMeter.ts`、`BandMeter.tsx`、`src/visualizer/patterns.ts`、`selectPattern.ts`、`patternState.ts`、`registry.tsx`、`src/visualizer/patterns/landscape.ts`、`LandscapePattern.tsx`、上の表のテスト 8 本、設計書（改定履歴、§9.1、§9.4、§9.5、§9.6）、この節

### 実機で確認すること（15b 第2段）

- `bars-bold` と `bars` が見分けられるか（刻みが罫から離れて留まるのが見えるか、笠が読めるか）。保持 300ms が長すぎ・短すぎないか。
- `ring`: 同期歌詞の舞台（0.6 倍、切り抜きあり）で見えるか。行が輪の内側に収まるときと、輪を横切るときの見え方。呼吸 2% が分かるか。
- `tatewaku`: 6 本・0.45（同期歌詞の舞台で 0.27）で見えるか。文様として立涌に見えるか（間隔が広すぎないか）。流れる速さ（毎秒 0.06〜0.3 波）と、線の継ぎ目。無音で狭い文様に落ち着く動きが自然か。
- `landscape`: 稜線が横に流れるのが「前へ進む」の邪魔をしないか。岩影が版面の辺で欠けながら出ていくのが気にならないか。岩が寂しくないか（キックで足すかの判断）。fps と 10 分の発熱（`Points` が 6 つ増えた）。
- 銘板で 7 種類が出るか（設定画面の開発用表示でキーを見る）。規則の版が 3 になり、覚えていた曲が観測し直しになること。
- fps（55 以上か）: 同期歌詞の舞台で `ring`・`tatewaku`・`landscape`（切り抜き E3 のまま）。

**未検証**: `npm test -- --watchman=false` と `npm run typecheck` は実行していない（この環境ではシェルの実行が承認待ちで止まる。呼び出し側が実行する）。追加したテストの期待値は手計算で確かめたが、実行はしていない。Swift と依存の変更は無い。

## ビルド 15d-2: 微細組版（2026-12-06、ブランチ `feat/15d`、f5ca986 の上）

### 前提の食い違い

- 依頼は「15d-1（ディレクター規則の土台）は完了している前提」だったが、`feat/15d` にも他のブランチにも 15d-1 のコミット・作業中の変更は見当たらなかった（`repeatMode`・セクション・キメ行は `src/` に無い）。微細組版は設計書 §9.3 の 6 で「部品ではなく組版エンジンの規則」とされ、セクションやキメ行に依存しないので、15d-1 を待たずに入れた。15d-1 との連動は入れていない。
- エフェクト検討書（リポジトリ外の `musicage-review/effects-study.md`）は、この環境で読む許可が無く読めなかった。対象は設計書 §9.3 の 6 から特定した。検討書の §5・§7.3 に設計書と違う項目があれば、追って合わせる。

### 実施内容

- 純関数 `src/typesetting/microType.ts`（`microTypeset`）: かなの字送り詰め、助詞の縮小、行頭字の拡大、ラテン文字の拡大と境界の間隔。強調文字は強調の大きさを優先する。判断の詳細は設計書 §9.3 の 6「実装状態」。
- `layoutLine` に `{ micro: true }` を足した。折り返しと大きさの段は、微細組版を掛けた後の実寸で判定する。省略時は従来と同じ結果。
- `LyricStage.tsx`: 同期歌詞の主役の行に `micro: true` を渡し、前後行（`contextLine`）にも同じ規則を掛けた。銘板・歌詞カード・時計は掛けない。

### 既存テストの書き換え

- `src/typesetting/__tests__/LyricStage.test.tsx`: 舞台の組みを再現する `stageLayout` と風鈴のテストの `layoutLine` に `{ micro: true }` を足した。前後行の大きさのテストを「全字 xs」から「行頭 1.18・助詞 0.78・ほか xs」に。前後行の外接矩形 `boxOf` を字ごとの大きさで測るようにした。理由: 舞台が微細組版で組むようになった。

### 変更ファイル

- 新規: `src/typesetting/microType.ts`、`src/typesetting/__tests__/microType.test.ts`
- 変更: `src/typesetting/layout.ts`、`src/typesetting/LyricStage.tsx`、`src/typesetting/__tests__/LyricStage.test.tsx`、設計書（§9.3 の 6 に実装状態）、この節

### 実機で確認すること（15d-2）

- かなが詰まり助詞が小さくなった行が自然に読めるか。誤判定で小さくなった字が目立たないか（助詞を取りこぼす側に倒している）。
- 縦組みで、詰めたかなが前後の字と重なって見えないか（同梱書体のかなの字面の幅で決まる）。
- 行頭の字 1.18 倍が、`xl` の行や縦組みの 2 列目と喧嘩しないか。
- 前後行（xs、不透明度 0.5）で、助詞 0.78 倍が小さすぎて読めなくならないか。

**未検証**: `npm test -- --watchman=false` と `npm run typecheck` は実行していない（この環境ではシェルの実行が承認待ちで止まる）。テストの期待値は手計算で確かめただけ。

## ビルド 15d-3: 字と背面の関係づけ（2026-12-06、ブランチ `feat/15d`、15d-2 の作業中の変更の上）

### 前提の食い違い

- 依頼は「15d の第 1 段・第 2 段は完了している前提」で、最後に「15d 全体の完了を記録する」だった。15d-2 はあるが、15d-1（セクション・パレット・`repeatMode`・キメ行）は今も `src/` に無い。15d-3 はキメ行を使うので、設計書 §9.3 の 2 の定義どおりの判定だけを `src/direction/kime.ts` に置いた（15d-1 もこれを使う前提）。15d 全体の完了は記録せず、設計書 §9.3 に「15d-1 は未実装、15d は未完了」と書いた。
- エフェクト検討書（リポジトリ外の `musicage-review/effects-study.md`）は今回も読む許可が無く読めなかった。§5 の 4 つの芯と accent の案は依頼文の要約から実装した。「accent の割合を上げる」は、閃光の色を墨から accent へ混ぜる割合と読んだ（閃光の回数や面積は変えない）。検討書と違えば合わせて直す。

### 実施内容

- 純関数 `src/visualizer/link.ts`: 関係の強さ（終わりの戻し）、盛り上がりの幅 `surgeReach`、閃光の色の割合 `flashAccentShare`、キメの着地を 1 回だけ取る `kimeSeen` / `takeKime`、曲の終わりの時刻 `songEndingFromMs`、切替を待つかの `handoverDue`。
- `StageVisualizer.tsx`: 曲のパターンが行の途中で決まったら次の行替わりまで待つ（最長 10 秒）。盛り上がりの幅・キメの着地・舞台の時計を `link` としてパターンに渡す。閃光の色（墨と accent の間）を `accent` の props として渡す。
- `ripple` / `ring` / `tatewaku` / `landscape`: フレーム関数に `reach` とキメの入力を足した（省略時は従来どおり）。各パターンの上限（輪の速さ、半径の呼吸、振れ幅、加速）は盛り上がりでも越えない側で決め、最悪値の式は変えていない。
- `LyricStage.tsx`: キメ行（続く場合は最初の行だけ）の着地時刻、曲の終わりの時刻、主役の行のキーを `StageVisualizer` に渡す。
- `ruleBasedDirector.ts`: `shapesOf` と `Shape` を export した（キメ行の判定で使う。中身は変えていない）。
- 設計書: 改定履歴、§9.1「字と背面の関係づけ」、`ring`・`tatewaku`・`landscape` の拍の動きの盛り上がりでの上限、§9.3 に 15d の実装状態の表。

### 既存テストの書き換え

- `src/typesetting/__tests__/LyricStage.test.tsx`「the synced stage shows the song’s pattern…」: 同じ行のまま `null` → `bars-bold` にしてすぐ替わる前提だった。行の途中では `bars` のままで、次の行で替わる形に直した。理由: 切替を行替わりに寄せた。
- `src/visualizer/patterns/__tests__/ring.test.ts`「the radius breathes by 2 % at most…」: 上限を 2% から 2% × 1.35 にした。全幅の呼吸でも円が版面に収まる確認も 1.35 倍で行う。理由: 盛り上がりで呼吸の幅を上げた。

### 変更ファイル

- 新規: `src/visualizer/link.ts`、`src/direction/kime.ts`、`src/visualizer/__tests__/link.test.ts`、`src/direction/__tests__/kime.test.ts`
- 変更: `src/visualizer/StageVisualizer.tsx`、`src/visualizer/registry.tsx`、`src/visualizer/patternState.ts`、`src/visualizer/patterns/ripple.ts`、`src/visualizer/patterns/RipplePattern.tsx`、`src/visualizer/patterns/ring.ts`、`src/visualizer/patterns/RingPattern.tsx`、`src/visualizer/patterns/tatewaku.ts`、`src/visualizer/patterns/TatewakuPattern.tsx`、`src/visualizer/patterns/landscape.ts`、`src/visualizer/patterns/LandscapePattern.tsx`、`src/direction/ruleBasedDirector.ts`、`src/typesetting/LyricStage.tsx`、`src/typesetting/__tests__/LyricStage.test.tsx`、`src/visualizer/patterns/__tests__/ring.test.ts`、`src/visualizer/patterns/__tests__/tatewaku.test.ts`、設計書、この節

### 実機で確認すること（15d-3）

- 曲のパターンへの切替が、行替わりと同時に始まって見えるか。10 秒の上限で行の途中に替わる曲がどれくらいあるか。
- 盛り上がりで背面の動きが広がったと分かるか（1.35 倍が弱すぎないか、`ring` の 2.7% が見えるか）。
- キメ行の着地に背面が応えたと分かるか。キックと重なって見落とさないか。サビの頭でだけ応えるのが少なすぎないか。
- 閃光の色: ふだんの墨と accent の中間が濁って見えないか。盛り上がりで accent に寄るのが分かるか。
- 最後の行が去った後、2 秒で素に戻るのが自然か（終わりの判定が早すぎ・遅すぎないか）。
- fps が 55 を保つか（終わりの間だけ、関係の強さを毎フレーム出し直す）。

**未検証**: `npm test -- --watchman=false` と `npm run typecheck` は実行していない（この環境ではシェルの実行が承認待ちで止まる）。テストの期待値は手で追って確かめただけ。

## ビルド 21 の実機クラッシュの修正（2026-12-06、ブランチ `feat/15d`）

### 原因（コードとライブラリの実装から特定。実機の再現は未確認）

ビルド 21 は聴取中に SIGABRT で落ちた（スタックは `AnimationFrameBatchinator::flush` → `WorkletRuntime::runSync` → `throwPendingError`）。UI ランタイムのワークレットで JS の例外が投げられ、捕まえられずに abort した形。

例外は `bandMeter.ts` の `meterPeaksFrame` の引数の既定値 `holdMs = METER_PEAK_HOLD_MS` から出ているはず。`BandMeter.tsx` はフレームコールバックで `holdMs` を省いて呼ぶので、`bars-bold` の行（歌詞カード、パターンが `bars-bold` の曲、銘板の `stipple` の代役）が出た最初のフレームで、UI スレッドが `ReferenceError` を投げる。

仕組みは次のとおり。

- worklets の Babel プラグイン（0.10.1）は、ワークレットが使うモジュールの値を、関数の**本体の先頭**で `const { … } = this.__closure` として取り出す（`plugin/index.js` の `prependClosure`）。
- 引数の既定値は本体より前に、別のスコープで評価されるので、取り出した値が見えない。UI ランタイムはワークレットのコード文字列をグローバルで評価するため、`METER_PEAK_HOLD_MS` は未定義になる。
- iOS（Hermes）向けの babel-preset-expo は `hermes-v1` 設定で、`@babel/plugin-transform-parameters` を含まない。既定値は端末のコードにもそのまま残る。
- Jest ではワークレットがただの関数として動くので、既存のテストは通っていた。

`meterPeaksFrame` の 300ms 保持は 15b 第 2 段（12/05）で入ったので、実機に載ったのはビルド 21 が最初のはず。開始から 16 分後に落ちたのは、その時点で `bars-bold` の行が初めて出たためと考えている（どの曲で出たかは分からない）。

### 修正

ワークレットの引数の既定値から、モジュールの定数を外した。省略可能な引数にして、本体で `?? 定数` で補う。呼び出し側の形と結果は変えていない。

- `src/typesetting/bandMeter.ts`: `meterTarget`、`meterRuleHeight`、`meterRuleX`、`meterPeakFallDt`、`meterPeaksFrame`、`meterPeakWidth`、`meterPeakX`、`meterPeakTop`。原因の説明をファイル冒頭に書いた。
- `src/visualizer/discipline.ts`: `vizReading`
- `src/visualizer/patterns/wave.ts`: `wavePoints`
- `src/visualizer/patterns/landscape.ts`: `landscapeContour`、`landscapeRockOpacity`
- `src/visualizer/patterns/ripple.ts`: `rippleOpacity`、`rippleFlashOpacity`

実行時に引数を省いていたのは `meterPeaksFrame` だけで、ほかは今の呼び出し側が引数を渡しているので落ちない。同じ形の罠を残さないために全部直した。try/catch で握りつぶす修正はしていない。

### 監査で確かめたこと（例外の箇所は見つからなかった）

15c の部品（`LineParts.tsx`、`lineParts.ts`、`motion.ts`）、15d の連動処理（`link.ts`、`StageVisualizer.tsx`、パターンのフレーム関数）、`GlyphLayer.tsx`、`GlowLayer.tsx`、`LyricStage.tsx` のフレームコールバック、テクスチャとメーター、各パターンを読んだ。見た観点は次の 4 つ。

- ワークレットでない関数の呼び出し
- ワークレットを呼ぶ側より後に宣言しているか
- undefined へのアクセス
- Skia のネイティブ変換（`cpp/api/recorder/Convertor.h`）が拒む値。undefined、点でない値、知らない transform のキーで例外になる。NaN は通る。

15c・15d には、上の原因のほかに例外になる箇所は見つからなかった。NaN と ±Infinity はどの部品もクランプで受けていて、配列の読みも `?? 0` で守られている。

### 追加したテスト

- `src/__tests__/workletSafety.test.ts`
  - ワークレットの `__initData.code` を `this.__closure` 付きでグローバルに評価して、UI ランタイムでの作られ方を Jest の中で再現する。
  - 定数を既定値に持つワークレットで `ReferenceError` が出ることを、テスト内のワークレットで確かめる（クラッシュの仕組みの再現）。
  - 直した 15 通りの呼び出しを、省略可能な引数を省いた形で呼び、例外が出ないことと Jest の結果と一致することを確かめる。
  - 新しい `scripts/scanWorklets.js` で `src/` の全ワークレットを静的に走査する。引数の既定値がモジュールの値を参照していないか、ワークレットでない関数を呼んでいないか、宣言順、を確かめる。
- `src/typesetting/__tests__/stageEndurance.test.tsx`
  - 15c の全部品を載せた架空の曲を、8 つのパターンそれぞれで、イントロから idle まで流す。行は空行、空白だけ、1 字、長い行、範囲外の強調、方向の足りない行を含む。
  - 拍の格子が無い場合、盛り上がりが NaN の場合、周期が Infinity の場合も流す。
  - 歌詞カードと銘板（3 種）も、全パターンで流す。
  - 各段階で、Skia の要素に渡る共有値が Skia のネイティブ変換で受け付けられる型かを確かめる。
  - Jest ではワークレットがただの関数なので、このテストでは今回の原因は再現しない。JS の例外と、Skia が拒む値を見張るためのもの。

### 実機で確認すること（ビルド 21 の修正）

- 歌詞カード、パターンが `bars-bold` の曲、銘板の `bars-bold` が出ても落ちない。刻みが 300ms 留まってから落ちる。
- 16 分以上の聴取で落ちない（いろいろな曲を続けて聞かせる）。

**未検証**: `npm test -- --watchman=false` と `npm run typecheck` は実行していない（この環境ではシェルの実行が承認待ちで止まる）。Jest での再現の結果（`ReferenceError` が出ること）も、まだ実行して確かめていない。

## クラッシュ修正 第2弾: サージが NaN の経路（2026-12-06、ブランチ `feat/15d`）

### 見つかった問題

第1弾で足した `stageEndurance.test.tsx` の「拍の格子が無い、サージが壊れている、途中で無音」の1件が、`[Reanimated] Invalid color value: "rgba(NaN, NaN, NaN, NaN)"` で落ちていた（監督側で再現）。第1弾の報告に「NaN と ±Infinity はどの部品もクランプで受けている」と書いたのは誤りだった。

経路は次のとおり。

- `surgeColors.ts` の `clamp01` は `v < 0` と `v > 1` の比較だけだったので、NaN が素通りした。`surgeInk` / `surgeAccent` の `surge <= 0` も NaN では偽になる。
- そのため `interpolateColor(NaN, …)` が `"rgba(NaN, NaN, NaN, NaN)"` という文字列を返し、`inkNow` / `accentNow` に入る。
- その文字列を次に `interpolateColor` に渡す所（`inkBody`、`accentBody`、`contextInk`、背面のフラッシュ色、強調の色移り）で例外になる。UI スレッドのワークレット内の未捕捉例外なので、ビルド 21 と同じく実機では abort になる。

### 方針

ワークレットの入口で数値を有限にする。NaN は 0 として扱う。読めなかった値は「サージ無し」、つまり普段の見た目に倒し、推測で色を付けないため。+Infinity は範囲の上端、-Infinity は下端にした。`link.ts` と `follow.ts` の `clamp01` が同じ扱いなので、字と背面が壊れたサージを同じに読む。有限値の時の結果は変えていない（輝度規律と §9 の決定事項はそのまま）。

### 直した箇所

- `src/typesetting/surgeColors.ts`
  - `clamp01` を NaN / ±Infinity に強くした。理由はコメントに書いた。
  - `surgeInk` / `surgeAccent`: 先に `clamp01` を通してから「サージ無しなら元の文字列」の判定をする。NaN のサージでは、パレットの文字列がそのまま返る。
  - `glowAmount`: `confidence` も `clamp01` を通す。NaN は信頼 0 として、グローを 1/4 にする。`pulse` と `surge` はもともと `clamp01` を通っていたので、直した `clamp01` で NaN が 0 になる。`glowRadiusPx` / `glowOpacity` も同じ。
  - `inkBody` / `accentBody` / `contextInk` は数値の入力が無く、色の文字列だけを受ける。上流の `surgeInk` / `surgeAccent` が NaN の色を作らなくなったので、そのままにした。
- `src/typesetting/GlyphLayer.tsx`: `clamp01`（`emphasisMigration` の中）を NaN / ±Infinity に強くした。結果を `interpolateColor` の割合に使うので、時計や行の時刻が壊れた時に同じ例外になり得た。
- `src/textures/textureShader.ts`: `mixRgb`。サージで背面のインクとアクセントを混ぜる関数で、NaN のサージでは NaN の float3 を作っていた。例外にはならず、今のシェーダーは `iInk` / `iAccent` を使っていないが、同じ型の色なので同じ方針で直した。
- `src/textures/surfaceModel.ts`: `lampTarget`。`energy` が NaN だとランプの目標が NaN になり、追従（`followToward`）の値に NaN が入って以後ずっと戻らない。ランプは背面の明るさなので、NaN は 0（静かな開き 0.3）として扱う。

### 監査して問題なかった箇所

例外を投げるのは `interpolateColor` だけだった。`useAnimatedStyle` などの Reanimated のスタイルは使っておらず、Skia は NaN の数値を受ける（第1弾で確認済み）。

- `interpolateColor` の全 7 か所
  - `surgeColors.ts` の 6 か所: 上のとおり。
  - `GlyphLayer.tsx:298-299`（`MigratingBody`）と `GlyphLayer.tsx:466`: 割合は直した `clamp01` を通り、色は `inkNow` / `accentNow`（直した後は常に有効）とパレットの文字列から来る。
  - `StageVisualizer.tsx:191`（フラッシュ色）: 割合の `flashAccentShare` は `link.ts` の `clamp01` で、もともと NaN / ±Infinity に強い。色は `inkNow` / `accentNow`。
- サージを読むその他の箇所
  - `link.ts` の `surgeReach` と `flashAccentShare`: もともと有限化済み。パターン側も `reachOf` で壊れた値を 1 にしている。
  - `lineParts.ts` の `beatBreathScale`: 最後の `!(scale >= 1)` で、NaN なら 1 に戻している。
  - `GlowLayer.tsx`: `glowAmount` 経由なので、上の修正で済んだ。
  - `BandMeter.tsx`: サージは色（`inkNow`）としてだけ受ける。
- 拍の値
  - シェーダーへの `iPulse` / `iConfidence` / `iEnergy` / `iLamp` / `iDrop` は、シェーダーの中で `clamp` を通る。
  - `iLow` / `iMid` / `iHigh` は素通しで、NaN ならその画素の値は不定になるが、例外にはならない。帯域の包絡は `useBeatSharedValues` が耳のフレームから作るので、今回は直していない。
- 共有値の配列を変数で引く所（`RipplePattern`、`landscape`、`wave`、`bandMeter`）は、`?? 0` か生存判定で守られていて、`undefined` が Skia に渡ることはない。

### テスト

- 製品コードだけを直した。`stageEndurance.test.tsx` は変えていない。
- 有限化した振る舞いを確かめるテストを足した。
  - `src/typesetting/__tests__/surgeColors.test.ts`: NaN / ±Infinity のサージ、パルス、信頼度。作った色を `inkBody` / `accentBody` / `contextInk` に通しても `NaN` を含まないこと。
  - `src/textures/__tests__/TextureBackground.test.tsx`: `mixRgb` の NaN / ±Infinity。
  - `src/textures/__tests__/surfaceModel.test.ts`: `lampTarget` の NaN / ±Infinity。

### 実機で確認すること（第2弾）

- 長時間の聴取と曲の切り替えで落ちない。サージの出入りで、字と背面の色が今までどおり動く。

**未検証**: `npm test -- --watchman=false` と `npm run typecheck` は実行していない（シェルでのテスト実行が承認待ちで止まる）。`stageEndurance.test.tsx` の該当の1件が通ることも、まだ確かめていない。

## 段1 後半: 出現数の検査・曲の束・仕様の状態（2026-12-08、ブランチ `feat/15d-stage1`）

前半（task s1）で入れた 15d-1 の規則と配線の上に、轍を踏まない仕組みの検査を足した（資産設計書 §4.1、§4.5、§5 の段1）。規則と候補表の中身は変えていない。

### 前提の食い違い

- 資産設計書（`musicage-review/assets-design.md`）は、この作業環境からは読めなかった（作業ディレクトリの外で、読み取りが許可されなかった）。曲の束の形、検査の 3 条件、強制表示の入口は、依頼文と本書の設計書 §9.3 から組み立てた。資産設計書と食い違う所があれば直す。
- 「パターンの強制表示」はまだ実装されていない（15b 第1段の記録と `docs/15b-design-fable.md` の未決 1）。同じ考え方（開発用のピルで切り替える、本番の選択を通らない）で、部品の強制を先に作った。

### 実施内容

- **架空の曲の束** `src/dev/fixture/songBundle.ts`（12 曲）。曲名・アーティスト・歌詞はすべて架空。seed はアプリと同じ `${artist}/${title}`。

  | key | 形 | 表示行 |
  | --- | --- | --- |
  | sections-chorus | 空行で 6 塊（4 セクション＋反復の塊が 2 回戻る） | 19 |
  | run-on | 空行も反復も無い | 16 |
  | latin | 英字が多い（反復の塊あり） | 15 |
  | kanji-short | 漢字の多い 5 字以内の行 | 15 |
  | exclaims | 行末が感嘆符の行が半分以上 | 14 |
  | long-lines | 20 字を超える行が多い | 9 |
  | hiragana | ひらがなだけの短い行（ゴシックの曲） | 12 |
  | tiny | 5 行だけ | 5 |
  | chant | 1 行を 5 回繰り返す | 11 |
  | blank-heavy | 1〜2 行のセクションが続く | 9 |
  | mincho-ballad | 漢字の多い中くらいの行（明朝の曲）、反復の塊が 1 回戻る | 13 |
  | two-hooks | 別々の反復の塊が 2 つ、感嘆符のサビ | 18 |

- **出現数の検査** `src/direction/__tests__/partCounts.test.ts`。束の全曲にルールベースを掛けて、次に当たったら落とす。
  1. 束全体で一度も選ばれない部品がある（入り方 12・保持 6・退場 2・装飾 7・カメラ 1。`auto` と `none` は数えない）。`scatter` だけは規則が使わない設計（§9.3 規則 2 のキメ行の候補に無い）なので、「選ばれないこと」を逆に確かめる。
  2. 1 曲の中で、入り方・名前のある退場・装飾のどれか 1 つが表示行の 40% を超える。
  3. 強い動き（`drop` `gather` `scatter` `kakejiku`、`shake`）がキメ行以外か、続くキメ行の 2 つ目に出る。
  - 決定性: 同じ曲は毎回同じ（行の配列のコピーでも）、前に別の曲を通しても変わらない（束を逆順に通して比べる）、渡した行の配列を書き換えない（凍結した配列で通る）、同じ seed は同じで別の seed なら変わりうる。
  - 束の形の検査（4 セクション以上、空行も反復も無い曲、英字 6 割以上、感嘆符 5 割以上、20 字超 5 割以上、両方の `repeatMode` が出る）と、全曲が検証を通ること。
- **数える関数** `src/dev/fixture/partCounts.ts`（`countBundle` / `kindsTable`）。方向と行の本文だけを読むので、古いコミットのディレクターにもそのまま掛けられる。`PART_COUNTS=1` で検査を回すと、1 曲あたりの種類数の表を出す。
- **部品の強制（開発用）** `src/dev/fixture/forcePart.ts`。フィクスチャの操作列の 2 段目に `PART` ピル（`fixture-part`）を足し、押すたびに「なし → 入り方 12 → 保持 6 → 退場 2 → 装飾 7 → カメラ → なし」と進む。選んだ部品をフィクスチャ曲の表示行すべてに付ける（`scatter` と `shake` は検証が 2 行続きを禁じるので 1 行おき）。`colophon` は行を隅に置く。通るのは `useFixturePlayback` の返す方向だけで、ルールベースと認識した曲の方向は通らない。舞台の fitGuard はそのまま掛かるので、表示時間・拍・背面に合わない部品は舞台で静かな部品に譲る。

### 判断

1. **40% の検査から保持とカメラを外した。** §9.3 規則 1 で保持はセクションに 1 つなので、2〜3 セクションの曲では 1 つの保持が半分以上の行に付くのが設計どおりになる。保持がセクションごとに替わることは `ruleBasedDirector.test.ts` が見ている。カメラも同じ理由（セクションごと）。
2. **40% の分子から完全再現の再登場を外した**（分母の表示行には入れる）。再登場は初出の写しで、規則の選択ではない（§9.3 規則 3）。入れると、サビの多い `replay` の曲は規則と無関係に超える。
3. **`tiny` を 5 行にした。** 「直前 2 行と同じ入り方は選ばない」だけでは、4 行の曲で 1 行目と 4 行目が同じ入り方になりうる（50%）。規則違反ではないので、検査の側ではなく曲の側を 5 行にした（5 行なら最大 2/5 = 40% で、超えない）。同じ理由で、表示行が 4 行と 7 行の曲は束に入れていない。曲を足すときもこの 2 つは避ける。
4. **`two-hooks` に 3 行の連を足した。** `promote` の曲では再登場の行が全部同じ印（`frame` か `circle`、本文のハッシュで決まる）になりうる。足す前の 15 行では最悪 6/15 = 40% 超えになる組み合わせがあったので、普通の行を足して 6/18 にした。
5. **重みは変えていない。** 検査は書いたが実行できていないので、落ちるかどうかは分からない。落ちた場合に調整する候補は、一度も選ばれない部品なら `track-out`（相性の加点が無く、常に 0.5）、`furin`（セクションの全行が縦組み 10 字以内でキメ行を含まないときだけ）、`frame` / `circle`（本文のハッシュ次第）。重みの範囲で直し、変えた箇所をここに書く。
   - **追記（`track-out` が選ばれなかった件）。** 監督側で検査を回したところ、「every part is chosen」が `entrance:track-out` の 1 件だけで落ちた（ほかの検査は通過）。原因は相性の加点の片寄りで、`track-in` は横組みの行で × 1.25 が付くのに `track-out` には何も付かないため、どの行でも `track-in` ≧ `track-out` になる。セクションのパレットは行ごとの重みの合計で上位 3 つを取るので、`track-out` は `track-in` より上に来られず、パレットに入らなかった。
   - 直し（`src/direction/ruleBasedDirector.ts`、重みの範囲だけ）: `track-out` を `track-in` の対として、`track-in` が上がらない側で上げた。
     - `calmEntranceWeight`: 縦組みの行で `print` / `trace` と並んで `track-out` も × AFFINITY（1.25）。`track-in` の「横組み」の対。
     - `placementAffinity`: 中央の行で `drop` / `gather` / `kakejiku` と並んで `track-out` も × AFFINITY。`track-in` の「四隅」の対。キメ行の強い入り方の重み（`kimeEntranceWeight`）は `track-out` を扱わないので変わらない。効くのは、通常の行が中央に置かれたときと、続くキメ行の 2 つ目が静かな入り方を選ぶとき（`calmFallback`）。
     - 適合ゲート（14 字以内）、基礎の重み 0.5、新奇性、パレットの上限は変えていない。
   - 影響の見込み（未計測）: 保持・退場・装飾は入り方を読まない（`holdWeight` / `exitWeight` / `ornamentWeight` と新奇性の履歴はどれも入り方と独立）ので、`furin` / `frame` / `circle` を含め、保持・退場・装飾の選ばれ方は変わらない。変わるのは入り方だけ。縦組みでかなの多いセクションでは、パレットの 3 つ目が `print` / `trace` と同点の `track-out` に寄る。`cut` / `rise` は `latin`、`fade` は `kanji-short` / `long-lines` の本文の性格の順位で入るので残るはず。いちばん危ないのは `track-in` で、これまで縦組みのセクションの 3 つ目を同点のゆらぎで取っていたなら、今度は `track-out` に押し出されうる。検査で `track-in` が落ちたら、縦組みの加点をやめて中央の加点だけにするのではなく（パレットは置き場所を見ないので中央だけでは `track-out` が入らない）、`track-in` 側の条件の当たり方を見直す。
   - 設計書 §9.3 規則 4 の「組みと入り方の相性」の行（縦組みは `kakejiku` / `print` / `trace`、中央の行は `drop` / `gather` / `kakejiku`）には、まだ `track-out` を足していない。この直しで良ければ、両方に `track-out` を足す。
   - **追記 2（修正1のあと `rise` が選ばれなくなった件）。** 修正1のあと監督側で検査を回すと、`track-out` は選ばれるようになったが、「every part is chosen」が今度は `entrance:rise` の 1 件だけで落ちた（ほかの検査は通過）。
   - 原因（コードを読んで出したもので、計測はしていない）:
     - **`rise` は英字の行の外では `fade` の写しになっている。** 基礎の重みはどちらも 0.5、組みの加点はどちらにも無く、置き場所の加点はどちらも四隅で × 1.25。`fade` は漢字の多い行と 20 字を超える行で本文の性格の順位が付くが、`rise` に順位が付くのは英字の行だけ。英字でない行では `rise` が `fade` を上回る道はゆらぎだけになる。
     - **修正1の前に `rise` が勝っていたのは、たぶんそのゆらぎの枠。** 縦組みのかなのセクションでは `print` / `trace` だけが 0.625 で、パレットの 3 つ目は 0.5 同士のくじだった。修正1で `track-out` も縦組みで 0.625 になり、3 つ目は `track-out` に決まるようになったので、くじの枠が消えた。中央の行の `calmFallback` でも `track-out` が × 1.25 になり、`rise` より上に来る。
     - **`rise` の本来の勝ち筋（`latin`）は、曲全体の入り方の上限で塞がれていた。** 束の `latin` は英字の行の大半が 20 字を超える（23〜28 字。短いのは `say it once` / `say it twice` だけ）。`characterEntrances` は「20 字超」を「英字」より先に見ていたので、これらの行は長い行として `slide` / `print` / `fade` を引き、セクション 0 のパレットが `slide` / `print` / `fade` で決まる（`fade` は合計 2.4 で、ゆらぎの下限でも 2.04、ほかは最大 1.5）。セクション 1 では `say it twice` が `slide` / `cut` / `rise` の順位を持つが、通常の行の新しい入り方は曲で 4 つまで（`CALM_SONG_ENTRANCES_MAX`）なので、新しく入れるのは 1 つだけ。合計の重みが上の `cut`（1.4）がそれを取り、`rise`（1.3）は上限で飛ばされる。セクション 2 も英字の長い行なので同じ。
   - 直し（`src/direction/ruleBasedDirector.ts` の `characterEntrances`、本文の性格の順位の範囲だけ）: 判定の順を「感嘆 → 英字 → 20 字超 → 漢字」に替えた（前は「感嘆 → 20 字超 → 英字 → 漢字」）。英字の行は、長くても英字として `slide` / `cut` / `rise` を引く。
     - 設計書 §4 の候補の書き方（「感嘆の行は…、漢字の多い行は…、英字の行は…、20 字を超える行は…」）でも、英字は 20 字超より前に挙がっている。長い行に要る制限は別に掛かっていて、この順には頼っていない（`gather` の 20 字超の除外は `kimeEntranceWeight` が行の長さを直接見る、`track-in` / `track-out` の 14 字以内は `calmEntranceWeight` の適合ゲート、`scatter` は規則が使わない）。
     - 基礎の重み、組みと置き場所の相性、新奇性、パレットと曲の上限は変えていない。`rise` に新しい相性の条件は足していない（理由は下の「足さなかったもの」）。
   - 効く範囲: 英字が半分以上で 20 字を超える行だけ。束では `latin` の 6 行（0〜2、9、10、12 行目）だけで、ほかの 11 曲と `ruleBasedDirector.test.ts` / `LyricStage.test.tsx` の歌詞には当たる行が無い（どれも英字の行は 20 字以内か、英字が半分未満）。曲ごとの演出はほかの曲と独立なので、ほかの 11 曲の出方は 1 つも変わらない。
   - `rise` が選ばれる根拠（ゆらぎに頼らない）: `latin` のセクション 0 は 3 行とも英字の長い普通の行（反復もキメも無いので、`repeatMode` によらない）。パレットは `slide` 3.75、`cut` 2.7、`rise` 2.4、ほか 1.5（`track-in` / `track-out` は 14 字超で 0）なので、ゆらぎの下限（× 0.85）でも `slide` / `cut` / `rise` の 3 つに決まる。行ごとには「直前 2 行と同じ入り方は選ばない」ので、3 行目は 1・2 行目が使わなかった残りの 1 つに必ずなる。よって `slide` / `cut` / `rise` の 3 つとも、この 3 行で必ず 1 回ずつ選ばれる。
   - ほかの部品への影響の見込み（未計測）:
     - `furin` / `frame` / `circle` と退場・装飾・保持: 修正1と同じく、保持・退場・装飾の重みと新奇性の履歴は入り方を読まないので変わらない。
     - `cut`: 前は `latin` のセクション 1 で入っていた。今は上の理由でセクション 0 で必ず選ばれる。
     - `print` / `fade`: `latin` のセクション 0 からは外れるが、`kanji-short` のセクション 0（4 行とも漢字の普通の行で、パレットが `print` / `trace` / `fade` に決まり、上と同じ理屈で 3 つとも選ばれる）で残る。
     - `track-in` / `track-out`: 前も `latin` のパレットには入っていなかった（曲の上限が埋まっていたため）。変わりうるのは `latin` が `promote` のときの、続くキメ行の 2 つ目（`calmFallback`、15〜17 行目）だけ。たとえば `止まらない`（縦組み・中央）では `track-out` が 0.78 で `print` / `trace` の 0.625 を上回るので、曲 6 種の上限に掛からなければ前と同じく `track-out` になる。上限までの使用数は前（`slide` / `print` / `fade` / `cut` ＋キメ行の分）と今（`slide` / `cut` / `rise` ＋キメ行の分）で今のほうが多くはならないはず。`track-out` / `track-in` の勝ち筋がここだけだった場合に限って落ちうるので、検査で確かめる。
     - 40%: `latin` の表示行は 16。`slide` はセクション 0 で 1 回、以降もパレットの中で 3 行に 1 回までなので、前と同じく 5 回前後（約 31%）の見込み。`rise` も同程度以下。
   - 足さなかったもの（後回し）: `rise` が英字の行の外で `fade` の写しになっている点は残っている。依頼の例にあった「下から立つ」相性（たとえば四隅の加点を下の隅は `rise`、上の隅は `fade` に分ける）は動きの意味には合うが、`fade` と `track-in` の四隅の加点にも触ることになり、束の 12 曲すべての入り方が動く。計測できない今は、効く範囲が `latin` に閉じる直しを選んだ。分けるなら、その時に設計書 §9.3 規則 4 の「四隅の行は `fade` / `rise` / `track-in`」の行も書き換え、`track-in` / `track-out` / `furin` を含めて検査し直す。

### 規則の前と後の種類数（2026-12-08 に監督側で計測）

1 曲あたりの入り方・退場・保持・装飾の種類数（`auto` と `none` も 1 種と数える）。「前」は 15d-1 を入れる前のディレクター（`HEAD` = 5df57dc の `ruleBasedDirector.ts`）、「後」は作業中の変更。この作業環境では node も jest も承認待ちで止まるため、数は出せていない。監督側で次の手順で出し、下の表を埋める。

- 後: `PART_COUNTS=1 npx jest partCounts --watchman=false` の出力の表。
- 前: `git worktree add .worktrees/before HEAD` のあと、`node_modules` をリンクし（`ln -s ../../node_modules .worktrees/before/node_modules`）、`src/dev/fixture/songBundle.ts` と `src/dev/fixture/partCounts.ts` を同じ場所へ写す。`.worktrees/before/src/direction/__tests__/print.test.ts` に次を置いて `npx jest print --watchman=false`（`.worktrees/before` で）。終わったら `git worktree remove .worktrees/before`。

  ```ts
  import { countBundle, kindsTable } from '../../dev/fixture/partCounts';
  import { directSongByRules } from '../ruleBasedDirector';
  test('print', () => console.log(kindsTable(countBundle(directSongByRules))));
  ```

| | 入り方 | 退場 | 保持 | 装飾 |
| --- | --- | --- | --- | --- |
| 前（1 曲平均） | 6.17 | 1.00 | 4.50 | 2.00 |
| 後（1 曲平均） | 4.33 | 1.67 | 2.58 | 4.25 |

コードから言える見込み（数ではない）: 保持は前は行ごとに替わり、後はセクションに 1 つなので、後の方が少なくなるはず。退場と装飾は、前の規則は名前のある退場を選ばず装飾も限られていたので、後の方が増えるはず。入り方は後で曲 6 種・セクション 3 種の上限が掛かる。

### 変更ファイル

- 新規: `src/dev/fixture/songBundle.ts`、`src/dev/fixture/partCounts.ts`、`src/dev/fixture/forcePart.ts`、`src/direction/__tests__/partCounts.test.ts`、`src/dev/fixture/__tests__/forcePart.test.ts`
- 変更: `src/dev/fixture/useFixturePlayback.ts`（`forcedPart` / `cycleForcedPart`）、`src/dev/fixture/FixtureControl.tsx`（`PART` ピル、操作列を 2 段に）、`src/dev/fixture/__tests__/useFixturePlayback.test.tsx`、`src/dev/fixture/__tests__/FixtureControl.test.tsx`、`src/app/__tests__/useStageSource.test.tsx`（`FixturePlayback` の新しい 2 項目を足しただけ）、設計書 §9.3 の実装状態の表と改定履歴、この記録
- 変更（検査を通すための重みの直し、上の 5. の追記）: `src/direction/ruleBasedDirector.ts`（修正1: `calmEntranceWeight` と `placementAffinity` の `track-out`。修正2: `characterEntrances` の判定の順）

### 実機で確認すること（段1）

- フィクスチャで `PART` ピルを押し、部品ごとに全行へ付いて見える。特に `kakejiku`・`furin`・`colophon`・`seigaiha`・`beat-breath`。表示時間の短い行で、入り方が `fade` / `cut` に譲るのは fitGuard の仕様どおり。
- 操作列の 2 段目（`PART` ピル）が、ワードマーク行や舞台の行と重ならない。
- 実際の曲で、1 曲の中の入り方・装飾が単調に見えないか、逆にうるさくないか。キメ行だけが強く動いて見えるか。

**監督側の検証（2026-12-08）**: 全テスト 82 スイート・1400 件すべて合格、`npm run typecheck` 合格。種類数の表は上のとおり計測済み。出現数検査は 2 回の重み調整（track-out への相性の追加、続いて rise の勝ち筋の回復）を経て合格した。

## パターン選択の偏り修正（2026-12-09、ブランチ `feat/pattern-bias-fix`）

所有者のビルド 23 の所見「やっぱりワンパターン。ビジュアライザーのパターンが少ない。それ以外のビジュアライザーがないように見える」を受け、選択表（`PATTERN_TABLE`）と観測まわりを組み直した。Swift 版の調査（BRIEF15）で、大抵 `bars` に落ちるのは両版共通の規則の偏りと切り分け済み。`stipple` の描画（高域優勢の行が `bars` 系に化ける件）は task2 で扱い、ここでは触っていない。

### 偏りの原因と直し

| 箇所 | 前（規則 v3） | 後（規則 v4） | 理由 |
| --- | --- | --- | --- |
| `landscape` の行 | 速い・エネルギーが高い・拍が安定の 3 条件の積 → `landscape` | 速い・拍が安定・エネルギーが高い → `landscape`。速い・拍が安定 → `landscape` / `ring` | エネルギーの「高い」（−46 dBFS 以上）は、耳が見込む居間の音量（およそ −60〜−44 dBFS、`earLevel.ts` の見積り）の上の端。スピーカー → 空気 → マイクの経路で、これと拍の安定（信頼度 0.55 以上かつばらつき 0.03 以下）が同時に立つことはまれで、行が事実上選ばれなかった。エネルギーは絞り込み（高ければ `landscape` だけ）にだけ使う |
| 最終行（それ以外） | `ring` / `bars-bold` / `bars` | `ring` / `ripple` / `wave` / `bars-bold` | いちばん多く当たる行で、seed の剰余で 3 曲に 1 曲が地の `bars` になっていた。見た目の違う 4 種（背面型 `ring` `ripple`、足元型 `wave` `bars-bold`）にし、`bars` と見分けにくい `bars-bold` は 4 分の 1 に下げた |
| 観測できなかった曲（20 秒で 8 秒たまらない） | `bars` のまま、何も覚えない | 最終行の候補から seed で 1 つ（`fallbackPattern`）。覚えない | 曲の最後まで `bars` になっていた。決め手が曲でなく部屋（静か、話し声）なので、覚えると同じ規則の版のあいだ観測し直す機会が無くなる。`patternStore` の「観測して決めたキーだけを覚える」流儀はそのまま。セッション内でも覚えず、次に確定したときに観測し直す |
| 規則の版 | 3 | 4 | §9.4 決定 4。覚えた曲は観測し直しになる |

`bars` は、観測が終わるまでの仮置きと、レンダラの無いパターンの代わり（§9.6 の代役にもレンダラが無いとき）だけに残した。どの行の候補にも無い。

閾値（`TEMPO_FAST_BPM` ほか）は動かしていない。実機の特徴量の分布がまだ無く、動かす根拠が無いため。`ENERGY_HIGH_DB` のコメントに、v4 で役割が絞り込みだけになったことと、値を変えなかった理由を書いた。

### 到達可能性

ありうる段の組み合わせは 90 通り（テンポ 3 段 × エネルギー 3 × バランス 3 × 安定度 3 の 81 通りと、テンポ不明で安定度が「不安定」の 9 通り。テンポが不明なら安定度は必ず「不安定」）。各行に最初に当たる組み合わせの数（曲の出やすさではなく、組み合わせの数）:

| 行 | 条件 | 候補 | 組み合わせ |
| --- | --- | --- | --- |
| 1 | 速い・拍が安定・エネルギー高 | `landscape` | 3 |
| 2 | 速い・拍が安定 | `landscape` / `ring` | 6 |
| 3 | 低域優勢・拍が安定 | `ripple` / `bars-bold` | 6 |
| 4 | 高域優勢 | `stipple` / `ring` | 27 |
| 5 | 拍が不安定 | `wave` / `tatewaku` | 24 |
| 6 | 遅い・エネルギー低 | `tatewaku` / `wave` | 3 |
| 7 | それ以外 | `ring` / `ripple` / `wave` / `bars-bold` | 21 |

キーごとの例（その組み合わせで最初に当たる行の候補に入る）:

| キー | 例（テンポ・エネルギー・バランス・安定度） |
| --- | --- |
| `landscape` | 速い・中・均等・安定（行 2）、速い・高・均等・安定（行 1） |
| `ring` | 中・中・均等・中（行 7）、中・中・高域・中（行 4） |
| `ripple` | 中・中・低域・安定（行 3）、中・中・均等・中（行 7） |
| `bars-bold` | 中・中・低域・安定（行 3）、中・中・均等・中（行 7） |
| `stipple` | 中・中・高域・中（行 4） |
| `wave` | 中・中・均等・不安定（行 5）、遅い・低・均等・中（行 6） |
| `tatewaku` | 中・中・均等・不安定（行 5）、遅い・低・均等・中（行 6） |
| `bars` | なし |

`selectPattern.test.ts` の「every possible combination of classes」で、90 通りがどれも実際に `quantize` から出ること、`bars` 以外の 7 キーがどれも到達できること、`bars` はどの組み合わせ・どの seed でも選ばれないこと、7 行がどれも最初に当たる行になることを固定した。

### 決定性

同じ要約と seed は必ず同じキー（90 通り × seed 6 つで、2 回呼んで同じ、行の候補の `fnv1a(seed) % 候補数` 番目）。観測できなかった曲のキーも seed だけで決まり（最終行の `fnv1a(seed) % 4` 番目）、同じ seed なら同じ。

### 変更ファイル

- `src/visualizer/selectPattern.ts`（表、`fallbackPattern`、`gave-up` の判定にキー、`PATTERN_RULES_VERSION` を 4、版の履歴とコメント）
- `src/app/useStageSource.ts`（観測できなかった曲のキーを見せるが、帳面にもフィクスチャにも残さない）
- `src/visualizer/patternReading.ts`（開発用表示に「観測できず」と、覚えないことの 1 行）
- テスト: `src/visualizer/__tests__/selectPattern.test.ts`（表の期待値、全組み合わせの到達可能性と決定性、`fallbackPattern`、打ち切りの判定）、`src/app/__tests__/useStageSource.test.tsx`（20 秒で足りない曲は最終行の候補で、保存されず、次の確定で観測し直して保存される）、`src/components/__tests__/SettingsSheet.test.tsx`（開発用表示の「観測できず」）
- 設計書 §9.1 の選択規則と表、§9.4 決定 4、§9.6 の観測が足りない曲の記述、改定履歴。この記録

### 実機で確認すること（偏り修正）

- 何曲か続けて流し、`bars` 以外のパターンが出る。足元の `bars` は確定から 8 秒（最長 20 秒）のあいだだけ。
- 速くて拍のはっきりした曲で `landscape` が出るか。出ないときは、設定シートの開発用表示で安定度が「安定」まで上がっているかを見る（上がっていなければ、次は `STEADY_CONFIDENCE` / `STEADY_SPREAD` を実測で見直す）。
- 話し声の多い部屋などで 20 秒観測できなかったとき、開発用表示が「観測できず」になり、`bars` 以外が出る。
- 高域優勢の曲（`stipple` の候補）は、task2 で描画が入るまで `bars-bold` の代役（銘板）か `bars` で描かれる。（同日、下の「`stipple` 点描の実装」で解消）

## `stipple` 点描の実装（2026-12-09、偏り修正 task2、ブランチ `feat/pattern-bias-fix`）

選択表の高域優勢の行（行 4。組み合わせ 90 通りのうち 27 通りが最初に当たる、いちばん大きい行）の候補 `stipple` に描画が無く、同期歌詞の舞台では `bars`、銘板では代役の `bars-bold` に化けていた。所有者の「ワンパターン」所見の一因なので、アセット拡張設計では段 2 だった実装を前倒しした。これで 8 つのキーすべてが自分のレンダラで描かれる。

### 作り

ほかの背面型（`ripple` / `tatewaku` / `ring`）と同じ二層。

- `src/visualizer/patterns/stipple.ts`（純関数、ワークレット）: 12 × 24 の点の配置、段ごとの帯域（最下段が低域、最上段が高域）、拍の膨らみ（下から上へ 1 回、次の拍でやり直し）、1 フレームの更新 `stippleFrame`、最悪値 `stippleBudget`。ワークレットの引数に既定値は 1 つも無い（ビルド 21 の教訓。既定値が要る所は呼ぶ側が渡す）。呼ばれるワークレットは呼ぶ側より前に置いた。
- `src/visualizer/patterns/StipplePattern.tsx`: 段ごとに `Points`（`points` モード、丸い端）を 1 つと、同じ点に重ねる閃光の `Points` を 1 つ。点の位置は版面ごとに 1 回だけ作り、毎フレーム動くのは段ごとの点の大きさと閃光の不透明度（数値の導出）だけ。フレームコールバックは 1 つで、プリミティブの共有値だけを書く。落ち着いたら何も書かない。
- `src/visualizer/patternState.ts`: `stipple` の状態（低・中・高の追従、膨らみの進み・時間・強さ、閃光、オンセットとキメ行の既読）。すべてプリミティブ。
- `src/visualizer/registry.tsx`: `stipple` を登録（`budget` と `plateBudget`）。

数値（設計書 §9.1「点描（`stipple`）の実装」に同じ）: 点の半径 1〜2.5px、不透明度 0.4（銘板 1.25〜3px、0.5）、帯域の追従 120ms、膨らみは帯域の読みに頂点で +0.5、幅 ±0.12（約 3 段）、渡る時間は拍の周期の 0.8 倍（無ければ 400ms、200〜600ms）、拍の信頼度 0.5 未満は比例して弱める。

### 明るさ（最悪値、白い墨・黒い地の上限、375 × 667）

| | 常時 | 閃光の範囲 | 閃光の増分 |
| --- | --- | --- | --- |
| `standard`（上限 3 / 10% / 2） | 約 2.3/255 | 約 0.7% | 約 +0.7/255 |
| `plate`（上限 6 / 10% / 2） | 約 4.2/255 | 約 0.95% | 約 +1.2/255 |

点が 288 個あるので、点の不透明度は背面型の上限 0.45 ではなく 0.4 にした（0.45 だと常時 約 2.6/255 で、閃光を重ねたときの余裕が小さい）。閃光は膨らみが通る段（一度に最大 7 段 × 12 点）の点に重ねる点だけで、面は塗らない。盛り上がりは膨らみの強さだけを最大 1.35 倍にし、半径の上限 2.5px と閃光の不透明度は変えないので、最悪値は変わらない。

### 判断

- **検討書を読めなかった.** `~/workspace/projects/musicage-review/effects-study.md` の `stipple` の項は、今回も読み取りが許可されず開けなかった。設計書 §9.1 の表の定義と 15b の設計メモ（`docs/15b-design-fable.md` §3.4）から実装し、上の数値は実装者の初期値。検討書の推奨と違えば合わせて直す。
- **閃光の描き方.** 15b の設計メモは「accent は使わず、膨らむ墨の面積を閃光として申告する」だったが、その後の設計書（15d-3）は `stipple` の閃光を `accent` の props（舞台が渡す閃光の色）で描くと決めている。設計書に従い、膨らむ段の点に同じ大きさの点を閃光の色で重ねた。重ねる点の不透明度は拍から時定数 120ms で減衰（`pulse` と同じ）し、膨らみそのものは墨のまま最後まで渡る。
- **膨らみの入りと抜け.** 15b の設計メモは膨らみの頂点を最下段 → 最上段（0 → 1）で動かしていたが、それだと最初と最後の段が満ちた状態でいきなり現れ・消える。頂点を最下段の下 0.12 から最上段の上 0.12 まで動かした。
- **切り抜き.** 依頼どおり `ripple` と同じ扱い。格子全体を描き、舞台の共通の切り抜き（E3 のぼかし）が行の周りを消す。15b の設計メモの「切り抜きの中の点を配列から除く」は採らなかった（縁が硬くなり、行替わりの「閉じて開く」にも乗らない）。
- **渡る時間の下限 200ms.** 15b の設計メモには上限 600ms だけがあった。速い曲（周期 250ms 未満）で 1 フレームに膨らみが 2 段以上飛ばないよう、下限を置いた。
- **無音.** 新しい膨らみは起こさず、渡っている途中の膨らみは渡り切る（`ripple` の輪が寿命まで広がるのと同じ考え。途中で凍ると故障に見える）。
- **代役の表.** `NAMEPLATE_STAND_IN` の `stipple` → `bars-bold` と仕組みは残した。`planStageVisualizer` はもともと本来のレンダラを先に探し、無いときだけ代役を見る作りなので、登録しただけで `stipple` は自分で描かれる。表は本来のレンダラが欠けたときの備えとして残し、コメントとテストをその前提に直した（以前の `ring` / `curtain` の行は外したが、今回は全部の行を外すと仕組みのテストが空になるため、1 行残した）。

### 書き換えたテストと理由

| テスト | 変更 | 理由 |
| --- | --- | --- |
| `src/visualizer/patterns/__tests__/stipple.test.ts`（新規） | 配置、帯域の向き、半径の上下限（壊れた値・盛り上がり込み）、膨らみの入りと抜け・1 回だけ・やり直し・渡る時間、閃光の減衰、盛り上がりとキメ行、無音で落ち着く、フレームの打ち切り、壊れた状態、見た目、最悪値（3 画面 × 2 段階）、最悪値が実際の描画を下回らない | 新しい純関数 |
| `src/visualizer/patterns/__tests__/PatternRenderers.test.tsx` | `stipple` の部品テスト 5 件（24 段 × 12 点、無音で最小の点、閃光の重ねは暗い、減速表示、版面なし、切り抜きがあっても格子全体と二重に掛けない不透明度、銘板） | 新しいレンダラ |
| `src/__tests__/workletSafety.test.ts` | `stippleFrame`（リンク無し＝省略できる引数を省いた呼び方）ほか 7 つのワークレットを UI ランタイムの再現で実行 | ビルド 21 の型の不具合を新しいワークレットでも検査する。静的走査（`scripts/scanWorklets.js`）は `src/` 全体を見るので自動で対象に入る |
| `src/typesetting/__tests__/stageEndurance.test.tsx` | 1 曲通し・銘板の各パターンで、そのパターン自身のグループ（`pattern-…-<key>`）が描かれたことも確かめる | `stipple` は以前から対象のキーに入っていたが、`bars` / `bars-bold` に化けたまま通っていた。化けていれば落ちるようにした |
| `src/visualizer/__tests__/discipline.test.ts` | 登録済みが 8 つ全部であること。閃光を持つのは `bars-bold` / `ripple` / `stipple` | `stipple` の登録 |
| `src/visualizer/__tests__/platePresence.test.ts` | 登録簿の `stipple` の `budget` / `plateBudget` がパターン自身のもの | 同上 |
| `src/visualizer/__tests__/patterns.test.ts` | 「`stipple` だけ描けない」を「全部描ける」に。描けないときの `bars` への落ち方は、項目を一時的に外して確かめる形に。実際の登録簿で `stipple` が同期歌詞・銘板・間奏で自分で描かれる。代役のテストは「`stipple` が無い登録簿」の想定に名前を改めて残した。銘板で見える種類を 7 から 8 に。間奏で `stipple` が版面を保つ（時計を出さない） | 同上 |
| `src/typesetting/__tests__/LyricStage.test.tsx` | 銘板の代役のテストは `stipple` の項目を外してから確かめる形に（`afterEach` で戻す）。銘板と同期歌詞の舞台で `stipple` が自分のレンダラで描かれるテストを追加 | 同上 |

### 変更ファイル

- 新規: `src/visualizer/patterns/stipple.ts`、`src/visualizer/patterns/StipplePattern.tsx`、`src/visualizer/patterns/__tests__/stipple.test.ts`
- 変更: `src/visualizer/patternState.ts`、`src/visualizer/registry.tsx`、`src/visualizer/patterns.ts`（代役の表のコメントだけ）
- テスト: 上の表のとおり
- 設計書 §9.1（「点描（`stipple`）の実装」、閃光の項の注記）、§9.5 の状態の表、§9.6（見た目・最悪値の表、代役、設計者の判断）、改定履歴。この記録

### 検証

- 監督側検証（2026-12-11夜）: `npm run typecheck` 通過。全テストは初回 1442/1443（`patternStore.test.ts` が規則の版 3 を固定したままだった。Astra が版 4 に追随させて修正）、再実行で 83 スイート / 1443 件すべて通過。

### 実機で確認すること（`stipple`）

- 高域の明るい曲で `stipple` が出る（設定シートの開発用表示でキーを確かめる）。同期歌詞の舞台と銘板の両方で、`bars` / `bars-bold` ではなく点描になっている。
- 静止時（半径 1px、0.4。同期歌詞の舞台では 0.6 倍）の網点が見えるか、うるさくないか。
- 拍ごとの膨らみが下から上へ渡るのが見えるか。160 BPM 以上でせわしなく見えないか（渡る時間の下限 200ms）。閃光の色（墨と accent の中間、盛り上がりで accent）が点滅に見えないか。
- 同期歌詞の舞台で、行の周りの点がぼかしの縁で自然に消え、滲み出すように戻るか。
- 銘板で、点が曲名の後ろで読みを邪魔しないか。
- fps 55 以上（`Points` 48 個。段ごとに導出が 2 つ）。10 分置いて発熱が気にならないか。

## 2026-12-12　別アプリからの復帰時に曲を照合し直す（ビルド24の報告）

開始要求中に前景を離れると再開予約が消え、再開の失敗時にも次の復帰で試せなかった。耳が正常に戻った場合にも、追従には復帰を知らせる合図がなかった。耳の再開予約を成功またはマイク許可拒否まで保持し、前景に戻るたびに 1 回試すようにした。

自動読み取りがオンで前景を 10 秒以上離れた場合、耳が聴けるようになったら拍を待たずに照合する。10 秒は通知を数秒確認するたびに問い合わせるのを避けつつ、別アプリで曲を替えて戻った場合を拾うための初期値。iOS の inactive → background は一続きの離席として数える。復帰照合も既存の結果処理を通り、巡回は照合終了時刻から、推測は既存の待ちと終了後 20 秒のうち遅い方から再開する。

### 実機で確認すること

- マイク開始中にアプリを切り替え、戻ると聴取が始まるか。再開失敗後は、次に戻ったときに操作なしで再開するか。
- 自動読み取りオンで 10 秒以上離れ、その間に曲を替える。戻ると巡回を待たずに照合し、別曲の確定で舞台が替わるか。同じ曲を流した場合は演出をやり直さず同期位置だけが戻るか。
- 数秒だけ通知を確認した場合と、自動読み取りをオフにして長く離れた場合、復帰を理由とする照合が出ないか。

実装側の検証は型検査通過、関連 5 スイート 150 件すべて通過。全体テストと実機確認は未実施。

## 2026-12-12　第2波・段2セッション1　登場3件

横組み1行のキメ行に巻き開き、装飾のない通常行に下線から立つ登場、漢字・かなが各2字以上の通常行に字種別の登場を加えた。開発用フィクスチャの部品切替でも3件を選べる。

### 変更ファイルと判断

- 語彙・検証・選択は `src/direction/` の `types.ts`、`validateDirection.ts`、`lineTraits.ts`、`ruleBasedDirector.ts`。セクションの登場候補と重みは既存の `ruleBasedDirector.ts` にある。`palettes.ts` は配色を担当する。
- 描画は `src/typesetting/` の `motion.ts`、`lineParts.ts`、`LineParts.tsx`、`GlyphLayer.tsx`、`GlowLayer.tsx`、`LyricStage.tsx`、`fitGuard.ts`。巻棒とクリップは掛け軸と共通化した。横組み20字以下を1行の候補とし、実際の組版で折り返せばフェードに切り替える。装飾と下線が同時に指定された場合もフェードに切り替える。
- 英数字主体の行では従来の登場3種を優先する。横組み・四隅で下線と競合する `track-in` の重みを1.05倍に調整した。セクションの候補で直近2行と異なる登場が下線だけなら、装飾を `none` にしてその登場を使う。
- テストの変更は `partCounts.test.ts`、`validateDirection.test.ts`、`forcePart.test.ts`、`lineParts.test.ts`、`motion.test.ts`、`GlyphLayer.test.tsx`、`LyricStage.test.tsx`、`fitGuard.test.ts`、`workletSafety.test.ts`。仕様書 §9.2 の実装状態と §9.3 の選択規則にも反映した。

### 架空曲の束での出現数

12曲・156表示行（再現行を含む）で `unroll` 4回、`under-lift` 11回、`kanji-first` 13回。各曲の欄は部品の種類数を示す。

| 曲 | repeatMode | 表示行 | 入り方 | 退場 | 保持 | 装飾 |
| --- | --- | --- | --- | --- | --- | --- |
| sections-chorus | promote | 19 | 6 | 1 | 3 | 5 |
| run-on | promote | 16 | 4 | 1 | 2 | 4 |
| latin | replay | 15 | 4 | 2 | 2 | 4 |
| kanji-short | promote | 15 | 3 | 2 | 2 | 4 |
| exclaims | promote | 14 | 6 | 1 | 3 | 5 |
| long-lines | replay | 9 | 4 | 2 | 2 | 3 |
| hiragana | replay | 12 | 4 | 1 | 2 | 4 |
| tiny | replay | 5 | 3 | 1 | 1 | 3 |
| chant | promote | 11 | 6 | 3 | 5 | 5 |
| blank-heavy | replay | 9 | 4 | 3 | 3 | 4 |
| mincho-ballad | replay | 13 | 4 | 1 | 2 | 5 |
| two-hooks | promote | 18 | 7 | 2 | 4 | 5 |
| 平均 | | | 4.58 | 1.67 | 2.58 | 4.25 |

- 登場　print 38、kanji-first 13、trace 26、drop 15、under-lift 11、gather 5、fade 18、slide 8、rise 2、cut 4、unroll 4、track-in 4、kakejiku 7、track-out 1
- 退場　auto 146、proof-delete 7、condense 3
- 保持　breathe 75、still 19、pulse 17、drift 32、shake 8、furin 5
- 装飾　colophon 11、none 78、grid 13、frame 11、numeral 13、seigaiha 8、rule 8、circle 14

### 実機で確認すること

- 横組みのキメ行で、静止した字が左から巻棒に沿って現れるか。速い拍で2拍以内に開き、停止後200msで棒が消えるか。
- 下線と右の縦罫の両方で、中央から引く1pxの罫、そこから立つ字、罫の消え際が見えるか。影やグローが罫を越えて先に見えないか。
- 漢字・数字が先に着き、かな・約物がひとまとまりで続くか。縦組みでも読みやすく、拍頭のグローが字から離れないか。
- 「視差効果を減らす」で最初から全文が読めるか。通常設定で3件を続けて表示してもフレーム落ちやworkletの例外が出ないか。

### 実装側の検証

`npm run typecheck` 通過。関連12スイート429件が全件通過した。対象は partCounts、ruleBasedDirector、lineTraits、validateDirection、forcePart、fitGuard、lineParts、motion、motionParts、GlyphLayer、LyricStage、workletSafety。初回に検出した英字行の候補とセクションの種類数のずれは選択側で修正した。最終集計では偏り40%上限、強い動きの温存、決定性も通過。舞台テストでReanimatedの描画中の共有値読み取り警告は出ている。全体テスト・実機確認は未実施。


## 第2波・段2セッション2　退場3件（2026-12-12）

- 横組み・縦組みとも、`under-sink` は塊の下の横罫を境に字が沈む。§2.3 の「罫は横のまま」に合わせ、横組みの `under-lift` の時間進行を退場の長さに合わせて反転した。
- `key-last` は強調文字に漢字を含む4字以上の行で、前半と後半に分けて字を薄める。`to-dot` は6字以内の通常行で、字の中心に2pxの点を残し、最後の25%で消す。各退場は480msを上限に、拍が速ければ1拍に縮める。
- `exitForEntrance` はセッション1の既定のフェードを維持した。`under-lift` から毎回同じ退場にすると、セクションのパレットや新奇性を通さずに対が出てしまう。対の選択には設計どおり×1.3の重みを使い、`key-last` と `to-dot` は本文の適合条件を通す。
- 開発用フィクスチャの `PART X` から3件を指定できる。表示時間の92%ゲートと文字の適合条件は強制表示時も適用する。

### 架空曲の束での出現数

12曲156表示行。`under-sink` 4回（うち `under-lift` との対が2回）、`key-last` 12回、`to-dot` 8回、`proof-delete` 4回、`condense` 2回、`auto` 126回。1曲あたりの退場の種類数は平均1.67から2.50になった。登場・保持・装飾の部品別出現数はセッション1の表と同じ。

| 曲 | repeatMode | 表示行 | 入り方 | 退場 | 保持 | 装飾 |
| --- | --- | --- | --- | --- | --- | --- |
| sections-chorus | promote | 19 | 6 | 3 | 3 | 5 |
| run-on | promote | 16 | 4 | 1 | 2 | 4 |
| latin | replay | 15 | 4 | 2 | 2 | 4 |
| kanji-short | promote | 15 | 3 | 2 | 2 | 4 |
| exclaims | promote | 14 | 6 | 2 | 3 | 5 |
| long-lines | replay | 9 | 4 | 2 | 2 | 3 |
| hiragana | replay | 12 | 4 | 2 | 2 | 4 |
| tiny | replay | 5 | 3 | 2 | 1 | 3 |
| chant | promote | 11 | 6 | 4 | 5 | 5 |
| blank-heavy | replay | 9 | 4 | 3 | 3 | 4 |
| mincho-ballad | replay | 13 | 4 | 2 | 2 | 5 |
| two-hooks | promote | 18 | 7 | 5 | 4 | 5 |
| 平均 | | | 4.58 | 2.50 | 2.58 | 4.25 |

### 実機で確認すること

- 横組みの `under-lift` → `under-sink` がくどく見えないか。縦組みも含め、文字や影が罫を越えて残らず、最後に罫が中央へ消えるか。
- キメ行の後半に残った強調文字が、別の語に読めないか。
- `to-dot` の点が各字の中心に収まり、約物「・」と紛れないか。速い拍でも本文から点への移行がちらつかないか。

## 段2セッション4（2026-12-13）背景パターン「雨」

- キーは `rain`。着水点は曲の seed と雫の通し番号で決まる。キックで 1〜3 個、120ms で落ちて輪になり、落下開始から 1.6 秒で消える。キメ行の着地とキックの重複抑制、4 枠の寿命管理、輪の半径・減衰は `ripple` の仕組みを使う。盛り上がりは雫の数に反映する。
- 規則の版を 4 から 5 に上げた。90 BPM 未満かつ低エネルギーで、先にある帯域・拍の条件に当たらない行を `tatewaku / wave / rain` の 3 候補にした。雨を選ぶ機会を静かな曲に絞り、既存の静かな表現にも同じ重みを与える。版 4 の選択は再観測する。
- 雫と輪を合わせて最大 4 個、各要素の不透明度は背面上限の 1/4。落下中の雫だけを閃光色で描く。375 × 667 での閃光の面積は 0.021% 未満、銘板でも平均増分は +0.008/255 未満。同期歌詞には共通のぼかし切り抜きを適用する。銘板では線幅を 1px から 2px に上げ、動きを減らす設定では seed で決まる位置に静止輪を 2 本描く。
- 検査範囲は純関数、規則の版と到達性、標準・銘板の光量、静止描画、worklet の走査と擬似 UI 実行、全キーを巡る舞台耐久検査。

型検査は通過。visualizer・workletSafety・stageEndurance は 18 スイート 325 件、LyricStage・PatternRenderers の実行は 2 スイート 175 件が通過（描画スイートは両方に含む）。全テストと実機確認は監督側。

### 実機で確認すること

- 小音量でも雫が拍に乗って見え、盛り上がりで数が増えるか。単一中心の波紋と見分けられるか。
- 行替わりで輪がぼかし縁から自然に現れるか。銘板で雫が曲名の読みを邪魔しないか。
- 動きを減らす設定で輪が止まり、舞台をまたいでも同じ曲の雨に見えるか。

## 段2セッション5（2026-12-13）背景パターン「ランタン」

- `lantern` を背面に登録した。版面の中央より少し下に、暖かい芯から琥珀色の滲みへ落ちる灯りを1つ描く。曲の seed でゆらぎの位相を決め、エネルギーと拍を 850ms の一次遅れで受ける。時刻・包絡は曲単位の共有値で持ち、無音で弱い光に収束する。動きを減らす設定では一定の弱い光で静止する。
- 規則を版5から版6へ更新した。従来の遅く静かな行のうち、低域優位で先行する拍条件に当たらない曲を暖かめと見なし、雨の候補枠をランタンにした。均衡した曲では湿り気を表現する雨の枠を保った。立涌と波形の割り当ては両方で各3分の1。先行する行と最終行の候補は従来どおりで、`bars` は観測中の仮表示となる。版5以前の選択は再観測する。
- 琥珀色の局所照明を §9.1 の線・点の規則の例外として記録した。拍の影響も包絡に含め、専用の閃光・キメ行の増光・盛り上がりによる増幅は設けなかった。白い灯りを仮定した画面平均の上界は 375 × 667 で標準 +0.74/255 未満、銘板 +1.13/255 未満。同期歌詞と間奏では雨・波紋と同じぼかし切り抜きと減光を適用する。

型検査は通過。Jest は `npm test -- --watchman=false` で全85スイート・1,513件が通過した。同期歌詞・銘板の舞台耐久検査、減速表示での静止、worklet の走査と擬似 UI 実行を含む。実機描画は未確認。

### 実機で確認すること

- 小音量でも琥珀色の芯と柔らかな滲みが見え、拍で急に点滅せず、音の強さに遅れて明るさと範囲が変わること。
- 同期歌詞では行替わりのぼかし縁から自然に滲み、銘板でも曲名の読みやすさを保つこと。間奏や無音をまたいでも急に跳ねないこと。
- 動きを減らす設定で弱い灯りのまま静止すること。iPhoneの実描画で fps 55 以上を保つこと。

## 12月13日報告の不具合調査

- 「唱」の切り分けでは、縦組みの回転字が正方形セルに収まらない経路を確認した。同梱の Dela Gothic One の W は送り幅が 1.096em、輪郭の横幅が 1.016em あり、架空の英日混在行で回転後に隣の W の輪郭範囲に食い込んだ。回転字の縦方向のセル長を送り幅以上にし、字送りと折り返し、配置、版面の境界に同じ長さを使う。
- 英語行と日本語行の交代では、間隔が 1.28 秒でも 4 秒でも前行は次行の開始から退場する。両方の行が短時間描かれるのはハンドオーバーの動作。報告時の画面で切替中の重なりと単一行内の衝突のどちらが起きたかは未確認。
- 「スプリット」の切り分けでは、認識済みでも背面型のイントロと明示的な空行では時計とともに楽曲情報が消えることを再現した。既存の下端キャプションを時計とは独立に描けるようにし、背面型の間奏でもアーティストと曲名を出す。足元型は従来どおり時計とキャプションを描く。約19秒の時刻差だけでは空行扱いにならず、空行のタイムスタンプがなければ前行が残る。
- Swift 版にも縦組みのセル計算と背面型間奏で同じ描画経路がある。別のワークスペースの書き込み権限と Swift/iOS の検証環境がないため、今回は Expo 版に適用した。

`npm test -- --watchman=false` は85スイート・1,518件が通過。型検査と `git diff --check` も通過した。実機描画は未確認。

### 実機で確認すること

- 「唱」で重なりを見つけたら、時刻とともに、行替わりの瞬間か単一行を表示している間か、横組みか縦組みかを記録する。幅広の英字を含む縦組みで字が離れ、行替わりで退場と登場が自然に続くかも確認する。
- 「スプリット」を認識後、最初の行までと約19秒の区間で、選択中のパターン、歌詞行の有無、下端の曲名とアーティストの表示を確認する。

## 第2波・段3 セッション1（2026-12-20）配置軸と大字挟み

- 本人承認に基づき、仕様 §4・§9.2・§9.3 と `LineDirection` に `layout` を追加した。入力は `plain`、`key-split`、`half-vertical` を受理する。省略時と未実装の `half-vertical` は通常組版で描く。
- 大字挟みは強調に含まれる最初の漢字を 2 段上（最大 `xl`）、前後を 1 段下（最小 `xs`）にする。横は基線、縦は中心線を揃える。字送りの詰めと和欧間隔は使い、字の大きさは段で固定する。大字を含む外接矩形を切り抜きに渡す。1 行または 1 列に組めない場合や実寸が印刷領域を越える場合は通常組版に戻す。
- 拍頭グローは大字 1 字に掛かる。グローは字と同じ大きさの複製に最大 8 px の既存のぼかしを掛ける。幅 390 px で最大の字は `390 × 0.16 = 62.4 px`。左右にぼかし半径を 1 つずつ加えた名目幅は `78.4 px` で、同じ字を `xl` で強調したときと等しい。
- 選択は、連続キメの先頭に当たり、3〜9 字、強調に漢字があり、行の大きさが `xl` より小さい行を対象とする。再登場を重くし、seed と行番号から順位を決める。完全再現では初出の演出がキメ扱いでない再登場へ移るため、反復する本文の初出も候補から外した。表示行の 40% 以下に抑え、既存の部品の選択や `xl` 予算は従来どおりに計算する。開発フィクスチャでは `PART L key-split` で指定できる。
- 出現数の判断。既存の架空曲束にはキメ行がない曲、強調に漢字がない曲などが含まれる。曲束の性格と適合条件を保つため、束全体と適合候補がある各曲での出現、全曲で 40% 以下、キメ行以外での不出現を検査する。

架空曲束 12 曲の計 156 表示行のうち、`key-split` は適合候補のある 4 曲で 9 回。曲別では `sections-chorus` 1/19、`exclaims` 5/14、`chant` 2/11、`two-hooks` 1/18。他の 8 曲は 0 回。最多は 35.7%。1 曲あたりの種類数の平均は、入り方 4.58、退場 2.50、保持 2.50、装飾 4.25、配置 1.33。

`npm run typecheck` は通過。変更箇所に対応する Jest 5 スイート 81 件はすべて通過。広めの関連テストでは `LyricStage.test.tsx` の印刷領域テストが既定の 5 秒でタイムアウトし、広範囲の実行は最終集計を確認できなかった。同スイートの再実行では 144 件が通過し、歌詞カードの表示遷移 4 件が 5 秒でタイムアウトした。舞台スイートは未通過。全スイートと実機は未検証。

### 実機で確認すること

- 開発フィクスチャで縦組みと横組みを見て、中心線・基線が揃い、大字がキメとして読めるか。幅の狭い端末や装飾で空きが減った場合は、通常組版への切り替えと読みやすさを確認する。
- 背面型で、大字と行替わりのぼかし縁の位置を確認する。盛り上がり中の拍頭に大字だけが光り、既存の `xl` 強調と比べて光が目立ちすぎないかを見る。

## 第2波・段3 セッション2（2026-12-20）縦横混植

- `half-vertical` は、中央に最も近い句読点・空白の後ろか、漢字の直後にある助詞の後ろで折る。同距離なら早い位置を採る。横の行と縦の列は同じ微細組版で組み、折れ目に字間の呼吸のための間隔を 0.3em 取る。外接矩形には縦の句読点や回転した字の実寸も含める。印刷領域に入らない行は通常組版で描く。
- 既存スロットを決めた後で適合ゲートを掛け、seed と行番号による順位でセクションに 1 行まで選ぶ。完全再現の曲では、初出の混植が別セクションの予算やキメ行の規則に持ち越されないよう、反復する本文を候補から外す。開発フィクスチャの `PART L half-vertical` で指定できる。
- 架空曲束には全行が 5 字以内の曲がある。適合条件と既存の曲束を保ち、束全体での出現と、各曲の適合するセクションで 1 回ずつ、その他のセクションでは 0 回であることを検査する。

架空曲束 12 曲の計 156 表示行のうち、適合候補のある 9 曲で 17 回。曲別では `sections-chorus` 3、`run-on` 2、`exclaims` 1、`long-lines` 1、`tiny` 1、`chant` 2、`blank-heavy` 2、`mincho-ballad` 2、`two-hooks` 3。

`npm run typecheck` と、割り目・組版・部品・演出選択・開発フィクスチャ周辺の Jest 14 スイート 344 件が通過。組版周辺をまとめた広範囲の実行は集計前に打ち切った。全スイートと実機は未検証。

### 実機で確認すること

- `PART L half-vertical` で横の行から縦の列への読む順に迷わないか、字間の呼吸で折れ目が詰まったり離れすぎたりしないかを見る。
- 背面型の切り抜きと、校正線や下線への退場が L 字全体に合うかを見る。四隅に置いた行で奥付と青海波が重ならず、幅の狭い端末で収まらないときに通常組版へ戻ることも確認する。

## 第2波・段3 セッション3（2026-12-20）下線の成長

- `under-grow` を保持の候補表、指示の型と検証、舞台の描画、開発フィクスチャの `PART H under-grow` に追加した。段3の大字挟み、縦横混植、下線の成長の3件が実装で揃った。
- 罫は塊の下の1px、曲の基本の墨・不透明度0.6。保持の開始から1.2秒間だけ中央を固定して幅60%から100%まで伸びる。短い行でも同じ速度で、モーション低減時は全幅で静止する。`under-lift` と組む場合は登場時の罫を60%の幅で受け継ぎ、`under-sink` へ渡す場合は退場開始時の幅を保ってから閉じる。罫が拍で伸縮しないよう、舞台での表示中と罫を受け継いだ退場中はカメラの拡縮を休む。
- 実際に選ばれた装飾と入り方からセクションの保持を採点する。横組みかつ無装飾の行を重み1.0で数え、`under-lift` は1.25倍。適合しない行のセクション保持は `still`。別の行が混植の条件を満たしていても、セクションに成長罫があれば `half-vertical` は選ばない。
- 架空曲束12曲の156表示行を集計し、`sections-chorus` の1行に出現した。既存の装飾と横組みの選択結果では `tiny` と `chant` に無装飾の横組み候補がない。適合条件と曲束を保ち、設計 §5 の束全体での出現を検査した。各曲で1回以上という出現条件は未達。

`npm run typecheck` が通過。演出選択・フィクスチャの12スイート169件、組版・モーションの5スイート195件、舞台で罫に絞った7件が通過した。舞台全体を含む広範囲の実行は集計前に打ち切った。全スイートと実機は未検証。

### 実機で確認すること

- `PART H under-grow` で長短の行を見比べ、左右対称の線が同じ速度で伸び、全幅で止まることを確認する。歌詞の進行バーや擬似同期に見える場合は採用から外す。
- 横組み・無装飾で `under-lift` と `under-sink` を組み合わせ、罫の明るさと位置が途切れず、短い行でも退場の頭で幅が飛ばないことを確認する。モーション低減時の静止表示も見る。

## 背景パターン追加 セッション1（2026-12-20）疎密の波

- コンセプトアートの水平罫と詰まった帯を `squeeze` として追加した。水平罫12本の長さ、太さ、不透明度を保ち、舞台時計と拍グリッドから求めた位相で、詰まった帯を下から上へ1拍に1回渡す。上下の余白を含む間隔の合計を版面の高さに揃える。無音、拍グリッドなし、減速表示では等間隔で静止する。同期歌詞と間奏では雨・ランタンと共通のぼかし縁を使う。
- 選択表の「それ以外」と観測不足時の代替に1枠を追加した。既存4候補と新候補に1枠ずつ割り当て、既存候補の減り幅を各5ポイントに揃える。間隔で拍に応える図柄を加えつつ、先に当たる行の条件と候補は従来どおりにした。地の `bars` は仮表示に使う。選択規則は版7とし、背景パターン追加セッション2〜4でもこの版を使う。
- 標準は1px・不透明度0.45。375px幅で +2.06/255、検査に使う最大430px幅を375 × 667で評価すると +2.37/255。銘板は2px・不透明度0.55で約 +5.79/255。銘板の不透明度0.6では約 +6.31/255となるため、0.55を採った。拍による追加光量は0。

型検査が通過。ビジュアライザ全体と workletSafety は Jest 19 スイート328件が通過し、変更箇所に絞った再実行も7スイート166件が通過した。stageEndurance は銘板の不透明度調整前に開始した全26件が通過し、調整後も疎密の波に絞った4件が通過した。リポジトリ全体の Jest と実機は未検証。

### 実機で確認すること

- 複数のテンポで疎密の帯が1拍に1回だけ下から上に渡るか、拍の再推定時に目立つ跳びがないかを見る。無音、拍グリッドが取れないとき、減速表示では等間隔で静止することを確認する。
- 同期歌詞の前後で水平罫がぼかし縁から滲み出し、文字の読みを邪魔しないかを見る。銘板の曲名、間奏、最小画面での見え方と fps 55 以上も確認する。

## 背景パターン追加 セッション2（2026-12-20）干渉縞

- `moire.ts` と `MoirePattern.tsx` を追加した。seed で中心と間隔が決まる同心円を各10本描く。片方の中心を12秒周期で左右に最大0.8px動かし、拍の位相に応じて最大0.2pxの移動を重ねる。無音と減速表示では seed の位置で静止する。同期歌詞と間奏では波紋・雨と同じぼかし縁と0.6倍の減光を適用した。
- **選択の判断。** 拍に輪郭が応える円環スペクトラムに加え、常に見える緩やかな縞を、低エネルギー・帯域均衡・拍が安定した中速の曲で候補にする。既存の最終行からこの条件だけを分け、元の5候補と干渉縞に同じ1枠ずつを割り当てた。既存候補はこの条件に限って各20%相当から約16.7%相当になる。速い曲や高域優勢の曲の円環、遅く静かな曲の雨とランタン、観測不足時の代替は従来の候補を使う。版7で保存済みの選択は再観測の対象外。
- **描画値の判断。** 標準は線幅1px・不透明度0.14、銘板は1.25px・0.17を初期値とした。375 × 667 で全周を含む白換算の画面平均寄与は標準約 +1.28/255、銘板約 +1.95/255。拍の閃光面積と増分は0。キメ行や盛り上がりでの増幅は設けず、拍への応答は最大0.2pxの位置変化に揃えた。
- 中心・間隔の決定性、線が重なったときの不透明度、レジストリの光量、選択の到達可能性、worklet の変換済みコード、同期歌詞・銘板での描画と減速表示を検査に含めた。設計書 §9.1・§9.5・§9.6 を更新した。

型検査は通過。ビジュアライザと workletSafety は20スイート337件、stageEndurance の干渉縞に絞った実行は4件が通過した。

全体の Jest は再実行で1579件通過、4件失敗。stageEndurance は全30件通過した。残った失敗は `LyricStage.test.tsx` の縦組みの前後行と圏点の座標、および銘板から歌詞カードと長文の歌詞カードから別曲への遷移テストのタイムアウト。初回の銘板の光量比の失敗は標準の不透明度を0.14に調整し、再実行で通過した。

### 実機で確認すること

- 小さいiPhoneでも輪の交差が縞として見え、静かな動きと拍へのかすかな応答が意図どおりかを見る。減速表示と無音では静止することを確かめる。
- 同期歌詞と間奏でぼかし縁から自然に滲み出すこと、銘板で曲名とアーティスト名が読みやすいこと、行替わりを含めて55fps以上を保つことを確かめる。

## 段3の座標回帰の修正（2026-12-20）

- **前後行。** 段3 セッション2で、仕様 §9.3 規則4に従ってテストの架空行にも `half-vertical` が選ばれるようになった。テストは向きだけを縦にしており、§9.2 の L 字全体の外接矩形を使う組版が残った。前行に使える右側の幅は約28pxで、横に置くために必要な51.1pxを下回り、既存の上側配置に切り替わった。通常の縦組みでは約125px空く。テストで `layout: 'plain'` を明示し、右上・左下と28pxの座標条件をそのまま検証した。
- **傍点。** 同じくセッション2で、字ごとの向きに応じて横組み部分の傍点が字の上に付くようになった。版面の余白計算は行の縦組み指定で右側だけを確保していたため、上端99pxに対して傍点の上端が91.278pxになった。`Ornaments.tsx` の `lineArea` で縦横混植の傍点に上側と右側の余白を確保した。通常の横組み・縦組みと、両方の組に傍点が付く混植を `LyricStage.test.tsx` で明示し、傍点の四辺が版面に入ることを検査する。このフィクスチャの保持は `breathe` で、セッション3の `under-grow` は原因から外れる。

修正前は `LyricStage.test.tsx` で2件失敗・149件通過。修正後は型検査が通過し、同スイート単独で152件、指定の関連スイートと大字挟み・縦横混植・背景2種の計13スイートで333件、Jest 全体の89スイートで1584件が通過した。

### 実機で確認すること

- 小さい iPhone で、右上寄せの縦横混植の傍点が横の行の上と縦の列の右に収まることを確認する。通常の縦組みと混植を見比べ、前後行が版面内で読み取れることも確認する。

## 背景パターン追加 セッション3（2026-12-20）墨流し

- `suminagashi.ts` と `SuminagashiPattern.tsx` を追加し、暗い地に4本ずつ三束の渦を描く。seed から位置・大きさ・向き・位相を決め、曲単位の時刻で48秒周期の移動と回転を掛ける。毎フレーム更新するのは UI スレッド上のグループの変形だけ。拍への反応は設けない。無音ではその位置で止まり、減速表示では seed の初期位置に静止する。
- 選択表は拍が不安定な行の手前に、90 BPM 未満・−58 dBFS 未満・低域優勢に限った行を追加した。低域優勢と拍の緩さを静かな重さの目安とする。この範囲だけ波形と立涌に墨流しを加え、3候補に同じ1枠ずつを割り当てる。暖かいランタンは低域優勢で拍の安定度が中程度の曲、湿り気のある雨は帯域が均衡する静かな曲の候補に残る。選択規則は版7。`bars` は仮表示で、最終候補には入らない。
- 水面は既存の暗い地を使い、線だけを加える。375 × 667 で全12本の白換算寄与は、標準で +1.074/255 未満、銘板で +1.682/255 未満。制御多角形で全曲線の長さを上から押さえ、丸い端も含めた。線の面積の上界は標準1.84%、銘板2.45%。同期歌詞と間奏はランタンと共通のぼかし縁と0.6倍の減光を使う。
- 設計書 §9.1・§9.5・§9.6 を更新した。配置と選択の決定性、光量と面積、レジストリ、worklet、舞台の継続表示を検査に加えた。

型検査が通過。ビジュアライザと workletSafety は21スイート346件、stageEndurance は全34件が通過した。墨流しに絞った舞台の4件と、配置・面積・舞台計画の再検査28件も通過した。リポジトリ全体の Jest と実機は未検証。

### 実機で確認すること

- 小さい iPhone で、細い筋が暗い地に見え、重なりや銘板でも歌詞や曲名より目立たないことを確認する。
- 行替わりと間奏で筋がぼかし縁から自然に現れ、動きの連続性を保つことを確認する。無音と減速表示では静止を、同期歌詞と銘板では55fps以上を確認する。

## 背景パターン追加 セッション4（2026-12-20）影の舞台

- 中断時の作業ツリーには `shadow.ts`・`ShadowPattern.tsx`・`shadow.test.ts` に加え、キー、選択表、レジストリ、曲単位の包絡、歌詞行と題字の矩形の受け渡しまで入っていた。既存の描画を引き継いだ。琥珀色の地平をランタンと同じ850msの時定数で追従させ、字の外接矩形の下辺から向きと長さが seed で決まる影を5筋伸ばす。間奏は灯りのみ、減速表示は弱い灯りと静止した影を描く。
- **判断。** 低域優勢を暖かみ、中速・中エネルギーと中程度の拍の安定度を開けた構図の目安とした。従来は最終行に当たっていたこの条件で、既存5候補と影の舞台に1枠ずつ配る。速く安定した曲の地形走行、遅く静かで暖かな曲のランタンは既存の行で選ぶ。選択規則は版7。
- **輝度。** 琥珀の楕円を白換算した上界は375 × 667で標準 +1.218/255 未満、銘板 +1.876/255 未満。黒い影は光を減衰させ、拍の閃光は設けない。同期歌詞と間奏はランタンと共通のぼかし縁と0.6倍の不透明度、銘板は題字を起点とする。
- 銘板での常時寄与を標準の1.5倍超にする既存の検査に合わせ、標準の地平の縦半径を36pxから33pxに絞った。銘板は42pxで、光量上界は標準の約1.54倍になる。
- **切り替え。** 同じ舞台で `landscape` と `shadow` を直接交代させる場合は、地平が重ならないよう即時に切り替える。銘板で両方向の切り替えを検査する。
- 選択の到達可能性、両 presence のレジストリ光量、変換済み worklet の実行、歌詞の舞台と銘板の継続描画を検査に含めた。
- 設計書 §9.1・§9.5・§9.6 を更新した。疎密の波、干渉縞、墨流し、影の舞台の背景パターン4件が揃った。
- **検証。** 選択・キー・光量・worklet・影の純関数の5スイート139件が通過。標準の縦半径の調整後、`npm run typecheck`、銘板の強度を含む光量と純関数の3スイート55件、`stageEndurance` の影の舞台を対象とする6件が通過。全体テストでタイムアウトした歌詞カードの認識演出1件は、単独再実行で通過。

### 実機で確認すること

- iPhoneで横組み・縦組み・縦横混植の行と銘板の題字から影が伸びて見えるか。とくに同期歌詞のぼかし縁で影の根元が字から離れて見えないか。
- 明暗の異なるパレットで地平と黒い影が判別でき、文字を読みやすく保つか。減速表示、無音への収束、行替わりと間奏での見え方、連続描画時の fps を確かめる。

### 監督検証（2026-12-20 夜、段3＋背景パターン4件）

- 段3（layout軸＋大字挟み key-split、縦横混植 half-vertical、下線の成長 under-grow）と背景パターン4件（疎密の波 squeeze＝規則版7、干渉縞 moire、墨流し suminagashi、影の舞台 shadow）は、監督検証済み。
- 監督側で `npm run typecheck` 通過、selectPattern / discipline / patternStore / workletSafety / shadow / platePresence の6スイート156件通過、stageEndurance 40件通過、全体テスト `npm test -- --watchman=false` は91スイート1613件すべて通過。
- Codemagic は月間上限明け待ちで、ビルドは未開始。実機確認はビルド配信後。

## パターン選択の抽選化（2026-12-23 所有者指示）

- 曲が確定するたびに対応表の行の候補から抽選し、2割は `bars` 以外の全パターンから選ぶ。観測できなかった曲も最終行で同じ抽選をする。設計書 §9.1 と §9.4 決定 4 を書き換えた。
- **判断。** 曲ごとの記憶（`patternStore.ts` とそのテスト）を削除し、役目の無くなった `PATTERN_RULES_VERSION` も廃止した。フィクスチャ曲も開始のたびに選び直す。
- **判断。** 設定画面の開発用表示から規則の版を外し、候補から選んだか全パターンから選んだかを出す。区別が無いと、観測値と合わないパターンが閾値の誤りに見えるため。
- **判断。** 選び直すのは舞台の `trackId` が替わったとき。曲の途中でパターンを替えないため、同じ曲の再照合では選び直さない。そのため、別の曲を挟まずに同じ曲をかけ直しても、アプリを再起動するまで同じパターンのままになる。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 別の曲を挟んで同じ曲をかけ、`bars` に戻ってから選び直されること、パターンが変わることがあるのを確かめる。
- 再同期や自動の再照合で、曲の途中にパターンが替わらないことを確かめる。
- 設定画面の開発用表示で、「全パターンから抽選」が 2 割ほど出ることと、曲の性格と違うパターンの見え方を確かめる。

## 背景パターン「弦」（2026-12-23 所有者承認）

- `strings.ts` と `StringsPattern.tsx` を追加し、キー、レジストリ、曲単位の状態、対応表、検査に配線した。形と数値は設計書 §9.1、銘板と光量は §9.6 に書いた。
- **判断。** 弦の色は、依頼の「琥珀」に合わせて `accent` ではなくランタンと同じ琥珀に固定した。輝度の規律に例外として書いた。
- **判断。** 強い拍は、低域か中域の読みがそれまでの拍の平均以上のものとした。小節頭の推定は背面に渡っていないため使っていない。
- **判断。** 対応表では中速で安定した曲の行を3つ新設し、`strings` を 108 通りの均等な数え方で 5.3% にした（手計算。5% 以上であることは `selectPattern.test.ts` が検査する）。速くて安定した曲の行から `ring` を外した。
- コンセプトアートは読み取りが許可されず、見ずに実装した。
- 設定画面にはパターンの固定選択リストがまだ無い。`VISUALIZER_KEYS` か `WILDCARD_CANDIDATES`（`bars` を除いたもの）から作れば `strings` も自動で載る。表示名は「弦」。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- コンセプトアートと見比べ、弦の細さと濃さ、琥珀の光り方、節の速さが合っているか。同期歌詞の舞台（0.6倍）でも弦が見えるか。
- 強い拍で弾かれて見えるか、弾かれる回数が多すぎたり少なすぎたりしないか。
- 行替わりと間奏のぼかし縁、無音での静止、減速表示、銘板の曲名の読みやすさ、55fps 以上を確かめる。

## 背景パターン「雪」（2026-12-24、所有者承認 2026-12-23）

- `snow.ts` と `SnowPattern.tsx` を追加し、キー、レジストリ、曲単位の状態、対応表、検査に配線した。形と数値は設計書 §9.1、銘板と光量は §9.6 に書いた。
- **判断。** 雪片の色は墨にした（輝度の規律の「色は墨と accent だけ」のまま）。拍、キメ行、盛り上がりには応えず、エネルギーで落ちる速さだけを ±15% 変える。
- **判断。** 依頼の「既存も各 5% 以上を維持」に対し、着手時点の `rain` は 0.6%、`lantern` は 0.3% だった（108 通りの均等な数え方）。雪の追加に合わせて 2 つの候補の行を増やし、`bars` 以外の全パターンを 5% 以上にした。`snow` は 5.4%、最大は `ring` の 12.5%。割合は手計算で、`selectPattern.test.ts` が検査する。
- **判断。** 乱数の関数は `rain.ts` の `scatter` を export して共用した。
- **判断。** 銘板が標準の約1.25倍しかなく `platePresence.test.ts` で落ちたため、銘板の不透明度を奥0.52〜手前0.155に上げ、標準を奥0.35〜手前0.1に下げて約1.52倍にした。総寄与は標準 約1.31/255、銘板 約1.98/255（手計算）。標準が元の約1.53/255のままだと、銘板に約2.29/255が必要で、雪の上限 +2/255 を超える。
- コンセプトアートは読み取りが許可されず、見ずに実装した。
- 設定画面にはパターンの固定選択リストがまだ無い。`VISUALIZER_KEYS` か `WILDCARD_CANDIDATES` から作れば `snow` も自動で載る。表示名は「雪」。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- コンセプトアートと見比べ、雪片の大きさ、ぼけ、濃さ、落ちる速さが合っているか。同期歌詞の舞台（0.6倍）でも手前の大きい雪片が見えるか。
- 雪片が瞬いて見えないか。とくに版面の上下の端と、行の周りのぼかし縁を通るとき。
- 無音での止まり方、減速表示、銘板の曲名の読みやすさ、55fps 以上（ぼかした円16個を毎フレーム動かす）を確かめる。
- `rain` と `lantern` が以前より出るようになったので、当たった曲に合って見えるか。

## 背景パターン「霧」（2026-12-24、所有者承認 2026-12-23）

- `fog.ts` と `FogPattern.tsx` を追加し、キー、レジストリ、曲単位の状態、対応表、検査に配線した。形と数値は設計書 §9.1、銘板と光量は §9.6 に書いた。
- **判断。** 依頼は「常時ゆっくり流れる」だが、無音では輝度の規律（背面型は動きを止める）に従って止める。音が鳴っている間は、音量にかかわらず同じ速さで流れる。
- **判断。** 霧は面で光るので、設計書の「線と点だけ」に墨のグラデーションの例外を足した。総寄与は標準 約2.5/255、銘板 約4.0/255 で、共通の上限（3 と 6）に収まる。雪などの +2/255 には合わせていない。同期歌詞の舞台で0.6倍になっても見える濃さを残すため。
- **判断。** 対応表では、拍が不安定な曲（低域優勢を除く）と遅くて静かな曲に入れた。`fog` は 108 通りの数え方で 5.7%、最大は `ring` の 10.0%、最小は `rain` の 5.1%。割合は手計算で、`selectPattern.test.ts` が検査する。
- コンセプトアートは読み取りが許可されず、見ずに実装した。
- 設定画面にはパターンの固定選択リストがまだ無い。`VISUALIZER_KEYS` か `WILDCARD_CANDIDATES` から作れば `fog` も自動で載る。表示名は「霧」。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- コンセプトアートと見比べ、帯の厚さと濃さ、流れる速さ、月の滲みが合っているか。同期歌詞の舞台（0.6倍）でも帯が見えるか。
- 暗いグラデーションに階調の縞が出ないか。
- 音量で濃さが変わるとき、明滅に見えないか。
- 行の周りのぼかし縁、無音での止まり方、減速表示、銘板の曲名の読みやすさ、55fps 以上（大きいグラデーション8個を毎フレーム動かす）を確かめる。

## 背景パターン「月の道」（2026-12-24、所有者承認 2026-12-23）

- `moonpath.ts` と `MoonpathPattern.tsx` を追加し、キー、レジストリ、曲単位の状態、対応表、検査に配線した。形と数値は設計書 §9.1、銘板と光量は §9.6 に書いた。
- **判断。** 明滅は不透明度ではなく破片の長さで表した。「拍の閃光のほかは不透明度を音で変えない」という規律を保ち、点滅に見えないようにするため。
- **判断。** 拍では、柱の縁の破片が約0.3秒かけて伸び、ゆっくり縮む。閃光は無い。総寄与は標準 約1.24/255、銘板 約1.89/255（手計算）。
- **判断。** 銘板が標準の1.5倍に届いていなかったため、標準の線幅を上0.8〜下1.6px（下は1.8から）、不透明度を上0.41〜下0.295（0.42〜0.3から）に下げ、約1.52倍にした。銘板は線幅が上限の2px、総寄与も +2/255 に近いので変えていない。
- **判断。** 対応表では、低域が優勢な中速の曲が必ず `moonpath` を候補に持つようにした。`moonpath` は 108 通りの数え方で 5.2%、最大は `ring` の 9.1%、最小は `lantern` の 5.02%。割合は手計算で、`selectPattern.test.ts` が検査する。
- 量子化でありうる 90 通りに絞ると、`ripple` は 5.07% から 3.9% に、`bars-bold` は 4.98% から 4.0% に下がる。依頼の基準は 108 通りなので、このままにした。
- コンセプトアートは読み取りが許可されず、見ずに実装した。
- 設定画面にはパターンの固定選択リストがまだ無い。`VISUALIZER_KEYS` か `WILDCARD_CANDIDATES` から作れば `moonpath` も自動で載る。表示名は「月の道」。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- コンセプトアートと見比べ、柱の広がり方、破片の細かさと濃さが合っているか。横縞ではなく水面の光に見えるか。
- 同期歌詞の舞台（0.6倍）でも柱が見え、行が主役のままか。
- 破片の伸び縮みと拍での増え方が、点滅やちらつきに見えないか。
- 行の周りのぼかし縁、無音での止まり方、減速表示、銘板の曲名の読みやすさ、55fps 以上（24段の線を毎フレーム組み直す）を確かめる。

## 背景パターンの固定（2026-12-24、所有者指示 2026-12-23）

- 設定シートに「背景パターン」を足した。「自動」と `bars` 以外の全17パターンから1つを選び、`musicage-settings.json` に保存する。選択肢は `WILDCARD_CANDIDATES` から作るので、パターンを足せば自動で載る（表示名は `patternChoice.ts` に足す。無いと型検査で落ちる）。
- **判断。** 固定が置き換えるのは曲のパターンだけ。時計は `bars`、歌詞カードは `bars-bold` のまま（§9.1「舞台ごとの出し方」、§9.4 決定 3）。設定シートの説明にも書いた。
- **判断。** 固定中も観測と抽選は続け、「自動」に戻すとその曲の抽選結果を出す。開発用表示には、固定中は抽選を使っていないことを出す。
- **判断。** 去る側が背面型のときはクロスフェードをやめ、即時に替える。去る側は切り抜きなし・不透明度1倍で描かれるので、曲の途中で選び直すと行に重なるため（`StageVisualizer.tsx`）。`bars` から曲のパターンへのクロスフェードは変わらない。
- **判断。** 選択肢が増えて小さい画面に収まらないおそれがあるので、設定シートの高さを画面の85%までにし、見出しと「閉じる」以外をスクロールにした。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- パターンを選ぶと次の行（最長10秒）で替わり、別の曲でも確定直後からそのパターンが出ること。アプリを再起動しても選択が残ること。
- 曲の途中で背面型から別のパターンへ替えたとき、即時の切り替わりが唐突に見えないか。
- 設定シートの選択肢の押しやすさ、小さい画面でのスクロール、選択中の見分けやすさを確かめる。

## 下線の成長 `under-grow` の出現を広げる（2026-12-25 所有者指示）

- `ruleBasedDirector.ts` で、`under-grow` をセクション保持の候補から外し、曲全体から行単位で配る形に変えた。目標は表示行の8%、最低2行、上限25%。規則は設計書 §9.3 の4に書いた。描画は変えていない。
- 変更前は、曲束12曲156行のうち `sections-chorus` の1行だけだった。変更後の曲別の実測は、テストを実行できず未取得。
- **判断。** 「各曲2行以上（5行の曲は1行）」を満たすだけで束の23行（14.7%）になり、「全体の5〜12%」と両立しない。各曲の下限を優先し、束の検査は5〜16%、5〜12%は3曲をつないだ47行の曲で検査する。
- **判断。** 無装飾の横組みが足りない曲では、通常の行の装飾を外して使う。キメ行の装飾と `shake`、格上げの再登場の `pulse` は替えない。
- **判断。** 「1セクションに保持は1つ」のテストは、`under-grow` の行を除いて数えるように直した。行単位で配るため。`half-vertical` との排他は保った。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 1曲に2行以上、下線が伸びる行が見えること。続けて見ても進行バーに見えず、伸びきって止まること。
- 装飾が減って物足りなく見える曲がないか。

## デザイン仕様の数値化と設定シート（2026-12-26 所有者指示）

- 操作面の数値を `docs/design-tokens.md` にまとめ、`src/theme/tokens.ts` に定数を置いた。設定シートの余白・文字・角丸・タッチターゲットは、この定数を参照する。舞台側の描画は変えていない。
- **判断。** スイッチ単体は高さ44ptに届かないので、「曲の自動読み取り」の行全体を押せるようにした。保存の経路はスイッチと同じ。
- **判断。** 背景パターンは2列に並べ、選択中はチェック印・太字・差し色の枠で示す。チェック印は書体に字形が無い場合を避けるため図形で描いた。
- **判断。** 「閉じる」の `ChromeButton` は舞台の上の操作と共用なので変えていない。段から外れている値は `docs/design-tokens.md` の「まだ合わせていない所」に書いた。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 2列の選択肢で「円環スペクトラム」が1行で読めること。端末の文字サイズを大きくしたときは、折り返しても切れないこと。
- 選択中の項目が一目で分かり、チェック印の形と位置がおかしくないこと。
- 「曲の自動読み取り」の行のどこを押しても1回だけ切り替わり、スイッチを直接押しても二重に切り替わらないこと。VoiceOver でもスイッチを操作できること。
- 開いた直後の高さとスクロール、「閉じる」とホームインジケータの間隔。

## 舞台の上の操作をデザイントークンに揃える（2026-12-26、ビルド30）

- `ChromeButton`、`RecognitionControls`、`ListeningControls`、`MusicageApp` のワードマーク・状態・操作列を `src/theme/tokens.ts` の参照に替えた。舞台の描画と、操作列の表示・自動非表示は変えていない。`FixtureControl` は対象外。
- **判断。** ボタンの左右の内側は `sm`（12）。文字を 12 から `body`（15）に上げたので、`md`（16）では幅 320pt の画面で「歌詞を探しています…」と「設定」が並びきらないおそれがある（文字幅からの概算）。字間は 1.5 のまま。見出しの字間 2 はシートの見出し用で、ボタンに使うと幅も増える。
- **判断。** ボタンの文字は不透明度 90% をやめて `ink` そのままにした。手計算では、押している間の琥珀（`kohaku`）で約 9.9:1 になり、本文の基準 10:1 をわずかに割る。`chrome.test.ts` に、押している間の背景での検査を足した。
- **判断。** ワードマークと状態はどちらも `note`（13 / 20）。`dev` は開発用の表示だけという決まりを保った。
- **判断。** ワードマークの上の余白は 12 から 8、操作列の下は 18 から 16 にした。舞台が空けている高さ（上 28pt、下 130pt）に収めるため。
- 後回し：`src/typesetting/layout.ts` の `TOP_RESERVED`・`BOTTOM_RESERVED` のコメントと式は、古い内訳（12 + 16、18 + 48 + 16 + 48）のまま。舞台に触らない指示なので変えていない。
- `npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 「歌詞を探しています…」と「設定」が、画面の幅に1行で収まること。端末の文字サイズを大きくしたときも確かめる。
- ワードマークと状態が大きくなっても、舞台より目立たず、「MIC ERROR」「LISTENING」と重ならないこと。
- 状態の点と語の間隔、点と文字の縦の中心がずれて見えないこと。
- 操作列がホームインジケータや曲名の行に重ならず、今までどおり数秒で消えること。
- 設定シートの「閉じる」の見え方。

## 演出の強さ（2026-12-27 所有者指示、ビルド32）

- 設定シートに「演出の強さ」（控えめ / 通常 / 派手）を足した。倍率は `src/settings/intensity.ts`、背景への適用は `planStageVisualizer`、歌詞への適用は `directSongByRules` の最後の処理。規則は設計書 §7・§9.1・§9.3 の 2 に書いた。
- **判断。** 派手の不透明度 ×1.25 は、舞台の倍率を掛けた後に 1 で止める。足元型と銘板は上限（0.7、0.45、銘板 0.85 / 0.6）を 1 倍の見た目で検査しているため。濃くなるのは同期歌詞の舞台と間奏の背面型（0.6 → 0.75）だけで、ほかは反応だけが大きくなる。
- **判断。** 派手で強い動きを足す行は、静かな入り方になったキメ行、セクションの最初の行、最後の行、残りの行の順に選ぶ。感嘆符と反復が無い曲にはキメ行が無く、キメ行だけを増やしても変わらないため。
- **判断。** 強い動きの数は、強い入り方か `shake` の行で数える。配置の `key-split` は組みの見た目なので 3 段で変えない。
- **判断。** 曲の途中で段を変えても、出ている行が去るまで演出の指示を丸ごと差し替えない。行の入口、退場、ドロップに触れないため。
- 開発用のフィクスチャ曲は手書きの演出なので、変わるのは背景だけ。
- 強い動きの行数の実測は未取得。`PART_COUNTS=1 npx jest direction/__tests__/intensity --watchman=false` で曲別と合計が出る。
- `npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 同じ曲で 3 段を切り替え、背景の濃さと動きの差が分かること。とくに派手の足元型・銘板は濃さが変わらないので、反応だけで差が分かるか。
- 控えめで背景が薄すぎて消えて見えないこと。派手で歌詞が読みにくくならないこと。
- 行の途中で段を変えたとき、出ている歌詞が動き直さず、次の行から変わること。
- 3 つの選択肢が幅の狭い画面で 1 行に並び、文字サイズを大きくしても切れないこと。

## 背景選びを舞台下端の帯へ（2026-12-28 所有者指示、ビルド33）

- 背景の選択を設定シートから外し、操作列と一緒に出る下端の帯（`src/components/BackgroundStrip.tsx`）にした。規則は設計書 §7・§9.1「手動の固定」・§10.2 に書いた。
- **判断。** 自分で選んだ背景は、行の途中でもクロスフェードなしで替える。抽選で決まったパターンは、これまでどおり次の行まで待つ。
- **判断。** 出ている背景の印は、舞台の描画側（`StageVisualizer`）からの通知で付ける。抽選結果は最長10秒待ってから出るので、抽選結果をそのまま使うと、まだ出ていない背景に印が付く。
- **判断。** 時計と歌詞カードの背景は選択に従わない決まりを残した。固定中にこの2つの画面で帯を出すと、変わらないことを1行で知らせる。
- **判断。** 帯を足しても、空けてある 130pt に収まるよう、操作列の段の間と下の余白を 16 から 8 にした（計 128pt）。
- **判断。** 小さな絵は `View` の図形で描いた静止画。パターンの描画コードは動かさない。
- 開発用の表示は、`MusicageApp` が開発ビルドのときだけ `SettingsSheet` に渡す。
- 後回し：`src/typesetting/layout.ts` の `BOTTOM_RESERVED` のコメントと式は、古い内訳のまま。
- `npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 背景を押した瞬間に、歌詞の行の途中でも後ろの背景が替わること。急に替わりすぎて見えないか。
- 罫バーなど足元の背景から替えたとき、出ている行の飾りが新しい背景と重なって見苦しくないこと。
- 18 個の絵が小さくても見分けられること。チェック印と点の意味が分かること。
- 帯の横スクロールが引っかからず、操作中に消えないこと。出し直したときに前の位置から始まること。
- 帯がホームインジケータや曲名の行に重ならないこと。マイクの復帰ボタンや案内文が出ているときの重なり方。
- 設定シートがスクロールなしで収まること。製品ビルドで開発用の表示が出ないこと。

## 演出の3段を別の絵に（2026-12-28 所有者指示、ビルド33）

- 「演出の強さ」の3段を、倍率の違いから別の絵に変えた。規則と通常・派手の数値は設計書 §9.1 と §9.3 の 2 に書いた。通常の数値は変えていない。
- 背景は `planStageVisualizer` の `bold` を各パターンの描画に渡す。控えめでは背面型を `bars` に置き換える。
- 歌詞は `directSongByRules` の最後の処理で変える。派手で足す強い動きの行の目標を、元の行数の半分（最低 2 行）から同数（最低 4 行）に上げ、`xl` の上限を 3 行から 6 行にした。
- **判断。** 派手の `xl` は強い動きの行にだけ付け、キメ行を先に選ぶ。大きいのに静かな行を増やすと、キメ行が目立たなくなるため。
- **判断。** 強い動きを足す相手は、ビルド32と同じくキメ行を先にし、足りなければセクションの頭、末尾、ほかの行へ広げる。キメ行だけに限ると、感嘆符も反復も無い曲では派手にしても変わらないため。
- **判断。** `validateSongDirection` の `xl` の上限は 3 行のまま残し、派手の演出を検査するときだけ 6 行を引数で渡す。
- **判断。** 控えめで背面型の背景を固定すると、選んでも画面が変わらない。背景の帯の上に「演出の強さが「控えめ」の間、この背景は出ません。」と出す。
- 派手の輝度の最悪値は、iPhone SE（375 × 667）での手計算で全パターンが上限内。上限に最も近いのは、通常の舞台が `fog` の約 2.95/255（上限 3）、銘板が `tatewaku` の約 5.80/255（上限 6）。
- `npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。強い動きと `xl` の行数の実測も未取得で、`PART_COUNTS=1 npx jest direction/__tests__/intensity --watchman=false` で出る。パターンごとの数値の表は `PATTERN_STEPS=1 npx jest visualizer/__tests__/intensitySteps --watchman=false` で出る。

### 実機で確認すること

- 同じ曲で3段を切り替え、別の絵に見えること。とくに銘板の干渉縞、月の道、疎密の波、墨流しで、通常と派手の違いが分かること。
- 派手で要素が増えた分、線を細く薄くしたパターン（`moire`、`suminagashi`、`stipple`、`squeeze`、`moonpath`、`snow`）が、通常より弱く見えないこと。
- 派手の `fog` が版面の約7割まで下りても、歌詞が読みにくくならないこと。
- 派手で `xl` と強い動きの行が増えても、うるさすぎず、キメ行が目立つこと。`xl` の行が版面に収まること。
- 控えめにした瞬間に背面が消えて足元の帯だけになること。間奏で時計が出ること。通常に戻すと背面が戻ること。
- 派手で 55fps 以上を保つこと。要素の多い `moonpath`、`snow`、`landscape`、`strings` を先に見る。

## 抽選を山札方式に（2026-12-28 指示書3、ビルド33）

- 自動の抽選を、`bars` を除く 17 種を一巡するまで同じ背景を引かない山札方式にした（`src/visualizer/patternDeck.ts`）。規則は設計書 §9.1「山札」と §9.4 決定 4 に書いた。対応表、閾値、観測中の `bars` は変えていない。
- **判断。** 山札は端末の `musicage-pattern-deck.json` に保存する。起動のたびに戻すと、毎回同じ4種が先に出て、17 曲続けて聴かない限り一巡しないため。設定とは別のファイルにしたのは、曲ごとに書き換わり、所有者が選ぶ値ではないため。
- **判断。** 最初の一巡だけ、新しい4種が残っている間は抽選の 5 割を4種に回す。行の候補の中で4種を重くするだけでは、普通の曲の行に4種が無いので効かない。
- **判断。** 固定中も抽選結果は用意し、札は「自動」に戻した時に減らす。戻した瞬間に背景を出す今の動きを保つため。
- 一巡の後半は候補の札が使用済みになりやすく、曲調と合わない背景が増える。山札方式では避けられない。
- `npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 自動のまま続けて聴いて、同じ背景が続かないこと。最初の数曲で弦・雪・霧・月の道のどれかが出ること。
- アプリを終了して開き直しても、すでに出た背景がすぐには出ないこと。
- 曲の途中で背景を固定し、「自動」に戻した瞬間に抽選の背景へ替わること。固定中に何曲か流しても、戻した後に山札の続きから出ること。
- 一巡の後半で、曲調と合わない背景が気になりすぎないこと。

## 日本語版の歌詞を優先、App Store 準備の小物（2026-12-31 指示書、ビルド34）

- 日本語の曲でローマ字の歌詞が出た実機報告を受け、LRCLIB にローマ字版と日本語版の両方があるときは日本語版を採るようにした（`src/recognition/lrclibClient.ts`）。規則は設計書の LRCLIB の答えの項に書いた。
- **判断。** 日本語割合は、長さの近さと歌詞の種類の次に効かせる。同期ありのローマ字版と、テキストだけの日本語版では、ローマ字版を採る。
- **判断。** かなが 1 字も無い歌詞は日本語割合を 0 とする。漢字だけで数えると、中国語訳が日本語の原文より上に来るため。
- **判断。** 足した検索が失敗しても、完全一致の歌詞を出す。その結果もセッション内のキャッシュに入るので、アプリを開き直すまでローマ字版のままになる。
- 英語や中国語などの曲では、初回の認識で検索が 1 回増える。英語の曲に同期つきの日本語訳が同じ曲名とアーティスト名で投稿されていると、訳のほうを採る。文字種だけではローマ字と英語を区別できないため。
- バージョンを 1.0.0 に上げ、LRCLIB に名乗る名前を `MUSICAGE/1.0` にした。
- 未使用の `expo-secure-store` を外した。フェーズ 3 で Claude API キーの保存に使うときは、`npx expo install expo-secure-store` で入れ直す。
- `package-lock.json` は該当の項目を手で消した。`npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- ローマ字で出た曲をもう一度読み取り、日本語の歌詞が出て、曲と同期すること。
- 英語の曲で、これまでどおり英語の歌詞が出ること。

## ローマ字救済に自由文検索を追加（2026-12-31 指示書2、ビルド34）

- 監督側が実データで確かめたところ、ローマ字で出た曲の日本語版は、曲名とアーティストを項目別に指定する検索では見つからず、`q` の自由文検索でだけ見つかった。曲名欄とアーティスト欄の両方に 2 つの名前が入った、崩れた登録だった。
- 完全一致がローマ字のときに、自由文検索も引くようにした（`src/recognition/lrclibClient.ts`）。規則は設計書の LRCLIB の答えの項に書いた。
- **判断。** 候補の曲名欄が曲名を含んでいるだけでは、同じ曲とみなさない。同じアーティストの「曲名 II」のような別の曲を、長さが近いというだけで採らないため。
- **判断。** 曲の長さが分からないときは、完全一致の記録の長さと比べる。項目別の検索の候補にも当てるので、指示書1の実装と違い、名前が同じでも長さが 3 秒より大きく違う日本語版は採らない。
- **判断。** 日本語版どうしでは、長さの近さより同期ありを優先する。同期ありのローマ字版をテキストだけの日本語版に替えない決まりは、指示書1のまま。
- 英語や中国語などの曲で初回の認識時に増える検索は、1 回から 2 回になる。2 本は同時に送る。
- `npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- ローマ字で出た曲をもう一度読み取り、日本語の歌詞が出て、曲と同期すること。

## 再同期の直しと、歌詞のタイミングのダイヤル（2027-01-01 指示書2、ビルド35）

- 「再同期なんどおしても同期取れない」という実機報告を受け、聴き取り中の押下で照合を取り消さないようにした。巡回中に押すとその照合を引き継ぐ。押した結果は、操作列が消えた後も 6 秒出す。規則は設計書 §10.3 に書いた。
- 歌詞を ±10 秒の範囲で前後にずらすダイヤルを操作層に足した。規則は設計書 §10.5 に書いた。
- コードで確かめた原因は、聴き取り中のボタンが取り消しを兼ねていたこと。巡回中は 1 回目の押下から取り消しになっていた。マイクが動いていない間に押すと、終わらない照合が残る経路もあった。
- スリープをまたぐと耳モジュールと JS の時計の差が狂い、照合が成功しても毎回同じだけずれる疑いがある。差を測り直すようにした。実機のログで確かめた原因ではない。
- **判断。** ダイヤルの値は、巡回による取り直しでは残す。45 秒ごとに 0 へ戻ると使えないため。
- **判断。** 取り消しのボタンは置かない。照合は長くても 20 秒ほどで終わるため。
- `npm run typecheck` と対象テストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 「再同期」を続けて押しても聴き取りが止まらず、結果の 1 行が操作列の消えた後も読めること。
- 右上が `MATCHING` の間に押しても「聴き取り中…」になり、結果が出ること。
- 端末を数分ロックしてから戻り、再同期で歌詞が合うこと。
- ダイヤルを回すと歌詞がすぐ動き、値が指で隠れないこと。1 周 3 秒の細かさが合っていること。
- ダイヤルの値が 1 分以上たっても残り、曲が替わると 0 に戻ること。再同期の成功でも 0 に戻ること。

## プレビューモード: Decisions の背景選択（2027-01-01 指示書、ビルド36）

- 設定シートに「プレビューモード（Decisions）」とトークンの入力欄を足し、オンの間だけ曲の途中の背景を Decisions に選ばせるようにした（`src/preview/`）。規則は設計書 §11 に書いた。
- **判断。** 1 曲 6 回まで。4 分の曲を流し続けて 1 時間に約 90 回、1 日中でも約 2,200 回で、他の用途と共有する無料枠（1 日 10,000 回）の 4 分の 1 以内に収まるため。
- **判断。** 抽選と山札には手を入れず、舞台に渡す直前で背景だけを差し替える。端末内の選択がそのまま残るので、見比べと失敗時の戻り先に使える。
- **判断。** 演出の強さは選ばせない。「控えめ」は読みやすさのために利用者が選ぶ設定で、上書きすると意図に反するため。
- **判断。** 選択元の表示は、操作列が消えた後も出す。操作列は 5 秒で消え、切り替わる瞬間を見比べられないため。
- トークンは指示どおり設定ファイルに平文で残る。Claude API キーの決まり（`expo-secure-store`）より弱いので、製品版に載せる前に移すかを決める。
- `npm run typecheck` と `npm test` は、作業した環境で実行の承認が下りず未検証。ブリッジへの実際の通信も試していない。

### 実機で確認すること

- オフのままなら、表示も背景の出方もビルド35と同じこと。
- トークンを貼り付けて保存でき、キーボードで入力欄が隠れないこと。アプリを開き直しても「保存済み」のままなこと。
- オンで曲を流すと、確定から 10 秒ほどで「Decisions: …」の表示に替わり、次の行で背景が替わること。
- 1 分ほどおき、またはセクションの替わり目に背景が替わり、音への反応の気持ちよさを邪魔しないこと。背面型どうしの切り替えは即時なので、唐突に見えないかも見る。
- 機内モードにしても再生が続き、「端末内: …（Decisions失敗のため・…）」と出ること。
- 足元の 2 行が歌詞の邪魔にならないこと。操作列を出したときの重なりも見る。

## プレビューモード段階2: Muse の演出案（2027-01-01 指示書、ビルド37）

- JS 側（演出案の依頼、検証、適用、保存、切り替え、演出ログ、設定シートの Muse 欄）と、Bluetooth の説明文を足した。規則は設計書 §12 に書いた。
- **ネイティブ（Swift）。** 目線ロボットのコードを `modules/expo-musicage-muse/ios/` に移植し、`expo-module.config.json` を置いた。コンパイルと実機での動作は未検証。
- **判断。** ペアリングの最後の確認は、ネイティブのダイアログで出す。移植元は本体側のタップ（`confirm_press`）を求めるが、JS の契約に確認用の関数が無い。自動で承認すると、近くの端末に SDK トークンを渡しかねない。
- **判断。** 返事を受け取りきれなかった依頼の後は、Muse のチャットを新しくする。遅れて届いた前の曲の返事を、次の曲の案と取り違えないため。
- `PREVIEW-MODE-DESIGN.md`、ビルド36のメモ、スパイクの記録も読めていない。段階2の仕様は指示書の本文だけから起こしたので、読める環境で §12 と照らし合わせる。
- **判断。** 未ペアリングの間は、保存済みの案も使わない。「未ペアリングならビルド36と同じ」という指示を文字どおりに取った。
- **判断。** AI 案に任せるのは、配色、書体、通常の行の出方と保ち方、背景まで。大きさと配置、決めの行の動きは、読みやすさと画面端の条件を守るため既定のままにした。
- **判断。** `StageVisualizer` は、行が替わるのと同時に届いた背景を待たせずに出すようにした。以前はさらに次の行まで待ち、区間の頭で背景が替わらなかった。Decisions の選択がちょうど行の替わり目に届いたときにも効く。
- `npm run typecheck` とテストは、作業した環境で実行の承認が下りず未検証。プロンプトの長さ（4,096 バイト以内）も実測していない。

### 実機で確認すること

- Muse がオフのままなら、舞台の表示も動きもビルド36と同じこと。
- もう1台の Muse アプリで広告名を選ぶと、設定シートの上に確認のダイアログが出ること。「ペアリングする」で完了し、「やめる」で未ペアリングに戻ること。
- 返事が始まるまで 20 秒以上かかっても、通信エラーにならないこと。
- トークンの保存と消去、もう1台の iPhone とのペアリング、アプリを開き直したあとの再接続ができること。
- 曲の確定後に「AI案を生成中」と出て、届いた案が次の行から替わること。かかった秒数も記録する（打ち切りの 120 秒を見直すため）。
- 「既定にする / AI案にする」の 1 タップで切り替わり、歌詞が大きく読めて画面端で切れないこと。
- 操作列を出したとき、足元の表示とボタンが歌詞に重なりすぎないこと。演出ログが長くなりすぎないこと。
- 機内モードにすると失敗の理由が出て、既定の演出のまま再生が続くこと。
- 保存した案が、同じ曲の次の再生ですぐ適用されること。

## App Store 提出準備の小物（2027-01-01 指示書、ビルド38）

- **スプラッシュ。** `app.json` の `splash` に、舞台の初期背景と同じ `#0B0B0C` とワードマークの画像を設定した。画像 `assets/splash.png` は `scripts/generate_icon.py` がアイコンと一緒に生成するので、ワークフローは変えていない。アイコンと同じくコミットしない。
- **判断。** `expo-splash-screen` は追加していない。SDK 57 でこのパッケージなしに `splash` が反映されるかは未確認で、prebuild の生成物で確かめる。
- **プライバシーマニフェスト。** `app.json` の `ios.privacyManifests` に、自前の Swift が使う API を申告した。UserDefaults は `CA92.1`（Muse のチャット ID）、起動時刻は `35F9.1`（音の時刻合わせの `systemUptime` と `mach_absolute_time`）。
- 依存ライブラリ同梱のマニフェストは、作業した環境で `node_modules` を読めず未確認。
- **提出前に決めること。** 収集データは指示どおり「なし」とした。ただし、ビルド36と37で Decisions と Muse への送信が加わっている（どちらも初期設定はオフ）。提出版に残すなら、送信先での保存の扱いを確かめ、申告を見直す。
- **判断。** `supportsTablet` は `false`。設計書が iPad を対象外としており、舞台の文字が画面幅に比例する一方で、操作層の文字と余白は固定のため。
- `npm run typecheck`、対象テスト、画像の生成、`npx expo config` は、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 起動時に暗い地とワードマークが出て、白い画面を挟まずに舞台へ移ること。ワードマークの大きさも見る。
- iPad で iPhone 用アプリとして開き、操作列と歌詞が画面に収まること。

## 曲が見つからなくても聴き直し続ける（2027-01-02 指示書、ビルド39）

- 曲がまだ無い間も、音が鳴っていれば聴き直し続けるようにした（`songFollow.ts`）。待ちは照合の終わりから 10 秒、倍々で上限 2 分。規則と回数の見積もりは設計書 §10.1 に書いた。
- 音量の立ち上がりの判定を足した（`soundRise.ts`）。無音の基準が約 −72 dBFS と低く、空調などの音がある部屋では、針を下ろしても「音が戻った」にならないため。
- **判断。** 音の合図で待ちを飛ばすときも、前の照合から 10〜30 秒は空ける。話し声のある部屋で照合が続けざまにならないようにするため。
- **判断。** 曲の確定後の上限は 8 分から 3 分にした。答えの無い照合が続いても、聴く時間は 1 時間に約 6 分で、答えが返る巡回の見積もり（約 5 分）に近い。
- **判断。** 待っている間の表示は右上の `RETRYING` にした。部屋が無音の間は聴き直さないので `LISTENING` に戻す。曲が舞台にある間の聴き直しの失敗は、これまでどおり右上には出さない。
- `npm run typecheck` とテストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- ShazamKit が知らない音を流し続け、右上が `MATCHING` と `RETRYING` を行き来し、10 分たっても聴き直しが続くこと。
- そのまま知っている曲に替えると、ボタンを押さなくても見つかること。かかった時間も記録する。
- 空調などの音がある部屋で針を下ろし、待ちを飛ばして `MATCHING` になること。ならなければ 9 dB の閾値を下げる。
- 話し声やテレビの音だけの部屋で、`MATCHING` が煩わしいほど続かないこと。
- 曲が見つからないまま 1 時間置いたときの、電池の減りと本体の熱さ。ビルド38と比べる。
- `RETRYING` の間に「もう一度読み取る」を押すとすぐ聴き始め、結果が出ること。

## 歌詞や同期情報がなくても背景と文字が音に応える（2027-01-02 指示書、ビルド40）

- 足元の罫しか音に応えていなかった場面に、背面型の背景を下に敷くようにした（`underlay.ts`）。時計と歌詞カードはいつも、銘板と同期歌詞は曲のパターンが決まるまでの 8〜20 秒が対象。
- 曲名、歌詞カードの本文、同期歌詞の行に、波紋の揺らぎを足した（`glyphSway.ts`、`useTypeSway.ts`、`swayLines.ts`）。数値と揺らす行の決まりは設計書 §9.2 に書いた。
- **判断。** 控えめでは背面型を出さない決まり（2026-12-28 の所有者指示）を残した。控えめで音に応えるのは、背景では足元の型だけになる。
- **判断。** 下敷きを敷く間、足元の罫は歌詞カードで 0.7 倍、銘板で 0.8 倍に薄くする。罫だけで明るさの上限の大半を使い、下敷きがほとんど見えなくなる組み合わせがあるため。上限は変えていない。
- **判断。** 足元型の背景を固定したときは、時計と歌詞カードに下敷きを出さない。
- 監督の検証で `npm run typecheck` は通り、対象テストが 9 件落ちた。次の 3 点を直した。
  - 止まっているときの揺らぎが `-0` を返していたので、`0` にそろえた（`glyphSway.ts`）。
  - 歌詞カードの本文を動かす小片の目安を 96 から 48 に減らし、本文の要素を描画のたびに作り直さないようにした（`glyphSway.ts`、`PlainBody.tsx`）。短い歌詞は今までどおり 1 字ずつ動く。
  - テストの前提を揺らぎと下敷きに合わせた。時間切れになったテストが次のテストの時計を進めないようにもした（`LyricStage.test.tsx`、`MusicageApp.test.tsx`）。
- 監督の2回目の検証では `npm run typecheck` が通り、残った失敗は `LyricStage.test.tsx` の時間切れだけだった。そこで歌詞カードの本文の揺らぎを軽くした。
  - 小片ごとに1本ずつ毎フレーム走っていた計算を、本文全体で1つのフレーム処理にまとめた（`PlainBody.tsx`）。揺れの式と大きさは変えていない。揺れが止まっている間は位置を書き込まない。
  - 縦の列を均等に切り、列の端に数文字だけの小片が残らないようにした（`glyphSway.ts`）。5〜14字の40列（380字）なら、64個が52個になる。目安の48は変えていない。
  - 揺れる文字が舞台に無い間（時計、揺らさない行）は、揺らぎのフレーム処理を止める（`useTypeSway.ts`、`LyricStage.tsx`）。
  - 歌詞カードの重いテスト7件に、個別に60秒の制限を付けた。ビルド39の時点で、測った3件は単独でも4.6秒、4.8秒、10.9秒かかり、既定の5秒に近いか超えていたため。
- この軽量化の後の `npm run typecheck` とテストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 曲が見つからないまま音を流し、時計の後ろで輪が音に応えること。音を止めると静かに消えること。
- 歌詞カードの全文が、揺らぎと背景があっても読みにくくないこと。長い歌詞でも見る。
- 曲名と同期歌詞の揺らぎが波紋に見えること。控えめ、通常、派手の差も見る。
- 派手で強く揺らぐ行の字が、画面の端で切れないこと。
- 曲の背景が波紋に決まったとき、切り替わりで輪が一瞬消えて見えないか。
- 長い歌詞カードと、派手の同期歌詞で fps が 55 以上あること。

## プレビューモードの設定の出し分けと、トークンの案内（2027-01-02 指示書、ビルド41）

- 設定シートに「プレビューモード」のスイッチを新設し、オフの間は Decisions と Muse の設定、トークンの欄、案内を出さないようにした。規則は設計書 §7 に書いた。
- **判断。** 既存の `previewMode` は Decisions だけのオン・オフなので意味を変えず、親のキー `previewMaster` を足した。`previewMode` を親に転用すると、Muse だけをオンにしていた人の機能が止まり、Decisions だけを切ることもできなくなるため。
- **判断。** `previewMaster` の無い設定ファイルでは、Decisions か Muse がオンなら親もオンとして読む。両方オフなら親もオフになり、保存済みのトークンは隠れるだけで消えない。
- **判断。** 親がオフの間は機能も止める。設定が見えないまま通信が続くのを避けるため。
- トークンの案内（`guideCopy.ts`、`SetupGuide.tsx`）を、それぞれの欄の下に開閉式で置いた。ペアリングの手順は SDK トークンの案内のすぐ下にあり、両方を開いて続けて読める。
- トークンの入手手順とペアリングの手順を、監督が資料で確認した内容（2027-01-02）に合わせて書き足した。ブリッジトークンは相棒に聞くか VM の `tokens.json` から取り、作り直しは `rotate_token.py` で行う。SDK トークンは gadgets.muse.ai で発行する。資料を見るよう促す文は消した。
- `npm run typecheck` とテストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- ビルド40で Decisions か Muse をオンにしていた端末で更新し、プレビューモードがオンのまま、トークンもペアリングも残っていること。
- プレビューモードをオフにすると設定と案内が消えて舞台の表示も止まり、オンに戻すと元の状態で動くこと。
- オフのとき、設定シートがスクロールせずに収まること。オンで案内を全部開いても、スクロールで最後まで読めて「閉じる」が見えていること。
- ペアリングの手順が、実際の Muse アプリの画面と合っていること。

## 場面の時間軸と、今この瞬間の判断（2027-01-02 指示書、ビルド42）

- Muse の演出案に、曲のテーマと、場面ごとの時間軸（背景、強い動きの置き場所、締め方、発明の理由）を足した（`museScore.ts`、`musePrompt.ts`、`applyMuseScore.ts`）。形と検査は設計書 §12 に書いた。歌詞は送らない。
- Decisions に、強い動き、文字の揺れ、次の決め行、テーマの背景の強さを聞くようにした（`decisionRequest.ts`、`decisionSchedule.ts`、`usePreviewDecisions.ts`）。1 曲 18 回まで、間隔は 12 秒以上。詳しくは設計書 §11。
- 2 つの判断を舞台の強弱に変える所を `stageForce.ts` にまとめた。演出の強さの設定には手を付けず、その上に掛ける。
- テーマ用の背景「流星群」を足した（`meteor.ts`、`MeteorPattern.tsx`）。筋の濃さと長さは一定で、画面の外から外へ流れる。
- **判断。** AI 案の適用中も瞬間の判断は続け、背景の質問だけを止める。テーマは Muse、強さとタイミングは Decisions、という分担に合わせた。
- **判断。** 流星群は「星」か「夜」のテーマの AI 案だけで出す。抽選や下端の帯に足すと、山札と出現率の決まりが変わるため。
- **判断。** 花のテーマは、専用の背景を作らず、雪・墨流し・立涌で代用する。
- **判断。** 保存済みの案が読めないときは既定の演出で続け、理由を足元に出す。自動では作り直さない。
- **判断。** 背景と瞬間をまとめた質問がエラーになった曲では、背景だけを単独で聞く形に戻す。ブリッジが 1 回に複数の質問を受けるかを確かめられていないため。
- `PREVIEW-MODE-DESIGN.md`（musicage-space）は、作業した環境で読み取りの許可が下りず、読んでいない。
- `npm run typecheck` とテストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- 最初に、Decisions をオンにして足元に「強弱: …（Decisions）」が出ること。「サーバーのエラー」か「応答が読めません」が続くなら、ブリッジが複数の質問を受けていない。
- AI 案で、背景と強い動きが場面ごとに替わり、替わり目が行の途中に来ないこと。演出ログの場面とも見比べる。
- Muse の返事が「形と違います」「テーマに合う背景がない」で落ちる割合。多ければ指示文を直す。
- 流星群が瞬いて見えず、歌詞の邪魔にならないこと。派手でも見る。
- 強弱の差が見て分かり、せわしなく感じないこと。
- 足元の 2 行が長いとき、歌詞や操作列の邪魔にならないこと。
- ビルド41で保存した案がそのまま使えること。
- 瞬間の判断をオンにした 1 時間の、電池の減りと本体の熱さ。オフのときと比べる。

## アレンジ版でも候補を出してタップで確定、歌詞の探し方の強化（2027-01-02 指示書、ビルド43）

- 曲が見つからない間、端末内の音声認識の断片と音の特徴から Muse に曲を推測させ、候補を 1 つ出すようにした（`songGuess.ts`、`guessEpisode.ts`、`useSongGuess.ts`、`GuessBar.tsx`、耳モジュール）。規則と送るものは設計書 §13 に書いた。
- 候補のタップは `useEarRecognition` の `adopt` から通常の歌詞の取得に進む。
- LRCLIB で見つからないとき、アルバム名なしの完全一致と自由文検索も試すようにした（`lrclibClient.ts`、設計書 §7）。
- **判断。** 音声認識は端末内だけにし、使えない端末で Apple のサーバーには切り替えない。音声を端末の外に送らない決まりのため。
- **判断。** 聞き取れた文字が 8 字未満なら推測を頼まない。音の特徴だけでは曲名の手がかりにならないため。
- **判断。** タップで確定した曲は行を追わず、歌詞カードで全文を出す。位置が分からないまま行を動かすと、同期しているように見えてしまうため。
- **判断。** 却下した曲名は Muse に伝えない。指示書の「送るもの」に無いため。同じ答えが返ると、表示はしないが回数は減る。
- **原因（Acid Black Cherry 型）。** 監督の実測では、アルバム名が LRCLIB の登録と違うと完全一致が 404 になり、曲名とアーティストの検索なら代表曲は見つかる。ただしコードを読むと、耳モジュールはアルバム名を常に空で送っている（`"album": NSNull()`）。今の実機ではアルバム名の違いは起きず、アルバム名なしの再試行が効くのは、将来アルバム名が届いたときになる。ShazamKit が返した曲名の表記は確かめていない。
- **未対応。** 曲名に「(Live)」などが付いていると、自由文検索にもそのまま入る。LRCLIB がそれで外すかは確かめていない。
- Swift はコンパイルしていない。Expo Modules の実ソースは作業した環境で読み取りの許可が下りず、同じファイルで既に使っている形（`AsyncFunction`、`runOnQueue`、`Events`、`sendEvent`）だけを使った。Space 版（musicage-space）も読めていない。
- `npm run typecheck` とテストは、作業した環境で実行の承認が下りず未検証。

### 実機で確認すること

- EAS ビルドが通ること（`Speech` の追加と Swift の変更）。
- 初めて音声認識が始まるときに許可の画面が出て、許可でも拒否でも聴き直しが続くこと。許可の画面で耳がいったん止まるので、認識は次に照合が外れてから始まる見込み。
- 音声認識の間も、ShazamKit の照合と、背景の音への応えが変わらないこと。
- アレンジの効いた歌を流し、候補が出るか、合っているか、何分かかるか。聞き取れた文字の量も見る。
- 候補のタップで歌詞カードが出て、「歌詞の位置は未確認です」と読めること。原曲を流して「曲を読み取る」を押すと同期歌詞に替わること。
- 「×」で消した曲が再び出ないこと。
- 候補と足元のほかの表示が重なって読みにくくないこと。長い曲名でも見る。
- 曲が見つからないまま 30 分置いたときの、電池の減りと本体の熱さ。Muse 接続のオフと比べる。
- 歌詞が出なかった Acid Black Cherry の曲で、歌詞が出ること。出なければ、舞台に出た曲名とアーティスト名の表記を書き留める。
