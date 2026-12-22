import type { Resolver } from './commandScope'
import type { Kit } from './documentCommands'

export type ApprovalKind = 'sales_order' | 'purchase_order'
export type Approvable = { kind: ApprovalKind; id: string; total: string; currencyCode: string; exchangeRate: string | null }

/** How other modules ask whether a record may go ahead. The approvals module answers. */
export type ApprovalGate = {
  /** Stops the command when the record needs an approval that nobody gave yet. */
  beforeNextStep: (kit: Kit, record: Approvable) => Promise<void>
  /**
   * For a record that went ahead already and now gets a higher total. Someone who may approve orders approves the new
   * total by saving it. Anyone else is stopped.
   */
  beforeRaise: (kit: Kit, record: Approvable) => Promise<void>
}

/** Null when the app runs without the approvals module. */
export function approvalGateOf(ctx: Resolver): ApprovalGate | null {
  try {
    return ctx.resolve<ApprovalGate>('approvalGate')
  } catch {
    return null
  }
}
