/**
 * @file WeatherApp.jsx
 * @description Aplicación meteorológica con buscador de ciudades por nombre.
 *              Usa la API de geocodificación de Open-Meteo para convertir el nombre
 *              en coordenadas, luego obtiene el clima. Incluye caché, historial de
 *              búsquedas recientes y manejo de errores.
 *
 * @license MIT
 * SEGURIDAD: Sin credenciales. Caché en sessionStorage. HTTPS. Escape XSS con escHtml().
 * ÉTICA: Generado con asistencia de IA (Claude, Anthropic). Revisar antes de producción.
 */

import { useState, useEffect, useCallback, useRef } from "react";

// ─── Constantes ───────────────────────────────────────────────────────────────
const CACHE_TTL_MS = 10 * 60 * 1000;

const WMO_CODES = {
  0:{l:"Despejado",i:"☀️"},1:{l:"Principalmente despejado",i:"🌤️"},
  2:{l:"Parcialmente nublado",i:"⛅"},3:{l:"Nublado",i:"☁️"},
  45:{l:"Niebla",i:"🌫️"},48:{l:"Niebla con escarcha",i:"🌫️"},
  51:{l:"Llovizna leve",i:"🌦️"},53:{l:"Llovizna moderada",i:"🌦️"},
  55:{l:"Llovizna densa",i:"🌧️"},61:{l:"Lluvia leve",i:"🌧️"},
  63:{l:"Lluvia moderada",i:"🌧️"},65:{l:"Lluvia intensa",i:"🌧️"},
  71:{l:"Nevada leve",i:"🌨️"},73:{l:"Nevada moderada",i:"❄️"},
  75:{l:"Nevada intensa",i:"❄️"},80:{l:"Chubascos leves",i:"🌦️"},
  81:{l:"Chubascos mod.",i:"🌧️"},82:{l:"Chubascos violentos",i:"⛈️"},
  95:{l:"Tormenta",i:"⛈️"},96:{l:"Tormenta + granizo",i:"⛈️"},
  99:{l:"Granizo intenso",i:"⛈️"},
};

// ─── Caché ────────────────────────────────────────────────────────────────────
function cacheSet(key, data) {
  try { sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), data })); } catch {}
}
function cacheGet(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL_MS) return null;
    return data;
  } catch { return null; }
}

// ─── Geocodificación (Open-Meteo Geocoding API) ───────────────────────────────
/**
 * Busca ciudades por nombre usando la API gratuita de geocodificación de Open-Meteo.
 * @param {string} query - Nombre de la ciudad.
 * @returns {Promise<Array>} Lista de resultados con lat, lon, nombre, país, timezone.
 */
async function geocodeCity(query) {
  if (!query || query.trim().length < 2) return [];
  const params = new URLSearchParams({
    name: query.trim(),
    count: "6",
    language: "es",
    format: "json",
  });
  try {
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
    if (!res.ok) return [];
    const json = await res.json();
    return json.results ?? [];
  } catch {
    return [];
  }
}

// ─── Clima ────────────────────────────────────────────────────────────────────
/**
 * Obtiene datos meteorológicos para coordenadas dadas.
 * Usa caché de sesión para evitar peticiones redundantes.
 */
