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
import { MAILARCH, currentMonth, decode, mail, parseIndex, parseList,
    parseMessage, parseMonth, payloadText } from "../src/mail.ts";
import { InputError } from "../src/names.ts";
import { UpstreamError } from "../src/upstream.ts";
import { MemCache, World, ctx } from "./world.ts";

/* Made-up pages, in the shapes the mail archive serves. */
const li = (id: string, subject: string, author: string, depth?: number) =>
    `<li${depth === undefined ? "" : ` class="depth-${depth}"`}>\n` +
    `  <a id="${id}" href="/arch/msg/testing/${id}/">${subject}</a>, ` +
    `<em>${author}</em>\n</li>\n`;

const index = (title: string, items: string, older?: string,
    newer?: string) => `<!DOCTYPE html><html><head><title>${title}` +
    "</title></head><body><h3>testing Discussion Archive</h3>\n" +
    (newer !== undefined ? `[<a class="next" href="/arch/browse/static/` +
    `testing/${newer}/">Newer Messages</a>]\n` : "") +
    (older !== undefined ? `[<a class="previous" href="/arch/browse/` +
    `static/testing/${older}/">Older Messages</a>]\n` : "") +
    "<ul class=\"static-index\" data-static-off-url=\"/arch/browse/" +
    `testing/">\n${items}</ul></body></html>`;

const BY_DATE = index("Date Index - Nov 2026",
    "<strong>Nov 20 2026</strong>\n" +
    li("Ccc3", "[Testing] Re: The plan &amp; the &lt;rest&gt;", "B. Person") +
    li("Bbb2", "[Testing] Re: The plan", "A. Example") +
    "<strong>Nov 02 2026</strong>\n" +
    li("Aaa1", "[Testing] The plan", "A. Example"),
    "2026-10", "2026-12");

const BY_THREAD = index("Thread Index - Nov 2026",
    li("Aaa1", "[Testing] The plan", "A. Example", 0) +
    li("Bbb2", "[Testing] Re: The plan", "B. Person", 1) +
    li("Ccc3", "[Testing] Re: Re: The plan", "A. Example", 2) +
    li("Ddd4", "[Testing] Other", "C. Someone", 0), "2026-10");

const STATIC = `${MAILARCH}/arch/browse/static/testing`;

const MESSAGE = `<html><body>
<nav><ul>
<li><a class="nav-link previous-in-list" href="/arch/msg/testing/Aaa1/">&lt;</a></li>
<li><a class="nav-link next-in-list" href="/arch/msg/testing/Ccc3/">&gt;</a></li>
<li><a class="nav-link next-in-thread" href="/arch/msg/testing/Ccc3/">&gt;</a></li>
</ul></nav>
<div class="msg-detail">
<div id="msg-body" data-message-url="${MAILARCH}/arch/msg/testing/Bbb2/">
<h3>[Testing] Re: The plan</h3>
<p id="msg-info" class="msg-header">
<span id="msg-from" class="pipe">A. Example &lt;a@example.com&gt;</span>
<span id="msg-date" class="pipe">Fri, 20 November  2026 10:00 UTC</span>
</p>
<div id="msg-header" class="msg-header">
<p>
Received: from mx.example.net by mx.example.org<br />
From: A. Example &lt;a@example.com&gt;<br />
To: testing@example.org<br />
Message-Id: &lt;1@example.com&gt;<br />
In-Reply-To: &lt;0@example.com&gt;<br />
X-Mailman-Version: 3<br />
Subject: [Testing] Re: The plan<br />
</p>
</div>
<div class="msg-payload">
<pre class="wordwrap">Hello,

See <a href="https://example.com/x" rel="nofollow">https://example.com/x</a> &amp; reply.
&gt; quoted</pre>
<p>An <b>HTML</b> part.</p><p>Second&nbsp;paragraph.</p>
</div>
<div>
<ul class="attachment-list">
<li><h3><span class="label">Attachment:</span><a href="/arch/msg/testing/Bbb2/2/"> slides.pdf</a></h3></li>
</ul>
</div>
</div> <!-- msg-body -->
<div id="message-thread">
<ul class="thread-snippet">
<li class="depth-0"><a href="/arch/msg/testing/Aaa1/">[Testing] The plan</a>&nbsp;&nbsp;A. Example</li>
<li class="depth-1 current-msg"><a href="/arch/msg/testing/Bbb2/">[Testing] Re: The plan</a>&nbsp;&nbsp;A. Example</li>
</ul>
</div>
</div></body></html>`;

