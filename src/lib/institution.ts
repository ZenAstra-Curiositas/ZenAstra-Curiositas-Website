import { site } from './data.ts';
import { getTeam } from './content.ts';
import { buildNow, formatDate } from './format.ts';

/**
 * Values that depend on the date the site is built. Everything else comes straight from the settings files.
 * The establishment is only called "Established" once the owner has confirmed it (site.establishment.confirmed).
 * The wording is fixed when the site is built, so deploy again after the planned date.
 */
export interface Institution {
  tagline: string;
  establishment: { date: Date; label: string; short: string; established: boolean };
}

let cache: Institution | undefined;
export async function getInstitution(): Promise<Institution> {
  if (cache) return cache;
  const date = site.establishment.plannedDate;
  const started = buildNow() >= date;
  const established = started && site.establishment.confirmed;
  const when = formatDate(date);
  const label = established
    ? `Established ${when}`
    : started
      ? `Founding date: ${when}`
      : `Planned establishment: ${when}`;
  const short = established ? `Established ${when}` : started ? `Founded ${when}` : `Planned ${when}`;

  cache = {
    tagline: site.tagline,
    establishment: { date, label, short: started && !established ? `Dated ${when}` : short, established },
  };
  return cache;
}

/** Public holders of a charter office. Names appear ONLY for profiles that have passed the privacy gate. */
export async function holdersOf(officeSlug: string): Promise<string[]> {
  return (await getTeam()).filter((m) => m.data.offices.includes(officeSlug)).map((m) => m.data.name);
}
