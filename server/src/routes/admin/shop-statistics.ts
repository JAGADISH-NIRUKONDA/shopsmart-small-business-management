import { Router, type NextFunction, type Request, type Response } from "express";
import { authenticateJwt, requireRole } from "../../middleware/auth.js";
import { Shop } from "../../models/Shop.js";
import { UserRole } from "../../models/User.js";

const shopStatisticsRouter = Router();

shopStatisticsRouter.get(
  "/total",
  authenticateJwt,
  requireRole(UserRole.SUPER_ADMIN),
  async (_request: Request, response: Response, next: NextFunction) => {
    try {
      const totalShops = await Shop.countDocuments();
      response.status(200).json({ totalShops });
    } catch (error) {
      next(error);
    }
  }
);

export default shopStatisticsRouter;