const LISTS = "<ul><li><a class=\"browse-link\" href=\"/arch/browse/" +
    "testing/\">testing</a></li><li><a class=\"browse-link\" " +
    "href=\"/arch/browse/testing-announce/\">testing-announce</a></li>" +
    "<li><a class=\"browse-link\" href=\"/arch/browse/other.old/\">" +
    "other.old</a></li><li><a class=\"browse-link\" href=\"/arch/browse/" +
    "Bad Name/\">x</a></li></ul>";

const run = (w: World, a: object) => mail(ctx(w), a as never);

test("list names", () => {
	assert.equal(parseList(" DNSOP "), "dnsop");
	assert.equal(parseList("itu+ietf"), "itu+ietf");
	assert.equal(parseList("trade.old"), "trade.old");
	for (const bad of ["", "-x", "a/b", "../x", "a b", "x".repeat(65), 3])
		assert.throws(() => parseList(bad), InputError, String(bad));
});

test("months", () => {
	const now = new Date(Date.UTC(2026, 11, 27));
	assert.equal(currentMonth(now), "2026-12");
	assert.equal(parseMonth(undefined, now), "2026-12");
	assert.equal(parseMonth("2026-12", now), "2026-12");
	assert.equal(parseMonth(" 1999-01 ", now), "1999-01");
	for (const bad of ["2027-01", "2026-13", "2026-00", "1979-12",
	    "2026-1", "202612", "2026-12-01", 202612])
		assert.throws(() => parseMonth(bad, now), InputError, String(bad));
});

test("messages by URL or by ID", () => {
	const want = { list: "testing", id: "Bbb2" };
	for (const u of [`${MAILARCH}/arch/msg/testing/Bbb2/`,
	    `${MAILARCH}/arch/msg/testing/Bbb2`,
	    `<${MAILARCH}/arch/msg/testing/Bbb2>`,
	    "http://mailarchive.ietf.org/arch/msg/Testing/Bbb2/#x",
	    "/arch/msg/testing/Bbb2/"])
		assert.deepEqual(parseMessage(u, undefined), want, u);
	assert.deepEqual(parseMessage("Bbb2", "testing"), want);
	assert.throws(() => parseMessage("Bbb2", undefined), /needs list/);
	assert.throws(() => parseMessage(`${MAILARCH}/arch/msg/testing/Bbb2/`,
	    "testing"), /not both/);
	for (const bad of ["https://example.com/arch/msg/testing/Bbb2/",
	    `${MAILARCH}/arch/msg/testing/Bb.b2/`,
	    `${MAILARCH}/arch/msg/testing/Bbb2/download/`, "a b", ""])
		assert.throws(() => parseMessage(bad, undefined), InputError, bad);
});

test("entities are decoded once", () => {
	assert.equal(decode("&amp;lt; &lt; &#x27;&#39; &nbsp;&bogus; &#0; " +
	    "&#xD800; &#x1F989;"), "&lt; < ''  &bogus; \ufffd \ufffd 🦉");
});

test("a message's text, preformatted and HTML parts alike", () => {
	assert.equal(payloadText("<pre class=\"wordwrap\">a  b\n\n" +
	    "<a href=\"https://x.example/\">https://x.example/</a>\n" +
	    "&gt; c</pre>\n<p>One   <i>two</i></p><div>three<br>four</div>"),
	    "a  b\n\nhttps://x.example/\n&gt; c".replace("&gt;", ">") +
	    "\n\nOne two\n\nthree\nfour");
});

test("a month by date", async () => {
	const w = new World().set(`${STATIC}/2026-11/`, BY_DATE);
	const t = await run(w, { list: "testing", month: "2026-11",
	    view: "date" });
	assert.match(t, /^testing, November 2026, by date, /);
	assert.match(t, /Other months: older 2026-10, newer 2026-12\./);
	assert.match(t, /To read one, give its ID as message with list testing, or https:\/\/mailarchive\.ietf\.org\/arch\/msg\/testing\/ID\/\./);
	assert.match(t, /3 messages, as ID, subject and author, newest first:/);
	assert.match(t, /Nov 20 2026\n  Ccc3  \[Testing\] Re: The plan & the <rest>  \(B\. Person\)\n  Bbb2 /);
	assert.match(t, /Nov 02 2026\n  Aaa1  \[Testing\] The plan  \(A\. Example\)/);
});

