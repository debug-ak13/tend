// SPDX-License-Identifier: MPL-2.0

/**
 * Approve and Reject remove the button the maintainer is on, and the browser then puts focus on
 * the page itself, so the next Tab starts again from the top. Put focus on the action's result
 * instead: the outcome region (tabindex="-1") where the buttons were, so the page does not jump
 * and a screen reader reads the result. Unless the maintainer has already moved focus elsewhere.
 */
export function returnFocusToAction(doc: Document, actionId: string): void {
  if (doc.activeElement && doc.activeElement !== doc.body) return;
  doc.getElementById(`outcome-${actionId}`)?.focus();
}
