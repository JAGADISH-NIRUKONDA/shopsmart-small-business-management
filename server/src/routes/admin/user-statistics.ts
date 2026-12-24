import { Router, type NextFunction, type Request, type Response } from "express";
import { authenticateJwt, requireRole } from "../../middleware/auth.js";
import { User, UserRole } from "../../models/User.js";

const userStatisticsRouter = Router();

userStatisticsRouter.get(
  "/total",
  authenticateJwt,
  requireRole(UserRole.SUPER_ADMIN),
  async (_request: Request, response: Response, next: NextFunction) => {
    try {
      const totalUsers = await User.countDocuments();
      response.status(200).json({ totalUsers });
    } catch (error) {
      next(error);
    }
  }
);

export default userStatisticsRouter;
