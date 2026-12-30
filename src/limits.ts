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
 * The service's limits, in one place for the front page, the error
 * messages and the configuration's defaults.
 *
 * The per-client ones are enforced by the rate limiting bindings in
 * wrangler.jsonc, which Cloudflare fixes at deploy time; they must
 * agree with these numbers, and test/limits.test.ts checks that they
 * do. The rest are defaults for WHEKAU_CONFIG (config.ts), a
 * dashboard variable that can change them without a deploy.
 */

/* Requests to /mcp per client address, per minute (LIMITER). */
export const REQUESTS_PER_MINUTE = 120;

/*
 * Messages in one JSON-RPC batch. Each counts as a request against
 * REQUESTS_PER_MINUTE.
 */
export const BATCH_MAX = 20;

/* ietf_nits calls per client address, per minute (NITS_LIMITER). */
export const NITS_PER_MINUTE = 6;

/* ietf_diff calls per client address, per minute (DIFF_LIMITER). */
export const DIFFS_PER_MINUTE = 6;

/* ietf_mail searches per client address, per minute (SEARCH_LIMITER). */
export const SEARCHES_PER_MINUTE = 6;

/*
 * The longest period a search of messages' text may cover, in days:
 * the IMAP server reads every message in it, about a millisecond each.
 */
export const TEXT_WINDOW_DAYS = 92;

/* The largest request body, which is mostly a document for ietf_nits. */
export const MAX_BODY = 1536 * 1024;

/* The largest document ietf_nits or ietf_bibxml takes, in bytes. */
export const MAX_DOCUMENT = 1024 * 1024;

export interface Limits {
	/* Fetches from the IETF's servers, whole service, per hour. */
	fetchesPerHour: number;
	/*
	 * The most of those that one client address may cause, so that no
	 * one client can use up the hour for everyone.
	 */
	fetchesPerClient: number;
	/* What one ietf_nits call takes from both, for idnits' lookups. */
	nitsLookups: number;
	/* Anchors one ietf_bibxml call may resolve. */
	anchorsPerCall: number;
	/* Time allowed for each fetch, in milliseconds. */
	timeoutMs: number;
	/* Characters of a document returned in one answer, by default. */
	pageLength: number;
}

export const DEFAULT_LIMITS: Limits = {
	fetchesPerHour: 5000,
	fetchesPerClient: 2000,
	nitsLookups: 100,
	anchorsPerCall: 50,
	timeoutMs: 10000,
	pageLength: 40000,
};

/* Bounds on what WHEKAU_CONFIG may set, so a typo cannot open a hole. */
export const LIMIT_BOUNDS: { [K in keyof Limits]: [number, number] } = {
	fetchesPerHour: [0, 100000],
	fetchesPerClient: [0, 100000],
	nitsLookups: [0, 500],
	anchorsPerCall: [1, 200],
	timeoutMs: [1000, 30000],
	pageLength: [1000, 200000],
};
