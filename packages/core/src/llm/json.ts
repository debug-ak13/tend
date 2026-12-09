// SPDX-License-Identifier: MPL-2.0
//
// Getting structured data out of a language model, safely: pull the JSON object out of the
// answer, validate it with zod, and ask once more if it is not valid.

import { z } from 'zod';
import type { LLMMessage, LLMProvider } from '../types';
import { LLMError } from './providers';

/**
 * Find the JSON object in a model answer. Handles answers wrapped in ``` fences or with a
 * sentence before or after the object.
 */
export function extractJson(text: string): unknown {
  // Try the answer as it is first: JSON string values may themselves contain ``` fences
  // (a README edit, a quoted log), so a fence regex must not run before this.
  const attempts = [text.trim()];
  // A whole answer wrapped in one fence. Greedy, so inner fences stay inside the match.
  const wrapped = /^\s*```(?:json)?\s*([\s\S]*)```\s*$/i.exec(text);
  if (wrapped) attempts.push(wrapped[1]!.trim());
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {
      // Try the next form, then scan for the outermost object.
    }
  }
  const candidate = text;
  const start = candidate.indexOf('{');
  if (start === -1) throw new Error('No JSON object found in the answer.');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return JSON.parse(candidate.slice(start, i + 1));
    }
  }
  throw new Error('The JSON object in the answer is not complete.');
}

function describeProblem(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
  }
  return (err as Error).message;
}

/**
 * Ask the model for JSON matching `schema`. If the first answer is not valid, tell the
 * model what was wrong and ask once more. Throws if the second answer is also invalid.
 */
export async function completeJson<S extends z.ZodType>(
  provider: LLMProvider,
  opts: { system: string; user: string; schema: S; maxTokens?: number },
): Promise<z.infer<S>> {
  const jsonSchema = z.toJSONSchema(opts.schema, { io: 'input', unrepresentable: 'any' });
  const messages: LLMMessage[] = [{ role: 'user', content: opts.user }];
  let lastProblem = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const answer = await provider.complete({
      system: opts.system,
      messages,
      jsonSchema,
      maxTokens: opts.maxTokens,
    });
    try {
      return opts.schema.parse(extractJson(answer));
    } catch (err) {
      lastProblem = describeProblem(err);
      messages.push(
        { role: 'assistant', content: answer.slice(0, 4000) },
        {
          role: 'user',
          content: `That answer was not valid: ${lastProblem}. Reply again with only the corrected JSON object.`,
        },
      );
    }
  }
  throw new LLMError(`The language model did not return valid data: ${lastProblem}`);
}
