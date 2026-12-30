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

/* HTTP routing, rate limiting and the request body limit. */

import { clientKey } from "./client.ts";
import { ConfigError, parseConfig } from "./config.ts";
import { BATCH_MAX, DIFFS_PER_MINUTE, SEARCHES_PER_MINUTE, type Limits, MAX_BODY,
    NITS_PER_MINUTE } from "./limits.ts";
import { VERSION, handleRpc } from "./mcp.ts";
import type { Engine } from "./nits.ts";
import type { Dial } from "./imap.ts";
import { aboutHtml, aboutText, wantsHtml } from "./page.ts";
import { type Cache, type FetchFn, Upstream, UpstreamError } from "./upstream.ts";

interface RateLimit {
	/* delta is what the call counts as; 1 if it is left out. */
	limit(o: { key: string; delta?: number }):
	    Promise<{ success: boolean }>;
}

export interface Env {
	/* Workers rate limiting bindings; absent in tests and wrangler dev. */
	LIMITER?: RateLimit;
	NITS_LIMITER?: RateLimit;
	DIFF_LIMITER?: RateLimit;
	SEARCH_LIMITER?: RateLimit;
	/* The hourly budgets, Durable Objects (counter.ts). */
	BUDGET?: {
		idFromName(name: string): unknown;
		get(id: unknown): {
			take(n: number, limit: number): Promise<boolean>;
			give(n: number): Promise<void>;
		};
	};
	/* The dashboard variable of limits (config.ts). */
	WHEKAU_CONFIG?: unknown;
}

/* What the Worker gives that the tests replace. */
export interface Platform {
	fetch: FetchFn;
	cache?: Cache;
	engine: Engine | null;
	/* The IETF's IMAP server, for ietf_mail's search (socket.ts). */
	imap?: Dial;
}

function json(body: unknown, status = 200, extra: HeadersInit = {}):
    Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", ...extra },
	});
}

function rpcError(status: number, code: number, message: string,
    extra: HeadersInit = {}): Response {
	return json({ jsonrpc: "2.0", id: null, error: { code, message } },
	    status, extra);
}

