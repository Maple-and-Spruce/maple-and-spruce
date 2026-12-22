/**
 * `@maple/react/ui/data-table`: apart from the main entry on purpose. Exported
 * from there, every page using any shared component would download the table
 * (27 KB gzipped, measured on /artists).
 */
export {
  DataTable,
  DATA_TABLE_PAGE_SIZE,
  type DataTableColumn,
  type DataTableProps,
} from './lib/DataTable/DataTable';
