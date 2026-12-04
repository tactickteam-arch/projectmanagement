/**
 * Fixed list of Indian states and union territories (spec: "State from a fixed list
 * of Indian states and UTs"). Codes follow ISO 3166-2:IN and are used in store codes
 * (SGM-<STATE>-...). Code choice to be confirmed — see REQUIREMENTS.md Q-STORE-CODE.
 */
export const INDIA_STATES = [
  { code: "AP", name: "Andhra Pradesh", type: "state" },
  { code: "AR", name: "Arunachal Pradesh", type: "state" },
  { code: "AS", name: "Assam", type: "state" },
  { code: "BR", name: "Bihar", type: "state" },
  { code: "CT", name: "Chhattisgarh", type: "state" },
  { code: "GA", name: "Goa", type: "state" },
  { code: "GJ", name: "Gujarat", type: "state" },
  { code: "HR", name: "Haryana", type: "state" },
  { code: "HP", name: "Himachal Pradesh", type: "state" },
  { code: "JH", name: "Jharkhand", type: "state" },
  { code: "KA", name: "Karnataka", type: "state" },
  { code: "KL", name: "Kerala", type: "state" },
  { code: "MP", name: "Madhya Pradesh", type: "state" },
  { code: "MH", name: "Maharashtra", type: "state" },
  { code: "MN", name: "Manipur", type: "state" },
  { code: "ML", name: "Meghalaya", type: "state" },
  { code: "MZ", name: "Mizoram", type: "state" },
  { code: "NL", name: "Nagaland", type: "state" },
  { code: "OD", name: "Odisha", type: "state" },
  { code: "PB", name: "Punjab", type: "state" },
  { code: "RJ", name: "Rajasthan", type: "state" },
  { code: "SK", name: "Sikkim", type: "state" },
  { code: "TN", name: "Tamil Nadu", type: "state" },
  { code: "TG", name: "Telangana", type: "state" },
  { code: "TR", name: "Tripura", type: "state" },
  { code: "UP", name: "Uttar Pradesh", type: "state" },
  { code: "UT", name: "Uttarakhand", type: "state" },
  { code: "WB", name: "West Bengal", type: "state" },
  { code: "AN", name: "Andaman and Nicobar Islands", type: "ut" },
  { code: "CH", name: "Chandigarh", type: "ut" },
  { code: "DH", name: "Dadra and Nagar Haveli and Daman and Diu", type: "ut" },
  { code: "DL", name: "Delhi", type: "ut" },
  { code: "JK", name: "Jammu and Kashmir", type: "ut" },
  { code: "LA", name: "Ladakh", type: "ut" },
  { code: "LD", name: "Lakshadweep", type: "ut" },
  { code: "PY", name: "Puducherry", type: "ut" },
] as const;

export type StateCode = (typeof INDIA_STATES)[number]["code"];

export function isStateCode(value: string): value is StateCode {
  return INDIA_STATES.some((s) => s.code === value);
}

export function stateName(code: string): string {
  return INDIA_STATES.find((s) => s.code === code)?.name ?? code;
}

/** Other spellings used by India Post and OpenStreetMap. */
const STATE_ALIASES: Record<string, StateCode> = {
  orissa: "OD",
  pondicherry: "PY",
  uttaranchal: "UT",
  "nct of delhi": "DL",
  "new delhi": "DL",
  "national capital territory of delhi": "DL",
  "andaman and nicobar": "AN",
  "dadra and nagar haveli": "DH",
  "daman and diu": "DH",
  "jammu and kashmir": "JK",
  chattisgarh: "CT",
  telengana: "TG",
};

const normaliseStateName = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** State/UT code for a state name as written by India Post or OpenStreetMap ("Tamil Nadu",
 * "Jammu & Kashmir", "Orissa", …); null when it is not a known state. */
export function stateCodeFromName(name: string | null | undefined): StateCode | null {
  if (!name) return null;
  const key = normaliseStateName(name);
  const exact = INDIA_STATES.find((s) => normaliseStateName(s.name) === key);
  if (exact) return exact.code;
  if (STATE_ALIASES[key]) return STATE_ALIASES[key];
  const alias = Object.entries(STATE_ALIASES).find(([k]) => key.startsWith(k));
  return alias ? alias[1] : null;
}
