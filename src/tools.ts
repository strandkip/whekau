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
 * The tools themselves: each takes checked arguments and an Upstream,
 * and returns text for an agent to read.
 */

import { type Anchor, type DocName, InputError, anchorUrl, checkAcronym,
    checkRev, docLabel, parseDoc } from "./names.ts";
import { DT, type Which, docInfo, events, group, groupDocs,
    latestRev } from "./datatracker.ts";
import { unified, wdiffText } from "./diff.ts";
import { checkWindow, framed, htmlText, page, section,
    unpaginate } from "./text.ts";
import { requirements } from "./requirements.ts";
import { TTL, type Upstream, UpstreamError } from "./upstream.ts";
import { type Limits, MAX_DOCUMENT } from "./limits.ts";
import type { Dial } from "./imap.ts";

export type Args = { [k: string]: unknown };

export interface Ctx {
	up: Upstream;
	limits: Limits;
	/* The IMAP connection for ietf_mail's search; absent in most tests. */
	imap?: Dial;
}

export function oneOf<T extends string>(v: unknown, name: string,
    allowed: readonly T[], dflt: T): T {
	if (v === undefined)
		return dflt;
	if (typeof v !== "string" || !(allowed as readonly string[]).includes(v))
		throw new InputError(`${name} must be one of ${allowed.join(", ")}`);
	return v as T;
}

export function bool(v: unknown, name: string, dflt: boolean): boolean {
	if (v === undefined)
		return dflt;
	if (typeof v !== "boolean")
		throw new InputError(`${name} must be true or false`);
	return v;
}

export function int(v: unknown, name: string, lo: number, hi: number,
    dflt: number): number {
	if (v === undefined)
		return dflt;
	if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi)
		throw new InputError(`${name} must be a whole number from ` +
		    `${lo} to ${hi}`);
	return v;
}

/* Where the text of a document lives. */
export function textUrl(d: DocName, fmt: "text" | "xml"): string {
	const ext = fmt === "xml" ? "xml" : "txt";
	if (d.kind === "rfc")
		return `https://www.rfc-editor.org/rfc/rfc${d.number}.${ext}`;
	return `https://www.ietf.org/archive/id/${d.name}-${d.rev}.${ext}`;
}

/* A draft's revision, from the name, the argument, or Datatracker. */
async function pinned(ctx: Ctx, d: DocName): Promise<DocName> {
	if (d.kind === "rfc" || d.rev !== undefined)
		return d;
	return { ...d, rev: await latestRev(ctx.up, d.name) };
}

export async function fetchText(ctx: Ctx, d: DocName,
    fmt: "text" | "xml"): Promise<string> {
	const r = await ctx.up.get(textUrl(d, fmt), TTL.fixed,
	    fmt === "xml" ? "application/xml" : "text/plain");
	if (r.status === 404 || r.status === 410) {
		if (fmt === "xml")
			throw new InputError(`${docLabel(d)} has no XML in the ` +
			    "archive (drafts submitted only as text have none); " +
			    "ask for format text");
		throw new InputError(`${docLabel(d)} is not in the archive`);
	}
	if (r.status !== 200)
		throw new UpstreamError(`${new URL(textUrl(d, fmt)).host} ` +
		    `answered HTTP ${r.status}`);
	return r.body;
}

/* ietf_doc */
export async function doc(ctx: Ctx, a: Args): Promise<string> {
	const fmt = oneOf(a.format, "format", ["text", "xml"] as const, "text");
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	const req = a.requirements === undefined ? null :
	    oneOf(a.requirements, "requirements",
	    ["all", "must", "should", "may"] as const, "all");
	if (req !== null && fmt === "xml")
		throw new InputError("requirements works on format text");
	if (req !== null && a.unpaginate !== undefined)
		throw new InputError("requirements takes out page breaks " +
		    "itself; leave out unpaginate");
	const d = await pinned(ctx, parseDoc(a.name, a.rev));
	let text = await fetchText(ctx, d, fmt);
	let what = `${docLabel(d)} (${fmt === "xml" ? "XML" : "text"})`;
	if (req !== null) {
		if (a.section !== undefined) {
			text = section(text, a.section);
			what += `, section ${String(a.section).trim()}`;
		}
		const r = requirements(text, req === "all" ? undefined : [req]);
		what += `, ${req === "all" ? "" : `${req.toUpperCase()}-level `}` +
		    "requirements";
		const head = (r.bcp14 ? "It cites BCP 14, so its key words in " +
		    "capitals mean what BCP 14 says." : "It does not cite BCP " +
		    "14 (RFC 2119 or RFC 8174), so its words in capitals may " +
		    "not carry BCP 14's meanings.") +
		    ` ${r.items.length} sentence${r.items.length === 1 ? "" :
		    "s"} with key words${req === "all" ? "" :
		    ` at the ${req.toUpperCase()} level`}, each with the section ` +
		    "it is in. Sentences are found by punctuation, and items " +
		    "of a list stand alone, so read the section for context.\n\n";
		text = head + r.items.map((x) => `[${x.section || "-"}] ` +
		    `${x.keywords.join(", ")}: ${x.text}`).join("\n") +
		    (r.items.length > 0 ? "\n" : "");
		return framed(what, page(text, w.offset, w.length));
	}
	if (a.section !== undefined) {
		if (fmt === "xml")
			throw new InputError("section works on format text");
		text = section(text, a.section);
		what += `, section ${String(a.section).trim()}`;
	} else if (bool(a.unpaginate, "unpaginate", false)) {
		text = unpaginate(text);
		what += ", page breaks removed";
	}
	return framed(what, page(text, w.offset, w.length));
}

