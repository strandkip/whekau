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
import { DiffTooBig, MAX_EDITS, unified, wdiffText } from "../src/diff.ts";

test("unified diff, as diff -u writes it", () => {
	/* Both checked against GNU diff -u. */
	const a = "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n";
	const b = "a\nb\nc\nD\ne\nf\ng\nh\ni\nj\nk\n";
	assert.equal(unified(a, b, "old", "new"), [
		"--- old", "+++ new", "@@ -1,10 +1,11 @@", " a", " b", " c",
		"-d", "+D", " e", " f", " g", " h", " i", " j", "+k", ""].join("\n"));
	const c = "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nl\nm\nn\n";
	const d = "a\nb\nc\nD\ne\nf\ng\nh\ni\nj\nl\nm\nn\nk\n";
	assert.equal(unified(c, d, "old", "new"), [
		"--- old", "+++ new",
		"@@ -1,7 +1,7 @@", " a", " b", " c", "-d", "+D", " e", " f", " g",
		"@@ -11,3 +11,4 @@", " l", " m", " n", "+k", ""].join("\n"));
});

test("identical texts have no diff", () => {
	assert.equal(unified("a\nb\n", "a\nb\n", "x", "y"), "");
});

test("insertions and deletions at the ends", () => {
	assert.equal(unified("b\n", "a\nb\n", "x", "y", 0),
	    "--- x\n+++ y\n@@ -0,0 +1 @@\n+a\n");
	assert.equal(unified("a\nb\n", "a\n", "x", "y", 0),
	    "--- x\n+++ y\n@@ -2 +1,0 @@\n-b\n");
	assert.equal(unified("a\n", "a\nb\n", "x", "y", 0),
	    "--- x\n+++ y\n@@ -1,0 +2 @@\n+b\n");
	assert.equal(unified("", "a\n", "x", "y", 0),
	    "--- x\n+++ y\n@@ -0,0 +1 @@\n+a\n");
});

test("applying the diff gives the new text", () => {
	/* A small random check: reconstruct b from a and the hunks. */
	let seed = 1;
	const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) /
	    2147483648;
	for (let t = 0; t < 200; t++) {
		const a = Array.from({ length: Math.floor(rnd() * 30) },
		    () => "xyz"[Math.floor(rnd() * 3)]);
		const b = a.filter(() => rnd() > 0.2).flatMap((l) =>
		    rnd() > 0.8 ? [l, "q"] : [l]);
		const d = unified(a.join("\n"), b.join("\n"), "a", "b", 0);
		const out = [...a];
		let shift = 0;
		for (const h of d.split(/^@@ /m).slice(1)) {
			const m = /^-([0-9]+)(?:,([0-9]+))? \+[0-9]+(?:,[0-9]+)? @@\n/
			    .exec(h)!;
			const count = m[2] === undefined ? 1 : Number(m[2]);
			const start = (count === 0 ? Number(m[1]) :
			    Number(m[1]) - 1) + shift;
			const lines = h.slice(m[0].length).split("\n")
			    .filter((l) => l !== "");
			const add = lines.filter((l) => l[0] === "+")
			    .map((l) => l.slice(1));
			out.splice(start, count, ...add);
			shift += add.length - count;
		}
		assert.deepEqual(out.join("\n"), b.join("\n"), `case ${t}`);
	}
});

test("very different texts are refused, not ground through", () => {
	const a = Array.from({ length: MAX_EDITS + 10 }, (_, i) => `a${i}`);
	const b = Array.from({ length: MAX_EDITS + 10 }, (_, i) => `b${i}`);
	assert.throws(() => unified(a.join("\n"), b.join("\n"), "a", "b"),
	    DiffTooBig);
});

test("wdiff HTML becomes markers", () => {
	const html = "<html><body><pre>Expires: <strike><font color='red' " +
	    ">6 April</font></strike> <strong><font color='green' >9 May" +
	    "</font></strong> 2024 &amp; more</pre></body></html>";
	assert.equal(wdiffText(html),
	    "Expires: [-6 April-] {+9 May+} 2024 & more");
});
