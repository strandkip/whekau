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
import { requirements, sentences } from "../src/requirements.ts";
import { doc } from "../src/tools.ts";
import { ARCHIVE, NAME, World, ctx, draft } from "./world.ts";

/* A made-up draft that uses the key words, across a page break. */
const BODY = [
	"Abstract",
	"",
	"   This document MUST NOT count: the abstract comes before any",
	"   numbered section.",
	"",
	"Table of Contents",
	"",
	"   1.  Introduction . . . . . . . . . . . . . . . . . . . . . . . 2",
	"   2.  Protocol . . . . . . . . . . . . . . . . . . . . . . . . . 2",
	"",
	"1.  Introduction",
	"",
	"1.1.  Requirements Language",
	"",
	"   The key words \"MUST\", \"MUST NOT\", \"REQUIRED\", \"SHALL\", \"SHALL",
	"   NOT\", \"SHOULD\", \"SHOULD NOT\", \"RECOMMENDED\", \"NOT RECOMMENDED\",",
	"   \"MAY\", and \"OPTIONAL\" in this document are to be interpreted as",
	"   described in BCP 14 [RFC2119] [RFC8174] when, and only when, they",
	"   appear in all capitals, as shown here.",
	"",
	"2.  Protocol",
	"",
	"   A client MUST send a greeting, e.g. \"hello\", first.  A server",
	"   SHOULD answer within one second; it MAY wait longer if it is busy.",
	"   The server must also be polite, which is no requirement.",
	"",
	"   Implementations SHOULD NOT send a greeting twice, and a second",
	"   greeting MUST NOT be answered.  Doing so is NOT RECOMMENDED.",
	"",
	"   A long paragraph follows so that it crosses the page break and",
	"   still reads as one paragraph once the furniture is out of it.",
	"   It runs on for some lines.  Then, at the very end, a gateway is",
	"   REQUIRED to log what it sees.",
	"",
	"Appendix A.  Extensions",
	"",
	"   An extension is OPTIONAL.",
];

test("sentences: split on full stops, not on e.g. or i.e.", () => {
	assert.deepEqual(sentences("One, e.g. this, i.e. that.  Two (see " +
	    "Section 3). Three? \"Four.\" Five"), ["One, e.g. this, i.e. " +
	    "that.", "Two (see Section 3).", "Three?", "\"Four.\"", "Five"]);
	assert.deepEqual(sentences("Version 1.3 is used. Next."),
	    ["Version 1.3 is used.", "Next."]);
	assert.deepEqual(sentences("As Smith et al. Show, see Fig. 2 and " +
	    "Sec. 4 etc. Then more."), ["As Smith et al. Show, see Fig. 2 " +
	    "and Sec. 4 etc.", "Then more."]);
});

test("requirements: sentences with key words, and their sections", () => {
	const r = requirements(draft("00", BODY));
	assert.equal(r.bcp14, true);
	assert.deepEqual(r.items.map((x) => [x.section, x.keywords.join(" "),
	    x.text]), [
		["2", "MUST", "A client MUST send a greeting, e.g. \"hello\", " +
		    "first."],
		["2", "SHOULD MAY", "A server SHOULD answer within one second; " +
		    "it MAY wait longer if it is busy."],
		["2", "SHOULD NOT MUST NOT", "Implementations SHOULD NOT send a " +
		    "greeting twice, and a second greeting MUST NOT be answered."],
		["2", "NOT RECOMMENDED", "Doing so is NOT RECOMMENDED."],
		["2", "REQUIRED", "Then, at the very end, a gateway is REQUIRED " +
		    "to log what it sees."],
		["A", "OPTIONAL", "An extension is OPTIONAL."],
	]);
	const must = requirements(draft("00", BODY), ["must"]);
	assert.deepEqual(must.items.map((x) => x.keywords.join(" ")),
	    ["MUST", "SHOULD NOT MUST NOT", "REQUIRED"]);
	const may = requirements(draft("00", BODY), ["may"]);
	assert.deepEqual(may.items.map((x) => x.section), ["2", "A"]);
	/* Without BCP 14 cited, the words are found but flagged. */
	const old = requirements("1.  Intro\n\n   It MUST work.\n");
	assert.equal(old.bcp14, false);
	assert.equal(old.items.length, 1);
	/* Any of the ways a document cites BCP 14 counts. */
	for (const cite of ["BCP14", "BCP 14", "[RFC2119]", "RFC 2119",
	    "[RFC8174]", "RFC 8174"])
		assert.equal(requirements(`1.  Intro\n\n   See ${cite}.\n`).bcp14,
		    true, cite);
	assert.equal(requirements("1.  Intro\n\n   See RFC 81745.\n").bcp14,
	    false);
	/* A table of contents in column 0, as older RFCs have, holds no
	 * requirements; the sections that follow are found as usual. */
	const toc = requirements("1.  INTRODUCTION ........ 1\n" +
	    "2.  PROTOCOL ............ 2\n\n1.  INTRODUCTION\n\n   Words.\n\n" +
	    "2.  PROTOCOL\n\n   It SHOULD work.\n");
	assert.deepEqual(toc.items.map((x) => [x.section, x.text]),
	    [["2", "It SHOULD work."]]);
	/* A line before the body that starts with a number in column 0,
	 * such as a row of a table, is not a heading, so the text before
	 * the first real heading is still left out. */
	const row = requirements("Abstract\n\n   A table:\n" +
	    "2026 MUST  year one\n2027 MAY   year two\n\n" +
	    "2028 was a year in which clients MUST\nwait.\n\n   Clients MUST " +
	    "NOT count here.\n\n1.  Intro\n\n   Servers MUST count.\n");
	assert.deepEqual(row.items.map((x) => [x.section, x.text]),
	    [["1", "Servers MUST count."]]);
});

test("ietf_doc: requirements, whole or for a section", async () => {
	const w = new World().set(`${ARCHIVE}/${NAME}-00.txt`,
	    draft("00", BODY));
	const out = await doc(ctx(w), { name: `${NAME}-00`,
	    requirements: "all" });
	assert.match(out, new RegExp(`^${NAME}-00 \\(text\\), requirements, `));
	assert.match(out, /It cites BCP 14, so its key words in capitals mean what BCP 14 says\. 6 sentences with key words, each with the section it is in\./);
	assert.match(out, /\n\[2\] MUST: A client MUST send a greeting/);
	assert.match(out, /\n\[A\] OPTIONAL: An extension is OPTIONAL\.\n/);
	assert.doesNotMatch(out, /\[Page|Abstract|interpreted/);
	const sec = await doc(ctx(w), { name: `${NAME}-00`, section: "A",
	    requirements: "must" });
	assert.match(sec, /, section A, MUST-level requirements, /);
	assert.match(sec, /0 sentences with key words at the MUST level/);
	await assert.rejects(doc(ctx(w), { name: `${NAME}-00`,
	    requirements: "must", format: "xml" }), /works on format text/);
	await assert.rejects(doc(ctx(w), { name: `${NAME}-00`,
	    requirements: "yes" }), /requirements must be one of/);
	await assert.rejects(doc(ctx(w), { name: `${NAME}-00`,
	    requirements: "all", unpaginate: true }), /leave out unpaginate/);
});
