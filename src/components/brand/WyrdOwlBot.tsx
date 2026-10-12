import * as React from "react";

export type OwlState = "idle" | "listening" | "reading" | "speaking" | "flying";

export interface OwlColors {
  armor: string;  // placas del casco y cuerpo
  panel: string;  // líneas de panel / bordes
  visor: string;  // fondo del visor
  glow: string;   // rojo: ojos, núcleo, filos
}

const DEFAULT_COLORS: OwlColors = {
  armor: "#141418",
  panel: "#3A3A44",
  visor: "#050506",
  glow: "#FF2A3A",
};

interface WyrdOwlBotProps {
  state?: OwlState;
  /** "full" = cuerpo completo (modal / hero), "head" = solo cabeza (avatar, margen, móvil) */
  variant?: "full" | "head";
  size?: number; // ancho en px
  colors?: Partial<OwlColors>;
  className?: string;
  title?: string;
}

/**
 * Búho robot de Wyrd — negro + rojo, angular.
 *  - idle:      respira, mira alrededor, mueve un penacho de vez en cuando
 *  - listening: el usuario teclea → sigue el texto con la cabeza de lado a lado
 *  - reading:   lee fuentes → cabeza baja, ojos entrecerrados barren renglones
 *  - speaking:  responde → el visor late como voz, la cabeza marca el ritmo
 *  - flying:    busca / carga → alas abiertas, aletea, escáner rápido
 * Parpadea en todos los estados y siempre levita.
 */
