import { Router, type NextFunction, type Request, type Response } from "express";
import { authenticateJwt, requireRole } from "../../middleware/auth.js";
import { UserRole } from "../../models/User.js";
import { ROLE_PERMISSIONS } from "../../utils/permissions.js";

const rolesRouter = Router();

rolesRouter.use(authenticateJwt, requireRole(UserRole.SUPER_ADMIN));

rolesRouter.get(
  "/",
  (_request: Request, response: Response, next: NextFunction) => {
    try {
      const roles = Object.values(UserRole).map((role) => ({
        role,
        permissions: ROLE_PERMISSIONS[role] ?? [],
      }));

      response.status(200).json({ roles });
    } catch (error) {
      next(error);
    }
  }
);

export default rolesRouter;
