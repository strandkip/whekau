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
 * ietf_mail's search, against a made-up IMAP server: a Wire that
 * answers each command from a script, as imap.ietf.org would.
 */

import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { ImapError, MAX_RESPONSE, Reader, type Wire, archiveId,
    decodeHeader, lastOfSet, parseHeaders, parseSearch, quote,
    searchCommand } from "../src/imap.ts";
import { mail } from "../src/mail.ts";
import { InputError } from "../src/names.ts";
import { Upstream, UpstreamError } from "../src/upstream.ts";
import { DEFAULT_LIMITS } from "../src/limits.ts";
import type { Ctx } from "../src/tools.ts";
import { World } from "./world.ts";

const enc = new TextEncoder();

type Script = (tag: string, cmd: string) => string;

/* A server: the greeting, then each command answered by script. */
class FakeImap implements Wire {
	sent: string[] = [];
	closed = false;
	private out: Uint8Array[] = [];
	private wake: (() => void) | null = null;
	private readonly script: Script;
	private readonly chunk: number;
	constructor(script: Script, greeting = "* OK IMAP4rev1 ready\r\n",
	    chunk = 1 << 20) {
		this.script = script;
		this.chunk = chunk;
		this.push(greeting);
	}

	private push(s: string): void {
		const b = enc.encode(s);
		for (let i = 0; i < b.length; i += this.chunk)
			this.out.push(b.slice(i, i + this.chunk));
		this.wake?.();
	}

	async read(): Promise<Uint8Array | null> {
		while (this.out.length === 0) {
			if (this.closed)
				return null;
			await new Promise<void>((r) => { this.wake = r; });
		}
		return this.out.shift() as Uint8Array;
	}

	async write(b: Uint8Array): Promise<void> {
		const line = new TextDecoder().decode(b).replace(/\r\n$/, "");
		this.sent.push(line);
		const sp = line.indexOf(" ");
		const r = this.script(line.slice(0, sp), line.slice(sp + 1));
		if (r !== "")
			this.push(r);
	}

	async close(): Promise<void> {
		this.closed = true;
		this.wake?.();
	}
}

const lit = (s: string) => `{${enc.encode(s).length}}\r\n${s}`;

const header = (subject: string, from: string, date: string,
    id: string | null) => `Subject: ${subject}\r\nFrom: ${from}\r\n` +
    `Date: ${date}\r\nMessage-ID: <${id ?? "x"}@example.org>\r\n` +
    (id === null ? "" : `Archived-At: <https://mailarchive.ietf.org/` +
    `arch/msg/testing/${id}>\r\n`) + "\r\n";

const HEADERS: { [uid: number]: string } = {
	10: header("[Testing] The plan", "A. Example <a@example.org>",
	    "Mon, 2 Nov 2026 10:00:00 +0000", "Aaa1"),
	12: header("=?UTF-8?Q?[Testing]_Re:_The_plan_=E2=80=94_again?=",
	    "\"B. Person\" <b@example.net>", "Fri, 20 Nov 2026 09:00:00 +0100",
	    "Bbb2"),
	15: header("[Testing] =?utf-8?B?UsOpc3Vtw6k=?=", "c@example.com",
	    "not a date", null),
};

/* A server whose folder testing holds UIDs 10, 12 and 15. */
function server(o: { search?: string; examine?: string } = {}): FakeImap {
	return new FakeImap((tag, cmd) => {
		if (cmd.startsWith("LOGIN "))
			return `${tag} OK LOGIN completed\r\n`;
		if (cmd.startsWith("EXAMINE "))
			return o.examine ?? (cmd === "EXAMINE \"Shared Folders/testing\"" ?
			    `* 3 EXISTS\r\n${tag} OK [READ-ONLY] done\r\n` :
			    `${tag} NO Mailbox does not exist\r\n`);
		if (cmd.startsWith("UID SEARCH "))
			return o.search ?? `* ESEARCH (TAG "${tag}") UID COUNT 3 ` +
			    `ALL 10,12,15\r\n${tag} OK SEARCH completed\r\n`;
		if (cmd.startsWith("UID FETCH ")) {
			const uids = cmd.split(" ")[2].split(",").map(Number);
			return uids.map((u, i) => `* ${i + 1} FETCH (UID ${u} ` +
			    `BODY[HEADER.FIELDS (SUBJECT FROM)] ${lit(HEADERS[u])})\r\n`)
			    .join("") + `${tag} OK FETCH completed\r\n`;
		}
		if (cmd === "LOGOUT")
			return `* BYE\r\n${tag} OK LOGOUT completed\r\n`;
		return `${tag} BAD what\r\n`;
	});
}

