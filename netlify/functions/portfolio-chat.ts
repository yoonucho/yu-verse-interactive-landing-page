import { handlePortfolioChat } from "../../server/portfolio-chat/handler.ts";
import type { KnowledgeEntry } from "../../server/portfolio-chat/retrieve.ts";

const knowledge: KnowledgeEntry[] = [
  {
    id: "starlight-map",
    title: "별빛 지도",
    aliases: [],
    tags: ["별자리", "지도"],
    facts: ["별자리를 탐색하는 예시 프로젝트입니다."],
    source: {
      title: "예시 프로젝트 자료",
      url: "https://example.notion.site/starlight-map",
      checkedAt: "2026-12-11",
    },
    approved: true,
  },
];

export default async function portfolioChat(request: Request): Promise<Response> {
  if (process.env.PORTFOLIO_CHAT_PREVIEW !== "1") {
    return new Response(null, { status: 404 });
  }

  return handlePortfolioChat(request, {
    knowledge,
    generateAnswer: async ({ evidence }) => ({
      answer: evidence[0]?.facts[0] ?? "관련 자료를 찾지 못했습니다.",
      sourceIds: evidence[0] ? [evidence[0].id] : [],
    }),
  });
}

export const config = { path: "/api/portfolio-chat" };
