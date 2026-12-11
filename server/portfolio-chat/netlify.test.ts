import assert from "node:assert/strict";
import test from "node:test";
import portfolioChat, { config } from "../../netlify/functions/portfolio-chat.ts";

function request(body: unknown, method = "POST", contentType = "application/json"): Request {
  return new Request("https://portfolio.example/api/portfolio-chat", {
    method,
    headers: { "content-type": contentType },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body),
  });
}

test("Netlify 함수는 /api/portfolio-chat 경로를 사용한다", () => {
  assert.deepEqual(config, { path: "/api/portfolio-chat" });
});

test("프리뷰 플래그가 없으면 함수를 비활성화한다", async () => {
  const previous = process.env.PORTFOLIO_CHAT_PREVIEW;
  delete process.env.PORTFOLIO_CHAT_PREVIEW;
  try {
    assert.equal((await portfolioChat(request({ question: "별빛 지도", locale: "ko" }))).status, 404);
  } finally {
    if (previous === undefined) delete process.env.PORTFOLIO_CHAT_PREVIEW;
    else process.env.PORTFOLIO_CHAT_PREVIEW = previous;
  }
});

test("프리뷰에서 일치하는 질문은 예시 답변과 출처를 반환한다", async () => {
  const previous = process.env.PORTFOLIO_CHAT_PREVIEW;
  process.env.PORTFOLIO_CHAT_PREVIEW = "1";
  try {
    const response = await portfolioChat(request({ question: "별빛 지도에 대해 알려줘", locale: "ko" }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      answer: "별자리를 탐색하는 예시 프로젝트입니다.",
      sources: [{ id: "starlight-map", title: "예시 프로젝트 자료", url: "https://example.notion.site/starlight-map" }],
    });
  } finally {
    if (previous === undefined) delete process.env.PORTFOLIO_CHAT_PREVIEW;
    else process.env.PORTFOLIO_CHAT_PREVIEW = previous;
  }
});

test("근거가 없는 질문은 추측 답변을 만들지 않는다", async () => {
  const previous = process.env.PORTFOLIO_CHAT_PREVIEW;
  process.env.PORTFOLIO_CHAT_PREVIEW = "1";
  try {
    const response = await portfolioChat(request({ question: "오늘 날씨는?", locale: "ko" }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "no_evidence" });
  } finally {
    if (previous === undefined) delete process.env.PORTFOLIO_CHAT_PREVIEW;
    else process.env.PORTFOLIO_CHAT_PREVIEW = previous;
  }
});

test("Netlify 함수는 잘못된 입력, HTTP 메서드와 콘텐츠 형식을 거부한다", async () => {
  const previous = process.env.PORTFOLIO_CHAT_PREVIEW;
  process.env.PORTFOLIO_CHAT_PREVIEW = "1";
  try {
    assert.equal((await portfolioChat(request({ question: " ", locale: "ko" }))).status, 400);
    assert.equal((await portfolioChat(request({}, "GET"))).status, 405);
    assert.equal((await portfolioChat(request({}, "POST", "text/plain"))).status, 415);
  } finally {
    if (previous === undefined) delete process.env.PORTFOLIO_CHAT_PREVIEW;
    else process.env.PORTFOLIO_CHAT_PREVIEW = previous;
  }
});
