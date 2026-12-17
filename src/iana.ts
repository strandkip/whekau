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
 * IANA's protocol registries: iana_search finds registries by words in
 * their titles, from the index at www.iana.org/protocols, and
 * iana_registry reads one from its XML, the form IANA publishes for
 * programs, with its registration rules, notes and records, or finds
 * the records for a value or with some text.
 */

import { InputError } from "./names.ts";
import { checkWindow, framed, page } from "./text.ts";
import { type Args, type Ctx, int } from "./tools.ts";
import { TTL, UpstreamError } from "./upstream.ts";
import { type Element, XmlError, kid, kids, parseXml } from "./xml.ts";

export const IANA = "https://www.iana.org";

/* An entry in IANA's index. */
export interface Entry {
	group: string;
	id: string;
	title: string;
	groupTitle: string;
}

const IDENT = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

function checkIdent(s: string, what: string): string {
	if (!IDENT.test(s) || s.includes(".."))
		throw new InputError(`${what} must be an IANA registry name, ` +
		    "such as dns-parameters");
	return s;
}

/*
 * A registry, as a client may name it: "dns-parameters",
 * "dns-parameters#dns-parameters-4", "dns-parameters/dns-parameters-4",
 * or a link to its page at www.iana.org.
 */
export function parseRegistry(v: unknown): { group: string; id: string | null } {
	if (typeof v !== "string")
		throw new InputError("registry must be a string");
	let s = v.trim();
	const u = /^https?:\/\/(?:www\.)?iana\.org\/assignments\/(.*)$/i.exec(s);
	if (u !== null) {
		const [path, frag] = u[1].split("#", 2);
		const parts = path.split("/").filter((x) => x !== "");
		if (parts.length === 0 || parts.length > 2)
			throw new InputError("that is not a link to an IANA registry");
		s = parts[0] + (frag !== undefined && frag !== "" ? `#${frag}` : "");
	}
	const m = /^([^#/]+)(?:[#/]([^#/]+))?$/.exec(s);
	if (m === null)
		throw new InputError("registry must be a name such as " +
		    "dns-parameters, or dns-parameters#dns-parameters-4");
	const group = checkIdent(m[1], "registry");
	const id = m[2] === undefined ? null : checkIdent(m[2], "registry");
	return { group, id };
}

function decode(s: string): string {
	/* &amp; last, so that "&amp;lt;" stays "&lt;". */
	return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">")
	    .replace(/&quot;/g, "\"").replace(/&#0*39;|&#x0*27;/gi, "'")
	    .replace(/&amp;/g, "&").trim();
}

/* Reads the index of registries out of the /protocols page. */
export function parseIndex(html: string): Entry[] {
	const out: Entry[] = [];
	let groupTitle = "";
	const re = /<tr class="dtable__group"[^>]*><td[^>]*>([^<]*)<\/td>|<div class="reg-title"><a href="\/assignments\/([^"#]+?)(?:(?:#|%23)([^"]*))?">([^<]*)<\/a>/g;
	for (let m = re.exec(html); m !== null; m = re.exec(html)) {
		if (m[1] !== undefined) {
			groupTitle = decode(m[1]);
			continue;
		}
		const group = m[2].replace(/\/+$/, "");
		if (!IDENT.test(group) || group.includes(".."))
			continue;
		const id = m[3] !== undefined && IDENT.test(m[3]) ? m[3] : group;
		out.push({ group, id, title: decode(m[4]), groupTitle });
	}
	return out;
}

async function index(ctx: Ctx): Promise<Entry[]> {
	const r = await ctx.up.get(`${IANA}/protocols`, TTL.daily, "text/html");
	if (r.status !== 200)
		throw new UpstreamError(`IANA's index of registries answered ` +
		    `${r.status}`);
	const e = parseIndex(r.body);
	if (e.length === 0)
		throw new UpstreamError("IANA's index of registries has changed " +
		    "shape, and whēkau cannot read it any more");
	return e;
}

/* iana_search */
export async function search(ctx: Ctx, a: Args): Promise<string> {
	if (typeof a.query !== "string" || a.query.trim() === "")
		throw new InputError("query must be some words to look for");
	if (a.query.length > 200)
		throw new InputError("query is too long");
	const limit = int(a.limit, "limit", 1, 200, 30);
	const words = a.query.toLowerCase().split(/[\s,]+/)
	    .filter((w) => w !== "");
	const all = await index(ctx);
	const hits = all.filter((e) => {
		const hay = `${e.title} ${e.groupTitle} ${e.group} ${e.id}`
		    .toLowerCase();
		return words.every((w) => hay.includes(w));
	});
	/* Titles that match every word first, then by title. */
	const inTitle = (e: Entry) => words.every((w) =>
	    e.title.toLowerCase().includes(w)) ? 0 : 1;
	hits.sort((x, y) => inTitle(x) - inTitle(y) ||
	    x.title.localeCompare(y.title));
	if (hits.length === 0)
		return `No IANA registry has "${a.query.trim()}" in its title ` +
		    `or its group's (${all.length} registries searched). Try ` +
		    "fewer or shorter words.";
	const out = [`${hits.length} of ${all.length} IANA registries match` +
	    (hits.length > limit ? `; the first ${limit}:` : ":"), ""];
	for (const e of hits.slice(0, limit))
		out.push(`${e.group === e.id ? e.group : `${e.group}#${e.id}`}  ` +
		    `${e.title}` + (e.groupTitle !== "" && e.groupTitle !==
		    e.title ? `  (${e.groupTitle})` : ""));
	out.push("", "Read one with iana_registry, giving the name before " +
	    "the title.");
	return out.join("\n");
}

/* Every registry element, however deeply nested. */
function registries(root: Element): Element[] {
	const out: Element[] = [];
	const walk = (e: Element): void => {
		for (const r of kids(e, "registry")) {
			out.push(r);
			walk(r);
		}
	};
	if (kids(root, "record").length > 0)
		out.push(root);
	walk(root);
	return out;
}

/* The text of an element, with references written out. */
function textOf(e: Element | string, people: Map<string, string>): string {
	if (typeof e === "string")
		return e;
	if (e.name === "xref")
		return xref(e, people);
	return e.children.map((c) => textOf(c, people)).join("");
}

function xref(e: Element, people: Map<string, string>): string {
	const d = e.attrs.data ?? "";
	const own = e.children.map((c) => textOf(c, people)).join("").trim();
	switch (e.attrs.type) {
	case "rfc": {
		const m = /^rfc0*([0-9]+)$/i.exec(d);
		const rfc = m !== null ? `RFC ${m[1]}` : d;
		return own !== "" && own.toLowerCase() !== rfc.toLowerCase() &&
		    own.toLowerCase() !== d.toLowerCase() ? `${own} (${rfc})` : rfc;
	}
	case "rfc-errata":
		return `RFC Errata ${d}`;
	case "person":
		return `[${people.get(d) ?? d}]`;
	case "note":
		return `[note ${d}]`;
	case "uri":
		return own !== "" && own !== d ? `${own} <${d}>` : d;
	case "text":
		return own;
	default:
		return own !== "" ? own : d;
	}
}

function oneLine(s: string): string {
	return s.replace(/\s+/g, " ").trim();
}

/* Fields whose text names a record, for looking one up by value. */
const KEYS = ["value", "number", "code", "bit", "hex", "name", "type",
    "mnemonic", "prefix"];

/*
 * A number, decimal or 0x hexadecimal, or a range of them; or, as the
 * TLS registries write two-byte values, a pair of bytes ("0x13,0x01"),
 * a range in the second ("0x00,0x1C-1D") or any second ("0xC0,*").
 */
export function numbers(s: string): [bigint, bigint] | null {
	const t = s.trim();
	const pair = /^0x([0-9A-Fa-f]{2})\s*,\s*(?:0x([0-9A-Fa-f]{2})(?:-(?:0x)?([0-9A-Fa-f]{2}))?|(\*))$/i.exec(t);
	if (pair !== null) {
		const hi = BigInt(`0x${pair[1]}`) << 8n;
		if (pair[4] !== undefined)
			return [hi, hi + 255n];
		const lo = hi + BigInt(`0x${pair[2]}`);
		return [lo, pair[3] !== undefined ? hi + BigInt(`0x${pair[3]}`) :
		    lo];
	}
	const n = "(0[xX][0-9A-Fa-f]+|[0-9]+)";
	const m = new RegExp(`^${n}(?:\\s*-\\s*${n})?$`).exec(t);
	if (m === null)
		return null;
	const lo = BigInt(m[1]);
	return [lo, m[2] !== undefined ? BigInt(m[2]) : lo];
}

export function matchesValue(rec: Element, value: string,
    people: Map<string, string>): boolean {
	const q = numbers(value);
	const want = value.trim().toLowerCase();
	for (const k of KEYS)
		for (const f of kids(rec, k)) {
			const t = oneLine(textOf(f, people));
			const r = numbers(t);
			if (q !== null && r !== null) {
				if (q[0] >= r[0] && q[1] <= r[1])
					return true;
			} else if (t.toLowerCase() === want) {
				return true;
			}
		}
	return false;
}

/* One record on one line: "field: text | field: text". */
export function recordLine(rec: Element, people: Map<string, string>): string {
	const parts: string[] = [];
	const refs: string[] = [];
	for (const c of rec.children) {
		if (typeof c === "string")
			continue;
		const t = oneLine(textOf(c, people));
		if (c.name === "xref") {
			if (t !== "")
				refs.push(t);
		} else if (t !== "") {
			parts.push(`${c.name}: ${t}`);
		}
	}
	if (refs.length > 0)
		parts.push(`reference: ${refs.join(", ")}`);
	return parts.join(" | ");
}

function peopleOf(root: Element): Map<string, string> {
	const m = new Map<string, string>();
	const ps = kid(root, "people");
	if (ps !== null)
		for (const p of kids(ps, "person")) {
			const n = kid(p, "name");
			const id = p.attrs.id;
			if (id !== undefined && n !== null)
				m.set(id, oneLine(textOf(n, new Map())));
		}
	return m;
}

/*
 * Where a registry keeps its entries in a file of their own rather
 * than as records: the language subtags, the RDAP bootstrap files.
 */
function files(r: Element, group: string): string[] {
	return kids(r, "file").map((f) => {
		const t = f.children.filter((c) => typeof c === "string").join("")
		    .trim();
		if (/^https:\/\//.test(t))
			return t;
		return IDENT.test(t) ?
		    `${IANA}/assignments/${group}/${t}` : "";
	}).filter((t) => t !== "");
}

function header(r: Element, group: string, people: Map<string, string>,
    updated: string, inherited: string[]): string[] {
	const id = r.attrs.id ?? group;
	const title = kid(r, "title");
	const out = [`${title !== null ? oneLine(textOf(title, people)) : id} ` +
	    `(${id === group ? group : `${group}#${id}`})` +
	    (updated !== "" ? `, updated ${updated}` : ""),
	    `${IANA}/assignments/${group}/${group}.xhtml` +
	    (id === group ? "" : `#${id}`)];
	const refs = kids(r, "xref").map((x) => xref(x, people))
	    .filter((x) => x !== "");
	if (refs.length > 0)
		out.push(`Reference: ${refs.join(", ")}`);
	for (const rr of kids(r, "registration_rule"))
		out.push(`Registration: ${oneLine(textOf(rr, people))}`);
	for (const ex of kids(r, "expert"))
		out.push(`Expert: ${oneLine(textOf(ex, people))}`);
	for (const n of kids(r, "note"))
		out.push(`Note: ${oneLine(textOf(n, people))}`);
	const fs = files(r, group);
	for (const f of fs.length > 0 || kids(r, "record").length > 0 ? fs :
	    inherited)
		out.push(`Entries: in a file of their own, ${f}, which ` +
		    "whēkau does not read");
	const ranges = kids(r, "range");
	if (ranges.length > 0) {
		out.push("Ranges:");
		for (const g of ranges)
			out.push(`  ${recordLine(g, people)}`);
	}
	return out;
}

/* iana_registry */
export async function registry(ctx: Ctx, a: Args): Promise<string> {
	const { group, id } = parseRegistry(a.registry);
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	let value: string | null = null;
	if (a.value !== undefined) {
		if (typeof a.value === "number" && Number.isInteger(a.value))
			value = String(a.value);
		else if (typeof a.value === "string" && a.value.trim() !== "" &&
		    a.value.length <= 200)
			value = a.value;
		else
			throw new InputError("value must be a number or a short " +
			    "string");
	}
	let match: string | null = null;
	if (a.match !== undefined) {
		if (typeof a.match !== "string" || a.match.trim() === "" ||
		    a.match.length > 200)
			throw new InputError("match must be some text to look for");
		match = a.match.trim().toLowerCase();
	}

	const url = `${IANA}/assignments/${group}/${group}.xml`;
	const r = await ctx.up.get(url, TTL.hourly, "application/xml");
	if (r.status === 404 || r.status === 410)
		throw new InputError(`IANA has no registry ${group}; ` +
		    "iana_search finds them by title");
	if (r.status !== 200)
		throw new UpstreamError(`IANA answered ${r.status} for ${url}`);
	let root: Element;
	try {
		root = parseXml(r.body);
	} catch (e) {
		if (e instanceof XmlError)
			throw new UpstreamError(`IANA's XML for ${group} could not ` +
			    `be read: ${e.message}`);
		throw e;
	}
	const people = peopleOf(root);
	const upd = kid(root, "updated");
	const updated = upd !== null ? oneLine(textOf(upd, people)) : "";
	const all = registries(root);

	let chosen: Element[];
	if (id !== null && id !== group) {
		const r = all.find((x) => x.attrs.id === id);
		if (r === undefined)
			throw new InputError(`${group} has no registry ${id}; ask ` +
			    `for ${group} alone to list the ones it has`);
		chosen = [r];
	} else if (all.length === 1) {
		chosen = all;
	} else if (all.length === 0) {
		chosen = [root];
	} else if (value === null && match === null) {
		/* A group of several: list them. */
		const title = kid(root, "title");
		const out = [`${title !== null ? oneLine(textOf(title, people)) :
		    group} (${group})` + (updated !== "" ? `, updated ${updated}` :
		    ""), `${IANA}/assignments/${group}/${group}.xhtml`, "",
		    `${all.length} registries:`];
		for (const x of all) {
			const t = kid(x, "title");
			const n = kids(x, "record").length;
			out.push(`  ${group}#${x.attrs.id ?? "?"}  ` +
			    `${t !== null ? oneLine(textOf(t, people)) : ""}  ` +
			    `(${n} record${n === 1 ? "" : "s"})`);
		}
		out.push("", "Read one by giving its name, or give value or " +
		    "match to look in all of them.");
		return framed(`IANA ${group}`, page(out.join("\n"), w.offset,
		    w.length));
	} else {
		chosen = all;
	}

	const out: string[] = [];
	let found = 0;
	for (const x of chosen) {
		let recs = kids(x, "record");
		const before = recs.length;
		if (value !== null)
			recs = recs.filter((rec) => matchesValue(rec, value, people));
		if (match !== null)
			recs = recs.filter((rec) => recordLine(rec, people)
			    .toLowerCase().includes(match));
		if (chosen.length > 1 && recs.length === 0)
			continue;
		found += recs.length;
		if (out.length > 0)
			out.push("");
		out.push(...header(x, group, people, updated,
		    x === root ? [] : files(root, group)), "");
		const filtered = value !== null || match !== null;
		out.push(filtered ? `${recs.length} of ${before} records match:` :
		    `${before} record${before === 1 ? "" : "s"}:`);
		for (const rec of recs)
			out.push(recordLine(rec, people));
		if (filtered && recs.length === 0)
			out.push("(none)");
		/* The notes these records point at, or all when unfiltered. */
		const cited = new Set<string>();
		const cite = (e: Element): void => {
			if (e.name === "xref" && e.attrs.type === "note")
				cited.add(e.attrs.data ?? "");
			for (const c of e.children)
				if (typeof c !== "string")
					cite(c);
		};
		recs.forEach(cite);
		const foot = kids(x, "footnote").filter((f) => !filtered ||
		    cited.has(f.attrs.anchor ?? ""));
		if (foot.length > 0 && recs.length > 0) {
			out.push("", "Notes:");
			for (const f of foot)
				out.push(`  [note ${f.attrs.anchor ?? "?"}] ` +
				    oneLine(textOf(f, people)));
		}
	}
	if (out.length === 0)
		return `No record in ${group} matches` +
		    (value !== null ? ` value ${value}` : "") +
		    (match !== null ? ` text "${a.match}"` : "") +
		    `, in any of its ${all.length} registries.`;
	const what = `IANA ${id !== null && id !== group ? `${group}#${id}` :
	    group}` + (value !== null || match !== null ?
	    `, ${found} matching record${found === 1 ? "" : "s"}` : "");
	return framed(what, page(out.join("\n") + "\n", w.offset, w.length));
}
