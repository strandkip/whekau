# 0002. The design: tools, sources, limits

- **Status:** Accepted (Joe, 16 December 2026)
- **Recorded:** 16 December 2026

## What it is for

A remote MCP server that lets an agent do what an IETF participant does
in a browser: read a draft at any revision, see what changed between
two, follow its history and its working group, fetch the references a
kramdown-rfc build needs, and proof a draft with idnits. Agents in
cloud sandboxes often cannot reach datatracker.ietf.org at all; a
connector goes around that, as korimako does for DNS.

Those that existed fell short: tizee/mcp-server-ietf reads RFCs only,
`ietf-mcp` on npm is thin, and Pipeworx's is someone else's hosted
gateway.

It is public, rate limited, and keeps nothing, like korimako (its
decision 0003), at `https://whekau.mcp.strandkip.nl/mcp` (Joe, 16
December 2026). The whēkau, or laughing owl, was last seen in 1914.

## Tools

| Tool | What | From |
|---|---|---|
| `ietf_doc` | A draft at a revision (the latest if none), or an RFC, as text or XML; one section by number; a piece at a time | `www.ietf.org/archive/id/`, `www.rfc-editor.org/rfc/`; Datatracker's `doc.json` for the latest revision |
| `ietf_diff` | Two revisions, a revision and the one before, or the last revision and its RFC: `unified` made here, with page breaks taken out first; `abdiff` and `wdiff` from author-tools' iddiff | The archive; `author-tools.ietf.org/api/iddiff` |
| `ietf_history` | States, people, every revision back through replaced drafts and on to the RFC, and Datatracker's events | `doc.json`; `/api/v1/doc/docevent/` |
| `ietf_group` | A group's name, state, parent, roles, list, charter, and its active, RFC, replaced or expired documents with their IESG and stream states | `/api/v1/group/group/`, `/api/v1/group/role/`, `/api/v1/doc/document/`, `/api/v1/doc/state/` |
| `ietf_bibxml` | Anchors resolved to bibxml as kramdown-rfc resolves them, or every anchor a kramdown-rfc or XML document cites | `bib.ietf.org/public/rfc/bibxmlN/`, Datatracker's `/doc/bibxml3/` |
| `ietf_nits` | idnits3 on a draft in the archive (its XML where there is XML) or one passed in; idnits 2 from author-tools on request | 0003 |

`iana_search` and `iana_registry`, for IANA's protocol registries,
came later: see 0005.

Every tool answers in text that reads well to an agent. Documents come
back 40,000 characters at a time by default, each piece saying where
the next starts.

`ietf_bibxml` follows kramdown-rfc's own map from anchor to library
(`XML_RESOURCE_ORG_MAP` in kramdown-rfc 1.7): RFCs and BCP and STD
numbers zero-padded to four digits, drafts from Datatracker's bibxml3,
W3C from bibxml4, 3GPP from bibxml5, IEEE from bibxml6, IANA from
bibxml8, the other standards bodies from bibxml2. DOI from bibxml7. It gives each
reference the anchor the document uses, as kramdown-rfc does.

Datatracker's API does not allow ordering documents or events by time,
so documents are sorted here, and events come newest first by their
ids.

## The way out

Every request leaves through `src/upstream.ts`, which allows only https
to datatracker.ietf.org, www.ietf.org, www.rfc-editor.org,
bib.ietf.org and author-tools.ietf.org (and www.iana.org, since
0005), and follows redirects only among them, at most three. Names are checked against patterns before
they go into any URL (`src/names.ts`), so nothing a client sends
becomes a host, a query or a path of its own, and whēkau cannot be used
as a proxy. Each request names whēkau, its version and its repository
in its User-Agent, so that the IETF can see what it is and find who
runs it.

## Being a good neighbour

The IETF's servers are behind Cloudflare and run on donated effort; an
agent in a loop could make whēkau look like an attack on them.

- Per client address, enforced by Workers' rate limiting bindings: 120
  requests a minute to `/mcp`, 6 `ietf_nits` and 6 `ietf_diff` calls a
  minute, and one `ietf_nits` per request, so a batch cannot multiply
  it. A JSON-RPC batch holds at most 20 messages, and each counts as a
  request (23 December 2026; it had counted as one). The first is
  counted before the body is read, so a request that is then refused
  still counts as one. The rest are charged through the binding's
  `delta`, which allows a call while the count is below the limit, even
  if `delta` takes it past. An IPv6 client is counted by its /64, since
  one host can have all of one (29 December 2026).
- For the whole service: 5,000 fetches an hour from the IETF, counted
  in a Durable Object (`src/counter.ts`), taken 20 at a time so that
  most fetches cost no round trip to it; what a request does not use is
  given back. At most 2,000 of them may be for one client address,
  counted the same way in an object of its own, so that no one client
  can use up the hour for everyone (29 December 2026). An online `ietf_nits` takes
  100 at once for idnits3's own lookups.
- Caching, with Workers' Cache API: a revision of a draft, an RFC,
  bibxml for an RFC or a pinned draft, and iddiff's output for a week;
  Datatracker's metadata for five minutes; state names and groups'
  parents for a day; not-found for five minutes. Cached answers cost
  nothing from the hourly budget.
- `limits.cpu_ms` and `limits.subrequests` in `wrangler.jsonc` are the
  ceilings behind the code's own budgets.

The per-client limits are fixed when the Worker is deployed, so they
live in `wrangler.jsonc` and `src/limits.ts`, and a test holds the two
to agreeing. The rest can change without a deploy, through the
dashboard variable `WHEKAU_CONFIG` (`src/config.ts`), as Joe asked: the
hourly budget, one client's share of it and idnits3's, anchors per call, the fetch
timeout and the default piece of a document. A configuration that
does not check stops every tool, with a message saying why, rather
than running on limits nobody chose.

A Cloudflare challenge, such as the one on the mail archive's search,
is reported as such rather than as an error of the IETF's.

## Nothing kept

No Workers Logs, no Logpush, no tail consumers, no analytics on
requests. The only state is
the hourly counters, one for the service and one for each client
address, each an hour and a number and deleted when the hour is over,
and the edge cache of public IETF documents, which expires as above.

## Not now

- **The mail archive.** Searching it was asked for, but its search page
  is closed to robots (`Disallow: /arch/search/`) and behind a
  Cloudflare challenge, and its JSON search API wants a key issued by
  the IETF. Joe left it for later (16 December 2026). Two ways in, when
  it comes back: anonymous IMAP at imap.ietf.org, the interface RFC
  7017 asked for, which is not on Cloudflare's addresses, so a Worker
  can reach it; or a key for `/api/v1/message/search/`. Browsing a list
  and fetching a single message need neither, and `ietf_mail` does
  those since 27 December 2026 (0007).
- Rendering kramdown-rfc or XML to text, which needs xml2rfc; IPR
  disclosures; meeting materials.
