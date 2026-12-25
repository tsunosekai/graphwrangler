// graphwrangler 実行エンジンのエントリポイント（package.json の start / dev の入口）。
// 起動時の設定読み込み・常駐ループ・プロセス終了はここだけが持ち、オーケストレーション本体
// （index.ts の tick）は import しても何も起きない副作用なしのモジュールに保つ
// （そうしないと tick 系の配線がテストから触れない）。
import { tick } from "./index.js";

import { startAwakeWatch } from "./awake.js";
import { idle } from "./jobs.js";
import { log } from "./log.js";
import { engineConfig, engineMode, refreshEngineConfig, refreshWorkspaceInfo } from "./settings.js";

// デスクトップ常駐版（apps/desktop）は Electron の実行ファイルを素の Node として使うために
// ELECTRON_RUN_AS_NODE=1 を付けてこのプロセスを起動する。役目はここまでで終わりなので消す——
// 残すと、ここから起動するスクリプトや CLI が Electron 製アプリ（VS Code の `code` 等）を
// 呼んだとき、そのアプリまで「素の Node」として起動して壊れる
delete process.env.ELECTRON_RUN_AS_NODE;

/** 手が空いているときの見回り間隔。人間が「完了」を押してから次が始まるまでの待ちになる */
const INTERVAL_MS = Number(process.env.GW_ENGINE_INTERVAL_MS ?? 1000);
/** 何か処理した周が続くときの間隔。同じ処理が空回りしても CPU を食い潰さないよう、続きすぎたら間を置く */
const BUSY_INTERVAL_MS = 50;
const MAX_BUSY_STREAK = 20;

async function main(): Promise<void> {
  const url = process.env.GRAPHWRANGLER_URL ?? "http://localhost:8770";
  startAwakeWatch(); // スリープ復帰の検知（catchUp=false のトリガー用。awake.ts）
  await refreshEngineConfig(true); // 起動時は必ず一度取得する
  await refreshWorkspaceInfo(); // 起動時に1回、サーバの動作モード（workspace/datadir）を読む
  log(
    `graphwrangler engine 起動: url=${url} interval=${INTERVAL_MS}ms mode=${engineMode} cliPath=${engineConfig.cliPath} model=${engineConfig.model}`,
  );
  let streak = 0;
  for (;;) {
    let worked = false;
    try {
      worked = await tick();
    } catch (err) {
      log(`tick失敗（次周に持ち越し）: ${String(err)}`);
    }
    streak = worked ? streak + 1 : 0;
    await idle(worked && streak <= MAX_BUSY_STREAK ? BUSY_INTERVAL_MS : INTERVAL_MS);
  }
}

main();
