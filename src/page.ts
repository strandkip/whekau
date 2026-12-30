/*
 * Copyright (c) 2026 Joe Abley
 *
 * Permission to use, copy, modify, and distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 *
 * Where any part of this software is not protected by copyright, the
 * author claims no rights in it, and anyone may use, copy, modify and
 * distribute it for any purpose without restriction. The disclaimer
 * above applies to it too.
 */

/*
 * The front page, in two forms: plain text for programs, and HTML for
 * people with browsers. Nothing is loaded from anywhere else, and
 * there is no script. Workers serves the Strandkip icon, the
 * favicons and Poppins from public/ as static assets. The artwork is
 * Joe Abley's, all rights reserved (LICENCE.artwork), not ISC.
 *
 * The layout follows korimako's, so that Strandkip's MCP servers look
 * alike to people: keep the two in step.
 */

import type { ConfigError } from "./config.ts";
import { DIFFS_PER_MINUTE, type Limits, NITS_PER_MINUTE, SEARCHES_PER_MINUTE,
    REQUESTS_PER_MINUTE } from "./limits.ts";

const SOURCE = "https://github.com/strandkip/whekau";
const ISSUES = `${SOURCE}/issues`;
const CONTACT = "jabley@strandkip.nl";

const TOOLS: [string, string][] = [
	["ietf_doc", "a draft at any revision, or an RFC, as text or XML, " +
	    "whole or one section, or just its requirements"],
	["ietf_diff", "what changed between two revisions, or between a " +
	    "draft and its RFC: a unified diff made here, or iddiff's " +
	    "abdiff and wdiff from author-tools"],
	["ietf_history", "a document's states, people, revisions and " +
	    "Datatracker events"],
	["ietf_group", "a working group's people, list, charter and " +
	    "documents with their states"],
	["ietf_bibxml", "bibxml for the references a kramdown-rfc or " +
	    "xml2rfc build cites"],
	["ietf_nits", "idnits3, the IETF's nits checker, run here, on a " +
	    "draft in the archive or one passed in"],
	["ietf_errata", "the errata reported against an RFC, with their " +
	    "status and the original and corrected text"],
	["ietf_ipr", "the IPR disclosures posted against a draft or an " +
	    "RFC, under every name it has had"],
	["ietf_mail", "the IETF's mail archive: a list's month by thread or " +
	    "by date, messages, decoded, with their threads, and searches " +
	    "of a list by subject, sender or text"],
	["iana_search", "IANA's protocol registries, found by words in " +
	    "their titles"],
	["iana_registry", "an IANA registry as published now, or the " +
	    "records for a codepoint in it"],
	["iana_tld", "a TLD's record in IANA's root zone database, or TLDs " +
	    "by type, status or manager"],
];

/*
 * Strandkip's MCP servers, listed on each one's front page in place
 * of a central index. Keep this list the same in each of them.
 */
export const SERVERS: { name: string; host: string; about: string }[] = [
	{ name: "korimako", host: "korimako.mcp.strandkip.nl",
	    about: "DNS for agents: queries like dig, and delegation audits" },
	{ name: "whēkau", host: "whekau.mcp.strandkip.nl",
	    about: "the IETF and IANA, for agents" },
	{ name: "tīeke", host: "tieke.mcp.strandkip.nl",
	    about: "DNS mailing lists, for agents" },
];

function serversText(self: string): string {
	return SERVERS.map((x) => `  ${x.name}${x.name === self ?
	    " (this one)" : ""}: ${x.about}\n    https://${x.host}/mcp`)
	    .join("\n");
}

function serversHtml(self: string): string {
	return SERVERS.map((x) => x.name === self ?
	    `<li><strong>${esc(x.name)}</strong> (this one): ${esc(x.about)}` +
	    "</li>" : `<li><a href="https://${esc(x.host)}/">${esc(x.name)}</a>: ` +
	    `${esc(x.about)}</li>`).join("\n");
}

