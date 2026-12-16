(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TaksiAddressParser = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function isValidLatLng(lat, lng) {
    return (
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180 &&
      !(lat === 0 && lng === 0)
    );
  }

  function extractCoordsFromText(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;

    // 1. Yandex Maps ll=lng,lat or pt=lng,lat (longitude comes FIRST in Yandex ll/pt!)
    const yandexLl = text.match(/(?:[?&#](?:ll|pt|whatshere\[point\])=)(-?\d{1,3}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i);
    if (yandexLl) {
      const lng = Number(yandexLl[1]);
      const lat = Number(yandexLl[2]);
      if (isValidLatLng(lat, lng)) {
        return { lat: roundCoord(lat), lng: roundCoord(lng), fromUrl: true };
      }
    }

    // 2. Yandex rtext=~lat,lng (latitude comes first in rtext)
    const yandexRtext = text.match(/(?:[?&#]rtext=~?)(-?\d{1,3}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i);
    if (yandexRtext) {
      const lat = Number(yandexRtext[1]);
      const lng = Number(yandexRtext[2]);
      if (isValidLatLng(lat, lng)) {
        return { lat: roundCoord(lat), lng: roundCoord(lng), fromUrl: true };
      }
    }

    // 3. Google Maps ?q=lat,lng, ?query=lat,lng, ?destination=lat,lng, @lat,lng, /place/lat,lng
    const googleUrlMatch = text.match(
      /(?:[?&#](?:q|query|destination|center|ll)=|@|\/place\/)(-?\d{1,3}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i
    );
    if (googleUrlMatch) {
      const lat = Number(googleUrlMatch[1]);
      const lng = Number(googleUrlMatch[2]);
      if (isValidLatLng(lat, lng)) {
        return { lat: roundCoord(lat), lng: roundCoord(lng), fromUrl: true };
      }
    }

    // 4. Plain coordinate pair anywhere in text (e.g. "41.0369, 28.9850")
    const plainPair = text.match(/\b(-?\d{1,2}\.\d{3,8})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,8})\b/);
    if (plainPair) {
      const lat = Number(plainPair[1]);
      const lng = Number(plainPair[2]);
      if (isValidLatLng(lat, lng)) {
        return { lat: roundCoord(lat), lng: roundCoord(lng), fromUrl: /https?:\/\//i.test(text) };
      }
    }

    return null;
  }

  function roundCoord(n) {
    return Math.round(n * 1e6) / 1e6;
  }

  function formatNavigationUrls(lat, lng) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    const rLat = roundCoord(lat);
    const rLng = roundCoord(lng);
    if (!isValidLatLng(rLat, rLng)) {
      return null;
    }
    return {
      google: `https://www.google.com/maps/search/?api=1&query=${rLat},${rLng}`,
      yandex: `https://yandex.com.tr/maps/?pt=${rLng},${rLat}&z=16&l=map`,
      apple: `https://maps.apple.com/?ll=${rLat},${rLng}`,
    };
  }

  function stripUrlsAndFillers(text) {
    let cleaned = String(text || '')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/\b-?\d{1,2}\.\d{3,8}\s*[,;\s]\s*-?\d{1,3}\.\d{3,8}\b/g, ' ')
      .replace(/[|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Remove common spoken radio/WhatsApp prefixes & polite suffixes
    cleaned = cleaned
      .replace(/^(?:abi|arkadaşlar|merkez|durak|selam|lütfen|acilen|hemen|konum|adres|müşteri|yolcu)\b[\s:,-]*/i, '')
      .replace(/\b(?:yolcu bekliyor|müşteri bekliyor|bekliyorum|alınacak|hemen lütfen|teşekkürler|sağ ol)\b[.!]?$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    return cleaned;
  }

  function extractComponents(text) {
    const src = String(text || '');
    const neighborhood =
      (src.match(/([A-Za-zÇĞİÖŞÜçğıöşü0-9'-]+(?:\s+[A-Za-zÇĞİÖŞÜçğıöşü0-9'-]+)?\s+(?:Mahallesi|Mah\.?))/i) || [])[1] ||
      '';
    const street =
      (src.match(/([A-Za-zÇĞİÖŞÜçğıöşü0-9'-]+(?:\s+[A-Za-zÇĞİÖŞÜçğıöşü0-9'-]+){0,2}\s+(?:Caddesi|Cad\.?|Sokağı|Sokak|Sok\.?|Sk\.?|Bulvarı|Blv\.?|Yolu))/i) || [])[1] ||
      '';
    const buildingNo =
      (src.match(/\b(?:No|Numara)\s*[:.]?\s*(\d+[A-Za-z]?)\b/i) || [])[1] || '';
    const landmark =
      (src.match(/([A-Za-zÇĞİÖŞÜçğıöşü0-9'-]+(?:\s+[A-Za-zÇĞİÖŞÜçğıöşü0-9'-]+){0,3}\s+(?:Hastanesi|Meydanı|Meydan|İstasyonu|Otogarı|Otogar|Havalimanı|AVM|İskelesi|Üniversitesi|Fakültesi|Kültür Merkezi|Metrosu|Metrobüs|Durağı))/i) || [])[1] ||
      '';

    return {
      neighborhood: neighborhood.trim(),
      street: street.trim(),
      buildingNo: buildingNo.trim(),
      landmark: landmark.trim(),
    };
  }

  function buildMapLinks(cleanAddress, coords) {
    if (coords && isValidLatLng(coords.lat, coords.lng)) {
      const lat = coords.lat;
      const lng = coords.lng;
      return {
        googleUrl: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`,
        yandexUrl: `https://yandex.com.tr/maps/?rtext=~${lat},${lng}&rtt=auto`,
        yandexNaviUrl: `yandexnavi://build_route_on_map?lat_to=${lat}&lon_to=${lng}`,
      };
    }

    if (cleanAddress) {
      const q = encodeURIComponent(cleanAddress);
      return {
        googleUrl: `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=driving`,
        yandexUrl: `https://yandex.com.tr/maps/?text=${q}`,
        yandexNaviUrl: `yandexnavi://map_search?text=${q}`,
      };
    }

    return { googleUrl: '', yandexUrl: '', yandexNaviUrl: '' };
  }

  /**
   * Parses voice transcript, WhatsApp location text, or Google/Yandex Maps URL
   * into normalized address metadata and 1-tap navigation links.
   */
  function parseAddressInput(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) {
      return {
        raw: '',
        cleanAddress: '',
        hasNavigableTarget: false,
        sourceType: 'empty',
        confidence: 'none',
        coords: null,
        components: { neighborhood: '', street: '', buildingNo: '', landmark: '' },
        maps: { googleUrl: '', yandexUrl: '', yandexNaviUrl: '' },
      };
    }

    const extractedCoords = extractCoordsFromText(raw);
    const coords = extractedCoords ? { lat: extractedCoords.lat, lng: extractedCoords.lng } : null;
    const stripped = stripUrlsAndFillers(raw);
    const components = extractComponents(stripped || raw);

    const hasAddressTokens = Boolean(
      components.neighborhood || components.street || components.landmark || components.buildingNo
    );

    const cleanAddress =
      stripped ||
      (coords ? `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` : '');

    let sourceType = 'voice_text';
    if (/https?:\/\//i.test(raw)) {
      sourceType = 'whatsapp_link';
    } else if (coords && !stripped) {
      sourceType = 'coordinates';
    }

    let confidence = 'low';
    if (coords || (components.street && (components.neighborhood || components.buildingNo)) || components.landmark) {
      confidence = 'high';
    } else if (hasAddressTokens || cleanAddress.split(/\s+/).length >= 2) {
      confidence = 'medium';
    }

    const hasNavigableTarget = Boolean(coords || hasAddressTokens || cleanAddress.length >= 4);
    const maps = hasNavigableTarget ? buildMapLinks(cleanAddress, coords) : { googleUrl: '', yandexUrl: '', yandexNaviUrl: '' };

    return {
      raw,
      cleanAddress,
      hasNavigableTarget,
      sourceType,
      confidence,
      coords,
      components,
      maps,
    };
  }

  return {
    parseAddressInput,
    isValidLatLng,
    formatNavigationUrls,
  };
}));
