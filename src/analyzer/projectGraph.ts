import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { languageForFile, makeNode, parseSource } from "./parsers";
import type { GraphEdge, GraphNode, ProjectGraph } from "./types";

export async function buildProjectGraph(
  folder: vscode.WorkspaceFolder,
  options?: { maxFiles?: number; exclude?: string[] }
): Promise<ProjectGraph> {
  const maxFiles = options?.maxFiles ?? 800;
  const exclude = options?.exclude ?? [
    "**/node_modules/**",
    "**/dist/**",
    "**/out/**",
    "**/.git/**",
    "**/vendor/**",
    "**/build/**",
    "**/.next/**",
    "**/target/**",
  ];

  const nodes: Record<string, GraphNode> = {};
  const edges: GraphEdge[] = [];
  const rootId = `ws:${folder.name}`;
  nodes[rootId] = makeNode(rootId, folder.name, "workspace", {
    path: folder.uri.fsPath,
  });

  const uris = await vscode.workspace.findFiles(
    new vscode.RelativePattern(folder, "**/*.{ts,tsx,js,jsx,mjs,cjs,py,go,rs,java,kt,cs,cpp,cc,cxx,h,hpp,c,rb,php,swift}"),
    `{${exclude.join(",")}}`,
    maxFiles + 1
  );
  const truncated = uris.length > maxFiles;
  const files = uris.slice(0, maxFiles).sort((a, b) => a.fsPath.localeCompare(b.fsPath));

  const folderIds = new Map<string, string>();
  folderIds.set("", rootId);

  const ensureFolder = (relDir: string): string => {
    if (folderIds.has(relDir)) {
      return folderIds.get(relDir)!;
    }
    const parts = relDir.split(/[\\/]/).filter(Boolean);
    let parentRel = "";
    let parentId = rootId;
    for (const part of parts) {
      const nextRel = parentRel ? `${parentRel}/${part}` : part;
      if (!folderIds.has(nextRel)) {
        const id = `folder:${nextRel}`;
        nodes[id] = makeNode(id, part, "folder", {
          path: path.join(folder.uri.fsPath, nextRel),
          parentId,
        });
        nodes[parentId].childIds.push(id);
        edges.push({
          id: `e:${parentId}->${id}`,
          from: parentId,
          to: id,
          kind: "contains",
        });
        folderIds.set(nextRel, id);
      }
      parentId = folderIds.get(nextRel)!;
      parentRel = nextRel;
    }
    return parentId;
  };

  const fileIdByRel = new Map<string, string>();
  let symbolCount = 0;
  let importCount = 0;

  for (const uri of files) {
    const rel = path.relative(folder.uri.fsPath, uri.fsPath).replace(/\\/g, "/");
    const dir = path.posix.dirname(rel);
    const parentId = ensureFolder(dir === "." ? "" : dir);
    const fileId = `file:${rel}`;
    const base = path.posix.basename(rel);

    nodes[fileId] = makeNode(fileId, base, "file", {
      path: uri.fsPath,
      parentId,
      meta: { lang: languageForFile(uri.fsPath) ?? "unknown" },
    });
    nodes[parentId].childIds.push(fileId);
    edges.push({
      id: `e:${parentId}->${fileId}`,
      from: parentId,
      to: fileId,
      kind: "contains",
    });
    fileIdByRel.set(rel, fileId);

    let content = "";
    try {
      content = fs.readFileSync(uri.fsPath, "utf8");
    } catch {
      continue;
    }

    // Cap very large files for snappy analysis.
    if (content.length > 400_000) {
      content = content.slice(0, 400_000);
    }

    const parsed = parseSource(uri.fsPath, content);
    for (const sym of parsed.symbols.slice(0, 80)) {
      const symId = `sym:${rel}:${sym.kind}:${sym.name}:${sym.line}`;
      nodes[symId] = makeNode(symId, sym.name, sym.kind, {
        path: uri.fsPath,
        line: sym.line,
        parentId: fileId,
      });
      nodes[fileId].childIds.push(symId);
      edges.push({
        id: `e:${fileId}->${symId}`,
        from: fileId,
        to: symId,
        kind: "contains",
      });
      symbolCount += 1;
    }

    for (const imp of parsed.imports) {
      importCount += 1;
      const resolved = resolveImport(folder.uri.fsPath, rel, imp.target, fileIdByRel);
      if (resolved) {
        edges.push({
          id: `imp:${fileId}->${resolved}:${imp.line}`,
          from: fileId,
          to: resolved,
          kind: "imports",
          label: imp.target,
        });
      }
    }
  }

  // Second pass: resolve imports that were scanned before targets existed.
  // (Already resolved via map as we go — re-scan edges only for missing if needed.)
  // Rebuild import edges with full map.
  const nonImportEdges = edges.filter((e) => e.kind !== "imports");
  const importEdges: GraphEdge[] = [];
  for (const uri of files) {
    const rel = path.relative(folder.uri.fsPath, uri.fsPath).replace(/\\/g, "/");
    const fileId = fileIdByRel.get(rel);
    if (!fileId) {
      continue;
    }
    let content = "";
    try {
      content = fs.readFileSync(uri.fsPath, "utf8");
    } catch {
      continue;
    }
    if (content.length > 400_000) {
      content = content.slice(0, 400_000);
    }
    const parsed = parseSource(uri.fsPath, content);
    for (const imp of parsed.imports) {
      const resolved = resolveImport(folder.uri.fsPath, rel, imp.target, fileIdByRel);
      if (resolved) {
        importEdges.push({
          id: `imp:${fileId}->${resolved}:${imp.line}`,
          from: fileId,
          to: resolved,
          kind: "imports",
          label: imp.target,
        });
      }
    }
  }

  return {
    rootId,
    nodes,
    edges: [...nonImportEdges, ...importEdges],
    stats: {
      files: files.length,
      symbols: symbolCount,
      imports: importCount,
      truncated,
    },
  };
}

function resolveImport(
  rootFs: string,
  fromRel: string,
  target: string,
  fileIdByRel: Map<string, string>
): string | undefined {
  // Package imports (no relative path) — skip for now.
  if (!target.startsWith(".") && !target.startsWith("/")) {
    // Try Go/Python module style against known files.
    const dotted = target.replace(/\./g, "/") + ".py";
    if (fileIdByRel.has(dotted)) {
      return fileIdByRel.get(dotted);
    }
    return undefined;
  }

  const fromDir = path.posix.dirname(fromRel);
  const joined = path.posix.normalize(path.posix.join(fromDir, target));
  const candidates = [
    joined,
    `${joined}.ts`,
    `${joined}.tsx`,
    `${joined}.js`,
    `${joined}.jsx`,
    `${joined}.mjs`,
    `${joined}.cjs`,
    `${joined}.py`,
    `${joined}.go`,
    `${joined}.rs`,
    `${joined}/index.ts`,
    `${joined}/index.tsx`,
    `${joined}/index.js`,
    `${joined}/mod.rs`,
    `${joined}/__init__.py`,
  ];

  for (const c of candidates) {
    const id = fileIdByRel.get(c.replace(/^\.\//, ""));
    if (id) {
      return id;
    }
  }

  // Absolute from workspace root
  const absTry = path.relative(rootFs, path.resolve(rootFs, joined)).replace(/\\/g, "/");
  for (const c of [`${absTry}.ts`, `${absTry}.js`, absTry]) {
    if (fileIdByRel.has(c)) {
      return fileIdByRel.get(c);
    }
  }
  return undefined;
}
