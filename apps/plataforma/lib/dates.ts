// Building an Intl formatter is far slower than using one, and reports format every attempt.
const schoolDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
});
/** Calendar day (YYYY-MM-DD) in the schools' time zone. */
export function localDay(value: string | Date): string {
  return schoolDay.format(new Date(value));
}
