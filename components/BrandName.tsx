// The club's name as it appears in the logo: Grotters brush font, with the
// lowercase "e" — "BeACH STReeT SURF CLUB". Use this wherever the name is
// shown as a title; plain text (legal pages, page titles) keeps the normal
// spelling BEACH STREET SURF CLUB.
//
// Font: Grotters by ErgibiStudio (Riyadh Rahman). The licence is held by the
// club (LazyDog / Beach Street Surf Club) — see public/fonts/README.md.

export const BRAND_DISPLAY = "BeACH STReeT SURF CLUB";
export const BRAND_PLAIN = "BEACH STREET SURF CLUB";

/** `twoLines` breaks it like the logo: "BeACH STReeT" / "SURF CLUB". */
export function BrandName({ className = "", twoLines = false }: { className?: string; twoLines?: boolean }) {
  return (
    <span className={`font-brand font-normal tracking-normal ${className}`} aria-label={BRAND_PLAIN}>
      {twoLines ? (
        <>
          <span className="block whitespace-nowrap">BeACH STReeT</span>
          <span className="block whitespace-nowrap">SURF CLUB</span>
        </>
      ) : (
        BRAND_DISPLAY
      )}
    </span>
  );
}
