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
 * Working with the text of drafts and RFCs: answering a piece at a
 * time, taking out the page breaks, finding a section.
 */

import { InputError } from "./names.ts";

export interface Page {
	text: string;
	offset: number;
	end: number;
	total: number;
}

export function checkWindow(offset: unknown, length: unknown,
    dflt: number, max: number): { offset: number; length: number } {
	const o = offset ?? 0;
	const l = length ?? dflt;
	if (typeof o !== "number" || !Number.isInteger(o) || o < 0)
		throw new InputError("offset must be a whole number, 0 or more");
	if (typeof l !== "number" || !Number.isInteger(l) || l < 1 || l > max)
		throw new InputError(`length must be a whole number from 1 to ${max}`);
	return { offset: o, length: l };
}

export function page(text: string, offset: number, length: number): Page {
	const total = text.length;
	const start = Math.min(offset, total);
	let end = Math.min(start + length, total);
	/* End on a line if one ends in the last tenth of the window. */
	if (end < total) {
		const nl = text.lastIndexOf("\n", end);
		if (nl > start + length * 0.9)
			end = nl + 1;
	}
	return { text: text.slice(start, end), offset: start, end, total };
}

const fmt = (n: number) => n.toLocaleString("en-GB");

/* A header line saying what this is and which part of it follows. */
export function framed(what: string, p: Page): string {
	if (p.offset === 0 && p.end === p.total)
		return `${what}, ${fmt(p.total)} characters\n\n${p.text}`;
	let s = `${what}, characters ${fmt(p.offset)} to ${fmt(p.end)} of ` +
	    `${fmt(p.total)}\n\n${p.text}`;
	if (!s.endsWith("\n"))
		s += "\n";
	if (p.end < p.total)
		s += `\n[${fmt(p.total - p.end)} characters more: ask again ` +
		    `with offset ${p.end}]\n`;
	return s;
}

/*
 * Takes out the page furniture of a paginated draft or RFC: the form
 * feeds, the footer before each ("Author   Expires …   [Page 3]") and
 * the header after each ("Internet-Draft   Title   December 2026"), and
 * the blank lines around them, so that text running across a page
 * break reads, and diffs, as one. Unpaginated text, as xml2rfc v3
 * makes for HTML-era drafts, passes through unchanged.
 */
export function unpaginate(text: string): string {
	const lines = text.replace(/\r\n/g, "\n").split("\n");
	const out: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i];
		if (/\[Page [0-9]+\]\s*$/.test(l)) {
			/* The footer; the form feed and header follow. */
			while (out.length > 0 && out[out.length - 1].trim() === "")
				out.pop();
			let j = i + 1;
			if (j < lines.length && lines[j].startsWith("\f"))
				j++;
			else if (j < lines.length && lines[j].trim() === "" &&
			    j + 1 < lines.length && lines[j + 1].startsWith("\f"))
				j += 2;
			/* The running header, unless the document ends here. */
			if (j < lines.length && /\S\s{2,}\S/.test(lines[j]) &&
			    !lines[j].startsWith(" "))
				j++;
			while (j < lines.length && lines[j].trim() === "")
				j++;
			/* Keep a paragraph break if the page ended on one. */
			if (out.length > 0 && j < lines.length &&
			    isParagraphStart(lines[j], out[out.length - 1]))
				out.push("");
			i = j - 1;
			continue;
		}
		if (l.startsWith("\f")) {
			const rest = l.slice(1);
			if (rest.trim() !== "")
				out.push(rest);
			continue;
		}
		out.push(l);
	}
	return out.join("\n");
}

function isParagraphStart(next: string, prev: string): boolean {
	/* A section heading, or the previous line closes a sentence. */
	return /^[0-9A-Z]/.test(next) || /[.:]\s*$/.test(prev);
}

/*
 * One section of a text draft or RFC, by number ("4.2"), or by
 * "Appendix A.1", up to the next heading at the same depth or above.
 * Headings are lines that start in column 0 with the number, a full
 * stop and two spaces, as xml2rfc writes them.
 */
export function section(text: string, which: unknown): string {
	if (typeof which !== "string" || !/^(?:[0-9]+(?:\.[0-9]+)*|(?:Appendix )?[A-Z](?:\.[0-9]+)*)\.?$/i.test(which.trim()))
		throw new InputError("section must be a number such as 4.2, " +
		    "or an appendix such as A.1");
	let want = which.trim().replace(/\.$/, "").replace(/^appendix /i, "");
	const isAppendix = /^[A-Za-z]/.test(want);
	if (isAppendix)
		want = want[0].toUpperCase() + want.slice(1);
	const depth = want.split(".").length;
	const lines = unpaginate(text).split("\n");
	const head = (l: string): string | null => {
		const m = /^(?:Appendix )?([0-9]+(?:\.[0-9]+)*|[A-Z](?:\.[0-9]+)*)\.?\s{1,}\S/.exec(l);
		return m === null ? null : m[1];
	};
	let start = -1;
	for (let i = 0; i < lines.length; i++) {
		if (head(lines[i]) === want) {
			/* The table of contents is indented; headings are not. */
			start = i;
			break;
		}
	}
	if (start < 0)
		throw new InputError(`no section ${which} in this document`);
	let end = lines.length;
	for (let i = start + 1; i < lines.length; i++) {
		const h = head(lines[i]);
		if (h === null)
			continue;
		if (h.split(".").length <= depth) {
			end = i;
			break;
		}
	}
	return lines.slice(start, end).join("\n").trimEnd() + "\n";
}

/*
 * Takes the tags out of HTML. What follows the last ">" holds none, and
 * is not looked at: a run of "<" there would be read again for each.
 */
export function stripTags(s: string, into = ""): string {
	const end = s.lastIndexOf(">") + 1;
	return s.slice(0, end).replace(/<[^>]*>/g, into) + s.slice(end);
}

/* Plain text from HTML: tags out, entities in, as little as that. */
export function htmlText(s: string): string {
	return stripTags(s).replace(/&lt;/g, "<")
	    .replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
	    .replace(/&#0*39;/g, "'").replace(/&nbsp;/g, " ")
	    .replace(/&amp;/g, "&");
}
