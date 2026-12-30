# 0009. Searching the mail archive through IMAP

- **Status:** Accepted (Joe, 30 December 2026: "Ok", to a test of
  the server; built as a pull request for Joe to judge)
- **Recorded:** 30 December 2026

## Context

0007 left `ietf_mail` without a search: the archive's search page is
closed to robots, and its search API needs a key. On 30 December Joe
learnt that the API is meant for Datatracker alone and that no key
will come. 0007 named the fallback: the IETF's anonymous IMAP server,
imap.ietf.org, which RFC 7017 offers for reading the lists' archives.

A test from a Mac on 30 December found:

- anonymous LOGIN works with any password, and each list is a folder,
  `Shared Folders/LIST`;
- SEARCH by subject or sender over dnsop's 38,671 messages takes
  0.13 s, and so does a search of messages' text limited to December;
- a text search over all of dnsop takes 37 to 90 s, and over the ietf
  list's 146,859 messages more than three minutes: the server reads
  every message in the period, at about a millisecond each;
- every message carries an `Archived-At` header with its address in
  the archive, so a match leads straight to the pages `ietf_mail`
  reads already.

## Decision

`ietf_mail` takes `query` with `list`: words that must all match, in
the subject (the default), the sender (`in: from`) or the whole message
(`in: text`), with `since` and `before` as days. It connects to
imap.ietf.org on port 993 over TLS, logs in as anonymous, EXAMINEs the
list's folder, runs one UID SORT (RFC 5256), newest first by the
server's arrival date, fetches five header fields of the newest 50
matches, and logs out. UIDs are not in date order on every list: on
dnsop, mail from 2018 has higher UIDs than mail from 2021, while the
arrival dates agree with the messages' Date headers. Each match is shown with the archive's
ID, so that `message` reads it.

- **Text searches cover at most 92 days** (`TEXT_WINDOW_DAYS`), the
  last 92 unless `since` or `before` says otherwise. Longer ones would
  take minutes and load the IETF's server for every caller. For older
  discussion, search the subject, or use a web search, as 0007 says.
- **Words are printable ASCII**, sent as IMAP quoted strings, at most
  eight, each of at least three characters for text. Nothing a client
  sends chooses the host, the port or anything but the folder's last
  part, which is checked as a list name.
- **Limits:** 6 searches a minute per client (`SEARCH_LIMITER`), and
  each takes from the hourly budgets that fetches take from, 1 for a
  subject or sender search and 5 for text. One search may take 30 s
  from connecting to the last line; then the connection is closed.
- **The client is small and hostile-minded.** `src/imap.ts` reads only
  what this needs, bounds each response at 4 MB and a session at 8 MB,
  keeps at most 50 UIDs from a result, and throws only `ImapError`,
  which the fuzz test holds it to. `src/socket.ts` is the only file
  that imports `cloudflare:sockets`, so the tests run on plain Node.js
  (0004) against a made-up server.

## Not done

- **Searches over a whole list's text.** The server cannot do them
  quickly, and a cache of our own would mean keeping a copy of the
  archive, which whēkau does not do.
- **Non-ASCII words**, which would need IMAP literals. The lists are
  mostly in English; this can come if someone needs it.
- **Paging past the newest 50.** A shorter period or more words
  narrow a search instead.

## Unknown when written

Whether a Worker reaches imap.ietf.org. Its addresses are Azure's, not
Cloudflare's, so `connect()` should, but the first deploy is the test.
