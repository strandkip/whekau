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
import { readFileSync, readdirSync } from "node:fs";
import { type Env, type Platform, handleRequest } from "../src/app.ts";
import { clientKey } from "../src/client.ts";
import { MAX_BODY } from "../src/limits.ts";
import type { Engine } from "../src/nits.ts";
import { NAME, World, call, draftWorld } from "./world.ts";

const engine: Engine = { version: "x", run: async () => [] };

function plat(w: World): Platform {
	return { fetch: w.fetch, engine };
}

function post(body: unknown, headers: Record<string, string> = {}) {
	return new Request("https://whekau.test/mcp", { method: "POST",
	    headers: { "content-type": "application/json",
	    "cf-connecting-ip": "192.0.2.1", ...headers },
	    body: typeof body === "string" || body instanceof Uint8Array ?
	    body : JSON.stringify(body) });
}

function limiter(allow: number) {
	const keys: string[] = [];
	return { keys, limit: async ({ key }: { key: string }) => {
		keys.push(key);
		return { success: keys.length <= allow };
	} };
}

test("the front page, for people and for programs", async () => {
	const w = new World();
	const text = await handleRequest(new Request("https://whekau.test/"),
	    {}, plat(w));
	assert.equal(text.headers.get("content-type"), "text/plain; charset=utf-8");
	const t = await text.text();
	assert.match(t, /^whēkau [0-9.]+\n/);
	assert.match(t, /POST https:\/\/whekau\.test\/mcp/);
	assert.match(t, /github\.com\/strandkip\/whekau\/issues/);
	assert.match(t, /korimako: DNS for agents.*\n    https:\/\/korimako\.mcp\.strandkip\.nl\/mcp/);
	assert.match(t, /tīeke: DNS mailing lists, for agents\n    https:\/\/tieke\.mcp\.strandkip\.nl\/mcp/);
	assert.match(t, /whēkau \(this one\)/);
	assert.match(t, /^The IETF, for agents\./m);
	assert.doesNotMatch(t, /korimako \(this one\)/);
	assert.ok(t.indexOf("  korimako:") < t.indexOf("  whēkau (this one)"));
	assert.match(t, /5,000 requests an hour/);
	const html = await handleRequest(new Request("https://whekau.test/",
	    { headers: { accept: "text/html" } }), {}, plat(w));
	assert.match(html.headers.get("content-security-policy") ?? "",
	    /default-src 'none'.*img-src 'self'/);
	const h = await html.text();
	assert.match(h, /<h1>whēkau<\/h1>/);
	assert.match(h, /<title>whēkau: the IETF, for agents<\/title>/);
	assert.match(h, /<p class="tagline">The IETF, for agents<\/p>/);
	assert.match(h, /<img src="\/strandkip.svg" alt="[^"]+"/);
	assert.match(h, /<link rel="icon" href="\/favicon.svg"/);
	assert.match(h, /<a href="https:\/\/korimako.mcp.strandkip.nl\/">korimako<\/a>/);
	assert.match(h, /<strong>whēkau<\/strong> \(this one\)/);
	assert.match(h, /<a href="https:\/\/tieke\.mcp\.strandkip\.nl\/">tīeke<\/a>: DNS mailing lists, for agents<\/li>/);
	assert.doesNotMatch(h, /href="https:\/\/whekau\.|<strong>korimako/);
	assert.match(h, /<div class="tool">\n<h3><code>iana_tld<\/code>/);
	assert.doesNotMatch(h, /<script/i);
	const head = await handleRequest(new Request("https://whekau.test/",
	    { method: "HEAD" }), {}, plat(w));
	assert.equal(await head.text(), "");
	assert.equal(w.asked.length, 0);
});

test("the front page shows the configured hourly limit", async () => {
	const r = await handleRequest(new Request("https://whekau.test/"),
	    { WHEKAU_CONFIG: "{\"fetchesPerHour\": 1234}" }, plat(new World()));
	assert.match(await r.text(), /1,234 requests an hour/);
});

test("methods, paths, types and sizes", async () => {
	const w = new World();
	const go = (r: Request) => handleRequest(r, {}, plat(w));
	assert.equal((await go(new Request("https://whekau.test/x"))).status, 404);
	assert.equal((await go(new Request("https://whekau.test/mcp"))).status,
	    405);
	assert.equal((await go(new Request("https://whekau.test/",
	    { method: "POST" }))).status, 405);
	assert.equal((await go(post("{}", { "content-type": "text/plain" })))
	    .status, 415);
	assert.equal((await go(post("{"))).status, 400);
	assert.equal((await go(post("x".repeat(MAX_BODY + 1)))).status, 413);
	// Bytes, not characters: two bytes each in UTF-8.
	assert.equal((await go(post("\u00e9".repeat(MAX_BODY / 2 + 1))))
	    .status, 413);
	// A chunked body, with no content-length to check first.
	const chunk = new Uint8Array(64 * 1024).fill(0x20);
	let sent = 0;
	const stream = new ReadableStream<Uint8Array>({
		pull(c) {
			if (sent > MAX_BODY)
				c.close();
			else {
				sent += chunk.byteLength;
				c.enqueue(chunk);
			}
		},
	});
	assert.equal((await go(new Request("https://whekau.test/mcp", {
	    method: "POST", headers: { "content-type": "application/json" },
	    body: stream, duplex: "half" } as RequestInit))).status, 413);
	assert.equal((await go(post(new Uint8Array([0x22, 0xff, 0x22]))))
	    .status, 400);
	assert.equal((await go(post({ jsonrpc: "2.0",
	    method: "notifications/initialized" }))).status, 202);
});

test("the per-client limit", async () => {
	const l = limiter(1);
	const env: Env = { LIMITER: l };
	const w = new World();
	const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
	assert.equal((await handleRequest(post(ping), env, plat(w))).status, 200);
	const r = await handleRequest(post(ping), env, plat(w));
	assert.equal(r.status, 429);
	assert.equal(r.headers.get("retry-after"), "60");
	assert.deepEqual(l.keys, ["192.0.2.1", "192.0.2.1"]);
});

test("every message in a batch counts against the limit", async () => {
	/* Counts as Workers' own limiter does: allowed while below. */
	const counting = (limit: number) => {
		const l = { used: 0, async limit(o: { key: string;
		    delta?: number }) {
			if (l.used >= limit)
				return { success: false };
			l.used += o.delta ?? 1;
			return { success: true };
		} };
		return l;
	};
	const w = draftWorld();
	const send = (n: number, LIMITER: ReturnType<typeof counting>) =>
	    handleRequest(post(Array.from({ length: n }, () =>
	    call("ietf_doc", { name: NAME }))), { LIMITER }, plat(w));
	const l = counting(120);
	assert.equal((await send(1, l)).status, 200);
	assert.equal(l.used, 1);
	assert.equal((await send(20, l)).status, 200);
	assert.equal(l.used, 21);

	/* An empty batch is an error, and counts as one request. */
	const empty = await send(0, l);
	assert.equal((await empty.json() as { error: { code: number } })
	    .error.code, -32600);
	assert.equal(l.used, 22);

	/*
	 * Too long a batch is refused whole, and fetches nothing. It counts
	 * as one request, counted before it was read.
	 */
	const before = w.asked.length;
	assert.ok(before > 0);
	const l21 = counting(120);
	const long = await send(21, l21);
	assert.equal(long.status, 400);
	assert.match(await long.text(), /at most 20 messages in a batch/);
	assert.equal(l21.used, 1);

	/* So is one whose client has nothing left after its first. */
	const spent = await send(2, counting(1));
	assert.equal(spent.status, 429);
	assert.equal(spent.headers.get("retry-after"), "60");
	assert.equal(w.asked.length, before);

	/*
	 * Near the limit: a batch goes if its first message leaves any
	 * allowance, and may then pass the limit; if not, it is refused.
	 */
	const near = counting(120);
	near.used = 118;
	assert.equal((await send(3, near)).status, 200);
	assert.equal(near.used, 121);
	near.used = 119;
	assert.equal((await send(3, near)).status, 429);
	assert.equal(near.used, 120);
});

async function text(r: Response): Promise<string[]> {
	const j = await r.json() as unknown;
	const list = Array.isArray(j) ? j : [j];
	return list.map((x) => (x as { result: { content: { text: string }[] } })
	    .result.content[0].text);
}

test("one ietf_nits a request, and its own per-client limit", async () => {
	const nl = limiter(1);
	const env: Env = { NITS_LIMITER: nl };
	const w = new World();
	const batch = [{ ...call("ietf_nits", { document: "x", offline: true }),
	    id: 1 }, { ...call("ietf_nits", { document: "x", offline: true }),
	    id: 2 }];
	const out = await text(await handleRequest(post(batch), env, plat(w)));
	assert.match(out[0], /^idnits x on draft-unnamed-00\.txt/);
	assert.equal(out[1], "only one ietf_nits per request");
	const again = await text(await handleRequest(post(batch[0]), env,
	    plat(w)));
	assert.match(again[0], /idnits rate limit exceeded: 6 a minute/);
});

test("ietf_diff has its own per-client limit", async () => {
	const env: Env = { DIFF_LIMITER: limiter(0) };
	const out = await text(await handleRequest(post(call("ietf_diff",
	    { name: NAME })), env, plat(draftWorld())));
	assert.match(out[0], /diff rate limit exceeded: 6 a minute/);
});

test("ietf_mail's search has its own per-client limit", async () => {
	const env: Env = { SEARCH_LIMITER: limiter(0) };
	const w = new World();
	const out = await text(await handleRequest(post(call("ietf_mail",
	    { list: "dnsop", query: "x" })), env, plat(w)));
	assert.match(out[0], /search rate limit exceeded: 6 a minute/);
	/* Reading a month is not a search. */
	const month = await handleRequest(post(call("ietf_mail",
	    { find_list: "dns" })), env, plat(w));
	assert.doesNotMatch((await text(month))[0], /search rate limit/);
});

test("the hourly budget comes from the Durable Object", async () => {
	const asks: [number, number][] = [];
	const env: Env = {
		WHEKAU_CONFIG: { fetchesPerHour: 50 },
		BUDGET: {
			idFromName: (n: string) => n,
			get: () => ({ take: async (n: number, limit: number) => {
				asks.push([n, limit]);
				return false;
			}, give: async () => {} }),
		},
	};
	const out = await text(await handleRequest(post(call("ietf_doc",
	    { name: `${NAME}-01` })), env, plat(draftWorld())));
	/* The client's share first, then the hour's. */
	assert.deepEqual(asks, [[20, 2000]]);
	assert.match(out[0], /share/);
});

/* The budgets as counter.ts keeps them, without the hours. */
function budgets() {
	const used = new Map<string, number>();
	return { used, idFromName: (n: string) => n, get: (id: unknown) => ({
		take: async (n: number, limit: number) => {
			const c = used.get(id as string) ?? 0;
			if (c + n > limit)
				return false;
			used.set(id as string, c + n);
			return true;
		},
		give: async (n: number) => {
			used.set(id as string, used.get(id as string)! - n);
		},
	}) };
}

test("one client cannot use up the hour for everyone", async () => {
	const BUDGET = budgets();
	const env: Env = { BUDGET, WHEKAU_CONFIG: { fetchesPerHour: 100,
	    fetchesPerClient: 40 } };
	BUDGET.used.set("client 192.0.2.1", 40);
	const ask = (ip: string) => handleRequest(post(call("ietf_doc",
	    { name: `${NAME}-01` }), { "cf-connecting-ip": ip }), env,
	    plat(draftWorld())).then(text);
	assert.match((await ask("192.0.2.1"))[0], /used its share, 40 an hour/);
	assert.equal(BUDGET.used.get("global"), undefined);
	assert.match((await ask("192.0.2.2"))[0], /Terminology/);
	/* The service's own limit still holds, and costs the client nothing. */
	BUDGET.used.set("global", 100);
	assert.match((await ask("192.0.2.3"))[0], /as many requests/);
	assert.equal(BUDGET.used.get("client 192.0.2.3"), 0);
});

test("only the fetches made are counted", async () => {
	const BUDGET = budgets();
	const w = draftWorld();
	await handleRequest(post(call("ietf_doc", { name: `${NAME}-01` })),
	    { BUDGET }, plat(w));
	assert.ok(w.asked.length > 0 && w.asked.length < 20);
	assert.equal(BUDGET.used.get("global"), w.asked.length);
	assert.equal(BUDGET.used.get("client 192.0.2.1"), w.asked.length);
});

test("an IPv6 client is counted by its /64", async () => {
	for (const [a, k] of [["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
	    ["2001:DB8:1:2::9", "2001:db8:1:2::/64"],
	    ["2001:0db8:0001:0002::9", "2001:db8:1:2::/64"],
	    ["2001:db8::1", "2001:db8:0:0::/64"], ["::1", "0:0:0:0::/64"],
	    ["2001:db8:1:2::", "2001:db8:1:2::/64"],
	    ["2001:db8:1:2::192.0.2.1", "2001:db8:1:2::/64"],
	    ["2001:db8:1:2:3:4:192.0.2.1", "2001:db8:1:2::/64"],
	    ["::ffff:192.0.2.1", "192.0.2.1"],
	    ["192.0.2.1", "192.0.2.1"], [null, "unknown"]] as const)
		assert.equal(clientKey(a), k);
	const l = limiter(9);
	for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2:ffff::1"])
		await handleRequest(post(call("ietf_doc", { name: "x" }),
		    { "cf-connecting-ip": ip }), { LIMITER: l }, plat(new World()));
	assert.deepEqual(l.keys, ["2001:db8:1:2::/64", "2001:db8:1:2::/64"]);
});

test("a broken configuration still serves the front page", async () => {
	const env: Env = { WHEKAU_CONFIG: "{nope" };
	const r = await handleRequest(new Request("https://whekau.test/"), env,
	    plat(new World()));
	assert.equal(r.status, 200);
	const out = await text(await handleRequest(post(call("ietf_doc",
	    { name: NAME })), env, plat(draftWorld())));
	assert.match(out[0], /configuration is broken/);
});

test("public/ holds only the front page's files, each accounted for",
    async () => {
	const dir = new URL("../public/", import.meta.url);
	const files = readdirSync(dir).sort();
	assert.deepEqual(files, ["Poppins-OFL.txt", "apple-touch-icon.png",
	    "favicon-32.png", "favicon.svg", "poppins-bold.woff2",
	    "poppins-semibold.woff2", "strandkip.svg"]);
	const notice = readFileSync(new URL("../LICENCE.artwork",
	    import.meta.url), "utf8");
	const readme = readFileSync(new URL("../README.md", import.meta.url),
	    "utf8");
	const html = await (await handleRequest(new Request("https://whekau.test/",
	    { headers: { accept: "text/html" } }), {}, plat(new World()))).text();
	for (const f of files) {
		if (/\.(?:svg|png)$/.test(f)) {
			assert.ok(notice.includes(`public/${f}`), `${f} in LICENCE.artwork`);
			assert.ok(readme.includes(`\`${f}\``), `${f} in README.md`);
		}
		if (f !== "Poppins-OFL.txt")
			assert.ok(html.includes(`/${f}`), `${f} used by the page`);
	}
	const raw = readFileSync(new URL("../wrangler.jsonc", import.meta.url),
	    "utf8");
	assert.match(raw, /"assets": \{ "directory": "\.\/public" \}/);
});
