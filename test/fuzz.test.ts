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
 * Everything a client sends is hostile, and so is everything the IETF
 * sends back, as far as parsing goes. The functions that read either
 * may throw InputError and nothing else, and must finish. Runs a few
 * hundred cases in make test; make fuzz runs WHEKAU_FUZZ of them.
 */

import assert from "node:assert/strict";
import { matchesValue, parseIndex, parseRegistry, recordLine } from "../src/iana.ts";
import { XmlError, parseXml } from "../src/xml.ts";
import { parseTld, parseTldIndex, renderTld } from "../src/tld.ts";
import { decode, parseIndex as parseMailIndex, parseList, parseMessage,
    parseMessagePage, parseMonth, payloadText, refreshYear } from
    "../src/mail.ts";
import { test } from "node:test";
import { erratumRecords } from "../src/errata.ts";
import { requirements, sentences } from "../src/requirements.ts";
import { UpstreamError } from "../src/upstream.ts";
import { unified, wdiffText } from "../src/diff.ts";
import { InputError, anchorUrl, checkAcronym, parseDoc } from
    "../src/names.ts";
import { citedAnchors, withAnchor } from "../src/tools.ts";
import { section, unpaginate } from "../src/text.ts";
import { BODY_00, draft } from "./world.ts";
import { ImapError, Reader, decodeHeader, parseFetch, parseHeaders,
    parseSearch } from "../src/imap.ts";

const N = Number(process.env.WHEKAU_FUZZ ?? "300");

let seed = Number(process.env.WHEKAU_SEED ?? "12345");
function rnd(): number {
	seed = (seed * 1103515245 + 12345) % 2147483648;
	return seed / 2147483648;
}

const PIECES = ["draft-", "rfc", "RFC", "-", "0", "7", "99", "a", "Z",
    ".", "/", "..", "%2f", "?", "#", " ", "\n", "\f", "\u0000", "é", "I-D.",
    "BCP", "W3C.", "DOI.", "[Page 3]", "Internet-Draft  x  y", "1.  ",
    "Appendix ", "<reference anchor=\"", "<strike><font>", "</font>",
    "</strike>", "<pre>", "{{", "}}", "---\n", "normative:\n", "  RFC1:\n",
    "reference.RFC.", ".xml", "\"", "'", "&amp;", "<", ">", "\\"];

function junk(): string {
	let s = "";
	const n = Math.floor(rnd() * 12);
	for (let i = 0; i < n; i++)
		s += PIECES[Math.floor(rnd() * PIECES.length)];
	return s;
}

function onlyInput(f: () => unknown, what: string): void {
	try {
		f();
	} catch (e) {
		assert.ok(e instanceof InputError, `${what}: ${String(e)}`);
	}
}

test("names and anchors throw only InputError", () => {
	for (let i = 0; i < N; i++) {
		const s = junk();
		onlyInput(() => parseDoc(s), JSON.stringify(s));
		onlyInput(() => parseDoc(s, junk()), JSON.stringify(s));
		onlyInput(() => checkAcronym(s), JSON.stringify(s));
		onlyInput(() => {
			const a = anchorUrl(s);
			/* Whatever is accepted stays a path on the right host. */
			const u = new URL(a.url);
			assert.ok(["bib.ietf.org", "datatracker.ietf.org"]
			    .includes(u.host), a.url);
			assert.equal(u.search, "");
			assert.equal(u.hash, "");
			assert.ok(!u.pathname.includes(".."), a.url);
		}, JSON.stringify(s));
	}
});

test("text handling never throws on odd documents", () => {
	const base = draft("00", BODY_00).split("\n");
	for (let i = 0; i < N; i++) {
		const lines = [...base];
		for (let j = 0; j < 5; j++)
			lines.splice(Math.floor(rnd() * lines.length), rnd() < 0.5 ?
			    1 : 0, junk());
		const t = lines.join("\n");
		unpaginate(t);
		onlyInput(() => section(t, junk()), "section");
		onlyInput(() => section(t, "2"), "section 2");
		wdiffText(t);
		withAnchor(t, junk());
		for (const a of citedAnchors(t))
			anchorUrl(a);
		unified(t, base.join("\n"), "a", "b");
	}
});

