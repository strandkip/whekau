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
 * Reading Datatracker: a document's doc.json, its events, groups,
 * their roles and documents, and the names of document states. Only
 * the fields used are typed; everything else Datatracker sends is
 * ignored, and anything missing or of the wrong type is treated as
 * absent rather than trusted.
 */

import { TTL, type Upstream, UpstreamError } from "./upstream.ts";

export const DT = "https://datatracker.ietf.org";

export interface Revision {
	name: string;
	rev: string;
	published: string;
}

export interface DocInfo {
	name: string;
	rev: string;
	title: string;
	time: string;
	pages: number | null;
	state: string | null;
	stream: string | null;
	group: { acronym: string; name: string; type: string } | null;
	intendedStdLevel: string | null;
	stdLevel: string | null;
	iesgState: string | null;
	rfcEditorState: string | null;
	authors: { name: string; affiliation: string }[];
	ad: string | null;
	shepherd: string | null;
	expires: string | null;
	revisions: Revision[];
}

type J = { [k: string]: unknown };

const str = (v: unknown): string | null =>
	typeof v === "string" && v !== "" ? v : null;

function obj(v: unknown): J | null {
	return typeof v === "object" && v !== null && !Array.isArray(v) ?
	    v as J : null;
}

/* The last path component of a tastypie URI: /api/v1/x/y/slug/. */
export function slug(uri: unknown): string | null {
	if (typeof uri !== "string")
		return null;
	const m = /\/([^/]+)\/?$/.exec(uri);
	return m === null ? null : decodeURIComponent(m[1]);
}

export async function docInfo(up: Upstream, name: string):
    Promise<DocInfo | null> {
	const v = obj(await up.json(`${DT}/doc/${name}/doc.json`, TTL.live));
	if (v === null)
		return null;
	const g = obj(v.group);
	const revisions: Revision[] = [];
	if (Array.isArray(v.rev_history))
		for (const r of v.rev_history) {
			const o = obj(r);
			if (o === null || str(o.name) === null)
				continue;
			revisions.push({ name: String(o.name),
			    rev: typeof o.rev === "string" ? o.rev : "",
			    published: str(o.published) ?? "" });
		}
	const authors: DocInfo["authors"] = [];
	if (Array.isArray(v.authors))
		for (const a of v.authors) {
			const o = obj(a);
			if (o !== null && str(o.name) !== null)
				authors.push({ name: String(o.name),
				    affiliation: str(o.affiliation) ?? "" });
		}
	return {
		name: str(v.name) ?? name,
		rev: typeof v.rev === "string" ? v.rev : "",
		title: str(v.title) ?? "",
		time: str(v.time) ?? "",
		pages: typeof v.pages === "number" ? v.pages : null,
		state: str(v.state),
		stream: str(v.stream),
		group: g === null ? null : { acronym: str(g.acronym) ?? "",
		    name: str(g.name) ?? "", type: str(g.type) ?? "" },
		intendedStdLevel: str(v.intended_std_level),
		stdLevel: str(v.std_level),
		iesgState: str(v.iesg_state),
		rfcEditorState: str(v.rfceditor_state),
		authors,
		ad: str(v.ad),
		shepherd: str(v.shepherd),
		expires: str(v.expires),
		revisions,
	};
}

/* The latest revision of a draft, as Datatracker knows it. */
export async function latestRev(up: Upstream, name: string):
    Promise<string> {
	const d = await docInfo(up, name);
	if (d === null)
		throw new UpstreamError(`Datatracker has no document ${name}`);
	const own = d.revisions.filter((r) => r.name === name &&
	    /^[0-9]{2}$/.test(r.rev));
	if (own.length > 0)
		return own[own.length - 1].rev;
	if (/^[0-9]{2}$/.test(d.rev))
		return d.rev;
	throw new UpstreamError(`Datatracker lists no revisions of ${name}`);
}

export interface DocEvent {
	time: string;
	type: string;
	rev: string;
	desc: string;
}

export async function events(up: Upstream, name: string, limit: number):
    Promise<{ total: number; events: DocEvent[] }> {
	const v = obj(await up.json(`${DT}/api/v1/doc/docevent/?doc__name=` +
	    `${name}&order_by=-id&limit=${limit}&format=json`, TTL.live));
	const out: DocEvent[] = [];
	const meta = obj(v?.meta);
	const objects = v !== null && Array.isArray(v.objects) ? v.objects : [];
	for (const e of objects) {
		const o = obj(e);
		if (o === null)
			continue;
		out.push({ time: str(o.time) ?? "", type: str(o.type) ?? "",
		    rev: typeof o.rev === "string" ? o.rev : "",
		    desc: typeof o.desc === "string" ? o.desc : "" });
	}
	return { total: typeof meta?.total_count === "number" ?
	    meta.total_count : out.length, events: out };
}

