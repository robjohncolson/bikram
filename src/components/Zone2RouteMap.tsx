import { useEffect, useRef, useState } from 'react';
import { googleMapsApiKey, loadGoogleMaps, mapsDirUrl } from '../zone2';
import type { Zone2RoutePoint } from '../zone2';

export interface Zone2RouteMapProps {
  start: { lat: number; lng: number } | null;
  outbound: readonly Zone2RoutePoint[];
  returning: readonly Zone2RoutePoint[];
  turnaround: { lat: number; lng: number } | null;
  current: { lat: number; lng: number } | null;
  headingDeg: number | null;
}

interface MapPoint {
  lat: number;
  lng: number;
}

function project(
  points: readonly MapPoint[],
  width: number,
  height: number,
): Array<{ x: number; y: number }> {
  if (points.length === 0) return [];
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const pad = 16;
  const spanLat = Math.max(0.0002, maxLat - minLat);
  const spanLng = Math.max(0.0002, maxLng - minLng);
  return points.map((p) => ({
    x: pad + ((p.lng - minLng) / spanLng) * (width - pad * 2),
    y: pad + ((maxLat - p.lat) / spanLat) * (height - pad * 2),
  }));
}

function FallbackMap({
  start,
  outbound,
  returning,
  turnaround,
  current,
  headingDeg,
}: Zone2RouteMapProps) {
  const width = 320;
  const height = 180;
  const all: MapPoint[] = [
    ...(start ? [start] : []),
    ...outbound,
    ...returning,
    ...(turnaround ? [turnaround] : []),
    ...(current ? [current] : []),
  ];
  const projected = project(all, width, height);
  let cursor = 0;
  const take = (count: number) => {
    const slice = projected.slice(cursor, cursor + count);
    cursor += count;
    return slice;
  };
  const startPt = start ? take(1)[0] : null;
  const outPts = take(outbound.length);
  const backPts = take(returning.length);
  const turnPt = turnaround ? take(1)[0] : null;
  const livePt = current ? take(1)[0] : null;
  const line = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <svg className="z2-map-fallback" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="GPS breadcrumb map">
      {outPts.length > 1 && <polyline className="z2-map-out" points={line(outPts)} />}
      {backPts.length > 1 && <polyline className="z2-map-back" points={line(backPts)} />}
      {startPt && <circle className="z2-map-start" cx={startPt.x} cy={startPt.y} r="5" />}
      {turnPt && <circle className="z2-map-turn" cx={turnPt.x} cy={turnPt.y} r="5" />}
      {livePt && (
        <g transform={`translate(${livePt.x} ${livePt.y}) rotate(${headingDeg ?? 0})`}>
          <circle className="z2-map-live" r="4" />
          <path className="z2-map-arrow" d="M0 -10 L4 4 L0 1 L-4 4 Z" />
        </g>
      )}
    </svg>
  );
}

export function Zone2RouteMap(props: Zone2RouteMapProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const [mapsFailed, setMapsFailed] = useState(false);
  const key = googleMapsApiKey();

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void loadGoogleMaps(key)
      .then(() => {
        if (!cancelled) setMapsReady(true);
      })
      .catch(() => {
        if (!cancelled) setMapsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const { start, outbound, returning, turnaround, current } = props;
  useEffect(() => {
    if (!mapsReady || !hostRef.current || !current) return;
    const g = (window as Window & { google?: { maps: GoogleMapsNs } }).google;
    if (!g?.maps) return;
    const css = getComputedStyle(document.documentElement);
    const map = new g.maps.Map(hostRef.current, {
      center: current,
      zoom: 16,
      disableDefaultUI: true,
      styles: [
        { elementType: 'geometry', stylers: [{ color: css.getPropertyValue('--bg').trim() }] },
        { elementType: 'labels.text.fill', stylers: [{ color: css.getPropertyValue('--text-soft').trim() }] },
        { featureType: 'road', elementType: 'geometry', stylers: [{ color: css.getPropertyValue('--border').trim() }] },
        { featureType: 'water', elementType: 'geometry', stylers: [{ color: css.getPropertyValue('--bg-sunken').trim() }] },
      ],
    });
    const overlays = [];
    if (start) overlays.push(new g.maps.Marker({ map, position: start, label: 'S' }));
    if (outbound.length > 1) {
      overlays.push(
        new g.maps.Polyline({
          map,
          path: outbound.map((p) => ({ lat: p.lat, lng: p.lng })),
          strokeColor: outbound.some((p) => !p.inZone)
            ? css.getPropertyValue('--zone-route-out').trim()
            : css.getPropertyValue('--zone-route').trim(),
          strokeWeight: 4,
        }),
      );
    }
    if (returning.length > 1) {
      overlays.push(
        new g.maps.Polyline({
          map,
          path: returning.map((p) => ({ lat: p.lat, lng: p.lng })),
          strokeColor: css.getPropertyValue('--zone-route').trim(),
          strokeWeight: 5,
        }),
      );
    }
    if (turnaround) overlays.push(new g.maps.Marker({ map, position: turnaround, label: 'T' }));
    overlays.push(new g.maps.Marker({ map, position: current, label: '•' }));
    return () => {
      overlays.length = 0;
    };
  }, [current, mapsReady, outbound, returning, start, turnaround]);

  const showFallback = !key || mapsFailed || !mapsReady;

  return (
    <div className="z2-map">
      {showFallback ? (
        <FallbackMap {...props} />
      ) : (
        <div ref={hostRef} className="z2-map-google" />
      )}
      {props.start && (
        <a className="z2-map-link" href={mapsDirUrl(props.start)} target="_blank" rel="noreferrer">
          Open Start in Google Maps
        </a>
      )}
    </div>
  );
}

interface GoogleMapsNs {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => unknown;
  Marker: new (opts: Record<string, unknown>) => unknown;
  Polyline: new (opts: Record<string, unknown>) => unknown;
}
