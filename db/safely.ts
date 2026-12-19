import "server-only";
import { DrizzleQueryError } from "drizzle-orm";

/**
 * Drizzle puts every query value in its error message, including encrypted keys and emails.
 * Wrap server entry points in this so those values never reach the logs.
 */
export function safely<Args extends unknown[], Result>(work: (...args: Args) => Promise<Result>) {
  return async (...args: Args): Promise<Result> => {
    try {
      return await work(...args);
    } catch (error) {
      if (!(error instanceof DrizzleQueryError)) throw error;
      const cause = error.cause as { code?: unknown } | undefined;
      const code = typeof cause?.code === "string" ? cause.code : "unknown";
      throw new Error(`Database query failed (${code})`);
    }
  };
}
