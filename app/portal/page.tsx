"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import {
  addDays,
  addWeeks,
  eachDayOfInterval,
  endOfWeek,
  format,
  isSameDay,
  isSameWeek,
  startOfWeek,
  addMonths,
} from "date-fns";
import { de } from "date-fns/locale";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import {
  Bell,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  DoorOpen,
  Download,
  FileText,
  KeyRound,
  LogOut,
  Plus,
  Pencil,
  GripVertical,
  Send,
  ShieldCheck,
  Snowflake,
  Trash2,
  Upload,
  Utensils,
  Users,
  Wifi,
  Toilet,
  X,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { initializePortalAuth } from "@/lib/supabase/portal-auth";
import { SpacePlan } from "../space-plan";
import { invoiceIsOpen, invoiceIsOverdue, isOriginalDocument } from "@/lib/invoices/billing";
import { useDialogFocus, usePortalRefresh } from "./use-portal-refresh";
import { MemberDirectory } from "./member-directory";
import { EmailNotifications } from "./email-notifications";
import { ContactRequests, EnquiryBadge } from "./contact-requests";
import { InvoiceReminder } from "./invoice-reminder";
import { MonthExport } from "./month-export";
import { InvoiceStatusBadge } from "./invoice-status-badge";
import { invoiceStatus } from "@/lib/invoices/status";
import { byDeadline, dueLabel, groupInvoices, initialFilter, matchesScope, monthLabel, type InvoiceFilter } from "@/lib/invoices/overview";
import { InvoiceFilters } from "./invoice-filters";
import { initialPortalView, portalNavigation, visiblePortalView, type PortalView } from "@/lib/portal/navigation";
import { PushSettings, disconnectPushBeforeLogout } from "./push-settings";
import { MeetingSettings } from "./meeting-settings";
import { WifiAccessCard } from "./wifi-access";
import { PrinterAccessCard } from "./printer-access";
import { ChristmasAnnouncement } from "./christmas-announcement";
import { hasUnlimitedMeeting, packages, extraMeetingHourNet, type MeetingUsage, type PackageId } from "@/lib/members/packages";
import { isTeamMember, type Member, type ManagedMember } from "@/lib/members/directory";
import { bookingCancellationError, cancelOwnBooking } from "@/lib/bookings/cancellation";
import { bookingDraft, bookingEditError, bookingHoursInMonth, bookingSaveError, bookingValues, updateOwnBooking } from "@/lib/bookings/editing";
import { BookingDropPreview, useBookingDrag } from "./use-booking-drag";

const TZ = "Europe/Vienna";
const SLOT_HEIGHT = 52;
const MOBILE_SLOT_HEIGHT = 48;
const START_HOUR = 7;
const END_HOUR = 20;

type Booking = {
  id: string;
  member_id: string;
  start_at: string;
  end_at: string;
  note: string | null;
  members: { name: string } | { name: string }[] | null;
};

type Draft = { date: string; start: string; end: string; note: string };
type IssueDraft = { category: string; note: string };
type ContractDraft = { member: ManagedMember; representative: string; companyRegister: string; phone: string; officeArea: string; contractEnd: string };
type IssueReport = { id: string; member_id: string; category: string; note: string | null; status: "open" | "resolved"; created_at: string; members?: { name: string } | null };
type Invoice = {
  id: string;
  member_id: string;
  invoice_number: string | null;
  status: "draft" | "final" | "paid" | "cancelled";
  issue_date: string;
  due_date: string;
  billing_month: string;
  paid_at?: string | null;
  members?: { name: string; email?: string | null; billing_name?: string | null } | null;
  invoice_items: Array<{
    description: string;
    quantity: number;
    unit: string;
    unit_price_net: number;
    vat_rate: number;
  }>;
};
type Deposit = { member_id: string; agreed_amount: number; received_amount: number; returned_amount: number; received_at: string | null; note: string | null };
type AccessInventory = { member_id: string; loxone_chip_count: number; entrance_key_count: number; office_key_count: number; issued_at: string | null; note: string | null };
type MemberDocument = { id: string; member_id: string; document_type: "mietvertrag" | "hausordnung" | "sonstiges"; title: string; storage_path: string; visible_to_member: boolean; valid_until: string | null; created_at: string };

function makeDemoBookings(): Booking[] {
  const monday = startOfWeek(toZonedTime(new Date(), TZ), { weekStartsOn: 1 });
  const make = (id: string, day: number, start: string, end: string, name: string, note: string | null, own = false): Booking => ({
    id,
    member_id: own ? "demo-member" : `demo-${name}`,
    start_at: fromZonedTime(`${format(addDays(monday, day), "yyyy-MM-dd")} ${start}:00`, TZ).toISOString(),
    end_at: fromZonedTime(`${format(addDays(monday, day), "yyyy-MM-dd")} ${end}:00`, TZ).toISOString(),
    note,
    members: { name },
  });
  return [
    make("demo-1", 0, "09:00", "10:30", "Anna", "Weekly Planning"),
    make("demo-2", 1, "13:00", "14:00", "Lukas", "Kundentermin"),
    make("demo-3", 2, "10:00", "11:30", "Roland", "Projektbesprechung", true),
    make("demo-4", 3, "15:30", "17:00", "Miriam", "Workshop"),
    make("demo-5", 4, "08:30", "09:30", "Roland", "Fokuszeit", true),
  ];
}

const times = Array.from({ length: (END_HOUR - START_HOUR) * 2 + 1 }, (_, index) => {
  const minutes = START_HOUR * 60 + index * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

function readLocalStorage(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function memberName(booking: Booking) {
  if (Array.isArray(booking.members)) return booking.members[0]?.name ?? "Mitglied";
  return booking.members?.name ?? "Mitglied";
}

function utcCalendarStamp(iso: string) {
  return formatInTimeZone(new Date(iso), "UTC", "yyyyMMdd'T'HHmmss'Z'");
}

function draftDurationHours(draft: Draft) {
  const [startHour, startMinute] = draft.start.split(":").map(Number);
  const [endHour, endMinute] = draft.end.split(":").map(Number);
  return Math.max((endHour * 60 + endMinute - startHour * 60 - startMinute) / 60, 0);
}

function invoiceGross(invoice: Invoice) {
  return invoice.invoice_items.reduce(
    (sum, item) => sum + Number(item.quantity) * Number(item.unit_price_net) * (1 + Number(item.vat_rate) / 100),
    0,
  );
}

function googleCalendarUrl(booking: Booking) {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `Meetingraum – ${memberName(booking)}`,
    dates: `${utcCalendarStamp(booking.start_at)}/${utcCalendarStamp(booking.end_at)}`,
    details: booking.note ?? "Meetingraum im Co-Working-Space",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

const subscribeOnce = () => () => {};

export default function Home() {
  // The static demo has no login screen; its initial tab depends on the client URL.
  const clientReady = useSyncExternalStore(subscribeOnce, () => true, () => false);
  const configured =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  if (!configured) {
    return clientReady ? <BookingApp demo /> : null;
  }

  return <BookingApp demo={false} />;
}

function BookingApp({ demo }: { demo: boolean }) {
  const supabase = useMemo(() => (demo ? null : getSupabaseBrowserClient()), [demo]);
  const [session, setSession] = useState<Session | null>(null);
  const [member, setMember] = useState<Member | null>(
    demo ? { id: "demo-member", email: "demo@aufeld21.at", name: "Roland", role: "admin", plan: "pro", active: true } : null,
  );
  const [revision, refreshPortal] = usePortalRefresh(Boolean(member && supabase));
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [confirmCancellation, setConfirmCancellation] = useState(false);
  const [cancellingBooking, setCancellingBooking] = useState(false);
  const [cancellationError, setCancellationError] = useState("");
  const cancellationInFlight = useRef(false);
  const [invoiceYear, setInvoiceYear] = useState("all");
  const [invoiceFilter, setInvoiceFilter] = useState(initialFilter);
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  function showAdminInvoices(scope: InvoiceFilter["scope"] = "open") {
    setInvoiceFilter({ ...initialFilter, scope });
    setAdminTab("invoices");
    refreshPortal();
  }
  function selectPayment(invoice: Invoice) {
    setPaymentError("");
    setPaymentDraft({ invoice, paidOn: formatInTimeZone(new Date(), TZ, "yyyy-MM-dd") });
  }
  const [billingRun, setBillingRun] = useState<{ started_at: string; finished_at: string | null; created_count: number; errors: Array<{ name?: string; month?: string; message: string }> } | null>(null);
  const [billingRunError, setBillingRunError] = useState(false);
  const [spaceDocuments, setSpaceDocuments] = useState<Array<{ id: string; title: string; storage_path: string }>>([]);
  const [authReady, setAuthReady] = useState(demo);
  const [sessionReady, setSessionReady] = useState(demo);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [sendingLink, setSendingLink] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [showMagicLink, setShowMagicLink] = useState(false);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [passwordSetup, setPasswordSetup] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("setup") === "password",
  );
  const [weekStart, setWeekStart] = useState(() =>
    startOfWeek(toZonedTime(new Date(), TZ), { weekStartsOn: 1 }),
  );
  const [mobileDayOffset, setMobileDayOffset] = useState(() => (toZonedTime(new Date(), TZ).getDay() + 6) % 7);
  const [bookings, setBookings] = useState<Booking[]>(() => (demo ? makeDemoBookings() : []));
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const savingBooking = useRef(false);
  const bookingDrag = useBookingDrag<Booking>((booking, nextDraft) => {
    const original = bookingDraft(booking);
    if (original.date !== nextDraft.date || original.start !== nextDraft.start) openEditBooking(booking, nextDraft);
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [toast, setToast] = useState("");
  const [requestedView, setRequestedView] = useState<PortalView>(() => typeof window !== "undefined" ? initialPortalView(window.location.search, window.location.hash) : "dashboard");
  const view = visiblePortalView(requestedView, member?.role ?? "employee");
  function setView(next: PortalView) {
    setRequestedView(next);
    if (next === "invoices") window.scrollTo(0, 0);
  }
  const [adminTab, setAdminTab] = useState<"overview" | "people" | "invoices" | "documents" | "issues" | "emails" | "contacts" | "access">(() => {
    const requested = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("view") : null;
    return requested === "admin-invoices" ? "invoices" : requested === "issues" ? "issues" : "overview";
  });
  const [issueDraft, setIssueDraft] = useState<IssueDraft | null>(null);
  const [sendingIssue, setSendingIssue] = useState(false);
  const [issueError, setIssueError] = useState("");
  const [issueReports, setIssueReports] = useState<IssueReport[]>(demo ? [
    { id: "issue-1", member_id: "demo-anna", category: "Drucker", note: "Papierstau im großen Drucker.", status: "open", created_at: "2026-08-01T07:30:00Z", members: { name: "Anna" } },
    { id: "issue-2", member_id: "demo-romeo", category: "Kaffee", note: "Kaffeebohnen werden knapp.", status: "open", created_at: "2026-08-01T08:15:00Z", members: { name: "Romeo" } },
  ] : []);
  const [managedMembers, setManagedMembers] = useState<ManagedMember[]>(demo ? [
    { id: "demo-member", email: "roland@aufeld21.at", name: "Roland", role: "admin", plan: "pro", active: true, usedHours: 3.5, bonusHours: 2, office_name: "Büro 2", billing_name: "Roland Potlog", billing_address: "Musterstrasse 12\n4050 Traun, Oesterreich", monthly_rent_net: 250, contract_start: "2026-08-01" },
    { id: "demo-anna", email: "anna@studio-nord.at", name: "Anna", role: "member", plan: "pro", active: true, usedHours: 8.5, bonusHours: 0, office_name: "Büro 3", billing_name: "Studio Nord", billing_address: "Landstrasse 4\n4020 Linz, Oesterreich", billing_uid: "ATU12345678", monthly_rent_net: 390, contract_start: "2026-03-15", contract_end: "2029-07-31" },
    { id: "demo-lukas", email: "lukas@formwerk.at", name: "Lukas", role: "member", plan: "pro", active: true, usedHours: 12.5, bonusHours: 1, billing_name: "Formwerk e.U.", billing_address: "Hauptplatz 8\n4050 Traun, Oesterreich", monthly_rent_net: 360, contract_start: "2026-05-01" },
    { id: "demo-miriam", email: "miriam@klartext.at", name: "Miriam", role: "member", plan: "pro", active: true, usedHours: 5, bonusHours: 0, billing_name: "Miriam Huber", billing_address: "Bahnhofstrasse 3\n4060 Leonding, Oesterreich", monthly_rent_net: 340, contract_start: "2026-07-10" },
    { id: "demo-kylian", email: "kylian@aufeld21.at", name: "Kylian", role: "employee", plan: "pro", active: true, usedHours: 4, bonusHours: 2 },
    { id: "demo-romeo", email: "romeo@aufeld21.at", name: "Romeo", role: "employee", plan: "pro", active: true, usedHours: 1.5, bonusHours: 0 },
    { id: "demo-daniel", email: "daniel@beispiel.at", name: "Daniel", role: "partner", plan: "pro", active: true, usedHours: 6, bonusHours: 2, office_name: "Büro 4 · Flexbüro", billing_name: "Daniel", monthly_rent_net: 125 },
    { id: "demo-slavin", email: "slavin@beispiel.at", name: "Slavin", role: "partner", plan: "pro", active: true, usedHours: 3.5, bonusHours: 0, office_name: "Büro 4 · Flexbüro", billing_name: "Slavin", monthly_rent_net: 125 },
  ] : []);
  const [bonusTarget, setBonusTarget] = useState<ManagedMember | null>(null);
  const [bonusAmount, setBonusAmount] = useState("2");
  const [monthlyUsedHours, setMonthlyUsedHours] = useState(demo ? 3.5 : 0);
  const [monthlyBonusHours, setMonthlyBonusHours] = useState(demo ? 2 : 0);
  const [meetingUsage, setMeetingUsage] = useState<MeetingUsage | null>(null);
  const [meetingError, setMeetingError] = useState('');
  const [inviteDraft, setInviteDraft] = useState<{ name: string; email: string; role: "member" | "partner" | "employee"; package?: PackageId } | null>(null);
  const [paymentDraft, setPaymentDraft] = useState<{ invoice: Invoice; paidOn: string } | null>(null);
  const [contractDraft, setContractDraft] = useState<ContractDraft | null>(null);
  const [generatingContract, setGeneratingContract] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [inviting, setInviting] = useState(false);
  const [passwordResetMemberId, setPasswordResetMemberId] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>(demo ? [
    {
      id: "demo-invoice-1",
      member_id: "demo-member",
      invoice_number: "A21-2026-0007",
      status: "final",
      issue_date: "2026-07-01",
      due_date: "2026-07-15",
      billing_month: "2026-07-01",
      members: { name: "Roland", email: "roland@aufeld21.at", billing_name: "Roland Potlog" },
      invoice_items: [
        { description: "Grundmiete AUFELD21 2026-07", quantity: 1, unit: "Monat", unit_price_net: 420, vat_rate: 20 },
        { description: "Meetingraum Zusatznutzung 2026-06", quantity: 1.5, unit: "Std.", unit_price_net: 12, vat_rate: 20 },
      ],
    },
    {
      id: "demo-invoice-2",
      member_id: "demo-anna",
      invoice_number: null,
      status: "draft",
      issue_date: "2026-07-31",
      due_date: "2026-08-14",
      billing_month: "2026-08-01",
      members: { name: "Anna", email: "anna@studio-nord.at", billing_name: "Studio Nord" },
      invoice_items: [
        { description: "Grundmiete AUFELD21 2026-08", quantity: 1, unit: "Monat", unit_price_net: 390, vat_rate: 20 },
      ],
    },
    {
      id: "demo-invoice-daniel",
      member_id: "demo-daniel",
      invoice_number: "A21-2026-0008",
      status: "final",
      issue_date: "2026-08-01",
      due_date: "2026-08-15",
      billing_month: "2026-08-01",
      members: { name: "Daniel", email: "daniel@beispiel.at", billing_name: "Daniel" },
      invoice_items: [{ description: "Nutzung AUFELD21 2026-08", quantity: 1, unit: "Monat", unit_price_net: 125, vat_rate: 20 }],
    },
    {
      id: "demo-invoice-slavin",
      member_id: "demo-slavin",
      invoice_number: "A21-2026-0009",
      status: "paid",
      issue_date: "2026-08-01",
      due_date: "2026-08-15",
      billing_month: "2026-08-01",
      paid_at: "2026-08-01T00:00:00.000Z",
      members: { name: "Slavin", email: "slavin@beispiel.at", billing_name: "Slavin" },
      invoice_items: [{ description: "Nutzung AUFELD21 2026-08", quantity: 1, unit: "Monat", unit_price_net: 125, vat_rate: 20 }],
    },
  ] : []);
  const [invoiceNoticeId, setInvoiceNoticeId] = useState<string | null>(null);
  const [generatingInvoices, setGeneratingInvoices] = useState(false);

  const [billingMember, setBillingMember] = useState<ManagedMember | null>(null);
  const [selectedDossierId, setSelectedDossierId] = useState("");
  const [deposits, setDeposits] = useState<Deposit[]>(demo ? [
    { member_id: "demo-member", agreed_amount: 0, received_amount: 0, returned_amount: 0, received_at: null, note: "Keine Kaution vereinbart" },
    { member_id: "demo-anna", agreed_amount: 780, received_amount: 780, returned_amount: 0, received_at: "2026-03-10", note: null },
    { member_id: "demo-lukas", agreed_amount: 720, received_amount: 500, returned_amount: 0, received_at: "2026-05-01", note: "Restbetrag offen" },
  ] : []);
  const [documents, setDocuments] = useState<MemberDocument[]>(demo ? [
    { id: "doc-1", member_id: "demo-member", document_type: "mietvertrag", title: "Mietvertrag AUFELD21", storage_path: "demo", visible_to_member: true, valid_until: null, created_at: "2026-01-01" },
    { id: "doc-2", member_id: "demo-member", document_type: "hausordnung", title: "Hausordnung - Version 2026", storage_path: "demo", visible_to_member: true, valid_until: null, created_at: "2026-01-01" },
  ] : []);
  const [depositMember, setDepositMember] = useState<ManagedMember | null>(null);
  const [accessInventory, setAccessInventory] = useState<AccessInventory[]>(demo ? [
    { member_id: "demo-anna", loxone_chip_count: 1, entrance_key_count: 0, office_key_count: 0, issued_at: "2026-08-01", note: "Loxone-Chip ausgegeben" },
    { member_id: "demo-romeo", loxone_chip_count: 1, entrance_key_count: 0, office_key_count: 0, issued_at: "2026-08-01", note: null },
  ] : []);
  const [accessMember, setAccessMember] = useState<ManagedMember | null>(null);

  useEffect(() => {
    if (!supabase) return;
    const db = supabase;
    let active = true;
    const { data } = db.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (event === 'SIGNED_OUT') {
        setMeetingUsage(null); setMeetingError('');
        setMonthlyUsedHours(0); setMonthlyBonusHours(0);
        setManagedMembers([]); setSelectedDossierId('');
      }
      if (event === "PASSWORD_RECOVERY") setPasswordSetup(true);
    });
    initializePortalAuth(db.auth, window.location.href, (url) => {
      window.history.replaceState(window.history.state, "", url);
    }).then((result) => {
      if (!active) return;
      setSession(result.session);
      setPasswordSetup(result.passwordSetup);
      setShowPasswordReset(Boolean(result.error));
      setAuthMessage(result.error ?? "");
      setSessionReady(true);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !sessionReady) return;
    const db = supabase;
    let active = true;
    async function loadMember() {
      if (!session?.user) {
        setMember(null);
        setAuthReady(true);
        return;
      }
      const { data } = await db
        .from("members")
        .select("id,email,name,role,plan,active")
        .eq("id", session.user.id)
        .maybeSingle();
      if (!active) return;
      if (!data || !data.active) {
        await db.auth.signOut();
        setAuthMessage("Diese E-Mail ist nicht für den Raumkalender freigeschaltet. Bitte wende dich an die Person, die den Space verwaltet.");
        setMember(null);
      } else {
        setMember(data);
      }
      setAuthReady(true);
    }
    loadMember();
    return () => {
      active = false;
    };
  }, [session, sessionReady, supabase]);

  const portalDialogOpen = Boolean(draft || selectedBooking || issueDraft || paymentDraft || contractDraft || inviteDraft || bonusTarget || billingMember || depositMember || accessMember);
  useDialogFocus(portalDialogOpen, draft ? 'booking-form' : selectedBooking ? 'booking-details' : 'other');

  const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: weekStart, end: weekEnd });
  const mobileDay = days[mobileDayOffset] ?? days[0];
  const cancellableBookings = bookings.filter((booking) => !bookingCancellationError(booking, member))
    .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  const includedHours = meetingUsage ? Number(meetingUsage.included_hours) : demo ? 12 : 0;
  const unlimitedMeeting = hasUnlimitedMeeting(meetingUsage);
  const availableHours = includedHours + monthlyBonusHours;
  const remainingHours = unlimitedMeeting ? Infinity : Math.max(availableHours - monthlyUsedHours, 0);
  const billableHours = unlimitedMeeting ? 0 : Math.max(monthlyUsedHours - availableHours, 0);
  const billableNet = (meetingUsage ? meetingUsage.billable : demo && member?.role !== 'employee') ? billableHours * extraMeetingHourNet : 0;
  const billingMembers = managedMembers.filter((item) => item.active && item.role !== "employee" && item.monthly_rent_net != null);
  const todayVienna = formatInTimeZone(new Date(), TZ, "yyyy-MM-dd");
  const draftCurrentMonth = draft?.date.slice(0, 7) === todayVienna.slice(0, 7);
  const draftRemainingHours = unlimitedMeeting ? Infinity : Math.max(availableHours - monthlyUsedHours + bookingHoursInMonth(editingBooking, todayVienna.slice(0, 7)), 0);
  const currentBillingMonth = formatInTimeZone(new Date(), TZ, "yyyy-MM-01");
  const monthlyGrossTarget = billingMembers.reduce((sum, item) => sum + Number(item.monthly_rent_net ?? 0) * 1.2, 0);
  const paidThisMonthGross = invoices.filter((invoice) => invoice.status === "paid" && invoice.paid_at && formatInTimeZone(invoice.paid_at, TZ, "yyyy-MM") === currentBillingMonth.slice(0, 7)).reduce((sum, invoice) => sum + invoiceGross(invoice), 0);
  const openInvoices = invoices.filter((invoice) => invoiceIsOpen(invoice, todayVienna));
  const openInvoiceGross = openInvoices.reduce((sum, invoice) => sum + invoiceGross(invoice), 0);
  const overdueInvoices = openInvoices.filter((invoice) => invoiceIsOverdue(invoice, todayVienna));
  const draftInvoices = invoices.filter((invoice) => invoice.status === "draft");
  const invoiceGroups = useMemo(() =>
    groupInvoices(invoices, managedMembers, invoiceFilter, todayVienna),
    [invoices, managedMembers, invoiceFilter, todayVienna]);
  const invoiceMonths = [...new Set(invoices.filter(i => i.status !== "cancelled").map(i => i.billing_month))].sort().reverse();
  const billedIds = new Set(invoices.filter(i => i.status !== "cancelled").map(i => i.member_id));
  const invoiceMembers = managedMembers.filter(m => billedIds.has(m.id));
  const missingBillingProfiles = billingMembers.filter((item) => !item.billing_address || item.monthly_rent_net == null || !item.contract_start);
  const tenantDepositIssues = billingMembers.filter((item) => item.role === "member" || item.role === "admin").filter((item) => {
    const deposit = deposits.find((entry) => entry.member_id === item.id);
    return !deposit || Number(deposit.received_amount) < Number(deposit.agreed_amount);
  });
  const totalUsedHours = [...new Map(managedMembers.map(item => [item.meetingAccountId ?? item.id, Number(item.usedHours)])).values()].reduce((sum, hours) => sum + hours, 0);
  const openIssueReports = issueReports.filter((item) => item.status === "open");
  const resolvedIssueReports = issueReports.filter((item) => item.status === "resolved");
  const invoiceNotice = invoiceNoticeId
    ? invoices.find((invoice) => invoice.id === invoiceNoticeId && invoice.member_id === member?.id) ?? null
    : null;
  const memberInvoices = invoices.filter((invoice) => invoice.member_id === member?.id && !["draft", "cancelled"].includes(invoice.status));
  const invoiceYears = [...new Set(memberInvoices.map((invoice) => invoice.billing_month.slice(0, 4)))].sort().reverse();
  const memberDocuments = documents.filter((item) => item.member_id === member?.id && item.visible_to_member && isOriginalDocument(item) && (member?.role === "member" || member?.role === "admin" || item.document_type !== "mietvertrag"));
  const memberOpenInvoices = openInvoices.filter(invoice => invoice.member_id === member?.id).sort(byDeadline);
  const nextOpenInvoice = memberOpenInvoices[0];
  const nextOpenStatus = nextOpenInvoice && invoiceStatus(nextOpenInvoice, todayVienna);
  const selectedDossier = managedMembers.find((item) => item.id === selectedDossierId);
  const dossierInvoices = selectedDossier
    ? invoices.filter((invoice) => invoice.member_id === selectedDossier.id && invoice.status !== "cancelled")
    : [];
  const dossierDocuments = selectedDossier
    ? documents.filter((document) => document.member_id === selectedDossier.id && isOriginalDocument(document))
    : [];
  const dossierDeposit = selectedDossier ? deposits.find((deposit) => deposit.member_id === selectedDossier.id) : undefined;
  const dossierAccess = selectedDossier ? accessInventory.find((entry) => entry.member_id === selectedDossier.id) : undefined;

  useEffect(() => {
    if (!member || !supabase) return;
    const db = supabase;
    let active = true;
    async function loadBookings() {
      setLoadingBookings(true);
      const utcStart = fromZonedTime(format(weekStart, "yyyy-MM-dd 00:00:00"), TZ);
      const utcEnd = fromZonedTime(format(addDays(weekStart, 7), "yyyy-MM-dd 00:00:00"), TZ);
      const { data, error } = await db
        .from("bookings")
        .select("id,member_id,start_at,end_at,note,members(name)")
        .lt("start_at", utcEnd.toISOString())
        .gt("end_at", utcStart.toISOString())
        .order("start_at");
      if (active) {
        if (!error) setBookings((data as Booking[]) ?? []);
        setLoadingBookings(false);
        if (error) setToast("Buchungen konnten gerade nicht geladen werden.");
      }
    }
    loadBookings();
    return () => {
      active = false;
    };
  }, [member, supabase, weekStart, revision]);

  useEffect(() => {
    if (!member || !supabase) return;
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const response = await fetch('/api/meeting-usage', { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, cache: 'no-store' });
      const result = await response.json();
      if (!response.ok || !result.usage) throw new Error(result.error || 'Meetingkontingent konnte nicht geladen werden.');
      if (!active) return;
      setMeetingUsage(result.usage); setMonthlyUsedHours(Number(result.usage.used_hours));
      setMonthlyBonusHours(Number(result.usage.bonus_hours)); setMeetingError('');
    }).catch(error => { if (active) setMeetingError(error.message); });
    return () => { active = false; };
  }, [member, supabase, bookings, revision]);

  useEffect(() => {
    if (!member || !supabase) return;
    let active = true;
    supabase
      .from("invoices")
      .select("id,member_id,invoice_number,status,issue_date,due_date,billing_month,paid_at,members!invoices_member_id_fkey(name,email),invoice_items(description,quantity,unit,unit_price_net,vat_rate)")
      .order("issue_date", { ascending: false })
      .then(({ data, error }) => {
        if (!active) return;
        if (data) {
          const loadedInvoices = data as unknown as Invoice[];
          setInvoices(loadedInvoices);
          setInvoiceNoticeId(null);
          if (member.role !== "employee") {
            const today = formatInTimeZone(new Date(), TZ, "yyyy-MM-dd");
            const latestAvailableInvoice = loadedInvoices
              .filter((invoice) =>
                invoice.member_id === member.id
                && invoice.status !== "draft"
                && invoice.status !== "cancelled"
                && invoice.issue_date <= today,
              )
              .sort((left, right) => right.issue_date.localeCompare(left.issue_date))[0];
            if (latestAvailableInvoice) {
              const storageKey = `aufeld21:last-seen-invoice:${member.id}`;
              setInvoiceNoticeId(
                readLocalStorage(storageKey) === latestAvailableInvoice.id
                  ? null
                  : latestAvailableInvoice.id,
              );
            }
          }
        }
        if (error) setToast("Die Rechnungen konnten nicht geladen werden. Bitte die Seite neu laden.");
      });
    return () => { active = false; };
  }, [member, supabase, revision]);

  function dismissInvoiceNotice(invoiceId: string) {
    if (!member) return;
    try { window.localStorage.setItem(`aufeld21:last-seen-invoice:${member.id}`, invoiceId); } catch { /* Private browsing can disable storage. */ }
    setInvoiceNoticeId(null);
  }

  useEffect(() => {
    if (!member || !supabase) return;
    Promise.all([
      supabase.from("member_deposits").select("member_id,agreed_amount,received_amount,returned_amount,received_at,note"),
      supabase.from("member_documents").select("id,member_id,document_type,title,storage_path,visible_to_member,valid_until,created_at").order("created_at", { ascending: false }),
      supabase.from("member_access_inventory").select("member_id,loxone_chip_count,entrance_key_count,office_key_count,issued_at,note"),
      supabase.from("space_documents").select("id,title,storage_path").eq("published", true).order("valid_from", { ascending: false }),
    ]).then(([depositResult, documentResult, accessResult, spaceResult]) => {
      if (depositResult.data) setDeposits(depositResult.data as Deposit[]);
      if (documentResult.data) setDocuments(documentResult.data as MemberDocument[]);
      if (accessResult.data) setAccessInventory(accessResult.data as AccessInventory[]);
      if (spaceResult.data) setSpaceDocuments(spaceResult.data);
    });
  }, [member, supabase, revision]);

  useEffect(() => {
    if (!member || member.role !== "admin" || !supabase) return;
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const response = await fetch('/api/admin/members', { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` }, cache: 'no-store' });
      const result = await response.json();
      if (!response.ok || !result.members) throw new Error(result.error || 'Personen konnten nicht geladen werden.');
      if (active) setManagedMembers(result.members);
    }).catch(error => { if (active) setToast(error.message); });
    return () => { active = false; };
  }, [member, supabase, bookings, revision]);

  useEffect(() => {
    if (!member || member.role !== "admin" || !supabase) return;
    supabase.from("billing_runs").select("started_at,finished_at,created_count,errors").order("started_at", { ascending: false }).limit(1).maybeSingle().then(({ data, error }) => {
      setBillingRunError(Boolean(error));
      if (data) setBillingRun(data);
    });
    supabase.from("issue_reports").select("id,member_id,category,note,status,created_at,members(name)").order("created_at", { ascending: false }).then(({ data }) => {
      if (data) setIssueReports(data as unknown as IssueReport[]);
    });
  }, [member, supabase, revision]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function sendMagicLink(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setSendingLink(true);
    setAuthMessage("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${window.location.origin}/portal`,
      },
    });
    setSendingLink(false);
    setAuthMessage(
      error
        ? "Diese E-Mail ist nicht freigeschaltet oder der Link konnte nicht gesendet werden."
        : "Magic Link gesendet. Bitte öffne deine E-Mail – du kannst dieses Fenster offen lassen.",
    );
  }

  async function signInWithPassword(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setAuthBusy(true);
    setAuthMessage("");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    setAuthBusy(false);
    if (error) setAuthMessage("E-Mail-Adresse oder Passwort ist nicht richtig.");
  }

  async function sendPasswordReset(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !email.trim()) {
      setAuthMessage("Bitte gib zuerst deine E-Mail-Adresse ein.");
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/portal?setup=password`,
    });
    setAuthBusy(false);
    setAuthMessage(
      error
        ? "Der Reset-Link konnte gerade nicht gesendet werden. Bitte warte kurz und versuche es erneut."
        : "E-Mail angefordert. Öffne jetzt die neueste Mail von AUFELD21 und klicke darin auf „Reset password“. Erst dort legst du dein neues Passwort fest. Bitte prüfe auch den Spam-Ordner.",
    );
  }

  async function saveNewPassword(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    if (newPassword.length < 8) {
      setAuthMessage("Das Passwort muss mindestens 8 Zeichen lang sein.");
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setAuthBusy(false);
    if (error) {
      setAuthMessage("Das Passwort konnte nicht gespeichert werden. Öffne den Einladungs- oder Reset-Link bitte erneut.");
      return;
    }
    setPasswordSetup(false);
    setNewPassword("");
    window.history.replaceState({}, "", window.location.pathname);
    setToast("Dein Passwort wurde gespeichert.");
  }

  function openNextBooking() {
    let day = toZonedTime(new Date(), TZ);
    let minutes = Math.max(START_HOUR * 60, Math.ceil((day.getHours() * 60 + day.getMinutes() + 1) / 30) * 30);
    if (minutes >= END_HOUR * 60) { day = addDays(day, 1); minutes = START_HOUR * 60; }
    openBooking(day, `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);
  }

  function openBooking(day: Date, time: string) {
    if (bookingDrag.suppressClick()) return;
    setEditingBooking(null);
    const [hour, minute] = time.split(":").map(Number);
    const endMinutes = Math.min(hour * 60 + minute + 60, END_HOUR * 60);
    setFormError("");
    setDraft({
      date: format(day, "yyyy-MM-dd"),
      start: time,
      end: `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`,
      note: "",
    });
  }

  function openEditBooking(booking: Booking, nextDraft = bookingDraft(booking)) {
    const blocked = bookingEditError(booking, member);
    if (blocked) { setToast(blocked); return; }
    setSelectedBooking(null);
    setConfirmCancellation(false);
    setFormError("");
    setEditingBooking(booking);
    setDraft(nextDraft);
  }

  function closeBookingForm() {
    if (savingBooking.current) return;
    setDraft(null);
    setEditingBooking(null);
    setFormError("");
  }

  async function saveBooking(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || !member || savingBooking.current) return;
    savingBooking.current = true;
    setSaving(true);
    setFormError("");
    try {
    if (editingBooking) {
      const blocked = bookingEditError(editingBooking, member);
      if (blocked) throw new Error(blocked);
    }
    const values = bookingValues(draft);
    const start = new Date(values.start_at);
    const end = new Date(values.end_at);
    const requestedHours = (end.getTime() - start.getTime()) / 3_600_000;
    const bookingMonth = formatInTimeZone(start, TZ, "yyyy-MM");
    const currentMonth = formatInTimeZone(new Date(), TZ, "yyyy-MM");
    if (!unlimitedMeeting && member.role === "employee" && (demo || meetingUsage) && bookingMonth === currentMonth && monthlyUsedHours - bookingHoursInMonth(editingBooking, currentMonth) + requestedHours > availableHours) {
      throw new Error(`Dein Monatskontingent reicht für diese Buchung nicht aus. Verfügbar sind noch ${draftRemainingHours.toLocaleString("de-AT")} Stunden. Bitte wende dich für Bonusstunden an Roland.`);
    }
    let saved: Booking;
    if (!supabase) {
      saved = {
        id: editingBooking?.id ?? crypto.randomUUID(),
        member_id: member.id,
        ...values,
        members: { name: member.name },
      };
      const overlaps = bookings.some(
        (item) => item.id !== editingBooking?.id && new Date(item.start_at) < end && new Date(item.end_at) > start,
      );
      if (overlaps) throw new Error("Der Raum ist in diesem Zeitraum schon gebucht.");
      setMonthlyUsedHours((current) => Math.max(0, current - bookingHoursInMonth(editingBooking, currentMonth) + bookingHoursInMonth(saved, currentMonth)));
    } else if (editingBooking) {
      saved = await updateOwnBooking(supabase, editingBooking, member, draft);
    } else {
      const { data, error } = await supabase
      .from("bookings")
      .insert({ member_id: member.id, ...values })
      .select("id,member_id,start_at,end_at,note,members(name)")
      .single();
      if (error) throw new Error(bookingSaveError(error));
      saved = data as Booking;
    }
    setBookings((current) =>
      [...current.filter(item => item.id !== saved.id), saved].sort((a, b) => a.start_at.localeCompare(b.start_at)),
    );
    setWeekStart(startOfWeek(toZonedTime(start, TZ), { weekStartsOn: 1 }));
    setMobileDayOffset((toZonedTime(start, TZ).getDay() + 6) % 7);
    setView("calendar");
    setDraft(null);
    setEditingBooking(null);
    setToast(editingBooking ? "Buchung geändert. Einträge in Google Kalender bitte separat aktualisieren." : "Der Raum ist gebucht.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Die Buchung konnte nicht gespeichert werden.");
      refreshPortal();
    } finally {
      savingBooking.current = false;
      setSaving(false);
    }
  }

  function openBookingDetails(booking: Booking, confirm = false) {
    if (bookingDrag.suppressClick()) return;
    setCancellationError("");
    setConfirmCancellation(confirm);
    setSelectedBooking(booking);
  }

  function closeBookingDetails() {
    if (cancellationInFlight.current) return;
    setSelectedBooking(null);
    setConfirmCancellation(false);
    setCancellationError("");
  }

  async function cancelBooking(booking: Booking) {
    if (cancellationInFlight.current) return;
    const blocked = bookingCancellationError(booking, member);
    if (blocked) { setCancellationError(blocked); return; }
    cancellationInFlight.current = true;
    setCancellingBooking(true);
    setCancellationError("");
    try {
      if (supabase) await cancelOwnBooking(supabase, booking, member);
      setBookings((current) => current.filter((item) => item.id !== booking.id));
      if (!supabase && formatInTimeZone(booking.start_at, TZ, "yyyy-MM") === formatInTimeZone(new Date(), TZ, "yyyy-MM")) {
        setMonthlyUsedHours((current) =>
          Math.max(current - (new Date(booking.end_at).getTime() - new Date(booking.start_at).getTime()) / 3_600_000, 0),
        );
      }
      // The usage effect reloads the authoritative shared monthly quota when
      // bookings change. Do not alter invoices or optimistically credit other months.
      setSelectedBooking(null);
      setConfirmCancellation(false);
      setToast(supabase ? "Buchung storniert. Der Termin ist wieder frei." : "Demo-Buchung storniert. Der Termin ist wieder frei.");
    } catch (error) {
      setCancellationError(error instanceof Error ? error.message : "Die Buchung konnte nicht storniert werden. Bitte versuche es erneut.");
    } finally {
      cancellationInFlight.current = false;
      setCancellingBooking(false);
    }
  }

  async function submitIssue(event: React.FormEvent) {
    event.preventDefault();
    if (!issueDraft || !member) return;
    setSendingIssue(true);
    setIssueError("");
    if (!supabase) {
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      const newReport: IssueReport = {
        id: crypto.randomUUID(),
        member_id: member.id,
        category: issueDraft.category,
        note: issueDraft.note.trim() || null,
        status: "open",
        created_at: new Date().toISOString(),
        members: { name: member.name },
      };
      setIssueReports((current) => [newReport, ...current]);
      setSendingIssue(false);
      setIssueDraft(null);
      setToast("Danke! Deine Meldung wurde aufgenommen.");
      return;
    }
    const { error } = await supabase.from("issue_reports").insert({
      member_id: member.id,
      category: issueDraft.category,
      note: issueDraft.note.trim() || null,
    });
    setSendingIssue(false);
    if (error) {
      setIssueError("Die Meldung konnte gerade nicht gesendet werden. Bitte versuche es noch einmal.");
      return;
    }
    setIssueDraft(null);
    refreshPortal();
    setToast("Danke! Deine Meldung wurde aufgenommen.");
  }

  async function updateIssueStatus(report: IssueReport, status: IssueReport["status"]) {
    if (supabase) {
      const { error } = await supabase.from("issue_reports").update({ status }).eq("id", report.id);
      if (error) {
        setToast("Der Status der Meldung konnte nicht geändert werden.");
        return;
      }
    }
    setIssueReports((current) => current.map((item) => item.id === report.id ? { ...item, status } : item));
    setToast(status === "resolved" ? "Meldung als erledigt markiert." : "Meldung wieder geöffnet.");
  }

  async function grantBonusHours(event: React.FormEvent) {
    event.preventDefault();
    if (!bonusTarget || !member) return;
    const hours = Number(bonusAmount);
    if (!Number.isFinite(hours) || hours <= 0 || hours % 0.5 !== 0) return;
    if (supabase) {
      const { error } = await supabase.from("quota_adjustments").insert({
        member_id: bonusTarget.id,
        hours,
        valid_month: format(toZonedTime(new Date(), TZ), "yyyy-MM-01"),
        reason: "Admin-Gutschrift",
        granted_by: member.id,
      });
      if (error) {
        setToast("Die Gutschrift konnte nicht gespeichert werden.");
        return;
      }
    }
    setManagedMembers((current) =>
      current.map((item) =>
        item.id === bonusTarget.id ? { ...item, bonusHours: item.bonusHours + hours } : item,
      ),
    );
    if (bonusTarget.id === member.id) setMonthlyBonusHours((current) => current + hours);
    if (supabase) refreshPortal();
    setBonusTarget(null);
    setToast(`${hours.toLocaleString("de-AT")} Bonusstunden für ${bonusTarget.name} gutgeschrieben.`);
  }

  async function inviteMember(event: React.FormEvent) {
    event.preventDefault();
    if (!inviteDraft) return;
    setInviting(true);
    setInviteError("");
    if (!supabase) {
      setManagedMembers((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          email: inviteDraft.email.trim().toLowerCase(),
          name: inviteDraft.name.trim(),
          role: inviteDraft.role,
          plan: "pro",
          meetingPackage: inviteDraft.package ?? 'pro',
          includedHours: packages[inviteDraft.package ?? 'pro'].hours,
          active: true,
          usedHours: 0,
          bonusHours: 0,
        },
      ]);
      setInviting(false);
      setInviteDraft(null);
      setToast(inviteDraft.role === "employee" ? "Demo-Mitarbeiter wurde angelegt." : inviteDraft.role === "partner" ? "Demo-Nutzungspartner wurde angelegt." : "Demo-Mieter wurde angelegt.");
      return;
    }
    const { data: sessionData } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/members", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session?.access_token ?? ""}`,
      },
      body: JSON.stringify(inviteDraft),
    });
    const result = await response.json().catch(() => ({}));
    setInviting(false);
    if (!response.ok) {
      setInviteError(result.error ?? "Die Einladung konnte nicht versendet werden.");
      return;
    }
    setInviteDraft(null);
    setToast("Persönlicher Zugang angelegt. Der Login-Link wurde versendet.");
  }

  async function downloadInvoice(invoice: Invoice) {
    if (!supabase) {
      const { createInvoicePdf } = await import("@/lib/invoices/pdf");
      const bytes = await createInvoicePdf({
        number: invoice.invoice_number ?? "ENTWURF",
        issueDate: new Date(invoice.issue_date).toLocaleDateString("de-AT"),
        dueDate: new Date(invoice.due_date).toLocaleDateString("de-AT"),
        servicePeriod: new Date(invoice.billing_month).toLocaleDateString("de-AT", { month: "long", year: "numeric" }),
        recipientName: invoice.members?.billing_name ?? invoice.members?.name ?? member?.name ?? "Mitglied",
        recipientAddress: "Musterstrasse 12\n4050 Traun, Oesterreich",
        items: invoice.invoice_items.map((item) => ({
          description: item.description,
          quantity: Number(item.quantity),
          unit: item.unit,
          unitPriceNet: Number(item.unit_price_net),
          vatRate: Number(item.vat_rate),
        })),
      });
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `Rechnung-${invoice.invoice_number ?? "Entwurf"}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
      return;
    }
    const { data } = await supabase.auth.getSession();
    const response = await fetch(`/api/invoices/${invoice.id}/pdf`, {
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    }).catch(() => null);
    if (!response?.ok) {
      setToast("Die Rechnung konnte nicht heruntergeladen werden.");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `Rechnung-${invoice.invoice_number ?? "Entwurf"}.pdf`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function prepareInvoiceEmail(invoice: Invoice) {
    const recipient = invoice.members?.email ?? "";
    const number = invoice.invoice_number ?? "AUFELD21 Rechnung";
    const subject = `AUFELD21 · Rechnung ${number}`;
    const body = `Hallo ${invoice.members?.name ?? ""},\n\nim Anhang findest du die Rechnung ${number} über ${invoiceGross(invoice).toLocaleString("de-AT", { style: "currency", currency: "EUR" })}.\n\nLiebe Grüße\nRoland\nAUFELD21`;
    window.location.href = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  async function generateMonthlyInvoices() {
    if (!member) return;
    setGeneratingInvoices(true);
    if (!supabase) {
      await new Promise((resolve) => window.setTimeout(resolve, 450));
      setGeneratingInvoices(false);
      setToast("Die Demo-Monatsrechnungen wurden erstellt.");
      return;
    }
    const { data } = await supabase.auth.getSession();

    const response = await fetch("/api/admin/invoices/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.session?.access_token ?? ""}`,
      },
      body: JSON.stringify({}),
    }).catch(() => null);
    if (!response) {
      setGeneratingInvoices(false);
      refreshPortal();
      setToast("Verbindung unterbrochen. Bitte erneut prüfen; vorhandene Rechnungen werden nicht doppelt erstellt.");
      return;
    }
    const result = await response.json().catch(() => ({}));
    setGeneratingInvoices(false);
    refreshPortal();
    if (response.ok && supabase) {
      const { data: refreshedInvoices } = await supabase
        .from("invoices")
        .select("id,member_id,invoice_number,status,issue_date,due_date,billing_month,paid_at,members!invoices_member_id_fkey(name,email),invoice_items(description,quantity,unit,unit_price_net,vat_rate)")
        .order("issue_date", { ascending: false });
      if (refreshedInvoices) setInvoices(refreshedInvoices as unknown as Invoice[]);
    }
    setToast(response.ok ? `${result.created} fertige Rechnungen erstellt, ${result.skipped} bereits vorhanden oder nicht fällig.` : result.error ?? "Erstellung fehlgeschlagen.");
  }

  async function finalizeInvoice(invoice: Invoice) {
    if (!supabase) {
      const number = `A21-${new Date().getFullYear()}-${String(invoices.filter((item) => item.invoice_number).length + 8).padStart(4, "0")}`;
      setInvoices((current) => current.map((item) => item.id === invoice.id ? { ...item, status: "final", invoice_number: number } : item));
      setToast(`Rechnung ${number} finalisiert.`);
      return;
    }
    const { data, error } = await supabase.rpc("finalize_invoice", { target_invoice_id: invoice.id });
    if (error) {
      setToast("Die Rechnung konnte nicht finalisiert werden.");
      return;
    }
    setInvoices((current) => current.map((item) => item.id === invoice.id ? { ...item, status: "final", invoice_number: data } : item));
    setToast(`Rechnung ${data} finalisiert.`);
  }

  async function markInvoicePaid(event: React.FormEvent) {
    event.preventDefault();
    if (!paymentDraft || savingPayment) return;
    const { invoice, paidOn } = paymentDraft;
    setSavingPayment(true);
    setPaymentError("");
    try {
      if (supabase) {
        const { error } = await supabase.rpc("mark_invoice_paid", { target_invoice_id: invoice.id, target_paid_on: paidOn });
        if (error) throw error;
      }
      const paidAt = fromZonedTime(`${paidOn} 00:00:00`, TZ).toISOString();
      setInvoices(current => current.map(item => item.id === invoice.id ? { ...item, status: "paid", paid_at: paidAt } : item));
      setPaymentDraft(null);
      setToast(`Zahlung für ${invoice.invoice_number} am ${formatInTimeZone(paidAt, TZ, "dd.MM.yyyy")} gespeichert.`);
    } catch {
      setPaymentError("Zahlung nicht bestätigt. Bitte den aktuellen Rechnungsstatus prüfen, bevor du es erneut versuchst.");
    } finally {
      setSavingPayment(false);
      refreshPortal();
    }
  }

  async function undoInvoicePayment(invoice: Invoice) {
    if (!window.confirm(`Zahlung für ${invoice.invoice_number} wirklich zurücksetzen?`)) return;
    if (supabase) {
      const { error } = await supabase.rpc("undo_invoice_payment", { target_invoice_id: invoice.id });
      if (error) { setToast("Die Zahlung konnte nicht zurückgesetzt werden."); return; }
    }
    setInvoices((current) => current.map((item) => item.id === invoice.id ? { ...item, status: "final", paid_at: null } : item));
    setToast("Zahlung zurückgesetzt. Die Rechnung ist wieder offen.");
  }

  async function cancelInvoice(invoice: Invoice) {
    if (!window.confirm(`Rechnung ${invoice.invoice_number ?? "Entwurf"} wirklich stornieren?`)) return;
    if (supabase) {
      const { error } = await supabase.rpc("cancel_invoice", { target_invoice_id: invoice.id });
      if (error) { setToast("Die Rechnung konnte nicht storniert werden."); return; }
    }
    setInvoices((current) => current.map((item) => item.id === invoice.id ? { ...item, status: "cancelled" } : item));
    setToast("Rechnung storniert.");
  }

  async function toggleMemberActive(target: ManagedMember) {
    const nextActive = !target.active;
    if (!nextActive && !window.confirm(`${target.name} wirklich deaktivieren? Der Login wird sofort gesperrt.`)) return;
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/admin/members", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
        body: JSON.stringify({ id: target.id, active: nextActive }),
      });
      if (!response.ok) { setToast("Der Zugangsstatus konnte nicht geändert werden."); return; }
    }
    setManagedMembers((current) => current.map((item) => item.id === target.id ? { ...item, active: nextActive } : item));
    setToast(nextActive ? `${target.name} ist wieder aktiv.` : `${target.name} wurde deaktiviert.`);
  }

  async function sendMemberPasswordReset(target: ManagedMember) {
    if (!target.active) {
      setToast("Der Zugang ist deaktiviert. Aktiviere ihn zuerst wieder.");
      return;
    }
    if (!window.confirm(`Passwort-Link an ${target.email} senden?`)) return;
    if (!supabase) {
      setToast(`Passwort-Link an ${target.email} versendet.`);
      return;
    }

    setPasswordResetMemberId(target.id);
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/admin/members/password-reset", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session?.access_token ?? ""}`,
        },
        body: JSON.stringify({ memberId: target.id }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setToast(result.error ?? "Der Passwort-Link konnte nicht versendet werden.");
        return;
      }
      setToast(`Passwort-Link an ${target.email} versendet.`);
    } catch {
      setToast("Der Passwort-Link konnte wegen eines Verbindungsfehlers nicht versendet werden.");
    } finally {
      setPasswordResetMemberId(null);
    }
  }

  async function saveBillingMember(event: React.FormEvent) {
    event.preventDefault();
    if (!billingMember) return;
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const response = await fetch("/api/admin/members", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session?.access_token ?? ""}`,
        },
        body: JSON.stringify({
          id: billingMember.id,
          office_name: billingMember.office_name || null,
          billing_name: billingMember.billing_name || null,
          billing_address: billingMember.billing_address || null,
          billing_uid: billingMember.billing_uid || null,
          monthly_rent_net: billingMember.monthly_rent_net ?? null,
          contract_start: billingMember.contract_start || null,
          contract_end: billingMember.contract_end || null,
        }),
      });
      if (!response.ok) {
        setToast("Abrechnungsdaten konnten nicht gespeichert werden.");
        return;
      }
    }
    setManagedMembers((current) => current.map((item) => item.id === billingMember.id ? billingMember : item));
    setBillingMember(null);
    setToast("Abrechnungsdaten gespeichert.");
  }

  async function saveDeposit(event: React.FormEvent) {
    event.preventDefault();
    if (!depositMember || !member) return;
    const current = deposits.find((item) => item.member_id === depositMember.id) ?? { member_id: depositMember.id, agreed_amount: 0, received_amount: 0, returned_amount: 0, received_at: null, note: null };
    if (supabase) {
      const { error } = await supabase.from("member_deposits").upsert({ ...current, updated_by: member.id, updated_at: new Date().toISOString() });
      if (error) { setToast("Kaution konnte nicht gespeichert werden."); return; }
    }
    setDeposits((items) => [...items.filter((item) => item.member_id !== current.member_id), current]);
    setDepositMember(null);
    setToast("Kaution gespeichert.");
  }

  async function saveAccessInventory(event: React.FormEvent) {
    event.preventDefault();
    if (!accessMember) return;
    const current = accessInventory.find((item) => item.member_id === accessMember.id) ?? {
      member_id: accessMember.id,
      loxone_chip_count: 0,
      entrance_key_count: 0,
      office_key_count: 0,
      issued_at: null,
      note: null,
    };
    if (supabase) {
      const { error } = await supabase.from("member_access_inventory").upsert({ ...current, updated_at: new Date().toISOString() });
      if (error) { setToast("Schlüssel und Chips konnten nicht gespeichert werden. Bitte Migration 010 prüfen."); return; }
    }
    setAccessInventory((items) => [...items.filter((item) => item.member_id !== current.member_id), current]);
    setAccessMember(null);
    setToast("Schlüssel und Chips gespeichert.");
  }

  async function uploadMemberDocument(target: ManagedMember, file: File, type: MemberDocument["document_type"]) {
    if (!member || (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf"))) { setToast("Bitte ausschließlich PDF-Dateien auswählen."); return; }
    const safeFileName = file.name.replace(/[^A-Za-z0-9._-]/g, "-");
    const record: MemberDocument = { id: crypto.randomUUID(), member_id: target.id, document_type: type, title: file.name.replace(/\.pdf$/i, ""), storage_path: `${target.id}/originale/${crypto.randomUUID()}-${safeFileName}`, visible_to_member: true, valid_until: null, created_at: new Date().toISOString() };
    if (supabase) {
      const upload = await supabase.storage.from("member-documents").upload(record.storage_path, file, { contentType: "application/pdf" });
      if (upload.error) { setToast("Dokument konnte nicht hochgeladen werden."); return; }
      const { error } = await supabase.from("member_documents").insert({ ...record, uploaded_by: member.id });
      if (error) { await supabase.storage.from("member-documents").remove([record.storage_path]); setToast("Dokument konnte nicht gespeichert werden."); return; }
    }
    setDocuments((items) => [record, ...items]);
    setToast(`${record.title} wurde sicher hinterlegt.`);
  }

  async function generateContract(event: React.FormEvent) {
    event.preventDefault();
    if (!contractDraft || !supabase) return;
    setGeneratingContract(true);
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/contracts/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify({
        memberId: contractDraft.member.id,
        representative: contractDraft.representative,
        companyRegister: contractDraft.companyRegister,
        phone: contractDraft.phone,
        officeArea: contractDraft.officeArea,
        contractEnd: contractDraft.contractEnd,
      }),
    });
    setGeneratingContract(false);
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      setToast(result.error ?? "Der Vertragsentwurf konnte nicht erstellt werden.");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `Nutzungsvereinbarung-${contractDraft.member.name.replace(/[^A-Za-z0-9-]/g, "-")}-Entwurf.pdf`;
    anchor.click();
    URL.revokeObjectURL(url);
    const { data: refreshedDocuments } = await supabase.from("member_documents").select("id,member_id,document_type,title,storage_path,visible_to_member,valid_until,created_at").order("created_at", { ascending: false });
    if (refreshedDocuments) setDocuments(refreshedDocuments as MemberDocument[]);
    setManagedMembers((items) => items.map((item) => item.id === contractDraft.member.id ? { ...item, contract_end: contractDraft.contractEnd } : item));
    setContractDraft(null);
    setToast("Vertragsentwurf erstellt, heruntergeladen und in der Mieterakte abgelegt.");
  }

  async function downloadMemberDocument(document: Pick<MemberDocument, "title" | "storage_path">) {
    if (!supabase) { setToast("Der Dokumentdownload wird mit Supabase Storage aktiv."); return; }
    const { data, error } = await supabase.storage.from("member-documents").download(document.storage_path);
    if (error) { setToast("Dokument konnte nicht geöffnet werden."); return; }
    const url = URL.createObjectURL(data);
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = document.title + ".pdf";
    window.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  if (!authReady || !sessionReady) {
    return (
      <main className="grid min-h-screen place-items-center bg-stone-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-stone-200 border-t-emerald-700" aria-label="Laden" />
      </main>
    );
  }

  if (passwordSetup && session) {
    return (
      <main className="grid min-h-screen place-items-center bg-stone-50 px-5">
        <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 shadow-sm sm:p-9">
          <div className="mb-8 grid h-14 w-14 place-items-center rounded-2xl bg-[#17231c] text-sm font-black text-[#c9ff70] shadow-sm">A21</div>
          <p className="mb-2 text-sm font-bold tracking-[0.12em] text-emerald-700">AUFELD21</p>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900">Passwort festlegen</h1>
          <p className="mt-3 leading-7 text-stone-600">Wähle ein persönliches Passwort für deinen zukünftigen Zugang.</p>
          <form onSubmit={saveNewPassword} className="mt-8 space-y-4">
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-stone-700">Neues Passwort</span>
              <input type="password" required minLength={8} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none transition focus:border-emerald-700 focus:ring-3 focus:ring-emerald-700/10" />
              <span className="mt-2 block text-xs text-stone-500">Mindestens 8 Zeichen.</span>
            </label>
            <button className="h-13 w-full rounded-xl bg-emerald-700 px-5 font-medium text-white transition hover:bg-emerald-800 disabled:opacity-60" disabled={authBusy}>{authBusy ? "Wird gespeichert …" : "Passwort speichern"}</button>
          </form>
          {authMessage && <p className="mt-5 rounded-xl bg-stone-100 p-4 text-sm leading-6 text-stone-700" role="status">{authMessage}</p>}
        </section>
      </main>
    );
  }

  if (!member) {
    return (
      <main className="grid min-h-screen place-items-center bg-stone-50 px-5">
        <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 shadow-sm sm:p-9">
          <div className="mb-8 grid h-14 w-14 place-items-center rounded-2xl bg-[#17231c] text-sm font-black text-[#c9ff70] shadow-sm">
            A21
          </div>
          <p className="mb-2 text-sm font-bold tracking-[0.12em] text-emerald-700">AUFELD21</p>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900">{showPasswordReset ? "Passwort zurücksetzen" : "Dein Raum. Deine Zeit."}</h1>
          <p className="mt-3 leading-7 text-stone-600">{showPasswordReset ? "Gib deine freigeschaltete E-Mail-Adresse ein. Wir senden dir einen sicheren Link zum Festlegen eines neuen Passworts." : "Schnell anmelden und den Meetingraum buchen."}</p>
          {showPasswordReset ? (
            <form onSubmit={sendPasswordReset} className="mt-8 space-y-4">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-700">E-Mail-Adresse</span>
                <input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="du@beispiel.at" className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none transition focus:border-emerald-700 focus:ring-3 focus:ring-emerald-700/10" />
              </label>
              <button className="h-13 w-full rounded-xl bg-emerald-700 px-5 font-medium text-white transition hover:bg-emerald-800 disabled:opacity-60" disabled={authBusy}>{authBusy ? "Link wird gesendet …" : "Reset-Link senden"}</button>
              {authMessage && <p className="rounded-xl bg-stone-100 p-4 text-sm leading-6 text-stone-700" role="status">{authMessage}</p>}
              <button type="button" onClick={() => { setShowPasswordReset(false); setAuthMessage(""); }} className="min-h-11 w-full text-sm font-medium text-stone-600 hover:text-stone-900">Zurück zur Anmeldung</button>
            </form>
          ) : <><form onSubmit={signInWithPassword} className="mt-8 space-y-4">
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-stone-700">E-Mail-Adresse</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="du@beispiel.at"
                className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none transition focus:border-emerald-700 focus:ring-3 focus:ring-emerald-700/10"
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-stone-700">Passwort</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none transition focus:border-emerald-700 focus:ring-3 focus:ring-emerald-700/10"
              />
            </label>
            <button className="h-13 w-full rounded-xl bg-emerald-700 px-5 font-medium text-white transition hover:bg-emerald-800 disabled:opacity-60" disabled={authBusy}>
              {authBusy ? "Wird angemeldet …" : "Anmelden"}
            </button>
          </form>
          <button type="button" onClick={() => { setShowPasswordReset(true); setShowMagicLink(false); setAuthMessage(""); }} disabled={authBusy} className="mt-4 min-h-11 w-full text-sm font-medium text-emerald-800 hover:text-emerald-950 disabled:opacity-60">Passwort vergessen?</button>
          <div className="mt-5 border-t border-stone-200 pt-5">
            <button type="button" onClick={() => setShowMagicLink((value) => !value)} className="min-h-11 w-full text-sm font-medium text-stone-500 hover:text-stone-800">{showMagicLink ? "Magic Link ausblenden" : "Alternativ mit Magic Link anmelden"}</button>
            {showMagicLink && (
              <form onSubmit={sendMagicLink} className="mt-3">
                <button className="h-12 w-full rounded-xl border border-stone-300 bg-white px-5 font-medium text-stone-800 transition hover:bg-stone-50 disabled:opacity-60" disabled={sendingLink}>{sendingLink ? "Wird gesendet …" : "Magic Link senden"}</button>
              </form>
            )}
          </div>
          {authMessage && (
            <p className="mt-5 rounded-xl bg-stone-100 p-4 text-sm leading-6 text-stone-700" role="status">
              {authMessage}
            </p>
          )}
          </>}
          <p className="mt-7 text-xs leading-5 text-stone-500">Nur freigeschaltete Mitglieder können sich anmelden.</p>
        </section>
      </main>
    );
  }

  const navigationItems = portalNavigation(member.role);
  const bottomNavigation = (
    <nav className="mt-6 grid grid-cols-2 gap-2 md:hidden" aria-label="Weitere Portalnavigation">
      {navigationItems.map(item => (
        <button key={item.view} onClick={() => setView(item.view)} aria-current={view === item.view ? "page" : undefined}
          className={`min-h-12 rounded-xl px-2 py-3 text-sm font-semibold ${view === item.view ? "bg-[#17231c] text-white" : "bg-white text-stone-700 shadow-sm"}`}>
          {item.label}
        </button>
      ))}
    </nav>
  );

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,_#ecfdf5_0,_#fafaf9_28rem)] text-stone-900 max-xl:[&_input]:text-base max-xl:[&_select]:text-base max-xl:[&_textarea]:text-base">
      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/88 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-[#17231c] text-sm font-black tracking-tight text-[#c9ff70] shadow-sm">A21</div>
            <div className="hidden min-w-0 min-[440px]:block">
              <p className="text-lg font-bold tracking-[-0.04em]">AUFELD<span className="text-emerald-700">21</span></p>
              <p className="hidden max-w-40 truncate text-xs text-stone-500 sm:block">Meetingraum · Hallo {member.name}</p>
            </div>
          </div>
          <nav className="hidden shrink-0 items-center rounded-xl bg-stone-100 p-1 xl:flex" aria-label="Hauptnavigation">
            {navigationItems.map(item => (
              <button key={item.view} onClick={() => setView(item.view)} aria-current={view === item.view ? "page" : undefined}
                className={`flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium transition ${view === item.view ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900"}`}>
                {item.label}
                {item.view === "invoices" && nextOpenStatus && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${nextOpenStatus.badge}`} aria-label={`${memberOpenInvoices.length} offene Rechnungen`}>{memberOpenInvoices.length}</span>}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {member.role === "admin" && (
              <button
                onClick={() => { setView("admin"); setAdminTab("issues"); }}
                className={`relative grid h-11 w-11 place-items-center rounded-xl border transition ${openIssueReports.length ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100" : "border-stone-200 bg-white text-stone-600 hover:bg-stone-100"}`}
                aria-label={openIssueReports.length ? `${openIssueReports.length} offene Meldungen anzeigen` : "Meldungen anzeigen"}
                title={openIssueReports.length ? `${openIssueReports.length} offene Meldungen` : "Keine offenen Meldungen"}
              >
                <Bell size={18} />
                {openIssueReports.length > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 grid min-h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
                    {openIssueReports.length > 9 ? "9+" : openIssueReports.length}
                  </span>
                )}
              </button>
            )}
            <button
              onClick={() => {
                setView("calendar");
                openNextBooking();
              }}
              className="flex h-11 items-center gap-2 rounded-xl bg-emerald-700 px-3 text-sm font-medium text-white hover:bg-emerald-800 sm:px-4"
              aria-label="Meetingraum buchen"
            >
              <Plus size={18} />
              <span>Buchen</span>
            </button>
            <button
              onClick={async () => { if (supabase) { await disconnectPushBeforeLogout(supabase); await supabase.auth.signOut(); } }}
              className="grid h-11 w-11 place-items-center rounded-xl border border-stone-200 bg-white text-stone-600 hover:bg-stone-100"
              aria-label="Abmelden"
              title="Abmelden"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
        <nav className={`mx-auto grid max-w-[1500px] gap-1 px-4 pb-2 sm:flex sm:justify-center sm:px-6 xl:hidden ${navigationItems.length > 4 ? "grid-cols-3" : "grid-cols-2"}`} aria-label="Hauptnavigation mobil">
          {navigationItems.map(item => (
            <button key={item.view} onClick={() => setView(item.view)} aria-current={view === item.view ? "page" : undefined}
              className={`flex min-h-11 min-w-0 flex-wrap items-center justify-center gap-1 rounded-xl px-1 py-2 text-sm font-semibold sm:flex-1 ${view === item.view ? "bg-[#17231c] text-white" : "text-stone-600 hover:bg-stone-100"}`}>
              {item.label}
              {item.view === "invoices" && nextOpenStatus && <span className={`rounded-full px-1.5 py-0.5 text-xs font-semibold ${nextOpenStatus.badge}`} aria-label={`${memberOpenInvoices.length} offene Rechnungen`}>{memberOpenInvoices.length}</span>}
            </button>
          ))}
        </nav>
      </header>

      {member.active && (demo || session?.user.id === member.id) && <ChristmasAnnouncement
        key={member.id} memberId={member.id} supabase={supabase}
        blocked={portalDialogOpen} showCard={view === "dashboard"}
      />}

      {view === "dashboard" && (
        <section className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 sm:py-10">
          {demo && (
            <div className="mb-6 flex items-center justify-between gap-4 rounded-2xl border border-lime-200 bg-lime-50 px-4 py-3 text-sm text-lime-950">
              <span><strong>Lokale Vorschau</strong> · Anwesenheit und Buchungen sind Demo-Daten.</span>
              <span className="hidden rounded-full bg-white px-3 py-1 text-xs font-semibold sm:inline">Demo-Modus</span>
            </div>
          )}

          {member.role !== "employee" && invoiceNotice && !invoiceIsOpen(invoiceNotice, todayVienna) && (
            <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-emerald-950 shadow-sm sm:flex-row sm:items-center sm:px-5" role="status">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-700 text-white"><FileText size={21} /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Neue Rechnung verfügbar</span>
                <span className="mt-0.5 block text-sm leading-6 text-emerald-800">
                  {invoiceNotice.invoice_number} für {new Date(`${invoiceNotice.billing_month}T12:00:00Z`).toLocaleDateString("de-AT", { month: "long", year: "numeric", timeZone: "UTC" })} wurde in deinem Portal hinterlegt.
                </span>
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setInvoiceYear("all");
                    setView("invoices");
                    dismissInvoiceNotice(invoiceNotice.id);
                  }}
                  className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 sm:flex-none"
                >
                  <FileText size={16} /> Rechnung ansehen
                </button>
                <button
                  onClick={() => dismissInvoiceNotice(invoiceNotice.id)}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100"
                  aria-label="Rechnungsmeldung schließen"
                  title="Gesehen"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
          )}

          {member.role !== "employee" && nextOpenInvoice && (
            <button type="button" className={`mb-6 flex w-full items-center gap-3 rounded-2xl border border-l-4 p-4 text-left text-stone-900 sm:px-5 ${nextOpenStatus.surface}`}
              onClick={() => {
                if (invoiceNotice) dismissInvoiceNotice(invoiceNotice.id);
                setInvoiceYear("all");
                setView("invoices");
              }}>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  <InvoiceStatusBadge invoice={nextOpenInvoice} today={todayVienna} />
                  <span>{monthLabel(nextOpenInvoice.billing_month)} · {nextOpenInvoice.invoice_number}</span>
                </span>
                <span className="mt-1.5 block text-sm leading-6">
                  <strong>{invoiceGross(nextOpenInvoice).toLocaleString("de-AT", { style: "currency", currency: "EUR" })}</strong>
                  {" · "}{dueLabel(nextOpenInvoice.due_date)}
                </span>
                <span className="mt-1 block text-sm text-stone-600">
                  {memberOpenInvoices.length > 1 ? `Alle ${memberOpenInvoices.length} offenen Rechnungen ansehen` : "Details und PDF ansehen"}
                </span>
              </span>
              <ChevronRight className="shrink-0" size={20} />
            </button>
          )}

          {member.role === "admin" && openIssueReports.length > 0 && (
            <button
              onClick={() => { setView("admin"); setAdminTab("issues"); }}
              className="mb-6 flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-left text-amber-950 shadow-sm transition hover:bg-amber-100 sm:px-5"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800"><Bell size={20} /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{openIssueReports.length === 1 ? "Eine offene Meldung wartet auf dich" : `${openIssueReports.length} offene Meldungen warten auf dich`}</span>
                <span className="mt-0.5 block text-sm text-amber-800">Antippen, prüfen und direkt als erledigt markieren.</span>
              </span>
              <ChevronRight className="shrink-0" size={20} />
            </button>
          )}

          <div className="overflow-hidden rounded-[2rem] bg-[#17231c] px-6 py-8 text-white shadow-xl shadow-emerald-950/10 sm:px-10 sm:py-11">
            <div className="grid items-end gap-8 lg:grid-cols-[1.35fr_0.65fr]">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#c9ff70]">{formatInTimeZone(new Date(), TZ, "EEEE", { locale: de })} · AUFELD21</p>
                <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-[-0.045em] sm:text-6xl">
                  Schön, dass du da bist, {member.name}.
                </h1>
                <p className="mt-5 max-w-2xl text-base leading-7 text-stone-300 sm:text-lg">
                  Alles Wichtige aus dem Space – und der Meetingraum ist nur einen Klick entfernt.
                </p>
              </div>
              <button
                onClick={() => setView("calendar")}
                className="group flex min-h-28 items-center justify-between rounded-2xl bg-[#c9ff70] p-5 text-left text-[#17231c] transition hover:-translate-y-0.5 hover:bg-[#d8ff99]"
              >
                <span>
                  <span className="block text-xs font-bold uppercase tracking-[0.12em] opacity-60">Raumkalender</span>
                  <span className="mt-2 block text-xl font-semibold">Meetingraum ansehen</span>
                </span>
                <ChevronRight className="transition group-hover:translate-x-1" />
              </button>
            </div>
          </div>

          <WifiAccessCard key={member.id} supabase={supabase} />
          <PrinterAccessCard key={`printer-${member.id}`} supabase={supabase} />

          <div className="mt-6 grid gap-5 md:grid-cols-3">
            <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm md:col-span-2">
              <p className="text-sm font-medium text-emerald-700">Dein Space, kurz erklärt</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight">Ankommen. Wohlfühlen. Loslegen.</h2>
              <p className="mt-3 max-w-xl text-sm leading-6 text-stone-500">Wo ist was? Im Rundgang findest du Büros, Küche und Meetingraum auf einen Blick.</p>
              <button onClick={() => setView("tour")} className="mt-5 flex min-h-11 items-center gap-2 rounded-xl bg-emerald-50 px-4 text-sm font-semibold text-emerald-800"><DoorOpen size={18} /> Rundgang öffnen</button>
            </article>

            <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
              <p className="text-sm font-medium text-stone-500">Meetingraum heute</p>
              <p className="mt-2 text-4xl font-semibold tracking-[-0.05em]">
                {bookings.filter((booking) => isSameDay(toZonedTime(new Date(booking.start_at), TZ), toZonedTime(new Date(), TZ))).length}
              </p>
              <p className="mt-1 text-sm text-stone-500">Buchungen</p>
              <button onClick={() => setView("calendar")} className="mt-7 flex h-11 w-full items-center justify-between rounded-xl bg-stone-100 px-4 text-sm font-semibold hover:bg-stone-200">
                Kalender öffnen <ChevronRight size={18} />
              </button>
            </article>
          </div>

          {meetingError && <p role="alert" className="mt-6 rounded-2xl bg-amber-50 p-4 text-sm text-amber-950">{meetingError} Die angezeigten Werte können veraltet sein. Bitte neu laden; Buchungen werden weiterhin serverseitig geprüft.</p>}
          <article className="mt-6 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
            <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
              <div>
                <p className="text-sm font-medium text-emerald-700">Dein Meetingraum-Kontingent · {format(new Date(), "MMMM yyyy", { locale: de })}</p>
                <h2 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">
                  {!demo && !meetingUsage ? 'Kontingent wird geladen …' : unlimitedMeeting ? 'Unbegrenzt verfügbar' : `${remainingHours.toLocaleString("de-AT")} Stunden verfügbar`}
                </h2>
                <p className="mt-2 text-sm text-stone-500">
                  {unlimitedMeeting ? `${monthlyUsedHours.toLocaleString("de-AT")} Stunden genutzt · ohne Stundenlimit` : `${monthlyUsedHours.toLocaleString("de-AT")} von ${availableHours.toLocaleString("de-AT")} Stunden verwendet`}
                  {!unlimitedMeeting && monthlyBonusHours > 0 ? ` · inklusive ${monthlyBonusHours.toLocaleString("de-AT")} Bonusstunden` : ""}
                </p>
                {meetingUsage && meetingUsage.account_id !== member.id && <p className="mt-2 text-sm text-emerald-800">Gemeinsam mit {meetingUsage.account_name}. Kein zusätzliches Kontingent je Login.</p>}
              </div>
              {member.role === "employee" && billableHours > 0 ? (
                <div className="rounded-2xl bg-amber-50 px-5 py-4 text-amber-950">
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-700">Kontingent ausgeschöpft</p>
                  <p className="mt-1 text-sm font-semibold">Bitte Bonusstunden anfragen</p>
                </div>
              ) : billableHours > 0 ? (
                <div className="rounded-2xl bg-amber-50 px-5 py-4 text-amber-950">
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-700">Zusatznutzung</p>
                  <p className="mt-1 text-2xl font-semibold">{billableNet.toLocaleString("de-AT", { style: "currency", currency: "EUR" })} <span className="text-sm font-normal">netto</span></p>
                </div>
              ) : (
                <div className="rounded-2xl bg-emerald-50 px-5 py-4 text-emerald-950">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Aktueller Tarif</p>
                  <p className="mt-1 text-xl font-semibold">{unlimitedMeeting ? 'Dauerhaft kostenfrei' : `${meetingUsage ? packages[meetingUsage.package].name : demo ? 'Bestehende Vereinbarung' : 'Wird geladen …'} · ${includedHours} h/Monat`}</p>
                </div>
              )}
            </div>
            {!unlimitedMeeting && <div className="mt-6 h-3 overflow-hidden rounded-full bg-stone-100">
              <div
                className={`h-full rounded-full ${billableHours > 0 ? "bg-amber-500" : "bg-emerald-600"}`}
                style={{ width: `${availableHours > 0 ? Math.min(monthlyUsedHours / availableHours * 100, 100) : monthlyUsedHours > 0 ? 100 : 0}%` }}
              />
            </div>}
            <p className="mt-3 text-xs text-stone-400">{unlimitedMeeting ? "Für dein Konto fallen keine Meetingraum-Zusatzkosten an – unabhängig von der genutzten Stundenzahl. Reservierung und Verfügbarkeit gelten weiterhin." : member.role === "employee" ? "Wenn du mehr Zeit brauchst, kann Roland dir zusätzliche Bonusstunden freischalten." : "Weitere Nutzung wird in 30-Minuten-Schritten zu 12 € netto pro Stunde verrechnet."}</p>
          </article>

          <article className="mt-6 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
            <div className="flex items-start justify-between"><div><p className="text-sm font-medium text-emerald-700">Sicher hinterlegt</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">{member.role === "member" || member.role === "admin" ? "Verträge & Dokumente" : "Hausordnung & Informationen"}</h2></div><ShieldCheck className="text-emerald-700" /></div>
            <div className="mt-5 divide-y divide-stone-100">
              {spaceDocuments.map((document) => <button key={document.id} onClick={() => downloadMemberDocument(document)} className="flex min-h-12 w-full items-center gap-3 py-4 text-left hover:text-emerald-800"><FileText size={18} className="shrink-0" /><span className="font-medium">{document.title}</span><Download size={16} className="ml-auto shrink-0" /></button>)}
              {memberDocuments.length === 0 && spaceDocuments.length === 0 ? <p className="py-4 text-sm text-stone-500">Noch keine Informationen hinterlegt.</p> : memberDocuments.map((document) => (
                <button key={document.id} onClick={() => downloadMemberDocument(document)} className="flex w-full items-center gap-3 py-4 text-left hover:text-emerald-800"><FileText size={18} /><span className="font-medium">{document.title}</span><Download size={16} className="ml-auto" /></button>
              ))}
            </div>
          </article>

          <div className="mt-6 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
            <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-emerald-700">Aktuelles im Space</p>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight">Gut zu wissen</h2>
                </div>
                <span className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-500">Aktuell</span>
              </div>
              <div className="mt-6 divide-y divide-stone-100">
                <div className="py-4 first:pt-0">
                  <p className="font-semibold">Gemeinsam auf eine ordentliche Küche achten</p>
                  <p className="mt-1 text-sm leading-6 text-stone-500">Benutztes Geschirr bitte direkt in den Geschirrspüler einräumen. Die Küche ist vollständig verfügbar.</p>
                </div>
                <div className="py-4">
                  <p className="font-semibold">Kopfhörer sind ausdrücklich erwünscht</p>
                  <p className="mt-1 text-sm leading-6 text-stone-500">Damit alle konzentriert arbeiten können, bitte Musik, Videos und längere Online-Termine mit Kopfhörern nutzen.</p>
                </div>
                <div className="py-4 pb-0">
                  <p className="font-semibold">Bitte Fenster schließen</p>
                  <p className="mt-1 text-sm leading-6 text-stone-500">Beim Verlassen am Abend kurz den Besprechungsraum kontrollieren.</p>
                </div>
              </div>
            </article>

            <article className="rounded-3xl bg-emerald-50 p-6 sm:p-7">
              <p className="text-sm font-medium text-emerald-800">Space-Status</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight">Alles läuft.</h2>
              <div className="mt-6 space-y-3">
                <div className="flex items-center gap-3 rounded-2xl bg-white/80 p-4"><Wifi size={20} className="text-emerald-700" /><span className="font-medium">WLAN online</span><span className="ml-auto h-2.5 w-2.5 rounded-full bg-emerald-500" /></div>
                <div className="flex items-center gap-3 rounded-2xl bg-white/80 p-4"><Utensils size={20} className="text-emerald-700" /><span className="font-medium">Küche verfügbar</span><span className="ml-auto h-2.5 w-2.5 rounded-full bg-emerald-500" /></div>
                <div className="flex items-center gap-3 rounded-2xl bg-white/80 p-4"><Snowflake size={20} className="text-emerald-700" /><span className="font-medium">Klimaanlage in Betrieb</span><span className="ml-auto h-2.5 w-2.5 rounded-full bg-emerald-500" /></div>
                <div className="flex items-center gap-3 rounded-2xl bg-white/80 p-4"><Toilet size={20} className="text-emerald-700" /><span className="font-medium">Pissoir in Betrieb</span><span className="ml-auto h-2.5 w-2.5 rounded-full bg-emerald-500" /></div>
              </div>
              <button
                onClick={() => {
                  setIssueError("");
                  setIssueDraft({ category: "Kaffee", note: "" });
                }}
                className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-800/15 bg-white font-semibold text-emerald-950 transition hover:-translate-y-0.5 hover:shadow-sm"
              >
                <CircleAlert size={18} />
                Etwas melden
              </button>
            </article>
          </div>

          {bottomNavigation}
        </section>
      )}

      {view === "invoices" && member.role !== "employee" && (
        <section className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 sm:py-10">
          <article id="member-invoices" className="scroll-mt-24 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-emerald-700">Deine Abrechnung</p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight">Rechnungen</h1>
                <label className="mt-3 flex items-center gap-3 text-sm text-stone-600">Jahr
                  <select aria-label="Rechnungsjahr" value={invoiceYear} onChange={(event) => setInvoiceYear(event.target.value)} className="min-h-11 rounded-xl border border-stone-300 bg-white px-3">
                    <option value="all">Alle Jahre ({memberInvoices.length})</option>
                    {invoiceYears.map((year) => <option key={year}>{year}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid h-11 w-11 place-items-center rounded-2xl bg-stone-100 text-stone-700"><FileText size={20} /></div>
            </div>
            <div className="mt-5 space-y-3">
              {memberInvoices.length === 0 ? (
                <p className="py-4 text-sm text-stone-500">Noch keine Rechnungen verfügbar.</p>
              ) : (
                memberInvoices.filter((invoice) => invoiceYear === "all" || invoice.billing_month.startsWith(invoiceYear)).map((invoice) => (
                  <div key={invoice.id} className={`flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-l-4 p-4 sm:flex-row sm:items-center ${invoiceStatus(invoice, todayVienna).surface}`}>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3"><p className="break-words font-semibold">{invoice.invoice_number}</p><InvoiceStatusBadge invoice={invoice} today={todayVienna} /></div>
                      <p className="mt-2 text-sm text-stone-700">{monthLabel(invoice.billing_month)} · <span className="font-semibold">{invoiceGross(invoice).toLocaleString("de-AT", { style: "currency", currency: "EUR" })} brutto</span></p>
                      <p className="mt-1 text-sm text-stone-600">{invoice.status === "paid" ? invoice.paid_at ? `Bezahlt am ${formatInTimeZone(invoice.paid_at, TZ, "dd.MM.yyyy")}` : "Zahlung bestätigt" : dueLabel(invoice.due_date)}</p>
                    </div>
                    <button onClick={() => downloadInvoice(invoice)} className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold hover:bg-stone-100">
                      <Download size={16} /> PDF
                    </button>
                  </div>
                ))
              )}
            </div>
          </article>
          {bottomNavigation}
        </section>
      )}

      {view === "tour" && (
        <section className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-10">
          <div className="mb-8 max-w-3xl">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-700">Rundgang & Orientierung</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-[-0.05em] sm:text-5xl">Wo finde ich was?</h1>
            <p className="mt-4 text-lg leading-8 text-stone-500">Vier Büros, ein Meetingraum und kurze Wege. Tippe einen Bereich an und lerne das AUFELD21 kennen.</p>
          </div>
          <SpacePlan />
          {bottomNavigation}
        </section>
      )}

      {view === "about" && (
        <section className="mx-auto max-w-[1250px] px-4 py-6 sm:px-6 sm:py-10">
          <div className="overflow-hidden rounded-[2rem] bg-[#17231c] text-white shadow-sm">
            <div className="grid lg:grid-cols-[1.1fr_0.9fr]">
              <div className="relative aspect-[4/3] sm:aspect-auto sm:min-h-[520px] lg:min-h-[640px]">
                <Image
                  src="/julia-roland-potlog.jpg"
                  alt="Julia und Roland Potlog"
                  fill
                  priority
                  sizes="(min-width: 1024px) 55vw, 100vw"
                  className="object-cover object-center"
                />
                <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[#17231c]/70 to-transparent lg:hidden" />
              </div>
              <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-14">
                <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#c9ff70]">Über uns</p>
                <h1 className="mt-4 text-4xl font-semibold tracking-[-0.05em] sm:text-5xl">Ein Büro, das mehr verbindet als nur Räume.</h1>
                <p className="mt-7 text-lg leading-8 text-stone-200">AUFELD21 ist ein kleiner, persönlicher Co-Working-Space in Traun – gegründet und betrieben von uns, Julia und Roland Potlog, gemeinsam mit der Potlog Immobilien KG.</p>
              </div>
            </div>
          </div>

          <div className="mx-auto grid max-w-5xl gap-8 py-12 lg:grid-cols-[1fr_0.8fr] lg:py-16">
            <article className="rounded-3xl border border-stone-200 bg-white p-7 shadow-sm sm:p-10">
              <p className="text-sm font-semibold text-emerald-700">Wie alles begann</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Aus unserem eigenen Büro wurde eine gemeinsame Idee.</h2>
              <div className="mt-6 space-y-5 leading-7 text-stone-600">
                <p>Ursprünglich wollten wir an diesem Standort einfach ein schönes Büro für uns und unser Team schaffen: modern, ruhig und ein Ort, an dem man gerne arbeitet. Doch schon während der Planung entstand eine größere Idee.</p>
                <p>Warum sollten wir einen guten Arbeitsplatz nur für uns allein schaffen? Selbstständige und kleine Unternehmen brauchen oft keine großen Büroflächen oder anonymen Business-Center. Sie brauchen eine professionelle Umgebung, verlässliche Ansprechpartner und Menschen, mit denen ein ehrlicher Austausch möglich ist.</p>
                <p>So entstand AUFELD21 – bewusst klein, persönlich und unkompliziert.</p>
              </div>
            </article>

            <aside className="rounded-3xl bg-emerald-50 p-7 sm:p-10">
              <p className="text-sm font-semibold text-emerald-800">Unsere Haltung</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">Klein genug, um sich wirklich zu kennen.</h2>
              <p className="mt-6 leading-7 text-stone-600">Bei uns arbeitet eine kleine Gemeinschaft aus Selbstständigen, Unternehmen und unserem eigenen Team. Man kennt sich, unterstützt einander, wenn es passt, und kann trotzdem in Ruhe arbeiten.</p>
              <div className="mt-8 rounded-2xl bg-white/80 p-5">
                <p className="font-semibold">Julia & Roland Potlog</p>
                <p className="mt-1 text-sm leading-6 text-stone-500">Gastgeber und Betreiber von AUFELD21<br />Potlog Immobilien KG<br />Aufeldstraße 21 · 4050 Traun</p>
              </div>
            </aside>
          </div>

          <div className="rounded-3xl border border-stone-200 bg-white px-7 py-10 text-center shadow-sm sm:px-12 sm:py-14">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-emerald-700">AUFELD21</p>
            <p className="mx-auto mt-3 max-w-2xl text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Gemeinsam arbeiten. Persönlich verbunden.</p>
            <p className="mx-auto mt-4 max-w-2xl leading-7 text-stone-500">Wir möchten einen Ort schaffen, den wir selbst gerne jeden Tag betreten – und an dem aus guter Nachbarschaft neue Ideen, Empfehlungen und gemeinsame Projekte entstehen können.</p>
          </div>

          {bottomNavigation}
        </section>
      )}

      {view === "admin" && member.role === "admin" && (
        <section className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 sm:py-10">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.15em] text-emerald-700">AUFELD21 Controlling</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Alles im Blick.</h1>
              <p className="mt-2 text-stone-500">Zentrale Verwaltung · {format(new Date(), "MMMM yyyy", { locale: de })}</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button onClick={() => showAdminInvoices()} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold hover:bg-stone-50"><FileText size={17} /> Rechnungen prüfen</button>
              <button onClick={() => setInviteDraft({ name: "", email: "", role: "employee" })} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#17231c] px-4 text-sm font-semibold text-white"><Plus size={18} /> Person einladen</button>
            </div>
          </div>

          <nav className="mt-6 grid grid-cols-2 gap-2 rounded-2xl bg-stone-100 p-1 sm:grid-cols-4 xl:grid-cols-8" aria-label="Adminbereiche">
            {([['overview', 'Übersicht'], ['contacts', 'Anfragen'], ['people', 'Personen'], ['invoices', 'Rechnungen'], ['documents', 'Unterlagen'], ['issues', 'Meldungen'], ['access', 'Zugänge'], ['emails', 'E-Mail & Push']] as const).map(([tabValue, label]) => (
              <button key={tabValue} onClick={() => tabValue === "invoices" ? showAdminInvoices() : setAdminTab(tabValue)} className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition ${adminTab === tabValue ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800"}`}>{label}{tabValue === "contacts" && <EnquiryBadge supabase={supabase} revision={revision} />}{tabValue === "issues" && openIssueReports.length > 0 && <span className="grid min-h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{openIssueReports.length > 9 ? "9+" : openIssueReports.length}</span>}</button>
            ))}
          </nav>

          {adminTab === "contacts" && <ContactRequests supabase={supabase} revision={revision} onChange={refreshPortal} />}
          {adminTab === "access" && <PrinterAccessCard key={`printer-admin-${member.id}`} supabase={supabase} manage />}

          {adminTab === "emails" && <>
            {supabase && <PushSettings supabase={supabase} />}
            <EmailNotifications supabase={supabase} revision={revision} />
          </>}

          <div className={`${adminTab !== "overview" ? "hidden " : ""}mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4`}>
            <article className="rounded-3xl bg-[#17231c] p-6 text-white shadow-sm">
              <p className="text-sm text-stone-300">Monatliches Soll</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight">{monthlyGrossTarget.toLocaleString("de-AT", { style: "currency", currency: "EUR" })}</p>
              <p className="mt-2 text-xs text-stone-400">Brutto aus laufenden Monatspreisen</p>
            </article>
            <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
              <p className="text-sm text-stone-500">Bezahlt im Monat</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-emerald-700">{paidThisMonthGross.toLocaleString("de-AT", { style: "currency", currency: "EUR" })}</p>
              <p className="mt-2 text-xs text-stone-400">Erfasste Zahlungen für {format(new Date(), "MMMM", { locale: de })}</p>
            </article>
            <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
              <p className="text-sm text-stone-500">Offene Rechnungen</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight">{openInvoiceGross.toLocaleString("de-AT", { style: "currency", currency: "EUR" })}</p>
              <p className={`mt-2 text-xs font-medium ${overdueInvoices.length ? "text-red-700" : "text-stone-400"}`}>{overdueInvoices.length} überfällig · {openInvoices.length} offen</p>
            </article>
            <article className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
              <p className="text-sm text-stone-500">Meetingraum</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight">{totalUsedHours.toLocaleString("de-AT")} h</p>
              <p className="mt-2 text-xs text-stone-400">Verbrauch aller Zugänge im Monat</p>
            </article>
          </div>

          <div className={`${adminTab !== "overview" ? "hidden " : ""}mt-6 grid gap-6 xl:grid-cols-[1.15fr_0.85fr]`}>
            <section className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex items-start justify-between gap-4"><div><p className="text-sm font-medium text-emerald-700">Prioritäten</p><h2 className="mt-1 text-xl font-semibold">Was jetzt zu tun ist</h2></div><CircleAlert className="text-emerald-700" /></div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <button onClick={() => showAdminInvoices("overdue")} className="rounded-2xl bg-stone-50 p-4 text-left hover:bg-stone-100"><span className="text-2xl font-semibold">{overdueInvoices.length}</span><span className="ml-2 text-sm text-stone-600">überfällige Rechnungen</span></button>
                <button onClick={() => showAdminInvoices("paid")} className="rounded-2xl bg-stone-50 p-4 text-left hover:bg-stone-100"><span className="text-2xl font-semibold">{invoices.filter((invoice) => invoice.status === "paid").length}</span><span className="ml-2 text-sm text-stone-600">Zahlungen bestätigt</span></button>
                <button onClick={() => setAdminTab("people")} className="rounded-2xl bg-stone-50 p-4 text-left hover:bg-stone-100"><span className="text-2xl font-semibold">{missingBillingProfiles.length}</span><span className="ml-2 text-sm text-stone-600">Abrechnungsprofile offen</span></button>
                <button onClick={() => setAdminTab("documents")} className="rounded-2xl bg-stone-50 p-4 text-left hover:bg-stone-100"><span className="text-2xl font-semibold">{tenantDepositIssues.length}</span><span className="ml-2 text-sm text-stone-600">Kautionen prüfen</span></button>
                <button onClick={() => setAdminTab("issues")} className="rounded-2xl bg-stone-50 p-4 text-left hover:bg-stone-100"><span className="text-2xl font-semibold">{openIssueReports.length}</span><span className="ml-2 text-sm text-stone-600">offene Meldungen</span></button>
              </div>
            </section>
            <section className="rounded-3xl bg-emerald-50 p-6 sm:p-7">
              <p className="text-sm font-medium text-emerald-800">Schnellzugriff</p><h2 className="mt-1 text-xl font-semibold">Verwalten</h2>
              <div className="mt-5 grid gap-2">
                <button onClick={() => setAdminTab("people")} className="flex h-12 items-center gap-3 rounded-xl bg-white px-4 text-left font-semibold"><Users size={18} className="text-emerald-700" /> Personen & Stunden</button>
                <button onClick={() => showAdminInvoices()} className="flex h-12 items-center gap-3 rounded-xl bg-white px-4 text-left font-semibold"><FileText size={18} className="text-emerald-700" /> Rechnungen & Zahlungen</button>
                <button onClick={() => setAdminTab("documents")} className="flex h-12 items-center gap-3 rounded-xl bg-white px-4 text-left font-semibold"><ShieldCheck size={18} className="text-emerald-700" /> Kautionen & Unterlagen</button>
                <button onClick={() => setAdminTab("issues")} className="flex h-12 items-center gap-3 rounded-xl bg-white px-4 text-left font-semibold"><CircleAlert size={18} className="text-emerald-700" /> Meldungen aus dem Space</button>
              </div>
            </section>
          </div>

          <section id="admin-issues" className={`${adminTab !== "issues" ? "hidden " : ""}mt-6 scroll-mt-6 rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-7`}>
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div><p className="text-sm font-medium text-emerald-700">Aus dem Space</p><h2 className="mt-1 text-xl font-semibold">Alle Meldungen</h2><p className="mt-1 text-sm text-stone-500">Probleme zentral prüfen, bearbeiten und nachvollziehbar abschließen.</p></div><div className="flex gap-2"><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">{openIssueReports.length} offen</span><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">{resolvedIssueReports.length} erledigt</span></div></div>
            <div className="mt-5 grid gap-3">
              {issueReports.length === 0 ? <p className="py-3 text-sm text-stone-500">Noch keine Meldungen vorhanden.</p> : [...openIssueReports, ...resolvedIssueReports].map((report) => (
                <article key={report.id} className={`rounded-2xl border p-4 sm:flex sm:items-center sm:justify-between sm:gap-5 ${report.status === "open" ? "border-amber-200 bg-amber-50/50" : "border-stone-200 bg-stone-50/60"}`}>
                  <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{report.category}</p><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${report.status === "open" ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"}`}>{report.status === "open" ? "Offen" : "Erledigt"}</span></div><p className="mt-2 break-words text-sm leading-6 text-stone-700">{report.note || "Keine weitere Beschreibung"}</p><p className="mt-2 text-xs font-medium text-stone-500">{report.members?.name ?? "Mitglied"} · {formatInTimeZone(report.created_at, TZ, "dd.MM.yyyy, HH:mm")}</p></div>
                  <button onClick={() => updateIssueStatus(report, report.status === "open" ? "resolved" : "open")} className={`mt-4 h-11 w-full shrink-0 rounded-xl border px-4 text-sm font-semibold sm:mt-0 sm:w-auto ${report.status === "open" ? "border-emerald-300 bg-emerald-700 text-white" : "border-stone-200 bg-white text-stone-600"}`}>{report.status === "open" ? "Als erledigt markieren" : "Wieder öffnen"}</button>
                </article>
              ))}
            </div>
          </section>

          <div id="admin-people" className={`${adminTab !== "people" ? "hidden " : ""}mt-6 scroll-mt-36 rounded-3xl border border-stone-200 bg-white shadow-sm lg:scroll-mt-24`}>
            <div className="border-b border-stone-100 px-5 py-5 sm:px-7">
              {selectedDossier && <button onClick={() => { setSelectedDossierId(""); requestAnimationFrame(() => { document.getElementById("people-title")?.focus({ preventScroll: true }); document.getElementById("admin-people")?.scrollIntoView({ behavior: "smooth", block: "start" }); }); }} className="mb-3 flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-200 px-3 text-sm font-semibold text-stone-600 hover:bg-stone-50"><ChevronLeft size={17} /> Alle Personen</button>}
              <h2 id="people-title" tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">{selectedDossier ? isTeamMember(selectedDossier) ? "Personenakte" : "Mieterakte" : "Mieter & Team"}</h2>
              <p className="mt-1 text-sm leading-6 text-stone-500">{selectedDossier ? "Unterlagen, Zugang und Meetingstunden an einem Ort." : "Büros, Meetingstunden und Zugänge. Öffne eine Person für alle Details."}</p>
            </div>
            <div className={selectedDossier ? "hidden" : ""}><MemberDirectory
              members={managedMembers}
              monthLabel={format(new Date(), "MMMM yyyy", { locale: de })}
              passwordResetMemberId={passwordResetMemberId}
              onOpen={(item) => { setSelectedDossierId(item.id); requestAnimationFrame(() => { document.getElementById("people-title")?.focus({ preventScroll: true }); document.getElementById("admin-people")?.scrollIntoView({ behavior: "smooth", block: "start" }); }); }}
              onBilling={setBillingMember}
              onGift={(item) => { setBonusAmount("2"); setBonusTarget(item); }}
              onPasswordReset={sendMemberPasswordReset}
              onToggleActive={toggleMemberActive}
            /></div>
            {selectedDossier && (
              <section className="rounded-b-3xl bg-stone-50/70 p-4 sm:p-7" aria-label="Personenakte">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
                  <label className="block w-full max-w-xl">
                    <span className="mb-2 block text-xs font-bold uppercase tracking-[0.14em] text-emerald-700">Person oder Büro auswählen</span>
                    <select value={selectedDossier.id} onChange={(event) => setSelectedDossierId(event.target.value)} className="h-13 w-full rounded-2xl border border-stone-200 bg-white px-4 font-semibold outline-none focus:border-emerald-700">
                      {managedMembers.map((item) => <option key={item.id} value={item.id}>{item.office_name ? `${item.office_name} · ` : ""}{item.billing_name || item.name}</option>)}
                    </select>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(selectedDossier.role === "member" || selectedDossier.role === "partner" || selectedDossier.role === "admin") && <button onClick={() => setBillingMember(selectedDossier)} className="h-11 rounded-xl bg-[#17231c] px-4 text-sm font-semibold text-white">Stammdaten bearbeiten</button>}
                    <button disabled={passwordResetMemberId === selectedDossier.id} onClick={() => sendMemberPasswordReset(selectedDossier)} className="flex h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold disabled:opacity-50"><KeyRound size={16} /> {passwordResetMemberId === selectedDossier.id ? "Wird gesendet …" : "Passwort-Link senden"}</button>
                    <button onClick={() => { setBonusAmount("2"); setBonusTarget(selectedDossier); }} className="h-11 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold">Stunden schenken</button>
                  </div>
                </div>

                <div className="mt-5 overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
                  <div className="flex flex-col justify-between gap-4 bg-[#17231c] p-6 text-white sm:flex-row sm:items-center sm:p-7">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/10 text-xl font-semibold text-[#c9ff70] sm:h-14 sm:w-14">{selectedDossier.name.slice(0, 1)}</div>
                      <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c9ff70]">{selectedDossier.office_name || (isTeamMember(selectedDossier) ? "Team AUFELD21" : "Noch keinem Büro zugeordnet")}</p><h3 className="mt-1 break-words text-xl font-semibold sm:text-2xl">{selectedDossier.billing_name || selectedDossier.name}</h3><p className="mt-1 break-all text-sm leading-5 text-stone-300">{selectedDossier.name} · {selectedDossier.email}</p></div>
                    </div>
                    <span className={`w-fit rounded-full px-3 py-1.5 text-xs font-semibold ${selectedDossier.active ? "bg-emerald-400/15 text-emerald-200" : "bg-red-400/15 text-red-200"}`}>{selectedDossier.active ? "Zugang aktiv" : "Zugang deaktiviert"}</span>
                  </div>

                  <div className={`grid gap-px bg-stone-200 sm:grid-cols-2 ${isTeamMember(selectedDossier) ? "" : "xl:grid-cols-4"}`}>
                    {isTeamMember(selectedDossier) ? <div className="bg-white p-5"><p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Teamzugang</p><p className="mt-2 font-semibold">{selectedDossier.role === "admin" ? "Administration" : "Mitarbeiter"}</p><p className="mt-1 text-xs leading-5 text-stone-500">Keine Miete, keine Rechnungen und keine Kaution.</p></div> : <>
                    <div className="bg-white p-5"><p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Monatsmiete</p><p className="mt-2 text-xl font-semibold">{selectedDossier.monthly_rent_net == null ? "–" : (Number(selectedDossier.monthly_rent_net) * 1.2).toLocaleString("de-AT", { style: "currency", currency: "EUR" })}</p><p className="mt-1 text-xs text-stone-400">brutto inkl. 20 % USt</p></div>
                    <div className="bg-white p-5"><p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Vertrag</p><p className="mt-2 font-semibold">{selectedDossier.contract_start ? `ab ${new Date(selectedDossier.contract_start).toLocaleDateString("de-AT")}` : "Nicht hinterlegt"}</p><p className="mt-1 text-xs text-stone-400">{selectedDossier.contract_end ? `bis ${new Date(selectedDossier.contract_end).toLocaleDateString("de-AT")}` : "unbefristet / offen"}</p></div>
                    <div className="bg-white p-5"><p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Kaution</p><p className="mt-2 font-semibold">{dossierDeposit ? Number(dossierDeposit.received_amount).toLocaleString("de-AT", { style: "currency", currency: "EUR" }) : "Nicht erfasst"}</p><p className="mt-1 text-xs text-stone-400">{dossierDeposit ? `von ${Number(dossierDeposit.agreed_amount).toLocaleString("de-AT", { style: "currency", currency: "EUR" })} vereinbart` : "noch zu prüfen"}</p></div>
                    </>}
                    <div className="bg-white p-5"><p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Meetingraum</p><p className="mt-2 text-xl font-semibold">{selectedDossier.usedHours.toLocaleString("de-AT")} h</p><p className="mt-1 text-xs text-stone-500">{selectedDossier.meetingUnlimited ? 'Unbegrenzt · dauerhaft kostenfrei' : `${selectedDossier.includedHours ?? 12} h inklusive · +${selectedDossier.bonusHours.toLocaleString("de-AT")} h Bonus`}{selectedDossier.meetingAccountId && selectedDossier.meetingAccountId !== selectedDossier.id ? ' · gemeinsames Kontingent' : ''}</p></div>
                  </div>

                  <div className="border-t border-stone-200 bg-emerald-50/45 p-5 sm:p-7">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-medium text-emerald-700"><KeyRound size={17} /> Schlüssel & Zutritt</div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold shadow-sm">Loxone-Chips: {dossierAccess?.loxone_chip_count ?? 0}</span>
                          <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold shadow-sm">Eingangstür: {dossierAccess?.entrance_key_count ?? 0}</span>
                          <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold shadow-sm">Büroschlüssel: {dossierAccess?.office_key_count ?? 0}</span>
                        </div>
                        {dossierAccess?.note && <p className="mt-3 text-sm text-stone-600">{dossierAccess.note}</p>}
                      </div>
                      <button onClick={() => { if (!dossierAccess) setAccessInventory((items) => [...items, { member_id: selectedDossier.id, loxone_chip_count: 0, entrance_key_count: 0, office_key_count: 0, issued_at: null, note: null }]); setAccessMember(selectedDossier); }} className="h-11 shrink-0 rounded-xl bg-[#17231c] px-4 text-sm font-semibold text-white">Zutritt bearbeiten</button>
                    </div>
                  </div>

                  {supabase && <div className="px-5 sm:px-7"><MeetingSettings key={selectedDossier.id} member={selectedDossier} supabase={supabase} onSaved={refreshPortal} /></div>}
                  <div className={`grid gap-6 p-5 sm:p-7 ${isTeamMember(selectedDossier) ? "" : "xl:grid-cols-2"}`}>
                    {(!isTeamMember(selectedDossier) || dossierInvoices.length > 0) && <div>
                      <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium text-emerald-700">Finanzen</p><h4 className="mt-1 text-lg font-semibold">Alle Rechnungen</h4></div><span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-500">{dossierInvoices.length}</span></div>
                      <div className="mt-4 space-y-3">
                        {dossierInvoices.length === 0 ? <p className="p-4 text-sm text-stone-500">Noch keine Rechnungen vorhanden.</p> : dossierInvoices.map((invoice) => <div key={invoice.id} className={`flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-l-4 p-4 sm:flex-row sm:items-center ${invoiceStatus(invoice, todayVienna).surface}`}><div><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{invoice.invoice_number || "Entwurf"}</p><InvoiceStatusBadge invoice={invoice} today={todayVienna} /></div><p className="mt-2 text-sm text-stone-600">{monthLabel(invoice.billing_month)} · {invoiceGross(invoice).toLocaleString("de-AT", { style: "currency", currency: "EUR" })}{invoice.paid_at ? ` · bezahlt am ${formatInTimeZone(invoice.paid_at, TZ, "dd.MM.yyyy")}` : ` · ${dueLabel(invoice.due_date)}`}</p></div><div className="flex flex-wrap gap-2">{invoice.status === "final" && <button onClick={() => selectPayment(invoice)} className="min-h-11 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white">Als bezahlt</button>}{invoice.status === "paid" && <button onClick={() => undoInvoicePayment(invoice)} className="min-h-11 rounded-xl border border-stone-200 px-3 text-xs font-semibold text-stone-700">Wieder offen</button>}<button onClick={() => downloadInvoice(invoice)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-200 px-3 text-xs font-semibold"><Download size={14} /> PDF</button></div></div>)}
                      </div>
                    </div>}

                    <div>
                      <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium text-emerald-700">Ablage</p><h4 className="mt-1 text-lg font-semibold">{isTeamMember(selectedDossier) ? "Unterlagen" : "Vertrag & Unterlagen"}</h4></div><span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-500">{dossierDocuments.length}</span></div>
                      <div className="mt-4 rounded-2xl border border-stone-100 p-4">
                        {dossierDocuments.length === 0 ? <p className="text-sm text-stone-500">Noch kein hochgeladenes Original hinterlegt.</p> : dossierDocuments.map((document) => <button key={document.id} onClick={() => downloadMemberDocument(document)} className="flex min-h-11 w-full min-w-0 items-center gap-2 border-b border-stone-100 py-3 text-left text-sm font-medium last:border-0"><FileText size={16} className="shrink-0 text-emerald-700" /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{document.title}</span><Download size={14} className="shrink-0 text-stone-400" /></button>)}
                        <div className="mt-4 flex flex-wrap gap-2">
                          {(selectedDossier.role === "member" || selectedDossier.role === "admin") && <button onClick={() => { const isNeugebauer = (selectedDossier.billing_name || selectedDossier.name).toLowerCase().includes("neugebauer"); setContractDraft({ member: selectedDossier, representative: "", companyRegister: isNeugebauer ? "FN 625636 d" : "", phone: "", officeArea: selectedDossier.office_name === "Büro 1" ? "16,31" : selectedDossier.office_name === "Büro 2" ? "12,62" : selectedDossier.office_name === "Büro 3" ? "14,13" : "", contractEnd: selectedDossier.contract_end || (selectedDossier.contract_start ? format(addDays(addMonths(new Date(`${selectedDossier.contract_start}T12:00:00`), isNeugebauer ? 60 : 36), -1), "yyyy-MM-dd") : "") }); }} className="flex min-h-11 items-center gap-2 rounded-xl bg-[#17231c] px-3 text-sm font-semibold text-white"><FileText size={15} /> Nutzungsvertrag erstellen</button>}
                          {(selectedDossier.role === "member" || selectedDossier.role === "admin") && <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-stone-100 px-3 text-sm font-semibold"><Upload size={15} /> Original hochladen<input type="file" accept="application/pdf" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadMemberDocument(selectedDossier, file, "mietvertrag"); event.target.value = ""; }} /></label>}
                          {(selectedDossier.role === "member" || selectedDossier.role === "admin") && <button onClick={() => { if (!dossierDeposit) setDeposits((current) => [...current, { member_id: selectedDossier.id, agreed_amount: 0, received_amount: 0, returned_amount: 0, received_at: null, note: null }]); setDepositMember(selectedDossier); }} className="min-h-11 rounded-xl border border-stone-200 px-3 text-sm font-semibold">Kaution bearbeiten</button>}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </div>

          <div id="admin-files" className={`${adminTab !== "documents" ? "hidden " : ""}mt-6 min-w-0 scroll-mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2`}>
            <section className="min-w-0 rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
              <div><p className="text-sm font-medium text-emerald-700">Getrennt von Rechnungen</p><h2 className="mt-1 text-xl font-semibold">Kautionen</h2></div>
              <div className="mt-5 divide-y divide-stone-100">
                {managedMembers.filter((item) => item.role === "member" || item.role === "admin").map((item) => { const deposit = deposits.find((entry) => entry.member_id === item.id); const open = Math.max((deposit?.agreed_amount ?? 0) - (deposit?.received_amount ?? 0), 0); return (
                  <div key={item.id} className="flex min-w-0 flex-col items-start justify-between gap-3 py-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{item.name}</p><p className={`mt-1 text-sm ${open > 0 ? "text-amber-700" : "text-emerald-700"}`}>{deposit ? `${Number(deposit.received_amount).toLocaleString("de-AT", { style: "currency", currency: "EUR" })} eingegangen${open > 0 ? ` · ${open.toLocaleString("de-AT", { style: "currency", currency: "EUR" })} offen` : ""}` : "Noch nicht erfasst"}</p></div>
                    <button onClick={() => { if (!deposit) setDeposits((current) => [...current, { member_id: item.id, agreed_amount: 0, received_amount: 0, returned_amount: 0, received_at: null, note: null }]); setDepositMember(item); }} className="min-h-11 shrink-0 rounded-xl border border-stone-200 px-3 text-sm font-semibold hover:bg-stone-100">Bearbeiten</button>
                  </div>
                ); })}
              </div>
            </section>

            <section className="min-w-0 rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
              <div><p className="text-sm font-medium text-emerald-700">Privater Dokumentenspeicher</p><h2 className="mt-1 text-xl font-semibold">Verträge & Hausordnung</h2></div>
              <div className="mt-5 space-y-3">
                {managedMembers.filter((item) => item.role === "member" || item.role === "admin").map((item) => (
                  <div key={item.id} className="min-w-0 rounded-2xl bg-stone-50 p-4">
                    <div className="flex min-w-0 flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                      <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{item.name}</p><p className="mt-1 text-xs text-stone-500">{documents.filter((doc) => doc.member_id === item.id).length} Dokumente</p></div>
                      <label className="relative flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold shadow-sm focus-within:ring-2 focus-within:ring-emerald-700"><Upload size={15} className="shrink-0" /> Mietvertrag<input type="file" accept="application/pdf" aria-label={`Mietvertrag für ${item.name} hochladen`} className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadMemberDocument(item, file, "mietvertrag"); event.target.value = ""; }} /></label>
                    </div>
                    {documents.filter((doc) => doc.member_id === item.id).map((doc) => <button key={doc.id} onClick={() => downloadMemberDocument(doc)} className="mt-3 flex min-h-11 w-full min-w-0 items-center gap-2 text-left text-sm text-stone-600 hover:text-emerald-800"><FileText size={15} className="shrink-0" /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{doc.title}</span><Download size={14} className="shrink-0" /></button>)}
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div id="admin-invoices" className={`${adminTab !== "invoices" ? "hidden " : ""}mt-6 scroll-mt-6`}>
            <details className="rounded-2xl border border-stone-200 bg-white px-4 open:pb-4" open={billingRunError || Boolean(billingRun?.errors.length)}>
              <summary className="cursor-pointer py-3 text-sm font-semibold text-stone-700">Monatsexport & automatische Abrechnung</summary>
              <div className="mb-4"><MonthExport supabase={supabase} /></div>
              <section className="rounded-3xl bg-[#17231c] p-5 text-white shadow-sm sm:p-7">
                <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[#c9ff70]">Automatische Abrechnung</p>
                    <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Nur noch Zahlung kontrollieren.</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-300">Am 25. jedes Monats werden die Rechnungen für den Folgemonat automatisch erstellt, nummeriert und im Portal des jeweiligen Mieters abgelegt. Zahlbar bis zum 10. des Leistungsmonats. Fällt der Termin auf ein Wochenende oder einen Feiertag, gilt der nächste Arbeitstag.</p>
                  </div>
                  <button onClick={generateMonthlyInvoices} disabled={generatingInvoices} className="flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-stone-900 hover:bg-stone-100 disabled:opacity-60">
                    <FileText size={17} /> {generatingInvoices ? "Wird erstellt …" : "Jetzt prüfen & erstellen"}
                  </button>
                </div>
              </section>

              <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-4 text-sm" role="status">
                {billingRunError ? <p className="text-red-700">Abrechnungsprotokoll nicht erreichbar. Bitte Konfiguration prüfen.</p> : billingRun ? <>
                  <p className="font-semibold">Letzter Abrechnungslauf: {formatInTimeZone(billingRun.started_at, TZ, "dd.MM.yyyy HH:mm")}</p>
                  <p className="mt-1 text-stone-500">{!billingRun.finished_at ? "Lauf noch nicht abgeschlossen. Bei längerer Wartezeit bitte erneut prüfen." : `${billingRun.created_count} Rechnung(en) erstellt · ${billingRun.errors.length ? "Prüfung erforderlich" : "Ohne gemeldete Fehler"}`}</p>
                  {billingRun.errors.map((error, index) => <p key={index} className="mt-2 text-red-700">{error.name ? error.name + ": " : ""}{error.message}</p>)}
                </> : <p className="text-stone-500">Noch kein Lauf mit dem neuen Abrechnungsprotokoll. „Jetzt prüfen & erstellen“ kontrolliert fehlende Monatsrechnungen.</p>}
              </div>
            </details>
            <section className="mt-4 min-w-0 rounded-3xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
              <InvoiceFilters filter={invoiceFilter} onChange={setInvoiceFilter} members={invoiceMembers} months={invoiceMonths}
                counts={{ open: openInvoices.length, today: openInvoices.filter(i => matchesScope(i, "today", todayVienna)).length,
                  overdue: overdueInvoices.length, paid: invoices.filter(i => i.status === "paid").length }}
                outstanding={openInvoiceGross.toLocaleString("de-AT", { style: "currency", currency: "EUR" })} />
              {draftInvoices.length > 0 && <button type="button" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" onClick={() => setInvoiceFilter({ ...initialFilter, scope: "all" })}>Entwürfe im Archiv anzeigen ({draftInvoices.length})</button>}

              <div className="mt-5 space-y-4">
                {invoiceGroups.length === 0 ? <div className="rounded-2xl bg-stone-50 p-5 text-sm text-stone-600" role="status">
                  Keine Rechnungen für diese Auswahl.
                  <button type="button" className="ml-1 min-h-11 font-semibold text-emerald-800 underline" onClick={() => setInvoiceFilter({ ...initialFilter, scope: "all" })}>Gesamtes Archiv anzeigen</button>
                </div> : invoiceGroups.map((group) => {
                  const oldest = group.open[0];
                  const allPaid = !oldest && group.invoices.every(i => i.status === "paid");
                  return (
                    <article key={group.member.id} className="overflow-hidden rounded-2xl border border-stone-200">
                      <div className="flex flex-col justify-between gap-3 bg-stone-50 px-4 py-4 sm:flex-row sm:items-center sm:px-5 [overflow-wrap:anywhere]">
                        <div><p className="break-words font-semibold">{group.member.billing_name || group.member.name}</p><p className="mt-1 text-xs text-stone-500">{group.member.office_name || group.member.email}</p></div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                          {oldest ? <button type="button" className={`rounded-full border px-3 py-2 hover:underline ${invoiceStatus(oldest, todayVienna).badge}`}
                            onClick={() => setInvoiceFilter({ ...initialFilter, member: group.member.id })}>
                            {group.open.length} offen · alle Monate
                          </button> : allPaid && <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-900">Alles bezahlt</span>}
                          <span className="text-stone-600">{group.invoices.length === 1 ? "1 Rechnung" : `${group.invoices.length} Rechnungen`}</span>
                        </div>
                      </div>
                      <div className="divide-y divide-stone-100">
                        {group.invoices.map((invoice) => (
                          <div key={invoice.id} className={`flex min-w-0 flex-col justify-between gap-3 border-l-4 p-4 sm:px-5 xl:flex-row xl:items-center ${invoiceStatus(invoice, todayVienna).surface}`}>
                            <div className="min-w-0 text-sm">
                              {invoice.status === "final" ?
                                <button type="button" className="block min-h-11 text-left font-semibold text-emerald-900 underline decoration-emerald-700/40 underline-offset-4 hover:decoration-emerald-800"
                                  onClick={() => selectPayment(invoice)}>{invoice.invoice_number} · {monthLabel(invoice.billing_month)}</button> :
                                <p className="font-semibold">{invoice.invoice_number || "Alter Entwurf"} · {monthLabel(invoice.billing_month)}</p>}
                              <p className="mt-1 text-stone-600">
                                {invoiceGross(invoice).toLocaleString("de-AT", { style: "currency", currency: "EUR" })} brutto · {" "}
                                {invoice.status === "paid" ? invoice.paid_at ? `Bezahlt am ${formatInTimeZone(invoice.paid_at, TZ, "dd.MM.yyyy")}` : "Zahlung bestätigt" : dueLabel(invoice.due_date)}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                              <InvoiceStatusBadge invoice={invoice} today={todayVienna} />
                              {invoice.status === "draft" && <button onClick={() => finalizeInvoice(invoice)} className="min-h-11 rounded-xl bg-[#17231c] px-3 text-sm font-semibold text-white">Einmalig finalisieren</button>}
                              {invoice.status === "final" && <button onClick={() => selectPayment(invoice)} className="min-h-11 rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800">Als bezahlt markieren</button>}
                              {invoice.status === "paid" && <button onClick={() => undoInvoicePayment(invoice)} className="min-h-11 rounded-xl border border-stone-200 px-3 text-sm font-semibold hover:bg-stone-100">Korrigieren</button>}
                              {invoiceIsOverdue(invoice, todayVienna) && <InvoiceReminder invoice={invoice.id} supabase={supabase} />}
                              {(invoice.status === "final" || invoice.status === "paid") && <button onClick={() => prepareInvoiceEmail(invoice)} className="flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 px-3 text-sm font-semibold hover:bg-stone-100"><Send size={15} /> E-Mail</button>}
                              <button onClick={() => downloadInvoice(invoice)} className="flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 px-3 text-sm font-semibold hover:bg-stone-100" aria-label="Rechnung herunterladen"><Download size={15} /> PDF</button>
                              {(invoice.status === "draft" || invoice.status === "final") && <button onClick={() => cancelInvoice(invoice)} className="min-h-11 rounded-xl px-2 text-xs font-medium text-stone-400 hover:bg-red-50 hover:text-red-700">Stornieren</button>}
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
          {bottomNavigation}
        </section>
      )}

      {view === "calendar" && (
      <section className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6 sm:py-8">
        {demo && (
          <div className="mb-5 flex items-center justify-between gap-4 rounded-2xl border border-lime-200 bg-lime-50 px-4 py-3 text-sm text-lime-950">
            <span><strong>Lokale Vorschau</strong> · Buchungen funktionieren hier als Demo und werden beim Neuladen zurückgesetzt.</span>
            <span className="hidden rounded-full bg-white px-3 py-1 text-xs font-semibold sm:inline">Demo-Modus</span>
          </div>
        )}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {format(weekStart, "d. MMM", { locale: de })} – {format(weekEnd, "d. MMM yyyy", { locale: de })}
            </h1>
            <p className="mt-1 text-sm text-stone-500">{loadingBookings ? "Wird aktualisiert …" : `${bookings.length} Buchung${bookings.length === 1 ? "" : "en"} in dieser Woche`}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setWeekStart((current) => addWeeks(current, -1))}
              className="grid h-11 w-11 place-items-center rounded-xl border border-stone-200 bg-white hover:bg-stone-100"
              aria-label="Vorherige Woche"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              onClick={() => {
                const today = toZonedTime(new Date(), TZ);
                setWeekStart(startOfWeek(today, { weekStartsOn: 1 }));
                setMobileDayOffset((today.getDay() + 6) % 7);
              }}
              disabled={isSameWeek(weekStart, toZonedTime(new Date(), TZ), { weekStartsOn: 1 }) && isSameDay(mobileDay, toZonedTime(new Date(), TZ))}
              className="h-11 rounded-xl border border-stone-200 bg-white px-4 text-sm font-medium hover:bg-stone-100 disabled:text-stone-400"
            >
              Heute
            </button>
            <button
              onClick={() => setWeekStart((current) => addWeeks(current, 1))}
              className="grid h-11 w-11 place-items-center rounded-xl border border-stone-200 bg-white hover:bg-stone-100"
              aria-label="Nächste Woche"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        {cancellableBookings.length > 0 && (
          <section aria-labelledby="my-bookings-title" className="mb-5 rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <h2 id="my-bookings-title" className="font-semibold text-emerald-950">Meine Buchungen</h2>
              <p className="text-xs text-stone-500">In dieser Woche · bis zum Beginn änderbar</p>
            </div>
            <ul className="mt-3 divide-y divide-stone-100">
              {cancellableBookings.map((booking) => (
                <li key={booking.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <button type="button" onClick={() => openBookingDetails(booking)} className="min-h-11 min-w-0 flex-1 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700">
                    <span className="block text-sm font-semibold">{formatInTimeZone(booking.start_at, TZ, "EEE, dd.MM.", { locale: de })} · {formatInTimeZone(booking.start_at, TZ, "HH:mm")}–{formatInTimeZone(booking.end_at, TZ, "HH:mm")} Uhr</span>
                    <span className="mt-1 block break-words text-sm text-stone-500">{booking.note || "Meetingraum"}</span>
                  </button>
                  <button type="button" onClick={() => openBookingDetails(booking, true)} aria-label={`Buchung am ${formatInTimeZone(booking.start_at, TZ, "dd.MM. HH:mm")} stornieren`} className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">
                    <Trash2 size={16} /> Stornieren
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="mb-3 text-sm text-stone-500">Eigene Termine ziehen und die Änderung bestätigen oder antippen und „Buchung ändern“ wählen. Am Handy den Ziehgriff verwenden; andere Tage über „Buchung ändern“ auswählen.</p>

        <section className="xl:hidden" aria-label="Tageskalender">
          <div className="mb-3 grid grid-cols-4 gap-1 rounded-2xl bg-stone-100 p-1 min-[400px]:grid-cols-7" aria-label="Tag auswählen">
            {days.map((day, index) => {
              const selected = index === mobileDayOffset;
              const today = isSameDay(day, toZonedTime(new Date(), TZ));
              return (
                <button
                  key={day.toISOString()}
                  onClick={() => setMobileDayOffset(index)}
                  className={`flex min-h-14 flex-col items-center justify-center rounded-xl text-xs font-semibold transition ${selected ? "bg-[#17231c] text-white shadow-sm" : "text-stone-600 hover:bg-white"}`}
                  aria-pressed={selected}
                  aria-label={format(day, "EEEE, d. MMMM", { locale: de })}
                >
                  <span className={`text-[10px] uppercase tracking-wide ${selected ? "text-[#c9ff70]" : today ? "text-emerald-700" : "text-stone-400"}`}>{format(day, "EE", { locale: de })}</span>
                  <span className="mt-0.5 text-base leading-none">{format(day, "d")}</span>
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-stone-200 bg-emerald-50 px-4 py-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{format(mobileDay, "EEEE", { locale: de })}</p>
                <p className="mt-0.5 font-semibold">{format(mobileDay, "d. MMMM yyyy", { locale: de })}</p>
              </div>
              <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-stone-600">
                {bookings.filter((booking) => isSameDay(toZonedTime(new Date(booking.start_at), TZ), mobileDay)).length} Buchungen
              </span>
            </div>
            <div className="grid grid-cols-[46px_1fr]">
              <div className="border-r border-stone-200 bg-stone-50">
                {times.slice(0, -1).map((time) => (
                  <div key={time} style={{ height: MOBILE_SLOT_HEIGHT }} className="relative pr-2 text-right text-[10px] text-stone-400">
                    {time.endsWith(":00") && <span className="relative -top-1.5">{time}</span>}
                  </div>
                ))}
              </div>
              <div className="relative" data-booking-day={format(mobileDay, 'yyyy-MM-dd')} data-slot-height={MOBILE_SLOT_HEIGHT} style={{ height: (END_HOUR - START_HOUR) * 2 * MOBILE_SLOT_HEIGHT }}>
                {bookingDrag.preview?.date === format(mobileDay, 'yyyy-MM-dd') && <BookingDropPreview preview={bookingDrag.preview} />}
                {times.slice(0, -1).map((time, index) => (
                  <button
                    key={time}
                    onClick={() => openBooking(mobileDay, time)}
                    className={`absolute left-0 right-0 border-b border-stone-100 text-left active:bg-emerald-100 focus:z-10 focus:bg-emerald-50 focus:outline-2 focus:outline-emerald-600 ${index % 2 === 0 ? "border-t border-t-stone-200" : ""}`}
                    style={{ top: index * MOBILE_SLOT_HEIGHT, height: MOBILE_SLOT_HEIGHT }}
                    aria-label={`${format(mobileDay, "EEEE, d. MMMM", { locale: de })}, ${time} buchen`}
                  />
                ))}
                {bookings.filter((booking) => isSameDay(toZonedTime(new Date(booking.start_at), TZ), mobileDay)).map((booking) => {
                  const start = toZonedTime(new Date(booking.start_at), TZ);
                  const end = toZonedTime(new Date(booking.end_at), TZ);
                  const top = ((start.getHours() * 60 + start.getMinutes() - START_HOUR * 60) / 30) * MOBILE_SLOT_HEIGHT;
                  const height = Math.max(((end.getTime() - start.getTime()) / 1_800_000) * MOBILE_SLOT_HEIGHT, 46);
                  const own = booking.member_id === member.id;
                  return (
                    <div key={booking.id} data-booking-card className={`absolute left-1.5 right-1.5 z-10 ${bookingDrag.draggingId === booking.id ? 'opacity-40' : ''}`} style={{ top: Math.max(top + 1, 1), height: Math.max(height - 2, 44) }}>
                    <button type="button"
                      onClick={() => openBookingDetails(booking)}
                      onPointerDown={(event) => { if (!bookingEditError(booking, member)) bookingDrag.start(event, booking); }}
                      aria-label={`Buchung von ${memberName(booking)}, ${formatInTimeZone(booking.start_at, TZ, "dd.MM. HH:mm")} bis ${formatInTimeZone(booking.end_at, TZ, "HH:mm")} – Details öffnen`}
                      className={`h-full w-full select-none overflow-hidden rounded-lg border py-1 pl-2.5 text-left text-xs shadow-sm focus:outline-2 focus:outline-emerald-700 ${!bookingEditError(booking, member) ? 'cursor-grab pr-12 active:cursor-grabbing' : 'pr-2.5'} ${own ? "border-emerald-500 bg-emerald-100 text-emerald-950" : "border-sky-200 bg-sky-100 text-sky-950"}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{memberName(booking)}{own ? " · Du" : ""}</span>
                        <span className="shrink-0 text-[10px]">{formatInTimeZone(booking.start_at, TZ, "HH:mm")}–{formatInTimeZone(booking.end_at, TZ, "HH:mm")}</span>
                      </span>
                      {height >= 68 && booking.note && <span className="mt-1 block truncate opacity-80">{booking.note}</span>}
                    </button>
                    {!bookingEditError(booking, member) && <button type="button" aria-label="Buchung verschieben" title="Ziehen zum Verschieben oder antippen zum Ändern" onPointerDown={(event) => bookingDrag.start(event, booking, true)} onClick={() => { if (!bookingDrag.suppressClick()) openEditBooking(booking); }} className="absolute right-0 top-0 flex h-full max-h-12 min-h-11 w-11 touch-none items-center justify-center rounded-r-lg text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-700"><GripVertical size={21} /></button>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <p className="mt-3 text-center text-xs text-stone-500">Freie Zeit buchen · Termin antippen für Details</p>
        </section>

        <section className="-mx-4 hidden overflow-x-auto px-4 pb-5 sm:-mx-6 sm:px-6 xl:block" aria-label="Wochenkalender">
          <div className="grid min-w-[1120px] grid-cols-[56px_repeat(7,minmax(145px,1fr))] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <div className="sticky left-0 z-20 border-r border-stone-200 bg-white" />
            {days.map((day) => {
              const today = isSameDay(day, toZonedTime(new Date(), TZ));
              return (
                <div key={day.toISOString()} className={`border-r border-stone-200 px-3 py-3 text-center last:border-r-0 ${today ? "bg-emerald-50" : ""}`}>
                  <p className="text-xs font-medium uppercase tracking-wider text-stone-500">{format(day, "EEE", { locale: de })}</p>
                  <p className={`mt-1 text-lg font-semibold ${today ? "text-emerald-800" : ""}`}>{format(day, "d.")}</p>
                </div>
              );
            })}

            <div className="sticky left-0 z-20 border-r border-t border-stone-200 bg-white">
              {times.slice(0, -1).map((time) => (
                <div key={time} style={{ height: SLOT_HEIGHT }} className="relative pr-2 text-right text-[11px] text-stone-400">
                  <span className="-translate-y-2 bg-white pl-1">{time.endsWith(":00") ? time : ""}</span>
                </div>
              ))}
            </div>

            {days.map((day) => {
              const dayBookings = bookings.filter((booking) =>
                isSameDay(toZonedTime(new Date(booking.start_at), TZ), day),
              );
              return (
                <div
                  key={day.toISOString()}
                  data-booking-day={format(day, 'yyyy-MM-dd')}
                  data-slot-height={SLOT_HEIGHT}
                  className="relative border-r border-t border-stone-200 last:border-r-0"
                  style={{ height: (END_HOUR - START_HOUR) * 2 * SLOT_HEIGHT }}
                >
                  {bookingDrag.preview?.date === format(day, 'yyyy-MM-dd') && <BookingDropPreview preview={bookingDrag.preview} />}
                  {times.slice(0, -1).map((time, index) => (
                    <button
                      key={time}
                      onClick={() => openBooking(day, time)}
                      className={`absolute left-0 right-0 border-b border-stone-100 text-left hover:bg-emerald-50/70 focus:z-10 focus:bg-emerald-50 focus:outline-2 focus:outline-emerald-600 ${index % 2 === 0 ? "border-t border-t-stone-200" : ""}`}
                      style={{ top: index * SLOT_HEIGHT, height: SLOT_HEIGHT }}
                      aria-label={`${format(day, "EEEE, d. MMMM", { locale: de })}, ${time} buchen`}
                    />
                  ))}
                  {dayBookings.map((booking) => {
                    const start = toZonedTime(new Date(booking.start_at), TZ);
                    const end = toZonedTime(new Date(booking.end_at), TZ);
                    const top = ((start.getHours() * 60 + start.getMinutes() - START_HOUR * 60) / 30) * SLOT_HEIGHT;
                    const height = Math.max(((end.getTime() - start.getTime()) / 1_800_000) * SLOT_HEIGHT, 44);
                    const own = booking.member_id === member.id;
                    return (
                      <button type="button"
                        key={booking.id}
                        data-booking-card
                        onClick={() => openBookingDetails(booking)}
                        onPointerDown={(event) => { if (!bookingEditError(booking, member)) bookingDrag.start(event, booking); }}
                        aria-label={`Buchung von ${memberName(booking)}, ${formatInTimeZone(booking.start_at, TZ, "dd.MM. HH:mm")} bis ${formatInTimeZone(booking.end_at, TZ, "HH:mm")} – Details öffnen`}
                        className={`absolute left-1 right-1 z-10 select-none overflow-hidden rounded-lg border px-2 py-1 text-left text-xs shadow-sm focus:outline-2 focus:outline-emerald-700 ${!bookingEditError(booking, member) ? 'cursor-grab active:cursor-grabbing' : ''} ${bookingDrag.draggingId === booking.id ? 'opacity-40' : ''} ${own ? "border-emerald-500 bg-emerald-100 text-emerald-950" : "border-sky-200 bg-sky-100 text-sky-950"}`}
                        style={{ top: Math.max(top + 2, 2), height: Math.max(height - 4, 40) }}
                      >
                        <span className="block truncate font-semibold">{memberName(booking)}{own ? " · Du" : ""}</span>
                        <span className="block whitespace-nowrap text-[10px]">{formatInTimeZone(booking.start_at, TZ, "HH:mm")}–{formatInTimeZone(booking.end_at, TZ, "HH:mm")}</span>
                        {height >= 100 && booking.note && <span className="mt-1 block truncate opacity-80">{booking.note}</span>}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </section>
        {bottomNavigation}
      </section>
      )}

      {selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && closeBookingDetails()}>
          <section role="dialog" aria-modal="true" aria-labelledby="booking-detail-title" className="max-h-[90dvh] min-w-0 w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="text-sm font-medium text-emerald-700">Meetingraum</p><h2 id="booking-detail-title" className="mt-1 break-words text-2xl font-semibold">{confirmCancellation ? "Buchung stornieren?" : memberName(selectedBooking)}</h2></div>
              <button onClick={closeBookingDetails} disabled={cancellingBooking} aria-label="Schließen" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100 disabled:opacity-50"><X size={20} /></button>
            </div>
            <p className="mt-5 font-medium">{formatInTimeZone(selectedBooking.start_at, TZ, "EEEE, dd. MMMM yyyy", { locale: de })}</p>
            <p className="mt-1 text-stone-500">{formatInTimeZone(selectedBooking.start_at, TZ, "HH:mm")}–{formatInTimeZone(selectedBooking.end_at, TZ, "HH:mm")} Uhr</p>
            {selectedBooking.note && <p className="mt-4 break-words rounded-xl bg-stone-50 p-4 text-sm">{selectedBooking.note}</p>}
            {confirmCancellation ? (
              <div className="mt-5">
                <p className="text-sm leading-6 text-stone-600">Der Termin wird für alle wieder frei und zählt nicht mehr zu deinen gebuchten Meetingstunden. Ein eventuell übernommener Google-Kalender-Eintrag muss separat entfernt werden.</p>
                {cancellationError && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-800">{cancellationError}</p>}
                <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                  <button type="button" onClick={closeBookingDetails} disabled={cancellingBooking} className="min-h-12 flex-1 rounded-xl border border-stone-200 px-4 font-semibold disabled:opacity-50">Buchung behalten</button>
                  <button type="button" onClick={() => cancelBooking(selectedBooking)} disabled={cancellingBooking} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-red-700 px-4 font-semibold text-white hover:bg-red-800 disabled:cursor-wait disabled:opacity-60"><Trash2 size={17} />{cancellingBooking ? "Wird storniert …" : "Jetzt stornieren"}</button>
                </div>
              </div>
            ) : (
              <>
                {!bookingEditError(selectedBooking, member) && <button type="button" onClick={() => openEditBooking(selectedBooking)} className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 font-semibold text-emerald-900 hover:bg-emerald-100"><Pencil size={17} /> Buchung ändern</button>}
                {selectedBooking.member_id === member.id && (!bookingCancellationError(selectedBooking, member)
                  ? <button onClick={() => setConfirmCancellation(true)} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 font-semibold text-red-700 hover:bg-red-100"><Trash2 size={17} /> Buchung stornieren</button>
                  : <p className="mt-4 text-sm leading-6 text-stone-500">Begonnene und vergangene Buchungen bleiben als Nachweis erhalten. Für Korrekturen bitte Roland kontaktieren.</p>)}
                <a href={googleCalendarUrl(selectedBooking)} target="_blank" rel="noopener noreferrer" className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 font-semibold text-white"><CalendarPlus size={18} /> In Google Kalender</a>
              </>
            )}
          </section>
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 p-0 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && closeBookingForm()}>
          <section className="max-h-[90dvh] min-w-0 w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="booking-title">
            <div className="mb-6 flex items-start justify-between">
              <div>
                <p className="text-sm font-medium text-emerald-700">Meetingraum</p>
                <h2 id="booking-title" className="mt-1 text-2xl font-semibold tracking-tight">{editingBooking ? 'Buchung ändern' : 'Buchen'}</h2>
              </div>
              <button onClick={closeBookingForm} disabled={saving} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-50" aria-label="Schließen">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={saveBooking} className="space-y-5">
              {editingBooking && <p className="rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-600">Bisher: {formatInTimeZone(editingBooking.start_at, TZ, 'dd.MM.yyyy · HH:mm')}–{formatInTimeZone(editingBooking.end_at, TZ, 'HH:mm')} Uhr. Erst „Änderung speichern“ übernimmt die neue Zeit. Google-Kalender-Einträge bitte separat anpassen.</p>}
              <fieldset disabled={saving} className="space-y-5 disabled:opacity-60">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-700">Datum</span>
                <input type="date" required min={todayVienna} value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700 focus:ring-3 focus:ring-emerald-700/10" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  <span className="mb-2 block text-sm font-medium text-stone-700">Von</span>
                  <select value={draft.start} onChange={(event) => setDraft({ ...draft, start: event.target.value })} className="h-13 w-full rounded-xl border border-stone-300 bg-white px-4 outline-none focus:border-emerald-700">
                    {times.slice(0, -1).map((time) => <option key={time}>{time}</option>)}
                  </select>
                </label>
                <label>
                  <span className="mb-2 block text-sm font-medium text-stone-700">Bis</span>
                  <select value={draft.end} onChange={(event) => setDraft({ ...draft, end: event.target.value })} className="h-13 w-full rounded-xl border border-stone-300 bg-white px-4 outline-none focus:border-emerald-700">
                    {times.slice(1).map((time) => <option key={time}>{time}</option>)}
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-700">Notiz <span className="font-normal text-stone-400">optional</span></span>
                <input maxLength={120} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="z. B. Kundentermin" className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700 focus:ring-3 focus:ring-emerald-700/10" />
              </label>
              </fieldset>
              {draftDurationHours(draft) > 0 && (draftCurrentMonth && (demo || meetingUsage) ? (
                <div className={`rounded-xl p-4 text-sm ${draftDurationHours(draft) > draftRemainingHours ? "bg-amber-50 text-amber-950" : "bg-emerald-50 text-emerald-950"}`}>
                  <p className="font-semibold">
                    {draftDurationHours(draft).toLocaleString("de-AT")} Stunden ·{" "}
                    {unlimitedMeeting ? "kostenfrei · unbegrenzte Nutzung" : draftDurationHours(draft) > draftRemainingHours
                      ? member.role === 'employee' ? 'Monatskontingent nicht ausreichend' : `${((draftDurationHours(draft) - draftRemainingHours) * 12).toLocaleString("de-AT", { style: "currency", currency: "EUR" })} netto für diesen Termin außerhalb des Kontingents`
                      : "im Monatskontingent enthalten"}
                  </p>
                  <p className="mt-1 opacity-70">{unlimitedMeeting ? 'Es entstehen keine Meetingraum-Zusatzkosten.' : `Nach der Buchung bleiben ${Math.max(draftRemainingHours - draftDurationHours(draft), 0).toLocaleString("de-AT")} Freistunden.${editingBooking ? ' Der bisherige Termin ist dabei herausgerechnet.' : ''}`}</p>
                </div>
              ) : <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-600">{draftDurationHours(draft).toLocaleString('de-AT')} Stunden · Es gelten die Konditionen des gewählten Monats. Das Kontingent wird beim Speichern geprüft.</p>)}
              {formError && <p className="rounded-xl bg-red-50 p-4 text-sm font-medium text-red-800" role="alert">{formError}</p>}
              <button disabled={saving} className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
                <Clock3 size={18} />
                {saving ? "Wird gespeichert …" : editingBooking ? "Änderung speichern" : "Raum buchen"}
              </button>
              {editingBooking && <button type="button" disabled={saving} onClick={closeBookingForm} className="min-h-12 w-full rounded-xl border border-stone-200 px-4 font-medium disabled:opacity-50">Abbrechen</button>}
            </form>
          </section>
        </div>
      )}

      {issueDraft && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 p-0 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && setIssueDraft(null)}>
          <section className="max-h-[90dvh] min-w-0 w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="issue-title">
            <div className="mb-6 flex items-start justify-between">
              <div>
                <div className="mb-4 grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-800"><CircleAlert size={21} /></div>
                <h2 id="issue-title" className="text-2xl font-semibold tracking-tight">Etwas melden</h2>
                <p className="mt-2 text-sm leading-6 text-stone-500">Kurz auswählen, abschicken – wir kümmern uns darum.</p>
              </div>
              <button onClick={() => setIssueDraft(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100 hover:bg-stone-200" aria-label="Schließen">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={submitIssue} className="space-y-5">
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-stone-700">Worum geht es?</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {["Kaffee", "Drucker", "WLAN", "Reinigung", "Technik", "Sonstiges"].map((category) => (
                    <button
                      type="button"
                      key={category}
                      onClick={() => setIssueDraft({ ...issueDraft, category })}
                      className={`h-12 rounded-xl border text-sm font-medium transition ${issueDraft.category === category ? "border-[#17231c] bg-[#17231c] text-white" : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"}`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-700">Kurzer Hinweis <span className="font-normal text-stone-400">optional</span></span>
                <textarea
                  maxLength={300}
                  rows={3}
                  value={issueDraft.note}
                  onChange={(event) => setIssueDraft({ ...issueDraft, note: event.target.value })}
                  placeholder="Was genau ist los?"
                  className="w-full resize-none rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-emerald-700 focus:ring-3 focus:ring-emerald-700/10"
                />
                <span className="mt-1 block text-right text-xs text-stone-400">{issueDraft.note.length}/300</span>
              </label>
              {issueError && <p className="rounded-xl bg-red-50 p-4 text-sm font-medium text-red-800" role="alert">{issueError}</p>}
              <button disabled={sendingIssue} className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
                <Send size={18} />
                {sendingIssue ? "Wird gesendet …" : "Meldung senden"}
              </button>
            </form>
          </section>
        </div>
      )}

      {bonusTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 p-0 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && setBonusTarget(null)}>
          <section className="max-h-[90dvh] min-w-0 w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="bonus-title">
            <div className="flex items-start justify-between gap-3 [&>div]:min-w-0">
              <div>
                <p className="text-sm font-medium text-emerald-700">Monatliche Gutschrift</p>
                <h2 id="bonus-title" className="mt-1 text-2xl font-semibold tracking-tight">Stunden für {bonusTarget.name}</h2>
                <p className="mt-2 text-sm text-stone-500">Gültig ausschließlich für {format(new Date(), "MMMM yyyy", { locale: de })}.</p>
              </div>
              <button onClick={() => setBonusTarget(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100 hover:bg-stone-200" aria-label="Schließen"><X size={20} /></button>
            </div>
            <form onSubmit={grantBonusHours} className="mt-6 space-y-5">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-700">Bonusstunden</span>
                <select value={bonusAmount} onChange={(event) => setBonusAmount(event.target.value)} className="h-13 w-full rounded-xl border border-stone-300 bg-white px-4 outline-none focus:border-emerald-700">
                  {[0.5, 1, 1.5, 2, 3, 4, 6, 12].map((hours) => <option key={hours} value={hours}>{hours.toLocaleString("de-AT")} Stunden</option>)}
                </select>
              </label>
              <div className="rounded-xl bg-stone-50 p-4 text-sm text-stone-600">
                Danach umfasst das Kontingent von {bonusTarget.name} insgesamt <strong>{((bonusTarget.includedHours ?? 12) + bonusTarget.bonusHours + Number(bonusAmount)).toLocaleString("de-AT")} Freistunden</strong> in diesem Monat. Bei einem Zusatzlogin gelten diese für das gemeinsame Hauptkonto.
              </div>
              <button className="h-13 w-full rounded-xl bg-emerald-700 font-semibold text-white hover:bg-emerald-800">Gutschrift vergeben</button>
            </form>
          </section>
        </div>
      )}

      {inviteDraft && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 p-0 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && setInviteDraft(null)}>
          <section className="max-h-[90dvh] min-w-0 w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="invite-title">
            <div className="flex items-start justify-between gap-3 [&>div]:min-w-0">
              <div>
                <p className="text-sm font-medium text-emerald-700">Persönlicher Zugang</p>
                <h2 id="invite-title" className="mt-1 text-2xl font-semibold tracking-tight">Person einladen</h2>
                <p className="mt-2 text-sm leading-6 text-stone-500">Die Person erhält einen sicheren Einladungslink und legt einmalig ihr eigenes Passwort fest.</p>
              </div>
              <button onClick={() => setInviteDraft(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100 hover:bg-stone-200" aria-label="Schließen"><X size={20} /></button>
            </div>
            <form onSubmit={inviteMember} className="mt-6 space-y-4">
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-stone-700">Zugangsart</legend>
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-stone-100 p-1">
                  <button type="button" onClick={() => setInviteDraft({ ...inviteDraft, role: "employee" })} className={`h-11 rounded-lg text-sm font-semibold ${inviteDraft.role === "employee" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"}`}>Mitarbeiter</button>
                  <button type="button" onClick={() => setInviteDraft({ ...inviteDraft, role: "member" })} className={`h-11 rounded-lg text-sm font-semibold ${inviteDraft.role === "member" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"}`}>Mieter</button>
                  <button type="button" onClick={() => setInviteDraft({ ...inviteDraft, role: "partner" })} className={`h-11 rounded-lg text-sm font-semibold ${inviteDraft.role === "partner" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500"}`}>Partner</button>
                </div>
              </fieldset>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-700">Name</span>
                <input required value={inviteDraft.name} onChange={(event) => setInviteDraft({ ...inviteDraft, name: event.target.value })} className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" placeholder="Vor- und Nachname" />
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-stone-700">E-Mail-Adresse</span>
                <input required type="email" value={inviteDraft.email} onChange={(event) => setInviteDraft({ ...inviteDraft, email: event.target.value })} className="h-13 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" placeholder="name@beispiel.at" />
              </label>
              <label className="block"><span className="mb-2 block text-sm font-medium">Startpaket / Meetingkontingent</span><select value={inviteDraft.package ?? 'pro'} onChange={event => setInviteDraft({ ...inviteDraft, package: event.target.value as PackageId })} className="min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4">{Object.entries(packages).filter(([id]) => !['shared', 'custom'].includes(id)).map(([id, pkg]) => <option key={id} value={id}>{pkg.name} · {pkg.hours} h / Monat</option>)}</select></label>
              <div className="rounded-xl bg-emerald-50 p-4 text-sm leading-6 text-emerald-950">{packages[inviteDraft.package ?? 'pro'].hours} Inklusivstunden je Kalendermonat plus Bonusstunden. Die Grundmiete wird separat in den Abrechnungsdaten vereinbart, nicht durch die Paketauswahl gesetzt. {inviteDraft.role === 'employee' ? 'Mitarbeiter erhalten keine Rechnungen, Kautionen oder Mietverträge. Zusatzlogins vor der ersten Buchung in der Personenakte dem Hauptkonto zuordnen.' : 'Zusatznutzung wird gemäß Vereinbarung abgerechnet.'}</div>
              {inviteError && <p className="rounded-xl bg-red-50 p-4 text-sm font-medium text-red-800">{inviteError}</p>}
              <button disabled={inviting} className="h-13 w-full rounded-xl bg-emerald-700 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">{inviting ? "Einladung wird gesendet …" : "Einladung senden"}</button>
            </form>
          </section>
        </div>
      )}

      {billingMember && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 p-0 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && setBillingMember(null)}>
          <section className="max-h-[90dvh] min-w-0 w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="billing-title">
            <div className="flex items-start justify-between gap-3 [&>div]:min-w-0">
              <div>
                <p className="text-sm font-medium text-emerald-700">Mieterprofil</p>
                <h2 id="billing-title" className="mt-1 text-2xl font-semibold tracking-tight">Abrechnung für {billingMember.name}</h2>
              </div>
              <button onClick={() => setBillingMember(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100 hover:bg-stone-200" aria-label="Schließen"><X size={20} /></button>
            </div>
            <form onSubmit={saveBillingMember} className="mt-6 space-y-4">
              <label className="block"><span className="mb-2 block text-sm font-medium text-stone-700">Bürozuordnung</span><input value={billingMember.office_name ?? ""} onChange={(event) => setBillingMember({ ...billingMember, office_name: event.target.value })} className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" placeholder="z. B. Büro 3" /></label>
              <label className="block"><span className="mb-2 block text-sm font-medium text-stone-700">Rechnungsempfänger</span><input required value={billingMember.billing_name ?? ""} onChange={(event) => setBillingMember({ ...billingMember, billing_name: event.target.value })} className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              <label className="block"><span className="mb-2 block text-sm font-medium text-stone-700">Rechnungsadresse</span><textarea required rows={3} value={billingMember.billing_address ?? ""} onChange={(event) => setBillingMember({ ...billingMember, billing_address: event.target.value })} className="w-full resize-none rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-emerald-700" placeholder={"Firma oder Name\nStrasse Hausnummer\nPLZ Ort, Land"} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label><span className="mb-2 block text-sm font-medium text-stone-700">UID <span className="font-normal text-stone-400">optional</span></span><input value={billingMember.billing_uid ?? ""} onChange={(event) => setBillingMember({ ...billingMember, billing_uid: event.target.value })} className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" placeholder="ATU…" /></label>
                <label><span className="mb-2 block text-sm font-medium text-stone-700">Grundmiete netto/Monat</span><input required type="number" min="0" step="0.01" value={billingMember.monthly_rent_net ?? ""} onChange={(event) => setBillingMember({ ...billingMember, monthly_rent_net: event.target.value === "" ? null : Number(event.target.value) })} className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label><span className="mb-2 block text-sm font-medium text-stone-700">Abrechnungsbeginn</span><input required type="date" value={billingMember.contract_start ?? ""} onChange={(event) => setBillingMember({ ...billingMember, contract_start: event.target.value })} className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
                <label><span className="mb-2 block text-sm font-medium text-stone-700">Abrechnungsende <span className="font-normal text-stone-400">optional</span></span><input type="date" value={billingMember.contract_end ?? ""} onChange={(event) => setBillingMember({ ...billingMember, contract_end: event.target.value || null })} className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              </div>
              <div className="rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">Aliquote Grundmieten werden nach den tatsächlichen Kalendertagen des Vertragszeitraums berechnet. Alle Beträge werden mit 20 % USt ausgewiesen.</div>
              <button className="h-13 w-full rounded-xl bg-emerald-700 font-semibold text-white hover:bg-emerald-800">Abrechnungsdaten speichern</button>
            </form>
          </section>
        </div>
      )}
      {contractDraft && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 sm:items-center sm:p-6" onMouseDown={(event) => event.target === event.currentTarget && !generatingContract && setContractDraft(null)}>
          <section className="max-h-[90dvh] min-w-0 w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="contract-title">
            <div className="flex items-start justify-between gap-4"><div><p className="text-sm font-medium text-emerald-700">Automatischer Entwurf</p><h2 id="contract-title" className="mt-1 text-2xl font-semibold">Nutzungsvertrag erstellen</h2><p className="mt-2 text-sm text-stone-500">{contractDraft.member.billing_name || contractDraft.member.name} · {contractDraft.member.office_name || "Büro"}</p></div><button disabled={generatingContract} onClick={() => setContractDraft(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-stone-100 disabled:opacity-40" aria-label="Schließen"><X size={19} /></button></div>
            <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-950"><p className="font-semibold">Wird automatisch übernommen</p><p className="mt-1">Adresse, UID, Büro, Mietbeginn, Monatsmiete, USt, Kaution und 12 Stunden Meetingraum.</p></div>
            <form onSubmit={generateContract} className="mt-6 grid gap-4 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className="mb-2 block text-sm font-medium">Vertretungsberechtigte Person (optional)</span><input value={contractDraft.representative} onChange={(event) => setContractDraft({ ...contractDraft, representative: event.target.value })} placeholder="Kann leer bleiben" className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              <label><span className="mb-2 block text-sm font-medium">Firmenbuchnummer (optional)</span><input value={contractDraft.companyRegister} onChange={(event) => setContractDraft({ ...contractDraft, companyRegister: event.target.value })} placeholder="Nur falls vorhanden" className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              <label><span className="mb-2 block text-sm font-medium">Telefon (optional)</span><input value={contractDraft.phone} onChange={(event) => setContractDraft({ ...contractDraft, phone: event.target.value })} placeholder="+43 …" className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              <label><span className="mb-2 block text-sm font-medium">Bürofläche in m²</span><input value={contractDraft.officeArea} onChange={(event) => setContractDraft({ ...contractDraft, officeArea: event.target.value })} placeholder="z. B. 16,31" className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              <label><span className="mb-2 block text-sm font-medium">Vertragsende</span><input required type="date" min={contractDraft.member.contract_start || undefined} value={contractDraft.contractEnd} onChange={(event) => setContractDraft({ ...contractDraft, contractEnd: event.target.value })} className="h-12 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              <div className="sm:col-span-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-950">Der erzeugte Vertrag ist ein Entwurf. Bitte Inhalt, steuerliche Behandlung und Befristung vor der Unterschrift fachlich prüfen.</div>
              <button disabled={generatingContract} className="h-12 rounded-xl bg-emerald-700 font-semibold text-white disabled:opacity-60 sm:col-span-2">{generatingContract ? "Vertrag wird erstellt …" : "PDF erstellen & ablegen"}</button>
            </form>
          </section>
        </div>
      )}

      {paymentDraft && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 sm:items-center sm:p-6">
          <section className="max-h-[90dvh] min-w-0 w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="payment-title">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-emerald-700">Zahlungseingang</p>
                <h2 id="payment-title" className="mt-1 text-xl font-semibold">{paymentDraft.invoice.invoice_number} · {monthLabel(paymentDraft.invoice.billing_month)}</h2>
                <p className="mt-2 text-sm">{managedMembers.find(m => m.id === paymentDraft.invoice.member_id)?.billing_name || paymentDraft.invoice.members?.name}</p>
                <p className="mt-1 font-semibold">{invoiceGross(paymentDraft.invoice).toLocaleString("de-AT", { style: "currency", currency: "EUR" })} brutto</p>
              </div>
              <button disabled={savingPayment} onClick={() => setPaymentDraft(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100" aria-label="Schließen"><X size={19} /></button>
            </div>
            <form onSubmit={markInvoicePaid} className="mt-6 space-y-5">
              <label className="block"><span className="mb-2 block text-sm font-medium text-stone-700">Eingang am Konto</span><input disabled={savingPayment} required type="date" max={formatInTimeZone(new Date(), TZ, "yyyy-MM-dd")} value={paymentDraft.paidOn} onChange={(event) => setPaymentDraft({ ...paymentDraft, paidOn: event.target.value })} className="h-12 min-w-0 w-full rounded-xl border border-stone-300 px-4 outline-none focus:border-emerald-700" /></label>
              {paymentError && <p role="alert" className="text-sm font-medium text-red-800">{paymentError}</p>}
              <button type="submit" disabled={savingPayment} className="h-12 w-full rounded-xl bg-emerald-700 text-sm font-semibold text-white disabled:opacity-60">{savingPayment ? "Speichert …" : "Zahlung speichern"}</button>
            </form>
          </section>
        </div>
      )}

      {accessMember && (() => {
        const access = accessInventory.find((item) => item.member_id === accessMember.id) ?? { member_id: accessMember.id, loxone_chip_count: 0, entrance_key_count: 0, office_key_count: 0, issued_at: null, note: null };
        const update = (changes: Partial<AccessInventory>) => setAccessInventory((items) => [...items.filter((item) => item.member_id !== accessMember.id), { ...access, ...changes }]);
        return (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 p-0 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && setAccessMember(null)}>
            <section className="max-h-[90dvh] min-w-0 w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="access-title">
              <div className="flex items-start justify-between gap-4"><div><p className="flex items-center gap-2 text-sm font-medium text-emerald-700"><KeyRound size={16} /> Interne Ausgabeübersicht</p><h2 id="access-title" className="mt-1 text-2xl font-semibold">Schlüssel & Chips</h2><p className="mt-1 text-sm text-stone-500">{accessMember.name}</p></div><button onClick={() => setAccessMember(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100" aria-label="Schließen"><X size={20} /></button></div>
              <form onSubmit={saveAccessInventory} className="mt-6 space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <label><span className="mb-2 block text-xs font-medium leading-4">Loxone-Chips</span><input type="number" min="0" step="1" value={access.loxone_chip_count} onChange={(event) => update({ loxone_chip_count: Number(event.target.value) })} className="h-12 w-full rounded-xl border border-stone-300 px-3" /></label>
                  <label><span className="mb-2 block text-xs font-medium leading-4">Eingangstür</span><input type="number" min="0" step="1" value={access.entrance_key_count} onChange={(event) => update({ entrance_key_count: Number(event.target.value) })} className="h-12 w-full rounded-xl border border-stone-300 px-3" /></label>
                  <label><span className="mb-2 block text-xs font-medium leading-4">Büroschlüssel</span><input type="number" min="0" step="1" value={access.office_key_count} onChange={(event) => update({ office_key_count: Number(event.target.value) })} className="h-12 w-full rounded-xl border border-stone-300 px-3" /></label>
                </div>
                <label className="block"><span className="mb-2 block text-sm font-medium">Ausgabedatum (optional)</span><input type="date" value={access.issued_at ?? ""} onChange={(event) => update({ issued_at: event.target.value || null })} className="h-12 w-full rounded-xl border border-stone-300 px-4" /></label>
                <label className="block"><span className="mb-2 block text-sm font-medium">Notiz</span><textarea rows={3} value={access.note ?? ""} onChange={(event) => update({ note: event.target.value || null })} placeholder="z. B. Loxone-Chip wird noch ausgegeben" className="w-full rounded-xl border border-stone-300 px-4 py-3" /></label>
                <p className="rounded-xl bg-stone-50 p-3 text-xs leading-5 text-stone-500">Bei einer Rückgabe die jeweilige Anzahl einfach reduzieren und das Rückgabedatum in der Notiz festhalten.</p>
                <button className="h-13 w-full rounded-xl bg-emerald-700 font-semibold text-white">Zutritt speichern</button>
              </form>
            </section>
          </div>
        );
      })()}

      {depositMember && (() => {
        const deposit = deposits.find((item) => item.member_id === depositMember.id) ?? { member_id: depositMember.id, agreed_amount: 0, received_amount: 0, returned_amount: 0, received_at: null, note: null };
        const update = (changes: Partial<Deposit>) => setDeposits((items) => [...items.filter((item) => item.member_id !== depositMember.id), { ...deposit, ...changes }]);
        return (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/35 p-0 sm:items-center sm:p-5" onMouseDown={(event) => event.target === event.currentTarget && setDepositMember(null)}>
            <section className="max-h-[90dvh] min-w-0 w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl [overflow-wrap:anywhere] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="deposit-title">
              <div className="flex items-start justify-between"><div><p className="text-sm font-medium text-emerald-700">Sicherheitsleistung</p><h2 id="deposit-title" className="mt-1 text-2xl font-semibold">Kaution · {depositMember.name}</h2></div><button onClick={() => setDepositMember(null)} aria-label="Schließen" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-stone-100"><X size={20} /></button></div>
              <form onSubmit={saveDeposit} className="mt-6 space-y-4">
                <label className="block"><span className="mb-2 block text-sm font-medium">Vereinbarte Kaution</span><input type="number" min="0" step="0.01" value={deposit.agreed_amount} onChange={(event) => update({ agreed_amount: Number(event.target.value) })} className="h-12 w-full rounded-xl border border-stone-300 px-4" /></label>
                <label className="block"><span className="mb-2 block text-sm font-medium">Bereits eingegangen</span><input type="number" min="0" step="0.01" value={deposit.received_amount} onChange={(event) => update({ received_amount: Number(event.target.value) })} className="h-12 w-full rounded-xl border border-stone-300 px-4" /></label>
                <label className="block"><span className="mb-2 block text-sm font-medium">Eingangsdatum</span><input type="date" value={deposit.received_at ?? ""} onChange={(event) => update({ received_at: event.target.value || null })} className="h-12 w-full rounded-xl border border-stone-300 px-4" /></label>
                <label className="block"><span className="mb-2 block text-sm font-medium">Notiz</span><textarea rows={2} value={deposit.note ?? ""} onChange={(event) => update({ note: event.target.value || null })} className="w-full rounded-xl border border-stone-300 px-4 py-3" /></label>
                <button className="h-13 w-full rounded-xl bg-emerald-700 font-semibold text-white">Kaution speichern</button>
              </form>
            </section>
          </div>
        );
      })()}

      {toast && <div className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-xl bg-stone-900 px-5 py-3 text-sm font-medium text-white shadow-xl" role="status">{toast}</div>}
    </main>
  );
}