export function WyrdOwlBot({
  state = "idle",
  variant = "full",
  size = 160,
  colors,
  className,
  title = "Búho de Wyrd",
}: WyrdOwlBotProps) {
  const c = { ...DEFAULT_COLORS, ...colors };
  const uid = React.useId().replace(/:/g, "");
  const r = `wob-${uid}`;
  const full = variant === "full";
  const vb = full ? "0 0 200 232" : "20 0 160 132";
  const [, , vw, vh] = vb.split(" ").map(Number);

  return (
    <svg
      viewBox={vb}
      width={size}
      height={(size * vh) / vw}
      className={`${r} ${className ?? ""}`}
      data-state={state}
      role="img"
      aria-label={title}
      style={{ overflow: "visible" }}
    >
      <title>{title}</title>
      <defs>
        <clipPath id={`${r}-visor`}>
          <polygon points="58,60 100,72 142,60 136,92 100,102 64,92" />
        </clipPath>
      </defs>
      <style>{`
        .${r} g, .${r} polygon, .${r} path, .${r} rect, .${r} circle { transform-box: fill-box; }
        .${r} .bot    { transform-origin: 50% 100%; transition: transform .4s cubic-bezier(.4,0,.2,1); }
        .${r} .head   { transform-origin: 50% 90%;  transition: transform .35s cubic-bezier(.4,0,.2,1); }
        .${r} .eyes   { transform-origin: 50% 50%;  transition: transform .25s ease;
                        filter: drop-shadow(0 0 3px ${c.glow}) drop-shadow(0 0 8px ${c.glow}); }
        .${r} .look   { transition: transform .3s ease; }
        .${r} .blink  { transform-origin: 50% 50%; animation: ${r}-blink 5.2s infinite; }
        .${r} .core   { filter: drop-shadow(0 0 4px ${c.glow}); }
        .${r} .visor  { transition: stroke-width .2s ease; }
        .${r} .horn-l { transform-origin: 100% 100%; transition: transform .25s ease; }
        .${r} .horn-r { transform-origin: 0% 100%;   transition: transform .25s ease; }
        .${r} .wing-l { transform-origin: 95% 5%;    transition: transform .35s cubic-bezier(.3,1.3,.5,1); }
        .${r} .wing-r { transform-origin: 5% 5%;     transition: transform .35s cubic-bezier(.3,1.3,.5,1); }
        .${r} .scan   { opacity: 0; }

        /* Levitación (siempre) */
        .${r} .hover-dots { filter: drop-shadow(0 0 3px ${c.glow}); }
        .${r} .hdot { transform-origin: 50% 50%; animation: ${r}-lev 1.6s ease-in-out infinite; }
        .${r} .hdot:nth-child(2) { animation-delay: .2s; }
        .${r} .hdot:nth-child(3) { animation-delay: .4s; }

        /* IDLE: respira, mira alrededor de vez en cuando, mueve un penacho */
        .${r}[data-state="idle"] .bot    { animation: ${r}-breathe 3.6s ease-in-out infinite; }
        .${r}[data-state="idle"] .head   { animation: ${r}-curious 11s ease-in-out infinite; }
        .${r}[data-state="idle"] .look   { animation: ${r}-glance 11s ease-in-out infinite; }
        .${r}[data-state="idle"] .horn-r { animation: ${r}-twitch-r 7s ease-in-out infinite; }
        .${r}[data-state="idle"] .core   { animation: ${r}-pulse 3.6s ease-in-out infinite; }
        .${r}[data-state="idle"] .scan   { animation: ${r}-scan 5s linear infinite; }

        /* LISTENING (teclea): sigue lo que escribes con la cabeza, de lado a lado */
        .${r}[data-state="listening"] .bot    { animation: ${r}-breathe 2.4s ease-in-out infinite; }
        .${r}[data-state="listening"] .head   { animation: ${r}-follow 1.8s ease-in-out infinite; }
        .${r}[data-state="listening"] .look   { animation: ${r}-follow-eyes 1.8s ease-in-out infinite; }
        .${r}[data-state="listening"] .eyes   { transform: scale(1.08, 1.25); }
        .${r}[data-state="listening"] .blink  { animation-duration: 3.4s; }
        .${r}[data-state="listening"] .horn-l { transform: rotate(-12deg); }
        .${r}[data-state="listening"] .horn-r { transform: rotate(12deg); }
        .${r}[data-state="listening"] .core   { animation: ${r}-pulse 1s ease-in-out infinite; }

        /* READING: cabeza baja, ojos entrecerrados barren renglones y regresan */
        .${r}[data-state="reading"] .bot   { animation: ${r}-breathe 4s ease-in-out infinite; }
        .${r}[data-state="reading"] .head  { animation: ${r}-read-nod 2.2s ease-in-out infinite; }
        .${r}[data-state="reading"] .eyes  { transform: scaleY(.62); }
        .${r}[data-state="reading"] .look  { animation: ${r}-read-scan 2.2s ease-in-out infinite; }
        .${r}[data-state="reading"] .blink { animation-duration: 4.4s; }
        .${r}[data-state="reading"] .scan  { animation: ${r}-scan 2.2s linear infinite; }
        .${r}[data-state="reading"] .core  { animation: ${r}-pulse 2.2s ease-in-out infinite; }

        /* SPEAKING: el visor late como voz, la cabeza marca el ritmo */
        .${r}[data-state="speaking"] .bot    { animation: ${r}-breathe 2s ease-in-out infinite; }
        .${r}[data-state="speaking"] .head   { animation: ${r}-talk-head 1.3s ease-in-out infinite; }
        .${r}[data-state="speaking"] .eyes   { animation: ${r}-talk-eyes .9s ease-in-out infinite; }
        .${r}[data-state="speaking"] .visor  { animation: ${r}-voice .9s ease-in-out infinite; }
        .${r}[data-state="speaking"] .core   { animation: ${r}-pulse .45s ease-in-out infinite; }
        .${r}[data-state="speaking"] .horn-l { animation: ${r}-bounce-l 1.3s ease-in-out infinite; }
        .${r}[data-state="speaking"] .horn-r { animation: ${r}-bounce-r 1.3s ease-in-out infinite; }
        .${r}[data-state="speaking"] .blink  { animation-duration: 4.8s; }

        /* FLYING (cargando) */
        .${r}[data-state="flying"] .bot    { animation: ${r}-hover .7s ease-in-out infinite; }
        .${r}[data-state="flying"] .wing-l { animation: ${r}-flap-l .45s ease-in-out infinite; }
        .${r}[data-state="flying"] .wing-r { animation: ${r}-flap-r .45s ease-in-out infinite; }
        .${r}[data-state="flying"] .eyes   { transform: scaleY(.6); }
        .${r}[data-state="flying"] .blink  { animation-duration: 3s; }
        .${r}[data-state="flying"] .scan   { animation: ${r}-scan .9s linear infinite; }
        .${r}[data-state="flying"] .core   { animation: ${r}-pulse .45s ease-in-out infinite; }
        .${r}[data-state="flying"] .hdot   { animation-duration: .6s; }

        @keyframes ${r}-lev        { 0%,100%{opacity:.25; transform:translateY(0) scale(.8)} 50%{opacity:1; transform:translateY(3px) scale(1.15)} }
        @keyframes ${r}-breathe    { 0%,100%{transform:translateY(0) scale(1,1)} 50%{transform:translateY(-2px) scale(1.012,1.025)} }
        @keyframes ${r}-blink      { 0%,91%,97%,100%{transform:scaleY(1)} 94%{transform:scaleY(.08)} }
        @keyframes ${r}-pulse      { 0%,100%{opacity:.55} 50%{opacity:1} }
        @keyframes ${r}-scan       { 0%{opacity:0; transform:translateY(0)} 10%{opacity:.7} 90%{opacity:.7} 100%{opacity:0; transform:translateY(42px)} }
        @keyframes ${r}-curious    { 0%,40%,100%{transform:rotate(0)} 46%,58%{transform:rotate(-9deg)} 64%,74%{transform:rotate(6deg)} 80%{transform:rotate(0)} }
        @keyframes ${r}-glance     { 0%,40%,100%{transform:translateX(0)} 46%,58%{transform:translateX(-4px)} 64%,74%{transform:translateX(4px)} 80%{transform:translateX(0)} }
        @keyframes ${r}-twitch-r   { 0%,86%,100%{transform:rotate(0)} 89%{transform:rotate(12deg)} 92%{transform:rotate(-4deg)} 95%{transform:rotate(6deg)} }
        @keyframes ${r}-follow     { 0%,100%{transform:rotate(-7deg) translateX(-2px)} 50%{transform:rotate(7deg) translateX(2px)} }
        @keyframes ${r}-follow-eyes{ 0%,100%{transform:translateX(-4px)} 50%{transform:translateX(4px)} }
        @keyframes ${r}-read-nod   { 0%,80%{transform:rotate(3deg) translateY(3px)} 88%{transform:rotate(3deg) translateY(5px)} 100%{transform:rotate(3deg) translateY(3px)} }
        @keyframes ${r}-read-scan  { 0%{transform:translate(-7px,-2px)} 78%{transform:translate(7px,-2px)} 88%{transform:translate(-7px,2px)} 100%{transform:translate(-7px,-2px)} }
        @keyframes ${r}-talk-head  { 0%,100%{transform:rotate(0) translateY(0)} 25%{transform:rotate(-3deg) translateY(-2px)} 50%{transform:rotate(0) translateY(1px)} 75%{transform:rotate(3deg) translateY(-1px)} }
        @keyframes ${r}-talk-eyes  { 0%,100%{transform:scaleY(1)} 20%{transform:scaleY(.7)} 35%{transform:scaleY(1.1)} 55%{transform:scaleY(.8)} 75%{transform:scaleY(1.05)} }
        @keyframes ${r}-voice      { 0%,100%{stroke-width:1.5} 20%{stroke-width:3.5} 40%{stroke-width:1.5} 60%{stroke-width:2.8} }
        @keyframes ${r}-bounce-l   { 0%,100%{transform:rotate(0)} 25%{transform:rotate(-6deg)} }
        @keyframes ${r}-bounce-r   { 0%,100%{transform:rotate(0)} 75%{transform:rotate(6deg)} }
        @keyframes ${r}-hover      { 0%,100%{transform:translateY(-10px)} 50%{transform:translateY(-17px)} }
        @keyframes ${r}-flap-l     { 0%,100%{transform:rotate(55deg)}  50%{transform:rotate(15deg)} }
        @keyframes ${r}-flap-r     { 0%,100%{transform:rotate(-55deg)} 50%{transform:rotate(-15deg)} }

        @media (prefers-reduced-motion: reduce) {
          .${r} * { animation: none !important; transition: none !important; }
        }
      `}</style>

      <g className="bot">
        {full && (
          <>
            {/* Levitación: 3 puntos bajo el cuerpo */}
            <g className="hover-dots" fill={c.glow}>
              <circle className="hdot" cx="88" cy="222" r="3" />
              <circle className="hdot" cx="100" cy="224" r="3.5" />
              <circle className="hdot" cx="112" cy="222" r="3" />
            </g>

            {/* Alas de cuchilla (detrás del cuerpo) */}
            <g className="wing-l">
              <polygon points="64,124 36,136 22,172 26,210 40,190 44,206 54,184 60,196 66,152"
                fill={c.armor} stroke={c.panel} strokeWidth="2" strokeLinejoin="round" />
              <polyline points="58,134 40,150 32,182" fill="none" stroke={c.glow} strokeWidth="1.5" opacity=".8" />
            </g>
            <g className="wing-r">
              <polygon points="136,124 164,136 178,172 174,210 160,190 156,206 146,184 140,196 134,152"
                fill={c.armor} stroke={c.panel} strokeWidth="2" strokeLinejoin="round" />
              <polyline points="142,134 160,150 168,182" fill="none" stroke={c.glow} strokeWidth="1.5" opacity=".8" />
            </g>

            {/* Cuerpo facetado */}
            <polygon points="66,120 134,120 150,158 138,196 100,210 62,196 50,158"
              fill={c.armor} stroke={c.panel} strokeWidth="2" strokeLinejoin="round" />
            {/* Líneas de panel */}
            <g fill="none" stroke={c.panel} strokeWidth="2" strokeLinejoin="round">
              <polyline points="66,120 80,158 62,196" />
              <polyline points="134,120 120,158 138,196" />
            </g>
            {/* Chevrons del pecho */}
            <g fill="none" stroke={c.glow} strokeWidth="2.5" strokeLinejoin="miter" opacity=".85">
              <polyline points="86,170 100,180 114,170" />
              <polyline points="90,184 100,191 110,184" opacity=".6" />
            </g>
            {/* Núcleo hexagonal */}
            <polygon points="100,136 110,142 110,154 100,160 90,154 90,142" fill={c.visor} stroke={c.panel} strokeWidth="2" />
            <polygon className="core" points="100,141 105,144 105,152 100,155 95,152 95,144" fill={c.glow} />
          </>
        )}

        <g className="head">
          {/* Penachos tipo cuchilla */}
          <polygon className="horn-l" points="56,46 30,2 48,10 82,36" fill={c.armor} stroke={c.panel} strokeWidth="2" strokeLinejoin="round" />
          <polygon className="horn-r" points="144,46 170,2 152,10 118,36" fill={c.armor} stroke={c.panel} strokeWidth="2" strokeLinejoin="round" />
          <polyline points="36,6 52,22" stroke={c.glow} strokeWidth="2" fill="none" className="horn-l" />
          <polyline points="164,6 148,22" stroke={c.glow} strokeWidth="2" fill="none" className="horn-r" />

          {/* Casco facetado */}
          <polygon points="52,42 80,30 120,30 148,42 158,78 142,112 100,126 58,112 42,78"
            fill={c.armor} stroke={c.panel} strokeWidth="2" strokeLinejoin="round" />
          {/* Cresta central */}
          <polyline points="88,30 100,46 112,30" fill="none" stroke={c.panel} strokeWidth="2" />
          <line x1="100" y1="46" x2="100" y2="58" stroke={c.glow} strokeWidth="2" />

          {/* Visor en V */}
          <polygon className="visor" points="58,60 100,72 142,60 136,92 100,102 64,92" fill={c.visor} stroke={c.glow} strokeWidth="1.5" strokeLinejoin="round" />

          {/* Escáner */}
          <g clipPath={`url(#${r}-visor)`}>
            <rect className="scan" x="56" y="58" width="88" height="3" fill={c.glow} />
          </g>

          {/* Ojos rasgados */}
          <g className="eyes" fill={c.glow}>
            <g className="look"><g className="blink">
              {state === "listening" ? (
                <>
                  <polygon points="68,72 92,79 90,90 70,86" />
                  <polygon points="132,72 108,79 110,90 130,86" />
                </>
              ) : (
                <>
                  <polygon points="68,74 93,81 91,87 70,82" />
                  <polygon points="132,74 107,81 109,87 130,82" />
                </>
              )}
            </g></g>
          </g>

          {/* Pico */}
          <polygon points="94,100 106,100 100,114" fill={c.panel} stroke={c.glow} strokeWidth="1.2" strokeLinejoin="round" />
        </g>
      </g>
    </svg>
  );
}

/**
 * Estado del búho derivado del modal.
 *   activity: lo que está haciendo el sistema ("idle" | "flying" | "reading" | "speaking"),
 *             o un boolean (true = cargando → "flying").
 *   const { state, onType } = useWyrdOwlState(phase);
 *   <textarea onChange={(e) => { onType(); setValue(e.target.value); }} />
 *   <WyrdOwlBot state={state} />
 * La actividad del sistema tiene prioridad; "listening" se apaga 1.2 s tras la última tecla.
 */
export function useWyrdOwlState(
  activity: boolean | Exclude<OwlState, "listening">,
  listenMs = 1200,
) {
  const [typing, setTyping] = React.useState(false);
  const timer = React.useRef<number | undefined>(undefined);

  const onType = React.useCallback(() => {
    setTyping(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTyping(false), listenMs);
  }, [listenMs]);

  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  const sys: OwlState = activity === true ? "flying" : activity === false ? "idle" : activity;
  const state: OwlState = sys !== "idle" ? sys : typing ? "listening" : "idle";
  return { state, onType };
}

export default WyrdOwlBot;
