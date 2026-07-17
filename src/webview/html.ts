import * as vscode from "vscode";

export function getBlueprintHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "media", "blueprint.css"));
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "media", "blueprint.js"));
  const nonce = getNonce();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>Project Blueprint</title>
</head>
<body>
  <header class="toolbar">
    <div class="brand">
      <span class="brand-mark"></span>
      <strong>Blueprint</strong>
      <span id="stats" class="muted">idle</span>
    </div>
    <div class="actions">
      <label class="depth">
        Depth
        <input id="depth" type="range" min="1" max="5" value="2" />
        <span id="depthValue">2</span>
      </label>
      <label class="toggle"><input id="showImports" type="checkbox" checked /> Imports</label>
      <button id="fit" title="Fit view">Fit</button>
      <button id="refresh" title="Rescan project">Refresh</button>
    </div>
  </header>
  <div id="status" class="status">Loading…</div>
  <div id="canvasWrap">
    <canvas id="canvas"></canvas>
  </div>
  <aside id="inspector" class="inspector hidden">
    <div class="inspector-head">
      <strong id="inspTitle">Node</strong>
      <button id="inspClose" aria-label="Close">×</button>
    </div>
    <div id="inspBody" class="inspector-body"></div>
    <div class="inspector-actions">
      <button id="inspOpen">Open in editor</button>
      <button id="inspExpand">Expand / Collapse</button>
    </div>
  </aside>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

function getNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let text = "";
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
