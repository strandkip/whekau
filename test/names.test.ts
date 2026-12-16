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
import { InputError, anchorUrl, checkAcronym, checkRev, docLabel,
    parseDoc } from "../src/names.ts";

test("drafts, with and without revisions", () => {
	assert.deepEqual(parseDoc("draft-ietf-regext-foo"),
	    { kind: "draft", name: "draft-ietf-regext-foo" });
	assert.deepEqual(parseDoc("draft-ietf-regext-foo-07"),
	    { kind: "draft", name: "draft-ietf-regext-foo", rev: "07" });
	assert.deepEqual(parseDoc("Draft-IETF-Regext-Foo-07.txt"),
	    { kind: "draft", name: "draft-ietf-regext-foo", rev: "07" });
	assert.deepEqual(parseDoc("draft-ietf-regext-foo", "07"),
	    { kind: "draft", name: "draft-ietf-regext-foo", rev: "07" });
	assert.deepEqual(parseDoc("draft-ietf-regext-foo", 7),
	    { kind: "draft", name: "draft-ietf-regext-foo", rev: "07" });
	assert.deepEqual(parseDoc("draft-ietf-6man-foo"),
	    { kind: "draft", name: "draft-ietf-6man-foo" });
	assert.throws(() => parseDoc("draft-ietf-regext-foo-07", "08"),
	    /says revision 07/);
});

test("RFCs", () => {
	for (const s of ["rfc9110", "RFC 9110", "RFC9110", "rfc09110",
	    "rfc9110.txt"])
		assert.deepEqual(parseDoc(s), { kind: "rfc", number: 9110 });
	assert.throws(() => parseDoc("rfc9110", "01"), /no revisions/);
	assert.equal(docLabel(parseDoc("rfc1")), "RFC 1");
});

test("names that could carry anything else are refused", () => {
	for (const s of ["", "draft-", "draft-x", "draft-a/../../etc",
	    "draft-a-b?x=1", "draft-a-b#", "draft-a-b c", "https://x/y",
	    "draft-a-b%2f", "rfc0", "rfc123456", "draft-ä-b",
	    "x".repeat(200), "draft-" + "a-".repeat(60) + "b"])
		assert.throws(() => parseDoc(s), InputError, s);
	assert.throws(() => parseDoc(42), InputError);
	for (const r of ["7", "007", "a1", "-1", 100, 1.5, "07/"])
		assert.throws(() => checkRev(r), InputError, String(r));
});

test("group acronyms", () => {
	assert.equal(checkAcronym("REGEXT"), "regext");
	assert.equal(checkAcronym("6man"), "6man");
	for (const s of ["", "-x", "a/b", "a b", "a&b", "x".repeat(41)])
		assert.throws(() => checkAcronym(s), InputError, s);
});

test("anchors go where kramdown-rfc sends them", () => {
	const B = "https://bib.ietf.org/public/rfc";
	assert.deepEqual(anchorUrl("RFC2119"), { anchor: "RFC2119",
	    url: `${B}/bibxml/reference.RFC.2119.xml`, fixed: true });
	assert.equal(anchorUrl("RFC791").url,
	    `${B}/bibxml/reference.RFC.0791.xml`);
	assert.equal(anchorUrl("BCP14").url,
	    `${B}/bibxml-rfcsubseries/reference.BCP.0014.xml`);
	assert.equal(anchorUrl("STD69").url,
	    `${B}/bibxml-rfcsubseries/reference.STD.0069.xml`);
	assert.deepEqual(anchorUrl("I-D.ietf-regext-foo"), {
	    anchor: "I-D.ietf-regext-foo", fixed: false,
	    url: "https://datatracker.ietf.org/doc/bibxml3/" +
	    "draft-ietf-regext-foo.xml" });
	assert.deepEqual(anchorUrl("I-D.draft-ietf-regext-foo-03"), {
	    anchor: "I-D.draft-ietf-regext-foo-03", fixed: true,
	    url: "https://datatracker.ietf.org/doc/bibxml3/" +
	    "draft-ietf-regext-foo-03.xml" });
	assert.equal(anchorUrl("W3C.xslt").url,
	    `${B}/bibxml4/reference.W3C.xslt.xml`);
	assert.equal(anchorUrl("IANA.dns-parameters").url,
	    `${B}/bibxml8/reference.IANA.dns-parameters.xml`);
	assert.equal(anchorUrl("DOI.10.1145/3278532.3278567").url,
	    `${B}/bibxml7/reference.DOI.10.1145/3278532.3278567.xml`);
	assert.equal(anchorUrl("3GPP.TS.23.501").url,
	    `${B}/bibxml5/reference.3GPP.TS.23.501.xml`);
});

test("anchors that are not anchors are refused", () => {
	for (const s of ["", "RFC", "RFC0", "FOO.bar", "W3C.", "DOI.../x",
	    "DOI./etc/passwd", "DOI.x/", "W3C.a?b", "W3C.a#b", "W3C.a b",
	    "I-D.", "I-D.x", "rfc2119/../x", "IEEE.%2e%2e"])
		assert.throws(() => anchorUrl(s), InputError, s);
	assert.throws(() => anchorUrl(7), InputError);
});
