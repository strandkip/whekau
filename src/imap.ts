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
 * Searching the mail archive through the IETF's anonymous IMAP server,
 * imap.ietf.org (RFC 7017), since the archive's own search is closed
 * to robots and its search API is for Datatracker alone (decision
 * 0009). Only what a search needs: log in as anonymous, EXAMINE one
 * list's folder, UID SEARCH, fetch a few header fields of the newest
 * matches, LOGOUT. The connection itself comes from socket.ts, the
 * only file that imports cloudflare:sockets, so the tests give a fake.
 *
 * Everything the server sends is hostile: every read is bounded, and
 * the parser throws only ImapError.
 */

export const IMAP_HOST = "imap.ietf.org";
export const IMAP_PORT = 993;

/* The folder that holds a public list's messages. */
export const FOLDER = "Shared Folders/";

/* One connection, as socket.ts or a test gives it. */
export interface Wire {
	read(): Promise<Uint8Array | null>;
	write(b: Uint8Array): Promise<void>;
	close(): Promise<void>;
}

export type Dial = () => Promise<Wire>;

export class ImapError extends Error {
	constructor(m: string) {
		super(m);
		this.name = "ImapError";
	}
}

/* The most the server may send in one response, literals included. */
export const MAX_RESPONSE = 4 * 1024 * 1024;

/* The most it may send in a whole session. */
export const MAX_SESSION = 8 * 1024 * 1024;

/*
 * One response line, with any literals ({n} and n octets) taken out:
 * text has a NUL in place of each, and lits holds them in order.
 */
export interface Line {
	text: string;
	lits: Uint8Array[];
}

const latin1 = (b: Uint8Array) => {
	let s = "";
	for (let i = 0; i < b.length; i++)
		s += String.fromCharCode(b[i]);
	return s;
};

/*
 * Reads response lines from a Wire. Text outside literals is read as
 * Latin-1, octet for octet, since IMAP's is ASCII; what matters is
 * that no octet can throw.
 */
export class Reader {
	private buf = new Uint8Array(0);
	private total = 0;
	private readonly w: Wire;
	constructor(w: Wire) {
		this.w = w;
	}

	private async more(): Promise<void> {
		const b = await this.w.read();
		if (b === null)
			throw new ImapError("the IMAP server closed the connection");
		this.total += b.length;
		if (this.total > MAX_SESSION)
			throw new ImapError("the IMAP server sent too much");
		const n = new Uint8Array(this.buf.length + b.length);
		n.set(this.buf);
		n.set(b, this.buf.length);
		this.buf = n;
	}

	private take(n: number): Uint8Array {
		const out = this.buf.slice(0, n);
		this.buf = this.buf.slice(n);
		return out;
	}

	async line(): Promise<Line> {
		let text = "";
		const lits: Uint8Array[] = [];
		let size = 0;
		let from = 0;
		for (;;) {
			let i = this.buf.indexOf(10, from);
			while (i < 0) {
				from = this.buf.length;
				if (size + this.buf.length > MAX_RESPONSE)
					throw new ImapError("an IMAP response was too long");
				await this.more();
				i = this.buf.indexOf(10, from);
			}
			from = 0;
			let part = latin1(this.take(i + 1));
			size += part.length;
			part = part.replace(/\r?\n$/, "");
			const m = /\{(\d{1,8})\+?\}$/.exec(part);
			if (m === null) {
				text += part;
				return { text, lits };
			}
			const n = Number(m[1]);
			size += n;
			if (size > MAX_RESPONSE)
				throw new ImapError("an IMAP response was too long");
			while (this.buf.length < n)
				await this.more();
			lits.push(this.take(n));
			text += part.slice(0, m.index) + "\0";
		}
	}
}

