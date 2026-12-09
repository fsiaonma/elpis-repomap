import type { ReportLanguage } from '../evidence/types';

/**
 * The texts a model wrote, rendered into the other language of the report.
 *
 * A translation is not a new conclusion: it carries no evidence of its own
 * and the claim it belongs to has already been checked. What a program can
 * and does check here is that the translation is of a known item, is not
 * empty, is in the language asked for, and still contains every piece of
 * code the original put in backticks.
 */

export interface TranslationSource {
  /** The claim id. */
  id: string;
  /** What is drawn in the diagram, when the claim is drawn with one. */
  label?: string;
  text: string;
}

export interface TranslatedItem {
  label?: string;
  text: string;
}

export interface TranslationSubmitResult {
  accepted: string[];
  rejected: { id: string; reason: string }[];
  /** Items that still have no accepted translation. */
  remaining: number;
}

const MAX_LABEL_LENGTH = 80;
const CJK = /[\u3400-\u9fff]/;

/** Pieces of code in a text: what is between backticks. */
export function codeSpans(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] as string);
}

export function languageName(language: ReportLanguage): string {
  return language === 'zh' ? 'Simplified Chinese (简体中文)' : 'English';
}

export class TranslationJob {
  private readonly sources = new Map<string, TranslationSource>();
  private readonly done = new Map<string, TranslatedItem>();

  constructor(
    readonly target: ReportLanguage,
    items: readonly TranslationSource[],
  ) {
    for (const item of items) {
      this.sources.set(item.id, item);
    }
  }

  get size(): number {
    return this.sources.size;
  }

  /** What the model is given to translate. */
  items(): TranslationSource[] {
    return [...this.sources.values()];
  }

  /** The accepted translations, by claim id. */
  results(): Map<string, TranslatedItem> {
    return new Map(this.done);
  }

  remaining(): number {
    return this.sources.size - this.done.size;
  }

  /** Check what the model submitted. A rejected item can be submitted again. */
  submit(input: unknown): TranslationSubmitResult {
    const list = (input as { items?: unknown } | null | undefined)?.items;
    if (!Array.isArray(list)) {
      return { accepted: [], rejected: [{ id: '', reason: 'items must be an array.' }], remaining: this.remaining() };
    }
    const accepted: string[] = [];
    const rejected: { id: string; reason: string }[] = [];
    for (const entry of list) {
      const item = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
      const id = typeof item.id === 'string' ? item.id : '';
      const reason = this.check(id, item);
      if (reason !== undefined) {
        rejected.push({ id, reason });
        continue;
      }
      const source = this.sources.get(id) as TranslationSource;
      const text = (item.text as string).trim();
      this.done.set(id, source.label !== undefined ? { label: (item.label as string).trim(), text } : { text });
      accepted.push(id);
    }
    return { accepted, rejected, remaining: this.remaining() };
  }

  private check(id: string, item: Record<string, unknown>): string | undefined {
    const source = this.sources.get(id);
    if (!source) {
      return 'There is no item with this id. Use the ids you were given, unchanged.';
    }
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (text === '') {
      return 'text is required.';
    }
    const missing = codeSpans(source.text).filter((span) => !text.includes(`\`${span}\``));
    if (missing.length > 0) {
      return `Keep code as it is, in backticks. Missing from your text: ${missing.map((span) => `\`${span}\``).join(', ')}.`;
    }
    // Code says nothing about the language of a sentence.
    const prose = text.replace(/`[^`\n]+`/g, ' ');
    if (this.target === 'zh' && !CJK.test(prose)) {
      return 'text is not in Chinese.';
    }
    if (this.target === 'en' && CJK.test(prose)) {
      return 'text is not in English.';
    }
    if (source.label !== undefined) {
      const label = typeof item.label === 'string' ? item.label.trim() : '';
      if (label === '') {
        return 'label is required for this item.';
      }
      if (label.length > MAX_LABEL_LENGTH) {
        return `label is too long; the limit is ${MAX_LABEL_LENGTH} characters.`;
      }
    }
    return undefined;
  }
}

/** The task handed to the translator: what to do and the items, as JSON. */
export function translationTask(job: TranslationJob): string {
  return [
    `Translate the ${job.size} items below into ${languageName(job.target)} and submit them with submit-translations.`,
    '',
    JSON.stringify(job.items()),
  ].join('\n');
}
