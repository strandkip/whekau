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
import { IANA, matchesValue, numbers, parseIndex, parseRegistry, recordLine,
    registry, search } from "../src/iana.ts";
import { InputError } from "../src/names.ts";
import { UpstreamError } from "../src/upstream.ts";
import { XmlError, parseXml } from "../src/xml.ts";
import { World, ctx } from "./world.ts";

/*
 * Made-up registries in IANA's format, so that no registry is copied
 * here: a group of two, and a group that is one registry.
 */
const GROUP = `<?xml version='1.0' encoding='UTF-8'?>
<?xml-stylesheet type="text/xsl" href="example-parameters.xsl"?>
<registry xmlns="http://www.iana.org/assignments" id="example-parameters">
  <title>Example Parameters</title>
  <updated>2026-12-01</updated>
  <registry id="example-parameters-1">
    <title>Example Widget Types</title>
    <xref type="rfc" data="rfc9999"/>
    <registration_rule>Expert Review</registration_rule>
    <expert>Pat Example</expert>
    <note>See <xref type="rfc" data="rfc9998">Section 3</xref> &amp; more.</note>
    <range>
      <value>0-255</value>
      <registration_rule>IETF Review</registration_rule>
    </range>
    <record>
      <value>0</value>
      <name>Reserved</name>
      <xref type="rfc" data="rfc9999"/>
    </record>
    <record date="2026-01-01">
      <value>1</value>
      <name>WIDGET</name>
      <description>A widget<xref type="note" data="1"/></description>
      <xref type="person" data="Pat_Example"/>
      <xref type="draft" data="draft-example-widgets-02"/>
    </record>
    <record>
      <value>2-254</value>
      <description>Unassigned</description>
    </record>
    <record>
      <value>0xff</value>
      <name>LAST</name>
      <description><![CDATA[the <last> one]]></description>
    </record>
    <footnote anchor="1">Widgets are made up.</footnote>
    <footnote anchor="2">Not cited by any record.</footnote>
  </registry>
  <registry id="gadgets">
    <title>Example Gadget Flags</title>
    <record>
      <bit>0</bit>
      <name>G</name>
      <description>The &#x47; flag</description>
    </record>
  </registry>
  <people>
    <person id="Pat_Example">
      <name>Pat Example</name>
      <uri>mailto:pat&amp;example.com</uri>
    </person>
  </people>
</registry>
`;

const SINGLE = `<?xml version='1.0' encoding='UTF-8'?>
<registry xmlns="http://www.iana.org/assignments" id="example-ports">
  <title>Example Ports</title>
  <updated>2026-11-30</updated>
  <file type="json">https://data.iana.org/example/ports.json</file>
  <record>
    <name>thing</name>
    <protocol>tcp</protocol>
    <number>853</number>
  </record>
</registry>
`;

/* A group whose entries are in a file of their own, as for language tags. */
const FILED = `<registry id="example-tags"><title>Tags</title>
<file type="legacy">example-tags</file>
<registry id="example-tags-1"><title>Tags</title>
<expert>Pat Example</expert></registry>
<registry id="prefixes"><title>Prefixes</title>
<record><prefix>192/8</prefix><designation>Example</designation></record>
</registry></registry>`;

const INDEX = `<html><body><table><tbody>
<tr class="dtable__group" id="index_E"><td colspan="2">Example Parameters &amp; Things</td></tr>
<tr><td class="reg-cell" colspan="2"><div class="reg-grid"><div class="reg-title"><a href="/assignments/example-parameters#example-parameters-1">Example Widget Types</a></div><div class="reg-doc"><a href="/go/rfc9999">RFC 9999</a></div></div></td></tr>
<tr><td class="reg-cell" colspan="2"><div class="reg-grid"><div class="reg-title"><a href="/assignments/example-parameters#gadgets">Example Gadget Flags</a></div></div></td></tr>
<tr class="dtable__group"><td colspan="2">Example Ports</td></tr>
<tr><td class="reg-cell" colspan="2"><div class="reg-grid"><div class="reg-title"><a href="/assignments/example-ports">Example Ports</a></div></div></td></tr>
<tr><td class="reg-cell" colspan="2"><div class="reg-grid"><div class="reg-title"><a href="/assignments/odd%23bit">Odd</a></div></div></td></tr>
</tbody></table></body></html>`;

