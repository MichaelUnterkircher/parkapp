// Sonnenzeiten und Schusszeit
import { SUN_BOZEN } from './sun-bozen.js';

const TZ = 'Europe/Rome';
const BOZEN = { lat: 46.4983, lng: 11.3548 };
const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function romeParts(d) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute };
}
export const romeToday = () => romeParts(new Date()).date;

// Ortszeit (Rom) eines Tages + Minuten seit Mitternacht -> Date (UTC), sommerzeitfest
export function romeInstant(ymd, minutes) {
  const [y, m, d] = ymd.split('-').map(Number);
  const hh = Math.floor(minutes / 60), mm = minutes % 60;
  const naive = Date.UTC(y, m - 1, d, hh, mm);
  for (const off of [1, 2]) {
    const cand = new Date(naive - off * 3600e3);
    const p = romeParts(cand);
    if (p.date === ymd && p.hour === hh && p.minute === mm) return cand;
  }
  return new Date(naive - 3600e3);
}

const toMin = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(2, 4);
export const minToHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;

// NOAA-Sonnenstandsrechnung (Reserve, falls ein Tag nicht im Kalender steht); Ergebnis in UTC-Minuten
function noaa(ymd, rise) {
  const [y, m, d] = ymd.split('-').map(Number);
  const rad = Math.PI / 180;
  const N = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5);
  const lngHour = BOZEN.lng / 15;
  const t = N + ((rise ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  let L = M + 1.916 * Math.sin(M * rad) + 0.020 * Math.sin(2 * M * rad) + 282.634;
  L = ((L % 360) + 360) % 360;
  let RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
  RA = ((RA % 360) + 360) % 360;
  RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
  const sinDec = 0.39782 * Math.sin(L * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(BOZEN.lat * rad)) / (cosDec * Math.cos(BOZEN.lat * rad));
  let H = Math.acos(cosH) / rad;
  H = (rise ? 360 - H : H) / 15;
  const T = H + RA - 0.06571 * t - 6.622;
  return ((((T - lngHour) % 24) + 24) % 24) * 60;
}

// Sonnenaufgang/-untergang für Bozen in Ortszeit-Minuten
export function sunBozen(ymd) {
  const v = SUN_BOZEN[ymd];
  if (v) return { rise: toMin(v.slice(0, 4)), set: toMin(v.slice(4, 8)), source: 'kalender' };
  const local = (utcMin) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const p = romeParts(new Date(Date.UTC(y, m - 1, d) + Math.round(utcMin) * 60000));
    return p.hour * 60 + p.minute;
  };
  return { rise: local(noaa(ymd, true)), set: local(noaa(ymd, false)), source: 'berechnet' };
}

// Schusszeit eines Tages für ein Gebiet
//   offset: Korrektur gegenüber Bozen in Minuten (z.B. +2 für Schlanders)
//   startBefore: Minuten vor Sonnenaufgang; endOffset: Minuten relativ zum Sonnenuntergang (negativ = vorher)
export function shootingWindow(ymd, offset, startBefore, endOffset) {
  const s = sunBozen(ymd);
  const rise = s.rise + offset, set = s.set + offset;
  const start = rise - startBefore, end = set + endOffset;
  return {
    date: ymd, source: s.source,
    sunrise: minToHHMM(rise), sunset: minToHHMM(set),
    start: minToHHMM(start), end: minToHHMM(end),
    start_at: romeInstant(ymd, start).toISOString(), end_at: romeInstant(ymd, end).toISOString(),
  };
}
