import React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AccountPrefs, FuelPref, MapCategory, TabType } from '../types';
import { LiveAqi, LiveOilPrices, LiveWeather, RegionInfo } from '../services/api';

/**
 * 焦糖墨首頁（2027-01 整套重做）：
 * 深墨主區塊（搜尋為核心）→ 分類橫滑列 → 服務清單列 → 今日資訊平面卡。
 * 不再用粉紅玻璃格 + 英雄橫幅的舊骨架。
 */
interface HomeTabProps {
  region: RegionInfo;
  weather: LiveWeather | null;
  aqi: LiveAqi | null;
  oilPrices: LiveOilPrices | null;
  loadingLive: boolean;
  liveError: string | null;
  prefs: AccountPrefs;
  onRefresh: () => void;
  onOpenRegionModal: () => void;
  onSelectTab: (tab: TabType) => void;
  onOpenMapSearch: () => void;
  onOpenMapWithCategory: (cat: MapCategory) => void;
  onOpenExamModal: () => void;
  onOpenPlateModal: () => void;
}

const INK = '#151A20';
const PAPER = '#F4F1EA';
const CARAMEL = '#E86A17';
const MUTED = '#68707A';
const LINE = '#E4DCCB';

export function HomeTab({
  region,
  weather,
  aqi,
  oilPrices,
  loadingLive,
  liveError,
  prefs,
  onRefresh,
  onOpenRegionModal,
  onSelectTab,
  onOpenMapSearch,
  onOpenMapWithCategory,
  onOpenExamModal,
  onOpenPlateModal,
}: HomeTabProps) {
  const categories: { label: string; icon: string; category: MapCategory }[] = [
    { label: '美食', icon: 'restaurant', category: 'restaurant' },
    { label: '加油站', icon: 'flame', category: 'gas_station' },
    { label: '停車場', icon: 'car', category: 'parking' },
    { label: '充電站', icon: 'flash', category: 'charging_station' },
    { label: '超商', icon: 'storefront', category: 'convenience_store' },
    { label: 'YouBike', icon: 'bicycle', category: 'youbike' },
    { label: '捷運', icon: 'train', category: 'transit_station' },
    { label: '醫院', icon: 'medkit', category: 'hospital' },
  ];

  const services = [
    {
      label: '即時路況',
      sub: '查看附近壅塞與事件',
      icon: 'pulse',
      onPress: () => onOpenMapWithCategory('traffic'),
    },
    { label: '我的車庫', sub: '車輛、加油與保養紀錄', icon: 'car-sport', onPress: () => onSelectTab('garage') },
    { label: '考照服務', sub: '查詢考照名額', icon: 'card', onPress: onOpenExamModal },
    { label: '車牌服務', sub: '查詢可選車牌', icon: 'pricetag', onPress: onOpenPlateModal },
    { label: '更多服務', sub: '全部工具與設定', icon: 'grid', onPress: () => onSelectTab('services') },
  ] as const;

  return (
    <View style={s.stack}>
      {liveError ? (
        <View style={s.errorBanner}>
          <Text style={s.errorText} numberOfLines={2}>
            {liveError}
          </Text>
          <Pressable onPress={onRefresh} style={s.errorBtn} accessibilityLabel="重新載入即時資訊">
            <Text style={s.errorBtnText}>重試</Text>
          </Pressable>
        </View>
      ) : null}

      {/* 深墨主區塊：地點 + 天氣一句話 + 大搜尋 */}
      <View style={s.hero}>
        <View style={s.heroTopRow}>
          <Pressable onPress={onOpenRegionModal} style={s.regionBtn} accessibilityLabel="切換地區">
            <Ionicons name={region.isGps ? 'navigate' : 'location'} size={13} color={CARAMEL} />
            <Text style={s.regionText} numberOfLines={1}>
              {region.name}
            </Text>
            <Ionicons name="chevron-down" size={13} color="#9AA3AD" />
          </Pressable>
          <Text style={s.heroWeather} numberOfLines={1}>
            {weather ? `${weather.temp}° ${weather.desc}` : '天氣載入中'}
            {aqi ? ` · AQI ${aqi.usAqi}` : ''}
          </Text>
        </View>
        <Text style={s.heroTitle}>今天要去哪？</Text>
        <Pressable onPress={onOpenMapSearch} style={s.searchBar} accessibilityLabel="搜尋地點、商店或地址">
          <Ionicons name="search" size={19} color={CARAMEL} />
          <Text style={s.searchPlaceholder} numberOfLines={1}>
            搜尋地點、商店或地址
          </Text>
          <View style={s.routeChip}>
            <Ionicons name="navigate" size={12} color="#FFFFFF" />
            <Text style={s.routeChipText}>路線</Text>
          </View>
        </Pressable>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.catRow}
          style={s.catScroll}
        >
          {categories.map((item) => (
            <Pressable
              key={item.category}
              onPress={() => onOpenMapWithCategory(item.category)}
              style={s.catChip}
              accessibilityLabel={`搜尋附近${item.label}`}
            >
              <Ionicons name={item.icon as any} size={15} color="#F5F1E8" />
              <Text style={s.catText}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {/* 服務清單列 */}
      <View style={s.card}>
        {services.map((item, idx) => (
          <Pressable
            key={item.label}
            onPress={item.onPress}
            style={[s.serviceRow, idx > 0 && s.rowDivider]}
            accessibilityLabel={item.label}
          >
            <View style={s.serviceIcon}>
              <Ionicons name={item.icon as any} size={18} color={INK} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.serviceLabel}>{item.label}</Text>
              <Text style={s.serviceSub} numberOfLines={1}>
                {item.sub}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color="#B9B0A0" />
          </Pressable>
        ))}
      </View>

      {/* 今日資訊：天氣 + 油價同一張平面卡 */}
      <View style={s.card}>
        <View style={s.infoHeader}>
          <Text style={s.infoTitle}>今日資訊</Text>
          <Pressable onPress={onRefresh} disabled={loadingLive} style={s.refreshBtn} accessibilityLabel="更新今日資訊">
            <Ionicons name="refresh" size={13} color={MUTED} />
            <Text style={s.refreshText}>{loadingLive ? '同步中' : `更新 ${weather?.updatedAt || '--:--'}`}</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={() =>
            Alert.alert(
              `${region.name} 即時氣象`,
              `目前氣溫：${weather?.temp ?? '--'}°C（${weather?.desc ?? '讀取中'}）\n今日高低溫：${weather?.high ?? '--'}°C / ${weather?.low ?? '--'}°C\n降雨機率：${weather?.rainProb ?? '--'}%\n相對濕度：${weather?.humidity ?? '--'}%\n風速：${weather?.windSpeed ?? '--'} km/h\n空氣品質 AQI：${aqi?.usAqi ?? '--'}（${aqi?.label ?? '--'}）`
            )
          }
          style={s.weatherRow}
          accessibilityLabel="查看天氣詳情"
        >
          <Text style={s.weatherTemp}>{weather ? `${weather.temp}°` : '--°'}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.weatherDesc} numberOfLines={1}>
              {weather ? `${region.name} · ${weather.desc}` : '即時氣象載入中'}
            </Text>
            <Text style={s.weatherMeta} numberOfLines={1}>
              高 {weather?.high ?? '--'}° · 低 {weather?.low ?? '--'}° · 降雨 {weather?.rainProb ?? '--'}%
              {aqi ? ` · AQI ${aqi.usAqi} ${aqi.label}` : ''}
            </Text>
          </View>
          <Ionicons name={(weather?.icon as any) || 'partly-sunny'} size={26} color={CARAMEL} />
        </Pressable>
        <View style={s.oilDivider} />
        <Pressable
          onPress={() =>
            Alert.alert(
              `台灣中油官方牌價${oilPrices?.updateDate ? `（${oilPrices.updateDate}）` : ''}`,
              `92 無鉛：$${oilPrices?.price92 || '--'} / 公升\n95 無鉛：$${oilPrices?.price95 || '--'} / 公升\n98 無鉛：$${oilPrices?.price98 || '--'} / 公升\n超級柴油：$${oilPrices?.priceDiesel || '--'} / 公升`
            )
          }
          accessibilityLabel="查看油價詳情"
        >
          <View style={s.oilHeader}>
            <Text style={s.oilTitle}>今日油價{oilPrices?.updateDate ? ` · ${oilPrices.updateDate}` : ''}</Text>
            <Text style={s.oilUnit}>元 / 公升</Text>
          </View>
          <View style={s.oilRow}>
            {[
              { key: '92' as FuelPref, label: '92', val: oilPrices?.price92 || '--' },
              { key: '95' as FuelPref, label: '95', val: oilPrices?.price95 || '--' },
              { key: '98' as FuelPref, label: '98', val: oilPrices?.price98 || '--' },
              { key: 'diesel' as FuelPref, label: '超柴', val: oilPrices?.priceDiesel || '--' },
            ].map((f) => {
              const isPref = prefs.preferredFuel === f.key;
              return (
                <View key={f.key} style={s.oilCol}>
                  <Text style={[s.oilLabel, isPref && s.oilPref]}>{f.label}</Text>
                  <Text style={[s.oilPrice, isPref && s.oilPref]}>{f.val}</Text>
                </View>
              );
            })}
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 14 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FDECEC',
    borderWidth: 1,
    borderColor: '#F3B8B8',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#991B1B' },
  errorBtn: { backgroundColor: '#DC2626', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  errorBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  hero: {
    backgroundColor: INK,
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 16,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  regionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '55%' },
  regionText: { fontSize: 13, fontWeight: '700', color: '#F5F1E8', flexShrink: 1 },
  heroWeather: { fontSize: 12.5, fontWeight: '600', color: '#9AA3AD', flexShrink: 1 },
  heroTitle: { fontSize: 27, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.4, marginTop: 12 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    marginTop: 14,
    minHeight: 52,
  },
  searchPlaceholder: { flex: 1, fontSize: 15.5, fontWeight: '600', color: MUTED },
  routeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: CARAMEL,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  routeChipText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  catScroll: { marginTop: 14, marginHorizontal: -18 },
  catRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 18 },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  catText: { fontSize: 13, fontWeight: '700', color: '#F5F1E8' },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  serviceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: '#F0E9DA' },
  serviceIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: PAPER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serviceLabel: { fontSize: 15, fontWeight: '700', color: INK },
  serviceSub: { fontSize: 12, color: MUTED, marginTop: 1 },
  infoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingBottom: 4,
  },
  infoTitle: { fontSize: 15, fontWeight: '800', color: INK },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  refreshText: { fontSize: 11.5, fontWeight: '600', color: MUTED, fontVariant: ['tabular-nums'] },
  weatherRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  weatherTemp: { fontSize: 40, fontWeight: '800', color: INK, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  weatherDesc: { fontSize: 14, fontWeight: '700', color: INK },
  weatherMeta: { fontSize: 12, color: MUTED, marginTop: 3, fontVariant: ['tabular-nums'] },
  oilDivider: { height: 1, backgroundColor: '#F0E9DA' },
  oilHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12 },
  oilTitle: { fontSize: 13, fontWeight: '700', color: MUTED },
  oilUnit: { fontSize: 11, color: MUTED },
  oilRow: { flexDirection: 'row', paddingVertical: 10 },
  oilCol: { flex: 1, alignItems: 'center', gap: 2 },
  oilLabel: { fontSize: 11.5, fontWeight: '600', color: MUTED },
  oilPrice: { fontSize: 18, fontWeight: '800', color: INK, fontVariant: ['tabular-nums'] },
  oilPref: { color: CARAMEL },
});
