/**
 * One price palette for the whole app. The map dots, the 3D price chips, the bars in the numbers
 * panel and the legend all read these bands, so a colour on the map means the same band as its bar.
 * Edges are fixed dollar amounts, so the same price always takes the same colour in every view.
 */
export type PriceBand = { label: string; from: number; to: number; colour: string };

export const PRICE_BANDS: PriceBand[] = [
  { label: "under $500K", from: 0, to: 500_000, colour: "#22d3ee" },
  { label: "$500K–1M", from: 500_000, to: 1_000_000, colour: "#4ade80" },
  { label: "$1M–1.5M", from: 1_000_000, to: 1_500_000, colour: "#facc15" },
  { label: "$1.5M–2M", from: 1_500_000, to: 2_000_000, colour: "#fb923c" },
  { label: "$2M–3M", from: 2_000_000, to: 3_000_000, colour: "#f43f5e" },
  { label: "$3M+", from: 3_000_000, to: Infinity, colour: "#c026d3" },
];

/** The band a price falls in. Prices at or above the last edge are in the last band. */
export function priceBandIndex(price: number): number {
  const index = PRICE_BANDS.findIndex((band) => price >= band.from && price < band.to);
  return index === -1 ? PRICE_BANDS.length - 1 : index;
}

export function priceBandColour(price: number): string {
  return PRICE_BANDS[priceBandIndex(price)].colour;
}
