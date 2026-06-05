'use client';

import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { db } from '@/lib/db';

const MAPTILER_KEY = 'FAn1oX2kzxVUDPJLPUvI';

const LAYER_CONFIG = [
  { id: 'jagdreviere', label: 'Jagdreviere',      color: '#e8000d', type: 'fill-outline', width: 2.5 },
  { id: 'eigenjagd',   label: 'Eigenjagdreviere', color: '#c9a200', type: 'fill-outline', width: 1.5 },
  { id: 'biotope',     label: 'Biotope',          color: '#39ff14', type: 'fill-outline', width: 1 },
  { id: 'wanderwege',  label: 'Wanderwege',       color: '#b30000', type: 'line',         width: 1.5 },
];

const SYMBOL_PATHS: Record<string, string> = {
  Hochsitz: `<path d="M24 8 L20 20 L28 20 Z" fill="none" stroke="currentColor" stroke-width="2"/><line x1="24" y1="20" x2="24" y2="38" stroke="currentColor" stroke-width="2"/><line x1="18" y1="28" x2="30" y2="28" stroke="currentColor" stroke-width="2"/><line x1="20" y1="38" x2="28" y2="38" stroke="currentColor" stroke-width="2"/><line x1="20" y1="28" x2="18" y2="38" stroke="currentColor" stroke-width="2"/><line x1="28" y1="28" x2="30" y2="38" stroke="currentColor" stroke-width="2"/>`,
  Bodensitz: `<circle cx="24" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M24 16 L24 28" stroke="currentColor" stroke-width="2"/><path d="M16 36 Q20 28 24 28 Q28 28 32 36" fill="none" stroke="currentColor" stroke-width="2"/><line x1="18" y1="22" x2="30" y2="22" stroke="currentColor" stroke-width="2"/>`,
  Bank: `<rect x="14" y="22" width="20" height="3" rx="1" fill="currentColor"/><rect x="14" y="30" width="20" height="3" rx="1" fill="currentColor"/><line x1="16" y1="25" x2="16" y2="33" stroke="currentColor" stroke-width="2"/><line x1="32" y1="25" x2="32" y2="33" stroke="currentColor" stroke-width="2"/>`,
};

