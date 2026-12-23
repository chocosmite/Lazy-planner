import { Router } from "express";
import { health, solve } from "../controllers/planner.controller.js";

export const plannerRouter = Router();
plannerRouter.post("/solve", solve);
plannerRouter.get("/health", health);
