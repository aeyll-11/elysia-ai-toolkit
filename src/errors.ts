export class AIError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "AIError";
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

export class ProviderNotConfiguredError extends AIError {
  providerKey?: string;
  constructor(message: string, options?: { cause?: unknown; providerKey?: string }) {
    super(message, options);
    this.name = "ProviderNotConfiguredError";
    this.providerKey = options?.providerKey;
  }
}

export class ModelDefaultNotConfiguredError extends AIError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ModelDefaultNotConfiguredError";
  }
}

export class SchemaValidationError extends AIError {
  raw: unknown;
  issues: unknown;
  constructor(message: string, options?: { cause?: unknown; raw?: unknown; issues?: unknown }) {
    super(message, options);
    this.name = "SchemaValidationError";
    this.raw = options?.raw;
    this.issues = options?.issues;
  }
}

export class ToolExecutionError extends AIError {
  toolName?: string;
  constructor(message: string, options?: { cause?: unknown; toolName?: string }) {
    super(message, options);
    this.name = "ToolExecutionError";
    this.toolName = options?.toolName;
  }
}

export class ProviderError extends AIError {
  statusCode?: number;
  constructor(message: string, options?: { cause?: unknown; statusCode?: number }) {
    super(message, options);
    this.name = "ProviderError";
    this.statusCode = options?.statusCode;
  }
}

// Failover-ready classes.
export class RateLimitedError extends ProviderError {
  constructor(message: string, options?: { cause?: unknown; statusCode?: number }) {
    super(message, options);
    this.name = "RateLimitedError";
  }
}
export class OverloadedError extends ProviderError {
  constructor(message: string, options?: { cause?: unknown; statusCode?: number }) {
    super(message, options);
    this.name = "OverloadedError";
  }
}
export class InsufficientCreditsError extends ProviderError {
  constructor(message: string, options?: { cause?: unknown; statusCode?: number }) {
    super(message, options);
    this.name = "InsufficientCreditsError";
  }
}

export type FailoverableError = RateLimitedError | OverloadedError | InsufficientCreditsError;

const statusOf = (err: unknown): number | undefined => {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as Record<string, unknown>;
  const s = e.statusCode ?? e.status ?? (e.data as Record<string, unknown> | undefined)?.status;
  return typeof s === "number" ? s : undefined;
};

const messageOf = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === "string" ? err : "unknown provider error";

/**
 * Map an SDK/network error to the toolkit's typed hierarchy by HTTP status and
 * error name. Anything unclassified becomes a `ProviderError`. Already-typed
 * `AIError`s pass through unchanged.
 */
export const normalizeProviderError = (err: unknown): AIError => {
  if (err instanceof AIError) return err;

  const status = statusOf(err);
  const name = err instanceof Error ? err.name : "";
  const message = messageOf(err);
  const opts = { cause: err, statusCode: status };

  if (status === 429 || /rate.?limit/i.test(name) || /rate.?limit/i.test(message)) {
    return new RateLimitedError(message, opts);
  }
  if (status === 529 || status === 503 || /overload/i.test(message)) {
    return new OverloadedError(message, opts);
  }
  if (status === 402 || /insufficient|quota|credit|billing/i.test(message)) {
    return new InsufficientCreditsError(message, opts);
  }
  return new ProviderError(message, opts);
};
