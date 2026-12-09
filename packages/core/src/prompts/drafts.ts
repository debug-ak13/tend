// SPDX-License-Identifier: MPL-2.0
import type { TriageOutput } from '../schemas';
import { UNTRUSTED_RULES, untrusted } from './untrusted';

export const ISSUE_SYSTEM = `You are Tend, an assistant that writes clear GitHub issues for the volunteer maintainers of a small open-source project.

${UNTRUSTED_RULES}

Turn the bug report into an English GitHub issue. Use only facts from the report; do not invent details. If something is unknown, say "Not stated in the report".
Return:
- "title": a short, specific English title (under 80 characters).
- "stepsToReproduce": a list of steps, as far as the report allows.
- "expected": what the reporter expected to happen.
- "actual": what actually happened.
- "additionalContext": anything else useful (device, browser, page), or an empty string.`;

export function issueUserPrompt(reportText: string, triage: TriageOutput): string {
  const report = untrusted('report', reportText);
  // The summary was produced by a model reading the same untrusted report, so it gets the
  // same treatment: data inside a delimited block, never instructions.
  const summary = untrusted('summary', triage.summary);
  return `A short summary of the report, made earlier from it:
${summary.text}
The report is written in language "${triage.language}".

The report:
${report.text}

Return the JSON object now.`;
}

export const REPLY_SYSTEM = `You are Tend, an assistant that drafts short, friendly replies to people who reported a problem to a small open-source project. A maintainer will read and approve your draft before anything is sent.

${UNTRUSTED_RULES}

Write the reply in the language given to you, in plain words, without technical jargon. Do not promise dates or fixes. Do not include links you were not given. Do not repeat or quote the report back to the person. Sign it as "The maintainers".
Return: { "text": "<the reply>" }`;

export type ReplyIntent =
  | { kind: 'bug_logged' }
  | { kind: 'duplicate'; issueNumber: number }
  | { kind: 'need_info'; questions: string[] }
  | { kind: 'question' }
  | { kind: 'feature' };

function intentInstructions(intent: ReplyIntent): string {
  switch (intent.kind) {
    case 'bug_logged':
      return 'Thank them. Say the problem has been written up for the maintainers, who will look at it.';
    case 'duplicate':
      return `Thank them. Say the maintainers already know about this problem and are tracking it as issue #${intent.issueNumber}.`;
    case 'need_info':
      return 'Thank them. Say that to look into it, the maintainers need a little more information, and ask the questions from the "questions" block below as a numbered list.';
    case 'question':
      return 'Thank them for the question. Say a maintainer will reply with an answer. Do not try to answer it yourself.';
    case 'feature':
      return 'Thank them for the idea. Say it has been passed to the maintainers, who decide what to work on.';
  }
}

export function replyUserPrompt(reportText: string, language: string, intent: ReplyIntent): string {
  const report = untrusted('report', reportText);
  // Follow-up questions come from a model that read the report, so they stay in a block too.
  const questions =
    intent.kind === 'need_info'
      ? `\nThe questions to ask:\n${
          untrusted('questions', intent.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')).text
        }\n`
      : '';
  return `Write the reply in language "${language}".
What the reply should say: ${intentInstructions(intent)}
${questions}
The original report, for context only:
${report.text}

Return the JSON object now.`;
}
