import type { NextConfig } from "next";
import { networkInterfaces } from "os";

/**
 * Zwraca lokalne, niepętlowe adresy IPv4 tej maszyny (np. 192.168.x.x),
 * dzięki czemu dev-server można otwierać z innych urządzeń w sieci LAN.
 */
function localIPv4Addresses(): string[] {
  const out: string[] = [];
  for (const infos of Object.values(networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.family === "IPv4" && !info.internal) out.push(info.address);
    }
  }
  return out;
}

/*
 * Next.js w trybie `next dev` domyślnie blokuje cross-origin dostęp do zasobów
 * dev (HMR/WebSocket: `/_next/hmr`) dla hostnames innych niż `localhost`.
 * Efekt: strona otwarta przez adres sieciowy (np. http://192.168.8.132:3000)
 * renderuje się, ale JavaScript nie przypina się do drzewa (brak hydracji),
 * przez co nic nie da się kliknąć ani przełączyć zakładki.
 *
 * Rozwiązanie: dodajemy lokalne adresy IP tej maszyny do `allowedDevOrigins`,
 * żeby interfejs działał również przy dostępie przez sieć LAN.
 * Swoje dodatkowe hosty można podać przez zmienną DEV_ORIGINS (rozdzielone
 * przecinkami, bez portu — np. DEV_ORIGINS="myapp.lan,tunel.example.com").
 */
const envOrigins = (process.env.DEV_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const allowedDevOrigins = Array.from(new Set([...localIPv4Addresses(), ...envOrigins]));

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
