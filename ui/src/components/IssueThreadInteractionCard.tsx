import { ProjectGitAuthorizationRequestCard } from "./ProjectGitAuthorizationRequestCard";
import { Children, createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Agent } from "@paperclipai/shared";
import { AlertTriangle, ArrowUpRight, Bot, Check, CheckCircle2, ChevronDown, ChevronRight, CircleDashed, Clock, ExternalLink, FileText, GitBranch, ImagePlus, KeyRound, Loader2, Lock, MessageSquareQuote, MinusCircle, ShieldAlert, ThumbsUp, TriangleAlert, Wrench, X, XCircle } from "lucide-react";
import { Link } from "@/lib/router";
import { appTabHref } from "@/pages/apps/app-tabs";
import { formatAssigneeUserLabel } from "../lib/assignees";
import { describeInteractionAudience, type InteractionAudienceDescription } from "../lib/interaction-audience";
import { interactionResolutionErrorMessage } from "../lib/interaction-resolution-error";
import { buildDocumentAnnotationHash } from "../lib/document-annotation-hash";
import { itemVerdictHref } from "@/lib/item-verdict-links";
import {
  isInteractionPreparingApproval,
  buildSuggestedTaskTree,
  collectSuggestedTaskClientKeys,
  countSuggestedTaskNodes,
  getCheckboxConfirmationSelectedLabels,
  getItemVerdictProgress,
  shouldHideInteractionCard,
  normalizeRequestConfirmationTargetHref,
  type AskUserQuestionsAnswer,
  type AskUserQuestionsInteraction,
  type IssueThreadInteraction,
  type RequestCheckboxConfirmationInteraction,
  type RequestConfirmationInteraction,
  type RequestConfirmationTarget,
  type RequestItemVerdictsInteraction,
  type RequestItemVerdictsItem,
  type RequestItemVerdictsResultItem,
  type RequestItemVerdictValue,
  type SuggestTasksInteraction,
  type SuggestTasksResultCreatedTask,
  type SuggestedTaskDraft,
  type SuggestedTaskTreeNode,
} from "../lib/issue-thread-interactions";
import { safeNavigableUrl } from "../lib/safe-url";
import { cn, formatDateTime, formatShortDate } from "../lib/utils";
import { InteractionPreparationNotice } from "./InteractionPreparationNotice";
import { InteractionAudienceLine } from "./InteractionAudienceLine";
import { MarkdownBody, type MarkdownExternalReferenceMap } from "./MarkdownBody";
import { PromptText } from "./PromptText";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { PriorityIcon } from "./PriorityIcon";
import { SHOW_TASK_PRIORITY_UI } from "../lib/ui-flags";
import { Textarea } from "./ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { ProposalJustification } from "../pages/secrets/proposal-review";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { AppLogo } from "@/pages/apps/AppLogo";
import { ConnectionIntentInteractionBody } from "@/features/connections/ConnectionIntentInteractionBody";
import { RoutineSuggestionCard } from "@/components/RoutineSuggestionCard";
import { BarProposalCard } from "@/components/responsibilities/BarProposalCard";
import { AutomationProposalCard } from "@/components/responsibilities/AutomationProposalCard";
import { DashboardChangesCard } from "@/components/responsibilities/DashboardChangesCard";
import { issuesApi } from "@/api/issues";
import { TaskChatRichInput } from "./task-chat/TaskChatRichInput";
import { questionImages } from "./task-chat/question-images";
import { QuestionAnswerValue } from "./task-chat/QuestionAnswerValue";
import { hasTextConstraints } from "@/lib/question-card";
import { interactionQuestionDraftKey, retireQuestionDraft, useQuestionDraft, type QuestionView } from "@/lib/question-draft";
import { InteractionQuestionForm } from "./task-chat/InteractionQuestionForm";
import { isOnboardingWelcomeChoice } from "@/lib/onboarding-chat";
import { useCoordinatorWorkspaceEnabled } from "@/hooks/useCoordinatorWorkspaceEnabled";
import { CoordinatorTaskCommitment } from "./coordinator/CoordinatorTaskCommitment";

import { DecisionCardFooter } from "./DecisionCardFooter";
import { ToolActionAuditHashCopy } from "./ToolActionAuditHashCopy";
import { NeedsYouPanel, NeedsYouPanelNote, NeedsYouPanelRow } from "./coordinator/NeedsYouCardKit";
import { claimReviseDraftWork, clearReviseDraft, releaseReviseDraftWork, reviseDraftKey, useReviseDraft, type ReviseDraftWork } from "@/lib/revise-draft-store";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";

const OTHER_ANSWER_ID = "__paperclip_other__";

/**
 * The card's server-evaluated audience, shared with the per-kind subcards below
 * (PAP-17287). A subcard that catches a rejected resolution needs to name who
 * *can* respond, and re-deriving the audience per subcard would let two parts of
 * the same card describe one policy differently.
 */
const InteractionAudienceContext = createContext<InteractionAudienceDescription | null>(null);

/**
 * Turns a rejected resolution into copy for the inline error region: the
 * server's own denial reason, plus who can respond when the denial is an
 * audience refusal. Never invites a retry that policy will refuse again.
 */
function useResolutionErrorMessage() {
  const audience = useContext(InteractionAudienceContext);
  return (error: unknown) => interactionResolutionErrorMessage(error, audience);
}

/**
 * The inline resolution error. Announced through an `aria-live` region because a
 * denial is the only feedback a failed decision gets — the row stays put and no
 * toast fires on the attention surface.
 *
 * The live region is the *outer* wrapper, mounted whether or not there is a
 * message: a region has to be in the accessibility tree before its content
 * changes for the change to be announced. The styled inner div deliberately
 * carries no `role="alert"` — `alert` is itself an assertive live region, and
 * nesting one inside another makes some screen reader / browser pairs announce
 * the same denial twice (PAP-17289).
 */
function InteractionActionError({ message }: { message: string | null }) {
  return (
    <div aria-live="assertive" data-testid="interaction-action-error">
      {message ? (
        <div className="rounded-sm border border-destructive/60 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {message}
        </div>
      ) : null}
    </div>
  );
}

interface IssueThreadInteractionCardProps {
  interaction: IssueThreadInteraction;
  /** Reuse the resolver without the task timeline's audit/header chrome. */
  footerSlot?: ReactNode;
  presentationVariant?: "default" | "coordinator-decision";
  /**
   * The Needs You card's audience line already says who may answer, so the
   * compact decision keeps its own clause for screen readers only (PAP-767).
   */
  audienceStated?: boolean;
  /** The Needs You page's artifact row ("Plan · Open in sidebar ↗"): the first
   * row of a compact decision's context panel (PAP-775). */
  artifactRow?: ReactNode;
  agentMap?: Map<string, Agent>;
  currentUserId?: string | null;
  questionView?: QuestionView;
  userLabelMap?: ReadonlyMap<string, string> | null;
  onAcceptInteraction?: (
    interaction:
      | SuggestTasksInteraction
      | RequestConfirmationInteraction
      | RequestCheckboxConfirmationInteraction,
    selectedClientKeys?: string[],
    selectedOptionIds?: string[],
    rememberAction?: boolean,
  ) => Promise<void> | void;
  onRejectInteraction?: (
    interaction:
      | SuggestTasksInteraction
      | RequestConfirmationInteraction
      | RequestCheckboxConfirmationInteraction,
    reason?: string,
  ) => Promise<void> | void;
  onSubmitInteractionAnswers?: (
    interaction: AskUserQuestionsInteraction,
    answers: AskUserQuestionsAnswer[],
  ) => Promise<void> | void;
  onCancelInteraction?: (
    interaction: AskUserQuestionsInteraction,
  ) => Promise<void> | void;
  /** Render confirmation CTAs with the primary action rightmost (task-chat grammar). */
  primaryActionOnRight?: boolean;
  /** This decision is also rendered in another view (Needs You card + Review
   * side panel): share one Revise… draft between them (PAP-773). */
  shareReviseDraft?: boolean;
  onSubmitInteractionVerdicts?: (
    interaction: RequestItemVerdictsInteraction,
    verdicts: { id: string; verdict: RequestItemVerdictValue; reason?: string }[],
  ) => Promise<void> | void;
  onUploadImage?: (file: File) => Promise<string>;
  externalReferences?: MarkdownExternalReferenceMap;
}

function resolveActorLabel(args: {
  agentId?: string | null;
  userId?: string | null;
  agentMap?: Map<string, Agent>;
  currentUserId?: string | null;
  userLabelMap?: ReadonlyMap<string, string> | null;
}) {
  const { agentId, userId, agentMap, currentUserId, userLabelMap } = args;
  if (agentId) {
    return agentMap?.get(agentId)?.name ?? agentId.slice(0, 8);
  }
  if (userId) {
    return formatAssigneeUserLabel(userId, currentUserId, userLabelMap) ?? "用户";
  }
  return "未知";
}

/**
 * Administrative terminal outcomes (P1): an interaction that was withdrawn by
 * its board/agent, or auto-expired when its issue reached a terminal state.
 * Both are stored as `status="cancelled"|"expired"` with the distinguishing
 * fact carried on `result.outcome` (there is no dedicated `withdrawn` status).
 */
function getAdministrativeOutcome(
  interaction: IssueThreadInteraction,
): "withdrawn" | "issue_closed" | null {
  const result = interaction.result;
  if (result && typeof result === "object" && "outcome" in result) {
    const outcome = (result as { outcome?: string | null }).outcome;
    if (outcome === "withdrawn" || outcome === "issue_closed") return outcome;
  }
  return null;
}

function getAdministrativeReason(interaction: IssueThreadInteraction): string | null {
  const result = interaction.result;
  if (result && typeof result === "object" && "reason" in result) {
    const reason = (result as { reason?: string | null }).reason;
    if (typeof reason === "string" && reason.trim().length > 0) return reason.trim();
  }
  return null;
}

function statusLabel(status: IssueThreadInteraction["status"]) {
  switch (status) {
    case "pending":
      return "待处理";
    case "accepted":
      return "已接受";
    case "rejected":
      return "已拒绝";
    case "answered":
      return "已回答";
    case "cancelled":
      return "已取消";
    case "expired":
      return "已过期";
    case "failed":
      return "失败";
    default:
      return status;
  }
}

/**
 * The agent's one-line note on a compact decision (PAP-775, UI1): it explains
 * the ask, so it sits under the prompt, never above it, and is left out when
 * it only repeats the prompt.
 */
function compactDecisionNote(interaction: IssueThreadInteraction, prompts: ReadonlyArray<string | null | undefined>): string | null {
  const note = interaction.summary?.trim();
  if (!note) return null;
  return prompts.some(text => text?.trim() === note) ? null : note;
}

function CompactDecisionNote({ note }: { note: string | null }) {
  return note ? <div data-decision-note className="text-sm text-muted-foreground"><PromptText>{note}</PromptText></div> : null;
}

/** The ask on a compact decision: the largest text on the card (UI1). */
function CompactDecisionAsk({ children }: { children: ReactNode }) {
  return <div role="heading" aria-level={2} data-decision-prompt className="text-base font-medium text-foreground">{children}</div>;
}

/** The Needs You page's ready-made artifact row ("Plan · Open in sidebar ↗"). */
const CompactArtifactRowContext = createContext<ReactNode>(null);

/**
 * A compact decision's inset context panel (PAP-775, Paper "A · Compact
 * cards"). The artifact row the page passes in is always its first row.
 */
function DecisionPanel({ children }: { children?: ReactNode }) {
  const artifactRow = useContext(CompactArtifactRowContext);
  const rows = Children.toArray(children);
  if (!artifactRow && rows.length === 0) return null;
  return <NeedsYouPanel>{artifactRow}{rows}</NeedsYouPanel>;
}

/** Markdown inside a panel: the first line reads as the panel's title, the rest as its note. */
function DecisionPanelMarkdown({ markdown, lead = true, externalReferences }: {
  markdown: string;
  lead?: boolean;
  externalReferences?: MarkdownExternalReferenceMap;
}) {
  const text = markdown.trim();
  const breakAt = lead ? text.indexOf("\n") : 0;
  const first = lead ? (breakAt < 0 ? text : text.slice(0, breakAt)).trim() : "";
  const rest = lead ? (breakAt < 0 ? "" : text.slice(breakAt + 1)).trim() : text;
  return <>
    {first ? <div className="text-(length:--text-compact) leading-5 text-foreground">
      <MarkdownBody className="paperclip-markdown-on-accent" externalReferences={externalReferences}>{first}</MarkdownBody>
    </div> : null}
    {rest ? <div className="text-xs leading-4.5 text-muted-foreground">
      <MarkdownBody className="paperclip-markdown-on-accent" externalReferences={externalReferences}>{rest}</MarkdownBody>
    </div> : null}
  </>;
}

function interactionKindLabel(kind: IssueThreadInteraction["kind"]) {
  switch (kind) {
    case "suggest_tasks":
      return "建议的任务";
    case "ask_user_questions":
      return "向用户提问";
    case "request_confirmation":
      return "确认";
    case "request_checkbox_confirmation":
      return "多选确认";
    case "request_item_verdicts":
      return "条目裁决";
    case "connection_intent":
      return "连接请求";
    default:
      return kind;
  }
}

function statusIcon(status: IssueThreadInteraction["status"]) {
  switch (status) {
    case "accepted":
    case "answered":
      return CheckCircle2;
    case "rejected":
    case "cancelled":
    case "failed":
      return XCircle;
    case "expired":
      return AlertTriangle;
    default:
      return CircleDashed;
  }
}

function statusClasses(status: IssueThreadInteraction["status"]) {
  switch (status) {
    case "accepted":
    case "answered":
      return {
        shell: "border-emerald-400/70 bg-transparent",
        badge: "border-emerald-500/60 bg-emerald-500/10 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-100",
      };
    case "rejected":
    case "cancelled":
      return {
        shell: "border-rose-400/70 bg-transparent",
        badge: "border-rose-500/60 bg-rose-500/10 text-rose-900 dark:bg-rose-500/15 dark:text-rose-100",
      };
    case "failed":
    case "expired":
      return {
        shell: "border-amber-400/70 bg-transparent",
        badge: "border-amber-500/60 bg-amber-500/10 text-amber-900 dark:bg-amber-500/15 dark:text-amber-100",
      };
    default:
      return {
        shell: "border-sky-500/70 bg-transparent",
        badge: "border-sky-500/70 bg-sky-500/10 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100",
      };
  }
}

/**
 * A confirmation that targets the issue's `plan` document renders as a distinct
 * plan card (PAP-95g): a full state-coloured outline — violet while in review,
 * green once approved, red when changes are requested (PAP-75 palette) — with no
 * left stripe, so plans stand out from comments and status rows.
 */
function isPlanConfirmation(interaction: IssueThreadInteraction): boolean {
  if (interaction.kind !== "request_confirmation") return false;
  const target = interaction.payload.target;
  return target?.type === "issue_document" && target?.key === "plan";
}

function requestConfirmationResumeFailure(interaction: IssueThreadInteraction) {
  if (interaction.kind !== "request_confirmation" && interaction.kind !== "request_checkbox_confirmation") return null;
  return interaction.result?.resumeFailure ?? null;
}

function planStatusClasses(
  status: IssueThreadInteraction["status"],
  resumeFailure?: ReturnType<typeof requestConfirmationResumeFailure>,
  outcome?: string | null,
) {
  switch (status) {
    case "accepted":
    case "answered":
      if (resumeFailure) {
        return {
          shell: "border-2 border-amber-500/70 bg-transparent",
          badge: "border-amber-500/60 bg-amber-500/10 text-amber-900 dark:bg-amber-500/15 dark:text-amber-100",
          label: "已批准 — Agent 恢复失败",
          Icon: AlertTriangle,
        };
      }
      return {
        shell: "border-2 border-green-500/80 bg-transparent",
        badge: "border-green-500/60 bg-green-500/10 text-green-900 dark:bg-green-500/15 dark:text-green-100",
        label: "已批准",
        Icon: CheckCircle2,
      };
    case "rejected":
    case "cancelled":
      return {
        shell: "border-2 border-red-500/80 bg-transparent",
        badge: "border-red-500/60 bg-red-500/10 text-red-900 dark:bg-red-500/15 dark:text-red-100",
        label: outcome === "withdrawn" ? "已撤回" : "已要求修改",
        Icon: XCircle,
      };
    case "failed":
    case "expired":
      return {
        shell: "border-2 border-amber-500/70 bg-transparent",
        badge: "border-amber-500/60 bg-amber-500/10 text-amber-900 dark:bg-amber-500/15 dark:text-amber-100",
        label: "已过期",
        Icon: AlertTriangle,
      };
    default:
      return {
        shell: "border-2 border-violet-500/80 bg-transparent",
        badge: "border-violet-500/60 bg-violet-500/10 text-violet-900 dark:bg-violet-500/15 dark:text-violet-100",
        label: "审核中",
        Icon: FileText,
      };
  }
}

/**
 * A `request_confirmation` that carries a `payload.toolAction` block gates a
 * write/destructive MCP tool call (PAP-13726 §D1). It renders as a dedicated
 * tool-approval card (PAP-13745) instead of the generic confirmation rendering.
 * The governing rule: approve = run, so the card never terminally reads
 * "Accepted" — terminal states are Executed / Failed / Declined / Expired.
 */
function toolActionPayload(
  interaction: IssueThreadInteraction,
): NonNullable<RequestConfirmationInteraction["payload"]["toolAction"]> | null {
  if (interaction.kind !== "request_confirmation") return null;
  return interaction.payload.toolAction ?? null;
}

function isToolActionConfirmation(interaction: IssueThreadInteraction): boolean {
  return toolActionPayload(interaction) != null;
}

function secretProposalPayload(
  interaction: IssueThreadInteraction,
): NonNullable<RequestConfirmationInteraction["payload"]["secretProposal"]> | null {
  if (interaction.kind !== "request_confirmation") return null;
  return interaction.payload.secretProposal ?? null;
}

function isSecretProposalConfirmation(interaction: IssueThreadInteraction): boolean {
  return secretProposalPayload(interaction) != null;
}

/**
 * A `request_confirmation` carrying `payload.connectionAuthorization` is asking
 * one person to connect their own account so an agent can act as them
 * (PAP-17835). It keeps the interaction kind and the server-addressed audience;
 * only the presentation differs, and it reads that presentation from the payload
 * rather than parsing the title string.
 */
function connectionAuthorizationPayload(
  interaction: IssueThreadInteraction,
): NonNullable<RequestConfirmationInteraction["payload"]["connectionAuthorization"]> | null {
  if (interaction.kind !== "request_confirmation") return null;
  return interaction.payload.connectionAuthorization ?? null;
}

/**
 * The five states the connection-authorization card can be read in (PAP-17859).
 *
 * `actionable` and `waiting` are the *same* pending row seen by two different
 * readers: consent belongs to the addressed person alone, so who is looking
 * changes what may be offered — not merely whether a button is greyed out.
 */
type ConnectionAuthorizationCardState =
  | "actionable"
  | "waiting"
  | "connected"
  | "declined"
  | "expired";

function connectionAuthorizationCardState({
  interaction,
  isAddressee,
}: {
  interaction: RequestConfirmationInteraction;
  isAddressee: boolean;
}): ConnectionAuthorizationCardState {
  if (interaction.status === "accepted") return "connected";
  if (interaction.status === "rejected") return "declined";
  if (interaction.status === "pending") return isAddressee ? "actionable" : "waiting";
  // expired / cancelled / failed all mean the same thing to a reader here: the
  // authorization run this card carried is over.
  return "expired";
}

/**
 * True only when the signed-in reader *is* the person the server addressed.
 *
 * Deliberately strict: an unknown viewer (`currentUserId` not loaded yet) is
 * never treated as the addressee, so the Connect action cannot flash into view
 * for someone who may not consent. The server re-authorizes the callback
 * regardless; this only decides what the card offers.
 */
function isConnectionAuthorizationAddressee({
  interaction,
  currentUserId,
}: {
  interaction: RequestConfirmationInteraction;
  currentUserId?: string | null;
}): boolean {
  const addressee = interaction.addresseeUserId;
  if (!addressee || !currentUserId) return false;
  return addressee === currentUserId;
}

/**
 * The authorization URL this card may open, or `null`.
 *
 * A target is offered **only while the interaction is pending**. The server
 * re-upserts this row with a freshly minted `state` every time it starts a new
 * authorization run, so a pending card always carries a live target and a
 * resolved/declined/expired one always carries a spent one. Gating on the
 * status is therefore how "never reuse an expired OAuth URL" is enforced —
 * there is no client-visible expiry on the payload to check instead.
 */
function connectionAuthorizationHref(interaction: RequestConfirmationInteraction): string | null {
  if (interaction.status !== "pending") return null;
  const href = interaction.payload.target?.href;
  if (!href) return null;
  return normalizeRequestConfirmationTargetHref(href);
}

type ToolActionCardState =
  | "pending"
  | "waiting_connection"
  | "running"
  | "executed"
  | "failed"
  | "cancelled"
  | "declined"
  | "expired";

/**
 * Derives the visible lifecycle state from the interaction status plus the
 * `result.toolAction.status` written back by the gateway. The card must render
 * the resolved state without polling — the lifecycle metadata is authoritative,
 * so an optimistic "running…" reconciles to the server's terminal state.
 */
