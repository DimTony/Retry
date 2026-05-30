# RETRY

An HTTP retry engine with exponential backoff, jitter, and dead-lettering.  
Built with TypeScript, Express, and sql.js (SQLite in pure JS).

---

## How it works

`POST /request` returns immediately with `{ status: "pending" }`.  
A background worker polls every 500ms and executes due jobs.

| Outcome | Behaviour |
|---|---|
| 2xx | Job marked `success` |
| 4xx | Job marked `failed` immediately — no retry |
| 5xx / timeout / network error | Retry with exponential backoff + jitter |
| Exceeded `max_retries` | Job marked `dead` (dead-lettered) |

### Backoff formula

```
delay = 2^attempts × 1000ms × jitter
jitter ∈ [0.8, 1.2)  — re-rolled each attempt
```

Attempts: `1s → 2s → 4s → 8s → 16s` (before jitter)

---

## Setup

```bash
npm install
```

---

## Running

**Terminal 1 — retry engine:**
```bash
npm start
# Listens on http://localhost:3000
```

**Terminal 2 — mock target server (for testing):**
```bash
npm run mock
# Listens on http://localhost:3001
```

---

## API

### `POST /request`

Enqueue a job. Returns immediately.

```json
{
  "url": "https://example.com/api",
  "method": "POST",
  "body": { "key": "value" },
  "max_retries": 5
}
```

`method` defaults to `GET`. `max_retries` defaults to `5` (max 10).

**Response `202`:**
```json
{
  "id": "uuid",
  "status": "pending",
  "message": "Job accepted and queued for processing"
}
```

---

### `GET /jobs/:id`

Get current state of a job.

```json
{
  "id": "abc-123",
  "url": "http://localhost:3001/always-fail-5xx",
  "method": "GET",
  "status": "dead",
  "attempts": 5,
  "max_retries": 5,
  "last_error": "Dead-lettered after 5 attempts. Last error: HTTP 500",
  "next_run_at": 1700000000000,
  "created_at": 1700000000000
}
```

**Statuses:** `pending` → `success` | `failed` | `dead`

---

### `GET /jobs`

List all jobs, newest first.

---

## Mock target server

Available at `http://localhost:3001`:

| Endpoint | Behaviour |
|---|---|
| `GET /always-fail-5xx` | Always returns `500` |
| `GET /always-fail-4xx` | Always returns `400` |
| `GET /fail-then-succeed/3` | Returns `500` for first 3 hits, then `200` |
| `GET /success` | Always returns `200` |
| `POST /reset` | Resets hit counters |
| `GET /stats` | Shows hit counts |

---

## Demo scenarios

### 1. Dead-letter after max retries (5xx)

```bash
curl -X POST http://localhost:3000/request \
  -H "Content-Type: application/json" \
  -d '{"url": "http://localhost:3001/always-fail-5xx"}'

# Poll until status = "dead" (takes ~30s for 5 retries)
curl http://localhost:3000/jobs/<id>
```

### 2. Succeed after N failures

```bash
curl -X POST http://localhost:3000/request \
  -H "Content-Type: application/json" \
  -d '{"url": "http://localhost:3001/fail-then-succeed/3"}'

# Will fail 3 times, then succeed on attempt 4
curl http://localhost:3000/jobs/<id>
```

### 3. Immediate failure on 4xx (no retry)

```bash
curl -X POST http://localhost:3000/request \
  -H "Content-Type: application/json" \
  -d '{"url": "http://localhost:3001/always-fail-4xx"}'

# Status = "failed" immediately after first attempt
curl http://localhost:3000/jobs/<id>
```

### 4. Immediate success

```bash
curl -X POST http://localhost:3000/request \
  -H "Content-Type: application/json" \
  -d '{"url": "http://localhost:3001/success"}'
```

---

## Project structure

```
src/
├── index.ts        # Entry point — starts server and worker
├── db.ts           # sql.js (SQLite) setup, schema, query helpers
├── worker.ts       # 500ms polling loop, retry logic, backoff
├── routes.ts       # Express route handlers
└── mock-server.ts  # Mock target server for testing
```

---

## Design notes

- **No native dependencies** — uses `sql.js` (WASM SQLite) so it builds anywhere without node-gyp
- **Persistence** — database is saved to `./data/jobs.db` after every write; survives restarts
- **Jitter is re-rolled** on every attempt (not seeded), so concurrent jobs spread their retries
- **4xx is terminal** — client errors are never retried; only 5xx, timeouts, and network failures
- **Worker is non-blocking** — all due jobs run concurrently via `Promise.all`