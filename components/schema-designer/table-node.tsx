"use client";

import * as React from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { KeyIcon, LinkSimpleIcon } from "@phosphor-icons/react";

import type { Table } from "@/lib/schema-designer/model";
import { cn } from "@/lib/expressive/utils";

export type TableNodeData = {
  table: Table;
  /** Column ids that are foreign keys. */
  fkColumns: Set<string>;
  hasError: boolean;
  /** The PK / FK icons' accessible names, in the page's language. */
  labels: { pk: string; fk: string };
};

export type TableNodeType = Node<TableNodeData, "table">;

/** The two handles of a column row: 10px dots, shown on card hover/selection and while connecting (see .sd-flow). */
const HANDLE = "sd-handle !size-2.5 !min-h-0 !min-w-0 !border-2 !border-surface-container-low";

/**
 * A table card: a `surface-container-high` header (mono name, column-count chip) over 32px mono rows with the type
 * right-aligned. Every column row has two handles: drag from the right one (source = the foreign key) to the left
 * one of the referenced column. Selected = a 2px `primary` ring; a table with an error has an `error` border.
 */
export const TableNode = React.memo(function TableNode({ data, selected }: NodeProps<TableNodeType>) {
  const { table, fkColumns, hasError, labels } = data;
  return (
    <div
      className={cn(
        "min-w-60 overflow-visible rounded-shape-medium border bg-surface-container-low text-on-surface shadow-elevation-1",
        "motion-safe:transition-[box-shadow,border-color] motion-safe:duration-150",
        selected ? "border-primary ring-2 ring-primary" : hasError ? "border-error" : "border-outline-variant",
      )}
    >
      <div className="flex h-10 items-center gap-2 rounded-t-shape-medium bg-surface-container-high px-3 text-on-surface">
        <span data-sd-table-name className="min-w-0 truncate font-mono text-title-small">
          {table.name || "untitled"}
        </span>
        <span
          aria-hidden="true"
          className="ms-auto shrink-0 rounded-pill bg-surface-container-highest px-2 text-label-small leading-5 text-on-surface-variant tabular-nums"
        >
          {table.columns.length}
        </span>
      </div>
      <ul>
        {table.columns.map((c) => (
          <li key={c.id} className="relative flex h-8 items-center gap-2 border-t border-outline-variant/60 px-3 font-mono text-[13px] leading-5">
            <Handle type="target" position={Position.Left} id={`${c.id}:t`} className={cn(HANDLE, "!bg-outline")} />
            <span className="flex size-4 shrink-0 items-center justify-center">
              {c.pk ? (
                <KeyIcon aria-label={labels.pk} weight="fill" className="size-3.5 text-primary" />
              ) : fkColumns.has(c.id) ? (
                <LinkSimpleIcon aria-label={labels.fk} weight="bold" className="size-3.5 text-tertiary" />
              ) : null}
            </span>
            <span className={cn("min-w-0 truncate", c.pk && "font-semibold")}>{c.name}</span>
            <span className="ms-auto shrink-0 ps-4 text-on-surface-variant">
              {c.type}
              {c.nullable ? "?" : ""}
              {c.unique && !c.pk ? " ·uq" : ""}
            </span>
            <Handle type="source" position={Position.Right} id={`${c.id}:s`} className={cn(HANDLE, "!bg-primary")} />
          </li>
        ))}
      </ul>
    </div>
  );
});
