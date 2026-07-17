import * as vscode from "vscode";
import { BlueprintViewProvider } from "./webview/provider";

export function activate(context: vscode.ExtensionContext): void {
  const provider = new BlueprintViewProvider(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(BlueprintViewProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("kodikBlueprint.open", async () => {
      await provider.openEditorPanel();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("kodikBlueprint.refresh", async () => {
      await provider.refresh(true);
    })
  );

  const autoOpen = vscode.workspace
    .getConfiguration("kodikBlueprint")
    .get<boolean>("autoOpenOnStartup", true);

  if (autoOpen) {
    // Defer so the workbench finishes loading (Kodik/VS Code).
    setTimeout(() => {
      void vscode.commands.executeCommand("kodikBlueprint.open");
    }, 800);
  }
}

export function deactivate(): void {
  // no-op
}
