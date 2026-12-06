import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { Loading } from "../../components/Loading";
import { useView } from "../../data/useView";
import { usePageTitle } from "../../layout/pageTitle";
import { SiteFreshnessBanner } from "../../layout/SiteFreshnessBanner";
import { FirstIssuesList } from "./FirstIssuesList";

/** On the Activity page: shown only when the list loads, so a missing or broken list never costs the page. */
export function FirstIssuesSection() {
  const firstIssues = useView("first_issues");
  if (firstIssues.status !== "ready" || !firstIssues.data.available) return null;
  return (
    <section className="activity-section" id="first-issues" aria-labelledby="activity-first-issues">
      <h2 id="activity-first-issues">Good first issues</h2>
      <FirstIssuesList view={firstIssues.data} />
    </section>
  );
}

function FirstIssuesContent() {
  const firstIssues = useView("first_issues");
  if (firstIssues.status === "loading") return <Loading label="Loading issues…" />;
  if (firstIssues.status === "error") return <ErrorState title="The issue list could not be loaded." detail={firstIssues.error.message} />;
  if (!firstIssues.data.available) {
    return <EmptyState kind="info" title="No issues collected yet." body="They are published daily by the collect-maintenance workflow; check back after its next run." />;
  }
  return <FirstIssuesList view={firstIssues.data} />;
}

export function FirstIssues() {
  usePageTitle("Good First Issues");
  return (
    <section className="page" aria-labelledby="page-title">
      <h1 id="page-title">Good First Issues</h1>
      <p className="page-lede">Open issues the maintainers have marked as a good place to start, across every repository here.</p>
      <SiteFreshnessBanner />
      <FirstIssuesContent />
    </section>
  );
}
