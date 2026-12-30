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
 * The MCP server: JSON-RPC 2.0 over the Streamable HTTP transport,
 * stateless, answering every POST with a single JSON body. No sessions,
 * no server-sent events, no state kept between requests. The shape is
 * korimako's.
 */

import { ConfigError } from "./config.ts";
import { registry, search } from "./iana.ts";
import { tld } from "./tld.ts";
import { mail } from "./mail.ts";
import { errata } from "./errata.ts";
import { ipr } from "./ipr.ts";
import { DiffTooBig } from "./diff.ts";
import type { Limits } from "./limits.ts";
import { InputError } from "./names.ts";
import { type Engine, MODES, nits } from "./nits.ts";
import { type Args, type Ctx, bibxml, diff, doc, groupTool,
    history } from "./tools.ts";
import { type Upstream, UpstreamError } from "./upstream.ts";
import type { Dial } from "./imap.ts";

export const VERSION = "0.6.1";

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26",
    "2024-11-05"];

const INSTRUCTIONS = "whēkau reads the IETF for you: drafts " +
    "at any revision and RFCs (ietf_doc), what changed between two " +
    "revisions (ietf_diff), a document's revisions, states and events " +
    "(ietf_history), a working group's people and documents " +
    "(ietf_group), bibxml for the references a kramdown-rfc or xml2rfc " +
    "build needs (ietf_bibxml), idnits, run here, on a draft in the " +
    "archive or one you pass in (ietf_nits), an RFC's errata " +
    "(ietf_errata), the IPR disclosures on a document (ietf_ipr), and " +
    "the mail archive's lists, months and messages (ietf_mail). " +
    "ietf_doc can also list a document's requirements, the sentences " +
    "with BCP 14 key words. It also reads IANA's " +
    "protocol registries: find one by title with iana_search, then " +
    "read it, or look up a codepoint in it, with iana_registry; and " +
    "the root zone database, a TLD's delegation record or TLDs by " +
    "type, status or manager, with iana_tld. Long " +
    "answers come back a " +
    "piece at a time: ask again with the offset each answer gives.";

const page = {
	offset: { type: "integer", description: "Where to start, in " +
	    "characters, for documents longer than one answer. Default 0; " +
	    "each answer says where the next part starts." },
	length: { type: "integer", description: "How many characters to " +
	    "return. Default 40,000." },
};

const readOnly = (title: string) => ({
	title,
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: true,
});

