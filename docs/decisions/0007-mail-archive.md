# 0007. The mail archive, without its search

- **Status:** Accepted (Joe, 27 December 2026: "Yes go with that")
- **Recorded:** 27 December 2026

## Decision

`ietf_mail` reads the IETF's mail archive, mailarchive.ietf.org,
through the pages it serves to anyone without JavaScript, which its
robots.txt leaves open. It does three things:

- With `list`, it gives a month of a list's messages, by thread or by
  date, each with its ID, subject and author. `match` keeps the
  messages whose subject or author has every word given.
- With `message`, it gives one message: its main headers, its text as
  the archive decoded it, its attachments, and its thread.
- With `find_list`, it finds lists by name.

## Sources

- **A month** is the static index,
  `/arch/browse/static/LIST/YYYY-MM/` by date, or
  `/arch/browse/static/LIST/thread/YYYY-MM/` by thread. The thread
  index holds the threads begun in that month, with all of their
  messages, even those sent later. The date index holds the messages
  sent in that month. For a month in a quiet year, the archive sends
  browsers on to the whole year's index with a meta refresh, and
  whēkau follows it. By date, it keeps that month's days; by thread,
  it shows the whole year and says so.
- **A message** is its page, `/arch/msg/LIST/ID/`. The archive has
  already decoded it: MIME, transfer encodings and character sets.
  That is why whēkau reads the page and not the raw message at
  `.../download/`, which the page marks nofollow.
- **The lists** come from `/arch/browse/`, which shows public lists
  only.

`checkUrl` holds the mail archive to `/arch/browse/...` and
`/arch/msg/LIST/ID/`, with no query string. So even a redirect cannot
take whēkau to the search, the advanced search, the exports or the
downloads. The current month's index is cached for five minutes, past
months and the list of lists for a day, and messages for an hour,
since their threads grow. Everything counts against the hourly budget.

## Not done

- **Searching messages' text.** `/arch/search/` is disallowed by
  robots.txt and guarded by a challenge meant for browsers, as it was
  on 16 December (0002). The search API, `/api/v1/message/search/`,
  needs a key that the IETF issues for each endpoint. Joe is asking
  for one. Once it is set as a Worker secret, `ietf_mail` can take a
  `query`. The API searches one public list at a time, takes an
  Elasticsearch query string and a start date, and returns full
  messages.
- **Meanwhile, the agent's own web search.** A search such as
  `site:mailarchive.ietf.org dnsop "NSEC3 iterations"` returns links
  to messages, which `ietf_mail` reads as they are, so its description
  suggests it (Joe, 27 December 2026). whēkau does not call a search
  engine itself: that would mean scraping one against its terms or
  paying for an API. Search engines index part of the archive, late,
  and show their top results, so this finds where something was
  discussed, but cannot show that nothing was.
- **IMAP at imap.ietf.org** (RFC 7017). The name still points at
  Azure, so a Worker could reach it. It would mean writing and fuzzing
  an IMAP client, and its SEARCH on mailboxes of tens of thousands of
  messages may be slow. It is the fallback if no key comes.
