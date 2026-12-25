// Why a bank said no, in words a client can act on. No imports, so tests load it directly.
const REASONS: Record<string, string> = {
  insufficient_funds: "Card declined: insufficient funds",
  expired_card: "Card declined: expired card",
  incorrect_cvc: "Card declined: incorrect security code",
  incorrect_number: "Card declined: incorrect card number",
  authentication_required: "Bank approval required for this card",
  card_not_supported: "Card declined: card not supported",
  currency_not_supported: "Card declined: currency not supported",
  card_velocity_exceeded: "Card declined: card limit reached",
  withdrawal_count_limit_exceeded: "Card declined: card limit reached",
  processing_error: "Payment processing error. Please try again.",
  try_again_later: "Payment processing error. Please try again.",
};
/** `code` is Stripe's decline_code, or its code when there's none. A stolen or lost card reads like any other refusal. */
export const declineWords = (code: string | null | undefined) => REASONS[code ?? ""] ?? "Card declined by the bank";
