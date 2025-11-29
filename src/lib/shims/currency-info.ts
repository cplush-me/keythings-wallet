import dataset from '../currency-data.json';

type CountryRecord = (typeof dataset.countries)[number];
type CurrencyRecord = (typeof dataset.currencies)[number];

export type ISOCountryCode = CountryRecord['code'];
export type ISOCountryNumber = CountryRecord['numericCode'];
export type ISOCurrencyCode = CurrencyRecord['code'];
export type ISOCurrencyNumber = CurrencyRecord['isoNumber'];
export type ISOCurrencyPrecision = CurrencyRecord['precision'];
export type CountryRegion = CountryRecord['region'];

const COUNTRY_CODES: ISOCountryCode[] = dataset.countries.map((entry) => entry.code);
const CURRENCY_CODES: ISOCurrencyCode[] = dataset.currencies.map((entry) => entry.code);

const countryByCode = new Map<ISOCountryCode, CountryRecord>();
const countryByLong = new Map<string, ISOCountryCode>();
const countryByNumeric = new Map<string, ISOCountryCode>();
const countriesByCurrency = new Map<ISOCurrencyCode, ISOCountryCode[]>();
const currencyByCode = new Map<ISOCurrencyCode, CurrencyRecord>();
const currencyByIsoNumber = new Map<string, ISOCurrencyCode>();

for (const entry of dataset.countries) {
  const code = entry.code;
  countryByCode.set(code, entry);
  if (entry.longCode) {
    countryByLong.set(entry.longCode.toUpperCase(), code);
  }
  if (entry.numericCode) {
    countryByNumeric.set(String(entry.numericCode), code);
  }
  const currencyCode = entry.currency;
  if (!countriesByCurrency.has(currencyCode)) {
    countriesByCurrency.set(currencyCode, []);
  }
  countriesByCurrency.get(currencyCode)?.push(code);
}

for (const entry of dataset.currencies) {
  const code = entry.code;
  currencyByCode.set(code, entry);
  currencyByIsoNumber.set(String(entry.isoNumber), code);
}

const normalizeCountryCode = (value: string): ISOCountryCode | null => {
  const upper = value.trim().toUpperCase();
  if (countryByCode.has(upper)) {
    return(upper);
  }
  const fromLong = countryByLong.get(upper);
  if (fromLong) {
    return(fromLong);
  }
  const numericMatch = countryByNumeric.get(value.trim());
  if (numericMatch) {
    return(numericMatch);
  }
  return(null);
};

const normalizeCurrencyCode = (value: string | number): ISOCurrencyCode | null => {
  const candidate = typeof value === 'number' ? String(value) : value;
  const upper = candidate.trim().toUpperCase();
  if (currencyByCode.has(upper)) {
    return(upper);
  }
  const fromIsoNumber = currencyByIsoNumber.get(candidate.trim());
  if (fromIsoNumber) {
    return(fromIsoNumber);
  }
  return(null);
};

const buildTextFlag = (code: ISOCountryCode): string => {
  const palette = ['#0f172a', '#1d4ed8', '#2563eb', '#ea580c', '#d97706', '#0d9488'];
  const color = palette[(code.charCodeAt(0) + code.charCodeAt(1)) % palette.length];
  const gradient = `${color}e0`;
  return(`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="20" viewBox="0 0 28 20" role="img" aria-label="${code} flag"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0%" stop-color="${color}"/><stop offset="100%" stop-color="${gradient}"/></linearGradient></defs><rect width="28" height="20" rx="3" fill="url(#g)"/><text x="14" y="13" text-anchor="middle" fill="#ffffff" font-family="Inter, Arial, sans-serif" font-size="10" font-weight="700">${code}</text></svg>`);
};

export async function getFlagSvg(code: ISOCountryCode): Promise<string> {
  const normalized = normalizeCountryCode(code);
  if (!normalized) {
    throw(new Error(`Invalid country code: ${String(code)}`));
  }
  return(buildTextFlag(normalized));
}

