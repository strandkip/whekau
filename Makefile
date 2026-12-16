#
# Copyright (c) 2026 Joe Abley
#
# Permission to use, copy, modify, and distribute this software for any
# purpose with or without fee is hereby granted, provided that the above
# copyright notice and this permission notice appear in all copies.
#
# THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
# WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
# MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
# ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
# WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
# ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
# OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
#
# Where any part of this software is not protected by copyright, the
# author claims no rights in it, and anyone may use, copy, modify and
# distribute it for any purpose without restriction. The disclaimer
# above applies to it too.
#
# POSIX make. `make test` needs only Node.js 22.6 or later, no packages,
# so that it runs on OpenBSD as well as Linux. The other targets need
# `npm ci` first, which installs idnits3, wrangler and TypeScript;
# wrangler's runtime has no OpenBSD build.

.POSIX:

NODE =		node
TESTFLAGS =	--experimental-strip-types --no-warnings --test \
		--test-timeout=60000
FUZZ =		20000

all: test

test:
	$(NODE) $(TESTFLAGS) test/*.test.ts
	sh tools/check-licence

regress: test

fuzz:
	WHEKAU_FUZZ=$(FUZZ) $(NODE) $(TESTFLAGS) test/fuzz.test.ts

# idnits3 itself, which make test leaves out (docs/decisions/0003).
idnits:
	$(NODE) $(TESTFLAGS) test/idnits3.check.ts

typecheck:
	npx tsc --noEmit

# Bundles the Worker as a deploy would, without deploying it.
build:
	npx wrangler deploy --dry-run --outdir .wrangler/dry-run

check: test idnits typecheck build

dev:
	npx wrangler dev

.PHONY: all test regress fuzz idnits typecheck build check dev
