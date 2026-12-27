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
 * there is no script. Workers serves the Strandkip icon and the
 * favicons from public/ as static assets; they are Joe Abley's, all
 * rights reserved (LICENCE.artwork), not ISC.
 */

import type { ConfigError } from "./config.ts";
import { DIFFS_PER_MINUTE, type Limits, NITS_PER_MINUTE,
    REQUESTS_PER_MINUTE } from "./limits.ts";

const SOURCE = "https://github.com/strandkip/whekau";
const ISSUES = `${SOURCE}/issues`;
const CONTACT = "jabley@strandkip.nl";

const TOOLS: [string, string][] = [
	["ietf_doc", "a draft at any revision, or an RFC, as text or XML, " +
	    "whole or one section"],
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
	["iana_search", "IANA's protocol registries, found by words in " +
	    "their titles"],
	["iana_registry", "an IANA registry as published now, or the " +
	    "records for a codepoint in it"],
	["iana_tld", "a TLD's record in IANA's root zone database, or TLDs " +
	    "by type, status or manager"],
];

function limitsText(l: Limits | ConfigError): string[] {
	const out = [`${REQUESTS_PER_MINUTE} requests a minute, ` +
	    `${NITS_PER_MINUTE} idnits runs and ${DIFFS_PER_MINUTE} diffs a ` +
	    "minute, per client address"];
	if ("fetchesPerHour" in l)
		out.push(`${l.fetchesPerHour.toLocaleString("en-GB")} requests ` +
		    "an hour to the IETF's and IANA's servers, for the whole service, " +
		    "with repeated requests answered from Cloudflare's cache");
	return out;
}

const SOURCES = "It reads datatracker.ietf.org, www.ietf.org, " +
    "www.rfc-editor.org, bib.ietf.org, author-tools.ietf.org, " +
    "www.iana.org and rdap.iana.org, and " +
    "says in each request that it is whēkau and where its source is. " +
    "It is not run by the IETF or IANA.";

export function aboutText(version: string, host: string,
    l: Limits | ConfigError): string {
	const w = Math.max(...TOOLS.map(([n]) => n.length));
	return `whēkau ${version}

A remote MCP server that reads the IETF's documents for agents: drafts
and RFCs, diffs, histories, working groups, bibxml references, and
idnits; and IANA's protocol registries and root zone database.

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

Problems and suggestions: open an issue or a pull request at
${ISSUES}, or send e-mail to ${CONTACT}.

Source, licence (ISC) and the AI-assistance disclosure:
${SOURCE}
`;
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
<title>whēkau: the IETF's documents, for agents</title>
<meta name="description" content="A remote MCP server that reads the IETF's documents for agents.">
<link rel="alternate" type="text/plain" href="/" title="Plain text, for programs">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
:root { --navy: #2B4459; --coral: #FF7A5C; --coral-dark: #E8593C;
  --gull: #EEF3F6; --bg: #FFFFFF; --text: #22323F; --heading: var(--navy);
  --card: var(--gull); --accent: var(--coral-dark); color-scheme: light dark; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #17242F; --text: #DCE5EB; --heading: var(--gull);
    --card: #213342; --accent: var(--coral); } }
body { margin: 0 auto; max-width: 46rem; padding: 2.5rem 1rem 3rem;
  color: var(--text); background: var(--bg);
  font: 17px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
h1, h2 { color: var(--heading); line-height: 1.2; }
header { display: flex; align-items: center; gap: 1.25rem; }
header img { width: 132px; height: auto; flex: none; }
@media (max-width: 30rem) {
  header { flex-direction: column; align-items: flex-start; gap: .5rem; }
  header img { width: 96px; } }
h1 { font-size: 2.6rem; margin: 0; padding-bottom: .3rem;
  border-bottom: 3px solid var(--coral); display: inline-block; }
h2 { font-size: 1.25rem; margin: 2.2rem 0 .6rem; }
a { color: var(--accent); }
code { background: var(--card); padding: .1rem .35rem; border-radius: 4px; }
dt { font-family: ui-monospace, Menlo, monospace; font-weight: 600; }
dd { margin: 0 0 .7rem 1.2rem; }
footer { margin-top: 3rem; font-size: .9rem; }
</style>
</head>
<body>
<header>
<img src="/strandkip.svg" alt="The Strandkip gull in a straw hat, herding three small robots" width="240" height="220">
<h1>whēkau</h1>
</header>
<p>A remote MCP server that reads the IETF's documents for agents:
drafts and RFCs, diffs, histories, working groups, bibxml references,
and idnits; and IANA's protocol registries and root zone database.
Named after the laughing owl, last seen in 1914.</p>
<h2>Using it</h2>
<p>Add <code>${esc(endpoint)}</code> to your MCP client as a remote
server. It needs no authentication.</p>
<h2>Tools</h2>
<dl>
${TOOLS.map(([n, d]) => `<dt>${n}</dt><dd>${esc(d)}</dd>`).join("\n")}
</dl>
<h2>Limits and privacy</h2>
<p>${limitsText(l).map(esc).join(". ")}. Nothing about the requests is
logged or kept. Public IETF documents are cached at Cloudflare's edge
for up to a week, IANA's registries for an hour.</p>
<p>${esc(SOURCES)}</p>
<h2>Problems and suggestions</h2>
<p>Open an issue or a pull request at
<a href="${ISSUES}">${ISSUES}</a>, or send e-mail to
<a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
<footer>whēkau ${esc(version)}. <a href="${SOURCE}">Source</a>, under
the ISC licence, written mostly with an AI model.</footer>
</body>
</html>
`;
}

export function wantsHtml(accept: string | null): boolean {
	return accept !== null && /\btext\/html\b/.test(accept);
}
