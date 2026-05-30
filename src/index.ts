import express from "express";
import { initDb } from "./db";
import { startWorker } from "./worker";
import routes from "./routes";

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

async function main() {
  await initDb();

  const app = express();
  app.use(express.json());
  app.use(routes);

  app.listen(PORT, () => {
    console.log(`[server] retry-engine running on http://localhost:${PORT}`);
  });

  startWorker();
}

main().catch((err) => {
  console.error("[fatal]", err);
  process.exit(1);
});