function toolActionCardState(
  interaction: RequestConfirmationInteraction,
): ToolActionCardState {
  const execStatus = interaction.result?.toolAction?.status ?? null;
  if (interaction.status === "pending") return "pending";
  if (interaction.status === "rejected") return "declined";
  if (interaction.status === "cancelled") return "cancelled";
  if (interaction.status === "expired") return "expired";
  if (execStatus === "approved" && interaction.result?.toolAction?.errorCode === "approved_action_connection_required")
    return "waiting_connection";
  // Terminal execution outcomes take precedence over the coarse interaction
  // status so a self-resolving "running…" advances to its real result.
  if (execStatus === "executed") return "executed";
  if (execStatus === "failed") return "failed";
  if (execStatus === "expired") return "expired";
  if (interaction.status === "failed") return "failed";
  // accepted + approved/executing/unknown → the transient running state.
  return "running";
}

function toolActionStatusClasses(state: ToolActionCardState): {
  shell: string;
  badge: string;
  label: string;
  Icon: typeof CheckCircle2;
  spin?: boolean;
  dimmed?: boolean;
} {
  switch (state) {
    case "waiting_connection":
      return { shell: "border-2 border-border bg-transparent", badge: "border-border bg-muted text-muted-foreground",
        label: "需要重新登录", Icon: Clock };
    case "running":
      return {
        shell: "border-2 border-amber-500/70 bg-transparent",
        badge: "border-amber-500/60 bg-amber-500/10 text-amber-900 dark:bg-amber-500/15 dark:text-amber-100",
        label: "运行中…",
        Icon: Loader2,
        spin: true,
      };
    case "executed":
      return {
        shell: "border-2 border-green-500/80 bg-transparent",
        badge: "border-green-500/60 bg-green-500/10 text-green-900 dark:bg-green-500/15 dark:text-green-100",
        label: "已执行",
        Icon: CheckCircle2,
      };
    case "failed":
      return {
        shell: "border-2 border-amber-500/70 bg-transparent",
        badge: "border-amber-500/60 bg-amber-500/10 text-amber-900 dark:bg-amber-500/15 dark:text-amber-100",
        label: "失败",
        Icon: XCircle,
      };
    case "declined":
      return {
        shell: "border-2 border-red-500/80 bg-transparent",
        badge: "border-red-500/60 bg-red-500/10 text-red-900 dark:bg-red-500/15 dark:text-red-100",
        label: "已拒绝",
        Icon: XCircle,
        dimmed: true,
      };
    case "cancelled":
      return { shell: "border-2 border-border bg-transparent", badge: "border-border bg-muted text-muted-foreground", label: "已取消", Icon: XCircle, dimmed: true };
    case "expired":
      return {
        shell: "border-2 border-border bg-transparent",
        badge: "border-border bg-muted/60 text-muted-foreground",
        label: "已过期",
        Icon: Clock,
        dimmed: true,
      };
    default:
      return {
        shell: "border-2 border-violet-500/80 bg-transparent",
        badge: "border-violet-500/60 bg-violet-500/10 text-violet-900 dark:bg-violet-500/15 dark:text-violet-100",
        label: "等待审批",
        Icon: ShieldAlert,
      };
  }
}

function TaskField({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "subtle";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm border px-2 py-0.5 text-(length:--text-nano) font-medium uppercase tracking-(--tracking-eyebrow)",
        tone === "default"
          ? "border-border/70 bg-transparent text-foreground"
          : "border-border/60 bg-transparent text-muted-foreground",
      )}
    >
      {label}: {value}
    </span>
  );
}

function createdTaskMap(
  createdTasks: readonly SuggestTasksResultCreatedTask[] | undefined,
) {
  return new Map(
    (createdTasks ?? []).map((entry) => [entry.clientKey, entry] as const),
  );
}

