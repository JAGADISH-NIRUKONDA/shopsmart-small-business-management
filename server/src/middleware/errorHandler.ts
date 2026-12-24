import { ErrorRequestHandler } from "express";

type HttpError = Error & {
  status?: number;
  statusCode?: number;
};

export const errorHandler: ErrorRequestHandler = (
  error: HttpError,
  _request,
  response,
  _next,
) => {
  const status = error.status ?? error.statusCode ?? 500;
  const message =
    status >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : error.message;

  console.error(error);
  response.status(status).json({ error: message });
};

