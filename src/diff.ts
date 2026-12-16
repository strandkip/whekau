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
 * A unified diff of two texts, by line, with Myers' algorithm ("An
 * O(ND) Difference Algorithm and Its Variations", 1986), and the
 * conversion of author-tools' wdiff HTML to text.
 */

import { htmlText } from "./text.ts";

type Op = { kind: " " | "-" | "+"; line: string; a: number; b: number };

/*
 * Past this many differing lines, give up rather than burn CPU and
 * memory: the saved frontiers grow as the square of it (about 36 MB
 * at the limit). The abdiff and wdiff styles have no such limit.
 */
export const MAX_EDITS = 3000;

export class DiffTooBig extends Error {
	constructor() {
		super("the two texts differ in more than " +
		    `${MAX_EDITS.toLocaleString("en-GB")} lines; try style ` +
		    "abdiff");
		this.name = "DiffTooBig";
	}
}

function script(a: string[], b: string[]): Op[] {
	const n = a.length;
	const m = b.length;
	const max = Math.min(n + m, MAX_EDITS);
	const off = max + 1;
	const v = new Int32Array(2 * max + 3);
	/* trace[d] holds v[-d .. d] as it was before step d. */
	const trace: Int32Array[] = [];
	let found = -1;
	for (let d = 0; d <= max && found < 0; d++) {
		trace.push(v.slice(off - d, off + d + 1));
		for (let k = -d; k <= d; k += 2) {
			let x = k === -d || (k !== d && v[off + k - 1] <
			    v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
			let y = x - k;
			while (x < n && y < m && a[x] === b[y]) {
				x++;
				y++;
			}
			v[off + k] = x;
			if (x >= n && y >= m) {
				found = d;
				break;
			}
		}
	}
	if (found < 0)
		throw new DiffTooBig();
	/* Walk back through the saved frontiers. */
	const ops: Op[] = [];
	let x = n;
	let y = m;
	for (let d = found; d > 0; d--) {
		const pv = trace[d];
		const at = (kk: number) => pv[kk + d];
		const k = x - y;
		const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
		const pk = down ? k + 1 : k - 1;
		const px = at(pk);
		const py = px - pk;
		while (x > px && y > py) {
			x--;
			y--;
			ops.push({ kind: " ", line: a[x], a: x, b: y });
		}
		if (down) {
			y--;
			ops.push({ kind: "+", line: b[y], a: x, b: y });
		} else {
			x--;
			ops.push({ kind: "-", line: a[x], a: x, b: y });
		}
	}
	while (x > 0 && y > 0) {
		x--;
		y--;
		ops.push({ kind: " ", line: a[x], a: x, b: y });
	}
	return ops.reverse();
}

function range(start: number, count: number): string {
	/* As diff -u: a hunk with no lines on a side names the line before. */
	const s = count === 0 ? start : start + 1;
	return count === 1 ? `${s}` : `${s},${count}`;
}

/* Lines as diff sees them: a final newline ends a line, starts none. */
function lines(s: string): string[] {
	if (s === "")
		return [];
	return (s.endsWith("\n") ? s.slice(0, -1) : s).split("\n");
}

export function unified(a: string, b: string, nameA: string,
    nameB: string, context = 3): string {
	const al = lines(a);
	const bl = lines(b);
	const ops = script(al, bl);
	const changed = ops.map((o, i) => o.kind !== " " ? i : -1)
	    .filter((i) => i >= 0);
	if (changed.length === 0)
		return "";
	const out = [`--- ${nameA}`, `+++ ${nameB}`];
	let i = 0;
	while (i < changed.length) {
		const first = Math.max(0, changed[i] - context);
		let last = changed[i];
		while (i + 1 < changed.length &&
		    changed[i + 1] - last <= 2 * context + 1) {
			i++;
			last = changed[i];
		}
		last = Math.min(ops.length - 1, last + context);
		const h = ops.slice(first, last + 1);
		const ac = h.filter((o) => o.kind !== "+").length;
		const bc = h.filter((o) => o.kind !== "-").length;
		out.push(`@@ -${range(h[0].a, ac)} +${range(h[0].b, bc)} @@`);
		for (const o of h)
			out.push(o.kind + o.line);
		i++;
	}
	return out.join("\n") + "\n";
}

/*
 * author-tools' wdiff output is a <pre> of the new text with deletions
 * as <strike><font color='red'> and insertions as <strong><font
 * color='green'>. This turns those into wdiff's own markers,
 * [-deleted-] and {+inserted+}, and the rest into plain text.
 */
export function wdiffText(html: string): string {
	const pre = /<pre[^>]*>([\s\S]*)<\/pre>/i.exec(html);
	let s = pre === null ? html : pre[1];
	s = s.replace(/<strike>\s*<font[^>]*>([\s\S]*?)<\/font>\s*<\/strike>/gi,
	    (_, t: string) => `[-${t}-]`);
	s = s.replace(/<strong>\s*<font[^>]*>([\s\S]*?)<\/font>\s*<\/strong>/gi,
	    (_, t: string) => `{+${t}+}`);
	return htmlText(s);
}
