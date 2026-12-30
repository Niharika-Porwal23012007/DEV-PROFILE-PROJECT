import { Request, Response, NextFunction } from 'express';

export class AppError extends Error {
  code: string;
  statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) {
  const statusCode = err.statusCode || (err.status ? err.status : 500);
  const code = err.code || (statusCode === 429 ? 'RATE_LIMITED' : statusCode === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR');
  if (statusCode >= 500) {
    console.error('[Error]', code, err.message || err);
  }
  const message =
    statusCode >= 500 && process.env.NODE_ENV === 'production' && !(err instanceof AppError)
      ? 'An unexpected server error occurred'
      : err.message || 'An unexpected server error occurred';

  res.status(statusCode).json({
    error: {
      code,
      message
    }
  });
}
