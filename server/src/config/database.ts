import mongoose from "mongoose";

export async function connectDatabase(): Promise<typeof mongoose> {
  const mongoUri = process.env.MONGODB_URI;

  if (!mongoUri) {
    throw new Error("MONGODB_URI is not configured");
  }

  return mongoose.connect(mongoUri);
}

