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
import { type Engine, nits } from "../src/nits.ts";
import { bibxml, citedAnchors, diff, doc, groupTool, history,
    withAnchor } from "../src/tools.ts";
import { Upstream } from "../src/upstream.ts";
import { DEFAULT_LIMITS } from "../src/limits.ts";
import { ARCHIVE, DT, NAME, World, ctx, docJson, draftWorld } from
    "./world.ts";

test("ietf_doc: the latest revision, from Datatracker", async () => {
	const w = draftWorld();
	const out = await doc(ctx(w), { name: NAME });
	assert.match(out, new RegExp(`^${NAME}-01 \\(text\\), [0-9,]+ characters`));
	assert.match(out, /two messages/);
	assert.deepEqual(w.asked, [`${DT}/doc/${NAME}/doc.json`,
	    `${ARCHIVE}/${NAME}-01.txt`]);
});

test("ietf_doc: a revision named needs no lookup", async () => {
	const w = draftWorld();
	const out = await doc(ctx(w), { name: `${NAME}-00`, section: "2" });
	assert.match(out, /section 2/);
	assert.match(out, /one message/);
	assert.doesNotMatch(out, /Security/);
	assert.deepEqual(w.asked, [`${ARCHIVE}/${NAME}-00.txt`]);
});

test("ietf_doc: pieces, and page breaks out on request", async () => {
	const w = draftWorld();
	const first = await doc(ctx(w), { name: NAME, rev: "01", length: 200 });
	assert.match(first, /ask again with offset ([0-9]+)/);
	const flat = await doc(ctx(w), { name: NAME, rev: "01",
	    unpaginate: true });
	assert.doesNotMatch(flat, /\[Page/);
});

test("ietf_doc: XML that is not there says so", async () => {
	const w = draftWorld();
	await assert.rejects(doc(ctx(w), { name: `${NAME}-01`, format: "xml" }),
	    /has no XML in the archive/);
	await assert.rejects(doc(ctx(w), { name: `${NAME}-07` }),
	    /not in the archive/);
	await assert.rejects(doc(ctx(w), { name: `${NAME}-01`, format: "pdf" }),
	    InputError);
});

test("ietf_doc: RFCs come from the RFC Editor", async () => {
	const w = new World().set("https://www.rfc-editor.org/rfc/rfc9999.txt",
	    "RFC text");
	assert.match(await doc(ctx(w), { name: "RFC 9999" }), /RFC text/);
});

test("ietf_doc: a document Datatracker does not know", async () => {
	await assert.rejects(doc(ctx(new World()), { name: "draft-no-such" }),
	    /no document draft-no-such/);
});

test("ietf_diff: the latest against the one before", async () => {
	const w = draftWorld();
	const out = await diff(ctx(w), { name: NAME });
	assert.match(out, new RegExp(`--- ${NAME}-00\\n\\+\\+\\+ ${NAME}-01`));
	assert.match(out, /^-   The protocol has one message/m);
	assert.match(out, /^\+   The protocol has two messages/m);
	/* Page furniture is not a change. */
	assert.doesNotMatch(out, /^[-+].*\[Page/m);
});

test("ietf_diff: revisions named, and no differences", async () => {
	const w = draftWorld();
	const same = await diff(ctx(w), { name: NAME, from: "01", to: "01" });
	assert.match(same, /no differences/);
	await assert.rejects(diff(ctx(w), { name: `${NAME}-00` }),
	    /nothing before it/);
	await assert.rejects(diff(ctx(w), { name: "rfc1" }), /must be a draft/);
});

test("ietf_diff: to the RFC", async () => {
	const w = draftWorld();
	w.json(`${DT}/doc/${NAME}/doc.json`, docJson("01", {
	    rev_history: [...docJson().rev_history, { name: "rfc9999", rev:
	    "rfc9999", published: "2027-01-01T00:00:00+00:00",
	    url: "/doc/rfc9999/" }] }));
	w.set("https://www.rfc-editor.org/rfc/rfc9999.txt", "Final text\n");
	const out = await diff(ctx(w), { name: NAME, to: "rfc" });
	assert.match(out, new RegExp(`--- ${NAME}-01\\n\\+\\+\\+ RFC 9999`));
	assert.match(out, /^\+Final text/m);
	await assert.rejects(diff(ctx(draftWorld()), { name: NAME, to: "rfc" }),
	    /has not become an RFC/);
});

test("ietf_diff: abdiff and wdiff from author-tools", async () => {
	const w = draftWorld();
	const at = "https://author-tools.ietf.org/api/iddiff?";
	w.set(`${at}doc_1=${NAME}-00&doc_2=${NAME}-01&abdiff=1`,
	    "OLD:\n one\nNEW:\n two\n");
	w.set(`${at}doc_1=${NAME}-00&doc_2=${NAME}-01&wdiff=1`, {
	    type: "text/html", body: "<pre>The <strike><font color='red'>one" +
	    "</font></strike> <strong><font color='green'>two</font></strong>" +
	    "</pre>" });
	assert.match(await diff(ctx(w), { name: NAME, style: "abdiff" }),
	    /OLD:\n one\nNEW:\n two/);
	assert.match(await diff(ctx(w), { name: NAME, style: "wdiff" }),
	    /The \[-one-\] \{\+two\+\}/);
	w.set(`${at}doc_1=${NAME}-00&doc_2=${NAME}-01&abdiff=1`, {
	    status: 400, type: "application/json",
	    body: "{\"error\": \"Can not find the document\"}" });
	await assert.rejects(diff(ctx(w), { name: NAME, style: "abdiff" }),
	    /Can not find the document/);
});

test("ietf_history", async () => {
	const w = draftWorld();
	w.json(`${DT}/api/v1/doc/docevent/?doc__name=${NAME}&order_by=-id` +
	    "&limit=2&format=json", { meta: { total_count: 9 }, objects: [
	    { time: "2026-12-10T10:00:00Z", type: "new_revision", rev: "01",
	      desc: "New version available: <b>draft-…-01.txt</b>" },
	    { time: "2026-11-01T00:00:00Z", type: "changed_state", rev: "00",
	      desc: "IETF WG state changed to <b>WG Document</b>" }] });
	const out = await history(ctx(w), { name: NAME, limit: 2 });
	assert.match(out, new RegExp(`^${NAME}-01: Testing whēkau\n`));
	assert.match(out, /Group: testing \(Testing Things, WG\)/);
	assert.match(out, /Authors: A\. Example \(Example Org\)/);
	assert.match(out, /2026-01-02  draft-person-whekau-test-00\n/);
	assert.match(out, /Events, newest first \(2 of 9\)/);
	assert.match(out, /new_revision: New version available: draft-…-01.txt/);
	assert.doesNotMatch(out, /<b>/);
	assert.doesNotMatch(out, /Shepherd/);
});

test("ietf_history with no events asks for none", async () => {
	const w = draftWorld();
	await history(ctx(w), { name: NAME, limit: 0 });
	assert.deepEqual(w.asked, [`${DT}/doc/${NAME}/doc.json`]);
});

function groupWorld(): World {
	const w = new World();
	w.json(`${DT}/api/v1/group/group/?acronym=testing&format=json`, {
	    objects: [{ acronym: "testing", name: "Testing Things",
	    type: "/api/v1/name/grouptypename/wg/",
	    state: "/api/v1/name/groupstatename/active/",
	    parent: "/api/v1/group/group/7/", description: "Tests <i>things</i>.",
	    list_email: "testing@example.org",
	    list_archive: "https://mailarchive.example/testing/",
	    charter: "/api/v1/doc/document/charter-ietf-testing/" }] });
	w.json(`${DT}/api/v1/group/group/7/?format=json`, { acronym: "art" });
	w.json(`${DT}/api/v1/group/role/?group__acronym=testing&limit=50` +
	    "&format=json", { objects: [
	    { name: "/api/v1/name/rolename/chair/",
	      email: "/api/v1/person/email/c1@example.com/" },
	    { name: "/api/v1/name/rolename/chair/",
	      email: "/api/v1/person/email/c2@example.com/" },
	    { name: "/api/v1/name/rolename/ad/",
	      email: "/api/v1/person/email/ad@example.com/" }] });
	w.json(`${DT}/api/v1/doc/state/?limit=500&format=json`, { objects: [
	    { resource_uri: "/api/v1/doc/state/1/", name: "Active",
	      type: "/api/v1/doc/statetype/draft/" },
	    { resource_uri: "/api/v1/doc/state/2/", name: "WG Document",
	      type: "/api/v1/doc/statetype/draft-stream-ietf/" },
	    { resource_uri: "/api/v1/doc/state/3/", name: "In Last Call",
	      type: "/api/v1/doc/statetype/draft-iesg/" }] });
	w.json(`${DT}/api/v1/doc/document/?group__acronym=testing&type=draft` +
	    "&states__type=draft&states__slug=active&limit=200&format=json", {
	    meta: { total_count: 2 }, objects: [
	    { name: "draft-ietf-testing-old", rev: "03", title: "Old",
	      time: "2026-01-01T00:00:00Z", rfc_number: null,
	      states: ["/api/v1/doc/state/1/", "/api/v1/doc/state/2/"] },
	    { name: "draft-ietf-testing-new", rev: "11", title: "New",
	      time: "2026-12-01T00:00:00Z", rfc_number: null,
	      states: ["/api/v1/doc/state/1/", "/api/v1/doc/state/3/"] }] });
	return w;
}

test("ietf_group", async () => {
	const out = await groupTool(ctx(groupWorld()), { acronym: "Testing" });
	assert.match(out, /^testing: Testing Things \(wg, active\)\n/);
	assert.match(out, /Parent: art/);
	assert.match(out, /chair: c1@example\.com, c2@example\.com/);
	assert.match(out, /ad: ad@example\.com/);
	assert.match(out, /Tests things\./);
	assert.match(out, /Documents \(active\): 2\n  2026-12-01  draft-ietf-testing-new-11  New\n      draft-iesg: In Last Call\n  2026-01-01  draft-ietf-testing-old-03  Old\n      draft-stream-ietf: WG Document/);
	assert.match(out, /Charter: https:\/\/datatracker\.ietf\.org\/doc\/charter-ietf-testing\//);
	await assert.rejects(groupTool(ctx(groupWorld()), { acronym: "nope" }),
	    /no group nope/);
	await assert.rejects(groupTool(ctx(groupWorld()), { acronym: "a/b" }),
	    InputError);
});

test("ietf_group without documents makes fewer requests", async () => {
	const w = groupWorld();
	await groupTool(ctx(w), { acronym: "testing", documents: "none" });
	assert.equal(w.asked.length, 3);
});

const BIB = "https://bib.ietf.org/public/rfc";

test("ietf_bibxml: anchors, the anchor kept, failures named", async () => {
	const w = new World()
	    .set(`${BIB}/bibxml/reference.RFC.0791.xml`, "<?xml version=" +
	    "\"1.0\"?>\n<reference anchor=\"RFC0791\" target=\"x\"><front/>" +
	    "</reference>")
	    .set(`${BIB}/bibxml-rfcsubseries/reference.BCP.0014.xml`,
	    "<referencegroup anchor='BCP0014'><reference anchor='RFC2119'/>" +
	    "</referencegroup>");
	const out = await bibxml(ctx(w), { anchors: ["RFC791", "BCP14",
	    "RFC99999"] });
	assert.match(out, /^2 of 3 references resolved; not resolved: RFC99999 \(not found\)\./);
	assert.match(out, /<reference anchor="RFC791" target="x">/);
	assert.match(out, /<referencegroup anchor="BCP14">/);
	assert.match(out, /<reference anchor='RFC2119'\/>/);
	assert.doesNotMatch(out, /<\?xml/);
});

test("ietf_bibxml: limits and bad anchors", async () => {
	const many = Array.from({ length: 3 }, (_, i) => `RFC${i + 1}`);
	await assert.rejects(bibxml(ctx(new World(), { anchorsPerCall: 2 }),
	    { anchors: many }), /at most 2 anchors/);
	await assert.rejects(bibxml(ctx(new World()), { anchors: [] }),
	    /must be a list/);
	await assert.rejects(bibxml(ctx(new World()), { anchors: ["x/../y"] }),
	    InputError);
	await assert.rejects(bibxml(ctx(new World()), { anchors: ["RFC1"],
	    document: "x" }), /not both/);
});

test("anchors cited by kramdown-rfc and XML documents", () => {
	const md = [
		"---", "title: T", "normative:", "  RFC9110:", "  BCP14: # keywords",
		"informative:", "  I-D.ietf-dnsop-foo:", "  mine:",
		"    title: Mine", "    author:", "      - name: A", "---", "",
		"See {{?RFC8484}}, {{!RFC1035}}, {{RFC9110, Section 3}} and " +
		"{{mine}}.", ""].join("\n");
	assert.deepEqual(citedAnchors(md).sort(), ["BCP14",
	    "I-D.ietf-dnsop-foo", "RFC1035", "RFC8484", "RFC9110"]);
	const xml = "<xi:include href=\"https://bib.ietf.org/public/rfc/" +
	    "bibxml/reference.RFC.2119.xml\"/>\n<xi:include href=\"https://" +
	    "bib.ietf.org/public/rfc/bibxml3/reference.I-D.draft-ietf-x-y-03" +
	    ".xml\"/><xi:include href='https://datatracker.ietf.org/doc/" +
	    "bibxml3/draft-ietf-a-b.xml'/>";
	assert.deepEqual(citedAnchors(xml).sort(), ["I-D.draft-ietf-x-y-03",
	    "I-D.ietf-a-b", "RFC2119"]);
});

test("withAnchor touches only the root's anchor", () => {
	assert.equal(withAnchor("<reference anchor=\"A\"><x anchor=\"B\"/>" +
	    "</reference>", "C\"<"), "<reference anchor=\"C__\"><x anchor=" +
	    "\"B\"/></reference>");
});

/* A stand-in for idnits3 that remembers what it was given. */
function stub(): Engine & { calls: { name: string; offline: boolean;
    text: string }[] } {
	const calls: { name: string; offline: boolean; text: string }[] = [];
	return {
		version: "3.0.0-test",
		calls,
		async run(d, filename, o) {
			calls.push({ name: filename, offline: o.offline,
			    text: new TextDecoder().decode(d) });
			return [
				{ severity: "comment", code: "C1", message: "A comment.",
				    where: "", ref: "" },
				{ severity: "error", code: "E1", message: "An error.",
				    where: "Section 1, line 3", ref: "https://x/" },
			];
		},
	};
}

test("ietf_nits: a draft by name, XML first, text if there is none",
    async () => {
	const w = draftWorld();
	w.set(`${ARCHIVE}/${NAME}-00.xml`, "<rfc>zero</rfc>");
	const e = stub();
	const out = await nits(ctx(w), { name: `${NAME}-00` }, e);
	assert.equal(e.calls[0].name, `${NAME}-00.xml`);
	assert.equal(e.calls[0].text, "<rfc>zero</rfc>");
	assert.match(out, /^idnits 3\.0\.0-test on draft-example-whekau-test-00\.xml, mode normal: 1 error, 0 warnings, 1 comment\n\nerror  E1  Section 1, line 3\n  An error\.\n  https:\/\/x\/\n\ncomment  C1\n  A comment\.\n$/);
	await nits(ctx(w), { name: NAME }, e);
	assert.equal(e.calls[1].name, `${NAME}-01.txt`);
});

test("ietf_nits: a document passed in", async () => {
	const e = stub();
	await nits(ctx(new World()), { document: "<?xml version='1.0'?><rfc/>",
	    offline: true }, e);
	assert.deepEqual(e.calls[0], { name: "draft-unnamed-00.xml",
	    offline: true, text: "<?xml version='1.0'?><rfc/>" });
	await nits(ctx(new World()), { document: "plain",
	    filename: "draft-a-b-02.txt" }, e);
	assert.equal(e.calls[1].name, "draft-a-b-02.txt");
	await assert.rejects(nits(ctx(new World()), { document: "x",
	    filename: "../x.txt" }, e), /filename must/);
	await assert.rejects(nits(ctx(new World()), { document: "x".repeat(
	    1024 * 1024 + 1) }, e), /at most 1024 KB/);
	await assert.rejects(nits(ctx(new World()), { document: "x",
	    name: NAME }, e), /not both/);
	await assert.rejects(nits(ctx(new World()), { name: "rfc1" }, e),
	    /not RFCs/);
	await assert.rejects(nits(ctx(new World()), { document: "x",
	    mode: "strict" }, e), /mode must be/);
});

test("ietf_nits: idnits' lookups are taken from the budget first",
    async () => {
	const takes: number[] = [];
	const c = { up: new Upstream({ fetch: new World().fetch, version: "1",
	    timeoutMs: 1000, admit: async (n: number) => {
		takes.push(n);
		return false;
	    } }), limits: { ...DEFAULT_LIMITS, nitsLookups: 77 } };
	const e = stub();
	await assert.rejects(nits(c, { document: "x" }, e), /this hour/);
	assert.deepEqual(takes, [77]);
	assert.equal(e.calls.length, 0);
	await nits(c, { document: "x", offline: true }, e);
	assert.equal(e.calls.length, 1);
});

test("ietf_nits: idnits 2 from author-tools", async () => {
	const w = draftWorld();
	w.set("https://author-tools.ietf.org/api/idnits?url=" +
	    encodeURIComponent(`${ARCHIVE}/${NAME}-01.txt`) + "&verbose=1",
	    "idnits 2.17.1\n\n  No issues found here.\n");
	const out = await nits(ctx(w), { name: `${NAME}-01`, engine: "idnits2" },
	    null);
	assert.match(out, /^idnits 2 from author-tools\.ietf\.org on .*-01\n\nidnits 2\.17\.1/);
	await assert.rejects(nits(ctx(w), { document: "x", engine: "idnits2" },
	    null), /use idnits3/);
});
