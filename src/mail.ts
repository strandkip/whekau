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
 * ietf_mail: the IETF's mail archive, read through the pages it offers
 * to anyone without JavaScript, and which its robots.txt leaves open:
 * the list of lists (/arch/browse/), each list's month by date or by
 * thread (/arch/browse/static/LIST/[thread/]YYYY-MM/), and each message
 * (/arch/msg/LIST/ID/), which the archive has already decoded. Not its
 * search, which robots.txt rules out and a browser challenge guards;
 * the search API needs a key the IETF issues (decision 0007).
 */

import { InputError } from "./names.ts";
import { type Args, type Ctx, oneOf } from "./tools.ts";
import { checkWindow, framed, page, stripTags } from "./text.ts";
import { TTL, UpstreamError } from "./upstream.ts";
import { FOLDER, type Field, ImapError, archiveId, decodeHeader,
    runSearch } from "./imap.ts";
import { TEXT_WINDOW_DAYS } from "./limits.ts";

export const MAILARCH = "https://mailarchive.ietf.org";

const LIST = /^[a-z0-9][a-z0-9._+-]{0,63}$/;
const MSGID = /^[A-Za-z0-9_-]{1,64}$/;
const MONTH = /^(\d{4})-(\d{2})$/;

const MONTHS = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];

/*
 * The entities the archive writes, decoded in one pass, so that
 * "&amp;lt;" becomes "&lt;" and goes no further.
 */
const NAMED: { [k: string]: string } = { amp: "&", lt: "<", gt: ">",
    quot: "\"", apos: "'", nbsp: " " };