function ianaWorld(): World {
	return new World()
	    .set(`${IANA}/protocols`, { body: INDEX, type: "text/html" })
	    .set(`${IANA}/assignments/example-parameters/` +
	    "example-parameters.xml", GROUP)
	    .set(`${IANA}/assignments/example-ports/example-ports.xml`,
	    SINGLE)
	    .set(`${IANA}/assignments/example-tags/example-tags.xml`, FILED)
	    .set(`${IANA}/assignments/broken/broken.xml`, "<registry><x>");
}

test("the XML reader", () => {
	const r = parseXml(GROUP);
	assert.equal(r.name, "registry");
	assert.equal(r.attrs.id, "example-parameters");
	const x = parseXml("<a b='1' c=\"&lt;&#65;&#x42;\">t&amp;u<![CDATA[<v>]]><!-- w --><e/></a>");
	assert.deepEqual(x, { name: "a", attrs: { b: "1", c: "<AB" },
	    children: ["t&u<v>", { name: "e", attrs: {}, children: [] }] });
	for (const bad of ["", "<a>", "<a></b>", "<a/><b/>", "<a b=1/>",
	    "<a b='1' b='2'/>", "<a>&nope;</a>", "<a>&#0;</a>", "<a>&amp</a>",
	    "x<a/>", "<!DOCTYPE a [<!ENTITY e 'x'>]><a/>", "<a><!-- </a>",
	    "<a><![CDATA[</a>", "<a b='1'c='2'/>", "<a>&#xd800;</a>",
	    "<" + "a>".repeat(100)])
		assert.throws(() => parseXml(bad), XmlError, JSON.stringify(bad));
	assert.throws(() => parseXml("<a>".repeat(65) + "</a>".repeat(65)),
	    /nested too deeply/);
	assert.doesNotThrow(() => parseXml("<a>".repeat(64) +
	    "</a>".repeat(64)));
});

test("naming a registry", () => {
	assert.deepEqual(parseRegistry("dns-parameters"),
	    { group: "dns-parameters", id: null });
	assert.deepEqual(parseRegistry(" dns-parameters#dns-parameters-4 "),
	    { group: "dns-parameters", id: "dns-parameters-4" });
	assert.deepEqual(parseRegistry("dns-parameters/dns-parameters-4"),
	    { group: "dns-parameters", id: "dns-parameters-4" });
	assert.deepEqual(parseRegistry("https://www.iana.org/assignments/" +
	    "dns-parameters/dns-parameters.xhtml#dns-parameters-6"),
	    { group: "dns-parameters", id: "dns-parameters-6" });
	assert.deepEqual(parseRegistry("https://www.iana.org/assignments/" +
	    "ip-over-IEEE1394"), { group: "ip-over-IEEE1394", id: null });
	for (const bad of [1, "", "../etc", "a/b/c", "a b", "a?b", "a#b#c",
	    "-a", "a..b", "a%2fb", "https://example.com/assignments/x",
	    "https://www.iana.org/assignments/", "x".repeat(101)])
		assert.throws(() => parseRegistry(bad), InputError,
		    JSON.stringify(bad));
});

test("the index of registries", () => {
	assert.deepEqual(parseIndex(INDEX), [
	    { group: "example-parameters", id: "example-parameters-1",
	      title: "Example Widget Types",
	      groupTitle: "Example Parameters & Things" },
	    { group: "example-parameters", id: "gadgets",
	      title: "Example Gadget Flags",
	      groupTitle: "Example Parameters & Things" },
	    { group: "example-ports", id: "example-ports",
	      title: "Example Ports", groupTitle: "Example Ports" },
	    { group: "odd", id: "bit", title: "Odd",
	      groupTitle: "Example Ports" }]);
});

test("the index's entities are decoded once", () => {
	const e = parseIndex("<tr class=\"dtable__group\"><td>G &amp;lt;x&amp;gt;" +
	    "</td></tr><div class=\"reg-title\"><a href=\"/assignments/g\">" +
	    "T &amp;amp; &lt;U&gt;</a>");
	assert.equal(e[0].groupTitle, "G &lt;x&gt;");
	assert.equal(e[0].title, "T &amp; <U>");
});