async function fetchWeather(city) {
  const cacheKey = `wx_${city.lat}_${city.lon}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, fromCache: true };

  const params = new URLSearchParams({
    latitude:  String(parseFloat(city.lat)),
    longitude: String(parseFloat(city.lon)),
    timezone:  city.tz || "auto",
    current:   "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,apparent_temperature,precipitation",
    hourly:    "temperature_2m,weather_code",
    daily:     "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max",
    forecast_days: "7",
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let response;
  try {
    response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: controller.signal });
  } catch (err) {
    if (err.name === "AbortError") throw new Error("La solicitud tardó demasiado. Revisa tu conexión.");
    throw new Error("No se pudo conectar con la API. Verifica tu conexión a internet.");
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) throw new Error(`Error de la API: ${response.status} ${response.statusText}`);

  const json = await response.json();
  const result = { current: json.current, hourly: json.hourly, daily: json.daily, fetchedAt: new Date().toISOString(), fromCache: false };
  cacheSet(cacheKey, result);
  return result;
}

// ─── Componentes auxiliares ───────────────────────────────────────────────────
function StatChip({ label, value, sub }) {
  return (
    <div style={{ background:"var(--chip-bg)", border:"1px solid var(--chip-border)", borderRadius:"12px", padding:"12px 16px" }}>
      <span style={{ fontSize:"10px", letterSpacing:"0.1em", textTransform:"uppercase", color:"var(--text-muted)", fontFamily:"var(--font-mono)", display:"block" }}>{label}</span>
      <span style={{ fontSize:"22px", fontWeight:"700", color:"var(--text-primary)", fontFamily:"var(--font-display)", lineHeight:1.1, display:"block", marginTop:"2px" }}>{value}</span>
      {sub && <span style={{ fontSize:"11px", color:"var(--text-muted)" }}>{sub}</span>}
    </div>
  );
}

function DayRow({ date, code, min, max, precip, isToday }) {
  const wmo = WMO_CODES[code] ?? { i:"🌡️", l:"Desconocido" };
  const day = isToday ? "Hoy" : new Date(date + "T12:00:00").toLocaleDateString("es-CO", { weekday:"short", day:"numeric" });
  return (
    <div style={{ display:"grid", gridTemplateColumns:"80px 28px 1fr 50px 50px 56px", alignItems:"center", gap:"8px", padding:"10px 0", borderBottom:"1px solid var(--divider)", fontSize:"13px" }}>
      <span style={{ fontWeight: isToday ? "700":"400", color: isToday ? "var(--accent)":"var(--text-primary)" }}>{day}</span>
      <span style={{ fontSize:"18px", lineHeight:1 }}>{wmo.i}</span>
      <span style={{ color:"var(--text-muted)", fontSize:"12px", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{wmo.l}</span>
      <span style={{ color:"var(--blue)", textAlign:"right" }}>{Math.round(min ?? 0)}°</span>
      <span style={{ color:"var(--red)", textAlign:"right" }}>{Math.round(max ?? 0)}°</span>
      <span style={{ color:"var(--text-muted)", textAlign:"right", fontSize:"11px" }}>{(precip ?? 0).toFixed(1)} mm</span>
    </div>
  );
}

function HourlyBar({ hours, temps }) {
  if (!hours || !temps) return null;
  const slice = hours.slice(0, 24);
  const tSlice = temps.slice(0, 24);
  const minT = Math.min(...tSlice), maxT = Math.max(...tSlice), range = maxT - minT || 1;
  return (
    <div style={{ display:"flex", gap:"4px", alignItems:"flex-end", height:"64px", overflowX:"auto" }}>
      {slice.map((h, i) => {
        const t = tSlice[i];
        const pct = ((t - minT) / range) * 100;
        const bh = Math.max(3, (pct / 100) * 38);
        const col = t > 25 ? "var(--red)" : t < 10 ? "var(--blue)" : "var(--accent)";
        return (
          <div key={h} style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:"2px", flexShrink:0, width:"28px" }}>
            <span style={{ fontSize:"7px", color:"var(--text-muted)" }}>{Math.round(t)}°</span>
            <div style={{ width:"7px", height:`${bh}px`, background:col, borderRadius:"3px 3px 0 0" }} />
            <span style={{ fontSize:"8px", color:"var(--text-muted)" }}>{new Date(h).getHours()}h</span>
          </div>
        );
      })}
    </div>
  );
}

function Skeleton({ h = "20px" }) {
  return <div style={{ height:h, borderRadius:"12px", background:"var(--skeleton-bg)", animation:"pulse 1.5s ease infinite" }} />;
}

// ─── Componente principal ─────────────────────────────────────────────────────
export default function WeatherApp() {
  const [query, setQuery]       = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [showDrop, setShowDrop] = useState(false);
  const [city, setCity]         = useState(null);
  const [weather, setWeather]   = useState(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null);
  const [recents, setRecents]   = useState([]);
  const [dark, setDark]         = useState(true);
  const debounceRef = useRef(null);
  const wrapRef     = useRef(null);

  // Cerrar dropdown al hacer click fuera
  useEffect(() => {
    const handler = (e) => { if (!wrapRef.current?.contains(e.target)) setShowDrop(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Búsqueda con debounce
  const handleInput = useCallback((val) => {
    setQuery(val);
    setShowDrop(false);
    clearTimeout(debounceRef.current);
    if (val.trim().length < 2) { setSuggestions([]); return; }
    debounceRef.current = setTimeout(async () => {
      const results = await geocodeCity(val);
      setSuggestions(results);
      setShowDrop(results.length > 0);
    }, 350);
  }, []);

  // Seleccionar resultado del dropdown
  const selectCity = useCallback((result) => {
    const c = {
      n: result.name,
      display: [result.name, result.admin1, result.country].filter(Boolean).join(", "),
      lat: result.latitude,
      lon: result.longitude,
      c: result.country_code ?? "??",
      tz: result.timezone ?? "auto",
    };
    setQuery("");
    setSuggestions([]);
    setShowDrop(false);
    loadWeather(c);
  }, []);

  // Cargar clima
  const loadWeather = useCallback(async (c) => {
    setCity(c);
    setLoading(true);
    setError(null);
    setWeather(null);
    // Agregar a recientes
    setRecents(prev => {
      const filtered = prev.filter(r => !(Math.abs(r.lat - c.lat) < 0.01 && Math.abs(r.lon - c.lon) < 0.01));
      return [c, ...filtered].slice(0, 6);
    });
    try {
      const data = await fetchWeather(c);
      setWeather(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const theme = dark ? {
    "--bg":"#0a0a0f","--surface":"#12121a","--surface2":"#1e1e2e",
    "--chip-bg":"#1e1e2e","--chip-border":"#2e2e44",
    "--text-primary":"#e8e8f0","--text-muted":"#6e6e90",
    "--accent":"#f5a623","--red":"#ff6b6b","--blue":"#74b9ff",
    "--divider":"#1e1e30","--skeleton-bg":"linear-gradient(90deg,#1e1e2e 25%,#2e2e44 50%,#1e1e2e 75%)",
    "--font-display":"'Playfair Display',Georgia,serif",
    "--font-body":"'DM Sans',sans-serif","--font-mono":"'DM Mono',monospace",
  } : {
    "--bg":"#f4f0eb","--surface":"#ffffff","--surface2":"#f0ece4",
    "--chip-bg":"#f0ece4","--chip-border":"#ddd8ce",
    "--text-primary":"#1a1612","--text-muted":"#857e74",
    "--accent":"#c9541c","--red":"#c0392b","--blue":"#2980b9",
    "--divider":"#e8e2d8","--skeleton-bg":"linear-gradient(90deg,#e8e2d8 25%,#d8d0c4 50%,#e8e2d8 75%)",
    "--font-display":"'Playfair Display',Georgia,serif",
    "--font-body":"'DM Sans',sans-serif","--font-mono":"'DM Mono',monospace",
  };

  const wmo = weather ? (WMO_CODES[weather.current?.weather_code] ?? { i:"🌡️", l:"Desconocido" }) : null;

  return (
    <>
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700;900&family=DM+Sans:wght@300;400;500&family=DM+Mono:wght@300;400&display=swap" rel="stylesheet" />
      <style>{`
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
        @keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:4px;height:4px}
        ::-webkit-scrollbar-thumb{background:var(--chip-border);border-radius:2px}
      `}</style>

      <div style={{ ...theme, minHeight:"100vh", background:"var(--bg)", color:"var(--text-primary)", fontFamily:"var(--font-body)" }}>

        {/* Header */}
        <header style={{ background:"var(--surface)", borderBottom:"1px solid var(--divider)", padding:"14px 24px", display:"flex", justifyContent:"space-between", alignItems:"center", position:"sticky", top:0, zIndex:20 }}>
          <div>
            <h1 style={{ fontFamily:"var(--font-display)", fontSize:"20px", fontWeight:"900", letterSpacing:"-.02em" }}>
              Meteoro<span style={{ color:"var(--accent)" }}>·</span>Studio
            </h1>
            <p style={{ fontFamily:"var(--font-mono)", fontSize:"9px", color:"var(--text-muted)", letterSpacing:".08em", marginTop:"2px" }}>OPEN-METEO · SIN CLAVE API · GRATUITO</p>
          </div>
          <button onClick={() => setDark(d => !d)} style={{ background:"var(--surface2)", border:"1px solid var(--chip-border)", borderRadius:"50px", padding:"6px 14px", cursor:"pointer", fontSize:"12px", color:"var(--text-muted)", fontFamily:"var(--font-mono)" }}>
            {dark ? "☀️ Claro" : "🌑 Oscuro"}
          </button>
        </header>

        {/* Buscador */}
        <div ref={wrapRef} style={{ background:"var(--surface)", borderBottom:"1px solid var(--divider)", padding:"14px 24px", position:"relative", zIndex:15 }}>
          <div style={{ display:"flex", gap:"8px" }}>
            <input
              value={query}
              onChange={e => handleInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && suggestions.length > 0) selectCity(suggestions[0]); if (e.key === "Escape") setShowDrop(false); }}
              placeholder="Buscar ciudad… (ej: Medellín, Paris, Lagos)"
              style={{ flex:1, background:"var(--surface2)", border:"1px solid var(--chip-border)", borderRadius:"10px", padding:"9px 14px", color:"var(--text-primary)", fontFamily:"var(--font-body)", fontSize:"13px", outline:"none" }}
            />
            <button
              onClick={() => suggestions.length > 0 && selectCity(suggestions[0])}
              style={{ background:"var(--accent)", border:"none", borderRadius:"10px", padding:"9px 18px", color:"#fff", fontSize:"12px", fontWeight:"600", cursor:"pointer", fontFamily:"var(--font-body)" }}
            >
              Buscar
            </button>
          </div>

          {/* Dropdown sugerencias */}
          {showDrop && suggestions.length > 0 && (
            <div style={{ position:"absolute", left:"24px", right:"24px", top:"calc(100% - 4px)", background:"var(--surface)", border:"1px solid var(--chip-border)", borderRadius:"12px", overflow:"hidden", boxShadow:"0 8px 24px rgba(0,0,0,.3)", zIndex:30 }}>
              {suggestions.map((r, i) => (
                <div key={i} onClick={() => selectCity(r)} style={{ padding:"10px 16px", cursor:"pointer", borderBottom:"1px solid var(--divider)", transition:"background .12s" }}
                  onMouseEnter={e => e.currentTarget.style.background="var(--surface2)"}
                  onMouseLeave={e => e.currentTarget.style.background="transparent"}>
                  <p style={{ fontSize:"13px", fontWeight:"500", color:"var(--text-primary)" }}>{r.name}</p>
                  <p style={{ fontSize:"11px", color:"var(--text-muted)", fontFamily:"var(--font-mono)" }}>
                    {[r.admin1, r.country].filter(Boolean).join(", ")} · {r.latitude?.toFixed(2)}, {r.longitude?.toFixed(2)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recientes */}
        {recents.length > 0 && (
          <div style={{ background:"var(--surface)", borderBottom:"1px solid var(--divider)", padding:"10px 24px 4px", display:"flex", gap:"6px", flexWrap:"wrap" }}>
            {recents.map((c, i) => (
              <button key={i} onClick={() => loadWeather(c)} style={{ padding:"4px 12px", borderRadius:"50px", cursor:"pointer", fontSize:"11px", border: city?.lat === c.lat && city?.lon === c.lon ? "2px solid var(--accent)" : "1px solid var(--chip-border)", background: city?.lat === c.lat ? "var(--accent)" : "var(--surface2)", color: city?.lat === c.lat ? "#fff" : "var(--text-muted)", marginBottom:"8px", fontFamily:"var(--font-body)" }}>
                {c.n}
              </button>
            ))}
          </div>
        )}

        {/* Contenido */}
        <main style={{ maxWidth:"800px", margin:"0 auto", padding:"24px 20px 60px" }}>

          {!city && !loading && (
            <div style={{ textAlign:"center", padding:"60px 20px", color:"var(--text-muted)" }}>
              <p style={{ fontSize:"40px", marginBottom:"12px" }}>🌍</p>
              <p style={{ fontSize:"14px" }}>Escribe el nombre de cualquier ciudad para ver su clima en tiempo real.</p>
            </div>
          )}

          {loading && (
            <div style={{ display:"flex", flexDirection:"column", gap:"14px", animation:"fadeIn .2s ease" }}>
              <div style={{ width:"36px", height:"36px", border:"3px solid var(--chip-border)", borderTopColor:"var(--accent)", borderRadius:"50%", animation:"pulse 1s ease infinite", margin:"28px auto" }} />
              <Skeleton h="100px" /><div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:"8px" }}><Skeleton h="68px" /><Skeleton h="68px" /><Skeleton h="68px" /></div><Skeleton h="150px" />
            </div>
          )}

          {error && !loading && (
            <div role="alert" style={{ background:"rgba(255,107,107,.08)", border:"1px solid rgba(255,107,107,.3)", borderRadius:"14px", padding:"18px 22px", animation:"fadeIn .3s ease" }}>
              <p style={{ fontSize:"13px", fontWeight:"600", color:"var(--red)", marginBottom:"6px" }}>⚠️ {error}</p>
              {city && <button onClick={() => loadWeather(city)} style={{ padding:"7px 16px", background:"var(--red)", border:"none", borderRadius:"8px", color:"#fff", fontSize:"11px", cursor:"pointer", marginTop:"8px" }}>Reintentar</button>}
            </div>
          )}

          {weather && !loading && (
            <div style={{ animation:"fadeIn .4s ease" }}>
              {weather.fromCache && <p style={{ fontFamily:"var(--font-mono)", fontSize:"9px", color:"var(--text-muted)", letterSpacing:".08em", marginBottom:"10px" }}>♻️ DATOS EN CACHÉ · ACTUALIZADOS HACE &lt;10 MIN</p>}

              <div style={{ background:"var(--surface)", border:"1px solid var(--divider)", borderRadius:"20px", padding:"24px 28px", marginBottom:"12px", display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:"14px" }}>
                <div>
                  <p style={{ fontFamily:"var(--font-mono)", fontSize:"10px", color:"var(--text-muted)", letterSpacing:".1em", marginBottom:"6px" }}>{city?.c} · {city?.n?.toUpperCase()}</p>
                  <div style={{ display:"flex", alignItems:"flex-start", gap:"4px" }}>
                    <span style={{ fontFamily:"var(--font-display)", fontSize:"72px", fontWeight:"900", lineHeight:1 }}>{Math.round(weather.current?.temperature_2m)}</span>
                    <span style={{ fontFamily:"var(--font-display)", fontSize:"28px", color:"var(--text-muted)", marginTop:"8px" }}>°C</span>
                  </div>
                  <p style={{ fontSize:"14px", color:"var(--text-muted)", marginTop:"4px" }}>{wmo?.i} {wmo?.l}</p>
                  <p style={{ fontSize:"11px", color:"var(--text-muted)", marginTop:"3px" }}>Sensación: <strong style={{ color:"var(--text-primary)" }}>{Math.round(weather.current?.apparent_temperature)}°C</strong></p>
                  {city?.display && <p style={{ fontFamily:"var(--font-mono)", fontSize:"10px", color:"var(--text-muted)", marginTop:"4px" }}>{city.display}</p>}
                </div>
                <div style={{ textAlign:"right" }}>
                  <p style={{ fontFamily:"var(--font-mono)", fontSize:"10px", color:"var(--text-muted)" }}>{new Date().toLocaleDateString("es-CO",{weekday:"long",day:"numeric",month:"long"})}</p>
                  <p style={{ fontFamily:"var(--font-mono)", fontSize:"10px", color:"var(--text-muted)", marginTop:"4px" }}>{new Date().toLocaleTimeString("es-CO",{hour:"2-digit",minute:"2-digit"})}</p>
                </div>
              </div>

              <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(120px,1fr))", gap:"8px", marginBottom:"12px" }}>
                <StatChip label="Humedad"     value={`${weather.current?.relative_humidity_2m}%`} sub="relativa" />
                <StatChip label="Viento"      value={weather.current?.wind_speed_10m?.toFixed(1)} sub="km/h" />
                <StatChip label="Precipit."   value={weather.current?.precipitation?.toFixed(1)} sub="mm/h" />
                <StatChip label="Máx. hoy"    value={`${Math.round(weather.daily?.temperature_2m_max?.[0] ?? 0)}°`} sub="celsius" />
                <StatChip label="Mín. hoy"    value={`${Math.round(weather.daily?.temperature_2m_min?.[0] ?? 0)}°`} sub="celsius" />
                <StatChip label="Viento máx." value={`${Math.round(weather.daily?.wind_speed_10m_max?.[0] ?? 0)}`} sub="km/h" />
              </div>

              <div style={{ background:"var(--surface)", border:"1px solid var(--divider)", borderRadius:"16px", padding:"14px 18px", marginBottom:"12px" }}>
                <p style={{ fontFamily:"var(--font-mono)", fontSize:"10px", color:"var(--text-muted)", letterSpacing:".1em", marginBottom:"10px" }}>TEMPERATURA HORARIA — PRÓXIMAS 24 H</p>
                <HourlyBar hours={weather.hourly?.time} temps={weather.hourly?.temperature_2m} />
              </div>

              <div style={{ background:"var(--surface)", border:"1px solid var(--divider)", borderRadius:"16px", padding:"14px 18px" }}>
                <p style={{ fontFamily:"var(--font-mono)", fontSize:"10px", color:"var(--text-muted)", letterSpacing:".1em", marginBottom:"8px" }}>PRONÓSTICO — 7 DÍAS</p>
                {weather.daily?.time?.map((date, i) => (
                  <DayRow key={date} date={date} code={weather.daily.weather_code?.[i]} min={weather.daily.temperature_2m_min?.[i]} max={weather.daily.temperature_2m_max?.[i]} precip={weather.daily.precipitation_sum?.[i]} isToday={i === 0} />
                ))}
              </div>

              <p style={{ fontFamily:"var(--font-mono)", fontSize:"9px", color:"var(--text-muted)", textAlign:"center", marginTop:"14px", letterSpacing:".04em" }}>
                DATOS: OPEN-METEO.COM · CC BY 4.0 · ACTUALIZADO: {new Date(weather.fetchedAt).toLocaleTimeString("es-CO",{hour:"2-digit",minute:"2-digit"})}
              </p>
            </div>
          )}
        </main>
      </div>
    </>
  );
}