function limitsText(l: Limits | ConfigError): string[] {
	const out = [`${REQUESTS_PER_MINUTE} requests a minute, ` +
	    `${NITS_PER_MINUTE} idnits runs, ${DIFFS_PER_MINUTE} diffs and ` +
	    `${SEARCHES_PER_MINUTE} mail searches a ` +
	    "minute, per client address (per /64 for IPv6)"];
	if ("fetchesPerHour" in l)
		out.push(`${l.fetchesPerHour.toLocaleString("en-GB")} requests ` +
		    "an hour to the IETF's and IANA's servers, for the whole service, " +
		    "with repeated requests answered from Cloudflare's cache; " +
		    `at most ${l.fetchesPerClient.toLocaleString("en-GB")} of ` +
		    "them for one client address, or one /64 of IPv6");
	return out;
}

const SOURCES = "It reads datatracker.ietf.org, www.ietf.org, " +
    "www.rfc-editor.org, bib.ietf.org, author-tools.ietf.org, " +
    "mailarchive.ietf.org, imap.ietf.org (for searches), " +
    "www.iana.org and rdap.iana.org, and " +
    "says in each request that it is whēkau and where its source is. " +
    "It is not run by the IETF or IANA.";

export function aboutText(version: string, host: string,
    l: Limits | ConfigError): string {
	const w = Math.max(...TOOLS.map(([n]) => n.length));
	return `whēkau ${version}

The IETF, for agents. A remote MCP server that reads drafts
and RFCs and their requirements, errata and IPR disclosures, diffs,
histories, working groups, bibxml references, idnits, and the mail
archive; and IANA's protocol registries and root zone database.

Endpoint:  POST https://${host}/mcp
Protocol:  MCP Streamable HTTP, stateless, JSON responses
Auth:      none

Tools:
${TOOLS.map(([n, d]) => `  ${n.padEnd(w)}  ${d}`).join("\n")}

Limits: ${limitsText(l).join("; ")}.
Privacy: nothing about the requests is logged or kept. Public IETF
documents are cached at Cloudflare's edge for up to a week, IANA's
registries for an hour.

${SOURCES}

Strandkip's MCP servers:
${serversText("whēkau")}

Problems and suggestions: open an issue or a pull request at
${ISSUES}, or send e-mail to ${CONTACT}.

Source, licence (ISC) and the AI-assistance disclosure:
${SOURCE}
`;
}

