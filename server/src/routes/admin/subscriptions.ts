import { Router } from "express";
import { authenticateJwt, requireRole } from "../../middleware/auth.js";
import { UserRole } from "../../models/User.js";

const subscriptionsRouter = Router();

subscriptionsRouter.use(authenticateJwt, requireRole(UserRole.SUPER_ADMIN));

export default subscriptionsRouter;
