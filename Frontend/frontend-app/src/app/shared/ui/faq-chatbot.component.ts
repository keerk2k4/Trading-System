import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FaqBotService } from '../services/faq-bot.service';
import { FaqLink } from '../models/faq.models';

interface ChatMessage {
  id: number;
  from: 'bot' | 'user';
  text: string;
  link?: FaqLink;
  related?: string[];
}

const BOT_NAME = 'Swagger John';

/**
 * Swagger John, the FAQ chatbot: a launcher button fixed at the bottom right
 * that opens a small chat panel. Questions are answered from
 * public/faq/swagger-john-faq.json by FaqBotService; nothing leaves the browser.
 * Shown on every screen, signed in or not. Styles live in styles.css under
 * "FAQ chatbot" (`sj-`).
 */
@Component({
  selector: 'app-faq-chatbot',
  imports: [RouterLink],
  host: {
    '(document:keydown.escape)': 'onEscape()'
  },
  template: `
    @if (open()) {
      <section
        class="sj-panel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="sj-title"
        data-testid="faq-bot-panel"
      >
        <header class="sj-head">
          <span class="sj-avatar" aria-hidden="true">SJ</span>
          <span class="sj-title-wrap">
            <strong id="sj-title" class="sj-title">{{ botName }}</strong>
            <span class="sj-tagline">{{ tagline() }}</span>
          </span>
          <button type="button" class="sj-icon-btn" aria-label="Clear conversation" title="Clear conversation" (click)="reset()">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10a6 6 0 1 0 2-4.5M4 4v3h3" /></svg>
          </button>
          <button type="button" class="sj-icon-btn" aria-label="Close chat" title="Close" data-testid="faq-bot-close" (click)="close()">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9m0-9l-9 9" /></svg>
          </button>
        </header>

        <div #log class="sj-log" role="log" aria-live="polite" aria-label="Conversation" data-testid="faq-bot-log">
          @if (bot.loadFailed()) {
            <p class="sj-msg is-bot is-error">I couldn't load my answers right now. Please try again later.</p>
          }
          @for (msg of messages(); track msg.id) {
            <div class="sj-msg" [class.is-bot]="msg.from === 'bot'" [class.is-user]="msg.from === 'user'" data-testid="faq-bot-message">
              <span class="sr-only">{{ msg.from === 'bot' ? botName + ':' : 'You:' }}</span>
              <p class="sj-text">{{ msg.text }}</p>
              @if (msg.link; as link) {
                <a class="sj-link" [routerLink]="link.route" (click)="onNavigate()">{{ link.label }} &rarr;</a>
              }
              @if (msg.related?.length) {
                <div class="sj-chips">
                  @for (q of msg.related; track q) {
                    <button type="button" class="sj-chip" (click)="send(q)">{{ q }}</button>
                  }
                </div>
              }
            </div>
          }
        </div>

        <form class="sj-form" (submit)="$event.preventDefault(); send(draft())">
          <label class="sr-only" for="sj-input">Ask {{ botName }} a question</label>
          <input
            #input
            id="sj-input"
            class="sj-input"
            type="text"
            autocomplete="off"
            maxlength="200"
            placeholder="Ask a question…"
            data-testid="faq-bot-input"
            [value]="draft()"
            (input)="draft.set($any($event.target).value)"
          />
          <button type="submit" class="sj-send" aria-label="Send" data-testid="faq-bot-send" [attr.aria-disabled]="draft().trim() ? null : 'true'">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13M11 5l5 5-5 5" /></svg>
          </button>
        </form>
      </section>
    }

    <button
      #launcher
      type="button"
      class="sj-launcher"
      data-testid="faq-bot-launcher"
      [class.is-open]="open()"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="open() ? 'Close ' + botName : 'Ask ' + botName + ', the help bot'"
      [attr.title]="open() ? 'Close help' : 'Questions? Ask ' + botName"
      (click)="toggle()"
    >
      @if (open()) {
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9m0-9l-9 9" /></svg>
      } @else {
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 4.5h13v9h-7l-4 3v-3h-2z M7 8.5h6 M7 11h4" /></svg>
      }
    </button>
  `
})
export class FaqChatbotComponent {
  protected readonly bot = inject(FaqBotService);
  private readonly injector = inject(Injector);
  private readonly input = viewChild<ElementRef<HTMLInputElement>>('input');
  private readonly launcher = viewChild.required<ElementRef<HTMLButtonElement>>('launcher');
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');

  protected readonly botName = BOT_NAME;
  protected readonly open = signal(false);
  protected readonly draft = signal('');
  private readonly history = signal<ChatMessage[]>([]);
  private nextId = 1;

  protected readonly tagline = computed(() => this.bot.knowledgeBase()?.bot.tagline ?? 'Help desk');

  // The greeting is derived rather than stored, so it appears as soon as the
  // knowledge base arrives, even if the panel opened first.
  protected readonly messages = computed<ChatMessage[]>(() => {
    const kb = this.bot.knowledgeBase();
    if (!kb) return this.history();
    const greeting: ChatMessage = { id: 0, from: 'bot', text: kb.bot.greeting, related: kb.bot.suggestions };
    return [greeting, ...this.history()];
  });

  protected toggle(): void {
    if (this.open()) {
      this.close();
    } else {
      this.open.set(true);
      this.bot.load();
      afterNextRender(() => this.input()?.nativeElement.focus(), { injector: this.injector });
    }
  }

  protected close(): void {
    this.open.set(false);
    this.launcher().nativeElement.focus();
  }

  protected onEscape(): void {
    if (this.open()) this.close();
  }

  // Following a link keeps the panel open on wide screens; on a phone it would cover the page.
  protected onNavigate(): void {
    if (window.matchMedia('(max-width: 30rem)').matches) this.open.set(false);
  }

  protected reset(): void {
    this.history.set([]);
    this.draft.set('');
    this.input()?.nativeElement.focus();
  }

  protected send(question: string): void {
    const text = question.trim();
    if (!text) return;
    const reply = this.bot.ask(text);
    this.history.update((list) => [
      ...list,
      { id: this.nextId++, from: 'user', text },
      { id: this.nextId++, from: 'bot', text: reply.text, link: reply.link, related: reply.related }
    ]);
    this.draft.set('');
    afterNextRender(
      () => {
        const el = this.log()?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight;
        this.input()?.nativeElement.focus();
      },
      { injector: this.injector }
    );
  }
}
