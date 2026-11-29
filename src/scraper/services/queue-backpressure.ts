import { createHash } from "node:crypto";

import type { Queue } from "bullmq";

export const MAX_QUEUE_BACKLOG = 2000;

export function offerJobId(url: string): string {
  let key = url;
  try {
    const parsed = new URL(url);
    key = `${parsed.origin}${parsed.pathname}`;
  } catch {
  }
  return createHash("sha1").update(key).digest("hex");
}

export function backlogAllowance(waiting: number, max = MAX_QUEUE_BACKLOG): number {
  return Math.max(0, max - waiting);
}

export async function queuedJobs(queue: Queue): Promise<number> {
  const counts = await queue.getJobCounts(
    "waiting",
    "prioritized",
    "delayed",
    "paused",
  );
  return Object.values(counts).reduce((sum, value) => sum + value, 0);
}