export const TOOLS = [
	{
		name: "ietf_doc",
		title: "IETF document",
		description: "Fetch an Internet-Draft at a given revision, or " +
		    "an RFC, as text or as its XML source, from the IETF's " +
		    "archive. Without a revision, the latest. Can return one " +
		    "section by number, or, with requirements, the sentences " +
		    "that use BCP 14's key words.",
		inputSchema: {
			type: "object",
			properties: {
				name: { type: "string", description: "A draft, " +
				    "draft-ietf-regext-foo or draft-ietf-regext-" +
				    "foo-07, or an RFC, rfc9110." },
				rev: { type: "string", description: "The " +
				    "draft's revision, two digits, if not in name." },
				format: { type: "string", enum: ["text", "xml"],
				    description: "text (default), or xml for the " +
				    "source, which drafts submitted as text lack." },
				section: { type: "string", description: "One " +
				    "section of the text, such as 4.2 or A.1." },
				unpaginate: { type: "boolean", description: "Take " +
				    "out page breaks, headers and footers. Default " +
				    "false." },
				requirements: { type: "string",
				    enum: ["all", "must", "should", "may"],
				    description: "Instead of the text, each sentence " +
				    "using BCP 14 key words in capitals (MUST, SHOULD, " +
				    "MAY and the rest), with its section; must, should " +
				    "or may keeps that level only. Works with section." },
				...page,
			},
			required: ["name"],
			additionalProperties: false,
		},
		annotations: readOnly("IETF document"),
	},
	{
		name: "ietf_diff",
		title: "Diff two revisions",
		description: "What changed between two revisions of a draft, " +
		    "or between its last revision and the RFC it became. " +
		    "unified (default) is a unified diff made here, with page " +
		    "breaks taken out first; abdiff (old and new paragraphs) " +
		    "and wdiff (words, as [-old-]{+new+}) come from the " +
		    "IETF's iddiff at author-tools.ietf.org. With no from, " +
		    "compares a revision with the one before it.",
		inputSchema: {
			type: "object",
			properties: {
				name: { type: "string", description: "The draft, " +
				    "with or without a revision." },
				from: { type: "string", description: "The older " +
				    "revision, two digits." },
				to: { type: "string", description: "The newer " +
				    "revision, two digits, or rfc for the RFC the " +
				    "draft became. Default: the revision in name, " +
				    "or the latest." },
				style: { type: "string",
				    enum: ["unified", "abdiff", "wdiff"] },
				context: { type: "integer", description: "Lines " +
				    "of context in a unified diff. Default 3." },
				...page,
			},
			required: ["name"],
			additionalProperties: false,
		},
		annotations: readOnly("Diff two revisions"),
	},
	{
		name: "ietf_history",
		title: "Document history",
		description: "A draft's or RFC's state, stream, group, status, " +
		    "authors, AD and shepherd, every revision with its date " +
		    "(back through the drafts it replaced, and on to the RFC), " +
		    "and its Datatracker events, newest first: state changes, " +
		    "last calls, ballots, reviews.",
		inputSchema: {
			type: "object",
			properties: {
				name: { type: "string", description: "A draft or " +
				    "an RFC." },
				limit: { type: "integer", description: "Events to " +
				    "list, 0 to 200. Default 30." },
			},
			required: ["name"],
			additionalProperties: false,
		},
		annotations: readOnly("Document history"),
	},
	{
		name: "ietf_group",
		title: "Working group",
		description: "A working group, research group, area or other " +
		    "IETF group by acronym: its name, state, area, chairs and " +
		    "other roles, list, charter, and its documents with each " +
		    "one's revision, date and IESG and stream states.",
		inputSchema: {
			type: "object",
			properties: {
				acronym: { type: "string", description: "Such " +
				    "as regext or dnsop." },
				documents: { type: "string", enum: ["active", "rfc",
				    "replaced", "expired", "none"], description:
				    "Which documents to list. Default active " +
				    "drafts." },
			},
			required: ["acronym"],
			additionalProperties: false,
		},
		annotations: readOnly("Working group"),
	},
	{
		name: "ietf_bibxml",
		title: "bibxml references",
		description: "Resolve reference anchors to bibxml, as " +
		    "kramdown-rfc does for a build: RFC9110, BCP14, STD70, " +
		    "I-D.ietf-regext-foo (latest) or I-D.draft-ietf-regext-" +
		    "foo-03 (pinned), W3C.…, 3GPP.…, IEEE.…, DOI.…, IANA.…. " +
		    "Or pass a whole document, kramdown-rfc or XML, to resolve " +
		    "everything it cites and see what does not resolve.",
		inputSchema: {
			type: "object",
			properties: {
				anchors: { type: "array", items: { type: "string" },
				    description: "Anchors, as the document cites " +
				    "them." },
				document: { type: "string", description: "A " +
				    "kramdown-rfc or xml2rfc document, instead of " +
				    "anchors." },
			},
			additionalProperties: false,
		},
		annotations: readOnly("bibxml references"),
	},
	{
		name: "iana_search",
		title: "Find IANA registries",
		description: "Find IANA protocol registries by words in their " +
		    "titles or their groups' titles, from IANA's index: " +
		    "\"dnssec algorithm\", \"tls cipher\", \"edns option\". " +
		    "Gives each registry's name, for iana_registry.",
		inputSchema: {
			type: "object",
			properties: {
				query: { type: "string", description: "Words that " +
				    "must all appear, in any case." },
				limit: { type: "integer", description: "At most " +
				    "this many registries, 1 to 200. Default 30." },
			},
			required: ["query"],
			additionalProperties: false,
		},
		annotations: readOnly("Find IANA registries"),
	},
	{
		name: "iana_registry",
		title: "IANA registry",
		description: "Read an IANA protocol registry as IANA " +
		    "publishes it now: its title, references, registration " +
		    "rules, experts, notes and records, one record a line. " +
		    "A group of registries (dns-parameters) lists the " +
		    "registries in it; name one with # (dns-parameters#" +
		    "dns-parameters-4). Give value to find the records for a " +
		    "codepoint, by number (13, 0x0d, the TLS form 0x13,0x01, " +
		    "inside ranges such as " +
		    "5-253) or by name or mnemonic (HTTPS, ECDSAP256SHA256), " +
		    "across a whole group if no registry is named; give match " +
		    "to find records containing some text. Use it to check " +
		    "that a codepoint is assigned, and to what.",
		inputSchema: {
			type: "object",
			properties: {
				registry: { type: "string", description: "A group " +
				    "(dns-parameters), a registry in one " +
				    "(dns-parameters#dns-parameters-4), or a link " +
				    "to one at www.iana.org." },
				value: { type: ["string", "integer"], description:
				    "A codepoint, by number or name." },
				match: { type: "string", description: "Text a " +
				    "record must contain, in any case." },
				...page,
			},
			required: ["registry"],
			additionalProperties: false,
		},
		annotations: readOnly("IANA registry"),
	},
	{
		name: "iana_tld",
		title: "IANA root zone database",
		description: "A top-level domain's record in IANA's root zone " +
		    "database: type and status, manager, administrative and " +
		    "technical contacts, name servers with their addresses, " +
		    "DS records, dates and the registry's website and RDAP " +
		    "server. Give tld (com, .nl, рф, xn--p1ai). Or give query " +
		    "to list TLDs whose name, type (Generic, Country Code, " +
		    "Special Use, Test), status (Active, Retired, Reserved) or " +
		    "manager contains every word.",
		inputSchema: {
			type: "object",
			properties: {
				tld: { type: "string", description: "One TLD, as " +
				    "a U-label or an A-label." },
				query: { type: "string", description: "Words to " +
				    "find TLDs by, instead of tld." },
				limit: { type: "integer", description: "Only " +
				    "with query: at most this many TLDs, 1 to " +
				    "2000. Default 50." },
			},
			additionalProperties: false,
		},
		annotations: readOnly("IANA root zone database"),
	},
	{
		name: "ietf_errata",
		title: "RFC errata",
		description: "The errata reported against an RFC, from the " +
		    "RFC Editor: each with its status (verified, reported, " +
		    "held for document update, rejected), type, section, " +
		    "the original and corrected text, and notes. By default " +
		    "all but the rejected.",
		inputSchema: {
			type: "object",
			properties: {
				rfc: { type: "string", description: "The RFC: " +
				    "9110, rfc9110 or RFC 9110." },
				status: { type: "string", enum: ["open", "verified",
				    "reported", "held", "rejected", "all"],
				    description: "open (default) is all but " +
				    "rejected; held is held for document update." },
				section: { type: "string", description: "Only " +
				    "errata in this section and those below it, " +
				    "such as 4.2." },
				...page,
			},
			required: ["rfc"],
			additionalProperties: false,
		},
		annotations: readOnly("RFC errata"),
	},
	{
		name: "ietf_ipr",
		title: "IPR disclosures",
		description: "The IPR disclosures posted against a draft or " +
		    "an RFC, from Datatracker, under every name the document " +
		    "has had (the drafts it replaced, and the draft an RFC " +
		    "came from): holder, date, the patents named, and the " +
		    "licensing declaration, newest first. Blanket disclosures " +
		    "that name no document are not included.",
		inputSchema: {
			type: "object",
			properties: {
				name: { type: "string", description: "A draft " +
				    "(draft-ietf-tls-esni) or an RFC (rfc8446)." },
				...page,
			},
			required: ["name"],
			additionalProperties: false,
		},
		annotations: readOnly("IPR disclosures"),
	},
	{
		name: "ietf_mail",
		title: "IETF mail archive",
		description: "Read the IETF's mail archive. Give list (dnsop, " +
		    "ietf-announce) for a month of its messages, by thread " +
		    "(threads begun in the month, with all their replies) or " +
		    "by date, each with its ID, subject and author; match " +
		    "keeps those whose subject or author has every word. Give " +
		    "message, an archive URL or an ID with list, for one " +
		    "message: its headers, its text as the archive decoded it, " +
		    "attachments, and its thread. Give find_list to find lists " +
		    "by name. Give query with list to search the list " +
		    "through the IETF's IMAP server: by subject (default) " +
		    "or from over the whole list, or by text, the whole " +
		    "message, over at most 92 days (the last 92 unless since " +
		    "or before says otherwise), since a text search reads " +
		    "every message in its period. Every word must match. " +
		    "To find older discussion by what it says, search the " +
		    "subject, or use your own web search, with site: and the " +
		    "archive's address for the list, such as " +
		    "site:mailarchive.ietf.org/arch/msg/dnsop/, and the " +
		    "words; then give the links it finds of the form " +
		    "https://mailarchive.ietf.org/arch/msg/LIST/ID/ as " +
		    "message. Search engines " +
		    "index only some of the archive, so finding nothing " +
		    "there does not mean nothing was said.",
		inputSchema: {
			type: "object",
			properties: {
				list: { type: "string", description: "A list's " +
				    "name, as in the archive: dnsop, regext, " +
				    "ietf-announce." },
				month: { type: "string", description: "With list: " +
				    "YYYY-MM. Default this month." },
				view: { type: "string", enum: ["thread", "date"],
				    description: "With list: thread (default) or " +
				    "date, newest first." },
				match: { type: "string", description: "With list: " +
				    "words that must all be in a message's subject " +
				    "or author." },
				message: { type: "string", description: "One " +
				    "message: https://mailarchive.ietf.org/arch/msg/" +
				    "LIST/ID/, or an ID from a month's list, with " +
				    "list." },
				find_list: { type: "string", description: "Words " +
				    "that must all be in a list's name, instead of " +
				    "list or message." },
				query: { type: "string", description: "With list: " +
				    "words to search for, all of which must match; " +
				    "ASCII only." },
				in: { type: "string", enum: ["subject", "from",
				    "text"], description: "With query: subject " +
				    "(default), from, or text, the whole message, " +
				    "over at most 92 days." },
				since: { type: "string", description: "With query: " +
				    "the first day, YYYY-MM-DD." },
				before: { type: "string", description: "With " +
				    "query: the day after the last, YYYY-MM-DD." },
				...page,
			},
			additionalProperties: false,
		},
		annotations: readOnly("IETF mail archive"),
	},
	{
		name: "ietf_nits",
		title: "idnits",
		description: "Check a draft with idnits3, the IETF's nits " +
		    "checker, run here: a draft in the archive by name (its " +
		    "XML where there is XML), or a document passed in, XML or " +
		    "text. Lists each finding with its severity, place and " +
		    "reference. engine idnits2 asks author-tools for the " +
		    "older checker's report instead, for drafts in the " +
		    "archive.",
		inputSchema: {
			type: "object",
			properties: {
				name: { type: "string", description: "A draft in " +
				    "the archive, with or without a revision." },
				rev: { type: "string" },
				document: { type: "string", description: "The " +
				    "draft itself, XML or text, at most 1 MB, " +
				    "instead of name." },
				filename: { type: "string", description: "For a " +
				    "document passed in: draft-name-NN.xml or " +
				    ".txt, which some checks read." },
				mode: { type: "string", enum: [...MODES],
				    description: "normal (default) before " +
				    "publication; submission as Datatracker " +
				    "checks an upload; forgive-checklist as the " +
				    "RFC Editor converts an approved draft." },
				offline: { type: "boolean", description: "Skip " +
				    "the lookups of the draft and its references " +
				    "at Datatracker and the RFC Editor, and the " +
				    "checks that need them. Default false." },
				year: { type: "integer", description: "The year " +
				    "expected in the copyright line." },
				engine: { type: "string", enum: ["idnits3",
				    "idnits2"] },
			},
			additionalProperties: false,
		},
		annotations: readOnly("idnits"),
	},
];

