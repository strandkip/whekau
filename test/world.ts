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
 * A fake IETF for the tests: a map from URL to answer, a fetch that
 * serves it and counts requests, a cache, and a hand-made draft in
 * three revisions. Everything here is made up for the tests, in the
 * shapes the real services use; none of it is the IETF's text.
 */

import { type Cache, Upstream } from "../src/upstream.ts";
import { DEFAULT_LIMITS, type Limits } from "../src/limits.ts";
import type { Ctx } from "../src/tools.ts";

export interface Answer {
	status?: number;
	body: string;
	type?: string;
	headers?: Record<string, string>;
}

export class World {
	readonly pages = new Map<string, Answer>();
	readonly asked: string[] = [];
	readonly agents: string[] = [];

	set(url: string, a: Answer | string): this {
		this.pages.set(url, typeof a === "string" ? { body: a } : a);
		return this;
	}

	json(url: string, v: unknown): this {
		return this.set(url, { body: JSON.stringify(v),
		    type: "application/json" });
	}

	fetch = async (url: string, init: RequestInit): Promise<Response> => {
		this.asked.push(url);
		const h = new Headers(init.headers);
		this.agents.push(h.get("user-agent") ?? "");
		const a = this.pages.get(url);
		if (a === undefined)
			return new Response("{\"detail\": \"Not found\"}",
			    { status: 404 });
		return new Response(a.body, { status: a.status ?? 200,
		    headers: { "content-type": a.type ?? "text/plain",
		    ...(a.headers ?? {}) } });
	};
}

export class MemCache implements Cache {
	readonly m = new Map<string, { status: number; body: string;
	    type: string; control: string }>();

	async match(k: string): Promise<Response | undefined> {
		const e = this.m.get(k);
		return e === undefined ? undefined : new Response(e.body,
		    { status: e.status, headers: { "content-type": e.type } });
	}

	async put(k: string, r: Response): Promise<void> {
		this.m.set(k, { status: r.status, body: await r.text(),
		    type: r.headers.get("content-type") ?? "",
		    control: r.headers.get("cache-control") ?? "" });
	}
}

export function ctx(w: World, limits: Partial<Limits> = {},
    cache?: Cache): Ctx {
	return {
		up: new Upstream({ fetch: w.fetch, version: "0.0.0-test",
		    timeoutMs: 1000, cache }),
		limits: { ...DEFAULT_LIMITS, ...limits },
	};
}

export const DT = "https://datatracker.ietf.org";
export const ARCHIVE = "https://www.ietf.org/archive/id";
export const NAME = "draft-example-whekau-test";

/* A paginated text draft, in the layout xml2rfc gives. */
export function draft(rev: string, body: string[]): string {
	const header = `Internet-Draft          Testing whēkau             ` +
	    "December 2026";
	const footer = (n: number) => `Example                   Expires ` +
	    `19 June 2027                   [Page ${n}]`;
	const front = [
		"",
		"",
		"",
		"Network Working Group                                      " +
		    "A. Example",
		"Internet-Draft                                          " +
		    "Example Org",
		"",
		"",
		"                             Testing whēkau",
		`                     ${NAME}-${rev}`,
		"",
	];
	const lines = [...front, ...body];
	const out: string[] = [];
	let n = 1;
	for (let i = 0; i < lines.length; i += 20) {
		if (i > 0)
			out.push("\f" + header, "");
		out.push(...lines.slice(i, i + 20), "", footer(n++));
	}
	return out.join("\n") + "\n";
}

export const BODY_00 = [
	"Abstract",
	"",
	"   This document exists to test a tool that reads documents.  It",
	"   says nothing of interest.",
	"",
	"1.  Introduction",
	"",
	"   The first paragraph of the introduction runs on for a while so",
	"   that it can cross a page break and still read as one paragraph",
	"   once the page furniture is taken out of it.",
	"",
	"1.1.  Terminology",
	"",
	"   The key words in this document mean what they say.",
	"",
	"2.  Protocol",
	"",
	"   The protocol has one message.  It MUST be sent once.",
	"",
	"2.1.  The Message",
	"",
	"   The message is a single line of text.",
	"",
	"3.  Security Considerations",
	"",
	"   None that this test knows of.",
	"",
	"Appendix A.  Examples",
	"",
	"   An example message: hello.",
];

export const BODY_01 = BODY_00.map((l) => l ===
    "   The protocol has one message.  It MUST be sent once." ?
    "   The protocol has two messages.  Each MUST be sent once." : l);

export function docJson(rev = "01", extra: object = {}) {
	return {
		name: NAME, rev, pages: 3, time: "2026-12-10 10:00:00",
		group: { name: "Testing Things", type: "WG", acronym: "testing" },
		expires: "2027-06-19 10:00:00",
		title: "Testing whēkau",
		abstract: "A test.",
		state: "Active",
		intended_std_level: "Proposed Standard",
		std_level: null,
		authors: [{ name: "A. Example", email: "a@example.com",
		    affiliation: "Example Org" }],
		shepherd: null,
		ad: null,
		rev_history: [
			{ name: "draft-person-whekau-test", rev: "00",
			    published: "2026-01-02T03:04:05+00:00",
			    url: "/doc/draft-person-whekau-test/00/" },
			{ name: NAME, rev: "00",
			    published: "2026-11-01T00:00:00+00:00",
			    url: `/doc/${NAME}/00/` },
			{ name: NAME, rev: "01",
			    published: "2026-12-10T10:00:00+00:00",
			    url: `/doc/${NAME}/01/` },
		],
		iesg_state: "I-D Exists",
		rfceditor_state: null,
		iana_review_state: null,
		iana_action_state: null,
		consensus: null,
		stream: "IETF",
		...extra,
	};
}

/* The world with the test draft in it, revisions 00 and 01. */
export function draftWorld(): World {
	const w = new World();
	w.json(`${DT}/doc/${NAME}/doc.json`, docJson());
	w.set(`${ARCHIVE}/${NAME}-00.txt`, draft("00", BODY_00));
	w.set(`${ARCHIVE}/${NAME}-01.txt`, draft("01", BODY_01));
	return w;
}

export function call(name: string, args: object) {
	return { jsonrpc: "2.0", id: 1, method: "tools/call",
	    params: { name, arguments: args } };
}