test("iana_search", async () => {
	const out = await search(ctx(ianaWorld()), { query: "Example  FLAGS" });
	assert.match(out, /^1 of 4 IANA registries match:\n\nexample-parameters#gadgets  Example Gadget Flags  \(Example Parameters & Things\)\n/);
	const all = await search(ctx(ianaWorld()), { query: "example",
	    limit: 2 });
	assert.match(all, /^4 of 4 IANA registries match; the first 2:/);
	/* A group of one is named by the group alone. */
	assert.match(await search(ctx(ianaWorld()), { query: "ports" }),
	    /\nexample-ports  Example Ports\n/);
	assert.match(await search(ctx(ianaWorld()), { query: "nothing" }),
	    /^No IANA registry has "nothing"/);
	for (const bad of [{}, { query: " " }, { query: 3 },
	    { query: "x".repeat(201) }, { query: "x", limit: 0 }])
		await assert.rejects(search(ctx(ianaWorld()), bad), InputError);
	const w = new World().set(`${IANA}/protocols`, "<html>new</html>");
	await assert.rejects(search(ctx(w), { query: "x" }),
	    /changed shape/);
});

test("iana_registry: a group lists its registries", async () => {
	const out = await registry(ctx(ianaWorld()),
	    { registry: "example-parameters" });
	assert.match(out, /^IANA example-parameters, [0-9]+ characters\n\nExample Parameters \(example-parameters\), updated 2026-12-01\nhttps:\/\/www\.iana\.org\/assignments\/example-parameters\/example-parameters\.xhtml\n\n2 registries:\n  example-parameters#example-parameters-1  Example Widget Types  \(4 records\)\n  example-parameters#gadgets  Example Gadget Flags  \(1 record\)\n/);
});

test("iana_registry: one registry, whole", async () => {
	const out = await registry(ctx(ianaWorld()),
	    { registry: "example-parameters#example-parameters-1" });
	assert.match(out, /\nExample Widget Types \(example-parameters#example-parameters-1\), updated 2026-12-01\nhttps:\/\/www\.iana\.org\/assignments\/example-parameters\/example-parameters\.xhtml#example-parameters-1\nReference: RFC 9999\nRegistration: Expert Review\nExpert: Pat Example\nNote: See Section 3 \(RFC 9998\) & more\.\nRanges:\n  value: 0-255 \| registration_rule: IETF Review\n\n4 records:\nvalue: 0 \| name: Reserved \| reference: RFC 9999\nvalue: 1 \| name: WIDGET \| description: A widget\[note 1\] \| reference: \[Pat Example\], draft-example-widgets-02\nvalue: 2-254 \| description: Unassigned\nvalue: 0xff \| name: LAST \| description: the <last> one\n\nNotes:\n  \[note 1\] Widgets are made up\.\n  \[note 2\] Not cited/);
	/* A group of one registry reads as that registry. */
	const one = await registry(ctx(ianaWorld()),
	    { registry: "example-ports" });
	assert.match(one, /Example Ports \(example-ports\), updated 2026-11-30\n/);
	assert.match(one, /Entries: in a file of their own, https:\/\/data\.iana\.org\/example\/ports\.json/);
	assert.match(one, /1 record:\nname: thing \| protocol: tcp \| number: 853\n/);
});

test("iana_registry: looking up values", async () => {
	const look = (a: object) => registry(ctx(ianaWorld()),
	    { registry: "example-parameters#example-parameters-1", ...a });
	assert.match(await look({ value: 1 }), /, 1 matching record,[^]*\n1 of 4 records match:\nvalue: 1 \| name: WIDGET[^\n]*\n\nNotes:\n  \[note 1\] Widgets are made up\.\n$/);
	/* Only the notes the matching records cite. */
	assert.doesNotMatch(await look({ value: 1 }), /note 2/);
	assert.match(await look({ value: "0x01" }), /\nvalue: 1 \| name: WIDGET/);
	assert.match(await look({ value: 77 }), /\n1 of 4 records match:\nvalue: 2-254 \| description: Unassigned\n/);
	assert.match(await look({ value: 255 }), /\nvalue: 0xff \| name: LAST/);
	/* A range asked for must lie inside the record's. */
	assert.match(await look({ value: "3-10" }), /\nvalue: 2-254 \| description: Unassigned\n/);
	assert.match(await look({ value: "250-300" }), /0 of 4 records match/);
	assert.match(await look({ value: "widget" }), /\nvalue: 1 \| name: WIDGET/);
	assert.match(await look({ value: "nothing" }), /0 of 4 records match:\n\(none\)\n/);
	assert.match(await look({ match: "MADE-UP" }), /0 of 4/);
	assert.match(await look({ match: "<LAST> ONE" }), /1 of 4 records match:\nvalue: 0xff/);
	/* Across a group, only the registries with matches. */
	const g = await registry(ctx(ianaWorld()),
	    { registry: "example-parameters", value: 0 });
	assert.match(g, /, 2 matching records,/);
	assert.match(g, /Example Widget Types[^]*value: 0 \| name: Reserved[^]*Example Gadget Flags[^]*bit: 0 \| name: G \| description: The G flag/);
	assert.match(await registry(ctx(ianaWorld()), { registry:
	    "example-parameters", value: 999 }),
	    /^No record in example-parameters matches value 999, in any of its 2 registries\.$/);
	for (const bad of [{ value: 1.5 }, { value: "" }, { value: true },
	    { match: "" }, { match: 3 }, { value: "x".repeat(201) }])
		await assert.rejects(look(bad), InputError, JSON.stringify(bad));
});

test("iana_registry: entries kept elsewhere, and prefixes", async () => {
	const t = await registry(ctx(ianaWorld()),
	    { registry: "example-tags#example-tags-1" });
	assert.match(t, /Entries: in a file of their own, https:\/\/www\.iana\.org\/assignments\/example-tags\/example-tags, which/);
	/* A registry with records of its own does not inherit the file. */
	const p = await registry(ctx(ianaWorld()),
	    { registry: "example-tags#prefixes", value: "192/8" });
	assert.doesNotMatch(p, /Entries:/);
	assert.match(p, /1 of 1 records match:\nprefix: 192\/8 \| designation: Example\n/);
});

test("iana_registry: what is not there", async () => {
	await assert.rejects(registry(ctx(ianaWorld()), { registry: "nope" }),
	    /IANA has no registry nope; iana_search/);
	await assert.rejects(registry(ctx(ianaWorld()),
	    { registry: "example-parameters#nope" }),
	    /example-parameters has no registry nope/);
	await assert.rejects(registry(ctx(ianaWorld()), { registry: "broken" }),
	    UpstreamError);
	await assert.rejects(registry(ctx(ianaWorld()), {}), InputError);
});

test("iana_registry: pieces at a time", async () => {
	const out = await registry(ctx(ianaWorld(), { pageLength: 1000 }),
	    { registry: "example-parameters#example-parameters-1",
	    length: 200 });
	assert.match(out, /characters 0 to [0-9]+ of [0-9,]+[^]*ask again with offset/);
});

test("TLS's two-byte values", () => {
	const rec = (v: string) => parseXml(`<record><value>${v}</value></record>`);
	const p = new Map<string, string>();
	assert.deepEqual(numbers("0x13,0x01"), [0x1301n, 0x1301n]);
	assert.deepEqual(numbers("0x00,0x1C-1D"), [0x1cn, 0x1dn]);
	assert.deepEqual(numbers("0xC0,*"), [0xc000n, 0xc0ffn]);
	assert.equal(numbers("0x13,0x01,0x02"), null);
	assert.ok(matchesValue(rec("0x13,0x01"), "4865", p));
	assert.ok(matchesValue(rec("0x13,0x01"), "0x1301", p));
	assert.ok(matchesValue(rec("0x13,0x01"), "0x13,0x01", p));
	assert.ok(!matchesValue(rec("0x13,0x01"), "1", p));
	assert.ok(!matchesValue(rec("0x13,0x01"), "0x13", p));
	assert.ok(matchesValue(rec("0x00,0x1C-1D"), "0x00,0x1D", p));
	assert.ok(!matchesValue(rec("0x00,0x1C-1D"), "0x00,0x1E", p));
	assert.ok(matchesValue(rec("0xC0,*"), "0xC0,0x99", p));
});

test("records, value matching and lines, directly", () => {
	const r = parseXml("<record><value>10-0x14</value><hex>0xAB</hex>" +
	    "<xref type='rfc' data='RFC0001'/><xref type='uri' " +
	    "data='https://example.com/'>Ex</xref><xref type='rfc-errata' " +
	    "data='12'/><xref type='text'>Said so</xref></record>");
	const p = new Map<string, string>();
	assert.equal(recordLine(r, p), "value: 10-0x14 | hex: 0xAB | " +
	    "reference: RFC 1, Ex <https://example.com/>, RFC Errata 12, " +
	    "Said so");
	assert.ok(matchesValue(r, "20", p));
	assert.ok(matchesValue(r, "171", p));
	assert.ok(!matchesValue(r, "21", p));
	assert.ok(!matchesValue(r, "9", p));
});
