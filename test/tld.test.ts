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
import { InputError } from "../src/names.ts";
import { ROOT_DB, RDAP, contact, parseTld, parseTldIndex,
    tld } from "../src/tld.ts";
import { UpstreamError } from "../src/upstream.ts";
import { World, ctx } from "./world.ts";

/* Made-up TLDs, in the shape of IANA's page and RDAP service. */
const row = (a: string, shown: string, status: string, type: string,
    manager: string) => `<tr><td><a href="/domains/root/db/${a}"> ` +
    `${shown} <span class="x"><img alt src="/i.svg"></span> </a></td>` +
    `<td><span class="index-label"> <span><img alt src="/c.svg"></span> ` +
    `${status} </span></td><td><span class="index-label"> ${type} ` +
    `</span></td><td class="col-manager">${manager}</td><td>Latn</td>` +
    "<td>Latin</td><td>en||x</td></tr>";

const INDEX = "<table><thead><tr><th>TLD</th><th>Status</th></tr></thead>" +
    "<tbody>" +
    row("example", ".example", "Active", "Test", "Example Registry &amp; Co") +
    row("xn--zckzah", ".テスト <span class=\"tld-script-pill\">Katakana" +
    "</span> <br> <span class=\"muted tld-alabel\">xn--zckzah</span>",
    "Active", "Test", "Example Registry &amp; Co") +
    row("gone", ".gone", "Retired", "Generic", "Not Applicable") +
    "</tbody></table>";

const card = (fn: string, extra: unknown[] = []) => ["vcard", [
    ["version", {}, "text", "4.0"], ["fn", {}, "text", fn], ...extra]];

const RECORD = {
	objectClassName: "domain",
	ldhName: "example",
	nameservers: [
		{ ldhName: "a.example.net", ipAddresses: { v4: ["192.0.2.1"],
		    v6: ["2001:db8::1"] } },
		{ ldhName: "b.example.org" },
	],
	secureDNS: { delegationSigned: true, dsData: [{ keyTag: 12345,
	    algorithm: 13, digestType: 2, digest: "abcdef 0123 " }] },
	status: ["active"],
	entities: [
		{ roles: ["technical"], vcardArray: card("Tech Person",
		    [["org", {}, "text", "Example Registry"],
		    ["email", {}, "text", "tech@example.net"]]) },
		{ roles: ["registrant"], vcardArray: card("Example Registry",
		    [["org", {}, "text", "Example Registry"],
		    ["adr", { label: "1 Example Street\nExampleton" }, "text",
		    ["", "", "", "", "", "", ""]]]) },
		{ roles: ["administrative"], vcardArray: card("Admin Person",
		    [["tel", { type: ["work"] }, "text", "+1 555 0100"]]) },
		"junk", { roles: "nonsense" },
	],
	events: [{ eventAction: "registration",
	    eventDate: "2001-02-03T00:00:00+00:00" },
	    { eventAction: "last changed", eventDate: "not a date" }],
	links: [
		{ title: "Registration URL", href: "https://registry.example/" },
		{ title: "RDAP Server", href: "https://rdap.example/" },
		{ rel: "self", href: `${RDAP}/domain/example` },
	],
};

function tldWorld(): World {
	return new World()
	    .set(ROOT_DB, { body: INDEX, type: "text/html" })
	    .json(`${RDAP}/domain/example`, RECORD)
	    .json(`${RDAP}/domain/xn--zckzah`, { ldhName: "xn--zckzah",
	    secureDNS: { delegationSigned: false } })
	    .set(`${RDAP}/domain/broken`, "{");
}

test("naming a TLD", () => {
	assert.equal(parseTld("com"), "com");
	assert.equal(parseTld(" .NL. "), "nl");
	assert.equal(parseTld("テスト"), "xn--zckzah");
	assert.equal(parseTld("XN--ZCKZAH"), "xn--zckzah");
	for (const bad of [1, "", ".", "a.b", "-a", "a-", "a_b", "a/b",
	    "a?b", "x".repeat(64), "%2e"])
		assert.throws(() => parseTld(bad), InputError, JSON.stringify(bad));
});

