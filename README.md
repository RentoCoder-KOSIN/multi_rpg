# MULTI RPG

ブラウザーで遊べる、2D見下ろし型のオンライン協力アクションRPGです。Phaser 3 のクライアントと、Express・Socket.IO のゲームサーバーで構成されています。PCとモバイルに対応しています。

## ゲームの概要

- アカウント登録・ログインに対応し、キャラクターのセーブデータをサーバーに保存します。
- 同じマップにいるプレイヤー、敵、召喚獣、戦闘演出などをリアルタイムに同期します。
- 敵の行動と敵AIの学習データはサーバーで管理します。
- パーティー、全体・チームチャット、アイテム交換、協力プレイに対応しています。
- レベルアップ、能力値の割り振り、職業変更、スキル習得、装備、クエスト、実績、転生などの育成要素があります。
- モンスター図鑑に遭遇・討伐・入手したドロップを記録し、発見した敵の属性と弱点を確認できます。
- 装備図鑑に装備の発見履歴を記録し、拠点では3つのビルドプリセットを保存・切り替えできます。
- 敵へのダメージ、スキルのMP消費・再使用間隔、撃破報酬はサーバーで検証します。
- 店、鍛冶、クラフト、ガチャ、クエスト看板などの施設を利用できます。
- 無限の深淵では、パーティーで待機室に集まり、共有の敵と連続した階層に挑戦できます。
- 深淵からの退出時に到達階・挑戦時間・選んだラン限定強化を結果履歴へ記録します。
- ミニマップ、BGM、エフェクト、通知、設定画面を備えています。モバイルでは仮想パッドやタップ移動を利用できます。

### 職業・戦闘

基本職はファイター、メイジ、タンク、レンジャー、サモナー、プリーストの6種類です。各職業に上位職と固有スキルがあり、近接・遠距離・範囲攻撃、回復、バフ、召喚、属性攻撃などを使い分けます。能力値はSTR / INT / VIT / MEN / DEX / AGIで、職業や装備、スキルによって戦い方が変わります。

火・水・雷・風・土・光・闇の属性、会心、回避、吸収、毒・凍結・麻痺などの状態異常、敵防御によるダメージ軽減があります。武器・防具・アクセサリーや消耗品を集め、鍛冶で装備に属性を付与できます。

### マップ

マップは `client/assets/maps/*.json` の Tiled JSON をサーバーが自動検出します。現在のマップには、チュートリアル、中央都市、ギルド、森、湿地、火山、雪原都市、砂漠都市、港町、遺跡、氷河、砂漠、ボス戦、無限の深淵などがあります。

## 操作方法

| キー | 操作 |
| --- | --- |
| 矢印キー / WASD | 移動 |
| SPACE | 通常攻撃（押している間は攻撃範囲を表示） |
| 1〜8 | セットしたスキル・クイックアイテム |
| C | NPCとの会話・宝箱を開ける |
| E | 店、鍛冶屋などの施設を利用 |
| I / S / P / K | 持ち物 / 装備 / 能力値 / スキル管理 |
| Q / U / X / G / Z / R | クエスト / 実績・称号 / モンスター図鑑 / 装備図鑑 / ビルド / 転生 |
| V / T | パーティー / チャット |
| M / O / H / ESC | サイドメニュー / 設定 / 操作ガイド / ウィンドウを閉じる |

ゲーム内の操作ガイドにもキー一覧があります。モバイルでは画面上の仮想パッドを利用できます。

## ローカルで起動する

必要なもの: Node.js 18 以上、npm。

```bash
cd server
npm install
npm start
```

