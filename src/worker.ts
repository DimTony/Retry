import { getDueJobs, updateJob, Job } from "./db";

const WORKER_INTERVAL_MS = 500;

function computeNextRunAt(attempts: number): number {
  const base = Math.pow(2, attempts) * 1000; // 1s, 2s, 4s, 8s, 16s
  const jitter = 0.8 + Math.random() * 0.4; // [0.8, 1.2)
  return Date.now() + Math.floor(base * jitter);
}

async function executeJob(job: Job): Promise<void> {
  console.log(
    `[worker] executing job ${job.id} (attempt ${job.attempts + 1}/${job.max_retries})`,
  );

  let statusCode: number | null = null;
  let errorMessage: string | null = null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    const options: RequestInit = {
      method: job.method,
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
    };

    if (job.body && job.method !== "GET" && job.method !== "HEAD") {
      options.body = job.body;
    }

    const response = await fetch(job.url, options);
    clearTimeout(timeout);
    statusCode = response.status;
  } catch (err: unknown) {
    if (err instanceof Error) {
      errorMessage =
        err.name === "AbortError" ? "Request timed out" : err.message;
    } else {
      errorMessage = "Unknown network error";
    }
  }

  const newAttempts = job.attempts + 1;

  // Success
  if (statusCode !== null && statusCode >= 200 && statusCode < 300) {
    console.log(`[worker] job ${job.id} succeeded with status ${statusCode}`);
    updateJob(job.id, {
      status: "success",
      attempts: newAttempts,
      last_error: null,
    });
    return;
  }

  // 4xx — terminal failure, no retry
  if (statusCode !== null && statusCode >= 400 && statusCode < 500) {
    console.log(
      `[worker] job ${job.id} failed permanently with 4xx status ${statusCode}`,
    );
    updateJob(job.id, {
      status: "failed",
      attempts: newAttempts,
      last_error: `HTTP ${statusCode} — client error, no retry`,
    });
    return;
  }

  // 5xx or network/timeout error — retry or dead-letter
  const reason = errorMessage ?? `HTTP ${statusCode}`;
  console.log(
    `[worker] job ${job.id} failed with ${reason}, attempts=${newAttempts}`,
  );

  if (newAttempts >= job.max_retries) {
    console.log(
      `[worker] job ${job.id} dead-lettered after ${newAttempts} attempts`,
    );
    updateJob(job.id, {
      status: "dead",
      attempts: newAttempts,
      last_error: `Dead-lettered after ${newAttempts} attempts. Last error: ${reason}`,
    });
    return;
  }

  const nextRunAt = computeNextRunAt(newAttempts);
  const delaySec = ((nextRunAt - Date.now()) / 1000).toFixed(1);
  console.log(
    `[worker] job ${job.id} will retry in ~${delaySec}s (attempt ${newAttempts + 1}/${job.max_retries})`,
  );

  updateJob(job.id, {
    attempts: newAttempts,
    next_run_at: nextRunAt,
    last_error: reason,
  });
}

async function tick(): Promise<void> {
  const dueJobs = getDueJobs();
  if (dueJobs.length > 0) {
    console.log(`[worker] tick — ${dueJobs.length} job(s) due`);
  }
  await Promise.all(dueJobs.map(executeJob));
}

export function startWorker(): void {
  console.log("[worker] started, polling every 500ms");
  setInterval(() => {
    tick().catch((err) => console.error("[worker] tick error:", err));
  }, WORKER_INTERVAL_MS);
}
