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
 * The one way out. Every request whēkau makes to the IETF or IANA goes
 * through Upstream.get, which:
 *
 * - allows only https to the hosts in HOSTS, so nothing a client sends
 *   can make whēkau fetch anything else, and on the mail archive only
 *   the pages its robots.txt leaves open;
 * - says who is asking, in the User-Agent;
 * - looks in the edge cache first, and keeps what it fetched there for
 *   the time the caller gives;
 * - takes a token from the service-wide hourly budget for each fetch
 *   that leaves Cloudflare, a few at a time from the counter so that
 *   most fetches cost no round trip to it;
 * - gives up after the configured time.
 *
 * The network, the cache and the counter are passed in, so that the
 * tests can stand in for all three.
 */

export const USER_AGENT_BASE = "whekau";
export const REPOSITORY = "https://github.com/strandkip/whekau";

export const HOSTS = [
	"datatracker.ietf.org",
	"www.ietf.org",
	"www.rfc-editor.org",
	"bib.ietf.org",
	"author-tools.ietf.org",
	"www.iana.org",
	"rdap.iana.org",
	"mailarchive.ietf.org",
];

/* How long things are kept at the edge, in seconds. */
export const TTL = {
	/* A revision of a draft, an RFC, bibxml for a pinned revision. */
	fixed: 7 * 86400,
	/* Datatracker's metadata, which changes as documents move. */
	live: 300,
	/* IANA's registries, which IANA itself caches for half an hour. */
	hourly: 3600,
	/* Registries that change rarely: state names, groups' parents. */
	daily: 86400,
	/* Not found. */
	missing: 300,
} as const;

/* Tokens taken from the counter at a time. */
export const CHUNK = 20;

export interface Reply {
	status: number;
	body: string;
	type: string;
	cached: boolean;
}

export interface Cache {
	match(key: string): Promise<Response | undefined>;
	put(key: string, r: Response): Promise<void>;
}

/* Takes n tokens from the hourly budget; false if they are not there,
   or an UpstreamError saying more. */
export type Admit = (n: number) => Promise<boolean>;

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export class UpstreamError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "UpstreamError";
	}
}

export interface UpstreamOptions {
	fetch: FetchFn;
	version: string;
	timeoutMs: number;
	cache?: Cache;
	admit?: Admit;
	/* Most fetches one tool call may make; past it, UpstreamError. */
	perCall?: number;
}

export class Upstream {
	readonly ua: string;
	private readonly o: UpstreamOptions;
	private tokens = 0;
	/* The chunk being asked for, which every fetch out of tokens awaits. */
	private refill?: Promise<boolean>;
	/* Fetches that left Cloudflare in this call, for the budget. */
	fetched = 0;

	constructor(o: UpstreamOptions) {
		this.o = o;
		this.ua = `${USER_AGENT_BASE}/${o.version} (+${REPOSITORY})`;
	}

	/* Takes n tokens at once, for work whose fetches we cannot see. */
	async reserve(n: number): Promise<void> {
		if (n <= 0 || this.o.admit === undefined)
			return;
		if (!(await this.o.admit(n)))
			throw new UpstreamError(budgetMessage);
	}

	private more(admit: Admit): Promise<boolean> {
		this.refill ??= admit(CHUNK).then((ok) => {
			if (ok)
				this.tokens += CHUNK;
			return ok;
		}).finally(() => {
			this.refill = undefined;
		});
		return this.refill;
	}

	/* The tokens taken and not used, which the caller gives back. */
	unused(): number {
		const n = this.tokens;
		this.tokens = 0;
		return n;
	}

	async get(url: string, ttl: number, accept = "*/*",
	    hops = 0): Promise<Reply> {
		const u = checkUrl(url);
		const key = u.toString();
		if (this.o.cache !== undefined) {
			const hit = await this.o.cache.match(key);
			if (hit !== undefined)
				return { status: hit.status, body: await hit.text(),
				    type: hit.headers.get("content-type") ?? "",
				    cached: true };
		}
		if (this.o.perCall !== undefined &&
		    this.fetched >= this.o.perCall)
			throw new UpstreamError("this call has used all " +
			    `${this.o.perCall} of its fetches`);
		if (this.o.admit !== undefined) {
			while (this.tokens === 0)
				if (!(await this.more(this.o.admit)))
					throw new UpstreamError(budgetMessage);
			this.tokens--;
		}
		this.fetched++;
		let r: Response;
		try {
			r = await this.o.fetch(key, {
				headers: { "user-agent": this.ua, accept },
				redirect: "manual",
				signal: AbortSignal.timeout(this.o.timeoutMs),
			});
		} catch (e) {
			const why = e instanceof Error && (e.name === "TimeoutError" ||
			    e.name === "AbortError") ?
			    `no answer within ${this.o.timeoutMs / 1000} s` :
			    "the connection failed";
			throw new UpstreamError(`${u.host}: ${why}`);
		}
		let body: string;
		try {
			body = await r.text();
		} catch {
			throw new UpstreamError(`${u.host}: the answer was cut off`);
		}
		const type = r.headers.get("content-type") ?? "";
		const status = r.status;
		const location = r.headers.get("location");
		if ([301, 302, 303, 307, 308].includes(status) &&
		    location !== null) {
			/* Followed only to the same hosts, and not for ever. */
			if (hops >= 3)
				throw new UpstreamError(`${u.host}: too many redirects`);
			return this.get(new URL(location, u).toString(), ttl,
			    accept, hops + 1);
		}
		if (status === 403 && r.headers.get("cf-mitigated") !== null)
			throw new UpstreamError(`${u.host} turned whēkau away with ` +
			    "a challenge meant for browsers");
		if (status >= 500)
			throw new UpstreamError(`${u.host} answered HTTP ${status}`);
		if (this.o.cache !== undefined && (status === 200 ||
		    status === 404 || status === 410)) {
			const age = status === 200 ? ttl : Math.min(ttl, TTL.missing);
			await this.o.cache.put(key, new Response(body, { status,
			    headers: { "content-type": type,
			    "cache-control": `public, max-age=${age}` } }));
		}
		return { status, body, type, cached: false };
	}

	async json(url: string, ttl: number): Promise<unknown | null> {
		const r = await this.get(url, ttl, "application/json");
		if (r.status === 404 || r.status === 410)
			return null;
		if (r.status !== 200)
			throw new UpstreamError(`${new URL(url).host} answered ` +
			    `HTTP ${r.status}`);
		try {
			return JSON.parse(r.body);
		} catch {
			throw new UpstreamError(`${new URL(url).host} sent JSON ` +
			    "that does not parse");
		}
	}
}

const budgetMessage = "whēkau has made as many requests to the IETF's " +
    "and IANA's servers this hour as it allows itself; try again later";

/*
 * On the mail archive, only the pages robots.txt leaves open, and
 * not the raw download that its pages mark nofollow.
 */
export const MAILARCH_PATH = /^\/arch\/(?:browse\/|msg\/[^/]+\/[^/]+\/$)/;

export function checkUrl(url: string): URL {
	const u = new URL(url);
	if (u.protocol !== "https:" || !HOSTS.includes(u.hostname) ||
	    u.port !== "" || u.username !== "" || u.password !== "")
		throw new Error(`whēkau does not fetch ${u.origin}`);
	if (u.hostname === "mailarchive.ietf.org" &&
	    (!MAILARCH_PATH.test(u.pathname) || u.search !== ""))
		throw new Error(`whēkau does not fetch ${u.origin}${u.pathname}`);
	return u;
}