ブラウザーで [http://localhost:3000](http://localhost:3000) を開きます。初回にアカウントを登録してください。既定ではアカウントとセーブデータを `server/data/accounts.json` に保存し、認証用の秘密鍵を `server/data/auth.secret` に作成します。これらのファイルは機密データを含むため、Git に登録しないでください。

LAN 内の別の端末から接続する場合は、サーバー起動ログに表示される LAN アドレスを使います。`HOST` の既定値は `0.0.0.0` です。ローカル端末だけで待ち受ける場合は `HOST=127.0.0.1` を設定してください。

## サーバー設定

環境変数で設定します。

| 変数 | 説明 |
| --- | --- |
| `PORT` | HTTP / Socket.IO のポート。既定値は `3000` |
| `HOST` | 待ち受けアドレス。既定値は `0.0.0.0` |
| `DATABASE_URL` | PostgreSQL 接続 URL。指定するとアカウント・セーブ・共有AIデータをDBに保存 |
| `ADMIN_PASSWORD` | 開発用admin操作のサーバー認証。公開環境では必ず独自の値に変更 |
| `AUTH_SECRET` | トークン署名鍵。未指定の場合は初回起動時にローカルファイルへ生成 |
| `ACCOUNTS_PATH` | JSONファイル保存時のアカウントデータファイルのパス |

`DATABASE_URL` がない場合はローカル JSON 保存、指定した場合は PostgreSQL 保存になります。DB利用時は起動時に必要なテーブルを作成します。公開環境では `ADMIN_PASSWORD` を必ず設定し、アカウントファイル、認証鍵、DB接続 URL を公開しないでください。

## コマンド

`server/` ディレクトリで実行します。

```bash
npm start             # ゲームサーバーを起動
npm run check         # マップ・敵・コンテンツ定義を検査
npm run add-ruins     # 遺跡マップ追加用ツール
npm run import-accounts # JSONのアカウントをDATABASE_URLのDBへ移行
```

## プロジェクト構成

```text
client/                 Phaser クライアント、UI、ゲームデータ、画像・マップ
  data/                 職業、スキル、アイテム、クエスト、敵などの定義
  scenes/               タイトル、マップ、戦闘、ギルド、深淵などの画面
  systems/              戦闘、属性、召喚、深淵などのゲーム処理
server/                 Express / Socket.IO サーバー
  handlers/             Socket.IO イベント処理
  services/             アカウント、敵、パーティー、深淵、DBなど
  data/                 サーバー側の敵・マップ定義
  tools/                 コンテンツ検査・データ移行ツール
docs/                   データ追加、マップ、UI、AI、デプロイ等のガイド
```

## コンテンツを追加・変更する

- 職業: `client/data/jobs.js`
- スキル: `client/data/skills/` と `client/data/skills/skillRegistry.js`
- アイテム: `client/data/items.js`
- クエスト: `client/data/quests.js`
- 敵: `server/data/enemyStats.js`
- マップ: `client/assets/maps/` に Tiled JSON を追加

データ定義の形式や必須項目は [データ構造ガイド](docs/DATA_SCHEMA_GUIDE.md)、マップ・敵の追加手順は [マップ・敵ガイド](docs/map-and-enemy-guide.md) を参照してください。

## ドキュメント

- [ゲーム機能一覧](docs/GAME_FEATURES.txt)
- [マップ・敵の追加ガイド](docs/map-and-enemy-guide.md)
- [データ構造ガイド](docs/DATA_SCHEMA_GUIDE.md)
- [Socket.IOイベントと無限の深淵](docs/socket-events.md)
- [敵AI](docs/enemy-ai.md)
- [UI拡張ガイド](docs/ui-extension-guide.md)
- [UIレイアウト](docs/ui-layout.md)
- [装備ステータス一覧](docs/equipment-stat-reference.md)
- [Render と Neon へのデプロイ](docs/DEPLOY_RENDER.md)

## 使用技術

- クライアント: JavaScript ES modules、Phaser 3、Socket.IO Client
- サーバー: Node.js、Express 5、Socket.IO 4
- 永続化: ローカル JSON または PostgreSQL (`pg`)
- マップ制作: Tiled JSON
