const TIME_ZONE = "Africa/Lagos";
const OPEN_MINUTE = 9 * 60;
const CLOSE_MINUTE = 17 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_MINUTES = 5 * 60;

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function getLagosParts(date: Date) {
  const parts = dateFormatter.formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
  };
}

function lagosDayStartUtc(date: Date) {
  const { year, month, day } = getLagosParts(date);
  return Date.UTC(year, month - 1, day) - 60 * 60 * 1000;
}

export function operationalMinutesBetween(
  start: Date,
  end: Date,
  stopAfterMinutes = Number.POSITIVE_INFINITY
) {
  if (end <= start) return 0;

  let totalMinutes = 0;
  let dayStart = lagosDayStartUtc(start);
  const startMs = start.getTime();
  const endMs = end.getTime();

  while (dayStart < endMs && totalMinutes < stopAfterMinutes) {
    const localDate = new Date(dayStart + 12 * 60 * 60 * 1000);
    const localParts = getLagosParts(localDate);
    const weekday = new Date(
      Date.UTC(localParts.year, localParts.month - 1, localParts.day)
    ).getUTCDay();

    if (weekday >= 1 && weekday <= 6) {
      const openAt = dayStart + OPEN_MINUTE * 60 * 1000;
      const closeAt = dayStart + CLOSE_MINUTE * 60 * 1000;
      const intervalStart = Math.max(startMs, openAt);
      const intervalEnd = Math.min(endMs, closeAt);
      if (intervalEnd > intervalStart) {
        totalMinutes += (intervalEnd - intervalStart) / 60_000;
      }
    }

    dayStart += DAY_MS;
  }
  return totalMinutes;
}

export function isReminderDue(start: Date, now: Date) {
  return operationalMinutesBetween(start, now, REMINDER_MINUTES) >= REMINDER_MINUTES;
}

export function isOperationalTime(now: Date) {
  const { year, month, day, hour, minute } = getLagosParts(now);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const minuteOfDay = hour * 60 + minute;
  return weekday >= 1 && weekday <= 6 &&
    minuteOfDay >= OPEN_MINUTE &&
    minuteOfDay < CLOSE_MINUTE;
}
