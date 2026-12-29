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
import { CHUNK, TTL, Upstream, UpstreamError, checkUrl } from
    "../src/upstream.ts";
import { MemCache, World } from "./world.ts";

const DT = "https://datatracker.ietf.org";

function up(w: World, more: object = {}) {
	return new Upstream({ fetch: w.fetch, version: "9.9", timeoutMs: 1000,
	    ...more });
}

test("only https to the IETF's hosts", () => {
	for (const u of ["https://datatracker.ietf.org/x",
	    "https://www.ietf.org/archive/id/x", "https://bib.ietf.org/x",
	    "https://www.rfc-editor.org/x", "https://author-tools.ietf.org/x",
	    "https://mailarchive.ietf.org/arch/browse/",
	    "https://mailarchive.ietf.org/arch/browse/static/dnsop/2026-12/",
	    "https://mailarchive.ietf.org/arch/msg/dnsop/AbC-_1/"])
		assert.doesNotThrow(() => checkUrl(u), u);
	for (const u of ["http://datatracker.ietf.org/x",
	    "https://example.com/", "https://datatracker.ietf.org:8443/",
	    "https://user@datatracker.ietf.org/", "https://ietf.org/",
	    "https://datatracker.ietf.org.example.com/",
	    "https://mailarchive.ietf.org/arch/search/",
	    "https://mailarchive.ietf.org/arch/search/?q=x",
	    "https://mailarchive.ietf.org/arch/advsearch/",
	    "https://mailarchive.ietf.org/arch/export/mbox/",
	    "https://mailarchive.ietf.org/api/v1/message/search/",
	    "https://mailarchive.ietf.org/arch/msg/dnsop/AbC/download/",
	    "https://mailarchive.ietf.org/arch/browse/dnsop/?q=x",
	    "https://mailarchive.ietf.org/"])
		assert.throws(() => checkUrl(u), /does not fetch/, u);
});

test("says who it is", async () => {
	const w = new World().set(`${DT}/a`, "x");
	await up(w).get(`${DT}/a`, 60);
	assert.equal(w.agents[0],
	    "whekau/9.9 (+https://github.com/strandkip/whekau)");
});

test("redirects are followed only to the same hosts, and not for ever",
    async () => {
	const w = new World()
	    .set(`${DT}/a`, { status: 301, body: "", headers: { location: "/b" } })
	    .set(`${DT}/b`, "here")
	    .set(`${DT}/c`, { status: 302, body: "",
	        headers: { location: "https://example.com/" } })
	    .set(`${DT}/d`, { status: 302, body: "", headers: { location: "/d" } });
	assert.equal((await up(w).get(`${DT}/a`, 60)).body, "here");
	await assert.rejects(up(w).get(`${DT}/c`, 60), /does not fetch/);
	await assert.rejects(up(w).get(`${DT}/d`, 60), /too many redirects/);
	assert.equal(w.asked.filter((u) => u === `${DT}/d`).length, 4);
});

test("server errors and challenges are errors; 404 is an answer",
    async () => {
	const w = new World()
	    .set(`${DT}/500`, { status: 503, body: "down" })
	    .set(`${DT}/cf`, { status: 403, body: "Just a moment",
	        headers: { "cf-mitigated": "challenge" } });
	await assert.rejects(up(w).get(`${DT}/500`, 60), /HTTP 503/);
	await assert.rejects(up(w).get(`${DT}/cf`, 60), /challenge/);
	assert.equal((await up(w).get(`${DT}/none`, 60)).status, 404);
	assert.equal(await up(w).json(`${DT}/none`, 60), null);
});

test("JSON that does not parse is an error", async () => {
	const w = new World().set(`${DT}/j`, "{nope");
	await assert.rejects(up(w).json(`${DT}/j`, 60), /does not parse/);
});

