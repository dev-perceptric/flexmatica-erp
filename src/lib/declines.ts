// Why a card or a bank account was refused, in words a client can act on. No imports, so tests load it directly.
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

// Bank accounts. A bank can say no at once, days later, or take the money back weeks after that.
const BANK: Record<string, string> = {
  insufficient_funds: "insufficient funds",
  account_closed: "account closed",
  no_account: "account not found",
  invalid_account_number: "account not found",
  incorrect_account_details: "account not found",
  debit_not_authorized: "payment not authorized",
  unauthorized: "payment not authorized",
  customer_initiated: "payment not authorized",
  bank_account_restricted: "account restricted",
  account_frozen: "account restricted",
  bank_account_unusable: "account not accepted",
  payment_method_bank_account_blocked: "account not accepted",
};
type Why = { code?: string | null; decline_code?: string | null; message?: string | null } | null | undefined;
const bankCode = (why: Why) => [why?.decline_code, why?.code].find((c) => c && c in BANK);
/** "Bank payment failed: insufficient funds". `returned`: it had gone through before. */
export const bankWords = (why: Why, returned = false) => [`Bank payment ${returned ? "returned" : "failed"}`, BANK[bankCode(why) ?? ""]].filter(Boolean).join(": ");
/** Bank rules only allow another try when money was missing. Everything else needs another account. */
export const neverAgainBank = (why: Why) => bankCode(why) !== "insufficient_funds";
