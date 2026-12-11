# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- README links the listing in Claude's connector directory.
- Tool descriptions are self-contained: they no longer refer to other tools.

## [0.1.0] - 2026-12-11

### Added

- `search_tenders`: search BOAMP notices (calls for tenders still open by default, awards, corrections and more) by words, département, contract type, buyer, descriptor and date.
- `get_tender`: one BOAMP notice in full, with the buyer SIRET, main CPV code, tender documents link and award criteria pulled out, and contact details left out.
- `search_awards`: awarded contracts from the official DECP data, by winning company, buyer, subject, CPV code, place, date and amount.
- `award_stats`: count, total and median amount of awarded contracts grouped by winning company, buyer, CPV code, procedure or year.
- Streamable HTTP mode (`MCP_TRANSPORT=http`), Docker image, MCP Registry metadata.
- Weekly live checks against the real APIs.

[Unreleased]: https://github.com/SDK-E/mcp-marches-publics/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/SDK-E/mcp-marches-publics/releases/tag/v0.1.0
