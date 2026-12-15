# Runbook

## Upstream outage (openedx tenant)

The Open edX tenant reads a CSV published by `openedx/wg-maintenance`; other tenants run their own collectors and are not affected by this source.

1. Verify the CSV URL in [dashboard/config/openedx/data_source.yaml](../dashboard/config/openedx/data_source.yaml).
2. Check the `data-freshness` workflow: it opens an issue when any source is over 2 days old.
3. The web app keeps serving the last published files from the `data` branch; publish status to users if the outage is long.

## Emergency pinning

1. Update `csv_url` to a known-good raw CSV snapshot URL.
2. Re-run the `build-scores` workflow and confirm it publishes fresh `scores.json` and `views/`.

## Live data

The site does not rebuild when data changes. Each collector pushes to the `data` branch, `sync-data.yml` (on `workflow_run`) mirrors every tenant's `views/` and `maintenance/` folders to the public `ossvitals-data` R2 bucket, and the production build reads them from `https://data.ossvitals.org` (`VITE_DATA_BASE` in `deploy-web.yml`; local dev and the audit harness keep using `/data`). Before the upload, `npm run validate-data -- --prune` checks every tenant in `tenants.json` against the schemas of its kind: health views are all required; a fleet tenant needs `apps.json`, `drift.json` and a `meta.json` that also passes the site check the data host is trusted by, and its other views are checked when present. A tenant with no views yet (just added, not collected) is skipped. A tenant whose views fail is left out of that upload (views and maintenance), so the bucket keeps its last good copy, the other tenants still sync, and the run fails afterwards. `deploy-web.yml` runs the same check on the bundled fallback copy with `--allow-optional`: a required view that does not parse blocks the deploy (the code no longer matches the data), while a failing optional fleet view is dropped from the bundle, as the pages treat it as absent. Objects carry `Cache-Control: no-cache`, so browsers revalidate by ETag. `deploy-web.yml` runs for code changes and once a day (03:17 UTC), so the bundled fallback is normally at most a day behind (a failed scheduled run skips that day's refresh), and the MCP Worker reads the same host. The build still bundles the `data` branch under `/data` as a fallback. Once per session and org, the site checks `meta.json` on the data host (5 second deadline, and its `schema_version` must match the build). If that fails, it logs a console warning and reads every view for that org from the bundled copy, so all views and the freshness banner describe the same snapshot. It keeps checking the data host in the background (after 30 s, 1, 2, then every 5 minutes), except when the host's `meta.json` does not match the build's schema, which only a new build fixes. Once the host answers, it drops that org's bundled views and the open pages reload from the host without a page refresh; until every view has reloaded, a page can briefly mix bundled and live views. After the switch, a view that fails on the host shows an error, as it does after a first check that passes. The bundled copy is as old as the last deploy, and the banner only flags it once it passes the stale threshold. After the check passes, a view that fails on the data host shows an error rather than falling back.