function haversineDistance(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const lat1 = a[1] * Math.PI / 180;
  const lat2 = b[1] * Math.PI / 180;
  const dLat = (b[1] - a[1]) * Math.PI / 180;
  const dLng = (b[0] - a[0]) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function formatDist(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}

async function loadGeoLayers(map: maplibregl.Map, visibleLayers: Record<string, boolean>) {
  for (const layer of LAYER_CONFIG) {
    try {
      if (map.getSource(layer.id)) continue;
      const res = await fetch(`/geodaten/${layer.id}.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      map.addSource(layer.id, { type: 'geojson', data });
      const vis = visibleLayers[layer.id] ? 'visible' : 'none';
      if (layer.type === 'line') {
        map.addLayer({ id: layer.id, type: 'line', source: layer.id, layout: { visibility: vis }, paint: { 'line-color': layer.color, 'line-width': layer.width ?? 2 } });
      } else {
        map.addLayer({ id: `${layer.id}-outline`, type: 'line', source: layer.id, layout: { visibility: vis }, paint: { 'line-color': layer.color, 'line-width': layer.width ?? 2 } });
      }
    } catch (e) {
      console.warn(`Layer ${layer.id} konnte nicht geladen werden`, e);
    }
  }
}

export default function MapView() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Record<number, maplibregl.Marker>>({});
  const layerVisibleRef = useRef<Record<string, boolean>>(Object.fromEntries(LAYER_CONFIG.map(l => [l.id, false])));
  const markersLoadedRef = useRef(false);

  // Messtool
  const measuringRef = useRef(false);
  const measurePointsRef = useRef<[number, number][]>([]);
  const measureMarkersRef = useRef<maplibregl.Marker[]>([]);
  const labelMarkersRef = useRef<maplibregl.Marker[]>([]);

  const [isOutdoor, setIsOutdoor] = useState(false);
  const [isMeasuring, setIsMeasuring] = useState(false);
  const [showCrosshair, setShowCrosshair] = useState(false);
  const [pendingCoords, setPendingCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formName, setFormName] = useState('');
  const [formSymbol, setFormSymbol] = useState('Hochsitz');
  const [formNotiz, setFormNotiz] = useState('');
  const [layerPanelOpen, setLayerPanelOpen] = useState(false);
  const [layerVisible, setLayerVisible] = useState<Record<string, boolean>>(
    Object.fromEntries(LAYER_CONFIG.map(l => [l.id, false]))
  );

  useEffect(() => {
    if (map.current || !mapContainer.current) return;
    map.current = new maplibregl.Map({
      container: mapContainer.current,
      style: `https://api.maptiler.com/maps/satellite/style.json?key=${MAPTILER_KEY}`,
      center: [11.25, 46.5],
      zoom: 10,
    });
    map.current.on('load', async () => {
      // Messlinie Source
      map.current!.addSource('measure-line', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      map.current!.addLayer({
        id: 'measure-line',
        type: 'line',
        source: 'measure-line',
        paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-dasharray': [2, 2] }
      });

      await loadGeoLayers(map.current!, layerVisibleRef.current);
      if (!markersLoadedRef.current) {
        markersLoadedRef.current = true;
        const positions = await db.positions.toArray();
        positions.forEach(pos => addMarkerToMap(pos));
      }
    });

    map.current.on('click', (e) => {
      if (!measuringRef.current) return;
      const pt: [number, number] = [e.lngLat.lng, e.lngLat.lat];
      measurePointsRef.current.push(pt);
      updateMeasure();
    });

    map.current.on('mousemove', (e) => {
      if (!measuringRef.current) return;
      if (measurePointsRef.current.length === 0) return;
      const pts = [...measurePointsRef.current, [e.lngLat.lng, e.lngLat.lat] as [number, number]];
      drawMeasureLine(pts, false);
    });
  }, []);

  function drawMeasureLine(pts: [number, number][], final: boolean) {
    const m = map.current;
    if (!m || !m.getSource('measure-line')) return;
    (m.getSource('measure-line') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: pts.length > 1 ? [{
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: pts },
        properties: {}
      }] : []
    });

    if (final) {
      // Label-Marker für jeden Abschnitt
      labelMarkersRef.current.forEach(m => m.remove());
      labelMarkersRef.current = [];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const d = haversineDistance(pts[i - 1], pts[i]);
        total += d;
        const midLng = (pts[i - 1][0] + pts[i][0]) / 2;
        const midLat = (pts[i - 1][1] + pts[i][1]) / 2;
        const el = document.createElement('div');
        el.style.cssText = `background:rgba(0,0,0,0.75);color:white;padding:3px 8px;border-radius:10px;font-size:12px;font-family:Inter,sans-serif;white-space:nowrap;pointer-events:none;`;
        el.textContent = formatDist(d);
        const lm = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([midLng, midLat])
          .addTo(m!);
        labelMarkersRef.current.push(lm);
      }
      // Gesamt-Label am Ende
      if (pts.length > 2) {
        const last = pts[pts.length - 1];
        const el = document.createElement('div');
        el.style.cssText = `background:#2d5a1b;color:white;padding:4px 10px;border-radius:10px;font-size:13px;font-weight:700;font-family:Inter,sans-serif;white-space:nowrap;pointer-events:none;`;
        el.textContent = `Gesamt: ${formatDist(total)}`;
        const lm = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat(last)
          .addTo(m!);
        labelMarkersRef.current.push(lm);
      }
    }
  }

  function updateMeasure() {
    const pts = measurePointsRef.current;
    drawMeasureLine(pts, true);

    // Punkt-Marker
    measureMarkersRef.current.forEach(m => m.remove());
    measureMarkersRef.current = [];
    pts.forEach(pt => {
      const el = document.createElement('div');
      el.style.cssText = `width:10px;height:10px;background:white;border:2px solid #333;border-radius:50%;cursor:pointer;`;
      const m = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(pt)
        .addTo(map.current!);
      measureMarkersRef.current.push(m);
    });
  }

  function clearMeasure() {
    measurePointsRef.current = [];
    measureMarkersRef.current.forEach(m => m.remove());
    measureMarkersRef.current = [];
    labelMarkersRef.current.forEach(m => m.remove());
    labelMarkersRef.current = [];
    if (map.current?.getSource('measure-line')) {
      (map.current.getSource('measure-line') as maplibregl.GeoJSONSource).setData(
        { type: 'FeatureCollection', features: [] }
      );
    }
  }

  function toggleMeasure() {
    const next = !isMeasuring;
    setIsMeasuring(next);
    measuringRef.current = next;
    if (!next) clearMeasure();
    if (map.current) {
      map.current.getCanvas().style.cursor = next ? 'crosshair' : '';
    }
  }

  useEffect(() => {
    if (!map.current) return;
    const style = isOutdoor
      ? `https://api.maptiler.com/maps/outdoor-v2/style.json?key=${MAPTILER_KEY}`
      : `https://api.maptiler.com/maps/satellite/style.json?key=${MAPTILER_KEY}`;
    map.current.setStyle(style);
    map.current.once('styledata', async () => {
      if (!map.current!.getSource('measure-line')) {
        map.current!.addSource('measure-line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.current!.addLayer({ id: 'measure-line', type: 'line', source: 'measure-line', paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-dasharray': [2, 2] } });
      }
      await loadGeoLayers(map.current!, layerVisibleRef.current);
    });
  }, [isOutdoor]);

  useEffect(() => {
    if (!map.current) return;
    layerVisibleRef.current = layerVisible;
    const m = map.current;
    LAYER_CONFIG.forEach(layer => {
      const vis = layerVisible[layer.id] ? 'visible' : 'none';
      if (layer.type === 'line') {
        if (m.getLayer(layer.id)) m.setLayoutProperty(layer.id, 'visibility', vis);
      } else {
        if (m.getLayer(`${layer.id}-outline`)) m.setLayoutProperty(`${layer.id}-outline`, 'visibility', vis);
      }
    });
  }, [layerVisible]);

  function addMarkerToMap(pos: { id?: number; name: string; symbol: string; lat: number; lng: number; notiz?: string }) {
    const el = document.createElement('div');
    el.style.cssText = `width:48px;height:48px;background:white;border:2px solid #2d5a1b;border-radius:8px;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,0.3);`;
    el.innerHTML = `<svg viewBox="0 0 48 48" width="32" height="32" style="color:#2d5a1b">${SYMBOL_PATHS[pos.symbol] || SYMBOL_PATHS['Hochsitz']}</svg>`;
    const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([pos.lng, pos.lat])
      .addTo(map.current!);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (measuringRef.current) return;
      const popup = new maplibregl.Popup({ offset: 25, closeButton: false })
        .setLngLat([pos.lng, pos.lat])
        .setHTML(`<div style="font-family:Inter,sans-serif;padding:4px 2px"><strong>${pos.name}</strong><br/><button id="edit-btn-${pos.id}" style="margin-top:6px;background:#2563eb;color:white;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:13px;">ⓘ Bearbeiten</button></div>`)
        .addTo(map.current!);
      setTimeout(() => {
        const btn = document.getElementById(`edit-btn-${pos.id}`);
        if (btn) btn.addEventListener('click', () => {
          popup.remove();
          setEditingId(pos.id ?? null);
          setFormName(pos.name);
          setFormSymbol(pos.symbol);
          setFormNotiz(pos.notiz ?? '');
          setShowForm(true);
        });
      }, 100);
    });
    if (pos.id) markersRef.current[pos.id] = marker;
  }

  function handleConfirm() {
    if (!map.current) return;
    const center = map.current.getCenter();
    setPendingCoords({ lat: center.lat, lng: center.lng });
    setShowCrosshair(false);
    setEditingId(null);
    setFormName('');
    setFormSymbol('Hochsitz');
    setFormNotiz('');
    setShowForm(true);
  }

  async function handleSave() {
    if (!formName.trim()) return;
    if (editingId !== null) {
      await db.positions.update(editingId, { name: formName, symbol: formSymbol, notiz: formNotiz });
      const marker = markersRef.current[editingId];
      if (marker) { marker.remove(); delete markersRef.current[editingId]; }
      const updated = await db.positions.get(editingId);
      if (updated) addMarkerToMap(updated);
    } else if (pendingCoords) {
      const id = await db.positions.add({ name: formName, symbol: formSymbol, lat: pendingCoords.lat, lng: pendingCoords.lng, notiz: formNotiz, createdAt: new Date() });
      addMarkerToMap({ id: Number(id), name: formName, symbol: formSymbol, lat: pendingCoords.lat, lng: pendingCoords.lng, notiz: formNotiz });
    }
    setShowForm(false);
    setPendingCoords(null);
  }

  async function handleDelete() {
    if (editingId === null) return;
    await db.positions.delete(editingId);
    const marker = markersRef.current[editingId];
    if (marker) { marker.remove(); delete markersRef.current[editingId]; }
    setShowForm(false);
    setEditingId(null);
  }

  function toggleLayer(id: string) {
    setLayerVisible(prev => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh' }}>
      <div ref={mapContainer} style={{ width: '100%', height: '100%' }} />

      {showCrosshair && (
        <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', pointerEvents: 'none', zIndex: 10 }}>
          <div style={{ width: 40, height: 2, background: 'red', position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)' }} />
          <div style={{ width: 2, height: 40, background: 'red', position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)' }} />
        </div>
      )}

      {/* Oben links */}
      <div style={{ position: 'absolute', top: 12, left: 12, display: 'flex', flexDirection: 'column', gap: 8, zIndex: 10 }}>
        <button onClick={() => setIsOutdoor(p => !p)} style={{ background: 'white', border: '1px solid #ccc', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontFamily: 'Inter,sans-serif', fontSize: 13, fontWeight: 600 }}>
          {isOutdoor ? '🛰 Satellit' : '🗺 Outdoor'}
        </button>
        {!isMeasuring && !showCrosshair && (
          <button onClick={() => setShowCrosshair(true)} style={{ background: '#2d5a1b', color: 'white', border: 'none', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontFamily: 'Inter,sans-serif', fontSize: 13, fontWeight: 600 }}>+ Markierung</button>
        )}
        {showCrosshair && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button onClick={handleConfirm} style={{ background: '#2d5a1b', color: 'white', border: 'none', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontFamily: 'Inter,sans-serif', fontSize: 13, fontWeight: 600 }}>✓ Hinzufügen</button>
            <button onClick={() => setShowCrosshair(false)} style={{ background: 'white', border: '1px solid #ccc', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontFamily: 'Inter,sans-serif', fontSize: 13 }}>✕ Abbrechen</button>
          </div>
        )}
        {isMeasuring && (
          <div style={{ background: 'rgba(0,0,0,0.7)', color: 'white', borderRadius: 8, padding: '6px 12px', fontFamily: 'Inter,sans-serif', fontSize: 12 }}>
            Klicken zum Messen<br/>
            <span style={{ opacity: 0.7 }}>Punkte setzen</span>
          </div>
        )}
      </div>

      {/* Oben rechts */}
      <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', flexDirection: 'column', gap: 8, zIndex: 10 }}>
        <button onClick={() => map.current?.zoomIn()} style={{ background: 'white', border: '1px solid #ccc', borderRadius: 8, width: 36, height: 36, fontSize: 20, cursor: 'pointer', fontWeight: 700 }}>+</button>
        <button onClick={() => map.current?.zoomOut()} style={{ background: 'white', border: '1px solid #ccc', borderRadius: 8, width: 36, height: 36, fontSize: 20, cursor: 'pointer', fontWeight: 700 }}>−</button>
        <button onClick={() => navigator.geolocation.getCurrentPosition(p => map.current?.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 14 }))} style={{ background: 'white', border: '1px solid #ccc', borderRadius: 8, width: 36, height: 36, fontSize: 18, cursor: 'pointer' }}>📍</button>
        <button onClick={toggleMeasure} title="Distanz messen" style={{ background: isMeasuring ? '#e8000d' : 'white', color: isMeasuring ? 'white' : 'black', border: '1px solid #ccc', borderRadius: 8, width: 36, height: 36, fontSize: 16, cursor: 'pointer' }}>📏</button>
        <button onClick={() => setLayerPanelOpen(p => !p)} style={{ background: layerPanelOpen ? '#2d5a1b' : 'white', color: layerPanelOpen ? 'white' : 'black', border: '1px solid #ccc', borderRadius: 8, width: 36, height: 36, fontSize: 18, cursor: 'pointer' }}>🗂</button>
      </div>

      {/* Layer Panel */}
      {layerPanelOpen && (
        <div style={{ position: 'absolute', top: 12, right: 56, background: 'white', borderRadius: 12, boxShadow: '0 4px 20px rgba(0,0,0,0.15)', padding: '12px 16px', zIndex: 20, minWidth: 220, fontFamily: 'Inter,sans-serif' }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10, color: '#1a3a0a' }}>Layer</div>
          {LAYER_CONFIG.map(layer => (
            <div key={layer.id} onClick={() => toggleLayer(layer.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', cursor: 'pointer', borderBottom: '1px solid #f0f0f0' }}>
              <div style={{ width: 16, height: 16, borderRadius: 4, background: layerVisible[layer.id] ? layer.color : '#ccc', flexShrink: 0 }} />
              <span style={{ fontSize: 13, flex: 1, color: '#222' }}>{layer.label}</span>
              <div style={{ width: 36, height: 20, borderRadius: 10, background: layerVisible[layer.id] ? '#2d5a1b' : '#ddd', position: 'relative', transition: 'background 0.2s' }}>
                <div style={{ position: 'absolute', top: 2, left: layerVisible[layer.id] ? 18 : 2, width: 16, height: 16, borderRadius: '50%', background: 'white', transition: 'left 0.2s' }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Formular */}
      {showForm && (
        <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 30 }}>
          <div style={{ background: 'white', borderRadius: 16, padding: 24, width: 320, fontFamily: 'Inter,sans-serif', animation: 'popIn 0.2s ease' }}>
            <h2 style={{ margin: '0 0 16px', fontSize: 17, fontWeight: 700, color: '#1a3a0a' }}>{editingId ? 'Position bearbeiten' : 'Position anlegen'}</h2>
            <label style={{ fontSize: 13, color: '#555' }}>Name *</label>
            <input value={formName} onChange={e => setFormName(e.target.value)} placeholder="z.B. Hochsitz Weinberg" style={{ width: '100%', marginTop: 4, marginBottom: 12, padding: '8px 10px', borderRadius: 8, border: '1px solid #ccc', fontSize: 14, boxSizing: 'border-box' }} />
            <label style={{ fontSize: 13, color: '#555' }}>Typ</label>
            <div style={{ display: 'flex', gap: 8, margin: '6px 0 12px' }}>
              {['Hochsitz', 'Bodensitz', 'Bank'].map(s => (
                <button key={s} onClick={() => setFormSymbol(s)} style={{ flex: 1, padding: '8px 4px', borderRadius: 8, border: `2px solid ${formSymbol === s ? '#2d5a1b' : '#ddd'}`, background: formSymbol === s ? '#eaf3de' : 'white', cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#1a3a0a' }}>
                  <svg viewBox="0 0 48 48" width="28" height="28" style={{ display: 'block', margin: '0 auto 2px', color: '#2d5a1b' }} dangerouslySetInnerHTML={{ __html: SYMBOL_PATHS[s] }} />
                  {s}
                </button>
              ))}
            </div>
            <label style={{ fontSize: 13, color: '#555' }}>Notiz</label>
            <textarea value={formNotiz} onChange={e => setFormNotiz(e.target.value)} rows={3} style={{ width: '100%', marginTop: 4, marginBottom: 12, padding: '8px 10px', borderRadius: 8, border: '1px solid #ccc', fontSize: 14, resize: 'none', boxSizing: 'border-box' }} />
            {pendingCoords && !editingId && (
              <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>📍 {pendingCoords.lat.toFixed(5)}, {pendingCoords.lng.toFixed(5)}</div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={handleSave} disabled={!formName.trim()} style={{ flex: 1, background: '#2d5a1b', color: 'white', border: 'none', borderRadius: 8, padding: '10px', cursor: 'pointer', fontWeight: 700, fontSize: 14 }}>Speichern</button>
              <button onClick={() => { setShowForm(false); setPendingCoords(null); }} style={{ flex: 1, background: '#f5f5f5', border: '1px solid #ddd', borderRadius: 8, padding: '10px', cursor: 'pointer', fontSize: 14 }}>Abbrechen</button>
            </div>
            {editingId !== null && (
              <button onClick={handleDelete} style={{ width: '100%', marginTop: 10, background: 'white', color: '#e74c3c', border: '1px solid #e74c3c', borderRadius: 8, padding: '8px', cursor: 'pointer', fontSize: 13 }}>🗑 Markierung löschen</button>
            )}
          </div>
        </div>
      )}

      <style>{`@keyframes popIn { from { transform: scale(0.9); opacity: 0; } to { transform: scale(1); opacity: 1; } }`}</style>
    </div>
  );
}