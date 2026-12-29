import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  estimateWalkMinutes,
  fetchBusStationArrivals,
  fetchMetroLiveBoard,
  fetchNearbyTransitStops,
  fetchTraStationLiveBoard,
  formatBusEstimate,
  formatMetroEstimate,
  formatTransitDistance,
  getTransitConfigStatus,
  metroSupportsLiveBoard,
  type BusArrival,
  type MetroArrival,
  type NearbyTransitStop,
  type TraLiveTrain,
  type TransitCoordinate,
  type TransitMode,
} from '../../services/transit';

/**
 * 大眾運輸面板（TDX）
 * ------------------------------------------------------------
 * 顯示起點（或終點）附近的公車站位／捷運站／台鐵站，點選站點展開
 * 即時到站資訊。未設定 TDX 金鑰時自動降級為既有行為：步行距離
 * 參考＋一鍵開啟外部地圖查班次，並提示金鑰設定方式
 * （見 docs/TDX設定說明.md）。
 *
 * 接線方式（NavigationScreen 路線預覽底欄，nav.route.transitPending
 * 分支）：以本元件取代原本的 actionRow（步行參考＋查捷運／公車班次
 * 兩顆按鈕），props 對應如下：
 *   origin        = nav.routeOrigin
 *   originName    = nav.customOrigin?.name ?? '目前位置'
 *   destination   = nav.destination
 *                      ? { lat: nav.destination.lat, lon: nav.destination.lon }
 *                      : null
 *   destinationName = nav.destination?.name
 *   walkingDistanceKm  = nav.route.distanceKm
 *   walkingDurationSec = nav.route.durationSec
 *   onToggleWalkingRoute = () => setShowManeuvers((v) => !v)
 *   onOpenExternalTransit = 原「查捷運／公車班次」按鈕的
 *                      Linking.openURL(`maps://?daddr=...&dirflg=r`) 邏輯
 *   isNight       = isNight
 */

export interface TransitPanelProps {
  /** 起點座標（通常為目前位置或自訂起點） */
  origin: TransitCoordinate;
  originName?: string;
  /** 終點座標；提供時可切換查看終點附近站點 */
  destination?: TransitCoordinate | null;
  destinationName?: string;
  /** 既有步行路線距離（公里），降級與摘要顯示用 */
  walkingDistanceKm?: number;
  /** 既有步行路線時間（秒），降級與摘要顯示用 */
  walkingDurationSec?: number;
  /** 既有「步行參考」行為（展開步行步驟清單） */
  onToggleWalkingRoute?: () => void;
  /** 既有「一鍵查班次」行為（開啟外部地圖大眾運輸查詢） */
  onOpenExternalTransit?: () => void;
  /** 使用者點選站點時通知外層（例如在地圖上標記），可選 */
  onSelectStop?: (stop: NearbyTransitStop) => void;
  isNight?: boolean;
}

type ArrivalsState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'bus'; items: BusArrival[] }
  | { kind: 'metro'; items: MetroArrival[] }
  | { kind: 'tra'; items: TraLiveTrain[] }
  | { kind: 'unsupported'; message: string };

const MODE_STYLE: Record<TransitMode, { icon: 'bus' | 'subway' | 'train'; color: string; bg: string }> = {
  bus: { icon: 'bus', color: '#15803D', bg: 'rgba(220, 252, 231, 0.85)' },
  metro: { icon: 'subway', color: '#2563EB', bg: 'rgba(219, 234, 254, 0.85)' },
  tra: { icon: 'train', color: '#7C3AED', bg: 'rgba(237, 233, 254, 0.85)' },
};

function formatWalkingSummary(distanceKm?: number, durationSec?: number): string | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm)) return null;
  const distText = distanceKm < 1 ? `${Math.round(distanceKm * 1000)} 公尺` : `${distanceKm.toFixed(1)} 公里`;
  if (typeof durationSec === 'number' && durationSec > 0) {
    const mins = Math.max(1, Math.round(durationSec / 60));
    return `全程步行約 ${distText}・${mins} 分鐘`;
  }
  return `全程步行約 ${distText}`;
}

