import * as path from "path";
import type { GraphNode, NodeKind } from "./types";

export interface ParsedSymbol {
  kind: NodeKind;
  name: string;
  line: number;
  parentName?: string;
}

export interface ParsedFile {
  imports: Array<{ target: string; line: number }>;
  symbols: ParsedSymbol[];
}

const EXT_LANG: Record<string, string> = {
  ".ts": "ts",
  ".tsx": "ts",
  ".js": "js",
  ".jsx": "js",
  ".mjs": "js",
  ".cjs": "js",
  ".py": "py",
  ".go": "go",
  ".rs": "rs",
  ".java": "java",
  ".kt": "kt",
  ".cs": "cs",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".cxx": "cpp",
  ".h": "cpp",
  ".hpp": "cpp",
  ".c": "c",
  ".rb": "rb",
  ".php": "php",
  ".swift": "swift",
};

export function languageForFile(filePath: string): string | undefined {
  return EXT_LANG[path.extname(filePath).toLowerCase()];
}

export function parseSource(filePath: string, content: string): ParsedFile {
  const lang = languageForFile(filePath);
  if (!lang) {
    return { imports: [], symbols: [] };
  }

  switch (lang) {
    case "ts":
    case "js":
      return parseJsLike(content);
    case "py":
      return parsePython(content);
    case "go":
      return parseGo(content);
    case "rs":
      return parseRust(content);
    case "java":
    case "kt":
      return parseJavaLike(content);
    case "cs":
      return parseCSharp(content);
    default:
      return parseGeneric(content);
  }
}

function parseJsLike(content: string): ParsedFile {
  const imports: ParsedFile["imports"] = [];
  const symbols: ParsedSymbol[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    let m =
      line.match(/^\s*import\s+(?:[\w*\s{},]+from\s+)?['"]([^'"]+)['"]/) ||
      line.match(/^\s*export\s+\*\s+from\s+['"]([^'"]+)['"]/) ||
      line.match(/^\s*(?:const|let|var)\s+\w+\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/);
    if (m) {
      imports.push({ target: m[1], line: lineNo });
    }

    m = line.match(/^\s*(?:export\s+)?(?:abstract\s+)?class\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "class", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "function", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(
      /^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_]\w*)\s*=>/
    );
    if (m) {
      symbols.push({ kind: "function", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:export\s+)?interface\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "interface", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:export\s+)?type\s+(\w+)\s*=/);
    if (m) {
      symbols.push({ kind: "type", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:public|private|protected|static|async|readonly|\s)*(\w+)\s*\([^;]*\)\s*\{/);
    if (m && !["if", "for", "while", "switch", "catch", "function"].includes(m[1])) {
      // Heuristic method inside class bodies — kept as method
      symbols.push({ kind: "method", name: m[1], line: lineNo });
    }
  }

  return { imports, symbols: dedupeSymbols(symbols) };
}

function parsePython(content: string): ParsedFile {
  const imports: ParsedFile["imports"] = [];
  const symbols: ParsedSymbol[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    let m = line.match(/^\s*from\s+([\w.]+)\s+import\s+/);
    if (m) {
      imports.push({ target: m[1], line: lineNo });
    }
    m = line.match(/^\s*import\s+([\w.]+)/);
    if (m) {
      imports.push({ target: m[1], line: lineNo });
    }

    m = line.match(/^\s*class\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "class", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:async\s+)?def\s+(\w+)\s*\(/);
    if (m) {
      const kind = /^\s{4,}|\t/.test(line) ? "method" : "function";
      symbols.push({ kind, name: m[1], line: lineNo });
    }
  }

  return { imports, symbols: dedupeSymbols(symbols) };
}

function parseGo(content: string): ParsedFile {
  const imports: ParsedFile["imports"] = [];
  const symbols: ParsedSymbol[] = [];
  const lines = content.split(/\r?\n/);
  let inImportBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    if (/^\s*import\s*\(/.test(line)) {
      inImportBlock = true;
      continue;
    }
    if (inImportBlock) {
      if (/^\s*\)/.test(line)) {
        inImportBlock = false;
        continue;
      }
      const m = line.match(/["`]([^"`]+)["`]/);
      if (m) {
        imports.push({ target: m[1], line: lineNo });
      }
      continue;
    }

    let m = line.match(/^\s*import\s+(?:\w+\s+)?["`]([^"`]+)["`]/);
    if (m) {
      imports.push({ target: m[1], line: lineNo });
    }

    m = line.match(/^\s*type\s+(\w+)\s+(?:struct|interface)/);
    if (m) {
      symbols.push({ kind: "type", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*func\s+(?:\([^)]+\)\s+)?(\w+)\s*\(/);
    if (m) {
      symbols.push({ kind: "function", name: m[1], line: lineNo });
    }
  }

  return { imports, symbols: dedupeSymbols(symbols) };
}

function parseRust(content: string): ParsedFile {
  const imports: ParsedFile["imports"] = [];
  const symbols: ParsedSymbol[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    let m = line.match(/^\s*use\s+([\w:]+)/);
    if (m) {
      imports.push({ target: m[1], line: lineNo });
    }

    m = line.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "function", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "class", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:enum|trait|type)\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "type", name: m[1], line: lineNo });
    }
  }

  return { imports, symbols: dedupeSymbols(symbols) };
}

function parseJavaLike(content: string): ParsedFile {
  const imports: ParsedFile["imports"] = [];
  const symbols: ParsedSymbol[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    let m = line.match(/^\s*import\s+([\w.*]+)\s*;/);
    if (m) {
      imports.push({ target: m[1], line: lineNo });
    }

    m = line.match(/^\s*(?:public|private|protected)?\s*(?:abstract|final|sealed)?\s*(?:class|object)\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "class", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(/^\s*(?:public|private|protected)?\s*interface\s+(\w+)/);
    if (m) {
      symbols.push({ kind: "interface", name: m[1], line: lineNo });
      continue;
    }

    m = line.match(
      /^\s*(?:public|private|protected|static|final|synchronized|abstract|\s)+[\w<>,\[\]]+\s+(\w+)\s*\([^;]*\)\s*(?:throws\s+[\w.,\s]+)?\s*\{/
    );
    if (m && !["if", "for", "while", "switch", "catch"].includes(m[1])) {
      symbols.push({ kind: "method", name: m[1], line: lineNo });
    }
  }

  return { imports, symbols: dedupeSymbols(symbols) };
}

function parseCSharp(content: string): ParsedFile {
  return parseJavaLike(content);
}

function parseGeneric(content: string): ParsedFile {
  const symbols: ParsedSymbol[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(
      /^\s*(?:public|private|protected|static|export|fn|func|def|function|class|struct|interface)?\s*(?:async\s+)?(?:function|fn|func|def|class|struct|interface)?\s+(\w+)/
    );
    if (m) {
      symbols.push({ kind: "function", name: m[1], line: i + 1 });
    }
  }
  return { imports: [], symbols: dedupeSymbols(symbols).slice(0, 40) };
}

function dedupeSymbols(symbols: ParsedSymbol[]): ParsedSymbol[] {
  const seen = new Set<string>();
  const out: ParsedSymbol[] = [];
  for (const s of symbols) {
    const key = `${s.kind}:${s.name}:${s.line}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(s);
  }
  return out;
}

export function makeNode(
  id: string,
  label: string,
  kind: NodeKind,
  extra?: Partial<GraphNode>
): GraphNode {
  return {
    id,
    label,
    kind,
    childIds: [],
    ...extra,
  };
}
