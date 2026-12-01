/** Shape of public/faq/swagger-john-faq.json, the FAQ chatbot's knowledge base. */

export interface FaqLink {
  label: string;
  /** In-app route, e.g. /orders/new. */
  route: string;
}

export interface FaqEntry {
  id: string;
  category: string;
  question: string;
  /** Words and phrases a user might type; matched case-insensitively. */
  keywords: string[];
  answer: string;
  link?: FaqLink;
}

export interface FaqSmallTalk {
  keywords: string[];
  answer: string;
}

export interface FaqKnowledgeBase {
  bot: {
    name: string;
    tagline: string;
    greeting: string;
    fallback: string;
    suggestions: string[];
  };
  smallTalk: FaqSmallTalk[];
  categories: { id: string; label: string }[];
  faqs: FaqEntry[];
}

export interface FaqBotReply {
  text: string;
  faq?: FaqEntry;
  link?: FaqLink;
  /** Follow-up questions offered as buttons. */
  related: string[];
}
