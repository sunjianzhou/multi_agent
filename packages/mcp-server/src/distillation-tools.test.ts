import { beforeEach, describe, expect, it, vi } from "vitest";
import { PaperclipApiClient } from "./client.js";
import { createToolDefinitions } from "./tools.js";

const companyId = "11111111-1111-1111-1111-111111111111";
const issueId = "22222222-2222-4222-8222-222222222222";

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

describe("distillation MCP tools", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("push_conclusion posts the four fields to the conclusions endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse({ conclusion: { id: "c1" } }));
    vi.stubGlobal("fetch", fetchMock);

    await getTool("push_conclusion").execute({
      companyId,
      issueId,
      topic: "t",
      disagreement: "d",
      humanDecision: "h",
      finalConclusion: "c",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe(`http://localhost:3100/api/companies/${companyId}/conclusions`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      issueId,
      topic: "t",
      disagreement: "d",
      humanDecision: "h",
      finalConclusion: "c",
    });
  });

  it("record_decision is an alias that posts the same conclusion shape", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockJsonResponse({ conclusion: { id: "c1" } }));
    vi.stubGlobal("fetch", fetchMock);

    await getTool("record_decision").execute({
      companyId,
      topic: "t",
      finalConclusion: "c",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe(`http://localhost:3100/api/companies/${companyId}/conclusions`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ topic: "t", finalConclusion: "c" });
  });
});
