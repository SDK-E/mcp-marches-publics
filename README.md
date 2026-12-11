# mcp-marches-publics

[![CI](https://github.com/SDK-E/mcp-marches-publics/actions/workflows/ci.yml/badge.svg)](https://github.com/SDK-E/mcp-marches-publics/actions/workflows/ci.yml)
[![Live APIs](https://github.com/SDK-E/mcp-marches-publics/actions/workflows/live.yml/badge.svg)](https://github.com/SDK-E/mcp-marches-publics/actions/workflows/live.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An [MCP](https://modelcontextprotocol.io) server that gives AI assistants (Claude, ChatGPT, Cursor, any MCP client) direct access to **French public procurement data**: open calls for tenders and the contracts that were awarded. No API key, no account: it reads two free official sources.

- **[BOAMP](https://boamp-datadila.opendatasoft.com/explore/dataset/boamp/)** (DILA): the official journal of French public procurement. Calls for tenders, award notices, corrections, published every day.
- **[DECP](https://data.economie.gouv.fr/explore/dataset/decp-2022-marches-valides/)** (Ministry of the Economy): the essential data of awarded public contracts: buyer, winner, amount, duration, CPV code, number of bids.

Made by [SDK Enterprises](https://sdk.enterprises), an AI and software studio in Paris. Its sister server, [mcp-france-entreprises](https://github.com/SDK-E/mcp-france-entreprises), turns the SIRETs returned here into company names, directors and finances.

Listed in Claude's connector directory: [French public tenders (BOAMP and DECP)](https://claude.ai/directory/french-public-tenders).

## Tools

| Tool             | What it does                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `search_tenders` | Search BOAMP notices by words, département, contract type, buyer, BOAMP descriptor and date. By default: calls for tenders still open for bids, newest first |
| `get_tender`     | One notice in full: buyer SIRET, main CPV code, link to the tender documents, award criteria, deadlines, lots and conditions                                 |
| `search_awards`  | Awarded contracts (DECP) by winning company, buyer, subject, CPV code, place, date and amount                                                                |
| `award_stats`    | Count, total and median amount of awarded contracts grouped by winning company, buyer, CPV code, procedure or year                                           |

Example prompts:

- "Which calls for tenders on artificial intelligence are open in Île-de-France? Summarise the award criteria of each."
- "Who won the most IT services contracts (CPV 72) in Paris since 2025, and for how much?"
- "How much has the company with SIREN 123 456 789 won in public contracts each year?"
- "Show the last ten contracts awarded by the Région Île-de-France and how many bids each received."

## Install

### Use the public endpoint (nothing to install)

SDK Enterprises runs a public instance at **`https://mcp-marches.sdk.enterprises/mcp`** (Streamable HTTP, no sign-in). In Claude, connect it from the [connector directory](https://claude.ai/directory/french-public-tenders) in one click. In other clients, add the URL wherever they accept a remote MCP server. See [PRIVACY.md](PRIVACY.md) for what it logs.

In Claude Code:

```bash
claude mcp add --transport http marches-publics https://mcp-marches.sdk.enterprises/mcp
```

### Run it yourself

Requires Node.js 24 or later (the latest LTS is recommended).

```bash
git clone https://github.com/SDK-E/mcp-marches-publics.git
cd mcp-marches-publics
npm ci
npm run build
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "marches-publics": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-marches-publics/dist/index.js"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add marches-publics -- node /absolute/path/to/mcp-marches-publics/dist/index.js
```

### From npm (coming soon)

The npm package `@sdk-e/mcp-marches-publics` is not published yet. Once it is, `npx -y @sdk-e/mcp-marches-publics` will replace the `node /absolute/path/...` commands above.

### Host your own (Streamable HTTP)

The server can run as a remote MCP server, for example behind a reverse proxy, so that Claude, ChatGPT and other clients connect by URL. It runs statelessly at `/mcp` and answers `GET /healthz`. From the cloned repository:

```bash
docker build -t mcp-marches-publics .
docker run -p 3000:3000 -e MCP_ALLOWED_HOSTS=mcp.example.com mcp-marches-publics
```

Without Docker: `MCP_TRANSPORT=http MCP_HTTP_HOST=0.0.0.0 MCP_ALLOWED_HOSTS=mcp.example.com node dist/index.js`.

## Settings

All optional, through environment variables:

| Variable              | Default                                                    |
| --------------------- | ---------------------------------------------------------- |
| `MP_BOAMP_BASE_URL`   | BOAMP `boamp` dataset on opendatasoft                      |
| `MP_BOAMP_NOTICE_URL` | `https://www.boamp.fr/pages/avis/?q=idweb:` (notice links) |
| `MP_DECP_BASE_URL`    | DECP `decp-2022-marches-valides` dataset on opendatasoft   |
| `MP_MAX_PER_SECOND`   | `5` requests per second to each source, from 1 to 10       |
| `MP_TIMEOUT_MS`       | `20000`                                                    |
| `MP_USER_AGENT`       | `mcp-marches-publics (+repository URL)`                    |
| `MCP_TRANSPORT`       | `stdio`; `http` serves Streamable HTTP at `/mcp`           |
| `MCP_HTTP_HOST`       | `127.0.0.1` (`0.0.0.0` in the Docker image)                |
| `MCP_HTTP_PORT`       | `3000`                                                     |
| `MCP_ALLOWED_HOSTS`   | Host names accepted in HTTP mode, comma separated          |

## Good to know

- **Amounts are declared values**, excluding VAT, often the ceiling of a framework agreement, and a few are typing errors. Totals can be skewed by one outlier: `award_stats` also returns the median.
- The DECP dataset holds contracts in the 2022 format, mandatory since 2024. Buyers must publish contracts of 40,000 EUR and more; some publish late or not at all.
- DECP rows name companies by SIRET only. Look the names up with a company register tool such as [mcp-france-entreprises](https://github.com/SDK-E/mcp-france-entreprises).
- `get_tender` leaves out contact names, emails and phone numbers. The link to the notice has them.
- The server only reads. It never writes anywhere and never submits a bid.
- The public endpoint shares the sources' rate limits between all its users. For heavy use, run your own copy.

## Development

```bash
npm ci
npm run check       # format, lint, typecheck, build and tests (HTTP is mocked)
npm run test:live   # the same queries against the real APIs (network needed)
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md).

## Licence

MIT. Data: Licence Ouverte / Open Licence 2.0 (Etalab) for the BOAMP and the DECP.
