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
 * The requirements in a draft or RFC: each sentence that uses one of
 * BCP 14's key words in capitals, with the section it is in (decision
 * 0008). Key words only mean what BCP 14 says when the document says
 * so, which is reported too; lower-case "must" is ordinary English and
 * is left alone, as RFC 8174 has it.
 */

import { unpaginate } from "./text.ts";

/* Longest first, so that MUST NOT is not read as MUST. */
const KEYWORD = /\b(MUST NOT|SHALL NOT|SHOULD NOT|NOT RECOMMENDED|MUST|REQUIRED|SHALL|SHOULD|RECOMMENDED|MAY|OPTIONAL)\b/g;

export type Level = "must" | "should" | "may";

const LEVEL: { [k: string]: Level } = {
	"MUST": "must", "MUST NOT": "must", "REQUIRED": "must",
	"SHALL": "must", "SHALL NOT": "must",
	"SHOULD": "should", "SHOULD NOT": "should", "RECOMMENDED": "should",
	"NOT RECOMMENDED": "should",
	"MAY": "may", "OPTIONAL": "may",
};

export interface Requirement {
	section: string;
	keywords: string[];
	text: string;
}

export interface Requirements {
	bcp14: boolean;
	items: Requirement[];
}

/* A heading: a number or appendix letter in column 0, as xml2rfc writes. */
const HEADING = /^(?:Appendix )?([0-9]+(?:\.[0-9]+)*|[A-Z](?:\.[0-9]+)*)\.?\s+\S/;

/* The key words quoted, as in BCP 14's own boilerplate, mean no requirement. */
const QUOTED = /["“](?:MUST NOT|SHALL NOT|SHOULD NOT|NOT RECOMMENDED|MUST|REQUIRED|SHALL|SHOULD|RECOMMENDED|MAY|OPTIONAL)["”]/;

export function sentences(para: string): string[] {
	const out: string[] = [];
	let start = 0;
	/* A full stop, then space, then a capital, quote or bracket. */
	const end = /[.!?]["')\]]?\s+(?=["'(\[]?[A-Z0-9])/g;
	let m: RegExpExecArray | null;
	while ((m = end.exec(para)) !== null) {
		const before = para.slice(Math.max(0, m.index - 4), m.index + 1);
		/* "e.g." "i.e." "et al." "Sec." and the like do not end one. */
		if (/(?:\b[a-z]\.[a-z]|\be\.g|\bi\.e|\bal|\bvs|\bcf|\bSec|\bFig|\bRef|\betc)\.$/i.test(before) &&
		    !/etc\.$/.test(before))
			continue;
		out.push(para.slice(start, m.index + m[0].trimEnd().length));
		start = m.index + m[0].length;
	}
	if (start < para.length)
		out.push(para.slice(start));
	return out.map((x) => x.trim()).filter((x) => x !== "");
}

export function requirements(text: string, levels?: Level[]):
    Requirements {
	const plain = unpaginate(text);
	const bcp14 = /\bBCP\s*14\b|\bRFC\s?(?:2119|8174)\b/.test(plain);
	const lines = plain.split("\n");
	let section = "";
	let seenBody = false;
	const items: Requirement[] = [];
	let para: string[] = [];
	const flush = () => {
		if (para.length === 0)
			return;
		const p = para.join(" ").replace(/\s+/g, " ").trim();
		para = [];
		if (!seenBody)
			return;
		for (const s of sentences(p)) {
			if (QUOTED.test(s))
				continue;
			const kw = [...s.matchAll(KEYWORD)].map((x) => x[1]);
			if (kw.length === 0)
				continue;
			if (levels !== undefined &&
			    !kw.some((k) => levels.includes(LEVEL[k])))
				continue;
			items.push({ section, keywords: [...new Set(kw)], text: s });
		}
	};
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i];
		const h = HEADING.exec(l);
		/*
		 * A heading stands alone, with blank lines before and after
		 * it, as xml2rfc and the older RFCs write them; a row of a
		 * table or a wrapped line that starts with a number does not.
		 */
		if (h !== null && !l.startsWith(" ") &&
		    (i === 0 || lines[i - 1].trim() === "") &&
		    (i + 1 >= lines.length || lines[i + 1].trim() === "")) {
			flush();
			section = h[1];
			seenBody = true;
			continue;
		}
		if (l.trim() === "") {
			flush();
			continue;
		}
		para.push(l.trim());
	}
	flush();
	return { bcp14, items };
}
