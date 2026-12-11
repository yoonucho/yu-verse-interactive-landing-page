import assert from "node:assert/strict";
import test from "node:test";
import { handlePortfolioChat, type PortfolioChatDependencies } from "./handler.ts";
import type { KnowledgeEntry } from "./retrieve.ts";

// 공개 사실 승인을 대신하지 않는 테스트 전용 자료다.
const knowledge: KnowledgeEntry[] = [
  {
    id: "sample-project",
    title: "예시 프로젝트",
    aliases: ["샘플"],
    tags: ["커뮤니티", "음성"],
    facts: ["실시간 커뮤니티 음성 기능을 구현했다."],
    source: {
      title: "예시 프로젝트 포트폴리오",
      url: "https://tomorrowcho.notion.site/0bc8d10633b2481c88bb49ea293d193f",
      checkedAt: "2026-12-11",
    },
    approved: true,
  },
];

function makeDependencies(
  generateAnswer: PortfolioChatDependencies["generateAnswer"] = async () => ({
    answer: "실시간 음성 기능을 구현했습니다.",
    sourceIds: ["sample-project"],
  }),
): PortfolioChatDependencies {
  return { knowledge, generateAnswer };
}

function makeRequest(body: unknown, options: { method?: string; contentType?: string } = {}): Request {
  const method = options.method ?? "POST";
  return new Request("https://portfolio.example/api/portfolio-chat", {
    method,
    headers: { "content-type": options.contentType ?? "application/json" },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body),
  });
}

test("관련 자료를 근거로 답변하고 서버가 관리하는 출처를 반환한다", async () => {
  const response = await handlePortfolioChat(makeRequest({ question: "샘플의 음성 기능은?", locale: "ko" }), makeDependencies());

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    answer: "실시간 음성 기능을 구현했습니다.",
    sources: [{ id: "sample-project", title: "예시 프로젝트 포트폴리오", url: knowledge[0].source.url }],
  });
});

test("관련 자료가 없으면 답변 생성 함수를 호출하지 않는다", async () => {
  let called = false;
  const response = await handlePortfolioChat(
    makeRequest({ question: "오늘 날씨가 어때요?", locale: "ko" }),
    makeDependencies(async () => {
      called = true;
      return { answer: "답변", sourceIds: ["sample-project"] };
    }),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "no_evidence" });
  assert.equal(called, false);
});

test("비어 있거나 잘못된 입력과 지원하지 않는 요청 형식을 거부한다", async () => {
  const dependencies = makeDependencies();
  const malformedJson = new Request("https://portfolio.example/api/portfolio-chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });

  assert.equal((await handlePortfolioChat(makeRequest({ question: "  ", locale: "ko" }), dependencies)).status, 400);
  assert.equal((await handlePortfolioChat(makeRequest({ question: "질문", locale: "ja" }), dependencies)).status, 400);
  assert.equal((await handlePortfolioChat(makeRequest({ question: "질문", locale: ["ko"] }), dependencies)).status, 400);
  assert.equal((await handlePortfolioChat(makeRequest({ question: "가".repeat(501), locale: "ko" }), dependencies)).status, 400);
  assert.equal((await handlePortfolioChat(malformedJson, dependencies)).status, 400);
  assert.equal((await handlePortfolioChat(makeRequest({ question: "질문", locale: "ko" }, { method: "GET" }), dependencies)).status, 405);
  assert.equal((await handlePortfolioChat(makeRequest({}, { contentType: "text/plain" }), dependencies)).status, 415);
});

test("모델이 검색 결과에 없는 출처를 지정하면 응답을 거부한다", async () => {
  const response = await handlePortfolioChat(
    makeRequest({ question: "샘플의 음성 기능은?", locale: "ko" }),
    makeDependencies(async () => ({ answer: "확인된 답변", sourceIds: ["unknown"] })),
  );

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "upstream_error" });
});

test("출처가 없는 모델 답변은 근거 없음으로 처리한다", async () => {
  const response = await handlePortfolioChat(
    makeRequest({ question: "샘플의 음성 기능은?", locale: "ko" }),
    makeDependencies(async () => ({ answer: "근거를 찾지 못했습니다.", sourceIds: [] })),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "no_evidence" });
});

test("잘못된 모델 응답과 시간 초과를 안전한 오류로 변환한다", async () => {
  const invalid = await handlePortfolioChat(
    makeRequest({ question: "샘플의 음성 기능은?", locale: "ko" }),
    makeDependencies(async () => ({ answer: "", sourceIds: ["sample-project"] })),
  );
  const timeout = await handlePortfolioChat(
    makeRequest({ question: "샘플의 음성 기능은?", locale: "ko" }),
    makeDependencies(() => new Promise(() => {})),
  );

  assert.equal(invalid.status, 502);
  assert.deepEqual(await invalid.json(), { error: "upstream_error" });
  assert.equal(timeout.status, 504);
  assert.deepEqual(await timeout.json(), { error: "upstream_timeout" });
});

test("요청 본문 크기 제한을 초과하면 처리하지 않는다", async () => {
  const response = await handlePortfolioChat(
    makeRequest({ question: "가".repeat(6000), locale: "ko" }),
    makeDependencies(),
  );

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "request_too_large" });
});

test("본문 크기 제한을 넘으면 나머지 스트림을 읽지 않고 취소한다", async () => {
  let cancelled = false;
  let chunks = 0;
  const request = new Request("https://portfolio.example/api/portfolio-chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: new ReadableStream({
      pull(controller) {
        if (chunks < 2) {
          controller.enqueue(new Uint8Array(10 * 1024));
          chunks += 1;
        } else {
          controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    }, { highWaterMark: 0 }),
    duplex: "half",
  } as RequestInit);

  const response = await handlePortfolioChat(request, makeDependencies());

  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
});
