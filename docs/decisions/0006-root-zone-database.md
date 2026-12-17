# 0006. IANA's root zone database

- **Status:** Accepted (Joe, 17 December 2026: "yes please, go!")
- **Recorded:** 17 December 2026

## Decision

`iana_tld` reads IANA's root zone database. It works in one of two
ways:

- Give `tld` to get one TLD's record: its type and status, the
  manager, the administrative and technical contacts, the name
  servers with their addresses, the DS records, the dates, and the
  registry's website and RDAP server.
- Give `query` to list the TLDs whose name, type, status or manager
  contains every word.

## Sources

- **A TLD's record** comes from IANA's RDAP service,
  `https://rdap.iana.org/domain/TLD`. That is RFC 9083 JSON, made for
  programs, and much steadier than the database's HTML pages, which
  IANA redesigned recently. It is read defensively, because any member
  may be missing, and contacts are read from their jCards (RFC 7095).
- **The list** comes from the database's index page,
  `https://www.iana.org/domains/root/db`. It is the one place that
  gives every TLD's type, status and manager, including the 155 or so
  retired TLDs and the reserved ones, which have no RDAP record.
  `data.iana.org/TLD/tlds-alpha-by-domain.txt` has only the delegated
  names, so it is not used. As with IANA's protocol index (0005), if
  the page yields nothing, the tool says it has changed shape.

rdap.iana.org joins the allowed hosts. Records are cached for an hour
and the index for a day, and both count against the hourly budget.

## Not done

- The WHOIS server appears on the HTML page but not in RDAP. It is
  left out rather than read from the HTML.
- The registration history the HTML page shows is left out too.
- The root zone itself (`root.zone` from InterNIC) is a job for
  korimako's `dns_query` and `dns_audit`, which ask the root servers.
