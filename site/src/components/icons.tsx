import { Blocks, Clock, FileText, LockKeyhole, MapPin, Package, ReceiptText, ShieldCheck, ShoppingCart, SlidersHorizontal, Tag, UserCog, Users, Wallet, Ship, Wrench, HardHat, BriefcaseBusiness, GraduationCap, Warehouse, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  stock: Package, sales: ShoppingCart, customers: Users, team: UserCog, custom: SlidersHorizontal, ai: Blocks,
  prices: Tag, money: Wallet, records: FileText, place: MapPin, claims: ShieldCheck, time: Clock, invoices: ReceiptText, access: LockKeyhole,
  wholesale: Warehouse, import: Ship, equipment: Wrench, trades: HardHat, services: BriefcaseBusiness, organizations: GraduationCap,
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const I = ICONS[name];
  return <I size={size} aria-hidden />;
}
