import { Award, Banknote, CalendarDays, ChartColumn, Check, Code, CreditCard, Dollar, Flag, Gauge, Globe, LinkIcon, Mail, MapPin, Megaphone, Message, Monitor, PageText, Palette, Presentation, Repeat, Rocket, SearchIcon, ShieldCheck, Signature, Target, Trending, Users, Video, Wrench } from "./Icons";

// An icon for what a heading is about, so a list of services or goals can be read at a glance. The first match wins.
const TOPICS: [RegExp, (p: { size?: number }) => React.ReactNode][] = [
  [/sign|agreement|contract/i, Signature], [/payment|billing|card\b/i, CreditCard], [/kick-?off|onboard/i, Flag], [/launch|go-?live/i, Rocket],
  [/local|map|google business|location/i, MapPin], [/audit|research|discover|keyword|visib|\bseo\b|search|rank/i, SearchIcon], [/technical|fix|mainten|support|optimi/i, Wrench], [/speed|perform|efficien/i, Gauge],
  [/report|analy|track|measure|result/i, ChartColumn], [/traffic|growth|scal|convers|improve/i, Trending], [/strateg|goal|plan|priorit|foundation/i, Target],
  [/link|outreach|\bpr\b/i, LinkIcon], [/\bads?\b|advert|paid|ppc|campaign|aware|reach/i, Megaphone], [/video|reel|short/i, Video], [/email|newsletter/i, Mail], [/social|communit|engage|influenc/i, Message],
  [/content|blog|writ|copy|article|deliver/i, PageText], [/lead|audience|customer|demand|team|retention/i, Users], [/brand|design|creative|logo/i, Palette], [/develop|code|build|integrat/i, Code],
  [/website|web\b|landing|page/i, Monitor], [/hosting|domain|international/i, Globe], [/workshop|training|present/i, Presentation], [/retainer|monthly|consisten/i, Repeat], [/revenue|sales|budget|price/i, Dollar], [/cost|invest/i, Banknote],
  [/quality|authority|award|clarity/i, Award], [/secur|complian|privacy/i, ShieldCheck], [/calendar|schedul|meeting|setup/i, CalendarDays],
];
export function TopicIcon({ of, size = 16 }: { of: string; size?: number }) {
  const Icon = TOPICS.find(([is]) => is.test(of))?.[1] ?? Check;
  return <Icon size={size} />;
}
