# whekau: context for agents

Read the [Strandkip conventions](https://github.com/strandkip/conventions)
first. This file covers what is specific to whēkau. The design is in
[docs/decisions/0002-design.md](docs/decisions/0002-design.md); read it
before changing behaviour.

## What it is for

A remote MCP server on Cloudflare Workers that reads the IETF's public
sources for agents: drafts and RFCs, diffs, history, working groups,
bibxml for kramdown-rfc, idnits and the mail archive; and IANA's
protocol registries and root zone database.
The maintainer works in the IETF: get draft names, revisions, states
and reference anchors exactly as Datatracker and kramdown-rfc have
them.

## Layout

- `src/upstream.ts`: the one way out. The allowed hosts, redirects
  among them, the cache, the per-call cap and the hourly budget.
- `src/names.ts`: checking draft names, RFC numbers, revisions, group
  acronyms, and bibxml anchors (kramdown-rfc's map).
- `src/datatracker.ts`: reading Datatracker's `doc.json` and its
  `/api/v1/` resources.
- `src/text.ts`: pieces of a document, sections, taking out page
  breaks. `src/diff.ts`: the unified diff, Myers' algorithm.
- `src/tools.ts`: `ietf_doc`, `ietf_diff`, `ietf_history`,
  `ietf_group`, `ietf_bibxml`. `src/nits.ts`: `ietf_nits` and the
  idnits 2 engine; `src/idnits3.ts` is the only file that imports
  idnits3, so the tests never load it.
- `src/iana.ts`: `iana_search` and `iana_registry` (decision 0005).
  `src/xml.ts`: the small XML reader they use. `src/tld.ts`:
  `iana_tld`, from rdap.iana.org and the root zone database's index
  (decision 0006).
- `src/imap.ts`: the IMAP client for `ietf_mail`'s search, and
  `src/socket.ts`, the only file that imports `cloudflare:sockets`,
  its connection to imap.ietf.org, so the tests never load it.
- `src/mail.ts`: `ietf_mail`, the mail archive's static indexes and
  message pages (decision 0007).
- `src/errata.ts`: `ietf_errata`, from the RFC Editor's errata.json,
  searched as text. `src/ipr.ts`: `ietf_ipr`, from Datatracker's IPR
  API. `src/requirements.ts`: the BCP 14 sentences that `ietf_doc`
  gives with `requirements` (decision 0008).
- `src/mcp.ts`: the MCP methods and tool definitions. `src/app.ts`:
  HTTP, the limiters, the body limit. `src/page.ts`: the front page;
  its Strandkip icon and favicons are in `public/`, all rights
  reserved (`LICENCE.artwork`), copied unchanged from strandkip/private.
  The page's layout and its list of Strandkip's MCP servers match
  korimako's: keep the two in step. Each server lists all of them, in
  place of a central index (Joe, 27 December 2026); a new server means
  a change to each.
- `src/limits.ts`: every limit, and `src/config.ts`: the
  `WHEKAU_CONFIG` dashboard variable that can change some of them.
- `src/counter.ts`: the Durable Objects counting fetches an hour, for
  the service and for each client. `src/client.ts`: what a client is
  counted by.
- `test/world.ts`: a fake IETF. `test/idnits3.check.ts`: idnits3
  itself, run by `make idnits`, not `make test`.

## Rules learnt so far

- Every fetch goes through `Upstream`, to the six IETF hosts,
  www.iana.org and rdap.iana.org alone. The one other way out is
  `ietf_mail`'s IMAP search, to imap.ietf.org alone, which takes from
  the same hourly budget. On mailarchive.ietf.org,
  `checkUrl` allows only the pages robots.txt leaves open.
  Nothing a client sends becomes a host or a path of its own: names
  are checked against patterns first. Keep it that way, so that
  whēkau cannot be used as a proxy.
- Link IETF text and IANA registries; never copy them into the
  repository. Test documents and registries are made up
  (`test/world.ts`, `test/iana.test.ts`).
- Be a polite neighbour to the IETF: cache what does not change for a
  week, metadata for five minutes, and count every fetch against the
  hourly budget. The per-client limits are in `wrangler.jsonc` and
  `src/limits.ts`, and a test holds them to agreeing; the rest are
  configurable without a deploy (Joe, 16 December 2026).
- Never send a browser's User-Agent or otherwise get around the IETF's
  bot protection. The mail archive's search is closed to robots
  (robots.txt and a Cloudflare challenge), so `ietf_mail` reads only
  the static indexes and message pages (Joe, 16 and 27 December 2026).
  Its search API is for Datatracker alone (Joe, 30 December 2026), so
  `query` searches through the IETF's anonymous IMAP server
  (decision 0009). A text search there reads every message in its
  period: keep it to `TEXT_WINDOW_DAYS`.
- `/NAME/NN/doc.json` on Datatracker returns the latest revision
  whatever NN is; take revisions from `rev_history`, which also lists
  replaced drafts and the RFC. The API refuses ordering documents or
  events by time: sort locally, or order events by `-id`.
- `ietf_bibxml` follows kramdown-rfc's `XML_RESOURCE_ORG_MAP`. BCP 14
  is a `<referencegroup>`, not a `<reference>`.
- IANA registries are rendered generically, field by field, not
  registry by registry: there are some fifty field names and more come.
  `iana_search` reads the HTML of `/protocols`, IANA's only index; if
  it finds nothing there, it says the page has changed shape.
- idnits3 is a runtime dependency, on purpose (decision 0003), pinned
  exactly; Dependabot proposes new releases. Run `make idnits` on
  each, and check that its findings still map to severities in
  `src/idnits3.ts`. idnits3 pins its own dependencies exactly, so
  `overrides` in `package.json` moves those with published advisories
  to fixed releases. On each idnits3 bump, take out any override that
  idnits3 now requires itself, and run `npm audit --omit=dev`.
- The tests run under plain Node.js with type stripping: erasable
  TypeScript only (no enums, namespaces or parameter properties), and
  imports name the `.ts` file.
- Cloud sessions cannot reach the IETF from workerd under `wrangler
  dev`; try network paths from Node with a proxy agent instead.

## Build and test

    make test      # Node.js 22.6 or later, nothing else
    npm ci && make check

When adding tests, break the code on purpose and check that they
notice.

## Review

`.github/workflows/review.yml` has Lumo review each pull request once,
when it is opened or marked ready, as strandkip/conventions decision
0011 describes. Check each finding against the code and answer it by
number before changing anything; add the label `review` to ask again.
Once every finding is answered, add the label `answered`: Lumo then
checks the answers against the code, once, and labels the pull
request `consensus` or `no-consensus` (decision 0012).
