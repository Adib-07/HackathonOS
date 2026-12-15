import { Router, type IRouter } from "express";
import competitionsRouter from "./competitions";
import evidenceRouter from "./evidence";
import intelRouter from "./intel";
import teamsRouter, { publicTeamsRouter } from "./teams";
import { requireAuthenticatedUser } from "../middlewares/auth";
import healthRouter from "./health";

const router: IRouter = Router();

router.use(healthRouter);
// Public routes (no auth required)
router.use("/teams", publicTeamsRouter);
// Protected routes (auth required)
router.use(requireAuthenticatedUser, competitionsRouter);
router.use(requireAuthenticatedUser, evidenceRouter);
router.use(requireAuthenticatedUser, intelRouter);
router.use(requireAuthenticatedUser, teamsRouter);

export default router;