function ctx(imap?: FakeImap, taken: number[] = []): Ctx {
	return {
		up: new Upstream({ fetch: new World().fetch, version: "0.0.0-test",
		    timeoutMs: 1000, admit: async (n) => {
			taken.push(n);
			return true;
		} }),
		limits: DEFAULT_LIMITS,
		imap: imap === undefined ? undefined : async () => imap,
	};
}

test("a subject search logs in, examines the list, and shows the newest first", async () => {
	const s = server();
	const taken: number[] = [];
	const out = await mail(ctx(s, taken), { list: "testing",
	    query: "plan" });
	assert.deepEqual(s.sent, [
		"w1 LOGIN anonymous \"whekau\"",
		"w2 EXAMINE \"Shared Folders/testing\"",
		"w3 UID SEARCH RETURN (COUNT ALL) CHARSET UTF-8 SUBJECT \"plan\"",
		"w4 UID FETCH 10,12,15 (UID BODY.PEEK[HEADER.FIELDS (SUBJECT " +
		    "FROM DATE MESSAGE-ID ARCHIVED-AT)])",
		"w5 LOGOUT",
	]);
	assert.ok(s.closed);
	assert.deepEqual(taken, [1]);
	assert.match(out, /3 messages in testing with the subject having "plan", newest first/);
	const rows = out.split("\n").filter((l) => l.startsWith("  "));
	assert.deepEqual(rows, [
		"  -  ?  [Testing] Résumé  (c@example.com)",
		"  Bbb2  2026-11-20  [Testing] Re: The plan — again  (B. Person)",
		"  Aaa1  2026-11-02  [Testing] The plan  (A. Example)",
	]);
	assert.doesNotMatch(out, /covers 92 days/);
});

test("from and text searches, and the window a text search covers", async () => {
	let s = server();
	await mail(ctx(s), { list: "testing", query: "Example", in: "from",
	    since: "2020-01-01" });
	assert.equal(s.sent[2], "w3 UID SEARCH RETURN (COUNT ALL) CHARSET " +
	    "UTF-8 SINCE 1-Jan-2020 FROM \"Example\"");

	s = server();
	const taken: number[] = [];
	mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 30, 4) });
	try {
		const out = await mail(ctx(s, taken), { list: "testing",
		    query: "the plan", in: "text" });
		assert.equal(s.sent[2], "w3 UID SEARCH RETURN (COUNT ALL) " +
		    "CHARSET UTF-8 SINCE 29-Sep-2026 TEXT \"the\" TEXT \"plan\"");
		assert.match(out, /covers 92 days at most, here the last/);
		assert.match(out, /, since 2026-09-29/);
	} finally {
		mock.timers.reset();
	}
	assert.deepEqual(taken, [5]);

	s = server();
	await mail(ctx(s), { list: "testing", query: "plan", in: "text",
	    since: "2019-03-01" });
	assert.equal(s.sent[2], "w3 UID SEARCH RETURN (COUNT ALL) CHARSET " +
	    "UTF-8 SINCE 1-Mar-2019 BEFORE 1-Jun-2019 TEXT \"plan\"");

	/* since recent enough that the window reaches today: no BEFORE. */
	s = server();
	mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 30, 4) });
	try {
		await mail(ctx(s), { list: "testing", query: "plan", in: "text",
		    since: "2026-10-01" });
	} finally {
		mock.timers.reset();
	}
	assert.equal(s.sent[2], "w3 UID SEARCH RETURN (COUNT ALL) CHARSET " +
	    "UTF-8 SINCE 1-Oct-2026 TEXT \"plan\"");

	s = server();
	await mail(ctx(s), { list: "testing", query: "plan", in: "text",
	    before: "2019-03-01" });
	assert.equal(s.sent[2], "w3 UID SEARCH RETURN (COUNT ALL) CHARSET " +
	    "UTF-8 SINCE 29-Nov-2018 BEFORE 1-Mar-2019 TEXT \"plan\"");

	await assert.rejects(mail(ctx(server()), { list: "testing",
	    query: "plan", in: "text", since: "2019-01-01",
	    before: "2019-06-01" }), (e) => e instanceof InputError &&
	    /at most 92 days/.test(e.message));
});

