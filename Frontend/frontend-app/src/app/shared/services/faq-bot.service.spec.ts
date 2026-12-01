import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { FAQ_URL, FaqBotService } from './faq-bot.service';
import { FaqKnowledgeBase } from '../models/faq.models';

// Runs against the real knowledge base (served from public/ by the test
// builder), so a keyword edit that breaks a common question fails here.
describe('FaqBotService', () => {
  let service: FaqBotService;
  let kb: FaqKnowledgeBase;

  beforeAll(async () => {
    kb = await (await fetch(FAQ_URL)).json();
  });

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
    service = TestBed.inject(FaqBotService);
    service.setKnowledgeBase(kb);
  });

  it('has unique ids and a keyword list for every entry', () => {
    const ids = kb.faqs.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    kb.faqs.forEach((f) => expect(f.keywords.length).withContext(f.id).toBeGreaterThan(0));
  });

  it('answers every listed question with its own entry', () => {
    kb.faqs.forEach((f) => expect(service.ask(f.question).faq?.id).withContext(f.question).toBe(f.id));
  });

  const cases: [string, string][] = [
    ['how do i sign up', 'register'],
    ['I forgot my password', 'forgot-password'],
    ['difference between limit and market', 'limit-vs-market'],
    ['why was my order rejected?', 'limit-rejected'],
    ['how to cancel an order', 'cancel-order'],
    ['positions vs holdings', 'positions-vs-holdings'],
    ['how do I deposit money', 'deposit'],
    ['withdraw', 'withdraw'],
    ['what does ORD-400 mean', 'insufficient-funds'],
    ['which documents for kyc', 'kyc-documents'],
    ['what is a stop loss', 'stop-loss'],
    ['can I rename my watchlist', 'watchlist-rename'],
    ['which stocks are in the default list', 'watchlist-default'],
    ['how to add apple to my watchlist', 'watchlist-add-stock'],
    ['my alert never triggered', 'alert-not-fired'],
    ['alert vs strategy', 'alert-vs-strategy'],
    ['will I get an email when my alert triggers', 'alert-notify'],
    ['strategy vs limit order', 'strategy-vs-limit'],
    ['what if I do not have enough cash when my strategy fires', 'strategy-no-cash'],
    ['can I edit my strategy', 'strategy-edit'],
    ['does the advisor buy stocks for me automatically', 'advisor-trades'],
    ['what does the probability in the advice mean', 'advisor-chance'],
    ['why is my stock not analysed by the advisor', 'advisor-which-stocks'],
    ['does the advice include taxes', 'advisor-fees'],
    ['what does trim mean', 'advisor-actions'],
    ['enable dark mode', 'dark-mode'],
    ['I did not get the OTP code', 'otp-not-received'],
    ['hi, how do I deposit?', 'deposit']
  ];
  cases.forEach(([question, id]) => {
    it(`answers "${question}" with ${id}`, () => {
      expect(service.ask(question).faq?.id).toBe(id);
    });
  });

  it('carries the entry link with the answer', () => {
    expect(service.ask('place an order').link?.route).toBe('/orders/new');
  });

  it('answers a greeting with small talk', () => {
    const reply = service.ask('hello');
    expect(reply.faq).toBeUndefined();
    expect(reply.text).toContain('Howdy');
  });

  it('falls back with suggestions when nothing matches', () => {
    const reply = service.ask('qwerty zxcv');
    expect(reply.faq).toBeUndefined();
    expect(reply.text).toBe(kb.bot.fallback);
    expect(reply.related.length).toBeGreaterThan(0);
  });
});