export interface Group {
	acronym: string;
	name: string;
	type: string;
	state: string;
	parent: string | null;
	description: string;
	listEmail: string;
	listArchive: string;
	charter: string | null;
	roles: { role: string; email: string }[];
}

export async function group(up: Upstream, acronym: string):
    Promise<Group | null> {
	const v = obj(await up.json(`${DT}/api/v1/group/group/?acronym=` +
	    `${acronym}&format=json`, TTL.live));
	const objects = v !== null && Array.isArray(v.objects) ? v.objects : [];
	const g = obj(objects[0]);
	if (g === null)
		return null;
	let parent: string | null = null;
	const pu = str(g.parent);
	if (pu !== null && /^\/api\/v1\/group\/group\/[0-9]+\/$/.test(pu)) {
		const p = obj(await up.json(`${DT}${pu}?format=json`, TTL.daily));
		parent = str(p?.acronym);
	}
	const r = obj(await up.json(`${DT}/api/v1/group/role/?group__acronym=` +
	    `${acronym}&limit=50&format=json`, TTL.live));
	const roles: Group["roles"] = [];
	for (const x of r !== null && Array.isArray(r.objects) ? r.objects : []) {
		const o = obj(x);
		const role = slug(o?.name);
		const email = slug(o?.email);
		if (role !== null && email !== null)
			roles.push({ role, email });
	}
	return {
		acronym: str(g.acronym) ?? acronym,
		name: str(g.name) ?? "",
		type: slug(g.type) ?? "",
		state: slug(g.state) ?? "",
		parent,
		description: str(g.description) ?? "",
		listEmail: str(g.list_email) ?? "",
		listArchive: str(g.list_archive) ?? "",
		charter: slug(g.charter),
		roles,
	};
}

/* State URIs to "type: name", e.g. "draft-iesg: In Last Call". */
export async function stateNames(up: Upstream):
    Promise<Map<string, { type: string; name: string }>> {
	const v = obj(await up.json(`${DT}/api/v1/doc/state/?limit=500` +
	    "&format=json", TTL.daily));
	const m = new Map<string, { type: string; name: string }>();
	for (const x of v !== null && Array.isArray(v.objects) ? v.objects : []) {
		const o = obj(x);
		const uri = str(o?.resource_uri);
		if (uri !== null)
			m.set(uri, { type: slug(o?.type) ?? "",
			    name: str(o?.name) ?? "" });
	}
	return m;
}

export interface GroupDoc {
	name: string;
	rev: string;
	title: string;
	time: string;
	rfc: number | null;
	states: string[];
}

export type Which = "active" | "rfc" | "replaced" | "expired";

export async function groupDocs(up: Upstream, acronym: string,
    which: Which, limit: number): Promise<{ total: number; docs: GroupDoc[] }> {
	const q = which === "rfc" ? "type=rfc" :
	    `type=draft&states__type=draft&states__slug=${which === "replaced" ?
	    "repl" : which}`;
	const v = obj(await up.json(`${DT}/api/v1/doc/document/?group__acronym=` +
	    `${acronym}&${q}&limit=${limit}&format=json`,
	    TTL.live));
	const names = await stateNames(up);
	const docs: GroupDoc[] = [];
	for (const x of v !== null && Array.isArray(v.objects) ? v.objects : []) {
		const o = obj(x);
		if (o === null || str(o.name) === null)
			continue;
		const states: string[] = [];
		if (Array.isArray(o.states))
			for (const s of o.states) {
				const n = typeof s === "string" ? names.get(s) : undefined;
				if (n !== undefined && n.type !== "draft")
					states.push(`${n.type}: ${n.name}`);
			}
		docs.push({ name: String(o.name),
		    rev: typeof o.rev === "string" ? o.rev : "",
		    title: str(o.title) ?? "", time: str(o.time) ?? "",
		    rfc: typeof o.rfc_number === "number" ? o.rfc_number : null,
		    states });
	}
	const meta = obj(v?.meta);
	return { total: typeof meta?.total_count === "number" ?
	    meta.total_count : docs.length, docs };
}
