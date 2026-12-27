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
import { ConfigError } from "../src/config.ts";
import { DEFAULT_LIMITS } from "../src/limits.ts";
import { type CallContext, PROTOCOL_VERSIONS, TOOLS, VERSION,
    handleRpc } from "../src/mcp.ts";
import { Upstream } from "../src/upstream.ts";
import { NAME, World, call, draftWorld } from "./world.ts";

function cc(w: World, more: Partial<CallContext> = {}): CallContext {
	return {
		upstream: () => new Upstream({ fetch: w.fetch, version: VERSION,
		    timeoutMs: 1000 }),
		limits: DEFAULT_LIMITS,
		engine: null,
		...more,
	};
}

type R = { id: unknown; result?: { content?: { text: string }[];
    isError?: boolean; [k: string]: unknown }; error?: { code: number;
    message: string } };

test("initialize", async () => {
	const r = await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize",
	    params: { protocolVersion: "2025-06-18" } }, cc(new World())) as R;
	assert.equal(r.result?.protocolVersion, "2025-06-18");
	assert.deepEqual(r.result?.serverInfo, { name: "whekau",
	    title: "whēkau", version: VERSION });
	const old = await handleRpc({ jsonrpc: "2.0", id: 2,
	    method: "initialize", params: { protocolVersion: "1999-01-01" } },
	    cc(new World())) as R;
	assert.equal(old.result?.protocolVersion, PROTOCOL_VERSIONS[0]);
});

test("tools/list names every tool once, each with a schema", async () => {
	const r = await handleRpc({ jsonrpc: "2.0", id: 1,
	    method: "tools/list" }, cc(new World())) as R;
	const tools = r.result?.tools as typeof TOOLS;
	assert.deepEqual(tools.map((t) => t.name), ["ietf_doc", "ietf_diff",
	    "ietf_history", "ietf_group", "ietf_bibxml", "iana_search",
	    "iana_registry", "iana_tld", "ietf_errata", "ietf_ipr", "ietf_mail",
	    "ietf_nits"]);
	for (const t of tools) {
		assert.equal(t.inputSchema.additionalProperties, false);
		assert.equal(t.annotations.readOnlyHint, true);
	}
	// Until the archive's search API is open to whēkau, the agent's
	// own web search is the way to find messages by their text.
	const mail = tools.find((t) => t.name === "ietf_mail");
	assert.match(mail?.description ?? "",
	    /your own web search, with site: and the archive's address for the list, such as site:mailarchive\.ietf\.org\/arch\/msg\/dnsop\/, .*links it finds of the form https:\/\/mailarchive\.ietf\.org\/arch\/msg\/LIST\/ID\/ as message/);
	assert.match(mail?.description ?? "", /does not mean nothing was said/);
});

test("a tool call", async () => {
	const r = await handleRpc(call("ietf_doc", { name: `${NAME}-01` }),
	    cc(draftWorld())) as R;
	assert.equal(r.result?.isError, false);
	assert.match(r.result?.content?.[0].text ?? "", /two messages/);
});

test("mistakes come back as tool errors, not failures", async () => {
	const w = draftWorld();
	const cases: [string, object, RegExp][] = [
		["ietf_doc", { name: "x" }, /not a draft name/],
		["ietf_doc", {}, /name is needed/],
		["ietf_doc", { name: NAME, colour: "red" }, /unknown argument colour/],
		["ietf_doc", { name: "draft-no-such" }, /no document/],
		["ietf_group", { acronym: "?" }, /not a group acronym/],
		["ietf_nits", { document: "x" }, /not available/],
	];
	for (const [tool, args, re] of cases) {
		const r = await handleRpc(call(tool, args), cc(w)) as R;
		assert.equal(r.result?.isError, true, `${tool} ${JSON.stringify(args)}`);
		assert.match(r.result?.content?.[0].text ?? "", re);
	}
	const r = await handleRpc(call("ietf_nope", {}), cc(w)) as R;
	assert.equal(r.error?.code, -32602);
});

test("a broken configuration stops every tool, and says why", async () => {
	const w = draftWorld();
	const r = await handleRpc(call("ietf_doc", { name: NAME }),
	    cc(w, { limits: new ConfigError("WHEKAU_CONFIG is not JSON") })) as R;
	assert.equal(r.result?.isError, true);
	assert.match(r.result?.content?.[0].text ?? "", /configuration is broken.*not JSON/);
	assert.equal(w.asked.length, 0);
});

test("admit can refuse a call before it runs", async () => {
	const w = draftWorld();
	const seen: string[] = [];
	const r = await handleRpc(call("ietf_doc", { name: NAME }), cc(w, {
	    admit: async (t) => {
		seen.push(t);
		return "no";
	    } })) as R;
	assert.deepEqual(seen, ["ietf_doc"]);
	assert.equal(r.result?.content?.[0].text, "no");
	assert.equal(w.asked.length, 0);
});

test("errors other than the expected ones are internal errors", async () => {
	const r = await handleRpc(call("ietf_doc", { name: NAME }), cc(
	    new World(), { upstream: () => { throw new Error("secret detail"); } }
	    )) as R;
	assert.deepEqual(r.error, { code: -32603, message: "internal error" });
});

test("notifications, responses and batches", async () => {
	const w = new World();
	assert.equal(await handleRpc({ jsonrpc: "2.0",
	    method: "notifications/initialized" }, cc(w)), null);
	assert.equal(await handleRpc({ jsonrpc: "2.0", id: 1, result: {} },
	    cc(w)), null);
	const b = await handleRpc([{ jsonrpc: "2.0", id: 1, method: "ping" },
	    { jsonrpc: "2.0", method: "x" }, { jsonrpc: "2.0", id: 2,
	    method: "nope" }], cc(w)) as R[];
	assert.equal(b.length, 2);
	assert.deepEqual(b[0].result, {});
	assert.equal(b[1].error?.code, -32601);
	assert.equal((await handleRpc([], cc(w)) as R).error?.code, -32600);
	assert.equal((await handleRpc(3, cc(w)) as R).error?.code, -32600);
});
