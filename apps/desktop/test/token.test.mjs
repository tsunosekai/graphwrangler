import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadToken, parseToken, saveToken } from "../src/token.mjs";

const TOKEN = `sk-ant-oat01-${"x".repeat(40)}`;
const crypto = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s).reverse(),
  decryptString: (b) => Buffer.from(b).reverse().toString(),
};

test("トークン以外は受け付けず、端末の折り返しは取り除く", () => {
  assert.equal(parseToken(`${TOKEN.slice(0, 30)}\r\n${TOKEN.slice(30)}\n`), TOKEN);
  assert.equal(parseToken("ただの文章"), null);
  assert.equal(parseToken(""), null);
});

test("保存したものを読み戻せる。ファイルに平文は残らない", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gw-token-"));
  try {
    const file = path.join(dir, "t.json");
    assert.equal(loadToken(file, crypto), null);
    saveToken(file, TOKEN, crypto);
    assert.equal(loadToken(file, crypto).token, TOKEN);
    assert.ok(!fs.readFileSync(file, "utf8").includes(TOKEN));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
