import { Router, Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import { createJob, getJob, getAllJobs } from "./db";

const router = Router();

// POST /request — enqueue a new job
router.post("/request", (req: Request, res: Response) => {
  const { url, method = "GET", body = null, max_retries = 5 } = req.body;

  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "url is required" });
    return;
  }

  const validMethods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];
  const normalizedMethod = String(method).toUpperCase();
  if (!validMethods.includes(normalizedMethod)) {
    res
      .status(400)
      .json({ error: `method must be one of: ${validMethods.join(", ")}` });
    return;
  }

  const job = createJob({
    id: uuidv4(),
    url,
    method: normalizedMethod,
    body: body ? JSON.stringify(body) : null,
    max_retries: Math.min(Math.max(Number(max_retries) || 5, 1), 10),
  });

  console.log(`[api] created job ${job.id} → ${job.method} ${job.url}`);

  res.status(202).json({
    id: job.id,
    status: job.status,
    message: "Job accepted and queued for processing",
  });
});

// GET /jobs/:id — get job state
router.get("/jobs/:id", (req: Request, res: Response) => {
  const job = getJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }
  res.json(job);
});

// GET /jobs — list all jobs
router.get("/jobs", (_req: Request, res: Response) => {
  const jobs = getAllJobs();
  res.json({ count: jobs.length, jobs });
});

export default router;
