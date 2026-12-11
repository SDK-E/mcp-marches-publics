import { z } from "zod";

const envSchema = z.object({
  MP_BOAMP_BASE_URL: z.url().default("https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp"),
  MP_BOAMP_NOTICE_URL: z.url().default("https://www.boamp.fr/pages/avis/?q=idweb:"),
  /** Official DECP (contract award data, 2022 format) published by the Ministry of the Economy. */
  MP_DECP_BASE_URL: z
    .url()
    .default("https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/decp-2022-marches-valides"),
  MP_USER_AGENT: z.string().min(1).default("mcp-marches-publics (+https://github.com/SDK-E/mcp-marches-publics)"),
  MP_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
  MP_MAX_PER_SECOND: z.coerce.number().int().min(1).max(10).default(5),
  MCP_TRANSPORT: z.enum(["stdio", "http"]).default("stdio"),
  MCP_HTTP_HOST: z.string().min(1).default("127.0.0.1"),
  MCP_HTTP_PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  /** Comma-separated host names the HTTP server answers to (DNS rebinding protection). */
  MCP_ALLOWED_HOSTS: z.string().optional(),
});

/** Runtime settings. Every value can be overridden by an environment variable. */
export interface Config {
  boampBaseUrl: string;
  /** Prefix of a notice's public page; the notice number is appended. */
  boampNoticeUrl: string;
  decpBaseUrl: string;
  userAgent: string;
  timeoutMs: number;
  /** Max requests per second to each API. */
  maxPerSecond: number;
  /** stdio for local clients, http for a hosted Streamable HTTP server. */
  transport: "stdio" | "http";
  httpHost: string;
  httpPort: number;
  /** Host names the HTTP server accepts; unset means localhost only when bound to localhost. */
  allowedHosts?: string[];
}

/** Reads the settings from the environment; throws a readable error on an invalid value. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid settings: ${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;
  return {
    boampBaseUrl: e.MP_BOAMP_BASE_URL,
    boampNoticeUrl: e.MP_BOAMP_NOTICE_URL,
    decpBaseUrl: e.MP_DECP_BASE_URL,
    userAgent: e.MP_USER_AGENT,
    timeoutMs: e.MP_TIMEOUT_MS,
    maxPerSecond: e.MP_MAX_PER_SECOND,
    transport: e.MCP_TRANSPORT,
    httpHost: e.MCP_HTTP_HOST,
    httpPort: e.MCP_HTTP_PORT,
    allowedHosts: e.MCP_ALLOWED_HOSTS?.split(",")
      .map((h) => h.trim())
      .filter(Boolean),
  };
}