test("the root zone database's index", () => {
	assert.deepEqual(parseTldIndex(INDEX), [
	    { alabel: "example", ulabel: "example", status: "Active",
	      type: "Test", manager: "Example Registry & Co" },
	    { alabel: "xn--zckzah", ulabel: "テスト", status: "Active",
	      type: "Test", manager: "Example Registry & Co" },
	    { alabel: "gone", ulabel: "gone", status: "Retired",
	      type: "Generic", manager: "Not Applicable" }]);
	/* Entities decoded once: "&amp;lt;" is the text "&lt;". */
	assert.equal(parseTldIndex(row("odd", ".odd", "Active", "Generic",
	    "A &amp;lt;b&amp;gt; &amp;amp; &lt;C&gt;"))[0].manager,
	    "A &lt;b&gt; &amp; <C>");
	for (const bad of ["../x", "-x", "x-", "a".repeat(64)])
		assert.deepEqual(parseTldIndex(`<tr><td><a href="/domains/root/db/` +
		    `${bad}">x</a></td><td>A</td><td>T</td><td>M</td></tr>`), [],
		    bad);
});

test("iana_tld: one TLD's record", async () => {
	const out = await tld(ctx(tldWorld()), { tld: ".EXAMPLE" });
	assert.equal(out, [
	    ".example: Test, Active",
	    "https://www.iana.org/domains/root/db/example.html",
	    "Registered 2001-02-03",
	    "Manager: Example Registry; 1 Example Street, Exampleton",
	    "Administrative: Admin Person; +1 555 0100",
	    "Technical: Tech Person; Example Registry; tech@example.net",
	    "Registry website: https://registry.example/",
	    "Registry RDAP: https://rdap.example/",
	    "",
	    "Name servers:",
	    "  a.example.net  192.0.2.1, 2001:db8::1",
	    "  b.example.org",
	    "",
	    "DS:",
	    "  example. DS 12345 13 2 ABCDEF0123",
	].join("\n"));
	const idn = await tld(ctx(tldWorld()), { tld: "テスト" });
	assert.match(idn, /^\.テスト \(xn--zckzah\): Test, Active\n/);
	assert.match(idn, /\nDS: none; the delegation is not signed\.$/);
});

test("iana_tld: retired, unknown and broken", async () => {
	assert.match(await tld(ctx(tldWorld()), { tld: "gone" }),
	    /^\.gone: Generic, Retired\n[^]*Manager: Not Applicable\n\nIANA's RDAP service has no delegation record for it, as it is retired\.$/);
	await assert.rejects(tld(ctx(tldWorld()), { tld: "nope" }),
	    /\.nope is not in IANA's root zone database/);
	await assert.rejects(tld(ctx(tldWorld()), { tld: "broken" }),
	    UpstreamError);
	const w = new World().set(ROOT_DB, "<html>new</html>");
	await assert.rejects(tld(ctx(w), { tld: "example" }), /changed shape/);
});

test("iana_tld: finding TLDs", async () => {
	const out = await tld(ctx(tldWorld()), { query: "test  co" });
	assert.equal(out, "2 of 3 TLDs match:\n\n" +
	    ".example  Test  Active  Example Registry & Co\n" +
	    ".テスト (xn--zckzah)  Test  Active  Example Registry & Co");
	assert.match(await tld(ctx(tldWorld()), { query: ".gone" }),
	    /^1 of 3 TLDs match:\n\n\.gone  Generic  Retired/);
	assert.match(await tld(ctx(tldWorld()), { query: "test", limit: 1 }),
	    /^2 of 3 TLDs match; the first 1:\n\n\.example /);
	assert.match(await tld(ctx(tldWorld()), { query: "zzz" }),
	    /^No TLD matches "zzz" \(3 in/);
	for (const bad of [{}, { tld: "a", query: "b" }, { query: "" },
	    { tld: "example", limit: 5 },
	    { query: 1 }, { query: "a", limit: 0 }, { tld: 3 }])
		await assert.rejects(tld(ctx(tldWorld()), bad), InputError,
		    JSON.stringify(bad));
});

test("contacts read defensively", () => {
	assert.equal(contact({}), "");
	assert.equal(contact({ vcardArray: "x" }), "");
	assert.equal(contact({ vcardArray: ["vcard", [["fn", {}, "text", 3],
	    ["email", null, "text", " a@b "], "junk"]] }), "a@b");
});
