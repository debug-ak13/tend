// SPDX-License-Identifier: MPL-2.0
//
// Shared data contracts. The web app, the worker and the GitHub integration all use
// these types. Do not change them without noting it in docs/STATUS.md.

export type ReportStatus = 'new' | 'triaged' | 'needs_info' | 'done' | 'rejected';

export interface Report {
  id: string;
  createdAt: string;
  reporterName?: string;
  reporterContact?: string;
  text: string;
  detectedLanguage?: string;
  status: ReportStatus;
}

export type TriageCategory = 'bug' | 'question' | 'feature' | 'spam';

export interface Triage {
  reportId: string;
  category: TriageCategory;
  confidence: number;
  summary: string;
  duplicateOfIssue?: number;
  missingInfoQuestions: string[];
}

export type ActionKind = 'create_issue' | 'open_draft_pr' | 'reply_to_reporter' | 'ask_followup';

export type ActionStatus = 'pending' | 'approved' | 'rejected' | 'executed' | 'failed';

export interface ProposedAction {
  id: string;
  reportId: string;
  kind: ActionKind;
  payload: object;
  status: ActionStatus;
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
  editedPayload?: object;
}

export type AuditActor = 'tend' | 'maintainer' | 'system';

export interface AuditEvent {
  id: string;
  at: string;
  actor: AuditActor;
  event: string;
  refId: string;
  details: object;
}

export interface LLMMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LLMCompleteOptions {
  system: string;
  messages: LLMMessage[];
  jsonSchema?: object;
  maxTokens?: number;
}

export interface LLMProvider {
  complete(opts: LLMCompleteOptions): Promise<string>;
}
