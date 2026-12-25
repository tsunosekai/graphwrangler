// AI（claude CLI）の長期トークンの保管。`claude setup-token` で発行したものを、OS の暗号化
// （Windows は DPAPI。Electron の safeStorage）で暗号化して <userData>/claude-token.json に置き、
// サーバとエンジンの子プロセスへ CLAUDE_CODE_OAUTH_TOKEN として渡す。
// ブラウザでログインしたセッションは期限が来ると自動更新できず、ルーティーンが黙って止まる
// （2026-12-25）。ユーザー環境変数に置かないのは、普段の Claude Code のログインまで差し替わり、
// 平文でも残るため。
import fs from "node:fs";
import path from "node:path";

/** 貼り付けられた文字列からトークンを取り出す（端末の折り返しで入る改行・空白を除く）。違えば null */
export function parseToken(text) {
  const token = String(text ?? "").replace(/\s+/g, "");
  return /^sk-ant-oat\d+-[A-Za-z0-9_-]{20,}$/.test(token) ? token : null;
}

/** crypto は Electron の safeStorage（テストでは差し替える） */
export function saveToken(file, token, crypto, now = new Date()) {
  if (!crypto.isEncryptionAvailable()) throw new Error("この PC では暗号化した保存が使えません");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const data = { savedAt: now.toISOString(), encrypted: crypto.encryptString(token).toString("base64") };
  fs.writeFileSync(file, `${JSON.stringify(data)}\n`, { encoding: "utf8", mode: 0o600 });
}

/** 保存済みのトークン。無い・読めないときは null */
export function loadToken(file, crypto) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const token = parseToken(crypto.decryptString(Buffer.from(data.encrypted, "base64")));
    return token ? { token, savedAt: data.savedAt } : null;
  } catch {
    return null;
  }
}
