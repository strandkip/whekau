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
import { ipr } from "../src/ipr.ts";
import { InputError } from "../src/names.ts";
import { UpstreamError } from "../src/upstream.ts";
import { DT, NAME, World, ctx, docJson } from "./world.ts";

/* Made-up disclosures, in the shapes of Datatracker's IPR API. */
const NAMES = `${NAME},draft-person-whekau-test`;
const api = (kind: string, names = NAMES) =>
    `${DT}/api/v1/ipr/${kind}/?docs__name__in=${names}&state=posted` +
    "&format=json&limit=200";
const page = (objects: object[]) => ({ meta: { total_count:
    objects.length }, objects });
const base = (id: number, time: string, extra: object = {}) => ({
	id, title: `Statement ${id} about IPR related to ${NAME}`,
	holder_legal_name: "Example Patents Ltd", submitter_name: "C. Lawyer",
	submitter_email: "c@example.com", time, compliant: true,
	docs: [`/api/v1/doc/document/${NAME}/`], rel: [], notes: "",
	state: "/api/v1/name/iprdisclosurestatename/posted/",
	resource_uri: `/api/v1/ipr/iprdisclosurebase/${id}/`, ...extra });

function world(): World {
	const w = new World();
	w.json(`${DT}/doc/${NAME}/doc.json`, docJson());
	w.json(api("iprdisclosurebase"), page([
		base(101, "2026-03-04T05:06:07Z"),
		base(102, "2026-11-12T13:14:15Z", {
			holder_legal_name: "Other Corp",
			docs: ["/api/v1/doc/document/draft-person-whekau-test/"],
			rel: ["/api/v1/ipr/iprdisclosurebase/101/"],
			notes: "Expires 2030.", compliant: false }),
		base(103, "2026-01-01T00:00:00Z", { holder_legal_name: "" }),
	]));
	w.json(api("holderiprdisclosure"), page([{ ...base(101,
	    "2026-03-04T05:06:07Z"),
	    licensing: "/api/v1/name/iprlicensetypename/royalty-free/",
	    licensing_comments: "Free for all.\r\nReally.  ",
	    patent_info: "Number: US0000001\nTitle: Testing things",
	    has_patent_pending: false }]));
	w.json(api("thirdpartyiprdisclosure"), page([{ ...base(102,
	    "2026-11-12T13:14:15Z"), patent_info: "Number: EP0000002",
	    has_patent_pending: true }]));
	return w;
}

test("ietf_ipr: every name the draft has had, newest first", async () => {
	const w = world();
	const out = await ipr(ctx(w), { name: `${NAME}-01` });
	assert.match(out, new RegExp(`^IPR disclosures for ${NAME}, `));
	assert.match(out, new RegExp(`Looked for under ${NAME}, ` +
	    "draft-person-whekau-test\\."));
	assert.match(out, /3 posted, newest first\./);
	assert.ok(out.indexOf("disclosure 102") < out.indexOf("disclosure 101"));
	assert.ok(out.indexOf("disclosure 101") < out.indexOf("disclosure 103"));
	assert.match(out, /IPR disclosure 101, 2026-03-04: Statement 101 about IPR related to draft-example-whekau-test\nhttps:\/\/datatracker\.ietf\.org\/ipr\/101\/\nHolder: Example Patents Ltd\. Disclosed by the holder, submitted by C\. Lawyer\.\n/);
	assert.match(out, /Licensing: royalty-free, reasonable and non-discriminatory licence to all implementers\nPatents:\n  Number: US0000001\n  Title: Testing things\nLicensing terms:\n  Free for all\.\n  Really\.\n/);
	assert.match(out, /Holder: Other Corp\. Disclosed by a third party, submitted by C\. Lawyer\. Datatracker marks it not compliant with RFC 8179\.\nDocuments: draft-person-whekau-test\nUpdates disclosure 101\nPatent pending\.\nPatents:\n  Number: EP0000002\nNotes:\n  Expires 2030\.\n/);
	assert.match(out, /Holder: not given\. Disclosure, submitted by C\. Lawyer\.\n/);
	/* Never anyone's address. */
	assert.doesNotMatch(out, /@example\.com/);
	assert.deepEqual(w.asked, [`${DT}/doc/${NAME}/doc.json`,
	    api("iprdisclosurebase"), api("holderiprdisclosure"),
	    api("thirdpartyiprdisclosure")]);
});

test("ietf_ipr: an RFC, and none found asks no more", async () => {
	const w = new World();
	w.json(`${DT}/doc/rfc9999/doc.json`, docJson("", { name: "rfc9999",
	    rev_history: [{ name: "draft-ietf-x-y", rev: "00" },
	    { name: "draft-ietf-x-y", rev: "01" }, { name: "rfc9999", rev: "" },
	    { name: "../../evil", rev: "" }] }));
	w.json(api("iprdisclosurebase", "rfc9999,draft-ietf-x-y"), page([]));
	const out = await ipr(ctx(w), { name: "RFC 9999" });
	assert.match(out, /^IPR disclosures for RFC 9999, /);
	assert.match(out, /Looked for under rfc9999, draft-ietf-x-y\./);
	assert.match(out, /No IPR disclosures have been posted against RFC 9999 under any of those names\./);
	assert.equal(w.asked.length, 2);
});

test("ietf_ipr: mistakes and failures", async () => {
	const w = new World();
	await assert.rejects(ipr(ctx(w), { name: "nonsense" }), InputError);
	await assert.rejects(ipr(ctx(w), { name: NAME }),
	    /Datatracker has no document/);
	w.json(`${DT}/doc/${NAME}/doc.json`, docJson());
	w.json(api("iprdisclosurebase"), { error: "no" });
	await assert.rejects(ipr(ctx(w), { name: NAME }), UpstreamError);
});
