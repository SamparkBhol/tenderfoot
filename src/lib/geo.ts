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
NG NGA Nigeria
AF AFG Afghanistan
BD BGD Bangladesh
BT BTN Bhutan
KH KHM Cambodia
FJ FJI Fiji
ID IDN Indonesia
KZ KAZ Kazakhstan
KI KIR Kiribati
KG KGZ Kyrgyzstan
LA LAO Laos
MY MYS Malaysia
MV MDV Maldives
MH MHL Marshall Islands
FM FSM Micronesia
MN MNG Mongolia
MM MMR Myanmar
NP NPL Nepal
PK PAK Pakistan
PW PLW Palau
PG PNG Papua New Guinea
PH PHL Philippines
WS WSM Samoa
SB SLB Solomon Islands
LK LKA Sri Lanka
TJ TJK Tajikistan
TH THA Thailand
TL TLS Timor-Leste
TO TON Tonga
TM TKM Turkmenistan
TV TUV Tuvalu
UZ UZB Uzbekistan
VU VUT Vanuatu
VN VNM Vietnam
TW TWN Taiwan
HK HKG Hong Kong
AZ AZE Azerbaijan
AO AGO Angola
BJ BEN Benin
BW BWA Botswana
BF BFA Burkina Faso
BI BDI Burundi
CV CPV Cabo Verde
CM CMR Cameroon
CF CAF Central African Republic
TD TCD Chad
KM COM Comoros
CG COG Congo
CD COD DR Congo
CI CIV Côte d'Ivoire
DJ DJI Djibouti
GQ GNQ Equatorial Guinea
ER ERI Eritrea
SZ SWZ Eswatini
ET ETH Ethiopia
GA GAB Gabon
GM GMB Gambia
GH GHA Ghana
GN GIN Guinea
GW GNB Guinea-Bissau
LS LSO Lesotho
LR LBR Liberia
LY LBY Libya
MG MDG Madagascar
MW MWI Malawi
ML MLI Mali
MR MRT Mauritania
MU MUS Mauritius
MZ MOZ Mozambique
NA NAM Namibia
NE NER Niger
RW RWA Rwanda
ST STP São Tomé and Príncipe
SN SEN Senegal
SC SYC Seychelles
SL SLE Sierra Leone
SO SOM Somalia
SS SSD South Sudan
SD SDN Sudan
TZ TZA Tanzania
TG TGO Togo
UG UGA Uganda
ZM ZMB Zambia
ZW ZWE Zimbabwe
DZ DZA Algeria
AR ARG Argentina
BB BRB Barbados
BZ BLZ Belize
BO BOL Bolivia
CL CHL Chile
CO COL Colombia
CR CRI Costa Rica
DM DMA Dominica
DO DOM Dominican Republic
EC ECU Ecuador
SV SLV El Salvador
GD GRD Grenada
GT GTM Guatemala
GY GUY Guyana
HT HTI Haiti
HN HND Honduras
JM JAM Jamaica
NI NIC Nicaragua
PA PAN Panama
PY PRY Paraguay
PE PER Peru
LC LCA Saint Lucia
VC VCT Saint Vincent and the Grenadines
SR SUR Suriname
TT TTO Trinidad and Tobago
UY URY Uruguay
VE VEN Venezuela
IQ IRQ Iraq
JO JOR Jordan
KW KWT Kuwait
LB LBN Lebanon
OM OMN Oman
PS PSE Palestine
QA QAT Qatar
SA SAU Saudi Arabia
SY SYR Syria
YE YEM Yemen
BH BHR Bahrain
BY BLR Belarus
NR NRU Nauru`;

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

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();

const ALIAS: Record<string, string> = {
  "congo democratic republic of": "CD", "congo republic of": "CG", "viet nam": "VN", "lao people s democratic republic": "LA",
  "egypt arab republic of": "EG", "gambia the": "GM", "kyrgyz republic": "KG", "yemen republic of": "YE", "turkiye": "TR", "turkey": "TR",
  "cote d ivoire": "CI", "micronesia federated states of": "FM", "west bank and gaza": "PS", "korea republic of": "KR", "slovak republic": "SK",
  "sao tome and principe": "ST", "st lucia": "LC", "st vincent and the grenadines": "VC", "somalia federal republic of": "SO",
  "timor leste": "TL", "cabo verde": "CV", "swaziland": "SZ", "czech republic": "CZ", "russian federation": "RU"
};

const BY_NAME = new Map(COUNTRIES.map((c) => [fold(c.name), c.a2]));

export function countryByName(name: string | undefined): string {
  const f = fold(name ?? "");
  return BY_NAME.get(f) ?? ALIAS[f] ?? "ZZ";
}

const list = (s: string) => s.split(" ");

export const REGIONS: Record<string, string[]> = {
  eu: list("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH"),
  uk: ["GB"],
  us: ["US"],
  americas: list("US CA MX BR AR BB BZ BO CL CO CR DM DO EC SV GD GT GY HT HN JM NI PA PY PE LC VC SR TT UY VE"),
  asia: list("AF BD BT KH ID IN JP KZ KG LA MY MV MN MM NP PK PH KR SG LK TJ TH TL TM UZ VN TW HK CN AZ AM GE"),
  pacific: list("AU NZ FJ KI MH FM PW PG WS SB TO TV VU NR"),
  africa: list("ZA AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO SS SD TZ TG TN UG ZM ZW DZ EG"),
  mideast: list("AE IQ IL JO KW LB OM PS QA SA SY YE BH TR")
};
