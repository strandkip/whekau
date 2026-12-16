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
 * ietf_nits: idnits on a draft, by name or as text passed in.
 *
 * The checker itself is passed in as an Engine, so that this file and
 * the tests never load idnits3: index.ts gives the real one, from
 * idnits3.ts, and the tests a stand-in. idnits 2, the older shell
 * script, is reached through author-tools, for anyone who wants its
 * opinion too.
 */

import { InputError, docLabel, parseDoc } from "./names.ts";
import { latestRev } from "./datatracker.ts";
import { type Args, type Ctx, fetchText, textUrl } from "./tools.ts";
import { MAX_DOCUMENT } from "./limits.ts";
import { TTL, UpstreamError } from "./upstream.ts";

export const MODES = ["normal", "submission", "forgive-checklist"] as const;
export type Mode = typeof MODES[number];

export interface Finding {
	severity: "error" | "warning" | "comment";
	code: string;
	message: string;
	where: string;
	ref: string;
}

export interface EngineOptions {
	mode: Mode;
	offline: boolean;
	timeoutS: number;
	year?: number;
}

export interface Engine {
	version: string;
	run(doc: Uint8Array, filename: string, o: EngineOptions):
	    Promise<Finding[]>;
}

export async function nits(ctx: Ctx, a: Args, engine: Engine | null):
    Promise<string> {
	const which = a.engine ?? "idnits3";
	if (which !== "idnits3" && which !== "idnits2")
		throw new InputError("engine must be idnits3 or idnits2");
	const mode = a.mode ?? "normal";
	if (typeof mode !== "string" || !(MODES as readonly string[]).includes(mode))
		throw new InputError(`mode must be one of ${MODES.join(", ")}`);
	if (a.offline !== undefined && typeof a.offline !== "boolean")
		throw new InputError("offline must be true or false");
	const offline = a.offline === true;
	let year: number | undefined;
	if (a.year !== undefined) {
		if (typeof a.year !== "number" || !Number.isInteger(a.year) ||
		    a.year < 1990 || a.year > 2200)
			throw new InputError("year must be a four-digit year");
		year = a.year;
	}

	if (which === "idnits2")
		return idnits2(ctx, a, mode as Mode, year);

	let bytes: Uint8Array;
	let filename: string;
	if (a.document !== undefined) {
		if (a.name !== undefined || a.rev !== undefined)
			throw new InputError("give name or document, not both");
		if (typeof a.document !== "string")
			throw new InputError("document must be text, XML or plain");
		bytes = new TextEncoder().encode(a.document);
		if (bytes.length > MAX_DOCUMENT)
			throw new InputError("document must be at most " +
			    `${MAX_DOCUMENT / 1024} KB`);
		const isXml = /^\s*(<\?xml|<rfc\b|<!DOCTYPE)/.test(a.document);
		filename = typeof a.filename === "string" &&
		    /^draft-[a-z0-9-]+\.(xml|txt)$/.test(a.filename) ? a.filename :
		    `draft-unnamed-00.${isXml ? "xml" : "txt"}`;
		if (a.filename !== undefined && filename !== a.filename)
			throw new InputError("filename must look like " +
			    "draft-name-NN.xml or draft-name-NN.txt");
	} else {
		const d = parseDoc(a.name, a.rev);
		if (d.kind === "rfc")
			throw new InputError("idnits checks drafts, not RFCs");
		const rev = d.rev ?? await latestRev(ctx.up, d.name);
		const pinned = { ...d, rev };
		let fmt: "xml" | "text" = "xml";
		let text: string;
		try {
			text = await fetchText(ctx, pinned, "xml");
		} catch (e) {
			if (!(e instanceof InputError))
				throw e;
			fmt = "text";
			text = await fetchText(ctx, pinned, "text");
		}
		bytes = new TextEncoder().encode(text);
		filename = `${docLabel(pinned)}.${fmt === "xml" ? "xml" : "txt"}`;
	}
	if (engine === null)
		throw new UpstreamError("idnits3 is not available here");
	/* idnits3's lookups are its own fetches; take their share now. */
	if (!offline)
		await ctx.up.reserve(ctx.limits.nitsLookups);
	const found = await engine.run(bytes, filename, { mode: mode as Mode,
	    offline, timeoutS: Math.ceil(ctx.limits.timeoutMs / 1000), year });
	return report(found, filename, engine.version, mode as Mode, offline);
}

export function report(found: Finding[], filename: string, version: string,
    mode: Mode, offline: boolean): string {
	const count = (s: Finding["severity"]) =>
	    found.filter((f) => f.severity === s).length;
	const out: string[] = [];
	const n = (s: Finding["severity"]) => {
		const c = count(s);
		return `${c} ${s}${c === 1 ? "" : "s"}`;
	};
	out.push(`idnits ${version} on ${filename}, mode ${mode}` +
	    (offline ? ", offline" : "") + `: ${n("error")}, ` +
	    `${n("warning")}, ${n("comment")}`);
	const order = { error: 0, warning: 1, comment: 2 };
	const sorted = [...found].sort((x, y) =>
	    order[x.severity] - order[y.severity]);
	for (const f of sorted) {
		out.push("", `${f.severity}  ${f.code}` +
		    (f.where !== "" ? `  ${f.where}` : ""));
		if (f.message !== "" && f.message !== f.code)
			out.push(`  ${f.message.replace(/\s+/g, " ").trim()}`);
		if (f.ref !== "")
			out.push(`  ${f.ref}`);
	}
	return out.join("\n") + "\n";
}

async function idnits2(ctx: Ctx, a: Args, mode: Mode,
    year: number | undefined): Promise<string> {
	if (a.document !== undefined)
		throw new InputError("idnits2 works on drafts in the archive, " +
		    "by name; for a document passed in, use idnits3");
	const d = parseDoc(a.name, a.rev);
	if (d.kind === "rfc")
		throw new InputError("idnits checks drafts, not RFCs");
	const rev = d.rev ?? await latestRev(ctx.up, d.name);
	const q = new URLSearchParams({ url: textUrl({ ...d, rev }, "text") });
	if (mode === "submission")
		q.set("submitcheck", "1");
	if (year !== undefined)
		q.set("year", String(year));
	q.set("verbose", "1");
	const r = await ctx.up.get(`https://author-tools.ietf.org/api/idnits?` +
	    q.toString(), TTL.live, "text/plain");
	if (r.status !== 200)
		throw new UpstreamError(`author-tools answered HTTP ${r.status}`);
	return `idnits 2 from author-tools.ietf.org on ` +
	    `${docLabel({ ...d, rev })}\n\n${r.body}`;
}
