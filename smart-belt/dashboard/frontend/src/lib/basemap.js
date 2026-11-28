import { useEffect, useState } from 'react';

// Nền bản đồ: đường phố (OSM) hoặc ảnh vệ tinh Esri kèm lớp nhãn đường / địa danh (hybrid)
export const BASEMAPS = {
  street: {
    label: 'Bản đồ',
    layers: [{
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxNativeZoom: 19,
    }],
  },
  satellite: {
    label: 'Vệ tinh',
    layers: [
      {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Ảnh vệ tinh &copy; Esri, Maxar, Earthstar Geographics',
        maxNativeZoom: 18,
      },
      {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        maxNativeZoom: 18,
      },
      {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        maxNativeZoom: 18,
      },
    ],
  },
};

const KEY = 'smartbelt.basemap';
const EVENT = 'smartbelt:basemap';

function read() {
  try {
    const v = localStorage.getItem(KEY);
    return BASEMAPS[v] ? v : 'street';
  } catch {
    return 'street';
  }
}

/**
 * Lựa chọn nền bản đồ, nhớ trên máy và đồng bộ giữa mọi bản đồ đang mở
 */
export function useBasemap() {
  const [basemap, setState] = useState(read);

  useEffect(() => {
    const sync = () => setState(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setBasemap = (next) => {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Không lưu được thì chỉ đổi trong phiên này
    }
    setState(next);
    window.dispatchEvent(new Event(EVENT));
  };

  return [basemap, setBasemap];
}
