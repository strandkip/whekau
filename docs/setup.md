# Deploying whēkau

This takes whēkau from nothing to a working MCP connector, the same
way korimako and kereru went. It is done once. After that, every push
to `main` that passes the tests is deployed by GitHub Actions.

These steps follow korimako's `docs/setup.md`, which has the long
version of each; Cloudflare's dashboard changes often, so expect the
odd menu to have moved.

## 1. A placeholder Worker called whekau

In https://dash.cloudflare.com, **Compute**, **Workers & Pages**,
**Create application**, **Start with Hello World!**, named exactly
`whekau`. The first deploy from GitHub replaces its code.

## 2. The deploy token

In the `whekau` Worker, **Settings**, **Builds**, **API token for
external CI/CD**, **Create token**, named `whekau GitHub Actions
deploy`, scope left as `whekau`. Copy it: it is shown once.

## 3. The secrets

At https://github.com/strandkip/whekau/settings/environments, **New
environment**, named `production`, then **Configure environment**:

1. Under **Deployment branches and tags**, choose **Selected branches and
   tags**, **Add deployment branch or tag rule**, ref type **Branch**, name
   pattern `main`, **Add rule**. Without it, a workflow on any branch could
   use the token.
2. Under **Environment secrets**, **Add environment secret**, twice:

- `CLOUDFLARE_API_TOKEN`: the token from step 2.
- `CLOUDFLARE_ACCOUNT_ID`: the 32 hexadecimal digits after
  `dash.cloudflare.com/` in the address bar.

If https://github.com/strandkip/whekau/settings/secrets/actions still has
repository secrets with these names, delete them once a deploy has
worked: a workflow on any branch can use those.

(The review's `LUMO_API_KEY` is an organisation secret, which public
repositories get without doing anything.)

## 4. Merge, and watch it deploy

Merge the pull request. Under the repository's **Actions** tab, the
**CI** run's **test** job runs, then **deploy**.

## 5. The name

In the `whekau` Worker, **Settings**, **Domains & Routes**, **Add**,
**Custom domain**: `whekau.mcp.strandkip.nl`. A custom domain added in
the dashboard survives wrangler's deploys (found with korimako).

## 6. Check that it answers

    curl https://whekau.mcp.strandkip.nl/

prints a short description. Then:

    curl -s -H 'content-type: application/json' \
        -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ietf_history","arguments":{"name":"rfc9110","limit":3}}}' \
        https://whekau.mcp.strandkip.nl/mcp

The answer is JSON, with text in `result.content[0].text`. If it says
that the IETF "turned whēkau away with a challenge meant for
browsers", Cloudflare's bot protection on ietf.org is stopping
Workers, and the IETF would have to allow it.

## 7. Add it to Claude

At https://claude.ai/customize/connectors, **Add custom connector**,
named `whekau`, URL `https://whekau.mcp.strandkip.nl/mcp`, no OAuth.

## Changing the limits

The per-client limits are in `wrangler.jsonc` and `src/limits.ts`, and
change with a pull request. The rest change without one: in the
`whekau` Worker, **Settings**, **Variables and Secrets**, **Add**, type
**JSON**, name `WHEKAU_CONFIG`, with any of these keys:

    {
      "fetchesPerHour": 5000,
      "fetchesPerClient": 2000,
      "nitsLookups": 100,
      "anchorsPerCall": 50,
      "timeoutMs": 10000,
      "pageLength": 40000
    }

Those are the defaults; leave out any key to keep its default. The
bounds are in `src/limits.ts`. A mistake stops every tool with a
message saying what is wrong, and the front page still answers, so
check one tool after saving. `keep_vars` in `wrangler.jsonc` keeps the
variable across deploys.

## Later

- Dependabot opens a pull request when idnits3 has a new release
  (decision 0003). Merging it deploys the new checker.
- **Workers & Pages**, **whekau** shows request counts and errors.
  Workers Logs are off on purpose.