/* ietf_diff */
export async function diff(ctx: Ctx, a: Args): Promise<string> {
	const style = oneOf(a.style, "style",
	    ["unified", "abdiff", "wdiff"] as const, "unified");
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	const base = parseDoc(a.name);
	if (base.kind === "rfc")
		throw new InputError("name must be a draft; to compare a " +
		    "draft with its RFC, give to: \"rfc\"");
	const latest = async () => latestRev(ctx.up, base.name);
	let toRev: string | "rfc";
	if (a.to === "rfc" || a.to === "RFC")
		toRev = "rfc";
	else if (a.to !== undefined)
		toRev = checkRev(a.to);
	else
		toRev = base.rev ?? await latest();
	let fromRev: string;
	if (a.from !== undefined)
		fromRev = checkRev(a.from);
	else if (toRev === "rfc")
		fromRev = await latest();
	else if (base.rev !== undefined && a.to !== undefined)
		fromRev = base.rev;
	else {
		const n = Number(toRev);
		if (n === 0)
			throw new InputError("revision 00 has nothing before it; " +
			    "give from");
		fromRev = String(n - 1).padStart(2, "0");
	}
	const from: DocName = { kind: "draft", name: base.name, rev: fromRev };
	let to: DocName;
	if (toRev === "rfc") {
		const info = await docInfo(ctx.up, base.name);
		const last = info?.revisions[info.revisions.length - 1];
		const m = last === undefined ? null : /^rfc([0-9]+)$/.exec(last.name);
		if (m === null)
			throw new InputError(`${base.name} has not become an RFC`);
		to = { kind: "rfc", number: Number(m[1]) };
	} else
		to = { kind: "draft", name: base.name, rev: toRev };
	const what = `${docLabel(from)} to ${docLabel(to)}`;
	if (style === "unified") {
		const [ta, tb] = await Promise.all([fetchText(ctx, from, "text"),
		    fetchText(ctx, to, "text")]);
		const ctxLines = int(a.context, "context", 0, 20, 3);
		const out = unified(unpaginate(ta), unpaginate(tb),
		    docLabel(from), docLabel(to), ctxLines);
		if (out === "")
			return `${what}: no differences, once page breaks are ` +
			    "taken out\n";
		return framed(`Unified diff, ${what}, page breaks removed`,
		    page(out, w.offset, w.length));
	}
	const q = new URLSearchParams({ doc_1: docLabel(from).replace(/ /g, ""),
	    doc_2: to.kind === "rfc" ? `rfc${to.number}` : docLabel(to) });
	q.set(style, "1");
	const r = await ctx.up.get(`https://author-tools.ietf.org/api/iddiff?` +
	    q.toString(), TTL.fixed, style === "wdiff" ? "text/html" :
	    "text/plain");
	if (r.status !== 200) {
		let why = `HTTP ${r.status}`;
		try {
			const e = JSON.parse(r.body) as { error?: unknown };
			if (typeof e.error === "string")
				why = e.error;
		} catch {
			/* Not JSON; the status will do. */
		}
		throw new UpstreamError(`author-tools could not diff ${what}: ${why}`);
	}
	const text = style === "wdiff" ? wdiffText(r.body) : r.body;
	return framed(`${style} from author-tools' iddiff, ${what}` +
	    (style === "wdiff" ? "; [-deleted-] {+inserted+}" : ""),
	    page(text, w.offset, w.length));
}

