import type { MarketSession } from "./types";

const TZ = "America/New_York";

interface Parts {
  year: number;
  month: number;
  day: number;
  weekday: string;
  hour: number;
  minute: number;
}

function nyParts(now: Date): Parts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";
  return {
    year: Number(pick("year")),
    month: Number(pick("month")),
    day: Number(pick("day")),
    weekday: pick("weekday"),
    hour: Number(pick("hour")) % 24,
    minute: Number(pick("minute")),
  };
}

interface Day {
  year: number;
  month: number;
  day: number;
}

const keyOf = (d: Day) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
const dayOf = (year: number, month: number, day: number): Day => ({ year, month, day });
const weekdayOf = (d: Day) => new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();

function addDays(d: Day, delta: number): Day {
  const date = new Date(Date.UTC(d.year, d.month - 1, d.day + delta));
  return dayOf(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Ayın n. hafta günü (ör. 3. Pazartesi). */
function nthWeekday(year: number, month: number, weekday: number, n: number): Day {
  const first = weekdayOf(dayOf(year, month, 1));
  return dayOf(year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

/** Ayın son hafta günü (ör. son Pazartesi). */
function lastWeekday(year: number, month: number, weekday: number): Day {
  const last = new Date(Date.UTC(year, month, 0));
  const dow = last.getUTCDay();
  return dayOf(year, month, last.getUTCDate() - ((dow - weekday + 7) % 7));
}

/** Paskalya Pazarı (Anonim Gregoryen algoritması). */
function easterSunday(year: number): Day {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const v = h + l - 7 * m + 114;
  return dayOf(year, Math.floor(v / 31), (v % 31) + 1);
}

/** Hafta sonuna denk gelen tatilin gözlem günü. Cumartesi → cuma (Yılbaşı hariç). */
function observed(d: Day, shiftBack: boolean): Day | null {
  const dow = weekdayOf(d);
  if (dow === 0) return addDays(d, 1);
  if (dow === 6) return shiftBack ? addDays(d, -1) : null;
  return d;
}

interface YearRules {
  closed: Set<string>;
  early: Set<string>;
}

const rulesCache = new Map<number, YearRules>();

/** ABD (Nasdaq/NYSE) resmî tatilleri ve 13:00 erken kapanış günleri. */
function yearRules(year: number): YearRules {
  const cached = rulesCache.get(year);
  if (cached) return cached;

  const closed = new Set<string>();
  const addClosed = (d: Day | null) => {
    if (d) closed.add(keyOf(d));
  };
  addClosed(observed(dayOf(year, 1, 1), false)); // Yılbaşı (cumartesi telafi edilmez)
  addClosed(nthWeekday(year, 1, 1, 3)); // MLK Günü
  addClosed(nthWeekday(year, 2, 1, 3)); // Başkanlar Günü
  addClosed(addDays(easterSunday(year), -2)); // Kutsal Cuma
  addClosed(lastWeekday(year, 5, 1)); // Anma Günü
  if (year >= 2022) addClosed(observed(dayOf(year, 6, 19), true)); // Juneteenth
  addClosed(observed(dayOf(year, 7, 4), true)); // Bağımsızlık Günü
  addClosed(nthWeekday(year, 9, 1, 1)); // İşçi Bayramı
  const thanksgiving = nthWeekday(year, 11, 4, 4); // Şükran Günü
  addClosed(thanksgiving);
  addClosed(observed(dayOf(year, 12, 25), true)); // Noel

  const early = new Set<string>();
  const addEarly = (d: Day) => {
    const dow = weekdayOf(d);
    if (dow >= 1 && dow <= 5 && !closed.has(keyOf(d))) early.add(keyOf(d));
  };
  addEarly(addDays(thanksgiving, 1)); // Şükran Günü sonrası cuma
  addEarly(dayOf(year, 7, 3)); // 3 Temmuz
  addEarly(dayOf(year, 12, 24)); // 24 Aralık

  const rules = { closed, early };
  rulesCache.set(year, rules);
  return rules;
}

/** Okunur süre: "45 dk", "3 sa 10 dk", "1 gün 23 sa". */
function humanDuration(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} gün ${hours} sa` : mins > 0 ? `${days} gün ${mins} dk` : `${days} gün`;
  if (hours <= 0) return `${mins} dk`;
  return mins > 0 ? `${hours} sa ${mins} dk` : `${hours} sa`;
}

/** New York'un verilen andaki UTC ofseti (ms). Kışın -5 sa, yazın -4 sa. */
function nyOffsetMs(instantMs: number): number {
  const p = nyParts(new Date(instantMs));
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return wall - Math.floor(instantMs / 60_000) * 60_000;
}

/** New York duvar saatini (gün + günün dakikası) mutlak ana çevirir; yaz/kış saati farkını hesaba katar. */
function nyWallToInstant(d: Day, minutesOfDay: number): number {
  const guess = Date.UTC(d.year, d.month - 1, d.day, Math.floor(minutesOfDay / 60), minutesOfDay % 60);
  const first = guess - nyOffsetMs(guess);
  return guess - nyOffsetMs(first);
}

/** Hafta sonu ve tatilleri atlayıp bir sonraki açılışa (New York saatiyle 09:30) kalan milisaniye. */
function millisUntilOpen(nowMs: number, p: Parts, openMin: number): number {
  const today = dayOf(p.year, p.month, p.day);
  const current = p.hour * 60 + p.minute;
  for (let offset = 0; offset <= 10; offset++) {
    const d = addDays(today, offset);
    const dow = weekdayOf(d);
    if (dow === 0 || dow === 6) continue;
    if (yearRules(d.year).closed.has(keyOf(d))) continue;
    if (offset === 0 && current >= openMin) continue;
    const diff = nyWallToInstant(d, openMin) - nowMs;
    if (diff > 0) return diff;
  }
  return 0;
}

export function marketSession(now = new Date()): MarketSession {
  const parts = nyParts(now);
  const clock = new Intl.DateTimeFormat("tr-TR", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(now);

  const weekend = parts.weekday === "Sat" || parts.weekday === "Sun";
  const rules = yearRules(parts.year);
  const todayKey = keyOf(dayOf(parts.year, parts.month, parts.day));
  const holiday = !weekend && rules.closed.has(todayKey);
  const earlyClose = !weekend && !holiday && rules.early.has(todayKey);
  const current = parts.hour * 60 + parts.minute;

  const openMin = 9 * 60 + 30;
  const closeMin = (earlyClose ? 13 : 16) * 60;

  if (!weekend && !holiday) {
    if (current >= openMin && current < closeMin) {
      return {
        isOpen: true,
        label: "Seans açık",
        timezone: TZ,
        clock,
        nextEvent: `Kapanışa ${humanDuration(closeMin - current)}${earlyClose ? " · erken kapanış 13:00" : ""}`,
      };
    }
    if (current >= 4 * 60 && current < openMin) {
      return { isOpen: false, label: "Açılış öncesi", timezone: TZ, clock, nextEvent: `Açılışa ${humanDuration(openMin - current)}` };
    }
    if (current >= closeMin && current < 20 * 60) {
      return { isOpen: false, label: "Kapanış sonrası", timezone: TZ, clock, nextEvent: "Sonrası seans 20:00'de kapanır" };
    }
  }

  // Hafta sonu, resmî tatil veya seans dışı saat: bir sonraki açılışa geri sayım.
  return {
    isOpen: false,
    label: holiday ? "Resmî tatil" : "Seans kapalı",
    timezone: TZ,
    clock,
    nextEvent: `Açılışa ${humanDuration(Math.ceil(millisUntilOpen(now.getTime(), parts, openMin) / 60_000))}`,
  };
}
