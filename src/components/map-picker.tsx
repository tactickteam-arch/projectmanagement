"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo } from "react";
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";

const INDIA: [number, number] = [21.5, 79];
const round = (n: number) => Number(n.toFixed(6));

/** Red pin drawn with CSS (no image files), draggable. */
const PIN_ICON = L.divIcon({
  className: "",
  html: '<span style="display:block;width:22px;height:22px;border-radius:9999px;background:#dc2626;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function ClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onPick(round(e.latlng.lat), round(e.latlng.lng));
    },
  });
  return null;
}

/** Moves the map when the parent sets a new `focus` (PIN code found, current location) — not on
 * every click or drag. */
function FocusOn({ focus }: { focus?: MapFocus | null }) {
  const map = useMap();
  useEffect(() => {
    if (focus) map.flyTo([focus.lat, focus.lng], focus.zoom, { duration: 0.8 });
  }, [focus, map]);
  return null;
}

/** Leaflet measures its box once; a map opened in a dialog needs a second look after the animation. */
function FixSize() {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 250);
    return () => clearTimeout(t);
  }, [map]);
  return null;
}

/** Where to move the map; set a new object each time the map should move. */
export interface MapFocus {
  lat: number;
  lng: number;
  zoom: number;
}

/**
 * Spec: "map pin picker" — Leaflet + OpenStreetMap (free). Tap the map or drag the pin to place it.
 * `approx` draws the PIN code's approximate area so the user can see the pin still needs adjusting.
 */
export default function MapPicker({
  lat,
  lng,
  onPick,
  focus,
  approx,
  className = "h-72",
}: {
  lat: number | null;
  lng: number | null;
  onPick: (lat: number, lng: number) => void;
  focus?: MapFocus | null;
  approx?: { lat: number; lng: number; radiusM: number } | null;
  className?: string;
}) {
  const has = lat !== null && lng !== null;
  const handlers = useMemo(
    () => ({
      dragend(e: L.LeafletEvent) {
        const p = (e.target as L.Marker).getLatLng();
        onPick(round(p.lat), round(p.lng));
      },
    }),
    [onPick],
  );
  return (
    <MapContainer center={has ? [lat, lng] : INDIA} zoom={has ? 15 : 5} className={`${className} w-full rounded-md border`} scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <ClickHandler onPick={onPick} />
      <FocusOn focus={focus} />
      <FixSize />
      {approx && <Circle center={[approx.lat, approx.lng]} radius={approx.radiusM} pathOptions={{ color: "#2563eb", weight: 1.5, dashArray: "6 6", fillOpacity: 0.06 }} />}
      {has && <Marker position={[lat, lng]} icon={PIN_ICON} draggable eventHandlers={handlers} title="Drag to the exact store location" />}
    </MapContainer>
  );
}