export class Currency {
  code: ISOCurrencyCode;
  name: string;
  precision: ISOCurrencyPrecision;
  isoNumber: ISOCurrencyNumber;

  private static allowed?: ISOCurrencyCode[];

  private static ensureAllowed(code: ISOCurrencyCode): void {
    const allowed = this.allowed ?? CURRENCY_CODES;
    if (!allowed.includes(code)) {
      throw(new Error(`Currency code not allowed: ${code}`));
    }
  }

  private static resolve(input: unknown): ISOCurrencyCode | null {
    if (typeof input === 'string' || typeof input === 'number') {
      return(normalizeCurrencyCode(input));
    }
    return(null);
  }

  static allowCurrencies(codes: ISOCurrencyCode[]): void {
    const validated = codes.map((code) => this.assertCurrencyCode(code));
    this.allowed = validated;
  }

  static get allowedCurrencies(): ISOCurrencyCode[] {
    return(this.allowed ?? CURRENCY_CODES);
  }

  static get allCurrencyCodes(): ISOCurrencyCode[] {
    return(CURRENCY_CODES);
  }

  static isCurrencyCode(input: unknown): input is ISOCurrencyCode {
    return(typeof input === 'string' && normalizeCurrencyCode(input) !== null);
  }

  static assertCurrencyCode(input: unknown): ISOCurrencyCode {
    const normalized = this.resolve(input);
    if (!normalized) {
      throw(new Error(`Invalid currency code: ${String(input)}`));
    }
    return(normalized);
  }

  static isISOCurrencyNumber(input: unknown): input is ISOCurrencyNumber {
    if (typeof input !== 'string' && typeof input !== 'number') {
      return(false);
    }
    const normalized = typeof input === 'number' ? input.toString() : input.trim();
    return(currencyByIsoNumber.has(normalized));
  }

  static assertISOCurrencyNumber(input: unknown): ISOCurrencyNumber {
    if (!this.isISOCurrencyNumber(input)) {
      throw(new Error(`Invalid ISO number: ${String(input)}`));
    }
    return(typeof input === 'number' ? (String(input)) : (input));
  }

  constructor(input: ISOCurrencyCode  , bypassWhitelist = false) {
    const normalized = Currency.assertCurrencyCode(input);
    if (!bypassWhitelist) {
      Currency.ensureAllowed(normalized);
    }
    const entry = currencyByCode.get(normalized);
    if (!entry) {
      throw(new Error(`Invalid currency code: ${normalized}`));
    }
    this.code = entry.code;
    this.name = entry.name;
    this.precision = entry.precision;
    this.isoNumber = entry.isoNumber;
  }

  get country(): Country[] {
    const normalized = normalizeCurrencyCode(this.code);
    if (!normalized) {
      throw(new Error(`Invalid currency code: ${String(this.code)}`));
    }
    const matches = countriesByCurrency.get(normalized);
    if (!matches || matches.length === 0) {
      throw(new Error(`No countries found for currency code: ${normalized}`));
    }
    // Return array of country data without creating Country instances to avoid circular reference
    return(matches.map((entry) => {
      // Create a simple object with the Country interface
      const countryData = {
        code: entry,
        name: countryByCode.get(entry)?.name || '',
        toJSON: () => ({ name: countryData.name, code: countryData.code })
      };
      return countryData as Country;
    }));
  }

  toJSON(): { [key: string]: unknown } {
    return({
      code: this.code,
      isoNumber: this.isoNumber,
      precision: this.precision,
      name: this.name
    });
  }
}

export class Country {
  #currencyCode: ISOCurrencyCode;
  code: ISOCountryCode;
  name: string;
  longCode?: string;
  numericCode?: ISOCountryNumber;
  dialCode?: string;
  region?: CountryRegion;

  private static allowed?: ISOCountryCode[];

