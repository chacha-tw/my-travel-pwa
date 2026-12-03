import { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  ExternalLink,
  Flame,
  MapPin,
  Navigation,
  PlusCircle,
  Sparkles,
} from 'lucide-react';
import type { ItineraryItem, PoiItem, TripItem } from '../types/travel';
import {
  buildGoogleMapsDirectionsUrl,
  calculateDistanceKm,
  formatDistance,
  resolveFriendlyPlaceUrl,
} from '../utils/geo';

interface MapPoiPageProps {
  activeTrip: TripItem;
  itinerary: ItineraryItem[];
  pois: PoiItem[];
  selectedDay: number;
  onSelectDay: (day: number) => void;
  onAddPoiToDay: (item: Omit<ItineraryItem, 'id' | 'trip_id'>) => Promise<void>;
}

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
const GOOGLE_MAPS_MAP_ID =
  (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID ?? '').trim() || 'DEMO_MAP_ID';
const HAS_MAPS_KEY = Boolean(
  GOOGLE_MAPS_API_KEY && !GOOGLE_MAPS_API_KEY.includes('YOUR_GOOGLE_MAPS_API_KEY')
);

const DEFAULT_CENTER = { lat: 35.1587, lng: 129.1604 };

function MapAutoPan({
  center,
  triggerKey,
}: {
  center: { lat: number; lng: number };
  triggerKey: string;
}) {
  const map = useMap();
  useEffect(() => {
    if (map) {
      map.panTo(center);
    }
    // Only auto-pan when switching trip or day so user can freely drag/zoom the map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, triggerKey]);
  return null;
}

type SelectedPin =
  | { type: 'itinerary'; item: ItineraryItem }
  | { type: 'poi'; item: PoiItem };

export function MapPoiPage({
  activeTrip,
  itinerary,
  pois,
  selectedDay,
  onSelectDay,
  onAddPoiToDay,
}: MapPoiPageProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('全部');
  const [onlyTripCountry, setOnlyTripCountry] = useState<boolean>(true);
  const [selectedPin, setSelectedPin] = useState<SelectedPin | null>(null);

  const dayList = useMemo(() => {
    const maxDay = Math.max(3, selectedDay, ...itinerary.map((it) => it.day_num || 1));
    return Array.from({ length: maxDay }, (_, i) => i + 1);
  }, [itinerary, selectedDay]);

  const dayItinerary = useMemo(() => {
    return itinerary
      .filter((it) => it.day_num === selectedDay)
      .sort((a, b) => a.time_slot.localeCompare(b.time_slot));
  }, [itinerary, selectedDay]);

  const dayDate = dayItinerary[0]?.date ?? '';

  const mappedDayItems = useMemo(
    () => dayItinerary.filter((it) => it.lat !== null && it.lng !== null),
    [dayItinerary]
  );

  const countryScopedPois = useMemo(() => {
    if (!onlyTripCountry || !activeTrip.country_code) return pois;
    const targetCc = activeTrip.country_code.toLowerCase();
    return pois.filter(
      (p) => !p.country_code || p.country_code.toLowerCase() === targetCc
    );
  }, [activeTrip.country_code, onlyTripCountry, pois]);

  const mapCenter = useMemo(() => {
    if (mappedDayItems.length > 0) {
      return {
        lat: mappedDayItems[0].lat as number,
        lng: mappedDayItems[0].lng as number,
      };
    }
    const firstPoi = countryScopedPois.find((p) => p.lat !== null && p.lng !== null);
    if (firstPoi) {
      return { lat: firstPoi.lat as number, lng: firstPoi.lng as number };
    }
    return DEFAULT_CENTER;
  }, [countryScopedPois, mappedDayItems]);

  const filteredPois = useMemo(() => {
    const base =
      categoryFilter === '全部'
        ? countryScopedPois
        : countryScopedPois.filter((p) => p.category === categoryFilter);

    return base.map((poi) => {
      let nearestKm: number | null = null;
      if (poi.lat !== null && poi.lng !== null && mappedDayItems.length > 0) {
        nearestKm = Math.min(
          ...mappedDayItems.map((it) =>
            calculateDistanceKm(
              it.lat as number,
              it.lng as number,
              poi.lat as number,
              poi.lng as number
            )
          )
        );
      }
      return { poi, nearestKm };
    });
  }, [countryScopedPois, categoryFilter, mappedDayItems]);

  const handleQuickAdd = async (poi: PoiItem) => {
    const lastSlot = dayItinerary[dayItinerary.length - 1]?.time_slot ?? '14:00';
    const [hStr, mStr] = lastSlot.split(':');
    const nextHour = Math.min(22, (Number(hStr) || 14) + 1);
    const nextSlot = `${String(nextHour).padStart(2, '0')}:${mStr || '00'}`;

    const recommendedNote =
      poi.recommended_items.length > 0
        ? `必試：${poi.recommended_items.join('、')}。${poi.summary}`
        : poi.summary;

    await onAddPoiToDay({
      day_num: selectedDay,
      date: dayDate,
      time_slot: nextSlot,
      duration_min: poi.estimated_stay_minutes || 60,
      title: poi.name,
      category: poi.category || '景點',
      transit_note: `${poi.city_or_area}（從推薦景點池加入）`,
      note: recommendedNote,
      lat: poi.lat,
      lng: poi.lng,
      maps_url: poi.google_maps_url,
      status: 'planned',
    });
  };

  const categories = ['全部', '景點', '餐廳', '飲料', '購物', '飯店'];

  return (
    <div className="space-y-4">
      {/* Day switcher */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {dayList.map((day) => (
            <button
              key={day}
              type="button"
              onClick={() => {
                onSelectDay(day);
                setSelectedPin(null);
              }}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                day === selectedDay
                  ? 'bg-teal-700 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              Day {day}
            </button>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
            已排
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
            推薦
          </span>
        </div>
      </div>

      {/* Google Maps Container */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {HAS_MAPS_KEY ? (
          <div className="h-72 w-full sm:h-80">
            <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
              <GoogleMap
                defaultCenter={mapCenter}
                defaultZoom={12}
                mapId={GOOGLE_MAPS_MAP_ID}
                gestureHandling="greedy"
                disableDefaultUI={false}
              >
                <MapAutoPan
                  center={mapCenter}
                  triggerKey={`${activeTrip.id}-${selectedDay}`}
                />

                {mappedDayItems.map((item, idx) => (
                  <AdvancedMarker
                    key={item.id}
                    position={{ lat: item.lat as number, lng: item.lng as number }}
                    title={`${item.time_slot} ${item.title}`}
                    onClick={() => setSelectedPin({ type: 'itinerary', item })}
                  >
                    <Pin
                      background="#2563eb"
                      borderColor="#1d4ed8"
                      glyphColor="#ffffff"
                      glyph={String(idx + 1)}
                    />
                  </AdvancedMarker>
                ))}

                {filteredPois
                  .filter(({ poi }) => poi.lat !== null && poi.lng !== null)
                  .map(({ poi }) => (
                    <AdvancedMarker
                      key={poi.id}
                      position={{ lat: poi.lat as number, lng: poi.lng as number }}
                      title={poi.name}
                      onClick={() => setSelectedPin({ type: 'poi', item: poi })}
                    >
                      <Pin
                        background="#f97316"
                        borderColor="#c2410c"
                        glyphColor="#ffffff"
                      />
                    </AdvancedMarker>
                  ))}

                {selectedPin &&
                  selectedPin.item.lat !== null &&
                  selectedPin.item.lng !== null && (
                    <InfoWindow
                      position={{
                        lat: selectedPin.item.lat,
                        lng: selectedPin.item.lng,
                      }}
                      onCloseClick={() => setSelectedPin(null)}
                    >
                      <div className="max-w-[210px] space-y-1.5 p-0.5 text-xs text-slate-800">
                        {selectedPin.type === 'itinerary' ? (
                          <>
                            <p className="font-bold text-blue-700">
                              {selectedPin.item.time_slot} · {selectedPin.item.title}
                            </p>
                            {selectedPin.item.transit_note && (
                              <p className="text-[11px] text-slate-600">
                                🚃 {selectedPin.item.transit_note}
                              </p>
                            )}
                          </>
                        ) : (
                          <>
                            <p className="font-bold text-orange-700">
                              {selectedPin.item.name}
                            </p>
                            <p className="text-[11px] text-slate-600">
                              {selectedPin.item.summary}
                            </p>
                            <button
                              type="button"
                              onClick={() => void handleQuickAdd(selectedPin.item)}
                              className="mt-1 inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <PlusCircle className="h-3.5 w-3.5" />
                              加入 Day {selectedDay}
                            </button>
                          </>
                        )}
                      </div>
                    </InfoWindow>
                  )}
              </GoogleMap>
            </APIProvider>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-100 to-teal-50/70 px-5 py-7 text-center">
            <Compass className="h-9 w-9 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-800">
              Google Maps 互動地圖待啟用
            </h3>
            <p className="max-w-sm text-xs leading-relaxed text-slate-600">
              請在 <code className="rounded bg-white px-1.5 py-0.5">frontend/.env.local</code> 填入{' '}
              <code className="rounded bg-white px-1.5 py-0.5">VITE_GOOGLE_MAPS_API_KEY</code>{' '}
              即可顯示藍／橘雙色圖釘地圖。目前仍可透過下方清單計算距離並一鍵開啟手機原生導航！
            </p>
          </div>
        )}
      </div>

      {/* POI Explorer List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-amber-500" />
            部落格爬蟲推薦景點池（{filteredPois.length}）
          </h2>
          <button
            type="button"
            onClick={() => setOnlyTripCountry((prev) => !prev)}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
              onlyTripCountry
                ? 'border-teal-300 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-500'
            }`}
          >
            {onlyTripCountry
              ? `僅顯示 ${activeTrip.country_code.toUpperCase()}`
              : '全部國家'}
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                categoryFilter === cat
                  ? 'bg-amber-500 text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {filteredPois.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
            尚無符合條件的推薦景點，請執行 <code className="font-mono">scraper/scraper_pipeline.py</code> 產生景點資料。
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredPois.map(({ poi, nearestKm }) => (
              <article
                key={poi.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  <div>
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
                        {poi.category}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-500">
                        <MapPin className="h-3 w-3" />
                        {poi.city_or_area}
                      </span>
                      {nearestKm !== null && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">
                          距 Day {selectedDay} 最近 {formatDistance(nearestKm)}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{poi.name}</h3>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                    <Flame className="h-3 w-3" />
                    {poi.mention_count} 篇推薦
                  </span>
                </div>

                <p className="mb-2 text-xs leading-relaxed text-slate-600">
                  {poi.summary}
                </p>

                {poi.recommended_items.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {poi.recommended_items.map((item) => (
                      <span
                        key={item}
                        className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                      >
                        ★ {item}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleQuickAdd(poi)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <PlusCircle className="h-4 w-4" />
                    一鍵加入 Day {selectedDay}
                  </button>
                  <a
                    href={buildGoogleMapsDirectionsUrl({
                      originName: dayItinerary[dayItinerary.length - 1]?.title,
                      destinationName: poi.name,
                      destinationLat: poi.lat,
                      destinationLng: poi.lng,
                      regionHint: poi.city_or_area,
                      travelMode: 'transit',
                      launchNavigation: dayItinerary.length === 0,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Navigation className="h-3.5 w-3.5 text-teal-700" />
                    導航
                  </a>
                  <a
                    href={resolveFriendlyPlaceUrl(
                      poi.google_maps_url,
                      poi.name,
                      poi.lat,
                      poi.lng,
                      poi.city_or_area
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
                    aria-label="在 Google Maps 查看"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
