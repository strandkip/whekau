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
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ConfigError, parseConfig } from "../src/config.ts";
import { DEFAULT_LIMITS, DIFFS_PER_MINUTE, LIMIT_BOUNDS, NITS_PER_MINUTE,
    REQUESTS_PER_MINUTE, SEARCHES_PER_MINUTE } from "../src/limits.ts";

test("no configuration means the defaults", () => {
	for (const v of [undefined, null, ""])
		assert.deepEqual(parseConfig(v), DEFAULT_LIMITS);
});

test("a configuration changes what it names", () => {
	assert.deepEqual(parseConfig("{\"fetchesPerHour\": 2000}"),
	    { ...DEFAULT_LIMITS, fetchesPerHour: 2000 });
	/* The dashboard may hand over a JSON variable already parsed. */
	assert.deepEqual(parseConfig({ nitsLookups: 0, pageLength: 1000 }),
	    { ...DEFAULT_LIMITS, nitsLookups: 0, pageLength: 1000 });
});

test("anything doubtful makes it broken", () => {
	for (const v of ["{", "[]", "3", "{\"fetchesperhour\": 1}",
	    "{\"fetchesPerHour\": \"1000\"}", "{\"fetchesPerHour\": 1.5}",
	    "{\"fetchesPerHour\": -1}", "{\"fetchesPerHour\": 100001}",
	    "{\"timeoutMs\": 999}", "{\"anchorsPerCall\": 0}",
	    "{\"__proto__\": 1}", { toString: 1 }])
		assert.throws(() => parseConfig(v), ConfigError, JSON.stringify(v));
});

test("the defaults are within their own bounds", () => {
	for (const [k, [lo, hi]] of Object.entries(LIMIT_BOUNDS)) {
		const v = DEFAULT_LIMITS[k as keyof typeof DEFAULT_LIMITS];
		assert.ok(v >= lo && v <= hi, k);
	}
});

test("wrangler.jsonc agrees with limits.ts", () => {
	const raw = readFileSync(new URL("../wrangler.jsonc", import.meta.url),
	    "utf8");
	/* Comments are whole lines here, so this is enough to read it. */
	const cfg = JSON.parse(raw.split("\n")
	    .filter((l) => !/^\s*\/\//.test(l)).join("\n")) as {
		ratelimits: { name: string; simple: { limit: number;
		    period: number } }[];
		limits: { subrequests: number };
	};
	const want: { [k: string]: number } = { LIMITER: REQUESTS_PER_MINUTE,
	    NITS_LIMITER: NITS_PER_MINUTE, DIFF_LIMITER: DIFFS_PER_MINUTE,
	    SEARCH_LIMITER: SEARCHES_PER_MINUTE };
	assert.deepEqual(cfg.ratelimits.map((r) => r.name).sort(),
	    Object.keys(want).sort());
	for (const r of cfg.ratelimits) {
		assert.equal(r.simple.period, 60, r.name);
		assert.equal(r.simple.limit, want[r.name], r.name);
	}
	/* Room for idnits' largest configurable share, and a few more. */
	assert.ok(cfg.limits.subrequests >= LIMIT_BOUNDS.nitsLookups[1] + 50);
});
