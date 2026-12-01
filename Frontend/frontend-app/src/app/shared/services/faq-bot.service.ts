import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FaqBotReply, FaqEntry, FaqKnowledgeBase } from '../models/faq.models';

/** Served from public/faq, so it ships with the app and needs no backend. */
export const FAQ_URL = 'faq/swagger-john-faq.json';

/** A reply below this score is not trusted; the fallback is shown instead. */
const MIN_SCORE = 4;
/** Related questions must score at least this share of the best answer. */
const RELATED_RATIO = 0.5;
const MAX_RELATED = 3;

/** Weight of a query word found in an entry's question, and in its keywords. */
const QUESTION_WEIGHT = 2;
const KEYWORD_WEIGHT = 1.5;
/** Extra weight per word of a multi-word keyword found as a phrase. */
const PHRASE_BONUS = 1.5;

const STOPWORDS = new Set([
  'a', 'an', 'the', 'i', 'me', 'my', 'we', 'you', 'your', 'is', 'are', 'am', 'was', 'be', 'do', 'does',
  'did', 'to', 'of', 'in', 'on', 'for', 'at', 'it', 'its', 'this', 'that', 'and', 'or', 'with', 'can',
  'could', 'how', 'what', 'why', 'when', 'where', 'which', 'who', 'will', 'would', 'should', 'there',
  'please', 'about', 'get', 'any', 'so', 'if', 'from', 'by', 'as', 'mean', 'means'
]);

interface IndexedFaq {
  faq: FaqEntry;
  questionTerms: Set<string>;
  keywordTerms: Set<string>;
  /** Multi-word keywords, stemmed, for the phrase bonus. */
  phrases: string[][];
  /** Keywords with symbols (ORD-400, P&L), matched exactly. */
  codes: Set<string>;
}

interface Index {
  entries: IndexedFaq[];
  idf: Map<string, number>;
}

// Lower-cases and keeps letters, digits, &, and the dash in codes like ORD-400.
function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9&-]+/g, ' ')
    .split(' ')
    .filter(Boolean);
}

// A deliberately crude stemmer: enough for "orders"/"order", "cancelled"/"cancel".
function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function terms(text: string): string[] {
  return words(text).filter((w) => !STOPWORDS.has(w)).map(stem);
}

/** True when every word of the phrase appears in the query, in order and adjacent. */
function containsPhrase(query: string[], phrase: string[]): boolean {
  if (phrase.length === 0 || phrase.length > query.length) return false;
  for (let i = 0; i <= query.length - phrase.length; i++) {
    if (phrase.every((w, j) => query[i + j] === w)) return true;
  }
  return false;
}

function buildIndex(kb: FaqKnowledgeBase): Index {
  const entries = kb.faqs.map((faq): IndexedFaq => {
    const keywordTerms = new Set<string>();
    const phrases: string[][] = [];
    const codes = new Set<string>();
    for (const keyword of faq.keywords) {
      const stemmed = terms(keyword);
      stemmed.forEach((t) => keywordTerms.add(t));
      if (stemmed.length > 1) phrases.push(stemmed);
      if (/[-&]/.test(keyword)) codes.add(keyword.toLowerCase());
    }
    return { faq, questionTerms: new Set(terms(faq.question)), keywordTerms, phrases, codes };
  });

  // Inverse document frequency: a word used by few entries ("trim") says more
  // than one used by many ("order").
  const df = new Map<string, number>();
  for (const e of entries) {
    for (const t of new Set([...e.questionTerms, ...e.keywordTerms])) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  df.forEach((count, t) => idf.set(t, Math.log(1 + entries.length / count)));
  return { entries, idf };
}

/**
 * Swagger John, the FAQ bot: loads the knowledge base once and answers a
 * question with the best-scoring entry. Scoring is keyword matching weighted
 * by how rare each word is across the knowledge base: a query word scores
 * when it is in an entry's question or keywords, a multi-word keyword found
 * as a phrase adds a bonus, and an error code typed exactly scores high.
 */
@Injectable({ providedIn: 'root' })
export class FaqBotService {
  private readonly http = inject(HttpClient);

  private readonly kb = signal<FaqKnowledgeBase | null>(null);
  readonly knowledgeBase = this.kb.asReadonly();
  private readonly index = computed(() => {
    const kb = this.kb();
    return kb ? buildIndex(kb) : null;
  });
  readonly loadFailed = signal(false);
  private loading = false;

  load(): void {
    if (this.kb() || this.loading) return;
    this.loading = true;
    this.loadFailed.set(false);
    this.http.get<FaqKnowledgeBase>(FAQ_URL).subscribe({
      next: (kb) => {
        this.loading = false;
        this.kb.set(kb);
      },
      error: () => {
        this.loading = false;
        this.loadFailed.set(true);
      }
    });
  }

  /** Used by tests, and by anything that already has the JSON in hand. */
  setKnowledgeBase(kb: FaqKnowledgeBase): void {
    this.kb.set(kb);
  }

  ask(question: string): FaqBotReply {
    const kb = this.kb();
    const index = this.index();
    if (!kb || !index) {
      return { text: 'I am still loading my notes. Try again in a moment.', related: [] };
    }

    const raw = words(question);
    const query = terms(question);
    if (raw.length === 0) {
      return { text: kb.bot.fallback, related: kb.bot.suggestions };
    }

    const ranked = index.entries
      .map((entry) => ({ faq: entry.faq, score: this.score(entry, raw, query, index.idf) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (best && best.score >= MIN_SCORE) {
      return {
        text: best.faq.answer,
        faq: best.faq,
        link: best.faq.link,
        related: ranked
          .slice(1)
          .filter((r) => r.score >= Math.max(MIN_SCORE, best.score * RELATED_RATIO))
          .slice(0, MAX_RELATED)
          .map((r) => r.faq.question)
      };
    }

    // Greetings and thanks only when nothing real matched, so
    // "hi, how do I deposit?" still answers the deposit question.
    const chat = kb.smallTalk.find((s) => s.keywords.some((k) => containsPhrase(raw, words(k))));
    if (chat) {
      return { text: chat.answer, related: [] };
    }

    const nearMisses = ranked.slice(0, MAX_RELATED).map((r) => r.faq.question);
    return { text: kb.bot.fallback, related: nearMisses.length ? nearMisses : kb.bot.suggestions };
  }

  private score(entry: IndexedFaq, raw: string[], query: string[], idf: Map<string, number>): number {
    let score = 0;
    for (const term of new Set(query)) {
      const weight = idf.get(term) ?? 0;
      if (entry.questionTerms.has(term)) score += QUESTION_WEIGHT * weight;
      if (entry.keywordTerms.has(term)) score += KEYWORD_WEIGHT * weight;
    }
    for (const phrase of entry.phrases) {
      if (containsPhrase(query, phrase)) score += PHRASE_BONUS * phrase.length;
    }
    for (const word of raw) {
      if (entry.codes.has(word)) score += 10;
    }
    return score;
  }
}
