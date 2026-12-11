import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig, type Config } from "./config.js";
import { JsonClient, type FetchFn } from "./http.js";
import { OdsDataset } from "./ods.js";
import { BoampApi, NOTICE_KINDS, CONTRACT_TYPES } from "./boamp.js";
import { DecpApi, GROUP_BY } from "./decp.js";

/** Every tool only reads public data: same hints, plus the title directories show. */
const lookupAnnotations = (title: string) => ({ title, readOnlyHint: true, openWorldHint: true }) as const;

const { version: VERSION } = createRequire(import.meta.url)("../package.json") as { version: string };

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}
function fail(e: unknown) {
  return { isError: true, content: [{ type: "text" as const, text: (e as Error).message ?? String(e) }] };
}

export interface Deps {
  boamp: BoampApi;
  decp: DecpApi;
}

export function makeDeps(cfg: Config = loadConfig(), fetchFn?: FetchFn): Deps {
  return {
    boamp: new BoampApi(new OdsDataset(new JsonClient(cfg.boampBaseUrl, cfg, fetchFn)), cfg.boampNoticeUrl),
    decp: new DecpApi(new OdsDataset(new JsonClient(cfg.decpBaseUrl, cfg, fetchFn))),
  };
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const offset = z.number().int().min(0).max(9950).optional().describe("Skip this many results, for paging");

const awardFilters = {
  supplier: z.string().optional().describe("Winning company: SIREN (all its establishments) or SIRET"),
  buyer: z.string().optional().describe("Public buyer: SIREN or SIRET"),
  q: z.string().optional().describe("Words to find in the contract subject"),
  cpv: z
    .string()
    .optional()
    .describe("CPV code or its first digits, e.g. 72 (IT services), 7221 (software), 79341 (advertising)"),
  place: z
    .string()
    .optional()
    .describe("Place of performance: département code (75), postcode or Insee commune code, or their first digits"),
  since: isoDate.optional().describe("Notified on or after this date (YYYY-MM-DD)"),
  until: isoDate.optional().describe("Notified on or before this date (YYYY-MM-DD)"),
  min_amount: z.number().min(0).optional().describe("Minimum amount in euros excluding VAT"),
};

const AMOUNT_NOTE =
  "Amounts are the values buyers declare (often the maximum of a framework agreement), excluding VAT, not money spent.";

export function createServer(deps: Deps = makeDeps()): McpServer {
  const server = new McpServer({ name: "mcp-marches-publics", version: VERSION });

  server.registerTool(
    "search_tenders",
    {
      title: "Search French public tenders",
      description:
        "Search notices published in the BOAMP, the French official journal of public procurement (all French " +
        "calls for tenders above 90k EUR, many smaller ones, and French notices sent to the EU journal). By default " +
        "returns calls for tenders still open for bids, newest first. Use kind=award for award notices. " +
        "Returns the notice number, subject, buyer, deadline, value band and a link to the notice.",
      inputSchema: {
        q: z.string().optional().describe("Words to find in the subject, e.g. 'intelligence artificielle'"),
        kind: z
          .enum([...(Object.keys(NOTICE_KINDS) as (keyof typeof NOTICE_KINDS)[]), "any"])
          .optional()
          .describe("Notice kind (default call = call for tenders)"),
        open_only: z
          .boolean()
          .optional()
          .describe("Only notices whose response deadline is still ahead (default true for calls)"),
        departement: z.string().optional().describe("Département code, e.g. 75, 2A or 974"),
        contract_type: z.enum(Object.keys(CONTRACT_TYPES) as [keyof typeof CONTRACT_TYPES]).optional(),
        buyer: z.string().optional().describe("Words in the buyer's name, e.g. 'Région Île-de-France'"),
        keyword: z
          .string()
          .optional()
          .describe("BOAMP descriptor, e.g. 'Logiciel', 'Prestations informatiques', 'Formation'"),
        published_since: isoDate.optional().describe("Published on or after this date (YYYY-MM-DD)"),
        limit: z.number().int().min(1).max(50).optional().describe("How many, 1-50 (default 10)"),
        offset,
      },
      annotations: lookupAnnotations("Search French public tenders"),
    },
    async (args) => {
      try {
        return ok(await deps.boamp.search(args));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    "get_tender",
    {
      title: "Read one BOAMP notice",
      description:
        "Full content of one BOAMP notice by its number (e.g. 26-112605): buyer and its SIRET, main CPV code, link to " +
        "the tender documents, award criteria, deadlines, lots and conditions, as labelled lines. Contact names, " +
        "emails and phone numbers are left out; the notice link has them.",
      inputSchema: { id: z.string().describe("BOAMP notice number (idweb), e.g. 26-112605, or the notice URL") },
      annotations: lookupAnnotations("Read one BOAMP notice"),
    },
    async ({ id }) => {
      try {
        const n = await deps.boamp.get(id);
        return n ? ok(n) : fail(new Error(`No BOAMP notice ${id}`));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    "search_awards",
    {
      title: "Search awarded French public contracts",
      description:
        "Contracts awarded by French public buyers, from the official essential procurement data (DECP, 2022 format, " +
        "published by the Ministry of the Economy). Filter by winning company, buyer, subject, CPV code, place, date " +
        "and amount; newest first. Returns the buyer and winner SIRETs, amount, duration, CPV, procedure and number of " +
        "bids. " +
        AMOUNT_NOTE,
      inputSchema: {
        ...awardFilters,
        limit: z.number().int().min(1).max(50).optional().describe("How many, 1-50 (default 10)"),
        offset,
      },
      annotations: lookupAnnotations("Search awarded French public contracts"),
    },
    async (args) => {
      try {
        return ok(await deps.decp.search(args));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    "award_stats",
    {
      title: "Public contract award statistics",
      description:
        "Count and total amount of awarded French public contracts (DECP), grouped by winning company (main " +
        "contractor SIRET), buyer, CPV code, procedure or year, filtered by winner, buyer, subject, CPV code, place, date " +
        "and amount, plus the median " +
        "amount, which resists outliers. Answers " +
        "questions like 'who wins this buyer's IT contracts' or 'how much does this company win each year'. " +
        AMOUNT_NOTE,
      inputSchema: {
        group_by: z.enum(Object.keys(GROUP_BY) as [keyof typeof GROUP_BY]).describe("What to group by"),
        order: z
          .enum(["amount", "contracts"])
          .optional()
          .describe("Rank by total amount (default) or number of contracts; years are listed newest first"),
        ...awardFilters,
        limit: z.number().int().min(1).max(100).optional().describe("How many groups, 1-100 (default 10)"),
      },
      annotations: lookupAnnotations("Public contract award statistics"),
    },
    async (args) => {
      try {
        return ok(await deps.decp.stats(args));
      } catch (e) {
        return fail(e);
      }
    },
  );

  return server;
}