export function decode(s: string): string {
	return s.replace(/&(#[0-9]{1,7}|#x[0-9a-f]{1,6}|[a-z]+);/gi,
	    (m, e: string) => {
		if (e[0] === "#") {
			const n = e[1] === "x" || e[1] === "X" ?
			    parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
			return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ?
			    String.fromCodePoint(n) : "\ufffd";
		}
		return NAMED[e.toLowerCase()] ?? m;
	    });
}

/* Text from a fragment of HTML that is not preformatted. */
function flow(html: string): string {
	const s = html.replace(/\s+/g, " ");
	/* No tag is left after the last ">", as in stripTags(). */
	const end = s.lastIndexOf(">") + 1;
	return decode(stripTags(s.slice(0, end)
	    .replace(/<br\s*\/?>/gi, "\n")
	    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote|table|ul|ol)>/gi, "\n")
	    .replace(/<(?:p|div|li|tr|h[1-6]|blockquote|hr)\b[^>]*>/gi, "\n"))
	    + s.slice(end))
	    .replace(/(?<![ \t])[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n");
}

/* Text from a message's payload: text parts in <pre>, HTML parts not. */
export function payloadText(html: string): string {
	const out: string[] = [];
	const re = /<pre\b[^>]*>([^]*?)<\/pre>/gi;
	/* A <pre> after the last </pre> is never closed. */
	let end = 0;
	for (const m of html.matchAll(/<\/pre>/gi))
		end = m.index + m[0].length;
	const closed = html.slice(0, end);
	let last = 0;
	for (let m = re.exec(closed); m !== null; m = re.exec(closed)) {
		out.push(flow(html.slice(last, m.index)));
		out.push("\n" + decode(stripTags(m[1])) + "\n");
		last = m.index + m[0].length;
	}
	out.push(flow(html.slice(last)));
	return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}

export function parseList(v: unknown, name = "list"): string {
	if (typeof v !== "string")
		throw new InputError(`${name} must be a string`);
	const s = v.trim().toLowerCase();
	if (!LIST.test(s))
		throw new InputError(`${name} must be a list's name, such as ` +
		    "dnsop or ietf-announce");
	return s;
}

export function currentMonth(d = new Date()): string {
	return `${d.getUTCFullYear()}-` +
	    String(d.getUTCMonth() + 1).padStart(2, "0");
}

export function parseMonth(v: unknown, now = new Date()): string {
	if (v === undefined)
		return currentMonth(now);
	const m = typeof v === "string" ? MONTH.exec(v.trim()) : null;
	const y = m !== null ? Number(m[1]) : 0;
	const n = m !== null ? Number(m[2]) : 0;
	if (m === null || y < 1980 || n < 1 || n > 12 ||
	    `${m[1]}-${m[2]}` > currentMonth(now))
		throw new InputError("month must be YYYY-MM, such as 2026-12, " +
		    "and not in the future");
	return `${m[1]}-${m[2]}`;
}

function monthName(ym: string): string {
	const [y, m] = ym.split("-");
	return `${MONTHS[Number(m) - 1]} ${y}`;
}

/* A message by its archive URL, or by its ID and the list's name. */
export function parseMessage(v: unknown, list: unknown):
    { list: string; id: string } {
	if (typeof v !== "string")
		throw new InputError("message must be a string");
	const s = v.trim().replace(/^<|>$/g, "");
	const u = /^(?:https?:\/\/mailarchive\.ietf\.org)?\/arch\/msg\/([^/?#]+)\/([^/?#]+)\/?(?:[?#].*)?$/i
	    .exec(s);
	if (u !== null) {
		if (list !== undefined)
			throw new InputError("give list or a message URL, not both");
		const id = u[2];
		if (!MSGID.test(id))
			throw new InputError("that URL's message ID is not one the " +
			    "archive uses");
		return { list: parseList(u[1], "the URL's list"), id };
	}
	if (!MSGID.test(s))
		throw new InputError("message must be an archive URL, such as " +
		    `${MAILARCH}/arch/msg/dnsop/ID/, or an ID with list`);
	if (list === undefined)
		throw new InputError("a message ID needs list too");
	return { list: parseList(list), id: s };
}

export interface Entry {
	id: string;
	subject: string;
	author: string;
	/* Thread view: how far down the thread; date view: 0. */
	depth: number;
	/* Date view: the day's heading, such as "Dec 27 2026". */
	day: string;
}

export interface Index {
	entries: Entry[];
	older: string | null;
	newer: string | null;
}

const ENTRY = /<li\b([^>]*)>\s*<a id="([A-Za-z0-9_-]+)" href="\/arch\/msg\/[^"/]+\/[A-Za-z0-9_-]+\/">([^]*?)<\/a>\s*,\s*<em>([^]*?)<\/em>\s*<\/li>/g;

/*
 * The archive answers a month of a quiet year with a page that sends
 * browsers on to the whole year's index. The year, or null.
 */
export function refreshYear(html: string): string | null {
	const m = /<meta http-equiv="refresh" content="0;\s*URL='\/arch\/browse\/static\/[^'/]+\/(?:thread\/)?(\d{4})\/'"/i
	    .exec(html);
	return m !== null ? m[1] : null;
}

/* Reads a static index, of a month or a year; null if it is not one. */
export function parseIndex(html: string): Index | null {
	const start = html.indexOf("class=\"static-index\"");
	if (start < 0)
		return null;
	const nav = (cls: string) => {
		const m = new RegExp(`<a class="${cls}" href="/arch/browse/` +
		    "static/[^\"]*?(\\d{4}(?:-\\d{2})?)/\">").exec(html);
		return m !== null ? m[1] : null;
	};
	const body = html.slice(start);
	const entries: Entry[] = [];
	const days = [...body.matchAll(/<strong>([^<]{1,40})<\/strong>/g)];
	let di = 0;
	let day = "";
	for (const m of body.matchAll(ENTRY)) {
		while (di < days.length && (days[di].index ?? 0) < (m.index ?? 0))
			day = days[di++][1].trim();
		const d = /depth-(\d{1,3})/.exec(m[1]);
		entries.push({ id: m[2], subject: flow(m[3]).trim(),
		    author: flow(m[4]).trim(), depth: d !== null ? Number(d[1]) : 0,
		    day });
	}
	return { entries, older: nav("previous"), newer: nav("next") };
}

export interface Message {
	subject: string;
	from: string;
	date: string;
	headers: [string, string][];
	body: string;
	attachments: { name: string; url: string }[];
	thread: { id: string; subject: string; author: string; depth: number;
	    current: boolean }[];
	nav: { [k: string]: string };
}

const SHOWN = ["from", "to", "cc", "date", "message-id", "in-reply-to"];

/* Reads one message's page. null if it is not a message page. */
export function parseMessagePage(html: string): Message | null {
	const b = html.indexOf("<div id=\"msg-body\"");
	const p = html.indexOf("<div class=\"msg-payload\">", b);
	const e = html.indexOf("<!-- msg-body -->", p);
	if (b < 0 || p < 0 || e < 0)
		return null;
	const head = html.slice(b, p);
	const one = (re: RegExp, s = head) => {
		const m = re.exec(s);
		return m !== null ? flow(m[1]).trim() : "";
	};
	const subject = one(/<h3>([^]*?)<\/h3>/);
	const from = one(/<span id="msg-from"[^>]*>([^]*?)<\/span>/);
	const date = one(/<span id="msg-date"[^>]*>([^]*?)<\/span>/)
	    .replace(/\s+/g, " ");
	const headers: [string, string][] = [];
	const hp = /<div id="msg-header"[^>]*>\s*<p>([^]*?)<\/p>/.exec(head);
	if (hp !== null)
		for (const line of hp[1].split(/<br\s*\/?>/i)) {
			const t = decode(line.replace(/<[^>]*>/g, "")).trim();
			const c = t.indexOf(":");
			if (c > 0 && SHOWN.includes(t.slice(0, c).toLowerCase()))
				headers.push([t.slice(0, c),
				    t.slice(c + 1).replace(/\s+/g, " ").trim()]);
		}
	let rest = html.slice(p + "<div class=\"msg-payload\">".length, e);
	const attachments: { name: string; url: string }[] = [];
	const al = /<ul class="attachment-list">([^]*?)<\/ul>/.exec(rest);
	if (al !== null) {
		for (const m of al[1].matchAll(/<a href="([^"]*)">([^]*?)<\/a>/g)) {
			let url: string;
			try {
				url = new URL(decode(m[1]), MAILARCH).toString();
			} catch {
				continue;
			}
			attachments.push({ name: flow(m[2]).trim(), url });
		}
		rest = rest.slice(0, al.index) +
		    rest.slice((al.index ?? 0) + al[0].length);
	}
	const thread: Message["thread"] = [];
	const ts = /<ul class="thread-snippet">([^]*?)<\/ul>/.exec(
	    html.slice(e));
	if (ts !== null)
		for (const m of ts[1].matchAll(/<li class="depth-(\d{1,3})([^"]*)"><a href="\/arch\/msg\/[^"/]+\/([A-Za-z0-9_-]+)\/">([^]*?)<\/a>([^]*?)<\/li>/g))
			thread.push({ depth: Number(m[1]),
			    current: /current-msg/.test(m[2]), id: m[3],
			    subject: flow(m[4]).trim(), author: flow(m[5]).trim() });
	const nav: { [k: string]: string } = {};
	for (const k of ["previous-in-list", "next-in-list",
	    "previous-in-thread", "next-in-thread"]) {
		const m = new RegExp(`<a class="nav-link ${k}" href="/arch/msg/` +
		    "[^\"/]+/([A-Za-z0-9_-]+)/\"").exec(html.slice(0, b));
		if (m !== null)
			nav[k] = m[1];
	}
	return { subject, from, date, headers, body: payloadText(rest),
	    attachments, thread, nav };
}

