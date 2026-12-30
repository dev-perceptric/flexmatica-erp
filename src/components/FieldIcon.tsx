"use client";

import { Award, Braces, Brackets, Briefcase, Building2, Calendar, CalendarClock, CalendarPlus, CalendarSync, ChartLine, ChartPie, ChevronRight, CircleDollarSign, CircleDot, Clock, Coins, Compass, Contact, Cpu, Crown, Factory, Flag, Gauge, Globe, Handshake, Hash, HeartPulse, Layers, Link, Link2, Mail, Map, MapPin, Milestone, Network, Package, Paperclip, Phone, RefreshCw, Rocket, Shapes, Sigma, SignalHigh, SquareFunction, SquareKanban, Star, Swords, Tag, Tags, Target, TextAlignStart, ToggleLeft, Type, User, Users, Wrench, type LucideIcon } from "lucide-react";
import { fieldIconName } from "@/lib/fieldIcons";
import { AppIcon } from "./AppIcon";
import { Linkedin } from "./Icons";

// The default icons ship with the page, so a record's fields never pop in one by one. Picked icons load by name.
export const FIELD_ICONS: Record<string, LucideIcon | typeof Linkedin> = {
  award: Award, braces: Braces, brackets: Brackets, briefcase: Briefcase, "building-2": Building2, calendar: Calendar, "calendar-clock": CalendarClock, "calendar-plus": CalendarPlus, "calendar-sync": CalendarSync, "chart-line": ChartLine, "chart-pie": ChartPie, "chevron-right": ChevronRight, "circle-dollar-sign": CircleDollarSign, "circle-dot": CircleDot, clock: Clock, coins: Coins, compass: Compass, contact: Contact, cpu: Cpu, crown: Crown, factory: Factory, flag: Flag, gauge: Gauge, globe: Globe, handshake: Handshake, hash: Hash, "heart-pulse": HeartPulse, layers: Layers, link: Link, "link-2": Link2, linkedin: Linkedin, mail: Mail, map: Map, "map-pin": MapPin, milestone: Milestone, network: Network, package: Package, paperclip: Paperclip, phone: Phone, "refresh-cw": RefreshCw, rocket: Rocket, shapes: Shapes, sigma: Sigma, "signal-high": SignalHigh, "square-function": SquareFunction, "square-kanban": SquareKanban, star: Star, swords: Swords, tag: Tag, tags: Tags, target: Target, "text-align-start": TextAlignStart, "toggle-left": ToggleLeft, type: Type, user: User, users: Users, wrench: Wrench,
};

/** A field's icon: the one picked for it, else one for what it's about, else its type's. */
export function FieldIcon({ size = 14, className = "", ...field }: Parameters<typeof fieldIconName>[0] & { size?: number; className?: string }) {
  const name = fieldIconName(field);
  const Icon = Object.hasOwn(FIELD_ICONS, name) ? FIELD_ICONS[name] : null;
  return Icon ? <Icon size={size} strokeWidth={1.8} className={`shrink-0 ${className}`} aria-hidden /> : <AppIcon name={name} size={size} className={className} />;
}

/** A field's name on a record, after its icon. Long names wrap beside the icon. */
export function FieldLabel({ icon, required = false, title, className = "", children }: { icon: React.ReactNode; required?: boolean; title?: string; className?: string; children: React.ReactNode }) {
  return (
    <span title={title} className={`flex min-w-0 items-start gap-2 text-[12px] text-muted ${className}`}>
      <span className="flex h-[1lh] shrink-0 items-center text-faint">{icon}</span>
      <span className="min-w-0 wrap-anywhere">
        {children}
        {required ? <span className="text-danger"> *</span> : null}
      </span>
    </span>
  );
}