test("a month by thread, the default", async () => {
	const w = new World().set(`${STATIC}/thread/2026-11/`, BY_THREAD);
	const t = await run(w, { list: "testing", month: "2026-11" });
	assert.match(t, /threads begun in it, with all their messages/);
	assert.match(t, /older 2026-10\.\n/);
	assert.match(t, /\n  Aaa1  .*\n    Bbb2  .*\n      Ccc3  .*\n  Ddd4 /);
});

test("match keeps messages whose subject or author has every word",
    async () => {
	const w = new World().set(`${STATIC}/thread/2026-11/`, BY_THREAD);
	const t = await run(w, { list: "testing", month: "2026-11",
	    match: "PLAN example" });
	assert.match(t, /2 of 4 messages match/);
	assert.match(t, /\n  Aaa1 /);
	assert.match(t, /\n  Ccc3 /);
	assert.doesNotMatch(t, /Bbb2|Ddd4/);
	const none = await run(w, { list: "testing", month: "2026-11",
	    match: "nothing" });
	assert.match(none, /None of its 4 messages has every word/);
});

test("a month of a quiet year is read from the year's index", async () => {
	const refresh = (y: string, thread = "") => "<!DOCTYPE html><html>" +
	    "<head><title>Title</title><meta http-equiv=\"refresh\" " +
	    `content="0;URL='/arch/browse/static/testing/${thread}${y}/'" />` +
	    "</head><body><script>x</script></body></html>";
	const year = index("Date Index - 2015",
	    "<strong>Mar 05 2015</strong>\n" + li("Mmm1", "In March", "A") +
	    "<strong>Feb 01 2015</strong>\n" + li("Fff1", "In February", "B"),
	    undefined, "2016");
	const w = new World()
	    .set(`${STATIC}/2015-03/`, refresh("2015"))
	    .set(`${STATIC}/2015/`, year)
	    .set(`${STATIC}/thread/2015-03/`, refresh("2015", "thread/"))
	    .set(`${STATIC}/thread/2015/`, index("Thread Index - 2015",
	    li("Mmm1", "In March", "A", 0) + li("Fff1", "In February", "B", 0)))
	    .set(`${STATIC}/2014-01/`, refresh("2013"));
	const d = await run(w, { list: "testing", month: "2015-03",
	    view: "date" });
	assert.match(d, /testing, March 2015, by date/);
	assert.match(d, /Mmm1/);
	assert.doesNotMatch(d, /Fff1/);
	assert.match(d, /newer 2016\./);
	const t = await run(w, { list: "testing", month: "2015-03" });
	assert.match(t, /testing, 2015, threads begun/);
	assert.match(t, /groups 2015's few messages into one index/);
	assert.match(t, /Mmm1[^]*Fff1/);
	await assert.rejects(run(w, { list: "testing", month: "2014-01",
	    view: "date" }), UpstreamError);
});

test("a month with no messages", async () => {
	const w = new World().set(`${STATIC}/2001-01/`,
	    index("x", "<li>No messages</li>\n", undefined, "2001-02"));
	const t = await run(w, { list: "testing", month: "2001-01",
	    view: "date" });
	assert.match(t, /No messages in testing in January 2001\./);
});

test("lists that are missing, private or not what they seem", async () => {
	const w = new World()
	    .set(`${STATIC}/thread/2026-11/`, { status: 403, body: "no" })
	    .set(`${STATIC}/thread/2026-10/`, "<html>something else</html>")
	    .set(`${STATIC}/thread/2026-09/`, { status: 418, body: "?" })
	    .set(`${STATIC}/thread/2026-08/`, { status: 410, body: "gone" });
	await assert.rejects(run(w, { list: "nosuch", month: "2026-11" }),
	    /the list nosuch is not in the archive/);
	await assert.rejects(run(w, { list: "testing", month: "2026-11" }),
	    /private list/);
	await assert.rejects(run(w, { list: "testing", month: "2026-10" }),
	    /changed shape/);
	await assert.rejects(run(w, { list: "testing", month: "2026-09" }),
	    /HTTP 418/);
	await assert.rejects(run(w, { list: "testing", month: "2026-08" }),
	    /the list testing has been removed from the archive/);
});

test("this month is kept for minutes, past months for a day", async () => {
	const now = currentMonth();
	const w = new World().set(`${STATIC}/${now}/`, BY_DATE)
	    .set(`${STATIC}/2026-11/`, BY_DATE);
	const c = new MemCache();
	await mail(ctx(w, {}, c), { list: "testing", view: "date" });
	await mail(ctx(w, {}, c), { list: "testing", month: "2026-11",
	    view: "date" });
	if (now !== "2026-11")
		assert.equal(c.m.get(`${STATIC}/${now}/`)?.control,
		    "public, max-age=300");
	assert.equal(c.m.get(`${STATIC}/2026-11/`)?.control,
	    "public, max-age=86400");
});

test("one message", async () => {
	const w = new World().set(`${MAILARCH}/arch/msg/testing/Bbb2/`,
	    MESSAGE);
	const t = await run(w, { message: "Bbb2", list: "testing" });
	assert.match(t, /^Message Bbb2 in testing, Fri, 20 November 2026 10:00 UTC, /);
	assert.match(t, /\nSubject: \[Testing\] Re: The plan\nFrom: A\. Example <a@example\.com>\nTo: testing@example\.org\nMessage-Id: <1@example\.com>\nIn-Reply-To: <0@example\.com>\nArchived: https:\/\/mailarchive\.ietf\.org\/arch\/msg\/testing\/Bbb2\/\n\nHello,\n\nSee https:\/\/example\.com\/x & reply\.\n> quoted\n\nAn HTML part\.\n\nSecond paragraph\.\n/);
	assert.doesNotMatch(t, /Received|Mailman|<a |<p>/);
	assert.match(t, /Attachments:\n  slides\.pdf  https:\/\/mailarchive\.ietf\.org\/arch\/msg\/testing\/Bbb2\/2\/\n/);
	assert.match(t, /\nNext in thread: Ccc3\nPrevious by date: Aaa1\nNext by date: Ccc3\n/);
	assert.doesNotMatch(t, /Previous in thread/);
	assert.match(t, /Thread:\n  Aaa1  \[Testing\] The plan  \(A\. Example\)\n\*   Bbb2 /);
	const part = await run(w, { message: `${MAILARCH}/arch/msg/testing/Bbb2/`,
	    length: 40 });
	assert.match(part, /characters 0 to \d+ of/);
	assert.match(part, /ask again with offset/);
});

test("messages that are missing, private, removed or odd", async () => {
	const m = (id: string) => `${MAILARCH}/arch/msg/testing/${id}/`;
	const w = new World().set(m("Priv"), { status: 403, body: "x" })
	    .set(m("Gone"), { status: 410, body: "x" })
	    .set(m("Odd"), "<html>a login page</html>");
	await assert.rejects(run(w, { message: m("Nope") }),
	    /message Nope in testing is not in the archive/);
	await assert.rejects(run(w, { message: m("Priv") }), /private list/);
	await assert.rejects(run(w, { message: m("Gone") }), /removed/);
	await assert.rejects(run(w, { message: m("Odd") }), /changed shape/);
});

test("finding lists by name", async () => {
	const w = new World().set(`${MAILARCH}/arch/browse/`, LISTS);
	const t = await run(w, { find_list: "TESTING" });
	assert.match(t, /^2 of 3 public lists match:\n\ntesting\ntesting-announce\n$/);
	assert.match(await run(w, { find_list: "nothing here" }),
	    /No public list's name contains nothing and here \(3 lists/);
	const empty = new World().set(`${MAILARCH}/arch/browse/`, "<html></html>");
	await assert.rejects(run(empty, { find_list: "x" }), /changed shape/);
});

test("arguments that do not go together", async () => {
	const w = new World();
	for (const [a, re] of [
		[{}, /give list/],
		[{ list: "testing", find_list: "x" }, /give list/],
		[{ message: "Bbb2", list: "testing", month: "2026-11" },
		    /month goes with list/],
		[{ message: "Bbb2", list: "testing", find_list: "x" },
		    /find_list goes with list/],
		[{ find_list: "x", offset: 10 }, /offset goes with list/],
		[{ find_list: "" }, /some words/],
		[{ list: "testing", view: "tree" }, /view must be one of/],
		[{ list: "testing", match: " " }, /some words/],
		[{ list: "testing", month: "2099-01" }, /not in the future/],
	] as [object, RegExp][])
		await assert.rejects(run(w, a), re, JSON.stringify(a));
	assert.equal(w.asked.length, 0);
});

test("an index that is not one", () => {
	assert.equal(parseIndex("<html><body>hello</body></html>"), null);
	assert.deepEqual(parseIndex(index("x", "")),
	    { entries: [], older: null, newer: null });
});
