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
 * idnits3 itself, run as the Worker runs it. Not part of make test,
 * which needs no packages: make check runs it, after npm ci.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { idnits3, toFinding } from "../src/idnits3.ts";
import { report } from "../src/nits.ts";

const XML = `<?xml version="1.0" encoding="utf-8"?>
<rfc xmlns:xi="http://www.w3.org/2001/XInclude" category="std"
  docName="draft-example-whekau-test-00" ipr="trust200902"
  submissionType="IETF" version="3">
<front><title>Testing whekau</title>
<author fullname="A. Example"><organization>Example</organization></author>
<date year="2026" month="December" day="16"/>
<abstract><t>This MUST be short.</t></abstract></front>
<middle><section><name>Introduction</name><t>Text.</t></section></middle>
<back/></rfc>
`;

test("idnits3 runs offline on a small draft, and finds what it should",
    async () => {
	const found = await idnits3.run(new TextEncoder().encode(XML),
	    "draft-example-whekau-test-00.xml", { mode: "normal",
	    offline: true, timeoutS: 5 });
	const codes = found.map((f) => f.code);
	for (const c of ["MISSING_IANA_CONSIDERATIONS_SECTION",
	    "MISSING_BCP14_TAGS", "LOOKUPS_SKIPPED_OFFLINE"])
		assert.ok(codes.includes(c), c);
	const iana = found.find((f) =>
	    f.code === "MISSING_IANA_CONSIDERATIONS_SECTION");
	assert.equal(iana?.severity, "warning");
	assert.notEqual(iana?.message, "");
	assert.match(report(found, "x.xml", idnits3.version, "normal", true),
	    /^idnits [0-9]+\.[0-9]+\.[0-9]+.* on x\.xml, mode normal, offline: [0-9]+ errors?,/);
});

test("the version is the one installed", async () => {
	const pkg = await import("@ietf-tools/idnits/package.json",
	    { with: { type: "json" } });
	assert.equal(idnits3.version, pkg.default.version);
});

test("findings are read defensively", () => {
	class ValidationWarning extends Error {}
	const w = Object.assign(new ValidationWarning("Words."), {
	    name: "SOME_CODE", label: "Section 2", lines: [{ line: 4 },
	    { line: 9 }], refUrl: "https://x/" });
	assert.deepEqual(toFinding(w), { severity: "warning", code: "SOME_CODE",
	    message: "Words.", where: "Section 2, line 4, 9",
	    ref: "https://x/" });
	assert.deepEqual(toFinding({}), { severity: "comment",
	    code: "UNKNOWN", message: "", where: "", ref: "" });
});
