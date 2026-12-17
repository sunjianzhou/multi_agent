export function runCancellationLabel(input: { grokWork?: boolean; isFailed: boolean; isPending: boolean }): string {
  if (input.grokWork) return input.isPending ? "正在停止 Paperclip 工作…" : "停止 Paperclip 工作";
  if (input.isFailed) return input.isPending ? "正在停止…" : "停止";
  return input.isPending ? "正在取消…" : "取消";
}
