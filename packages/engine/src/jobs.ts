// 時間のかかる仕事（AI・スクリプトの実行、前準備、振り返り）を、ループを塞がずに裏で走らせる台帳。
// 以前は tick が1件の終わりを待っていたので、あるランの AI が5分動く間、他のランも、同じランの
// 別の枝も、人間が完了を押した次のノードも止まっていた（2026-12-25 本人指摘「妙な待ち時間がある」。
// 実測で最大 594 秒）。
//
// 二重実行を防ぐ約束: 呼び出し側は**状態を取得する前に** busySnapshot() を取り、その仕事の対象を
// 候補から外す。取得後に見ると、取得〜確認の間に終わった仕事の古い状態（pending）を拾い直してしまう。
import { log } from "./log.js";
import type { Node, Run } from "./types.js";

/** 同時に走らせる実行（AI・スクリプト・ランの前準備）の上限 */
const MAX_EXEC_JOBS = Math.max(1, Number(process.env.GW_ENGINE_MAX_JOBS) || 3);

export interface Job {
  /** exec=実行枠を使う / それ以外は種類ごとに1本だけの専用の列 */
  lane: "exec" | "project-prep" | "retro";
  nodeId: string;
  runId: string | null;
}

const active = new Map<Job, Promise<void>>();
let wake: (() => void) | null = null;
let wakePending = false;

export function busySnapshot(): Job[] {
  return [...active.keys()];
}

export function laneBusy(lane: Job["lane"]): boolean {
  return busySnapshot().some((j) => j.lane === lane);
}

export function hasExecSlot(): boolean {
  return busySnapshot().filter((j) => j.lane === "exec").length < MAX_EXEC_JOBS;
}

/** 仕事を裏で始める。例外はここで記録して握る（ループを落とさない） */
export function startJob(job: Job, fn: () => Promise<void>): void {
  const done = fn()
    .catch((err) => log(`実行中に例外: run=${job.runId ?? "-"} node=${job.nodeId} ${String(err)}`))
    .finally(() => {
      active.delete(job);
      wakePending = true;
      wake?.();
    });
  active.set(job, done);
}

/** ms 待つ。仕事が終わったらそこで切り上げる（次のノードをすぐ始めるため） */
export async function idle(ms: number): Promise<void> {
  if (!wakePending) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
  wake = null;
  wakePending = false;
}

/** 走っている仕事が全部終わるまで待つ（テスト用） */
export async function drainJobs(): Promise<void> {
  while (active.size > 0) await Promise.all(active.values());
}

/** プロジェクト層: 実行中の仕事の対象ノードを running とみなす */
export function maskBusyNodes(nodes: Node[], busy: Job[]): Node[] {
  const ids = new Set(busy.filter((j) => j.lane === "exec" && j.runId === null).map((j) => j.nodeId));
  if (ids.size === 0) return nodes;
  return nodes.map((n) => (ids.has(n.id) && n.status === "pending" ? { ...n, status: "running" } : n));
}

/** ラン層: 実行中の仕事の対象アイテムを running とみなす。同じノードは別のランでも同時に走らせない
 *  （同じ手順が同じファイルや画面を取り合うため）。人間が先に完了にしたアイテム（done 等）は
 *  そのまま見せる——前準備の終わりを待たずに次のノードへ進めるため */
export function maskBusyRuns(runs: Run[], busy: Job[]): Run[] {
  const jobs = busy.filter((j) => j.lane === "exec" && j.runId !== null);
  if (jobs.length === 0) return runs;
  return runs.map((run) => {
    const items = { ...run.items };
    for (const job of jobs) {
      const item = items[job.nodeId];
      if (!item) continue;
      const own = job.runId === run.id;
      if (item.status === "pending" || (own && item.status === "waiting")) {
        items[job.nodeId] = { ...item, status: "running" };
      }
    }
    return { ...run, items };
  });
}
