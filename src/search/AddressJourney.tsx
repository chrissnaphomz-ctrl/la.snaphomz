import "./journey.css";

export type AddressJourneyPhase = "loading" | "home" | "reveal";

export type AddressJourneyState = {
  id: number;
  slug: string;
  lon: number;
  lat: number;
  address: string;
  areaName: string;
  phase: AddressJourneyPhase;
};

const copy: Record<AddressJourneyPhase, { eyebrow: string; status: string }> = {
  loading: { eyebrow: "Address found", status: "Opening the 3D property view" },
  home: { eyebrow: "3D view ready", status: "Moving slowly down to the home" },
  reveal: { eyebrow: "You’re here", status: "Property view ready" },
};

export function AddressJourney({ journey }: { journey: AddressJourneyState }) {
  const words = copy[journey.phase];
  const step = journey.phase === "loading" ? 1 : journey.phase === "home" ? 2 : 3;
  return (
    <div className={`address-journey is-${journey.phase}`} role="status" aria-live="polite" aria-label={`${words.status}: ${journey.address}`}>
      <div className="address-journey-shade" aria-hidden="true" />
      <section className="address-journey-card">
        <span className="address-journey-pin" aria-hidden="true"><i /></span>
        <div className="address-journey-copy">
          <small>{words.eyebrow}</small>
          <strong>{journey.address}</strong>
          <span>{words.status} · {journey.areaName}</span>
        </div>
        <div className="address-journey-steps" aria-hidden="true">
          {["Address", "3D approach", "Home"].map((label, index) => (
            <span key={label} className={index + 1 <= step ? "is-done" : ""}><i />{label}</span>
          ))}
        </div>
        <div className="address-journey-progress" aria-hidden="true"><i /></div>
      </section>
    </div>
  );
}