/* Every list in the archive's list of lists: public ones only. */
export function parseLists(html: string): string[] {
	const out = new Set<string>();
	for (const m of html.matchAll(/<a class="browse-link" href="\/arch\/browse\/([^"/]+)\/">/g))
		if (LIST.test(m[1]))
			out.add(m[1]);
	return [...out];
}

function refused(status: number, what: string): never {
	if (status === 403)
		throw new InputError(`${what} is on a private list, which the ` +
		    "archive shows only to its members");
	if (status === 410)
		throw new InputError(`${what} has been removed from the archive`);
	if (status === 404)
		throw new InputError(`${what} is not in the archive`);
	throw new UpstreamError(`the mail archive answered HTTP ${status}`);
}

const shapeChanged = "the mail archive's pages have changed shape, and " +
    "whēkau cannot read them any more";

async function message(ctx: Ctx, a: Args): Promise<string> {
	for (const k of ["month", "view", "match", "find_list", "query",
	    "in", "since", "before"])
		if (a[k] !== undefined)
			throw new InputError(`${k} goes with list, not message`);
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	const { list, id } = parseMessage(a.message, a.list);
	const url = `${MAILARCH}/arch/msg/${list}/${id}/`;
	const r = await ctx.up.get(url, TTL.hourly, "text/html");
	if (r.status !== 200)
		refused(r.status, `message ${id} in ${list}`);
	const m = parseMessagePage(r.body);
	if (m === null)
		throw new UpstreamError(shapeChanged);
	const out = [`Subject: ${m.subject}`];
	const hasFrom = m.headers.some(([k]) => k.toLowerCase() === "from");
	if (!hasFrom && m.from !== "")
		out.push(`From: ${m.from}`);
	for (const [k, v] of m.headers)
		out.push(`${k}: ${v}`);
	out.push(`Archived: ${url}`, "", m.body);
	if (m.attachments.length > 0) {
		out.push("", "Attachments:");
		for (const x of m.attachments)
			out.push(`  ${x.name}  ${x.url}`);
	}
	const label: { [k: string]: string } = {
		"previous-in-thread": "Previous in thread",
		"next-in-thread": "Next in thread",
		"previous-in-list": "Previous by date",
		"next-in-list": "Next by date",
	};
	const navs = Object.keys(label).filter((k) => m.nav[k] !== undefined);
	if (navs.length > 0) {
		out.push("");
		for (const k of navs)
			out.push(`${label[k]}: ${m.nav[k]}`);
	}
	if (m.thread.length > 1) {
		out.push("", "Thread:");
		for (const t of m.thread)
			out.push(`${t.current ? "*" : " "} ${"  ".repeat(
			    Math.min(t.depth, 20))}${t.id}  ${t.subject}  (${t.author})`);
	}
	return framed(`Message ${id} in ${list}, ${m.date}`,
	    page(out.join("\n") + "\n", w.offset, w.length));
}

