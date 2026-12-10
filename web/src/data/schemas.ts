import { z } from "zod";
import { httpUrl, optionalHttpUrl } from "./httpUrl.ts";
import { HOME_PATH } from "./homePath.ts";
import { BRAND_IMAGE_PATH, REPO_SHORT_NAME, HEX_COLOUR, TENANT_FONTS, THEME_TOKENS } from "../theme/themeTokens.ts";

// Zod's eval feature probe trips the CSP (script-src 'self') even though it catches the error.
z.config({ jitless: true });

export const SCHEMA_VERSION = 1;

export const GRADES = ["A", "B", "C", "D", "F"] as const;

const grade = z.enum(GRADES);
const int = z.number().int();
const isoString = z.string();
const nullableNumber = z.number().nullable();

export const metadataSchema = z.looseObject({
  schema_version: int,
  org: z.string(),
  generated_at: isoString,
  snapshot_timestamp: isoString.nullable(),
  source: z.string(),
});

function view<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.object({ metadata: metadataSchema, ...shape });
}

const footerSchema = z.looseObject({
  source_url: z.string().optional(),
  privacy_url: z.string().optional(),
  notice: z.string().optional(),
});

const provenanceSchema = z.looseObject({
  checks_name: z.string().optional(),
  checks_repo_label: z.string().optional(),
  checks_repo_url: z.string().optional(),
  data_repo_label: z.string().optional(),
  data_repo_url: z.string().optional(),
  governance_body: z.string().optional(),
});

const catalogBrandingSchema = z.looseObject({
  name: z.string().optional(),
  browse_url: z.string().optional(),
  membership_scope: z.string().optional(),
  spec_name: z.string().optional(),
  spec_url: z.string().optional(),
});

/** Cosmetic, so lenient: entries the app cannot use are dropped (tenantTheme.ts) rather than failing the meta view. */
const tokenValuesSchema = z.record(z.string(), z.unknown()).transform((values) =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([token, value]) => (THEME_TOKENS as readonly string[]).includes(token) && typeof value === "string" && HEX_COLOUR.test(value),
    ),
  ) as Record<string, string>,
);

const tenantThemeSchema = z
  .object({ dark: tokenValuesSchema.optional().catch(undefined), light: tokenValuesSchema.optional().catch(undefined) })
  .optional()
  .catch(undefined);

/** Brand images ship with the site (CSP img-src 'self'), so only a path under public/brand/ is taken. */
const brandImageSchema = z
  .object({ src: z.string().regex(BRAND_IMAGE_PATH), alt: z.string() })
  .optional()
  .catch(undefined);

/** The header icon sits beside the visible name, so it needs no alt text. */
const logoSchema = z
  .object({ src: z.string().regex(BRAND_IMAGE_PATH) })
  .optional()
  .catch(undefined);

/** Entries that are not a repository name and a brand image path are dropped, like a bad theme colour. */
const repoIconsSchema = z
  .record(z.string(), z.unknown())
  .transform((icons) =>
    Object.fromEntries(
      Object.entries(icons).filter(
        (entry): entry is [string, string] => REPO_SHORT_NAME.test(entry[0]) && typeof entry[1] === "string" && BRAND_IMAGE_PATH.test(entry[1]),
      ),
    ),
  )
  .optional()
  .catch(undefined);

const voiceText = z.string().min(1).optional().catch(undefined);

