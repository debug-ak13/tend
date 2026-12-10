// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { parseEnvFile } from '../src/config';

describe('parseEnvFile', () => {
  it('drops a comment after an unquoted value, as Docker Compose does', () => {
    // The README's own example: without this the model URL would include the comment.
    const env = parseEnvFile(
      'TEND_LLM_BASE_URL=http://localhost:11434/v1   # from Docker: http://host.docker.internal:11434/v1\n',
    );
    expect(env.TEND_LLM_BASE_URL).toBe('http://localhost:11434/v1');
  });

  it('keeps a # that is part of the value', () => {
    expect(parseEnvFile('A=abc#def\nB=http://x/#frag').A).toBe('abc#def');
    expect(parseEnvFile('B=http://x/#frag').B).toBe('http://x/#frag');
  });

  it('takes quoted values as written, including # and spaces', () => {
    const env = parseEnvFile(`A="pass # word"\nB='  spaced  ' # note\nC=""`);
    expect(env).toEqual({ A: 'pass # word', B: '  spaced  ', C: '' });
  });

  it('skips comments and blank lines, trims, and accepts export', () => {
    const env = parseEnvFile('# comment\n\n  KEY = value  \r\nexport OTHER=1\nnot a line\n');
    expect(env).toEqual({ KEY: 'value', OTHER: '1' });
  });
});