/* A quoted string, for text that has passed checkQuery. */
export function quote(s: string): string {
	if (/[^\x20-\x7e]/.test(s))
		throw new ImapError("only printable ASCII can be quoted");
	return `"${s.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug",
    "Sep", "Oct", "Nov", "Dec"];

/* YYYY-MM-DD, already checked, as IMAP's date: 1-Dec-2026. */
export function imapDate(d: string): string {
	return `${Number(d.slice(8, 10))}-${MON[Number(d.slice(5, 7)) - 1]}-` +
	    d.slice(0, 4);
}

export type Field = "subject" | "from" | "text";

export interface Search {
	folder: string;
	field: Field;
	words: string[];
	since?: string;
	before?: string;
	/* How many of the newest matches to fetch headers for. */
	newest: number;
}

const KEY: { [F in Field]: string } = { subject: "SUBJECT", from: "FROM",
    text: "TEXT" };

export function searchCommand(s: Search): string {
	const keys: string[] = [];
	if (s.since !== undefined)
		keys.push(`SINCE ${imapDate(s.since)}`);
	if (s.before !== undefined)
		keys.push(`BEFORE ${imapDate(s.before)}`);
	for (const w of s.words)
		keys.push(`${KEY[s.field]} ${quote(w)}`);
	return `UID SEARCH RETURN (COUNT ALL) CHARSET UTF-8 ${keys.join(" ")}`;
}

/*
 * A sequence set (1:3,7,9:10) as numbers, newest last, keeping at most
 * the last max of them, so that a set of a million cannot be expanded.
 */
export function lastOfSet(set: string, max: number): number[] {
	const out: number[] = [];
	const parts = set.split(",");
	for (let p = parts.length - 1; p >= 0 && out.length < max; p--) {
		const m = /^(\d{1,10})(?::(\d{1,10}))?$/.exec(parts[p]);
		if (m === null)
			throw new ImapError("the IMAP server sent a malformed UID set");
		let a = Number(m[1]);
		let b = m[2] === undefined ? a : Number(m[2]);
		if (a > b)
			[a, b] = [b, a];
		if (a < 1 || b > 0xffffffff)
			throw new ImapError("the IMAP server sent a malformed UID set");
		for (let u = b; u >= a && out.length < max; u--)
			out.push(u);
	}
	return out.sort((x, y) => x - y);
}

/* What UID SEARCH found: the count and the newest UIDs. */
export interface Found {
	count: number;
	uids: number[];
}

/* Reads an ESEARCH or SEARCH response for the command tagged tag. */
export function parseSearch(lines: Line[], tag: string, max: number):
    Found | null {
	for (const l of lines) {
		let m = /^\* ESEARCH(?: \(TAG "([^"]*)"\))?( UID)?(.*)$/i
		    .exec(l.text);
		if (m !== null) {
			if (m[1] !== undefined && m[1] !== tag)
				continue;
			const c = /\bCOUNT (\d{1,10})\b/i.exec(m[3]);
			const a = /\bALL ([0-9:,]{1,4000000})/i.exec(m[3]);
			const count = c === null ? 0 : Number(c[1]);
			const uids = a === null ? [] : lastOfSet(a[1], max);
			return { count: Math.max(count, uids.length), uids };
		}
		m = /^\* SEARCH((?: \d{1,10})*) ?$/i.exec(l.text);
		if (m !== null) {
			const all = m[1].trim() === "" ? [] :
			    m[1].trim().split(" ").map(Number);
			return { count: all.length,
			    uids: all.sort((x, y) => x - y).slice(-max) };
		}
	}
	return null;
}

/* The header fields fetched for each match. */
export const FIELDS = ["SUBJECT", "FROM", "DATE", "MESSAGE-ID",
    "ARCHIVED-AT"];

export interface Hit {
	uid: number;
	headers: { [k: string]: string };
}

/* Unfolds a header block and keeps the first of each field asked for. */
export function parseHeaders(block: string): { [k: string]: string } {
	const out: { [k: string]: string } = {};
	const lines = block.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/);
	for (const l of lines) {
		const m = /^([A-Za-z-]{1,40}):[ \t]*(.*)$/.exec(l);
		if (m === null)
			continue;
		const k = m[1].toLowerCase();
		if (FIELDS.includes(m[1].toUpperCase()) && out[k] === undefined)
			out[k] = m[2].slice(0, 2000);
	}
	return out;
}

/* The FETCH responses: each UID with its header fields. */
export function parseFetch(lines: Line[]): Hit[] {
	const out: Hit[] = [];
	for (const l of lines) {
		if (!/^\* \d{1,10} FETCH \(/i.test(l.text))
			continue;
		const u = /\bUID (\d{1,10})\b/i.exec(l.text);
		if (u === null || l.lits.length === 0)
			continue;
		out.push({ uid: Number(u[1]),
		    headers: parseHeaders(latin1(l.lits[0])) });
	}
	return out;
}

/*
 * Decodes RFC 2047 encoded words (=?charset?B|Q?...?=) and takes out
 * control characters. Text from the server is read as Latin-1 above,
 * so raw UTF-8 in a header is put back together here first.
 */
export function decodeHeader(s: string): string {
	let raw = s;
	try {
		raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false })
		    .decode(Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff));
	} catch {
		/* Not UTF-8: leave it as Latin-1. */
	}
	const words = /=\?([^?\s]{1,40})\?([BbQq])\?([^?\s]{0,1000})\?=/g;
	return raw.replace(/\?=\s+=\?/g, "?==?").replace(words,
	    (all, cs: string, enc: string, text: string) => {
		let bytes: Uint8Array;
		try {
			if (enc === "B" || enc === "b") {
				const bin = atob(text);
				bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
			} else {
				const q = text.replace(/_/g, " ").replace(
				    /=([0-9A-Fa-f]{2})/g, (_m, h: string) =>
				    String.fromCharCode(parseInt(h, 16)));
				bytes = Uint8Array.from(q, (c) => c.charCodeAt(0) & 0xff);
			}
		} catch {
			return all;
		}
		const label = cs.toLowerCase().replace(/\*.*$/, "");
		if (label === "us-ascii" || label === "iso-8859-1" ||
		    label === "latin1")
			return latin1(bytes);
		try {
			return new TextDecoder(label).decode(bytes);
		} catch {
			return all;
		}
	}).replace(/[\x00-\x1f\x7f]+/g, " ").trim();
}

/* The archive's ID for a message, from its Archived-At header. */
export function archiveId(h: { [k: string]: string }, list: string):
    string | null {
	const m = /^<?https:\/\/mailarchive\.ietf\.org\/arch\/msg\/([^/\s>]+)\/([A-Za-z0-9_-]{1,64})\/?>?$/
	    .exec((h["archived-at"] ?? "").trim());
	return m !== null && m[1] === list ? m[2] : null;
}

const enc = new TextEncoder();

/*
 * A session: one command at a time, each answered by untagged lines
 * and then its own tagged one. Anything but OK is an error.
 */
export class Session {
	private n = 0;
	private readonly w: Wire;
	private readonly r: Reader;
	constructor(w: Wire) {
		this.w = w;
		this.r = new Reader(w);
	}

	async greeting(): Promise<void> {
		const l = await this.r.line();
		if (!/^\* (OK|PREAUTH)\b/i.test(l.text))
			throw new ImapError("the IMAP server did not greet us");
	}

	async command(cmd: string): Promise<{ tag: string; lines: Line[] }> {
		const tag = `w${++this.n}`;
		await this.w.write(enc.encode(`${tag} ${cmd}\r\n`));
		const lines: Line[] = [];
		for (;;) {
			const l = await this.r.line();
			if (l.text.startsWith(`${tag} `)) {
				const st = l.text.slice(tag.length + 1);
				if (!/^OK\b/i.test(st))
					throw new ImapError(`the IMAP server said ${
					    st.replace(/[^\x20-\x7e]/g, "?").slice(0, 200)}`);
				return { tag, lines };
			}
			if (l.text.startsWith("+"))
				throw new ImapError("the IMAP server asked for more");
			if (lines.length >= 10000)
				throw new ImapError("the IMAP server sent too many lines");
			lines.push(l);
		}
	}
}

/* Runs one search from start to LOGOUT. */
export async function runSearch(w: Wire, s: Search):
    Promise<{ found: Found; hits: Hit[] }> {
	const ses = new Session(w);
	await ses.greeting();
	await ses.command(`LOGIN anonymous ${quote("whekau")}`);
	try {
		await ses.command(`EXAMINE ${quote(s.folder)}`);
	} catch (e) {
		if (e instanceof ImapError && /\bNO\b/.test(e.message))
			throw new ImapError("no such list on the IMAP server");
		throw e;
	}
	const { tag, lines } = await ses.command(searchCommand(s));
	const found = parseSearch(lines, tag, s.newest);
	if (found === null)
		throw new ImapError("the IMAP server sent no search result");
	let hits: Hit[] = [];
	if (found.uids.length > 0) {
		const r = await ses.command(`UID FETCH ${found.uids.join(",")} ` +
		    `(UID BODY.PEEK[HEADER.FIELDS (${FIELDS.join(" ")})])`);
		hits = parseFetch(r.lines);
	}
	try {
		await ses.command("LOGOUT");
	} catch {
		/* It has what it needs; the server may just hang up. */
	}
	return { found, hits };
}