/** The tenant's own wording; each key falls back to the neutral default on its own rather than failing meta. */
const voiceSchema = z
  .object({
    all_clear: voiceText,
    not_found_title: voiceText,
    not_found_body: voiceText,
    responsiveness: voiceText,
    invite: z
      .object({ label: z.string().min(1), url: z.string().regex(/^https:\/\//) })
      .optional()
      .catch(undefined),
    playful: z.boolean().optional().catch(undefined),
  })
  .optional()
  .catch(undefined);

const brandingSchema = z.looseObject({
  name: z.string(),
  short_name: z.string(),
  tagline: z.string(),
  site_title: z.string().optional(),
  provenance: provenanceSchema.optional(),
  catalog: catalogBrandingSchema.optional(),
  footer: footerSchema.optional(),
  theme: tenantThemeSchema,
  logo: logoSchema,
  artwork: brandImageSchema,
  font: z.enum(TENANT_FONTS).optional().catch(undefined),
  repo_icons: repoIconsSchema,
  voice: voiceSchema,
});

const featureFlagsSchema = z.looseObject({
  enable_maintainer_views: z.boolean(),
  enable_weekly_bulletin_export: z.boolean().optional(),
  enable_my_repos_filter: z.boolean().optional(),
  enable_pr_template_generator: z.boolean().optional(),
});

const signalSchema = z.object({
  column: z.string(),
  label: z.string(),
  group: z.string(),
  kind: z.enum(["count", "ratio", "days", "duration", "state"]),
});

export const metaSchema = view({
  config_version: z.string().nullable().optional(),
  pages: z.array(z.string()).optional(),
  home: z.string().regex(HOME_PATH).optional().catch(undefined),
  branding: brandingSchema,
  github_org: z.string().optional(),
  unmaintained_group: z.string().nullable().optional(),
  feature_flags: featureFlagsSchema,
  stale_threshold_hours: int,
  critically_stale_threshold_hours: int,
  snapshot_url: z.string().nullable().optional(),
  history_url: z.string().nullable().optional(),
  signals: z.array(signalSchema).optional(),
});

const checkStateSchema = z.enum(["pass", "fail", "unknown"]);

const repoRecordSchema = z.looseObject({
  repo_name: z.string(),
  score_composite: z.number(),
  score_letter: grade,
  checks: z.record(z.string(), checkStateSchema),
  category_stats: z.record(z.string(), z.tuple([int, int, int])),
  owner_handles: z.array(z.string()),
  repo_tier: z.string().nullable().optional(),
  score_structural: nullableNumber.optional(),
  score_activity: nullableNumber.optional(),
  "github.last_push": z.string().nullable().optional(),
  "ownership.owner_name": z.string().nullable().optional(),
  "ownership.lifecycle": z.string().nullable().optional(),
});

export const reposSchema = view({
  records: z.array(repoRecordSchema),
});

const historyPointSchema = z.tuple([isoString, nullableNumber, grade.nullable()]);

const gradeMixSchema = z.object({ A: int, B: int, C: int, D: int, F: int });

export const historySchema = view({
  dates: z.array(isoString),
  org_average: z.array(z.tuple([isoString, z.number()])),
  grade_counts: z.array(gradeMixSchema).optional(),
  repos: z.record(z.string(), z.array(historyPointSchema)),
});

const kpisSchema = z.object({
  repos: int,
  avg_composite: z.number(),
  grade_a: int,
  grade_f: int,
  stale: int,
  avg_coverage: z.number(),
  avg_measured_weight: z.number(),
});

const kpiDeltasSchema = z.object({
  repos: int,
  avg_composite: z.number(),
  grade_a: int,
  grade_f: int,
  stale: int,
});

const scoredRepoSchema = z.object({
  repo_name: z.string(),
  score_composite: z.number(),
  score_letter: grade,
});

const moverSchema = z.object({
  repo_name: z.string(),
  score_composite: z.number(),
  baseline_score: z.number(),
  delta: z.number(),
});

export const overviewSchema = view({
  kpis: kpisSchema,
  kpi_baseline: kpisSchema.nullable(),
  kpi_baseline_date: isoString.nullable(),
  avg_letter: grade,
  kpi_deltas: kpiDeltasSchema.nullable(),
  grade_mix: gradeMixSchema,
  unavailable_metrics: z.array(z.string()),
  activity_totals: z.record(z.string(), int),
  unmeasured_columns: z.array(z.string()),
  category_pass_rates: z.array(z.object({ category: z.string(), pass_rate: z.number() })),
  top_failing: z.array(z.object({ check: z.string(), failing: int })),
  highlights: z.object({
    top: z.array(scoredRepoSchema),
    bottom: z.array(scoredRepoSchema),
  }),
  gainers: z.array(moverSchema),
  losers: z.array(moverSchema),
  movers: z.array(moverSchema),
  movers_from: isoString.nullable(),
  movers_to: isoString.nullable(),
});

const repoCheckSchema = z.looseObject({ repo_name: z.string(), check: z.string() });

export const whatChangedSchema = view({
  snapshots: int,
  latest: isoString.optional(),
  previous: isoString.optional(),
  new_failures: z.array(repoCheckSchema),
  new_passes: z.array(repoCheckSchema),
  bulletin: z.string().optional(),
});

export const attentionSchema = view({
  records: z.array(
    z.looseObject({
      repo_name: z.string(),
      repo_tier: z.string(),
      score_composite: z.number(),
      score_letter: grade,
      reasons: z.string(),
    }),
  ),
});

const optionalText = z.string().nullable().optional();

export const atRiskSchema = view({
  enabled: z.boolean(),
  has_owner_data: z.boolean(),
  has_lifecycle_data: z.boolean(),
  baseline_date: isoString.nullable().optional(),
  skipped_metrics: z.array(z.string()).optional(),
  records: z.array(
    z.looseObject({
      repo_name: z.string(),
      owner_status: z.string(),
      owner: optionalText,
      lifecycle: optionalText,
      release: optionalText,
      score_composite: z.number(),
      score_letter: grade,
      score_activity: nullableNumber.optional(),
      days_since_push: nullableNumber.optional(),
      delta: nullableNumber.optional(),
      reasons: z.string(),
      catalog_link: optionalHttpUrl,
      production_or_release: z.boolean(),
    }),
  ),
});

const ownerRepoSchema = z.looseObject({
  repo_name: z.string(),
  score_composite: z.number(),
  score_letter: grade,
  score_activity: nullableNumber.optional(),
  lifecycle: optionalText,
  release: optionalText,
  catalog_link: httpUrl,
});

const unscoredOwnerRepoSchema = z.looseObject({
  repo_name: z.string(),
  lifecycle: optionalText,
  release: optionalText,
  catalog_link: httpUrl,
});

const groupRowSchema = z.looseObject({ repo_count: int, avg_score: z.number(), d_or_f: int });

export const ownersSchema = view({
  coverage: z.number(),
  has_owner_data: z.boolean(),
  groups: z.object({ theme: z.array(groupRowSchema).nullable(), squad: z.array(groupRowSchema).nullable() }),
  records: z.array(
    z.looseObject({
      owner: z.string(),
      owner_type: z.string(),
      owner_key: z.string(),
      repo_count: int,
      avg_score: z.number().nullable(),
      d_or_f: int,
      at_risk: int,
      unscored_count: int.default(0),
    }),
  ),
  grade_mix: z.record(z.string(), z.object({ A: int, B: int, C: int, D: int, F: int })),
  repos: z.record(z.string(), z.array(ownerRepoSchema)),
  unscored_repos: z.record(z.string(), z.array(unscoredOwnerRepoSchema)).default({}),
});

export const checksSchema = view({
  records: z.array(
    z.looseObject({
      check: z.string(),
      title: z.string(),
      category: z.string().nullable(),
      description: z.looseObject({}).nullable(),
      populated_pct: z.number(),
      pass_pct: nullableNumber,
      scored_by: z.looseObject({ metric: z.string() }).nullable(),
      has_remediation: z.boolean(),
      remediation: z
        .looseObject({
          title: z.string(),
          description: z.string(),
          source_url: httpUrl,
          snippet: z.string().nullable(),
          issue_body: z.string(),
        })
        .nullable(),
      pr_template: z.object({ branch: z.string(), title: z.string(), body: z.string() }).nullable(),
    }),
  ),
  review_window: z.object({
    snapshots: int,
    first: isoString.nullable(),
    last: isoString.nullable(),
  }),
  up_for_review: z.array(z.looseObject({ check: z.string(), kind: z.string() })),
  candidates: z.array(z.looseObject({})),
  groups: z.array(z.object({ name: z.string(), checks: z.array(z.string()) })),
  saturation_share: z.number().optional(),
  sparse_fill: z.number().optional(),
});

const metricRowSchema = z.looseObject({
  metric: z.string(),
  category: z.string(),
  weight_pct: z.number(),
  source: z.string(),
  rule: z.string(),
  missing_scores_as: z.number(),
  measured_pct: nullableNumber,
  defaulted_pct: nullableNumber,
  chaoss_metric: z.string(),
  provisional: z.boolean(),
  limitation: z.string(),
});

const proposedSchema = z.looseObject({
  version: z.string().nullable(),
  swaps: z.array(
    z.looseObject({
      metric: z.string(),
      replaces: z.string(),
      source: z.string(),
      rule: z.string(),
      in_snapshot: z.boolean(),
      measured_pct: nullableNumber,
    }),
  ),
  migration: z.record(z.string(), z.record(z.string(), int)),
  changes: z.array(
    z.looseObject({
      repo_name: z.string(),
      current: grade,
      proposed: grade,
      current_score: z.number(),
      proposed_score: z.number(),
      change: z.number(),
    }),
  ),
});

export const scoringSchema = view({
  version: z.string().nullable(),
  metrics: z.array(metricRowSchema),
  letter_bands: z.array(z.object({ grade, from: z.number(), to: z.number() })),
  proposed: proposedSchema.nullable(),
});

export const failingChecksSchema = view({
  records: z.array(z.object({ check: z.string(), failing: int })),
});

export const repoHistorySchema = view({
  dates: z.array(isoString),
  repos: z.record(z.string(), z.record(z.string(), z.array(nullableNumber))),
});

export const repoChecksSchema = view({
  repos: z.record(z.string(), z.record(z.string(), z.string().nullable())),
});

const findingRepoSchema = z.object({ repo_name: z.string(), score_letter: grade.nullable(), owner: optionalText });

export const componentsSchema = view({
  available: z.boolean(),
  collected_at: isoString.nullable().optional(),
  refreshed_at: isoString.nullable().optional(),
  summary: z.looseObject({ repos: int, with_file: int, with_problem: int }).optional(),
  findings: z
    .array(
      z.looseObject({
        code: z.string(),
        label: z.string(),
        severity: z.string(),
        repos: z.array(findingRepoSchema),
      }),
    )
    .optional(),
  components: z
    .array(
      z.looseObject({
        repo_name: z.string(),
        has_file: z.boolean(),
        type: optionalText,
        lifecycle: optionalText,
        owner: optionalText,
        release: optionalText,
        score_letter: grade.nullable().optional(),
        score_composite: nullableNumber.optional(),
        finding_count: int,
        file_url: optionalHttpUrl,
      }),
    )
    .optional(),
  relations: z
    .array(z.object({ repo_name: z.string(), relation: z.string(), target: z.string(), status: z.string() }))
    .optional(),
});

const upgradeJobRowSchema = z.looseObject({
  repo_name: z.string(),
  state: z.string(),
  reason: optionalText,
  "github.upgrade_job_runs_failed": nullableNumber.optional(),
  "github.upgrade_job_runs_total": nullableNumber.optional(),
  "github.requirements_pr_last_merged": optionalText,
  workflow_url: optionalHttpUrl,
});

const waveSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  epic: optionalText,
  done_rule: z.string(),
  available: z.boolean(),
  collected_at: isoString.nullable().optional(),
  refreshed_at: isoString.nullable().optional(),
  summary: z.record(z.string(), z.number()).optional(),
  records: z
    .array(
      z.looseObject({
        repo_name: z.string(),
        status: z.string(),
        pr_url: optionalHttpUrl,
        pr_title: optionalText,
        pr_age_days: nullableNumber.optional(),
        gaps: z.string(),
      }),
    )
    .optional(),
});

const campaignSchema = waveSchema.extend({
  advisory: optionalText,
  records: z
    .array(
      z.looseObject({
        repo_name: z.string(),
        status: z.string(),
        pr_url: optionalHttpUrl,
        pr_title: optionalText,
        pr_age_days: nullableNumber.optional(),
        gaps: z.string(),
        pinned: z.array(z.string()).optional(),
        runtime_exposed: z.boolean().optional(),
      }),
    )
    .optional(),
});

export const upgradesSchema = view({
  collectors: z.array(z.string()).optional(),
  upgrade_jobs: z
    .object({ collected_at: isoString.nullable(), states: z.record(z.string(), int), records: z.array(upgradeJobRowSchema) })
    .nullable(),
  waves: z.array(waveSchema),
  campaigns: z.array(campaignSchema).optional(),
  redundant_prs: z
    .object({
      collected_at: isoString.nullable(),
      refreshed_at: isoString.nullable().optional(),
      redundant: int,
      bot_prs_checked: int,
      records: z.array(
        z.looseObject({
          repo_name: z.string(),
          bot_pr_url: optionalHttpUrl,
          superseded_by_url: optionalHttpUrl,
          superseded_by_merged: z.union([z.string(), z.boolean()]).nullable().optional(),
          confidence: optionalText,
        }),
      ),
    })
    .nullable(),
});

export const SUPPORT_STATUSES = ["drift", "eol", "eol_soon", "ok", "unknown"] as const;

const supportCycleSchema = z.object({
  cycle: z.string(),
  start: isoString,
  end: isoString.nullable(),
  lts: z.boolean(),
  current: z.boolean(),
});

const supportProductSchema = z.object({
  product: z.string(),
  label: z.string(),
  source_note: z.string(),
  declared: z.string().nullable(),
  declared_kind: z.enum(["declared", "follows_tutor", "missing"]),
  detected: z.string().nullable(),
  detected_url: optionalHttpUrl,
  current: z.string().nullable(),
  current_end: isoString.nullable(),
  status: z.enum(SUPPORT_STATUSES),
  reason: z.string(),
  cycles: z.array(supportCycleSchema),
});

export const supportWindowSchema = view({
  available: z.boolean(),
  collected_at: isoString.nullable().optional(),
  declared_url: optionalHttpUrl,
  edit_url: optionalHttpUrl,
  refs: z.record(z.string(), z.object({ repo: z.string(), ref: z.string().nullable() })).optional(),
  window: z.object({ years_back: int.optional(), years_ahead: int.optional() }).optional(),
  summary: z.record(z.string(), int).optional(),
  products: z.array(supportProductSchema).optional(),
});

export const BLOCK_STATUSES = ["extracted", "built_in"] as const;

const sectionStamps = {
  collected_at: isoString.nullable().optional(),
  refreshed_at: isoString.nullable().optional(),
};

const datedCountSchema = z.object({ date: isoString, count: int });

const modularizationSchema = z.object({
  available: z.boolean(),
  ...sectionStamps,
  repo: z.string().nullable().optional(),
  ref: z.string().nullable().optional(),
  toggles_url: z.string().nullable().optional(),
  extracted_package: z.string().nullable().optional(),
  pins: z.record(z.string(), z.string().nullable()).optional(),
  pins_url: z.string().nullable().optional(),
  legacy_frontend: z.looseObject({ history: z.array(datedCountSchema).optional() }).optional(),
  summary: z.object({ blocks: int, extracted: int, percent_extracted: z.number() }).partial().optional(),
  blocks: z.array(z.object({ block: z.string(), toggle: z.string(), status: z.enum(BLOCK_STATUSES) })).optional(),
});

export const ORGANISATION_KINDS = ["domain", "other", "noreply", "personal", "unknown"] as const;

const trendCountsShape = {
  commits: int,
  authors: int,
  python_added: int,
  python_deleted: int,
  bot_commits: int,
  mechanical_commits: int,
  python_lines: int.nullable(),
};

const trendTotalsSchema = z.object({ commits: int, authors: int, python_lines: int.nullable() });

const trendsSchema = z.object({
  available: z.boolean(),
  ...sectionStamps,
  repo: z.string().nullable().optional(),
  ref: z.string().nullable().optional(),
  head: z.string().nullable().optional(),
  since: z.string().nullable().optional(),
  through: z.string().nullable().optional(),
  mechanical_max_files: int.nullable().optional(),
  summary: z
    .object({ first_year: int, latest_year: int, first: trendTotalsSchema, latest: trendTotalsSchema })
    .partial()
    .optional(),
  years: z
    .array(
      z.object({
        year: int,
        complete: z.boolean(),
        through: z.string(),
        ...trendCountsShape,
        organisations: z.array(
          z.object({
            name: z.string(),
            kind: z.enum(ORGANISATION_KINDS),
            authors: int,
            commits: int,
            domains: int.optional(),
          }),
        ),
      }),
    )
    .optional(),
  months: z.array(z.object({ month: z.string(), ...trendCountsShape })).optional(),
});

const packageCountSchema = z.object({ version: z.string().nullable(), count: int.nullable() });

const firstAndNowSchema = z.object({
  first: z.object({ release: z.string(), count: int }).nullable(),
  now: int.nullable(),
});

const extensionPointsSchema = z.object({
  available: z.boolean(),
  ...sectionStamps,
  packages: z.record(z.string(), z.string().nullable()).optional(),
  slots_roots: z.array(z.string()).optional(),
  summary: z
    .object({ filters: firstAndNowSchema, events: firstAndNowSchema, plugin_slots: firstAndNowSchema })
    .partial()
    .optional(),
  releases: z
    .array(
      z.object({
        release: z.string(),
        ref: z.string(),
        date: z.string(),
        filters: packageCountSchema,
        events: packageCountSchema,
        plugin_slots: z.object({ total: int, repos: z.record(z.string(), int) }),
      }),
    )
    .optional(),
});

const ticketCountsSchema = z.object({ total: int, open: int, closed: int });

const upgradeCostSchema = z.object({
  available: z.boolean(),
  ...sectionStamps,
  deprecations_url: optionalHttpUrl,
  unscheduled: ticketCountsSchema.partial().optional(),
  earlier: ticketCountsSchema.partial().optional(),
  withdrawn: ticketCountsSchema.partial().optional(),
  summary: z
    .object({
      releases: int,
      median_days_between: int.nullable(),
      deprecations: int,
      open_deprecations: int,
    })
    .partial()
    .optional(),
  releases: z
    .array(
      z.object({
        release: z.string(),
        date: z.string().nullable(),
        days_since_previous: int.nullable(),
        deprecations: ticketCountsSchema,
        breaking_changes: int.nullable(),
        notes_url: optionalHttpUrl,
      }),
    )
    .optional(),
});

export const platformSchema = view({
  available: z.boolean(),
  modularization: modularizationSchema,
  trends: trendsSchema.optional(),
  extension_points: extensionPointsSchema.optional(),
  upgrade_cost: upgradeCostSchema.optional(),
});

const levelSchema = z.enum(["pass", "warn", "fail", "unknown"]);

const subscoreSchema = z.object({ value: nullableNumber, help: z.string() });

const catalogDetailSchema = z.object({
  has_file: z.boolean(),
  has_entity: z.boolean(),
  owner: z.string(),
  owner_key: z.string().nullable(),
  type: z.string(),
  lifecycle: z.string(),
  release: z.string(),
  interest: z.string(),
  description: z.string().nullable(),
  links: z.array(z.object({ title: z.string(), url: httpUrl })),
  relations: z.array(z.object({ label: z.string(), target: z.string(), suffix: z.string() })),
  file_url: optionalHttpUrl,
  findings: z.array(z.object({ severity: z.string(), label: z.string() })),
});

const fixPrSchema = z.object({
  pr_number: int,
  pr_url: httpUrl,
  pr_title: z.string(),
  author: z.string().nullable(),
  is_draft: z.boolean(),
  created_at: isoString.nullable(),
  open_count: int,
});
export type FixPr = z.infer<typeof fixPrSchema>;

export const repoDetailSchema = view({
  catalog_available: z.boolean(),
  catalog_collected_at: isoString.nullable(),
  catalog_only: z.record(z.string(), catalogDetailSchema).default({}),
  fix_prs_collected_at: isoString.nullable().default(null),
  repos: z.record(
    z.string(),
    z.object({
      summary: z.object({ available: int, total: int, coverage_pct: z.number(), level: z.enum(["pass", "warn"]) }),
      subscores: z.object({ structural: subscoreSchema, activity: subscoreSchema }),
      metric_bars: z.array(
        z.object({
          metric: z.string(),
          state: z.enum(["measured", "defaulted", "unavailable"]),
          score: z.number(),
          weight: nullableNumber,
          letter: grade,
        }),
      ),
      category_cards: z.array(
        z.object({ name: z.string(), pass: int, fail: int, na: int, pass_rate: nullableNumber, level: levelSchema }),
      ),
      catalog: catalogDetailSchema.nullable(),
      fix_prs: z.record(z.string(), fixPrSchema).default({}),
    }),
  ),
});

const activityMonthSchema = z.looseObject({
  month: z.string(),
  opened: int,
  merged: int,
  closed_unmerged: int,
  open_at_end: int,
  median_first_response_hours: nullableNumber,
  answered_share: nullableNumber,
  median_merge_hours: nullableNumber,
  active_authors: int,
  new_authors: int,
  returning_authors: int,
  outside_merged_share: nullableNumber,
});

export const REPO_ACTIVITY_STATUSES = ["active", "quiet", "stalled"] as const;

const activityRepoSchema = z.looseObject({
  repo_name: z.string(),
  status: z.enum(REPO_ACTIVITY_STATUSES),
  prs_recent: int,
  merged_recent: int,
  authors_recent: int,
  open_prs: int,
  waiting_prs: int,
  median_first_response_hours_recent: nullableNumber,
  last_merge: isoString.nullable(),
});

const GITHUB_ISSUE_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/;

const GITHUB_SEARCH_URL = /^https:\/\/github\.com\/search\?/;

const inviteSchema = z.looseObject({
  repo: z.string(),
  number: int,
  title: z.string(),
  url: z.string().regex(GITHUB_ISSUE_URL),
  labels: z.array(z.string()),
  opened: isoString,
  assigned: z.boolean(),
  replied: z.boolean(),
});

export const FIRST_PR_OUTCOMES = ["merged", "closed", "open_answered", "open_recent", "waiting"] as const;

export const activitySchema = view({
  available: z.boolean(),
  collected_at: isoString.nullable().optional(),
  refreshed_at: isoString.nullable().optional(),
  since: isoString.optional(),
  until: isoString.optional(),
  note: z.string().optional(),
  skipped_repos: z.array(z.string()).optional(),
  thresholds: z.looseObject({ quiet_days: int, waiting_days: int, recent_days: int }).optional(),
  totals: z
    .looseObject({
      prs: int,
      merged: int,
      authors: int,
      outside_authors: int,
      authors_recent: int,
      new_authors_recent: int,
      median_first_response_hours_recent: nullableNumber,
      answered_share_recent: nullableNumber,
      median_merge_hours_recent: nullableNumber,
    })
    .optional(),
  months: z.array(activityMonthSchema).optional(),
  funnel: z
    .looseObject({ steps: z.array(z.looseObject({ step: z.string(), accounts: int, share: nullableNumber })) })
    .optional(),
  first_prs: z
    .looseObject({
      total: int,
      outcomes: z.record(z.enum(FIRST_PR_OUTCOMES), int),
      median_first_response_hours: nullableNumber,
      answered_share: nullableNumber,
    })
    .optional(),
  repos: z.array(activityRepoSchema).optional(),
});

export const firstIssuesSchema = view({
  available: z.boolean(),
  collected_at: isoString.nullable().optional(),
  refreshed_at: isoString.nullable().optional(),
  labels: z.array(z.string()).optional(),
  truncated: z.boolean().optional(),
  search_url: z.string().regex(GITHUB_SEARCH_URL).optional(),
  issues: z.array(inviteSchema).optional(),
});

export const VIEW_SCHEMAS = {
  meta: metaSchema,
  repos: reposSchema,
  history: historySchema,
  overview: overviewSchema,
  what_changed: whatChangedSchema,
  attention: attentionSchema,
  at_risk: atRiskSchema,
  owners: ownersSchema,
  checks: checksSchema,
  scoring: scoringSchema,
  failing_checks: failingChecksSchema,
  repo_history: repoHistorySchema,
  repo_checks: repoChecksSchema,
  components: componentsSchema,
  upgrades: upgradesSchema,
  support_window: supportWindowSchema,
  platform: platformSchema,
  repo_detail: repoDetailSchema,
  activity: activitySchema,
  first_issues: firstIssuesSchema,
} as const;

export type ViewName = keyof typeof VIEW_SCHEMAS;
export type View<Name extends ViewName> = z.infer<(typeof VIEW_SCHEMAS)[Name]>;

export const VIEW_NAMES = Object.keys(VIEW_SCHEMAS) as ViewName[];

export function viewFileName(name: ViewName): string {
  return `${name}.json`;
}

export type MetaView = View<"meta">;
export type ReposView = View<"repos">;
export type HistoryView = View<"history">;
export type OverviewView = View<"overview">;
export type WhatChangedView = View<"what_changed">;
export type AttentionView = View<"attention">;
export type AtRiskView = View<"at_risk">;
export type OwnersView = View<"owners">;
export type ChecksView = View<"checks">;
export type ScoringView = View<"scoring">;
export type FailingChecksView = View<"failing_checks">;
export type RepoHistoryView = View<"repo_history">;
export type RepoChecksView = View<"repo_checks">;
export type ComponentsView = View<"components">;
export type UpgradesView = View<"upgrades">;
export type SupportWindowView = View<"support_window">;
export type PlatformView = View<"platform">;
export type ActivityView = View<"activity">;
export type FirstIssuesView = View<"first_issues">;
export type FirstIssue = z.infer<typeof inviteSchema>;
export type ActivityMonth = z.infer<typeof activityMonthSchema>;
export type ActivityRepo = z.infer<typeof activityRepoSchema>;
export type RepoActivityStatus = ActivityRepo["status"];
export type FirstPrOutcome = (typeof FIRST_PR_OUTCOMES)[number];
export type Modularization = PlatformView["modularization"];
export type PlatformTrends = NonNullable<PlatformView["trends"]>;
export type TrendYear = NonNullable<PlatformTrends["years"]>[number];
export type TrendOrganisation = TrendYear["organisations"][number];
export type ExtensionPoints = NonNullable<PlatformView["extension_points"]>;
export type ExtensionRelease = NonNullable<ExtensionPoints["releases"]>[number];
export type UpgradeCost = NonNullable<PlatformView["upgrade_cost"]>;
export type UpgradeRelease = NonNullable<UpgradeCost["releases"]>[number];
export type DatedCount = z.infer<typeof datedCountSchema>;
export type SupportProduct = NonNullable<SupportWindowView["products"]>[number];
export type SupportCycle = SupportProduct["cycles"][number];
export type SupportStatus = SupportProduct["status"];
export type RepoDetailView = View<"repo_detail">;
