# Security policy

## Supported versions

Security fixes go into the latest released version.

## Reporting a vulnerability

Please do not open a public issue. Report it privately through [GitHub security advisories](https://github.com/SDK-E/mcp-marches-publics/security/advisories/new), or by email to **hello@sdk.enterprises** with "Security" in the subject.

Include the version, what you found, and how to reproduce it. We acknowledge reports within 3 working days and keep you informed until the fix is released.

## Scope

This server only reads public APIs and never writes data. Relevant reports include anything that lets tool arguments reach other hosts, inject into upstream queries, or leak data from the machine running the server.
