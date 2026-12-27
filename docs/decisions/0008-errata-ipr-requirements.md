# 0008. Errata, IPR disclosures and requirements

- **Status:** Accepted (Joe, 27 December 2026: "Let's look at
  implementing those three")
- **Recorded:** 27 December 2026

## Context

A look at other IETF MCP servers on 27 December turned up three
things they offer that whēkau did not: an RFC's errata, the IPR
disclosures on a document, and a document's requirements pulled out
of its text. Joe asked for all three.

## Decision

- **`ietf_errata`**, a new tool: the errata reported against an RFC,
  each with its status, type, section, original and corrected text,
  and notes. By default all but the rejected; `status` picks one
  status or all, and `section` keeps a section and those below it.
- **`ietf_ipr`**, a new tool: the IPR disclosures posted against a
  draft or an RFC, newest first, with the holder, the patents named,
  and the licensing declaration.
- **`requirements` on `ietf_doc`**: instead of the text, each sentence
  that uses BCP 14's key words in capitals, with its section;
  `must`, `should` or `may` keeps that level alone. It works with
  `section`. It is an option of `ietf_doc`, not a tool, because it
  reads the same text from the same place.

## Sources

- **Errata** come from the RFC Editor's
  `https://www.rfc-editor.org/api/v1/errata.json`, where
  `/errata.json` redirects. It holds every erratum, some 12 MB (under
  3 MB compressed), and there is no smaller way to ask for one RFC's:
  the per-RFC pages moved to errata.rfc-editor.org, which serves HTML
  for people. So whēkau fetches the file at most once an hour, keeps
  it at the edge, and finds an RFC's records by searching the text,
  parsing only those. In valid JSON a quote inside a string is
  escaped, so `{"errata_id"` and `"doc-id": "RFCn"` appear only where
  the file means them; each record's own `doc-id` is checked once it
  is parsed all the same. A record that does not parse means the file
  has changed shape, and whēkau says so.
- **IPR disclosures** come from Datatracker's API,
  `/api/v1/ipr/iprdisclosurebase/?docs__name__in=...&state=posted`,
  and, for the licensing declarations and patents, the same query on
  `holderiprdisclosure` and `thirdpartyiprdisclosure`. Like
  Datatracker's own search, it looks under every name the document
  has had, from `rev_history` in its `doc.json`: the drafts it
  replaced, and the draft an RFC came from, where most disclosures
  were made. Datatracker's search page sits behind a challenge meant
  for browsers, but the API does not. Contact addresses are left out.
  Cached for five minutes, as other Datatracker metadata is.
- **Requirements** are found in the text `ietf_doc` already reads:
  page breaks out, paragraphs joined, sentences split at full stops
  (not after "e.g.", "i.e.", "et al." and the like), and the sentences
  kept that have a key word in capitals. Lower-case "must" is
  ordinary English, as RFC 8174 says. Key words in quotes, as in BCP
  14's own boilerplate, are not requirements. Text before the first
  numbered section, the abstract and the status, is left out. The
  answer says whether the document cites BCP 14, since without that
  its capitals may not carry BCP 14's meanings.

## Consequences

- whēkau has twelve tools, and is 0.5.0.
- Errata cost one fetch of a large file an hour, shared by every
  RFC. If the RFC Editor publishes a smaller form, whēkau should
  move to it.
- Requirement sentences are found by punctuation, so the items of a
  list stand alone, cut off from the sentence that leads into them.
  The answer says so and suggests reading the section.
- Other tools seen that day are not taken up: a corpus of a working
  group's whole record searched by meaning (mnot's ietf-llm) needs
  storage and embeddings that whēkau does not keep, and IMAP search
  of the mail archive stays the fallback in 0007.
