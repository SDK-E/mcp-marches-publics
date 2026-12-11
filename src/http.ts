import ky, { HTTPError, type KyInstance } from "ky";
import pThrottle from "p-throttle";
import type { Config } from "./config.js";

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

export type FetchFn = (input: Request, init?: RequestInit) => Promise<Response>;
type Params = Record<string, string | number | boolean | undefined>;

/**
 * JSON client for one public API: per-client rate limit (p-throttle),
 * timeout and retries that honour Retry-After (ky).
 */
export class JsonClient {
  private readonly http: KyInstance;
  private readonly host: string;

  constructor(
    baseUrl: string,
    cfg: Pick<Config, "userAgent" | "timeoutMs" | "maxPerSecond">,
    fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) {
    this.host = new URL(baseUrl).host;
    const throttled = pThrottle({ limit: cfg.maxPerSecond, interval: 1000 })(fetchFn);
    this.http = ky.create({
      prefix: baseUrl,
      timeout: cfg.timeoutMs,
      headers: { accept: "application/json", "user-agent": cfg.userAgent },
      retry: { limit: 2, statusCodes: [408, 429, 500, 502, 503, 504], maxRetryAfter: 5000 },
      fetch: throttled,
    });
  }

  async get<T>(path: string, params: Params): Promise<T> {
    const searchParams: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") searchParams[k] = String(v);
    }
    try {
      return await this.http.get(path, { searchParams }).json<T>();
    } catch (e) {
      if (e instanceof HTTPError) {
        const body = typeof e.data === "string" ? e.data : JSON.stringify(e.data ?? "");
        throw new ApiError(`${this.host} answered ${e.response.status}: ${body.slice(0, 200)}`, e.response.status);
      }
      throw new ApiError(`Request to ${this.host} failed: ${(e as Error).message}`);
    }
  }
}
