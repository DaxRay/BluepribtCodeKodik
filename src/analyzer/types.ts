export type NodeKind =
  | "workspace"
  | "folder"
  | "file"
  | "class"
  | "function"
  | "method"
  | "interface"
  | "type"
  | "variable"
  | "import";

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  path?: string;
  line?: number;
  parentId?: string;
  /** Children are collapsed by default below this depth unless expanded. */
  childIds: string[];
  meta?: Record<string, string | number | boolean>;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: "contains" | "imports" | "calls" | "extends";
  label?: string;
}

export interface ProjectGraph {
  rootId: string;
  nodes: Record<string, GraphNode>;
  edges: GraphEdge[];
  stats: {
    files: number;
    symbols: number;
    imports: number;
    truncated: boolean;
  };
}
