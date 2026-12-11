// SPDX-License-Identifier: MPL-2.0

type Row = { kind: 'file' | 'hunk' | 'add' | 'del' | 'ctx'; sign: string; text: string };

export function parseDiff(diff: string): Row[] {
  const rows: Row[] = [];
  for (const line of diff.split('\n')) {
    if (line.startsWith('===') || line.startsWith('Index:') || line.startsWith('--- ')) continue;
    if (line.startsWith('+++ ')) {
      rows.push({
        kind: 'file',
        sign: '',
        text: line.slice(4).split('\t')[0]!.replace(/^b\//, ''),
      });
    } else if (line.startsWith('@@')) {
      rows.push({ kind: 'hunk', sign: '', text: line });
    } else if (line.startsWith('+')) {
      rows.push({ kind: 'add', sign: '+', text: line.slice(1) });
    } else if (line.startsWith('-')) {
      rows.push({ kind: 'del', sign: '−', text: line.slice(1) });
    } else if (line.startsWith(' ')) {
      rows.push({ kind: 'ctx', sign: '', text: line.slice(1) });
    }
  }
  return rows;
}

const spoken: Record<Row['kind'], string | undefined> = {
  add: 'added',
  del: 'removed',
  file: undefined,
  hunk: undefined,
  ctx: undefined,
};

export function DiffView({ diff, label }: { diff: string; label: string }) {
  const rows = parseDiff(diff);
  return (
    <div className="diff" role="region" aria-label={label} tabIndex={0}>
      {/* A table only for layout: the lines are read in order, and a file-name row spanning both
          columns would otherwise be taken for a caption (axe: table-fake-caption). */}
      <table role="presentation">
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={row.kind}>
              {row.kind === 'file' ? (
                <td colSpan={2}>{row.text}</td>
              ) : (
                <>
                  <td className="sign" aria-hidden="true">
                    {row.sign}
                  </td>
                  <td>
                    {spoken[row.kind] && <span className="sr-only">{spoken[row.kind]}: </span>}
                    {row.text}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