/* ietf_history */
export async function history(ctx: Ctx, a: Args): Promise<string> {
	const d = parseDoc(a.name);
	const limit = int(a.limit, "limit", 0, 200, 30);
	const name = d.kind === "rfc" ? `rfc${d.number}` : d.name;
	const info = await docInfo(ctx.up, name);
	if (info === null)
		throw new InputError(`Datatracker has no document ${name}`);
	const out: string[] = [];
	out.push(`${info.name}${/^[0-9]{2}$/.test(info.rev) ?
	    `-${info.rev}` : ""}: ${info.title}`);
	const facts: [string, string | null][] = [
		["State", info.state],
		["Stream", info.stream],
		["Group", info.group === null ? null :
		    `${info.group.acronym} (${info.group.name}, ${info.group.type})`],
		["Intended status", info.intendedStdLevel],
		["Status", info.stdLevel],
		["IESG state", info.iesgState],
		["RFC Editor state", info.rfcEditorState],
		["Responsible AD", info.ad],
		["Shepherd", info.shepherd],
		["Expires", info.expires],
		["Pages", info.pages === null ? null : String(info.pages)],
		["Authors", info.authors.length === 0 ? null :
		    info.authors.map((x) => x.affiliation === "" ? x.name :
		    `${x.name} (${x.affiliation})`).join("; ")],
	];
	for (const [k, v] of facts)
		if (v !== null)
			out.push(`${k}: ${v}`);
	out.push("", "Revisions, oldest first (from replaced drafts to the " +
	    "RFC):");
	for (const r of info.revisions)
		out.push(`  ${r.published.slice(0, 10)}  ${r.rev === "" ||
		    r.rev === r.name ? r.name : `${r.name}-${r.rev}`}`);
	if (limit > 0) {
		const ev = await events(ctx.up, name, limit);
		out.push("", `Events, newest first (${ev.events.length} of ` +
		    `${ev.total}):`);
		for (const e of ev.events)
			out.push(`  ${e.time.slice(0, 10)}  ${e.rev === "" ? "  " :
			    e.rev}  ${e.type}: ${htmlText(e.desc).replace(/\s+/g,
			    " ").trim()}`);
	}
	out.push("", `${DT}/doc/${name}/`);
	return out.join("\n") + "\n";
}

/* ietf_group */
export async function groupTool(ctx: Ctx, a: Args): Promise<string> {
	const acronym = checkAcronym(a.acronym);
	const which = oneOf(a.documents, "documents",
	    ["active", "rfc", "replaced", "expired", "none"] as const, "active");
	const g = await group(ctx.up, acronym);
	if (g === null)
		throw new InputError(`Datatracker has no group ${acronym}`);
	const out: string[] = [];
	out.push(`${g.acronym}: ${g.name} (${g.type}, ${g.state})`);
	if (g.parent !== null)
		out.push(`Parent: ${g.parent}`);
	const byRole = new Map<string, string[]>();
	for (const r of g.roles)
		byRole.set(r.role, [...(byRole.get(r.role) ?? []), r.email]);
	for (const [role, emails] of byRole)
		out.push(`${role}: ${emails.join(", ")}`);
	if (g.listEmail !== "")
		out.push(`List: ${g.listEmail}`);
	if (g.listArchive !== "")
		out.push(`Archive: ${g.listArchive}`);
	if (g.charter !== null)
		out.push(`Charter: ${DT}/doc/${g.charter}/`);
	if (g.description !== "")
		out.push("", htmlText(g.description).trim());
	if (which !== "none") {
		const { total, docs } = await groupDocs(ctx.up, acronym,
		    which as Which, 200);
		if (which === "rfc")
			docs.sort((x, y) => (y.rfc ?? 0) - (x.rfc ?? 0));
		else
			docs.sort((x, y) => y.time.localeCompare(x.time));
		out.push("", `Documents (${which}): ${total}` +
		    (docs.length < total ? `, the first ${docs.length} shown` : ""));
		for (const x of docs) {
			const label = x.rfc !== null ? `RFC ${x.rfc}` :
			    `${x.name}-${x.rev}`;
			out.push(`  ${x.time.slice(0, 10)}  ${label}  ${x.title}`);
			if (x.states.length > 0)
				out.push(`      ${x.states.join("; ")}`);
		}
	}
	out.push("", `${DT}/group/${acronym}/`);
	return out.join("\n") + "\n";
}

/*
 * The anchors a document cites that bibxml can resolve: in XML, the
 * bibxml files it includes with xi:include; in kramdown-rfc, the keys
 * under normative: and informative: with no body of their own, and
 * citations in the text, {{RFC9110}}, {{?RFC9110}}, {{!RFC9110}} and
 * {{RFC9110, Section 3}}. References written out in full are the
 * document's own business, and are left alone.
 */
