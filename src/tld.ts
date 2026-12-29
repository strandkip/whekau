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
 * iana_tld: the root zone database. One TLD's delegation record comes
 * from IANA's RDAP service (RFC 9083 JSON); the list of every TLD,
 * with its type, status and manager, from the database's index page,
 * which also covers TLDs that are retired or reserved and so have no
 * RDAP record.
 */

import { InputError } from "./names.ts";
import { stripTags } from "./text.ts";
import { type Args, type Ctx, int } from "./tools.ts";
import { TTL, UpstreamError } from "./upstream.ts";

export const RDAP = "https://rdap.iana.org";
export const ROOT_DB = "https://www.iana.org/domains/root/db";

export interface Tld {
	alabel: string;
	ulabel: string;
	status: string;
	type: string;
	manager: string;
}

const LABEL = /^(?:xn--)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/* A TLD as a client may give it: "com", ".NL", "рф", "xn--p1ai". */
export function parseTld(v: unknown): string {
	if (typeof v !== "string")
		throw new InputError("tld must be a string");
	/* Far more than a label, before a pattern has to read it. */
	if (v.length > 260)
		throw new InputError("tld must be one label, such as com or nl");
	let s = v.trim().replace(/^\.+|\.+$/g, "").toLowerCase();
	if (s.length === 0 || s.length > 63 || s.includes("."))
		throw new InputError("tld must be one label, such as com or nl");
	if (/[^\x00-\x7f]/.test(s)) {
		try {
			s = new URL(`http://${s}/`).hostname;
		} catch {
			throw new InputError("tld is not a name IDNA can convert");
		}
	}
	if (!LABEL.test(s))
		throw new InputError("tld must be letters, digits and hyphens, " +
		    "such as com, nl or xn--p1ai");
	return s;
}