/* A description as a sentence; names that are lower case stay so. */
function sentence(s: string): string {
	return /^(?:bibxml|idnits)/.test(s) ? s :
	    s.replace(/^./, (c) => c.toUpperCase());
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function aboutHtml(version: string, host: string,
    l: Limits | ConfigError): string {
	const endpoint = `https://${host}/mcp`;
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>whēkau: the IETF, for agents</title>
<meta name="description" content="The IETF, for agents: a remote MCP server that reads the IETF's documents, working groups and mail archive, and IANA's registries.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="text/plain" href="/" title="Plain text, for programs">
<style>
@font-face { font-family: Poppins; font-weight: 700; font-display: swap;
  src: url(/poppins-bold.woff2) format("woff2"); }
@font-face { font-family: Poppins; font-weight: 600; font-display: swap;
  src: url(/poppins-semibold.woff2) format("woff2"); }
:root {
  --navy: #2B4459; --slate: #3F6079; --coral: #FF7A5C;
  --coral-dark: #E8593C; --gull: #EEF3F6;
  --bg: #FFFFFF; --text: #22323F; --muted: #5C7C93; --heading: var(--navy);
  --card: var(--gull); --rule: var(--coral); --accent: var(--coral-dark);
  --code-bg: var(--navy); --code-text: var(--gull);
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #17242F; --text: #DCE5EB; --muted: #93A9B9;
    --heading: var(--gull); --card: #213342; --accent: var(--coral);
    --code-bg: #0F1820; }
}
* { box-sizing: border-box; }
html { background: var(--bg); }
body { margin: 0 auto; max-width: 46rem; padding: 2.5rem 1rem 3rem;
  color: var(--text); background: var(--bg);
  font: 17px/1.6 system-ui, -apple-system, "Segoe UI", Roboto,
    "Helvetica Neue", Arial, sans-serif; }
header { display: flex; align-items: center; gap: 1.25rem; }
header img { width: 132px; height: auto; flex: none; }
h1, h2 { font-family: Poppins, system-ui, sans-serif; color: var(--heading);
  line-height: 1.2; }
h1 { font-size: 3rem; font-weight: 700; margin: 0;
  padding-bottom: .3rem; border-bottom: 3px solid var(--rule);
  display: inline-block; }
.tagline { margin: .5rem 0 0; font-family: Poppins, system-ui, sans-serif;
  font-weight: 600; font-size: .85rem; letter-spacing: .1em;
  text-transform: uppercase; color: var(--accent); }
h2 { font-size: 1.3rem; font-weight: 600; margin: 2.5rem 0 .75rem; }
p { margin: 0 0 1rem; }
a { color: var(--accent); text-underline-offset: 2px; }
code { font: .92em/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas,
  monospace; }
.endpoint { display: block; padding: .9rem 1.1rem; border-radius: 10px;
  background: var(--code-bg); color: var(--code-text);
  overflow-wrap: anywhere; user-select: all; font-size: 1rem; }
.tools { display: grid; gap: 1rem;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); }
.tool { background: var(--card); border-radius: 12px; padding: 1.1rem 1.2rem;
  border-top: 4px solid var(--coral); }
.tool h3 { margin: 0 0 .4rem; font-size: 1.05rem; color: var(--heading); }
.tool p { margin: 0; font-size: .95rem; }
ul { padding-left: 1.2rem; margin: 0 0 1rem; }
li { margin: .25rem 0; }
.small { font-size: .9rem; color: var(--muted); }
footer { margin-top: 3rem; padding-top: 1rem;
  border-top: 1px solid color-mix(in srgb, var(--muted) 35%, transparent);
  font-size: .9rem; color: var(--muted); }
@media (max-width: 30rem) {
  header { flex-direction: column; align-items: flex-start; gap: .5rem; }
  header img { width: 96px; }
  h1 { font-size: 2.4rem; }
}
</style>
</head>
<body>
<header>
<img src="/strandkip.svg" alt="The Strandkip gull in a straw hat, herding three small robots" width="240" height="220">
<div>
<h1>whēkau</h1>
<p class="tagline">The IETF, for agents</p>
</div>
</header>

<h2>What it is</h2>
<p>A remote <a href="https://modelcontextprotocol.io">MCP</a> server that
reads the IETF for agents: drafts at any revision and RFCs, their
requirements, errata and IPR disclosures, diffs, histories, working
groups, bibxml references, idnits and the mail archive; and
IANA's protocol registries and root zone database. Agents in cloud
sandboxes often cannot reach the IETF or IANA themselves, so they end up
asking a person to look something up. whēkau looks on their behalf.</p>

<h2>Connect</h2>
<p>Add this URL to your MCP client as a remote server. It speaks
Streamable HTTP and needs no authentication.</p>
<code class="endpoint">${esc(endpoint)}</code>

<h2>Tools</h2>
<div class="tools">
${TOOLS.map(([n, d]) => `<div class="tool">
<h3><code>${n}</code></h3>
<p>${esc(sentence(d))}.</p>
</div>`).join("\n")}
</div>

<h2>Limits and privacy</h2>
<ul>
${limitsText(l).map((x) => `<li>${esc(sentence(x))}.</li>`).join("\n")}
<li>Nothing about the requests is logged or kept. Public IETF documents
are cached at Cloudflare's edge for up to a week, IANA's registries for
an hour.</li>
</ul>
<p class="small">${esc(SOURCES)}</p>

<h2>Problems and suggestions</h2>
<p>If it doesn't seem to work, or you have an idea, open an
<a href="${ISSUES}">issue</a> or a pull request on GitHub, or send
e-mail to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>

<h2>Strandkip's MCP servers</h2>
<ul>
${serversHtml("whēkau")}
</ul>

<footer>
<p>whēkau ${esc(version)}. The whēkau, or laughing owl, was a New Zealand
bird, last seen in 1914. Owls are thought wise, and many Internet Drafts
require a robust sense of humour.</p>
<p>Written mostly by AI coding agents, with a human herding them.
<a href="${SOURCE}">Source, ISC licence and the AI-assistance
disclosure</a>. A Strandkip Robot Herding project; the Strandkip
artwork is &copy; Joe Abley, all rights reserved.</p>
</footer>
</body>
</html>
`;
}

export function wantsHtml(accept: string | null): boolean {
	return accept !== null && /\btext\/html\b/.test(accept);
}
