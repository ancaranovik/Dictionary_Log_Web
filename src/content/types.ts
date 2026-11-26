export type TermId = string;
export type TopicId = "customs" | "ports" | "warehouse" | "road" | "cargo" | "docs";
export type ReviewStatus = "draft" | "reviewed";

/** One glossary entry. term, ipa and en are verbatim from the source document. */
export interface Term {
  id: TermId;
  code: string;
  term: string;
  ipa: string;
  en: string;
  topic: TopicId;
}

/** Meaning in another language. "source" = verbatim from the glossary; others need review before shipping. */
export interface Translation {
  termId: TermId;
  text: string;
  status: "source" | ReviewStatus;
}

export interface Topic {
  id: TopicId;
  /** Localised topic names keyed by UI language. */
  name: Record<string, string>;
}

export interface Example {
  id: string;
  termId: TermId;
  en: string;
  status: ReviewStatus;
}

export interface ExampleTranslation {
  exampleId: string;
  lang: string;
  text: string;
  status: ReviewStatus;
}

export interface Content {
  terms: Term[];
  byId: Record<TermId, Term>;
  topics: Topic[];
  pairs: [TermId, TermId][];
  pairOf: Record<TermId, TermId[]>;
  translation(lang: string, id: TermId): Translation | undefined;
  examples(id: TermId, opts: { includeDrafts: boolean }): Example[];
  exampleTranslation(exampleId: string, lang: string, opts: { includeDrafts: boolean }): ExampleTranslation | undefined;
}
