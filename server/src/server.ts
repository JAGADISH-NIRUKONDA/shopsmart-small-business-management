import "dotenv/config";
import path from "node:path";
import express from "express";
import { connectDatabase } from "./config/database";
import { errorHandler } from "./middleware/errorHandler";
import authRouter from "./routes/auth";
import brandsRouter from "./routes/brands";
import categoriesRouter from "./routes/categories";
import healthRouter from "./routes/health";
import inventoryRouter from "./routes/inventory";
import productsRouter from "./routes/products";

const app = express();
const port = Number(process.env.PORT ?? 5000);

const allowedOrigin = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";

app.use((request, response, next) => {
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
app.use("/api/brands", brandsRouter);
app.use("/api/categories", categoriesRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/products", productsRouter);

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

