import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { projectsApi } from "@/api/projects";
import { NativeSelect } from "./ui/select";
import { Button } from "./ui/button";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { QueryErrorState, useQueryView } from "./QueryView";

export function ProjectGitConnectionChoice({ companyId, projectId, value, onChange, repositoryIds, disabled = false, onConnect }: {
  companyId: string; projectId?: string; value: string; onChange: (value: string) => void; repositoryIds?: string[]; disabled?: boolean; onConnect?: () => void;
}) {
  const options = useQuery({ queryKey: projectId ? ["project-git-authorization-options", companyId, projectId] : ["project-git-authorization-options", companyId],
    queryFn: () => projectId ? projectsApi.gitAuthorization(projectId).then(result => result.options) : projectsApi.gitAuthorizationOptions(companyId) });
  const optionsView = useQueryView(options);
  const indexed = useMemo(() => optionsView.data?.map(option => ({ option,
    repositories: new Set(option.repositoryIds) })), [optionsView.data]);
  const available = indexed?.filter(({ repositories }) => !repositoryIds?.length ||
    repositoryIds.every(id => repositories.has(id)));
  return <div className="space-y-2">
    <label className="block text-sm font-medium">GitHub 账号
      <NativeSelect aria-label="项目的 GitHub 账号" className={ANALYTICS_MASK_CLASS} value={value}
        disabled={disabled || available === undefined || optionsView.kind === "error"} onChange={event => onChange(event.target.value)}>
        <option value="">{optionsView.kind === "reconnecting" ? "正在重新连接…" : optionsView.kind === "loading" ? "正在加载你的连接…" : "选择你的 GitHub 连接"}</option>
        {available?.map(({ option }) => <option key={option.grantId} value={option.grantId}>{option.login} · {option.connectionName}</option>)}
      </NativeSelect>
    </label>
    <p className="text-xs text-muted-foreground">允许 Paperclip 使用此连接准备并维护本项目的私有仓库，直到你撤销授权。任务运行仍使用各自的身份。</p>
    {optionsView.kind === "error" && <QueryErrorState size="inline" error={optionsView.error} action="加载你的 GitHub 连接" onRetry={optionsView.retry} retrying={optionsView.isFetching} />}
    {available?.length === 0 && optionsView.kind !== "error" && <p role="status" className="text-sm text-muted-foreground">连接你的 GitHub 账号，并为其授予访问本项目私有仓库的权限。</p>}
    {onConnect && <Button type="button" variant="link" disabled={disabled} onClick={onConnect}>连接 GitHub</Button>}
  </div>;
}