test("IANA names, the index and the XML reader throw only their own errors", () => {
	const xml = ["<registry id='a'>", "</registry>", "<record>",
	    "</record>", "<value>", "</value>", "1-0x", "<![CDATA[", "]]>",
	    "<!--", "-->", "<?x?>", "&#x", "&#", ";", "<xref type='note' " +
	    "data='1'/>", "<a b='", "'>", "<", ">", "/>", "&lt;"];
	const html = ["<tr class=\"dtable__group\"><td>", "</td></tr>",
	    "<div class=\"reg-title\"><a href=\"/assignments/", "#", "%23",
	    "\">", "</a>", "..", "&amp;", "a-b"];
	const pick = (a: string[]) => {
		let s = "";
		const n = Math.floor(rnd() * 16);
		for (let i = 0; i < n; i++)
			s += rnd() < 0.7 ? a[Math.floor(rnd() * a.length)] : junk();
		return s;
	};
	for (let i = 0; i < N; i++) {
		const s = junk();
		onlyInput(() => {
			const r = parseRegistry(s);
			for (const x of [r.group, r.id ?? "a"])
				assert.ok(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(x) &&
				    !x.includes(".."), JSON.stringify(s));
		}, JSON.stringify(s));
		onlyInput(() => parseRegistry(`https://www.iana.org/assignments/${s}`),
		    JSON.stringify(s));
		for (const e of parseIndex(pick(html)))
			assert.ok(!e.group.includes("..") && !e.group.includes("/"));
		const x = pick(xml);
		try {
			const el = parseXml(x);
			recordLine(el, new Map());
			matchesValue(el, junk(), new Map());
		} catch (e) {
			assert.ok(e instanceof XmlError, `${JSON.stringify(x)}: ${String(e)}`);
		}
	}
});

test("TLD names, the TLD index and RDAP records never escape", () => {
	for (let i = 0; i < N; i++) {
		const s = junk();
		onlyInput(() => {
			const t = parseTld(s);
			assert.ok(/^[a-z0-9-]{1,63}$/.test(t), JSON.stringify(s));
		}, JSON.stringify(s));
		for (const t of parseTldIndex(`<tr><td><a href="/domains/root/db/` +
		    `${s}">${junk()}</a></td><td>${junk()}</td><td>x</td>` +
		    `<td>${junk()}</td></tr>`))
			assert.ok(/^[a-z0-9-]+$/.test(t.alabel));
		/* Any JSON at all renders without throwing. */
		const v: unknown[] = [null, 1, "x", [], {}, { entities: [junk()] },
		    { nameservers: [{ ipAddresses: junk() }] },
		    { secureDNS: { dsData: [{ keyTag: junk() }] } },
		    { events: [{ eventDate: junk() }] },
		    { entities: [{ roles: ["technical"], vcardArray: ["vcard",
		    [[junk(), junk(), "text", junk()]]] }] }];
		renderTld(null, "example", v[Math.floor(rnd() * v.length)]);
	}
});

