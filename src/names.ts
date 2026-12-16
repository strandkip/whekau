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
 * Checking what clients name: drafts, RFCs, revisions, groups and
 * reference anchors. Nothing a client sends reaches a URL without
 * passing through here, so these patterns are also what keeps a name
 * from carrying a path, a query or a host.
 */

export class InputError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InputError";
	}
}

export type DocName =
	| { kind: "draft"; name: string; rev?: string }
	| { kind: "rfc"; number: number };

/* Datatracker's own pattern for draft names, less the length limit. */
const DRAFT = /^draft-[a-z0-9]+(?:-[a-z0-9]+)+$/;
const REV = /^[0-9]{2}$/;

/*
 * A draft, with or without its revision ("draft-ietf-x-y",
 * "draft-ietf-x-y-07", or "draft-ietf-x-y" with rev "07"), or an RFC
 * ("rfc9110", "RFC 9110", "RFC9110").
 */
export function parseDoc(input: unknown, rev?: unknown): DocName {
	if (typeof input !== "string" || input.length === 0)
		throw new InputError("name must be a draft name or an RFC");
	const s = input.trim().toLowerCase().replace(/\.(txt|xml|html)$/, "");
	const rfc = /^rfc\s*0*([1-9][0-9]{0,4})$/.exec(s);
	if (rfc !== null) {
		if (rev !== undefined)
			throw new InputError("an RFC has no revisions");
		return { kind: "rfc", number: Number(rfc[1]) };
	}
	if (s.length > 100 || !DRAFT.test(s))
		throw new InputError(`${JSON.stringify(input.slice(0, 120))} is ` +
		    "not a draft name (draft-…) or an RFC (rfcNNNN)");
	let name = s;
	let r: string | undefined;
	const tail = /-([0-9]{2})$/.exec(s);
	if (tail !== null) {
		name = s.slice(0, -3);
		r = tail[1];
	}
	if (rev !== undefined) {
		const given = checkRev(rev);
		if (r !== undefined && r !== given)
			throw new InputError(`the name says revision ${r} but rev ` +
			    `says ${given}`);
		r = given;
	}
	return r === undefined ? { kind: "draft", name } :
	    { kind: "draft", name, rev: r };
}

export function checkRev(rev: unknown): string {
	const s = typeof rev === "number" && Number.isInteger(rev) &&
	    rev >= 0 && rev < 100 ? String(rev).padStart(2, "0") : rev;
	if (typeof s !== "string" || !REV.test(s))
		throw new InputError("rev must be two digits, such as 07");
	return s;
}

export function docLabel(d: DocName): string {
	if (d.kind === "rfc")
		return `RFC ${d.number}`;
	return d.rev === undefined ? d.name : `${d.name}-${d.rev}`;
}

/* Group acronyms, as Datatracker has them: wg, rg, area and so on. */
export function checkAcronym(input: unknown): string {
	if (typeof input !== "string")
		throw new InputError("acronym must be a string, such as regext");
	const s = input.trim().toLowerCase();
	if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(s))
		throw new InputError(`${JSON.stringify(input.slice(0, 60))} is ` +
		    "not a group acronym");
	return s;
}

/*
 * Reference anchors as kramdown-rfc takes them, and where kramdown-rfc
 * fetches each from (lib/kramdown-rfc2629.rb, XML_RESOURCE_ORG_MAP, in
 * kramdown-rfc 1.7): RFCs and BCP and STD numbers zero-padded to four
 * digits, Internet-Drafts from Datatracker's own bibxml3, the rest
 * from bib.ietf.org's numbered libraries. kramdown-rfc builds DOI
 * references itself from the DOI's metadata; here they come from
 * bibxml7, which serves the same.
 */
const BIB = "https://bib.ietf.org/public/rfc";
const LIBRARIES: { [prefix: string]: string } = {
	"W3C": "bibxml4",
	"3GPP": "bibxml5",
	"SDO-3GPP": "bibxml5",
	"ANSI": "bibxml2",
	"CCITT": "bibxml2",
	"FIPS": "bibxml2",
	"IEEE": "bibxml6",
	"ISO": "bibxml2",
	"ITU": "bibxml2",
	"NIST": "bibxml2",
	"OASIS": "bibxml2",
	"PKCS": "bibxml2",
	"DOI": "bibxml7",
	"IANA": "bibxml8",
};

export interface Anchor {
	/* As the document cites it, e.g. RFC9110 or I-D.ietf-x-y. */
	anchor: string;
	url: string;
	/* True if the reference cannot change: an RFC or a pinned draft. */
	fixed: boolean;
}

export function anchorUrl(input: unknown): Anchor {
	if (typeof input !== "string")
		throw new InputError("each anchor must be a string");
	const a = input.trim();
	const bad = () => new InputError(`${JSON.stringify(a.slice(0, 120))} ` +
	    "is not an anchor kramdown-rfc knows, such as RFC9110, BCP14, " +
	    "I-D.ietf-regext-foo or W3C.xslt");
	if (a.length === 0 || a.length > 200)
		throw bad();
	let m = /^RFC0*([1-9][0-9]{0,4})$/i.exec(a);
	if (m !== null) {
		const n = m[1].padStart(4, "0");
		return { anchor: a, url: `${BIB}/bibxml/reference.RFC.${n}.xml`,
		    fixed: true };
	}
	m = /^(BCP|STD)0*([1-9][0-9]{0,3})$/i.exec(a);
	if (m !== null) {
		const t = m[1].toUpperCase();
		const n = m[2].padStart(4, "0");
		return { anchor: a, url: `${BIB}/bibxml-rfcsubseries/` +
		    `reference.${t}.${n}.xml`, fixed: false };
	}
	m = /^I-D\.(?:draft-)?([a-z0-9]+(?:-[a-z0-9]+)+)$/i.exec(a);
	if (m !== null) {
		const name = m[1].toLowerCase();
		const pinned = /-[0-9]{2}$/.test(name);
		return { anchor: a, url: "https://datatracker.ietf.org/doc/" +
		    `bibxml3/draft-${name}.xml`, fixed: pinned };
	}
	m = /^(W3C|3GPP|SDO-3GPP|[A-Z]+)\.([A-Za-z0-9_.()\/+-]+)$/.exec(a);
	if (m !== null && Object.hasOwn(LIBRARIES, m[1])) {
		const rest = m[2];
		if (rest.includes("..") || rest.startsWith("/") ||
		    rest.endsWith("/"))
			throw bad();
		/* DOIs keep their slashes, as bib.ietf.org's paths have them. */
		const path = rest.split("/").map(encodeURIComponent).join("/");
		return { anchor: a, url: `${BIB}/${LIBRARIES[m[1]]}/` +
		    `reference.${m[1]}.${path}.xml`, fixed: false };
	}
	throw bad();
}
