import { Application } from "@/lib/api";

const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Cities outside this list still count, they just have no dot on the globe.
const places: Record<string, [number, number]> = {
  guadalajara: [20.67, -103.35],
  monterrey: [25.69, -100.32],
  "ciudad de mexico": [19.43, -99.13],
  puebla: [19.04, -98.2],
  queretaro: [20.59, -100.39],
  leon: [21.12, -101.68],
  tijuana: [32.51, -117.04],
  merida: [20.97, -89.62],
  cancun: [21.16, -86.85],
  madrid: [40.42, -3.7],
  barcelona: [41.39, 2.17],
  valencia: [39.47, -0.38],
  sevilla: [37.39, -5.98],
  zaragoza: [41.65, -0.89],
  malaga: [36.72, -4.42],
  bilbao: [43.26, -2.93],
};

// One colour per city, the same on the globe, in its list and in the chart.
const colors: Record<string, string> = {
  madrid: "#f54a00",
  monterrey: "#3b82f6",
  valencia: "#ffb900",
  guadalajara: "#55675b",
  "ciudad de mexico": "#8ba4a9",
  barcelona: "#3a5256",
};
export const cityColor = (name: string) => colors[plain(name)] || "#90a596";

// Ana Sofía may save a country without its accent, and it is still one country.
const countries: Record<string, string> = { mexico: "México", espana: "España", spain: "España" };

export type City = {
  id: string;
  name: string;
  country: string;
  count: number;
  location?: [number, number];
};
export function citiesOf(apps: Application[]): City[] {
  const found = new Map<string, City>();
  for (const { details } of apps) {
    if (!details.city) continue;
    const name = String(details.city);
    const key = plain(name);
    const known = found.get(key);
    if (known) known.count++;
    else
      found.set(key, {
        id: "city-" + key.replace(/[^a-z0-9]+/g, "-"),
        name,
        country: countries[plain(String(details.country || ""))] || String(details.country || ""),
        count: 1,
        location: places[key],
      });
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}
