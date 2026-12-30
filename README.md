# whēkau

A remote [MCP](https://modelcontextprotocol.io) server that brings
the IETF to agents. It reads drafts and RFCs at any
revision, lists their requirements, errata and IPR disclosures, diffs
them, follows their history and their working groups,
resolves the references a kramdown-rfc build needs, runs idnits, reads
the IETF's mail archive, and reads IANA's protocol registries and root zone database. It runs on
Cloudflare Workers.

Agents in cloud sandboxes often cannot reach datatracker.ietf.org or
www.iana.org, and those that can end up scraping pages meant for
people. An MCP
connector is reached from outside the sandbox, so whēkau can ask the
IETF on their behalf and hand back text an agent can use.

The whēkau, or laughing owl, was a New Zealand owl, last seen in 1914.
Its call was said to sound like mad laughter. Owls are thought wise, and
many Internet Drafts require a robust sense of humour.

## What it does

| Tool | What |
|---|---|
| `ietf_doc` | A draft at a revision, the latest if none is given, or an RFC, as text or XML. One section by number (`4.2`, `A.1`), page breaks taken out on request, and a long document a piece at a time. With `requirements`, just the sentences that use BCP 14's key words (MUST, SHOULD, MAY and the rest), each with its section. |
| `ietf_diff` | Two revisions of a draft, a revision and the one before, or the last revision and the RFC it became. `unified` is made here, without the page furniture; `abdiff` and `wdiff` come from the IETF's [iddiff](https://author-tools.ietf.org/diff). |
| `ietf_history` | A document's states, authors, shepherd and AD, every revision back through the drafts it replaced and on to its RFC, and Datatracker's events. |
| `ietf_group` | A working group's name, state, area, chairs, list and charter, and its active, published, replaced or expired documents with their states. |
| `ietf_bibxml` | Anchors (`RFC2119`, `I-D.ietf-regext-epp-ttl`, `W3C.REC-xml-20081126`) resolved to bibxml, as kramdown-rfc resolves them; or every reference a kramdown-rfc or XML document cites. |
| `ietf_nits` | The IETF's [idnits3](https://github.com/ietf-tools/idnits) on a draft in the archive, or on one passed in that has not been submitted yet. The older idnits 2, from author-tools, on request. |
| `ietf_errata` | The errata reported against an RFC, from the RFC Editor: status, type, section, the original and corrected text, and notes. All but the rejected by default; by status or section on request. |
| `ietf_ipr` | The IPR disclosures posted against a draft or an RFC, under every name it has had (the drafts it replaced, the draft an RFC came from): holder, patents and licensing declaration. |
| `ietf_mail` | The IETF's mail archive: a list's month by thread or by date, filtered by words in subjects and authors; one message, decoded, with its attachments and thread; lists found by name; and a search of a list, through the IETF's IMAP server, by subject or sender over the whole list, or by text over up to 92 days. |
| `iana_search` | IANA's protocol registries found by words in their titles (`dnssec algorithm`, `edns option`), with the names `iana_registry` takes. |
| `iana_registry` | An IANA registry as published now: references, registration rules, experts, notes and records. It can also find the records for a codepoint, by number (inside ranges too) or by name (`13`, `0x0d`, `HTTPS`, `MLDSA44`), in one registry or across a group. |
| `iana_tld` | A TLD's record in IANA's root zone database: type, status, manager, contacts, name servers, DS records, dates, the registry's website and RDAP server. Or TLDs found by name, type, status or manager. |

Everything comes from the IETF's and IANA's own public sources:
Datatracker, the draft archive at www.ietf.org, the RFC Editor,
bib.ietf.org, author-tools, the mail archive and its IMAP server, www.iana.org and
rdap.iana.org. Nothing
else can be reached through it. The design and its reasons are in
[docs/decisions/0002-design.md](docs/decisions/0002-design.md), and
for errata, IPR and requirements in
[0008](docs/decisions/0008-errata-ipr-requirements.md), for IANA in
[0005](docs/decisions/0005-iana-registries.md) and
[0006](docs/decisions/0006-root-zone-database.md), and for the mail
archive in [0007](docs/decisions/0007-mail-archive.md).

The mail archive's own search page is closed to robots, and its
search API is for Datatracker alone, so `ietf_mail` searches through
the IETF's anonymous IMAP server instead
([0009](docs/decisions/0009-mail-search-over-imap.md)). That server
reads every message for a search of their text, so a text search
covers at most 92 days; subject and sender searches cover the whole
list. For older discussion by what it says, `ietf_mail`'s description
also suggests the agent's own web search,
`site:mailarchive.ietf.org/arch/msg/dnsop/` and the words for dnsop.

## Using it

Add `https://whekau.mcp.strandkip.nl/mcp` as a custom connector in
your MCP client. In claude.ai that is under Settings, Connectors, Add
custom connector. There is no authentication.

The limits, per client address: 120 requests a minute, 6 `ietf_nits`
calls, 6 `ietf_diff` calls and 6 `ietf_mail` searches a minute, and one
`ietf_nits` in a request.
A JSON-RPC batch may hold 20 messages, and each counts as a request.
For the whole service: 5,000 fetches an hour from the IETF and IANA, so that
whēkau stays a polite neighbour, at most 2,000 of them for one client
address. An IPv6 client is counted by its /64. Answers are cached, and cached
answers do not count. Connectors in claude.ai reach whēkau from
Anthropic's addresses, so everyone using it from there shares one
allowance.

The front page, `/`, answers in plain text to programs and as a web
page to browsers, and gives the limits in force.

## Problems and suggestions

If it doesn't seem to work, or you have an idea, open an
[issue](https://github.com/strandkip/whekau/issues) or a pull request,
or send e-mail to jabley@strandkip.nl. The front page says the same.

## Privacy and retention

whēkau keeps nothing about its clients. It logs no requests, and
Workers Logs are turned off in `wrangler.jsonc`. It caches public IETF
documents and IANA registries at Cloudflare's edge, and counts its own
fetches from them in an hourly total. A document passed to `ietf_nits` is checked
in memory and forgotten; with `offline` off, idnits3 asks the IETF
about the RFCs and drafts it cites. Cloudflare keeps its usual request
metrics for the account, which whēkau cannot change.

## Building and testing

`make test` runs the tests with Node.js 22.6 or later and needs no
packages, so it runs on OpenBSD as well as Linux. The tests run every
tool against a fake IETF in `test/world.ts`, and include a fuzzer for
everything a client can send (`make fuzz` runs more rounds).

The rest needs `npm ci` first, which installs idnits3, wrangler and
TypeScript:

    make check     # tests, idnits3 itself, type check, dry-run bundle
    make dev       # run it locally at http://localhost:8787/mcp

[docs/setup.md](docs/setup.md) describes how to deploy it. Every push
to `main` that passes the tests is deployed. Dependabot opens a pull
request when idnits3 has a new release.

## Licence

ISC; see [LICENCE](LICENCE). The code was written mostly with an AI
model (Claude, by Anthropic), and it is not settled whether copyright
applies to such code. Where it does, these are the terms, and where it
does not, nothing restricts its use: the end of LICENCE says so.

idnits3 is the IETF Trust's, under the BSD 3-Clause licence, and is
bundled into the deployed Worker from npm, not copied into this
repository. IETF documents and IANA registries are linked and fetched,
never copied here.

The ISC licence does not cover the Strandkip artwork in `public/`
(`strandkip.svg`, `favicon.svg`, `favicon-32.png`,
`apple-touch-icon.png`). That is all rights reserved: see
[LICENCE.artwork](LICENCE.artwork). Do not use it without permission,
and remove or replace it if you run whēkau yourself. It is copied
unchanged from strandkip/private, `graphics/`: Robot Herding's icon,
avatar and its PNGs. The Poppins fonts are subsets of the originals,
under the SIL Open Font License in `public/Poppins-OFL.txt`.

This repository follows the
[Strandkip conventions](https://github.com/strandkip/conventions),
except where [docs/decisions](docs/decisions/) says otherwise.