export function citedAnchors(doc: string): string[] {
	const found = new Set<string>();
	for (const m of doc.matchAll(/reference\.([A-Za-z0-9-]{1,64})\.([^"'<>\s]{1,200}?)\.xml/g)) {
		const t = m[1];
		const n = m[2];
		if (t === "RFC" || t === "BCP" || t === "STD")
			found.add(`${t}${Number(n)}`);
		else if (t === "I-D")
			found.add(`I-D.${n}`);
		else
			found.add(`${t}.${n}`);
	}
	for (const m of doc.matchAll(/bibxml3\/draft-([a-z0-9-]+)\.xml/g))
		found.add(`I-D.${m[1]}`);
	/* kramdown-rfc front matter. */
	const lines = doc.startsWith("---") ? doc.split("\n") : [];
	const rule = (l: string) => l.startsWith("---") && l.trimEnd() === "---";
	const end = lines.length > 0 && rule(lines[0]) ?
	    lines.findIndex((l, i) => i > 0 && rule(l)) : -1;
	if (end > 0) {
		let inRefs = false;
		for (const line of lines.slice(1, end)) {
			if (/^(normative|informative):\s*$/.test(line)) {
				inRefs = true;
				continue;
			}
			if (/^\S/.test(line))
				inRefs = false;
			const m = /^\s+([A-Za-z0-9.\/()+_-]+):\s*(?:#.*)?$/.exec(line);
			if (inRefs && m !== null)
				found.add(m[1]);
		}
		for (const m of doc.matchAll(/\{\{[?!]?([A-Za-z0-9.\/()+_-]+?)(?=\}\}|[\s,])/g))
			found.add(m[1]);
	}
	return [...found].filter((x) => {
		try {
			anchorUrl(x);
			return true;
		} catch {
			return false;
		}
	});
}

/* ietf_bibxml */
export async function bibxml(ctx: Ctx, a: Args): Promise<string> {
	let anchors: string[];
	if (a.document !== undefined) {
		if (a.anchors !== undefined)
			throw new InputError("give anchors or document, not both");
		if (typeof a.document !== "string")
			throw new InputError("document must be text");
		if (new TextEncoder().encode(a.document).length > MAX_DOCUMENT)
			throw new InputError("document is larger than " +
			    `${MAX_DOCUMENT / 1024} KB`);
		anchors = citedAnchors(a.document);
		if (anchors.length === 0)
			return "The document cites nothing that resolves through " +
			    "bibxml.\n";
	} else if (Array.isArray(a.anchors) && a.anchors.length > 0)
		anchors = a.anchors.map((x) => typeof x === "string" ? x : "");
	else
		throw new InputError("anchors must be a list, such as " +
		    "[\"RFC9110\", \"I-D.ietf-regext-foo\"]");
	if (anchors.length > ctx.limits.anchorsPerCall)
		throw new InputError(`at most ${ctx.limits.anchorsPerCall} ` +
		    `anchors a call; this was ${anchors.length}`);
	const resolved: Anchor[] = anchors.map(anchorUrl);
	const results = await Promise.all(resolved.map(async (x) => {
		try {
			const r = await ctx.up.get(x.url, x.fixed ? TTL.fixed :
			    TTL.daily, "application/xml");
			if (r.status === 200 && /<reference\b/.test(r.body))
				return { x, xml: withAnchor(r.body, x.anchor) };
			return { x, error: r.status === 404 ? "not found" :
			    `HTTP ${r.status}` };
		} catch (e) {
			if (e instanceof UpstreamError)
				return { x, error: e.message };
			throw e;
		}
	}));
	const bad = results.filter((r) => r.error !== undefined);
	const out: string[] = [];
	out.push(`${results.length - bad.length} of ${results.length} ` +
	    "references resolved" + (bad.length > 0 ? "; not resolved: " +
	    bad.map((r) => `${r.x.anchor} (${r.error})`).join(", ") : "") + ".");
	for (const r of results)
		if (r.xml !== undefined)
			out.push("", `<!-- ${r.x.anchor}: ${r.x.url} -->`, r.xml);
	return out.join("\n") + "\n";
}

/*
 * The reference as served, without its XML declaration, with the
 * anchor the document uses, as kramdown-rfc does.
 */
export function withAnchor(xml: string, anchor: string): string {
	const s = xml.replace(/^﻿?<\?xml[^>]*\?>\s*/, "").trim();
	const safe = anchor.replace(/[&<>"]/g, "_");
	return s.replace(/^<(reference|referencegroup)\b([^>]*?)\banchor=("[^"]*"|'[^']*')/,
	    `<$1$2anchor="${safe}"`);
}
