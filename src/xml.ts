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
 * A small XML reader, enough for IANA's registry files: elements,
 * attributes, text, the five predefined entities and character
 * references, CDATA, comments, processing instructions and a DOCTYPE
 * without an internal subset. Workers have no DOMParser. Like
 * everything from the network, the input is hostile: the reader
 * throws only XmlError, and limits depth and element count.
 */

export class XmlError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "XmlError";
	}
}

export interface Element {
	name: string;
	attrs: { [k: string]: string };
	children: (Element | string)[];
}

const MAX_DEPTH = 64;
const MAX_ELEMENTS = 500000;

const NAME = /[A-Za-z_:][-A-Za-z0-9_:.]*/y;
const SPACE = /[ \t\r\n]*/y;
const ATTR = /([A-Za-z_:][-A-Za-z0-9_:.]*)[ \t\r\n]*=[ \t\r\n]*(?:"([^"<]*)"|'([^'<]*)')/y;

const ENTITIES: { [k: string]: string } = {
	lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'",
};

export function unescape(s: string): string {
	if (!s.includes("&"))
		return s;
	return s.replace(/&([^;&]{0,10});?/g, (all, e: string) => {
		if (!all.endsWith(";"))
			throw new XmlError("unterminated entity");
		if (Object.hasOwn(ENTITIES, e))
			return ENTITIES[e];
		const m = /^#(?:x([0-9A-Fa-f]{1,6})|([0-9]{1,7}))$/.exec(e);
		if (m !== null) {
			const n = m[1] !== undefined ? parseInt(m[1], 16) :
			    parseInt(m[2], 10);
			if (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff))
				return String.fromCodePoint(n);
		}
		throw new XmlError("unknown entity");
	});
}

/* Reads a whole document and returns its root element. */
export function parseXml(src: string): Element {
	let at = 0;
	let count = 0;
	const stack: Element[] = [];
	let root: Element | null = null;

	const skip = (open: string, close: string): void => {
		const end = src.indexOf(close, at + open.length);
		if (end < 0)
			throw new XmlError(`unterminated ${open}`);
		at = end + close.length;
	};
	const text = (t: string): void => {
		if (stack.length === 0) {
			if (t.trim() !== "")
				throw new XmlError("text outside the root element");
			return;
		}
		const kids = stack[stack.length - 1].children;
		if (typeof kids[kids.length - 1] === "string")
			kids[kids.length - 1] += t;
		else
			kids.push(t);
	};

	while (at < src.length) {
		const lt = src.indexOf("<", at);
		if (lt < 0) {
			text(unescape(src.slice(at)));
			break;
		}
		if (lt > at)
			text(unescape(src.slice(at, lt)));
		at = lt;
		if (src.startsWith("<!--", at)) {
			skip("<!--", "-->");
		} else if (src.startsWith("<![CDATA[", at)) {
			const end = src.indexOf("]]>", at + 9);
			if (end < 0)
				throw new XmlError("unterminated CDATA");
			text(src.slice(at + 9, end));
			at = end + 3;
		} else if (src.startsWith("<?", at)) {
			skip("<?", "?>");
		} else if (src.startsWith("<!DOCTYPE", at)) {
			const end = src.indexOf(">", at);
			if (end < 0 || src.slice(at, end).includes("["))
				throw new XmlError("unsupported DOCTYPE");
			at = end + 1;
		} else if (src.startsWith("</", at)) {
			NAME.lastIndex = at + 2;
			const m = NAME.exec(src);
			if (m === null)
				throw new XmlError("bad end tag");
			at = NAME.lastIndex;
			SPACE.lastIndex = at;
			SPACE.exec(src);
			at = SPACE.lastIndex;
			if (src[at] !== ">")
				throw new XmlError("bad end tag");
			at++;
			const open = stack.pop();
			if (open === undefined || open.name !== m[0])
				throw new XmlError("mismatched end tag");
		} else {
			NAME.lastIndex = at + 1;
			const m = NAME.exec(src);
			if (m === null)
				throw new XmlError("bad start tag");
			at = NAME.lastIndex;
			const el: Element = { name: m[0], attrs: {}, children: [] };
			for (;;) {
				SPACE.lastIndex = at;
				SPACE.exec(src);
				const spaced = SPACE.lastIndex > at;
				at = SPACE.lastIndex;
				if (src[at] === ">" || src.startsWith("/>", at))
					break;
				ATTR.lastIndex = at;
				const a = spaced ? ATTR.exec(src) : null;
				if (a === null)
					throw new XmlError("bad attribute");
				if (Object.hasOwn(el.attrs, a[1]))
					throw new XmlError("repeated attribute");
				el.attrs[a[1]] = unescape(a[2] ?? a[3]);
				at = ATTR.lastIndex;
			}
			if (++count > MAX_ELEMENTS)
				throw new XmlError("too many elements");
			if (stack.length === 0) {
				if (root !== null)
					throw new XmlError("more than one root element");
				root = el;
			} else {
				stack[stack.length - 1].children.push(el);
			}
			if (src[at] === ">") {
				at++;
				if (stack.length >= MAX_DEPTH)
					throw new XmlError("nested too deeply");
				stack.push(el);
			} else {
				at += 2;
			}
		}
	}
	if (stack.length > 0)
		throw new XmlError("unclosed element");
	if (root === null)
		throw new XmlError("no root element");
	return root;
}

/* The element's children with this name. */
export function kids(el: Element, name: string): Element[] {
	return el.children.filter((c): c is Element =>
	    typeof c !== "string" && c.name === name);
}

/* The first child with this name, or null. */
export function kid(el: Element, name: string): Element | null {
	return kids(el, name)[0] ?? null;
}