function words(v: unknown, name: string): string[] {
	if (typeof v !== "string" || v.trim() === "" || v.length > 200)
		throw new InputError(`${name} must be some words to look for`);
	return v.toLowerCase().split(/\s+/).filter((x) => x !== "");
}

async function lists(ctx: Ctx, a: Args): Promise<string> {
	for (const k of ["month", "view", "match", "offset", "length",
	    "query", "in", "since", "before"])
		if (a[k] !== undefined)
			throw new InputError(`${k} goes with list, not find_list`);
	const want = words(a.find_list, "find_list");
	const r = await ctx.up.get(`${MAILARCH}/arch/browse/`, TTL.daily,
	    "text/html");
	if (r.status !== 200)
		throw new UpstreamError(`the mail archive answered HTTP ${r.status}`);
	const all = parseLists(r.body);
	if (all.length === 0)
		throw new UpstreamError(shapeChanged);
	const hits = all.filter((n) => want.every((x) => n.includes(x)));
	if (hits.length === 0)
		return `No public list's name contains ${want.join(" and ")} ` +
		    `(${all.length} lists in the archive).`;
	const shown = hits.slice(0, 200);
	return `${hits.length} of ${all.length} public lists match` +
	    (hits.length > shown.length ? `; the first ${shown.length}` : "") +
	    `:\n\n${shown.join("\n")}\n`;
}

async function month(ctx: Ctx, a: Args): Promise<string> {
	const list = parseList(a.list);
	const ym = parseMonth(a.month);
	const view = oneOf(a.view, "view", ["thread", "date"] as const,
	    "thread");
	const match = a.match !== undefined ? words(a.match, "match") : null;
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	const url = `${MAILARCH}/arch/browse/static/${list}/` +
	    `${view === "thread" ? "thread/" : ""}${ym}/`;
	const ttl = ym === currentMonth() ? TTL.live : TTL.daily;
	let r = await ctx.up.get(url, ttl, "text/html");
	if (r.status !== 200)
		refused(r.status, `the list ${list}`);
	let shown = url;
	let whole: string | null = null;
	const year = refreshYear(r.body);
	if (year !== null) {
		if (year !== ym.slice(0, 4))
			throw new UpstreamError(shapeChanged);
		shown = `${MAILARCH}/arch/browse/static/${list}/` +
		    `${view === "thread" ? "thread/" : ""}${year}/`;
		r = await ctx.up.get(shown, ttl, "text/html");
		if (r.status !== 200)
			refused(r.status, `the list ${list}`);
		whole = year;
	}
	const ix = parseIndex(r.body);
	if (ix === null)
		throw new UpstreamError(shapeChanged);
	if (whole !== null && view === "date") {
		/* The year's index, by date: keep the month's days. */
		const mon = MONTHS[Number(ym.slice(5)) - 1].slice(0, 3);
		ix.entries = ix.entries.filter((x) => x.day.startsWith(mon) &&
		    x.day.endsWith(whole as string));
		whole = null;
	}
	let entries = ix.entries;
	if (match !== null)
		entries = entries.filter((x) => {
			const hay = `${x.subject} ${x.author}`.toLowerCase();
			return match.every((m) => hay.includes(m));
		});
	const out: string[] = [shown];
	if (whole !== null)
		out.push(`The archive groups ${whole}'s few messages into one ` +
		    "index, so this is the whole year.");
	const nav: string[] = [];
	if (ix.older !== null)
		nav.push(`older ${ix.older}`);
	if (ix.newer !== null)
		nav.push(`newer ${ix.newer}`);
	if (nav.length > 0)
		out.push(`Other months: ${nav.join(", ")}.`);
	out.push("");
	if (ix.entries.length === 0)
		out.push(`No messages in ${list} in ${whole ?? monthName(ym)}.`);
	else if (entries.length === 0)
		out.push(`None of its ${ix.entries.length} messages has every ` +
		    "word in its subject or author.");
	else {
		out.push(`To read one, give its ID as message with list ${list}, ` +
		    `or ${MAILARCH}/arch/msg/${list}/ID/.`, "");
		out.push(match !== null ? `${entries.length} of ` +
		    `${ix.entries.length} messages match, as ID, subject and ` +
		    "author:" : `${entries.length} messages, as ID, subject and ` +
		    `author${view === "date" ? ", newest first" : ""}:`, "");
		let day = "";
		for (const x of entries) {
			if (view === "date" && x.day !== day) {
				day = x.day;
				out.push(day);
			}
			const ind = view === "thread" && match === null ?
			    "  ".repeat(Math.min(x.depth, 20)) : "";
			out.push(`  ${ind}${x.id}  ${x.subject}  (${x.author})`);
		}
	}
	const what = view === "thread" ? "threads begun in it, with all " +
	    "their messages" : "by date";
	return framed(`${list}, ${whole ?? monthName(ym)}, ${what}`,
	    page(out.join("\n") + "\n", w.offset, w.length));
}