export const TransitPanel: React.FC<TransitPanelProps> = ({
  origin,
  originName,
  destination,
  destinationName,
  walkingDistanceKm,
  walkingDurationSec,
  onToggleWalkingRoute,
  onOpenExternalTransit,
  onSelectStop,
  isNight = false,
}) => {
  const configured = getTransitConfigStatus().configured;
  const [focus, setFocus] = useState<'origin' | 'destination'>('origin');
  const [stops, setStops] = useState<NearbyTransitStop[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expandedStopId, setExpandedStopId] = useState<string | null>(null);
  const [arrivals, setArrivals] = useState<ArrivalsState>({ kind: 'idle' });
  const requestSeqRef = useRef(0);

  const focusCoord = focus === 'destination' && destination ? destination : origin;
  const focusName =
    focus === 'destination' ? destinationName || '目的地' : originName || '目前位置';
  const walkingSummary = formatWalkingSummary(walkingDistanceKm, walkingDurationSec);

  const loadStops = useCallback(async () => {
    if (!configured) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setErrorMessage(null);
    setExpandedStopId(null);
    setArrivals({ kind: 'idle' });
    const result = await fetchNearbyTransitStops(focusCoord, { radiusMeters: 1500, limit: 10 });
    if (seq !== requestSeqRef.current) return; // 已切換起訖點，捨棄舊結果
    setLoading(false);
    if (result.status === 'ok') {
      setStops(result.data);
    } else {
      setStops([]);
      setErrorMessage(result.message);
    }
  }, [configured, focusCoord.lat, focusCoord.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadStops();
  }, [loadStops]);

  const loadArrivals = useCallback(async (stop: NearbyTransitStop) => {
    setArrivals({ kind: 'loading' });
    if (stop.mode === 'bus') {
      if (!stop.city || !stop.busStopUids?.length) {
        setArrivals({ kind: 'unsupported', message: '此站位缺少路線資料，無法查詢即時到站' });
        return;
      }
      const result = await fetchBusStationArrivals(stop.city, stop.busStopUids);
      if (result.status === 'ok') setArrivals({ kind: 'bus', items: result.data.slice(0, 8) });
      else setArrivals({ kind: 'error', message: result.message });
      return;
    }
    if (stop.mode === 'metro') {
      if (!stop.metroSystem || !stop.stationId) {
        setArrivals({ kind: 'unsupported', message: '此捷運站缺少站碼，無法查詢即時看板' });
        return;
      }
      if (!metroSupportsLiveBoard(stop.metroSystem)) {
        setArrivals({
          kind: 'unsupported',
          message: `${stop.systemLabel}未提供即時到站看板，請參考站內班距資訊`,
        });
        return;
      }
      const result = await fetchMetroLiveBoard(stop.metroSystem, stop.stationId);
      if (result.status === 'ok') setArrivals({ kind: 'metro', items: result.data.slice(0, 6) });
      else setArrivals({ kind: 'error', message: result.message });
      return;
    }
    // 台鐵
    if (!stop.stationId) {
      setArrivals({ kind: 'unsupported', message: '此車站缺少站碼，無法查詢即時看板' });
      return;
    }
    const result = await fetchTraStationLiveBoard(stop.stationId);
    if (result.status === 'ok') setArrivals({ kind: 'tra', items: result.data.slice(0, 6) });
    else setArrivals({ kind: 'error', message: result.message });
  }, []);

  const handlePressStop = useCallback(
    (stop: NearbyTransitStop) => {
      onSelectStop?.(stop);
      if (expandedStopId === stop.id) {
        setExpandedStopId(null);
        setArrivals({ kind: 'idle' });
        return;
      }
      setExpandedStopId(stop.id);
      loadArrivals(stop);
    },
    [expandedStopId, loadArrivals, onSelectStop]
  );

  const textMain = isNight ? '#F8FAFC' : '#3B1525';
  const textSub = isNight ? '#CBD5E1' : '#7C6270';
  const cardBg = isNight ? 'rgba(30, 41, 59, 0.72)' : 'rgba(255, 255, 255, 0.72)';
  const cardBorder = isNight ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.92)';

  const fallbackButtons = (
    <View style={s.actionRow}>
      {onToggleWalkingRoute && (
        <TouchableOpacity
          style={[s.secondaryBtn, { backgroundColor: cardBg, borderColor: cardBorder }]}
          onPress={onToggleWalkingRoute}
          activeOpacity={0.85}
        >
          <Ionicons name="walk" size={16} color={textMain} />
          <Text style={[s.secondaryBtnText, { color: textMain }]}>步行參考</Text>
        </TouchableOpacity>
      )}
      {onOpenExternalTransit && (
        <TouchableOpacity style={s.primaryBtn} onPress={onOpenExternalTransit} activeOpacity={0.9}>
          <Ionicons name="train" size={16} color="#FFFFFF" />
          <Text style={s.primaryBtnText}>查捷運／公車班次</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  // ---- 未設定金鑰：優雅降級回既有行為 ----
  if (!configured) {
    return (
      <View style={[s.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
        <View style={s.headerRow}>
          <Ionicons name="train-outline" size={17} color="#7C3AED" />
          <Text style={[s.title, { color: textMain }]}>大眾運輸</Text>
        </View>
        {walkingSummary && <Text style={[s.summaryText, { color: textSub }]}>{walkingSummary}</Text>}
        <View style={s.noticeRow}>
          <Ionicons name="key-outline" size={14} color="#9D174D" />
          <Text style={[s.noticeText, { color: textSub }]}>
            尚未設定 TDX 金鑰，暫時無法在 App 內查詢即時班次；可先用下方按鈕開啟地圖查班次。設定方式見
            docs/TDX設定說明.md。
          </Text>
        </View>
        {fallbackButtons}
      </View>
    );
  }

  // ---- 已設定金鑰：附近站點＋即時到站 ----
  return (
    <View style={[s.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      <View style={s.headerRow}>
        <Ionicons name="train-outline" size={17} color="#7C3AED" />
        <Text style={[s.title, { color: textMain }]}>大眾運輸</Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          style={s.refreshBtn}
          onPress={loadStops}
          disabled={loading}
          activeOpacity={0.8}
          accessibilityLabel="重新查詢附近站點"
        >
          <Ionicons name="refresh" size={14} color="#9D174D" />
          <Text style={s.refreshText}>更新</Text>
        </TouchableOpacity>
      </View>

      {walkingSummary && <Text style={[s.summaryText, { color: textSub }]}>{walkingSummary}</Text>}

      {destination && (
        <View style={s.focusRow}>
          {(
            [
              { key: 'origin', label: `起點附近・${originName || '目前位置'}` },
              { key: 'destination', label: `終點附近・${destinationName || '目的地'}` },
            ] as const
          ).map((tab) => {
            const active = focus === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[s.focusChip, active && s.focusChipActive]}
                onPress={() => setFocus(tab.key)}
                activeOpacity={0.85}
              >
                <Text
                  style={[s.focusChipText, { color: active ? '#FFFFFF' : textSub }]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {loading ? (
        <View style={s.stateRow}>
          <ActivityIndicator size="small" color="#EC4899" />
          <Text style={[s.stateText, { color: textSub }]}>查詢{focusName}附近站點中…</Text>
        </View>
      ) : errorMessage ? (
        <View>
          <View style={s.stateRow}>
            <Ionicons name="alert-circle-outline" size={16} color="#DC2626" />
            <Text style={[s.stateText, { color: textSub, flex: 1 }]}>{errorMessage}</Text>
          </View>
          {fallbackButtons}
        </View>
      ) : stops.length === 0 ? (
        <View>
          <Text style={[s.stateText, { color: textSub }]}>
            {focusName}附近 1.5 公里內查無公車／捷運／台鐵站點。
          </Text>
          {fallbackButtons}
        </View>
      ) : (
        stops.map((stop) => {
          const modeStyle = MODE_STYLE[stop.mode];
          const expanded = expandedStopId === stop.id;
          return (
            <View key={stop.id} style={[s.stopBlock, { borderTopColor: cardBorder }]}>
              <TouchableOpacity
                style={s.stopRow}
                onPress={() => handlePressStop(stop)}
                activeOpacity={0.85}
              >
                <View style={[s.modeIconBox, { backgroundColor: modeStyle.bg }]}>
                  <Ionicons name={modeStyle.icon} size={17} color={modeStyle.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.stopName, { color: textMain }]} numberOfLines={1}>
                    {stop.name}
                    {stop.bearing ? `（${stop.bearing}）` : ''}
                  </Text>
                  <Text style={[s.stopMeta, { color: textSub }]} numberOfLines={1}>
                    {stop.systemLabel}・{formatTransitDistance(stop.distanceMeters)}・步行約{' '}
                    {estimateWalkMinutes(stop.distanceMeters)} 分鐘
                    {stop.routeNames?.length
                      ? `・${stop.routeNames.slice(0, 4).join('、')}${stop.routeNames.length > 4 ? '…' : ''}`
                      : ''}
                  </Text>
                </View>
                <Ionicons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={textSub}
                />
              </TouchableOpacity>

              {expanded && (
                <View style={s.arrivalsBox}>
                  {arrivals.kind === 'loading' && (
                    <View style={s.stateRow}>
                      <ActivityIndicator size="small" color="#EC4899" />
                      <Text style={[s.stateText, { color: textSub }]}>查詢即時到站中…</Text>
                    </View>
                  )}
                  {(arrivals.kind === 'error' || arrivals.kind === 'unsupported') && (
                    <Text style={[s.stateText, { color: textSub }]}>{arrivals.message}</Text>
                  )}
                  {arrivals.kind === 'bus' &&
                    (arrivals.items.length === 0 ? (
                      <Text style={[s.stateText, { color: textSub }]}>目前查無即時到站資料。</Text>
                    ) : (
                      arrivals.items.map((item, idx) => (
                        <View key={`${item.routeName}-${item.direction}-${idx}`} style={s.arrivalRow}>
                          <Text style={[s.arrivalMain, { color: textMain }]} numberOfLines={1}>
                            {item.routeName}
                            {item.isLastBus ? '（末班）' : ''}
                          </Text>
                          <Text style={s.arrivalEta}>{formatBusEstimate(item)}</Text>
                        </View>
                      ))
                    ))}
                  {arrivals.kind === 'metro' &&
                    (arrivals.items.length === 0 ? (
                      <Text style={[s.stateText, { color: textSub }]}>
                        目前看板無即將進站列車（臺北捷運看板僅列即將進站班次，不代表沒車）。
                      </Text>
                    ) : (
                      arrivals.items.map((item, idx) => (
                        <View key={`${item.lineId}-${item.destinationName}-${idx}`} style={s.arrivalRow}>
                          <Text style={[s.arrivalMain, { color: textMain }]} numberOfLines={1}>
                            {item.lineName ? `${item.lineName}・` : ''}往{item.destinationName || item.tripHeadSign}
                          </Text>
                          <Text style={s.arrivalEta}>{formatMetroEstimate(item)}</Text>
                        </View>
                      ))
                    ))}
                  {arrivals.kind === 'tra' &&
                    (arrivals.items.length === 0 ? (
                      <Text style={[s.stateText, { color: textSub }]}>目前查無即將到離站列車。</Text>
                    ) : (
                      arrivals.items.map((item) => (
                        <View key={item.trainNo} style={s.arrivalRow}>
                          <Text style={[s.arrivalMain, { color: textMain }]} numberOfLines={1}>
                            {item.trainTypeName} {item.trainNo} 次・往{item.destinationName}
                            {item.platform ? `・${item.platform} 月台` : ''}
                          </Text>
                          <Text style={s.arrivalEta}>
                            {(item.scheduleDepartureTime || item.scheduleArrivalTime).slice(0, 5)}
                            {item.delayMinutes && item.delayMinutes > 0
                              ? `・誤點 ${item.delayMinutes} 分`
                              : ''}
                          </Text>
                        </View>
                      ))
                    ))}
                </View>
              )}
            </View>
          );
        })
      )}

      <Text style={[s.sourceText, { color: textSub }]}>
        資料來源：交通部 TDX 運輸資料流通服務平臺，預估時間僅供參考。
      </Text>
      {(onToggleWalkingRoute || onOpenExternalTransit) && fallbackButtons}
    </View>
  );
};

const s = StyleSheet.create({
  card: {
    borderRadius: 22,
    padding: 14,
    borderWidth: 1.5,
    marginTop: 10,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 15, fontWeight: '900' },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 240, 246, 0.85)',
  },
  refreshText: { fontSize: 11, fontWeight: '700', color: '#9D174D' },
  summaryText: { fontSize: 12, fontWeight: '600', marginTop: 6 },
  noticeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 8 },
  noticeText: { flex: 1, fontSize: 12, lineHeight: 17 },
  focusRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  focusChip: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F3D1E2',
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
  },
  focusChipActive: { backgroundColor: '#EC4899', borderColor: '#EC4899' },
  focusChipText: { fontSize: 11, fontWeight: '800' },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  stateText: { fontSize: 12, lineHeight: 17, paddingVertical: 4 },
  stopBlock: { borderTopWidth: 1, marginTop: 4 },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  modeIconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stopName: { fontSize: 14, fontWeight: '800' },
  stopMeta: { fontSize: 11, marginTop: 2 },
  arrivalsBox: { paddingLeft: 46, paddingBottom: 10, gap: 6 },
  arrivalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  arrivalMain: { flex: 1, fontSize: 12, fontWeight: '700' },
  arrivalEta: { fontSize: 12, fontWeight: '900', color: '#DB2777' },
  sourceText: { fontSize: 10, marginTop: 10 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1.2,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '800' },
  primaryBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#7C3AED',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
});
