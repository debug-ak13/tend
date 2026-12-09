// SPDX-License-Identifier: MPL-2.0
import type { ActionStatus, ReportStatus } from '@tend/core';

const words: Record<ReportStatus | ActionStatus, string> = {
  new: 'New, waiting for triage',
  triaged: 'Triaged',
  needs_info: 'Waiting for reporter',
  done: 'Done',
  rejected: 'Rejected',
  pending: 'Waiting for your decision',
  approved: 'Approved, running',
  executed: 'Done',
  failed: 'Failed',
};

export function Status({ value }: { value: ReportStatus | ActionStatus }) {
  return <span className={`status ${value}`}>{words[value]}</span>;
}
