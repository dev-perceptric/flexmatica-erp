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
// The bank says no for good, or only the client can say yes. Trying again by ourselves would never work and can cost fees.
const NEVER_AGAIN = new Set(["lost_card", "stolen_card", "pickup_card", "restricted_card", "expired_card", "incorrect_number", "invalid_account", "new_account_information_available", "no_action_taken", "not_permitted", "revocation_of_all_authorizations", "revocation_of_authorization", "security_violation", "stop_payment_order", "transaction_not_allowed", "card_not_supported", "currency_not_supported", "authentication_required", "resource_missing"]);
/** Whether a refused card must never be tried again. `advice` is what the bank itself told Stripe. */
export const neverAgain = (code: string | null | undefined, advice?: string | null) => NEVER_AGAIN.has(code ?? "") || advice === "do_not_try_again" || advice === "confirm_card_data";

/** `code` is Stripe's decline_code, or its code when there's none. A stolen or lost card reads like any other refusal. */
export const declineWords = (code: string | null | undefined) => REASONS[code ?? ""] ?? "Card declined by the bank";
