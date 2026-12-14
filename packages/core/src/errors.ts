/**
 * Every failure is an AppError with:
 *  - code: stable machine code (logged + shown to admins)
 *  - userMessageKey: i18n key for a friendly message shown to the business owner
 *  - retryable: whether background jobs should retry
 */
export const ErrorCodes = {
  UNAUTHENTICATED: "UNAUTHENTICATED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION: "VALIDATION",
  RATE_LIMITED: "RATE_LIMITED",
  CONFLICT: "CONFLICT",
  PLAN_LIMIT_REACHED: "PLAN_LIMIT_REACHED",
  INSUFFICIENT_CREDITS: "INSUFFICIENT_CREDITS",
  SUBSCRIPTION_INACTIVE: "SUBSCRIPTION_INACTIVE",
  SOCIAL_TOKEN_EXPIRED: "SOCIAL_TOKEN_EXPIRED",
  SOCIAL_NOT_CONNECTED: "SOCIAL_NOT_CONNECTED",
  PUBLISH_FAILED: "PUBLISH_FAILED",
  AI_TIMEOUT: "AI_TIMEOUT",
  AI_PROVIDER_ERROR: "AI_PROVIDER_ERROR",
  AI_NO_PROVIDER: "AI_NO_PROVIDER",
  VIDEO_GENERATION_FAILED: "VIDEO_GENERATION_FAILED",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  STORAGE_FAILED: "STORAGE_FAILED",
  UPLOAD_REJECTED: "UPLOAD_REJECTED",
  BRAND_INCOMPLETE: "BRAND_INCOMPLETE",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

const HTTP_STATUS: Partial<Record<ErrorCode, number>> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  BRAND_INCOMPLETE: 422,
  RATE_LIMITED: 429,
  CONFLICT: 409,
  PLAN_LIMIT_REACHED: 402,
  INSUFFICIENT_CREDITS: 402,
  SUBSCRIPTION_INACTIVE: 402,
};

const RETRYABLE = new Set<ErrorCode>([
  "AI_TIMEOUT",
  "AI_PROVIDER_ERROR",
  "PUBLISH_FAILED",
  "STORAGE_FAILED",
  "VIDEO_GENERATION_FAILED",
  "INTERNAL",
]);

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly userMessageKey: string;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message?: string,
    opts: { details?: Record<string, unknown>; retryable?: boolean; cause?: unknown; userMessageKey?: string } = {},
  ) {
    super(message ?? code, { cause: opts.cause });
    this.name = "AppError";
    this.code = code;
    this.userMessageKey = opts.userMessageKey ?? `errors.${code}`;
    this.retryable = opts.retryable ?? RETRYABLE.has(code);
    this.details = opts.details;
  }

  get httpStatus(): number {
    return HTTP_STATUS[this.code] ?? 500;
  }
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof Error) return new AppError("INTERNAL", err.message, { cause: err });
  return new AppError("INTERNAL", String(err));
}
