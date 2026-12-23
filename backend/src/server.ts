import express, { type NextFunction, type Request, type Response } from "express";
import { config } from "./config/solver.config.js";
import { plannerRouter } from "./routes/planner.routes.js";
import { PlannerError } from "./types/planner.types.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (origin === config.corsOrigin || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return void res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: `${config.maxBodyKb}kb` }));
  app.use("/api/planner", plannerRouter);

  app.use((_req, res) => void res.status(404).json({ code: "NOT_FOUND", message: "Not found." }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof PlannerError) {
      if (res.headersSent || err.code === "CLIENT_DISCONNECTED") return;
      return void res.status(err.httpStatus).json({ code: err.code, message: err.message, details: err.details });
    }
    const e = err as { type?: string; status?: number };
    if (e.type === "entity.parse.failed") return void res.status(400).json({ code: "INVALID_REQUEST", message: "Request body is not valid JSON." });
    if (e.type === "entity.too.large") return void res.status(413).json({ code: "INVALID_REQUEST", message: "Request body too large." });
    console.error(err);
    res.status(500).json({ code: "INTERNAL", message: "Unexpected backend error." });
  });
  return app;
}

if (import.meta.url === new URL(process.argv[1] ?? "", "file://").href || process.argv[1]?.endsWith("server.ts") || process.argv[1]?.endsWith("server.js")) {
  createApp().listen(config.port, () => console.log(`Lazy Planner backend on http://localhost:${config.port} (solver: ${config.solverPath})`));
}
