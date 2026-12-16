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
 * WHEKAU_CONFIG: an optional JSON variable in the Cloudflare
 * dashboard, kept across deploys, that changes the service's limits
 * without a deploy. Every key is optional; anything not given keeps
 * its default from limits.ts. For example:
 *
 *	{ "fetchesPerHour": 2000, "nitsLookups": 50 }
 *
 * It is checked strictly: an unknown key, a value that is not a whole
 * number, or one outside LIMIT_BOUNDS makes the whole configuration
 * broken, and a broken configuration stops every tool, with a message
 * saying so, rather than running on limits nobody chose.
 */

import { DEFAULT_LIMITS, LIMIT_BOUNDS, type Limits } from "./limits.ts";

export class ConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ConfigError";
	}
}

export function parseConfig(raw: unknown): Limits {
	if (raw === undefined || raw === null || raw === "")
		return { ...DEFAULT_LIMITS };
	let v: unknown = raw;
	if (typeof raw === "string") {
		try {
			v = JSON.parse(raw);
		} catch {
			throw new ConfigError("WHEKAU_CONFIG is not JSON");
		}
	}
	if (typeof v !== "object" || v === null || Array.isArray(v))
		throw new ConfigError("WHEKAU_CONFIG must be a JSON object");
	const out: Limits = { ...DEFAULT_LIMITS };
	for (const [k, x] of Object.entries(v)) {
		if (!Object.hasOwn(LIMIT_BOUNDS, k))
			throw new ConfigError(`WHEKAU_CONFIG: unknown key ${k}`);
		const key = k as keyof Limits;
		const [lo, hi] = LIMIT_BOUNDS[key];
		if (typeof x !== "number" || !Number.isInteger(x) || x < lo ||
		    x > hi)
			throw new ConfigError(`WHEKAU_CONFIG: ${k} must be a ` +
			    `whole number from ${lo} to ${hi}`);
		out[key] = x;
	}
	return out;
}
