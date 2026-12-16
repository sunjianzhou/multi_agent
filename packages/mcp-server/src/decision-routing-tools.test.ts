import { beforeEach, describe, expect, it, vi } from "vitest";
import { PaperclipApiClient } from "./client.js";
import { createToolDefinitions } from "./tools.js";

const companyId = "11111111-1111-1111-1111-111111111111";
const reviewerAgentId = "44444444-4444-4444-8444-444444444444";
const implementerAgentId = "55555555-5555-4555-8555-555555555555";

function makeClient() {
  return new PaperclipApiClient({
    apiUrl: "http://localhost:3100/api",
    apiKey: "token-123",
    companyId,
    agentId: "22222222-2222-2222-2222-222222222222",
    runId: "33333333-3333-3333-3333-333333333333",
  });
}

function getTool(name: string) {
  const tool = createToolDefinitions(makeClient()).find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Missing tool ${name}`);
  return tool;
}

function mockJsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("decision routing MCP tools", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("escalate_to_human posts options to the escalation endpoint without issueId in body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse({ decisionId: "d1" }));
    vi.stubGlobal("fetch", fetchMock);

    await getTool("escalate_to_human").execute({
      companyId,
      issueId: "PAP-1",
      conflictSummary: "conflict",
      options: [{ id: "a", label: "A", specText: "spec" }],
      reviewerAgentId,
      implementerAgentId,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe(
      `http://localhost:3100/api/companies/${companyId}/issues/PAP-1/escalate`,
    );
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ conflictSummary: "conflict" });
    expect(body.issueId).toBeUndefined();
  });

  it("decide_escalation posts the chosen option without decisionId in body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse({ frozenSpec: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await getTool("decide_escalation").execute({
      companyId,
      decisionId: "66666666-6666-4666-8666-666666666666",
      optionId: "use_click",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe(
      `http://localhost:3100/api/companies/${companyId}/decisions/66666666-6666-4666-8666-666666666666/decide-escalation`,
    );
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({ optionId: "use_click" });
  });

  it("read_frozen_spec GETs the frozen spec", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse({ frozenSpec: null }));
    vi.stubGlobal("fetch", fetchMock);

    await getTool("read_frozen_spec").execute({ companyId, issueId: "PAP-1" });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe(
      `http://localhost:3100/api/companies/${companyId}/issues/PAP-1/frozen-spec`,
    );
    expect(init.method).toBe("GET");
  });

  it("submit_for_review posts to the review request endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse({ requirements: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await getTool("submit_for_review").execute({
      companyId,
      recordId: "77777777-7777-4777-8777-777777777777",
      requirementKeys: ["quality"],
      note: "please review",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe(
      `http://localhost:3100/api/companies/${companyId}/records/77777777-7777-4777-8777-777777777777/reviews/request`,
    );
    expect(JSON.parse(String(init.body))).toEqual({
      requirementKeys: ["quality"],
      note: "please review",
    });
  });

  it("request_changes and approve_review send the right review decision", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse({ recordRequirement: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await getTool("request_changes").execute({
      companyId,
      recordRequirementId: "88888888-8888-4888-8888-888888888888",
      note: "redo",
    });
    await getTool("approve_review").execute({
      companyId,
      recordRequirementId: "88888888-8888-4888-8888-888888888888",
    });

    const first = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body));
    expect(first).toEqual({ decision: "changes_requested", note: "redo" });
    const second = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body));
    expect(second).toEqual({ decision: "approved" });
  });
});
