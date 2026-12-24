import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapMarkerPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  kind: 'customer' | 'driver' | 'driver_active';
}

interface LeafletMapProps {
  centerLat: number;
  centerLng: number;
  zoom?: number;
  markers: MapMarkerPoint[];
  onPickLocation?: (lat: number, lng: number) => void;
  showRouteLine?: boolean;
  heightClass?: string;
  radiusCircleMeters?: number;
  showHint?: boolean;
  className?: string;
}

const TRUCK_SVG = (fill: string, stroke: string, wheel: string) => `
  <svg width="26" height="20" viewBox="0 0 28 22" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;">
    <rect x="1" y="4" width="16" height="12" rx="2.5" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
    <path d="M17 7.5H22.2C23.1 7.5 23.9 8.1 24.2 8.9L26.2 13.5C26.4 13.9 26.5 14.3 26.5 14.8V16H17V7.5Z" fill="${stroke}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M19.2 9.4H22.2L23.8 12.6H19.2V9.4Z" fill="#E2E8F0"/>
    <rect x="4.2" y="6.8" width="3.2" height="6.4" rx="1.4" fill="${stroke}"/>
    <rect x="8.8" y="6.8" width="3.2" height="6.4" rx="1.4" fill="${stroke}"/>
    <circle cx="7" cy="17.5" r="2.8" fill="${wheel}" stroke="#fff" stroke-width="1.2"/>
    <circle cx="21" cy="17.5" r="2.8" fill="${wheel}" stroke="#fff" stroke-width="1.2"/>
  </svg>
`;

function createPinHtml(kind: MapMarkerPoint['kind'], label: string): string {
  const safeLabel = label.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (kind === 'customer') {
    return `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:none;">
        <div style="background:#0B1F3A;color:#FFFFFF;font-size:11px;font-weight:700;padding:4px 9px;border-radius:10px;white-space:nowrap;box-shadow:0 4px 12px rgba(11,31,58,0.32);margin-bottom:5px;border:1px solid rgba(245,183,0,0.45);">
          ${safeLabel}
        </div>
        <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
          <div style="position:absolute;inset:-6px;border-radius:999px;background:rgba(245,183,0,0.28);"></div>
          <div style="width:18px;height:18px;border-radius:999px;background:#F5B700;border:4px solid #0B1F3A;box-shadow:0 2px 8px rgba(0,0,0,0.3);"></div>
        </div>
      </div>
    `;
  }
  const isAssigned = kind === 'driver_active';
  const cardBg = isAssigned ? '#0B1F3A' : '#FFFFFF';
  const textColor = isAssigned ? '#F5B700' : '#0B1F3A';
  const borderColor = isAssigned ? '#F5B700' : '#0B1F3A';
  const truckBody = isAssigned ? '#F5B700' : '#0B1F3A';
  const truckAccent = isAssigned ? '#0B1F3A' : '#F5B700';

  return `
    <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-65%);pointer-events:none;">
      <div style="background:${cardBg};color:${textColor};font-size:10px;font-weight:800;padding:2px 7px;border-radius:8px;white-space:nowrap;border:1.5px solid ${borderColor};box-shadow:0 3px 10px rgba(11,31,58,0.22);margin-bottom:3px;">
        ${safeLabel}
      </div>
      <div style="background:#FFFFFF;border:2px solid ${borderColor};border-radius:12px;padding:4px 6px;box-shadow:0 4px 12px rgba(11,31,58,0.24);">
        ${TRUCK_SVG(truckBody, truckAccent, '#0B1F3A')}
      </div>
    </div>
  `;
}

export const LeafletMap: React.FC<LeafletMapProps> = ({
  centerLat,
  centerLng,
  zoom = 14,
  markers,
  onPickLocation,
  showRouteLine = false,
  heightClass = 'h-60',
  radiusCircleMeters,
  showHint = true,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [centerLat, centerLng],
      zoom,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (onPickRef.current) {
        onPickRef.current(
          Math.round(e.latlng.lat * 10000) / 10000,
          Math.round(e.latlng.lng * 10000) / 10000,
        );
      }
    });

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();

    if (radiusCircleMeters && radiusCircleMeters > 0) {
      L.circle([centerLat, centerLng], {
        radius: radiusCircleMeters,
        color: '#0B1F3A',
        weight: 1.5,
        dashArray: '6 6',
        fillColor: '#F5B700',
        fillOpacity: 0.09,
      }).addTo(layerGroup);
    }

    markers.forEach((m) => {
      const icon = L.divIcon({
        className: 'rutagas-map-pin',
        html: createPinHtml(m.kind, m.label),
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([m.lat, m.lng], { icon }).addTo(layerGroup);
    });

    if (showRouteLine) {
      const cust = markers.find((m) => m.kind === 'customer');
      const drv = markers.find((m) => m.kind === 'driver_active');
      if (cust && drv) {
        L.polyline(
          [
            [drv.lat, drv.lng],
            [cust.lat, cust.lng],
          ],
          {
            color: '#0B1F3A',
            weight: 3.5,
            dashArray: '8 8',
            opacity: 0.9,
          },
        ).addTo(layerGroup);
        map.fitBounds(
          [
            [drv.lat, drv.lng],
            [cust.lat, cust.lng],
          ],
          { padding: [60, 60], maxZoom: 15 },
        );
        return;
      }
    }

    map.setView([centerLat, centerLng], zoom, { animate: true });
  }, [centerLat, centerLng, zoom, markers, showRouteLine, radiusCircleMeters]);

  return (
    <div
      className={`relative w-full overflow-hidden bg-slate-100 ${heightClass} ${className}`}
    >
      <div ref={containerRef} className="w-full h-full" />
      {onPickLocation && showHint && (
        <div className="pointer-events-none absolute top-3 left-3 z-[400] rounded-lg bg-[#0B1F3A]/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
          Toca el mapa para ajustar tu ubicación
        </div>
      )}
    </div>
  );
};