/* What a tools/call needs from the Worker. */
export interface CallContext {
	/* A fresh Upstream for each call, so budgets are per call. */
	upstream: () => Upstream;
	limits: Limits | ConfigError;
	engine: Engine | null;
	/* The IMAP connection for ietf_mail's search. */
	imap?: Dial;
	/* Return an error message if this tool may not run now. */
	admit?: (tool: string, args: Args) => Promise<string | null>;
}

type Id = string | number | null;

function error(id: Id, code: number, message: string) {
	return { jsonrpc: "2.0", id, error: { code, message } };
}

function result(id: Id, r: unknown) {
	return { jsonrpc: "2.0", id, result: r };
}

function isObject(v: unknown): v is { [k: string]: unknown } {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function toolError(message: string) {
	return { content: [{ type: "text", text: message }], isError: true };
}

class RpcError extends Error {
	readonly code: number;
	constructor(code: number, message: string) {
		super(message);
		this.code = code;
	}
}

const RUN: { [name: string]: (ctx: Ctx, a: Args, e: Engine | null) =>
    Promise<string> } = {
	ietf_doc: (c, a) => doc(c, a),
	ietf_diff: (c, a) => diff(c, a),
	ietf_history: (c, a) => history(c, a),
	ietf_group: (c, a) => groupTool(c, a),
	ietf_bibxml: (c, a) => bibxml(c, a),
	ietf_nits: (c, a, e) => nits(c, a, e),
	iana_search: (c, a) => search(c, a),
	iana_registry: (c, a) => registry(c, a),
	iana_tld: (c, a) => tld(c, a),
	ietf_mail: (c, a) => mail(c, a),
	ietf_errata: (c, a) => errata(c, a),
	ietf_ipr: (c, a) => ipr(c, a),
};

async function callTool(params: unknown, cc: CallContext) {
	if (!isObject(params) || typeof params.name !== "string")
		throw new RpcError(-32602, "tools/call needs a tool name");
	const tool = TOOLS.find((x) => x.name === params.name);
	if (tool === undefined)
		throw new RpcError(-32602, `unknown tool ${params.name}`);
	const args = params.arguments ?? {};
	if (!isObject(args))
		throw new RpcError(-32602, "arguments must be an object");
	const known = Object.keys(tool.inputSchema.properties);
	for (const k of Object.keys(args))
		if (!known.includes(k))
			return toolError(`unknown argument ${k}`);
	for (const k of (tool.inputSchema as { required?: string[] }).required ?? [])
		if (args[k] === undefined)
			return toolError(`${k} is needed`);
	if (cc.limits instanceof ConfigError)
		return toolError("whēkau's configuration is broken, so it is " +
		    "not running tools until its maintainer fixes it: " +
		    cc.limits.message);
	if (cc.admit !== undefined) {
		const refused = await cc.admit(tool.name, args);
		if (refused !== null)
			return toolError(refused);
	}
	try {
		const text = await RUN[tool.name]({ up: cc.upstream(),
		    limits: cc.limits, imap: cc.imap }, args, cc.engine);
		return { content: [{ type: "text", text }], isError: false };
	} catch (e) {
		if (e instanceof InputError || e instanceof UpstreamError ||
		    e instanceof DiffTooBig)
			return toolError(e.message);
		throw e;
	}
}

async function one(m: unknown, cc: CallContext): Promise<unknown | null> {
	if (!isObject(m) || m.jsonrpc !== "2.0")
		return error(null, -32600, "not a JSON-RPC 2.0 message");
	if (typeof m.method !== "string")
		return null;
	if (!("id" in m))
		return null;
	const id = (m.id ?? null) as Id;
	try {
		switch (m.method) {
		case "initialize": {
			const p = isObject(m.params) ? m.params : {};
			const asked = typeof p.protocolVersion === "string" ?
			    p.protocolVersion : "";
			const v = PROTOCOL_VERSIONS.includes(asked) ? asked :
			    PROTOCOL_VERSIONS[0];
			return result(id, {
				protocolVersion: v,
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: "whekau", title: "whēkau",
				    version: VERSION },
				instructions: INSTRUCTIONS,
			});
		}
		case "ping":
			return result(id, {});
		case "tools/list":
			return result(id, { tools: TOOLS });
		case "tools/call":
			return result(id, await callTool(m.params, cc));
		case "resources/list":
			return result(id, { resources: [] });
		case "prompts/list":
			return result(id, { prompts: [] });
		default:
			return error(id, -32601, `no such method ${m.method}`);
		}
	} catch (e) {
		if (e instanceof RpcError)
			return error(id, e.code, e.message);
		return error(id, -32603, "internal error");
	}
}

/*
 * Handle one POSTed body: a single message or, for clients of the
 * 2025-03-26 revision, a batch, run one at a time. Returns null when
 * nothing needs to be sent back, which is HTTP 202.
 */
export async function handleRpc(body: unknown, cc: CallContext):
    Promise<unknown | null> {
	if (Array.isArray(body)) {
		if (body.length === 0)
			return error(null, -32600, "empty batch");
		const out = [];
		for (const m of body) {
			const x = await one(m, cc);
			if (x !== null)
				out.push(x);
		}
		return out.length ? out : null;
	}
	return one(body, cc);
}
