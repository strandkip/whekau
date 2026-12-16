# 0001. TypeScript on Cloudflare Workers

- **Status:** Accepted (Joe, 16 December 2026, in asking for it)
- **Recorded:** 16 December 2026

## Decision

whēkau is written in TypeScript and runs on Cloudflare Workers, on the
maintainer's Workers Paid account. It is deployed with wrangler from
GitHub Actions, as korimako and kereru are.

## Reason

As for korimako (its decision 0001): this is a hosted service, which has
to run somewhere agents' MCP clients can reach without a machine to look
after, and the maintainer chose Workers. TypeScript is what the
platform, wrangler and the examples use. It also lets whēkau run the
IETF's own nits checker, which is JavaScript (0003).

The parts of the conventions that still apply are kept: the ISC licence
in every source file, the disclosure, `make test`, POSIX make, and no
GNU extensions in the Makefile.
