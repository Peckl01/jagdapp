'use client';

import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { db, Position } from '@/lib/db';
import { v4 as uuidv4 } from 'uuid';

const ICONS = [
  {
    id: 'hochsitz',
    label: 'Hochsitz',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-35 -5 70 120" width="36" height="44">
      <rect x="-28" y="0" width="56" height="6" rx="2" fill="#2d5a1b"/>
      <rect x="-24" y="6" width="48" height="38" rx="2" fill="none" stroke="#2d5a1b" stroke-width="3"/>
      <line x1="-8" y1="44" x2="-14" y2="110" stroke="#2d5a1b" stroke-width="4" stroke-linecap="round"/>
      <line x1="8" y1="44" x2="14" y2="110" stroke="#2d5a1b" stroke-width="4" stroke-linecap="round"/>
      <line x1="-8" y1="44" x2="-20" y2="110" stroke="#2d5a1b" stroke-width="4" stroke-linecap="round"/>
      <line x1="8" y1="44" x2="20" y2="110" stroke="#2d5a1b" stroke-width="4" stroke-linecap="round"/>
      <line x1="-18" y1="75" x2="18" y2="75" stroke="#2d5a1b" stroke-width="3" stroke-linecap="round"/>
      <line x1="10" y1="44" x2="10" y2="110" stroke="#2d5a1b" stroke-width="3" stroke-linecap="round"/>
      <line x1="10" y1="58" x2="20" y2="58" stroke="#2d5a1b" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="10" y1="72" x2="20" y2="72" stroke="#2d5a1b" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="10" y1="86" x2="20" y2="86" stroke="#2d5a1b" stroke-width="2.5" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'bodensitz',
    label: 'Bodensitz',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-35 -5 100 110" width="44" height="44">
      <rect x="-10" y="0" width="18" height="75" rx="5" fill="#2d5a1b"/>
      <ellipse cx="-1" cy="0" rx="18" ry="14" fill="#2d5a1b"/>
      <circle cx="30" cy="38" r="10" fill="#1a3a0a"/>
      <rect x="22" y="48" width="16" height="22" rx="4" fill="#1a3a0a"/>
      <line x1="22" y1="56" x2="8" y2="52" stroke="#1a3a0a" stroke-width="4" stroke-linecap="round"/>
      <line x1="8" y1="52" x2="-4" y2="50" stroke="#2d5a1b" stroke-width="3" stroke-linecap="round"/>
      <line x1="26" y1="70" x2="22" y2="95" stroke="#1a3a0a" stroke-width="4" stroke-linecap="round"/>
      <line x1="34" y1="70" x2="38" y2="95" stroke="#1a3a0a" stroke-width="4" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: 'bank',
    label: 'Bank',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-55 15 110 90" width="44" height="40">
      <rect x="-48" y="22" width="96" height="9" rx="3" fill="#5c3d1e"/>
      <rect x="-48" y="52" width="96" height="10" rx="3" fill="#5c3d1e"/>
      <rect x="-40" y="22" width="8" height="40" rx="2" fill="#3d2810"/>
      <rect x="32" y="22" width="8" height="40" rx="2" fill="#3d2810"/>
      <rect x="-44" y="62" width="8" height="38" rx="2" fill="#3d2810"/>
      <rect x="36" y="62" width="8" height="38" rx="2" fill="#3d2810"/>
      <rect x="-44" y="88" width="88" height="5" rx="2" fill="#5c3d1e" opacity="0.5"/>
    </svg>`,
  },
];

const STYLES = {
  outdoor: `https://api.maptiler.com/maps/outdoor-v2/style.json?key=${process.env.NEXT_PUBLIC_MAPTILER_KEY}`,
  satellite: `https://api.maptiler.com/maps/satellite/style.json?key=${process.env.NEXT_PUBLIC_MAPTILER_KEY}`,
};

export default function MapView() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, { marker: maplibregl.Marker; popup: maplibregl.Popup }>>(new Map());
  const [mapStyle, setMapStyle] = useState<'outdoor' | 'satellite'>('outdoor');
  const [addMode, setAddMode] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editPos, setEditPos] = useState<Position | null>(null);
  const [center, setCenter] = useState<{ lng: number; lat: number } | null>(null);
  const [formData, setFormData] = useState({ name: '', icon: 'hochsitz', notiz: '' });

  useEffect(() => {
    if (map.current) return;
    map.current = new maplibregl.Map({
      container: mapContainer.current!,
      style: STYLES.outdoor,
      center: [11.25, 46.5],
      zoom: 10,
    });
    map.current.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.current.addControl(
      new maplibregl.GeolocateControl({ trackUserLocation: true }),
      'top-right'
    );
    loadPositions();
  }, []);

  function toggleStyle() {
    const next = mapStyle === 'outdoor' ? 'satellite' : 'outdoor';
    map.current?.setStyle(STYLES[next]);
    setMapStyle(next);
  }

  function startAddMode() { setAddMode(true); }

  function confirmAdd() {
    if (!map.current) return;
    const c = map.current.getCenter();
    setCenter({ lng: c.lng, lat: c.lat });
    setEditPos(null);
    setFormData({ name: '', icon: 'hochsitz', notiz: '' });
    setAddMode(false);
    setShowForm(true);
  }

  function cancelAdd() { setAddMode(false); }

  function openEdit(pos: Position) {
    setEditPos(pos);
    setFormData({ name: pos.name, icon: pos.symbol, notiz: pos.notiz || '' });
    setCenter({ lng: pos.lng, lat: pos.lat });
    setShowForm(true);
    // Popup schließen
    const entry = markersRef.current.get(pos.id!);
    entry?.popup.remove();
  }

  async function loadPositions() {
    const all = await db.positions.toArray();
    all.forEach(pos => addMarker(pos));
  }

  function addMarker(pos: Position) {
    if (!map.current) return;
    const icon = ICONS.find(i => i.id === pos.symbol) || ICONS[0];

    const el = document.createElement('div');
    el.style.cssText = `
      background: white;
      border: 2px solid #2d5a1b;
      border-radius: 10px;
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(0,0,0,0.3);
      padding: 4px;
    `;
    el.innerHTML = icon.svg;

    const popupNode = document.createElement('div');
    popupNode.style.cssText = `font-family: sans-serif; padding: 4px 2px; min-width: 120px;`;
    popupNode.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
        <b style="font-size:15px;">${pos.name}</b>
        <button id="edit-btn-${pos.id}" style="
          background:#1a6bbf; color:white; border:none; border-radius:50%;
          width:22px; height:22px; font-size:13px; font-weight:700;
          cursor:pointer; display:flex; align-items:center; justify-content:center;
          flex-shrink:0;
        ">i</button>
      </div>
    `;

    const popup = new maplibregl.Popup({ offset: 10, closeButton: true })
      .setDOMContent(popupNode);

    popup.on('open', () => {
      setTimeout(() => {
        const btn = document.getElementById(`edit-btn-${pos.id}`);
        if (btn) btn.onclick = () => openEdit(pos);
      }, 50);
    });

    const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
      .setLngLat([pos.lng, pos.lat])
      .setPopup(popup)
      .addTo(map.current);

    markersRef.current.set(pos.id!, { marker, popup });
  }

  function removeMarker(id: string) {
    const entry = markersRef.current.get(id);
    if (entry) {
      entry.popup.remove();
      entry.marker.remove();
      markersRef.current.delete(id);
    }
  }

  async function savePosition() {
    if (!center || !formData.name) return;

    if (editPos) {
      // Bearbeiten
      const updated: Position = {
        ...editPos,
        name: formData.name,
        symbol: formData.icon,
        notiz: formData.notiz,
      };
      await db.positions.put(updated);
      removeMarker(editPos.id!);
      addMarker(updated);
    } else {
      // Neu
      const pos: Position = {
        id: uuidv4(),
        name: formData.name,
        symbol: formData.icon,
        lat: center.lat,
        lng: center.lng,
        notiz: formData.notiz,
        createdAt: new Date(),
      };
      await db.positions.add(pos);
      addMarker(pos);
    }

    setShowForm(false);
    setEditPos(null);
    setFormData({ name: '', icon: 'hochsitz', notiz: '' });
  }

  async function deletePosition() {
    if (!editPos) return;
    await db.positions.delete(editPos.id!);
    removeMarker(editPos.id!);
    setShowForm(false);
    setEditPos(null);
    setFormData({ name: '', icon: 'hochsitz', notiz: '' });
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div ref={mapContainer} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />

      {addMode && (
        <div style={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%)',
          pointerEvents: 'none', zIndex: 10,
        }}>
          <div style={{ position: 'relative', width: '40px', height: '40px' }}>
            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: '2px', background: '#e63946', transform: 'translateY(-50%)' }} />
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: '2px', background: '#e63946', transform: 'translateX(-50%)' }} />
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: '8px', height: '8px', borderRadius: '50%', background: '#e63946' }} />
          </div>
        </div>
      )}

      <div style={{ position: 'absolute', top: '16px', left: '16px', zIndex: 10, display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {!addMode && !showForm && (
          <button onClick={startAddMode} style={{
            background: '#1a3a0a', color: 'white', border: 'none',
            borderRadius: '8px', padding: '10px 16px', cursor: 'pointer',
            fontWeight: '600', fontSize: '14px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          }}>+ Markierung</button>
        )}
        {addMode && (
          <>
            <button onClick={confirmAdd} style={{
              background: '#1a3a0a', color: 'white', border: 'none',
              borderRadius: '8px', padding: '10px 16px', cursor: 'pointer',
              fontWeight: '600', fontSize: '14px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
            }}>✓ Hinzufügen</button>
            <button onClick={cancelAdd} style={{
              background: 'white', color: '#333', border: 'none',
              borderRadius: '8px', padding: '10px 16px', cursor: 'pointer',
              fontWeight: '600', fontSize: '14px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
            }}>✕ Abbrechen</button>
          </>
        )}
        <button onClick={toggleStyle} style={{
          background: 'white', color: '#1a3a0a', border: 'none',
          borderRadius: '8px', padding: '8px 14px', cursor: 'pointer',
          fontWeight: '600', fontSize: '13px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
        }}>
          {mapStyle === 'outdoor' ? '🛰 Satellit' : '🗺 Karte'}
        </button>
      </div>

      {showForm && (
        <div style={{
          position: 'fixed', top: '50%', left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'white', borderRadius: '16px', padding: '24px',
          width: '320px', zIndex: 9999,
          boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
          animation: 'popIn 0.2s ease',
        }}>
          <h2 style={{ color: '#1a3a0a', fontWeight: '700', fontSize: '18px', marginBottom: '16px' }}>
            {editPos ? '✏️ Bearbeiten' : '📍 Position anlegen'}
          </h2>

          <input
            style={{
              width: '100%', border: '1.5px solid #ddd', borderRadius: '8px',
              padding: '10px 12px', marginBottom: '16px', fontSize: '14px',
              boxSizing: 'border-box', outline: 'none',
            }}
            placeholder="Name *"
            value={formData.name}
            onChange={e => setFormData({ ...formData, name: e.target.value })}
          />

          <p style={{ fontSize: '13px', color: '#666', marginBottom: '8px', fontWeight: '600' }}>Typ</p>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
            {ICONS.map(icon => (
              <button
                key={icon.id}
                onClick={() => setFormData({ ...formData, icon: icon.id })}
                style={{
                  flex: 1, border: formData.icon === icon.id ? '2px solid #1a3a0a' : '1.5px solid #ddd',
                  borderRadius: '10px', padding: '10px 4px', cursor: 'pointer',
                  background: formData.icon === icon.id ? '#f0f7ec' : 'white',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px',
                }}
              >
                <div dangerouslySetInnerHTML={{ __html: icon.svg }} />
                <span style={{ fontSize: '11px', fontWeight: '600', color: '#333' }}>{icon.label}</span>
              </button>
            ))}
          </div>

          <textarea
            style={{
              width: '100%', border: '1.5px solid #ddd', borderRadius: '8px',
              padding: '10px 12px', marginBottom: '12px', fontSize: '14px',
              boxSizing: 'border-box', outline: 'none', resize: 'none',
            }}
            placeholder="Notiz (optional)"
            rows={3}
            value={formData.notiz}
            onChange={e => setFormData({ ...formData, notiz: e.target.value })}
          />

          {center && (
            <p style={{ fontSize: '11px', color: '#999', marginBottom: '16px' }}>
              📌 {center.lat.toFixed(5)}, {center.lng.toFixed(5)}
            </p>
          )}

          <div style={{ display: 'flex', gap: '10px', marginBottom: editPos ? '10px' : '0' }}>
            <button onClick={savePosition} style={{
              flex: 1, background: '#1a3a0a', color: 'white', border: 'none',
              borderRadius: '8px', padding: '12px', cursor: 'pointer',
              fontWeight: '600', fontSize: '14px',
            }}>Speichern</button>
            <button onClick={() => { setShowForm(false); setEditPos(null); }} style={{
              flex: 1, background: '#f0f0f0', border: 'none',
              borderRadius: '8px', padding: '12px', cursor: 'pointer',
              fontWeight: '600', fontSize: '14px', color: '#555',
            }}>Abbrechen</button>
          </div>

          {editPos && (
            <button onClick={deletePosition} style={{
              width: '100%', background: '#e63946', color: 'white', border: 'none',
              borderRadius: '8px', padding: '12px', cursor: 'pointer',
              fontWeight: '600', fontSize: '14px', marginTop: '4px',
            }}>🗑 Markierung löschen</button>
          )}
        </div>
      )}

      <style>{`
        @keyframes popIn {
          from { opacity: 0; transform: translate(-50%, -48%) scale(0.96); }
          to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
      `}</style>
    </div>
  );
}