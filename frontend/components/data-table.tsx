"use client";
import { useEffect, useState } from "react";
import {
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
  type Column,
  type ColumnDef,
  type RowData,
  type SortingState,
} from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const features = tableFeatures({
  rowPaginationFeature,
  rowSortingFeature,
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, text: sortFn_text },
});
export type Features = typeof features;

export function SortHeader<T extends RowData>({
  column,
  children,
}: {
  column: Column<Features, T, any>;
  children: React.ReactNode;
}) {
  const sorted = column.getIsSorted();
  const Icon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="group/sort -ml-3 text-xs font-normal"
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      {children}
      <Icon
        className={
          "size-3" +
          (sorted ? "" : " opacity-0 group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100")
        }
      />
    </Button>
  );
}

export function DataTable<T extends RowData>({
  columns,
  data,
  empty,
  noun,
  href,
}: {
  columns: ColumnDef<Features, T, any>[];
  data: T[];
  empty: string;
  noun: string;
  // Where a row leads. The name is also a link, for keyboards and screen readers.
  href?: (row: T) => string;
}) {
  const router = useRouter();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const table = useTable({
    features,
    data,
    columns,
    // The list refreshes during a call, which should not send the reader back to page one.
    autoResetPageIndex: false,
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    state: { sorting, pagination },
  });
  const pages = Math.max(table.getPageCount(), 1);
  useEffect(() => {
    if (pagination.pageIndex >= pages) setPagination((p) => ({ ...p, pageIndex: 0 }));
  }, [pagination.pageIndex, pages]);
  const rows = table.getRowModel().rows;
  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  className={href && "cursor-pointer"}
                  onClick={(e) => {
                    if (!href || (e.target as HTMLElement).closest("a, button")) return;
                    if (getSelection()?.toString()) return;
                    if (e.metaKey || e.ctrlKey) window.open(href(row.original), "_blank");
                    else router.push(href(row.original));
                  }}
                >
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center text-muted-foreground"
                >
                  {empty}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <p className="flex-1 text-muted-foreground">
          {data.length} {noun}
          {pages > 1 && `, page ${pagination.pageIndex + 1} of ${pages}`}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => table.previousPage()}
          disabled={!table.getCanPreviousPage()}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => table.nextPage()}
          disabled={!table.getCanNextPage()}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
