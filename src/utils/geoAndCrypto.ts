/**
 * Haversine distance in kilometers between two GPS coordinates.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Progressive dispatch radius:
 * 0-30s -> 1.5 km
 * 30-60s -> 3.0 km
 * >60s -> 5.0 km
 */
export function getProgressiveRadiusKm(createdAtIso: string, nowMs = Date.now(), boostSeconds = 0): number {
  const elapsedSec = Math.max(0, (nowMs - new Date(createdAtIso).getTime()) / 1000) + boostSeconds;
  if (elapsedSec < 30) return 1.5;
  if (elapsedSec < 60) return 3.0;
  return 5.0;
}

export function getSecondsToNextRadius(createdAtIso: string, nowMs = Date.now(), boostSeconds = 0): number {
  const elapsedSec = Math.max(0, (nowMs - new Date(createdAtIso).getTime()) / 1000) + boostSeconds;
  if (elapsedSec < 30) return Math.ceil(30 - elapsedSec);
  if (elapsedSec < 60) return Math.ceil(60 - elapsedSec);
  return 0;
}

export function formatCOP(value: number): string {
  const abs = Math.abs(Math.round(value));
  const formatted = new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(abs);
  return value < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatKm(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

export function formatTimeShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return '--:--';
  }
}

export function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-CO', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function estimateMinutesFromKm(km: number): number {
  return Math.max(4, Math.round(km * 3.8 + 2));
}

function fallbackHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export async function hashPinWithSalt(pin: string, salt: string): Promise<string> {
  const payload = `rutagas:${salt}:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return fallbackHash(payload);
}

export function generateRandomPin(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(1000 + (arr[0] % 9000));
  }
  return String(1000 + Math.floor(Math.random() * 9000));
}

export function generateSalt(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(8);
    crypto.getRandomValues(arr);
    return Array.from(arr)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return Math.random().toString(16).slice(2, 18);
}

export async function createPinSecret(fixedPin?: string): Promise<{ pin: string; pinSalt: string; pinHash: string }> {
  const pin = fixedPin && /^\d{4}$/.test(fixedPin) ? fixedPin : generateRandomPin();
  const pinSalt = generateSalt();
  const pinHash = await hashPinWithSalt(pin, pinSalt);
  return { pin, pinSalt, pinHash };
}

export function createSyncPinSecretForSeed(pin: string, pinSalt: string): { pinHash: string } {
  // Uses same prefix format; seed async hydration will immediately replace with SHA-256 or compare fallback
  return { pinHash: `seed:${fallbackHash(`rutagas:${pinSalt}:${pin}`)}` };
}

export async function verifyPinAgainstOrder(pinAttempt: string, pinSalt: string, expectedHash: string): Promise<boolean> {
  if (!/^\d{4}$/.test(pinAttempt)) return false;
  if (expectedHash.startsWith('seed:')) {
    return `seed:${fallbackHash(`rutagas:${pinSalt}:${pinAttempt}`)}` === expectedHash;
  }
  const computed = await hashPinWithSalt(pinAttempt, pinSalt);
  return computed === expectedHash;
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function playDispatchAlert(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([160, 70, 160]);
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Ignore audio autoplay blocks cleanly
  }
}

export const SOACHA_BOGOTA_PRESETS = [
  { label: 'Ciudad Verde, Soacha', address: 'Cra. 38 # 17-45, Ciudad Verde', reference: 'Conjunto Girasoles, Torre 4 Apto 302', zone: 'Soacha - Ciudad Verde', lat: 4.5972, lng: -74.2254 },
  { label: 'San Mateo, Soacha', address: 'Cll. 30 Sur # 7A-18, San Mateo', reference: 'Frente a la estación de policía', zone: 'Soacha - San Mateo', lat: 4.5806, lng: -74.2098 },
  { label: 'León XIII, Soacha', address: 'Cra. 10 # 44-22, León XIII', reference: 'Segundo piso, reja negra', zone: 'Soacha - León XIII', lat: 4.5891, lng: -74.2028 },
  { label: 'Bosa Centro, Bogotá', address: 'Cll. 65 Sur # 80H-14, Bosa', reference: 'Al lado de la panadería El Trigo', zone: 'Bogotá - Bosa', lat: 4.6119, lng: -74.1894 },
  { label: 'Kennedy Central, Bogotá', address: 'Av. 1 de Mayo # 72B-30, Kennedy', reference: 'Restaurante La Parrilla del Sur', zone: 'Bogotá - Kennedy', lat: 4.6248, lng: -74.1526 },
];
