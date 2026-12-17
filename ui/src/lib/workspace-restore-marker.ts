import { safeWorkspaceRestorePath } from "@paperclipai/shared";

export function workspaceRestoreMarkerDetail(input: {
  result: Record<string, unknown> | null | undefined;
  savedPlan: boolean;
  hasResponse: boolean;
}): string {
  const parts = [input.savedPlan
    ? "计划保存后工作区恢复失败。已保存的计划仍可使用。"
    : "工作区恢复失败。"];
  parts.push("工作区文件需要恢复。");
  if (!input.hasResponse && input.result?.finalResponseRecorded === false) {
    parts.push("未记录最终回复。");
  }
  const relativePath = safeWorkspaceRestorePath(input.result?.workspaceRestorePath);
  if (relativePath) parts.push(`受影响路径：${relativePath}。`);
  return parts.join("");
}
