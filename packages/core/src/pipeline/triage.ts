// SPDX-License-Identifier: MPL-2.0
//
// The triage pipeline. It reads a report, asks the language model for a triage and drafts,
// and turns them into PROPOSED actions. It never performs an action itself: everything it
// produces waits in the approval queue for a maintainer.

import type { Db } from '../db/database';
import type { GitHubClient, IssueSummary } from '../github/types';
import { completeJson } from '../llm/json';
import { ISSUE_SYSTEM, issueUserPrompt, REPLY_SYSTEM, replyUserPrompt } from '../prompts/drafts';
import type { ReplyIntent } from '../prompts/drafts';
import {
  DUPLICATE_SYSTEM,
  duplicateUserPrompt,
  LANGUAGE_SYSTEM,
  languageUserPrompt,
  TRIAGE_SYSTEM,
  triageUserPrompt,
} from '../prompts/triage';
import {
  duplicateOutputSchema,
  issueDraftOutputSchema,
  languageOutputSchema,
  replyOutputSchema,
  triageOutputSchema,
  type IssueDraftOutput,
  type OpenDraftPrPayload,
  type TriageOutput,
} from '../schemas';
import {
  recordTriageFailure,
  reportsAwaitingTriage,
  saveTriageResult,
  type NewActionInput,
} from '../store';
import type { LLMProvider, Report, ReportStatus, Triage } from '../types';
import { fallbackLanguage, languageFitsText } from './language';

/** Drafts a code fix for a bug. Provided by the GitHub integration; optional. */
export interface FixDrafter {
  draftFix(input: {
    report: Report;
    triage: TriageOutput;
    issue: IssueDraftOutput;
  }): Promise<{ payload: OpenDraftPrPayload | null; note: string }>;
}

export interface PipelineDeps {
  llm: LLMProvider;
  github: GitHubClient;
  fixDrafter?: FixDrafter;
}

export interface TriageResult {
  triage: Triage;
  language: string;
  status: ReportStatus;
  actions: NewActionInput[];
  /** Plain-English notes for the maintainer about what Tend did or skipped. */
  notes: string[];
}

export function formatIssueBody(draft: IssueDraftOutput, triage: TriageOutput): string {
  const steps =
    draft.stepsToReproduce.length > 0
      ? draft.stepsToReproduce.map((step, i) => `${i + 1}. ${step}`).join('\n')
      : 'Not stated in the report.';
  const parts = [
    `## Summary\n\n${triage.summary}`,
    `## Steps to reproduce\n\n${steps}`,
    `## Expected behaviour\n\n${draft.expected}`,
    `## Actual behaviour\n\n${draft.actual}`,
  ];
  if (draft.additionalContext) parts.push(`## Additional context\n\n${draft.additionalContext}`);
  parts.push(
    `---\n_Drafted by Tend from a user report (original language: ${triage.language}) and approved by a maintainer._`,
  );
  return parts.join('\n\n');
}

function featureIssueBody(triage: TriageOutput): string {
  return `## Request\n\n${triage.summary}\n\n---\n_Drafted by Tend from a user report (original language: ${triage.language}) and approved by a maintainer._`;
}

/**
 * Triage one report. Pure with respect to the database: it returns what should be stored,
 * so it is easy to test.
 */
