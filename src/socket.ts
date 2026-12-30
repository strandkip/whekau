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
 * The connection to the IETF's IMAP server, over TLS. This is the only
 * file that imports cloudflare:sockets, so the tests never load it
 * (decision 0009). The host and port are fixed: nothing a client sends
 * chooses where whēkau connects.
 */

import { connect } from "cloudflare:sockets";
import { type Dial, IMAP_HOST, IMAP_PORT } from "./imap.ts";

export const dialImap: Dial = async () => {
	const s = connect({ hostname: IMAP_HOST, port: IMAP_PORT },
	    { secureTransport: "on", allowHalfOpen: false });
	await s.opened;
	const r = s.readable.getReader();
	const w = s.writable.getWriter();
	return {
		async read() {
			const x = await r.read();
			return x.done ? null : x.value;
		},
		write: (b) => w.write(b),
		async close() {
			try {
				await s.close();
			} catch {
				/* Closed already. */
			}
		},
	};
};
