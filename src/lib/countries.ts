// Countries, and where an agency can take payments. No imports, so tests load it directly.

/** Every country with a code of its own (ISO 3166-1), without five places nobody lives in. Names come from the browser. */
const CODES =
  "AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");

/** Where a business can open a Stripe account by itself, from stripe.com/global on December 25, 2026. Countries in preview are left out. */
const STRIPE = new Set("AU AT BE BR BG CA HR CY CZ DK EE FI FR DE GI GR HK HU IE IT JP LV LI LT LU MY MT MX NL NZ NO PL PT RO SG SK SI ES SE CH TH AE GB US".split(" "));
export const canTakePayments = (country: string) => STRIPE.has(country);

const names = new Intl.DisplayNames("en", { type: "region" });
export const countryName = (code: string) => names.of(code) ?? code;
export const COUNTRIES = CODES.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label, "en"));

/** Time zones browsers name in two ways. */
const RENAMED = [["Asia/Ho_Chi_Minh", "Asia/Saigon"], ["Asia/Kolkata", "Asia/Calcutta"], ["Asia/Yangon", "Asia/Rangoon"], ["Asia/Kathmandu", "Asia/Katmandu"], ["Europe/Kyiv", "Europe/Kiev"], ["Atlantic/Faroe", "Atlantic/Faeroe"], ["America/Argentina/Buenos_Aires", "America/Buenos_Aires"]];
/** The country a time zone belongs to, where the browser knows. Empty when it doesn't, and the person picks. */
export function guessCountry(zone: string): string {
  const same = RENAMED.find((pair) => pair.includes(zone)) ?? [zone];
  return CODES.find((code) => {
    const place = new Intl.Locale(`und-${code}`) as Intl.Locale & { timeZones?: string[]; getTimeZones?: () => string[] };
    return (place.getTimeZones?.() ?? place.timeZones ?? []).some((z) => same.includes(z));
  }) ?? "";
}

/** One sentence where payments can't work, else nothing. */
export const noPayments = (country: string) => (country && !canTakePayments(country) ? `Quotes and payments require a Stripe account, which is not available in ${countryName(country)}` : "");
