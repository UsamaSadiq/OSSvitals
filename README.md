# OSSvitals

![License](https://img.shields.io/badge/License-AGPL3.0-blue.svg)

OSSvitals grades the repository health of a GitHub organization, every day, on a published method. Each tenant is one organization with its own scoring configuration and dashboard. The project is licensed under AGPL-3.0-or-later.

**Live tenants:**
- Open edX: https://openedx.ossvitals.org/ (169 repositories)
- Moneta: https://moneta.ossvitals.org/
- Necoz: https://necoz.ossvitals.org/

OSSvitals is an unofficial community project. It is not affiliated with or endorsed by Axim Collaborative or any tenant organization. Open edX is a registered trademark of Axim Collaborative.

## Key Features
- 9-metric scoring system cross-referenced to CHAOSS metrics and OpenSSF Scorecard checks
- Historical trend analysis and delta detection
- Deep linking and exports
- Configurable remediation snippets and auto-PR generation
- Per-tenant configuration and visualization rules

## Scoring and independence
How scores are computed (metrics, weights, thresholds, grade bands, missing-data policy) is shown on each dashboard's **How Scoring Works** page, generated from the health kind's [scoring.yaml](dashboard/config/_kinds/health/scoring.yaml) with any `dashboard/config/<org>/scoring.yaml` of the tenant merged over it.

Every check, weight, threshold and score for public repositories stays open and reproducible.

Scores are not estimates. They are computed by that published method from real data that the repo health checks collect from every repository through daily jobs. Labels such as "at risk" describe what those checks measure, not a judgement of any project or person. The dashboard is provided without warranty; to report an error or ask for a correction, open an issue on this repository.

## Connect an agent
The published data is also served over the Model Context Protocol, read-only and without auth, at `https://mcp.ossvitals.org/<tenant>/mcp` (for example `openedx`, `moneta` or `necoz`). Add it as a custom connector in claude.ai, or in Claude Code:

```bash
claude mcp add --transport http ossvitals https://mcp.ossvitals.org/openedx/mcp
```

Tools, limits and local development are described in [mcp/README.md](mcp/README.md).

To act on what the dashboard reports, `skills/openedx-remediate/` is a Claude Code skill that turns one failing check on an Open edX repository into one validated draft pull request on your own fork, refusing with evidence when the fix would be wrong for that repo. Install it with `ln -s "$PWD/skills/openedx-remediate" ~/.claude/skills/openedx-remediate` and see [skills/openedx-remediate/SKILL.md](skills/openedx-remediate/SKILL.md).

## Adding a tenant
A tenant is a GitHub organization with its own folder under `dashboard/config/<tenant>/` (at least `org_branding.yaml`), its own collector and its own pages. Open an issue describing the organization and which checks it already runs, or follow the steps in [docs/RUNBOOK.md](docs/RUNBOOK.md#adding-a-tenant).

## Run your own
The quickest way to get a dashboard for a public GitHub organization is to [request one](https://github.com/UsamaSadiq/OSSvitals/issues/new?template=new-dashboard.yml). It is free, needs no access to your repositories, and you review an unlisted preview (anyone with its link can open it) before the dashboard is listed.

To run your own copy instead, fork this repository. Before you do, note:
- OSSvitals is licensed under AGPL-3.0-or-later. If people use your modified copy over a network, publicly or not, you must offer them the source of your version. Point every source link at your fork: the dashboard footer (`footer.source_url`), the landing page and the README.
- The tenant names, logos, artwork, colours and slogans in this repository (under `dashboard/config/<org>/`, `web/public/brand/<org>/`, `tests/fixtures/<org>/` and `tests/baseline-web/<org>/`) belong to their owners. Some are used with the organization's agreement, others as unofficial references. Either way they are not yours to reuse: remove them and use your own.
- A copy you run is yours. It is not affiliated with or endorsed by this project or any tenant organization, and must not present itself as ossvitals.org or one of its dashboards.
- It comes without warranty or support. Issues here are for this project and its hosted dashboards.
- What your dashboard publishes about people is your responsibility. [docs/PRIVACY.md](docs/PRIVACY.md) describes the approach this project takes.

### Preview a dashboard locally
You need Python 3.12, Node 24 and the [GitHub CLI](https://cli.github.com/) signed in (`gh auth login`). Everything the collectors read is public.

```bash
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt -r requirements-collectors.txt
(cd web && npm ci)
```

1. Copy `dashboard/config/necoz/` to `dashboard/config/<org>/`. Necoz is a health tenant that collects its own snapshot, so it is the simplest one to start from. Then edit:
   - `data_source.yaml`: set `github_org` and `site_url`. Replace `UsamaSadiq/OSSvitals` with your fork and `necoz` with `<org>` in every URL and in `history_repo` and `history_path`.
   - `org_branding.yaml`: rewrite the names, tagline and wording, and the `provenance` and `footer` blocks, which name Necoz's maintainers and link to this repository. Delete Necoz's `logo`, `artwork`, `share`, `voice`, `repo_icons` and `theme` blocks, or point them at your own files. A link-preview card can be drawn with `scripts/render_share_card.py`.
   - `health.yaml`: the pages to show, the page the site opens on (`home`) and the optional collectors. A collector's page appears only when it is in `pages`.
   - `scoring.yaml`: the tenant's own metric; see [Adding a tenant](docs/RUNBOOK.md#adding-a-tenant).
2. Add the org to `dashboard/config/tenants.json` as a draft: `"<org>": {"kind": "health", "site": "https://<org>.<your-domain>", "visibility": "draft"}`.
3. Collect the data, build the views and serve the site:

   ```bash
   export PYTHONPATH=.
   python scripts/collect_health.py --org <org> --out-dir .cache/health/<org>
   python scripts/collect_maintenance.py --org <org> --out-dir .cache/maintenance/<org>
   DASHBOARD_DATA_FIXTURE=.cache/health/<org> python scripts/build_scores.py --org <org> --out-dir web/public/data/<org>
   DASHBOARD_DATA_FIXTURE=.cache/health/<org> python scripts/build_views.py --org <org> --out-dir web/public/data/<org>/views --maintenance-dir .cache/maintenance/<org>
   cd web && VITE_DEFAULT_ORG=<org> npm run dev
   ```

   The site is then at http://localhost:5173. `collect_maintenance.py` feeds the pages in the Community and Maintenance sections of the nav; without it they show no data.

### Host it
The workflows in `.github/workflows/` run the same steps daily on GitHub Actions, publish the data to a `data` branch and deploy to Cloudflare, all within free tiers. They are written for ossvitals.org and its tenants. This part has not been run end to end on a fork, so expect to adjust it. Do these before your first push to `main`, since a push starts the deploy workflows:
1. **Remove the other tenants.** Delete their `dashboard/config/<org>/` folders, their `tenants.json` entries, `web/public/brand/<org>/`, `tests/fixtures/<org>/`, `tests/baseline-web/<org>/` and their landing-page cards in `sites/landing/`. Delete `sites/placeholder/` together with its `placeholder` entry in the `deploy-sites.yml` matrix. A tenant left as a draft is still bundled into the site, artwork included. Then point the defaults at your tenant: `FALLBACK_ORG` in `web/src/data/org.ts`, `DEFAULT_ORG` in `dashboard/lib/config.py` and the `org` input of `collect-maintenance.yml`. Drop the `next` route in `web/wrangler.json` and its `next` alias in `org.ts`, which point at Open edX.
2. **Remove the parts you don't run.** The events watcher, the private-tenant gate and the private fleet runner deploy or run on their own (`deploy-events.yml`, `deploy-gate.yml`, `collect-private-fleet.yml`) and need Cloudflare resources and secrets of their own. Delete those workflows, or set them up first by following [docs/RUNBOOK.md](docs/RUNBOOK.md). `web-audit.yml` runs accessibility and pixel audits of the Open edX and Moneta dashboards on every pull request and push: drop those jobs and keep `tests`, or repoint them at your tenant with the [Web audit harness](docs/RUNBOOK.md#web-audit-harness).
3. **Use your own name.** A fork must not look like OSSvitals. Replace or remove the OSSvitals name and logo, which you can list with `git grep -il ossvitals -- ':!*.md'`: the landing page in `sites/landing/` (or delete `sites/` and `deploy-sites.yml`), the favicons, the page titles and Open Graph tags in `web/index.html`, the README badge label (`dashboard/lib/badges.py`, `web/src/pages/RepoDetail/ReadmeBadge.tsx`), the MCP server's name and instructions in `mcp/src/server.ts`, and the issue templates. The command skips Markdown, so also rewrite `README.md`, `CONTRIBUTING.md`, `docs/PRIVACY.md` and `mcp/README.md`, which describe this project and its hosted dashboards.
4. **Use your domain and repository.** Add your domain to Cloudflare. Replace `ossvitals.org` and `UsamaSadiq/OSSvitals` in every file that names them, which you can list with `git grep -l -e ossvitals.org -e UsamaSadiq/OSSvitals -- ':!*.md'`. That covers the workflows, the `wrangler.json` files, `web/public/_headers` (its Content-Security-Policy must allow your data host), the web app, the collectors' User-Agent and the tests. The tests in `tests/`, `web/src` and `mcp/test` assert these hosts and the removed tenants, and the deploy workflows run them, so update them in the same change.
5. **Create the data bucket.** Create an R2 bucket for the published data (`BUCKET` in `sync-data.yml`), allow cross-origin reads with `scripts/r2_cors.json`, connect it to a `data.` subdomain, and point `VITE_DATA_BASE` in `deploy-web.yml` and `VIEWS_BASE` in `mcp/wrangler.json` at it. [Setting it up](docs/RUNBOOK.md#setting-it-up) has the commands.
6. **Create the `data` branch.** A fork copies only `main`, and the collectors clone `data`: `git switch --orphan data && git commit --allow-empty -m "chore: start the data branch" && git push origin data && git switch main`.
7. **Enable Actions and Issues, and add secrets.** Enable Actions on your fork (GitHub keeps a fork's workflows, schedules included, off until you do) and Issues, where `data-freshness.yml` files its stale-data alerts, and add the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Create the token from Cloudflare's "Edit Cloudflare Workers" template, limited to your account and zone, and add Workers R2 Storage: Edit; the template's zone permissions are what let the Workers attach your custom domains. `GITHUB_TOKEN` is provided by Actions.
8. **Publish your tenant** by following [Draft tenants](docs/RUNBOOK.md#draft-tenants). Until one tenant is public, `deploy-web.yml` has no data to export and fails.

## Contributing
Contributions are accepted under AGPL-3.0-or-later with a DCO sign-off. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy
What the dashboard shows about people, and how to ask for a correction: [docs/PRIVACY.md](docs/PRIVACY.md).
