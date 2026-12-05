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
};

export type TableNodeType = Node<TableNodeData, "table">;

/**
 * A table card. Every column row has two handles: drag from the right one
 * (source = the foreign key) to the left one of the referenced column.
 */
export const TableNode = React.memo(function TableNode({ data, selected }: NodeProps<TableNodeType>) {
  const { table, fkColumns, hasError } = data;
  return (
    <div
      className={cn(
        "min-w-60 overflow-visible rounded-shape-medium border bg-surface-container-lowest text-on-surface shadow-elevation-1",
        selected ? "border-primary ring-2 ring-primary" : hasError ? "border-error" : "border-outline-variant",
      )}
    >
      <div className="flex items-center gap-2 rounded-t-shape-medium bg-primary-container px-3 py-2 text-on-primary-container">
        <span className="font-mono text-label-large font-semibold">{table.name || "untitled"}</span>
        <span className="ms-auto text-label-small opacity-90">{table.columns.length}</span>
      </div>
      <ul>
        {table.columns.map((c) => (
          <li key={c.id} className="relative flex items-center gap-2 border-t border-outline-variant/60 px-3 py-1.5">
            <Handle
              type="target"
              position={Position.Left}
              id={`${c.id}:t`}
              className="!size-2.5 !border-2 !border-surface-container-lowest !bg-outline"
            />
            <span className="flex w-4 shrink-0 justify-center text-primary">
              {c.pk ? (
                <KeyIcon aria-label="primary key" weight="fill" className="size-3.5" />
              ) : fkColumns.has(c.id) ? (
                <LinkSimpleIcon aria-label="foreign key" className="size-3.5 text-tertiary" />
              ) : null}
            </span>
            <span className={cn("font-mono text-body-small", c.pk && "font-semibold")}>{c.name}</span>
            <span className="ms-auto ps-4 font-mono text-label-small text-on-surface-variant">
              {c.type}
              {c.nullable ? "?" : ""}
              {c.unique && !c.pk ? " ·uq" : ""}
            </span>
            <Handle
              type="source"
              position={Position.Right}
              id={`${c.id}:s`}
              className="!size-2.5 !border-2 !border-surface-container-lowest !bg-primary"
            />
          </li>
        ))}
      </ul>
    </div>
  );
});
