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
 * The idnits3 engine: the IETF's own checker (@ietf-tools/idnits,
 * BSD-3-Clause), run here. This is the only file that imports it, so
 * that the tests can run without it (decision 0003).
 */

import { checkNits } from "@ietf-tools/idnits";
import pkg from "@ietf-tools/idnits/package.json" with { type: "json" };
import type { Engine, Finding } from "./nits.ts";

const SEVERITY: { [cls: string]: Finding["severity"] } = {
	ValidationError: "error",
	ValidationWarning: "warning",
	ValidationComment: "comment",
};

export const idnits3: Engine = {
	version: (pkg as { version: string }).version,
	async run(doc, filename, o) {
		const found = await checkNits(doc, filename, {
			mode: o.mode,
			offline: o.offline,
			remoteTimeout: o.timeoutS,
			year: o.year,
		}) as unknown[];
		return found.map(toFinding);
	},
};

export function toFinding(f: unknown): Finding {
	const e = f as { constructor?: { name?: string }; name?: unknown;
	    message?: unknown; label?: unknown; path?: unknown;
	    lines?: unknown; refUrl?: unknown };
	const where: string[] = [];
	if (typeof e.label === "string")
		where.push(e.label);
	else if (typeof e.path === "string")
		where.push(e.path);
	if (Array.isArray(e.lines) && e.lines.length > 0) {
		const ls = e.lines.map((l) => (l as { line?: unknown }).line)
		    .filter((l) => typeof l === "number");
		if (ls.length > 0)
			where.push(`line ${ls.slice(0, 5).join(", ")}` +
			    (ls.length > 5 ? ", …" : ""));
	}
	return {
		severity: SEVERITY[e.constructor?.name ?? ""] ?? "comment",
		code: typeof e.name === "string" ? e.name : "UNKNOWN",
		message: typeof e.message === "string" ? e.message : "",
		where: where.join(", "),
		ref: typeof e.refUrl === "string" ? e.refUrl : "",
	};
}
