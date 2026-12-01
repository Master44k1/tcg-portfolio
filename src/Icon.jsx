// Schlichte Linien-Symbole für Menü und Knöpfe
const PATHS = {
  portfolio: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16',
  market: 'M4 19V5M4 19h16M8 15l3-4 3 2 5-6',
  add: 'M12 5v14M5 12h14',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13a7.5 7.5 0 0 0 0-2l2-1.5-2-3.4-2.3 1a7.5 7.5 0 0 0-1.8-1L15 3.6h-4l-.4 2.5a7.5 7.5 0 0 0-1.8 1l-2.3-1-2 3.4 2 1.5a7.5 7.5 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7.5 7.5 0 0 0 1.8 1l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 1.8-1l2.3 1 2-3.4z',
  scan: 'M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M7 9v6M10 9v6M13 9v6M16 9v6',
};
export default function Icon({ name, size = 20 }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
