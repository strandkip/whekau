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
 * ietf_errata: the errata reported against an RFC, from the RFC
 * Editor's errata.json (decision 0008).
 *
 * The file holds every erratum, some 12 MB of it, and there is no
 * smaller way to ask for one RFC's, so it is fetched at most once an
 * hour, kept at the edge, and searched as text: only the records that
 * name the RFC are parsed. A record's "doc-id" is a key in a flat
 * object, and a quote inside a JSON string is always escaped, so
 * `{"errata_id"` and `"doc-id": "RFCn"` can appear only where the
 * file means them.
 */

import { InputError, parseDoc } from "./names.ts";
import { type Args, type Ctx, oneOf } from "./tools.ts";
import { checkWindow, framed, page } from "./text.ts";
import { TTL, UpstreamError } from "./upstream.ts";

export const ERRATA_JSON = "https://www.rfc-editor.org/api/v1/errata.json";

export interface Erratum {
	id: string;
	rfc: string;
	status: string;
	type: string;
	section: string;
	original: string;
	corrected: string;
	notes: string;
	submitted: string;
	submitter: string;
	verifier: string;
	updated: string;
}

/* The statuses, as the file spells them, and the names we take. */
const STATUS: { [k: string]: string } = {
	verified: "Verified",
	reported: "Reported",
	held: "Held for Document Update",
	rejected: "Rejected",
};

const s = (v: unknown): string => typeof v === "string" ? v : "";

/* The records naming RFC n, in the order the file has them. */
export function erratumRecords(file: string, n: number): Erratum[] {
	/* Where every record begins, for finding the one around a key. */
	const starts: number[] = [];
	const start = /\{\s*"errata_id"\s*:/g;
	let m: RegExpExecArray | null;
	while ((m = start.exec(file)) !== null)
		starts.push(m.index);
	const out: Erratum[] = [];
	const key = new RegExp(`"doc-id"\\s*:\\s*"RFC0*${n}"`, "g");
	let last = -1;
	while ((m = key.exec(file)) !== null) {
		/* The last record start before the key. */
		let lo = 0;
		let hi = starts.length - 1;
		let i = -1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			if (starts[mid] < m.index) {
				i = mid;
				lo = mid + 1;
			} else
				hi = mid - 1;
		}
		if (i < 0 || i === last)
			continue;
		last = i;
		const end = i + 1 < starts.length ? starts[i + 1] :
		    file.lastIndexOf("]");
		/* Without the comma and blanks before the next record. */
		const chunk = file.slice(starts[i], end).trimEnd()
		    .replace(/,$/, "").trimEnd();
		let o: unknown;
		try {
			o = JSON.parse(chunk);
		} catch {
			throw new UpstreamError("the RFC Editor's errata file has " +
			    "changed shape: a record does not parse");
		}
		if (typeof o !== "object" || o === null || Array.isArray(o))
			continue;
		const r = o as { [k: string]: unknown };
		/* The key may have been in a string of the record before. */
		if (!new RegExp(`^RFC0*${n}$`).test(s(r["doc-id"])))
			continue;
		out.push({
			id: s(r.errata_id),
			rfc: s(r["doc-id"]),
			status: s(r.errata_status_code),
			type: s(r.errata_type_code),
			section: s(r.section).trim(),
			original: s(r.orig_text),
			corrected: s(r.correct_text),
			notes: s(r.notes),
			submitted: s(r.submit_date),
			submitter: s(r.submitter_name),
			verifier: s(r.verifier_name),
			updated: s(r.update_date),
		});
	}
	return out;
}

function block(label: string, text: string): string {
	const t = text.replace(/\r\n?/g, "\n").trimEnd();
	if (t.trim() === "")
		return "";
	return `${label}:\n${t.split("\n").map((l) => `  ${l}`.trimEnd()).join("\n")}\n`;
}

export function showErratum(e: Erratum): string {
	const where = e.section === "" || /^(?:gen|glob)/i.test(e.section) ?
	    "" : ` in section ${e.section}`;
	const by = e.submitter === "" ? "" : ` by ${e.submitter}`;
	const updated = e.updated.slice(0, 10);
	const decided = e.status === "Reported" || updated === "" ? "" :
	    `; ${e.status.toLowerCase()}${e.verifier === "" ? "" :
	    ` by ${e.verifier}`}, last changed ${updated}`;
	return `Erratum ${e.id} (${e.type}, ${e.status})${where}, reported ` +
	    `${e.submitted}${by}${decided}.\n` +
	    `https://www.rfc-editor.org/errata/eid${e.id}\n` +
	    block("Original text", e.original) +
	    block("Corrected text", e.corrected) +
	    block("Notes", e.notes);
}

/* ietf_errata */
export async function errata(ctx: Ctx, a: Args): Promise<string> {
	const d = parseDoc(typeof a.rfc === "string" && /^\s*[0-9]+\s*$/
	    .test(a.rfc) ? `rfc${a.rfc.trim()}` : typeof a.rfc === "number" ?
	    `rfc${a.rfc}` : a.rfc);
	if (d.kind !== "rfc")
		throw new InputError("errata are reported against RFCs; give " +
		    "rfc as a number such as 9110 or rfc9110");
	const status = oneOf(a.status, "status", ["open", "verified",
	    "reported", "held", "rejected", "all"] as const, "open");
	let sect: string | null = null;
	if (a.section !== undefined) {
		if (typeof a.section !== "string" ||
		    !/^(?:[0-9]+(?:\.[0-9]+)*|[A-Z](?:\.[0-9]+)*)$/i.test(
		    a.section.trim().replace(/\.$/, "")))
			throw new InputError("section must be a number such as " +
			    "4.2, or an appendix such as A.1");
		sect = a.section.trim().replace(/\.$/, "").toUpperCase();
	}
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	const r = await ctx.up.get(ERRATA_JSON, TTL.hourly, "application/json");
	if (r.status !== 200)
		throw new UpstreamError(`www.rfc-editor.org answered HTTP ` +
		    `${r.status} for its errata file`);
	if (!/^\s*\[/.test(r.body))
		throw new UpstreamError("the RFC Editor's errata file has " +
		    "changed shape: it is not a list");
	const all = erratumRecords(r.body, d.number);
	const keep = all.filter((e) => {
		if (status === "all")
			return true;
		if (status === "open")
			return e.status !== STATUS.rejected;
		return e.status === STATUS[status];
	}).filter((e) => {
		if (sect === null)
			return true;
		const x = e.section.toUpperCase().replace(/^(?:SECTION|APPENDIX)\s+/, "");
		return x === sect || x.startsWith(`${sect}.`);
	});
	const counts = new Map<string, number>();
	for (const e of all)
		counts.set(e.status, (counts.get(e.status) ?? 0) + 1);
	const summary = [...counts].map(([k, v]) => `${v} ${k.toLowerCase()}`)
	    .join(", ");
	const which = status === "open" ? "not rejected" :
	    status === "all" ? "of any status" : STATUS[status].toLowerCase();
	const out: string[] = [];
	out.push(`https://www.rfc-editor.org/errata/rfc${d.number}\n`);
	if (all.length === 0)
		out.push(`No errata have been reported against RFC ${d.number}.\n`);
	else
		out.push(`${all.length} reported in all: ${summary}. ` +
		    `Shown: ${keep.length}, ${which}` +
		    `${sect === null ? "" : `, in section ${sect}`}, oldest ` +
		    "first.\n");
	for (const e of keep)
		out.push(showErratum(e));
	return framed(`Errata for RFC ${d.number}`,
	    page(out.join("\n"), w.offset, w.length));
}
