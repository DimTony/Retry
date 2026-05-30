/**
 * Mock target server for testing the retry engine.
 *
 * Endpoints:
 *   GET  /always-fail-5xx        → always returns 500
 *   GET  /always-fail-4xx        → always returns 400
 *   GET  /fail-then-succeed/:n   → returns 500 for the first n calls, then 200
 *   GET  /success                → always returns 200
 *
 * Call counters reset on server restart.
 */

import express from "express";

const app = express();
const PORT = process.env.MOCK_PORT ? parseInt(process.env.MOCK_PORT) : 3001;

// Track how many times each path has been hit
const callCounts: Record<string, number> = {};

function countHit(key: string): number {
  callCounts[key] = (callCounts[key] ?? 0) + 1;
  return callCounts[key];
}

// Always 500
app.all("/always-fail-5xx", (req, res) => {
  const n = countHit("5xx");
  console.log(`[mock] /always-fail-5xx hit #${n} → 500`);
  res.status(500).json({ error: "Internal server error", hit: n });
});

// Always 400
app.all("/always-fail-4xx", (req, res) => {
  const n = countHit("4xx");
  console.log(`[mock] /always-fail-4xx hit #${n} → 400`);
  res.status(400).json({ error: "Bad request", hit: n });
});

// Fail for first `failFor` hits, then succeed
app.all("/fail-then-succeed/:failFor", (req, res) => {
  const failFor = parseInt(req.params.failFor) || 2;
  const key = `fail-then-succeed-${failFor}`;
  const n = countHit(key);
  if (n <= failFor) {
    console.log(
      `[mock] /fail-then-succeed/${failFor} hit #${n} → 500 (will succeed after ${failFor} fails)`,
    );
    res
      .status(500)
      .json({ error: "Not ready yet", hit: n, willSucceedAt: failFor + 1 });
  } else {
    console.log(`[mock] /fail-then-succeed/${failFor} hit #${n} → 200`);
    res.status(200).json({ message: "Finally succeeded!", hit: n });
  }
});

// Always 200
app.all("/success", (req, res) => {
  const n = countHit("success");
  console.log(`[mock] /success hit #${n} → 200`);
  res.status(200).json({ message: "OK", hit: n });
});

// Reset counters (useful for testing)
app.post("/reset", (req, res) => {
  Object.keys(callCounts).forEach((k) => delete callCounts[k]);
  console.log("[mock] counters reset");
  res.json({ message: "Counters reset" });
});

// Show current counters
app.get("/stats", (req, res) => {
  res.json(callCounts);
});

app.listen(PORT, () => {
  console.log(`[mock] target server running on http://localhost:${PORT}`);
  console.log(`  GET  http://localhost:${PORT}/always-fail-5xx`);
  console.log(`  GET  http://localhost:${PORT}/always-fail-4xx`);
  console.log(
    `  GET  http://localhost:${PORT}/fail-then-succeed/3  (fails 3 times, then succeeds)`,
  );
  console.log(`  GET  http://localhost:${PORT}/success`);
});
