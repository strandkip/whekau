# 0005. IANA's protocol registries

- **Status:** Accepted (asked for by Joe, and merged by him, 17 December 2026)
- **Recorded:** 17 December 2026

## Why

Agents in sandboxes cannot reach www.iana.org either. An agent in
another project could not check a codepoint because of that, and so
had to take it on trust. IANA's registries are where IETF documents
send their readers, so whēkau reads them too, the same way it reads
Datatracker.

## Decision

Two tools:

- `iana_search` finds registries by words in their titles. It reads
  IANA's index page, `https://www.iana.org/protocols`, which lists
  every protocol registry (about 2,800) under its group, each linked
  as `/assignments/GROUP#ID`. There is no machine-readable index, so
  the page's links and group headings are read with one regular
  expression. If IANA changes the page so that nothing is found, the
  tool says so rather than answering that nothing matches.
- `iana_registry` reads one group's XML, at
  `https://www.iana.org/assignments/GROUP/GROUP.xml`. That is the form
  IANA publishes for programs, and every group sampled had one. It
  gives a registry's title, references, registration rules, experts,
  notes and ranges, and its records one to a line as `field: text`.
  A group of several registries lists them. `value` finds the records
  for a codepoint, by number, including inside a range such as
  `5-253` and in `0x` hexadecimal, or by name, mnemonic, type or
  prefix. `match` finds records that contain some text. Both can be
  used across a whole group.

Records are rendered from whatever fields they have, without knowing
registries one by one. The XML has some fifty different field names
across the registries sampled, and a generic rendering keeps working
when IANA adds more.

Registries that keep their entries in a separate file say where the
file is rather than reading it. Examples are the language subtags,
which are a text file, and the RDAP bootstrap files, which are JSON
at data.iana.org. Both are kept for a later change, if wanted.

## How

- Workers have no DOMParser, so `src/xml.ts` is a small XML reader.
  It handles elements, attributes, text, entities, CDATA, comments
  and processing instructions, and refuses an internal DTD subset.
  It limits depth and the number of elements, and throws only
  `XmlError`, which the fuzzer checks. The largest group,
  `service-names-port-numbers`, is about 4 MB and takes about 90 ms
  to read on Node.js.
- www.iana.org joins the allowed hosts in `src/upstream.ts`. Its
  fetches count against the same hourly budget as the IETF's.
- Registries are cached at the edge for an hour, the index for a day.
  IANA itself serves them with `s-maxage=1800`. An hour is fresh
  enough to check an assignment, and a cache that is any older could
  miss one made that morning.
- The tests use made-up registries in IANA's format. No registry is
  copied into the repository.
