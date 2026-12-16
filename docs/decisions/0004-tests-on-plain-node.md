# 0004. Tests on plain Node.js, so they run on OpenBSD

- **Status:** Accepted
- **Recorded:** 16 December 2026

## Decision

`make test` runs the tests with Node.js's own test runner and its type
stripping, with no packages installed, as korimako's do (its decision
0004). The network, the edge cache, the hourly counter and idnits3 are
all passed in to the code that uses them, and the tests stand in for
each: `test/world.ts` is a fake IETF, made up for the tests in the
shapes the real services use. Only `src/index.ts`, `src/counter.ts` and
`src/idnits3.ts` touch the Workers runtime or idnits3, and the tests
load none of them.

`make check`, after `npm ci`, adds idnits3's own test
(`test/idnits3.check.ts`), the type check, and a dry-run bundle.

## Reason

The conventions (0007) want the tests to run on Linux and on OpenBSD.
wrangler's runtime has no OpenBSD build, and idnits3 is a package that
`make test` should not need. Since there is no C here to run under
ASan, the conventions' fuzzing rule is met by `test/fuzz.test.ts`, which
throws generated names and documents at everything that reads a
client's input or the IETF's answers.

The fake IETF is made up rather than recorded, so that no IETF text is
copied into the repository. It was checked against the real services
by hand on 16 December 2026: every tool, run from Node.js against
Datatracker, the archive, the RFC Editor, bib.ietf.org and
author-tools, and idnits3 under `wrangler dev`.

CI runs the tests on Linux only: GitHub has no hosted OpenBSD runners.
OpenBSD is tested by hand, in the maintainer's OpenBSD test machine,
before a release and after any change to how `make test` runs the
tests, as for tui and dnssec-bind9-jwk.