const CSP = "default-src 'none'; style-src 'unsafe-inline'; " +
    "img-src 'self'; font-src 'self'; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export async function handleRequest(req: Request, env: Env,
    p: Platform): Promise<Response> {
	const url = new URL(req.url);
	let limits: Limits | ConfigError;
	try {
		limits = parseConfig(env.WHEKAU_CONFIG);
	} catch (e) {
		if (!(e instanceof ConfigError))
			throw e;
		limits = e;
	}
	if (url.pathname === "/" || url.pathname === "") {
		if (req.method !== "GET" && req.method !== "HEAD")
			return new Response("method not allowed\n", { status: 405,
			    headers: { allow: "GET, HEAD" } });
		/*
		 * People with browsers get a page; programs get text. The
		 * answer depends on Accept, so caches must keep both.
		 */
		const html = wantsHtml(req.headers.get("accept"));
		const body = html ? aboutHtml(VERSION, url.host, limits) :
		    aboutText(VERSION, url.host, limits);
		const headers: Record<string, string> = {
			"content-type": html ? "text/html; charset=utf-8" :
			    "text/plain; charset=utf-8",
			"vary": "Accept",
			"cache-control": "public, max-age=300",
		};
		if (html)
			headers["content-security-policy"] = CSP;
		return new Response(req.method === "HEAD" ? null : body,
		    { headers });
	}
	if (url.pathname !== "/mcp")
		return new Response("not found\n", { status: 404 });
	if (req.method !== "POST")
		return new Response("method not allowed\n", { status: 405,
		    headers: { allow: "POST" } });

	const key = clientKey(req.headers.get("cf-connecting-ip"));
	const limited = async (delta: number): Promise<Response | null> => {
		if (!env.LIMITER ||
		    (await env.LIMITER.limit({ key, delta })).success)
			return null;
		return rpcError(429, -32000,
		    "rate limit exceeded; try again in a minute",
		    { "retry-after": "60" });
	};
	const refused = await limited(1);
	if (refused !== null)
		return refused;

	const ct = (req.headers.get("content-type") ?? "").toLowerCase();
	if (!ct.startsWith("application/json"))
		return rpcError(415, -32700, "send application/json");
	const len = Number(req.headers.get("content-length") ?? "0");
	if (len > MAX_BODY)
		return rpcError(413, -32600, "request too large");
	const bytes = await readCapped(req, MAX_BODY);
	if (bytes === null)
		return rpcError(413, -32600, "request too large");
	let body: unknown;
	try {
		body = JSON.parse(new TextDecoder("utf-8",
		    { fatal: true, ignoreBOM: false }).decode(bytes));
	} catch {
		return rpcError(400, -32700, "parse error");
	}
	/*
	 * A batch counts as its messages, not as one request, or it would
	 * be a way round the limit. The first was counted above, before
	 * the body was read.
	 */
	if (Array.isArray(body) && body.length > 1) {
		if (body.length > BATCH_MAX)
			return rpcError(400, -32600,
			    `at most ${BATCH_MAX} messages in a batch`);
		const over = await limited(body.length - 1);
		if (over !== null)
			return over;
	}

	const lim = limits instanceof ConfigError ? null : limits;
	/* The client's own share first, then the whole service's. */
	const budget = (name: string) => env.BUDGET!.get(
	    env.BUDGET!.idFromName(name));
	const take = async (n: number): Promise<boolean> => {
		if (lim === null)
			return false;
		if (env.BUDGET === undefined)
			return true;
		const own = budget(`client ${key}`);
		if (!(await own.take(n, lim.fetchesPerClient)))
			throw new UpstreamError("this client address has used its " +
			    `share, ${lim.fetchesPerClient} an hour, of the ` +
			    "requests whēkau makes to the IETF's and IANA's " +
			    "servers; try again later");
		if (await budget("global").take(n, lim.fetchesPerHour))
			return true;
		await own.give(n);
		return false;
	};
	const ups: Upstream[] = [];
	/*
	 * At most one ietf_nits per request, so that a batch cannot
	 * multiply idnits' lookups; then the per-client limits.
	 */
	let nitsSeen = 0;
	const admit = async (tool: string, args: { [k: string]: unknown }):
	    Promise<string | null> => {
		if (tool === "ietf_nits") {
			if (++nitsSeen > 1)
				return "only one ietf_nits per request";
			if (env.NITS_LIMITER &&
			    !(await env.NITS_LIMITER.limit({ key })).success)
				return `idnits rate limit exceeded: ${NITS_PER_MINUTE} ` +
				    "a minute per client address; try again in a minute";
		}
		if (tool === "ietf_diff" && env.DIFF_LIMITER &&
		    !(await env.DIFF_LIMITER.limit({ key })).success)
			return `diff rate limit exceeded: ${DIFFS_PER_MINUTE} a ` +
			    "minute per client address; try again in a minute";
		if (tool === "ietf_mail" && args.query !== undefined &&
		    env.SEARCH_LIMITER &&
		    !(await env.SEARCH_LIMITER.limit({ key })).success)
			return "search rate limit exceeded: " +
			    `${SEARCHES_PER_MINUTE} a minute per client address; ` +
			    "try again in a minute";
		return null;
	};
	let out: unknown;
	try {
		out = await handleRpc(body, {
			limits,
			engine: p.engine,
			imap: p.imap,
			admit,
			upstream: () => {
				const up = new Upstream({ fetch: p.fetch,
				    cache: p.cache, version: VERSION,
				    timeoutMs: lim?.timeoutMs ?? 10000, admit: take });
				ups.push(up);
				return up;
			},
		});
	} finally {
		/* Tokens are taken a chunk at a time: give back what is left. */
		const left = ups.reduce((n, up) => n + up.unused(), 0);
		if (left > 0 && env.BUDGET !== undefined)
			await Promise.all([`client ${key}`, "global"].map((x) =>
			    budget(x).give(left).catch(() => {})));
	}
	if (out === null)
		return new Response(null, { status: 202 });
	return json(out);
}

/*
 * Reads a request's body, counting bytes as they arrive, and gives up
 * past max: a chunked body has no content-length to check first.
 */
async function readCapped(req: Request, max: number):
    Promise<Uint8Array | null> {
	if (req.body === null)
		return new Uint8Array(0);
	const parts: Uint8Array[] = [];
	let total = 0;
	const reader = req.body.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done)
			break;
		total += value.byteLength;
		if (total > max) {
			await reader.cancel();
			return null;
		}
		parts.push(value);
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.byteLength;
	}
	return out;
}
