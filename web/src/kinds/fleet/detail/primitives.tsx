import type { ReactNode } from "react";

export const NOT_CHECKED_TEXT = "Could not be checked in the last run";

export function NotChecked() {
  return <p className="app-not-checked">{NOT_CHECKED_TEXT}</p>;
}

export function external(href: string | null | undefined, text: string): ReactNode {
  if (!href) return text;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
}

export function DetailSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} className="overview-section app-section" aria-labelledby={headingId} tabIndex={-1}>
      <h2 id={headingId}>{title}</h2>
      {children}
    </section>
  );
}

export function SubSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="app-subsection" aria-labelledby={id}>
      <h3 id={id} className="detail-subheading">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function Collapsed({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="app-collapsed">
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

export interface KeyValueItem {
  term: string;
  value: ReactNode;
  note?: ReactNode;
}

export function KeyValueTable({ label, items }: { label: string; items: readonly KeyValueItem[] }) {
  return (
    <div role="group" aria-label={label}>
      <dl className="kv-table">
        {items.map(({ term, value, note }) => (
          <div key={term} className="kv-row">
            <dt>{term}</dt>
            <dd>
              {value}
              {note && <span className="kv-row__note">{note}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export interface SwatchItem {
  label: string;
  color: string;
}

export function SwatchLegend({ items, label }: { items: readonly SwatchItem[]; label?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className="swatch-legend" aria-label={label}>
      {items.map((item) => (
        <li key={item.label}>
          <span className="swatch-legend__swatch" style={{ background: item.color }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
