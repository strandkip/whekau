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

import assert from "node:assert/strict";
import { test } from "node:test";
import { InputError } from "../src/names.ts";
import { checkWindow, framed, htmlText, page, section,
    unpaginate } from "../src/text.ts";
import { BODY_00, draft } from "./world.ts";

test("a page ends on a line where it can", () => {
	const text = "aaaa\nbbbb\ncccc\n";
	const p = page(text, 0, 10);
	assert.equal(p.text, "aaaa\nbbbb\n");
	assert.equal(p.end, 10);
	assert.deepEqual(page(text, 100, 10),
	    { text: "", offset: 15, end: 15, total: 15 });
});

test("framed says where the next part starts", () => {
	const s = framed("x", page("0123456789".repeat(10), 0, 30));
	assert.match(s, /^x, characters 0 to 30 of 100\n/);
	assert.match(s, /\[70 characters more: ask again with offset 30\]\n$/);
	assert.equal(framed("y", page("abc", 0, 10)), "y, 3 characters\n\nabc");
});

test("windows are checked", () => {
	assert.deepEqual(checkWindow(undefined, undefined, 100, 500),
	    { offset: 0, length: 100 });
	for (const [o, l] of [[-1, 1], [1.5, 1], ["1", 1], [0, 0], [0, 501]])
		assert.throws(() => checkWindow(o, l, 100, 500), InputError);
});

test("unpaginate joins pages", () => {
	const t = draft("00", BODY_00);
	assert.match(t, /\[Page 2\]/);
	assert.match(t, /\f/);
	const u = unpaginate(t);
	assert.doesNotMatch(u, /\[Page/);
	assert.doesNotMatch(u, /\f/);
	assert.doesNotMatch(u, /Internet-Draft  +Testing/);
	/* Every line of the body is still there, in order. */
	let at = 0;
	for (const l of BODY_00) {
		if (l === "")
			continue;
		const i = u.indexOf(l, at);
		assert.ok(i >= at, `missing or out of order: ${l}`);
		at = i + l.length;
	}
});

test("unpaginate leaves unpaginated text alone", () => {
	const s = "Title\n\n   Some text.\n\n1.  Intro\n\n   More.\n";
	assert.equal(unpaginate(s), s);
});

test("sections by number, to the next at the same depth", () => {
	const t = draft("00", BODY_00);
	assert.equal(section(t, "2"), [
		"2.  Protocol", "",
		"   The protocol has one message.  It MUST be sent once.", "",
		"2.1.  The Message", "",
		"   The message is a single line of text.", ""].join("\n")
	    .replace(/\n+$/, "\n"));
	assert.match(section(t, "1.1."), /^1\.1\.  Terminology\n/);
	assert.doesNotMatch(section(t, "1"), /Protocol/);
	assert.match(section(t, "1"), /Terminology/);
	assert.match(section(t, "Appendix A"), /hello/);
	assert.match(section(t, "a"), /hello/);
	assert.throws(() => section(t, "9"), /no section 9/);
	assert.throws(() => section(t, "1;rm"), InputError);
});

test("htmlText", () => {
	assert.equal(htmlText("<b>a &amp; b</b> &lt;c&gt; &#39;d&#039;"),
	    "a & b <c> 'd'");
});
