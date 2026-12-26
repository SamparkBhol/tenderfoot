const ROWS = `ZZ ZZZ Unknown
AT AUT Austria
BE BEL Belgium
BG BGR Bulgaria
HR HRV Croatia
CY CYP Cyprus
CZ CZE Czechia
DK DNK Denmark
EE EST Estonia
FI FIN Finland
FR FRA France
DE DEU Germany
GR GRC Greece
HU HUN Hungary
IE IRL Ireland
IT ITA Italy
LV LVA Latvia
LT LTU Lithuania
LU LUX Luxembourg
MT MLT Malta
NL NLD Netherlands
PL POL Poland
PT PRT Portugal
RO ROU Romania
SK SVK Slovakia
SI SVN Slovenia
ES ESP Spain
SE SWE Sweden
IS ISL Iceland
LI LIE Liechtenstein
NO NOR Norway
CH CHE Switzerland
GB GBR United Kingdom
US USA United States
AL ALB Albania
BA BIH Bosnia and Herzegovina
ME MNE Montenegro
MK MKD North Macedonia
RS SRB Serbia
TR TUR Türkiye
UA UKR Ukraine
MD MDA Moldova
GE GEO Georgia
XK XKX Kosovo
CA CAN Canada
AU AUS Australia
JP JPN Japan
IL ISR Israel
IN IND India
CN CHN China
KR KOR South Korea
SG SGP Singapore
ZA ZAF South Africa
BR BRA Brazil
MX MEX Mexico
AE ARE United Arab Emirates
NZ NZL New Zealand
AM ARM Armenia
MA MAR Morocco
TN TUN Tunisia
EG EGY Egypt
KE KEN Kenya
NG NGA Nigeria`;

export interface Country {
  a2: string;
  a3: string;
  name: string;
}

export const COUNTRIES: Country[] = ROWS.split("\n").map((r) => {
  const [a2, a3, ...name] = r.split(" ");
  return { a2, a3, name: name.join(" ") };
});

const BY_A3 = new Map(COUNTRIES.map((c, i) => [c.a3, i]));
const BY_A2 = new Map(COUNTRIES.map((c, i) => [c.a2, i]));

export function countryIndex(code: string | undefined | null): number {
  if (!code) return 0;
  const c = code.trim().toUpperCase();
  if (c === "UK") return BY_A2.get("GB") ?? 0;
  return (c.length === 3 ? BY_A3.get(c) : BY_A2.get(c)) ?? 0;
}

export function countryCode(index: number): string {
  return COUNTRIES[index]?.a2 ?? "ZZ";
}
