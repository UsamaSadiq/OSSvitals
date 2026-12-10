import type { Column } from "./DataTable";

export const CATALOG_FILE_HEADER = "catalog-info.yaml";
export const CATALOG_FILE_LINK_TEXT = "View file";

export function catalogFileColumn<Row>(key: string, href: (row: Row) => string | null | undefined): Column<Row> {
  return {
    key,
    header: CATALOG_FILE_HEADER,
    cell: (row) => {
      const url = href(row);
      return url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {CATALOG_FILE_LINK_TEXT}
        </a>
      ) : (
        ""
      );
    },
  };
}
