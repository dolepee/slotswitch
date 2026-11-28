import type { Clinic, Reservation } from "./chain.ts";

export type Desk = "A" | "B";
export type SetupRow = { alias: string; address: string; appointment?: { desk: Desk; start: number } };
type SetupCall = { method: "Enroll" | "Issue"; args: (number | string)[] };
export type SetupReview = { row: SetupRow; status: "ready" | "confirmed" | "other desk" | "needs review"; note?: string; call?: SetupCall };

export const setupSheetLimit = 8_192;
const maxTeams = 12;
const maxSlots = 32;
const appointmentSeconds = 15 * 60;
const onyxAlphabet = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const bech32Generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function validAddress(address: string) {
  if (address.length !== 40 || !address.startsWith("g1")) return false;
  const words = Array.from(address.slice(2), char => onyxAlphabet.indexOf(char));
  if (words.includes(-1)) return false;
  const prefix = "g".charCodeAt(0);
  let checksum = 1;
  for (const word of [prefix >> 5, 0, prefix & 31, ...words]) {
    const top = checksum >>> 25;
    checksum = ((checksum & 0x1ffffff) << 5) ^ word;
    for (const [bit, generator] of bech32Generators.entries()) {
      if ((top >>> bit) & 1) checksum ^= generator;
    }
  }
  return checksum === 1;
}

function readWat(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(value)) return;
  const minute = value.replace(" ", "T");
  const time = Date.parse(`${minute}:00+01:00`);
  if (Number.isFinite(time) && new Date(time + 3_600_000).toISOString().slice(0, 16) === minute) return time / 1000;
}

function splitRow(line: string, separator: string, number: number) {
  return line.split(separator).map(raw => {
    const field = raw.trim();
    if (!field.includes('"')) return field;
    if (/^"[^"]*"$/.test(field)) return field.slice(1, -1).trim();
    throw new Error(`Row ${number} has an incomplete quoted cell.`);
  });
}

export function parseSetupSheet(text: string): SetupRow[] {
  if (text.length > setupSheetLimit) throw new Error("Use a roster sheet under 8 KB.");
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => line.trim());
  if (!lines.length) throw new Error("Paste a roster or choose a sheet to review.");
  const separator = lines[0].line.includes("\t") ? "\t" : ",";
  const first = splitRow(lines[0].line, separator, lines[0].number);
  if (![2, 4].includes(first.length)) throw new Error("Use alias and address columns, with desk and start columns for appointments.");
  const heading = first.join(",").toLowerCase();
  const rows = heading === "alias,address" || heading === "alias,address,desk,start" ? lines.slice(1) : lines;
  if (!rows.length || rows.length > maxTeams) throw new Error("Include between 1 and 12 teams.");
  const uniqueAddresses = new Set<string>();
  const uniqueAliases = new Set<string>();

  return rows.map(({ line, number }) => {
    const fields = splitRow(line, separator, number);
    if (![2, 4].includes(fields.length) || fields.length !== first.length) {
      throw new Error(`Row ${number} needs the same columns as the first row.`);
    }
    const [alias, address, deskValue, startValue] = fields;
    if (!/^[A-Za-z0-9 -]{1,24}$/.test(alias)) throw new Error(`Row ${number} needs a public alias of 1–24 letters, digits, spaces, or hyphens.`);
    if (!validAddress(address)) throw new Error(`Row ${number} has an invalid Onyx address.`);
    if (uniqueAddresses.has(address)) throw new Error(`Row ${number} repeats an Onyx address.`);
    if (uniqueAliases.has(alias.toLowerCase())) throw new Error(`Row ${number} repeats a public alias.`);
    uniqueAddresses.add(address);
    uniqueAliases.add(alias.toLowerCase());
    if (!deskValue && !startValue) return { alias, address };
    const desk = deskValue?.toUpperCase().replace(/^DESK /, "");
    if (desk !== "A" && desk !== "B") throw new Error(`Row ${number} needs Desk A or Desk B.`);
    const start = readWat(startValue ?? "");
    if (start === undefined) throw new Error(`Row ${number} needs a WAT start entered as YYYY-MM-DD HH:MM.`);
    return { alias, address, appointment: { desk, start } };
  });
}

export function reviewSetup(rows: SetupRow[], clinic: Clinic, roster: Reservation[], chainTime: number, address: string): SetupReview[] {
  const issuer = clinic.issuers.indexOf(address);
  const active = roster.filter(slot => slot.active);
  let room = clinic.accepted ? maxSlots - active.length : maxTeams - clinic.teams.length;
  const sameDesk: Desk = issuer === 0 ? "A" : "B";
  const overlaps = (left: number, right: number) => Math.abs(left - right) < appointmentSeconds;

  return rows.map((row): SetupReview => {
    const member = clinic.teams.find(team => team.address === row.address);
    const problem = (note: string): SetupReview => ({ row, status: "needs review", note });
    const ready = (call: SetupCall): SetupReview => {
      if (room <= 0) return problem(`The clinic has no room for more ${clinic.accepted ? "appointments" : "teams"}.`);
      room -= 1;
      return { row, status: "ready", call };
    };
    if (!clinic.accepted) {
      if (member) return member.alias === row.alias ? { row, status: "confirmed" } : problem(`Enrolled as ${member.alias}.`);
      if (issuer !== 0 || chainTime >= clinic.cutoff) return problem("The draft is no longer open for enrollment from this desk.");
      if (clinic.teams.some(team => team.alias.toLowerCase() === row.alias.toLowerCase())) return problem("This alias is already enrolled with another address.");
      return ready({ method: "Enroll", args: [clinic.id, row.address, row.alias] });
    }

    const planned = row.appointment;
    if (!planned) return problem("Add an issuing desk and a start time.");
    const booking = active.find(slot => slot.holder === row.address);
    if (booking && member?.alias === row.alias && booking.issuer === clinic.issuers[planned.desk === "A" ? 0 : 1] && booking.start === planned.start) {
      return { row, status: "confirmed" };
    }
    if (planned.desk !== sameDesk) return { row, status: "other desk" };
    if (issuer < 0) return problem("Connect the wallet for this issuing desk.");
    if (!member) return problem("This team is missing from the accepted roster.");
    if (member.alias !== row.alias) return problem(`Enrolled as ${member.alias}.`);
    if (booking) return problem("This team already has an active appointment.");
    if (planned.start <= chainTime || planned.start < clinic.start || planned.start > clinic.end - appointmentSeconds) {
      return problem("Choose a future appointment that fits inside the clinic window.");
    }
    if (active.some(slot => slot.issuer === address && overlaps(slot.start, planned.start))) {
      return problem("This time overlaps an appointment already issued by this desk.");
    }
    if (rows.some(other => other.address !== row.address && other.appointment &&
      other.appointment.desk === sameDesk && overlaps(other.appointment.start, planned.start))) {
      return problem("This time overlaps another row for this desk.");
    }
    return ready({ method: "Issue", args: [clinic.id, planned.start, row.address] });
  });
}
