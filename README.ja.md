# OK Standby Jukebox

OK Standby Jukebox は、音楽制作のURL、音声、動画、画像、zip素材をObsidian内の曲ノートへ整理するデスクトップ専用プラグインです。

基本の流れは、`source_docs` に素材を入れて、取り込みコマンドを実行し、`songs` で曲ごとに管理する、というものです。

## できること

- 初回取り込み時に `source_docs` と `songs` を自動作成します。
- `.txt` / `.url` から音楽ソースURLを取り込みます。
- `.mp3` / `.mp4` / `.png` / `.jpg` / `.jpeg` を曲素材として `songs` に移動します。
- `.zip` 内の対応ファイルを展開してから取り込みます。
- `title`、`genre`、`status`、`created`、`source_url`、`youtube`、`note_article` を含む曲ノートを作成します。
- 既存ノートがある場合は、内容を上書きせずにURLや素材を追記します。
- `_preview`、`_youtube`、`_short`、`_video`、`_frame`、`_cover`、`_thumbnail`、`_thumb`、`_ok_standby`、`_loop_5s` などの素材違いを同じ曲としてまとめます。
- 左リボンの音符アイコン、コマンドパレット、自動監視モードから実行できます。

## 使う前の準備

必要なもの:

- Obsidianデスクトップ版
- 音楽素材を管理したいVault
- プラグイン配布zip: `ok-standby-jukebox-1.0.0.zip`

重要:

- プラグインzipは、プラグインをインストールするためのzipです。
- 音楽素材や制作素材のzipは、プラグイン有効化後に `source_docs` へ入れるzipです。

この2つは別物です。

## インストール手順

1. 先にObsidianでVaultを作成、または開きます。
2. Obsidianを閉じるか、後でプラグインを再読み込みできる状態にします。
3. Vault内の隠しフォルダ `.obsidian` を開きます。
4. `.obsidian` の中に `plugins` フォルダを作ります。すでにある場合はそのままでOKです。
5. `plugins` の中に `ok-standby-jukebox` フォルダを作ります。

最終的なプラグインフォルダは次の場所です。

```text
YOUR_VAULT/.obsidian/plugins/ok-standby-jukebox/
```

6. `ok-standby-jukebox-1.0.0.zip` の中身を、`ok-standby-jukebox` フォルダへすべて入れます。

正しい配置:

```text
YOUR_VAULT/.obsidian/plugins/ok-standby-jukebox/manifest.json
YOUR_VAULT/.obsidian/plugins/ok-standby-jukebox/main.js
YOUR_VAULT/.obsidian/plugins/ok-standby-jukebox/styles.css
```

よくある間違い:

```text
YOUR_VAULT/.obsidian/plugins/ok-standby-jukebox/ok-standby-jukebox-1.0.0/manifest.json
```

このように一段深くなると、Obsidianがプラグインを見つけられません。

7. Obsidianを開きます。
8. 設定 -> コミュニティプラグイン を開きます。
9. 必要なら制限モードをオフにします。
10. インストール済みプラグインから `OK Standby Jukebox` を有効化します。

## 初回起動

素材を入れる前に、一度取り込みコマンドを実行してください。

実行方法はどちらでもOKです。

- 左リボンの音符アイコンを押す
- コマンドパレットから `OK Standby Jukebox: Import music assets` を実行する

初回実行時に、次のフォルダがなければ自動作成されます。

```text
YOUR_VAULT/source_docs/
YOUR_VAULT/songs/
```

まだ素材を入れていない場合、`No music source files found.` と表示されます。これは正常です。

## 基本の使い方

`source_docs` に次のようなテキストファイルを入れます。

```text
title: Test Song

https://example.com/music/source/xxxxxxxxxxxx
```

素材も同じ曲名ベースで入れられます。

```text
source_docs/
  Test Song.txt
  Test Song.mp4
  Test Song.png
```

その後、`Import music assets` を実行します。

取り込み後は次のようになります。

```text
songs/
  Test Song.md
  Test Song.mp4
  Test Song.png
```

## zip取り込み

素材zipは `source_docs` に入れます。

```text
source_docs/
  exported_materials.zip
```

その後、`Import music assets` を実行します。

プラグインはzip内の対応ファイルを展開し、取り込みに成功したzipを削除します。

zip内で対応しているファイル:

- `.txt`
- `.url`
- `.mp3`
- `.mp4`
- `.png`
- `.jpg`
- `.jpeg`

## ファイル名のコツ

ファイルは、曲名のベースが同じもの同士でまとめられます。

同じ曲として扱われやすい例:

```text
Blue Ash Alley.txt
Blue Ash Alley_preview.mp4
Blue Ash Alley_youtube.mp4
Blue Ash Alley_cover.jpg
Blue Ash Alley_loop_5s.mp4
```

別ノートになりやすい例:

```text
loop short.mp4
loop video.mp4
loop video frame.jpg
```

サフィックスを `_` や `-` で区切ると、同じ曲としてまとまりやすくなります。

```text
loop_short.mp4
loop_video.mp4
loop_video_frame.jpg
```

## 設定

- `Source folder`: 取り込み元フォルダです。初期値は `source_docs`
- `Songs folder`: 曲ノートと素材の保存先です。初期値は `songs`
- `Auto watch`: 新しいファイルを定期的に自動取り込みします。
- `Watch interval`: 自動監視の確認間隔です。

## トラブルシュート

### プラグインが表示されない

- 正しいVaultを開いているか確認してください。
- `.obsidian/plugins/ok-standby-jukebox/` の直下に `manifest.json` があるか確認してください。
- 制限モードがオフになっているか確認してください。
- Obsidianを再起動するか、インストール済みプラグイン欄の更新アイコンを押してください。

### `No music source files found.` と出る

- 素材は `.obsidian/plugins` ではなく、`YOUR_VAULT/source_docs/` に入れてください。
- 対応している拡張子か確認してください。
- プラグインファイルを更新した直後は、Obsidianを再起動するか、プラグインをオフ→オンしてください。

### 複数のノートに分かれてしまう

素材ファイルの曲名ベースを揃えてください。

良い例:

```text
Song Name.mp4
Song Name_frame.jpg
Song Name_short.mp4
```

分かれやすい例:

```text
short video.mp4
frame image.jpg
```

### ルール追加後も既存ノートが統合されない

プラグインは、過去に作成されたノートを自動統合しません。きれいにテストする場合は、`songs` 内のテスト生成物を削除し、Obsidianを再起動またはプラグインを再読み込みしてから、同じ素材を再取り込みしてください。

## 注意

zip展開にObsidianデスクトップ版のNode.js APIを使うため、このプラグインはデスクトップ専用です。

## ライセンス

MIT Licenseです。詳しくは [LICENSE](LICENSE) を確認してください。
