/** Stable, typed domain errors — mapped to the API error envelope at the edge. */
export type DomainErrorCode =
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "FORBIDDEN"
  | "VALIDATION"
  | "CONFLICT";

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export const notFound = (what: string, id?: string) =>
  new DomainError("NOT_FOUND", `${what} not found`, id ? { id } : undefined);
export const alreadyExists = (what: string, id?: string) =>
  new DomainError("ALREADY_EXISTS", `${what} already exists`, id ? { id } : undefined);
export const forbidden = (message = "Insufficient permissions") =>
  new DomainError("FORBIDDEN", message);
export const validation = (message: string, details?: Record<string, unknown>) =>
  new DomainError("VALIDATION", message, details);
export const conflict = (message: string) => new DomainError("CONFLICT", message);