test("the mail archive's names and pages never escape", () => {
	const shapes = [
		() => `<ul class="static-index"><strong>${junk()}</strong><li ` +
		    `class="depth-${junk()}"><a id="${junk()}" href="/arch/msg/` +
		    `x/${junk()}/">${junk()}</a>, <em>${junk()}</em></li>`,
		() => `<div id="msg-body"><h3>${junk()}</h3><div id="msg-header">` +
		    `<p>${junk()}: ${junk()}<br />${junk()}</p></div><div ` +
		    `class="msg-payload"><pre>${junk()}</pre>${junk()}<ul class=` +
		    `"attachment-list"><a href="${rnd() < 0.2 ? "http://[" : junk()}">${junk()}</a></ul>` +
		    `${junk()}<!-- msg-body --><ul class="thread-snippet"><li ` +
		    `class="depth-1${junk()}"><a href="/arch/msg/x/${junk()}/">` +
		    `${junk()}</a>${junk()}</li></ul>`,
		() => `<meta http-equiv="refresh" content="0;URL='/arch/browse/` +
		    `static/${junk()}/${junk()}/'" />`,
		() => junk(),
	];
	for (let i = 0; i < N; i++) {
		const s = junk();
		onlyInput(() => {
			const l = parseList(s);
			assert.ok(/^[a-z0-9][a-z0-9._+-]*$/.test(l), JSON.stringify(s));
		}, JSON.stringify(s));
		onlyInput(() => parseMessage(s, rnd() < 0.5 ? undefined : junk()),
		    JSON.stringify(s));
		onlyInput(() => parseMonth(s), JSON.stringify(s));
		const h = shapes[Math.floor(rnd() * shapes.length)]();
		decode(h);
		payloadText(h);
		parseMailIndex(h);
		refreshYear(h);
		parseMessagePage(h);
	}
});

test("errata files and requirement texts never escape or hang", () => {
	const recs = [
		() => `{"errata_id": "${junk()}", "doc-id": "RFC9${junk()}", ` +
		    `"section": "${junk()}", "notes": ${JSON.stringify(junk())}}`,
		() => `{"errata_id"${junk()}"doc-id": "RFC9"${junk()}}`,
		() => junk(),
	];
	const KW = ["MUST", "MUST NOT", "SHOULD", "MAY", "OPTIONAL", "BCP 14",
	    "\"MUST\"", ". ", "e.g. ", "\n\n", "2.1.  "];
	for (let i = 0; i < N; i++) {
		const file = "[" + Array.from({ length: 1 + Math.floor(rnd() * 4) },
		    () => recs[Math.floor(rnd() * recs.length)]()).join(", ") + "]";
		try {
			for (const e of erratumRecords(file, 9))
				assert.equal(e.rfc.replace(/^RFC0*/, ""), "9");
		} catch (e) {
			assert.ok(e instanceof UpstreamError, String(e));
		}
		let t = "";
		for (let j = 0; j < 30; j++)
			t += rnd() < 0.4 ? KW[Math.floor(rnd() * KW.length)] : junk();
		sentences(t);
		const r = requirements(t, rnd() < 0.5 ? undefined : ["must"]);
		for (const x of r.items)
			assert.ok(x.keywords.length > 0 && x.text.length > 0);
	}
});

test("the IMAP reader and parsers throw only ImapError", async () => {
	const bits = ["* ", "ESEARCH ", "(TAG \"w3\") ", "UID ", "COUNT ",
	    "ALL ", "1:", "4294967295", ",", "0", "SEARCH", " 7", "FETCH (",
	    "BODY[] ", "{3}\r\n", "{99999999}\r\n", "{2", "}", "\r\n", "\n",
	    "abc", "=?utf-8?B?", "=?x?Q?=E9", "?=", "\u00ff", "\u0000",
	    "Subject: ", "Archived-At: <", "\r\n ", ")"];
	for (let i = 0; i < N; i++) {
		let s = "";
		const n = Math.floor(rnd() * 20);
		for (let j = 0; j < n; j++)
			s += bits[Math.floor(rnd() * bits.length)];
		const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
		let fed = false;
		const r = new Reader({
			read: async () => {
				if (fed)
					return null;
				fed = true;
				return bytes;
			},
			write: async () => {},
			close: async () => {},
		});
		const lines = [];
		try {
			for (let k = 0; k < 50; k++)
				lines.push(await r.line());
		} catch (e) {
			assert.ok(e instanceof ImapError, `${JSON.stringify(s)}: ${e}`);
		}
		try {
			parseSearch(lines, "w3", 5);
		} catch (e) {
			assert.ok(e instanceof ImapError, `${JSON.stringify(s)}: ${e}`);
		}
		parseFetch(lines);
		parseHeaders(s);
		decodeHeader(s);
	}
});