const DAY = 86400000;

/* A day, YYYY-MM-DD, as milliseconds since the epoch. */
export function parseDay(v: unknown, name: string): number {
	const m = typeof v === "string" ?
	    /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
	const t = m === null ? NaN : Date.UTC(Number(m[1]), Number(m[2]) - 1,
	    Number(m[3]));
	if (m === null || Number.isNaN(t) ||
	    new Date(t).toISOString().slice(0, 10) !== v || Number(m[1]) < 1980)
		throw new InputError(`${name} must be a day, YYYY-MM-DD`);
	return t;
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/*
 * The words of a search: printable ASCII, since the IMAP server is
 * sent them as quoted strings, at most eight, and for text at least
 * three characters each, as shorter ones match almost everything.
 */
export function queryWords(v: unknown, field: Field): string[] {
	if (typeof v !== "string" || v.trim() === "" || v.length > 200)
		throw new InputError("query must be some words to look for");
	if (/[^\x20-\x7e]/.test(v))
		throw new InputError("query can hold only ASCII letters, digits " +
		    "and punctuation: the IMAP server's search is sent them as " +
		    "they are");
	const w = v.trim().split(/\s+/);
	if (w.length > 8)
		throw new InputError("query can have at most eight words");
	if (field === "text" && w.some((x) => x.length < 3))
		throw new InputError("each word of a text search needs at " +
		    "least three characters");
	return w;
}

/* The period a search covers: since and before as days, either unset. */
export function searchWindow(a: Args, field: Field, now = Date.now()):
    { since?: number; before?: number } {
	let since = a.since !== undefined ? parseDay(a.since, "since") :
	    undefined;
	let before = a.before !== undefined ? parseDay(a.before, "before") :
	    undefined;
	if (since !== undefined && before !== undefined && since >= before)
		throw new InputError("since must be before before");
	if (field !== "text")
		return { since, before };
	const span = TEXT_WINDOW_DAYS * DAY;
	if (since === undefined && before === undefined)
		since = Math.floor(now / DAY) * DAY - span;
	else if (since === undefined)
		since = (before as number) - span;
	else if (before === undefined && since + span <= now)
		before = since + span;
	if (before !== undefined && before - (since as number) > span)
		throw new InputError(`a text search can cover at most ` +
		    `${TEXT_WINDOW_DAYS} days; give since and before closer ` +
		    "together, or search the subject or from");
	return { since, before };
}

/* The time one search may take, from connecting to the last line. */
export const SEARCH_TIMEOUT_MS = 30000;

/* The matches shown, newest first. */
export const SEARCH_SHOWN = 50;

/* What a search takes from the hourly budgets: text is the costly one. */
export const SEARCH_COST: { [F in Field]: number } = { subject: 1,
    from: 1, text: 5 };

async function search(ctx: Ctx, a: Args): Promise<string> {
	for (const k of ["month", "view", "match", "message", "find_list"])
		if (a[k] !== undefined)
			throw new InputError(`${k} does not go with query`);
	const list = parseList(a.list);
	const field = oneOf(a.in, "in", ["subject", "from", "text"] as const,
	    "subject");
	const words = queryWords(a.query, field);
	const win = searchWindow(a, field);
	const w = checkWindow(a.offset, a.length, ctx.limits.pageLength,
	    ctx.limits.pageLength * 5);
	if (ctx.imap === undefined)
		throw new UpstreamError("searching is not available here");
	await ctx.up.reserve(SEARCH_COST[field]);
	const s = { folder: FOLDER + list, field, words, newest: SEARCH_SHOWN,
	    since: win.since !== undefined ? day(win.since) : undefined,
	    before: win.before !== undefined ? day(win.before) : undefined };
	let timer: ReturnType<typeof setTimeout> | undefined;
	let wire: Awaited<ReturnType<NonNullable<Ctx["imap"]>>> | undefined;
	let r: Awaited<ReturnType<typeof runSearch>>;
	try {
		const late = new Promise<never>((_, no) => {
			timer = setTimeout(() => no(new UpstreamError(
			    `the search took longer than ${SEARCH_TIMEOUT_MS / 1000} ` +
			    "seconds; give a shorter period" + (field === "text" ?
			    "" : ", or search the subject or from"))),
			    SEARCH_TIMEOUT_MS);
		});
		r = await Promise.race([(async () => {
			wire = await (ctx.imap as NonNullable<Ctx["imap"]>)();
			return runSearch(wire, s);
		})(), late]);
	} catch (e) {
		if (e instanceof ImapError) {
			if (/no such list/.test(e.message))
				throw new InputError(`there is no list ${list} on the ` +
				    "IETF's IMAP server");
			throw new UpstreamError(`searching failed: ${e.message}`);
		}
		if (e instanceof UpstreamError)
			throw e;
		throw new UpstreamError("whēkau could not reach the IETF's IMAP " +
		    "server");
	} finally {
		clearTimeout(timer);
		void (wire as { close(): Promise<void> } | undefined)?.close()
		    .catch(() => {});
	}
	const what = `${field === "text" ? "the text" : `the ${field}`} ` +
	    `having ${words.map((x) => `"${x}"`).join(" and ")}`;
	const period = s.since !== undefined && s.before !== undefined ?
	    `, from ${s.since} to before ${s.before}` : s.since !== undefined ?
	    `, since ${s.since}` : s.before !== undefined ?
	    `, before ${s.before}` : "";
	const out: string[] = [];
	if (r.found.count === 0)
		out.push(`No messages in ${list} with ${what}${period}.`);
	else {
		const rows = r.hits.sort((x, y) => y.uid - x.uid).map((h) => {
			const id = archiveId(h.headers, list) ?? "-";
			const t = Date.parse(h.headers.date ?? "");
			const d = Number.isNaN(t) ? "?" : day(t);
			const subj = decodeHeader(h.headers.subject ?? "");
			const from = decodeHeader(h.headers.from ?? "")
			    .replace(/\s*<[^>]*>\s*$/, "").replace(/^"(.*)"$/, "$1");
			return `  ${id}  ${d}  ${subj}  (${from})`;
		});
		out.push(`${r.found.count} messages in ${list} with ${what}` +
		    `${period}` + (r.found.count > rows.length ? `; the newest ` +
		    `${rows.length}` : "") + ", newest first, as ID, date, " +
		    "subject and author.", `To read one, give its ID as message ` +
		    `with list ${list}.`, "", ...rows);
	}
	if (field === "text" && a.since === undefined && a.before === undefined)
		out.push("", `A text search covers ${TEXT_WINDOW_DAYS} days at ` +
		    "most, here the last; give since or before for another " +
		    "period. Subject and from searches cover the whole list.");
	return framed(`Search of ${list}`,
	    page(out.join("\n") + "\n", w.offset, w.length));
}

/* ietf_mail */
export async function mail(ctx: Ctx, a: Args): Promise<string> {
	const modes = ["message", "list", "find_list"]
	    .filter((k) => a[k] !== undefined);
	if (a.message !== undefined)
		return message(ctx, a);
	if (a.query !== undefined)
		return search(ctx, a);
	for (const k of ["in", "since", "before"])
		if (a[k] !== undefined)
			throw new InputError(`${k} goes with query`);
	if (modes.length !== 1)
		throw new InputError("give list, for a month of its messages; " +
		    "message, for one message; or find_list, to find lists");
	if (a.find_list !== undefined)
		return lists(ctx, a);
	return month(ctx, a);
}
