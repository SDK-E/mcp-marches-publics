#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { listen } from "./remote.js";
import { createServer, makeDeps } from "./server.js";

try {
  const cfg = loadConfig();
  const deps = makeDeps(cfg);
  if (cfg.transport === "http") {
    await listen(deps, cfg);
    console.error(`mcp-marches-publics: listening on http://${cfg.httpHost}:${cfg.httpPort}/mcp`);
  } else {
    await createServer(deps).connect(new StdioServerTransport());
  }
} catch (e) {
  console.error(`mcp-marches-publics: ${(e as Error).message}`);
  process.exit(1);
}