  private static ensureAllowed(code: ISOCountryCode): void {
    const allowed = this.allowed ?? COUNTRY_CODES;
    if (!allowed.includes(code)) {
      throw(new Error(`Country ${code} is not whitelisted`));
    }
  }

  private static resolve(input: unknown): ISOCountryCode | null {
    if (typeof input === 'string') {
      return(normalizeCountryCode(input));
    }
    if (typeof input === 'number') {
      const padded = input.toString().padStart(3, '0');
      return(normalizeCountryCode(padded));
    }
    return(null);
  }

  static allowCountries(codes: ISOCountryCode[]): void {
    const validated = codes.map((code) => this.assertCountryCode(code));
    this.allowed = validated;
  }

  static get allowedCountries(): ISOCountryCode[] {
    return(this.allowed ?? COUNTRY_CODES);
  }

  static get allCountryCodes(): ISOCountryCode[] {
    return(COUNTRY_CODES);
  }

  static isCountryCode(input: unknown): input is ISOCountryCode {
    return(typeof input === 'string' && normalizeCountryCode(input) !== null);
  }

  static assertCountryCode(input: unknown): ISOCountryCode {
    const normalized = this.resolve(input);
    if (!normalized) {
      throw(new Error(`Invalid country code: ${String(input)}`));
    }
    return(normalized);
  }

  static isLongCountryCode(input: unknown): input is string {
    return(typeof input === 'string' && countryByLong.has(input.trim().toUpperCase()));
  }

  static assertLongCountryCode(input: unknown): string {
    if (!this.isLongCountryCode(input)) {
      throw(new Error(`Invalid long country code: ${String(input)}`));
    }
    return(input.trim().toUpperCase());
  }

  static isISOCountryNumber(input: unknown): input is ISOCountryNumber {
    if (typeof input !== 'string' && typeof input !== 'number') {
      return(false);
    }
    const normalized = typeof input === 'number' ? input.toString().padStart(3, '0') : input.trim();
    return(countryByNumeric.has(normalized));
  }

  static assertISOCountryNumber(input: unknown): ISOCountryNumber {
    if (!this.isISOCountryNumber(input)) {
      throw(new Error(`Invalid ISO country number: ${String(input)}`));
    }
    return(typeof input === 'number'
      ? (String(input).padStart(3, '0'))
      : (input));
  }

  static findByCurrencyCode(code: ISOCurrencyCode): Country[] {
    const normalized = normalizeCurrencyCode(code);
    if (!normalized) {
      throw(new Error(`Invalid currency code: ${String(code)}`));
    }
    const matches = countriesByCurrency.get(normalized);
    if (!matches || matches.length === 0) {
      throw(new Error(`No countries found for currency code: ${normalized}`));
    }
    return(matches.map((entry) => new Country(entry, true)));
  }

  constructor(input: ISOCountryCode   | number, bypassWhitelist = false) {
    const normalized = Country.assertCountryCode(input);
    if (!bypassWhitelist) {
      Country.ensureAllowed(normalized);
    }
    const entry = countryByCode.get(normalized);
    if (!entry) {
      throw(new Error(`Cannot find country data for code ${normalized}`));
    }
    this.code = entry.code;
    this.name = entry.name;
    this.longCode = entry.longCode ?? undefined;
    this.numericCode = entry.numericCode ?? undefined;
    this.dialCode = entry.dialCode ?? undefined;
    this.region = entry.region ?? undefined;
    this.#currencyCode = entry.currency;
  }

  get currency(): Currency {
    return(new Currency(this.#currencyCode, true));
  }

  async getFlag(): Promise<string> {
    return(await getFlagSvg(this.code));
  }

  toJSON(): { [key: string]: unknown } {
    return({
      name: this.name,
      code: this.code,
      longCode: this.longCode,
      numericCode: this.numericCode,
      dialCode: this.dialCode,
      region: this.region
    });
  }
}



