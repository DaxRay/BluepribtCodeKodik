import * as vscode from "vscode";
import { buildProjectGraph } from "../analyzer/projectGraph";
import type { ProjectGraph } from "../analyzer/types";
import { getBlueprintHtml } from "./html";

export class BlueprintViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "kodikBlueprint.view";

  private view?: vscode.WebviewView;
  private graph?: ProjectGraph;
  private building = false;

  constructor(private readonly context: vscode.ExtensionContext) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.context.extensionUri, "media"),
        vscode.Uri.joinPath(this.context.extensionUri, "out"),
      ],
    };

    webviewView.webview.html = getBlueprintHtml(webviewView.webview, this.context.extensionUri);

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg?.type) {
        case "ready":
          await this.refresh();
          break;
        case "refresh":
          await this.refresh(true);
          break;
        case "openSymbol":
          await openAt(msg.path, msg.line);
          break;
        case "openFile":
          await openAt(msg.path);
          break;
      }
    });

    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible && this.graph) {
        this.postGraph();
      }
    });
  }

  async refresh(force = false): Promise<void> {
    if (this.building) {
      return;
    }
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      this.post({
        type: "error",
        message: "Open a workspace folder to build the blueprint.",
      });
      return;
    }

    this.building = true;
    this.post({ type: "status", message: "Scanning project…" });

    try {
      const cfg = vscode.workspace.getConfiguration("kodikBlueprint");
      this.graph = await buildProjectGraph(folder, {
        maxFiles: cfg.get<number>("maxFiles", 800),
        exclude: cfg.get<string[]>("exclude"),
      });
      this.postGraph();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.post({ type: "error", message: `Blueprint failed: ${message}` });
    } finally {
      this.building = false;
      void force;
    }
  }

  async openEditorPanel(): Promise<void> {
    const panel = vscode.window.createWebviewPanel(
      "kodikBlueprint.panel",
      "Project Blueprint",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.context.extensionUri, "media"),
          vscode.Uri.joinPath(this.context.extensionUri, "out"),
        ],
      }
    );

    panel.webview.html = getBlueprintHtml(panel.webview, this.context.extensionUri);

    panel.webview.onDidReceiveMessage(async (msg) => {
      switch (msg?.type) {
        case "ready":
          if (!this.graph) {
            await this.refresh();
          } else {
            panel.webview.postMessage({ type: "graph", graph: this.graph });
          }
          // Keep panel in sync when refresh finishes via side view.
          break;
        case "refresh":
          await this.refresh(true);
          if (this.graph) {
            panel.webview.postMessage({ type: "graph", graph: this.graph });
          }
          break;
        case "openSymbol":
          await openAt(msg.path, msg.line);
          break;
        case "openFile":
          await openAt(msg.path);
          break;
      }
    });

    if (!this.graph) {
      await this.refresh();
    }
    if (this.graph) {
      panel.webview.postMessage({ type: "graph", graph: this.graph });
    }
  }

  private postGraph(): void {
    if (!this.graph) {
      return;
    }
    this.post({ type: "graph", graph: this.graph });
  }

  private post(message: unknown): void {
    this.view?.webview.postMessage(message);
  }
}

async function openAt(fsPath?: string, line?: number): Promise<void> {
  if (!fsPath) {
    return;
  }
  const uri = vscode.Uri.file(fsPath);
  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc, { preview: true });
  if (line && line > 0) {
    const pos = new vscode.Position(line - 1, 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  }
}