test("a failed connection or a timeout is an UpstreamError", async () => {
	const boom = new Upstream({ version: "1", timeoutMs: 1000,
	    fetch: async () => { throw new TypeError("nope"); } });
	await assert.rejects(boom.get(`${DT}/x`, 60),
	    (e) => e instanceof UpstreamError && /connection failed/.test(e.message));
	const slow = new Upstream({ version: "1", timeoutMs: 1000,
	    fetch: async () => {
		const e = new Error("t");
		e.name = "TimeoutError";
		throw e;
	} });
	await assert.rejects(slow.get(`${DT}/x`, 60), /no answer within 1 s/);
});

test("the cache answers repeats, and keeps not-found briefly",
    async () => {
	const w = new World().set(`${DT}/a`, "x");
	const cache = new MemCache();
	const u = up(w, { cache });
	assert.equal((await u.get(`${DT}/a`, TTL.fixed)).cached, false);
	const again = await up(w, { cache }).get(`${DT}/a`, TTL.fixed);
	assert.equal(again.cached, true);
	assert.equal(again.body, "x");
	assert.equal(w.asked.length, 1);
	assert.equal(cache.m.get(`${DT}/a`)?.control,
	    `public, max-age=${TTL.fixed}`);
	await u.get(`${DT}/gone`, TTL.fixed);
	assert.equal(cache.m.get(`${DT}/gone`)?.control,
	    `public, max-age=${TTL.missing}`);
	assert.equal(cache.m.get(`${DT}/gone`)?.status, 404);
});

test("the hourly budget is taken a chunk at a time", async () => {
	const w = new World();
	for (let i = 0; i < CHUNK + 5; i++)
		w.set(`${DT}/${i}`, "x");
	const takes: number[] = [];
	let left = CHUNK + 1;
	const admit = async (n: number) => {
		takes.push(n);
		if (n > left)
			return false;
		left -= n;
		return true;
	};
	const u = up(w, { admit });
	for (let i = 0; i < CHUNK; i++)
		await u.get(`${DT}/${i}`, 60);
	assert.deepEqual(takes, [CHUNK]);
	await assert.rejects(u.get(`${DT}/${CHUNK}`, 60), /this hour/);
	assert.equal(w.asked.length, CHUNK);
	await assert.rejects(u.reserve(5), /this hour/);
	await u.reserve(1);
});

test("fetches at once share a chunk, and what is left can go back",
    async () => {
	const w = new World();
	for (let i = 0; i < CHUNK + 5; i++)
		w.set(`${DT}/${i}`, "x");
	const takes: number[] = [];
	const u = up(w, { admit: async (n: number) => {
		await new Promise((r) => setTimeout(r, 5));
		takes.push(n);
		return true;
	} });
	await Promise.all([0, 1, 2].map((i) => u.get(`${DT}/${i}`, 60)));
	assert.deepEqual(takes, [CHUNK]);
	await Promise.all(Array.from({ length: CHUNK + 2 },
	    (_, i) => u.get(`${DT}/${i + 3}`, 60)));
	assert.deepEqual(takes, [CHUNK, CHUNK]);
	assert.equal(w.asked.length, CHUNK + 5);
	assert.equal(u.unused(), CHUNK - 5);
	assert.equal(u.unused(), 0);
});

test("cached answers cost nothing from the budget", async () => {
	const w = new World().set(`${DT}/a`, "x");
	const cache = new MemCache();
	await up(w, { cache }).get(`${DT}/a`, 60);
	let asked = 0;
	await up(w, { cache, admit: async () => { asked++; return false; } })
	    .get(`${DT}/a`, 60);
	assert.equal(asked, 0);
});

test("a per-call limit on fetches", async () => {
	const w = new World().set(`${DT}/a`, "x").set(`${DT}/b`, "y");
	const u = up(w, { perCall: 1 });
	await u.get(`${DT}/a`, 60);
	await assert.rejects(u.get(`${DT}/b`, 60), /all 1 of its fetches/);
});
