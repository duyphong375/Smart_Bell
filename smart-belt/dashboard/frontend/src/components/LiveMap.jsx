import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MAP_CENTER } from '../lib/config';
import { STATE_RANK, stateOf } from '../lib/states';
import { escapeHtml, formatPhone, shortName, telHref, timeAgo } from '../lib/format';
import { gpsStatus, hasPosition } from '../lib/gps';
import {
  ArrowsInSimple, ArrowsOutSimple, Compass, GlobeHemisphereEast, GpsSlash, MapTrifold,
} from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { BASEMAPS, useBasemap } from '../lib/basemap';
import BatteryReading from './BatteryReading';
import { DeviceStatusBadge } from './StatusBadge';

// stale = chỉ còn vị trí cuối (mất GPS / offline) → ghim viền đứt, mờ hơn
function tagIcon(label, state, selected, stale = false) {
  const cls = `map-pin map-pin--${state}${selected ? ' map-pin--selected' : ''}${stale ? ' map-pin--stale' : ''}`;
  return L.divIcon({
    className: 'map-pin-icon',
    html: `<div class="${cls}"><i></i>${escapeHtml(label)}</div>`,
    iconSize: null,
  });
}

function BaseLayers({ basemap }) {
  const cfg = BASEMAPS[basemap] || BASEMAPS.street;
  return cfg.layers.map((layer) => (
    <TileLayer
      key={layer.url}
      url={layer.url}
      attribution={layer.attribution}
      maxNativeZoom={layer.maxNativeZoom}
      maxZoom={20}
    />
  ));
}

const BASEMAP_ICONS = { street: MapTrifold, satellite: GlobeHemisphereEast };

/**
 * Nút chuyển nền bản đồ: đường phố / vệ tinh
 */
