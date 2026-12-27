// Who may use the server. Each person has a passcode, and a separate progress record.

export interface Person { id: string; passcode: string; /** Whether this person may use the AI, which costs credit. */ ai: boolean }

export interface PeopleSettings {
  /** The owner's passcode. */
  PASSCODE: string;
  /** Optional, for more people: a list such as [{"id":"sam","passcode":"…","ai":false}]. Never change an id, because it names the record. */
  PEOPLE?: string;
}

function others(text: string | undefined): Person[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as Partial<Person>[];
    return list.flatMap(({ id, passcode, ai }) => (id && passcode && id !== "owner" ? [{ id, passcode, ai: ai === true }] : []));
  } catch {
    console.error("The secret PEOPLE isn't valid JSON");
    return [];
  }
}

export async function samePasscode(given: string, expected: string): Promise<boolean> {
  const hash = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]!), 0) === 0;
}

export async function findPerson(given: string, settings: PeopleSettings): Promise<Person | undefined> {
  const people = [{ id: "owner", passcode: settings.PASSCODE, ai: true }, ...others(settings.PEOPLE)];
  const matches = await Promise.all(people.map((p) => samePasscode(given, p.passcode)));
  return people[matches.indexOf(true)];
}
