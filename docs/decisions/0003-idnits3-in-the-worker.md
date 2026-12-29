# 0003. idnits3 in the Worker, kept current by Dependabot

- **Status:** Accepted (Joe, 16 December 2026)
- **Recorded:** 16 December 2026

## Decision

`ietf_nits` runs idnits3, the IETF's nits checker
([@ietf-tools/idnits](https://github.com/ietf-tools/idnits),
BSD-3-Clause), inside the Worker. It is whēkau's one runtime
dependency, pinned exactly in `package.json` and `package-lock.json`,
and bundled by wrangler.

Dependabot (`.github/dependabot.yml`) looks for a new release of it
every Monday and opens a pull request moving the pin. CI runs
`make check` on that pull request, idnits3's own test included, and
merging it deploys the new checker.

`engine: "idnits2"` asks author-tools.ietf.org for the older checker's
report instead, for drafts in the archive.

## Reason

The maintainer wanted drafts proofed without waiting for anyone else's
service. He also pointed out that idnits changes over time, and asked
whether a hosted checker would keep up better than one pulled into the
Worker. There is no hosted idnits3 to call: author-tools'
`/api/idnits` runs idnits 2, the old shell script, and its idnits3 page
runs the checker in the reader's browser (both read in
ietf-tools/author-tools and ietf-tools/idnits in December 2026). So
idnits3 runs here, and a weekly pull request keeps it no more than a
week behind, with the maintainer's merge as the check that a new
release has not broken anything.

idnits3's library needs nothing from Node.js that a Worker lacks: it
reads its own `package.json` for its User-Agent inside a `try`, and
`process.env` behind a `typeof` check, and otherwise uses `fetch` and
`AbortSignal.timeout`. Bundled, it comes to about 2 MB, 390 KB
compressed; Workers Paid allows 10 MB.

korimako and kereru have no runtime dependencies (korimako's decision
0002); whēkau departs from them here: writing our own checker would be
thousands of lines that drift from the IETF's, which is what the
maintainer wanted to avoid. idnits3 brings lodash-es, luxon,
fast-xml-parser, entities and jschardet with it, all pinned by the lock
file. Only `src/idnits3.ts` imports it, so the tests run without it
(0004).

idnits3 pins those libraries exactly, and a fixed release of one can
come long before idnits3 takes it. So `overrides` in `package.json`
lifts a pin when an advisory is published against the pinned version.
The overrides sit under `@ietf-tools/idnits`, so that they reach
idnits3's libraries and not the development tools'. In December 2026,
against idnits3 3.4.0:

| Library | idnits3's pin | Override | Advisories |
|---|---|---|---|
| fast-xml-parser | 5.11.2 | 5.12.2 | GHSA-474x-hrwr-fgx4, GHSA-7cfw-w2rf-f3jc |
| lodash-es | 4.17.21 | 4.18.1 | GHSA-r5fr-rjxr-66jc, GHSA-xxjr-mmjv-4gpg |
| semver | 7.7.2 | 7.8.6 | GHSA-rfgr-cjwv-66j6 |

A newer library can bring newer libraries of its own: fast-xml-parser
5.12.2 moved fast-xml-builder and is-unsafe too. An override is checked
as an idnits3 bump is: `make check`, `npm audit --omit=dev`, and the
same findings as before on real drafts. Each comes out once idnits3
requires a version at least as new itself.

idnits3's lookups at Datatracker and the RFC Editor are its own
fetches, which whēkau cannot count one by one, so each online run takes
`nitsLookups` (100 by default) from the hourly budget before it starts,
and `limits.subrequests` in `wrangler.jsonc` is the ceiling behind it.

## Not done

Dependabot's pull requests do not get the Lumo review, whose secret
Dependabot cannot see; the maintainer's merge is the review.