function cell(s: string): string {
	/* &amp; last, so that "&amp;lt;" stays "&lt;". */
	return stripTags(s, " ").replace(/&lt;/g, "<")
	    .replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
	    .replace(/&#0*39;|&#x0*27;/gi, "'").replace(/&amp;/g, "&")
	    .replace(/\s+/g, " ").trim();
}

/* Reads the root zone database's index page. */
export function parseTldIndex(html: string): Tld[] {
	const out: Tld[] = [];
	const rows = html.match(/<tr[^>]*>[^]*?<\/tr>/g) ?? [];
	for (const r of rows) {
		const a = /<a href="\/domains\/root\/db\/([a-z0-9-]+)(?:\.html)?">/
		    .exec(r);
		if (a === null || !LABEL.test(a[1]))
			continue;
		const tds = [...r.matchAll(/<td[^>]*>([^]*?)<\/td>/g)]
		    .map((m) => m[1]);
		if (tds.length < 4)
			continue;
		/* The first cell has ".рф", a script name and the A-label. */
		const u = /\.(\S+)/.exec(cell(tds[0]));
		out.push({ alabel: a[1], ulabel: u !== null ? u[1] : a[1],
		    status: cell(tds[1]), type: cell(tds[2]),
		    manager: cell(tds[3]) });
	}
	return out;
}

async function tldIndex(ctx: Ctx): Promise<Tld[]> {
	const r = await ctx.up.get(ROOT_DB, TTL.daily, "text/html");
	if (r.status !== 200)
		throw new UpstreamError(`IANA's root zone database answered ` +
		    `${r.status}`);
	const t = parseTldIndex(r.body);
	if (t.length === 0)
		throw new UpstreamError("IANA's root zone database has changed " +
		    "shape, and whēkau cannot read it any more");
	return t;
}

function label(t: Tld): string {
	return t.ulabel === t.alabel ? `.${t.alabel}` :
	    `.${t.ulabel} (${t.alabel})`;
}

/* What RDAP says, read defensively: anything may be missing. */
type J = { [k: string]: unknown };
const obj = (v: unknown): J | null =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? v as J : null;
const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const str = (v: unknown): string | null => typeof v === "string" ? v : null;

function oneLine(s: string): string {
	return s.replace(/\s+/g, " ").trim();
}

/* A contact from its jCard (RFC 7095): name, organisation, address. */
export function contact(e: J): string {
	const card = arr(arr(e.vcardArray)[1]);
	const get = (name: string): string[] => card
	    .map((p) => arr(p))
	    .filter((p) => p[0] === name)
	    .map((p) => {
		const params = obj(p[1]);
		if (name === "adr" && params !== null && str(params.label) !== null)
			return oneLine(String(params.label).replace(/\n/g, ", "));
		return typeof p[3] === "string" ? oneLine(p[3]) : "";
	    })
	    .filter((x) => x !== "");
	const fn = get("fn")[0] ?? "";
	const parts = [fn];
	for (const o of get("org"))
		if (o !== fn)
			parts.push(o);
	parts.push(...get("adr"), ...get("tel"), ...get("email"));
	return parts.filter((x) => x !== "").join("; ");
}

function date(s: unknown): string | null {
	const d = str(s);
	return d !== null && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null;
}

export function renderTld(t: Tld | null, alabel: string, rdap: unknown):
    string {
	const out: string[] = [];
	const d = obj(rdap);
	const name = t !== null ? label(t) : `.${alabel}`;
	out.push(t !== null ? `${name}: ${t.type}, ${t.status}` : name);
	out.push(`${ROOT_DB}/${alabel}.html`);
	if (d === null) {
		if (t !== null && t.manager !== "")
			out.push(`Manager: ${t.manager}`);
		out.push("", "IANA's RDAP service has no delegation record for " +
		    `it${t !== null ? `, as it is ${t.status.toLowerCase()}` :
		    ""}.`);
		return out.join("\n");
	}
	const ev: string[] = [];
	for (const e of arr(d.events).map(obj)) {
		const when = date(e?.eventDate);
		const what = str(e?.eventAction);
		if (when !== null && what !== null)
			ev.push(`${what === "registration" ? "registered" : what} ` +
			    when);
	}
	if (ev.length > 0)
		out.push(ev.join(", ").replace(/^./, (c) => c.toUpperCase()));
	const st = arr(d.status).map(str).filter((x) => x !== null);
	if (st.length > 0 && t === null)
		out.push(`RDAP status: ${st.join(", ")}`);
	const roles: [string, string][] = [["registrant", "Manager"],
	    ["administrative", "Administrative"], ["technical", "Technical"]];
	const ents = arr(d.entities).map(obj).filter((x) => x !== null);
	for (const [role, title] of roles)
		for (const e of ents)
			if (arr(e.roles).includes(role)) {
				const c = contact(e);
				if (c !== "")
					out.push(`${title}: ${c}`);
			}
	for (const l of arr(d.links).map(obj)) {
		const href = str(l?.href);
		const title = str(l?.title);
		if (href !== null && title === "Registration URL")
			out.push(`Registry website: ${href}`);
		else if (href !== null && title === "RDAP Server")
			out.push(`Registry RDAP: ${href}`);
	}
	const ns = arr(d.nameservers).map(obj).filter((x) => x !== null);
	if (ns.length > 0) {
		out.push("", "Name servers:");
		for (const n of ns) {
			const ip = obj(n.ipAddresses);
			const addrs = [...arr(ip?.v4), ...arr(ip?.v6)].map(str)
			    .filter((x) => x !== null);
			out.push(`  ${str(n.ldhName) ?? "?"}` +
			    (addrs.length > 0 ? `  ${addrs.join(", ")}` : ""));
		}
	}
	const sec = obj(d.secureDNS);
	const ds = arr(sec?.dsData).map(obj).filter((x) => x !== null);
	if (ds.length > 0) {
		out.push("", "DS:");
		for (const x of ds) {
			const f = [x.keyTag, x.algorithm, x.digestType];
			if (f.every((n) => typeof n === "number") &&
			    typeof x.digest === "string")
				out.push(`  ${alabel}. DS ${f.join(" ")} ` +
				    x.digest.replace(/\s+/g, "").toUpperCase());
		}
	} else if (sec?.delegationSigned === false) {
		out.push("", "DS: none; the delegation is not signed.");
	}
	return out.join("\n");
}

/* iana_tld */
export async function tld(ctx: Ctx, a: Args): Promise<string> {
	if ((a.tld === undefined) === (a.query === undefined))
		throw new InputError("give either tld, for one TLD's record, or " +
		    "query, to find TLDs");
	if (a.query !== undefined) {
		if (typeof a.query !== "string" || a.query.trim() === "" ||
		    a.query.length > 200)
			throw new InputError("query must be some words to look for");
		const limit = int(a.limit, "limit", 1, 2000, 50);
		const words = a.query.toLowerCase().split(/[\s,]+/)
		    .filter((w) => w !== "").map((w) => w.replace(/^\./, ""));
		const all = await tldIndex(ctx);
		const hits = all.filter((t) => {
			const hay = `${t.alabel} ${t.ulabel} ${t.status} ${t.type} ` +
			    t.manager;
			return words.every((w) => hay.toLowerCase().includes(w));
		});
		if (hits.length === 0)
			return `No TLD matches "${a.query.trim()}" (${all.length} ` +
			    "in IANA's root zone database, retired ones included).";
		const out = [`${hits.length} of ${all.length} TLDs match` +
		    (hits.length > limit ? `; the first ${limit}:` : ":"), ""];
		for (const t of hits.slice(0, limit))
			out.push(`${label(t)}  ${t.type}  ${t.status}  ${t.manager}`);
		return out.join("\n");
	}
	if (a.limit !== undefined)
		throw new InputError("limit goes with query, not tld");
	const alabel = parseTld(a.tld);
	const [all, r] = await Promise.all([tldIndex(ctx),
	    ctx.up.get(`${RDAP}/domain/${alabel}`, TTL.hourly,
	    "application/rdap+json")]);
	const t = all.find((x) => x.alabel === alabel) ?? null;
	if (r.status === 404 && t === null)
		throw new InputError(`.${alabel} is not in IANA's root zone ` +
		    "database");
	if (r.status !== 200 && r.status !== 404)
		throw new UpstreamError(`IANA's RDAP service answered ${r.status}`);
	let rdap: unknown = null;
	if (r.status === 200) {
		try {
			rdap = JSON.parse(r.body);
		} catch {
			throw new UpstreamError("IANA's RDAP service sent JSON that " +
			    "does not parse");
		}
	}
	return renderTld(t, alabel, rdap);
}