test("what a search refuses before connecting", async () => {
	const bad: [object, RegExp][] = [
		[{ query: "plan" }, /list/],
		[{ list: "testing", query: "café" }, /only ASCII/],
		[{ list: "testing", query: "" }, /some words/],
		[{ list: "testing", query: "a b c d e f g h i" }, /eight/],
		[{ list: "testing", query: "to be", in: "text" }, /three/],
		[{ list: "testing", query: "x", in: "body" }, /in must be/],
		[{ list: "testing", query: "x", since: "2026-02-30" }, /since/],
		[{ list: "testing", query: "x", since: "2026-02-01",
		    before: "2026-01-01" }, /before before/],
		[{ list: "testing", query: "x", month: "2026-01" }, /month/],
		[{ list: "testing", in: "text" }, /in goes with query/],
		[{ message: "Aaa1", list: "testing", query: "x" }, /query/],
		[{ find_list: "dns", query: "x" }, /query/],
		[{ list: "Shared Folders", query: "x" }, /list/],
	];
	for (const [a, re] of bad) {
		const s = server();
		await assert.rejects(mail(ctx(s), a as never), (e) =>
		    e instanceof InputError && re.test(e.message),
		    JSON.stringify(a));
		assert.deepEqual(s.sent, [], JSON.stringify(a));
	}
});

test("no such list, no matches, and the server's errors", async () => {
	await assert.rejects(mail(ctx(server()), { list: "nosuch",
	    query: "x" }), (e) => e instanceof InputError &&
	    /no list nosuch on the IETF's IMAP server/.test(e.message));

	const none = server({ search: "* ESEARCH (TAG \"w3\") UID\r\n" +
	    "w3 OK done\r\n" });
	const out = await mail(ctx(none), { list: "testing", query: "zzz" });
	assert.match(out, /No messages in testing with the subject having "zzz"\./);
	assert.ok(!none.sent.some((l) => l.includes("FETCH")));

	await assert.rejects(mail(ctx(server({ search: "w3 BAD nope\r\n" })),
	    { list: "testing", query: "x" }), (e) =>
	    e instanceof UpstreamError && /searching failed: the IMAP server said BAD nope/.test(e.message));

	await assert.rejects(mail(ctx(new FakeImap(() => "", "* BYE go away\r\n")),
	    { list: "testing", query: "x" }), (e) =>
	    e instanceof UpstreamError && /did not greet/.test(e.message));

	await assert.rejects(mail(ctx(), { list: "testing", query: "x" }),
	    (e) => e instanceof UpstreamError && /not available/.test(e.message));

	const c = ctx();
	c.imap = async () => {
		throw new Error("connection refused");
	};
	await assert.rejects(mail(c, { list: "testing", query: "x" }), (e) =>
	    e instanceof UpstreamError && /could not reach/.test(e.message));
});

test("a search that takes too long is given up, and the connection closed", async () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		const s = server({ search: "" });
		const p = mail(ctx(s), { list: "testing", query: "x", in: "from" });
		for (let i = 0; i < 20 && s.sent.length < 3; i++)
			await new Promise((r) => setImmediate(r));
		assert.equal(s.sent.length, 3);
		mock.timers.tick(30000);
		await assert.rejects(p, (e) => e instanceof UpstreamError &&
		    /longer than 30 seconds; give a shorter period, or search the subject or from/
		    .test(e.message));
		assert.ok(s.closed);
	} finally {
		mock.timers.reset();
	}
});

