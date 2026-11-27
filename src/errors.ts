import { Data } from "effect";

export class BadRequestError extends Data.TaggedError("BadRequestError")<{
  readonly message: string;
}> {}

export class ForbiddenError extends Data.TaggedError("ForbiddenError")<{
  readonly message: string;
}> {}

export class NotFoundError extends Data.TaggedError("NotFoundError")<{
  readonly message: string;
}> {}

export class ConflictError extends Data.TaggedError("ConflictError")<{
  readonly message: string;
}> {}

export class RateLimitedError extends Data.TaggedError("RateLimitedError")<{
  readonly message: string;
}> {}

export class DbError extends Data.TaggedError("DbError")<{
  readonly operation: string;
  readonly cause: unknown;
}> {}

export class CryptoError extends Data.TaggedError("CryptoError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class MailError extends Data.TaggedError("MailError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class QueueError extends Data.TaggedError("QueueError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type AppError =
  | BadRequestError
  | ForbiddenError
  | NotFoundError
  | ConflictError
  | RateLimitedError
  | DbError
  | CryptoError
  | MailError
  | QueueError;
