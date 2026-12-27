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
 * ietf_ipr: the IPR disclosures made against a draft or an RFC, from
 * Datatracker's API (decision 0008). Like Datatracker's own search,
 * it looks under every name the document has had: the drafts it
 * replaced, and the draft an RFC came from, which is where most
 * disclosures were made.
 */

import { DT, docInfo } from "./datatracker.ts";
import { InputError, docLabel, parseDoc } from "./names.ts";
import { type Args, type Ctx } from "./tools.ts";
import { checkWindow, framed, page } from "./text.ts";
import { TTL, UpstreamError } from "./upstream.ts";

type J = { [k: string]: unknown };

/* RFC 8179's licensing declarations, by Datatracker's names for them. */
const LICENSING: { [k: string]: string } = {
	"no-license": "no licence required for implementers",
	"royalty-free": "royalty-free, reasonable and non-discriminatory " +
	    "licence to all implementers",
	"reasonable": "reasonable and non-discriminatory licence to all " +
	    "implementers, possibly with fees",
	"provided-later": "licensing declaration to be provided later",
	"unwilling-to-commit": "unwilling to commit to any of the above",
	"see-below": "see the disclosure's text",
	"none-selected": "none selected",
};

export interface Disclosure {
	id: number;
	title: string;
	holder: string;
	submitter: string;
	date: string;
	kind: "holder" | "third party" | "other";
	docs: string[];
	updates: number[];
	compliant: boolean;
	licensing: string | null;
	licensingComments: string;
	patents: string;
	pending: boolean | null;
	notes: string;
}

const str = (v: unknown): string => typeof v === "string" ? v : "";

function objects(v: unknown): J[] {
	if (typeof v !== "object" || v === null)
		throw new UpstreamError("Datatracker's IPR API answered in a " +
		    "shape whēkau does not know");
	const o = (v as J).objects;
	if (!Array.isArray(o))
		throw new UpstreamError("Datatracker's IPR API answered in a " +
		    "shape whēkau does not know");
	return o.filter((x): x is J => typeof x === "object" && x !== null);
}

/* The last component of a tastypie URI, as a number or a name. */
function tail(uri: unknown): string {
	const m = /\/([^/]+)\/?$/.exec(str(uri));
	return m === null ? "" : decodeURIComponent(m[1]);
}

export function disclosures(base: J[], holder: J[], third: J[]):
    Disclosure[] {
	const h = new Map(holder.map((o) => [Number(o.id), o]));
	const t = new Map(third.map((o) => [Number(o.id), o]));
	const out: Disclosure[] = [];
	for (const o of base) {
		const id = Number(o.id);
		if (!Number.isInteger(id) || id <= 0)
			continue;
		const ho = h.get(id);
		const tp = t.get(id);
		const more = ho ?? tp;
		const lic = ho === undefined ? null : tail(ho.licensing);
		out.push({
			id,
			title: str(o.title),
			holder: str(o.holder_legal_name),
			submitter: str(o.submitter_name),
			date: str(o.time).slice(0, 10),
			kind: ho !== undefined ? "holder" :
			    tp !== undefined ? "third party" : "other",
			docs: Array.isArray(o.docs) ? o.docs.map(tail)
			    .filter((x) => x !== "") : [],
			updates: Array.isArray(o.rel) ? o.rel.map((x) => Number(tail(x)))
			    .filter((x) => Number.isInteger(x) && x > 0) : [],
			compliant: o.compliant !== false,
			licensing: lic === null ? null : LICENSING[lic] ?? lic,
			licensingComments: ho === undefined ? "" :
			    str(ho.licensing_comments),
			patents: more === undefined ? "" : str(more.patent_info),
			pending: more === undefined ||
			    typeof more.has_patent_pending !== "boolean" ? null :
			    more.has_patent_pending,
			notes: str(o.notes),
		});
	}
	return out.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 :
	    b.id - a.id);
}

function indented(label: string, text: string): string {
	const t = text.replace(/\r\n?/g, "\n").trim();
	if (t === "")
		return "";
	return `${label}:\n${t.split("\n").map((l) => `  ${l}`.trimEnd())
	    .join("\n")}\n`;
}

export function showDisclosure(d: Disclosure): string {
	let s = `IPR disclosure ${d.id}, ${d.date}: ${d.title}\n` +
	    `https://datatracker.ietf.org/ipr/${d.id}/\n` +
	    `Holder: ${d.holder || "not given"}. ` +
	    `${d.kind === "holder" ? "Disclosed by the holder" :
	    d.kind === "third party" ? "Disclosed by a third party" :
	    "Disclosure"}${d.submitter === "" ? "" : `, submitted by ` +
	    `${d.submitter}`}.${d.compliant ? "" :
	    " Datatracker marks it not compliant with RFC 8179."}\n`;
	s += `Documents: ${d.docs.join(", ") || "none named"}\n`;
	if (d.updates.length > 0)
		s += `Updates disclosure${d.updates.length > 1 ? "s" : ""} ` +
		    `${d.updates.join(", ")}\n`;
	if (d.licensing !== null)
		s += `Licensing: ${d.licensing}\n`;
	if (d.pending === true)
		s += "Patent pending.\n";
	s += indented("Patents", d.patents);
	s += indented("Licensing terms", d.licensingComments);
	s += indented("Notes", d.notes);
	return s;
}

const api = (kind: string, names: string[]) =>
    `${DT}/api/v1/ipr/${kind}/?docs__name__in=` +
    `${names.map(encodeURIComponent).join(",")}&state=posted` +
    "&format=json&limit=200";

/* ietf_ipr */
export async function ipr(ctx: Ctx, a: Args): Promise<string> {
	const d = parseDoc(a.name);
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	const name = d.kind === "rfc" ? `rfc${d.number}` : d.name;
	/* Disclosures are made against a document, not a revision. */
	const label = d.kind === "rfc" ? docLabel(d) : d.name;
	const info = await docInfo(ctx.up, name);
	if (info === null)
		throw new InputError(`Datatracker has no document ${name}`);
	/* Every name the document has had, its own first. */
	const names = [name];
	for (const r of info.revisions)
		if (/^(?:draft-[a-z0-9-]+|rfc[0-9]+)$/.test(r.name) &&
		    !names.includes(r.name))
			names.push(r.name);
	if (names.length > 40)
		names.length = 40;
	const get = async (k: string) =>
	    objects(await ctx.up.json(api(k, names), TTL.live));
	const base = await get("iprdisclosurebase");
	/* The details live in the subtypes; ask only when there is any. */
	const holder = base.length === 0 ? [] : await get("holderiprdisclosure");
	const third = base.length === 0 ? [] :
	    await get("thirdpartyiprdisclosure");
	const list = disclosures(base, holder, third);
	const out: string[] = [];
	out.push(`https://datatracker.ietf.org/ipr/search/?submit=draft&` +
	    `id=${encodeURIComponent(name)}\n`);
	out.push(`Looked for under ${names.join(", ")}.\n`);
	out.push(list.length === 0 ? `No IPR disclosures have been posted ` +
	    `against ${label} under any of those names. Blanket ` +
	    "disclosures, which name no document, are not counted.\n" :
	    `${list.length} posted, newest first.\n`);
	for (const x of list)
		out.push(showDisclosure(x));
	return framed(`IPR disclosures for ${label}`,
	    page(out.join("\n"), w.offset, w.length));
}