export async function triageReport(report: Report, deps: PipelineDeps): Promise<TriageResult> {
  const notes: string[] = [];

  let openIssues: IssueSummary[] = [];
  try {
    openIssues = await deps.github.listOpenIssues();
  } catch (err) {
    notes.push(`Duplicate check skipped: could not list open issues (${(err as Error).message}).`);
  }

  const first = await completeJson(deps.llm, {
    system: TRIAGE_SYSTEM,
    user: triageUserPrompt(report.text),
    schema: triageOutputSchema,
    maxTokens: 800,
  });

  // Check the language against the text's writing system; ask once more if they disagree.
  // These two follow-up calls are checks on a triage that already succeeded, so a failure in
  // them is noted for the maintainer instead of throwing the whole triage away.
  let language = first.language;
  if (!languageFitsText(language, report.text)) {
    let second: string | undefined;
    try {
      second = (
        await completeJson(deps.llm, {
          system: LANGUAGE_SYSTEM,
          user: languageUserPrompt(report.text),
          schema: languageOutputSchema,
          maxTokens: 50,
        })
      ).language;
    } catch (err) {
      notes.push(`Second language check failed: ${(err as Error).message}`);
    }
    if (second !== undefined && languageFitsText(second, report.text)) {
      language = second;
    } else {
      language = fallbackLanguage(report.text);
      notes.push(
        `Language uncertain: the model said "${first.language}"` +
          (second !== undefined ? `, then "${second}"` : '') +
          `, which does not match the text's alphabet. Using "${language}"; check before replying.`,
      );
    }
  }

  // Separate duplicate check, only where a duplicate matters.
  let suggestedDuplicate: number | null = null;
  if ((first.category === 'bug' || first.category === 'feature') && openIssues.length > 0) {
    try {
      suggestedDuplicate = (
        await completeJson(deps.llm, {
          system: DUPLICATE_SYSTEM,
          user: duplicateUserPrompt(first.summary, openIssues),
          schema: duplicateOutputSchema,
          maxTokens: 50,
        })
      ).duplicateOfIssue;
    } catch (err) {
      notes.push(`Duplicate check skipped: ${(err as Error).message}`);
    }
  }
  const t: TriageOutput = { ...first, language, duplicateOfIssue: suggestedDuplicate };

  // The model may only point at an issue that really exists and is open.
  let duplicateOf = t.duplicateOfIssue ?? undefined;
  if (duplicateOf !== undefined && !openIssues.some((issue) => issue.number === duplicateOf)) {
    notes.push(
      `The model suggested duplicate #${duplicateOf}, which is not an open issue; ignored.`,
    );
    duplicateOf = undefined;
  }
  if (t.category === 'spam' || t.category === 'question') duplicateOf = undefined;

  const missingInfo =
    t.category === 'bug' && duplicateOf === undefined ? t.missingInfoQuestions : [];

  const triage: Triage = {
    reportId: report.id,
    category: t.category,
    confidence: t.confidence,
    summary: t.summary,
    duplicateOfIssue: duplicateOf,
    missingInfoQuestions: missingInfo,
  };

  const actions: NewActionInput[] = [];
  let status: ReportStatus = 'triaged';
  const to = report.reporterContact;

  const draftReply = async (intent: ReplyIntent) =>
    (
      await completeJson(deps.llm, {
        system: REPLY_SYSTEM,
        user: replyUserPrompt(report.text, t.language, intent),
        schema: replyOutputSchema,
        maxTokens: 800,
      })
    ).text;

  if (t.category === 'spam') {
    notes.push('Looks like spam. No actions proposed; a maintainer can reject the report.');
  } else if (duplicateOf !== undefined) {
    actions.push({
      kind: 'reply_to_reporter',
      payload: {
        language: t.language,
        to,
        text: await draftReply({ kind: 'duplicate', issueNumber: duplicateOf }),
      },
    });
  } else if (missingInfo.length > 0) {
    status = 'needs_info';
    actions.push({
      kind: 'ask_followup',
      payload: {
        language: t.language,
        to,
        questions: missingInfo,
        text: await draftReply({ kind: 'need_info', questions: missingInfo }),
      },
    });
  } else if (t.category === 'bug') {
    const issue = await completeJson(deps.llm, {
      system: ISSUE_SYSTEM,
      user: issueUserPrompt(report.text, t),
      schema: issueDraftOutputSchema,
      maxTokens: 1200,
    });
    actions.push({
      kind: 'create_issue',
      payload: { title: issue.title, body: formatIssueBody(issue, t), labels: ['bug'] },
    });
    if (deps.fixDrafter) {
      try {
        const fix = await deps.fixDrafter.draftFix({ report, triage: t, issue });
        notes.push(fix.note);
        if (fix.payload) actions.push({ kind: 'open_draft_pr', payload: fix.payload });
      } catch (err) {
        notes.push(`No fix proposed: ${(err as Error).message}`);
      }
    }
    actions.push({
      kind: 'reply_to_reporter',
      payload: { language: t.language, to, text: await draftReply({ kind: 'bug_logged' }) },
    });
  } else if (t.category === 'feature') {
    actions.push({
      kind: 'create_issue',
      payload: { title: t.title, body: featureIssueBody(t), labels: ['enhancement'] },
    });
    actions.push({
      kind: 'reply_to_reporter',
      payload: { language: t.language, to, text: await draftReply({ kind: 'feature' }) },
    });
  } else {
    actions.push({
      kind: 'reply_to_reporter',
      payload: { language: t.language, to, text: await draftReply({ kind: 'question' }) },
    });
  }

  return { triage, language: t.language, status, actions, notes };
}

/** Triage one stored report and save the result. Failures are recorded, not thrown. */
export async function processReport(
  db: Db,
  report: Report,
  deps: PipelineDeps,
  onError?: (reportId: string, message: string) => void,
): Promise<boolean> {
  try {
    const result = await triageReport(report, deps);
    saveTriageResult(db, {
      triage: result.triage,
      detectedLanguage: result.language,
      status: result.status,
      actions: result.actions,
      notes: result.notes,
    });
    return true;
  } catch (err) {
    recordTriageFailure(db, report.id, (err as Error).message);
    onError?.(report.id, (err as Error).message);
    return false;
  }
}

/** Triage every report that is waiting. Returns how many were processed successfully. */
export async function processPendingReports(
  db: Db,
  deps: PipelineDeps,
  onError?: (reportId: string, message: string) => void,
  shouldStop: () => boolean = () => false,
): Promise<number> {
  let ok = 0;
  for (const report of reportsAwaitingTriage(db)) {
    if (shouldStop()) break;
    if (await processReport(db, report, deps, onError)) ok++;
  }
  return ok;
}
