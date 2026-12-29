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
 * Input made to be slow to read: each of these took time that grew with
 * the square of its length, and must take next to none.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { erratumRecords, showErratum } from "../src/errata.ts";
import { MAX_DOCUMENT } from "../src/limits.ts";
import { payloadText } from "../src/mail.ts";
import { htmlText, section, stripTags } from "../src/text.ts";
import { parseTld } from "../src/tld.ts";
import { bibxml, citedAnchors } from "../src/tools.ts";
import { World, ctx } from "./world.ts";

const N = 200000;

function quick<T>(f: () => T): T {
	const t = performance.now();
	try {
		return f();
	} finally {
		const ms = performance.now() - t;
		assert.ok(ms < 1000, `took ${Math.round(ms)} ms`);
	}
}

test("tags that never close", () => {
	quick(() => htmlText("<".repeat(N)));
	quick(() => payloadText("<".repeat(N)));
	quick(() => payloadText("<p ".repeat(N)));
	quick(() => payloadText("<pre>".repeat(N)));
	assert.equal(stripTags("a<b c>d<e>f<g"), "adf<g");
	assert.equal(payloadText("<p>one</p><PRE>two <b>2</b></Pre><pre>three"),
	    "one\n\ntwo 2\nthree");
});

test("long runs of blanks", () => {
	quick(() => payloadText("&#32;".repeat(N) + "x"));
	const gap = " ".repeat(N);
	quick(() => section(`1.  One\n${gap}x\n2.  Two\n`, "1"));
	quick(() => showErratum({ id: "1", rfc: "RFC1", status: "Verified",
	    type: "Technical", section: "1", original: `a${gap}b`,
	    corrected: "", notes: "", submitted: "", submitter: "",
	    verifier: "", updated: "" }));
	const rec = (id: string) => `{"errata_id":"${id}","doc-id":"RFC1",` +
	    `"notes":"a${gap}b"}`;
	assert.deepEqual(quick(() => erratumRecords(
	    `[${rec("1")} ,\n ${rec("2")}\n]`, 1)).map((e) => e.id), ["1", "2"]);
});

test("a TLD of dots", () => {
	assert.throws(() => quick(() => parseTld(".".repeat(N) + "x" +
	    ".".repeat(N) + "x")), /one label/);
	assert.equal(parseTld(" .nl. "), "nl");
});

test("a document that hints at references", async () => {
	quick(() => citedAnchors("reference.a.".repeat(N / 10)));
	quick(() => citedAnchors("---" + "\n".repeat(N)));
	assert.deepEqual(citedAnchors("---  \nnormative:\n  RFC9110:\n" +
	    "--- \n\ninformative:\n  RFC9111:\n"), ["RFC9110"]);
	assert.deepEqual(citedAnchors("---\ntitle: x\n---\nSee {{RFC9110}}.\n"),
	    ["RFC9110"]);
	assert.deepEqual(citedAnchors("---\nnormative:\n  RFC9110:\n"), []);
	await assert.rejects(bibxml(ctx(new World()),
	    { document: "x".repeat(MAX_DOCUMENT + 1) }), /larger than 1024 KB/);
});
