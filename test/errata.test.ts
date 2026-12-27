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
import { ERRATA_JSON, errata, erratumRecords } from "../src/errata.ts";
import { InputError } from "../src/names.ts";
import { TTL, UpstreamError } from "../src/upstream.ts";
import { MemCache, World, ctx } from "./world.ts";

/* Made-up errata, in the shape of the RFC Editor's errata.json. */
const rec = (id: string, rfc: string, status: string, section: string,
    extra: object = {}) => ({
	errata_id: id, "doc-id": rfc, errata_status_code: status,
	errata_type_code: "Technical", section,
	orig_text: "   The widget MUST be blue.",
	correct_text: "   The widget MUST be green.",
	notes: "Blue was a typing mistake.  \n --VERIFIER NOTES-- \nAgreed.",
	submit_date: "2025-01-02", submitter_name: "A. Reader",
	verifier_id: "", verifier_name: "B. Chair",
	update_date: "2025-02-03 04:05:06", ...extra });

const FILE = [
	rec("10", "RFC9999", "Verified", "4.2"),
	/* A record whose text names another RFC's doc-id in quotes. */
	rec("11", "RFC1234", "Reported", "1",
	    { notes: "Compare \"doc-id\": \"RFC9999\" { here }." }),
	rec("12", "RFC9999", "Rejected", "4.2.1"),
	rec("13", "RFC99990", "Verified", "1"),
	rec("14", "RFC9999", "Held for Document Update", "GLOBAL",
	    { errata_type_code: "Editorial" }),
	rec("15", "RFC9999", "Reported", "Appendix A",
	    { verifier_name: null, update_date: "" }),
	/* Not section 4.2, though it starts with it. */
	rec("16", "RFC9999", "Rejected", "4.20"),
	/* A record of another RFC with an object inside naming this one. */
	rec("17", "RFC4321", "Reported", "1",
	    { extra: { "doc-id": "RFC9999" } }),
];

/* The file as the RFC Editor writes it: one line, ", " between. */
const body = "[" + FILE.map((r) => JSON.stringify(r).replace(/":/g, "\": "))
    .join(", ") + "]";

function world(text = body): World {
	return new World().set(ERRATA_JSON, { body: text,
	    type: "application/json;charset=utf-8" });
}

test("errata: only the RFC's own records, even when text names it", () => {
	assert.deepEqual(erratumRecords(body, 9999).map((e) => e.id),
	    ["10", "12", "14", "15", "16"]);
	assert.deepEqual(erratumRecords(body, 1234).map((e) => e.id), ["11"]);
	assert.deepEqual(erratumRecords(body, 4321).map((e) => e.id), ["17"]);
	assert.deepEqual(erratumRecords(body, 99990).map((e) => e.id), ["13"]);
	assert.deepEqual(erratumRecords(body, 9998), []);
	/* Spacing and layout do not matter. */
	const pretty = JSON.stringify(FILE, null, 2);
	assert.deepEqual(erratumRecords(pretty, 9999).map((e) => e.id),
	    ["10", "12", "14", "15", "16"]);
	const one = erratumRecords(body, 9999)[0];
	assert.equal(one.status, "Verified");
	assert.equal(one.section, "4.2");
	assert.equal(one.verifier, "B. Chair");
});

test("errata: a record that does not parse is a shape change", () => {
	const broken = body.replace("\"errata_status_code\": \"Rejected\",",
	    "\"errata_status_code\": \"Rejected\",,");
	assert.notEqual(broken, body);
	assert.throws(() => erratumRecords(broken, 9999), UpstreamError);
});

test("ietf_errata: all but the rejected, with the text and a link", async () => {
	const w = world();
	const c = new MemCache();
	const out = await errata(ctx(w, {}, c), { rfc: "RFC 9999" });
	assert.match(out, /^Errata for RFC 9999, [0-9,]+ characters/);
	assert.match(out, /https:\/\/www\.rfc-editor\.org\/errata\/rfc9999\n/);
	assert.match(out, /5 reported in all: 1 verified, 2 rejected, 1 held for document update, 1 reported\. Shown: 3, not rejected, oldest first\./);
	assert.match(out, /Erratum 10 \(Technical, Verified\) in section 4\.2, reported 2025-01-02 by A\. Reader; verified by B\. Chair, last changed 2025-02-03\.\nhttps:\/\/www\.rfc-editor\.org\/errata\/eid10\n/);
	assert.match(out, /Original text:\n {5}The widget MUST be blue\.\nCorrected text:\n {5}The widget MUST be green\.\n/);
	/* Trailing spaces go; the notes' own lines stay. */
	assert.match(out, /Notes:\n  Blue was a typing mistake\.\n   --VERIFIER NOTES--\n  Agreed\.\n/);
	assert.match(out, /Erratum 14 \(Editorial, Held for Document Update\), reported/);
	assert.match(out, /Erratum 15 \(Technical, Reported\) in section Appendix A, reported 2025-01-02 by A\. Reader\.\n/);
	assert.doesNotMatch(out, /Erratum 12|Erratum 11|Erratum 13/);
	/* Kept for an hour, and the next call asks no one. */
	assert.match(c.m.get(ERRATA_JSON)?.control ?? "",
	    new RegExp(`max-age=${TTL.hourly}`));
	await errata(ctx(w, {}, c), { rfc: "9999", status: "all" });
	assert.equal(w.asked.length, 1);
});

test("ietf_errata: by status and by section", async () => {
	const w = world();
	const rejected = await errata(ctx(w), { rfc: "rfc9999",
	    status: "rejected" });
	assert.match(rejected, /Shown: 2, rejected/);
	assert.match(rejected, /Erratum 12 \(Technical, Rejected\)/);
	const held = await errata(ctx(w), { rfc: "9999", status: "held" });
	assert.match(held, /Shown: 1, held for document update/);
	const all = await errata(ctx(w), { rfc: "9999", status: "all",
	    section: "4.2" });
	assert.match(all, /Shown: 2, of any status, in section 4\.2/);
	assert.match(all, /Erratum 10 /);
	assert.match(all, /Erratum 12 /);
	const app = await errata(ctx(w), { rfc: "9999", section: "a" });
	assert.match(app, /Shown: 1, not rejected, in section A/);
	assert.match(app, /Erratum 15 /);
	const none = await errata(ctx(w), { rfc: "9998" });
	assert.match(none, /No errata have been reported against RFC 9998\./);
});

test("ietf_errata: mistakes and failures", async () => {
	const w = world();
	await assert.rejects(errata(ctx(w), { rfc: "draft-ietf-x-y" }),
	    /errata are reported against RFCs/);
	await assert.rejects(errata(ctx(w), { rfc: "9999", status: "open?" }),
	    InputError);
	await assert.rejects(errata(ctx(w), { rfc: "9999", section: "4.x" }),
	    /section must be/);
	await assert.rejects(errata(ctx(world("{}")), { rfc: "9999" }),
	    /changed shape: it is not a list/);
	const gone = new World().set(ERRATA_JSON, { status: 404, body: "" });
	await assert.rejects(errata(ctx(gone), { rfc: "9999" }),
	    /answered HTTP 404 for its errata file/);
});
