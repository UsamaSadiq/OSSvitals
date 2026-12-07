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
The quickest way to get a dashboard for a public GitHub organization is to [request one](https://github.com/UsamaSadiq/OSSvitals/issues/new?template=new-dashboard.yml). It is free, needs no access to your repositories, and you review a private preview before anything is public.

To run your own copy instead, fork this repository. Before you do, note:
- OSSvitals is licensed under AGPL-3.0-or-later. If you run a modified copy as a public site, you must offer its users the source of your version.
- The tenant names, logos, artwork, colours and slogans in this repository (under `dashboard/config/<org>/` and `web/public/brand/<org>/`) belong to those organizations and are used here with their permission. They are not yours to reuse: replace them with your own.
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
   - `data_source.yaml`: set `github_org` and `site_url`, and in every URL replace `UsamaSadiq/OSSvitals` with your fork and `necoz` with `<org>`.
   - `org_branding.yaml`: names, tagline and wording. Delete Necoz's `logo`, `artwork`, `share`, `voice`, `repo_icons` and `theme` blocks, or point them at your own files. A link-preview card can be drawn with `scripts/render_share_card.py`.
   - `health.yaml`: the pages to show, the page the site opens on (`home`) and the optional collectors.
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

   The site is then at http://localhost:5173. `collect_maintenance.py` feeds the Activity and Good First Issues pages, and you can skip it if `health.yaml` leaves them off.

### Host it
The workflows in `.github/workflows/` run the same steps daily on GitHub Actions, publish the data to an orphan `data` branch and deploy to Cloudflare, all within free tiers. They are written for ossvitals.org, so a fork needs these changes first:
- Enable Actions on your fork. GitHub keeps a fork's workflows, schedules included, off until you do.
- Add the repository secrets `CLOUDFLARE_API_TOKEN` (Workers and R2 edit) and `CLOUDFLARE_ACCOUNT_ID`. `GITHUB_TOKEN` is provided by Actions.
- Add your domain to Cloudflare and replace `ossvitals.org` in `.github/workflows/`, `web/src/data/org.ts`, `web/vite.config.ts`, `web/index.html`, the `wrangler.json` files under `web/`, `mcp/` and `sites/`, and the landing page in `sites/landing/`.
- Replace `UsamaSadiq/OSSvitals` with your fork in `web/src/data/org.ts`, `web/src/kinds/fleet/paths.ts`, `web/src/layout/siteMeta.tsx`, `scripts/check_freshness.py` and `events/wrangler.json`.
- Create an R2 bucket for the published data (`BUCKET` in `sync-data.yml`) on a `data.` subdomain of your domain, and point `VITE_DATA_BASE` in `deploy-web.yml` and `VIEWS_BASE` in `mcp/wrangler.json` at it.
- Set the existing tenants (`openedx`, `moneta`, `necoz`) to `"visibility": "draft"` in `tenants.json`, so your fork neither collects nor deploys them. Some tests assume they are public; adjust or remove those tests.
- When the preview looks right, publish your tenant by following [Draft tenants](docs/RUNBOOK.md#draft-tenants).

The events watcher (`events/`), the private-tenant gate (`gate/`) and the private fleet workflow are optional. [docs/RUNBOOK.md](docs/RUNBOOK.md) covers each one, and fleet tenants as well as health ones.

## Contributing
Contributions are accepted under AGPL-3.0-or-later with a DCO sign-off. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy
What the dashboard shows about people, and how to ask for a correction: [docs/PRIVACY.md](docs/PRIVACY.md).