test("the reader takes literals, split anywhere, and bounds what it holds", async () => {
	const one = (bytes: string, chunk: number) => {
		const w = new FakeImap(() => "", bytes, chunk);
		return new Reader(w);
	};
	const body = "Subject: é\r\n\r\n";
	for (const chunk of [1, 2, 7, 1000]) {
		const r = one(`* 1 FETCH (UID 4 BODY[] ${lit(body)})\r\n* OK\r\n`,
		    chunk);
		const l = await r.line();
		assert.equal(l.text, "* 1 FETCH (UID 4 BODY[] \0)");
		assert.equal(new TextDecoder().decode(l.lits[0]), body);
		assert.equal((await r.line()).text, "* OK");
	}
	const cut = new FakeImap(() => "", "* OK no end", 4);
	await cut.close();
	await assert.rejects(new Reader(cut).line(), (e) =>
	    e instanceof ImapError && /closed the connection/.test(e.message));
	const big = `* 1 FETCH (BODY[] {${MAX_RESPONSE}}\r\n`;
	await assert.rejects(one(big, 1000).line(), (e) =>
	    e instanceof ImapError && /too long/.test(e.message));
	const w = new FakeImap(() => "", "x".repeat(MAX_RESPONSE + 10), 65536);
	await assert.rejects(new Reader(w).line(), (e) =>
	    e instanceof ImapError && /too long/.test(e.message));
});

test("UID sets, SEARCH and ESEARCH", () => {
	assert.deepEqual(lastOfSet("1:3,7,9:10", 4), [3, 7, 9, 10]);
	assert.deepEqual(lastOfSet("10:9", 5), [9, 10]);
	assert.equal(lastOfSet("1:4294967295", 50).length, 50);
	for (const bad of ["", "1:", "a", "0", "1:4294967296", "1,,2"])
		assert.throws(() => lastOfSet(bad, 5), ImapError, bad);
	const L = (text: string) => ({ text, lits: [] });
	assert.deepEqual(parseSearch([L("* SEARCH 5 3 9")], "w3", 2),
	    { count: 3, uids: [5, 9] });
	assert.deepEqual(parseSearch([L("* SEARCH")], "w3", 2),
	    { count: 0, uids: [] });
	assert.deepEqual(parseSearch([L("* ESEARCH (TAG \"w2\") UID COUNT 9"),
	    L("* ESEARCH (TAG \"w3\") UID COUNT 403 ALL 21824,51280:51284")],
	    "w3", 3), { count: 403, uids: [51282, 51283, 51284] });
	assert.equal(parseSearch([L("* 3 EXISTS")], "w3", 3), null);
});

test("quoting, dates, headers and the archive's ID", () => {
	assert.equal(quote("a \"b\" \\c"), "\"a \\\"b\\\" \\\\c\"");
	assert.throws(() => quote("a\r\nw9 DELETE x"), ImapError);
	assert.throws(() => quote("é"), ImapError);
	assert.equal(searchCommand({ folder: "x", field: "subject",
	    words: ["a"], since: "2026-01-05", before: "2026-12-31",
	    newest: 5 }), "UID SEARCH RETURN (COUNT ALL) CHARSET UTF-8 " +
	    "SINCE 5-Jan-2026 BEFORE 31-Dec-2026 SUBJECT \"a\"");
	assert.deepEqual(parseHeaders("Subject: one\r\n two\r\nX-Other: no\r\n" +
	    "subject: again\r\nArchived-At: <u>\r\n"), { subject: "one two",
	    "archived-at": "<u>" });
	assert.equal(decodeHeader("=?ISO-8859-1?Q?caf=E9?= =?utf-8?B?w6k=?="),
	    "caféé");
	assert.equal(decodeHeader("=?utf-8?Q?a?=\r\n =?utf-8?Q?b?= c"), "ab c");
	assert.equal(decodeHeader("=?x-unknown?Q?abc?="), "=?x-unknown?Q?abc?=");
	assert.equal(decodeHeader("=?utf-8?B?!!!?="), "=?utf-8?B?!!!?=");
	assert.equal(decodeHeader("a\u0007b\u0000c"), "a b c");
	assert.equal(decodeHeader("\u00c3\u00a9"), "é");
	assert.equal(archiveId({ "archived-at": "<https://mailarchive.ietf.org" +
	    "/arch/msg/testing/A-b_9>" }, "testing"), "A-b_9");
	assert.equal(archiveId({ "archived-at": "<https://mailarchive.ietf.org" +
	    "/arch/msg/other/A>" }, "testing"), null);
	assert.equal(archiveId({ "archived-at": "<https://evil.example/" +
	    "arch/msg/testing/A>" }, "testing"), null);
	assert.equal(archiveId({}, "testing"), null);
});
