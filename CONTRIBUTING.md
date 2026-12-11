# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Before you start

- For a bug, open an issue with the tool, the arguments and what you got back.
- For a new tool or data source, open an issue first so we can agree on the shape. We only add free, official, public data sources.

## Setup

Node.js 24 or later (latest LTS recommended).

```bash
npm ci
npm run check   # format, lint, typecheck, build, tests
```

Tests mock HTTP, so they run offline. If you change a query, also check it once against the live API and say so in the pull request.

## Pull requests

- Keep each pull request to one change.
- Add or update tests for any behaviour change.
- Update `README.md` when a tool, argument or setting changes, and add a line to `CHANGELOG.md` under **Unreleased**.
- Use clear commit messages in the imperative mood, for example "Add a region filter to search_tenders".

## Releases

Maintainers bump the version in `package.json` and `server.json`, move the **Unreleased** notes in `CHANGELOG.md` under the new version, then publish a GitHub release with a new `vX.Y.Z` tag and those notes. Publishing the release runs the release workflow, which checks the code and publishes the same version to npm with provenance. Publishing uses npm trusted publishing (GitHub OIDC), so the repository stores no npm token; the package's trusted publisher on npmjs.com must name this repository, `release.yml` and the `npm` environment. The same release lists the version in the MCP Registry (GitHub OIDC) and pushes the Docker image to `ghcr.io/sdk-e/mcp-marches-publics`.

By contributing, you agree that your contributions are licensed under the MIT licence.
