import "dotenv/config";
import path from "node:path";
import express from "express";
import { connectDatabase } from "./config/database";
import { SUBSCRIPTION_PLAN_LIST } from "./config/subscription-plans";
import { authenticateJwt, requireRole } from "./middleware/auth";
import { errorHandler } from "./middleware/errorHandler";
import { UserRole } from "./models/User";
import authRouter from "./routes/auth";
import rolesRouter from "./routes/admin/roles.js";
import settingsRouter from "./routes/admin/settings.js";
import subscriptionsRouter from "./routes/admin/subscriptions.js";
import adminUsersRouter from "./routes/admin/users.js";
import brandsRouter from "./routes/brands";
import categoriesRouter from "./routes/categories";
import employeesRouter from "./routes/employees";
import healthRouter from "./routes/health";
import inventoryRouter from "./routes/inventory";
import productsRouter from "./routes/products";

const app = express();
app.disable("x-powered-by");
const port = Number(process.env.PORT ?? 5000);

const allowedOrigin = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";

app.use((request, response, next) => {
  response.header("X-Content-Type-Options", "nosniff");
  response.header("X-Frame-Options", "DENY");
  response.header("Referrer-Policy", "no-referrer");
  response.header("Access-Control-Allow-Origin", allowedOrigin);
  response.header(
    "Access-Control-Allow-Methods",
    "GET,POST,PUT,PATCH,DELETE,OPTIONS"
  );
  response.header(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  if (request.method === "OPTIONS") {
    response.sendStatus(204);
    return;
  }

  next();
});

app.use(express.json({ limit: "10mb" }));
app.use("/uploads", express.static(path.resolve("uploads")));
app.use("/api/health", healthRouter);
app.use("/api/auth", authRouter);
app.use("/api/admin/roles", rolesRouter);
app.use("/api/admin/settings", settingsRouter);
app.use("/api/admin/subscriptions", subscriptionsRouter);
app.use("/api/admin/users", adminUsersRouter);
app.use("/api/brands", brandsRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/employees", employeesRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/products", productsRouter);
app.get(
  "/api/admin/subscription-plans",
  authenticateJwt,
  requireRole(UserRole.SUPER_ADMIN),
  (_request, response) => {
    response.status(200).json({ plans: SUBSCRIPTION_PLAN_LIST });
  }
);

app.use((_request, response) => {
  response.status(404).json({ error: "Route not found" });
});

app.use(errorHandler);

async function startServer(): Promise<void> {
  try {
    await connectDatabase();
    console.log("MongoDB connected");

    const server = app.listen(port, () => {
      console.log(`ShopSmart server listening on port ${port}`);
    });

    server.on("error", (error) => {
      console.error("Server error:", error);
      process.exitCode = 1;
    });
  } catch (error) {
    console.error("Failed to start ShopSmart server:", error);
    process.exitCode = 1;
  }
}

void startServer();

