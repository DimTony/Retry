import initSqlJs, { Database } from "sql.js";
import * as fs from "fs";
import * as path from "path";

const DB_PATH = path.resolve("./data/jobs.db");

let db: Database;

export interface Job {
  id: string;
  url: string;
  method: string;
  body: string | null;
  status: "pending" | "success" | "failed" | "dead";
  attempts: number;
  max_retries: number;
  next_run_at: number;
  last_error: string | null;
  created_at: number;
}

export async function initDb(): Promise<void> {
  const SQL = await initSqlJs();

  if (!fs.existsSync("./data")) {
    fs.mkdirSync("./data", { recursive: true });
  }

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
    console.log("[db] loaded existing database from disk");
  } else {
    db = new SQL.Database();
    console.log("[db] created new in-memory database");
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS jobs (
      id          TEXT PRIMARY KEY,
      url         TEXT NOT NULL,
      method      TEXT NOT NULL DEFAULT 'GET',
      body        TEXT,
      status      TEXT NOT NULL DEFAULT 'pending',
      attempts    INTEGER NOT NULL DEFAULT 0,
      max_retries INTEGER NOT NULL DEFAULT 5,
      next_run_at INTEGER NOT NULL,
      last_error  TEXT,
      created_at  INTEGER NOT NULL
    )
  `);

  persist();
}

export function persist(): void {
  if (!db) return;
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

export function createJob(
  job: Omit<
    Job,
    "attempts" | "status" | "last_error" | "created_at" | "next_run_at"
  >,
): Job {
  const now = Date.now();
  const newJob: Job = {
    ...job,
    status: "pending",
    attempts: 0,
    last_error: null,
    next_run_at: now,
    created_at: now,
  };

  db.run(
    `INSERT INTO jobs (id, url, method, body, status, attempts, max_retries, next_run_at, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newJob.id,
      newJob.url,
      newJob.method,
      newJob.body,
      newJob.status,
      newJob.attempts,
      newJob.max_retries,
      newJob.next_run_at,
      newJob.last_error,
      newJob.created_at,
    ],
  );

  persist();
  return newJob;
}

export function getJob(id: string): Job | null {
  const stmt = db.prepare("SELECT * FROM jobs WHERE id = ?");
  stmt.bind([id]);
  if (stmt.step()) {
    const row = stmt.getAsObject() as unknown as Job;
    stmt.free();
    return row;
  }
  stmt.free();
  return null;
}

export function getAllJobs(): Job[] {
  const results: Job[] = [];
  const stmt = db.prepare("SELECT * FROM jobs ORDER BY created_at DESC");
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as Job);
  }
  stmt.free();
  return results;
}

export function getDueJobs(): Job[] {
  const now = Date.now();
  const results: Job[] = [];
  const stmt = db.prepare(
    "SELECT * FROM jobs WHERE status = 'pending' AND next_run_at <= ?",
  );
  stmt.bind([now]);
  while (stmt.step()) {
    results.push(stmt.getAsObject() as unknown as Job);
  }
  stmt.free();
  return results;
}

export function updateJob(id: string, fields: Partial<Job>): void {
  const sets = Object.keys(fields)
    .map((k) => `${k} = ?`)
    .join(", ");
  const values = [...Object.values(fields), id];
  db.run(
    `UPDATE jobs SET ${sets} WHERE id = ?`,
    values as (string | number | null)[],
  );
  persist();
}