function TaskTreeNode({
  node,
  createdByClientKey,
  agentMap,
  currentUserId,
  userLabelMap,
  depth = 0,
  selectedClientKeys,
  skippedClientKeys,
  showSelection,
  onToggleSelection,
}: {
  node: SuggestedTaskTreeNode;
  createdByClientKey: ReadonlyMap<string, SuggestTasksResultCreatedTask>;
  agentMap?: Map<string, Agent>;
  currentUserId?: string | null;
  userLabelMap?: ReadonlyMap<string, string> | null;
  depth?: number;
  selectedClientKeys?: ReadonlySet<string>;
  skippedClientKeys?: ReadonlySet<string>;
  showSelection?: boolean;
  onToggleSelection?: (node: SuggestedTaskTreeNode, checked: boolean) => void;
}) {
  const visibleChildren = node.children.filter((child) => !child.task.hiddenInPreview);
  const hiddenChildCount = node.children
    .filter((child) => child.task.hiddenInPreview)
    .reduce((sum, child) => sum + countSuggestedTaskNodes(child), 0);
  const createdTask = createdByClientKey.get(node.task.clientKey);
  const isSelected = selectedClientKeys?.has(node.task.clientKey) ?? false;
  const isSkipped = skippedClientKeys?.has(node.task.clientKey) ?? false;
  const assigneeLabel = resolveActorLabel({
    agentId: node.task.assigneeAgentId,
    userId: node.task.assigneeUserId,
    agentMap,
    currentUserId,
    userLabelMap,
  });
  const hasExplicitAssignee = Boolean(
    node.task.assigneeAgentId || node.task.assigneeUserId,
  );
  const labels = node.task.labels ?? [];
  const hasMetadata = hasExplicitAssignee
    || Boolean(node.task.billingCode)
    || Boolean(node.task.projectId)
    || labels.length > 0;

  return (
    <>
      <div
        className={cn(
          "relative border-b border-border/60 px-3 py-2.5 last:border-b-0",
          depth > 0 && "before:absolute before:left-3 before:top-0 before:h-full before:w-px before:bg-border/70",
        )}
        style={depth > 0 ? { paddingLeft: `${depth * 24 + 12}px` } : undefined}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              {showSelection ? (
                <Checkbox
                  checked={isSelected}
                  onCheckedChange={(checked) => onToggleSelection?.(node, checked === true)}
                  aria-label={`包含 ${node.task.title}`}
                  className="mt-0.5"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  {/* PAP-411: priority UI hidden behind SHOW_TASK_PRIORITY_UI. */}
                  {SHOW_TASK_PRIORITY_UI && node.task.priority ? (
                    <PriorityIcon
                      priority={node.task.priority}
                      className="mt-px"
                    />
                  ) : null}
                  <div className="min-w-0 truncate text-sm font-medium text-foreground">
                    {node.task.title}
                  </div>
                </div>
                {depth > 0 ? (
                  <div className="mt-0.5 text-(length:--text-nano) font-medium uppercase tracking-(--tracking-eyebrow) text-muted-foreground">
                    子任务
                  </div>
                ) : null}
                {node.task.description ? (
                  <p className="mt-0.5 text-sm leading-5 text-muted-foreground">
                    {node.task.description}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          {createdTask?.issueId ? (
            <Link
              to={`/issues/${createdTask.identifier ?? createdTask.issueId}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1 text-(length:--text-micro) font-medium text-emerald-900 transition-colors hover:bg-emerald-500/15 dark:text-emerald-100"
            >
              {createdTask.identifier ?? createdTask.issueId.slice(0, 8)}
              <ChevronRight className="h-3 w-3" />
            </Link>
          ) : isSkipped ? (
            <span className="inline-flex shrink-0 items-center rounded-sm border border-amber-500/60 bg-amber-500/10 px-2.5 py-1 text-(length:--text-micro) font-medium text-amber-900 dark:text-amber-100">
              已跳过
            </span>
          ) : null}
        </div>

        {hasMetadata ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {hasExplicitAssignee ? (
              <TaskField label="负责人" value={assigneeLabel} />
            ) : null}
            {node.task.billingCode ? (
              <TaskField label="计费" value={node.task.billingCode} />
            ) : null}
            {node.task.projectId ? (
              <TaskField label="项目" value={node.task.projectId} tone="subtle" />
            ) : null}
            {labels.map((label) => (
              <TaskField key={label} label="标签" value={label} tone="subtle" />
            ))}
          </div>
        ) : null}

        {hiddenChildCount > 0 ? (
          <div className="mt-2 flex items-center gap-2 rounded-sm border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
            <GitBranch className="h-3.5 w-3.5 shrink-0" />
            <span>
              {hiddenChildCount === 1
                ? "预览中隐藏了 1 个后续任务"
                : `预览中隐藏了 ${hiddenChildCount} 个后续任务`}
            </span>
          </div>
        ) : null}
      </div>

      {visibleChildren.length > 0 ? (
        <>
          {visibleChildren.map((child) => (
            <TaskTreeNode
              key={child.task.clientKey}
              node={child}
              createdByClientKey={createdByClientKey}
              agentMap={agentMap}
              currentUserId={currentUserId}
              userLabelMap={userLabelMap}
              depth={depth + 1}
              selectedClientKeys={selectedClientKeys}
              skippedClientKeys={skippedClientKeys}
              showSelection={showSelection}
              onToggleSelection={onToggleSelection}
            />
          ))}
        </>
      ) : null}
    </>
  );
}

function SuggestTasksCard({
  footerSlot,
  interaction,
  compact = false,
  agentMap,
  currentUserId,
  userLabelMap,
  onAcceptInteraction,
  onRejectInteraction,
}: {
  footerSlot?: ReactNode;
  compact?: boolean;
  interaction: SuggestTasksInteraction;
  agentMap?: Map<string, Agent>;
  currentUserId?: string | null;
  userLabelMap?: ReadonlyMap<string, string> | null;
  onAcceptInteraction?: (
    interaction: SuggestTasksInteraction,
    selectedClientKeys?: string[],
  ) => Promise<void> | void;
  onRejectInteraction?: (
    interaction: SuggestTasksInteraction,
    reason?: string,
  ) => Promise<void> | void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [working, setWorking] = useState<"accept" | "reject" | null>(null);
  const [rejectReason, setRejectReason] = useState(
    interaction.result?.rejectionReason ?? "",
  );

  useEffect(() => {
    setRejectReason(interaction.result?.rejectionReason ?? "");
    if (interaction.status !== "pending") {
      setRejecting(false);
      setWorking(null);
    }
  }, [interaction.result?.rejectionReason, interaction.status]);

  const roots = useMemo(
    () =>
      buildSuggestedTaskTree(interaction.payload.tasks).filter(
        (node) => !node.task.hiddenInPreview,
      ),
    [interaction.payload.tasks],
  );
  const createdByClientKey = useMemo(
    () => createdTaskMap(interaction.result?.createdTasks),
    [interaction.result?.createdTasks],
  );
  const skippedClientKeys = useMemo(
    () => new Set(interaction.result?.skippedClientKeys ?? []),
    [interaction.result?.skippedClientKeys],
  );
  const totalTasks = interaction.payload.tasks.length;
  const [selectedClientKeys, setSelectedClientKeys] = useState<Set<string>>(
    () => new Set(interaction.payload.tasks.map((task) => task.clientKey)),
  );
  const taskSelectionSeed = useMemo(
    () => interaction.payload.tasks.map((task) => task.clientKey).join("\n"),
    [interaction.payload.tasks],
  );

  useEffect(() => {
    setSelectedClientKeys(new Set(interaction.payload.tasks.map((task) => task.clientKey)));
  }, [interaction.id, interaction.status, taskSelectionSeed]);

  const taskByClientKey = useMemo(
    () => new Map(interaction.payload.tasks.map((task) => [task.clientKey, task] as const)),
    [interaction.payload.tasks],
  );
  const selectedCount = selectedClientKeys.size;
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();
  const createdCount = interaction.result?.createdTasks?.length ?? 0;
  const skippedCount = interaction.result?.skippedClientKeys?.length ?? 0;

  async function handleAccept() {
    if (!onAcceptInteraction) return;
    setWorking("accept");
    setActionError(null);
    try {
      await onAcceptInteraction(interaction, [...selectedClientKeys]);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
    }
  }

  async function handleReject() {
    if (!onRejectInteraction) return;
    setWorking("reject");
    setActionError(null);
    try {
      await onRejectInteraction(interaction, rejectReason.trim() || undefined);
      setRejecting(false);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
    }
  }

  function handleToggleSelection(node: SuggestedTaskTreeNode, checked: boolean) {
    const subtreeClientKeys = collectSuggestedTaskClientKeys(node);
    setSelectedClientKeys((current) => {
      const next = new Set(current);
      if (!checked) {
        for (const clientKey of subtreeClientKeys) {
          next.delete(clientKey);
        }
        return next;
      }

      for (const clientKey of subtreeClientKeys) {
        next.add(clientKey);
      }

      let parentClientKey = taskByClientKey.get(node.task.clientKey)?.parentClientKey ?? null;
      while (parentClientKey) {
        next.add(parentClientKey);
        parentClientKey = taskByClientKey.get(parentClientKey)?.parentClientKey ?? null;
      }
      return next;
    });
  }

  if (compact && interaction.status === "pending") {
    // Paper "Accept suggested tasks": a checklist with each owner under its task.
    const rows: { node: SuggestedTaskTreeNode; depth: number }[] = [];
    const visit = (node: SuggestedTaskTreeNode, depth: number) => {
      rows.push({ node, depth });
      for (const child of node.children) if (!child.task.hiddenInPreview) visit(child, depth + 1);
    };
    roots.forEach((root) => visit(root, 0));
    const hiddenCount = totalTasks - rows.length;
    const ownersShown = rows.some(({ node }) => node.task.assigneeAgentId || node.task.assigneeUserId);
    return (
      <div className="space-y-4">
        <DecisionPanel>
          <div role="group" aria-label="建议的任务" className="flex flex-col gap-2">
            {rows.map(({ node, depth }) => {
              const task = node.task;
              const owner = task.assigneeAgentId || task.assigneeUserId
                ? resolveActorLabel({ agentId: task.assigneeAgentId, userId: task.assigneeUserId, agentMap, currentUserId, userLabelMap })
                : null;
              const meta = [owner, task.billingCode, ...(task.labels ?? [])].filter(Boolean).join(" · ");
              return (
                <div key={task.clientKey} className="flex items-start gap-2.5" style={depth > 0 ? { paddingLeft: `calc(var(--spacing) * 6 * ${depth})` } : undefined}>
                  <Checkbox
                    checked={selectedClientKeys.has(task.clientKey)}
                    onCheckedChange={(checked) => handleToggleSelection(node, checked === true)}
                    disabled={working !== null}
                    aria-label={`包含 ${task.title}`}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-(length:--text-compact) font-medium leading-5 text-foreground">{task.title}</span>
                    {meta ? <span className="text-xs leading-4.5 text-muted-foreground">{meta}</span> : null}
                  </span>
                </div>
              );
            })}
          </div>
          <NeedsYouPanelNote>
            已选择 {selectedCount} / {totalTasks}
            {hiddenCount > 0 ? ` · 另有 ${hiddenCount} 个后续任务未显示` : ""}
            {ownersShown ? " · 将按显示的负责人创建任务" : ""}
          </NeedsYouPanelNote>
        </DecisionPanel>
        <DecisionCardFooter leading={footerSlot}>
          <Button size="sm" variant="ghost" disabled={!onRejectInteraction || working !== null} onClick={() => void handleReject()}>
            {working === "reject" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />拒绝中…</> : "全部拒绝"}
          </Button>
          <Button size="sm" disabled={!onAcceptInteraction || working !== null || selectedCount === 0} onClick={() => void handleAccept()}>
            {working === "accept" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />创建中…</> : `创建 ${selectedCount} 个任务`}
          </Button>
        </DecisionCardFooter>
        <InteractionActionError message={actionError} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{totalTasks === 1 ? "1 个草稿任务" : `${totalTasks} 个草稿任务`}</span>
        {interaction.payload.defaultParentId ? (
          <TaskField label="默认父任务" value={interaction.payload.defaultParentId} tone="subtle" />
        ) : null}
      </div>

      <div className="overflow-hidden border border-border/70">
        {roots.map((root) => (
          <TaskTreeNode
            key={root.task.clientKey}
            node={root}
            createdByClientKey={createdByClientKey}
            agentMap={agentMap}
            currentUserId={currentUserId}
            userLabelMap={userLabelMap}
            selectedClientKeys={selectedClientKeys}
            skippedClientKeys={skippedClientKeys}
            showSelection={interaction.status === "pending"}
            onToggleSelection={handleToggleSelection}
          />
        ))}
      </div>

      {interaction.status === "accepted" ? (
        <div className="rounded-sm border border-emerald-500/60 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          <div className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-emerald-700">
            处理结果
          </div>
          <p className="mt-1 leading-6">
            {skippedCount > 0
              ? `已创建 ${createdCount} 个草稿任务，并在审核时跳过 ${skippedCount} 个。`
              : `已创建全部 ${createdCount} 个草稿任务。`}
          </p>
        </div>
      ) : null}

      {interaction.status === "rejected" ? (
        <div className="rounded-sm border border-rose-500/60 bg-rose-500/10 px-4 py-3 text-sm text-rose-900 dark:text-rose-100">
          <div className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-rose-700">
            拒绝原因
          </div>
          <p className={cn(
            "mt-1 leading-6",
            !interaction.result?.rejectionReason && "text-rose-900/75",
          )}>
            {interaction.result?.rejectionReason || "未提供原因。"}
          </p>
        </div>
      ) : null}

      {interaction.status === "pending" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                {selectedCount === totalTasks
                  ? `已选择全部 ${totalTasks} 个草稿任务`
                  : `已选择 ${selectedCount} / ${totalTasks} 个草稿任务`}
              </span>
              {selectedCount < totalTasks ? (
                <span>
                  接受后，将跳过 {totalTasks - selectedCount} 个。
                </span>
              ) : null}
            </div>

            <DecisionCardFooter leading={footerSlot} className="w-full">
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                {/* The primary action sits right-most (PAP-775, UI4). */}
                {selectedCount < totalTasks ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={working !== null}
                    onClick={() => setSelectedClientKeys(new Set(interaction.payload.tasks.map((task) => task.clientKey)))}
                  >
                    重置选择
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!onRejectInteraction || working !== null}
                  onClick={() => setRejecting((current) => !current)}
                >
                  拒绝
                </Button>
                <Button
                  size="sm"
                  disabled={!onAcceptInteraction || working !== null || selectedCount === 0}
                  onClick={() => void handleAccept()}
                >
                  {working === "accept" ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      接受中…
                    </>
                  ) : (
                    selectedCount === totalTasks ? "接受草稿" : "接受所选草稿"
                  )}
                </Button>
              </div>
            </DecisionCardFooter>
          </div>

          {rejecting ? (
            <div className="space-y-3">
              <Textarea
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                placeholder="填写拒绝此建议的简短原因"
                className="min-h-24 bg-background text-sm"
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!onRejectInteraction || working !== null}
                  onClick={() => void handleReject()}
                >
                  {working === "reject" ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      保存中…
                    </>
                  ) : (
                    "保存拒绝原因"
                  )}
                </Button>
              </div>
            </div>
          ) : null}

          <InteractionActionError message={actionError} />
        </div>
      ) : null}
    </div>
  );
}

function QuestionOptionButton({
  id,
  compact = false,
  label,
  description,
  selected,
  selectionMode,
  onClick,
}: {
  id: string;
  compact?: boolean;
  label: string;
  description?: string | null;
  selected: boolean;
  selectionMode: "single" | "multi";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role={selectionMode === "single" ? "radio" : "checkbox"}
      aria-checked={selected}
      className={cn(
        compact ? "flex w-full items-start gap-2.5 rounded-sm px-1 py-1 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring" : "w-full rounded-sm border px-4 py-3 text-left transition-colors outline-none focus-visible:border-ring focus-visible:ring-(length:--rad-3) focus-visible:ring-ring/50",
        compact ? (selected ? "text-foreground" : "text-muted-foreground hover:text-foreground") : selected
          ? "border-sky-500/80 bg-sky-500/10 text-sky-950 dark:border-sky-400/80 dark:bg-sky-400/15 dark:text-sky-50"
          : "border-border/70 bg-transparent text-foreground hover:border-sky-500/70 hover:bg-sky-500/10 dark:hover:border-sky-400/70 dark:hover:bg-sky-400/10",
      )}
      id={id}
      onClick={onClick}
    >
      {compact ? <span aria-hidden="true" className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center border", selectionMode === "single" ? "rounded-full" : "rounded-sm", selected ? "border-foreground" : "border-muted-foreground/50")}>
        {selected ? <span className={cn("size-2 bg-foreground", selectionMode === "single" ? "rounded-full" : "rounded-xs")} /> : null}
      </span> : null}
      <div className={compact ? "min-w-0" : "contents"}>
      <div
        className={cn(
          compact ? "text-(length:--text-compact) leading-5" : "text-sm font-medium",
          compact ? undefined : selected ? "text-sky-950 dark:text-sky-50" : "text-foreground",
        )}
      >
        {label}
      </div>
      {description ? (
        <div
          className={cn(
            compact ? "text-xs leading-4.5" : "mt-1 text-sm leading-6",
            selected && !compact
              ? "text-sky-900/80 dark:text-sky-100/80"
              : "text-muted-foreground",
          )}
        >
          {description}
        </div>
      ) : null}
      </div>
    </button>
  );
}

function AskUserQuestionsCard({
  footerSlot,
  interaction,
  draftKey,
  questionView,
  compact = false,
  onSubmitInteractionAnswers,
  onUploadImage,
  onCancelInteraction,
  externalReferences,
}: {
  footerSlot?: ReactNode;
  interaction: AskUserQuestionsInteraction;
  draftKey?: string;
  questionView?: QuestionView;
  compact?: boolean;
  onUploadImage?: (file: File) => Promise<string>;
  onSubmitInteractionAnswers?: (
    interaction: AskUserQuestionsInteraction,
    answers: AskUserQuestionsAnswer[],
  ) => Promise<void> | void;
  onCancelInteraction?: (
    interaction: AskUserQuestionsInteraction,
  ) => Promise<void> | void;
  externalReferences?: MarkdownExternalReferenceMap;
}) {
  const legacyKey = !interaction.payload.questionSet && !isOnboardingWelcomeChoice(interaction) && interaction.status === "pending" ? draftKey : undefined;
  const { draft, latestDraft, update } = useQuestionDraft(legacyKey, questionView, interaction.payload.questions.length, () => ({
    page: 0,
    answers: Object.fromEntries((interaction.result?.answers ?? []).map(answer => [answer.questionId, {
      selectedOptionIds: answer.optionIds,
      ...(typeof answer.otherText === "string" ? { customText: answer.otherText } : {}),
    }])),
    customActive: Object.fromEntries((interaction.result?.answers ?? [])
      .filter(answer => answer.otherText).map(answer => [answer.questionId, true])),
  }));
  const legacyPanel = useRef<HTMLDivElement>(null);
  const restoredPage = useRef(draft.page);
  useEffect(() => {
    if (!legacyKey || restoredPage.current === 0) return;
    legacyPanel.current?.querySelector<HTMLElement>(`[data-question-index="${restoredPage.current}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [legacyKey]);
  const otherActiveQuestions = draft.customActive;
  function editOther(questionId: string, customText: string) {
    const page = interaction.payload.questions.findIndex(q => q.id === questionId);
    update(current => ({ ...current, page, answers: { ...current.answers, [questionId]: { ...current.answers[questionId], customText } } }));
  }
  const [working, setWorking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();

  useEffect(() => {
    if (interaction.status !== "pending") retireQuestionDraft(draftKey);
  }, [draftKey, interaction.status]);

  const questions = interaction.payload.questions;
  const requiredQuestions = questions.filter((question) => question.required);
  const [uploadingQuestions, setUploadingQuestions] = useState<ReadonlySet<string>>(new Set());
  const imageKey = draftKey ?? interaction.id;
  const images = useMemo(() => questionImages(imageKey), [imageKey]);
  const uploadImage = onSubmitInteractionAnswers ? onUploadImage ?? (async (file: File) =>
    (await issuesApi.uploadAttachment(interaction.companyId, interaction.issueId, file, null)).contentPath
  ) : undefined;
  function writtenField(question: typeof questions[number]) {
    return <TaskChatRichInput
      questionAnswer
      ariaLabelledBy={`${interaction.id}-${question.id}-prompt`}
      value={draft.answers[question.id]?.customText ?? ""}
      placeholder="输入你的回答"
      disabled={!onSubmitInteractionAnswers || working || cancelling}
      onChange={value => editOther(question.id, value)}
      imageUploadHandler={uploadImage && images.stage}
      imagePreviewHandler={images.preview}
      onUploadingChange={uploading => setUploadingQuestions(current => {
        const next = new Set(current);
        if (uploading) next.add(question.id);
        else next.delete(question.id);
        return next;
      })}
    />;
  }
  const canSubmit = uploadingQuestions.size === 0 && requiredQuestions.every(
    (question) =>
      (draft.answers[question.id]?.selectedOptionIds ?? []).length > 0
      || (
        otherActiveQuestions[question.id] === true
        && (draft.answers[question.id]?.customText?.trim().length ?? 0) > 0
      ),
  );

  function toggleOption(
    questionId: string,
    optionId: string,
    selectionMode: "single" | "multi",
    isFreeText = false,
  ) {
    if (uploadingQuestions.has(questionId) || !onSubmitInteractionAnswers || working || cancelling) return;
    const page = questions.findIndex(q => q.id === questionId);
    update(current => {
      const answer = current.answers[questionId] ?? {};
      const selected = answer.selectedOptionIds ?? [];
      const multi = selectionMode === "multi";
      const custom = optionId === OTHER_ANSWER_ID || isFreeText;
      const active = custom ? !multi || !current.customActive[questionId] : multi && !!current.customActive[questionId];
      let selectedOptionIds = selected;
      if (!multi) selectedOptionIds = custom ? [] : [optionId];
      else if (!custom) selectedOptionIds = selected.includes(optionId)
        ? selected.filter(id => id !== optionId) : [...selected, optionId];
      return {
        page,
        answers: { ...current.answers, [questionId]: { ...answer, selectedOptionIds, ...(active ? { customText: answer.customText ?? "" } : {}) } },
        customActive: { ...current.customActive, [questionId]: active },
      };
    });
  }

  async function handleSubmit() {
    if (!onSubmitInteractionAnswers || !canSubmit) return;
    setWorking(true);
    setActionError(null);
    try {
      await images.send(async () => {
        const { answers: currentAnswers, customActive } = latestDraft();
        const answers: AskUserQuestionsAnswer[] = [];
        for (const question of questions) {
          const text = customActive[question.id] && currentAnswers[question.id]?.customText?.trim();
          answers.push({
            questionId: question.id,
            optionIds: currentAnswers[question.id]?.selectedOptionIds ?? [],
            ...(text ? { otherText: await images.prepare(text, uploadImage) } : {}),
          });
        }
        return answers;
      }, answers => onSubmitInteractionAnswers(interaction, answers));
      retireQuestionDraft(draftKey);
      await images.clear();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  async function handleCancel() {
    if (!onCancelInteraction) return;
    setCancelling(true);
    setActionError(null);
    try {
      await onCancelInteraction(interaction);
      retireQuestionDraft(draftKey);
      await images.clear();
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setCancelling(false);
    }
  }

  // A compact card asks once (its title, or the only question) and lists the
  // questions in its panel, numbered when there are several (PAP-775).
  const questionSet = interaction.payload.questionSet;
  const onlyPrompt = (questionSet ? questionSet.questions : questions).length === 1
    ? (questionSet ? questionSet.questions[0]?.prompt : questions[0]?.prompt) ?? null
    : null;
  const compactAsk = questionSet?.title ?? interaction.payload.title ?? interaction.title ?? onlyPrompt ?? "回答这些问题";
  const promptStated = compactAsk === onlyPrompt;

  return (
    <div className="space-y-4">
      {!compact ? <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline" className="border-border/70 bg-background/70 px-2.5 py-1 uppercase tracking-(--tracking-eyebrow) text-foreground/70">
          <MessageSquareQuote className="h-3 w-3" />
          向用户提问
        </Badge>
        <span>
          {questions.length === 1
            ? "1 个问题"
            : `${questions.length} 个问题`}
        </span>
      </div> : interaction.status === "pending" ? <div className="space-y-3">
        <CompactDecisionAsk><PromptText>{compactAsk}</PromptText></CompactDecisionAsk>
        <CompactDecisionNote note={compactDecisionNote(interaction, [compactAsk, questionSet?.description, ...questions.flatMap(entry => [entry.prompt, entry.helpText])])} />
      </div> : null}

      {interaction.status === "pending" && (interaction.payload.questionSet || isOnboardingWelcomeChoice(interaction)) ? (
        <InteractionQuestionForm
          interaction={interaction}
          footerSlot={footerSlot}
          presentation={compact ? "decision" : "default"}
          promptStated={compact && promptStated}
          draftKey={draftKey}
          draftView={questionView}
          errorMessage={resolutionErrorMessage}
          onSubmitInteractionAnswers={onSubmitInteractionAnswers}
          onCancelInteraction={onCancelInteraction}
          onUploadImage={uploadImage}
        />
      ) : interaction.status === "pending" ? (
        <div ref={legacyPanel} className="space-y-4">
          {compact ? <DecisionPanel>{questions.map((question, index) => (
            <div key={question.id} data-question-index={index} className="flex flex-col gap-1.5">
              <div className={cn("text-(length:--text-compact) leading-5", promptStated && "sr-only")}>
                <div id={`${interaction.id}-${question.id}-prompt`} className="font-medium text-foreground">
                  {questions.length > 1 ? `${index + 1}. ` : ""}<PromptText>{question.prompt}</PromptText>
                </div>
                <span aria-hidden className="text-muted-foreground"> · {question.required ? "必填" : "选填"}</span>
              </div>
              {question.helpText ? <span className="text-xs leading-4.5 text-muted-foreground">{question.helpText}</span> : null}
              <span className="sr-only" id={`${interaction.id}-${question.id}-requirements`}>
                {question.selectionMode === "single" ? "单选。" : "可多选。"} {question.required ? "必填。" : "选填。"}
              </span>
              <div
                className="flex flex-col"
                role={question.selectionMode === "single" ? "radiogroup" : "group"}
                aria-labelledby={`${interaction.id}-${question.id}-prompt`}
                aria-describedby={`${interaction.id}-${question.id}-requirements`}
                aria-required={question.selectionMode === "single" && question.required ? true : undefined}
              >
                {question.options.map((option) => {
                  const isFreeText = option.freeText === true;
                  const optionSelected = isFreeText
                    ? otherActiveQuestions[question.id] === true
                    : (draft.answers[question.id]?.selectedOptionIds ?? []).includes(option.id);
                  return (
                    <QuestionOptionButton
                      key={option.id}
                      compact
                      id={`${interaction.id}-${question.id}-${option.id}`}
                      label={option.label}
                      description={option.description}
                      selected={optionSelected}
                      selectionMode={question.selectionMode}
                      onClick={() => toggleOption(question.id, option.id, question.selectionMode, isFreeText)}
                    />
                  );
                })}
                {question.options.some((option) => option.freeText === true) || question.allowOther === false ? null : (
                  <QuestionOptionButton
                    compact
                    id={`${interaction.id}-${question.id}-other`}
                    label="其他"
                    selected={otherActiveQuestions[question.id] === true}
                    selectionMode={question.selectionMode}
                    onClick={() => toggleOption(question.id, OTHER_ANSWER_ID, question.selectionMode)}
                  />
                )}
              </div>
              {otherActiveQuestions[question.id] ? writtenField(question) : null}
            </div>
          ))}</DecisionPanel> : questions.map((question, index) => {
            const hasFreeTextOption = question.options.some(
              (option) => option.freeText === true,
            );
            return (
            <div
              key={question.id}
              data-question-index={index}
              className="rounded-2xl border border-border/70 bg-background/82 p-4 shadow-(--shadow-extract-9)"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-40">
                  <div className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-muted-foreground">
                    问题 {index + 1}
                  </div>
                  <div
                    id={`${interaction.id}-${question.id}-prompt`}
                    className="mt-1 text-sm font-semibold text-foreground"
                  >
                    <PromptText>{question.prompt}</PromptText>
                  </div>
                  {question.helpText ? (
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      {question.helpText}
                    </p>
                  ) : null}
                </div>
                <TaskField
                  label={question.selectionMode === "single" ? "单选" : "多选"}
                  value={question.required ? "必填" : "选填"}
                  tone="subtle"
                />
              </div>

              <div className="mt-3 space-y-3">
                <div
                  className="grid grid-cols-1 gap-3"
                  role={question.selectionMode === "single" ? "radiogroup" : "group"}
                  aria-labelledby={`${interaction.id}-${question.id}-prompt`}
                  aria-required={question.selectionMode === "single" && question.required ? true : undefined}
                >
                  {question.options.map((option) => {
                    const isFreeText = option.freeText === true;
                    const optionSelected = isFreeText
                      ? otherActiveQuestions[question.id] === true
                      : (draft.answers[question.id]?.selectedOptionIds ?? []).includes(option.id);
                    return (
                      <div key={option.id} className="space-y-2">
                        <QuestionOptionButton
                          id={`${interaction.id}-${question.id}-${option.id}`}
                          label={option.label}
                          description={option.description}
                          selected={optionSelected}
                          selectionMode={question.selectionMode}
                          onClick={() =>
                            toggleOption(question.id, option.id, question.selectionMode, isFreeText)}
                        />
                        {isFreeText && optionSelected ? writtenField(question) : null}
                      </div>
                    );
                  })}
                {/*
                 * The built-in "Other" option is the fallback free-text affordance.
                 * Suppress it when the agent already authored a first-class
                 * free-text option so the card never shows two ways to type an
                 * answer (PAP-419).
                 */}
                {hasFreeTextOption || question.allowOther === false ? null : (
                  <div className="space-y-2">
                    <QuestionOptionButton
                      id={`${interaction.id}-${question.id}-other`}
                      label="其他"
                      selected={otherActiveQuestions[question.id] === true}
                      selectionMode={question.selectionMode}
                      onClick={() =>
                        toggleOption(question.id, OTHER_ANSWER_ID, question.selectionMode)}
                    />
                    {otherActiveQuestions[question.id] ? writtenField(question) : null}
                  </div>
                )}
                </div>
              </div>
            </div>
            );
          })}

          <DecisionCardFooter leading={footerSlot}>
            <div className={compact ? "flex flex-wrap items-center justify-end gap-3" : "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-background/75 p-4"}>
              {!compact ? <div className="text-sm text-muted-foreground">
                填完整张表单后统一提交。
              </div> : null}
              <div className="flex flex-wrap items-center gap-2">
                {onCancelInteraction ? (
                  <Button
                    size="sm"
                    variant={compact ? "ghost" : "outline"}
                    disabled={working || cancelling}
                    onClick={() => void handleCancel()}
                  >
                    {cancelling ? (
                      <>
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                        取消中…
                      </>
                    ) : (
                      "取消提问"
                    )}
                    </Button>
                  ) : null}
                <Button
                  size="sm"
                  data-wrap-label
                  disabled={!onSubmitInteractionAnswers || !canSubmit || working || cancelling}
                  onClick={() => void handleSubmit()}
                >
                  {working ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      提交中…
                    </>
                  ) : (
                    interaction.payload.submitLabel ?? "提交回答"
                  )}
                </Button>
              </div>
            </div>
          </DecisionCardFooter>

          <InteractionActionError message={actionError} />
        </div>
      ) : interaction.status === "cancelled" ? (
        <div className="rounded-2xl border border-rose-300/60 bg-rose-50/85 p-4 text-sm leading-6 text-rose-950 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-100">
          <div className="font-semibold">
            {interaction.result?.outcome === "withdrawn"
              ? "问题已撤回"
              : "问题已取消"}
          </div>
          {interaction.result?.cancellationReason ? (
            <p className="mt-1">{interaction.result.cancellationReason}</p>
          ) : interaction.result?.reason ? (
            <p className="mt-1">{interaction.result.reason}</p>
          ) : (
            <p className="mt-1">未记录回答。</p>
          )}
        </div>
      ) : interaction.status === "expired" ? (
        <div className="rounded-2xl border border-amber-300/70 bg-amber-50/85 p-4 text-sm leading-6 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            {interaction.result?.outcome === "issue_closed"
              ? "任务已关闭，问题已过期"
              : "评论后问题已过期"}
          </div>
          <p className="mt-1">
            {interaction.result?.outcome === "issue_closed"
              ? "任务结束后，此提问已自动过期。"
              : "后续的用户评论使此提问失效。如果仍需要回答，请重新发起。"}
          </p>
          {interaction.result?.commentId ? (
            <a
              href={`#comment-${interaction.result.commentId}`}
              className="mt-3 inline-flex text-sm font-medium underline underline-offset-4"
            >
              跳转到评论
            </a>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {questions.map((question) => {
            const answer = interaction.result?.answers.find(item => item.questionId === question.id);
            const labels = answer?.optionIds.flatMap(id => question.options.find(option => option.id === id && !option.freeText)?.label ?? []) ?? [];
            const canonical = questionSet?.questions.find(item => item.id === question.id);
            return (
              <div
                key={question.id}
                className="rounded-2xl border border-border/70 bg-background/82 p-4"
              >
                <div className="text-sm font-semibold text-foreground">
                  {question.prompt}
                </div>
                <div className="mt-2 text-sm text-foreground">
                  <QuestionAnswerValue choices={labels} written={answer?.otherText} plain={canonical && hasTextConstraints(canonical)} />
                </div>
              </div>
            );
          })}

          {interaction.result?.summaryMarkdown ? (
            <div className="rounded-2xl border border-emerald-300/60 bg-emerald-50/85 p-4">
              <div className="mb-2 text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-emerald-700">
                提交的摘要
              </div>
              <MarkdownBody externalReferences={externalReferences}>{interaction.result.summaryMarkdown}</MarkdownBody>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** A custom target key is a machine identifier (e.g. `github:org/repo:pull:16`),
 * not display copy, so unlabeled custom targets render no chip. */
function isDisplayableRequestConfirmationTarget(
  target: RequestConfirmationTarget | null | undefined,
): target is RequestConfirmationTarget {
  if (!target) return false;
  return target.type !== "custom" || Boolean(target.label);
}

function requestConfirmationTargetLabel(target: RequestConfirmationTarget) {
  if (target.label) return target.label;
  if (target.type === "issue_attachment") return "附件";
  const revision = target.revisionNumber ? ` v${target.revisionNumber}` : "";
  if (target.type === "issue_document" && target.key === "plan") {
    return `计划${revision}`;
  }
  return `${target.key}${revision}`;
}

function requestConfirmationTargetHref({
  interaction,
  target,
}: {
  interaction: Pick<IssueThreadInteraction, "issueId" | "id">;
  target: RequestConfirmationTarget;
}) {
  if (target.type === "issue_document" && target.revisionId) {
    return `/issues/${target.issueId ?? interaction.issueId}${buildDocumentAnnotationHash({ documentKey: target.key, revisionId: target.revisionId, interactionId: interaction.id, threadId: null, commentId: null })}`;
  }
  if (target.type === "issue_attachment") {
    return `/api/attachments/${encodeURIComponent(target.attachmentId)}/content`;
  }
  const safeTargetHref = target.href ? normalizeRequestConfirmationTargetHref(target.href) : null;
  if (safeTargetHref) return safeTargetHref;
  if (target.type === "issue_document") {
    const issueId = target.issueId ?? interaction.issueId;
    return `/issues/${issueId}#document-${encodeURIComponent(target.key)}`;
  }
  return null;
}

function RequestConfirmationTargetChip({
  interaction,
  target,
  tone = "default",
}: {
  interaction: Pick<IssueThreadInteraction, "issueId" | "id">;
  target: RequestConfirmationTarget | null | undefined;
  tone?: "default" | "subtle";
}) {
  if (!isDisplayableRequestConfirmationTarget(target)) return null;

  const href = requestConfirmationTargetHref({ interaction, target });
  const className = cn(
    "inline-flex max-w-full items-center gap-1.5 rounded-sm border px-2 py-0.5 text-(length:--text-nano) font-medium uppercase tracking-(--tracking-eyebrow)",
    tone === "default"
      ? "border-border/70 bg-transparent text-foreground"
      : "border-border/60 bg-transparent text-muted-foreground",
    href && "transition-colors hover:border-sky-500/70 hover:bg-sky-500/10",
  );
  const content = (
    <>
      <GitBranch className="h-3 w-3 shrink-0" />
      <span className="min-w-0 truncate">{requestConfirmationTargetLabel(target)}</span>
    </>
  );

  if (!href) return <span className={className}>{content}</span>;
  if (target.type === "issue_attachment" || /^https?:\/\//i.test(href)) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className}>
        {content}
      </a>
    );
  }
  return (
    <Link to={href} className={className}>
      {content}
    </Link>
  );
}

function RequestConfirmationResolution({
  interaction,
}: {
  interaction: RequestConfirmationInteraction;
}) {
  const outcome = interaction.result?.outcome;
  const target = interaction.payload.target ?? null;
  const staleTarget = interaction.result?.staleTarget ?? null;

  if (interaction.status === "accepted") {
    const resumeFailure = requestConfirmationResumeFailure(interaction);
    if (resumeFailure) {
      return (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm leading-6 text-foreground">
            <span className="font-medium">已确认</span>
            <RequestConfirmationTargetChip interaction={interaction} target={target} />
          </div>
          <div className="rounded-sm border border-amber-500/60 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
            <div className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-amber-700">
              Agent 恢复失败
            </div>
            <p className="mt-1 leading-6">
              {resumeFailure.status === "retrying"
                ? `Paperclip 正在重试批准后的 Agent 恢复（第 ${resumeFailure.attempt} 次，共 ${resumeFailure.maxAttempts} 次）。`
                : "Paperclip 需要处理一些问题，之后才能恢复这项已批准的工作。"}
            </p>
            {resumeFailure.errorCode ? (
              <p className="mt-1 leading-6">
                最近原因：<code className="font-mono text-(length:--text-micro)">{resumeFailure.errorCode}</code>
              </p>
            ) : null}
          </div>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm leading-6 text-foreground">
        <span className="font-medium">已确认</span>
        <RequestConfirmationTargetChip interaction={interaction} target={target} />
      </div>
    );
  }

  if (interaction.status === "rejected") {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm leading-6 text-foreground">
          <span className="font-medium">已拒绝</span>
          <RequestConfirmationTargetChip interaction={interaction} target={target} />
        </div>
        {interaction.result?.reason ? (
          <div className="rounded-sm border-l-2 border-rose-500/70 bg-rose-500/10 px-3 py-2 text-sm leading-6 text-rose-900 dark:text-rose-100">
            <MarkdownBody>{interaction.result.reason}</MarkdownBody>
          </div>
        ) : null}
      </div>
    );
  }

  if (interaction.status === "cancelled" && outcome === "withdrawn") {
    // Withdrawn is a neutral administrative retraction (P4 design review): the
    // card-level withdrawn footer carries the "Withdrawn by …" attribution and
    // reason, so this body only anchors the target chip — no rose/red styling
    // and no duplicated reason text.
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm leading-6 text-foreground">
        <span className="font-medium">已撤回</span>
        <RequestConfirmationTargetChip interaction={interaction} target={target} />
      </div>
    );
  }

  if (interaction.status === "expired") {
    const expiredByComment = outcome === "superseded_by_comment";
    const expiredByIssueClosed = outcome === "issue_closed";
    const expiredByTargetChange = outcome === "stale_target";
    return (
      <div className="space-y-3 rounded-sm border border-amber-500/60 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
        {/*
         * issue_closed already carries its label in the header status badge
         * ("Expired · issue closed"), so this eyebrow would duplicate it
         * verbatim — only render the eyebrow for the states the header shows
         * generically as "Expired".
         */}
        {expiredByIssueClosed ? null : (
          <div className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-amber-700">
            {expiredByComment ? "评论使确认过期" : "目标变更使确认过期"}
          </div>
        )}
        <p className="leading-6">
          {expiredByComment
            ? "评论使此确认在解决前失效。"
            : expiredByIssueClosed
              ? "此确认在任务结束后自动过期。"
              : "请求的目标在确认解决前发生了变化。"}
        </p>
        {expiredByComment && interaction.result?.commentId ? (
          <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-amber-950 hover:bg-amber-500/15 dark:text-amber-50">
            <a href={`#comment-${interaction.result.commentId}`}>跳转到评论</a>
          </Button>
        ) : null}
        {expiredByTargetChange ? (
          <div className="flex flex-wrap items-center gap-2">
            <RequestConfirmationTargetChip
              interaction={interaction}
              target={staleTarget}
              tone="subtle"
            />
            {isDisplayableRequestConfirmationTarget(staleTarget)
            && isDisplayableRequestConfirmationTarget(target) ? (
              <ChevronRight className="h-3.5 w-3.5 text-amber-700" />
            ) : null}
            <RequestConfirmationTargetChip interaction={interaction} target={target} />
          </div>
        ) : null}
      </div>
    );
  }

  if (interaction.status === "failed") {
    return (
      <p className="text-sm leading-6 text-muted-foreground">
        无法处理此请求。请重试或重新发起请求。
      </p>
    );
  }

  return null;
}

function ToolActionResolution({
  state,
  interaction,
}: {
  state: ToolActionCardState;
  interaction: RequestConfirmationInteraction;
}) {
  const result = interaction.result?.toolAction;
  const [resultOpen, setResultOpen] = useState(false);
  const output = state === "executed" ? result?.resultSummary?.trim() : null;
  let formattedOutput = output;
  if (output) {
    try { formattedOutput = JSON.stringify(JSON.parse(output), null, 2); } catch { /* Plain-text results remain readable. */ }
  }
  const labels = {
    pending: "等待审批",
    waiting_connection: "已批准 · 需要重新登录",
    running: "已批准 · 运行中…",
    executed: "已成功",
    failed: "执行失败",
    declined: "已拒绝",
    expired: "已过期",
    cancelled: "已取消",
  };
  const Icon = state === "running" ? Loader2 : state === "executed" ? CheckCircle2 : state === "failed" ? AlertTriangle : state === "expired" ? Clock : MinusCircle;
  const detail = state === "failed" ? result?.errorMessage?.trim() || "操作未能完成。"
    : state === "declined" ? interaction.result?.reason?.trim()
    : null;
  if (state === "waiting_connection") {
    const connectionId = interaction.payload.toolAction?.connectionId;
    const appName = interaction.payload.toolAction?.appDisplayName || "应用";
    return <div role="status" className="space-y-2 text-sm text-muted-foreground">
      <p className="font-medium text-foreground">已批准 · 需要重新登录</p>
      <p>你的批准已保存。请重新连接应用后继续。Paperclip 会在运行前再次检查账号和操作。</p>
      {connectionId ? <Button asChild size="sm" variant="outline"><Link to={appTabHref(connectionId, "permissions")}>重新连接 {appName}</Link></Button> : null}
    </div>;
  }
  if (state === "failed" && result?.errorCode === "github_access_denied") {
    const connectionId = interaction.payload.toolAction?.connectionId;
    return <div role="alert" className="space-y-2 rounded-lg bg-destructive/10 p-3 text-sm text-foreground">
      <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden="true" />需要 GitHub 访问权限</p>
      <p>此 GitHub 连接无法访问所请求的账号或仓库。请检查已连接的账号和 Paperclip 的仓库访问权限，然后让 Agent 继续。</p>
      {connectionId ? <Button asChild size="sm" variant="outline"><Link to={appTabHref(connectionId, "permissions")}>管理 GitHub 访问权限</Link></Button> : null}
      {detail ? <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">错误详情</summary><p className="mt-2 break-words">{detail}</p></details> : null}
    </div>;
  }
  if (state === "failed" && result?.errorCode === "github_app_installation_suspended") {
    const connectionId = interaction.payload.toolAction?.connectionId;
    return <div role="alert" className="space-y-2 rounded-lg bg-destructive/10 p-3 text-sm text-foreground">
      <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden="true" />GitHub App 安装已暂停</p>
      <p>此账号或组织的 Paperclip GitHub App 安装已暂停。请让管理员在 GitHub 上恢复它，在「权限」页面刷新访问权限，然后让 Agent 继续。</p>
      {connectionId ? <Button asChild size="sm" variant="outline"><Link to={appTabHref(connectionId, "permissions")}>管理 GitHub 访问权限</Link></Button> : null}
      {detail ? <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">错误详情</summary><p className="mt-2 break-words">{detail}</p></details> : null}
    </div>;
  }
  if (state === "failed" && result?.errorCode === "github_repo_outside_app_installations") {
    return <div role="alert" className="space-y-2 rounded-lg bg-destructive/10 p-3 text-sm text-foreground">
      <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden="true" />仓库不在 GitHub App 访问范围内</p>
      <p>此仓库所属的组织或账号未安装 Paperclip GitHub App，因此刷新访问权限也无法在这里授予写入权限。请直接在 GitHub 上发布，使用个人访问 Token 连接，或让该组织的管理员安装 Paperclip GitHub App。</p>
      {detail ? <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">错误详情</summary><p className="mt-2 break-words">{detail}</p></details> : null}
    </div>;
  }
  const status = <>
    <Icon className={cn("h-3.5 w-3.5 shrink-0", state === "running" && "animate-spin", state === "failed" && "text-destructive")} />
    {labels[state]}
    {result?.rememberedAction ? " · 始终允许" : ""}
  </>;
  return (
    <div className="space-y-1 text-sm text-muted-foreground" aria-live="polite">
      {output ? (
        <Collapsible open={resultOpen} onOpenChange={setResultOpen}>
          <CollapsibleTrigger asChild>
            <button type="button" className="flex items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={resultOpen ? "隐藏结果详情" : "显示结果详情"}>
              {status}<ChevronDown className={cn("h-3 w-3", resultOpen && "rotate-180")} />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className={cn("mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-xs text-foreground", ANALYTICS_MASK_CLASS)}>{formattedOutput}</pre>
          </CollapsibleContent>
        </Collapsible>
      ) : <p className="flex items-center gap-1.5">{status}</p>}
      {detail ? <p className={cn("break-words", state === "failed" && "text-destructive")}>{detail}</p> : null}
      {state === "executed" && safeNavigableUrl(result?.resultHref) ? (
        <a className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-foreground" href={safeNavigableUrl(result?.resultHref) ?? undefined} target="_blank" rel="noreferrer">查看结果<ExternalLink className="h-3 w-3" /></a>
      ) : null}
    </div>
  );
}

/** The redacted arguments as one line ("repo: acme/onboarding · tag: pilot-v1"). */
function toolArgumentsLine(json: string): string | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const parts = Object.entries(parsed as Record<string, unknown>)
      .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value))
      .slice(0, 3)
      .map(([key, value]) => `${key}: ${String(value)}`);
    return parts.length > 0 ? parts.join(" · ") : null;
  } catch {
    return null;
  }
}

function RequestToolActionCard({
  footerSlot,
  interaction,
  state,
  compact = false,
  onAcceptInteraction,
  onRejectInteraction,
  externalReferences,
}: {
  footerSlot?: ReactNode;
  compact?: boolean;
  interaction: RequestConfirmationInteraction;
  state: ToolActionCardState;
  onAcceptInteraction?: IssueThreadInteractionCardProps["onAcceptInteraction"];
  onRejectInteraction?: (interaction: RequestConfirmationInteraction, reason?: string) => Promise<void> | void;
  externalReferences?: MarkdownExternalReferenceMap;
}) {
  const payload = interaction.payload.toolAction!;
  const [working, setWorking] = useState<"accept" | "always" | "reject" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();
  const isPending = state === "pending";
  const variant = payload.risk === "destructive" ? "destructive" : "cta";
  // This server projection is already redacted and bounded by the interaction schema.
  const inspectableArguments = typeof payload.argumentsSummaryJson === "string"
    && payload.argumentsSummaryJson.length <= 20_000 && payload.argumentsSummaryJson.trim().length > 0
    && typeof payload.argumentsHash === "string" && payload.argumentsHash.length <= 255
    && payload.argumentsHash.trim().length > 0;


  useEffect(() => {
    if (!isPending) setWorking(null);
  }, [interaction.id, isPending]);

  async function decide(decision: "accept" | "always" | "reject") {
    setWorking(decision);
    setActionError(null);
    try {
      if (decision === "reject") await onRejectInteraction?.(interaction);
      else await onAcceptInteraction?.(interaction, undefined, undefined, decision === "always");
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
    }
  }

  if (compact) {
    // Paper "Approve tool or secret access": the tool and its target in the
    // panel, Deny and Allow once in the footer.
    const appName = payload.appDisplayName || null;
    const ask = interaction.title ?? `允许 ${appName ? `${appName} · ` : ""}${payload.toolDisplayName}？`;
    // A one-line preview names the target, so it is the row's meta.
    const preview = payload.previewMarkdown?.trim() ?? "";
    const previewIsLine = Boolean(preview) && !preview.includes("\n") && preview.length <= 120;
    return (
      <div className={cn("space-y-4 text-foreground", ANALYTICS_MASK_CLASS)}>
        <div className="space-y-3">
          <CompactDecisionAsk>{ask}</CompactDecisionAsk>
          <CompactDecisionNote note={compactDecisionNote(interaction, [ask, payload.previewMarkdown])} />
          <DecisionPanel>
            <NeedsYouPanelRow icon={<Lock />} title={appName ? `${appName} · ${payload.toolDisplayName}` : payload.toolDisplayName} meta={previewIsLine ? preview.replace(/[*_`]/g, "") : toolArgumentsLine(payload.argumentsSummaryJson)} />
            {preview && !previewIsLine ? <DecisionPanelMarkdown markdown={preview} lead={false} externalReferences={externalReferences} /> : null}
            {isPending ? inspectableArguments ? <details>
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">参数</summary>
              <pre className={cn("mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-foreground", ANALYTICS_MASK_CLASS)}>{payload.argumentsSummaryJson}</pre>
              <ToolActionAuditHashCopy hash={payload.argumentsHash} />
            </details> : <p className="text-xs text-muted-foreground">请求参数不可用。</p> : null}
            {isPending ? (
              <NeedsYouPanelNote>
                {payload.risk === "destructive" ? "破坏性操作。" : ""}允许后仅运行一次 · {payload.expiresAt ? <>到期时间 {formatShortDate(payload.expiresAt)}</> : null}
              </NeedsYouPanelNote>
            ) : null}
          </DecisionPanel>
        </div>
        {isPending ? (
          <DecisionCardFooter leading={footerSlot}>
            <Button size="sm" variant="ghost" disabled={!onRejectInteraction || working !== null} onClick={() => void decide("reject")}>
              {working === "reject" ? "拒绝中…" : "拒绝"}
            </Button>
            <div className="inline-flex" role="group" aria-label="批准请求">
              <Button size="sm" variant={payload.risk === "destructive" ? "destructive" : "default"} className={payload.rememberActionScope ? "rounded-r-none" : undefined} disabled={!onAcceptInteraction || working !== null} onClick={() => void decide("accept")}>
                {working === "accept" || working === "always" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />{working === "always" ? "保存中…" : "允许中…"}</> : "仅允许一次"}
              </Button>
              {payload.rememberActionScope ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant={payload.risk === "destructive" ? "destructive" : "default"} className="rounded-l-none border-l border-background/30" aria-label="审批选项" disabled={!onAcceptInteraction || working !== null}>
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => void decide("always")} title={payload.rememberActionScope} aria-description={payload.rememberActionScope}>
                      始终允许
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </DecisionCardFooter>
        ) : <ToolActionResolution state={state} interaction={interaction} />}
        <InteractionActionError message={actionError} />
      </div>
    );
  }

  return (
    <div className={cn("text-foreground", ANALYTICS_MASK_CLASS)}>
      <div className="flex items-start gap-3">
        <span role="img" aria-label={payload.appDisplayName || payload.toolDisplayName}>
          <AppLogo name={payload.appDisplayName || payload.toolDisplayName} size={36} />
        </span>
        <div className="min-w-0 flex-1 space-y-1 text-sm">
          <MarkdownBody externalReferences={externalReferences}>{payload.previewMarkdown || payload.toolDisplayName}</MarkdownBody>
          {!isPending ? <ToolActionResolution state={state} interaction={interaction} /> : null}
        </div>
      </div>
      {isPending ? inspectableArguments ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            参数
          </summary>
          <pre className={cn("mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-foreground", ANALYTICS_MASK_CLASS)}>
            {payload.argumentsSummaryJson}
          </pre>
          <ToolActionAuditHashCopy hash={payload.argumentsHash} />
        </details>
      ) : <p className="mt-3 text-xs text-muted-foreground">请求参数不可用。</p> : null}
      {isPending ? (
        <DecisionCardFooter leading={footerSlot} className="mt-3">
          <div className={cn(!footerSlot && "mt-3", "flex flex-wrap items-center justify-end gap-2")}>
          <Button size="sm" variant="ghost" disabled={!onRejectInteraction || working !== null} onClick={() => void decide("reject")}>
            {working === "reject" ? "拒绝中…" : "拒绝"}
          </Button>
          <div className="inline-flex" role="group" aria-label="批准请求">
            <Button size="sm" variant={variant} className={payload.rememberActionScope ? "rounded-r-none" : undefined} disabled={!onAcceptInteraction || working !== null} onClick={() => void decide("accept")}>
              {working === "accept" || working === "always" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />{working === "always" ? "保存中…" : "批准中…"}</> : "批准并运行"}
            </Button>
            {payload.rememberActionScope ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-sm" variant={variant} className="rounded-l-none border-l border-background/30" aria-label="审批选项" disabled={!onAcceptInteraction || working !== null}>
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => void decide("always")} title={payload.rememberActionScope} aria-description={payload.rememberActionScope}>
                    始终允许
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
          </div>
        </DecisionCardFooter>
      ) : <DecisionCardFooter leading={footerSlot} className="mt-3" />}
      <InteractionActionError message={actionError} />
    </div>
  );
}

type SecretProposalCardState = Exclude<ToolActionCardState, "waiting_connection">;

function secretProposalCardState(
  interaction: RequestConfirmationInteraction,
): SecretProposalCardState {
  const proposalStatus = interaction.result?.secretProposal?.status ?? null;
  if (interaction.status === "pending") return "pending";
  if (proposalStatus === "executed") return "executed";
  if (proposalStatus === "failed" || interaction.status === "failed") return "failed";
  if (proposalStatus === "expired" || interaction.status === "expired") return "expired";
  if (
    proposalStatus === "rejected"
    || proposalStatus === "withdrawn"
    || interaction.status === "rejected"
    || interaction.status === "cancelled"
  ) {
    return "declined";
  }
  return "running";
}

function secretProposalStatusClasses(state: SecretProposalCardState) {
  if (state === "failed") {
    return {
      shell: "border-2 border-red-500/80 bg-transparent",
      badge: "border-red-500/60 bg-red-500/10 text-red-900 dark:bg-red-500/15 dark:text-red-100",
      label: "失败",
      Icon: XCircle,
    };
  }
  return toolActionStatusClasses(state);
}

function SecretProposalIdentityHeader({
  state,
}: {
  state: SecretProposalCardState;
}) {
  const dimmed = state === "declined" || state === "expired";
  return (
    <div className={cn("flex items-start gap-3", dimmed && "opacity-60 grayscale")}>
      <div
        aria-hidden
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60 text-foreground"
      >
        <KeyRound className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-base font-bold leading-tight text-foreground">
          绑定已有密钥
        </div>
      </div>
    </div>
  );
}

function SecretProposalDetails({
  payload,
}: {
  payload: NonNullable<RequestConfirmationInteraction["payload"]["secretProposal"]>;
}) {
  return (
    <dl className="grid gap-3 rounded-sm border border-border/70 bg-muted/30 p-3 sm:grid-cols-2">
      <div className="min-w-0 space-y-1">
        <dt className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-muted-foreground">
          来源密钥
        </dt>
        <dd className="truncate text-sm font-medium text-foreground">{payload.sourceSecretLabel}</dd>
      </div>
      <div className="min-w-0 space-y-1">
        <dt className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-muted-foreground">
          目标 Agent
        </dt>
        <dd className="truncate text-sm font-medium text-foreground">{payload.targetAgentName}</dd>
      </div>
      <div className="min-w-0 space-y-1 sm:col-span-2">
        <dt className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-muted-foreground">
          新配置路径
        </dt>
        <dd className="break-all font-mono text-sm text-foreground">{payload.configPath}</dd>
      </div>
    </dl>
  );
}

function SecretProposalResolution({
  interaction,
  state,
  resolvedByLabel,
}: {
  interaction: RequestConfirmationInteraction;
  state: SecretProposalCardState;
  resolvedByLabel: string | null;
}) {
  const result = interaction.result?.secretProposal ?? null;
  const who = resolvedByLabel ?? "用户";
  const when = interaction.resolvedAt
    ? formatDateTime(interaction.resolvedAt)
    : result?.updatedAt
      ? formatDateTime(result.updatedAt)
      : null;

  if (state === "running") {
    return (
      <div aria-live="polite" className="flex items-start gap-2 rounded-sm border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
        <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
        <div>
          <div className="font-medium">批准人：{who} — 正在创建绑定</div>
          <p className="mt-1 text-amber-900/80 dark:text-amber-100/80">
            Paperclip 正在写入前重新检查权限和提案快照。
          </p>
        </div>
      </div>
    );
  }

  if (state === "executed") {
    return (
      <div aria-live="polite" className="flex items-start gap-2 rounded-sm border border-green-500/50 bg-green-500/10 px-4 py-3 text-sm text-green-900 dark:text-green-100">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <div className="font-medium">绑定已创建 · 批准人：{who}</div>
          <p className="mt-1 text-green-900/80 dark:text-green-100/80">
            目标 Agent 现在可以使用提议的配置路径{when ? ` · ${when}` : ""}。
          </p>
        </div>
      </div>
    );
  }

  if (state === "failed") {
    const errorCode = result?.errorCode?.trim();
    return (
      <div aria-live="assertive" className="space-y-2 rounded-sm border border-red-500/60 bg-red-500/10 px-4 py-3 text-sm text-red-900 dark:text-red-100">
        <div className="flex items-start gap-2">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold uppercase tracking-(--tracking-eyebrow)">
              失败 · 未创建绑定
            </div>
            <p className="mt-1 text-red-900/80 dark:text-red-100/80">
              请求已被接受，但执行失败并按安全策略中止。未暴露任何密钥值。
            </p>
          </div>
        </div>
        {errorCode ? (
          <div className="rounded-sm border border-red-500/50 bg-background/60 px-3 py-2">
            <span className="text-(length:--text-nano) font-semibold uppercase tracking-(--tracking-eyebrow)">
              错误代码
            </span>{" "}
            <code className="font-mono text-foreground">{errorCode}</code>
          </div>
        ) : null}
      </div>
    );
  }

  if (state === "declined") {
    const reason = interaction.result?.reason?.trim();
    return (
      <div className="space-y-2 rounded-sm border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-900 dark:text-red-100">
        <div className="flex items-start gap-2">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-medium">批准人：{who} 已拒绝</div>
            <p className="mt-1 text-red-900/80 dark:text-red-100/80">未创建绑定。</p>
          </div>
        </div>
        {reason ? (
          <div className="rounded-sm border border-red-500/40 bg-background/60 px-3 py-2 text-foreground">
            <MarkdownBody>{reason}</MarkdownBody>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2 rounded-sm border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
      <Clock className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <div className="font-medium text-foreground">提案已过期{when ? ` · ${when}` : ""}</div>
        <p className="mt-1">未创建绑定。需要重新发起提案。</p>
      </div>
    </div>
  );
}

function RequestSecretProposalCard({
  footerSlot,
  interaction,
  state,
  compact = false,
  resolvedByLabel,
  onAcceptInteraction,
  onRejectInteraction,
}: {
  footerSlot?: ReactNode;
  compact?: boolean;
  interaction: RequestConfirmationInteraction;
  state: SecretProposalCardState;
  resolvedByLabel: string | null;
  onAcceptInteraction?: (interaction: RequestConfirmationInteraction) => Promise<void> | void;
  onRejectInteraction?: (
    interaction: RequestConfirmationInteraction,
    reason?: string,
  ) => Promise<void> | void;
}) {
  const payload = interaction.payload.secretProposal!;
  const [working, setWorking] = useState<"accept" | "reject" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();
  const isPending = state === "pending";

  useEffect(() => {
    setActionError(null);
    if (!isPending) setWorking(null);
  }, [interaction.id, isPending]);

  async function handleAccept() {
    if (!onAcceptInteraction) return;
    setWorking("accept");
    setActionError(null);
    try {
      await onAcceptInteraction(interaction);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
    }
  }

  async function handleReject(reason?: string) {
    if (!onRejectInteraction) return;
    setWorking("reject");
    setActionError(null);
    try {
      await onRejectInteraction(interaction, reason);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
    }
  }

  if (compact) {
    const denyLabel = interaction.payload.rejectLabel ?? "拒绝";
    return (
      <div className="space-y-4">
        <DecisionPanel>
          <NeedsYouPanelRow icon={<Lock />} title={`绑定 ${payload.sourceSecretLabel}`} meta={`${payload.targetAgentName} · ${payload.configPath}`} />
          <NeedsYouPanelNote>
            凭证：{payload.sourceSecretLabel}（已隐藏）。提供的原因：“{payload.justification}” · {payload.expiresAt ? <>到期时间 {formatShortDate(payload.expiresAt)}</> : null}
          </NeedsYouPanelNote>
        </DecisionPanel>
        {isPending ? (
          <ConfirmationActionRow
            footerSlot={footerSlot}
            resetKey={`${interaction.id}:${interaction.status}`}
            approveLabel={interaction.payload.acceptLabel ?? "批准并绑定"}
            rejectLabel={denyLabel}
            reviseLabel={`${denyLabel}…`}
            sendLabel={denyLabel}
            compact
            allowRevise={interaction.payload.rejectRequiresReason === true}
            rejectRequiresReason={interaction.payload.rejectRequiresReason === true}
            reasonPlaceholder={interaction.payload.declineReasonPlaceholder ?? "可选：说明为什么不应创建此绑定。"}
            working={working}
            actionError={actionError}
            preparingApproval={isInteractionPreparingApproval(interaction)}
            canApprove={Boolean(onAcceptInteraction)}
            canReject={Boolean(onRejectInteraction)}
            onApprove={() => void handleAccept()}
            onReject={(reason) => void handleReject(reason)}
          />
        ) : (
          <SecretProposalResolution interaction={interaction} state={state} resolvedByLabel={resolvedByLabel} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SecretProposalIdentityHeader state={state} />
      <SecretProposalDetails payload={payload} />
      <ProposalJustification justification={payload.justification} />
      <div className="flex items-center gap-2 text-(length:--text-micro) text-muted-foreground">
        <Clock className="h-3.5 w-3.5" />
        到期时间 {formatDateTime(payload.expiresAt)}
      </div>

      {isPending ? (
        <ConfirmationActionRow
          footerSlot={footerSlot}
          resetKey={`${interaction.id}:${interaction.status}`}
          approveLabel={interaction.payload.acceptLabel ?? "批准并绑定"}
          reviseLabel="添加原因…"
          rejectLabel={interaction.payload.rejectLabel ?? "拒绝"}
          approveVariant="cta"
          allowRevise={interaction.payload.allowDeclineReason !== false}
          rejectRequiresReason={interaction.payload.rejectRequiresReason === true}
          reasonPlaceholder={interaction.payload.declineReasonPlaceholder ?? "可选：说明为什么不应创建此绑定。"}
          working={working}
          actionError={actionError}
          preparingApproval={isInteractionPreparingApproval(interaction)}
          canApprove={Boolean(onAcceptInteraction)}
          canReject={Boolean(onRejectInteraction)}
          onApprove={() => void handleAccept()}
          onReject={(reason) => void handleReject(reason)}
          stackActionsOnMobile
        />
      ) : (
        <SecretProposalResolution
          interaction={interaction}
          state={state}
          resolvedByLabel={resolvedByLabel}
        />
      )}
    </div>
  );
}

/**
 * The single approval grammar shared by every plan / task-approval card
 * (PAP-418): **Approve · Revise… · Reject**. "Revise…" reveals an attached text
 * field for the changes you want (the former "decline with a reason" path);
 * bare "Reject" sends the work back with no note. These are the default words —
 * producers may still override the accept/reject labels for domain-specific
 * confirmations (e.g. "Delete selected"), but the shape stays consistent.
 */
const CONFIRMATION_APPROVE_LABEL = "批准";
const CONFIRMATION_REVISE_LABEL = "修改…";
const CONFIRMATION_REJECT_LABEL = "拒绝";

/**
 * The one action control every confirmation card renders (PAP-418), collapsing
 * what used to be a two-button card plus a separate sticky Plan-pane bar into a
 * single consistent surface. Producer flags tune which affordances appear:
 * `allowDeclineReason: false` drops the Revise… path so only Approve/Reject
 * remain; `rejectRequiresReason: true` drops the bare Reject so every rejection
 * carries a note. The revise text stays attached to the card.
 */
function ConfirmationActionRow({
  footerSlot,
  resetKey,
  approveLabel,
  reviseLabel = CONFIRMATION_REVISE_LABEL,
  rejectLabel,
  approveVariant = "default",
  primaryActionOnRight = false,
  allowRevise,
  rejectRequiresReason,
  reasonPlaceholder,
  working,
  actionError,
  approveDisabled = false,
  preparingApproval = false,
  canApprove,
  canReject,
  onApprove,
  onReject,
  composeReason,
  extraReasonSatisfied = false,
  revisePanelChildren,
  stackActionsOnMobile = false,
  draftKey = null,
  compact = false,
  showReject = true,
  sendLabel = "发送修改",
}: {
  footerSlot?: ReactNode;
  /** A Needs You card (PAP-775): ghost, outline, then the one primary on the right. */
  compact?: boolean;
  /** Offer the bare reject; a card can route every "no" through the reason box instead. */
  showReject?: boolean;
  sendLabel?: string;
  /** Changing this (interaction id + status) collapses the revise panel and
   * clears its draft text — the row is reused across interaction updates. */
  resetKey: string;
  /** Share the Revise… open state and text with every other view of the same
   * decision (PAP-773: the Needs You card and its Review side panel). */
  draftKey?: string | null;
  approveLabel: string;
  reviseLabel?: string;
  rejectLabel: string;
  approveVariant?: React.ComponentProps<typeof Button>["variant"];
  primaryActionOnRight?: boolean;
  allowRevise: boolean;
  rejectRequiresReason: boolean;
  reasonPlaceholder: string;
  working: ReviseDraftWork | null;
  actionError: string | null;
  approveDisabled?: boolean;
  preparingApproval?: boolean;
  canApprove: boolean;
  canReject: boolean;
  onApprove: () => void;
  onReject: (reason: string | undefined) => void;
  /** Compose the final reject reason from the typed text (plan cards append
   * screenshot markdown here). */
  composeReason?: (text: string) => string | undefined;
  /** A required reason is already satisfied by an attachment (e.g. screenshots),
   * so an empty text box should not block sending the revision. */
  extraReasonSatisfied?: boolean;
  /** Extra affordances rendered inside the revise panel (e.g. screenshot attach). */
  revisePanelChildren?: ReactNode;
  /** Give domain cards with longer action labels an intentional narrow-screen
   * hierarchy instead of relying on opportunistic flex wrapping. */
  stackActionsOnMobile?: boolean;
}) {
  const [localRevising, setLocalRevising] = useState(false);
  const { enabled: coordinatorEnabled } = useCoordinatorWorkspaceEnabled();
  const [localReason, setLocalReason] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [sharedDraft, updateSharedDraft] = useReviseDraft(draftKey);
  const revising = draftKey ? sharedDraft.revising : localRevising;
  const reason = draftKey ? sharedDraft.reason : localReason;
  const setRevising = (next: boolean) => draftKey ? updateSharedDraft({ revising: next }) : setLocalRevising(next);
  const setReason = (next: string) => draftKey ? updateSharedDraft({ reason: next }) : setLocalReason(next);

  useEffect(() => {
    setLocalRevising(false);
    setLocalReason("");
    setAttempted(false);
  }, [resetKey]);

  const trimmed = reason.trim();
  const reasonMissing = rejectRequiresReason && trimmed.length === 0 && !extraReasonSatisfied;

  function submitRevision() {
    setAttempted(true);
    if (!canReject || reasonMissing) return;
    onReject(composeReason ? composeReason(reason) : trimmed || undefined);
  }

  const approveButton = (
    <Button
      size="sm"
      variant={revising ? "outline" : compact && approveVariant === "cta" ? "default" : approveVariant}
      className={stackActionsOnMobile && !compact ? "col-span-2 w-full sm:col-auto sm:w-auto" : undefined}
      disabled={!canApprove || working !== null || approveDisabled || preparingApproval}
      onClick={onApprove}
    >
      {working === "accept" ? (
        <>
          <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
          批准中…
        </>
      ) : (
        approveLabel
      )}
    </Button>
  );
  const reviseButton = allowRevise ? (
    <Button
      size="sm"
      variant="outline"
      className={stackActionsOnMobile && !compact ? "w-full sm:w-auto" : undefined}
      disabled={!canReject || working !== null}
      onClick={() => {
        setAttempted(false);
        setRevising(!revising);
      }}
    >
      {reviseLabel}
    </Button>
  ) : null;
  const rejectButton = !rejectRequiresReason && showReject ? (
    <Button
      size="sm"
      variant="ghost"
      className={stackActionsOnMobile && !compact ? "w-full sm:w-auto" : undefined}
      disabled={!canReject || working !== null}
      onClick={() => onReject(undefined)}
    >
      {working === "reject" && !revising ? (
        <>
          <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
          拒绝中…
        </>
      ) : (
        rejectLabel
      )}
    </Button>
  ) : null;

  return (
    <div className="space-y-3" data-decision-action-row>
      {preparingApproval ? <InteractionPreparationNotice /> : null}
      <DecisionCardFooter leading={footerSlot} className={coordinatorEnabled && revising ? "hidden" : undefined}>
        <div
          data-testid="confirmation-actions"
          hidden={coordinatorEnabled && revising}
          data-mobile-layout={stackActionsOnMobile ? "stacked" : "inline"}
          className={cn(
            stackActionsOnMobile && !compact
              ? "grid grid-cols-2 items-stretch gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end"
              : "flex flex-wrap items-center justify-end gap-2",
            primaryActionOnRight && !compact && "flex-row-reverse justify-start",
            coordinatorEnabled && revising && "hidden",
          )}
        >
          {compact ? <>{rejectButton}{reviseButton}{approveButton}</> : <>{approveButton}{reviseButton}{rejectButton}</>}
        </div>
      </DecisionCardFooter>

      {revising ? (
        <div className={compact ? "space-y-3" : "space-y-3 rounded-sm border border-border/70 bg-background/75 p-3"}>
          <Textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={reasonPlaceholder}
            aria-invalid={attempted && reasonMissing}
            className={cn(
              "min-h-24 text-sm",
              compact ? "bg-card" : "bg-background",
              attempted && reasonMissing && "border-rose-500 focus-visible:ring-rose-500/25",
            )}
          />
          {attempted && reasonMissing ? (
            <p className="text-xs text-destructive">请填写你希望修改的内容。</p>
          ) : null}
          {revisePanelChildren}
          <DecisionCardFooter leading={footerSlot}>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={working !== null}
                onClick={() => {
                  // A shared draft is cleared on Cancel so neither view keeps
                  // stale text; a local one keeps its text like before.
                  if (draftKey) updateSharedDraft({ revising: false, reason: "" });
                  else setRevising(false);
                  setAttempted(false);
                }}
              >
                取消
              </Button>
              <Button
                size="sm"
                variant={compact ? "default" : "outline"}
                disabled={!canReject || working !== null}
                onClick={submitRevision}
              >
                {working === "reject" ? (
                  <>
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    发送中…
                  </>
                ) : (
                  sendLabel
                )}
              </Button>
            </div>
          </DecisionCardFooter>
        </div>
      ) : null}

      <InteractionActionError message={actionError} />
    </div>
  );
}

function connectionAuthorizationStatusClasses(
  state: ConnectionAuthorizationCardState,
  copy: { providerName: string; addresseeLabel: string },
): {
  shell: string;
  badge: string;
  label: string;
  Icon: typeof CheckCircle2;
} {
  switch (state) {
    case "actionable":
      return {
        shell: "border-2 border-sky-500/70 bg-transparent",
        badge: "border-sky-500/60 bg-sky-500/10 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100",
        label: "需要操作",
        Icon: KeyRound,
      };
    case "waiting":
      // Not a warning and not a failure: someone else's decision is simply
      // outstanding. The calm inert lane keeps it out of the reader's queue.
      return {
        shell: "border-border bg-transparent",
        badge: "border-border bg-muted/60 text-muted-foreground",
        label: `正在等待 ${copy.addresseeLabel}`,
        Icon: Clock,
      };
    case "connected":
      return {
        shell: "border-2 border-green-500/80 bg-transparent",
        badge: "border-green-500/60 bg-green-500/10 text-green-900 dark:bg-green-500/15 dark:text-green-100",
        label: `${copy.providerName} 已连接`,
        Icon: CheckCircle2,
      };
    case "declined":
      return {
        shell: "border-border bg-transparent",
        badge: "border-border bg-muted/60 text-muted-foreground",
        label: "未连接",
        Icon: MinusCircle,
      };
    case "expired":
    default:
      return {
        shell: "border-border bg-transparent",
        badge: "border-border bg-muted/60 text-muted-foreground",
        label: "授权已过期",
        Icon: CircleDashed,
      };
  }
}

/**
 * Connection authorization — "Connect your Gmail to continue" (PAP-17796
 * Surface F, corrected in PAP-17859).
 *
 * This is deliberately *not* the generic Approve / Revise… / Reject grammar it
 * used to fall through to. Authorization is not a review: there is nothing to
 * revise, "Reject" is the wrong word for declining to link your own account,
 * and only one person in the company can answer at all. So the card composes
 * one title, one body, and exactly the affordances the reader legitimately has:
 *
 * - the addressed person gets the single primary **Connect <Provider>** target
 *   plus a plain **Not now**;
 * - anybody else gets **Waiting for <Person>** and no action at all — a
 *   policy-forbidden action is omitted, never rendered disabled, and the card
 *   must not imply a teammate can consent on their behalf;
 * - once resolved it states the outcome, who resolved it, and when.
 *
 * The primary action is a link to the server-minted authorization URL, not an
 * accept call: the OAuth callback is what resolves this interaction, so the
 * card never claims success the provider has not granted.
 */
function RequestConnectionAuthorizationCard({
  footerSlot,
  interaction,
  state,
  compact = false,
  isAddressee,
  providerName,
  addresseeLabel,
  requestingAgentLabel,
  resolvedByLabel,
  resolvedByAgent,
  onRejectInteraction,
}: {
  footerSlot?: ReactNode;
  interaction: RequestConfirmationInteraction;
  state: ConnectionAuthorizationCardState;
  compact?: boolean;
  /** Is the signed-in reader the person the server addressed? */
  isAddressee: boolean;
  providerName: string;
  addresseeLabel: string;
  requestingAgentLabel: string | null;
  resolvedByLabel: string | null;
  resolvedByAgent: boolean;
  onRejectInteraction?: (
    interaction: RequestConfirmationInteraction,
    reason?: string,
  ) => Promise<void> | void;
}) {
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();
  const href = connectionAuthorizationHref(interaction);
  const declineReason = getAdministrativeReason(interaction);

  useEffect(() => {
    setActionError(null);
    setWorking(false);
  }, [interaction.id, interaction.status]);

  async function handleNotNow() {
    if (!onRejectInteraction) return;
    setWorking(true);
    setActionError(null);
    try {
      await onRejectInteraction(interaction);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  // One body, composed here rather than split between the header summary and a
  // payload prompt that repeats the title.
  //
  // The server's summary is written in the second person ("needs *your* Gmail
  // identity for work running as *you*") because the server addressed one
  // person. Shown to a teammate it names the wrong account, so a reader who is
  // not the addressee gets the same fact stated about them. Caught by rendering
  // the card, not by reading it.
  const agentLabel = requestingAgentLabel ?? "某个 Agent";
  const lead = isAddressee
    ? interaction.summary?.trim()
      || `${agentLabel} 需要你的 ${providerName} 身份来执行以你身份运行的工作。`
    : `${agentLabel} ${state === "connected" ? "使用了" : "需要"} ${addresseeLabel} 的 ${providerName} 身份来执行以其身份运行的工作。`;
  // Only the actionable state needs the consent boundary spelled out; the other
  // states carry it in their own status line.
  const consentSentence = state === "actionable" ? "只有你能完成此步骤。" : null;

  if (compact && state === "actionable") {
    // Paper "Connect a service": only the addressed person ever sees this state.
    const connectionName = interaction.payload.connectionAuthorization?.connectionName;
    return (
      <div className="space-y-4">
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground" data-testid="connection-authorization-body">{lead}</p>
          <DecisionPanel>
            <NeedsYouPanelRow icon={<Lock />} title={connectionName && connectionName !== providerName ? <>{providerName} · <span className={ANALYTICS_MASK_CLASS}>{connectionName}</span></> : providerName} meta="未连接" />
            <NeedsYouPanelNote>{consentSentence}</NeedsYouPanelNote>
          </DecisionPanel>
        </div>
        {href ? (
          <DecisionCardFooter leading={footerSlot}>
            <div data-testid="connection-authorization-actions" className="flex flex-wrap items-center justify-end gap-1.5">
              <Button size="sm" variant="ghost" disabled={!onRejectInteraction || working} onClick={() => void handleNotNow()}>
                {working ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />保存中…</> : "暂不"}
              </Button>
              <Button asChild size="sm">
                <a href={href} target="_blank" rel="noreferrer">连接 {providerName}<ArrowUpRight className="h-3.5 w-3.5" /></a>
              </Button>
            </div>
          </DecisionCardFooter>
        ) : (
          <ConnectionAuthorizationStatusLine
            Icon={TriangleAlert}
            testId="connection-authorization-no-target"
            headline="此授权链接不可用"
            detail={`请让 ${requestingAgentLabel ?? "Agent"} 重新发送一个 ${providerName} 授权链接。`}
          />
        )}
        <InteractionActionError message={actionError} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p
        className="max-w-3xl text-sm leading-6 text-muted-foreground"
        data-testid="connection-authorization-body"
      >
        {consentSentence ? `${lead} ${consentSentence}` : lead}
      </p>

      {state === "actionable" ? (
        <div className="space-y-3">
          {href ? (
            <DecisionCardFooter leading={footerSlot}>
              <div
                data-testid="connection-authorization-actions"
                className="grid grid-cols-1 items-stretch gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end"
              >
                <Button asChild size="sm" variant="cta" className="w-full sm:w-auto">
                  <a href={href} target="_blank" rel="noreferrer">
                    连接 {providerName}
                    <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" />
                  </a>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full sm:w-auto"
                  disabled={!onRejectInteraction || working}
                  onClick={() => void handleNotNow()}
                >
                  {working ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      保存中…
                    </>
                  ) : (
                    "暂不"
                  )}
                </Button>
              </div>
            </DecisionCardFooter>
          ) : (
            // A pending card with no usable target is a server-side gap, not an
            // invitation to reuse an old URL.
            <ConnectionAuthorizationStatusLine
              Icon={TriangleAlert}
              testId="connection-authorization-no-target"
              headline="此授权链接不可用"
              detail={`请让 ${requestingAgentLabel ?? "Agent"} 重新发送一个 ${providerName} 授权链接。`}
            />
          )}
          <InteractionActionError message={actionError} />
        </div>
      ) : state === "waiting" ? (
        <ConnectionAuthorizationStatusLine
          Icon={Clock}
          testId="connection-authorization-waiting"
          headline={`正在等待 ${addresseeLabel}`}
          detail={`只有 ${addresseeLabel} 可以连接自己的 ${providerName} 账号。`}
        />
      ) : state === "connected" ? (
        <ConnectionAuthorizationStatusLine
          Icon={CheckCircle2}
          testId="connection-authorization-connected"
          headline={`${providerName} 已连接`}
          detail={
            <>
              连接者：
              <span className="font-medium text-foreground">
                {/* formatAssigneeUserLabel renders the current user as "我". */}
                {(resolvedByLabel ?? addresseeLabel) === "我" ? "你" : resolvedByLabel ?? addresseeLabel}
              </span>
              {resolvedByAgent ? <ResolvedByAgentChip /> : null}
              {interaction.resolvedAt ? ` · ${formatDateTime(interaction.resolvedAt)}` : ""}
            </>
          }
        />
      ) : (
        // Declined or expired. No Connect action: the authorization target this
        // card carried is spent, and the agent asks again with a fresh one
        // rather than the board replaying a dead URL.
        <ConnectionAuthorizationStatusLine
          Icon={state === "declined" ? MinusCircle : CircleDashed}
          testId={state === "declined" ? "connection-authorization-declined" : "connection-authorization-expired"}
          headline={state === "declined" ? `${providerName} 未连接` : "此授权请求已过期"}
          detail={
            declineReason
              ?? `${requestingAgentLabel ?? "Agent"} 可以重新发送一个新的 ${providerName} 授权链接。`
          }
        />
      )}
    </div>
  );
}

function ConnectionAuthorizationStatusLine({
  Icon,
  testId,
  headline,
  detail,
}: {
  Icon: typeof CheckCircle2;
  testId: string;
  headline: string;
  detail: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="flex items-start gap-2 rounded-sm border border-border/70 bg-muted/30 p-3"
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 space-y-0.5 text-sm">
        <div className="font-medium text-foreground">{headline}</div>
        <div className="leading-6 text-muted-foreground">{detail}</div>
      </div>
    </div>
  );
}

function RequestConfirmationCard({
  footerSlot,
  interaction,
  compact = false,
  isPlan = false,
  primaryActionOnRight = false,
  onAcceptInteraction,
  onRejectInteraction,
  onUploadImage,
  externalReferences,
  shareReviseDraft = false,
}: {
  footerSlot?: ReactNode;
  interaction: RequestConfirmationInteraction;
  compact?: boolean;
  isPlan?: boolean;
  primaryActionOnRight?: boolean;
  /** Another view renders this same decision (PAP-773): share the Revise…
   * draft and the in-flight action with it. */
  shareReviseDraft?: boolean;
  onAcceptInteraction?: (
    interaction: RequestConfirmationInteraction,
  ) => Promise<void> | void;
  onRejectInteraction?: (
    interaction: RequestConfirmationInteraction,
    reason?: string,
  ) => Promise<void> | void;
  onUploadImage?: (file: File) => Promise<string>;
  externalReferences?: MarkdownExternalReferenceMap;
}) {
  const [localWorking, setWorking] = useState<"accept" | "reject" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();
  const target = interaction.payload.target;
  // Keyed by the plan revision under review: a newer revision starts clean.
  const draftKey = shareReviseDraft
    ? reviseDraftKey(interaction.id, target?.type === "issue_document" ? target.revisionId : null)
    : null;
  const [sharedDraft] = useReviseDraft(draftKey);
  // Either view sending disables both, so one decision can't be sent twice.
  const working = localWorking ?? sharedDraft.working;
  const [shots, setShots] = useState<{ name: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Screenshots ride along in the revise note as markdown image refs so the
  // board can attach images when sending a plan back — no schema change needed.
  const allowScreenshots = isPlan && Boolean(onUploadImage);
  const rejectRequiresReason = interaction.payload.rejectRequiresReason === true;
  const allowRevise = interaction.payload.allowDeclineReason !== false;
  const reasonPlaceholder =
    interaction.payload.declineReasonPlaceholder
    ?? (interaction.payload.acceptLabel === "Approve plan"
      ? "可选：你希望修改哪些内容？"
      : "可选：告诉 Agent 你希望修改什么。");

  useEffect(() => {
    setActionError(null);
    setShots([]);
    setUploadError(null);
    if (interaction.status !== "pending") {
      setWorking(null);
    }
  }, [interaction.id, interaction.result?.reason, interaction.status]);

  useEffect(() => {
    if (draftKey && interaction.status !== "pending") clearReviseDraft(draftKey);
  }, [draftKey, interaction.status]);

  async function handleAddScreenshots(files: FileList | null) {
    if (!onUploadImage || !files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      const uploaded: { name: string; url: string }[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/")) continue;
        const url = await onUploadImage(file);
        uploaded.push({ name: file.name || "screenshot", url });
      }
      if (uploaded.length > 0) setShots((current) => [...current, ...uploaded]);
    } catch {
      setUploadError("无法上传该图片，请重试。");
    } finally {
      setUploading(false);
    }
  }

  function composeReason(text: string) {
    const trimmed = text.trim();
    if (shots.length === 0) return trimmed || undefined;
    const images = shots.map((s) => `![${s.name}](${s.url})`).join("\n");
    return [trimmed, images].filter(Boolean).join("\n\n");
  }

  async function handleAccept() {
    if (!onAcceptInteraction || working) return;
    if (draftKey && !claimReviseDraftWork(draftKey, "accept")) return;
    setWorking("accept");
    setActionError(null);
    try {
      await onAcceptInteraction(interaction);
      if (draftKey) clearReviseDraft(draftKey);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
      if (draftKey) releaseReviseDraftWork(draftKey);
    }
  }

  async function handleReject(reason: string | undefined) {
    if (!onRejectInteraction || working) return;
    if (draftKey && !claimReviseDraftWork(draftKey, "reject")) return;
    setWorking("reject");
    setActionError(null);
    try {
      await onRejectInteraction(interaction, reason);
      if (draftKey) clearReviseDraft(draftKey);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
      if (draftKey) releaseReviseDraftWork(draftKey);
    }
  }

  // Paper "Review a plan" / "Review a deliverable" / "Confirm or decline":
  // the panel carries the artifact and the details, the footer the verbs.
  const artifactRow = useContext(CompactArtifactRowContext);
  const deliverable = !isPlan && (target?.type === "issue_attachment" || target?.type === "issue_document");
  const compactActions = isPlan
    ? { approveLabel: interaction.payload.acceptLabel ?? "批准计划", rejectLabel: CONFIRMATION_REJECT_LABEL, reviseLabel: CONFIRMATION_REVISE_LABEL, allowRevise, showReject: true, sendLabel: "发送修改" }
    : deliverable
      ? { approveLabel: interaction.payload.acceptLabel ?? CONFIRMATION_APPROVE_LABEL, rejectLabel: interaction.payload.rejectLabel ?? CONFIRMATION_REJECT_LABEL, reviseLabel: "要求修改", allowRevise, showReject: !allowRevise, sendLabel: "要求修改" }
      : { approveLabel: interaction.payload.acceptLabel ?? "确认", rejectLabel: interaction.payload.rejectLabel ?? "拒绝", reviseLabel: `${interaction.payload.rejectLabel ?? "拒绝"}…`, allowRevise: rejectRequiresReason, showReject: true, sendLabel: interaction.payload.rejectLabel ?? "拒绝" };
  const compactAsk = interaction.title?.trim() || interaction.payload.prompt;
  const targetHref = target && isDisplayableRequestConfirmationTarget(target) ? requestConfirmationTargetHref({ interaction, target }) : null;
  const targetMeta = target?.type === "issue_attachment" ? "附件"
    : target?.type === "issue_document" ? [isPlan ? "计划" : "文档", target.revisionNumber ? `v${target.revisionNumber}` : null].filter(Boolean).join(" · ")
    : null;

  return (
    <div className="space-y-4">
      {interaction.status === "pending" && compact ? (
        <div className="space-y-3">
          {/* The card header no longer names the request, so its title is the
              ask and the prompt the one line under it. */}
          <CompactDecisionAsk><PromptText>{compactAsk}</PromptText></CompactDecisionAsk>
          <CompactDecisionNote note={compactAsk !== interaction.payload.prompt
            ? interaction.payload.prompt
            : compactDecisionNote(interaction, [interaction.payload.prompt, interaction.payload.detailsMarkdown])} />
          <DecisionPanel>
            {!artifactRow && target && isDisplayableRequestConfirmationTarget(target) ? (
              <NeedsYouPanelRow icon={<FileText />} title={requestConfirmationTargetLabel(target)} meta={targetMeta} href={targetHref ?? undefined} />
            ) : null}
            {interaction.payload.detailsMarkdown ? (
              <DecisionPanelMarkdown markdown={interaction.payload.detailsMarkdown} lead={!isPlan && !deliverable} externalReferences={externalReferences} />
            ) : null}
          </DecisionPanel>
        </div>
      ) : interaction.status === "pending" ? (
        <div className="space-y-3 rounded-sm border border-border/70 bg-background/75 p-4">
          <div className="text-sm leading-6 text-foreground">
            <PromptText>{interaction.payload.prompt}</PromptText>
          </div>
          {interaction.payload.detailsMarkdown ? (
            <div className="border-t border-border/60 pt-3 text-sm">
              <MarkdownBody externalReferences={externalReferences}>{interaction.payload.detailsMarkdown}</MarkdownBody>
            </div>
          ) : null}
          <RequestConfirmationTargetChip
            interaction={interaction}
            target={interaction.payload.target}
          />
        </div>
      ) : null}

      {interaction.status === "pending" ? (
        <ConfirmationActionRow
          footerSlot={footerSlot}
          resetKey={`${interaction.id}:${interaction.status}`}
          approveLabel={compact ? compactActions.approveLabel : interaction.payload.acceptLabel ?? CONFIRMATION_APPROVE_LABEL}
          rejectLabel={compact ? compactActions.rejectLabel : CONFIRMATION_REJECT_LABEL}
          approveVariant={isPlan ? "cta" : "default"}
          primaryActionOnRight={primaryActionOnRight}
          compact={compact}
          {...(compact ? { reviseLabel: compactActions.reviseLabel, showReject: compactActions.showReject, sendLabel: compactActions.sendLabel } : {})}
          allowRevise={compact ? compactActions.allowRevise : allowRevise}
          rejectRequiresReason={rejectRequiresReason}
          reasonPlaceholder={reasonPlaceholder}
          working={working}
          actionError={actionError}
          preparingApproval={isInteractionPreparingApproval(interaction)}
          canApprove={Boolean(onAcceptInteraction)}
          canReject={Boolean(onRejectInteraction)}
          onApprove={() => void handleAccept()}
          onReject={(reason) => void handleReject(reason)}
          composeReason={composeReason}
          draftKey={draftKey}
          extraReasonSatisfied={shots.length > 0}
          revisePanelChildren={
            allowScreenshots ? (
              <div className="space-y-2">
                {shots.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {shots.map((shot, index) => (
                      <div
                        key={`${shot.url}-${index}`}
                        className="group relative h-16 w-16 overflow-hidden rounded-sm border border-border/70"
                      >
                        <img
                          src={shot.url}
                          alt={shot.name}
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          aria-label={`移除 ${shot.name}`}
                          className="absolute right-0.5 top-0.5 rounded-full bg-background/90 p-0.5 text-foreground opacity-0 transition-opacity group-hover:opacity-100"
                          onClick={() =>
                            setShots((current) => current.filter((_, i) => i !== index))
                          }
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    void handleAddScreenshots(event.target.value ? event.target.files : null);
                    event.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={working !== null || uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      上传中…
                    </>
                  ) : (
                    <>
                      <ImagePlus className="mr-2 h-3.5 w-3.5" />
                      附加截图
                    </>
                  )}
                </Button>
                {uploadError ? (
                  <p className="text-xs text-destructive">{uploadError}</p>
                ) : null}
              </div>
            ) : null
          }
        />
      ) : (
        <RequestConfirmationResolution interaction={interaction} />
      )}
    </div>
  );
}

const CHECKBOX_SUMMARY_LABEL_LIMIT = 8;

function RequestCheckboxConfirmationResolution({
  interaction,
}: {
  interaction: RequestCheckboxConfirmationInteraction;
}) {
  const target = interaction.payload.target ?? null;
  const [expanded, setExpanded] = useState(false);

  if (interaction.status === "accepted") {
    const totalOptions = interaction.payload.options.length;
    const selectedLabels = getCheckboxConfirmationSelectedLabels({
      payload: interaction.payload,
      result: interaction.result,
    });
    const selectedCount = interaction.result?.selectedOptionIds?.length ?? selectedLabels.length;
    const visibleLabels = expanded
      ? selectedLabels
      : selectedLabels.slice(0, CHECKBOX_SUMMARY_LABEL_LIMIT);
    const hiddenCount = selectedLabels.length - CHECKBOX_SUMMARY_LABEL_LIMIT;
    const hasHiddenLabels = hiddenCount > 0;
    const chipClassName =
      "inline-flex items-center rounded-sm border border-border/60 bg-transparent px-2 py-0.5 text-(length:--text-nano) font-medium uppercase tracking-(--tracking-eyebrow) text-muted-foreground";

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm leading-6 text-foreground">
          <span className="font-medium">
            {selectedCount === 0
              ? "已确认，未选择任何选项"
              : `已确认 ${selectedCount} / ${totalOptions} 个选项`}
          </span>
          <RequestConfirmationTargetChip interaction={interaction} target={target} />
        </div>
        {visibleLabels.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {visibleLabels.map((label, index) => (
              <TaskField key={`${label}-${index}`} label="已选" value={label} />
            ))}
            {hasHiddenLabels ? (
              <button
                type="button"
                onClick={() => setExpanded((current) => !current)}
                className={cn(
                  chipClassName,
                  "cursor-pointer transition-colors hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                )}
                aria-expanded={expanded}
              >
                {expanded ? "收起" : `还有 ${hiddenCount} 项`}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  if (interaction.status === "rejected") {
    return <RequestConfirmationResolution interaction={interaction as unknown as RequestConfirmationInteraction} />;
  }

  if (interaction.status === "expired") {
    return <RequestConfirmationResolution interaction={interaction as unknown as RequestConfirmationInteraction} />;
  }

  if (interaction.status === "failed") {
    return (
      <p className="text-sm leading-6 text-muted-foreground">
        无法处理此请求。请重试或重新发起请求。
      </p>
    );
  }

  return null;
}

function CheckboxOptionRow({
  id,
  label,
  description,
  checked,
  disabled,
  onToggle,
}: {
  id: string;
  label: string;
  description?: string | null;
  checked: boolean;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-start gap-2.5 border-b border-border/60 px-3 py-2 last:border-b-0 transition-colors",
        checked ? "bg-sky-500/10" : "hover:bg-sky-500/5",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onToggle(value === true)}
        aria-label={label}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium leading-5 text-foreground">{label}</div>
        {description ? (
          <p className="mt-0.5 text-sm leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
    </label>
  );
}

function RequestCheckboxConfirmationCard({
  footerSlot,
  interaction,
  compact = false,
  primaryActionOnRight = false,
  onAcceptInteraction,
  onRejectInteraction,
  externalReferences,
}: {
  footerSlot?: ReactNode;
  interaction: RequestCheckboxConfirmationInteraction;
  compact?: boolean;
  primaryActionOnRight?: boolean;
  onAcceptInteraction?: (
    interaction: RequestCheckboxConfirmationInteraction,
    selectedClientKeys: undefined,
    selectedOptionIds: string[],
  ) => Promise<void> | void;
  onRejectInteraction?: (
    interaction: RequestCheckboxConfirmationInteraction,
    reason?: string,
  ) => Promise<void> | void;
  externalReferences?: MarkdownExternalReferenceMap;
}) {
  const options = interaction.payload.options;
  const optionIds = useMemo(() => options.map((option) => option.id), [options]);
  const validOptionIds = useMemo(() => new Set(optionIds), [optionIds]);
  const minSelected = interaction.payload.minSelected ?? 0;
  const maxSelected = interaction.payload.maxSelected ?? null;

  const defaultSelected = useMemo(
    () =>
      new Set(
        (interaction.payload.defaultSelectedOptionIds ?? []).filter((id) => validOptionIds.has(id)),
      ),
    [interaction.payload.defaultSelectedOptionIds, validOptionIds],
  );

  const [selectedOptionIds, setSelectedOptionIds] = useState<Set<string>>(() => new Set(defaultSelected));
  const [working, setWorking] = useState<"accept" | "reject" | null>(null);
  const [acceptAttempted, setAcceptAttempted] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();

  const optionSeed = useMemo(() => optionIds.join("\n"), [optionIds]);

  useEffect(() => {
    setSelectedOptionIds(new Set(defaultSelected));
    setAcceptAttempted(false);
    setActionError(null);
    if (interaction.status !== "pending") {
      setWorking(null);
    }
  }, [interaction.id, interaction.status, interaction.result?.reason, defaultSelected, optionSeed]);

  const rejectRequiresReason = interaction.payload.rejectRequiresReason === true;
  const allowRevise = interaction.payload.allowDeclineReason !== false;
  const reasonPlaceholder =
    interaction.payload.declineReasonPlaceholder ?? "可选：告诉 Agent 你希望修改什么。";

  const selectedCount = selectedOptionIds.size;
  const totalOptions = options.length;
  const atMax = maxSelected != null && selectedCount >= maxSelected;
  const belowMin = selectedCount < minSelected;
  const aboveMax = maxSelected != null && selectedCount > maxSelected;
  const selectionValid = !belowMin && !aboveMax;

  const validationMessage = belowMin
    ? minSelected === 1
      ? "至少选择 1 个选项。"
      : `至少选择 ${minSelected} 个选项。`
    : aboveMax && maxSelected != null
      ? maxSelected === 1
        ? "最多选择 1 个选项。"
        : `最多选择 ${maxSelected} 个选项。`
      : null;

  function toggleOption(optionId: string, checked: boolean) {
    setSelectedOptionIds((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(optionId);
      } else {
        next.delete(optionId);
      }
      return next;
    });
  }

  function handleSelectAll() {
    const capped = maxSelected != null ? optionIds.slice(0, maxSelected) : optionIds;
    setSelectedOptionIds(new Set(capped));
  }

  function handleClearSelection() {
    setSelectedOptionIds(new Set());
  }

  async function handleAccept() {
    setAcceptAttempted(true);
    if (!onAcceptInteraction || !selectionValid) return;
    setWorking("accept");
    setActionError(null);
    try {
      await onAcceptInteraction(interaction, undefined, [...selectedOptionIds]);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
    }
  }

  async function handleReject(reason: string | undefined) {
    if (!onRejectInteraction) return;
    setWorking("reject");
    setActionError(null);
    try {
      await onRejectInteraction(interaction, reason);
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
    } finally {
      setWorking(null);
    }
  }

  if (interaction.status !== "pending") {
    return (
      <div className="space-y-4">
        <RequestCheckboxConfirmationResolution interaction={interaction} />
      </div>
    );
  }

  const selectionSummary = totalOptions > 0 && selectedCount === totalOptions
    ? `已选择全部 ${totalOptions} 个选项`
    : `已选择 ${selectedCount} / ${totalOptions} 个选项`;
  const boundsHint = maxSelected != null
    ? `请选择 ${minSelected === maxSelected ? `${maxSelected} 个` : `${minSelected}-${maxSelected} 个`}。`
    : minSelected > 0
      ? `至少选择 ${minSelected} 个。`
      : null;

  if (compact) {
    return (
      <div className="space-y-4">
        <DecisionPanel>
          {/* Without a title the prompt is the card's ask. */}
          {interaction.payload.prompt === (interaction.title ?? interaction.payload.prompt) ? null : (
            <div className="text-(length:--text-compact) leading-5 text-foreground"><PromptText>{interaction.payload.prompt}</PromptText></div>
          )}
          {interaction.payload.detailsMarkdown ? (
            <DecisionPanelMarkdown markdown={interaction.payload.detailsMarkdown} lead={false} externalReferences={externalReferences} />
          ) : null}
          <div role="group" aria-label="可选选项" className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {options.map((option) => {
              const checked = selectedOptionIds.has(option.id);
              const disabled = working !== null || (!checked && atMax);
              return (
                <label key={option.id} htmlFor={`${interaction.id}-${option.id}`} className={cn("flex cursor-pointer items-start gap-2.5", disabled && "cursor-not-allowed opacity-60")}>
                  <Checkbox
                    id={`${interaction.id}-${option.id}`}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={(value) => toggleOption(option.id, value === true)}
                    aria-label={option.label}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-(length:--text-compact) font-medium leading-5 text-foreground">{option.label}</span>
                    {option.description ? <span className="text-xs leading-4.5 text-muted-foreground">{option.description}</span> : null}
                  </span>
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs leading-4.5 text-muted-foreground">
            <span>{selectionSummary}{boundsHint ? ` · ${boundsHint}` : ""}</span>
            <button type="button" className="rounded-sm underline-offset-4 hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
              disabled={working !== null || selectedCount === totalOptions || (maxSelected != null && selectedCount >= maxSelected)} onClick={handleSelectAll}>
              全选
            </button>
            <button type="button" className="rounded-sm underline-offset-4 hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
              disabled={working !== null || selectedCount === 0} onClick={handleClearSelection}>
              清空选择
            </button>
          </div>
          {acceptAttempted && validationMessage ? (
            <span className="text-xs text-destructive">{validationMessage}</span>
          ) : null}
        </DecisionPanel>
        <ConfirmationActionRow
          footerSlot={footerSlot}
          resetKey={`${interaction.id}:${interaction.status}`}
          approveLabel={interaction.payload.acceptLabel ?? "确认"}
          rejectLabel={interaction.payload.rejectLabel ?? "拒绝"}
          reviseLabel={`${interaction.payload.rejectLabel ?? "拒绝"}…`}
          sendLabel={interaction.payload.rejectLabel ?? "拒绝"}
          compact
          allowRevise={rejectRequiresReason}
          rejectRequiresReason={rejectRequiresReason}
          reasonPlaceholder={reasonPlaceholder}
          working={working}
          actionError={actionError}
          preparingApproval={isInteractionPreparingApproval(interaction)}
          canApprove={Boolean(onAcceptInteraction)}
          canReject={Boolean(onRejectInteraction)}
          onApprove={() => void handleAccept()}
          onReject={(reason) => void handleReject(reason)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-sm border border-border/70 bg-background/75 p-4">
        {/* Show each piece of state once: a connection-authorization prompt is
            the same sentence as the card title, so repeating it here is noise. */}
        {interaction.payload.prompt === interaction.title ? null : (
          <MarkdownBody className="text-sm leading-6 text-foreground" externalReferences={externalReferences} mediaMode="reference">
            {interaction.payload.prompt}
          </MarkdownBody>
        )}
        {interaction.payload.detailsMarkdown ? (
          <div className="border-t border-border/60 pt-3 text-sm">
            <MarkdownBody externalReferences={externalReferences}>{interaction.payload.detailsMarkdown}</MarkdownBody>
          </div>
        ) : null}
        <RequestConfirmationTargetChip
          interaction={interaction}
          target={interaction.payload.target}
        />
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{selectionSummary}</span>
            {boundsHint ? <span>{boundsHint}</span> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={working !== null || selectedCount === totalOptions || (maxSelected != null && selectedCount >= maxSelected)}
              onClick={handleSelectAll}
            >
              全选
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={working !== null || selectedCount === 0}
              onClick={handleClearSelection}
            >
              清空选择
            </Button>
          </div>
        </div>

        <div
          role="group"
          aria-label="可选选项"
          className="max-h-80 overflow-y-auto rounded-sm border border-border/70"
        >
          {options.map((option) => {
            const checked = selectedOptionIds.has(option.id);
            return (
              <CheckboxOptionRow
                key={option.id}
                id={`${interaction.id}-${option.id}`}
                label={option.label}
                description={option.description}
                checked={checked}
                disabled={working !== null || (!checked && atMax)}
                onToggle={(value) => toggleOption(option.id, value)}
              />
            );
          })}
        </div>

        {acceptAttempted && validationMessage ? (
          <p className="text-xs text-destructive">{validationMessage}</p>
        ) : null}

        <ConfirmationActionRow
          footerSlot={footerSlot}
          resetKey={`${interaction.id}:${interaction.status}`}
          approveLabel={interaction.payload.acceptLabel ?? CONFIRMATION_APPROVE_LABEL}
          rejectLabel={interaction.payload.rejectLabel ?? CONFIRMATION_REJECT_LABEL}
          primaryActionOnRight={primaryActionOnRight}
          allowRevise={allowRevise}
          rejectRequiresReason={rejectRequiresReason}
          reasonPlaceholder={reasonPlaceholder}
          working={working}
          actionError={actionError}
          preparingApproval={isInteractionPreparingApproval(interaction)}
          canApprove={Boolean(onAcceptInteraction)}
          canReject={Boolean(onRejectInteraction)}
          onApprove={() => void handleAccept()}
          onReject={(reason) => void handleReject(reason)}
        />
      </div>
    </div>
  );
}

// --- Per-item verdicts (C3) ---------------------------------------------

const VERDICT_LABEL: Record<RequestItemVerdictValue, string> = {
  approve: "批准",
  reject: "拒绝",
  defer: "搁置",
};

/** Present-tense past-participle label for a resolved verdict chip. */
const VERDICT_RESOLVED_LABEL: Record<RequestItemVerdictValue, string> = {
  approve: "已批准",
  reject: "已拒绝",
  defer: "已搁置",
};

function verdictChipClasses(verdict: RequestItemVerdictValue) {
  switch (verdict) {
    case "approve":
      return "border-emerald-500/60 bg-emerald-500/10 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-100";
    case "reject":
      return "border-rose-500/60 bg-rose-500/10 text-rose-900 dark:bg-rose-500/15 dark:text-rose-100";
    default:
      return "border-border/70 bg-muted/40 text-muted-foreground";
  }
}

function VerdictConsequenceChip({ verdict }: { verdict: RequestItemVerdictValue }) {
  const Icon = verdict === "approve" ? CheckCircle2 : verdict === "reject" ? XCircle : MinusCircle;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow)",
        verdictChipClasses(verdict),
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {VERDICT_RESOLVED_LABEL[verdict]}
    </span>
  );
}

function ItemVerdictDeepLink({ item, interaction }: { item: RequestItemVerdictsItem; interaction: RequestItemVerdictsInteraction }) {
  const href = itemVerdictHref(item, interaction);
  if (!href) return null;
  const isInternal = !href.startsWith("/api/") && (href.startsWith("/") || href.startsWith("#"));
  const className =
    "inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1";
  const label = (
    <>
      打开
      {isInternal ? <ArrowUpRight className="h-3 w-3" aria-hidden /> : <ExternalLink className="h-3 w-3" aria-hidden />}
    </>
  );
  if (isInternal) {
    return (
      <Link to={href} className={className}>
        {label}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {label}
    </a>
  );
}

function ItemVerdictSegmentedControl({
  itemId,
  verdicts,
  value,
  disabled,
  compact = false,
  onSelect,
}: {
  compact?: boolean;
  itemId: string;
  verdicts: RequestItemVerdictValue[];
  value: RequestItemVerdictValue | null;
  disabled: boolean;
  onSelect: (verdict: RequestItemVerdictValue) => void;
}) {
  return (
    <div
      role="group"
      aria-label="选择裁决"
      className="flex shrink-0 flex-wrap items-center gap-2"
    >
      {verdicts.map((verdict) => {
        const active = value === verdict;
        // A Needs You card keeps one filled button, its primary (PAP-775).
        const variant = compact
          ? (active ? "secondary" : "ghost")
          : verdict === "reject"
          ? (active ? "destructive" : "outline")
          : verdict === "approve"
            ? (active ? "default" : "outline")
            : (active ? "secondary" : "outline");
        const Icon = verdict === "approve" ? Check : verdict === "reject" ? X : MinusCircle;
        return (
          <Button
            key={verdict}
            type="button"
            size="sm"
            variant={variant}
            disabled={disabled}
            aria-pressed={active}
            aria-label={`${VERDICT_LABEL[verdict]}此项`}
            className={compact ? undefined : "min-h-11 min-w-24"}
            onClick={() => onSelect(verdict)}
            data-verdict={verdict}
            data-item-id={itemId}
            data-active={active}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {VERDICT_LABEL[verdict]}
          </Button>
        );
      })}
    </div>
  );
}

interface VerdictDraft {
  verdict: RequestItemVerdictValue;
  reason: string;
}

function RequestItemVerdictsCard({
  footerSlot,
  interaction,
  compact = false,
  onSubmitInteractionVerdicts,
  externalReferences,
}: {
  footerSlot?: ReactNode;
  compact?: boolean;
  interaction: RequestItemVerdictsInteraction;
  onSubmitInteractionVerdicts?: (
    interaction: RequestItemVerdictsInteraction,
    verdicts: { id: string; verdict: RequestItemVerdictValue; reason?: string }[],
  ) => Promise<void> | void;
  externalReferences?: MarkdownExternalReferenceMap;
}) {
  const payload = interaction.payload;
  const items = payload.items;
  const enabledVerdicts = useMemo<RequestItemVerdictValue[]>(
    () => payload.verdicts ?? ["approve", "reject"],
    [payload.verdicts],
  );
  const requireReasonOn = useMemo(
    () => new Set<RequestItemVerdictValue>(payload.requireReasonOn ?? ["reject"]),
    [payload.requireReasonOn],
  );
  const allowBulkApprove = payload.allowBulkApprove !== false && enabledVerdicts.includes("approve");
  const reasonLabel = payload.reasonLabel ?? "原因";

  const resolvedById = useMemo(
    () => new Map<string, RequestItemVerdictsResultItem>((interaction.result?.items ?? []).map((item) => [item.id, item])),
    [interaction.result],
  );

  const [drafts, setDrafts] = useState<Map<string, VerdictDraft>>(new Map());
  const [applyingItemIds, setApplyingItemIds] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolutionErrorMessage = useResolutionErrorMessage();

  // When the server merges newly-resolved items, drop their local drafts and
  // clear the applying/working state so the terminal chips take over (S3 → S4).
  useEffect(() => {
    setDrafts((current) => {
      let changed = false;
      const next = new Map(current);
      for (const id of [...next.keys()]) {
        if (resolvedById.has(id)) {
          next.delete(id);
          changed = true;
        }
      }
      return changed ? next : current;
    });
    setApplyingItemIds(new Set());
    setWorking(false);
    setActionError(null);
  }, [resolvedById]);

  const progress = getItemVerdictProgress({ payload, result: interaction.result });
  const isTerminal = interaction.status !== "pending";
  const isExpired = interaction.status === "expired";
  const isComplete = interaction.status === "answered" || progress.decided === progress.total;

  const draftEntries = [...drafts.entries()];
  const draftCount = draftEntries.length;
  const invalidDraftIds = new Set(
    draftEntries
      .filter(([, draft]) => requireReasonOn.has(draft.verdict) && draft.reason.trim().length === 0)
      .map(([id]) => id),
  );
  // Apply is enabled as soon as there is ≥1 draft (spec §1). If a required
  // reject reason is missing, clicking Apply reveals the inline error instead
  // of silently submitting — the reason gates the actual submit (spec AC).
  const hasDrafts = draftCount > 0 && !working && Boolean(onSubmitInteractionVerdicts);
  const canApply = hasDrafts && invalidDraftIds.size === 0;

  function toggleDraft(itemId: string, verdict: RequestItemVerdictValue) {
    setDrafts((current) => {
      const next = new Map(current);
      const existing = next.get(itemId);
      if (existing?.verdict === verdict) {
        next.delete(itemId); // per-item undo
      } else {
        next.set(itemId, { verdict, reason: existing?.reason ?? "" });
      }
      return next;
    });
  }

  function setDraftReason(itemId: string, reason: string) {
    setDrafts((current) => {
      const existing = current.get(itemId);
      if (!existing) return current;
      const next = new Map(current);
      next.set(itemId, { ...existing, reason });
      return next;
    });
  }

  function handleApproveAll() {
    if (!allowBulkApprove) return;
    setDrafts((current) => {
      const next = new Map(current);
      for (const id of progress.pendingItemIds) {
        const existing = next.get(id);
        next.set(id, { verdict: "approve", reason: existing?.reason ?? "" });
      }
      return next;
    });
  }

  async function handleApply() {
    setAttempted(true);
    if (!onSubmitInteractionVerdicts || draftCount === 0 || invalidDraftIds.size > 0) return;
    const verdicts = draftEntries.map(([id, draft]) => ({
      id,
      verdict: draft.verdict,
      reason: draft.reason.trim() ? draft.reason.trim() : undefined,
    }));
    setWorking(true);
    setApplyingItemIds(new Set(verdicts.map((entry) => entry.id)));
    setActionError(null);
    try {
      await onSubmitInteractionVerdicts(interaction, verdicts);
      // Success: the parent refetch updates `interaction.result`, the effect
      // above clears drafts + applying state, and terminal chips render.
    } catch (error) {
      setActionError(resolutionErrorMessage(error));
      setApplyingItemIds(new Set());
      setWorking(false);
    }
  }

  const applyLabel = `应用 ${draftCount} 项裁决`;

  if (compact && !isTerminal) {
    return (
      <div className="space-y-4">
        <DecisionPanel>
          {payload.prompt === (interaction.title ?? payload.prompt) ? null : (
            <div className="text-(length:--text-compact) leading-5 text-foreground"><PromptText>{payload.prompt}</PromptText></div>
          )}
          {payload.detailsMarkdown ? (
            <DecisionPanelMarkdown markdown={payload.detailsMarkdown} lead={false} externalReferences={externalReferences} />
          ) : null}
          <ul className="flex flex-col gap-3" aria-label="待审核条目">
            {items.map((item) => {
              const resolved = resolvedById.get(item.id);
              const applying = applyingItemIds.has(item.id);
              const draft = drafts.get(item.id);
              return (
                <li key={item.id} className="flex flex-col gap-2" data-item-id={item.id}
                  data-item-state={resolved ? "resolved" : applying ? "applying" : draft ? "draft" : "pending"}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-(length:--text-compact) font-medium leading-5 text-foreground">{item.label}</span>
                        <ItemVerdictDeepLink item={item} interaction={interaction} />
                      </span>
                      {item.description ? <span className="text-xs leading-4.5 text-muted-foreground">{item.description}</span> : null}
                    </span>
                    {resolved ? <VerdictConsequenceChip verdict={resolved.verdict} />
                      : applying ? <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden />应用中…</span>
                      : <ItemVerdictSegmentedControl compact itemId={item.id} verdicts={enabledVerdicts} value={draft?.verdict ?? null} disabled={working} onSelect={(verdict) => toggleDraft(item.id, verdict)} />}
                  </div>
                  {!resolved && !applying && draft && requireReasonOn.has(draft.verdict) ? (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor={`${interaction.id}-${item.id}-reason`} className="text-xs font-medium text-foreground">{reasonLabel}</label>
                      <Textarea
                        id={`${interaction.id}-${item.id}-reason`}
                        value={draft.reason}
                        onChange={(event) => setDraftReason(item.id, event.target.value)}
                        placeholder="给 Agent 一个原因，使其能据此处理此项。"
                        aria-invalid={attempted && invalidDraftIds.has(item.id)}
                        className={cn("min-h-16 bg-card text-sm", attempted && invalidDraftIds.has(item.id) && "border-rose-500 focus-visible:ring-rose-500/25")}
                      />
                      {attempted && invalidDraftIds.has(item.id) ? (
                        <span className="text-xs text-destructive">需要填写原因才能{VERDICT_LABEL[draft.verdict]}此项。</span>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <NeedsYouPanelNote>
            已裁决 {progress.decided} / {progress.total}{draftCount > 0 ? ` · ${draftCount} 项待提交` : ""}
          </NeedsYouPanelNote>
        </DecisionPanel>
        {progress.pendingItemIds.length > 0 ? (
          <DecisionCardFooter leading={footerSlot}>
            {allowBulkApprove ? (
              <Button type="button" size="sm" variant="outline" disabled={working || progress.pendingItemIds.length === 0} onClick={handleApproveAll}>
                全部批准
              </Button>
            ) : null}
            <Button type="button" size="sm" aria-disabled={!canApply} disabled={!hasDrafts} onClick={() => void handleApply()}>
              {working ? <><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />提交中…</> : "提交裁决"}
            </Button>
          </DecisionCardFooter>
        ) : null}
        <InteractionActionError message={actionError} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Prompt + details (S1) */}
      <div className="space-y-3 rounded-sm border border-border/70 bg-background/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 text-sm leading-6 text-foreground"><PromptText>{payload.prompt}</PromptText></div>
          <VerdictProgressBadge progress={progress} pendingReason={invalidDraftIds.size > 0} />
        </div>
        {payload.detailsMarkdown ? (
          <div className="border-t border-border/60 pt-3 text-sm">
            <MarkdownBody externalReferences={externalReferences}>{payload.detailsMarkdown}</MarkdownBody>
          </div>
        ) : null}
        {interaction.payload.target ? (
          <RequestConfirmationTargetChip interaction={interaction} target={interaction.payload.target} />
        ) : null}
      </div>

      {/* Stale / superseded notice (S6) */}
      {isExpired ? (
        <div className="rounded-sm border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {interaction.result?.outcome === "superseded_by_comment"
              ? "后续评论使此审核过期。"
              : interaction.result?.outcome === "stale_target"
                ? "目标变更使此审核过期。"
                : "此审核已过期。"}
          </div>
          {progress.decided > 0 ? (
            <p className="mt-1 text-xs leading-5">
              已应用 {progress.decided} 项且无法撤销，其余条目已取消。
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Item list (S1/S2/S3/S4) */}
      <ul className="space-y-2" aria-label="待审核条目">
        {items.map((item) => {
          const resolved = resolvedById.get(item.id);
          const applying = applyingItemIds.has(item.id);
          const draft = drafts.get(item.id);
          return (
            <li
              key={item.id}
              className={cn(
                "rounded-sm border border-border/70 bg-background/60 p-3",
                draft && !resolved && "border-border",
              )}
              data-item-id={item.id}
              data-item-state={resolved ? "resolved" : applying ? "applying" : draft ? "draft" : "pending"}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium leading-5 text-foreground">{item.label}</span>
                    <ItemVerdictDeepLink item={item} interaction={interaction} />
                  </div>
                  {item.description ? (
                    <p className="mt-0.5 text-sm leading-5 text-muted-foreground">{item.description}</p>
                  ) : null}
                  {item.previewMarkdown ? (
                    <div className="mt-2 rounded-sm border border-border/50 bg-muted/20 px-2.5 py-2 text-xs">
                      <MarkdownBody externalReferences={externalReferences}>{item.previewMarkdown}</MarkdownBody>
                    </div>
                  ) : null}
                  {resolved?.reason ? (
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">
                      <span className="font-medium text-foreground">{reasonLabel}: </span>
                      {resolved.reason}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  {resolved ? (
                    <VerdictConsequenceChip verdict={resolved.verdict} />
                  ) : applying ? (
                    <span className="inline-flex items-center gap-1.5 rounded-sm border border-border/70 bg-muted/40 px-2 py-0.5 text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden />
                      应用中…
                    </span>
                  ) : isTerminal ? (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-border/70 bg-muted/30 px-2 py-0.5 text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow) text-muted-foreground">
                      <CircleDashed className="h-3.5 w-3.5" aria-hidden />
                      未裁决
                    </span>
                  ) : (
                    <ItemVerdictSegmentedControl
                      itemId={item.id}
                      verdicts={enabledVerdicts}
                      value={draft?.verdict ?? null}
                      disabled={working}
                      onSelect={(verdict) => toggleDraft(item.id, verdict)}
                    />
                  )}
                </div>
              </div>

              {/* Draft reason field (S2) — reveals when the draft verdict needs a reason */}
              {!resolved && !applying && draft && requireReasonOn.has(draft.verdict) ? (
                <div className="mt-3 space-y-1.5">
                  <label
                    htmlFor={`${interaction.id}-${item.id}-reason`}
                    className="text-xs font-medium text-foreground"
                  >
                    {reasonLabel}
                  </label>
                  <Textarea
                    id={`${interaction.id}-${item.id}-reason`}
                    value={draft.reason}
                    onChange={(event) => setDraftReason(item.id, event.target.value)}
                    placeholder="给 Agent 一个原因，使其能据此处理此项。"
                    aria-invalid={attempted && invalidDraftIds.has(item.id)}
                    className={cn(
                      "min-h-16 bg-background text-sm",
                      attempted && invalidDraftIds.has(item.id) && "border-rose-500 focus-visible:ring-rose-500/25",
                    )}
                  />
                  {attempted && invalidDraftIds.has(item.id) ? (
                    <p className="text-xs text-destructive">需要填写原因才能{VERDICT_LABEL[draft.verdict]}此项。</p>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {/* Complete summary (S5) */}
      {isComplete && !isExpired ? (
        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-emerald-500/50 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-900 dark:text-emerald-100">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          <span className="font-medium">
            已裁决 {progress.decided} · 批准 {progress.approved} · 拒绝 {progress.rejected}
            {progress.deferred > 0 ? ` · 搁置 ${progress.deferred}` : ""}
          </span>
        </div>
      ) : null}

      {/* Pinned batch bar (S1/S2) — only while items remain actionable */}
      {!isTerminal && progress.pendingItemIds.length > 0 ? (
        <DecisionCardFooter leading={footerSlot}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <div className="text-xs text-muted-foreground">
              {draftCount > 0
                ? `${draftCount} 项裁决草稿待应用`
                : "标记各项裁决后，一次性应用。"}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {allowBulkApprove ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={working || progress.pendingItemIds.length === 0}
                  onClick={handleApproveAll}
                >
                  <ThumbsUp className="h-4 w-4" aria-hidden />
                  全部批准
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="default"
                aria-disabled={!canApply}
                disabled={!hasDrafts}
                onClick={() => void handleApply()}
              >
                {working ? (
                  <>
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
                    应用中…
                  </>
                ) : (
                  applyLabel
                )}
              </Button>
            </div>
          </div>
        </DecisionCardFooter>
      ) : null}

      <InteractionActionError message={actionError} />
    </div>
  );
}

function VerdictProgressBadge({
  progress,
  pendingReason,
}: {
  progress: ReturnType<typeof getItemVerdictProgress>;
  pendingReason: boolean;
}) {
  const pct = progress.total > 0 ? Math.round((progress.decided / progress.total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      {/* Von Restorff accent when a draft reject is missing its reason */}
      {pendingReason ? (
        <span className="inline-flex items-center gap-1 rounded-sm border border-amber-500/60 bg-amber-500/10 px-1.5 py-0.5 text-(length:--text-nano) font-semibold uppercase tracking-(--tracking-eyebrow) text-amber-900 dark:text-amber-100">
          <AlertTriangle className="h-3 w-3" aria-hidden />
          需要原因
        </span>
      ) : null}
      <div
        className="flex items-center gap-2"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.decided}
        aria-label={`已裁决 ${progress.decided} / ${progress.total}`}
      >
        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
          已裁决 {progress.decided} / {progress.total}
        </span>
      </div>
    </div>
  );
}

export function IssueThreadInteractionCard({
  interaction,
  presentationVariant = "default",
  audienceStated = false,
  artifactRow,
  footerSlot,
  agentMap,
  currentUserId,
  questionView = "task",
  userLabelMap,
  onAcceptInteraction,
  onRejectInteraction,
  onSubmitInteractionAnswers,
  onCancelInteraction,
  primaryActionOnRight,
  shareReviseDraft = false,
  onSubmitInteractionVerdicts,
  onUploadImage,
  externalReferences,
}: IssueThreadInteractionCardProps) {
  const { enabled: coordinatorEnabled } = useCoordinatorWorkspaceEnabled();
  const compactDecision = presentationVariant === "coordinator-decision";
  // Single enforcement point (PAP-424, plan from PAP-420; extended by PAP-437):
  // a card that should never be drawn — a degenerate `ask_user_questions`
  // (placeholder junk like the onboarding `Test / A` card, no genuine question)
  // or a stale sibling the server auto-expired when its creator posted a newer
  // question (`superseded_by_newer_interaction`). Every render site (both thread
  // backbones + the attention resolver) routes through this component, so
  // suppressing here suppresses it everywhere at once. The interaction is still
  // created and stored server-side; only the render is suppressed. Composition
  // sites additionally filter it so no empty slot lingers.
  if (shouldHideInteractionCard(interaction)) return null;
  const isPlan = isPlanConfirmation(interaction);
  const isToolAction =
    interaction.kind === "request_confirmation" && isToolActionConfirmation(interaction);
  const isSecretProposal =
    interaction.kind === "request_confirmation" && isSecretProposalConfirmation(interaction);
  const connectionAuthorization = connectionAuthorizationPayload(interaction);
  const isConnectionAddressee =
    connectionAuthorization && interaction.kind === "request_confirmation"
      ? isConnectionAuthorizationAddressee({ interaction, currentUserId })
      : false;
  const connectionAuthorizationState =
    connectionAuthorization && interaction.kind === "request_confirmation"
      ? connectionAuthorizationCardState({ interaction, isAddressee: isConnectionAddressee })
      : null;
  const toolActionState =
    isToolAction && interaction.kind === "request_confirmation"
      ? toolActionCardState(interaction)
      : null;
  const toolActionStyles = toolActionState ? toolActionStatusClasses(toolActionState) : null;
  const secretProposalState =
    isSecretProposal && interaction.kind === "request_confirmation"
      ? secretProposalCardState(interaction)
      : null;
  const secretProposalStyles = secretProposalState
    ? secretProposalStatusClasses(secretProposalState)
    : null;
  const resumeFailure = requestConfirmationResumeFailure(interaction);
  const planStyles = isPlan
    ? planStatusClasses(
        interaction.status,
        resumeFailure,
        interaction.result && "outcome" in interaction.result ? interaction.result.outcome : null,
      )
    : null;
  // Interactions can be directed at a specific agent or board user. Resolved
  // before the status styling because the connection-authorization badge names
  // the addressee ("Waiting for Carol").
  const addresseeLabel = interaction.addresseeAgentId || interaction.addresseeUserId
    ? resolveActorLabel({
        agentId: interaction.addresseeAgentId,
        userId: interaction.addresseeUserId,
        agentMap,
        currentUserId,
        userLabelMap,
      })
    : null;
  const connectionAuthorizationStyles = connectionAuthorization && connectionAuthorizationState
    ? connectionAuthorizationStatusClasses(connectionAuthorizationState, {
        providerName: connectionAuthorization.providerName,
        addresseeLabel: addresseeLabel ?? "指定处理人",
      })
    : null;
  const activeStyles =
    connectionAuthorizationStyles ?? secretProposalStyles ?? toolActionStyles ?? planStyles;
  const adminOutcome = getAdministrativeOutcome(interaction);
  const adminReason = adminOutcome ? getAdministrativeReason(interaction) : null;
  // P4 (design review R2): a withdrawal is a neutral administrative retraction by
  // the requester — NOT a board "no". It must not inherit the `cancelled` card's
  // rose/red border + XCircle, which is pixel-identical to a rejected plan and
  // mis-signals a denial to anyone scanning the thread. Give withdrawn its own
  // inert lane (sibling to the calm `expired` state): muted border/badge +
  // MinusCircle ("retracted"). This overrides the plan/tool-action/status styling
  // so a withdrawn plan or confirmation reads "closed", not "changes requested".
  const withdrawnStyles =
    adminOutcome === "withdrawn"
      ? { shell: "border-border bg-transparent", badge: "border-border bg-muted/60 text-muted-foreground" }
      : null;
  const StatusIcon = withdrawnStyles
    ? MinusCircle
    : activeStyles
      ? activeStyles.Icon
      : statusIcon(interaction.status);
  const iconSpin = secretProposalStyles?.spin ?? toolActionStyles?.spin ?? false;
  const styles = withdrawnStyles ?? activeStyles ?? statusClasses(interaction.status);
  const createdByLabel = resolveActorLabel({
    agentId: interaction.createdByAgentId,
    userId: interaction.createdByUserId,
    agentMap,
    currentUserId,
    userLabelMap,
  });
  const resolvedByLabel =
    interaction.resolvedByAgentId || interaction.resolvedByUserId
      ? resolveActorLabel({
          agentId: interaction.resolvedByAgentId,
          userId: interaction.resolvedByUserId,
          agentMap,
          currentUserId,
          userLabelMap,
        })
      : null;
  // P4: audit-visible distinction between agent and human resolution.
  const resolvedByAgent = Boolean(interaction.resolvedByAgentId);
  // PAP-17280: the effective audience, shown *before* anyone responds so a
  // reader never has to guess whether an open card is waiting on them. Derived
  // from the same server snapshot the resolver routes enforce, so the copy
  // cannot promise a wider audience than the API allows.
  const audience = describeInteractionAudience({
    interaction,
    creatorLabel: createdByLabel,
    addresseeLabel,
  });
  if (coordinatorEnabled && !compactDecision && interaction.kind === "suggest_tasks") {
    return <InteractionAudienceContext.Provider value={audience}>
      <CoordinatorTaskCommitment interaction={interaction}>
        <div className={cn("p-4 space-y-3", ANALYTICS_MASK_CLASS)}>
          {interaction.status === "pending" ? <InteractionAudienceLine audience={audience} /> : null}
          <SuggestTasksCard interaction={interaction} agentMap={agentMap} currentUserId={currentUserId}
            userLabelMap={userLabelMap} onAcceptInteraction={onAcceptInteraction} onRejectInteraction={onRejectInteraction} />
        </div>
      </CoordinatorTaskCommitment>
    </InteractionAudienceContext.Provider>;
  }
  if (interaction.kind === "suggest_routine") {
    return <RoutineSuggestionCard interaction={interaction} />;
  }
  if (interaction.kind === "propose_responsibility_bar") {
    return <BarProposalCard interaction={interaction} />;
  }

  if (interaction.kind === "propose_automation") {
    return <AutomationProposalCard interaction={interaction} />;
  }
  if (interaction.kind === "propose_dashboard_changes") {
    return <DashboardChangesCard interaction={interaction} />;
  }
  if (!compactDecision && interaction.kind === "connection_intent" && interaction.payload.accessRequest) {
    return (
      <div className={ANALYTICS_MASK_CLASS} id={`interaction-${interaction.id}`}>
        <ConnectionIntentInteractionBody
          footerSlot={footerSlot}
          interaction={interaction}
          currentUserId={currentUserId}
          addresseeLabel={addresseeLabel ?? "指定处理人"}
        />
      </div>
    );
  }
  if (!compactDecision && isToolAction && interaction.kind === "request_confirmation" && toolActionState) {
    return (
      <InteractionAudienceContext.Provider value={audience}>
        <RequestToolActionCard
          footerSlot={footerSlot}
          interaction={interaction}
          state={toolActionState}
          onAcceptInteraction={onAcceptInteraction}
          onRejectInteraction={onRejectInteraction}
          externalReferences={externalReferences}
        />
      </InteractionAudienceContext.Provider>
    );
  }
  const statusText =
    adminOutcome === "withdrawn"
      ? "已撤回"
      : adminOutcome === "issue_closed"
        ? "已过期 · 任务已关闭"
        : activeStyles
          ? activeStyles.label
          : statusLabel(interaction.status);

  // The decision surface already names its source task. The actionable prompt
  // carries the heading; keep only distinct context, not a second task title.
  const bodyNamesDecision = interaction.kind === "ask_user_questions"
    || (interaction.kind === "request_confirmation" && !connectionAuthorization && !isSecretProposal);
  const bodyContext = interaction.kind === "ask_user_questions"
    ? [interaction.payload.questionSet?.description, ...interaction.payload.questions.flatMap(question => [question.prompt, question.helpText])]
    : interaction.kind === "request_confirmation" ? [interaction.payload.prompt, interaction.payload.detailsMarkdown] : [];
  const fallbackTitle = interaction.kind === "suggest_tasks"
    ? "建议的任务树"
    : interaction.kind === "ask_user_questions"
      // Only a human-only card is genuinely "for the operator";
      // an open card is answerable by any teammate (PAP-17280).
      ? interaction.payload.title
        ?? (audience.policy === "human_only"
          ? "需要你回答的问题"
          : "待回答的问题")
    : interaction.kind === "request_checkbox_confirmation"
      ? "请求多选确认"
      : isSecretProposal
        ? "请求绑定密钥"
      : connectionAuthorization
        ? `连接你的 ${connectionAuthorization.providerName} 以继续`
      : isToolAction
        ? "请求工具审批"
        : interaction.kind === "request_item_verdicts"
          ? "请审核这些条目"
          : isPlan
            ? "计划审核"
            : "请求确认";
  // A Needs You card's ask says what to decide, not what kind of record it is.
  const compactTitle = interaction.title ?? (
    interaction.kind === "suggest_tasks" ? "选择要创建的任务"
      : interaction.kind === "request_checkbox_confirmation" || interaction.kind === "request_item_verdicts" ? interaction.payload.prompt
      : interaction.kind === "connection_intent" ? interaction.payload.accessRequest
        ? `授予 ${interaction.payload.requestingAgentName} 访问“${interaction.payload.accessRequest.connectionName}”的权限？`
        : `连接 ${interaction.payload.serviceName}`
      : fallbackTitle);
  const summaryIsRepeated = [...bodyContext, ...(compactDecision ? [compactTitle] : [])].some(text => text?.trim() === interaction.summary?.trim());
  const addressedElsewhere = Boolean(interaction.addresseeAgentId
    || (interaction.addresseeUserId && interaction.addresseeUserId !== currentUserId));

  return (
    // Every nested subcard resolves the same interaction, so they all explain a
    // denial with the same audience the header states (PAP-17287).
    <InteractionAudienceContext.Provider value={audience}>
      <CompactArtifactRowContext.Provider value={compactDecision ? artifactRow : null}>
      <div data-presentation={presentationVariant} className={compactDecision ? cn("coordinator-decision-content min-w-0 space-y-4 wrap-anywhere", ANALYTICS_MASK_CLASS) : cn("min-w-0 rounded-lg border p-5 shadow-none wrap-anywhere", styles.shell, ANALYTICS_MASK_CLASS)}>
        {compactDecision ? <>
          {!bodyNamesDecision ? <CompactDecisionAsk><PromptText>{compactTitle}</PromptText></CompactDecisionAsk> : null}
          {/* Questions and confirmations put the note under their ask (UI1). */}
          {interaction.summary && !summaryIsRepeated && !bodyNamesDecision && !connectionAuthorization && interaction.kind !== "connection_intent" ? <CompactDecisionNote note={interaction.summary} /> : null}
          {interaction.status === "pending" ? <div className={addressedElsewhere && !audienceStated ? undefined : "sr-only"}><InteractionAudienceLine audience={audience} variant="compact" /></div> : null}
        </> : <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-64">
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="interaction-status-badge"
                className={cn(
                  "inline-flex items-center gap-1 rounded-sm border px-2.5 py-1 text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-eyebrow)",
                  styles.badge,
                )}
              >
                <StatusIcon className={cn("h-3.5 w-3.5", iconSpin && "animate-spin")} />
                {isSecretProposal ? (
                  <span className="flex flex-col sm:flex-row sm:items-center sm:gap-1">
                    <span>密钥绑定</span>
                    <span className="hidden text-current/60 sm:inline">/</span>
                    <span>{statusText}</span>
                  </span>
                ) : connectionAuthorization ? (
                  // One state, in the reader's own terms: "Action required",
                  // "Waiting for Carol", "Gmail connected". The interaction kind
                  // is machinery the person being asked does not need.
                  <span>{statusText}</span>
                ) : (
                  <>
                    {isPlan ? "计划" : interactionKindLabel(interaction.kind)}
                    <span className="text-current/60">/</span>
                    {statusText}
                  </>
                )}
              </span>
              {addresseeLabel ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      variant="secondary"
                      className="gap-1"
                      data-testid="interaction-addressee-badge"
                    >
                      <Bot className="h-3 w-3" />
                      指派给 {addresseeLabel}
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-xs text-xs">
                    定向给 {addresseeLabel}。指派给 Agent 的交互由该 Agent 负责，不会进入组织的公开待处理列表。
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </div>

            <div className="mt-3 text-lg font-bold text-foreground">
              {interaction.title ?? fallbackTitle}
            </div>
            {/* A connection-authorization card composes its own single body
                below, because the closing sentence depends on whether the
                reader is the person who may consent. Rendering the summary here
                as well would be the second body PAP-17859 removed. */}
            {interaction.summary && !connectionAuthorization && interaction.kind !== "connection_intent" ? (
              <div className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                <PromptText>{interaction.summary}</PromptText>
              </div>
            ) : null}
            {interaction.status === "pending" ? (
              <InteractionAudienceLine audience={audience} className="mt-3" />
            ) : null}
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              <div className="rounded-sm border border-border/70 bg-transparent px-3 py-2 text-right text-xs text-muted-foreground">
                <div className="font-medium text-foreground">{formatShortDate(interaction.createdAt)}</div>
                <div>由 {createdByLabel} 发起</div>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              创建于 {formatDateTime(interaction.createdAt)}
            </TooltipContent>
          </Tooltip>
        </div>}

        <div className={compactDecision ? undefined : "mt-5"}>
          {interaction.kind === "suggest_tasks" ? (
            <SuggestTasksCard
              footerSlot={footerSlot}
              interaction={interaction}
              compact={compactDecision}
              agentMap={agentMap}
              currentUserId={currentUserId}
              userLabelMap={userLabelMap}
              onAcceptInteraction={onAcceptInteraction}
              onRejectInteraction={onRejectInteraction}
            />
          ) : interaction.kind === "ask_user_questions" ? (
            <AskUserQuestionsCard
              onUploadImage={onUploadImage}
              key={JSON.stringify([interaction.id, currentUserId, interaction.status])}
              draftKey={interactionQuestionDraftKey(interaction, currentUserId)}
              questionView={questionView}
              footerSlot={footerSlot}
              interaction={interaction}
              compact={compactDecision}
              onSubmitInteractionAnswers={onSubmitInteractionAnswers}
              onCancelInteraction={onCancelInteraction}
              externalReferences={externalReferences}
            />
          ) : interaction.kind === "request_checkbox_confirmation" ? (
            <RequestCheckboxConfirmationCard
              footerSlot={footerSlot}
              interaction={interaction}
              compact={compactDecision}
              primaryActionOnRight={primaryActionOnRight}
              onAcceptInteraction={onAcceptInteraction}
              onRejectInteraction={onRejectInteraction}
              externalReferences={externalReferences}
            />
          ) : interaction.kind === "request_confirmation" && interaction.payload.projectGitAuthorization ? (
            <ProjectGitAuthorizationRequestCard interaction={interaction} footerSlot={footerSlot} externalReferences={externalReferences}
              onAccept={onAcceptInteraction ? grantId => onAcceptInteraction(interaction, undefined, [grantId]) : undefined}
              onReject={onRejectInteraction ? () => onRejectInteraction(interaction) : undefined} />
          ) : connectionAuthorization
            && interaction.kind === "request_confirmation"
            && connectionAuthorizationState ? (
            <RequestConnectionAuthorizationCard
              footerSlot={footerSlot}
              interaction={interaction}
              state={connectionAuthorizationState}
              compact={compactDecision}
              isAddressee={isConnectionAddressee}
              providerName={connectionAuthorization.providerName}
              addresseeLabel={addresseeLabel ?? "指定处理人"}
              requestingAgentLabel={connectionAuthorization.requestingAgentName ?? null}
              resolvedByLabel={resolvedByLabel}
              resolvedByAgent={resolvedByAgent}
              onRejectInteraction={onRejectInteraction}
            />
          ) : isToolAction && interaction.kind === "request_confirmation" && toolActionState ? (
            <RequestToolActionCard
              footerSlot={footerSlot}
              interaction={interaction}
              state={toolActionState}
              compact={compactDecision}
              onAcceptInteraction={onAcceptInteraction}
              onRejectInteraction={onRejectInteraction}
              externalReferences={externalReferences}
            />
          ) : isSecretProposal && interaction.kind === "request_confirmation" && secretProposalState ? (
            <RequestSecretProposalCard
              footerSlot={footerSlot}
              interaction={interaction}
              state={secretProposalState}
              compact={compactDecision}
              resolvedByLabel={resolvedByLabel}
              onAcceptInteraction={onAcceptInteraction}
              onRejectInteraction={onRejectInteraction}
            />
          ) : interaction.kind === "connection_intent" ? (
            <ConnectionIntentInteractionBody
              footerSlot={footerSlot}
              interaction={interaction}
              compact={compactDecision}
              artifactRow={compactDecision ? artifactRow : undefined}
              currentUserId={currentUserId}
              addresseeLabel={addresseeLabel ?? "指定处理人"}
              addresseeName={interaction.addresseeUserId ? userLabelMap?.get(interaction.addresseeUserId) : undefined}
            />
          ) : interaction.kind === "request_item_verdicts" ? (
            <RequestItemVerdictsCard
              footerSlot={footerSlot}
              interaction={interaction}
              compact={compactDecision}
              onSubmitInteractionVerdicts={onSubmitInteractionVerdicts}
              externalReferences={externalReferences}
            />
          ) : (
            <RequestConfirmationCard
              footerSlot={footerSlot}
              interaction={interaction}
              compact={compactDecision}
              isPlan={isPlan}
              primaryActionOnRight={primaryActionOnRight}
              onAcceptInteraction={onAcceptInteraction}
              onRejectInteraction={onRejectInteraction}
              onUploadImage={onUploadImage}
              externalReferences={externalReferences}
              shareReviseDraft={shareReviseDraft}
            />
          )}
        </div>

        {footerSlot && ((interaction.status !== "pending" && interaction.kind !== "connection_intent") || (connectionAuthorization && connectionAuthorizationState !== "actionable")) ? <DecisionCardFooter leading={footerSlot} /> : null}

        {adminOutcome === "withdrawn" ? (
          <div
            className="mt-4 border-t border-border/60 pt-3 text-xs text-muted-foreground"
            data-testid="interaction-withdrawn-footer"
          >
            <div>
              撤回人：
              <span className="font-medium text-foreground">{resolvedByLabel ?? "某个 Agent"}</span>
              {resolvedByAgent ? <ResolvedByAgentChip /> : null}
              {interaction.resolvedAt ? ` · ${formatShortDate(interaction.resolvedAt)}` : ""}
            </div>
            {adminReason ? (
              <div className="mt-1 italic text-muted-foreground/90">"{adminReason}"</div>
            ) : null}
          </div>
        ) : adminOutcome === "issue_closed" && interaction.resolvedAt ? (
          // The header badge + body already explain the issue-closed expiry;
          // the footer is just the audit timestamp.
          <div
            className="mt-4 border-t border-border/60 pt-3 text-xs text-muted-foreground"
            data-testid="interaction-issue-closed-footer"
          >
            {formatShortDate(interaction.resolvedAt)}
          </div>
        ) : resolvedByLabel && !isToolAction && !connectionAuthorization ? (
          // The connection-authorization card states its own resolver and
          // timestamp inside the "Gmail connected" block, so the shared footer
          // would repeat it.
          <div
            className="mt-4 flex flex-wrap items-center gap-x-1 gap-y-0.5 border-t border-border/60 pt-3 text-xs text-muted-foreground"
            data-testid="interaction-resolved-footer"
          >
            处理人：<span className="font-medium text-foreground">{resolvedByLabel}</span>
            {resolvedByAgent ? <ResolvedByAgentChip /> : null}
            {interaction.resolvedAt ? ` · ${formatShortDate(interaction.resolvedAt)}` : ""}
          </div>
        ) : null}
      </div>
      </CompactArtifactRowContext.Provider>
    </InteractionAudienceContext.Provider>
  );
}

/**
 * Small audit chip marking that an interaction was resolved by an agent (rather
 * than a human board member) — governed agent resolution introduced in P2.
 */
function ResolvedByAgentChip() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant="outline"
          className="ml-1 gap-1 border-indigo-500/50 py-0 text-[length:--text-micro] text-indigo-700 dark:text-indigo-200"
          data-testid="interaction-resolved-by-agent-chip"
        >
          <Bot className="h-3 w-3" />
          Agent
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs text-xs">
        由 Agent 根据组织的交互治理策略处理——在审计上与人工处理相区分。
      </TooltipContent>
    </Tooltip>
  );
}