function BasemapSwitch({ basemap, onChange }) {
  return (
    <div role="radiogroup" aria-label="Nền bản đồ" className="absolute bottom-3 left-3 z-[500] flex rounded-md border bg-card/95 p-0.5 shadow-float backdrop-blur">
      {Object.entries(BASEMAPS).map(([key, { label }]) => {
        const Icon = BASEMAP_ICONS[key];
        const active = basemap === key;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(key)}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-sm font-medium transition-colors',
              active ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Lần đầu có vị trí hoặc khi bấm "Vị trí đai" → thu phóng vừa khung
 */
function FitControl({ points, fitSignal }) {
  const map = useMap();
  const done = useRef(false);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  const fit = (pts) => {
    if (pts.length === 0) return;
    if (pts.length === 1) map.flyTo(pts[0], 18, { duration: 0.45 });
    else map.flyToBounds(pts, { padding: [48, 48], maxZoom: 18, duration: 0.45 });
  };

  useEffect(() => {
    if (done.current || points.length === 0) return;
    done.current = true;
    if (points.length === 1) map.setView(points[0], 18);
    else map.fitBounds(points, { padding: [48, 48], maxZoom: 18 });
  }, [map, points]);

  useEffect(() => {
    if (fitSignal > 0) fit(pointsRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal]);

  return null;
}

/**
 * Khi phóng to / thu nhỏ khung bản đồ → thông báo Leaflet tính lại kích thước
 */
function InvalidateSize({ trigger }) {
  const map = useMap();
  useEffect(() => {
    const id = setTimeout(() => map.invalidateSize(), 180);
    return () => clearTimeout(id);
  }, [map, trigger]);
  return null;
}

/**
 * Chọn đai hoặc bấm "Về vị trí hiện tại" → bay tới vị trí mới nhất của đai.
 * follow = true: bản đồ tự trượt theo mỗi lần GPS cập nhật.
 */
function Focus({ pos, code, signal, follow }) {
  const map = useMap();
  const posRef = useRef(pos);
  posRef.current = pos;

  useEffect(() => {
    if (posRef.current) map.flyTo(posRef.current, Math.max(map.getZoom(), 18), { duration: 0.6 });
  }, [map, code, signal]);

  const lat = pos ? pos[0] : null;
  const lng = pos ? pos[1] : null;
  useEffect(() => {
    if (follow && lat !== null) map.panTo([lat, lng], { animate: true, duration: 0.5 });
  }, [map, follow, lat, lng]);
  return null;
}

function DeviceMarker({ device, selected, onSelect, showDetailLink }) {
  const state = stateOf(device);
  const worker = device.worker;
  const label = worker ? shortName(worker.full_name) : device.code;
  const gps = gpsStatus(device);
  const stale = gps.kind !== 'live';
  const icon = useMemo(() => tagIcon(label, state, selected, stale), [label, state, selected, stale]);

  return (
    <Marker
      position={[device.last_lat, device.last_lng]}
      icon={icon}
      zIndexOffset={(3 - STATE_RANK[state]) * 1000}
      eventHandlers={{ click: () => onSelect && onSelect(device.code) }}
      keyboard
      title={label}
    >
      <Popup>
        <div className="min-w-[210px] space-y-1.5">
          <div>
            <p className="text-[15px] font-semibold leading-tight tracking-[-0.01em]">{worker ? worker.full_name : 'Chưa gán công nhân'}</p>
            {worker && worker.team && <p className="text-muted-foreground">{worker.team}</p>}
          </div>
          <p className="flex items-center gap-2"><span className="num">{device.code}</span><DeviceStatusBadge state={state} /></p>
          <p><BatteryReading value={device.battery} size={14} /></p>
          {worker && worker.phone && (
            <p>Công nhân: <a className="num font-medium underline" href={telHref(worker.phone)}>{formatPhone(worker.phone)}</a></p>
          )}
          {worker && worker.emergency_phone && (
            <p>Người thân: <a className="num font-medium underline" href={telHref(worker.emergency_phone)}>{formatPhone(worker.emergency_phone)}</a></p>
          )}
          <p className={stale ? 'font-medium' : 'text-xs text-muted-foreground'}>{gps.detail}</p>
          {state !== 'OFFLINE' && <p className="text-xs text-muted-foreground">Dữ liệu cảm biến {timeAgo(device.last_seen_at).toLowerCase()}</p>}
          {showDetailLink && (
            <p className="pt-1">
              <Link to={`/devices/${device.id}`} className="font-medium text-foreground underline underline-offset-4">
                Xem chi tiết
              </Link>
            </p>
          )}
        </div>
      </Popup>
    </Marker>
  );
}

/**
 * Bản đồ trực tiếp: ghim nhãn tên, màu theo trạng thái (docs/02 §11.3)
 */
export default function LiveMap({
  devices, selectedCode, onSelect, className = '',
  follow = false, recenterSignal = 0, showDetailLink = true, allowExpand = true, children,
}) {
  const located = useMemo(() => devices.filter(hasPosition), [devices]);
  const points = useMemo(() => located.map((d) => [d.last_lat, d.last_lng]), [located]);
  const selected = located.find((d) => d.code === selectedCode);
  const selectedPos = selected ? [selected.last_lat, selected.last_lng] : null;
  const [basemap, setBasemap] = useBasemap();
  const [fitSignal, setFitSignal] = useState(0);
  const [expanded, setExpanded] = useState(false);

  return (
    <>
      {expanded && (
        <div
          className="fixed inset-0 z-[1040] bg-[hsl(var(--shadow)/0.55)] backdrop-blur-[2px]"
          onClick={() => setExpanded(false)}
          aria-hidden="true"
        />
      )}
      <div
        className={cn(
          'relative overflow-hidden',
          basemap === 'satellite' && 'map-satellite',
          expanded ? 'fixed inset-3 z-[1050] rounded-lg border bg-card shadow-float sm:inset-6' : className,
        )}
      >
        <MapContainer center={MAP_CENTER} zoom={17} maxZoom={20} scrollWheelZoom className="h-full w-full">
          <BaseLayers basemap={basemap} />
          <FitControl points={points} fitSignal={fitSignal} />
          <InvalidateSize trigger={expanded} />
          <Focus pos={selectedPos} code={selectedCode} signal={recenterSignal} follow={follow} />
          {located.map((d) => (
            <DeviceMarker key={d.id} device={d} selected={d.code === selectedCode} onSelect={onSelect} showDetailLink={showDetailLink} />
          ))}
        </MapContainer>
        {children}

        <div className="absolute bottom-3 right-3 z-[500] flex items-center gap-1.5">
          {located.length > 0 && (
            <button
              type="button"
              onClick={() => setFitSignal((n) => n + 1)}
              className="flex h-8 items-center gap-1.5 rounded-md border bg-card/95 px-2.5 text-xs font-medium text-foreground shadow-float backdrop-blur transition-colors hover:bg-accent"
              title="Thu phóng về vị trí đai"
            >
              <Compass size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Vị trí đai</span>
            </button>
          )}
          {allowExpand && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex h-8 items-center gap-1.5 rounded-md border bg-card/95 px-2.5 text-xs font-medium text-foreground shadow-float backdrop-blur transition-colors hover:bg-accent"
              aria-label={expanded ? 'Thu nhỏ bản đồ' : 'Phóng to bản đồ'}
              title={expanded ? 'Thu nhỏ bản đồ' : 'Phóng to bản đồ'}
            >
              {expanded ? <ArrowsInSimple size={15} aria-hidden="true" /> : <ArrowsOutSimple size={15} aria-hidden="true" />}
              <span className="hidden sm:inline">{expanded ? 'Thu nhỏ' : 'Phóng to'}</span>
            </button>
          )}
        </div>

        <BasemapSwitch basemap={basemap} onChange={setBasemap} />
        {located.length === 0 && (
          <div className="pointer-events-none absolute inset-x-4 bottom-14 z-[500] flex items-center gap-3 rounded-md border bg-card px-4 py-3 text-sm shadow-float">
            <GpsSlash size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            Chưa có đai nào gửi vị trí GPS. Ngoài trời, NEO-M10 cần 1 đến 3 phút để bắt sóng lần đầu.
          </div>
        )}
      </div>
    </>
  );
}

/**
 * Bản đồ nhỏ 1 điểm cho popup / chi tiết cảnh báo
 */
export function PointMap({ lat, lng, label, state = 'ALERT', className = '' }) {
  const icon = useMemo(() => tagIcon(label, state, false), [label, state]);
  const [basemap] = useBasemap();
  return (
    <div className={cn('overflow-hidden', basemap === 'satellite' && 'map-satellite', className)}>
      <MapContainer center={[lat, lng]} zoom={18} maxZoom={20} scrollWheelZoom={false} className="h-full w-full">
        <BaseLayers basemap={basemap} />
        <Marker position={[lat, lng]} icon={icon} />
      </MapContainer>
    </div>
  );
}