Everything in `ossvitals-data` is public. Private tenants never reach it; see [Private tenants](#private-tenants).

Between daily runs the `ossvitals-events` Worker (`events/`) refreshes the maintenance files per repo. Every two minutes it lists openedx repos by `pushed_at` (ETag, so an unchanged list is free) and searches PRs updated since its last look, then dispatches `collect-maintenance.yml` with `repos=<names>` once the workflow is idle and at least `MIN_DISPATCH_GAP_MINUTES` after the last dispatch. That run merges the refreshed repos into the published files (`collect_maintenance.py --merge`) and keeps the full run's `generated_at`, so `data-freshness` still notices a broken daily run; `refreshed_at` and `refreshed_repos` record the partial run, and the pages show it. The watcher keeps its watermarks in the private `ossvitals-events-state` bucket.

Limits:
- Upgrade-job health stays daily: workflow runs show up in neither signal.
- Both signals over-include (any branch push, PR comments), which only costs a few extra API calls per run.
- Both GitHub listings are eventually consistent and the watermarks have no overlap, so a push or PR update that shows up after a newer one was already seen waits for the next daily run.
- Each poll reads at most 300 repos and 300 PRs. After a long outage (an expired token, a paused Worker), anything older than that waits for the next daily run.
- A repo leaves `pending` once the dispatch is accepted, not once the run succeeds, so a partial run that fails waits for the next daily run. A rejected dispatch keeps the repos in `pending`, and the watermarks still move on.
- Both run one matrix job per health tenant in `dashboard/config/tenants.json`. `build-scores.yml` and `collect-maintenance.yml` both write `<org>/views` but keep separate concurrency groups (one per workflow and org), since a shared group would let a newer queued run cancel the pending one. Instead each publish step clones `data`, builds on that clone (build-scores builds its views from the clone's `<org>/maintenance`), and pushes; a rejected push starts over from a fresh clone, up to three times.
- A maintenance run that started before a scoring-code change on `main`, and whose push is retried after build-scores published, re-publishes views built by the older code until the next refresh or daily run.
- Files removed from the `data` branch stay in R2 until deleted by hand.

### Setting it up

Run wrangler from `events/` (it has wrangler installed), in this order:
1. Create both buckets: `npx wrangler r2 bucket create ossvitals-data` and `npx wrangler r2 bucket create ossvitals-events-state`.
2. Let any site read the public bucket: `npx wrangler r2 bucket cors set ossvitals-data --file ../scripts/r2_cors.json`.
3. Connect `data.ossvitals.org` to `ossvitals-data` (R2 → bucket → Settings → Custom Domains, or `npx wrangler r2 bucket domain add ossvitals-data --domain data.ossvitals.org --zone-id <ossvitals.org zone id>`). Leave `ossvitals-events-state` without a domain or public access.
4. Seed the public bucket locally, since `sync-data.yml` cannot be dispatched until it is on `main`: `scripts/data_branch_export.sh <dir> && scripts/sync_r2.sh <dir> ossvitals-data` (wrangler on PATH, logged in), then check `curl -sI https://data.ossvitals.org/openedx/views/meta.json`. Give the `CLOUDFLARE_API_TOKEN` repo secret R2 edit permission so the workflow can take over after the merge.
5. Create a fine-grained token with `Actions: read and write` on `UsamaSadiq/OSSvitals` only. Check it can read openedx too; this should print `200` and `x-ratelimit-limit: 30`, otherwise use a classic token with `public_repo`:
   ```
   curl -sS -H "Authorization: Bearer $TOKEN" "https://api.github.com/search/issues?q=org:openedx+is:pr&per_page=1" -D - -o /dev/null | grep -iE "^HTTP|ratelimit-limit"
   ```
6. Deploy the watcher and store the token, so it never ticks without one: `npx wrangler deploy && pbpaste | tr -d '\n' | npx wrangler secret put GITHUB_TOKEN` (`secret put` reads stdin when there is no terminal, so piping avoids storing an empty secret). Deploying before the merge is fine: `main` rejects the dispatches until `collect-maintenance.yml` has the `repos` input, and the changed repos wait in `pending`.
7. Merge; `deploy-web.yml` rebuilds the site against `data.ossvitals.org`, `deploy-mcp.yml` picks up the new `VIEWS_BASE`, and `deploy-events.yml` redeploys the watcher (the secret survives).
8. Watch the first ticks with `npx wrangler tail ossvitals-events`. The first one only records watermarks.

## Tenants

Each tenant owns its collector, its view files and its pages. They share only a thin contract, so one tenant's setup never blocks another.

### The tenant contract

A tenant is complete when `data/<org>/views/meta.json` exists on the `data` branch and every other view file its own pages read is present. The web app follows the subdomain: `<org>.ossvitals.org` loads `data/<org>/views/*.json`.

`meta.json` requires:
- `metadata` (`org`, `generated_at`, `snapshot_timestamp`, `schema_version`, `source`)
- `branding` (`name`, `short_name`, `tagline`; optional `site_title`, `provenance`, `catalog`, `footer`, `colors`)
- `feature_flags` (`enable_maintainer_views`)
- `stale_threshold_hours` and `critically_stale_threshold_hours`

and optionally `pages` (the paths the nav shows; omit it to show every page the tenant defines), `github_org`, `unmaintained_group`, and the openedx-shaped `config_version`, `signals`, `snapshot_url` and `history_url`. All other view schemas belong to the tenant.

### Adding a tenant

`dashboard/config/tenants.json` lists every tenant with its kind (`health` or `fleet`) and site. The web app and the MCP server bundle it at build time, and the fleet workflows run once per fleet org in it.

A **fleet** tenant (a company's forks of open source apps) needs no code:

1. Add `dashboard/config/<org>/` with `org_branding.yaml`, `apps.yaml` and `fleet.yaml` (only the overrides of `_kinds/fleet/defaults.yaml`; an empty file means all defaults). Wording the web app shows comes from `org_branding.yaml`; every key under `provenance` and `catalog` is optional and a missing key gives neutral text.
2. Add the org to `dashboard/config/tenants.json` (`{"kind": "fleet", "site": "https://<org>.ossvitals.org"}`) and the route to `web/wrangler.json` (`<org>.ossvitals.org`, custom domain), unless it has a share card (`share.image`), which gives it its own Worker instead (see the health steps below). `tests/test_tenant_index.py` checks that the folder, settings, inventory and route exist.
3. Merging deploys the web app and the MCP server (`mcp.ossvitals.org/<org>/mcp`); run `collect-fleet.yml` once to publish the first views instead of waiting for the schedule. `deploy-web.yml` bundles `views` and `maintenance` for every org folder on the `data` branch, `sync-data.yml` mirrors them to R2, and `data-freshness.yml` checks every org with `views/meta.json`.
4. Optional visual and accessibility gates: add a page inventory in `scripts/webaudit/pages.py` (`PAGES_BY_ORG`) and view fixtures in `tests/fixtures/<org>/views/`, build with `VITE_DEFAULT_ORG=<org>`, run `python scripts/web_audit.py --org <org> --dist <dir> --mode a11y`, and add a job to `.github/workflows/web-audit.yml`. Baselines live in `tests/baseline-web/<org>/`; generate them in CI (see below).
5. List the dashboard on `sites/landing/public/index.html` once it is public.

A **health** tenant (repo-health scores for one GitHub org, or for named repositories of a personal account) needs no code either. The web app and the scoring pipeline are shared; the tenant brings config:

1. Add `dashboard/config/<org>/` with:
   - `org_branding.yaml`: names and wording; `provenance.governance_body` is who decides scoring changes (the Scoring and Checks pages name it). For a link-preview card, run `python scripts/render_share_card.py --org <org>` (needs Playwright's Chromium and `npm ci` in `web`) and set `share.image` to the PNG it writes. Only a build with `VITE_DEFAULT_ORG=<org>` carries it, so a public tenant with `share.image` is deployed by `deploy-web.yml` from its own build to its own Worker, `ossvitals-<org>`, on its host: leave its host out of `web/wrangler.json`. That build reads the card from the tenant's published `meta.json` and checks it against the configured one; deploy-web runs again after every run that republishes `meta.json` (build-scores for a health tenant, collect-fleet for a fleet tenant), which brings the site up. Run them for the tenant right after making it public or adding a card. Until its published `meta.json` names the card, deploy-web does not deploy its own Worker and leaves a notice: the host keeps whatever serves it (the shared Worker for a host moving off it, nothing for a new tenant). A build that loses a published card fails, and so does the run after a successful republisher whose `meta.json` still lacks it. Nothing deletes a tenant's own Worker: before taking it back to draft or private, removing its `share.image`, or moving its host back to `web/wrangler.json`, delete it with `npx wrangler delete --name ossvitals-<org>` (it serves its last bundle, data included, until then). Moving an existing tenant's host from the shared Worker to its own is a custom-domain move: try it on a spare host first. A Worker running before the assets was ruled out: `_headers` (CSP, noindex) does not apply to its responses, and on the free plan its requests are refused past the daily limit instead of falling back to the assets.
   - `data_source.yaml`: `github_org`, `site_url`, `history_days`, and `csv_url` / `history_csv_url` (the snapshot the pipeline reads; see the next section when this repository collects it).
   - `health.yaml`: only the overrides of `_kinds/health/defaults.yaml`, usually `snapshot.collect: true` and a `pages` list. For a personal account (or an org whose dashboard covers only some repositories), list the repositories by name in `snapshot.include_repos`. Leave out `/maintenance` and `/components` unless the tenant has upgrade-job and catalog data: the overview drops their triage cards and Repo Detail its Catalog section with them.
   - `scoring.yaml`: the kind's weights total 0.90; add the tenant's own 0.10 metric (for example `metadata_compliance` over `github.description`, `github.license` and `github.topics`). `tests/test_config_layers.py` fails until every health tenant's weights total 1.
2. Add the org to `tenants.json` as a draft (`{"kind": "health", "site": "https://<org>.ossvitals.org", "visibility": "draft"}`) and preview it locally (next two sections).
3. To publish, follow "Draft tenants" below; `build-scores.yml` then scores it daily with every public health tenant.

### Health snapshots collected here

A health tenant without an upstream snapshot (openedx reads `openedx/wg-maintenance`) can have this repository collect one: set `snapshot.collect: true` in `<org>/health.yaml` and `github_org` in `<org>/data_source.yaml`, then run `PYTHONPATH=. python scripts/collect_health.py --org <org> --out-dir .cache/health/<org> [--previous-history <last dashboard_history.csv>]`. It needs `gh` authenticated (`GH_TOKEN`), reads only public data, and skips `.github`, forks and archived repos unless `snapshot` says otherwise.

With `snapshot.include_repos` set, every collector reads only the named repositories: it looks each one up instead of listing the account, and the PR and good-first-issue searches use `repo:` qualifiers instead of `org:`. That is what lets `github_org` be a personal account: without the list the collector refuses a user account, so a user that merely shares a tenant's name is never collected. A named repository that is missing (renamed, deleted, made private or misspelled) stops the snapshot run with its name, rather than dropping it from the history; the maintenance collectors log a warning and carry on. Fix the list in `health.yaml` to recover. Feed the output to `build_scores.py` and `build_views.py` with `DASHBOARD_DATA_FIXTURE=.cache/health/<org>`.

Once the tenant is public, `collect-health.yml` (daily, 07:53 UTC) runs this for every public health tenant with `snapshot.collect` on (`list_tenants.py --snapshot`) and pushes the two files to `<org>/snapshot/` on `data`, extending the history it finds there. Point the tenant's `data_source.yaml` at them (`csv_url` and `history_csv_url` on `raw.githubusercontent.com/<repo>/data/<org>/snapshot/`), and build-scores, which runs whenever collect-health succeeds (and at 08:23 as a fallback), scores them. `snapshot/` is not exported, so the CSVs never reach the bundle or R2. On onboarding, dispatch collect-health as soon as the commit that makes the tenant public lands: the build-scores run that push starts fails for that tenant alone (its snapshot does not exist yet), and collect-health's success starts a run that scores it.

### Draft tenants

A draft tenant (`"visibility": "draft"` in `tenants.json`, no `access`) keeps its config folder here so it can be collected and previewed locally, but nothing public serves it until it is switched to public, apart from the review preview below if someone runs it: `list_tenants.py` lists it only with `--visibility draft`, so no workflow matrix collects it; `data_branch_export.sh` exports only public tenants listed in `tenants.json`, so neither the bundled fallback nor `ossvitals-data` carries it; the MCP server does not know it; and `tests/test_tenant_index.py` fails if either Worker routes its host. Its slug, site and config folder are still public, in this repository and in the web bundle, which imports all of `tenants.json`. Use it to build and preview a tenant whose org has agreed to be named but not yet to a live dashboard; an org whose involvement is confidential needs a private tenant, whose config lives outside this repository. Never push a draft tenant's data to the `data` branch. `sync_r2.sh` only uploads, so taking a tenant that was already public back to draft also needs its `<org>/` prefix deleted from `ossvitals-data` by hand, and its own Worker deleted if it had one (`npx wrangler delete --name ossvitals-<org>`).

To let its maintainers review it first, run the `Preview a draft tenant` workflow with the org: it collects the tenant in the job, bundles its data into a build of the site and deploys that to its own Worker, `ossvitals-preview-<org>`, at `https://<org>-preview.ossvitals.org` (the web app maps `<org>-preview` hosts to `<org>` and marks them noindex). Nothing reaches the `data` branch or R2, and the landing page does not list it. The preview is unlisted and noindexed but not behind sign-in: anyone with the link can open it, so run it only for an org that has agreed to be named. It is a snapshot of the day it ran; run it again to refresh it. Once the tenant is public, delete the preview Worker in the Cloudflare dashboard.

README badges are `views/badges/<owner>/<repo>.json`, one per scored repository, served to shields.io from the `data` branch on GitHub. `sync_r2.sh` leaves them out, since it rewrites every file on each sync. Both publishing workflows clear that folder before copying, so a repository that leaves scoring loses its badge.

To publish it: remove `visibility` (or set it to `public`) and add its entry to `sites/landing/public/index.html`; add its host to `web/wrangler.json` only when it has no share card (`share.image`), since a tenant with one gets its own Worker. Before merging, dispatch `collect-health.yml` (for a `snapshot.collect` tenant) and a full `collect-maintenance.yml` run from the branch, so its snapshot and maintenance files are on the `data` branch: the merge's build-scores run then builds its views and the deploy-web run after it brings the host up. Then delete the preview Worker with `npx wrangler delete --name ossvitals-preview-<org>`.

### Private tenants

A private tenant (`"visibility": "private"` in `tenants.json`, with `access.email_domains`) is served only to people who sign in with Google under one of those domains. Everything this public repository runs skips it: `list_tenants.py` lists public tenants unless asked for `--visibility private`, `data_branch_export.sh` never exports its folder (so neither the bundled fallback nor `ossvitals-data` can carry it), and the MCP server does not know it. `tests/test_tenant_index.py` fails if its host is routed by the public web Worker, or if `dashboard/config/<org>/` exists here: its config names private repositories, so it lives in the tenant's own private runner repository.

How a request is served:
1. Cloudflare Access, one application per private host, sends unsigned-in visitors to Google and lets through only the allowed email domains.
2. The `ossvitals-gate` Worker (`gate/`, `run_worker_first`) checks the Access token again on every request: signature from `<team>.cloudflareaccess.com/cdn-cgi/access/certs`, issuer, the host's own application audience and the email domain against `tenants.json`. A missing setting fails closed (503).
3. It serves the web app (built by `deploy-gate.yml` with no bundled data) and `/data/<org>/{views,maintenance}/*.json` from the private `ossvitals-private-data` bucket, only for the org of the host, so one private tenant never reads another's data. Every response is `Cache-Control: private, no-cache` and `noindex`.

How data is collected: the runner repository calls `collect-private-fleet.yml` from this repository. A called workflow logs to the caller's run, so private repo names and errors never show in this repository's public logs. It copies the caller's `config/<org>/` into `dashboard/config/<org>/`, configures git and the collector with one read-only token per GitHub owner (`OWNER_TOKENS`), fetches the previous `drift.json`, `drift_history.json` and `feeds/kev.json` from the bucket, collects, validates (daily tier) and uploads under `<org>/`.

#### Setting up the platform (once)

1. `npx wrangler r2 bucket create ossvitals-private-data` from `gate/`. Never give it a custom domain or public access.
2. Zero Trust → Settings → Authentication: add the **Google** login method (not Google Workspace, which allows one directory only). Note the team domain, e.g. `https://<team>.cloudflareaccess.com`.
3. `printf %s https://<team>.cloudflareaccess.com | npx wrangler secret put ACCESS_TEAM_DOMAIN` from `gate/`.

#### Adding a private tenant

1. Add it to `tenants.json`: `{"kind": "fleet", "site": "https://<org>.ossvitals.org", "visibility": "private", "access": {"email_domains": ["example.com"]}}`, and its host to `routes` in `gate/wrangler.json` (custom domain), not to `web/wrangler.json`.
2. Zero Trust → Access → Applications → Add a self-hosted application for `<org>.ossvitals.org`, login method Google only, with one Allow policy: Include → *Emails ending in* each domain in `access.email_domains`. Copy its Application Audience (AUD) tag.
3. `printf %s <aud> | npx wrangler secret put ACCESS_AUD_<ORG>` from `gate/` (`<ORG>` upper-cased, `-` as `_`). Until it is set the site answers 503.
4. Create the private runner repository with `config/<org>/` (`org_branding.yaml`, `apps.yaml`, `fleet.yaml`, `updates.yaml`, as for a fleet tenant) and two workflows calling this one:
   ```yaml
   jobs:
     collect:
       uses: UsamaSadiq/OSSvitals/.github/workflows/collect-private-fleet.yml@main
       with: {org: <org>, tier: api}    # tier: clone in the weekly workflow
       secrets: inherit
   ```
   Its secrets: `OWNER_TOKENS` (a JSON object of GitHub owner to a read-only token: a fine-grained PAT or GitHub App installation token with Contents, Metadata, Pull requests and Actions read on that owner's repos), `CLOUDFLARE_API_TOKEN` (R2 read and write on `ossvitals-private-data`) and `CLOUDFLARE_ACCOUNT_ID`.
5. Merge, which deploys the gate with the new route, then run the runner's daily workflow once.

Limits:
- `data-freshness.yml` reads the `data` branch and so does not check private tenants yet.
- An expired Access session redirects data requests to the login page, which the browser blocks; the pages show a download error until reloaded.
- Only the fleet kind has a private collector workflow.

### Fleet tenants (Moneta)

A fleet tenant tracks a company's forks of open source apps against their upstreams. It has no CSV and no scoring; everything comes from the public GitHub API with the default token. The code is shared by every fleet tenant (`collectors/fleet/`, `scripts/collect_fleet.py`); a tenant is config only. Moneta (`moneta`, the Pressingly forks) is the first; see [Adding a tenant](#adding-a-tenant) for a new one.

- `dashboard/config/_kinds/fleet/defaults.yaml` holds the defaults for every fleet tenant: branches, `fork_release_tag`, the status ladder (thresholds and badge colours), history length, freshness, pages, and one entry per signal with `collect` (fetch it) and `show` (the surfaces it appears on: `card`, `table`, `detail`, `attention`, `overview_tile`, `csv`, `filter`) plus its own settings.
- `dashboard/config/<org>/fleet.yaml` overrides only what differs; mappings merge key by key and lists replace. Moneta sets `foss-main`/`foss-sandbox`, its `fork_release_tag` (`^v2\d\.\d{1,2}\.\d+$`) and turns `promotion` on. The merged result is validated against `schemas/fleet.schema.json`, and `collectors/fleet/settings.py` fails the run if an enabled signal lacks what it needs (`promotion` needs `branches.staging`) or a tenant's own status rule uses a threshold of a signal it turned off. When a tenant keeps the default ladder, thresholds of its disabled signals are dropped instead.
- `apps.yaml` lists the tracked repos: `class` (`fork` or `original`, set by hand), upstream, branches, licence (`licence` is the plain licence name used for counting, `licence_note` carries caveats), and the optional `platform` (`web` by default or `desktop`; the Apps page filters forks by it), `mcp_server`, `sso`, `e2e`, `runbook_url`, `purpose` and `what_we_changed`. A `FORK.md` on the production branch replaces `what_we_changed`. `updates.yaml` is the hand-written updates feed.
- An app may set `owner` when it lives outside `github_org` (one tenant can span several GitHub owners); `repo` names stay unique across owners, since views, badges and pages key on them. An optional `group` (e.g. `MFE`, `XBlock`) groups the Pins table, and apps archived on GitHub are marked there. `class: dependency` is a third-party repo the tenant installs but does not fork: it needs `owner` and `pin`, takes no fork fields, and appears only on the Pins page.
- `pin` (any class, optional `pin_note`) is the tag, branch or commit the production build installs, set by hand. The daily run writes `views/pins.json`: for our forks the newest release is our newest `fork_release_tag` tag, for originals and dependencies the repo's newest stable tag or its `release_tag` line. Fork releases, pins and the tag fallback for upstreams without GitHub releases all list tags under the pattern's literal prefix (`git/matching-refs`, one call for every match), so a repo with thousands of tags such as edx-platform still finds its release tags; a pattern without a prefix reads the newest 100 tags. A release line chosen with `release_tag` or `fork_release_tag` may number its releases without dots, as Open edX does (`release/ulmo.3`): its last number orders it. A tag pin on that line is counted in releases behind, a branch or commit pin in commits behind. A tenant with any pin gets `/pins` in its `meta.json` pages.
- Each GitHub call uses the token `GH_OWNER_TOKENS` (a JSON object of owner to token) holds for the owner it reads, `repos/<owner>/...` or a GraphQL `owner`, and `GH_TOKEN` otherwise, so one run can read private repos of several owners.
- Signals live in `collectors/fleet/signals/`, one module each, listed in order in `collectors/fleet/registry.py`. Each owns the record fields it returns; a field is absent when the tenant does not collect that signal and `null` when collecting it failed. `ForkContext` fetches what several signals share (comparison, tags, releases, base release) once per fork and only when a signal asks for it. `meta.json` carries `kind: fleet` and the manifest under `fleet`: `signals` lists every signal of the kind with `collect`, `show`, `tier`, `cadence`, the status `thresholds` it owns and its `settings`, and `statuses` is the full ladder with thresholds and colours. The `show` lists in the defaults name exactly where the pages display each signal, and every page gates its cards, table columns, CSV columns, filters, overview tiles, detail facts and attention reasons on them through one hook (`useSignalVisibility` in `web/src/kinds/fleet/visibility.tsx`). Data without a manifest shows everything.
- The **Signals** page (`/signals`) lists every signal of the kind with its state (shown, collected but not shown, off, hidden by you), where it shows, its settings, the statuses it can decide and any collection failures in the latest run. *Show in my view* hides a signal in that browser only (`localStorage`, per org) and never changes a status. *Propose a change* gives the `fleet.yaml` snippet with links to edit the file on GitHub or ask in an issue; the site itself never writes.
- `licence_watch` (on by default) reads upstream's licence file on the tracked `upstream_branch` (`repos/{upstream}/license?ref=`). GitHub cannot name many licences that matter here (BUSL and mixed licences come back as `NOASSERTION`), so the file's content hash is compared with the previous run's `drift.json` (passed to the collector through `--previous-dir`); when that run's lookup failed or the fork errored, the last `licence` state kept in each `drift_history.json` row is used instead, so trimming history shortens that memory. A new hash marks `changed_on` for `notice_days` (default 30). The SPDX id, when GitHub knows it, is compared with `licence` in `apps.yaml` (`-only`/`-or-later` ignored; unknown is never a mismatch). No licence file is reported, not treated as a failure. Pages say the file changed, never that upstream relicensed: a copyright-year edit changes the hash too.
- `exploitability` (off by default; Moneta turns it on) lists the upstream advisories that apply to our code and are in CISA's catalog of known exploited vulnerabilities. It is a `feed` signal: `collectors/fleet/feeds.py` downloads the catalog once per run whichever fork asks first, publishes a compact copy to `<org>/feeds/kev.json`, and when CISA is down falls back to the copy from the last run (`--feed-cache-dir`) while it is younger than `max_age_days` (default 7); past that the signal is `null` for that run and the run still succeeds. "Apply to our code" follows the status basis: advisories affecting the upstream release we are built on, or, when that is unknown, advisories published after our last upstream merge. Advisories without a CVE id cannot be checked and are counted as such. It also adds EPSS scores from FIRST (`api.first.org`, batches of 50, each CVE looked up at most once per run): the highest scores among the advisories that apply and how many reach `epss_min` (default 0.1, a 10% chance of exploitation in the next 30 days). When FIRST cannot be read, the previous run's scores for the same CVEs are kept with their date, and the CISA part is unaffected; after one failed lookup the run stops asking. Cards and Needs attention mention EPSS only when nothing applying is in CISA's catalog. No status rule uses either yet.
- `upstream_health` (off by default, on for Moneta) shows, never scores, how many people made half of upstream's commits in the last year (bots and agents excluded: `[bot]` accounts, Bot types, and logins such as `claude`, `cursoragent`, `github-actions`, `*-bot`, `*-translations`, plus `exclude_logins` in `fleet.yaml`; from GitHub's weekly contributor counts for the default branch, retried while GitHub is still computing them and otherwise carried from the last run with their date; a list GitHub cut at 100 authors reads "at least N people") and its release cadence (stable releases in the last year, days since the newest, median gap). An upstream that publishes no GitHub releases is shown as such, not as abandoned.
- `collect-fleet.yml` (daily) runs `scripts/collect_fleet.py --org <org>` (`api` tier) once per fleet org in `tenants.json`: `views/{meta,apps,drift,drift_history,updates}.json`, `badges/<repo>.json` (shields.io endpoint payloads) and `VERSIONS.md`, all under `<org>/` on the `data` branch. History is extended from the previous run's `drift_history.json`.
- `collect-fleet-weekly.yml` runs `scripts/collect_fleet.py --org <org> --tier clone` per fleet org: each fork is cloned once (blob-less, our production branch plus upstream's head and the upstream release the other signals compare against: the app's `release_tag` line, or the newest stable tag when upstream publishes no releases) and every enabled clone signal reads that clone and writes `views/<signal>.json`. `conflicts` lists the files a sync with upstream would conflict on (`git merge-tree`). `carried_patches` (off by default, on for Moneta) lists our own non-merge commits and marks those whose change upstream already has (`git log --cherry-mark`), which drop away at the next sync; the file versions those commits touch are fetched in one request per remote first, and when they exceed `max_prefetch_blobs` (default 20000) the commits are listed without comparing. `upgrade_risk` (off by default, on for Moneta) compares the migrations we carry with those upstream added since our last sync (files present at each tip but not at the merge base, so a migration added and later removed or renamed does not count; one we took from upstream is not ours). A migration is an entry directly in a folder named in `migration_dirs` (default `migrations` and `migrate`; add `versions` for Alembic), a file or a one-level folder as Prisma uses, never under a `spec`/`test`/`tests` folder or an `__init__.py`. Needs attention only for numbering risks: the same number on both sides in one folder, or both sides adding sequentially numbered migrations (under 8 digits) to one folder; timestamped migrations side by side are only shown on the app page. Release notes come from upstream releases above the release our production branch is built on (or, without one, above the newest release out by our last upstream merge), flagged by specific phrases such as "breaking change", an all-caps "BREAKING", a "Breaking" heading, "not backwards compatible" or "upgrade step is required", unless negated ("No breaking changes"). The pages work without any of these views.
- `fork_release_tag` (regex, per tenant or per app) picks which of our tags count as fork releases; `release_tag` (regex, optional, per app) picks one upstream release line when the upstream publishes several (Twenty: `^twenty/v...`) and replaces the any-version fallback for tag-only upstreams. `behind_release` and `ahead_release` count commits against the latest upstream release, beside the branch distance. An advisory's `affects_fork_release` compares its vulnerable version ranges with the upstream release our latest fork release is based on. The published `items` list keeps at most ten advisories, those that apply to that base first, then undetermined ones, then those that do not, each newest first; `published` is the total they are taken from. When the upstream tags its releases without publishing them on GitHub (Zammad), that base is the newest of its stable release tags in our history, so a fork that follows upstream's stable line is judged against that release rather than the development branch, and the release gap counts tags (dated by the commit of the first tag we lack). `affects_fork_release` is `null` (undetermined, counted in `undetermined_fork_release`) when the base cannot be found, when the ranges cannot be read, or when they name a version more than one release past upstream's newest (Plane's `< 1.17` while its newest release is v1.4.3), since such a range follows another numbering. `release_commit_off_branch: true` (per app) is for an upstream that commits each release only to its tag, one commit off `upstream_branch` (block/buzz): a fork exactly one commit behind such a tag, whose only missing commit is that tag commit, is based on it. It is opt-in because the check is topological: a fix committed only to the tag would look the same. Tags two or more commits off the branch are still not matched, and `behind_release` stays at 1 for such a fork. Status uses severe advisories affecting that base when it is known, otherwise severe advisories published since the upstream code we ship, the earlier of our last upstream merge and our latest release (`severe_since_our_code`). That window is by date: an advisory whose fix we already merged still counts until the next sync, since GitHub records no reliable fix commit to check against.
- "Latest release" means the newest stable tag cut from the production branch (a stable tag whose commit is not in upstream). "Maintainers" on an app are the people who merged its pull requests (all of them, paged) into the production branch of our fork (GraphQL `mergedBy`, bots skipped), never upstream maintainers. The collector cannot see production, so no page says "deployed".

## Validation checks

- Run tests: `python -m pytest -q tests`

## Web audit harness

[scripts/web_audit.py](../scripts/web_audit.py) captures screenshots and runs an
accessibility scan against a built `web/dist`. It serves it like the Cloudflare
Worker (SPA fallback and `_headers`, so a CSP violation fails the run). Views come
from the pinned fixture at a frozen instant, and the browser clock is frozen to
match.

### Setup

1. `pip install -r requirements-dev.txt`
2. `playwright install chromium`
3. `cd web && npm ci && npm run build`

Step 2 downloads the browser binary and is not optional.

### Modes

- `python scripts/web_audit.py --mode screenshots` captures every route at every
  viewport into `.ux-audit/web-current/<org>/`. Use it to look at a change, not to gate it.
- `python scripts/web_audit.py --mode a11y` runs the axe-core scan with no
  allowlist and exits 1 on any violation.
- `python scripts/web_audit.py --mode baseline` overwrites the committed
  reference PNGs in `tests/baseline-web/<org>/<viewport>/<page>.png`.
- `python scripts/web_audit.py --mode diff` compares a fresh capture against those
  baselines, writes diff images to `.ux-audit/web-diff/<org>/`, and exits 1 on a
  regression. CI runs this as a blocking gate.

Run `diff` and `baseline` through the container (below). Everything under
`.ux-audit/` is transient and gitignored; everything under `tests/baseline-web/`
is tracked.

### Baseline review workflow

Baselines are reviewed like code. A diff to `tests/baseline-web/<org>/` in a pull
request is a claim that the visual change is intentional, and a reviewer is
expected to open the images and agree with that claim.

1. Make the change, then run `--mode diff`.
2. If it fails, open the diff images and work out why.
3. Only once the change is understood and wanted, run `--mode baseline` and
   commit the updated PNGs alongside the code change that justifies them.

Never regenerate baselines to turn a red gate green.

### What makes the diff reproducible

| Input | Pinned by | Without it |
|---|---|---|
| The two upstream CSVs | `tests/fixtures/data/`, via `DASHBOARD_DATA_FIXTURE` | Upstream churn repaints the page with no code change |
| The clock | `DASHBOARD_FROZEN_NOW`, via [dashboard/lib/clock.py](../dashboard/lib/clock.py), plus the browser clock | The freshness chip, staleness banner and at-risk rules re-render every day |
| Set iteration order | `PYTHONHASHSEED=0` | Any view building a list from a set shuffles between runs |
| The build's commit | `GITHUB_SHA`, overwritten by the harness | The bulletin's commit line changes on every commit |
| Tie order in every ranking | [dashboard/lib/ordering.py](../dashboard/lib/ordering.py) | Repos on equal scores permute between machines |

Captures wait until every chart's rendered size stops changing, because charts
re-render when their container resizes. A flaky diff almost always means some
value is still unpinned: find it and fix it at the source rather than adding a
mask.

### Baselines are Linux-rendered, so use the container

Text rasterisation differs between operating systems by far more than the gate's
tolerance. There is one reference environment, the pinned
`mcr.microsoft.com/playwright/python` image, and both CI and contributors render
in it:

```bash
cd web && npm run build && cd ..
scripts/web_audit_container.sh --mode diff
scripts/web_audit_container.sh --mode baseline   # review and commit
python scripts/web_audit.py --mode a11y
```

The image is pinned by digest, not tag, because a tag is rebuilt for OS security
patches and a freetype or fontconfig change moves text rasterisation. The digest
appears in three places that must agree: the `container:` key in
`.github/workflows/web-audit.yml`, `IMAGE` in
[scripts/web_audit_container.sh](../scripts/web_audit_container.sh), and the
`playwright` pin in [requirements-dev.txt](../requirements-dev.txt). To move it:

```bash
docker pull mcr.microsoft.com/playwright/python:<new tag>
docker image inspect mcr.microsoft.com/playwright/python:<new tag> \
  --format '{{index .RepoDigests 0}}'
```

Update all three, regenerate the baselines in the same commit, and say in the
message that the image moved.

On Apple Silicon the container runs amd64 under emulation and can be flaky
(timeouts, partial captures). When it is, take the baselines from CI instead:
download the `web-visual-diff` artifact from the failing run, review every image
in its `web-current/<org>/` folder, and copy only the expected ones into
`tests/baseline-web/<org>/` before committing.

### Refreshing the data fixture

Rarely, and never to make a red gate green. See
[tests/fixtures/data/README.md](../tests/fixtures/data/README.md).

### Licence note

axe-core 4.10.2 is vendored at `scripts/webaudit/vendor/axe.min.js` under the
Mozilla Public License 2.0. It is an unmodified redistribution. Keep the licence
header intact, and see
[scripts/webaudit/vendor/README.md](../scripts/webaudit/vendor/README.md) for the
checksum, the upstream source, and the upgrade procedure.
